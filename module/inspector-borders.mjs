/**
 * inspector-borders.mjs — часть инспектора карты (inspector.mjs). Провинции, области и линии границ: карточки, окна правки и менеджер границ.
 */

import {
  isGM, escHtml, pathLengthKm, getMapSlice, getViewPrefs, setViewPrefs, emitMapPing, getBorderPalette,
  setBorderPalette, resetBorderPalette, patchRealmOverride, resetRealmOverride, upsertCustomRealm, deleteCustomRealm,
  deleteRealm, patchEdgeOverride, resetEdgeOverride, upsertCustomEdge, deleteCustomEdge, resetAllBordersToCanon
} from "./store.mjs";
import { getAllVisiblePlaces, atlasSpriteStyle } from "./places.mjs";
import {
  BLOCS, BORDER_TIERS, BORDER_STYLES, getCanonicalRealms, getEffectiveRealm, getEffectiveEdge, heraldryUrl,
  getHeraldrySprite, getHeraldryCatalog
} from "./realms.mjs";
import { normHex, renderColorPickerHTML, bindColorPickers, getPickedColor, setPickedColor, clampWidth, renderWidthPickerHTML, bindWidthPickers, getPickedWidth } from "./inspector-ui.mjs";
import { queryWarStateAt } from "./war-zones.mjs";

const FALLBACK_STANDINGS_3 = {
  "-3": { label: "Вражда",          tone: "bad"  },
  "-2": { label: "Неприязнь",       tone: "bad"  },
  "-1": { label: "Недоверие",       tone: "warn" },
  "0":  { label: "Нейтралитет",     tone: "neu"  },
  "1":  { label: "Уважение",        tone: "good" },
  "2":  { label: "Покровительство", tone: "good" },
  "3":  { label: "Союзники",        tone: "gold" }
};
const S3_TO_S100 = { "-3": -75, "-2": -35, "-1": -15, "0": 0, "1": 15, "2": 35, "3": 75 };

function canOpenMapHunt() {
  if (typeof game.vedmak?.continent?.openMapHuntDialog !== "function") return false;
  try { return Boolean(game.settings?.get?.("vedmak", "huntersPath")); } catch { return false; }
}

function resolveActorFactionStanding(fac, actor, contractsApi) {
  if (typeof contractsApi?.effectiveStandingInfo === "function") {
    return contractsApi.effectiveStandingInfo(fac, actor);
  }
  const raw = actor?.system?.factionStandings?.[fac.id] ?? {};
  let dipOn = false;
  try { dipOn = Boolean(game.settings?.get?.("vedmak", "diplomatsLedger")); } catch { dipOn = false; }
  const s3 = Math.max(-3, Math.min(3, Math.round(Number(raw.standing) || 0)));
  if (dipOn) {
    const has100 = raw.standing100 !== undefined && raw.standing100 !== null && Number.isFinite(Number(raw.standing100));
    const val = has100
      ? Math.max(-100, Math.min(100, Math.round(Number(raw.standing100))))
      : (S3_TO_S100[String(s3)] ?? 0);
    const info = val <= -51 ? { label: "Заклятый враг", tone: "bad" }
      : val <= -11 ? { label: "Неприязнь", tone: "warn" }
      : val <= 10 ? { label: "Нейтралитет", tone: "neu" }
      : val <= 50 ? { label: "Союзник", tone: "good" }
      : { label: "Поборник", tone: "gold" };
    return { value: val, signed: val > 0 ? `+${val}` : String(val), info, diplomat: true };
  }
  const info = typeof contractsApi?.standingInfo === "function"
    ? contractsApi.standingInfo(s3)
    : (FALLBACK_STANDINGS_3[String(s3)] ?? FALLBACK_STANDINGS_3["0"]);
  return { value: s3, signed: s3 > 0 ? `+${s3}` : String(s3), info, diplomat: false };
}

function collectHeroFactionStandings(fac, contractsApi) {
  if (!fac) return [];
  const allActors = [...(game.actors ?? [])];
  let heroes = [];
  if (isGM()) {
    heroes = allActors.filter(a => a.type === "character" && a.hasPlayerOwner);
  } else {
    const owned = allActors.filter(a => a.type === "character" && a.isOwner);
    const primary = game.user?.character?.type === "character" ? game.user.character : null;
    if (primary) {
      heroes = [primary, ...owned.filter(a => a.id !== primary.id)];
    } else {
      heroes = owned;
    }
  }
  return heroes.map(actor => ({
    actor,
    eff: resolveActorFactionStanding(fac, actor, contractsApi)
  }));
}

/** Добавить в общий объект инспектора ins функции этой части (их зовут ядро и другие части). */
export function installBorders(ins) {
  const { inspectorEl, ctx, closeInspector, openModal } = ins;

  function showRealm(realm) {
    if (!realm) return closeInspector();
    ins.current = { type: "realm", id: realm.id };
    const mapId = ctx.mapId();
    const blocInfo = BLOCS[realm.bloc] ?? BLOCS.neutral;

    const crestId = realm.herald || realm.id;
    const crestSp = getHeraldrySprite(crestId);
    const crestUrl = heraldryUrl(crestId);
    const ring0 = realm.coords?.[0]?.[0] || realm.canonicalRing?.[0] || [0, 0];
    const centerLng = Number(realm.label_lng ?? ring0[0]) || 0;
    const centerLat = Number(realm.label_lat ?? ring0[1]) || 0;

    // Ключевые города края (до 6 самых значимых поселений, клик перелетает к городу!)
    const realmPlaces = getAllVisiblePlaces(mapId)
      .filter(p => !p.personal && p.realm === realm.id)
      .sort((a, b) => (Number(a.tier) || 3) - (Number(b.tier) || 3) || a.ru.localeCompare(b.ru, "ru"))
      .slice(0, 6);

    // Живая личная репутация героев из Доски фракций системы vedmak (поддержка шкалы −3..+3 и Книги дипломата −100..+100)
    const realmToFaction = {
      temeria: "temeria", redania: "redania", nilfgaard: "nilfgaard", novigrad: "novigrad",
      skellige: "skellige", toussaint: "toussaint", mahakam: "mahakam", dol_blathanna: "scoiatael", brokilon: "scoiatael"
    };
    const contractsApi = game.vedmak?.contracts;
    const facList = contractsApi?.factions ? contractsApi.factions() : [];
    const fallbackFacId = realmToFaction[realm.id] || "";
    const fac = facList.find(f => f.id === realm.id && (isGM() || f.visible))
      ?? (fallbackFacId ? facList.find(f => f.id === fallbackFacId && (isGM() || f.visible)) : null)
      ?? null;
    const heroStandings = collectHeroFactionStandings(fac, contractsApi);
    const hasStandings = heroStandings.length > 0;
    const showHunt = canOpenMapHunt();
    const realmWarState = queryWarStateAt({ realmId: realm.id, mapId });
    const realmWantedHtml = (() => {
      let enabled = false;
      try { enabled = Boolean(game.settings?.get?.("vedmak", "wantedHeat")); } catch { return ""; }
      if (!enabled) return "";
      const wKey = game.vedmak?.continent?.wantedRegionForRealm?.(realm) ?? "";
      if (!wKey) return "";
      const gm = isGM();
      const hits = [];
      for (const a of game.actors ?? []) {
        if (a.type !== "character" || !a.hasPlayerOwner) continue;
        if (!gm && !a.isOwner) continue;
        const heat = Math.max(0, Math.min(5, Math.round((Number(a.system?.wanted?.[wKey]?.heat ?? 0)) * 2) / 2));
        if (heat >= 0.5) hits.push({ name: a.name, heat, level: Math.floor(heat) });
      }
      if (!hits.length) return "";
      hits.sort((a, b) => b.heat - a.heat || a.name.localeCompare(b.name, "ru"));
      return `
        <div class="vm-section">
          <div class="vm-section-title">
            <span>Личный розыск в крае</span>
            <button type="button" class="vm-btn vm-btn-xs gold" data-rlm-wanted="${escHtml(wKey)}"><i class="fa-solid fa-fire"></i> Розыск</button>
          </div>
          <div class="vm-rep-pills">
            ${hits.map(h => `<span class="vm-rep-pill ${h.level >= 3 ? "t-bad" : h.level >= 1 ? "t-warn" : "t-neu"}">${escHtml(h.name)}: <b>Ур. ${h.level} (${h.heat})</b></span>`).join("")}
          </div>
        </div>
      `;
    })();

    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        ${crestSp
          ? `<div class="vm-ins-thumb is-crest"><span class="vm-stamp-sprite" style="${atlasSpriteStyle(crestSp)}" aria-hidden="true"></span></div>`
          : (crestUrl
            ? `<div class="vm-ins-thumb is-crest"><img src="${escHtml(crestUrl)}" loading="lazy" decoding="async" alt=""></div>`
            : `<div class="vm-ins-thumb" style="background:${escHtml(realm.color || blocInfo.color)};opacity:.9"><i class="fa-solid fa-crown" style="font-size:22px;color:#fff;text-shadow:0 2px 6px #000"></i></div>`)}
        <div class="vm-ins-title">
          <h3>${escHtml(realm.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge is-bloc" style="--bloc-c:${escHtml(realm.color || blocInfo.color)}">${escHtml(blocInfo.label)}</span>
            ${realmWarState?.active ? `<span class="vm-badge vm-badge-war" title="${escHtml(realmWarState.label)}"><i class="fa-solid fa-khanda"></i> ${escHtml(realmWarState.label)}</span>` : ""}
            ${realm.custom ? `<span class="vm-badge">Область кампании</span>` : ""}
            ${realm.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${(realm.ruler || hasStandings) ? `
          <div class="vm-ins-kv${realm.ruler && hasStandings ? " cols-2" : ""}">
            ${realm.ruler ? `<div class="vm-ins-kv-cell"><small>Правитель</small><b>${escHtml(realm.ruler)}</b></div>` : ""}
            ${hasStandings ? `
              <div class="vm-ins-kv-cell">
                <small>Отношение к героям</small>
                <div class="vm-rep-pills">
                  ${heroStandings.map(({ actor, eff }) => `<span class="vm-rep-pill t-${escHtml(eff.info.tone)}" title="${escHtml(`${actor.name}: ${eff.info.label} (${eff.signed})`)}">${escHtml(actor.name)}: <b>${escHtml(eff.signed)}</b></span>`).join("")}
                </div>
              </div>
            ` : ""}
          </div>
        ` : ""}
        ${realm.desc ? `
          <div class="vm-ins-parch">
            <div class="vm-ins-parch-cap">Сведения о крае</div>
            <p class="vm-ins-parch-txt">${escHtml(realm.desc)}</p>
          </div>
        ` : ""}
        ${realmWantedHtml}
        ${realmPlaces.length ? `
          <div class="vm-section">
            <div class="vm-section-title">Ключевые места края</div>
            <div class="vm-ins-chips">
              ${realmPlaces.map(p => `<button type="button" class="vm-ins-chip" data-rlm-place="${escHtml(p.id)}"><i class="fa-solid fa-chess-rook"></i> ${escHtml(p.ru)}</button>`).join("")}
            </div>
          </div>
        ` : ""}
        <div class="vm-ins-actbar">
          ${game.vedmak?.continent?.openMapForageDialog ? `<button type="button" class="vm-btn gold active" data-rlm-forage><i class="fa-solid fa-leaf"></i> Искать травы и минералы</button>` : ""}
          ${showHunt ? `<button type="button" class="vm-btn gold" data-rlm-hunt title="Охота и рыбалка («Путь охотника») в этом крае"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>` : ""}
          <button type="button" class="vm-btn" data-rlm-ping title="Поставить пинг на край (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
          ${fac && game.vedmak?.contracts?.open ? `<button type="button" class="vm-btn" data-rlm-fac title="Открыть фракцию на Доске заказов"><i class="fa-solid fa-shield-halved"></i> Фракция</button>` : ""}
          ${isGM() ? `<button type="button" class="vm-btn gold" data-rlm-snapshot title="Сделать состаренный снимок карты края в свиток или раздатку"><i class="fa-solid fa-camera-retro"></i> Снимок края</button>` : ""}
        </div>
        ${isGM() && realm.gmNotes ? `<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${escHtml(realm.gmNotes)}</div></div>` : ""}
        ${isGM() ? `
          <details class="vm-ins-gm-fold">
            <summary><i class="fa-solid fa-hammer"></i> Редактор владения и границ <i class="fa-solid fa-chevron-down vm-fold-chev"></i></summary>
            <div class="vm-ins-gm-body">
              <div class="vm-field">
                <label>Сторона / блок (автопересчёт фронта)</label>
                <select data-rlm-bloc>
                  ${Object.entries(BLOCS).map(([k, v]) => `<option value="${k}" ${k === realm.bloc ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-row2">
                ${renderColorPickerHTML("rlmFill", "Цвет заливки области", realm.color || blocInfo.color, false)}
                <div class="vm-field">
                  <label>Правитель</label>
                  <input type="text" data-rlm-ruler value="${escHtml(realm.ruler || "")}">
                </div>
              </div>
              ${realm.custom
                ? `
                  ${renderColorPickerHTML("rlmBorder", "Цвет границы области (любой)", realm.borderColor || realm.color || "#c8bca0", true)}
                  ${renderWidthPickerHTML("rlmBorderW", "Толщина границы области (0.3 – 8)", realm.borderWidth || 1.4)}
                `
                : `
                  <label class="vm-check"><input type="checkbox" data-rlm-usebcol ${realm.useBorderColor ? "checked" : ""}> Задать свой цвет и толщину границ этой державы</label>
                  <div data-rlm-bcol-box style="${realm.useBorderColor ? "" : "display:none"}">
                    ${renderColorPickerHTML("rlmBorder", "Цвет границы державы (любой)", realm.borderColor || realm.color || "#c8bca0", true)}
                    ${renderWidthPickerHTML("rlmBorderW", "Толщина границы державы (0.3 – 8)", realm.borderWidth || 1.4)}
                  </div>
                `}
              <div class="vm-field">
                <label>Название</label>
                <input type="text" data-rlm-name value="${escHtml(realm.ru || "")}">
              </div>
              <div class="vm-field">
                <label>Описание</label>
                <textarea rows="2" data-rlm-desc>${escHtml(realm.desc || "")}</textarea>
              </div>
              <div class="vm-field">
                <label>Секреты ведущего</label>
                <textarea rows="2" data-rlm-gm>${escHtml(realm.gmNotes || "")}</textarea>
              </div>
              <label class="vm-check"><input type="checkbox" data-rlm-hidefill ${realm.hideFill ? "checked" : ""}> Скрыть заливку / отмывку области</label>
              <label class="vm-check"><input type="checkbox" data-rlm-hidelbl ${realm.hideLabel ? "checked" : ""}> Скрыть название области на карте</label>
              <label class="vm-check"><input type="checkbox" data-rlm-gmonly ${realm.gmOnly ? "checked" : ""}> Скрыть область от игроков (только ведущему)</label>
              <div class="vm-link-row">
                <button type="button" class="vm-btn gold active" data-rlm-save><i class="fa-solid fa-check"></i> Применить</button>
                <button type="button" class="vm-btn" data-rlm-reshape title="Перетаскивать, добавлять и удалять вершины контура на карте"><i class="fa-solid fa-bezier-curve"></i> Править контур</button>
                ${!realm.custom ? `<button type="button" class="vm-btn" data-rlm-reset><i class="fa-solid fa-rotate-left"></i> Канон 1272</button>` : ""}
                <button type="button" class="vm-btn danger" data-rlm-del><i class="fa-solid fa-trash"></i> ${realm.custom ? "Удалить" : "Скрыть область"}</button>
              </div>
            </div>
          </details>
        ` : ""}
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;
    inspectorEl.querySelector("[data-rlm-wanted]")?.addEventListener("click", ev => {
      game.vedmak?.contracts?.open?.({ tab: "wanted", region: ev.currentTarget.dataset.rlmWanted });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-rlm-forage]")?.addEventListener("click", () => {
      game.vedmak?.continent?.openMapForageDialog?.({
        lng: centerLng,
        lat: centerLat,
        realmId: realm.id || "",
        realmName: realm.ru || ""
      });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-rlm-hunt]")?.addEventListener("click", () => {
      const realmId = realm.id || "";
      const biomeKey = game.vedmak?.continent?.detectContinentBiome?.(centerLng, centerLat, realmId) || "";
      game.vedmak?.continent?.openMapHuntDialog?.({
        lng: centerLng,
        lat: centerLat,
        biomeKey,
        biome: biomeKey,
        realmId,
        realmName: realm.ru || "",
        placeName: ""
      });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-rlm-ping]")?.addEventListener("click", e => {
      emitMapPing({ lng: centerLng, lat: centerLat, mapId, pull: isGM() && e.shiftKey });
    });
    inspectorEl.querySelector("[data-rlm-fac]")?.addEventListener("click", () => {
      if (fac) game.vedmak?.contracts?.open?.({ factionId: fac.id });
    });
    inspectorEl.querySelector("[data-rlm-snapshot]")?.addEventListener("click", () => {
      ctx.captureSnapshot?.({ title: realm.ru, subtitle: blocInfo.label });
    });
    for (const btn of inspectorEl.querySelectorAll("[data-rlm-place]")) {
      btn.onclick = () => {
        const p = realmPlaces.find(x => x.id === btn.dataset.rlmPlace);
        if (!p) return;
        ctx.getMap?.()?.flyTo?.({ center: [p.lng, p.lat], zoom: Math.max(ctx.getMap?.()?.getZoom?.() ?? 6.2, 6.8), duration: 650 });
        ins.showPlace(p);
      };
    }

    bindColorPickers(inspectorEl);
    bindWidthPickers(inspectorEl);
    const blocSel = inspectorEl.querySelector("[data-rlm-bloc]");
    const useBColChk = inspectorEl.querySelector("[data-rlm-usebcol]");
    const bColBox = inspectorEl.querySelector("[data-rlm-bcol-box]");
    useBColChk?.addEventListener("change", () => {
      if (bColBox) bColBox.style.display = useBColChk.checked ? "" : "none";
    });
    blocSel?.addEventListener("change", () => {
      if (BLOCS[blocSel.value]) setPickedColor(inspectorEl, "rlmFill", BLOCS[blocSel.value].color);
    });

    inspectorEl.querySelector("[data-rlm-save]")?.addEventListener("click", async () => {
      const fillCol = getPickedColor(inspectorEl, "rlmFill", realm.color || blocInfo.color);
      const borderCol = getPickedColor(inspectorEl, "rlmBorder", realm.borderColor || fillCol);
      const borderWid = getPickedWidth(inspectorEl, "rlmBorderW", realm.borderWidth || 1.4);
      const patch = {
        ru: inspectorEl.querySelector("[data-rlm-name]").value.trim() || realm.ru,
        bloc: blocSel.value,
        color: fillCol,
        borderColor: borderCol,
        borderWidth: borderWid,
        useBorderColor: realm.custom ? true : !!useBColChk?.checked,
        ruler: inspectorEl.querySelector("[data-rlm-ruler]").value.trim(),
        desc: inspectorEl.querySelector("[data-rlm-desc]").value.trim(),
        gmNotes: inspectorEl.querySelector("[data-rlm-gm]").value.trim(),
        hideFill: !!inspectorEl.querySelector("[data-rlm-hidefill]")?.checked,
        hideLabel: !!inspectorEl.querySelector("[data-rlm-hidelbl]")?.checked,
        gmOnly: !!inspectorEl.querySelector("[data-rlm-gmonly]")?.checked
      };
      if (realm.custom) {
        await upsertCustomRealm({ ...realm, ...patch }, mapId);
      } else {
        await patchRealmOverride(realm.id, patch, mapId);
        await setViewPrefs({ bordersMode: "campaign" });
      }
      ui.notifications?.info?.(`Область «${patch.ru}» обновлена — границы и фронт пересчитаны.`);
      showRealm(getEffectiveRealm(realm.id, "campaign", mapId) ?? { ...realm, ...patch });
    });

    inspectorEl.querySelector("[data-rlm-reshape]")?.addEventListener("click", () => {
      const baseRing = realm.rawCoords?.[0] || realm.coords?.[0] || realm.canonicalRing || [];
      if (baseRing.length < 3) {
        ui.notifications?.warn?.("У этой области нет редактируемого контура.");
        return;
      }
      ctx.editGeometry?.({
        coords: baseRing,
        closed: true,
        smooth: realm.smooth !== false,
        label: realm.ru,
        onSave: async ({ coords, rawCoords, smooth }) => {
          if (realm.custom) {
            await upsertCustomRealm({ ...realm, coords, rawCoords, smooth }, mapId);
          } else {
            await patchRealmOverride(realm.id, { coords, rawCoords, smooth }, mapId);
            await setViewPrefs({ bordersMode: "campaign" });
          }
          ui.notifications?.info?.(`Контур области «${realm.ru}» обновлён.`);
          const updated = getEffectiveRealm(realm.id, "campaign", mapId);
          if (updated) showRealm(updated);
        }
      });
    });

    inspectorEl.querySelector("[data-rlm-reset]")?.addEventListener("click", async () => {
      await resetRealmOverride(realm.id, mapId);
      closeInspector();
    });

    inspectorEl.querySelector("[data-rlm-del]")?.addEventListener("click", async () => {
      if (!realm.custom) await setViewPrefs({ bordersMode: "campaign" });
      await deleteRealm(realm.id, !!realm.custom, mapId);
      closeInspector();
    });
  }

  function showBorderEdge(edge) {
    if (!edge) return closeInspector();
    ins.current = { type: "edge", id: edge.id };
    const mapId = ctx.mapId();
    const tierKey = edge.border_tier || "kingdom";
    const tierDef = BORDER_TIERS[tierKey] ?? BORDER_TIERS.kingdom;
    const styleKey = edge.style || tierDef.defaultStyle;
    const pts = edge.coords || edge.canonicalCoords || [];
    const km = Math.round(pathLengthKm(pts));

    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${escHtml(edge.color || tierDef.defaultColor)}">
          <i class="fa-solid fa-grip-lines" style="font-size:20px;color:${escHtml(edge.color || tierDef.defaultColor)}"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${escHtml(edge.ru || "Граница")}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${escHtml(tierDef.label)}</span>
            ${km > 0 ? `<span class="vm-badge">${km} км</span>` : ""}
            ${edge.custom ? `<span class="vm-badge">Граница ГМ</span>` : ""}
            ${edge.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${edge.desc ? `<div class="vm-section"><div class="vm-section-title">Описание рубежа</div><p class="vm-desc">${escHtml(edge.desc)}</p></div>` : ""}
        ${isGM() ? `
          <div class="vm-section">
            <div class="vm-section-title">Редактор границы</div>
            <div class="vm-field">
              <label>Название рубежа</label>
              <input type="text" data-edg-name value="${escHtml(edge.ru || "")}">
            </div>
            <div class="vm-row2">
              <div class="vm-field">
                <label>Ранг рубежа</label>
                <select data-edg-tier>
                  ${Object.entries(BORDER_TIERS).map(([k, v]) => `<option value="${k}" ${k === tierKey ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-field">
                <label>Начертание линии</label>
                <select data-edg-style>
                  ${Object.entries(BORDER_STYLES).map(([k, v]) => `<option value="${k}" ${k === styleKey ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
                </select>
              </div>
            </div>
            ${renderColorPickerHTML("edgMain", "Цвет границы (любой #HEX или палитра)", edge.color || tierDef.defaultColor, true)}
            <div data-edg-accent-box style="${styleKey === "frontline" ? "" : "display:none"}">
              ${renderColorPickerHTML("edgAccent", "Доп. цвет пунктира линии фронта", edge.accentColor || "#cfa86e", false)}
            </div>
            ${renderWidthPickerHTML("edgW", "Толщина границы (0.3 – 8)", edge.width || 1.4)}
            <div class="vm-field">
              <label>Непрозрачность (${Math.round((Number(edge.opacity ?? 0.70)) * 100)}%)</label>
              <input type="range" min="0.15" max="1.0" step="0.05" data-edg-opacity value="${Number(edge.opacity ?? 0.70)}">
            </div>
            <div class="vm-field">
              <label>Описание / заметка</label>
              <textarea rows="2" data-edg-desc>${escHtml(edge.desc || "")}</textarea>
            </div>
            <label class="vm-check"><input type="checkbox" data-edg-gmonly ${edge.gmOnly ? "checked" : ""}> Скрыть границу от игроков (только ведущему)</label>
            <div class="vm-link-row">
              <button type="button" class="vm-btn gold active" data-edg-save><i class="fa-solid fa-check"></i> Применить</button>
              <button type="button" class="vm-btn" data-edg-reshape title="Перетаскивать, добавлять и удалять точки линии на карте"><i class="fa-solid fa-bezier-curve"></i> Править линию</button>
              ${!edge.custom ? `<button type="button" class="vm-btn" data-edg-reset><i class="fa-solid fa-rotate-left"></i> Канон 1272</button>` : ""}
              <button type="button" class="vm-btn danger" data-edg-del><i class="fa-solid fa-trash"></i> ${edge.custom ? "Удалить границу" : "Скрыть границу"}</button>
            </div>
          </div>
        ` : ""}
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;
    inspectorEl.querySelector("[data-rlm-wanted]")?.addEventListener("click", ev => {
      game.vedmak?.contracts?.open?.({ tab: "wanted", region: ev.currentTarget.dataset.rlmWanted });
      ctx.closeCurtain?.();
    });

    let colorTouched = !!(edge.custom || edge.hasCustomColor);
    bindColorPickers(inspectorEl, key => { if (key === "edgMain") colorTouched = true; });
    bindWidthPickers(inspectorEl);
    const tierSel = inspectorEl.querySelector("[data-edg-tier]");
    const styleSel = inspectorEl.querySelector("[data-edg-style]");
    const accentBox = inspectorEl.querySelector("[data-edg-accent-box]");
    const opRange = inspectorEl.querySelector("[data-edg-opacity]");
    opRange?.addEventListener("input", () => {
      const lbl = opRange.closest(".vm-field")?.querySelector("label");
      if (lbl) lbl.textContent = `Непрозрачность (${Math.round(Number(opRange.value) * 100)}%)`;
    });
    styleSel?.addEventListener("change", () => {
      if (accentBox) accentBox.style.display = styleSel.value === "frontline" ? "" : "none";
    });
    tierSel?.addEventListener("change", () => {
      const td = BORDER_TIERS[tierSel.value];
      if (td) {
        styleSel.value = td.defaultStyle;
        if (accentBox) accentBox.style.display = styleSel.value === "frontline" ? "" : "none";
        if (!colorTouched && tierSel.value !== "custom") {
          setPickedColor(inspectorEl, "edgMain", td.defaultColor);
        }
      }
    });

    inspectorEl.querySelector("[data-edg-save]")?.addEventListener("click", async () => {
      const patch = {
        ru: inspectorEl.querySelector("[data-edg-name]").value.trim() || edge.ru || "Граница",
        border_tier: tierSel.value,
        style: styleSel.value,
        color: getPickedColor(inspectorEl, "edgMain", edge.color || tierDef.defaultColor),
        accentColor: getPickedColor(inspectorEl, "edgAccent", edge.accentColor || "#cfa86e"),
        opacity: Math.max(0.15, Math.min(1.0, Number(opRange?.value ?? 0.70))),
        width: getPickedWidth(inspectorEl, "edgW", edge.width || 1.4),
        desc: inspectorEl.querySelector("[data-edg-desc]").value.trim(),
        gmOnly: !!inspectorEl.querySelector("[data-edg-gmonly]")?.checked
      };
      if (edge.custom) {
        await upsertCustomEdge({ ...edge, ...patch }, mapId);
      } else {
        await patchEdgeOverride(edge.id, patch, mapId);
        await setViewPrefs({ bordersMode: "campaign" });
      }
      ui.notifications?.info?.(`Граница «${patch.ru}» обновлена.`);
      const updated = getEffectiveEdge(edge.id, "campaign", mapId);
      if (updated) showBorderEdge(updated);
    });

    inspectorEl.querySelector("[data-edg-reshape]")?.addEventListener("click", () => {
      const basePts = edge.rawCoords || edge.coords || edge.canonicalCoords || [];
      if (basePts.length < 2) {
        ui.notifications?.warn?.("У этой границы нет редактируемых вершин.");
        return;
      }
      ctx.editGeometry?.({
        coords: basePts,
        closed: false,
        smooth: edge.smooth !== false,
        label: edge.ru || "Граница",
        onSave: async ({ coords, rawCoords, smooth }) => {
          if (edge.custom) {
            await upsertCustomEdge({ ...edge, coords, rawCoords, smooth }, mapId);
          } else {
            await patchEdgeOverride(edge.id, { coords, rawCoords, smooth }, mapId);
            await setViewPrefs({ bordersMode: "campaign" });
          }
          ui.notifications?.info?.(`Геометрия границы «${edge.ru || edge.id}» сохранена.`);
          const updated = getEffectiveEdge(edge.id, "campaign", mapId);
          if (updated) showBorderEdge(updated);
        }
      });
    });

    inspectorEl.querySelector("[data-edg-reset]")?.addEventListener("click", async () => {
      await resetEdgeOverride(edge.id, mapId);
      closeInspector();
    });

    inspectorEl.querySelector("[data-edg-del]")?.addEventListener("click", async () => {
      if (edge.custom) {
        await deleteCustomEdge(edge.id, mapId);
      } else {
        await patchEdgeOverride(edge.id, { deleted: true }, mapId);
        await setViewPrefs({ bordersMode: "campaign" });
      }
      closeInspector();
      ui.notifications?.info?.("Граница скрыта / удалена (восстановить можно через «Границы»).");
    });
  }

  function openCustomRealmModal({ realm = null, coords = null } = {}) {
    const initFill = realm?.color || "#8c5c42";
    const initBorder = realm?.borderColor || "#e8c06c";
    const initHerald = realm?.herald || "";
    const heralds = getHeraldryCatalog();
    const body = `
      <div class="vm-row2">
        <div class="vm-field"><label>Название области</label><input type="text" name="ru" value="${escHtml(realm?.ru || "")}" placeholder="Баронство / марка"></div>
        <div class="vm-field">
          <label>Блок / принадлежность</label>
          <select name="bloc">${Object.entries(BLOCS).map(([k, v]) => `<option value="${k}" ${(realm?.bloc || "custom") === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row2">
        ${renderColorPickerHTML("crFill", "Цвет ленты границы", initFill, false)}
        ${renderColorPickerHTML("crBorder", "Цвет контура границы", initBorder, true)}
      </div>
      ${renderWidthPickerHTML("crBorderW", "Толщина контура области (0.3 – 8)", realm?.borderWidth || 1.4)}
      <div class="vm-row2">
        <div class="vm-field">
          <label>Контур границы</label>
          <select name="borderStyle">
            <option value="dashed" ${(realm?.borderStyle || "dashed") === "dashed" ? "selected" : ""}>Штриховой</option>
            <option value="dotted" ${realm?.borderStyle === "dotted" ? "selected" : ""}>Пунктирный</option>
            <option value="solid" ${realm?.borderStyle === "solid" ? "selected" : ""}>Сплошной</option>
            <option value="none" ${realm?.borderStyle === "none" ? "selected" : ""}>Только цветная лента</option>
          </select>
        </div>
        <div class="vm-field"><label>Правитель</label><input type="text" name="ruler" value="${escHtml(realm?.ruler || "")}"></div>
      </div>
      <div class="vm-field">
        <label>Гербовый щит области (из 33 гербов Континента)</label>
        <div style="display:flex;align-items:center;gap:10px">
          <div class="vm-ins-thumb is-crest" style="width:44px;height:44px;flex:none" data-cr-herald-prev>
            ${initHerald && getHeraldrySprite(initHerald)
              ? `<span class="vm-stamp-sprite" style="${atlasSpriteStyle(getHeraldrySprite(initHerald))}" aria-hidden="true"></span>`
              : (initHerald && heraldryUrl(initHerald) ? `<img src="${escHtml(heraldryUrl(initHerald))}" loading="lazy" decoding="async" alt="">` : `<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>`)}
          </div>
          <select name="herald" style="flex:1">
            <option value="">— Без герба —</option>
            ${heralds.map(h => `<option value="${escHtml(h.id)}" ${initHerald === h.id ? "selected" : ""}>${escHtml(h.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-field"><label>Описание</label><textarea name="desc" rows="2">${escHtml(realm?.desc || "")}</textarea></div>
      <div class="vm-field"><label>Секреты ведущего</label><textarea name="gmNotes" rows="2">${escHtml(realm?.gmNotes || "")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="smooth" ${realm?.smooth !== false ? "checked" : ""}> Плавные сглаженные границы (без острых углов)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${realm?.gmOnly ? "checked" : ""}> Скрыть область от игроков</label>
    `;
    openModal(realm ? `Область: ${realm.ru}` : "Новая область на карте", body, (root, done) => {
      bindColorPickers(root);
      bindWidthPickers(root);
      const hSel = root.querySelector('[name="herald"]');
      const hPrev = root.querySelector("[data-cr-herald-prev]");
      if (hSel && hPrev) {
        hSel.onchange = () => {
          const sp = getHeraldrySprite(hSel.value);
          const u = heraldryUrl(hSel.value);
          hPrev.innerHTML = sp
            ? `<span class="vm-stamp-sprite" style="${atlasSpriteStyle(sp)}" aria-hidden="true"></span>`
            : (u ? `<img src="${escHtml(u)}" loading="lazy" decoding="async" alt="">` : `<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>`);
        };
      }
      root.querySelector("[data-m-save]").onclick = async () => {
        const v = n => root.querySelector(`[name="${n}"]`)?.value ?? "";
        if (getViewPrefs().bordersMode === "off") await setViewPrefs({ bordersMode: "campaign", showCustomBorders: true });
        const fillCol = getPickedColor(root, "crFill", initFill);
        const saved = await upsertCustomRealm({
          ...(realm || {}),
          ru: v("ru").trim() || "Новая область",
          bloc: v("bloc"),
          color: fillCol,
          borderColor: getPickedColor(root, "crBorder", fillCol),
          borderWidth: getPickedWidth(root, "crBorderW", realm?.borderWidth || 1.4),
          borderStyle: v("borderStyle"),
          ruler: v("ruler").trim(),
          herald: v("herald"),
          desc: v("desc").trim(),
          gmNotes: v("gmNotes").trim(),
          smooth: !!root.querySelector('[name="smooth"]')?.checked,
          gmOnly: !!root.querySelector('[name="gmOnly"]')?.checked,
          coords: coords || realm?.coords,
          rawCoords: coords || realm?.rawCoords || realm?.coords
        }, ctx.mapId());
        done();
        showRealm(saved);
      };
    });
  }

  function openCustomEdgeModal({ edge = null, coords = null } = {}) {
    const pal = getBorderPalette(ctx.mapId());
    const tierInit = edge?.border_tier || "kingdom";
    const styleInit = edge?.style || BORDER_TIERS[tierInit]?.defaultStyle || "dashed";
    const colInit = edge?.color || BORDER_TIERS[tierInit]?.defaultColor || pal.kingdomColor || "#c8bca0";
    const body = `
      <div class="vm-row2">
        <div class="vm-field"><label>Название границы / рубежа</label><input type="text" name="ru" value="${escHtml(edge?.ru || "")}" placeholder="Рубеж баронства / линия обороны"></div>
        <div class="vm-field">
          <label>Ранг рубежа</label>
          <select name="border_tier">${Object.entries(BORDER_TIERS).map(([k, v]) => `<option value="${k}" ${tierInit === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}</select>
        </div>
      </div>
      ${renderColorPickerHTML("ceMain", "Цвет границы (любой #HEX или палитра)", colInit, true)}
      <div data-ce-accent-box style="${styleInit === "frontline" ? "" : "display:none"}">
        ${renderColorPickerHTML("ceAccent", "Доп. цвет пунктира линии фронта", edge?.accentColor || pal.frontlineAccentColor || "#cfa86e", false)}
      </div>
      ${renderWidthPickerHTML("ceW", "Толщина границы (0.3 – 8)", edge?.width || 1.4)}
      <div class="vm-row2">
        <div class="vm-field">
          <label>Начертание</label>
          <select name="style">${Object.entries(BORDER_STYLES).map(([k, v]) => `<option value="${k}" ${styleInit === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}</select>
        </div>
        <div class="vm-field"><label>Непрозрачность (%)</label><input type="number" name="opacityPct" min="15" max="100" step="5" value="${Math.round(Number(edge?.opacity ?? 0.75) * 100)}"></div>
      </div>
      <div class="vm-field"><label>Описание / заметка</label><textarea name="desc" rows="2">${escHtml(edge?.desc || "")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="smooth" ${edge?.smooth !== false ? "checked" : ""}> Плавная картографическая дуга (сглаживание Чайкина)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${edge?.gmOnly ? "checked" : ""}> Скрыть границу от игроков (только ведущему)</label>
    `;
    openModal(edge ? `Граница: ${edge.ru}` : "Новая граница на карте", body, (root, done) => {
      let colorTouched = !!edge?.color;
      bindColorPickers(root, key => { if (key === "ceMain") colorTouched = true; });
      bindWidthPickers(root);
      const tierSel = root.querySelector('[name="border_tier"]');
      const styleSel = root.querySelector('[name="style"]');
      const accBox = root.querySelector("[data-ce-accent-box]");
      styleSel.onchange = () => {
        if (accBox) accBox.style.display = styleSel.value === "frontline" ? "" : "none";
      };
      tierSel.onchange = () => {
        const td = BORDER_TIERS[tierSel.value];
        if (td) {
          styleSel.value = td.defaultStyle;
          if (accBox) accBox.style.display = styleSel.value === "frontline" ? "" : "none";
          if (!colorTouched && tierSel.value !== "custom") setPickedColor(root, "ceMain", td.defaultColor);
        }
      };
      root.querySelector("[data-m-save]").onclick = async () => {
        const v = n => root.querySelector(`[name="${n}"]`)?.value ?? "";
        if (getViewPrefs().bordersMode === "off") await setViewPrefs({ bordersMode: "campaign", showCustomBorders: true });
        const saved = await upsertCustomEdge({
          ...(edge || {}),
          ru: v("ru").trim() || "Новая граница",
          border_tier: v("border_tier"),
          style: v("style"),
          color: getPickedColor(root, "ceMain", colInit),
          accentColor: getPickedColor(root, "ceAccent", "#cfa86e"),
          opacity: Math.max(0.15, Math.min(1.0, (Number(v("opacityPct")) || 75) / 100)),
          width: getPickedWidth(root, "ceW", edge?.width || 1.4),
          desc: v("desc").trim(),
          smooth: !!root.querySelector('[name="smooth"]')?.checked,
          gmOnly: !!root.querySelector('[name="gmOnly"]')?.checked,
          coords: coords || edge?.coords,
          rawCoords: coords || edge?.rawCoords || edge?.coords
        }, ctx.mapId());
        done();
        showBorderEdge(saved);
      };
    });
  }

  function openBordersManagerModal() {
    const mapId = ctx.mapId();
    const prefs = getViewPrefs();
    const rOverrides = getMapSlice("realmsOverrides", mapId);
    const eOverrides = getMapSlice("edgesOverrides", mapId);
    const cRealms = getMapSlice("customRealms", mapId);
    const cEdges = getMapSlice("customEdges", mapId);

    const canonRealmMap = new Map(getCanonicalRealms().map(f => [f.properties.id, f.properties.ru]));
    const modifiedRealms = Object.entries(rOverrides).map(([id, ov]) => ({
      id,
      label: ov.ru || canonRealmMap.get(id) || id,
      status: ov.deleted ? "Скрыта" : (ov.coords ? "Изменён контур" : "Изменена")
    }));
    const modifiedEdges = Object.entries(eOverrides).map(([id, ov]) => {
      const [a, b] = id.split("__");
      const defLbl = `${(canonRealmMap.get(a) || a).replace(/\s*\([^)]*\)\s*/g, "")} — ${(canonRealmMap.get(b) || b).replace(/\s*\([^)]*\)\s*/g, "")}`;
      return {
        id,
        label: ov.ru || defLbl,
        status: ov.deleted ? "Скрыта" : (ov.coords ? "Изменена линия" : "Изменён стиль")
      };
    });

    const pal = getBorderPalette(mapId);

    const palRow = (label, colKey, wKey, opKey, extraColKey = null) => {
      const col = normHex(pal[colKey]);
      const extraCol = extraColKey ? normHex(pal[extraColKey]) : null;
      const wid = wKey ? clampWidth(pal[wKey], 1.2) : null;
      const opPct = Math.round(Number(pal[opKey] ?? 0.6) * 100);
      return `
        <div style="display:grid;grid-template-columns:1.45fr auto auto auto;gap:6px;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.035);border-radius:4px">
          <span style="font-size:12px">${escHtml(label)}</span>
          <div style="display:flex;gap:4px;align-items:center">
            <input type="color" data-pal-c="${colKey}" value="${col}" style="width:28px;height:24px;padding:1px;cursor:pointer" title="Цвет линии">
            <input type="text" data-pal-hex="${colKey}" value="${col}" maxlength="7" style="width:68px;font-family:monospace;font-size:11px;padding:2px 4px">
            ${extraColKey ? `<input type="color" data-pal-c="${extraColKey}" value="${extraCol}" style="width:24px;height:24px;padding:1px;cursor:pointer" title="Доп. цвет пунктира фронта">` : ""}
          </div>
          ${wKey
            ? `<label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Толщина линии (0.3 – 8.0)">Толщ. <input type="number" data-pal-w="${wKey}" min="0.3" max="8.0" step="0.05" value="${wid}" style="width:54px;padding:2px 4px;text-align:center"></label>`
            : `<span style="width:86px"></span>`}
          <label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Непрозрачность (%)">Прозр. <input type="number" data-pal-op="${opKey}" min="5" max="100" step="5" value="${opPct}" style="width:50px;padding:2px 4px;text-align:center">%</label>
        </div>
      `;
    };

    const gmListHtml = isGM() ? `
      <div class="vm-section" style="margin-top:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
          <div class="vm-section-title" style="margin:0">Общие цвета и толщина слоёв границ</div>
          <button type="button" class="vm-btn" data-bm-reset-pal style="padding:2px 8px;height:23px;font-size:11px" title="Вернуть базовые антикварные цвета и толщину слоёв"><i class="fa-solid fa-palette"></i> Сбросить палитру</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px">
          ${palRow("Границы королевств", "kingdomColor", "kingdomWidth", "kingdomOpacity")}
          ${palRow("Внешний рубеж Империи", "frontierColor", "frontierWidth", "frontierOpacity")}
          ${palRow("Регионы Империи", "provinceColor", "provinceWidth", "provinceOpacity")}
          ${palRow("Княжеский рубеж (Туссент)", "toussaintColor", "toussaintWidth", "toussaintOpacity")}
          ${palRow("Линия фронта + пунктир", "frontlineColor", "frontlineWidth", "frontlineOpacity", "frontlineAccentColor")}
          ${palRow("Тень / обводка границ", "casingColor", null, "casingOpacity")}
        </div>
      </div>
      <div class="vm-section" style="margin-top:10px">
        <div class="vm-section-title">Инструменты ведущего</div>
        <div class="vm-link-row">
          <button type="button" class="vm-btn gold" data-bm-draw-edge><i class="fa-solid fa-pen-nib"></i> + Нарисовать границу</button>
          <button type="button" class="vm-btn gold" data-bm-draw-realm><i class="fa-solid fa-draw-polygon"></i> + Нарисовать область</button>
          <button type="button" class="vm-btn danger" data-bm-reset-all title="Вернуть все канонические границы и провинции к состоянию 1272 г."><i class="fa-solid fa-rotate-left"></i> Сбросить канон 1272</button>
        </div>
      </div>
      ${(cEdges.length || cRealms.length) ? `
        <div class="vm-section">
          <div class="vm-section-title">Пользовательские границы и области (${cEdges.length + cRealms.length})</div>
          <div style="max-height:140px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${cEdges.map(e => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px"><b>${escHtml(e.ru)}</b> <small style="opacity:.7">(граница${e.gmOnly ? ", ГМ" : ""})</small></span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="vm-btn" data-bm-open-ce="${escHtml(e.id)}" style="padding:2px 7px;height:24px">Править</button>
                  <button type="button" class="vm-btn danger" data-bm-del-ce="${escHtml(e.id)}" style="padding:2px 7px;height:24px"><i class="fa-solid fa-trash"></i></button>
                </div>
              </div>
            `).join("")}
            ${cRealms.map(r => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px"><b>${escHtml(r.ru)}</b> <small style="opacity:.7">(область${r.gmOnly ? ", ГМ" : ""})</small></span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="vm-btn" data-bm-open-cr="${escHtml(r.id)}" style="padding:2px 7px;height:24px">Править</button>
                  <button type="button" class="vm-btn danger" data-bm-del-cr="${escHtml(r.id)}" style="padding:2px 7px;height:24px"><i class="fa-solid fa-trash"></i></button>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      ` : ""}
      ${(modifiedEdges.length || modifiedRealms.length) ? `
        <div class="vm-section">
          <div class="vm-section-title">Изменённые и скрытые канонические рубежи (${modifiedEdges.length + modifiedRealms.length})</div>
          <div style="max-height:150px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${modifiedEdges.map(m => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px">${escHtml(m.label)} <small style="color:var(--vm-gold)">(${escHtml(m.status)})</small></span>
                <button type="button" class="vm-btn" data-bm-rst-edge="${escHtml(m.id)}" style="padding:2px 8px;height:24px">Вернуть</button>
              </div>
            `).join("")}
            ${modifiedRealms.map(m => `
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px">${escHtml(m.label)} <small style="color:var(--vm-gold)">(${escHtml(m.status)})</small></span>
                <button type="button" class="vm-btn" data-bm-rst-rlm="${escHtml(m.id)}" style="padding:2px 8px;height:24px">Вернуть</button>
              </div>
            `).join("")}
          </div>
        </div>
      ` : `<p class="vm-desc" style="opacity:.75;margin-top:6px">Подсказка: кликните по любой границе или королевству прямо на карте, чтобы скрыть его, поменять стиль или перетащить точки контура.</p>`}
    ` : "";

    const body = `
      <div class="vm-section">
        <div class="vm-section-title">Видимость слоёв границ</div>
        <label class="vm-check"><input type="checkbox" name="showKingdomBorders" ${prefs.showKingdomBorders !== false ? "checked" : ""}> Границы королевств и внешние рубежи Империи</label>
        <label class="vm-check"><input type="checkbox" name="showProvinceBorders" ${prefs.showProvinceBorders !== false ? "checked" : ""}> Внутренние границы регионов Империи Нильфгаард</label>
        <label class="vm-check"><input type="checkbox" name="showFrontline" ${prefs.showFrontline !== false ? "checked" : ""}> Линия военного фронта</label>
        <label class="vm-check"><input type="checkbox" name="showRealmFills" ${prefs.showRealmFills !== false ? "checked" : ""}> Мягкая акварельная заливка и отмывка владений</label>
        <label class="vm-check"><input type="checkbox" name="showRealmLabels" ${prefs.showRealmLabels !== false ? "checked" : ""}> Названия королевств и провинций</label>
        <label class="vm-check"><input type="checkbox" name="showHeraldry" ${prefs.showHeraldry !== false ? "checked" : ""}> Геральдические щиты государств</label>
        <label class="vm-check"><input type="checkbox" name="showCustomBorders" ${prefs.showCustomBorders !== false ? "checked" : ""}> Пользовательские границы и области ведущего</label>
      </div>
      ${gmListHtml}
    `;

    openModal("Управление границами и регионами", body, (root, done) => {
      const readToggles = () => ({
        showKingdomBorders: !!root.querySelector('[name="showKingdomBorders"]')?.checked,
        showProvinceBorders: !!root.querySelector('[name="showProvinceBorders"]')?.checked,
        showFrontline: !!root.querySelector('[name="showFrontline"]')?.checked,
        showRealmFills: !!root.querySelector('[name="showRealmFills"]')?.checked,
        showRealmLabels: !!root.querySelector('[name="showRealmLabels"]')?.checked,
        showHeraldry: !!root.querySelector('[name="showHeraldry"]')?.checked,
        showCustomBorders: !!root.querySelector('[name="showCustomBorders"]')?.checked
      });

      for (const cInp of root.querySelectorAll("[data-pal-c]")) {
        const k = cInp.dataset.palC;
        const hInp = root.querySelector(`[data-pal-hex="${k}"]`);
        if (hInp) {
          cInp.addEventListener("input", () => { hInp.value = cInp.value.toLowerCase(); });
          hInp.addEventListener("input", () => {
            const v = hInp.value.trim();
            if (/^#[0-9a-fA-F]{6}$/.test(v)) cInp.value = v.toLowerCase();
          });
          hInp.addEventListener("blur", () => {
            const n = normHex(hInp.value, cInp.value);
            cInp.value = n;
            hInp.value = n;
          });
        }
      }

      const readPalette = () => {
        const out = {};
        for (const cInp of root.querySelectorAll("[data-pal-c]")) {
          const k = cInp.dataset.palC;
          const hInp = root.querySelector(`[data-pal-hex="${k}"]`);
          out[k] = normHex(hInp?.value || cInp.value, pal[k]);
        }
        for (const wInp of root.querySelectorAll("[data-pal-w]")) {
          const k = wInp.dataset.palW;
          out[k] = clampWidth(wInp.value, pal[k] ?? 1.2);
        }
        for (const opInp of root.querySelectorAll("[data-pal-op]")) {
          const k = opInp.dataset.palOp;
          const pct = Number(opInp.value);
          out[k] = Number.isFinite(pct) ? Math.max(0.05, Math.min(1.0, pct / 100)) : (pal[k] ?? 0.6);
        }
        return out;
      };

      root.querySelector("[data-bm-reset-pal]")?.addEventListener("click", async () => {
        await resetBorderPalette(mapId);
        openBordersManagerModal();
      });

      root.querySelector("[data-bm-draw-edge]")?.addEventListener("click", async () => {
        if (isGM()) await setBorderPalette(readPalette(), mapId);
        await setViewPrefs({ ...readToggles(), bordersMode: "campaign", showCustomBorders: true });
        done();
        ctx.setMode?.("draw-edge");
      });
      root.querySelector("[data-bm-draw-realm]")?.addEventListener("click", async () => {
        if (isGM()) await setBorderPalette(readPalette(), mapId);
        await setViewPrefs({ ...readToggles(), bordersMode: "campaign", showCustomBorders: true });
        done();
        ctx.setMode?.("draw-realm");
      });
      root.querySelector("[data-bm-reset-all]")?.addEventListener("click", async () => {
        await resetAllBordersToCanon(mapId);
        done();
        ui.notifications?.info?.("Все канонические границы, палитра и провинции возвращены к канону 1272 года.");
      });

      for (const b of root.querySelectorAll("[data-bm-open-ce]")) {
        b.onclick = () => {
          const ed = getEffectiveEdge(b.dataset.bmOpenCe, "campaign", mapId);
          done();
          if (ed) showBorderEdge(ed);
        };
      }
      for (const b of root.querySelectorAll("[data-bm-del-ce]")) {
        b.onclick = async () => {
          await deleteCustomEdge(b.dataset.bmDelCe, mapId);
          openBordersManagerModal();
        };
      }
      for (const b of root.querySelectorAll("[data-bm-open-cr]")) {
        b.onclick = () => {
          const rl = getEffectiveRealm(b.dataset.bmOpenCr, "campaign", mapId);
          done();
          if (rl) showRealm(rl);
        };
      }
      for (const b of root.querySelectorAll("[data-bm-del-cr]")) {
        b.onclick = async () => {
          await deleteCustomRealm(b.dataset.bmDelCr, mapId);
          openBordersManagerModal();
        };
      }
      for (const b of root.querySelectorAll("[data-bm-rst-edge]")) {
        b.onclick = async () => {
          await resetEdgeOverride(b.dataset.bmRstEdge, mapId);
          openBordersManagerModal();
        };
      }
      for (const b of root.querySelectorAll("[data-bm-rst-rlm]")) {
        b.onclick = async () => {
          await resetRealmOverride(b.dataset.bmRstRlm, mapId);
          openBordersManagerModal();
        };
      }

      root.querySelector("[data-m-save]").onclick = async () => {
        if (isGM()) await setBorderPalette(readPalette(), mapId);
        const patch = readToggles();
        if (prefs.bordersMode === "off" && (patch.showKingdomBorders || patch.showProvinceBorders || patch.showFrontline)) {
          patch.bordersMode = "1272";
        }
        await setViewPrefs(patch);
        done();
      };
    });
  }

  Object.assign(ins, { showRealm, showBorderEdge, openCustomRealmModal, openCustomEdgeModal, openBordersManagerModal });
}
