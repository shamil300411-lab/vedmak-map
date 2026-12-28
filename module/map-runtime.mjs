/**
 * map-runtime.mjs — Лениво подгружаемое ядро интерактивной карты Континента (vedmak-map):
 *  - Загружается ТОЛЬКО при открытии шторки (M / клик по язычку / flyTo / syncView),
 *    разгружая холодный старт Foundry VTT.
 *  - Управляет жизненным циклом MapLibre, контроллерами, 3D-рельефом, тенями облаков,
 *    воркерами покраски тайлов, инспектором и слоями кампании.
 */

import {
  DEFAULT_MAP_ID, escHtml, formatLngLat, haversineKm, isGM,
  getMapSlice, getViewPrefs, setViewPrefs, isVisibleToUser,
  patchRoadOverride, upsertCustomRoad, patchRiverOverride, upsertCustomRiver,
  canUserSketch,
  onHistoryChange, undoLastMapChange, redoLastMapChange,
  setPlannedRoute, clearPlannedRoute, setLocalMapOpen
} from "./store.mjs";
import { loadPlacesAssets, syncPlacesNightLights, getAllVisiblePlaces, unbindPlacesMap } from "./places.mjs";
import { loadRealmsAssets, getCanonicalRealms, getEffectiveRealm, createRealmDrawer, createEdgeDrawer, createGeometryEditor } from "./realms.mjs";
import { loadRoadsAssets, getRoadGroupById, createRoadDrawer } from "./roads.mjs";
import { loadRiversAssets, getVisibleRivers, createRiverDrawer } from "./rivers.mjs";
import { getVisibleHazards } from "./hazards.mjs";
import { getVisibleWarZones } from "./war-zones.mjs";
import { createRulerController, framePlannedRoute } from "./ruler.mjs";
import {
  clearTokenSelection, hasTokenSelection, clearTokenMarkers,
  getPartyMapPosition, groupTokens, ungroupToken, setSelectedTokenIds, getSelectedTokenIds
} from "./tokens.mjs";
import { registerKingdomHooks, clearKingdomMarkers } from "./kingdom.mjs";
import { applyAtmosphere } from "./atmosphere.mjs";
import { createInspector } from "./inspector.mjs";
import {
  registerContinentForestProtocol, createForestBrushController, triggerForestAssetsPreload, unbindForestMap
} from "./forest-layer.mjs";
import { createWeatherFxController } from "./weather-fx.mjs";
import { createSketchController } from "./sketches.mjs";
import { createLiveCursorsController } from "./cursors.mjs";
import { setFogBounds, isPointFoggedForUser } from "./fog.mjs";
import { rollRoadEncounter } from "./encounters.mjs";
import {
  registerContinentGroundProtocol, registerContinentReliefProtocol, registerContinentDemProtocol,
  hydrateStartTilesPack, attachViewportTilePrefetcher, prewarmTerrainWorkers, getTileStreamStats,
  unbindGroundMap
} from "./tile-stream.mjs";
import {
  initElevationEngine, isElevationReady, sampleElevation, analyzeRouteElevation
} from "./elevation.mjs";
import { loadGlyphPack } from "./asset-cache.mjs";

import {
  CONTINENT_PRESET, computeMapPixelRatio, registerGlyphProtocol,
  buildMapStyle, ensureMapLibreLoaded, createTerrain3DController
} from "./main-style.mjs";
import { createMapUI } from "./main-ui.mjs";
import { createLayersManager } from "./main-layers.mjs";
import {
  bindMapPinging, bindHoverTooltips, bindContextMenu, bindMapClickHandler
} from "./main-interactions.mjs";

function normalizeTitle(s) {
  return String(s ?? "").replace(/\s*\([^)]*\)\s*/g, "").trim().toLowerCase();
}

export function createMapRuntime({ syncHandleVisibility, pendingPresets = [] } = {}) {
  const presets = new Map([[CONTINENT_PRESET.id, CONTINENT_PRESET]]);

  let map = null;
  let mapReady = false;
  let isOpen = false;
  let activeMapId = DEFAULT_MAP_ID;
  let mode = "browse";
  let ruler = null;
  let inspector = null;
  let realmDrawer = null;
  let edgeDrawer = null;
  let geomEditor = null;
  let roadDrawer = null;
  let riverDrawer = null;
  let forestBrush = null;
  let sketchCtl = null;
  let liveCursors = null;
  let weatherFx = null;
  let cloudShadows = null;
  let cloudShadowsLoading = null;
  let detachTilePrefetcher = null;
  let pingPullMode = false;
  let wasRecentPingFn = () => false;
  let assetsPromise = null;
  let lastAppliedPrefs = null;
  let dprResizeTimer = 0;
  let pausedFoundryTicker = false;
  let overviewActive = false;
  let overviewWatched = null;
  let mapAbort = null;
  let initPromise = null;
  let initEpoch = 0;

  function updateMapHeaderFromPreset(preset) {
    const { curtainEl } = mapUI.getDom();
    if (!curtainEl || !preset) return;
    const titleEl = curtainEl.querySelector("[data-vm-title]");
    const subEl = curtainEl.querySelector("[data-vm-sub]");
    if (titleEl) titleEl.textContent = preset.title || "Карта";
    if (subEl) subEl.textContent = preset.subtitle ?? "";
  }

  function teardownMapInstance() {
    setLocalMapOpen(false);
    initEpoch++;
    initPromise = null;
    mapAbort?.abort?.();
    mapAbort = null;
    if (detachTilePrefetcher) { detachTilePrefetcher(); detachTilePrefetcher = null; }
    liveCursors?.destroy?.();
    liveCursors = null;
    weatherFx?.destroy?.();
    weatherFx = null;
    sketchCtl?.destroy?.();
    sketchCtl = null;
    forestBrush?.destroy?.();
    forestBrush = null;
    cloudShadows?.destroy?.();
    cloudShadows = null;
    cloudShadowsLoading = null;
    ruler?.setActive?.(false);
    inspector?.close?.();
    clearTokenSelection();
    clearTokenMarkers();
    clearKingdomMarkers();
    overviewActive = false;
    overviewWatched = null;
    if (dprResizeTimer) { clearTimeout(dprResizeTimer); dprResizeTimer = 0; }
    const oldMap = map;
    map = null;
    mapReady = false;
    unbindGroundMap(oldMap);
    unbindForestMap(oldMap);
    unbindPlacesMap(oldMap);
    if (oldMap) {
      oldMap.remove();
    }
  }

  async function ensureCloudShadows(m) {
    if (cloudShadows) return cloudShadows;
    if (activeMapId !== DEFAULT_MAP_ID || !m || m !== map) return null;
    if (!cloudShadowsLoading) {
      cloudShadowsLoading = import("./cloud-shadows.mjs")
        .then(({ createCloudShadows }) => {
          if (m !== map || activeMapId !== DEFAULT_MAP_ID) return null;
          cloudShadows = createCloudShadows(m, CONTINENT_PRESET.bounds);
          if (!isOpen) cloudShadows?.pause?.();
          return cloudShadows;
        })
        .catch(err => {
          console.warn("vedmak-map | cloud-shadows load failed:", err);
          return null;
        })
        .finally(() => { cloudShadowsLoading = null; });
    }
    return cloudShadowsLoading;
  }

  const terrain3D = createTerrain3DController(() => cloudShadows, ensureCloudShadows);

  function activePreset() {
    return presets.get(activeMapId) ?? CONTINENT_PRESET;
  }

  function registerMapPreset(spec) {
    if (!spec?.id || !spec?.tilesUrl) throw new Error("registerMapPreset: required id and tilesUrl");
    const isDefault = spec.id === DEFAULT_MAP_ID;
    const next = {
      ...CONTINENT_PRESET,
      layeredForest: isDefault ? CONTINENT_PRESET.layeredForest : false,
      subtitle: isDefault ? CONTINENT_PRESET.subtitle : "",
      ...spec
    };
    if (spec.tileMaxZoom == null && spec.maxZoom != null) next.tileMaxZoom = Math.floor(spec.maxZoom);
    if (!isDefault && next.bounds) setFogBounds(next.id, next.bounds);
    presets.set(spec.id, next);
    return presets.get(spec.id);
  }

  async function setActiveMap(mapId) {
    if (!presets.has(mapId)) return false;
    activeMapId = mapId;
    await setViewPrefs({ mapId });
    updateMapHeaderFromPreset(activePreset());
    if (map) {
      teardownMapInstance();
      await initMapOnce();
    }
    return true;
  }

  const host = {
    activePreset,
    getMapId: () => activeMapId,
    getMap: () => map,
    getMapSignal: () => mapAbort?.signal ?? null,
    isOpen: () => isOpen,
    isMapReady: () => mapReady,
    setMapReady: v => { mapReady = !!v; },
    setCloudShadows: cs => { cloudShadows = cs; },
    getMode: () => mode,
    setMode: m => setMode(m),
    getPingPullMode: () => pingPullMode,
    setPingPullMode: on => { pingPullMode = !!on; },
    wasRecentPing: () => wasRecentPingFn(),
    getRuler: () => ruler,
    getInspector: () => inspector,
    getRealmDrawer: () => realmDrawer,
    getEdgeDrawer: () => edgeDrawer,
    getGeomEditor: () => geomEditor,
    getRoadDrawer: () => roadDrawer,
    getRiverDrawer: () => riverDrawer,
    getForestBrush: () => forestBrush,
    getSketchCtl: () => sketchCtl,
    getLiveCursors: () => liveCursors,
    getWeatherFx: () => weatherFx,
    getLastAppliedPrefs: () => lastAppliedPrefs,
    setLastAppliedPrefs: p => { lastAppliedPrefs = p; },
    refresh3DAtmo: m => terrain3D.refresh3DAtmo(m),
    apply3DTerrain: (m, on, animate) => terrain3D.apply3DTerrain(m, on, animate),
    getDom: () => mapUI.getDom(),
    hideHoverTip: () => mapUI.hideHoverTip(),
    hideContextMenu: () => mapUI.hideContextMenu(),
    updateModeBanner: () => mapUI.updateModeBanner(),
    showToast: (msg, icon) => mapUI.showMapToast(msg, icon),
    syncHandleVisibility: () => syncHandleVisibility?.(),
    syncHistoryButtons: () => mapUI.syncHistoryButtons(),
    syncPlannedRoutePill: () => mapUI.syncPlannedRoutePill(),
    syncToolbarState: () => mapUI.syncToolbarState(),
    syncSceneButtons: () => mapUI.syncSceneButtons(),
    applySidebarCollapsed: v => mapUI.applySidebarCollapsed(v),
    showWholeMap: opts => showWholeMap(opts),
    openCurtain: () => openCurtain(),
    closeCurtain: () => closeCurtain(),
    toggleCurtain: () => toggleCurtain(),
    runMapUndo: () => runMapUndo(),
    runMapRedo: () => runMapRedo(),
    refreshAllLayers: () => layersMgr.refreshAllLayers(),
    ensureAssetsLoading: () => ensureAssetsLoading(),
    showPingOnMap: payload => showPingOnMap(payload),
    captureSnapshot: opts => captureSnapshot(opts),
    registerMapPreset,
    setActiveMap
  };

  const mapUI = createMapUI(host);
  const layersMgr = createLayersManager(host);

  for (const spec of pendingPresets) {
    try { registerMapPreset(spec); } catch (err) { console.warn("vedmak-map | pending preset:", err); }
  }

  function setMode(nextMode) {
    if (mode === "draw-realm" && nextMode !== "draw-realm") realmDrawer?.clear();
    if (mode === "draw-edge" && nextMode !== "draw-edge") edgeDrawer?.clear();
    if (mode === "edit-geom" && nextMode !== "edit-geom") geomEditor?.cancel();
    if (mode === "draw-road" && nextMode !== "draw-road") roadDrawer?.clear();
    if (mode === "draw-river" && nextMode !== "draw-river") riverDrawer?.clear();
    const isForestMode = m => m === "forest-plant" || m === "forest-replace" || m === "forest-clear";
    const isSketchMode = m => m === "sketch-draw" || m === "sketch-erase";
    if (isSketchMode(nextMode) && !canUserSketch()) {
      ui.notifications?.warn?.("Ведущий временно отключил «Уголь разведчика» для игроков.");
      nextMode = "browse";
    }
    if (isForestMode(nextMode)) triggerForestAssetsPreload();
    if (isForestMode(mode) && !isForestMode(nextMode)) forestBrush?.hideCursor();
    if (isSketchMode(mode) && !isSketchMode(nextMode)) sketchCtl?.cancel();
    mode = nextMode;

    if (map) {
      if (mode === "select-tokens" || isForestMode(mode) || isSketchMode(mode)) map.dragPan?.disable?.();
      else map.dragPan?.enable?.();
    }

    const { mapHostEl, curtainEl } = mapUI.getDom();
    mapHostEl?.classList.toggle("vm-crosshair", [
      "ping", "add-place", "add-personal", "add-party-pin", "draw-realm", "draw-edge", "draw-road", "draw-river",
      "add-hazard", "add-warzone", "add-chronicle", "add-token", "fog-reveal", "fog-hide", "select-tokens",
      "forest-plant", "forest-replace", "forest-clear", "sketch-draw", "sketch-erase"
    ].includes(mode));
    mapHostEl?.classList.toggle("vm-drag-mode", mode === "drag-places");

    if (curtainEl) {
      for (const b of curtainEl.querySelectorAll("[data-mode-btn]")) {
        b.classList.toggle("active", b.dataset.modeBtn === mode);
      }
    }
    mapUI.updateModeBanner();
  }

  /** Весь лист карты на экране: от Драконьих гор до Офира. */
  function showWholeMap({ duration = 700 } = {}) {
    const preset = presets.get(activeMapId);
    if (!map || !preset?.bounds) return;
    const [w, s, e, n] = preset.bounds;
    const { curtainEl } = mapUI.getDom();
    const sb = curtainEl?.querySelector(".vm-sidebar");
    const sbOpen = sb && !curtainEl.classList.contains("vm-sidebar-collapsed");
    const left = sbOpen ? Math.round(sb.getBoundingClientRect().right) + 16 : 24;
    const cam = map.cameraForBounds([[w, s], [e, n]], { padding: { top: 24, bottom: 48, left, right: 64 } });
    if (!cam) return;
    map.setMaxBounds(null);
    if (cam.zoom < map.getMinZoom()) map.setMinZoom(Math.max(1, cam.zoom - 0.05));
    overviewActive = true;
    watchOverviewExit();
    map.easeTo({ center: cam.center, zoom: cam.zoom, pitch: 0, bearing: 0, duration });
  }

  function watchOverviewExit() {
    if (!map || overviewWatched === map) return;
    overviewWatched = map;
    map.on("moveend", () => {
      if (!overviewActive) return;
      const preset = presets.get(activeMapId);
      const [mw, ms, me, mn] = preset?.maxBounds ?? preset?.bounds ?? [];
      const b = map.getBounds();
      if (!(b.getWest() >= mw && b.getEast() <= me && b.getSouth() >= ms && b.getNorth() <= mn)) return;
      overviewActive = false;
      map.setMaxBounds(preset.maxBounds ?? null);
      map.setMinZoom(preset.minZoom);
    });
  }

  async function runMapUndo() {
    if (mode === "edit-geom" && geomEditor?.isActive()) { geomEditor.undo(); mapUI.updateModeBanner(); return true; }
    if (mode === "draw-realm" && realmDrawer?.count() > 0) { realmDrawer.undo(); mapUI.updateModeBanner(); return true; }
    if (mode === "draw-edge" && edgeDrawer?.count() > 0) { edgeDrawer.undo(); mapUI.updateModeBanner(); return true; }
    if (mode === "draw-road" && roadDrawer?.count() > 0) { roadDrawer.undo(); mapUI.updateModeBanner(); return true; }
    if (mode === "draw-river" && riverDrawer?.count() > 0) { riverDrawer.undo(); mapUI.updateModeBanner(); return true; }
    if (ruler?.isActive() && ruler.count?.() > 0) { ruler.undo(); return true; }

    const res = await undoLastMapChange(activeMapId);
    mapUI.syncHistoryButtons();
    if (res.ok) {
      mapUI.showMapToast(`Откат (Ctrl+Z): ${res.label} · Ctrl+Y — вернуть`, "fa-rotate-left");
      return true;
    }
    mapUI.showMapToast("История изменений карты пуста", "fa-clock-rotate-left");
    return false;
  }

  async function runMapRedo() {
    const res = await redoLastMapChange(activeMapId);
    mapUI.syncHistoryButtons();
    if (res.ok) {
      mapUI.showMapToast(`Возвращено (Ctrl+Y): ${res.label}`, "fa-rotate-right");
      return true;
    }
    return false;
  }

  function ensureAssetsLoading() {
    if (!assetsPromise) {
      assetsPromise = Promise.all([
        loadPlacesAssets(), loadRealmsAssets(), loadRoadsAssets(), loadRiversAssets(),
        initElevationEngine().catch(() => false)
      ]);
    }
    return assetsPromise;
  }

  /** Отрисовать пульсирующий ведьмачий пинг на карте (работает у всех игроков и ведущего). */
  function showPingOnMap(payload) {
    if (!payload || (payload.mapId && payload.mapId !== activeMapId)) return;
    const lng = Number(payload.lng), lat = Number(payload.lat);
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;

    if (!isOpen) {
      if (payload.pull && payload.userId !== game.user?.id) {
        openCurtain().then(async () => {
          for (let i = 0; i < 45 && !mapReady; i++) await new Promise(r => setTimeout(r, 80));
          showPingOnMap(payload);
        }).catch(() => {});
      }
      return;
    }
    if (!map || !mapReady) return;

    if (payload.pull && payload.userId !== game.user?.id) {
      map.easeTo({ center: [lng, lat], zoom: Math.max(map.getZoom(), 6.0), duration: 750 });
    }

    const el = document.createElement("div");
    el.className = `vm-ping-marker${payload.pull ? " is-pull" : ""}`;
    el.style.setProperty("--ping-color", payload.color || "#e8c06c");
    el.innerHTML = `
      <span class="vm-ping-wrap">
        <span class="vm-ping-ring r1"></span>
        <span class="vm-ping-ring r2"></span>
        <span class="vm-ping-ring r3"></span>
        <span class="vm-ping-core"></span>
        <span class="vm-ping-lbl">${escHtml(payload.userName || "Пинг")}</span>
      </span>
    `;
    const mk = new window.maplibregl.Marker({ element: el, anchor: "center", subpixelPositioning: true })
      .setLngLat([lng, lat])
      .addTo(map);
    setTimeout(() => mk.remove(), 3700);
  }

  async function initMapOnce() {
    if (map) {
      map.resize();
      return;
    }
    if (initPromise) return initPromise;
    const epoch = ++initEpoch;
    const run = (async () => {
      const { curtainEl, stageEl, mapHostEl, loadingPillEl } = mapUI.getDom();
      loadingPillEl?.classList.add("show");
      // Параллельно прогреваем Web Workers покраски, данные, глифы, стартовый пакет тайлов и MapLibre!
      const dataReady = ensureAssetsLoading();
      if (activeMapId === DEFAULT_MAP_ID) {
        prewarmTerrainWorkers();
        hydrateStartTilesPack().catch(() => {});
      }
      loadGlyphPack().catch(() => {});
      try {
        await ensureMapLibreLoaded();
      } catch (err) {
        console.error("vedmak-map | MapLibre load failed:", err);
      }
      if (epoch !== initEpoch || map) return;
      if (!window.maplibregl) {
        loadingPillEl?.classList.remove("show");
        ui.notifications?.error?.("vedmak-map: библиотека MapLibre GL не загружена.");
        return;
      }

      window.maplibregl.setMaxParallelImageRequests?.(32);
      registerGlyphProtocol(window.maplibregl);
      registerContinentGroundProtocol(window.maplibregl);
      registerContinentReliefProtocol(window.maplibregl);
      registerContinentDemProtocol(window.maplibregl);
      registerContinentForestProtocol(window.maplibregl);
      const preset = activePreset();
      updateMapHeaderFromPreset(preset);
      mapAbort?.abort?.();
      mapAbort = new AbortController();
      const { signal } = mapAbort;
      if (preset.id !== DEFAULT_MAP_ID && preset.bounds) setFogBounds(preset.id, preset.bounds);
      const ctx = {
        mapId: () => activeMapId,
        signal,
        isOpen: () => isOpen,
        getMap: () => map,
        getMode: () => mode,
        setMode: m => setMode(m),
        editGeometry: spec => {
          if (!geomEditor) return;
          inspector?.close();
          mode = "edit-geom";
          geomEditor.start(spec);
          mapUI.updateModeBanner();
        },
        branchRoad: (originCoord, parentRoad) => {
          if (!roadDrawer) return;
          setMode("draw-road");
          roadDrawer.startBranch(originCoord, parentRoad);
          mapUI.updateModeBanner();
        },
        extendRoad: (parentRoad, fromStart = false) => {
          if (!roadDrawer) return;
          setMode("draw-road");
          roadDrawer.startExtend(parentRoad, fromStart);
          mapUI.updateModeBanner();
        },
        branchRiver: (originCoord, parentRiver) => {
          if (!riverDrawer) return;
          setMode("draw-river");
          riverDrawer.startBranch(originCoord, parentRiver);
          mapUI.updateModeBanner();
        },
        extendRiver: (parentRiver, fromStart = false) => {
          if (!riverDrawer) return;
          setMode("draw-river");
          riverDrawer.startExtend(parentRiver, fromStart);
          mapUI.updateModeBanner();
        },
        scaleUnit: () => activePreset().scaleUnit || "km",
        closeCurtain: () => closeCurtain(),
        showToast: (msg, icon) => mapUI.showMapToast(msg, icon),
        captureSnapshot: opts => captureSnapshot(opts),
        openEncounter: (enc, opts) => inspector?.openEncounterModal?.(enc, opts),
        ruler: null,
        onSelectToken: tok => inspector?.showToken(tok),
        onRequestGroup: ids => inspector?.openCreateGroupModal(ids),
        onRulerToggled: on => {
          curtainEl?.querySelector("[data-act-ruler]")?.classList.toggle("active", on);
          curtainEl?.querySelector("[data-act-ruler-mini]")?.classList.toggle("active", on);
        }
      };

      map = new window.maplibregl.Map({
        container: mapHostEl,
        style: buildMapStyle(preset),
        center: preset.center,
        zoom: preset.zoom,
        minZoom: preset.minZoom,
        maxZoom: preset.maxZoom,
        maxBounds: preset.maxBounds,
        maxPitch: 72,
        boxZoom: false,
        pixelRatio: computeMapPixelRatio(),
        maxCanvasSize: [5120, 2880],
        anisotropicFilterPitch: 0,
        canvasContextAttributes: { antialias: true, powerPreference: "high-performance" },
        fadeDuration: 0,
        maxTileCacheSize: 80,
        maxTileCacheZoomLevels: 3,
        refreshExpiredTiles: false,
        cancelPendingTileRequestsWhileZooming: true,
        attributionControl: false
      });
      map._vmMapId = preset.id;
      map._vmPresetBounds = preset.bounds;
      ctx.getMap = () => map;
      if (detachTilePrefetcher) { detachTilePrefetcher(); detachTilePrefetcher = null; }
      if (preset.id === DEFAULT_MAP_ID) detachTilePrefetcher = attachViewportTilePrefetcher(map);

      window.addEventListener("resize", () => {
        if (!map) return;
        clearTimeout(dprResizeTimer);
        dprResizeTimer = setTimeout(() => {
          if (!map) return;
          const want = computeMapPixelRatio();
          if (Math.abs((map.getPixelRatio?.() ?? 1) - want) > 0.01) map.setPixelRatio(want);
          else if (isOpen) map.resize();
        }, 120);
      }, { signal });

      map.addControl(new window.maplibregl.NavigationControl({ showCompass: true, showZoom: true }), "bottom-right");

      const insEl = curtainEl.querySelector("[data-vm-inspector]");
      const modEl = curtainEl.querySelector("[data-vm-modal]");
      inspector = createInspector(insEl, modEl, ctx);
      inspector.showWarZone = wz => import("./inspector-events.mjs").then(m => m.showWarZoneStandalone(insEl, modEl, ctx, inspector, wz));
      inspector.openWarZoneModal = opts => import("./inspector-events.mjs").then(m => m.openWarZoneModalStandalone(insEl, modEl, ctx, inspector, opts));
      ruler = createRulerController(map, curtainEl.querySelector("[data-vm-ruler-card]"), ctx);
      ctx.ruler = ruler;

      realmDrawer = createRealmDrawer(map, coords => inspector.openCustomRealmModal({ coords }));
      edgeDrawer = createEdgeDrawer(map, coords => inspector.openCustomEdgeModal({ coords }));
      geomEditor = createGeometryEditor(map, () => mapUI.updateModeBanner());
      roadDrawer = createRoadDrawer(map, async (coords, meta) => {
        if (meta?.mode === "extend" && meta.parentRoad) {
          const parent = meta.parentRoad;
          const base = (parent.rawCoords || parent.coords || []).map(p => [Number(p[0]), Number(p[1])]);
          const ext = coords.slice(1);
          const merged = meta.fromStart ? [...ext.reverse(), ...base] : [...base, ...ext];
          const baseId = parent.baseId || parent.id;
          if (parent.custom) await upsertCustomRoad({ ...parent, id: baseId, coords: merged }, activeMapId);
          else await patchRoadOverride(baseId, { coords: merged }, activeMapId);
          const fresh = getRoadGroupById(baseId, activeMapId);
          if (fresh) inspector.showRoad(fresh);
          mapUI.showMapToast(`Маршрут «${parent.ru}» продлён`, "fa-route");
          return;
        }
        inspector.openCustomRoadModal({
          coords,
          presetKind: meta?.presetKind || null,
          suggestedName: meta?.suggestedName || ""
        });
      }, () => activeMapId);

      riverDrawer = createRiverDrawer(map, async (coords, meta) => {
        if (meta?.mode === "extend" && meta.parentRiver) {
          const parent = meta.parentRiver;
          const base = (parent.rawCoords || parent.coords || []).map(p => [Number(p[0]), Number(p[1])]);
          const ext = coords.slice(1);
          const merged = meta.fromStart ? [...ext.reverse(), ...base] : [...base, ...ext];
          if (parent.custom) await upsertCustomRiver({ ...parent, coords: merged }, activeMapId);
          else await patchRiverOverride(parent.id, { coords: merged }, activeMapId);
          const fresh = getVisibleRivers(activeMapId).find(x => x.id === parent.id);
          if (fresh) inspector.showRiver(fresh);
          mapUI.showMapToast(`Русло реки «${parent.ru}» продлено`, "fa-water");
          return;
        }
        inspector.openCustomRiverModal({
          coords,
          presetKind: meta?.presetKind || null,
          presetColor: meta?.presetColor || null,
          suggestedName: meta?.suggestedName || ""
        });
      }, () => activeMapId);
      forestBrush = createForestBrushController(map, stageEl, ctx);
      sketchCtl = createSketchController(map, stageEl, ctx);
      liveCursors = createLiveCursorsController(map, stageEl, ctx);
      weatherFx = createWeatherFxController(map, stageEl, ctx);
      const pingCtl = bindMapPinging(stageEl, map, host);
      wasRecentPingFn = pingCtl.wasRecentPing;
      ctx.wasRecentPing = pingCtl.wasRecentPing;
      bindHoverTooltips(map, host);
      bindContextMenu(map, host);

      const scaleLineEl = curtainEl?.querySelector("[data-vm-scale-line]");
      const scaleKmEl = curtainEl?.querySelector("[data-vm-scale-km]");
      const scaleDaysEl = curtainEl?.querySelector("[data-vm-scale-days]");
      const hudCoordsEl = curtainEl?.querySelector("[data-vm-hud-coords]");
      const hudZoomEl = curtainEl?.querySelector("[data-vm-hud-zoom]");
      const compassSvgEl = curtainEl?.querySelector("[data-vm-compass] svg");
      let scaleRaf = 0;
      let lastScaleKey = "";
      let lastBearing = NaN;
      let lastHudTs = 0;

      function applyTravelScaleBarNow() {
        scaleRaf = 0;
        if (!map) return;
        const bearing = map.getBearing();
        if (compassSvgEl && Math.abs(bearing - lastBearing) > 0.05) {
          lastBearing = bearing;
          compassSvgEl.style.transform = `rotate(${-bearing.toFixed(1)}deg)`;
        }
        const c = map.getCenter();
        const p1 = map.project(c);
        const ll2 = map.unproject([p1.x + 110, p1.y]);
        const rawKm = Math.max(1, haversineKm([c.lng, c.lat], [ll2.lng, ll2.lat]));
        const steps = [1, 2, 3, 5, 10, 15, 20, 25, 50, 100, 200, 300, 500, 1000];
        const niceKm = steps.reduce((best, s) => (Math.abs(s - rawKm) < Math.abs(best - rawKm) ? s : best), 100);
        const px = Math.max(44, Math.min(160, Math.round((niceKm / rawKm) * 110)));
        const walkTxt = niceKm < 15
          ? ` · ~${Math.max(1, Math.round(niceKm / 3.75))} ч. пешком`
          : ` · ~${(niceKm / 30).toFixed(niceKm < 30 ? 1 : 0)} дн. пешком`;
        const key = `${px}:${niceKm}:${walkTxt}`;
        if (key !== lastScaleKey) {
          lastScaleKey = key;
          if (scaleLineEl) scaleLineEl.style.width = `${px}px`;
          if (scaleKmEl) scaleKmEl.textContent = `${niceKm} км`;
          if (scaleDaysEl) scaleDaysEl.textContent = walkTxt;
        }
        const zStr = map.getZoom().toFixed(2);
        if (hudZoomEl && hudZoomEl.textContent !== ` · зум ${zStr}`) {
          if (hudCoordsEl && hudCoordsEl.textContent === "Загрузка карты…") {
            hudCoordsEl.textContent = formatLngLat(c.lng, c.lat);
          }
          hudZoomEl.textContent = ` · зум ${zStr}`;
        }
      }

      function updateTravelScaleBar() {
        if (!scaleRaf) scaleRaf = requestAnimationFrame(applyTravelScaleBarNow);
      }
      signal.addEventListener("abort", () => {
        if (scaleRaf) { cancelAnimationFrame(scaleRaf); scaleRaf = 0; }
      }, { once: true });

      map.once("style.load", () => layersMgr.mountMapLayers(map, preset, ctx, dataReady, updateTravelScaleBar));
      map.on("move", updateTravelScaleBar);
      map.on("mousemove", e => {
        if (!hudCoordsEl || map.isMoving?.()) return;
        const now = performance.now();
        if (now - lastHudTs < 65) return;
        lastHudTs = now;
        const elev = activeMapId === DEFAULT_MAP_ID ? sampleElevation(e.lngLat.lng, e.lngLat.lat) : null;
        hudCoordsEl.textContent = elev
          ? `${formatLngLat(e.lngLat.lng, e.lngLat.lat)} · ${elev.formatted}`
          : formatLngLat(e.lngLat.lng, e.lngLat.lat);
        if (hudZoomEl) hudZoomEl.textContent = ` · зум ${map.getZoom().toFixed(2)}`;
      });

      bindMapClickHandler(map, host);
    })();
    initPromise = run;
    try {
      await run;
    } finally {
      if (initPromise === run) initPromise = null;
    }
  }

  async function handleSyncView(payload) {
    if (!payload || payload.userId === game.user?.id) return;
    if (payload.mapId && payload.mapId !== activeMapId) return;
    if (!isOpen) await openCurtain();
    for (let i = 0; i < 40 && !mapReady; i++) await new Promise(r => setTimeout(r, 80));
    map?.flyTo?.({
      center: [Number(payload.lng), Number(payload.lat)],
      zoom: Number(payload.zoom || 5.4),
      bearing: Number(payload.bearing || 0),
      pitch: Number(payload.pitch || 0),
      duration: 900
    });
    mapUI.showMapToast(`${payload.userName || "Ведущий"} показывает участок карты`, "fa-eye");
  }

  async function openCurtain() {
    mapUI.createCurtainDOM();
    mapUI.syncSceneButtons();
    const { curtainEl } = mapUI.getDom();
    isOpen = true;
    setLocalMapOpen(true);
    document.body.classList.add("vm-map-open");
    curtainEl.classList.add("open");
    try {
      if (globalThis.canvas?.app?.ticker?.started) {
        globalThis.canvas.app.ticker.stop();
        pausedFoundryTicker = true;
      }
    } catch { /* ignore */ }
    await initMapOnce();
    if (!isOpen) return;
    if (mapReady) {
      // PERF-4: календарь менялся, пока карта была закрыта, — догоняем атмосферу один раз при открытии.
      if (calDirty) onCal();
      weatherFx?.start?.();
      if (getViewPrefs().show3D) cloudShadows?.resume?.();
    }
    liveCursors?.syncEnabled?.();
    setTimeout(() => map?.resize(), 220);
  }

  function closeCurtain() {
    if (!isOpen) return;
    const { curtainEl, scenePopEl } = mapUI.getDom();
    setMode("browse");
    mapUI.hideHoverTip();
    mapUI.hideContextMenu();
    scenePopEl?.classList.remove("show");
    weatherFx?.stop?.();
    cloudShadows?.pause?.();
    liveCursors?.notifyLeave?.();
    isOpen = false;
    setLocalMapOpen(false);
    liveCursors?.syncEnabled?.();
    document.body.classList.remove("vm-map-open");
    curtainEl?.classList.remove("open");
    if (pausedFoundryTicker) {
      pausedFoundryTicker = false;
      try { globalThis.canvas?.app?.ticker?.start?.(); } catch { /* ignore */ }
    }
  }

  function toggleCurtain() {
    return isOpen ? closeCurtain() : openCurtain();
  }

  async function captureSnapshot(opts = {}) {
    if (!isOpen) await openCurtain();
    for (let i = 0; i < 45 && !mapReady; i++) await new Promise(r => setTimeout(r, 80));
    if (!map) return null;
    if (Number.isFinite(Number(opts.lng)) && Number.isFinite(Number(opts.lat))) {
      map.jumpTo({
        center: [Number(opts.lng), Number(opts.lat)],
        zoom: Number.isFinite(Number(opts.zoom)) ? Number(opts.zoom) : Math.max(map.getZoom(), 6.2)
      });
    }
    const { captureAndOpenSnapshotModal } = await import("./map-snapshot.mjs");
    return captureAndOpenSnapshotModal(map, host, opts);
  }

  async function focusMapTarget(target) {
    if (!target || !Number.isFinite(Number(target.lng)) || !Number.isFinite(Number(target.lat))) return false;
    if (target.mapId && target.mapId !== activeMapId) {
      await setActiveMap(target.mapId);
    }
    await openCurtain();
    for (let i = 0; i < 45 && !mapReady; i++) await new Promise(r => setTimeout(r, 80));
    const zoom = target.kind === "realm" ? 5.6 : 6.9;
    map?.flyTo?.({ center: [Number(target.lng), Number(target.lat)], zoom, duration: 800 });
    showPingOnMap({ lng: target.lng, lat: target.lat, mapId: activeMapId, userName: target.label || "Точка", color: "#e8c06c", pull: false });
    if (target.kind === "place") {
      const full = (target.item?.id && getAllVisiblePlaces(activeMapId).find(p => p.id === target.item.id)) || target.item;
      inspector?.showPlace?.(full);
    } else if (target.kind === "hazard") {
      const full = (target.item?.id && getVisibleHazards(activeMapId).find(h => h.id === target.item.id)) || target.item;
      inspector?.showHazard?.(full);
    } else if (target.kind === "warZone") {
      const full = (target.item?.id && getVisibleWarZones(activeMapId).find(w => w.id === target.item.id)) || target.item;
      inspector?.showWarZone?.(full);
    } else if (target.kind === "realm") {
      const rid = target.item?.id || target.id;
      const full = (rid ? getEffectiveRealm(rid, null, activeMapId) : null) || target.item;
      inspector?.showRealm?.(full);
    } else if (target.kind === "token") {
      inspector?.showToken?.(target.item);
    }
    return true;
  }

  async function focusByLookup({ uuid = "", name = "" } = {}) {
    await ensureAssetsLoading();
    const places = getAllVisiblePlaces(activeMapId);
    if (uuid) {
      const byPlace = places.find(p =>
        p.actorUuid === uuid || p.sceneUuid === uuid || p.journalUuid === uuid
        || (Array.isArray(p.tomeUuids) && p.tomeUuids.includes(uuid))
      );
      if (byPlace) return focusMapTarget({ kind: "place", item: byPlace, lng: byPlace.lng, lat: byPlace.lat, label: byPlace.ru });
      // Игроку — только фишки, которые он видит на карте (не gmOnly и не под туманом), иначе поиск выдаёт врагов.
      const tok = getMapSlice("tokens", activeMapId).find(t => isVisibleToUser(t)
        && !isPointFoggedForUser(t.lng, t.lat, activeMapId)
        && (t.actorUuid === uuid || (t.isGroup && t.members?.some(m => (isGM() || !m.gmOnly) && m.actorUuid === uuid))));
      if (tok) return focusMapTarget({ kind: "token", item: tok, lng: tok.lng, lat: tok.lat, label: tok.name });
      const hz = getVisibleHazards(activeMapId).find(h => h.journalUuid === uuid || h.monsterUuid === uuid);
      if (hz) return focusMapTarget({ kind: "hazard", item: hz, lng: hz.lng, lat: hz.lat, label: hz.name });
    }
    const q = normalizeTitle(name);
    if (q && q.length >= 3) {
      const exactPlace = places.find(p => normalizeTitle(p.ru) === q);
      if (exactPlace) return focusMapTarget({ kind: "place", item: exactPlace, lng: exactPlace.lng, lat: exactPlace.lat, label: exactPlace.ru });
      const exactHz = getVisibleHazards(activeMapId).find(h => normalizeTitle(h.name) === q);
      if (exactHz) return focusMapTarget({ kind: "hazard", item: exactHz, lng: exactHz.lng, lat: exactHz.lat, label: exactHz.name });
      if (activeMapId === DEFAULT_MAP_ID) {
        for (const f of getCanonicalRealms()) {
          const r = getEffectiveRealm(f.properties.id, null, activeMapId);
          if (!r || normalizeTitle(r.ru) !== q) continue;
          const rLng = Number(r.label_lng ?? f.properties.label_lng);
          const rLat = Number(r.label_lat ?? f.properties.label_lat);
          if (!isGM() && Number.isFinite(rLng) && Number.isFinite(rLat) && isPointFoggedForUser(rLng, rLat, activeMapId)) continue;
          return focusMapTarget({ kind: "realm", item: r, lng: rLng, lat: rLat, label: r.ru });
        }
      }
    }
    return false;
  }

  function handleKeydownCapture(e) {
    if (!isOpen) return;
    const tag = document.activeElement?.tagName;
    const { curtainEl, ctxMenuEl, scenePopEl } = mapUI.getDom();
    if (e.key === "Escape") {
      if (tag === "SELECT" && document.activeElement?.matches?.(":open")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (hasTokenSelection()) clearTokenSelection();
      else if (ctxMenuEl?.classList.contains("show")) mapUI.hideContextMenu();
      else if (mode !== "browse") setMode("browse");
      else if (scenePopEl?.classList.contains("show")) scenePopEl.classList.remove("show");
      else if (curtainEl?.querySelector("[data-vm-modal]")?.classList.contains("show")) curtainEl.querySelector("[data-vm-modal]").classList.remove("show");
      else if (ruler?.isActive?.()) ruler.setActive(false);
      else closeCurtain();
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) return;
    if (e.code === "KeyZ") {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.shiftKey) runMapRedo();
      else runMapUndo();
    } else if (e.code === "KeyY") {
      e.preventDefault();
      e.stopImmediatePropagation();
      runMapRedo();
    }
  }

  function toggleSidebar() {
    const { curtainEl } = mapUI.getDom();
    const collapsed = curtainEl?.classList.contains("vm-sidebar-collapsed") ?? !!getViewPrefs().sidebarCollapsed;
    mapUI.setSidebarCollapsed(!collapsed);
  }

  // Хуки, актуальные только при активном рантайме карты
  registerKingdomHooks(() => {
    if (isOpen && map && mapReady) layersMgr.refreshKingdomAndTokens();
  });

  Hooks.on("canvasReady", () => mapUI.syncSceneButtons());
  Hooks.on("updateScene", () => mapUI.syncSceneButtons());
  Hooks.on("createScene", () => mapUI.syncSceneButtons());
  Hooks.on("deleteScene", () => mapUI.syncSceneButtons());

  onHistoryChange(() => mapUI.syncHistoryButtons());

  // PERF-4: при закрытой карте атмосферу и ночные огни не пересчитываем, только помечаем.
  let calDirty = false;
  const onCal = () => {
    if (!isOpen || !map || !mapReady) { calDirty = true; return; }
    calDirty = false;
    const { stageEl, calPillEl } = mapUI.getDom();
    applyAtmosphere(stageEl, calPillEl, map);
    terrain3D.refresh3DAtmo(map);
    syncPlacesNightLights(map);
    ruler?.refresh();
  };
  Hooks.on("vedmakCalendarChanged", onCal);
  Hooks.on("updateWorldTime", onCal);
  Hooks.on("updateSetting", setting => {
    if (setting?.key === "vedmak.calendarWeather" || setting?.key === "vedmak.calendar") onCal();
  });

  return {
    openCurtain,
    closeCurtain,
    toggleCurtain,
    isOpen: () => isOpen,
    isMapReady: () => mapReady,
    getMap: () => map,
    getMapId: () => activeMapId,
    setActiveMap,
    registerMapPreset,
    hasPreset: id => presets.has(String(id || "")),
    showWholeMap,
    setMode,
    runMapUndo,
    runMapRedo,
    refreshAllLayers: () => layersMgr.refreshAllLayers(),
    handleStoreKeyChanged: key => layersMgr.handleStoreKeyChanged(key),
    showPingOnMap,
    captureSnapshot,
    handleSyncView,
    focusMapTarget,
    focusByLookup,
    handleKeydownCapture,
    toggleSidebar,
    isGpuWeatherActive: () => !!weatherFx?.isGpuActive?.(),
    getGpuWeatherStats: () => weatherFx?.getStats?.() ?? null,
    getActiveCursorsCount: () => liveCursors?.countActive?.() ?? 0,
    getPartyPosition: (mapId = activeMapId) => getPartyMapPosition(mapId),
    groupTokens: (ids, opts, mapId = activeMapId) => groupTokens(ids, opts, mapId),
    ungroupToken: (id, opts, mapId = activeMapId) => ungroupToken(id, opts, mapId),
    selectTokens: ids => setSelectedTokenIds(ids),
    getSelectedTokens: () => getSelectedTokenIds(),
    setPlannedRoute: (route, mapId = activeMapId) => setPlannedRoute(route, mapId),
    clearPlannedRoute: (mapId = activeMapId) => clearPlannedRoute(mapId),
    framePlannedRoute: (mapId = activeMapId) => framePlannedRoute(map, mapId),
    rollEncounter: (lng, lat, opts = {}) => {
      const enc = rollRoadEncounter(lng ?? map?.getCenter()?.lng ?? -1.3, lat ?? map?.getCenter()?.lat ?? 7.5, opts);
      inspector?.openEncounterModal?.(enc, opts);
      return enc;
    },
    getTileStreamStats,
    isElevationReady,
    sampleElevation,
    analyzeRouteElevation,
    flyTo: async (lng, lat, zoom = 6.8, opts = {}) => {
      const o = (zoom && typeof zoom === "object") ? zoom : (opts ?? {});
      const z = (zoom && typeof zoom === "object") ? Number(zoom.zoom ?? 6.8) : Number(zoom);
      const targetMapId = o.mapId || "";
      if (targetMapId && targetMapId !== activeMapId) {
        await setActiveMap(targetMapId);
      }
      if (!isOpen) await openCurtain();
      for (let i = 0; i < 45 && !mapReady; i++) await new Promise(r => setTimeout(r, 80));
      map?.flyTo({ center: [Number(lng), Number(lat)], zoom: Number.isFinite(z) ? z : 6.8, duration: Number(o.duration ?? 700) });
    },
    syncView: () => {
      if (!map || !isGM()) return false;
      const c = map.getCenter();
      return { lng: c.lng, lat: c.lat, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), mapId: activeMapId };
    }
  };
}
