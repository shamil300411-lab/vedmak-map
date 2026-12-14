/**
 * tile-stream.mjs — Быстрый потоковый загрузчик и умный предзагрузчик тайлов Континента:
 *  - Точная сетка существующих тайлов z=4..8 (0 лишних 404-запросов за пределами материка).
 *  - Единый LRU-кэш WebP-тайлов в памяти (ground + forest) с дедупликацией параллельных запросов
 *    и `cache: "force-cache"` (мгновенный возврат с диска после F5 без ETag-задержек Foundry).
 *  - Фоновый прогрев всей базовой пирамиды Континента z=4 + z=5 + z=6 (~13 МБ на весь мир)
 *    с автоматической уступкой канала видимым тайлам экрана.
 *  - Живой направленный предзагрузчик при перетаскивании карты (кольцо вокруг экрана +
 *    опережение на 2 тайла по вектору движения + центр следующего зума z+1 в покое).
 */

import { MOD_PATH, DEFAULT_MAP_ID, peekMapSlice, getViewPrefs, getStoreRevision, isGM } from "./store.mjs";
import { probeTerrain, loadPlacesAssets, getAllVisiblePlaces, NAVAL_STAMPS, getTerrainProbeSnapshot, CANON_SWAMP_POLYS_RAW } from "./places.mjs";
import { loadRiversAssets, getVisibleRivers, CANON_LAKES } from "./rivers.mjs";
import { loadRoadsAssets, getVisibleRoads, getVisibleBridges } from "./roads.mjs";
import {
  fetchCachedBuffer, diskPutBatch, absAssetUrl,
  START_PACK_MARK, START_PACK_URL
} from "./asset-cache.mjs";
import { initElevationEngine, getElevationWorkerPayload } from "./elevation.mjs";

const TILE_PX = 512;
const MASK_SZ = 64;

// Точные диапазоны существующих тайлов [minX, maxX, minY, maxY] на диске (без единой «дырки»)
export const CONTINENT_TILE_RANGES = {
  4: [6, 9, 6, 9],          //  16 тайлов
  5: [13, 18, 13, 18],      //  36 тайлов
  6: [29, 35, 28, 35],      //  56 тайлов
  7: [59, 70, 57, 71],      // 180 тайлов
  8: [118, 140, 114, 143]   // 690 тайлов (вкл. северный ряд y=114 за Драконьими горами!)
};

// Компактная битовая маска 691 непустого лесного тайла из 978 (z=4..8, 123 байта -> 0 HTTP/IDB для 287 пустых океанских/пустынных тайлов!)
const FOREST_NONEMPTY_B64 = "YGaAx3Ec9/f7+Xy+3////8///M//+I2/+I//+I//8M///u///v9/n/8/U/of/f8P/PsH//2D//7Bd//g+3/wvz/wfxy7+Aj8/wb+/wP//4H//8D/f+D/P+D3C/D7C/j9B/j+A3x/Af6/QAB/+J8//v+f/39MAMjn//8D";
const FOREST_BITSET_OFFSETS = { 4: 0, 5: 16, 6: 52, 7: 108, 8: 288 };
const EMPTY_WEBP_B64 = "UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==";

let forestNonEmptyBits = null;
let emptyForestWebpBuf = null;

function decodeBase64Bytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Возвращает `true`, если канонический лесной тайл (z, x, y) содержит хотя бы 1 непрозрачный пиксель (0 HTTP для 287 пустых тайлов!). */
export function hasForestTileData(z, x, y) {
  const r = CONTINENT_TILE_RANGES[z];
  if (!r || x < r[0] || x > r[1] || y < r[2] || y > r[3]) return false;
  if (!forestNonEmptyBits) forestNonEmptyBits = decodeBase64Bytes(FOREST_NONEMPTY_B64);
  const bit = FOREST_BITSET_OFFSETS[z] + (y - r[2]) * (r[1] - r[0] + 1) + (x - r[0]);
  return ((forestNonEmptyBits[bit >> 3] >>> (bit & 7)) & 1) === 1;
}

/** Кэшированный 34-байтовый полностью прозрачный 1×1 WebP-буфер (0 сети, 0 IDB). */
export function getEmptyForestTileBuffer() {
  if (!emptyForestWebpBuf) emptyForestWebpBuf = decodeBase64Bytes(EMPTY_WEBP_B64).buffer;
  return emptyForestWebpBuf;
}

function getTerrainPaintSignature(mapId = DEFAULT_MAP_ID) {
  const prefs = getViewPrefs();
  const showRoads = prefs.showRoads !== false ? 1 : 0;
  const showPlaces = prefs.showPlaces !== false ? 1 : 0;
  const gm = isGM() ? 1 : 0;
  return `${mapId}|g:${gm}|sr:${showRoads}|sp:${showPlaces}|rv:${getStoreRevision("riversOverrides")}:${getStoreRevision("customRivers")}|rd:${getStoreRevision("roadsOverrides")}:${getStoreRevision("customRoads")}|pl:${getStoreRevision("placesOverrides")}:${getStoreRevision("customPlaces")}|fg:${gm ? 0 : getStoreRevision("fog")}`;
}

function hasAnyHydroOrRoadInTile(z, tx, ty, mapId = DEFAULT_MAP_ID) {
  const n = 2 ** z;
  const pad = 0.30;
  const toLng = x => (x / n) * 360 - 180;
  const toLat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const west = toLng(tx - pad);
  const east = toLng(tx + 1 + pad);
  const south = toLat(ty + 1 + pad);
  const north = toLat(ty - pad);

  const riversAll = getVisibleRivers(mapId);
  for (let i = 0; i < riversAll.length; i++) {
    const rv = riversAll[i];
    if (z + 0.8 < (rv.minZoom || 4)) continue;
    const bb = rv.bbox;
    if (bb && bb[2] >= west && bb[0] <= east && bb[3] >= south && bb[1] <= north) return true;
  }

  const prefs = getViewPrefs();
  if (prefs.showRoads !== false) {
    const roadsAll = getVisibleRoads(mapId);
    for (let i = 0; i < roadsAll.length; i++) {
      const rd = roadsAll[i];
      if (rd.kind === "sea") continue;
      const bb = rd.bbox;
      if (bb && bb[2] >= west && bb[0] <= east && bb[3] >= south && bb[1] <= north) return true;
    }
    if (z >= 6) {
      const bridgesAll = getVisibleBridges(mapId);
      for (let i = 0; i < bridgesAll.length; i++) {
        const br = bridgesAll[i];
        if (br.lng >= west && br.lng <= east && br.lat >= south && br.lat <= north) return true;
      }
    }
  }

  if (prefs.showPlaces !== false) {
    const placesAll = getAllVisiblePlaces(mapId);
    for (let i = 0; i < placesAll.length; i++) {
      const p = placesAll[i];
      if (p.naval || p.personal || p.partyPin || NAVAL_STAMPS.has(p.stamp) || (p.stamp || "").startsWith("med_")) continue;
      if (p.lng >= west && p.lng <= east && p.lat >= south && p.lat <= north) return true;
    }
  }
  return false;
}

const CACHE_MAX_PER_KIND = 140; // ~16 МБ ОЗУ в сумме (вся база z4-z6 = 108 тайлов + 32 горячих z7-z8; остальное в IDB/CacheStorage за ~1 мс!)

const caches = {
  ground: new Map(),
  forest: new Map()
};
const inFlight = new Map();

let groundProtocolRegistered = false;
let reliefProtocolRegistered = false;
let demProtocolRegistered = false;
let groundVer = 0;
let workerStats = { wasmTiles: 0, jsTiles: 0, wasmMsSum: 0, totalPaintMsSum: 0, reliefTiles: 0, reliefMsSum: 0, wasmReadyCount: 0 };
let groundLastSig = "";
let groundTimer = 0;
let groundActiveMap = null;
let groundActiveMapId = DEFAULT_MAP_ID;
let activeDemandCount = 0; // Сколько видимых тайлов прямо сейчас запросил MapLibre

// Переиспользуемые 64×64 служебные буферы и LRU-кэш готовых тайлов земли с вырубкой (в 100× быстрее попиксельного цикла!)
let gBlurCanvas = null;
let gBlurCtx = null;
let gDeltaCanvas = null;
let gDeltaCtx = null;
let gDeltaImg = null;
const groundRenderedCache = new Map(); // Резервный LRU-кэш на случай отключённых Web Workers
const GROUND_RENDER_CACHE_MAX = 32;

/* ===================== ПУЛ WEB WORKERS ДЛЯ ПОКРАСКИ ТАЙЛОВ ВНЕ ГЛАВНОГО ПОТОКА ===================== */

let workerPool = null; // [{ w, pending: Map<jobId, {resolve, reject, sig}>, inFlight: number, wasmSent, wasmReady, staticSynced, detailSent }]
let workerPoolDisabled = false;
let workerJobSeq = 1;
let workerLastSyncKey = "";
let wasmReadyPromise = null;
let resolveWasmReady = null;
let detailRawU8 = null;
let detailLoadPromise = null;

function resolveTerrainWorkerUrl() {
  const isBundled = typeof __VM_BUNDLED__ !== "undefined" && __VM_BUNDLED__;
  if (isBundled) return absAssetUrl(`${MOD_PATH}/terrain-worker.bundle.mjs`);
  return new URL("./terrain-worker.mjs", import.meta.url);
}

function ensureTerrainWorkerPool() {
  if (workerPoolDisabled) return null;
  if (workerPool) return workerPool;
  if (typeof Worker !== "function" || typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function") {
    workerPoolDisabled = true;
    return null;
  }
  try {
    const count = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) >> 1));
    const url = resolveTerrainWorkerUrl();
    wasmReadyPromise = new Promise(resolve => { resolveWasmReady = resolve; });
    const pool = [];
    for (let i = 0; i < count; i++) {
      const w = new Worker(url, { type: "module" });
      const slot = { w, pending: new Map(), inFlight: 0, wasmSent: false, wasmReady: false, staticSynced: false, detailSent: false };
      w.onmessage = ev => {
        const msg = ev.data;
        if (msg?.cmd === "wasmReady" || msg?.type === "wasmReady") {
          slot.wasmReady = !!msg.ok;
          if (slot.wasmReady) {
            workerStats.wasmReadyCount++;
            resolveWasmReady?.(true);
            resolveWasmReady = null;
          }
          return;
        }
        const job = slot.pending.get(msg?.jobId);
        if (!job) {
          msg?.bmp?.close?.();
          return;
        }
        slot.pending.delete(msg.jobId);
        slot.inFlight = Math.max(0, slot.inFlight - 1);
        if (job.aborted || job.sig?.aborted) {
          msg.bmp?.close?.();
          if (!job.aborted) job.reject(new DOMException("Aborted", "AbortError"));
          return;
        }
        if (msg.empty) {
          job.resolve(null);
          return;
        }
        if (msg.error || !msg.bmp) {
          job.reject(new Error(msg.error || "worker paint failed"));
          return;
        }
        if (job.kind === "dem") {
          // 3D raster-dem: без статистики покраски
        } else if (job.kind === "relief") {
          workerStats.reliefTiles++;
          workerStats.reliefMsSum += Number(msg.ms) || 0;
        } else if (msg.usedWasm) {
          workerStats.wasmTiles++;
          workerStats.totalPaintMsSum += Number(msg.ms) || 0;
          workerStats.wasmMsSum += Number(msg.wasmMs) || 0;
        } else {
          workerStats.jsTiles++;
        }
        job.resolve(msg.bmp);
      };
      w.onerror = err => {
        console.warn("vedmak-map | terrain-worker error, falling back to main thread:", err?.message || err);
        workerPoolDisabled = true;
        workerPool = null;
        resolveWasmReady?.(false);
        resolveWasmReady = null;
        for (const s of pool) {
          for (const j of s.pending.values()) j.reject(new Error("worker_fallback"));
          s.pending.clear();
          try { s.w.terminate(); } catch {}
        }
      };
      pool.push(slot);
    }
    workerPool = pool;
    return workerPool;
  } catch (err) {
    console.warn("vedmak-map | terrain-worker unavailable:", err);
    workerPoolDisabled = true;
    resolveWasmReady?.(false);
    resolveWasmReady = null;
    return null;
  }
}

/** Заблаговременный прогрев пула Web Workers и WASM параллельно с загрузкой MapLibre! */
export function prewarmTerrainWorkers() {
  const pool = ensureTerrainWorkerPool();
  if (!pool) return;
  syncWasmToWorkersIfReady(pool);
  if (!getElevationWorkerPayload()) {
    initElevationEngine().then(ok => {
      if (ok && workerPool) syncWasmToWorkersIfReady(workerPool);
    }).catch(() => {});
  }
}

function waitForAnyWasmWorker(pool, sig, timeoutMs = 1500) {
  if (!pool) return Promise.resolve(false);
  if (pool.some(s => s.wasmReady)) return Promise.resolve(true);
  if (sig?.aborted) return Promise.reject(new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (ok, err = null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      sig?.removeEventListener("abort", onAbort);
      if (err) reject(err);
      else resolve(ok);
    };
    const onAbort = () => finish(false, new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(() => finish(pool.some(s => s.wasmReady)), timeoutMs);
    sig?.addEventListener("abort", onAbort, { once: true });
    wasmReadyPromise?.then(ok => finish(ok)).catch(() => finish(false));
  });
}

function ensureDetailBytesForWorkers() {
  if (detailRawU8) return Promise.resolve(detailRawU8);
  if (detailLoadPromise) return detailLoadPromise;
  detailLoadPromise = (async () => {
    try {
      const buf = await fetchCachedBuffer(`${MOD_PATH}/assets/textures/paint_detail.webp?v=1`, {
        contentType: "image/webp",
        priority: "high"
      });
      if (!buf || typeof createImageBitmap !== "function") return null;
      const bmp = await createImageBitmap(new Blob([buf], { type: "image/webp" }));
      const N = 1024;
      const cv = makeTileCanvas(N, N);
      const cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0, N, N);
      bmp.close?.();
      const src = cx.getImageData(0, 0, N, N).data;
      const out = new Uint8Array(N * N);
      for (let i = 0; i < out.length; i++) out[i] = src[i * 4];
      releaseTileCanvas(cv);
      detailRawU8 = out;
      return out;
    } catch {
      detailLoadPromise = null;
      return null;
    }
  })();
  return detailLoadPromise;
}

function syncStaticToWorkersIfNeeded(pool, probe) {
  if (!probe) return;
  let needAny = false;
  for (let i = 0; i < pool.length; i++) {
    if (!pool[i].staticSynced) { needAny = true; break; }
  }
  if (!needAny) return;
  const staticPayload = {
    cmd: "syncStatic",
    type: "syncStatic",
    terrainProbe: probe,
    canonLakes: CANON_LAKES,
    canonSwampPolys: CANON_SWAMP_POLYS_RAW
  };
  for (let i = 0; i < pool.length; i++) {
    if (pool[i].staticSynced) continue;
    pool[i].staticSynced = true;
    pool[i].w.postMessage(staticPayload);
  }
}

function syncTerrainWorkersIfNeeded(pool, mapId) {
  const probe = getTerrainProbeSnapshot();
  syncStaticToWorkersIfNeeded(pool, probe);

  const prefs = getViewPrefs();
  const showRoads = prefs.showRoads !== false;
  const showPlaces = prefs.showPlaces !== false;
  const riversAll = getVisibleRivers(mapId);
  const roadsAll = showRoads ? getVisibleRoads(mapId) : [];
  const bridgesAll = showRoads ? getVisibleBridges(mapId) : [];
  const placesAll = showPlaces ? getAllVisiblePlaces(mapId) : [];

  const syncKey = `${getTerrainPaintSignature(mapId)}|rv:${riversAll.length}|rd:${roadsAll.length}|br:${bridgesAll.length}|pl:${placesAll.length}`;
  if (syncKey === workerLastSyncKey) return;
  workerLastSyncKey = syncKey;

  const rivers = riversAll.map(rv => ({
    id: rv.id, kind: rv.kind, rank: rv.rank, widthScale: rv.widthScale,
    seaMouth: rv.seaMouth, minZoom: rv.minZoom, custom: rv.custom, overridden: rv.overridden,
    color: rv.color, coords: rv.coords, merc8: rv.merc8, bbox: rv.bbox
  }));
  const roads = [];
  for (let i = 0; i < roadsAll.length; i++) {
    const rd = roadsAll[i];
    if (rd.kind === "sea") continue;
    roads.push({
      id: rd.id, baseId: rd.baseId, kind: rd.kind, env: rd.env,
      coords: rd.coords, merc8: rd.merc8, bbox: rd.bbox
    });
  }
  const places = [];
  for (let i = 0; i < placesAll.length; i++) {
    const p = placesAll[i];
    if (p.naval || p.personal || p.partyPin || NAVAL_STAMPS.has(p.stamp) || (p.stamp || "").startsWith("med_")) continue;
    places.push({ id: p.id, lng: p.lng, lat: p.lat, tier: p.tier, realm: p.realm, stamp: p.stamp });
  }
  const payload = {
    cmd: "sync",
    type: "sync",
    rivers,
    roads,
    bridges: bridgesAll,
    places,
    showRoads,
    showPlaces
  };
  for (let i = 0; i < pool.length; i++) {
    pool[i].w.postMessage(payload);
  }
}

function syncWasmToWorkersIfReady(pool) {
  const payload = getElevationWorkerPayload();
  if (!payload) return;
  for (let i = 0; i < pool.length; i++) {
    const slot = pool[i];
    if (slot.wasmSent) continue;
    slot.wasmSent = true;
    const demCopy = payload.demBytes.slice(0);
    if (payload.wasmModule) {
      slot.w.postMessage(
        {
          cmd: "initWasm",
          type: "initWasm",
          module: payload.wasmModule,
          wasmModule: payload.wasmModule,
          demBytes: demCopy
        },
        [demCopy]
      );
    } else {
      const wasmCopy = payload.wasmBytes.slice(0);
      slot.w.postMessage(
        {
          cmd: "initWasm",
          type: "initWasm",
          buffer: wasmCopy,
          wasmBytes: wasmCopy,
          demBytes: demCopy
        },
        [wasmCopy, demCopy]
      );
    }
  }
}

async function paintTileInWorker(pool, mapId, { z, tx, ty, isOverZoom9, groundBmp, hitEdits, sig }) {
  syncWasmToWorkersIfReady(pool);
  syncTerrainWorkersIfNeeded(pool, mapId);
  let detU8 = null;
  if (isOverZoom9) {
    detU8 = await ensureDetailBytesForWorkers();
    if (sig?.aborted) {
      groundBmp.close?.();
      throw new DOMException("Aborted", "AbortError");
    }
  }
  // Предпочитаем воркеры с уже готовым Rust-WASM (в 8× быстрее JS fallback!)
  const readySlots = pool.filter(s => s.wasmReady);
  const cands = readySlots.length ? readySlots : pool;
  let slot = cands[0];
  for (let i = 1; i < cands.length; i++) {
    if (cands[i].inFlight < slot.inFlight) slot = cands[i];
  }
  if (isOverZoom9 && detU8 && !slot.detailSent) {
    slot.detailSent = true;
    const copy = detU8.buffer.slice(0);
    slot.w.postMessage({ cmd: "setDetail", type: "setDetail", buffer: copy }, [copy]);
  }
  const jobId = workerJobSeq++;
  slot.inFlight++;
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const j = slot.pending.get(jobId);
      if (j) {
        j.aborted = true;
        reject(new DOMException("Aborted", "AbortError"));
      }
    };
    if (sig?.aborted) {
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      groundBmp.close?.();
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    sig?.addEventListener("abort", onAbort, { once: true });
    slot.pending.set(jobId, {
      resolve: bmp => { sig?.removeEventListener("abort", onAbort); resolve(bmp); },
      reject: err => { sig?.removeEventListener("abort", onAbort); reject(err); },
      sig,
      aborted: false
    });
    try {
      slot.w.postMessage(
        { cmd: "paint", jobId, z, tx, ty, isOverZoom9, groundBmp, hitEdits },
        [groundBmp]
      );
    } catch (err) {
      slot.pending.delete(jobId);
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      sig?.removeEventListener("abort", onAbort);
      groundBmp.close?.();
      reject(err);
    }
  });
}

// Покадровый планировщик покраски тайлов (лимит ~7 мс на кадр): полностью убирает 150-мс фризы при быстром панорамировании!
const paintQueue = [];
let paintScheduled = false;
const PAINT_FRAME_BUDGET_MS = 7.0;

function pumpPaintQueue() {
  paintScheduled = false;
  const tStart = performance.now();
  while (paintQueue.length > 0) {
    const job = paintQueue.shift();
    if (job.sig?.aborted) {
      job.reject(new DOMException("Aborted", "AbortError"));
      continue;
    }
    try {
      job.resolve(job.fn());
    } catch (err) {
      job.reject(err);
    }
    if (paintQueue.length > 0 && performance.now() - tStart >= PAINT_FRAME_BUDGET_MS) {
      paintScheduled = true;
      if (typeof requestAnimationFrame === "function" && !document.hidden) {
        requestAnimationFrame(pumpPaintQueue);
      } else {
        setTimeout(pumpPaintQueue, 0);
      }
      return;
    }
  }
}

function scheduleGroundPaint(sig, fn) {
  return new Promise((resolve, reject) => {
    if (sig?.aborted) { reject(new DOMException("Aborted", "AbortError")); return; }
    paintQueue.push({ sig, fn, resolve, reject });
    if (!paintScheduled) {
      paintScheduled = true;
      queueMicrotask(pumpPaintQueue);
    }
  });
}
let paintDepsPromise = null;
function ensurePaintDepsReady() {
  if (!paintDepsPromise) {
    paintDepsPromise = Promise.all([
      loadPlacesAssets().catch(() => null),
      loadRiversAssets().catch(() => null),
      loadRoadsAssets().catch(() => null)
    ]);
  }
  return paintDepsPromise;
}
let demandWaiters = [];

// Очередь низкоприоритетного предзагрузчика (строго уступает активным видимым тайлам MapLibre!)
const prefetchQueue = [];
const prefetchQueuedKeys = new Set();
let prefetchRunning = 0;
let prefetchMaxConc = 2;
let basePyramidScheduled = false;
let z7CorridorScheduled = false;

export function isValidContinentTile(z, x, y) {
  const r = CONTINENT_TILE_RANGES[z];
  if (!r) return false;
  return x >= r[0] && x <= r[1] && y >= r[2] && y <= r[3];
}

function tileAssetUrl(kind, z, x, y) {
  const folder = kind === "forest" ? "continent-forest" : "continent-ground";
  const ver = "?v=24";
  const rel = `${MOD_PATH}/assets/maps/${folder}/${z}/${x}/${y}.webp${ver}`;
  const path = globalThis.foundry?.utils?.getRoute ? foundry.utils.getRoute(rel) : `/${rel}`;
  return `${window.location.origin}${path.startsWith("/") ? path : "/" + path}`;
}

function lruGet(map, key) {
  if (!map.has(key)) return undefined;
  const val = map.get(key);
  // Обновляем свежесть (LRU)
  map.delete(key);
  map.set(key, val);
  return val;
}

function lruSet(map, key, val) {
  if (map.has(key)) map.delete(key);
  else if (map.size >= CACHE_MAX_PER_KIND) {
    // Защищаем базовые обзорные тайлы z=4 и z=5 от вытеснения из ОЗУ
    for (const k of map.keys()) {
      if (!k.startsWith("4/") && !k.startsWith("5/")) {
        map.delete(k);
        break;
      }
    }
    if (map.size >= CACHE_MAX_PER_KIND) map.delete(map.keys().next().value);
  }
  map.set(key, val);
}

function notifyDemandIdle() {
  if (activeDemandCount > 0) return;
  const list = demandWaiters;
  demandWaiters = [];
  for (const fn of list) fn();
  pumpPrefetch();
}

/**
 * Загружает сырой ArrayBuffer WebP-тайла (`ground` или `forest`) с кэшем в ОЗУ и дедупликацией.
 * При `demand = true` запрос помечается как видимый тайл MapLibre (высокий приоритет).
 * Даже если MapLibre отменяет `signal` при быстром сдвиге, начатая сетевая загрузка мягко
 * догружается в RAM-кэш, чтобы возврат камеры назад был мгновенным (0 мс)!
 */
export async function fetchRawContinentTile(kind, z, x, y, { signal = null, demand = true } = {}) {
  if (!isValidContinentTile(z, x, y)) return null;
  if (kind === "forest" && !hasForestTileData(z, x, y)) {
    return getEmptyForestTileBuffer();
  }
  const subKey = `${z}/${x}/${y}`;
  const fullKey = `${kind}:${subKey}`;
  const store = caches[kind];

  const cached = lruGet(store, subKey);
  if (cached !== undefined) return cached;

  // Если прямо сейчас уже качается общий стартовый пакет (1 HTTP-запрос вместо 49), дождёмся его вместо дублей!
  if (startPackPromise && (z === 4 || (kind === "ground" ? z === 5 : z === 6))) {
    await startPackPromise.catch(() => {});
    const fromPack = lruGet(store, subKey);
    if (fromPack !== undefined) return fromPack;
  }

  if (signal?.aborted) {
    const err = new DOMException("Aborted", "AbortError");
    throw err;
  }

  let p = inFlight.get(fullKey);
  if (!p) {
    const url = tileAssetUrl(kind, z, x, y);
    // Постоянный дисковый кэш (Cache Storage / IndexedDB): после 1-го захода 0 сетевых запросов даже после F5!
    p = fetchCachedBuffer(url, { contentType: "image/webp", priority: demand ? "high" : "low" })
      .then(buf => {
        if (!buf) return null;
        lruSet(store, subKey, buf);
        return buf;
      })
      .catch(() => null)
      .finally(() => {
        inFlight.delete(fullKey);
      });
    inFlight.set(fullKey, p);
  }

  if (demand) activeDemandCount++;
  try {
    if (!signal) return await p;
    return await new Promise((resolve, reject) => {
      const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
      if (signal.aborted) { onAbort(); return; }
      signal.addEventListener("abort", onAbort, { once: true });
      p.then(
        val => { signal.removeEventListener("abort", onAbort); resolve(val); },
        err => { signal.removeEventListener("abort", onAbort); reject(err); }
      );
    });
  } finally {
    if (demand) {
      activeDemandCount = Math.max(0, activeDemandCount - 1);
      if (activeDemandCount === 0) notifyDemandIdle();
    }
  }
}

/** Органическая рваная граница кисти (средний радиус = 1.00× кольца курсора, без геометрического круга!). */
export function brushOrganicDistNorm(lng, lat, ed, cosLat) {
  const dx = (lng - ed.lng) * cosLat * 111.32;
  const dy = (lat - ed.lat) * 111.32;
  const distKm = Math.hypot(dx, dy);
  const maxKm = ed.radiusKm * 1.24;
  if (distKm > maxKm) return 2.0;
  const ang = Math.atan2(dy, dx);
  const s = (ed.seed || 17) * 0.173;
  const wobble = 0.96
    + 0.09 * Math.sin(ang * 3 + s)
    + 0.05 * Math.cos(ang * 5 - s * 1.7)
    + 0.03 * Math.sin(ang * 7 + s * 0.6);
  return distKm / Math.max(8, ed.radiusKm * wobble);
}

function tileLngLatBoundsGround(z, tx, ty, padFrac = 0.18) {
  const n = 2 ** z;
  const toLng = x => (x / n) * 360 - 180;
  const toLat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [toLng(tx - padFrac), toLat(ty + 1 + padFrac), toLng(tx + 1 + padFrac), toLat(ty - padFrac)];
}

function makeTileCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}

function getGroundWorkSurfaces() {
  if (!gBlurCanvas) {
    gBlurCanvas = makeTileCanvas(MASK_SZ, MASK_SZ);
    gBlurCtx = gBlurCanvas.getContext("2d", { willReadFrequently: true });
    gDeltaCanvas = makeTileCanvas(MASK_SZ, MASK_SZ);
    gDeltaCtx = gDeltaCanvas.getContext("2d");
    gDeltaImg = gDeltaCtx.createImageData(MASK_SZ, MASK_SZ);
  }
  const cv = makeTileCanvas(TILE_PX, TILE_PX);
  return { gWorkCanvas: cv, gWorkCtx: cv.getContext("2d"), gBlurCtx, gDeltaCanvas, gDeltaCtx, gDeltaImg };
}

function groundRenderLruGet(key) {
  if (!groundRenderedCache.has(key)) return null;
  const v = groundRenderedCache.get(key);
  groundRenderedCache.delete(key);
  groundRenderedCache.set(key, v);
  return v;
}

function releaseTileCanvas(cv) {
  if (!cv) return;
  try { cv.width = 0; cv.height = 0; } catch {}
}

function clearGroundRenderedCache() {
  for (const cv of groundRenderedCache.values()) releaseTileCanvas(cv);
  groundRenderedCache.clear();
}

function groundRenderLruSet(key, cv) {
  if (groundRenderedCache.has(key)) {
    const prev = groundRenderedCache.get(key);
    if (prev !== cv) releaseTileCanvas(prev);
    groundRenderedCache.delete(key);
  } else if (groundRenderedCache.size >= GROUND_RENDER_CACHE_MAX) {
    const oldestKey = groundRenderedCache.keys().next().value;
    releaseTileCanvas(groundRenderedCache.get(oldestKey));
    groundRenderedCache.delete(oldestKey);
  }
  groundRenderedCache.set(key, cv);
}

/** Плавный непрерывный цвет открытого луга Континента по мировым координатам (0 швов на границах тайлов!). */
function worldMeadowRgb(lng, lat) {
  let r, g, b;
  if (lat >= 9.0) {
    const t = Math.max(0, Math.min(1, (lat - 9.0) / 5.0));
    r = 68 + (63 - 68) * t;
    g = 79 + (76 - 79) * t;
    b = 72 + (71 - 72) * t;
  } else if (lat >= 2.0) {
    const t = (lat - 2.0) / 7.0;
    r = 59 + (68 - 59) * t;
    g = 69 + (79 - 69) * t;
    b = 62 + (72 - 62) * t;
  } else if (lat >= -5.5) {
    const t = (lat + 5.5) / 7.5;
    r = 77 + (59 - 77) * t;
    g = 85 + (69 - 85) * t;
    b = 69 + (62 - 69) * t;
  } else {
    r = 85; g = 88; b = 68;
  }
  const n1 = Math.sin(lng * 4.3 + lat * 3.7) * 0.55 + Math.cos(lng * 9.7 - lat * 8.1) * 0.45;
  const n2 = Math.sin(lng * 19.3 - lat * 15.7) * 0.6 + Math.cos(lng * 31.1 + lat * 27.3) * 0.4;
  return [
    r + n1 * 4.2 + n2 * 1.9,
    g + n1 * 4.6 + n2 * 2.1,
    b + n1 * 3.4 + n2 * 1.6
  ];
}

/**
 * Сверхбыстрый GPU-подъём тёмного подлеска в вырубках (~0.3 мс на тайл вместо 40–250 мс!):
 *  - Все гладкие поля (clearW, суша, горы, озёра, целевой луг) считаются ровно 1 раз на сетке 64×64 (4096 ячеек вместо 262 144 пикселей!),
 *  - Затем аддитивная дельта накладывается аппаратным `lighter` на GPU поверх 512×512 земли —
 *    сохраняет 100% исходного высокого зерна гуаши `(br + hiFreq) + delta = (br + delta) + hiFreq`, 0 швов и 0 лагов даже при 50 вырубках!
 */
function liftForestFloorOnGroundTileSync(groundBmp, z, tx, ty, hitEdits) {
  const { gWorkCanvas: cv, gWorkCtx: ctx, gBlurCtx, gDeltaCanvas, gDeltaCtx, gDeltaImg } = getGroundWorkSurfaces();

  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(groundBmp, 0, 0, TILE_PX, TILE_PX);

  // 1. Низкочастотный цвет земли (64×64 = 16 КБ, 0.04 мс!)
  gBlurCtx.drawImage(groundBmp, 0, 0, MASK_SZ, MASK_SZ);
  const gBlurData = gBlurCtx.getImageData(0, 0, MASK_SZ, MASK_SZ).data;

  // Заранее считаем bbox каждого мазка (мгновенное отсечение 90% дальних мазков за 4 сравнения!)
  const editsMeta = hitEdits.map(ed => {
    const cos = Math.max(0.25, Math.cos((ed.lat * Math.PI) / 180));
    const dLat = (ed.radiusKm * 1.24) / 111.32;
    const dLng = dLat / cos;
    return { ed, minLng: ed.lng - dLng, maxLng: ed.lng + dLng, minLat: ed.lat - dLat, maxLat: ed.lat + dLat };
  });

  const dData = gDeltaImg.data;
  const worldPx = TILE_PX * (2 ** z);
  const wxBase = tx * TILE_PX;
  const wyBase = ty * TILE_PX;
  const cellToWorld = TILE_PX / MASK_SZ;
  let anyLifted = false;

  for (let gy = 0; gy < MASK_SZ; gy++) {
    const wy = wyBase + (gy + 0.5) * cellToWorld;
    const m = Math.PI - (2 * Math.PI * wy) / worldPx;
    const lat = (Math.atan(Math.sinh(m)) * 180) / Math.PI;
    const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    const rowOff = gy * MASK_SZ;

    for (let gx = 0; gx < MASK_SZ; gx++) {
      const idx = (rowOff + gx) * 4;
      const wx = wxBase + (gx + 0.5) * cellToWorld;
      const lng = (wx / worldPx) * 360 - 180;

      // Хронологический вес вырубки с быстрым bbox-отсечением
      let clearW = 0;
      for (let ei = 0; ei < editsMeta.length; ei++) {
        const em = editsMeta[ei];
        if (lng < em.minLng || lng > em.maxLng || lat < em.minLat || lat > em.maxLat) continue;
        const ed = em.ed;
        const dn = brushOrganicDistNorm(lng, lat, ed, cosLat);
        if (dn >= 1.18) continue;
        if (ed.action === "clear") {
          let t = (1.16 - dn) / 0.36;
          if (t > 0) {
            if (t > 1) t = 1;
            const s = t * t * (3 - 2 * t);
            if (s > clearW) clearW = s;
          }
        } else {
          let t = (0.98 - dn) / 0.34;
          if (t > 0) {
            if (t > 1) t = 1;
            const s = t * t * (3 - 2 * t);
            clearW *= (1 - s * 0.88);
          }
        }
      }

      if (clearW <= 0.005) {
        dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255;
        continue;
      }

      const pr = probeTerrain(lng, lat);
      if (pr.land < 0.50) {
        dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255;
        continue;
      }
      const landKeep = Math.min(1, (pr.land - 0.50) / 0.15);
      const mtnKeep = Math.max(0, Math.min(1, (0.45 - pr.mtn) / 0.16));
      if (mtnKeep <= 0.01) {
        dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255;
        continue;
      }

      const br = gBlurData[idx], bg = gBlurData[idx + 1], bb = gBlurData[idx + 2];
      // Плавная защита глубоких внутренних озёр (типа Каэд Ду), не трогающая чёрные тени подлеска
      let lakeKeep = 1;
      if (bb > 36 && bb - bg > 5 && bb - br > 20) {
        lakeKeep = Math.max(0, Math.min(1, (26 - (bb - br)) / 6));
        if (lakeKeep <= 0.01) {
          dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255;
          continue;
        }
      }

      const [tr, tg, tb] = worldMeadowRgb(lng, lat);
      const targetLum = 0.299 * tr + 0.587 * tg + 0.114 * tb;
      const bLum = 0.299 * br + 0.587 * bg + 0.114 * bb;
      if (bLum >= targetLum) {
        dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255;
        continue;
      }

      const darkNeed = Math.max(0, Math.min(1, (targetLum - bLum) / 42));
      const lift = clearW * landKeep * mtnKeep * lakeKeep * (darkNeed ** 0.92) * 0.96;
      if (lift <= 0.005) {
        dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255;
        continue;
      }

      const hill = Math.max(-7, Math.min(7, (bLum - 38) * 0.12));
      const dr = Math.max(0, Math.min(255, Math.round((tr + hill - br) * lift)));
      const dg = Math.max(0, Math.min(255, Math.round((tg + hill - bg) * lift)));
      const db = Math.max(0, Math.min(255, Math.round((tb + hill * 0.85 - bb) * lift)));
      dData[idx] = dr;
      dData[idx + 1] = dg;
      dData[idx + 2] = db;
      dData[idx + 3] = 255;
      if (dr || dg || db) anyLifted = true;
    }
  }

  if (anyLifted) {
    gDeltaCtx.putImageData(gDeltaImg, 0, 0);
    // Аппаратное билинейное сложение на GPU: сохраняет 100% фактуры гуаши без единого 512×512 цикла в JS!
    ctx.globalCompositeOperation = "lighter";
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(gDeltaCanvas, 0, 0, TILE_PX, TILE_PX);
    ctx.globalCompositeOperation = "source-over";
  }
  return cv;
}

function groundClearSignature(mapId = groundActiveMapId) {
  const rawEdits = peekMapSlice("forestEdits", mapId);
  let fSig = "";
  if (Array.isArray(rawEdits) && rawEdits.length) {
    let hasClear = false;
    for (let i = 0; i < rawEdits.length; i++) {
      const e = rawEdits[i];
      if (e && e.action === "clear" && Number.isFinite(e.lng) && Number.isFinite(e.lat)) {
        hasClear = true;
        break;
      }
    }
    if (hasClear) {
      for (let i = 0; i < rawEdits.length; i++) {
        const e = rawEdits[i];
        if (e && Number.isFinite(e.lng) && Number.isFinite(e.lat)) {
          fSig += `${e.id}:${e.action || "plant"}:${e.radiusKm}:${Number(e.lng).toFixed(3)},${Number(e.lat).toFixed(3)}|`;
        }
      }
    }
  }
  const pSig = getTerrainPaintSignature(mapId);
  return `${fSig}||${pSig}`;
}

export function currentGroundTileTemplate() {
  return `continentground://{z}/{x}/{y}?v=${groundVer}`;
}

export function bindGroundMap(map, mapId = DEFAULT_MAP_ID) {
  groundActiveMap = map;
  groundActiveMapId = mapId;
  groundLastSig = groundClearSignature(mapId);
}

/** Освобождает ссылку на уничтоженный экземпляр MapLibre и сбрасывает отложенный таймер обновления земли. */
export function unbindGroundMap(map) {
  if (groundTimer) { clearTimeout(groundTimer); groundTimer = 0; }
  if (!map || groundActiveMap === map) {
    groundActiveMap = null;
    clearGroundRenderedCache();
  }
}

/** Обновляет тайлы земли (живописные реки, дороги, гати и вырубки леса), когда реально изменилось состояние! */
export function refreshGroundForestClearing(map = groundActiveMap, mapId = groundActiveMapId, immediate = false) {
  const m = map ?? groundActiveMap;
  groundActiveMapId = mapId;
  if (!m) return;
  const run = () => {
    groundTimer = 0;
    if (!m.style) return;
    const src = m.getSource?.("vm-tiles");
    if (!src?.setTiles) return;
    const sig = groundClearSignature(groundActiveMapId);
    if (sig === groundLastSig) return;
    groundLastSig = sig;
    groundVer++;
    clearGroundRenderedCache();
    src.setTiles([currentGroundTileTemplate()]);
  };
  if (immediate) { clearTimeout(groundTimer); run(); return; }
  clearTimeout(groundTimer);
  groundTimer = setTimeout(run, 100);
}

/** Регистрирует протокол `continentground://{z}/{x}/{y}` с живым акварельно-гуашевым впечатыванием рек и дорог. */
export function registerContinentGroundProtocol(gl) {
  const lib = gl ?? globalThis.maplibregl;
  if (groundProtocolRegistered || !lib?.addProtocol) return;
  groundProtocolRegistered = true;

  lib.addProtocol("continentground", async (params, abortController) => {
    const clean = params.url.replace(/^continentground:\/\//, "").split("?")[0];
    const [zs, xs, ys] = clean.split("/");
    const z = Number(zs), x = Number(xs), y = Number(ys);
    const sig = abortController?.signal;

    // Нативная поддержка живого высокого разрешения z=9 (берём родительский z=8 из ОЗУ без лишних файлов на диске!)
    const isOverZoom9 = z === 9;
    const srcZ = isOverZoom9 ? 8 : z;
    const srcX = isOverZoom9 ? (x >> 1) : x;
    const srcY = isOverZoom9 ? (y >> 1) : y;

    // Параллельно ждём сырой WebP тайл и данные рек/дорог (после первого запроса — 0 мс!)
    const [buf] = await Promise.all([
      fetchRawContinentTile("ground", srcZ, srcX, srcY, { signal: sig, demand: true }),
      ensurePaintDepsReady()
    ]);
    if (!buf) throw new Error(`continentground tile ${z}/${x}/${y}: outside bounds`);
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");

    const rawEdits = peekMapSlice("forestEdits", groundActiveMapId);
    let hitEdits = null;
    if (Array.isArray(rawEdits) && rawEdits.length) {
      let hasClear = false;
      for (let i = 0; i < rawEdits.length; i++) {
        if (rawEdits[i]?.action === "clear") { hasClear = true; break; }
      }
      if (hasClear) {
        const [west, south, east, north] = tileLngLatBoundsGround(z, x, y, 0.22);
        const ov = [];
        let ovClear = false;
        for (let i = 0; i < rawEdits.length; i++) {
          const e = rawEdits[i];
          if (!Number.isFinite(e?.lng) || !Number.isFinite(e?.lat)) continue;
          const deg = (e.radiusKm / 111.32) * 1.45;
          if (e.lng + deg >= west && e.lng - deg <= east && e.lat + deg >= south && e.lat - deg <= north) {
            ov.push(e);
            if (e.action === "clear") ovClear = true;
          }
        }
        if (ovClear) hitEdits = ov;
      }
    }

    // Неаллоцирующая проверка наличия рек/дорог/мостов/городов в тайле (0 массивов на главном потоке!)
    const hasPaint = hasAnyHydroOrRoadInTile(z, x, y, groundActiveMapId);

    // Быстрый путь (0 мс для пустых z4..z8 тайлов без рек, дорог, мостов, городов и вырубок!)
    if (!isOverZoom9 && (!hitEdits && !hasPaint || typeof createImageBitmap !== "function")) {
      if (typeof createImageBitmap === "function") {
        const bmp = await createImageBitmap(new Blob([buf], { type: "image/webp" }));
        if (sig?.aborted) {
          bmp.close?.();
          throw new DOMException("Aborted", "AbortError");
        }
        return { data: bmp };
      }
      return { data: buf.slice(0) };
    }

    // Проверяем LRU-кэш готовых живописных тайлов (0.15 мс на повторном показе при main-thread fallback!)
    const localKey = `${z}/${x}/${y}|v${groundVer}`;
    const cachedCv = groundRenderLruGet(localKey);
    if (cachedCv) {
      const bmp = await createImageBitmap(cachedCv);
      if (sig?.aborted) { bmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
      return { data: bmp };
    }

    const groundBmp = await createImageBitmap(new Blob([buf], { type: "image/webp" }));
    if (sig?.aborted) {
      groundBmp.close?.();
      throw new DOMException("Aborted", "AbortError");
    }

    // Быстрый многопоточный путь: 0 мс на главном потоке + 0 дублей 512×512 OffscreenCanvas в ОЗУ!
    const pool = ensureTerrainWorkerPool();
    if (pool) {
      try {
        const outBmp = await paintTileInWorker(pool, groundActiveMapId, {
          z, tx: x, ty: y, isOverZoom9, groundBmp, hitEdits, sig
        });
        return { data: outBmp };
      } catch (err) {
        if (err?.name === "AbortError") throw err;
        // Если воркер внезапно упал — пересоздаём groundBmp и падаем на резервный main-thread рендер
        if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
        const retryBmp = await createImageBitmap(new Blob([buf], { type: "image/webp" }));
        return await paintTileMainThreadFallback(retryBmp, localKey, z, x, y, isOverZoom9, hitEdits, sig);
      }
    }

    return await paintTileMainThreadFallback(groundBmp, localKey, z, x, y, isOverZoom9, hitEdits, sig);
  });
}

let fallbackModsPromise = null;
function loadFallbackRenderers() {
  if (!fallbackModsPromise) {
    fallbackModsPromise = Promise.all([
      import("./terrain-paint.mjs"),
      import("./paint-detail.mjs"),
      import("./river-life.mjs"),
      import("./road-life.mjs"),
      import("./micro-life.mjs")
    ]).then(([tp, pd, rvl, rdl, ml]) => ({
      collectTileHydroAndRoads: tp.collectTileHydroAndRoads,
      paintRoadsAndRiversOnTile: tp.paintRoadsAndRiversOnTile,
      hasDetailTexture: pd.hasDetailTexture,
      loadDetailTexture: pd.loadDetailTexture,
      sharpenCtx: pd.sharpenCtx,
      applyPaintDetail: pd.applyPaintDetail,
      drawRiverLife: rvl.drawRiverLife,
      drawRoadLife: rdl.drawRoadLife,
      drawMicroLife: ml.drawMicroLife
    }));
  }
  return fallbackModsPromise;
}

async function paintTileMainThreadFallback(groundBmp, localKey, z, x, y, isOverZoom9, hitEdits, sig) {
  let cv;
  try {
    const mods = await loadFallbackRenderers();
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
    const { hitRivers, hitRoads, hitPlaces, hitBridges, tileBounds } = mods.collectTileHydroAndRoads(z, x, y, groundActiveMapId);
    const hasPaint = hitRivers.length > 0 || hitRoads.length > 0 || hitPlaces.length > 0 || hitBridges.length > 0;
    if (isOverZoom9 && !mods.hasDetailTexture()) await mods.loadDetailTexture();
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
    cv = await scheduleGroundPaint(sig, () => {
      let srcSurface = groundBmp;
      let quadCv = null;
      if (isOverZoom9) {
        quadCv = makeTileCanvas(TILE_PX, TILE_PX);
        const qCtx = quadCv.getContext("2d", { willReadFrequently: true });
        qCtx.imageSmoothingEnabled = true;
        qCtx.imageSmoothingQuality = "high";
        const sx = (x & 1) * (TILE_PX >> 1);
        const sy = (y & 1) * (TILE_PX >> 1);
        qCtx.drawImage(groundBmp, sx, sy, TILE_PX >> 1, TILE_PX >> 1, 0, 0, TILE_PX, TILE_PX);
        mods.sharpenCtx(qCtx, TILE_PX);
        srcSurface = quadCv;
      }

      let workCv;
      if (hitEdits) {
        workCv = liftForestFloorOnGroundTileSync(srcSurface, z, x, y, hitEdits);
        if (quadCv && quadCv !== workCv) releaseTileCanvas(quadCv);
      } else if (quadCv) {
        workCv = quadCv;
      } else {
        workCv = makeTileCanvas(TILE_PX, TILE_PX);
        const ctx = workCv.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(groundBmp, 0, 0, TILE_PX, TILE_PX);
      }

      if (hasPaint) {
        mods.paintRoadsAndRiversOnTile(
          workCv.getContext("2d", { willReadFrequently: true }),
          srcSurface, z, x, y, hitRivers, hitRoads, hitPlaces, tileBounds, hitBridges
        );
      }
      if (z >= 8 && hitRoads.length) {
        mods.drawRoadLife(workCv.getContext("2d", { willReadFrequently: true }), {
          roads: hitRoads, places: hitPlaces, z,
          worldPx: TILE_PX * (2 ** z), wxBase: x * TILE_PX, wyBase: y * TILE_PX,
          zScale: z > 8 ? 1.82 : 1.0
        });
      }
      if (z >= 6) {
        const wPx = TILE_PX * (2 ** z);
        const wxb = x * TILE_PX, wyb = y * TILE_PX;
        mods.drawRiverLife(workCv.getContext("2d", { willReadFrequently: true }), {
          rivers: hitRivers, lakes: CANON_LAKES, z,
          worldPx: wPx, wxBase: wxb, wyBase: wyb,
          zScale: ({ 6: 0.46, 7: 0.68, 8: 1.0 })[z] ?? (z > 8 ? 1.82 : 1.0),
          probeMtn: (lng, lat) => probeTerrain(lng, lat).mtn,
          probeLand: (lng, lat) => probeTerrain(lng, lat).land,
          inSwamp: null
        });
        if (z >= 8.5 && getViewPrefs().showPlaces !== false) {
          mods.drawMicroLife(workCv.getContext("2d", { willReadFrequently: true }), {
            places: getAllVisiblePlaces(groundActiveMapId), lakes: CANON_LAKES, z,
            worldPx: wPx, wxBase: wxb, wyBase: wyb, tileBounds,
            probeLand: (lng, lat) => probeTerrain(lng, lat).land,
            probeMtn: (lng, lat) => probeTerrain(lng, lat).mtn,
            inSwamp: null
          });
        }
      }
      if (isOverZoom9) mods.applyPaintDetail(workCv.getContext("2d", { willReadFrequently: true }), TILE_PX, x, y);
      return workCv;
    });
  } finally {
    groundBmp.close?.();
  }

  if (sig?.aborted) {
    releaseTileCanvas(cv);
    throw new DOMException("Aborted", "AbortError");
  }
  groundRenderLruSet(localKey, cv);
  const outBmp = await createImageBitmap(cv);
  if (sig?.aborted) { outBmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
  return { data: outBmp };
}

/* --------------------- Умный фоновый и направленный предзагрузчик --------------------- */

function enqueuePrefetch(kind, z, x, y, front = false) {
  if (!isValidContinentTile(z, x, y)) return;
  if (kind === "forest" && !hasForestTileData(z, x, y)) return;
  const subKey = `${z}/${x}/${y}`;
  const fullKey = `${kind}:${subKey}`;
  if (caches[kind].has(subKey) || inFlight.has(fullKey)) return;

  if (prefetchQueuedKeys.has(fullKey)) {
    if (front) {
      const idx = prefetchQueue.findIndex(it => it.fullKey === fullKey);
      if (idx > 0) {
        const [item] = prefetchQueue.splice(idx, 1);
        prefetchQueue.unshift(item);
      }
    }
    return;
  }
  prefetchQueuedKeys.add(fullKey);
  const item = { fullKey, kind, key: subKey, z, x, y };
  if (front) prefetchQueue.unshift(item);
  else prefetchQueue.push(item);

  // Не даём очереди разрастаться бесконечно при длинном перелёте
  while (prefetchQueue.length > 320) {
    const dropped = prefetchQueue.pop();
    if (dropped) prefetchQueuedKeys.delete(dropped.fullKey);
  }
}

function enqueuePrefetchPair(z, x, y, front = false) {
  enqueuePrefetch("ground", z, x, y, front);
  enqueuePrefetch("forest", z, x, y, front);
}

function pumpPrefetch() {
  if (document.hidden) return;
  // Пока MapLibre активно грузит видимые тайлы, не конкурируем за 6 HTTP/1.1-сокетов!
  if (activeDemandCount > 0) return;

  while (prefetchRunning < prefetchMaxConc && prefetchQueue.length > 0) {
    const item = prefetchQueue.shift();
    if (!item) break;
    prefetchQueuedKeys.delete(item.fullKey);

    const { kind, z, x, y, key, fullKey } = item;
    if (caches[kind].has(key) || inFlight.has(fullKey)) continue;

    prefetchRunning++;
    fetchRawContinentTile(kind, z, x, y, { demand: false }).finally(() => {
      prefetchRunning = Math.max(0, prefetchRunning - 1);
      if (prefetchQueue.length > 0 && activeDemandCount === 0) {
        setTimeout(pumpPrefetch, 4);
      }
    });
  }
}

function lngLatToTileFloat(lng, lat, z) {
  const n = 2 ** z;
  const xf = ((lng + 180) / 360) * n;
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return [xf, yf];
}

function radialTilesForZoom(z, centerLng, centerLat) {
  const r = CONTINENT_TILE_RANGES[z];
  if (!r) return [];
  const [cx, cy] = lngLatToTileFloat(centerLng, centerLat, z);
  const out = [];
  for (let x = r[0]; x <= r[1]; x++) {
    for (let y = r[2]; y <= r[3]; y++) {
      const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
      out.push({ z, x, y, d2 });
    }
  }
  out.sort((a, b) => a.d2 - b.d2);
  return out;
}

/**
 * Умный поэтапный фоновый прогрев пирамиды Континента (бережно к каналу удалённых игроков!):
 *  - До открытия карты (`includeFullZ6 = false`): прогревает ТОЛЬКО стартовый экран Севера (12 g:5 + 29 f:6 + 4 g:4 + 4 f:4 = 1 пакет!),
 *    не мешая загрузке сцены и аудио Foundry, но при нажатии M карта открывается мгновенно!
 *  - После открытия карты (`includeFullZ6 = true`): догружает остальную обзорную пирамиду z4..z6 и игровой коридор z=7
 *    строго в паузах, когда активные видимые тайлы уже загружены (`activeDemandCount === 0`).
 */
let startPackPromise = null;

/**
 * Распаковывает стартовый бинарный пакет `data/tiles_start.pack` (49 тайлов = 1 HTTP-запрос вместо 49!)
 * прямо в RAM-кэш и 1 пакетной транзакцией в IndexedDB/CacheStorage.
 * По Radmin VPN (6 сокетов HTTP/1.1, пинг 50–100 мс) экономит ~8 полных раундтрипов на первом заходе!
 * На повторных заходах (маркер привязан к `CACHE_NAME`) вообще не скачивается — тайлы уже лежат на SSD в IndexedDB!
 */
export function hydrateStartTilesPack() {
  if (startPackPromise) return startPackPromise;
  startPackPromise = (async () => {
    try {
      if (globalThis.localStorage?.getItem(START_PACK_MARK) === "1") return false;
      const resp = await fetch(absAssetUrl(START_PACK_URL), {
        cache: "force-cache",
        priority: "high"
      });
      if (!resp?.ok) return false;
      const buf = await resp.arrayBuffer();
      if (!buf || buf.byteLength < 8) return false;
      const dv = new DataView(buf);
      const hdrLen = dv.getUint32(0, true);
      if (hdrLen <= 0 || 4 + hdrLen > buf.byteLength) return false;
      const index = JSON.parse(new TextDecoder("utf-8").decode(new Uint8Array(buf, 4, hdrLen)));
      const bodyOff = 4 + hdrLen;
      const batch = [];
      for (const [k, [off, len]] of Object.entries(index)) {
        const isForest = k.startsWith("f:");
        const subKey = k.slice(2);
        const kind = isForest ? "forest" : "ground";
        const [zs, xs, ys] = subKey.split("/");
        const slice = buf.slice(bodyOff + off, bodyOff + off + len);
        if (!caches[kind].has(subKey)) lruSet(caches[kind], subKey, slice);
        batch.push([tileAssetUrl(kind, Number(zs), Number(xs), Number(ys)), slice]);
      }
      if (batch.length) diskPutBatch(batch, "image/webp");
      try { globalThis.localStorage?.setItem(START_PACK_MARK, "1"); } catch {}
      return true;
    } catch {
      return false;
    }
  })();
  return startPackPromise;
}

export function startBasePyramidPrefetch({ centerLng = -1.8, centerLat = 7.6, includeFullZ6 = false } = {}) {
  prefetchMaxConc = includeFullZ6 ? 3 : 2;
  if (!basePyramidScheduled) {
    basePyramidScheduled = true;
    hydrateStartTilesPack().then(ok => {
      if (!ok) {
        for (const t of radialTilesForZoom(5, centerLng, centerLat).slice(0, 12)) enqueuePrefetch("ground", 5, t.x, t.y, false);
        for (const t of radialTilesForZoom(6, centerLng, centerLat).slice(0, 29)) enqueuePrefetch("forest", 6, t.x, t.y, false);
        for (const t of radialTilesForZoom(4, centerLng, centerLat).slice(0, 4)) enqueuePrefetchPair(4, t.x, t.y, false);
        pumpPrefetch();
      }
    }).catch(() => {});
  }
  if (includeFullZ6 && !z7CorridorScheduled) {
    z7CorridorScheduled = true;
    hydrateStartTilesPack().finally(() => {
      for (const t of radialTilesForZoom(4, centerLng, centerLat)) enqueuePrefetchPair(4, t.x, t.y, false);
      for (const t of radialTilesForZoom(5, centerLng, centerLat)) enqueuePrefetchPair(5, t.x, t.y, false);
      for (const t of radialTilesForZoom(6, centerLng, centerLat)) enqueuePrefetchPair(6, t.x, t.y, false);
      const z7 = radialTilesForZoom(7, centerLng, centerLat)
        .filter(t => t.x >= 60 && t.x <= 68 && t.y >= 59 && t.y <= 68);
      for (const t of z7.slice(0, 40)) enqueuePrefetchPair(7, t.x, t.y, false);
      pumpPrefetch();
    });
  }
  pumpPrefetch();
}

/**
 * Подключает к экземпляру MapLibre направленный предзагрузчик кольца вокруг экрана:
 *  - Точно различает масштаб источников: `ground` (tileSize=512 -> round(z)) и `forest` (tileSize=256 -> round(z+1)).
 *  - При движении/перетаскивании вычисляет вектор скорости и заранее подтягивает тайлы на 1-2 шага вперёд.
 *  - При остановке догружает 1-тайловое кольцо вокруг видимого окна + центр следующего зума z+1 и родителя z-1.
 */
export function attachViewportTilePrefetcher(map) {
  if (!map) return () => {};

  let prevCenter = map.getCenter();
  let prevZoom = map.getZoom();
  let zoomVel = 0;
  let velX = 0;
  let velY = 0;
  let moveTimer = 0;
  let idleTimer = 0;
  let active = true;

  function queueKindLookAhead(kind, z, b, moving) {
    const [xMinF, yMinF] = lngLatToTileFloat(b.getWest(), b.getNorth(), z);
    const [xMaxF, yMaxF] = lngLatToTileFloat(b.getEast(), b.getSouth(), z);

    const x0 = Math.floor(xMinF);
    const x1 = Math.floor(xMaxF);
    const y0 = Math.floor(yMinF);
    const y1 = Math.floor(yMaxF);

    const speed = Math.hypot(velX, velY);
    const leadX = speed > 0.015 ? Math.sign(velX) * (Math.abs(velX) > Math.abs(velY) * 0.45 ? 2 : 1) : 0;
    const leadY = speed > 0.015 ? Math.sign(velY) * (Math.abs(velY) > Math.abs(velX) * 0.45 ? 2 : 1) : 0;

    const padL = leadX < 0 ? 2 : 1;
    const padR = leadX > 0 ? 2 : 1;
    const padT = leadY < 0 ? 2 : 1;
    const padB = leadY > 0 ? 2 : 1;

    const cx = (xMinF + xMaxF) * 0.5 + leadX * 1.1;
    const cy = (yMinF + yMaxF) * 0.5 + leadY * 1.1;

    const ring = [];
    for (let x = x0 - padL; x <= x1 + padR; x++) {
      for (let y = y0 - padT; y <= y1 + padB; y++) {
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
        if (!isValidContinentTile(z, x, y)) continue;
        if (kind === "forest" && !hasForestTileData(z, x, y)) continue;
        const d2 = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2;
        ring.push({ z, x, y, d2 });
      }
    }
    ring.sort((a, b) => a.d2 - b.d2);

    const limit = moving ? 12 : 22;
    const slice = ring.slice(0, limit);
    for (let i = slice.length - 1; i >= 0; i--) {
      enqueuePrefetch(kind, slice[i].z, slice[i].x, slice[i].y, true);
    }

    if (!moving) {
      if (z < 8) {
        const c = map.getCenter();
        const [cxNext, cyNext] = lngLatToTileFloat(c.lng, c.lat, z + 1);
        const nx0 = Math.floor(cxNext) - 1;
        const ny0 = Math.floor(cyNext) - 1;
        const nextList = [];
        for (let x = nx0; x <= nx0 + 2; x++) {
          for (let y = ny0; y <= ny0 + 2; y++) {
            if (!isValidContinentTile(z + 1, x, y)) continue;
            if (kind === "forest" && !hasForestTileData(z + 1, x, y)) continue;
            nextList.push({ z: z + 1, x, y, d2: (x + 0.5 - cxNext) ** 2 + (y + 0.5 - cyNext) ** 2 });
          }
        }
        nextList.sort((a, b) => a.d2 - b.d2);
        for (const t of nextList.slice(0, 6)) enqueuePrefetch(kind, t.z, t.x, t.y, false);
      }
      if (z > 4) {
        const px0 = Math.floor(x0 / 2), px1 = Math.floor(x1 / 2);
        const py0 = Math.floor(y0 / 2), py1 = Math.floor(y1 / 2);
        for (let x = px0; x <= px1; x++) {
          for (let y = py0; y <= py1; y++) {
            if (isValidContinentTile(z - 1, x, y)) enqueuePrefetch(kind, z - 1, x, y, false);
          }
        }
      }
    }
  }

  function queueLookAhead({ moving = false } = {}) {
    if (!active || !map?.style || document.hidden) return;
    if (moving && zoomVel > 0.14) return;
    const b = map.getBounds?.();
    if (!b) return;
    const mapZoom = map.getZoom();
    // vm-tiles использует tileSize=512 -> z = round(mapZoom); vm-forest-src использует tileSize=256 -> z = round(mapZoom + 1)
    const zGround = Math.max(4, Math.min(8, Math.round(mapZoom)));
    const zForest = Math.max(4, Math.min(8, Math.round(mapZoom + 1)));

    queueKindLookAhead("ground", zGround, b, moving);
    queueKindLookAhead("forest", zForest, b, moving);

    prefetchMaxConc = moving ? 2 : 4;
    pumpPrefetch();
  }

  const onMove = () => {
    const c = map.getCenter();
    const zNow = map.getZoom();
    const dx = c.lng - prevCenter.lng;
    const dy = -(c.lat - prevCenter.lat); // В тайловой системе Y растёт к югу
    velX = velX * 0.5 + dx * 0.5;
    velY = velY * 0.5 + dy * 0.5;
    zoomVel = zoomVel * 0.65 + Math.abs(zNow - prevZoom) * 0.35;
    prevCenter = c;
    prevZoom = zNow;

    if (!moveTimer) {
      moveTimer = setTimeout(() => {
        moveTimer = 0;
        queueLookAhead({ moving: true });
      }, 130);
    }
  };

  const onMoveEnd = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      idleTimer = 0;
      velX *= 0.25;
      velY *= 0.25;
      queueLookAhead({ moving: false });
    }, 65);
  };

  const onIdle = () => queueLookAhead({ moving: false });
  map.on("move", onMove);
  map.on("moveend", onMoveEnd);
  map.once("idle", onIdle);

  return () => {
    active = false;
    clearTimeout(moveTimer);
    clearTimeout(idleTimer);
    map.off("move", onMove);
    map.off("moveend", onMoveEnd);
    map.off("idle", onIdle);
  };
}

function renderReliefTileInWorker(pool, { z, tx, ty, mode = 0, sig, cmd = "relief" }) {
  syncWasmToWorkersIfReady(pool);
  const readySlots = pool.filter(s => s.wasmReady);
  const cands = readySlots.length ? readySlots : pool;
  let slot = cands[0];
  for (let i = 1; i < cands.length; i++) {
    if (cands[i].inFlight < slot.inFlight) slot = cands[i];
  }
  const jobId = workerJobSeq++;
  slot.inFlight++;
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const j = slot.pending.get(jobId);
      if (j) {
        j.aborted = true;
        reject(new DOMException("Aborted", "AbortError"));
      }
    };
    if (sig?.aborted) {
      slot.inFlight = Math.max(0, slot.inFlight - 1);
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    sig?.addEventListener("abort", onAbort, { once: true });
    slot.pending.set(jobId, {
      kind: cmd,
      resolve: bmp => { sig?.removeEventListener("abort", onAbort); resolve(bmp); },
      reject: err => { sig?.removeEventListener("abort", onAbort); reject(err); },
      sig,
      aborted: false
    });
    slot.w.postMessage({ cmd, jobId, z, tx, ty, mode });
  });
}

export function currentReliefTileTemplate() {
  return `continentrelief://{z}/{x}/{y}`;
}

export function registerContinentReliefProtocol(lib) {
  if (reliefProtocolRegistered || !lib?.addProtocol) return;
  reliefProtocolRegistered = true;

  lib.addProtocol("continentrelief", async (params, abortController) => {
    const m = /^continentrelief:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
    if (!m) return { data: new ArrayBuffer(0) };
    const z = Number(m[1]), x = Number(m[2]), y = Number(m[3]);
    const sig = abortController?.signal ?? null;

    // Проверяем границы пирамиды материка (z=9 проверяем через родителя z=8)
    const valid = z === 9 ? isValidContinentTile(8, x >> 1, y >> 1) : isValidContinentTile(z, x, y);
    if (!valid) return { data: new ArrayBuffer(0) };

    // Гарантируем, что Rust-WASM и DEM загружены (из кэша IndexedDB за ~1 мс)
    await initElevationEngine();
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");

    const pool = ensureTerrainWorkerPool();
    if (!pool) return { data: new ArrayBuffer(0) };
    syncWasmToWorkersIfReady(pool);

    // Дожидаемся инициализации WASM в воркере по событию (без 15ms polling!)
    await waitForAnyWasmWorker(pool, sig, 1200);
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");

    const bmp = await renderReliefTileInWorker(pool, { z, tx: x, ty: y, mode: 0, sig });
    if (sig?.aborted) { bmp?.close?.(); throw new DOMException("Aborted", "AbortError"); }
    if (!bmp) return { data: new ArrayBuffer(0) };
    return { data: bmp };
  });
}

export function currentDemTileTemplate() {
  return `continentdem://{z}/{x}/{y}`;
}

/** Terrarium raster-dem тайлы 256×256 из Rust-WASM DEM для 3D-режима карты (map.setTerrain). */
export function registerContinentDemProtocol(lib) {
  if (demProtocolRegistered || !lib?.addProtocol) return;
  demProtocolRegistered = true;

  lib.addProtocol("continentdem", async (params, abortController) => {
    const m = /^continentdem:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
    if (!m) throw new Error("bad continentdem url");
    const z = Number(m[1]), x = Number(m[2]), y = Number(m[3]);
    const sig = abortController?.signal ?? null;

    await initElevationEngine();
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
    const pool = ensureTerrainWorkerPool();
    if (!pool) throw new Error("terrain worker unavailable");
    syncWasmToWorkersIfReady(pool);
    await waitForAnyWasmWorker(pool, sig, 1500);
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
    const bmp = await renderReliefTileInWorker(pool, { z, tx: x, ty: y, sig, cmd: "dem" });
    if (sig?.aborted) { bmp?.close?.(); throw new DOMException("Aborted", "AbortError"); }
    if (!bmp) throw new Error(`continentdem ${z}/${x}/${y}: empty`);
    return { data: bmp };
  });
}

export function getTileStreamStats() {
  return {
    groundCached: caches.ground.size,
    forestCached: caches.forest.size,
    inFlight: inFlight.size,
    queuedPrefetch: prefetchQueue.length,
    activeDemand: activeDemandCount,
    wasmWorkersReady: workerStats.wasmReadyCount,
    wasmCompositeTiles: workerStats.wasmTiles,
    wasmOnlyAvgMs: workerStats.wasmTiles ? +(workerStats.wasmMsSum / workerStats.wasmTiles).toFixed(2) : 0,
    totalPaintAvgMs: workerStats.wasmTiles ? +(workerStats.totalPaintMsSum / workerStats.wasmTiles).toFixed(2) : 0,
    jsFallbackTiles: workerStats.jsTiles,
    reliefTiles: workerStats.reliefTiles,
    reliefAvgMs: workerStats.reliefTiles ? +(workerStats.reliefMsSum / workerStats.reliefTiles).toFixed(2) : 0
  };
}
