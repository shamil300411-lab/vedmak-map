/**
 * tokens.mjs — Фишки актёров и реальные ГРУППЫ фишек на карте Континента:
 *  - Одиночные фишки и объединённые группы (двойной кованый медальон с мозаикой до 4 портретов,
 *    счётчиком участников, суммарной численностью армий и пометкой отряда игроков).
 *  - Выделение рамкой мышкой (Shift + ЛКМ в любом режиме ИЛИ обычный ЛКМ в режиме «Рамка фишек»),
 *    Shift+клик для поштучного выбора, плавающая панель действий (Объединить в группу / Разделить / Удалить)
 *    и синхронное перетаскивание сразу всей выделенной группы фишек.
 *  - Перетаскивание актёра из Foundry прямо на карту или непосредственно на существующую группу.
 */

import {
  DEFAULT_MAP_ID, isGM, assertGM, isVisibleToUser, getViewPrefs,
  getMapSlice, setMapSlice,
  canUserMoveToken, upsertToken, deleteToken, deleteTokensBatch,
  moveToken, moveTokensBatch, groupTokens, ungroupToken, addMemberToGroup, escHtml
} from "./store.mjs";
import { peekMapSlice } from "./store-core.mjs";
import { findRealmAtPoint } from "./realms.mjs";
import { isPointFoggedForUser } from "./fog.mjs";

const markers = new Map();
const tokenRecords = new Map();
const selectedIds = new Set();

let activeMap = null;
let activeStageEl = null;
let activeCtx = null;
let selBarEl = null;
let justBoxSelectedUntil = 0;

/** PERF-5: идущие анимации марша — чтобы остановить их при очистке фишек или закрытии карты. */
const marchAnims = new Set();

function stopMarchAnims() {
  for (const a of marchAnims) a.stop();
  marchAnims.clear();
}

export function clearTokenMarkers() {
  stopMarchAnims();
  for (const m of markers.values()) m.remove();
  markers.clear();
  tokenRecords.clear();
}

export function getSelectedTokenIds() {
  return [...selectedIds];
}

export function hasTokenSelection() {
  return selectedIds.size > 0;
}

export function wasRecentMarqueeSelection() {
  return Date.now() < justBoxSelectedUntil;
}

export function clearTokenSelection() {
  if (!selectedIds.size) return;
  selectedIds.clear();
  syncSelectionUI();
}

export function setSelectedTokenIds(ids = []) {
  selectedIds.clear();
  for (const id of ids) {
    if (tokenRecords.has(id)) selectedIds.add(id);
  }
  syncSelectionUI();
}

export function toggleTokenSelected(id) {
  if (!tokenRecords.has(id)) return;
  if (selectedIds.has(id)) selectedIds.delete(id);
  else selectedIds.add(id);
  syncSelectionUI();
}

/** Вернуть видимых текущему пользователю участников группы с живыми ссылками на Actor. */
export function resolveGroupMembers(tok) {
  const raw = Array.isArray(tok?.members) ? tok.members : [];
  return raw
    .filter(m => isGM() || !m.gmOnly)
    .map(m => {
      const actor = m.actorUuid ? fromUuidSync(m.actorUuid) : null;
      return {
        ...m,
        actor,
        name: actor?.name || m.name || "Участник",
        img: actor?.img || m.img || "icons/svg/mystery-man.svg",
        kind: actor?.type || m.kind || "character"
      };
    });
}

/** Рассчитать комфортный радиус (в градусах) для роспуска группы так, чтобы фишки не накладывались при текущем зуме. */
export function ringDegForZoom(map) {
  const z = map?.getZoom?.() ?? 5.5;
  // ~52 px на текущем зуме
  const degPerPx = 360 / (512 * Math.pow(2, z));
  return Math.max(0.06, Math.min(0.85, degPerPx * 56));
}

/** Координаты и держава основной фишки / группы отряда игроков на карте Континента. */
export function getPartyMapPosition(mapIdOrOpts = DEFAULT_MAP_ID, opts = {}) {
  let mapId = DEFAULT_MAP_ID;
  let includeRealm = true;
  if (mapIdOrOpts && typeof mapIdOrOpts === "object") {
    mapId = mapIdOrOpts.mapId ?? DEFAULT_MAP_ID;
    if (mapIdOrOpts.includeRealm !== undefined) includeRealm = !!mapIdOrOpts.includeRealm;
  } else {
    mapId = mapIdOrOpts ?? DEFAULT_MAP_ID;
    if (opts && opts.includeRealm !== undefined) includeRealm = !!opts.includeRealm;
  }
  const raw = peekMapSlice("tokens", mapId);
  let tok = null;
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i];
    if (!t.party || !isVisibleToUser(t)) continue;
    if (t.isGroup) { tok = t; break; }
    if (!tok) tok = t;
  }
  if (!tok) return null;
  const lng = Number(tok.lng);
  const lat = Number(tok.lat);
  const storedId = String(tok.realmId || "");
  const storedName = String(tok.realmName || "");
  const realm = includeRealm
    ? (findRealmAtPoint(lng, lat, mapId) || (storedId ? { id: storedId, ru: storedName } : null))
    : null;
  return {
    tokenId: tok.id,
    name: tok.name || "Отряд",
    isGroup: !!tok.isGroup,
    lng,
    lat,
    realm,
    realmId: realm?.id || storedId,
    realmName: realm?.ru || storedName
  };
}

/** Сохранить кэш державы (`realmId` / `realmName`) прямо на фишке(ах) в сторе (для холодного getPartyPosition). */
export async function syncTokenRealmMeta(tokenIds, mapId = DEFAULT_MAP_ID) {
  if (!isGM()) return false;
  const ids = Array.isArray(tokenIds) ? tokenIds : [tokenIds];
  if (!ids.length) return false;
  const idSet = new Set(ids);
  const list = getMapSlice("tokens", mapId);
  let changed = false;
  for (const tok of list) {
    if (!idSet.has(tok.id)) continue;
    const realm = findRealmAtPoint(Number(tok.lng), Number(tok.lat), mapId);
    const nextId = realm?.id || "";
    const nextName = realm?.ru || "";
    if (tok.realmId !== nextId || tok.realmName !== nextName) {
      tok.realmId = nextId;
      tok.realmName = nextName;
      changed = true;
    }
  }
  if (changed) await setMapSlice("tokens", list, mapId, { recordHistory: false });
  return changed;
}

/** Переместить все фишки отряда (party: true) в указанную точку и сохранить актуальную державу прямо на фишках. */
export async function movePartyTokensWithRealm(lng, lat, mapId = DEFAULT_MAP_ID) {
  assertGM("перемещение отряда");
  const nextLng = Number(Number(lng).toFixed(4));
  const nextLat = Number(Number(lat).toFixed(4));
  const realm = findRealmAtPoint(nextLng, nextLat, mapId);
  const realmId = realm?.id || "";
  const realmName = realm?.ru || "";
  const list = getMapSlice("tokens", mapId);
  const moved = [];
  for (const tok of list) {
    if (!tok.party) continue;
    tok.lng = nextLng;
    tok.lat = nextLat;
    tok.realmId = realmId;
    tok.realmName = realmName;
    moved.push(tok);
  }
  if (moved.length) await setMapSlice("tokens", list, mapId);
  return { moved, realm };
}

/** Переместить конкретную фишку (например, армейский отряд `unit`) в точку и сохранить её державу. */
export async function moveTokenWithRealm(tokenId, lng, lat, mapId = DEFAULT_MAP_ID) {
  assertGM("перемещение фишки");
  const nextLng = Number(Number(lng).toFixed(4));
  const nextLat = Number(Number(lat).toFixed(4));
  const realm = findRealmAtPoint(nextLng, nextLat, mapId);
  const list = getMapSlice("tokens", mapId);
  const tok = list.find(t => t.id === tokenId);
  if (!tok) return { moved: null, realm };
  tok.lng = nextLng;
  tok.lat = nextLat;
  tok.realmId = realm?.id || "";
  tok.realmName = realm?.ru || "";
  await setMapSlice("tokens", list, mapId);
  return { moved: tok, realm };
}

/** Плавная анимация переезда выбранных фишек (или всех фишек отряда по умолчанию) по маршруту coords. */
export function animateTokensAlongPath(coords, { tokenIds = null, durationMs = 2000 } = {}) {
  if (!Array.isArray(coords) || coords.length < 2) return Promise.resolve();
  const idSet = Array.isArray(tokenIds) && tokenIds.length ? new Set(tokenIds) : null;
  const targetMarkers = [];
  for (const [id, mk] of markers.entries()) {
    const rec = tokenRecords.get(id);
    if (idSet ? idSet.has(id) : rec?.party) targetMarkers.push(mk);
  }
  if (!targetMarkers.length) return Promise.resolve();

  // Предвычисляем кумулятивные длины сегментов в градусах (для равномерной скорости движения)
  const segLen = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const d = Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]);
    total += d;
    segLen.push(total);
  }
  if (total < 1e-6) return Promise.resolve();

  const dur = Math.max(700, Math.min(3400, Number(durationMs) || 2000));
  for (const mk of targetMarkers) mk.getElement()?.classList.add("is-marching");

  return new Promise(resolve => {
    const t0 = performance.now();
    let raf = 0;
    const anim = {
      stop() {
        cancelAnimationFrame(raf);
        marchAnims.delete(anim);
        for (const mk of targetMarkers) mk.getElement()?.classList.remove("is-marching");
        resolve();
      }
    };
    marchAnims.add(anim);
    const step = now => {
      if (!marchAnims.has(anim)) return;
      const u = Math.min(1, (now - t0) / dur);
      // Плавное ускорение и торможение (easeInOutCubic)
      const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      const targetDist = ease * total;
      let idx = 1;
      while (idx < segLen.length - 1 && segLen[idx] < targetDist) idx++;
      const s0 = segLen[idx - 1];
      const s1 = segLen[idx];
      const frac = s1 > s0 ? (targetDist - s0) / (s1 - s0) : 0;
      const lng = coords[idx - 1][0] + (coords[idx][0] - coords[idx - 1][0]) * frac;
      const lat = coords[idx - 1][1] + (coords[idx][1] - coords[idx - 1][1]) * frac;
      for (const mk of targetMarkers) mk.setLngLat([lng, lat]);
      if (u < 1) raf = requestAnimationFrame(step);
      else anim.stop();
    };
    raf = requestAnimationFrame(step);
  });
}

/** Плавная анимация переезда фишек отряда по маршруту coords ([[lng,lat], ...]) перед сохранением новой позиции. */
export function animatePartyTokensAlongPath(coords, durationMs = 2000) {
  return animateTokensAlongPath(coords, { durationMs });
}

function buildGroupMedallionsHtml(tok, members) {
  if (tok.img) {
    return `
      <span class="vm-tok-medallion is-main"><img class="vm-tok-img" src="${escHtml(tok.img)}" alt="${escHtml(tok.name)}"></span>
    `;
  }
  const lead = members[0];
  const leftComp = members[1] ?? null;
  const rightComp = members[2] ?? null;
  if (!lead) {
    return `<span class="vm-tok-medallion is-main"><span class="vm-grp-empty"><i class="fa-solid fa-users"></i></span></span>`;
  }
  return `
    ${leftComp ? `<span class="vm-tok-medallion is-wing is-left"><img class="vm-tok-img" src="${escHtml(leftComp.img)}" alt="${escHtml(leftComp.name)}"></span>` : ""}
    ${rightComp ? `<span class="vm-tok-medallion is-wing is-right"><img class="vm-tok-img" src="${escHtml(rightComp.img)}" alt="${escHtml(rightComp.name)}"></span>` : ""}
    <span class="vm-tok-medallion is-main"><img class="vm-tok-img" src="${escHtml(lead.img)}" alt="${escHtml(lead.name)}"></span>
  `;
}

function ensureSelectionBar() {
  if (!activeStageEl) return null;
  if (!selBarEl) {
    selBarEl = document.createElement("div");
    selBarEl.className = "vm-sel-bar";
    selBarEl.setAttribute("data-vm-sel-bar", "");
    activeStageEl.appendChild(selBarEl);
  }
  return selBarEl;
}

export function syncSelectionUI() {
  // Удалить несуществующие id
  for (const id of [...selectedIds]) {
    if (!tokenRecords.has(id)) selectedIds.delete(id);
  }
  for (const [id, marker] of markers.entries()) {
    marker.getElement()?.classList.toggle("is-selected", selectedIds.has(id));
  }

  const bar = ensureSelectionBar();
  if (!bar) return;
  if (!selectedIds.size) {
    bar.classList.remove("show");
    bar.innerHTML = "";
    return;
  }

  const picked = [...selectedIds].map(id => tokenRecords.get(id)).filter(Boolean);
  const gm = isGM();
  const single = picked.length === 1 ? picked[0] : null;
  const groupsPicked = picked.filter(t => t.isGroup);
  const canMerge = gm && picked.length >= 2;
  const mergeLabel = groupsPicked.length === 1
    ? `Добавить в «${groupsPicked[0].name}»`
    : "Объединить в группу";

  const thumbs = picked.slice(0, 5).map(t => {
    const src = t.isGroup ? (t.img || t.resolvedMembers?.[0]?.img || "icons/svg/mystery-man.svg") : t.img;
    return `<img class="vm-sel-thumb" src="${escHtml(src)}" alt="" title="${escHtml(t.name)}">`;
  }).join("");

  const namesSummary = picked.length <= 2
    ? picked.map(t => t.name).join(", ")
    : `${picked.slice(0, 2).map(t => t.name).join(", ")} и ещё ${picked.length - 2}`;

  bar.innerHTML = `
    <div class="vm-sel-info">
      <div class="vm-sel-thumbs">${thumbs}</div>
      <div class="vm-sel-txt">
        <b>Выделено: ${picked.length}</b>
        <small>${escHtml(namesSummary)}</small>
      </div>
    </div>
    <div class="vm-sel-acts">
      ${canMerge ? `<button type="button" class="vm-btn gold active" data-sel-group title="Объединить выделенные фишки в одну группу на карте"><i class="fa-solid fa-object-group"></i> ${escHtml(mergeLabel)}</button>` : ""}
      ${gm && single?.isGroup ? `<button type="button" class="vm-btn gold" data-sel-ungroup title="Разделить группу обратно на отдельные фишки"><i class="fa-solid fa-object-ungroup"></i> Разделить</button>` : ""}
      ${single ? `<button type="button" class="vm-btn" data-sel-inspect title="Открыть свойства"><i class="fa-solid fa-sliders"></i> Свойства</button>` : ""}
      ${gm ? `<button type="button" class="vm-btn danger icon-only" data-sel-delete title="Убрать выделенные фишки с карты"><i class="fa-solid fa-trash"></i></button>` : ""}
      <button type="button" class="vm-btn icon-only" data-sel-clear title="Снять выделение (Esc)"><i class="fa-solid fa-xmark"></i></button>
    </div>
  `;
  bar.classList.add("show");

  bar.querySelector("[data-sel-group]")?.addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (ids.length < 2) return;
    if (activeCtx?.onRequestGroup) {
      activeCtx.onRequestGroup(ids);
    } else {
      const grp = await groupTokens(ids, {}, activeCtx?.mapId?.() ?? DEFAULT_MAP_ID);
      if (grp) {
        selectedIds.clear();
        selectedIds.add(grp.id);
        syncSelectionUI();
      }
    }
  });

  bar.querySelector("[data-sel-ungroup]")?.addEventListener("click", async () => {
    if (!single?.isGroup) return;
    const unpacked = await ungroupToken(single.id, { ringDeg: ringDegForZoom(activeMap) }, activeCtx?.mapId?.() ?? DEFAULT_MAP_ID);
    selectedIds.clear();
    if (unpacked.length) {
      ui.notifications?.info?.(`Группа «${single.name}» разделена на ${unpacked.length} фишек.`);
    }
    syncSelectionUI();
  });

  bar.querySelector("[data-sel-inspect]")?.addEventListener("click", () => {
    if (single) activeCtx?.onSelectToken?.(single);
  });

  bar.querySelector("[data-sel-delete]")?.addEventListener("click", async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      classes: ["vedmak", "vedmak-dialog", "vm-confirm-dialog"],
      window: { title: "Убрать фишки с карты" },
      content: `<p>Убрать выделенные фишки (${ids.length} шт.) с карты Континента?</p>`
    });
    if (!ok) return;
    await deleteTokensBatch(ids, activeCtx?.mapId?.() ?? DEFAULT_MAP_ID);
    selectedIds.clear();
    syncSelectionUI();
  });

  bar.querySelector("[data-sel-clear]")?.addEventListener("click", () => clearTokenSelection());
}

export function refreshTokensLayer(map, ctx) {
  activeMap = map;
  activeCtx = ctx;
  clearTokenMarkers();
  if (!map) return;
  const prefs = getViewPrefs();
  if (prefs.showTokens === false) {
    clearTokenSelection();
    return;
  }
  const mapId = ctx.mapId();
  const list = peekMapSlice("tokens", mapId).filter(isVisibleToUser);

  for (const tok of list) {
    if (isPointFoggedForUser(tok.lng, tok.lat, mapId)) continue;
    const isGroup = !!tok.isGroup;
    const actor = !isGroup && tok.actorUuid ? fromUuidSync(tok.actorUuid) : null;
    const resolvedMembers = isGroup ? resolveGroupMembers(tok) : [];
    const name = isGroup ? (tok.name || "Группа") : (actor?.name || tok.name || "Фишка");
    const img = isGroup ? (tok.img || "") : (actor?.img || tok.img || "icons/svg/mystery-man.svg");
    const kind = isGroup ? "group" : (actor?.type || tok.kind || "character");
    const canDrag = canUserMoveToken(tok, game.user);

    const canObserve = a => !!a && (isGM() || !!a.testUserPermission?.(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER));
    let soldiers = 0;
    let besieging = false;
    let showTroops = false;
    if (isGroup) {
      for (const m of resolvedMembers) {
        if (m.actor?.type === "unit" && canObserve(m.actor)) {
          showTroops = true;
          soldiers += Number(m.actor.system?.soldiers) || 0;
          if (m.actor.system?.besieging) besieging = true;
        }
      }
    } else if (kind === "unit" && actor?.type === "unit" && canObserve(actor)) {
      showTroops = true;
      soldiers = Number(actor.system?.soldiers) || 0;
      besieging = !!actor.system?.besieging;
    }

    const record = { ...tok, isGroup, name, img, kind, actor, resolvedMembers, canDrag };
    tokenRecords.set(tok.id, record);

    const el = document.createElement("div");
    el.className = `vm-actor-token${isGroup ? " is-group" : ""}${tok.gmOnly ? " gm-only" : ""}${besieging ? " is-besieging" : ""}${selectedIds.has(tok.id) ? " is-selected" : ""}`;
    el.dataset.kind = kind;
    el.dataset.tokenId = tok.id;
    if (isGroup && tok.color) el.style.setProperty("--grp-color", tok.color);

    const tipMembers = isGroup && resolvedMembers.length
      ? `: ${resolvedMembers.map(m => m.name).join(", ")}`
      : "";
    const extraTip = showTroops ? ` · Бойцов: ${soldiers}${besieging ? " (В осаде)" : ""}` : "";
    el.title = `${name}${isGroup ? ` (${resolvedMembers.length}${tipMembers})` : ""}${tok.party ? " [Отряд]" : ""}${extraTip}${tok.gmOnly ? " [Только ведущему]" : ""}\nShift+клик — выделить несколько`;

    // Единый компактный бейдж (без столкновения флага и счётчика!)
    const badgeHtml = isGroup
      ? `<span class="vm-tok-badge${tok.party ? " is-party" : ""}" title="${tok.party ? "Отряд игроков · " : ""}Участников: ${resolvedMembers.length}">${tok.party ? `<i class="fa-solid fa-flag"></i>` : ""}${resolvedMembers.length}</span>`
      : (tok.party ? `<span class="vm-tok-badge is-party is-dot" title="Отряд игроков"><i class="fa-solid fa-flag"></i></span>` : "");

    el.innerHTML = `
      <span class="vm-tok-body">
        <span class="vm-actor-token-lbl">${escHtml(name)}</span>
        <span class="vm-tok-cluster">
          ${isGroup ? buildGroupMedallionsHtml(tok, resolvedMembers) : `<span class="vm-tok-medallion is-main"><img class="vm-tok-img" src="${escHtml(img)}" alt="${escHtml(name)}"></span>`}
          ${badgeHtml}
          ${showTroops ? `<span class="vm-actor-token-troops" title="Численность воинов"><i class="fa-solid ${besieging ? "fa-fire" : "fa-shield-halved"}"></i>${soldiers}</span>` : ""}
        </span>
        <span class="vm-tok-pin" aria-hidden="true"></span>
      </span>
    `;

    el.addEventListener("click", e => {
      e.stopPropagation();
      if (e.shiftKey || e.ctrlKey || e.metaKey || ctx.getMode?.() === "select-tokens") {
        toggleTokenSelected(tok.id);
        return;
      }
      ctx.onSelectToken?.(record);
    });
    el.addEventListener("dblclick", e => {
      e.stopPropagation();
      if (isGroup) {
        ctx.onSelectToken?.(record);
      } else if (actor?.sheet) {
        actor.sheet.render({ force: true });
      }
    });

    // anchor: "bottom" + subpixelPositioning: true -> фишка стоит НАД точкой карты (не закрывает название города под ней!)
    // и 100% плавно движется с картой без рывков и скачков!
    const marker = new window.maplibregl.Marker({ element: el, draggable: canDrag, anchor: "bottom", subpixelPositioning: true })
      .setLngLat([Number(tok.lng), Number(tok.lat)])
      .addTo(map);

    if (canDrag) {
      let dragOrigin = null;
      let groupDragStart = null;

      marker.on("dragstart", () => {
        dragOrigin = { lng: Number(tok.lng), lat: Number(tok.lat) };
        if (selectedIds.has(tok.id) && selectedIds.size > 1) {
          groupDragStart = [];
          for (const sid of selectedIds) {
            const rec = tokenRecords.get(sid);
            const m = markers.get(sid);
            if (!rec || !m || !rec.canDrag) continue;
            groupDragStart.push({ id: sid, rec, marker: m, lng: Number(rec.lng), lat: Number(rec.lat) });
          }
        } else {
          groupDragStart = null;
        }
      });

      marker.on("drag", () => {
        if (!groupDragStart || !dragOrigin) return;
        const ll = marker.getLngLat();
        const dLng = ll.lng - dragOrigin.lng;
        const dLat = ll.lat - dragOrigin.lat;
        for (const item of groupDragStart) {
          if (item.id === tok.id) continue;
          item.marker.setLngLat([item.lng + dLng, item.lat + dLat]);
        }
      });

      marker.on("dragend", async () => {
        const ll = marker.getLngLat();
        const nextLng = Number(ll.lng.toFixed(4));
        const nextLat = Number(ll.lat.toFixed(4));

        if (groupDragStart && groupDragStart.length > 1 && dragOrigin) {
          const dLng = nextLng - dragOrigin.lng;
          const dLat = nextLat - dragOrigin.lat;
          const moves = groupDragStart.map(item => ({
            tokenId: item.id,
            lng: Number((item.lng + dLng).toFixed(4)),
            lat: Number((item.lat + dLat).toFixed(4))
          }));
          const ok = await moveTokensBatch(moves, mapId);
          if (!ok) {
            for (const item of groupDragStart) item.marker.setLngLat([item.lng, item.lat]);
            return;
          }
          if (isGM()) await syncTokenRealmMeta(moves.map(m => m.tokenId), mapId);
          const partyItem = groupDragStart.find(item => item.rec.party);
          if (partyItem) {
            const realm = findRealmAtPoint(partyItem.lng + dLng, partyItem.lat + dLat, mapId);
            if (realm) await game.vedmak?.continent?.syncRegionFromRealm?.(realm);
          }
          return;
        }

        const ok = await moveToken(tok.id, nextLng, nextLat, mapId);
        if (!ok) {
          marker.setLngLat([tok.lng, tok.lat]);
          return;
        }
        if (isGM()) await syncTokenRealmMeta([tok.id], mapId);
        if (tok.party) {
          const realm = findRealmAtPoint(nextLng, nextLat, mapId);
          if (realm) await game.vedmak?.continent?.syncRegionFromRealm?.(realm);
        }
      });
    }

    markers.set(tok.id, marker);
  }

  syncSelectionUI();
}

/**
 * Выделение фишек рамкой мышкой:
 *  - Shift + ЛКМ (потянуть рамку) работает всегда в режиме просмотра (browse),
 *  - обычный ЛКМ (без Shift) работает в режиме «Рамка фишек» (select-tokens).
 */
export function bindTokenMarqueeSelection(stageEl, map, ctx) {
  activeStageEl = stageEl;
  activeMap = map;
  activeCtx = ctx;
  ensureSelectionBar();

  const signal = ctx?.signal;
  const listenOpts = signal ? { signal } : undefined;

  let boxEl = null;
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let additive = false;
  let baseSelection = new Set();

  const isUiTarget = el => !el || !!el.closest(
    ".vm-sidebar, .vm-sidebar-launcher, .vm-inspector, .vm-modal-backdrop, .vm-ruler-card, .vm-mode-banner, .vm-sel-bar, .vm-compass-rose, .vm-bottom-hud, .vm-scene-pop, .maplibregl-ctrl-group"
  );

  stageEl.addEventListener("mousedown", e => {
    if (e.button !== 0) return;
    if (isUiTarget(e.target)) return;
    const mode = ctx.getMode?.() ?? "browse";
    const wantBox = mode === "select-tokens" || (mode === "browse" && e.shiftKey);
    if (!wantBox) return;
    if (e.target.closest?.(".vm-actor-token") && mode === "browse") return; // Shift+click на токен

    e.preventDefault();
    const rect = stageEl.getBoundingClientRect();
    startX = e.clientX - rect.left;
    startY = e.clientY - rect.top;
    dragging = true;
    additive = e.shiftKey && selectedIds.size > 0 && mode === "select-tokens";
    baseSelection = additive ? new Set(selectedIds) : new Set();

    map.dragPan?.disable?.();

    boxEl = document.createElement("div");
    boxEl.className = "vm-marquee-box";
    boxEl.style.left = `${startX}px`;
    boxEl.style.top = `${startY}px`;
    boxEl.style.width = "0px";
    boxEl.style.height = "0px";
    boxEl.innerHTML = `<span class="vm-marquee-cnt">0</span>`;
    stageEl.appendChild(boxEl);
  }, listenOpts);

  window.addEventListener("mousemove", e => {
    if (!dragging || !boxEl) return;
    const rect = stageEl.getBoundingClientRect();
    const curX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const x0 = Math.min(startX, curX);
    const y0 = Math.min(startY, curY);
    const w = Math.abs(curX - startX);
    const h = Math.abs(curY - startY);

    boxEl.style.left = `${x0}px`;
    boxEl.style.top = `${y0}px`;
    boxEl.style.width = `${w}px`;
    boxEl.style.height = `${h}px`;

    // Сравнение центров маркеров в координатах stageEl
    const canvasRect = map.getCanvas().getBoundingClientRect();
    const offX = canvasRect.left - rect.left;
    const offY = canvasRect.top - rect.top;

    const hitInRect = (rec, x0, y0, w, h, offX, offY) => {
      const pt = map.project([Number(rec.lng), Number(rec.lat)]);
      const sx = pt.x + offX;
      const syPin = pt.y + offY;
      const syCenter = syPin - 22; // центр медальона над остриём булавки
      const inBox = (x, y) => x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;
      return inBox(sx, syPin) || inBox(sx, syCenter);
    };

    const live = new Set(baseSelection);
    for (const [id, rec] of tokenRecords.entries()) {
      if (hitInRect(rec, x0, y0, w, h, offX, offY)) live.add(id);
    }

    for (const [id, marker] of markers.entries()) {
      marker.getElement()?.classList.toggle("is-selected", live.has(id));
    }
    const cntEl = boxEl.querySelector(".vm-marquee-cnt");
    if (cntEl) cntEl.textContent = live.size ? `Фишек: ${live.size}` : "";
  }, listenOpts);

  window.addEventListener("mouseup", e => {
    if (!dragging) return;
    dragging = false;
    const rect = stageEl.getBoundingClientRect();
    const curX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const curY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
    const x0 = Math.min(startX, curX);
    const y0 = Math.min(startY, curY);
    const w = Math.abs(curX - startX);
    const h = Math.abs(curY - startY);

    boxEl?.remove();
    boxEl = null;

    const mode = ctx.getMode?.() ?? "browse";
    if (mode !== "select-tokens") map.dragPan?.enable?.();

    if (w < 6 && h < 6) {
      if (!additive) clearTokenSelection();
      return;
    }

    const canvasRect = map.getCanvas().getBoundingClientRect();
    const offX = canvasRect.left - rect.left;
    const offY = canvasRect.top - rect.top;

    const next = new Set(baseSelection);
    for (const [id, rec] of tokenRecords.entries()) {
      const pt = map.project([Number(rec.lng), Number(rec.lat)]);
      const sx = pt.x + offX;
      const syPin = pt.y + offY;
      const syCenter = syPin - 22;
      const inBox = (x, y) => x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;
      if (inBox(sx, syPin) || inBox(sx, syCenter)) next.add(id);
    }

    justBoxSelectedUntil = Date.now() + 200;
    selectedIds.clear();
    for (const id of next) selectedIds.add(id);
    syncSelectionUI();
  }, listenOpts);

  signal?.addEventListener("abort", () => {
    dragging = false;
    boxEl?.remove();
    boxEl = null;
  }, { once: true });
}

/** Подключает HTML5 drag-and-drop актёров из Foundry прямо на холст карты или прямо в существующую группу. */
export function bindActorDropToMap(stageEl, map, ctx) {
  const signal = ctx?.signal;
  const listenOpts = signal ? { signal } : undefined;
  stageEl.addEventListener("dragover", e => {
    if (!isGM()) return;
    e.preventDefault();
  }, listenOpts);

  stageEl.addEventListener("drop", async e => {
    if (!isGM()) return;
    let data = null;
    try {
      const raw = e.dataTransfer?.getData("text/plain");
      if (raw) data = JSON.parse(raw);
    } catch { return; }
    if (!data || data.type !== "Actor" || !data.uuid) return;

    e.preventDefault();
    const actor = await fromUuid(data.uuid);
    if (!actor) return;

    // Если бросили прямо поверх существующей группы — добавляем участника в неё!
    const grpEl = e.target?.closest?.(".vm-actor-token.is-group");
    if (grpEl?.dataset?.tokenId) {
      const grp = await addMemberToGroup(grpEl.dataset.tokenId, {
        member: {
          actorUuid: actor.uuid,
          name: actor.name,
          img: actor.img,
          kind: actor.type,
          party: actor.type === "character" && actor.hasPlayerOwner,
          gmOnly: actor.type === "monster"
        }
      }, ctx.mapId());
      if (grp) ui.notifications?.info?.(`«${actor.name}» добавлен в группу «${grp.name}».`);
      return;
    }

    const rect = map.getCanvas().getBoundingClientRect();
    const ll = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
    const lng = Number(ll.lng.toFixed(4));
    const lat = Number(ll.lat.toFixed(4));
    const isParty = actor.type === "character" && actor.hasPlayerOwner;
    const mapId = ctx.mapId();
    const created = await upsertToken({
      actorUuid: actor.uuid,
      name: actor.name,
      img: actor.img,
      kind: actor.type,
      lng,
      lat,
      party: isParty,
      gmOnly: actor.type === "monster"
    }, mapId);
    if (created?.id) await syncTokenRealmMeta([created.id], mapId);
    if (isParty) {
      const realm = findRealmAtPoint(lng, lat, mapId);
      if (realm) await game.vedmak?.continent?.syncRegionFromRealm?.(realm);
    }
    ui.notifications?.info?.(`Фишка «${actor.name}» размещена на карте Континента.`);
  }, listenOpts);
}

export { upsertToken, deleteToken, groupTokens, ungroupToken };
