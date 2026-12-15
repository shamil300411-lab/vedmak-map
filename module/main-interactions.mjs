/**
 * main-interactions.mjs — Интерактивные обработчики холста карты:
 * живые пинги (Alt+ЛКМ и удержание 500 мс), всплывающие hover-карточки с ETA отряда,
 * контекстное меню по ПКМ и диспетчер кликов ЛКМ (режимы редактора, линейка и выбор объектов).
 */

import {
  DEFAULT_MAP_ID, isGM, escHtml, formatLngLat, haversineKm,
  emitMapPing, emitSyncView, getViewPrefs, getFogState, addFogBrush
} from "./store.mjs";
import { getPlaceById, PLACE_INTERACTIVE_LAYERS, stampUrl, getStampSprite, atlasSpriteStyle, TIER_LABELS } from "./places.mjs";
import {
  getEffectiveRealm, getEffectiveEdge, getCanonicalRealms, findRealmAtPoint, findCustomRealmAtPoint,
  heraldryUrl, getHeraldrySprite, BORDER_INTERACTIVE_LAYERS
} from "./realms.mjs";
import { getRoadGroupById, findRoadAtPoint } from "./roads.mjs";
import { findRiverAtPoint } from "./rivers.mjs";
import { getVisibleHazards, HAZARD_CATEGORIES, getHazardEffectiveThreat } from "./hazards.mjs";
import { getVisibleWarZones, WAR_ZONE_KINDS, WAR_ZONE_CONTROLLERS } from "./war-zones.mjs";
import { getVisibleChronicle } from "./chronicle.mjs";
import {
  getPartyMapPosition, movePartyTokensWithRealm, clearTokenSelection, hasTokenSelection, wasRecentMarqueeSelection
} from "./tokens.mjs";
import { sampleElevation } from "./elevation.mjs";
import { isPointFoggedForUser } from "./fog.mjs";

const AMBUSH_BIOME_LABELS = {
  road: "Тракт / Застава",
  ruins: "Руины / Кладбище / Склеп",
  tavern: "Таверна / Постоялый двор / Город"
};

function canOpenMapHunt() {
  if (typeof game.vedmak?.continent?.openMapHuntDialog !== "function") return false;
  try { return Boolean(game.settings?.get?.("vedmak", "huntersPath")); } catch { return false; }
}

/** Безопасный queryRenderedFeatures (защищён от переходного состояния symbol-индекса MapLibre при подгрузке спрайтов + отсекает слои вне minzoom/maxzoom!). */
export function safeQueryFeatures(m, geom, layerIds) {
  if (!m || !geom || !Array.isArray(layerIds)) return [];
  const zoom = m.getZoom?.();
  const hasZoom = Number.isFinite(zoom);
  const active = [];
  for (let i = 0; i < layerIds.length; i++) {
    const id = layerIds[i];
    const layer = m.getLayer(id);
    if (!layer) continue;
    if (m.getLayoutProperty(id, "visibility") === "none") continue;
    if (hasZoom) {
      if (typeof layer.minzoom === "number" && zoom < layer.minzoom) continue;
      if (typeof layer.maxzoom === "number" && zoom >= layer.maxzoom) continue;
    }
    active.push(id);
  }
  if (!active.length) return [];
  try {
    return m.queryRenderedFeatures(geom, { layers: active }) || [];
  } catch {
    return [];
  }
}

/** Подключает долгий клик ЛКМ (500 мс на месте, как в Foundry) и Alt+ЛКМ для мгновенного пинга. */
export function bindMapPinging(hostEl, m, host) {
  let holdTimer = 0;
  let sx = 0, sy = 0;
  let holdFired = false;
  const signal = host.getMapSignal?.();
  const listenOpts = signal ? { signal } : undefined;

  const isUi = el => !el || !!el.closest(
    ".vm-sidebar, .vm-sidebar-launcher, .vm-inspector, .vm-modal-backdrop, .vm-ruler-card, .vm-mode-banner, .vm-sel-bar, .vm-compass-rose, .vm-bottom-hud, .vm-scene-pop, .vm-actor-token, .maplibregl-ctrl-group"
  );

  hostEl.addEventListener("mousedown", e => {
    if (e.button !== 0 || isUi(e.target)) return;
    if (host.getMode() !== "browse") return;
    if (e.altKey) {
      e.preventDefault();
      const rect = m.getCanvas().getBoundingClientRect();
      const ll = m.unproject([e.clientX - rect.left, e.clientY - rect.top]);
      emitMapPing({ lng: ll.lng, lat: ll.lat, mapId: host.getMapId(), pull: isGM() && e.shiftKey });
      holdFired = true;
      setTimeout(() => { holdFired = false; }, 220);
      return;
    }
    if (e.shiftKey) return; // Shift+ЛКМ — рамка фишек
    sx = e.clientX;
    sy = e.clientY;
    holdFired = false;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      holdTimer = 0;
      if (host.getMode() !== "browse" || !host.isOpen()) return;
      const rect = m.getCanvas().getBoundingClientRect();
      const ll = m.unproject([sx - rect.left, sy - rect.top]);
      emitMapPing({ lng: ll.lng, lat: ll.lat, mapId: host.getMapId(), pull: false });
      holdFired = true;
      setTimeout(() => { holdFired = false; }, 240);
    }, 520);
  }, listenOpts);

  window.addEventListener("mousemove", e => {
    if (!holdTimer) return;
    if (Math.hypot(e.clientX - sx, e.clientY - sy) > 6) {
      clearTimeout(holdTimer);
      holdTimer = 0;
    }
  }, listenOpts);
  window.addEventListener("mouseup", () => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; }
  }, listenOpts);
  signal?.addEventListener("abort", () => {
    if (holdTimer) { clearTimeout(holdTimer); holdTimer = 0; }
  }, { once: true });

  return { wasRecentPing: () => holdFired };
}

function formatPartyEtaHtml(mapId, lng, lat) {
  const pos = getPartyMapPosition(mapId, { includeRealm: false });
  if (!pos) return "";
  const km = Math.round(haversineKm([pos.lng, pos.lat], [lng, lat]));
  if (km < 5) return `<div class="vm-ht-eta"><i class="fa-solid fa-flag"></i> Отряд прямо здесь</div>`;
  const rideDays = km / 36;
  const eta = rideDays < 1 ? `~${Math.max(1, Math.round(rideDays * 24))} ч.` : `~${rideDays.toFixed(1)} дн.`;
  return `<div class="vm-ht-eta"><i class="fa-solid fa-horse"></i> От отряда: <b>${km} км</b> (${eta} верхом)</div>`;
}

function positionHoverTip(hoverTipEl, stageEl, px, py) {
  if (!hoverTipEl || !stageEl) return;
  const sw = stageEl.clientWidth || window.innerWidth;
  const sh = stageEl.clientHeight || window.innerHeight;
  const x = Math.min(sw - 256, Math.max(12, px + 18));
  const y = Math.min(sh - 96, Math.max(12, py - 14));
  hoverTipEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  hoverTipEl.classList.add("show");
}

export function bindHoverTooltips(m, host) {
  let lastTs = 0;
  let lastId = "";
  let pointerOn = false;
  const setPointer = on => {
    if (on === pointerOn) return;
    pointerOn = on;
    if (host.getMode() === "browse") m.getCanvas().style.cursor = on ? "pointer" : "";
  };
  const placeSet = new Set(PLACE_INTERACTIVE_LAYERS);
  const allHoverIds = [
    ...PLACE_INTERACTIVE_LAYERS,
    "vm-hazards-fill",
    "vm-chronicle-pts",
    "vm-war-zones-label",
    "vm-war-zones-fill",
    "vm-realms-heraldry",
    "vm-realms-labels",
    "vm-realms-labels-plain"
  ];

  m.on("movestart", () => { host.hideHoverTip(); host.hideContextMenu(); lastId = ""; setPointer(false); });
  m.getCanvas().addEventListener("mouseleave", () => { host.hideHoverTip(); lastId = ""; setPointer(false); });

  m.on("mousemove", e => {
    const { hoverTipEl, ctxMenuEl, stageEl } = host.getDom();
    if (!hoverTipEl || host.getMode() !== "browse" || m.isMoving?.() || ctxMenuEl?.classList.contains("show")) {
      if (hoverTipEl?.classList.contains("show")) host.hideHoverTip();
      setPointer(false);
      return;
    }
    const now = performance.now();
    if (now - lastTs < 60) return;
    lastTs = now;

    const activeMapId = host.getMapId();
    const gm = isGM();
    if (!gm && isPointFoggedForUser(e.lngLat.lng, e.lngLat.lat, activeMapId)) {
      setPointer(false);
      if (lastId) { lastId = ""; host.hideHoverTip(); }
      return;
    }
    // ОДИН объединённый запрос только по видимым слоям (дороги и реки проверяются в чистом JS за ~0.05 мс без WebGL-опроса!)
    const hits = safeQueryFeatures(m, e.point, allHoverIds);
    if (hits.length > 0) {
      setPointer(true);
    } else {
      const zNow = m.getZoom();
      const kmPx = (156.54 * Math.max(0.3, Math.cos((e.lngLat.lat * Math.PI) / 180))) / (2 ** zNow);
      const tolKm = Math.max(1.2, Math.min(28, kmPx * 6.5));
      setPointer(!!(findRoadAtPoint(e.lngLat.lng, e.lngLat.lat, activeMapId, tolKm) || findRiverAtPoint(e.lngLat.lng, e.lngLat.lat, activeMapId, tolKm, zNow)));
    }

    const hitPlace = hits.find(f => placeSet.has(f.layer?.id));
    if (hitPlace) {
      const p = getPlaceById(hitPlace.properties.id, activeMapId);
      if (p) {
        const key = `p:${p.id}`;
        if (key !== lastId) {
          lastId = key;
          const rFeat = activeMapId === DEFAULT_MAP_ID ? getCanonicalRealms().find(f => f.properties.id === p.realm) : null;
          const sub = p.partyPin ? `Метка партии${p.authorName ? ` · ${p.authorName}` : ""}`
            : (p.personal ? "Личная метка" : (rFeat?.properties?.ru || TIER_LABELS[p.tier] || "Поселение"));
          const crestSp = p.realm ? getHeraldrySprite(p.realm) : null;
          const crest = p.realm ? heraldryUrl(p.realm) : null;
          const stampSp = !crest ? getStampSprite(p.stamp, p.customImg) : null;
          const icoHtml = crestSp
            ? `<span class="vm-ht-ico vm-stamp-sprite is-crest" style="${atlasSpriteStyle(crestSp)}" aria-hidden="true"></span>`
            : (stampSp
              ? `<span class="vm-ht-ico vm-stamp-sprite" style="${atlasSpriteStyle(stampSp)}" aria-hidden="true"></span>`
              : `<img class="vm-ht-ico" loading="lazy" decoding="async" src="${escHtml(crest || stampUrl(p.stamp, p.customImg))}" alt="">`);
          hoverTipEl.innerHTML = `
            <div class="vm-ht-row">
              ${icoHtml}
              <div class="vm-ht-txt">
                <b>${escHtml(p.ru)}</b>
                <small>${escHtml(sub)}</small>
              </div>
            </div>
            ${formatPartyEtaHtml(activeMapId, p.lng, p.lat)}
          `;
        }
        positionHoverTip(hoverTipEl, stageEl, e.point.x, e.point.y);
        return;
      }
    }

    const hitHz = hits.find(f => f.layer?.id === "vm-hazards-fill");
    if (hitHz) {
      const h = getVisibleHazards(activeMapId).find(x => x.id === hitHz.properties.id);
      if (h) {
        const eff = getHazardEffectiveThreat(h, activeMapId);
        const key = `h:${h.id}:${eff.boost}`;
        if (key !== lastId) {
          lastId = key;
          const cat = HAZARD_CATEGORIES[h.category] ?? HAZARD_CATEGORIES.monster;
          hoverTipEl.innerHTML = `
            <div class="vm-ht-row">
              <span class="vm-ht-ico is-badge" style="color:${cat.color}"><i class="fa-solid ${escHtml(cat.icon || "fa-skull")}"></i></span>
              <div class="vm-ht-txt">
                <b>${escHtml(h.name)}</b>
                <small>${escHtml(cat.label)} · ${escHtml(h.threat)} (${h.radiusKm} км)${eff.boost > 0 ? ` · ⚔ +${eff.boost}` : ""}</small>
              </div>
            </div>
            ${formatPartyEtaHtml(activeMapId, h.lng, h.lat)}
          `;
        }
        positionHoverTip(hoverTipEl, stageEl, e.point.x, e.point.y);
        return;
      }
    }

    const hitCh = hits.find(f => f.layer?.id === "vm-chronicle-pts");
    if (hitCh) {
      const ev = getVisibleChronicle(activeMapId).find(x => x.id === hitCh.properties.id);
      if (ev) {
        const key = `c:${ev.id}`;
        if (key !== lastId) {
          lastId = key;
          hoverTipEl.innerHTML = `
            <div class="vm-ht-row">
              <span class="vm-ht-ico is-badge" style="color:var(--vm-gold)"><i class="fa-solid fa-feather-pointed"></i></span>
              <div class="vm-ht-txt">
                <b>${escHtml(ev.title)}</b>
                <small>${escHtml(ev.dateLabel || "Летопись кампании")}</small>
              </div>
            </div>
          `;
        }
        positionHoverTip(hoverTipEl, stageEl, e.point.x, e.point.y);
        return;
      }
    }

    const hitWz = hits.find(f => f.layer?.id === "vm-war-zones-label" || f.layer?.id === "vm-war-zones-fill");
    if (hitWz) {
      const wz = getVisibleWarZones(activeMapId).find(x => x.id === hitWz.properties.id);
      if (wz) {
        const key = `wz:${wz.id}`;
        if (key !== lastId) {
          lastId = key;
          const kMeta = WAR_ZONE_KINDS[wz.kind] ?? WAR_ZONE_KINDS.frontline;
          const cMeta = WAR_ZONE_CONTROLLERS[wz.controller] ?? WAR_ZONE_CONTROLLERS.contested;
          hoverTipEl.innerHTML = `
            <div class="vm-ht-row">
              <span class="vm-ht-ico is-badge" style="color:${escHtml(cMeta.stroke)}"><i class="fa-solid ${escHtml(kMeta.icon)}"></i></span>
              <div class="vm-ht-txt">
                <b>${escHtml(wz.name)}</b>
                <small>${escHtml(kMeta.label)} · ${escHtml(cMeta.short)} · Накал ${wz.intensity || 2}/3 (${wz.radiusKm || 90} км)</small>
              </div>
            </div>
            ${formatPartyEtaHtml(activeMapId, wz.lng, wz.lat)}
          `;
        }
        positionHoverTip(hoverTipEl, stageEl, e.point.x, e.point.y);
        return;
      }
    }

    if (lastId) { lastId = ""; host.hideHoverTip(); }
  });
}

export function bindContextMenu(m, host) {
  const signal = host.getMapSignal?.();
  document.addEventListener("click", e => {
    const { ctxMenuEl } = host.getDom();
    if (ctxMenuEl?.classList.contains("show") && !ctxMenuEl.contains(e.target)) host.hideContextMenu();
  }, signal ? { signal } : undefined);

  m.on("contextmenu", e => {
    const { ctxMenuEl, stageEl } = host.getDom();
    if (!ctxMenuEl || host.getMode() === "edit-geom") return;
    if (host.getRuler?.()?.isActive?.() && safeQueryFeatures(m, e.point, ["vm-ruler-pts"]).length) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    host.hideHoverTip();

    const activeMapId = host.getMapId();
    const { lng, lat } = e.lngLat;
    const gm = isGM();
    const fogged = !gm && isPointFoggedForUser(lng, lat, activeMapId);
    const party = getPartyMapPosition(activeMapId, { includeRealm: false });
    const hitPlace = !fogged ? safeQueryFeatures(m, e.point, PLACE_INTERACTIVE_LAYERS)[0] : null;
    const targetPlace = hitPlace ? getPlaceById(hitPlace.properties.id, activeMapId) : null;
    const kmPx = (156.54 * Math.max(0.3, Math.cos((lat * Math.PI) / 180))) / (2 ** m.getZoom());
    const wayTolKm = Math.max(1.2, Math.min(34, kmPx * 8.5));
    const hitRoadRaw = (!fogged && !targetPlace) ? findRoadAtPoint(lng, lat, activeMapId, wayTolKm) : null;
    const targetRoad = hitRoadRaw ? (getRoadGroupById(hitRoadRaw.baseId || hitRoadRaw.id, activeMapId) || hitRoadRaw) : null;
    const targetRiver = (!fogged && !targetPlace && !targetRoad) ? findRiverAtPoint(lng, lat, activeMapId, wayTolKm, m.getZoom()) : null;
    const realm = !fogged ? findRealmAtPoint(lng, lat, activeMapId) : null;
    const headerTitle = fogged
      ? "Неизведанные земли"
      : (targetPlace?.ru || targetRoad?.ru || targetRiver?.ru || realm?.ru || "Открытые земли");

    const ctxWayHtml = gm && targetRoad ? `
      <div class="vm-ctx-sep"></div>
      <button type="button" class="vm-ctx-item gold" data-ctx="branch-road"><i class="fa-solid fa-code-branch"></i><span>Сделать ответвление отсюда</span></button>
      <button type="button" class="vm-ctx-item" data-ctx="inspect-road"><i class="fa-solid ${targetRoad.kind === "sea" ? "fa-anchor" : "fa-route"}"></i><span>Править / удалить путь</span></button>
    ` : (gm && targetRiver ? `
      <div class="vm-ctx-sep"></div>
      <button type="button" class="vm-ctx-item gold" data-ctx="branch-river"><i class="fa-solid fa-code-branch"></i><span>Сделать приток отсюда</span></button>
      <button type="button" class="vm-ctx-item" data-ctx="inspect-river"><i class="fa-solid fa-water"></i><span>Править / удалить реку</span></button>
    ` : "");

    const ctxElev = (!fogged && activeMapId === DEFAULT_MAP_ID) ? sampleElevation(lng, lat) : null;
    ctxMenuEl.innerHTML = `
      <div class="vm-ctx-head">
        <b>${escHtml(headerTitle)}</b>
        <small>${formatLngLat(lng, lat)}${ctxElev ? ` · ${escHtml(ctxElev.formatted)}` : ""}</small>
      </div>
      <div class="vm-ctx-list">
        <button type="button" class="vm-ctx-item" data-ctx="ping"><i class="fa-solid fa-bullseye"></i><span>Пинг в эту точку</span><kbd>Alt+ЛКМ</kbd></button>
        ${gm ? `<button type="button" class="vm-ctx-item" data-ctx="ping-pull"><i class="fa-solid fa-crosshairs"></i><span>Пинг + перенести камеры игроков</span></button>` : ""}
        ${ctxWayHtml}
        <div class="vm-ctx-sep"></div>
        ${party ? `<button type="button" class="vm-ctx-item" data-ctx="route-party"><i class="fa-solid fa-route"></i><span>Проложить маршрут от отряда</span></button>` : ""}
        ${gm ? `<button type="button" class="vm-ctx-item gold" data-ctx="plan-party"><i class="fa-solid fa-share-nodes"></i><span>Спланировать путь для всех сюда</span></button>` : ""}
        <button type="button" class="vm-ctx-item" data-ctx="measure"><i class="fa-solid fa-compass-drafting"></i><span>Измерить расстояние отсюда</span></button>
        ${gm && party ? `<button type="button" class="vm-ctx-item" data-ctx="move-party"><i class="fa-solid fa-flag"></i><span>Перенести отряд сюда</span></button>` : ""}
        <div class="vm-ctx-sep"></div>
        <button type="button" class="vm-ctx-item" data-ctx="party-pin"><i class="fa-solid fa-map-pin"></i><span>Поставить метку партии</span></button>
        <button type="button" class="vm-ctx-item" data-ctx="personal-pin"><i class="fa-solid fa-thumbtack"></i><span>Поставить личную метку</span></button>
        ${!fogged && canOpenMapHunt() ? `<button type="button" class="vm-ctx-item gold" data-ctx="hunt"><i class="fa-solid fa-paw"></i><span>Охота / Рыбалка здесь</span></button>` : ""}
        ${gm ? `
          <div class="vm-ctx-sep"></div>
          <button type="button" class="vm-ctx-item gold" data-ctx="encounter"><i class="fa-solid fa-dice-d20"></i><span>Бросить дорожную встречу здесь</span></button>
          ${game.vedmak?.continent?.openBiomeAmbushScene ? (() => {
            const bKey = targetRoad ? "road" : (game.vedmak?.continent?.detectContinentBiome?.(lng, lat, targetPlace?.realm || realm?.id || "") || "forest");
            const bLbl = game.vedmak?.continent?.CONTINENT_BIOMES?.[bKey]?.label
              || game.vedmak?.continent?.AMBUSH_BIOMES?.[bKey]?.label
              || AMBUSH_BIOME_LABELS[bKey]
              || "";
            return `<button type="button" class="vm-ctx-item gold" data-ctx="ambush-scene"><i class="fa-solid fa-khanda"></i><span>Засада здесь${bLbl ? ` · ${escHtml(bLbl)}` : ""}</span></button>`;
          })() : ""}
          <button type="button" class="vm-ctx-item" data-ctx="add-place"><i class="fa-solid fa-chess-rook"></i><span>Новое поселение здесь</span></button>
          <button type="button" class="vm-ctx-item" data-ctx="add-hazard"><i class="fa-solid fa-radiation"></i><span>Новый очаг угрозы здесь</span></button>
          <button type="button" class="vm-ctx-item" data-ctx="add-warzone"><i class="fa-solid fa-khanda"></i><span>Новая зона фронта здесь</span></button>
          <button type="button" class="vm-ctx-item" data-ctx="add-chronicle"><i class="fa-solid fa-feather-pointed"></i><span>Запись летописи здесь</span></button>
          <button type="button" class="vm-ctx-item gold" data-ctx="snapshot"><i class="fa-solid fa-camera-retro"></i><span>Снимок состаренной карты</span></button>
          <button type="button" class="vm-ctx-item" data-ctx="sync-view"><i class="fa-solid fa-eye"></i><span>Показать этот вид всем игрокам</span></button>
        ` : ""}
      </div>
    `;

    const sw = stageEl.clientWidth || window.innerWidth;
    const sh = stageEl.clientHeight || window.innerHeight;
    ctxMenuEl.classList.add("show");
    const mw = ctxMenuEl.offsetWidth || 268;
    const mh = ctxMenuEl.offsetHeight || 360;
    ctxMenuEl.style.left = `${Math.max(10, Math.min(sw - mw - 10, Math.round(e.point.x)))}px`;
    ctxMenuEl.style.top = `${Math.max(10, Math.min(sh - mh - 10, Math.round(e.point.y)))}px`;

    for (const btn of ctxMenuEl.querySelectorAll("[data-ctx]")) {
      btn.onclick = async () => {
        const act = btn.dataset.ctx;
        host.hideContextMenu();
        const inspector = host.getInspector();
        const ruler = host.getRuler();
        if (act === "ping") emitMapPing({ lng, lat, mapId: activeMapId, pull: false });
        else if (act === "ping-pull") emitMapPing({ lng, lat, mapId: activeMapId, pull: true });
        else if (act === "branch-road" && targetRoad) { host.setMode("draw-road"); host.getRoadDrawer()?.startBranch([lng, lat], targetRoad); host.updateModeBanner(); }
        else if (act === "inspect-road" && targetRoad) inspector?.showRoad?.(targetRoad, [lng, lat]);
        else if (act === "branch-river" && targetRiver) { host.setMode("draw-river"); host.getRiverDrawer()?.startBranch([lng, lat], targetRiver); host.updateModeBanner(); }
        else if (act === "inspect-river" && targetRiver) inspector?.showRiver?.(targetRiver, [lng, lat]);
        else if (act === "route-party") ruler?.routeFromPartyTo?.(targetPlace ? targetPlace.lng : lng, targetPlace ? targetPlace.lat : lat, targetPlace?.id || "");
        else if (act === "plan-party") ruler?.planFromPartyAndPublish?.(targetPlace ? targetPlace.lng : lng, targetPlace ? targetPlace.lat : lat, targetPlace?.id || "");
        else if (act === "measure") { ruler?.setActive?.(true); ruler?.clear?.(); ruler?.addPoint?.(lng, lat); }
        else if (act === "move-party") {
          const { realm: dstRealm } = await movePartyTokensWithRealm(lng, lat, activeMapId);
          if (dstRealm) await game.vedmak?.continent?.syncRegionFromRealm?.(dstRealm);
          host.showToast(dstRealm ? `Отряд перенесён (${dstRealm.ru})` : "Отряд перенесён", "fa-flag");
        }
        else if (act === "hunt") {
          const realmId = targetPlace?.realm || realm?.id || "";
          const realmName = realm?.ru || "";
          const placeName = targetPlace?.ru || "";
          const biomeKey = game.vedmak?.continent?.detectContinentBiome?.(lng, lat, realmId) || "";
          game.vedmak?.continent?.openMapHuntDialog?.({
            lng, lat, biomeKey, biome: biomeKey, realmId, realmName, placeName
          });
          host.closeCurtain?.();
        }
        else if (act === "party-pin") inspector?.openPlaceModal?.({ lng, lat, partyPin: true });
        else if (act === "personal-pin") inspector?.openPlaceModal?.({ lng, lat, personal: true });
        else if (act === "encounter") {
          const { rollRoadEncounter } = await import("./encounters.mjs");
          inspector?.openEncounterModal?.(rollRoadEncounter(lng, lat, { mapId: activeMapId }), { mapId: activeMapId });
        }
        else if (act === "ambush-scene") {
          const realmId = targetPlace?.realm || realm?.id || "";
          const biomeKey = targetRoad ? "road" : (game.vedmak?.continent?.detectContinentBiome?.(lng, lat, realmId) || "forest");
          const scene = await game.vedmak?.continent?.openBiomeAmbushScene?.({
            biomeKey,
            realmName: realm?.ru || headerTitle,
            pullParty: true,
            openBuilder: true
          });
          if (scene) host.closeCurtain?.();
        }
        else if (act === "add-place") inspector?.openPlaceModal?.({ lng, lat, personal: false });
        else if (act === "add-hazard") inspector?.openHazardModal?.({ lng, lat });
        else if (act === "add-warzone") inspector?.openWarZoneModal?.({ lng, lat });
        else if (act === "add-chronicle") inspector?.openChronicleModal?.({ lng, lat });
        else if (act === "snapshot") {
          host.captureSnapshot?.({
            title: targetPlace?.ru || realm?.ru || headerTitle,
            subtitle: (targetPlace && realm?.ru) ? realm.ru : "",
            place: targetPlace || null
          });
        }
        else if (act === "sync-view") {
          const c = m.getCenter();
          emitSyncView({ lng: c.lng, lat: c.lat, zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch(), mapId: activeMapId });
          host.showToast("Вид карты отправлен всем игрокам", "fa-eye");
        }
      };
    }
  });
}

export function bindMapClickHandler(m, host) {
  m.on("click", e => {
    if (wasRecentMarqueeSelection() || host.wasRecentPing?.()) return;
    const { lng, lat } = e.lngLat;
    const mode = host.getMode();
    const activeMapId = host.getMapId();
    const inspector = host.getInspector();
    const ruler = host.getRuler();

    // 1. Активный режим инструмента
    if (mode === "ping") {
      emitMapPing({ lng, lat, mapId: activeMapId, pull: isGM() && (host.getPingPullMode() || !!e.originalEvent?.shiftKey) });
      return;
    }
    if (mode === "edit-geom" || mode === "select-tokens" || mode === "forest-plant" || mode === "forest-replace" || mode === "forest-clear" || mode === "sketch-draw" || mode === "sketch-erase") return;
    if (mode === "add-place") {
      host.setMode("browse");
      inspector.openPlaceModal({ lng, lat, personal: false });
      return;
    }
    if (mode === "add-personal") {
      host.setMode("browse");
      inspector.openPlaceModal({ lng, lat, personal: true });
      return;
    }
    if (mode === "add-party-pin") {
      host.setMode("browse");
      inspector.openPlaceModal({ lng, lat, partyPin: true });
      return;
    }
    if (mode === "draw-realm") {
      host.getRealmDrawer().addPoint(lng, lat);
      host.updateModeBanner();
      return;
    }
    if (mode === "draw-edge") {
      host.getEdgeDrawer().addPoint(lng, lat);
      host.updateModeBanner();
      return;
    }
    if (mode === "draw-road") {
      host.getRoadDrawer().addPoint(lng, lat);
      host.updateModeBanner();
      return;
    }
    if (mode === "draw-river") {
      host.getRiverDrawer().addPoint(lng, lat);
      host.updateModeBanner();
      return;
    }
    if (mode === "add-hazard") {
      host.setMode("browse");
      inspector.openHazardModal({ lng, lat });
      return;
    }
    if (mode === "add-warzone") {
      host.setMode("browse");
      inspector.openWarZoneModal?.({ lng, lat });
      return;
    }
    if (mode === "add-chronicle") {
      host.setMode("browse");
      inspector.openChronicleModal({ lng, lat });
      return;
    }
    if (mode === "add-token") {
      host.setMode("browse");
      inspector.openTokenPickerModal({ lng, lat });
      return;
    }
    if (mode === "fog-reveal" || mode === "fog-hide") {
      const rKm = getFogState(activeMapId).brushRadiusKm || 160;
      addFogBrush(lng, lat, rKm, mode === "fog-hide" ? "hide" : "reveal", activeMapId);
      return;
    }
    if (mode === "drag-places") return;

    // Клик по пустому месту без Shift снимает выделение фишек
    if (!e.originalEvent?.shiftKey && hasTokenSelection()) clearTokenSelection();

    // 2. Активная линейка — добавляем точку
    if (ruler?.isActive()) {
      ruler.addPoint(lng, lat);
      return;
    }

    // Не раскрываем игроку скрытые под туманом войны объекты (кроме его собственной личной метки)
    if (!isGM() && isPointFoggedForUser(lng, lat, activeMapId)) {
      const hitPersonal = safeQueryFeatures(m, e.point, PLACE_INTERACTIVE_LAYERS)[0];
      const personalPlace = hitPersonal ? getPlaceById(hitPersonal.properties.id, activeMapId) : null;
      if (personalPlace?.personal) inspector.showPlace(personalPlace);
      return;
    }

    // 3. Обычный просмотр: Поселение → Летопись → Угроза → Река → Дорога → Линия границы → Пользовательская область → Провинция
    const hitPlace = safeQueryFeatures(m, e.point, PLACE_INTERACTIVE_LAYERS)[0];
    if (hitPlace) {
      const place = getPlaceById(hitPlace.properties.id, activeMapId);
      if (place) { inspector.showPlace(place); return; }
    }

    const hitCh = safeQueryFeatures(m, e.point, ["vm-chronicle-pts"])[0];
    if (hitCh) {
      const ev = getVisibleChronicle(activeMapId).find(x => x.id === hitCh.properties.id);
      if (ev) { inspector.showChronicle(ev); return; }
    }

    const hitHz = safeQueryFeatures(m, e.point, ["vm-hazards-fill"])[0];
    if (hitHz) {
      const hz = getVisibleHazards(activeMapId).find(x => x.id === hitHz.properties.id);
      if (hz) { inspector.showHazard(hz); return; }
    }

    const hitWzLbl = safeQueryFeatures(m, e.point, ["vm-war-zones-label"])[0];
    if (hitWzLbl) {
      const wz = getVisibleWarZones(activeMapId).find(x => x.id === hitWzLbl.properties.id);
      if (wz) { inspector.showWarZone?.(wz); return; }
    }

    // Быстрая математическая проверка рек, трактов и морских путей (точность в CSS-пикселях, 0 невидимых WebGL hit-слоёв!)
    const kmPerPx = (156.54 * Math.max(0.3, Math.cos((lat * Math.PI) / 180))) / (2 ** m.getZoom());
    const hitTolKm = Math.max(1.2, Math.min(34, kmPerPx * 8.5));

    const hitRv = findRiverAtPoint(lng, lat, activeMapId, hitTolKm, m.getZoom());
    if (hitRv) {
      inspector.showRiver(hitRv, [lng, lat]);
      return;
    }

    const hitRdRaw = findRoadAtPoint(lng, lat, activeMapId, hitTolKm);
    if (hitRdRaw) {
      const rd = getRoadGroupById(hitRdRaw.baseId || hitRdRaw.id, activeMapId) || hitRdRaw;
      if (rd) { inspector.showRoad(rd, [lng, lat]); return; }
    }

    const clickBox = [[e.point.x - 6, e.point.y - 6], [e.point.x + 6, e.point.y + 6]];
    const hitBorder = safeQueryFeatures(m, clickBox, BORDER_INTERACTIVE_LAYERS)[0];
    if (hitBorder && hitBorder.properties?.id) {
      const ed = getEffectiveEdge(hitBorder.properties.id, null, activeMapId);
      if (ed) { inspector.showBorderEdge(ed); return; }
    }

    const hitWzFill = safeQueryFeatures(m, e.point, ["vm-war-zones-fill"])[0];
    if (hitWzFill) {
      const wz = getVisibleWarZones(activeMapId).find(x => x.id === hitWzFill.properties.id);
      if (wz) { inspector.showWarZone?.(wz); return; }
    }

    if (getViewPrefs().bordersMode !== "off") {
      const hitCust = findCustomRealmAtPoint(lng, lat, activeMapId);
      if (hitCust) { inspector.showRealm(hitCust); return; }

      const hitRealmSym = safeQueryFeatures(m, e.point, ["vm-realms-heraldry", "vm-realms-labels", "vm-realms-labels-plain"])[0];
      if (hitRealmSym?.properties?.id) {
        const rs = getEffectiveRealm(hitRealmSym.properties.id, null, activeMapId);
        if (rs) { inspector.showRealm(rs); return; }
      }
      const hitPoly = findRealmAtPoint(lng, lat, activeMapId);
      if (hitPoly?.id) {
        const r = getEffectiveRealm(hitPoly.id, null, activeMapId);
        if (r) { inspector.showRealm(r); return; }
      }
    }
  });
}
