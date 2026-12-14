/**
 * main.mjs — Лёгкая точка входа локального модуля Foundry VTT v14 «vedmak-map»:
 *  - При старте Foundry грузит минимум кода (~25 КБ вместо 1.1 МБ): настройки, сокеты,
 *    верхний кожаный язычок, горячие клавиши, фасад `game.vedmakMap` и тихий дисковый прогрев.
 *  - Тяжёлый рантайм (`map-runtime.mjs`, MapLibre, слои, воркеры, инспекторы) подгружается
 *    динамически по первому открытию карты (`openCurtain` / `M` / `flyTo` / `syncView`).
 */

import { MOD_ID, MOD_PATH, DEFAULT_MAP_ID } from "./store-defaults.mjs";
import { registerSettings, onStoreChange, peekMapSlice } from "./store-core.mjs";
import { advancePatrolTokens } from "./store-tokens.mjs";
import { registerSocketHandler, onMapPing, onSyncView } from "./store-collab.mjs";
import { ensureCampaignBackupSynced } from "./store-backup.mjs";
import { warmGzipAssetToDisk, warmStartTilesPackToDisk } from "./asset-cache.mjs";
import { registerFoundryIntegrations, buildPublicApi, loadLightweightLookupMeta } from "./main-api.mjs";

let runtime = null;
let runtimePromise = null;
let handleEl = null;
let prefetchedOnce = false;
const pendingPresets = [];

function createHandle() {
  if (handleEl) return;
  handleEl = document.createElement("button");
  handleEl.id = "vedmak-map-handle";
  handleEl.type = "button";
  handleEl.title = "Открыть интерактивную карту Континента (M)";
  handleEl.innerHTML = `<span class="vm-handle-medal" aria-hidden="true"><i class="fa-solid fa-compass"></i></span><span class="vm-handle-txt"><small>Карта мира</small><b>Континент</b></span><span class="vm-kbd">M</span>`;
  handleEl.onclick = () => toggleCurtain();
  document.body.appendChild(handleEl);
  syncHandleVisibility();
}

function syncHandleVisibility() {
  if (!handleEl) return;
  const show = game.settings.get(MOD_ID, "showHandle") !== false;
  handleEl.style.display = show ? "" : "none";
}

function ensureRuntime() {
  if (runtime) return Promise.resolve(runtime);
  if (!runtimePromise) {
    runtimePromise = import("./map-runtime.mjs")
      .then(({ createMapRuntime }) => {
        runtime = createMapRuntime({ syncHandleVisibility, pendingPresets });
        pendingPresets.length = 0;
        return runtime;
      })
      .catch(err => {
        runtimePromise = null;
        console.error(`${MOD_ID} | map-runtime load failed:`, err);
        throw err;
      });
  }
  return runtimePromise;
}

/**
 * Тихий фоновый прогрев для Radmin VPN с рандомным джиттером (3.5–10 с):
 * греет ТОЛЬКО сжатые блобы в локальный IndexedDB/CacheStorage — без eval 1.06 МБ MapLibre,
 * без JSON.parse(world_bundle), без компиляции WASM и без декодирования геральдики!
 */
function prefetchMapInBackground() {
  if (prefetchedOnce) return;
  prefetchedOnce = true;
  const run = async () => {
    if (document.hidden) return;
    await warmGzipAssetToDisk(`${MOD_PATH}/lib/maplibre/maplibre-gl.js.gz?v=1`, `${MOD_PATH}/lib/maplibre/maplibre-gl.js?v=1`, { contentType: "text/javascript" }).catch(() => {});
    await warmGzipAssetToDisk(`${MOD_PATH}/data/world_bundle.json.gz?v=12`, `${MOD_PATH}/data/world_bundle.json?v=12`, { contentType: "application/json" }).catch(() => {});
    await warmGzipAssetToDisk(`${MOD_PATH}/assets/glyphs/glyphs.pack.gz?v=1`, `${MOD_PATH}/assets/glyphs/glyphs.pack.bin?v=1`, { contentType: "application/octet-stream" }).catch(() => {});
    await warmGzipAssetToDisk(`${MOD_PATH}/lib/vedmak_terrain.wasm.gz?v=4`, `${MOD_PATH}/lib/vedmak_terrain.wasm?v=4`, { contentType: "application/wasm" }).catch(() => {});
    await warmGzipAssetToDisk(`${MOD_PATH}/data/continent_dem.bin.gz?v=4`, `${MOD_PATH}/data/continent_dem.bin?v=4`, { contentType: "application/octet-stream" }).catch(() => {});
    await warmStartTilesPackToDisk().catch(() => {});
  };
  const jitterMs = 3500 + Math.round(Math.random() * 6500);
  if (typeof requestIdleCallback === "function") {
    setTimeout(() => requestIdleCallback(() => { run().catch(() => {}); }, { timeout: 6000 }), jitterMs);
  } else {
    setTimeout(() => { run().catch(() => {}); }, jitterMs + 500);
  }
}

export async function openCurtain() {
  const rt = await ensureRuntime();
  return rt.openCurtain();
}

export function closeCurtain() {
  runtime?.closeCurtain?.();
}

export function toggleCurtain() {
  return runtime?.isOpen?.() ? closeCurtain() : openCurtain();
}

const bootHost = {
  getMapId: () => runtime?.getMapId?.() ?? DEFAULT_MAP_ID,
  isOpen: () => !!runtime?.isOpen?.(),
  getRuntime: () => runtime,
  ensureRuntime,
  openCurtain,
  closeCurtain,
  toggleCurtain,
  registerMapPreset(spec) {
    if (runtime) return runtime.registerMapPreset(spec);
    if (!spec?.id || !spec?.tilesUrl) throw new Error("registerMapPreset: required id and tilesUrl");
    pendingPresets.push(spec);
    return spec;
  },
  hasPreset(id) {
    const key = String(id || "");
    if (!key) return false;
    if (key === DEFAULT_MAP_ID) return true;
    if (runtime) return !!runtime.hasPreset?.(key);
    return pendingPresets.some(p => p?.id === key);
  }
};

/* ------------------------------ Хуки Foundry VTT v14 ------------------------------ */

Hooks.once("init", () => {
  registerSettings();
});

Hooks.once("ready", () => {
  registerSocketHandler();
  onMapPing(payload => {
    if (runtime) {
      runtime.showPingOnMap(payload);
    } else if (payload?.pull && payload.userId !== game.user?.id) {
      ensureRuntime().then(rt => rt.showPingOnMap(payload)).catch(() => {});
    }
  });
  onSyncView(payload => {
    if (!payload || payload.userId === game.user?.id) return;
    ensureRuntime().then(rt => rt.handleSyncView(payload)).catch(() => {});
  });

  createHandle();
  prefetchMapInBackground();
  ensureCampaignBackupSynced(DEFAULT_MAP_ID).catch(() => {});

  onStoreChange(key => {
    if (key === "showHandle") {
      syncHandleVisibility();
      return;
    }
    runtime?.handleStoreKeyChanged?.(key);
  });

  // Перехват Ctrl+Z / Ctrl+Y и Escape в capture-фазе при открытой карте
  window.addEventListener("keydown", e => {
    if (!runtime?.isOpen?.()) return;
    runtime.handleKeydownCapture(e);
  }, true);

  // Глобальные клавиши M (открыть/закрыть) и [ (свернуть/развернуть боковую панель)
  window.addEventListener("keydown", e => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) return;
    if (runtime?.isOpen?.() && (e.key === "[" || e.key === "х" || e.key === "Х") && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      runtime.toggleSidebar();
      return;
    }
    if ((e.key === "m" || e.key === "M" || e.key === "ь" || e.key === "Ь") && !e.ctrlKey && !e.altKey && !e.metaKey) {
      if (game.settings.get(MOD_ID, "hotkeyEnabled") !== false) {
        e.preventDefault();
        toggleCurtain();
      }
    }
  });

  registerFoundryIntegrations(bootHost);
  game.vedmakMap = buildPublicApi(bootHost);
  loadLightweightLookupMeta().catch(() => {});

  // Автопродвижение патрулей и караванов при смене дней в календаре (только активный ведущий; защита от повтора при смене activeGM)
  let lastPatrolDay = Math.floor((game.time?.worldTime ?? 0) / 86400);
  Hooks.on("updateWorldTime", (worldTime) => {
    const curDay = Math.floor((Number(worldTime) || 0) / 86400);
    const prevLocalDay = lastPatrolDay;
    lastPatrolDay = curDay;
    if (game.users?.activeGM?.id !== game.user?.id) return;
    const mapId = bootHost.getMapId();
    const rawClock = game.settings.get(MOD_ID, "patrolClock");
    const clock = (rawClock && typeof rawClock === "object" && !Array.isArray(rawClock)) ? rawClock : {};
    const storedDay = Number(clock[mapId]);
    const hasStored = Number.isFinite(storedDay);
    if (hasStored && curDay < storedDay) {
      game.settings.set(MOD_ID, "patrolClock", { ...clock, [mapId]: curDay }).catch(() => {});
      return;
    }
    const baseDay = hasStored ? Math.max(storedDay, prevLocalDay) : prevLocalDay;
    const deltaDays = curDay - baseDay;
    if (deltaDays <= 0 || deltaDays > 365) return;
    const toks = peekMapSlice("tokens", mapId) || [];
    if (toks.some(t => t.patrol?.enabled && Array.isArray(t.patrol.points) && t.patrol.points.length >= 2)) {
      game.settings.set(MOD_ID, "patrolClock", { ...clock, [mapId]: curDay }).catch(() => {});
      advancePatrolTokens(deltaDays, mapId).catch(err => console.warn(`${MOD_ID} | patrol tick:`, err));
    }
  });

  console.log(`${MOD_ID} | Интерактивная карта Континента Ведьмака (1272) готова.`);
});
