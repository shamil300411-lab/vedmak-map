/**
 * main-layers.mjs — Подключение стека слоёв MapLibre при `style.load` и точечное
 * обновление слоёв при изменении настроек вида (`viewPrefs`) и срезов хранилища (`store`).
 */

import { MOD_PATH, DEFAULT_MAP_ID, getViewPrefs, getFogState, canUserSketch } from "./store.mjs";
import {
  NAVAL_STAMPS, getStampsCatalog, getAllVisiblePlaces,
  registerInstantPlaceSprites, registerAllStamps, upgradeStampsToHd,
  addPlacesAndLabelLayers, addPlacesBuildingGuardLayer, refreshPlacesLayer,
  syncPlacesNightLights, setupPlaceDragging
} from "./places.mjs";
import {
  addRealmsLayers, addRealmsOverlayLabelsLayer, addRealmsHeraldryAndEditorLayers, refreshRealmsLayer
} from "./realms.mjs";
import { addRoadsLayers, refreshRoadsLayer } from "./roads.mjs";
import { addRiversLayers, addRiversLabelsLayer, refreshRiversLayer } from "./rivers.mjs";
import { addHazardsLayers, refreshHazardsLayer } from "./hazards.mjs";
import { addWarZonesLayers, refreshWarZonesLayer } from "./war-zones.mjs";
import { addRulerLayers, refreshTravelTrailLayer, refreshPlannedRouteLayer } from "./ruler.mjs";
import { refreshTokensLayer, bindActorDropToMap, bindTokenMarqueeSelection } from "./tokens.mjs";
import { addKingdomLayers, refreshKingdomLayer } from "./kingdom.mjs";
import { addChronicleLayers, refreshChronicleLayer } from "./chronicle.mjs";
import { applyAtmosphere } from "./atmosphere.mjs";
import { addFogLayers, refreshFogLayer } from "./fog.mjs";
import { bindForestMap, refreshForestCarving } from "./forest-layer.mjs";
import { addSeaDecorLayer } from "./sea-decor.mjs";
import { addSketchesLayers, refreshSketchesLayer } from "./sketches.mjs";
import {
  bindGroundMap, refreshGroundForestClearing, startBasePyramidPrefetch
} from "./tile-stream.mjs";
import { fetchCachedBitmap } from "./asset-cache.mjs";

export function createLayersManager(host) {
  function tokenLayerOpts(map) {
    return {
      mapId: () => host.getMapId(),
      getMap: () => map,
      getMode: () => host.getMode(),
      onSelectToken: tok => host.getInspector()?.showToken(tok),
      onRequestGroup: ids => host.getInspector()?.openCreateGroupModal(ids)
    };
  }

  function kingdomLayerOpts() {
    return {
      mapId: () => host.getMapId(),
      onSelectPlace: place => host.getInspector()?.showPlace(place),
      onSelectToken: tok => host.getInspector()?.showToken(tok)
    };
  }

  async function mountMapLayers(map, preset, ctx, dataReady, updateTravelScaleBar) {
    await dataReady;
    if (ctx?.signal?.aborted || host.getMap() !== map || !map?.style) return;
    const activeMapId = host.getMapId();
    const { stageEl, calPillEl, loadingPillEl } = host.getDom();

    bindGroundMap(map, activeMapId);
    bindForestMap(map, activeMapId);
    const beforeForest = map.getLayer("vm-forest") ? "vm-forest" : undefined;
    if (activeMapId === DEFAULT_MAP_ID) addSeaDecorLayer(map, beforeForest);
    addRiversLayers(map, beforeForest);
    addRoadsLayers(map, beforeForest);
    addRealmsLayers(map, beforeForest);
    addWarZonesLayers(map);
    addHazardsLayers(map);
    addKingdomLayers(map);
    addChronicleLayers(map);
    addRulerLayers(map);
    addSketchesLayers(map);
    addPlacesAndLabelLayers(map);
    addRiversLabelsLayer(map);
    addRealmsOverlayLabelsLayer(map);
    addPlacesBuildingGuardLayer(map);
    addRealmsHeraldryAndEditorLayers(map);
    addFogLayers(map);
    host.getWeatherFx()?.attachLayers?.();

    // Туман края листа (внешняя маска + запечённая дымка) — над линиями границ, но под походами, летописью, значками и подписями.
    if (map.getLayer("vm-sheet-mist") || map.getLayer("vm-sheet-outer")) {
      const all = map.getStyle().layers;
      const BORDER = /^vm-(realms-border|realm-edges|custom-realms-border|custom-edges|frontline)/;
      let last = -1;
      all.forEach((l, i) => { if (BORDER.test(l.id)) last = i; });
      const next = last >= 0 ? all[last + 1]?.id : undefined;
      if (next) {
        if (map.getLayer("vm-sheet-outer")) map.moveLayer("vm-sheet-outer", next);
        if (map.getLayer("vm-sheet-mist")) map.moveLayer("vm-sheet-mist", next);
      }
    }

    // Тени облаков (cloud-shadows.mjs) создаются лениво ТОЛЬКО при включении 3D-режима (0 МБ VRAM и 0 rAF в 2D!).
    host.setCloudShadows(null);
    host.setMapReady(true);

    if (getViewPrefs().show3D) host.apply3DTerrain(map, true, false);
    applyAtmosphere(stageEl, calPillEl, map);
    host.refresh3DAtmo(map);

    refreshRiversLayer(map, activeMapId);
    refreshRealmsLayer(map, activeMapId);
    refreshRoadsLayer(map, activeMapId);
    refreshWarZonesLayer(map, activeMapId);
    refreshHazardsLayer(map, activeMapId);
    refreshChronicleLayer(map, activeMapId);
    refreshTravelTrailLayer(map, activeMapId);
    refreshPlannedRouteLayer(map, activeMapId);
    refreshSketchesLayer(map, activeMapId);
    host.syncPlannedRoutePill();
    refreshFogLayer(map, activeMapId);
    host.getLiveCursors()?.syncEnabled?.();
    if (host.isOpen()) host.getWeatherFx()?.start?.();
    refreshTokensLayer(map, tokenLayerOpts(map));
    updateTravelScaleBar();
    setupPlaceDragging(map, ctx);
    bindActorDropToMap(stageEl, map, ctx);
    bindTokenMarqueeSelection(stageEl, map, ctx);

    // Фаза 1: обзорные значки + только видимые на z=5.0 пины (например, 1 файл sea_monster_kraken.webp = 20 КБ вместо 4.54 МБ атласов!)
    const signal = ctx?.signal;
    registerInstantPlaceSprites(map);
    await preloadVisibleOverviewPins(map, activeMapId, signal);
    if (signal?.aborted || host.getMap() !== map || !map.style) return;
    host.setLastAppliedPrefs({ ...getViewPrefs() });
    host.syncToolbarState();
    host.syncSceneButtons();
    await refreshPlacesLayer(map, activeMapId);
    if (signal?.aborted || host.getMap() !== map || !map.style) return;
    refreshKingdomLayer(map, kingdomLayerOpts());
    host.getRuler()?.refresh();
    loadingPillEl?.classList.remove("show");

    // Фаза 2: откладываем 1.95 МБ `atlas.webp` (132 не-HD штампа) до z >= 5.25 (или 1500 мс простоя после тайлов),
    // а 1.89 МБ `atlas_hd.webp` (42 столицы Ultra-HD, без дублей в `atlas.webp`) — до z >= 5.5 (до появления штампов на z=6.0!).
    let baseStampsPromise = null;
    let hdTriggered = false;
    let baseIdleTimer = 0;
    signal?.addEventListener("abort", () => {
      if (baseIdleTimer) { clearTimeout(baseIdleTimer); baseIdleTimer = 0; }
    }, { once: true });

    const triggerBaseStamps = () => {
      if (baseIdleTimer) { clearTimeout(baseIdleTimer); baseIdleTimer = 0; }
      if (!baseStampsPromise && !signal?.aborted && map.style) {
        baseStampsPromise = registerAllStamps(map, activeMapId, { deferHd: true, signal }).catch(() => {});
      }
      return baseStampsPromise;
    };
    const triggerHd = () => {
      if (hdTriggered) return;
      hdTriggered = true;
      triggerBaseStamps();
      if (!signal?.aborted && map.style) upgradeStampsToHd(map, signal).catch(() => {});
    };
    const onZoomStamps = () => {
      const zNow = map.getZoom();
      if (!baseStampsPromise && zNow >= 5.25) triggerBaseStamps();
      if (!hdTriggered && zNow >= 5.5) triggerHd();
      if (baseStampsPromise && hdTriggered) map.off("zoom", onZoomStamps);
    };
    map.on("zoom", onZoomStamps);
    const zInit = map.getZoom();
    if (zInit >= 5.25) triggerBaseStamps();
    if (zInit >= 5.5) triggerHd();

    map.once("idle", () => {
      loadingPillEl?.classList.remove("show");
      if (!signal?.aborted && !baseStampsPromise) {
        baseIdleTimer = setTimeout(() => {
          baseIdleTimer = 0;
          if (!signal?.aborted) triggerBaseStamps();
        }, 1500);
      }
      if (preset.id === DEFAULT_MAP_ID) {
        startBasePyramidPrefetch({ centerLng: preset.center[0], centerLat: preset.center[1], includeFullZ6: true });
      }
    });
  }

  /** Подгружает только видимые на обзорном зуме pin-спрайты (`useLod === 0`), не качая весь 2.65 МБ атлас на z=5.0. */
  async function preloadVisibleOverviewPins(map, mapId, signal = null) {
    if (!map || !map.style || signal?.aborted) return;
    const z = map.getZoom?.() ?? 5;
    const cat = getStampsCatalog();
    if (!cat?.length) return;
    const catById = new Map(cat.map(s => [s.id, s]));
    const needed = new Set();
    for (const p of getAllVisiblePlaces(mapId)) {
      if (p.customImg) continue;
      const stamp = p.stamp || "town_fortified";
      const isMed = stamp.startsWith("med_") || p.personal || p.partyPin;
      const isNaval = !!p.naval || NAVAL_STAMPS.has(stamp);
      if (!isMed && !isNaval) continue;
      const tier = Number(p.tier) || 3;
      const rawMinz = p.minZoom;
      const parsedMinz = (rawMinz !== null && rawMinz !== undefined && rawMinz !== "") ? Number(rawMinz) : NaN;
      const minz = (Number.isFinite(parsedMinz) && parsedMinz > 0)
        ? parsedMinz
        : ((p.personal || p.partyPin) ? 4.0 : tier === 1 ? 3.5 : tier === 2 ? 4.8 : tier === 3 ? 5.9 : 6.7);
      if (minz <= z + 0.35 && !map.hasImage(`st_${stamp}`)) needed.add(stamp);
    }
    if (!needed.size) return;
    await Promise.all([...needed].map(async id => {
      if (signal?.aborted || !map.style) return;
      const item = catById.get(id);
      if (!item?.file) return;
      try {
        const bmp = await fetchCachedBitmap(`${MOD_PATH}/assets/stamps/${item.file}?v=8`, { priority: "high" });
        if (!bmp) return;
        try {
          if (!signal?.aborted && map.style && !map.hasImage(`st_${id}`)) {
            map.addImage(`st_${id}`, bmp, { pixelRatio: (item.size || 288) >= 240 ? 4 : 2 });
          }
        } finally {
          bmp.close?.();
        }
      } catch { /* fallback to atlas later */ }
    }));
  }

  function refreshKingdomAndTokens() {
    const map = host.getMap();
    if (!map || !host.isMapReady()) return;
    refreshKingdomLayer(map, kingdomLayerOpts());
    refreshTokensLayer(map, tokenLayerOpts(map));
  }

  async function refreshAllLayers() {
    host.setLastAppliedPrefs({ ...getViewPrefs() });
    host.syncToolbarState();
    host.syncSceneButtons();
    const map = host.getMap();
    if (!map || !host.isMapReady()) return;
    const activeMapId = host.getMapId();
    await refreshPlacesLayer(map, activeMapId);
    refreshRiversLayer(map, activeMapId);
    refreshRealmsLayer(map, activeMapId);
    refreshRoadsLayer(map, activeMapId);
    if (map.getLayer("vm-relief")) {
      map.setLayoutProperty("vm-relief", "visibility", getViewPrefs().showRelief ? "visible" : "none");
    }
    refreshGroundForestClearing(map, activeMapId);
    refreshForestCarving(map, activeMapId);
    refreshWarZonesLayer(map, activeMapId);
    refreshHazardsLayer(map, activeMapId);
    refreshChronicleLayer(map, activeMapId);
    refreshTravelTrailLayer(map, activeMapId);
    refreshPlannedRouteLayer(map, activeMapId);
    refreshSketchesLayer(map, activeMapId);
    host.syncPlannedRoutePill();
    refreshFogLayer(map, activeMapId);
    refreshTokensLayer(map, tokenLayerOpts(map));
    refreshKingdomLayer(map, kingdomLayerOpts());
    host.getWeatherFx()?.invalidate?.();
    host.getRuler()?.refresh();
  }

  /** Точечное обновление при изменении viewPrefs. */
  async function handleViewPrefsChanged() {
    const prev = host.getLastAppliedPrefs();
    const next = { ...getViewPrefs() };
    host.setLastAppliedPrefs(next);

    if (!prev) {
      await refreshAllLayers();
      return;
    }

    const changed = k => prev[k] !== next[k];
    const nonSidebarKeys = [
      "bordersMode", "showKingdomBorders", "showProvinceBorders", "showFrontline",
      "showRealmFills", "showRealmLabels", "showCustomBorders",
      "showPlaces", "showRoads", "showRelief", "show3D", "showHeraldry", "dropCaps",
      "showHazards", "showWarZones", "showTokens", "showKingdom", "showChronicle", "showTrail", "showPlannedRoute",
      "showSketches", "showCursors", "liveAtmosphere", "atmosphere", "mapId"
    ];
    if (!nonSidebarKeys.some(changed)) {
      host.applySidebarCollapsed(next.sidebarCollapsed);
      return;
    }

    host.syncToolbarState();
    const map = host.getMap();
    if (!map || !host.isMapReady()) return;
    const activeMapId = host.getMapId();

    if (changed("showPlaces") || changed("dropCaps")) {
      await refreshPlacesLayer(map, activeMapId);
      refreshGroundForestClearing(map, activeMapId, true);
    }
    const realmPrefChanged = [
      "bordersMode", "showKingdomBorders", "showProvinceBorders", "showFrontline",
      "showRealmFills", "showRealmLabels", "showCustomBorders", "showHeraldry", "dropCaps"
    ].some(changed);
    if (realmPrefChanged) refreshRealmsLayer(map, activeMapId);
    if (changed("showRoads")) {
      refreshRoadsLayer(map, activeMapId);
      refreshGroundForestClearing(map, activeMapId, true);
    }
    if (changed("showRelief") && map.getLayer("vm-relief")) {
      map.setLayoutProperty("vm-relief", "visibility", next.showRelief ? "visible" : "none");
    }
    if (changed("show3D")) host.apply3DTerrain(map, !!next.show3D);
    if (changed("showHazards")) refreshHazardsLayer(map, activeMapId);
    if (changed("showWarZones")) refreshWarZonesLayer(map, activeMapId);
    if (changed("showTokens")) refreshTokensLayer(map, tokenLayerOpts(map));
    if (changed("showKingdom")) refreshKingdomLayer(map, kingdomLayerOpts());
    if (changed("showChronicle")) refreshChronicleLayer(map, activeMapId);
    if (changed("atmosphere") || changed("showTrail") || changed("showPlannedRoute")) {
      if (changed("atmosphere")) syncPlacesNightLights(map);
      if (changed("showTrail")) refreshTravelTrailLayer(map, activeMapId);
      if (changed("showPlannedRoute")) {
        refreshPlannedRouteLayer(map, activeMapId);
        host.syncPlannedRoutePill();
      }
      host.getRuler()?.refresh();
    }
    if (changed("showSketches")) refreshSketchesLayer(map, activeMapId);
    if (changed("showCursors")) host.getLiveCursors()?.syncEnabled?.();
    if (changed("liveAtmosphere") || changed("showRoads") || changed("showPlaces") || changed("showHazards") || changed("atmosphere")) {
      host.getWeatherFx()?.syncEnabled?.();
    }
  }

  /** Точечное обновление по конкретному ключу store (минимум лишней работы GPU/воркеров). */
  async function handleStoreKeyChanged(key) {
    if (key === "showHandle") { host.syncHandleVisibility(); return; }
    if (key === "viewPrefs") { await handleViewPrefsChanged(); return; }
    host.syncHistoryButtons();
    const map = host.getMap();
    if (!map || !host.isMapReady()) return;
    const activeMapId = host.getMapId();
    const mode = host.getMode();
    const ruler = host.getRuler();

    if (key === "plannedRoute") {
      refreshPlannedRouteLayer(map, activeMapId);
      host.syncPlannedRoutePill();
      ruler?.refresh();
      return;
    }
    if (key === "sketches") { refreshSketchesLayer(map, activeMapId); return; }
    if (key === "allowPlayerSketches") {
      host.syncToolbarState();
      if (!canUserSketch() && (mode === "sketch-draw" || mode === "sketch-erase")) {
        host.setMode("browse");
        host.showToast("Ведущий отключил рисование «Углём» для игроков", "fa-highlighter");
      } else if (mode === "sketch-draw" || mode === "sketch-erase") {
        host.updateModeBanner();
      }
      return;
    }
    if (key === "travelTrail") { refreshTravelTrailLayer(map, activeMapId); ruler?.refresh(); return; }
    if (key === "forestEdits") {
      refreshGroundForestClearing(map, activeMapId, true);
      refreshForestCarving(map, activeMapId, true);
      return;
    }
    if (key === "hazards") {
      refreshHazardsLayer(map, activeMapId);
      host.getWeatherFx()?.invalidate?.();
      ruler?.refresh();
      return;
    }
    if (key === "warZones") {
      refreshWarZonesLayer(map, activeMapId);
      refreshHazardsLayer(map, activeMapId);
      ruler?.refresh();
      return;
    }
    if (key === "chronicle") { refreshChronicleLayer(map, activeMapId); return; }
    // Аудит R3 (MAP-2): места, угрозы, фишки и поселения фильтруются туманом у игрока — при смене тумана
    // (и при движении отряда, который его открывает) перерисовываем и их
    const refreshFogged = async () => {
      await refreshPlacesLayer(map, activeMapId);
      refreshWarZonesLayer(map, activeMapId);
      refreshHazardsLayer(map, activeMapId);
      refreshKingdomLayer(map, kingdomLayerOpts());
      host.getWeatherFx()?.invalidate?.();
    };
    if (key === "fog") {
      refreshFogLayer(map, activeMapId);
      refreshTokensLayer(map, tokenLayerOpts(map));
      await refreshFogged();
      return;
    }
    if (key === "tokens") {
      refreshTokensLayer(map, tokenLayerOpts(map));
      const fog = getFogState(activeMapId);
      if (fog.enabled) {
        refreshFogLayer(map, activeMapId);
        if (fog.autoParty !== false && !game.user.isGM) await refreshFogged();
      }
      ruler?.refresh();
      return;
    }
    if (key === "customRivers" || key === "riversOverrides") {
      refreshRiversLayer(map, activeMapId);
      refreshRoadsLayer(map, activeMapId);
      refreshGroundForestClearing(map, activeMapId, true);
      refreshForestCarving(map, activeMapId);
      host.getWeatherFx()?.invalidate?.();
      return;
    }
    if (key === "customRoads" || key === "roadsOverrides") {
      refreshRoadsLayer(map, activeMapId);
      refreshGroundForestClearing(map, activeMapId, true);
      refreshForestCarving(map, activeMapId);
      host.getWeatherFx()?.invalidate?.();
      return;
    }
    if (key === "realmsOverrides" || key === "customRealms" || key === "edgesOverrides" || key === "customEdges" || key === "borderPalette") {
      refreshRealmsLayer(map, activeMapId);
      return;
    }
    if (key === "placesOverrides" || key === "customPlaces" || key === "partyPins" || key === "personalPins") {
      await refreshPlacesLayer(map, activeMapId);
      refreshRoadsLayer(map, activeMapId);
      refreshGroundForestClearing(map, activeMapId, true);
      refreshForestCarving(map, activeMapId);
      host.getWeatherFx()?.invalidate?.();
      return;
    }
    await refreshAllLayers();
  }

  return {
    mountMapLayers,
    refreshAllLayers,
    refreshKingdomAndTokens,
    handleViewPrefsChanged,
    handleStoreKeyChanged
  };
}
