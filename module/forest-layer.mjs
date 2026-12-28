/**
 * forest-layer.mjs — Живой прозрачный слой 3/4-лесов Континента (`continentforest://{z}/{x}/{y}`):
 *  - Грузит предрендеренные прозрачные RGBA WebP-тайлы лесов, Брокилона, Туссента, каньона и пальм.
 *  - Поддерживает кисть ведущего «Лес + / −» (`forestEdits`):
 *      * Вырубка (`action: "clear"`): мягкая многолопастная расчистка сквозь любые деревья на карте.
 *      * Посадка (`action: "plant"`): бесшовная посадка НАСТОЯЩИХ живописных 3/4-штампов деревьев Континента
 *        (assets/trees/*.webp, 1-в-1 масштаб, палитра, тени и шаг сетки с `03_renderer.py`),
 *        с адаптацией по климату, естественными опушками, защитой океана, канонических/пользовательских дорог,
 *        рек и поселений — без единого шва на границах тайлов на любом зуме!
 *  - На лету вырезает мягкие просеки вдоль пользовательских дорог, пользовательских рек и поляны вокруг поселений.
 */

import { MOD_PATH, DEFAULT_MAP_ID, getMapSlice, getStoreRevision, addForestEdit, addForestEditsBatch, haversineKm } from "./store.mjs";
import { getAllVisiblePlaces, probeTerrain, getTerrainProbeSnapshot } from "./places.mjs";
import { getVisibleRoads, smoothRoadCoords } from "./roads.mjs";
import { getVisibleRivers } from "./rivers.mjs";
import {
  fetchRawContinentTile, isValidContinentTile, brushOrganicDistNorm,
  hasForestTileData, getEmptyForestTileBuffer
} from "./tile-stream.mjs";
import { absAssetUrl, fetchCachedBitmap, fetchCachedJson, fetchCachedBuffer, fetchCachedGzipBuffer } from "./asset-cache.mjs";

const TILE_PX = 512;
const NAVAL_STAMPS = new Set([
  "ship_nilfgaard_galleon", "ship_skellige_longship", "ship_northern_cog", "sea_monster_kraken"
]);

export const FOREST_STYLES = {
  mixed:    { label: "Местный смешанный", hint: "Подстраивается под регион: тайга, славянские дубравы, Скеллиге, юг" },
  pine:     { label: "Хвойный бор",       hint: "Северные ели, сосны и золотистая горная лиственница" },
  brokilon: { label: "Брокилон (изумруд)", hint: "Древние дубы, тисы со мхом и соборный полог пущи" },
  swamp:    { label: "Болотная топь",     hint: "Плакучие ивы, чёрная ольха и корявый сухостой Велена" },
  skellige: { label: "Скеллиге (хвоя)",   hint: "Ветровые прибрежные сосны, можжевельник и рябина" },
  cypress:  { label: "Туссент (кипарис)", hint: "Тосканские кипарисы, пинии, оливы и золотые рощи" },
  palm:     { label: "Южные пальмы",      hint: "Тропические баньяны, финиковые пальмы и акации саванн" }
};

let protocolRegistered = false;
let forestVer = 0;
let lastSig = "";
const carveStoreSigByMap = new WeakMap();
let timer = 0;
let activeMap = null;
let activeMapId = DEFAULT_MAP_ID;

// Настоящие HD 360px 3/4-спрайты деревьев Континента + компактная сетка биомов для живого z=9..11 рендера
let treeSpritesMap = null;
let treeSpritesPromise = null;
let forestGridData = null;
let forestGridPromise = null;
// 128×128 LRU-кэш альфы родительских тайлов z=8 (16 КБ/тайл -> точное наследование защиты рек, дорог и 3/4-скал на z=9..11!)
const PARENT_A_SZ = 128;
const parentAlphaCache = new Map();
const inFlightParentAlpha = new Map();
const PARENT_ALPHA_CACHE_MAX = 48;
const EMPTY_PARENT_ALPHA_ENTRY = Object.freeze({ arr: new Uint8Array(PARENT_A_SZ * PARENT_A_SZ), empty: true });
const EMPTY_TILE_IMG_DATA = typeof ImageData !== "undefined" ? new ImageData(1, 1) : null;
let parentAlphaCv = null;
let parentAlphaCtx = null;

// Кэш фигур прорубки и 64×64 буфер исходного канонического леса (для целых 3/4-деревьев по краю вырубки)
let cachedShapesVer = -1;
let cachedShapesMapId = "";
let cachedShapes = null;
let gladeStampCanvas = null;
const ORIG_ALPHA_SZ = 64;
let origAlphaCanvas = null;
let origAlphaCtx = null;
const origAlphaBuf = new Uint8Array(ORIG_ALPHA_SZ * ORIG_ALPHA_SZ);
// Переиспользуемый 512×512 холст для мгновенного zero-copy transferToImageBitmap (0 пересозданий Skia 2D-контекстов при pan/zoom!)
let sharedForestCv = null;
let sharedForestCtx = null;

// Потайловый LRU-кэш готовых холстов ТОЛЬКО для тайлов с кистью посадки/вырубки леса (явное освобождение GPU-холстов!)
const forestRenderedCache = new Map();
const FOREST_RENDER_CACHE_MAX = 16;

/* --------------------- Ленивый Web Worker для Live HD лесов (z>=9..11) и кисти ведущего --------------------- */

const WORKER_ALPHA_LRU_MAX = 256;
let forestWorker = null;
let forestWorkerDisabled = false;
let forestWorkerJobSeq = 1;
let forestWorkerInitSeq = 1;
const forestWorkerPending = new Map();
const forestWorkerInitPending = new Map();
const forestWorkerAlphaKeys = new Set();
let forestWorkerGridSent = false;
let forestWorkerSpritesSent = false;
let forestWorkerProbeSent = false;
let forestWorkerGridReady = false;
let forestWorkerSpritesReady = false;
let forestWorkerAssetsPromise = null;

function resolveForestWorkerUrl() {
  const isBundled = typeof __VM_BUNDLED__ !== "undefined" && __VM_BUNDLED__;
  if (isBundled) return absAssetUrl(`${MOD_PATH}/forest-worker.bundle.mjs`);
  return new URL("./forest-worker.mjs", import.meta.url);
}

function workerAlphaLruTouch(key) {
  if (forestWorkerAlphaKeys.has(key)) {
    forestWorkerAlphaKeys.delete(key);
  } else if (forestWorkerAlphaKeys.size >= WORKER_ALPHA_LRU_MAX) {
    forestWorkerAlphaKeys.delete(forestWorkerAlphaKeys.keys().next().value);
  }
  forestWorkerAlphaKeys.add(key);
}

function resetForestWorkerState(reason = "worker_fallback") {
  const pending = [...forestWorkerPending.values()];
  forestWorkerPending.clear();
  for (const j of pending) j.reject(new Error(reason));
  const inits = [...forestWorkerInitPending.values()];
  forestWorkerInitPending.clear();
  for (const r of inits) r.resolve(null);
  forestWorkerAlphaKeys.clear();
  forestWorkerGridSent = false;
  forestWorkerSpritesSent = false;
  forestWorkerProbeSent = false;
  forestWorkerGridReady = false;
  forestWorkerSpritesReady = false;
  forestWorkerAssetsPromise = null;
  if (forestWorker) {
    try { forestWorker.terminate(); } catch {}
    forestWorker = null;
  }
}

function ensureForestWorker() {
  if (forestWorkerDisabled) return null;
  if (forestWorker) return forestWorker;
  if (typeof Worker !== "function" || typeof OffscreenCanvas === "undefined" || typeof createImageBitmap !== "function") {
    forestWorkerDisabled = true;
    return null;
  }
  try {
    const w = new Worker(resolveForestWorkerUrl(), { type: "module" });
    w.onmessage = ev => {
      const msg = ev.data;
      if (!msg) return;
      if (msg.cmd === "initAck") {
        if (msg.hasGrid) forestWorkerGridReady = true;
        if (msg.hasSprites) forestWorkerSpritesReady = true;
        const waiter = forestWorkerInitPending.get(msg.initId);
        if (waiter) {
          forestWorkerInitPending.delete(msg.initId);
          waiter.resolve(msg);
        }
        return;
      }
      const job = forestWorkerPending.get(msg.jobId);
      if (!job) {
        msg.bitmap?.close?.();
        return;
      }
      forestWorkerPending.delete(msg.jobId);
      if (job.aborted || job.sig?.aborted) {
        msg.bitmap?.close?.();
        if (!job.aborted) job.reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      if (msg.empty) {
        job.resolve(null);
        return;
      }
      if (msg.error || !msg.bitmap) {
        job.reject(new Error(msg.error || "forest worker render failed"));
        return;
      }
      job.resolve(msg.bitmap);
    };
    w.onerror = err => {
      console.warn("vedmak-map | forest-worker error, falling back to main thread:", err?.message || err);
      forestWorkerDisabled = true;
      resetForestWorkerState("worker_fallback");
    };
    forestWorker = w;
    return w;
  } catch (err) {
    console.warn("vedmak-map | forest-worker unavailable:", err);
    forestWorkerDisabled = true;
    return null;
  }
}

async function ensureForestWorkerAssets({ needGrid = true, needSprites = true, needProbe = false } = {}) {
  const w = ensureForestWorker();
  if (!w) return false;
  if (forestWorkerAssetsPromise) {
    await forestWorkerAssetsPromise;
    if (!forestWorker || forestWorker !== w) return false;
  }
  const wantGrid = needGrid && !forestWorkerGridReady;
  const wantSprites = needSprites && !forestWorkerSpritesReady;
  const wantProbe = needProbe && !forestWorkerProbeSent;
  if (!wantGrid && !wantSprites && !wantProbe) return true;

  const run = (async () => {
    const sendGrid = needGrid && !forestWorkerGridSent;
    const sendSprites = needSprites && !forestWorkerSpritesSent;
    if (sendGrid) forestWorkerGridSent = true;
    if (sendSprites) forestWorkerSpritesSent = true;

    const [gridBuf, packBuf] = await Promise.all([
      sendGrid
        ? fetchCachedGzipBuffer(
            `${MOD_PATH}/data/forest_grid.bin.gz?v=13`,
            `${MOD_PATH}/data/forest_grid.bin?v=13`,
            { contentType: "application/octet-stream", priority: "low" }
          ).catch(() => null)
        : Promise.resolve(null),
      sendSprites
        ? fetchCachedBuffer(`${MOD_PATH}/assets/trees/trees.pack?v=10`, {
            contentType: "application/octet-stream",
            priority: "low"
          }).catch(() => null)
        : Promise.resolve(null)
    ]);

    if (!forestWorker || forestWorker !== w) return false;
    if (sendGrid && !gridBuf) forestWorkerGridSent = false;
    if (sendSprites && !packBuf) forestWorkerSpritesSent = false;

    const msg = { cmd: "init", initId: forestWorkerInitSeq++ };
    const transfers = [];
    if (gridBuf && gridBuf.byteLength > 28) {
      const copy = gridBuf.slice(0);
      msg.forestGridBuf = copy;
      transfers.push(copy);
    }
    if (packBuf && packBuf.byteLength > 8) {
      const copy = packBuf.slice(0);
      msg.treesPackBuf = copy;
      transfers.push(copy);
    }
    if (needProbe && !forestWorkerProbeSent) {
      const snap = getTerrainProbeSnapshot();
      if (snap) {
        forestWorkerProbeSent = true;
        msg.terrainProbe = snap;
      }
    }
    if (!msg.forestGridBuf && !msg.treesPackBuf && !msg.terrainProbe) {
      return (!needGrid || forestWorkerGridReady) && (!needSprites || forestWorkerSpritesReady);
    }

    const ack = await new Promise(resolve => {
      forestWorkerInitPending.set(msg.initId, { resolve });
      w.postMessage(msg, transfers);
    });
    if (!ack || ack.error) {
      if (sendGrid && !ack?.hasGrid) forestWorkerGridSent = false;
      if (sendSprites && !ack?.hasSprites) forestWorkerSpritesSent = false;
      return false;
    }
    return (!needGrid || forestWorkerGridReady) && (!needSprites || forestWorkerSpritesReady);
  })();

  let pRef;
  pRef = run.finally(() => {
    if (forestWorkerAssetsPromise === pRef) forestWorkerAssetsPromise = null;
  });
  forestWorkerAssetsPromise = pRef;
  return await pRef;
}

async function renderForestTileInWorker({
  z, tx, ty, isLiveHd, p8Shift, srcX, srcY, srcHasForest,
  rawBuf, hitEdits, hitClearings, hitRoads, hitRivers,
  avoidRoads, avoidRivers, hasPlantEdits, hasClearEdits, sig
}) {
  const w = ensureForestWorker();
  if (!w) return { fallback: true };

  const needGrid = isLiveHd;
  const needSprites = isLiveHd || hasPlantEdits || hasClearEdits;
  const needProbe = hasPlantEdits || hasClearEdits;

  const ready = await ensureForestWorkerAssets({ needGrid, needSprites, needProbe });
  if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
  if (!ready || !forestWorker || forestWorker !== w) return { fallback: true };

  let p8OffX = 0, p8OffY = 0;
  let neighborDefs = null;
  const fetchedBufs = new Map();

  if (isLiveHd) {
    const p8Span = TILE_PX / (2 ** p8Shift);
    p8OffX = (tx - (srcX << p8Shift)) * p8Span;
    p8OffY = (ty - (srcY << p8Shift)) * p8Span;
    const padZ8 = 51.0 * 1.85 + 24;

    const pKey = `8/${srcX}/${srcY}`;
    if (srcHasForest && rawBuf) fetchedBufs.set(pKey, rawBuf);

    neighborDefs = [];
    const dxs = [0], dys = [0];
    if (p8OffX - padZ8 < 0) dxs.push(-1);
    if (p8OffX + p8Span + padZ8 > TILE_PX) dxs.push(1);
    if (p8OffY - padZ8 < 0) dys.push(-1);
    if (p8OffY + p8Span + padZ8 > TILE_PX) dys.push(1);

    const toFetch = [];
    if (srcHasForest && !rawBuf && !forestWorkerAlphaKeys.has(pKey) && !parentAlphaCache.has(pKey)) {
      toFetch.push({ key: pKey, nx: srcX, ny: srcY });
    }
    for (const dy of dys) {
      for (const dx of dxs) {
        if (dx === 0 && dy === 0) continue;
        const nx = srcX + dx, ny = srcY + dy;
        const rel = `${dx},${dy}`;
        const key = `8/${nx}/${ny}`;
        if (!isValidContinentTile(8, nx, ny)) {
          neighborDefs.push({ rel, key, kind: "null" });
        } else if (!hasForestTileData(8, nx, ny)) {
          neighborDefs.push({ rel, key, kind: "empty" });
        } else {
          neighborDefs.push({ rel, key, kind: "tile" });
          if (!forestWorkerAlphaKeys.has(key) && !parentAlphaCache.has(key)) {
            toFetch.push({ key, nx, ny });
          }
        }
      }
    }

    if (toFetch.length) {
      await Promise.all(toFetch.map(async n => {
        try {
          const buf = await fetchRawContinentTile("forest", 8, n.nx, n.ny, { signal: sig, demand: true });
          if (buf) fetchedBufs.set(n.key, buf);
        } catch (err) {
          if (err?.name === "AbortError") throw err;
        }
      }));
    }
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
    if (!forestWorker || forestWorker !== w) return { fallback: true };
  }

  // С этого места и до w.postMessage() нет ни одного await — LRU альфа-масок 100% синхронен с воркером!
  const transfers = [];
  const buildAlphaSlot = (key, rel, presetKind) => {
    if (presetKind === "null" || presetKind === "empty") {
      return rel ? { rel, kind: presetKind } : { kind: presetKind };
    }
    if (forestWorkerAlphaKeys.has(key)) {
      workerAlphaLruTouch(key);
      return rel ? { rel, key, kind: "cached" } : { key, kind: "cached" };
    }
    const cachedMain = parentAlphaCache.get(key);
    if (cachedMain) {
      workerAlphaLruTouch(key);
      const copy = cachedMain.arr.slice().buffer;
      transfers.push(copy);
      return rel
        ? { rel, key, kind: "alpha", empty: cachedMain.empty, buf: copy }
        : { key, kind: "alpha", empty: cachedMain.empty, buf: copy };
    }
    const buf = fetchedBufs.get(key);
    if (buf) {
      workerAlphaLruTouch(key);
      const copy = buf.slice(0);
      transfers.push(copy);
      return rel ? { rel, key, kind: "webp", buf: copy } : { key, kind: "webp", buf: copy };
    }
    return rel ? { rel, key, kind: "missing" } : { key, kind: "missing" };
  };

  let parentSlot = null;
  let neighborSlots = null;
  if (isLiveHd) {
    const pKey = `8/${srcX}/${srcY}`;
    parentSlot = srcHasForest ? buildAlphaSlot(pKey, null, "tile") : { kind: "empty" };
    neighborSlots = neighborDefs.map(nd => buildAlphaSlot(nd.key, nd.rel, nd.kind));
  }

  let baseWebpBuf = null;
  if (!isLiveHd && rawBuf) {
    baseWebpBuf = rawBuf.slice(0);
    transfers.push(baseWebpBuf);
  }

  const jobId = forestWorkerJobSeq++;
  return await new Promise((resolve, reject) => {
    const onAbort = () => {
      const j = forestWorkerPending.get(jobId);
      forestWorkerPending.delete(jobId);
      if (j && !j.aborted) {
        j.aborted = true;
        try { w.postMessage({ cmd: "cancel", jobId }); } catch {}
        reject(new DOMException("Aborted", "AbortError"));
      }
    };
    if (sig) {
      if (sig.aborted) { reject(new DOMException("Aborted", "AbortError")); return; }
      sig.addEventListener("abort", onAbort, { once: true });
    }
    forestWorkerPending.set(jobId, {
      sig,
      aborted: false,
      resolve: bmp => {
        sig?.removeEventListener("abort", onAbort);
        resolve({ fallback: false, bitmap: bmp });
      },
      reject: err => {
        sig?.removeEventListener("abort", onAbort);
        if (err?.message === "worker_fallback" || err?.message === "worker_not_ready") {
          resolve({ fallback: true });
        } else {
          reject(err);
        }
      }
    });
    w.postMessage({
      cmd: "renderTile",
      jobId,
      z, tx, ty, isLiveHd, p8OffX, p8OffY,
      parentSlot,
      neighborSlots,
      baseWebpBuf,
      hitEdits,
      hitClearings,
      hitRoads,
      hitRivers,
      avoidRoads,
      avoidRivers,
      hasPlantEdits,
      hasClearEdits
    }, transfers);
  });
}

function forestRenderLruGet(key) {
  if (!forestRenderedCache.has(key)) return null;
  const v = forestRenderedCache.get(key);
  forestRenderedCache.delete(key);
  forestRenderedCache.set(key, v);
  return v;
}

function forestRenderLruSet(key, cv) {
  if (forestRenderedCache.has(key)) {
    const prev = forestRenderedCache.get(key);
    if (prev && prev !== cv) { prev.width = 0; prev.height = 0; }
    forestRenderedCache.delete(key);
  } else if (forestRenderedCache.size >= FOREST_RENDER_CACHE_MAX) {
    const oldestKey = forestRenderedCache.keys().next().value;
    const oldestCv = forestRenderedCache.get(oldestKey);
    if (oldestCv) { oldestCv.width = 0; oldestCv.height = 0; }
    forestRenderedCache.delete(oldestKey);
  }
  forestRenderedCache.set(key, cv);
}

function getGladeStamp() {
  if (gladeStampCanvas) return gladeStampCanvas;
  const S = 256;
  const cv = makeCanvas(S, S);
  const g = cv.getContext("2d");
  // Жёсткое ядро + узкий аккуратный край (0 полупрозрачных «призрачных» деревьев на пол-поляны!)
  const grad = g.createRadialGradient(S / 2, S / 2, S * 0.20, S / 2, S / 2, S * 0.5);
  grad.addColorStop(0.0, "rgba(0,0,0,1)");
  grad.addColorStop(0.76, "rgba(0,0,0,1)");
  grad.addColorStop(0.90, "rgba(0,0,0,0.42)");
  grad.addColorStop(1.0, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  gladeStampCanvas = cv;
  return cv;
}

function captureCanonicalForestAlpha(baseBmp) {
  if (!origAlphaCanvas) {
    origAlphaCanvas = makeCanvas(ORIG_ALPHA_SZ, ORIG_ALPHA_SZ);
    origAlphaCtx = origAlphaCanvas.getContext("2d", { willReadFrequently: true });
  }
  origAlphaCtx.clearRect(0, 0, ORIG_ALPHA_SZ, ORIG_ALPHA_SZ);
  origAlphaCtx.drawImage(baseBmp, 0, 0, ORIG_ALPHA_SZ, ORIG_ALPHA_SZ);
  const raw = origAlphaCtx.getImageData(0, 0, ORIG_ALPHA_SZ, ORIG_ALPHA_SZ).data;
  for (let i = 0; i < ORIG_ALPHA_SZ * ORIG_ALPHA_SZ; i++) {
    origAlphaBuf[i] = raw[i * 4 + 3];
  }
  return origAlphaBuf;
}

function sampleOrigForestAlpha(buf, lx, ly) {
  if (!buf) return 0;
  // Для деревьев, чей ствол чуть за границей тайла (-24..536), мягко прижимаем к краю тайла (0 швов!)
  if (lx < -24 || lx > TILE_PX + 24 || ly < -24 || ly > TILE_PX + 24) return 0;
  const cx = Math.max(0, Math.min(TILE_PX - 1, lx));
  const cy = Math.max(0, Math.min(TILE_PX - 1, ly));
  const gx = Math.max(0, Math.min(ORIG_ALPHA_SZ - 1, Math.floor((cx / TILE_PX) * ORIG_ALPHA_SZ)));
  const gy = Math.max(0, Math.min(ORIG_ALPHA_SZ - 1, Math.floor((cy / TILE_PX) * ORIG_ALPHA_SZ)));
  // Проверяем 3×3 окрестность, чтобы крона у самой кромки вырубки всегда считалась частью канонического леса
  let best = buf[gy * ORIG_ALPHA_SZ + gx];
  if (best < 90) {
    const x0 = gx > 0 ? gx - 1 : 0, x1 = gx < ORIG_ALPHA_SZ - 1 ? gx + 1 : ORIG_ALPHA_SZ - 1;
    const y0 = gy > 0 ? gy - 1 : 0, y1 = gy < ORIG_ALPHA_SZ - 1 ? gy + 1 : ORIG_ALPHA_SZ - 1;
    for (let y = y0; y <= y1; y++) {
      const r = y * ORIG_ALPHA_SZ;
      for (let x = x0; x <= x1; x++) {
        const v = buf[r + x];
        if (v > best) best = v;
      }
    }
  }
  return best;
}

function getCachedCarveShapes(mapId = activeMapId) {
  if (cachedShapes && cachedShapesVer === forestVer && cachedShapesMapId === mapId) return cachedShapes;
  cachedShapes = getCarveShapes(mapId);
  cachedShapesVer = forestVer;
  cachedShapesMapId = mapId;
  return cachedShapes;
}

function projectToTile(lng, lat, z, tx, ty) {
  const n = 2 ** z;
  const xf = ((lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  return [(xf - tx) * TILE_PX, (yf - ty) * TILE_PX];
}

function worldPxToLonLat(wx, wy, z) {
  const worldPx = TILE_PX * (2 ** z);
  const lng = (wx / worldPx) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * wy) / worldPx;
  const lat = (Math.atan(Math.sinh(n)) * 180) / Math.PI;
  return [lng, lat];
}

function kmToTilePx(lat, km, z) {
  const n = 2 ** z;
  const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
  const dLng = km / (111.32 * cosLat);
  return (dLng / 360) * n * TILE_PX;
}

function tileLngLatBounds(z, tx, ty, padFrac = 0.28) {
  const n = 2 ** z;
  const toLng = x => (x / n) * 360 - 180;
  const toLat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  return [toLng(tx - padFrac), toLat(ty + 1 + padFrac), toLng(tx + 1 + padFrac), toLat(ty - padFrac)];
}

function makeCanvas(w, h) {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

async function canvasToTileImage(cv) {
  if (typeof cv.transferToImageBitmap === "function") return cv.transferToImageBitmap();
  if (typeof createImageBitmap === "function") return createImageBitmap(cv);
  return new Promise((res, rej) => {
    cv.toBlob(b => (b ? b.arrayBuffer().then(res, rej) : rej(new Error("toBlob failed"))), "image/webp", 0.9);
  });
}

/* --------------------- Загрузка настоящих 3/4-спрайтов деревьев Континента --------------------- */

async function loadImageBitmapFromUrl(url) {
  const resp = await fetch(url, { cache: "force-cache" });
  if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
  const blob = await resp.blob();
  if (typeof createImageBitmap === "function") return createImageBitmap(blob);
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = "async";
    const objUrl = URL.createObjectURL(blob);
    img.onload = () => { URL.revokeObjectURL(objUrl); res(img); };
    img.onerror = e => { URL.revokeObjectURL(objUrl); rej(e); };
    img.src = objUrl;
  });
}

async function decodeWebpBlobToBitmap(blob) {
  if (typeof createImageBitmap === "function") return createImageBitmap(blob);
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = "async";
    const objUrl = URL.createObjectURL(blob);
    img.onload = () => { URL.revokeObjectURL(objUrl); res(img); };
    img.onerror = e => { URL.revokeObjectURL(objUrl); rej(e); };
    img.src = objUrl;
  });
}

async function makeEmptyForestTileResult(sig) {
  if (EMPTY_TILE_IMG_DATA && typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(EMPTY_TILE_IMG_DATA);
    if (sig?.aborted) { bmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
    return { data: bmp };
  }
  const emptyBuf = getEmptyForestTileBuffer();
  if (typeof createImageBitmap === "function") {
    const bmp = await createImageBitmap(new Blob([emptyBuf], { type: "image/webp" }));
    if (sig?.aborted) { bmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
    return { data: bmp };
  }
  return { data: emptyBuf.slice(0) };
}

export function preloadForestTreeSprites() {
  if (treeSpritesMap) return Promise.resolve(treeSpritesMap);
  if (treeSpritesPromise) return treeSpritesPromise;
  treeSpritesPromise = (async () => {
    try {
      // 1 HTTP-запрос единого пакета `trees.pack` вместо 83 отдельных файлов (кэшируется в IDB!).
      const packBuf = await fetchCachedBuffer(`${MOD_PATH}/assets/trees/trees.pack?v=10`, {
        contentType: "application/octet-stream",
        priority: "low"
      }).catch(() => null);
      if (packBuf && packBuf.byteLength > 8) {
        const dv = new DataView(packBuf);
        const hdrLen = dv.getUint32(0, true);
        if (hdrLen > 0 && 4 + hdrLen < packBuf.byteLength) {
          const hdr = JSON.parse(new TextDecoder("utf-8").decode(new Uint8Array(packBuf, 4, hdrLen)));
          const catalog = hdr?.catalog;
          const entries = hdr?.entries;
          if (catalog && entries) {
            const bodyOff = 4 + hdrLen;
            const map = {};
            await Promise.all(Object.entries(catalog).map(async ([key, meta]) => {
              const rect = entries[key];
              if (!rect) return;
              try {
                const view = new Uint8Array(packBuf, bodyOff + rect[0], rect[1]);
                const bmp = await decodeWebpBlobToBitmap(new Blob([view], { type: "image/webp" }));
                if (bmp) map[key] = { bmp, w: meta.w, h: meta.h, ax: meta.ax, ay: meta.ay };
              } catch (err) {
                console.warn(`vedmak-map: не удалось декодировать спрайт дерева ${key}`, err);
              }
            }));
            if (Object.keys(map).length > 0) {
              treeSpritesMap = map;
              return map;
            }
          }
        }
      }

      // Резервный поштучный путь, если пакет недоступен
      const catalog = await fetchCachedJson(`${MOD_PATH}/assets/trees/catalog.json?v=10`);
      if (!catalog) throw new Error("tree catalog missing");
      const map = {};
      await Promise.all(Object.entries(catalog).map(async ([key, meta]) => {
        try {
          const bmp = await fetchCachedBitmap(`${MOD_PATH}/assets/trees/${key}.webp?v=10`, { priority: "low" });
          if (bmp) map[key] = { bmp, w: meta.w, h: meta.h, ax: meta.ax, ay: meta.ay };
        } catch (err) {
          console.warn(`vedmak-map: не удалось загрузить спрайт дерева ${key}`, err);
        }
      }));
      treeSpritesMap = map;
      return map;
    } catch (err) {
      console.warn("vedmak-map: ошибка загрузки каталога деревьев", err);
      treeSpritesPromise = null;
      return null;
    }
  })();
  return treeSpritesPromise;
}

/** Загружает и кэширует в распакованном виде сетку биомов (`data/forest_grid.bin.gz`) для живого HD-рендера лесов на z=9..11. */
export function preloadForestGrid() {
  if (forestGridData) return Promise.resolve(forestGridData);
  if (forestGridPromise) return forestGridPromise;
  forestGridPromise = (async () => {
    try {
      const rawBuf = await fetchCachedGzipBuffer(
        `${MOD_PATH}/data/forest_grid.bin.gz?v=13`,
        `${MOD_PATH}/data/forest_grid.bin?v=13`,
        { contentType: "application/octet-stream", priority: "low" }
      );
      if (!rawBuf) throw new Error("forest_grid missing");
      const dv = new DataView(rawBuf);
      if (dv.getUint8(0) !== 86 || dv.getUint8(1) !== 70 || dv.getUint8(2) !== 82 || dv.getUint8(3) !== 49) {
        throw new Error("Invalid VFR1 forest grid magic");
      }
      const w = dv.getUint32(4, true);
      const h = dv.getUint32(8, true);
      const bx0 = dv.getFloat32(12, true);
      const by0 = dv.getFloat32(16, true);
      const bx1 = dv.getFloat32(20, true);
      const by1 = dv.getFloat32(24, true);
      const n = w * h;
      const off = 28;
      forestGridData = {
        w, h, bx0, by0, bx1, by1,
        forest: new Uint8Array(rawBuf, off, n),
        mtn:    new Uint8Array(rawBuf, off + n, n),
        hs:     new Uint8Array(rawBuf, off + n * 2, n),
        biome:  new Uint8Array(rawBuf, off + n * 3, n),
        aux:    new Uint8Array(rawBuf, off + n * 4, n)
      };
      return forestGridData;
    } catch (err) {
      console.warn("vedmak-map: ошибка загрузки forest_grid.bin.gz", err);
      forestGridPromise = null;
      return null;
    }
  })();
  return forestGridPromise;
}

function getParentAlpha8(pKey, parentBmp) {
  let entry = parentAlphaCache.get(pKey);
  if (entry) {
    parentAlphaCache.delete(pKey);
    parentAlphaCache.set(pKey, entry);
    return entry;
  }
  if (!parentAlphaCv) {
    parentAlphaCv = makeCanvas(PARENT_A_SZ, PARENT_A_SZ);
    parentAlphaCtx = parentAlphaCv.getContext("2d", { willReadFrequently: true });
  }
  parentAlphaCtx.clearRect(0, 0, PARENT_A_SZ, PARENT_A_SZ);
  parentAlphaCtx.drawImage(parentBmp, 0, 0, PARENT_A_SZ, PARENT_A_SZ);
  const raw = parentAlphaCtx.getImageData(0, 0, PARENT_A_SZ, PARENT_A_SZ).data;
  const arr = new Uint8Array(PARENT_A_SZ * PARENT_A_SZ);
  let maxA = 0;
  for (let i = 0; i < arr.length; i++) {
    const a = raw[i * 4 + 3];
    arr[i] = a;
    if (a > maxA) maxA = a;
  }
  entry = { arr, empty: maxA < 8 };
  if (parentAlphaCache.size >= PARENT_ALPHA_CACHE_MAX) {
    parentAlphaCache.delete(parentAlphaCache.keys().next().value);
  }
  parentAlphaCache.set(pKey, entry);
  return entry;
}

/**
 * Альфа-маски соседних тайлов z=8 для Live HD (2026-12-05). Дерево у шва двух тайлов z=8 рисуют оба дочерних тайла
 * (каждый — со своим запасом по краю), и раньше каждый проверял его по СВОЕМУ родителю, прижимая координату к краю:
 * один тайл дерево сажал, другой — нет, и на шве оставалась половина дерева. Теперь дерево проверяется по маске
 * того тайла z=8, на котором стоит его ствол, — решение одинаково в любом тайле, который его рисует.
 * Возвращает объект { "dx,dy": entry | null }: null — соседа нет (за листом), там деревьев нет.
 */
async function loadNeighborParentAlpha(srcX, srcY, p8OffX, p8OffY, p8Span, padZ8, sig) {
  const out = {};
  const need = [];
  const dxs = [0], dys = [0];
  if (p8OffX - padZ8 < 0) dxs.push(-1);
  if (p8OffX + p8Span + padZ8 > TILE_PX) dxs.push(1);
  if (p8OffY - padZ8 < 0) dys.push(-1);
  if (p8OffY + p8Span + padZ8 > TILE_PX) dys.push(1);
  for (const dy of dys) {
    for (const dx of dxs) {
      if (dx === 0 && dy === 0) continue;
      const nx = srcX + dx, ny = srcY + dy;
      const key = `8/${nx}/${ny}`;
      const cached = parentAlphaCache.get(key);
      if (cached) { out[`${dx},${dy}`] = cached; continue; }
      if (!isValidContinentTile(8, nx, ny)) { out[`${dx},${dy}`] = null; continue; }
      if (!hasForestTileData(8, nx, ny)) { out[`${dx},${dy}`] = EMPTY_PARENT_ALPHA_ENTRY; continue; }
      need.push({ dx, dy, nx, ny, key });
    }
  }
  await Promise.all(need.map(async n => {
    try {
      let p = inFlightParentAlpha.get(n.key);
      if (!p) {
        p = (async () => {
          const buf = await fetchRawContinentTile("forest", 8, n.nx, n.ny, { demand: true });
          if (!buf) return null;
          const bmp = await createImageBitmap(new Blob([buf], { type: "image/webp" }));
          try {
            return getParentAlpha8(n.key, bmp);
          } finally {
            bmp.close?.();
          }
        })().finally(() => {
          inFlightParentAlpha.delete(n.key);
        });
        inFlightParentAlpha.set(n.key, p);
      }
      let entry;
      if (sig) {
        entry = await new Promise((resolve, reject) => {
          const onAbort = () => reject(new DOMException("Aborted", "AbortError"));
          if (sig.aborted) { onAbort(); return; }
          sig.addEventListener("abort", onAbort, { once: true });
          p.then(
            val => { sig.removeEventListener("abort", onAbort); resolve(val); },
            err => { sig.removeEventListener("abort", onAbort); reject(err); }
          );
        });
      } else {
        entry = await p;
      }
      out[`${n.dx},${n.dy}`] = entry;
    } catch (err) {
      if (err?.name === "AbortError") throw err;
      // не удалось загрузить соседа — для его деревьев остаётся прежнее поведение (см. hasForestAtZ8)
    }
  }));
  return out;
}

/** Есть ли лес в точке (lx8, ly8) в пикселях родителя z=8, с учётом соседних родителей (loadNeighborParentAlpha). */
function hasForestAtZ8(parentEntry, neighbors, lx8, ly8) {
  const dx = Math.floor(lx8 / TILE_PX), dy = Math.floor(ly8 / TILE_PX);
  if ((dx === 0 && dy === 0) || !neighbors || !parentEntry) return hasParentForestAt(parentEntry, lx8, ly8);
  const k = `${dx},${dy}`;
  if (!(k in neighbors)) return hasParentForestAt(parentEntry, lx8, ly8);
  const ne = neighbors[k];
  if (!ne) return false;
  return hasParentForestAt(ne, lx8 - dx * TILE_PX, ly8 - dy * TILE_PX);
}

function hasParentForestAt(parentEntry, lx8, ly8) {
  if (!parentEntry) return true;
  if (parentEntry.empty) return false;
  if (lx8 < -4 || lx8 > TILE_PX + 4 || ly8 < -4 || ly8 > TILE_PX + 4) return true;
  const cx = Math.max(0, Math.min(TILE_PX - 1, lx8));
  const cy = Math.max(0, Math.min(TILE_PX - 1, ly8));
  const gx = Math.max(0, Math.min(PARENT_A_SZ - 1, Math.floor((cx / TILE_PX) * PARENT_A_SZ)));
  const gy = Math.max(0, Math.min(PARENT_A_SZ - 1, Math.floor((cy / TILE_PX) * PARENT_A_SZ)));
  const arr = parentEntry.arr;
  const x0 = gx > 0 ? gx - 1 : 0, x1 = gx < PARENT_A_SZ - 1 ? gx + 1 : PARENT_A_SZ - 1;
  const y0 = gy > 0 ? gy - 1 : 0, y1 = gy < PARENT_A_SZ - 1 ? gy + 1 : PARENT_A_SZ - 1;
  for (let y = y0; y <= y1; y++) {
    const r = y * PARENT_A_SZ;
    for (let x = x0; x <= x1; x++) {
      if (arr[r + x] > 14) return true;
    }
  }
  return false;
}

function sampleAlphaAtZ8(parentEntry, neighbors, lx8, ly8) {
  if (!parentEntry) return 180;
  const dx = Math.floor(lx8 / TILE_PX);
  const dy = Math.floor(ly8 / TILE_PX);
  let entry = parentEntry;
  let cx = lx8, cy = ly8;
  if (dx !== 0 || dy !== 0) {
    const k = `${dx},${dy}`;
    if (neighbors && (k in neighbors)) {
      entry = neighbors[k];
      if (!entry || entry.empty) return 0;
      cx = lx8 - dx * TILE_PX;
      cy = ly8 - dy * TILE_PX;
    }
  }
  if (!entry || entry.empty) return 0;
  const x = Math.max(0, Math.min(TILE_PX - 1, cx));
  const y = Math.max(0, Math.min(TILE_PX - 1, cy));
  const gx = Math.max(0, Math.min(PARENT_A_SZ - 1, Math.floor((x / TILE_PX) * PARENT_A_SZ)));
  const gy = Math.max(0, Math.min(PARENT_A_SZ - 1, Math.floor((y / TILE_PX) * PARENT_A_SZ)));
  return entry.arr[gy * PARENT_A_SZ + gx];
}

/** Локальная густота полога (0..1) по запечённой альфе z=8 вокруг кроны — согласована с dens в gpu_renderer.py. */
function parentForestDensityAt(parentEntry, neighbors, lx8, ly8) {
  if (!parentEntry) return 0.55;
  if (parentEntry.empty && !neighbors) return 0;
  const cy = ly8 - 10;
  let sum = 0;
  for (let oy = -10; oy <= 10; oy += 10) {
    for (let ox = -10; ox <= 10; ox += 10) {
      sum += sampleAlphaAtZ8(parentEntry, neighbors, lx8 + ox, cy + oy);
    }
  }
  const meanA = sum / (9 * 255);
  const t = Math.max(0, Math.min(1, (meanA - 0.30) / 0.62));
  return t * t * (3 - 2 * t);
}

/* --------------------- 1-в-1 логика посадки 3/4-лесов из 03_renderer.py --------------------- */

/** Точный шаг сетки и базовая высота кроны (в 512px Retina-тайле = z_render = z + 1), 1-в-1 с 03_renderer.py! */
function canonicalTreeMetrics(z) {
  if (z <= 4) return { step: 7.2,  hBase: 13.5 };
  if (z === 5) return { step: 9.5,  hBase: 18.5 };
  if (z === 6) return { step: 13.5, hBase: 27.5 };
  if (z === 7) return { step: 18.5, hBase: 38.0 };
  return { step: 24.5, hBase: 50.0 };
}

/** Плавный мировой шум рощ (0..1), чтобы дубы группировались с дубами, а ели с елями — как grove_n в 03_renderer.py. */
function groveNoise(lng, lat) {
  const a = Math.sin(lng * 3.7 + lat * 2.9) * 0.5 + 0.5;
  const b = Math.cos(lng * 7.1 - lat * 6.3 + 1.4) * 0.5 + 0.5;
  const c = Math.sin(lng * 13.3 + lat * 11.7 - 0.8) * 0.5 + 0.5;
  return a * 0.52 + b * 0.32 + c * 0.16;
}

const TREE_POOLS = {
  brokilon:      ["tree_brokilon_oak", "tree_brok_ancient_giant", "tree_brokilon_spire", "tree_brok_birch_em", "tree_brokilon_hollow", "tree_brokilon_yew", "tree_brokilon_canopy"],
  swamp:         ["tree_swamp_willow_lone", "tree_swamp_cypress", "tree_swamp_alder", "tree_swamp_gnarl", "tree_swamp_willow", "tree_deadwood", "tree_temp_elm_ash"],
  skellige:      ["tree_skellige_pine", "tree_skel_windpine", "tree_skellige_juniper", "tree_skel_spruce_cluster", "tree_boreal_pine_lone", "tree_skel_birch_twist", "tree_boreal_spruce_pair", "tree_alp_cedar_old", "tree_spruce_a", "tree_dark_fir", "tree_bor_pine_crook"],
  cypress:       ["tree_med_cypress_pair", "tree_tous_stonepine_wide", "tree_tous_olive_ancient", "tree_toussaint_gld", "tree_tous_cypress_trio", "tree_tous_almond_blush", "tree_med_oak_lone", "tree_tous_poplar_gold", "tree_tous_laurel_grove", "tree_med_pine_lone", "tree_tous_oak_sun", "tree_toussaint_cyp", "tree_tous_walnut_warm", "tree_toussaint_olive"],
  palm:          ["tree_jungle_dome", "tree_exo_date_trio", "tree_ofir_fanpalm", "tree_exo_jungle_kapok", "tree_jungle_mound", "tree_palm_oasis", "tree_jungle_mahogany", "tree_ofir_baobab", "tree_jungle_banyan", "tree_exo_acacia_wide", "tree_acacia_lone"],
  zer_jungle:    ["tree_jungle_dome", "tree_exo_jungle_kapok", "tree_jungle_mahogany", "tree_ofir_fanpalm", "tree_exo_date_trio", "tree_jungle_mound", "tree_palm_oasis", "tree_ofir_baobab", "tree_jungle_banyan", "tree_exo_acacia_wide", "tree_savannah_pair"],
  ofir_savannah: ["tree_acacia_lone", "tree_exo_acacia_wide", "tree_ofir_baobab", "tree_exo_date_trio", "tree_savannah_pair", "tree_ofir_fanpalm", "tree_palm_oasis", "tree_savannah_acacia", "tree_exo_steppe_elm", "tree_med_olive_pair"],
  steppe_south:  ["tree_acacia_lone", "tree_exo_steppe_elm", "tree_savannah_pair", "tree_exo_acacia_wide", "tree_ofir_baobab", "tree_med_oak_lone", "tree_tous_olive_ancient", "tree_savannah_acacia", "tree_tous_oak_sun", "tree_nilf_holm_oak"],
  haak_north:    ["tree_alpine_larch", "tree_exo_steppe_elm", "tree_temp_elm_ash", "tree_bor_larch_lone", "tree_acacia_lone", "tree_birch_warm", "tree_boreal_pine_lone", "tree_slav_birch_triplet", "tree_savannah_pair", "tree_temp_oak_lone"],
  pine:          ["tree_boreal_spruce_pair", "tree_bor_spruce_tall", "tree_boreal_pine_lone", "tree_bor_fir_trio", "tree_alpine_larch", "tree_bor_pine_crook", "tree_spruce_a", "tree_alp_cedar_old", "tree_dark_fir", "tree_bor_larch_lone", "tree_pine"],
  alpine_north:  ["tree_alpine_larch", "tree_alp_cedar_old", "tree_boreal_pine_lone", "tree_bor_spruce_tall", "tree_boreal_spruce_pair", "tree_bor_larch_lone", "tree_bor_fir_trio", "tree_skel_spruce_cluster", "tree_pine", "tree_dark_fir", "tree_bor_pine_crook"],
  alpine_south:  ["tree_med_cypress_pair", "tree_alp_cedar_old", "tree_alpine_larch", "tree_tous_stonepine_wide", "tree_med_pine_lone", "tree_bor_larch_lone", "tree_toussaint_olive", "tree_tous_oak_sun", "tree_med_oak_lone"],
  boreal_mixed:  ["tree_boreal_pine_lone", "tree_slav_birch_triplet", "tree_bor_larch_lone", "tree_birch_grove", "tree_bor_spruce_tall", "tree_aspen_cold", "tree_skel_birch_twist", "tree_boreal_spruce_pair", "tree_skellige_juniper", "tree_bor_pine_crook", "tree_pine"],
  dol_blathanna: ["tree_temp_beech", "tree_tous_almond_blush", "tree_slav_maple_gld", "tree_toussaint_gld", "tree_slav_birch_triplet", "tree_temp_linden", "tree_tous_poplar_gold", "tree_temp_elm_ash", "tree_slav_beech_copper", "tree_birch_warm", "tree_temp_oak_lone"],
  aedirn:        ["tree_temp_oak_lone", "tree_slav_beech_copper", "tree_temp_elm_ash", "tree_slav_maple_gld", "tree_temp_hornbeam", "tree_slav_ash_spread", "tree_birch_warm", "tree_slav_chestnut", "tree_temp_linden", "tree_slav_poplar_pair", "tree_temp_oak", "tree_slav_oak_gnarl", "tree_bor_larch_lone"],
  slavic:        ["tree_temp_oak_lone", "tree_slav_maple_gld", "tree_temp_hornbeam", "tree_slav_birch_triplet", "tree_slav_oak_gnarl", "tree_temp_elm_ash", "tree_slav_poplar_pair", "tree_temp_linden", "tree_slav_chestnut", "tree_birch_warm", "tree_slav_ash_spread", "tree_temp_beech", "tree_slav_beech_copper", "tree_slav_coppice_mix", "tree_temp_oak"],
  slavic_pine:   ["tree_boreal_pine_lone", "tree_bor_spruce_tall", "tree_temp_oak_lone", "tree_bor_pine_crook", "tree_pine", "tree_bor_larch_lone", "tree_boreal_spruce_pair", "tree_slav_birch_triplet", "tree_bor_fir_trio", "tree_slav_maple_gld", "tree_spruce_b"],
  nilfgaard:     ["tree_med_oak_lone", "tree_tous_stonepine_wide", "tree_med_olive_pair", "tree_tous_walnut_warm", "tree_med_cypress_pair", "tree_tous_laurel_grove", "tree_nilf_holm_oak", "tree_tous_oak_sun", "tree_med_pine_lone", "tree_tous_olive_ancient", "tree_toussaint_cyp", "tree_tous_poplar_gold", "tree_toussaint_gld"]
};

const POOL_STRIDES = { 5: [2, 3], 7: [2, 3], 8: [3, 5], 9: [2, 5], 10: [3, 7], 11: [3, 4], 13: [3, 5], 14: [3, 5], 15: [2, 7] };

/** Анти-соседний выбор породы дерева по стилю кисти, региону (lng, lat) и (gx, gy) — 1-в-1 с gpu_renderer.py! */
function pickCanonicalTreeKey(style, lng, lat, mtn, gn, gx, gy) {
  let pool = TREE_POOLS[style];
  if (!pool) {
    const latTree = lat + (gn - 0.5) * 2.4;
    if (mtn > 0.28 && lat > -13.5) {
      pool = latTree < 1.8 ? TREE_POOLS.alpine_south : TREE_POOLS.alpine_north;
    } else if (lng >= -9.55 && lng <= -6.50 && lat >= 1.55 && lat <= 4.35) {
      pool = TREE_POOLS.skellige;
    } else if (lat < -14.1) {
      pool = TREE_POOLS.palm;
    } else if (latTree > 11.4) {
      pool = gn < 0.64 ? TREE_POOLS.pine : TREE_POOLS.boreal_mixed;
    } else if (lng >= 0.5 && lng <= 7.0 && lat >= 5.5 && lat <= 11.4) {
      pool = TREE_POOLS.aedirn;
    } else if (latTree > 2.2) {
      pool = gn < 0.26 ? TREE_POOLS.slavic_pine : TREE_POOLS.slavic;
    } else {
      pool = TREE_POOLS.nilfgaard;
    }
  }
  const K = pool.length;
  const [sx, sy] = POOL_STRIDES[K] || [2, 3];
  const bx = gx >> 2, by = gy >> 2;
  const blk = ((bx * 7 + by * 11) ^ ((bx ^ by) * 3)) + Math.floor(gn * 3.0);
  const idx = (((gx * sx + gy * sy + blk) % K) + K) % K;
  return pool[idx];
}

// Сверхбыстрая 160×160 маска препятствий (дороги, реки, поляны): точно 4.000 px на ячейку в мировых координатах (0 швов и в 100× быстрее полилиний!)
const OBST_PAD = 64;
const OBST_CELL = 4;
const OBST_SZ = (TILE_PX + OBST_PAD * 2) / OBST_CELL; // 640 / 4 = 160
let obstCanvas = null;
let obstCtx = null;

function buildObstacleMask160(z, tx, ty, hBase, avoidRoads, avoidRivers, hitClearings) {
  if (!avoidRoads.length && !avoidRivers.length && !hitClearings.length) return null;
  if (!obstCanvas) {
    obstCanvas = makeCanvas(OBST_SZ, OBST_SZ);
    obstCtx = obstCanvas.getContext("2d", { willReadFrequently: true });
  }
  const g = obstCtx;
  g.clearRect(0, 0, OBST_SZ, OBST_SZ);
  g.strokeStyle = "#ffffff";
  g.fillStyle = "#ffffff";
  g.lineCap = "round";
  g.lineJoin = "round";

  const midLat = worldPxToLonLat((tx + 0.5) * TILE_PX, (ty + 0.5) * TILE_PX, z)[1];
  const scale = 1 / OBST_CELL;
  const shiftRoadY = hBase * 0.14;
  const shiftRiverY = hBase * 0.12;

  for (let i = 0; i < avoidRoads.length; i++) {
    const r = avoidRoads[i];
    const wPx = Math.max(3.5, kmToTilePx(midLat, (r.keepKm || 4.4) * 2.0, z)) * scale;
    g.lineWidth = wPx;
    g.beginPath();
    const coords = r.coords;
    for (let j = 0; j < coords.length; j++) {
      const [px, py] = projectToTile(coords[j][0], coords[j][1], z, tx, ty);
      const mx = (px + OBST_PAD) * scale;
      const my = (py + shiftRoadY + OBST_PAD) * scale;
      if (j === 0) g.moveTo(mx, my);
      else g.lineTo(mx, my);
    }
    g.stroke();
  }

  for (let i = 0; i < avoidRivers.length; i++) {
    const rv = avoidRivers[i];
    const wPx = Math.max(4.0, kmToTilePx(midLat, (rv.keepKm || 5.0) * 2.0, z)) * scale;
    g.lineWidth = wPx;
    g.beginPath();
    const coords = rv.coords;
    for (let j = 0; j < coords.length; j++) {
      const [px, py] = projectToTile(coords[j][0], coords[j][1], z, tx, ty);
      const mx = (px + OBST_PAD) * scale;
      const my = (py + shiftRiverY + OBST_PAD) * scale;
      if (j === 0) g.moveTo(mx, my);
      else g.lineTo(mx, my);
    }
    g.stroke();
  }

  for (let i = 0; i < hitClearings.length; i++) {
    const c = hitClearings[i];
    const [px, py] = projectToTile(c.lng, c.lat, z, tx, ty);
    const rPx = Math.max(3.5, kmToTilePx(c.lat, c.keepKm || 8.5, z)) * scale;
    g.beginPath();
    g.arc((px + OBST_PAD) * scale, (py + OBST_PAD) * scale, rPx, 0, Math.PI * 2);
    g.fill();
  }

  return g.getImageData(0, 0, OBST_SZ, OBST_SZ).data;
}

function isBlockedInMask160(maskData, lx, ly) {
  if (!maskData) return false;
  const mx = Math.floor((lx + OBST_PAD) / OBST_CELL);
  const my = Math.floor((ly + OBST_PAD) / OBST_CELL);
  if (mx < 0 || mx >= OBST_SZ || my < 0 || my >= OBST_SZ) return false;
  return maskData[(my * OBST_SZ + mx) * 4 + 3] > 20;
}

/** Органическая вырезка канонического леса по точному контуру brushOrganicDistNorm (0 размытых призрачных полудеревьев!). */
function carveOrganicBrush(ctx, ed, z, tx, ty) {
  const cosLat = Math.max(0.25, Math.cos((ed.lat * Math.PI) / 180));
  const s = (ed.seed || 17) * 0.173;
  const steps = 68;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  for (let i = 0; i <= steps; i++) {
    const ang = (i / steps) * Math.PI * 2;
    const wobble = 0.96
      + 0.09 * Math.sin(ang * 3 + s)
      + 0.05 * Math.cos(ang * 5 - s * 1.7)
      + 0.03 * Math.sin(ang * 7 + s * 0.6);
    const rKm = Math.max(8, ed.radiusKm * wobble) * 0.97;
    const dLng = (Math.cos(ang) * rKm) / (111.32 * cosLat);
    const dLat = (Math.sin(ang) * rKm) / 111.32;
    const [px, py] = projectToTile(ed.lng + dLng, ed.lat + dLat, z, tx, ty);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = "rgba(0,0,0,1)";
  ctx.fill();
  // Тончайшее сглаживание 3 px по самому срезу — край затем полностью укрывается целыми 3/4-деревьями опушки!
  ctx.strokeStyle = "rgba(0,0,0,0.48)";
  ctx.lineWidth = 3.5;
  ctx.lineJoin = "round";
  ctx.stroke();
  ctx.restore();
}

/** Сборка всех фигур прорубки + списков канонических дорог и рек (чтобы посаженный лес никогда не наезжал на тракты и реки!). */
function getCarveShapes(mapId = activeMapId) {
  const clearings = [];
  for (const p of getAllVisiblePlaces(mapId)) {
    if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat)) continue;
    if (p.naval || NAVAL_STAMPS.has(p.stamp)) continue;
    const isMed = p.personal || (p.stamp || "").startsWith("med_");
    let seed = 0;
    const pid = String(p.id || "");
    for (let i = 0; i < pid.length; i++) seed = (seed * 31 + pid.charCodeAt(i)) | 0;
    const tier = isMed ? 5 : Math.max(1, Math.min(4, Number(p.tier) || 3));
    const scale = Math.max(0.5, Math.min(2.0, Number(p.scale) || 1));
    const keepKm = ({ 1: 15, 2: 11, 3: 8.5, 4: 6.5, 5: 5 }[tier] ?? 8) * scale;
    clearings.push({
      id: p.id,
      lng: Number(p.lng),
      lat: Number(p.lat),
      tier,
      scale,
      keepKm,
      keepDeg: keepKm / 111.32,
      seed: Math.abs(seed)
    });
  }

  const customRoads = [];
  const allRoads = [];
  for (const r of getVisibleRoads(mapId)) {
    if (r.kind === "sea" || !Array.isArray(r.coords) || r.coords.length < 2) continue;
    const coords = r.preSmoothed ? r.coords : smoothRoadCoords(r.coords);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of coords) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const keepKm = r.kind === "highway" ? 5.6 : r.kind === "road" ? 4.4 : 3.4;
    const entry = {
      id: r.id,
      kind: r.kind,
      custom: !!r.custom,
      coords,
      bbox: [minX, minY, maxX, maxY],
      keepKm,
      keepDeg: keepKm / 111.32
    };
    allRoads.push(entry);
    if (r.custom || r.editedCoords) customRoads.push(entry);
  }

  const customRivers = [];
  const allRivers = [];
  for (const rv of getVisibleRivers(mapId)) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of rv.coords) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const keepKm = Math.max(3.6, 5.2 * (rv.widthScale || 0.85));
    const entry = {
      id: rv.id,
      widthScale: rv.widthScale,
      coords: rv.coords,
      bbox: [minX, minY, maxX, maxY],
      keepKm,
      keepDeg: keepKm / 111.32
    };
    allRivers.push(entry);
    if (rv.custom || rv.editedCoords) customRivers.push(entry);
  }

  const edits = (getMapSlice("forestEdits", mapId) ?? []).filter(e => Number.isFinite(e?.lng) && Number.isFinite(e?.lat));
  return { clearings, roads: customRoads, allRoads, rivers: customRivers, allRivers, edits };
}

function carveSignature({ clearings, roads, rivers, edits }) {
  const wayRev = `${getStoreRevision("roadsOverrides")},${getStoreRevision("customRoads")},${getStoreRevision("riversOverrides")},${getStoreRevision("customRivers")}`;
  return clearings.map(c => `${c.id}:${c.lng.toFixed(3)},${c.lat.toFixed(3)}:${c.tier}:${c.scale.toFixed(2)}`).join("|")
    + "##rv:" + wayRev
    + "##"
    + roads.map(r => `${r.id}:${r.kind}:${r.coords.length}`).join("|")
    + "##"
    + rivers.map(rv => `${rv.id}:${rv.widthScale}:${rv.coords.length}`).join("|")
    + "##"
    + edits.map(e => `${e.id}:${e.action}:${e.style}:${e.radiusKm}:${Number(e.lng).toFixed(3)},${Number(e.lat).toFixed(3)}`).join("|");
}

function carveGlade(ctx, px, py, rad, seed) {
  const stamp = getGladeStamp();
  const lobes = [
    [0, -rad * 0.08, rad * 1.18, rad * 0.92, 1.0],
    [-rad * 0.34, 0.04, rad * 0.84, rad * 0.70, 0.96],
    [rad * 0.34, -rad * 0.14, rad * 0.82, rad * 0.68, 0.96]
  ];
  const ang = ((seed % 31) / 31 - 0.5) * 0.55;
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  for (const [ox, oy, rx, ry, str] of lobes) {
    ctx.globalAlpha = str;
    ctx.drawImage(stamp, ox - rx, oy - ry, rx * 2, ry * 2);
  }
  ctx.restore();
}

/** Отрисовка посаженных ведущим 3/4-деревьев + целых 3/4-деревьев опушки по краю свежих вырубок (0 швов, 0 обрубленных крон!). */
function renderPlantedTreesOnTile(ctx, z, tx, ty, hitEdits, avoidRoads, avoidRivers, hitClearings, sprites, origAlpha) {
  const { step, hBase } = canonicalTreeMetrics(z);
  const x0 = tx * TILE_PX;
  const y0 = ty * TILE_PX;
  const pad = Math.min(OBST_PAD, hBase * 1.45);

  // Ограничиваем перебор ячеек только объединением bbox всех затронутых мазков в этом тайле (~2 мс на тайл!)
  let minLx = TILE_PX + pad, minLy = TILE_PX + pad, maxLx = -pad, maxLy = -pad;
  for (const ed of hitEdits) {
    if (ed.action === "clear" && !origAlpha) continue;
    const [px, py] = projectToTile(ed.lng, ed.lat, z, tx, ty);
    const rPx = kmToTilePx(ed.lat, ed.radiusKm * 1.24, z) + pad;
    if (px - rPx < minLx) minLx = px - rPx;
    if (py - rPx < minLy) minLy = py - rPx;
    if (px + rPx > maxLx) maxLx = px + rPx;
    if (py + rPx > maxLy) maxLy = py + rPx;
  }
  minLx = Math.max(-pad, minLx);
  minLy = Math.max(-pad, minLy);
  maxLx = Math.min(TILE_PX + pad, maxLx);
  maxLy = Math.min(TILE_PX + pad, maxLy);
  if (minLx >= maxLx || minLy >= maxLy) return;

  // Строим мгновенную 160×160 маску препятствий (дороги + реки + поселения) 1 раз на тайл (~0.15 мс вместо 600 000 проверок!)
  const obstMask = buildObstacleMask160(z, tx, ty, hBase, avoidRoads, avoidRivers, hitClearings);

  // Заранее считаем быстрый bbox каждого мазка (отсекает 90% дальних мазков за 4 float-сравнения без atan2/sin/cos!)
  const editsMeta = hitEdits.map(ed => {
    const cos = Math.max(0.25, Math.cos((ed.lat * Math.PI) / 180));
    const dLat = (ed.radiusKm * 1.24) / 111.32;
    const dLng = dLat / cos;
    return { ed, minLng: ed.lng - dLng, maxLng: ed.lng + dLng, minLat: ed.lat - dLat, maxLat: ed.lat + dLat };
  });

  const gx0 = Math.floor((x0 + minLx) / step);
  const gx1 = Math.ceil((x0 + maxLx) / step);
  const gy0 = Math.floor((y0 + minLy) / step);
  const gy1 = Math.ceil((y0 + maxLy) / step);

  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Строго сверху вниз (Север -> Юг) для идеального 3/4 перекрытия крон!
  for (let gy = gy0; gy <= gy1; gy++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      // 1-в-1 детерминированные 32-битные хэши ячеек из 03_renderer.py (одинаковые деревья по обе стороны шва тайлов!)
      let h1 = ((Math.imul(gx, 374761393) + Math.imul(gy, 668265263)) ^ 0x5bf03635) >>> 0;
      h1 = Math.imul(h1 ^ (h1 >>> 13), 1274126177) >>> 0;
      let h2 = ((Math.imul(gx, 1664525) + Math.imul(gy, 1013904223) + 987654321) ^ 0x27d4eb2d) >>> 0;
      h2 = Math.imul(h2 ^ (h2 >>> 15), 2246822519) >>> 0;

      const uJx = (h1 & 0xFFFF) / 65536;
      const uJy = ((h1 >>> 16) & 0xFFFF) / 65536;
      const uProb = (h2 & 0xFFFF) / 65536;
      const uSp = ((h2 >>> 16) & 0xFF) / 256;
      const uSc = ((h2 >>> 24) & 0x7F) / 128;
      const uFlip = ((h2 >>> 31) & 1) === 1;

      const wx = (gx + 0.12 + uJx * 0.76) * step;
      const wy = (gy + 0.12 + uJy * 0.76) * step;
      const lx = wx - x0;
      const ly = wy - y0;
      if (lx < -pad || lx > TILE_PX + pad || ly < -pad || ly > TILE_PX + pad) continue;

      const [lng, lat] = worldPxToLonLat(wx, wy, z);
      const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));

      // Хронологическое поле плотности по всем мазкам + определение внешней кромки вырубки для целых деревьев опушки!
      let density = 0;
      let style = "mixed";
      let clearedCore = false;
      let rimStrength = 0;

      for (let ei = 0; ei < editsMeta.length; ei++) {
        const em = editsMeta[ei];
        if (lng < em.minLng || lng > em.maxLng || lat < em.minLat || lat > em.maxLat) continue;
        const ed = em.ed;
        const dn = brushOrganicDistNorm(lng, lat, ed, cosLat);
        if (dn >= 1.22) continue;
        if (ed.action === "clear") {
          if (dn < 0.96) {
            // Чистая вырубка посаженных деревьев без размытых остатков внутри круга
            const keep = Math.max(0, Math.min(1, (dn - 0.80) / 0.16));
            density *= keep;
          }
          if (dn < 0.88) {
            clearedCore = true;
            rimStrength = 0;
          } else if (dn <= 1.14 && !clearedCore) {
            // Узкая полоса целых 3/4-деревьев прямо поверх свежего среза канонического леса!
            const rim = dn < 0.96
              ? (dn - 0.88) / 0.08
              : Math.max(0, (1.14 - dn) / 0.18);
            if (rim > rimStrength) rimStrength = rim;
          }
        } else if (ed.action === "replace") {
          const w = Math.max(0, Math.min(1, (1.14 - dn) / 0.50));
          if (w > 0.01) {
            density = Math.max(density * (1 - w), w * 0.96);
            if (w >= 0.22) style = ed.style || "mixed";
            if (w >= 0.45) { clearedCore = false; rimStrength = 0; }
          }
        } else {
          // Плотное ядро рощи + мягко редеющая естественная опушка с редкими одиночными деревьями
          const w = Math.max(0, Math.min(1, (1.16 - dn) / 0.54));
          if (w > 0.01) {
            density = 1 - (1 - density) * (1 - w * 0.94);
            if (w >= 0.25 || density <= w) style = ed.style || "mixed";
            if (w >= 0.45) { clearedCore = false; rimStrength = 0; }
          }
        }
      }

      // Если точка не засажена, но лежит строго на кромке свежей вырубки канонического леса — обрамляем целым 3/4-деревом!
      let isRimTree = false;
      if (density <= 0.04 && !clearedCore && rimStrength > 0.10 && origAlpha) {
        if (sampleOrigForestAlpha(origAlpha, lx, ly) > 72) {
          density = 0.52 + 0.42 * rimStrength;
          style = "mixed";
          isRimTree = true;
        }
      }

      if (density <= 0.04) continue;
      // Макс. вероятность ~0.90 (как tree_prob в 03_renderer.py!)
      if (uProb >= density * 0.90) continue;

      // Мгновенная O(1) проверка дорог, рек и поселений (без единого перебора сегментов!)
      if (isBlockedInMask160(obstMask, lx, ly)) continue;

      // Не сажаем деревья в море/океане и учитываем высоту гор!
      const pr = probeTerrain(lng, lat);
      if (pr.land < 0.44) continue;

      const gn = groveNoise(lng, lat);
      let sc = 0.78 + uSc * 0.44;
      // Естественное измельчание на краю опушки и в предгорьях
      if (isRimTree) sc *= 0.88 + 0.14 * rimStrength;
      else if (density < 0.45) sc *= 0.84 + 0.16 * (density / 0.45);
      if (pr.mtn > 0.16) {
        const subalp = Math.min(1, (pr.mtn - 0.16) / 0.34);
        sc *= 1 - 0.36 * subalp;
      }

      const key = pickCanonicalTreeKey(style, lng, lat, pr.mtn, gn, gx, gy);
      if (style === "brokilon") sc *= 1.12;
      const sp = sprites[key] ?? sprites.tree_temp_oak_lone ?? sprites.tree_temp_oak ?? Object.values(sprites)[0];
      if (!sp?.bmp) continue;

      const asp = 0.85 + (((uSp * 256) | 0) % 31) * 0.01;
      const leanRad = ((((uSc * 128) | 0) % 21) - 10) * 0.010;
      const th = hBase * sc;
      const tw = th * (sp.w / sp.h) * asp;

      // Мягкая падающая тень на юго-восток
      ctx.fillStyle = "rgba(8, 13, 18, 0.31)";
      ctx.beginPath();
      ctx.ellipse(lx + tw * 0.15, ly + th * 0.06, tw * 0.40, th * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Реальный живописный 3/4-штамп дерева с разбросом пропорций и лёгким наклоном ствола
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(leanRad);
      if (uFlip) ctx.scale(-1, 1);
      ctx.drawImage(sp.bmp, -tw * sp.ax, -th * sp.ay, tw, th);
      ctx.restore();
    }
  }
  ctx.restore();
}

/**
 * Живой HD-рендер канонического леса Континента на высоких зумах z=9..11 (1-в-1 с `gpu_renderer.py`!):
 * Использует те же целочисленные хэши (gx, gy), те же пулы пород и масштаб `2^(z-8) × z=8`,
 * поэтому при приближении с z=8 на z=9..11 деревья НЕ прыгают, а становятся бритвенно-чёткими (360px RGBA)!
 */
function renderCanonicalHdForestTile(ctx, z, tx, ty, grid, sprites, parentEntry, p8Shift, p8OffX, p8OffY, neighbors = null) {
  // Пустой родитель — выход, только если и у соседей по шву нет леса (иначе их деревья, заходящие сюда, обрежутся)
  if (parentEntry && parentEntry.empty && !Object.values(neighbors || {}).some(e => e && !e.empty)) return;
  const mult = 2 ** (z - 8);
  const step = 21.5 * mult;
  const hBase = 51.0 * mult;
  const wx0 = tx * TILE_PX;
  const wy0 = ty * TILE_PX;
  const worldPx = TILE_PX * (2 ** z);
  const pad = hBase * 1.85;
  const gx0 = Math.floor((wx0 - pad) / step);
  const gx1 = Math.ceil((wx0 + TILE_PX + pad) / step);
  const gy0 = Math.floor((wy0 - pad) / step);
  const gy1 = Math.ceil((wy0 + TILE_PX + pad) / step);

  const { w: gw, h: gh, bx0, by0, bx1, by1, forest, mtn, biome, aux } = grid;
  const invSpanX = (gw - 1) / (bx1 - bx0);
  const invSpanY = (gh - 1) / (by1 - by0);
  const invMult = 1 / mult;

  const canopies = [];
  const shadows = [];
  const draws = [];

  for (let gy = gy0; gy <= gy1; gy++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      let h1 = ((Math.imul(gx, 374761393) + Math.imul(gy, 668265263)) ^ 0x5bf03635) >>> 0;
      h1 = Math.imul(h1 ^ (h1 >>> 13), 1274126177) >>> 0;
      let h2 = ((Math.imul(gx, 1664525) + Math.imul(gy, 1013904223) + 987654321) ^ 0x27d4eb2d) >>> 0;
      h2 = Math.imul(h2 ^ (h2 >>> 15), 2246822519) >>> 0;
      let h3 = ((Math.imul(gx, 2654435761) + Math.imul(gy, 2246822519) + 135792468) ^ 0x165667b1) >>> 0;
      h3 = Math.imul(h3 ^ (h3 >>> 14), 3266489917) >>> 0;

      const uJx = (h1 & 0xFFFF) / 65536;
      const uJy = ((h1 >>> 16) & 0xFFFF) / 65536;
      const uProb = (h2 & 0xFFFF) / 65536;
      const uSp = ((h2 >>> 16) & 0xFF) / 256;
      const uSc = ((h2 >>> 24) & 0x7F) / 128;
      const uFlip = ((h2 >>> 31) & 1) === 1;
      const uAsp = (h3 & 0xFF) / 256;
      const uLean = ((h3 >>> 8) & 0xFF) / 256;

      const wx = (gx + 0.04 + uJx * 0.92) * step;
      const wy = (gy + 0.04 + uJy * 0.92) * step;
      const lx = wx - wx0;
      const ly = wy - wy0;

      // Проверяем точную альфу родительского z=8 тайла (наследует 100% защиту рек, озёр, дорог и 3/4-скал!)
      const lx8 = p8OffX + lx * invMult;
      const ly8 = p8OffY + ly * invMult;
      if (!hasForestAtZ8(parentEntry, neighbors, lx8, ly8)) continue;

      const lng = (wx / worldPx) * 360 - 180;
      const mercN = Math.PI - (2 * Math.PI * wy) / worldPx;
      const lat = (Math.atan(Math.sinh(mercN)) * 180) / Math.PI;
      if (lng < bx0 || lng > bx1 || lat < by0 || lat > by1) continue;

      const ix = Math.max(0, Math.min(gw - 1, Math.round((lng - bx0) * invSpanX)));
      const iy = Math.max(0, Math.min(gh - 1, Math.round((by1 - lat) * invSpanY)));
      const gi = iy * gw + ix;
      const av = aux[gi];
      if ((av & 0x80) === 0) continue; // океан / озеро / дорога / keepout

      const fv = forest[gi] * (1 / 255);
      const mv = mtn[gi] * (1 / 255);
      const bid = biome[gi];
      const gn = groveNoise(lng, lat);
      const clumpN = groveNoise(lng + 0.35, lat - 0.42);
      const canyonEx = bid === 12 ? 1.0 : 0.0;
      const treeline = Math.max(canyonEx, Math.max(0, Math.min(1, (0.36 - mv) / 0.18)));
      const clumpBoost = 0.42 + clumpN * 1.16;
      const fShaped = Math.pow(Math.max(0, Math.min(1, (fv - 0.14) / 0.86)), 1.18);
      const dens = parentForestDensityAt(parentEntry, neighbors, lx8, ly8);
      const densMul = 0.36 + 1.20 * dens;
      let treeProb = Math.max(0, Math.min(0.95, fShaped * 0.88 * clumpBoost * densMul)) * treeline;
      // Опушка: одиночные деревья в лугах сразу за кромкой леса (1-в-1 с edge_prob в gpu_renderer.py)
      const edgeProb = 0.075 * Math.max(0, Math.min(1, 1 - Math.abs(fv - 0.11) / 0.10)) * (0.55 + 0.45 * clumpN);
      if (edgeProb * treeline > treeProb) treeProb = edgeProb * treeline;

      if (uProb < treeProb) {
        let sc = (0.56 + (uSc ** 1.22) * 0.82) * (0.93 + fv * 0.15) * (0.90 + 0.22 * dens);
        const asp = 0.82 + uAsp * 0.36;
        const lean = (uLean - 0.5) * 13.0 * (Math.PI / 180);

        if (fv >= 0.50 && dens > 0.30) {
          const scP = (0.68 + uSc * 0.52) * (0.92 + 0.26 * dens);
          const rx = hBase * 0.50 * scP;
          const ry = hBase * 0.31 * scP;
          const aMul = 0.55 + 0.75 * dens;
          const cc = bid === 4 ? `rgba(20,46,32,${(0.24 * aMul).toFixed(3)})`
            : (bid === 12 || bid === 13) ? `rgba(26,48,30,${(0.21 * aMul).toFixed(3)})`
            : (bid === 8 || bid === 9 || lat <= 2.2) ? `rgba(44,52,30,${(0.18 * aMul).toFixed(3)})`
            : (bid === 1 || lat > 11.4) ? `rgba(24,38,36,${(0.21 * aMul).toFixed(3)})`
            : `rgba(30,48,30,${(0.19 * aMul).toFixed(3)})`;
          canopies.push([lx, ly - ry * 0.50, rx, ry * 0.88, cc]);
        }

        if (mv > 0.16) {
          const subalp = Math.min(1, (mv - 0.16) / 0.34);
          sc *= (1 - 0.34 * subalp);
        }

        const latTree = lat + (gn - 0.5) * 2.4;
        let pool;
        switch (bid) {
          case 15: pool = latTree < 1.8 ? TREE_POOLS.alpine_south : TREE_POOLS.alpine_north; break;
          case 4:  pool = TREE_POOLS.brokilon; sc *= 1.12; break;
          case 12: pool = TREE_POOLS.zer_jungle; break;
          case 13: pool = TREE_POOLS.palm; break;
          case 14: pool = TREE_POOLS.ofir_savannah; break;
          case 11: pool = TREE_POOLS.steppe_south; break;
          case 10: pool = latTree > 8.2 ? TREE_POOLS.haak_north : TREE_POOLS.steppe_south; break;
          case 8:  pool = TREE_POOLS.cypress; break;
          case 6:  pool = TREE_POOLS.skellige; break;
          case 7:  pool = gn < 0.48 ? TREE_POOLS.skellige : (gn < 0.64 ? TREE_POOLS.slavic_pine : TREE_POOLS.slavic); break;
          case 5:  pool = TREE_POOLS.swamp; break;
          case 1:  pool = gn < 0.64 ? TREE_POOLS.pine : TREE_POOLS.boreal_mixed; break;
          case 3:  pool = TREE_POOLS.dol_blathanna; break;
          case 2:  pool = TREE_POOLS.aedirn; break;
          case 0:  pool = gn < 0.26 ? TREE_POOLS.slavic_pine : TREE_POOLS.slavic; break;
          default: pool = TREE_POOLS.nilfgaard; break;
        }
        const K = pool.length;
        const [sxS, syS] = POOL_STRIDES[K] || [2, 3];
        const bx = gx >> 2, by = gy >> 2;
        const blk = ((bx * 7 + by * 11) ^ ((bx ^ by) * 3)) + Math.floor(gn * 3.0);
        const key = pool[(((gx * sxS + gy * syS + blk) % K) + K) % K];
        const sp = sprites[key];
        if (!sp?.bmp) continue;
        const th = hBase * sc;
        const tw = th * (sp.w / sp.h) * asp;
        shadows.push([lx + tw * 0.14, ly + th * 0.055, tw * 0.39, th * 0.115]);
        draws.push([sp, lx, ly, tw, th, lean, uFlip]);

        // Второй ярус в глухой чаще (1-в-1 с gpu_renderer.py: смыкание крон между узлами сетки)
        const uInf = (uJx * 7.13 + uJy * 3.71) % 1;
        if (dens > 0.50 && fv > 0.45 && uInf < (dens - 0.50) * 1.8) {
          const lx2 = lx + step * (0.38 + 0.24 * uAsp);
          const ly2 = ly + step * (0.40 + 0.20 * uLean);
          const lx8_2 = p8OffX + lx2 * invMult;
          const ly8_2 = p8OffY + ly2 * invMult;
          if (hasForestAtZ8(parentEntry, neighbors, lx8_2, ly8_2) && hasForestAtZ8(parentEntry, neighbors, lx8_2, ly8_2 - th * 0.32 * invMult)) {
            const wx2 = wx0 + lx2;
            const wy2 = wy0 + ly2;
            const lng2 = (wx2 / worldPx) * 360 - 180;
            const lat2 = (Math.atan(Math.sinh(Math.PI - (2 * Math.PI * wy2) / worldPx)) * 180) / Math.PI;
            if (lng2 >= bx0 && lng2 <= bx1 && lat2 >= by0 && lat2 <= by1) {
              const ix2 = Math.max(0, Math.min(gw - 1, Math.round((lng2 - bx0) * invSpanX)));
              const iy2 = Math.max(0, Math.min(gh - 1, Math.round((by1 - lat2) * invSpanY)));
              if ((aux[iy2 * gw + ix2] & 0x80) !== 0) {
                const key2 = pool[(((gx * sxS + gy * syS + blk + 3) % K) + K) % K];
                const sp2 = sprites[key2];
                if (sp2?.bmp) {
                  const th2 = th * (0.78 + 0.18 * uInf);
                  const tw2 = th2 * (sp2.w / sp2.h) * asp;
                  shadows.push([lx2 + tw2 * 0.14, ly2 + th2 * 0.055, tw2 * 0.39, th2 * 0.115]);
                  draws.push([sp2, lx2, ly2, tw2, th2, -lean, !uFlip]);
                }
              }
            }
          }
        }
      } else {
        const subProb = (av & 0x3F) * (1 / 63);
        if (uProb < subProb) {
          const isScrub = (av & 0x40) !== 0;
          if (isScrub) {
            const key = uSp < 0.28 ? "desert_deadwood" : "desert_scrub";
            const sp = sprites[key];
            if (!sp?.bmp) continue;
            const th = hBase * (0.58 + uSc * 0.42);
            const tw = th * (sp.w / sp.h) * (0.86 + uAsp * 0.28);
            const lean = (uLean - 0.5) * 10.0 * (Math.PI / 180);
            draws.push([sp, lx, ly, tw, th, lean, uFlip]);
          } else {
            let key, bmul;
            if (uSp < 0.14) { key = "tree_swamp_willow_lone"; bmul = 0.94; }
            else if (uSp < 0.27) { key = "tree_swamp_cypress"; bmul = 0.96; }
            else if (uSp < 0.39) { key = "tree_swamp_willow"; bmul = 0.96; }
            else if (uSp < 0.51) { key = "tree_swamp_alder"; bmul = 0.92; }
            else if (uSp < 0.62) { key = "tree_swamp_gnarl"; bmul = 0.90; }
            else if (uSp < 0.72) { key = "tree_deadwood"; bmul = 0.88; }
            else { key = "marsh_tuft"; bmul = 0.72; }
            const sp = sprites[key];
            if (!sp?.bmp) continue;
            const th = hBase * bmul * (0.70 + uSc * 0.52);
            const tw = th * (sp.w / sp.h) * (0.85 + uAsp * 0.30);
            const lean = (uLean - 0.5) * 11.0 * (Math.PI / 180);
            shadows.push([lx + tw * 0.04, ly - th * 0.01, tw * 0.32, th * 0.11]);
            draws.push([sp, lx, ly, tw, th, lean, uFlip]);
          }
        }
      }
    }
  }

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  for (let i = 0; i < canopies.length; i++) {
    const [cx, cy, rx, ry, cc] = canopies[i];
    ctx.fillStyle = cc;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (shadows.length) {
    ctx.fillStyle = "rgba(8, 13, 18, 0.30)";
    ctx.beginPath();
    for (let i = 0; i < shadows.length; i++) {
      const [sx, sy, rx, ry] = shadows[i];
      ctx.moveTo(sx + rx, sy);
      ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  draws.sort((a, b) => a[2] - b[2]);
  for (let i = 0; i < draws.length; i++) {
    const [sp, lx, ly, tw, th, lean, uFlip] = draws[i];
    ctx.save();
    ctx.translate(lx, ly);
    if (lean) ctx.rotate(lean);
    if (uFlip) ctx.scale(-1, 1);
    ctx.drawImage(sp.bmp, -tw * sp.ax, -th * sp.ay, tw, th);
    ctx.restore();
  }
  ctx.restore();
}

export function registerContinentForestProtocol(gl) {
  const lib = gl ?? globalThis.maplibregl;
  if (protocolRegistered || !lib?.addProtocol) return;
  protocolRegistered = true;

  lib.addProtocol("continentforest", async (params, abortController) => {
    const clean = params.url.replace(/^continentforest:\/\//, "").split("?")[0];
    const [zs, xs, ys] = clean.split("/");
    const z = Number(zs), tx = Number(xs), ty = Number(ys);
    const sig = abortController?.signal;

    const isLiveHd = z >= 9;
    const p8Shift = isLiveHd ? (z - 8) : 0;
    const srcZ = isLiveHd ? 8 : z;
    const srcX = isLiveHd ? (tx >> p8Shift) : tx;
    const srcY = isLiveHd ? (ty >> p8Shift) : ty;

    const { clearings, roads, allRoads, rivers, allRivers, edits } = getCachedCarveShapes(activeMapId);
    const [west, south, east, north] = tileLngLatBounds(z, tx, ty, 0.32);

    const hitEdits = edits.length ? edits.filter(e => {
      const deg = (e.radiusKm / 111.32) * 1.75;
      return e.lng + deg >= west && e.lng - deg <= east && e.lat + deg >= south && e.lat - deg <= north;
    }) : [];
    const hasPlantEdits = hitEdits.some(e => e.action !== "clear");
    const hasClearEdits = hitEdits.some(e => e.action === "clear");

    // Быстрый выход за пределами сетки тайлов (если нет пользовательских посадок леса в этой области)
    if (!isValidContinentTile(srcZ, srcX, srcY) && !hitEdits.length) {
      throw new Error(`continentforest tile ${z}/${tx}/${ty}: outside bounds`);
    }

    // Мгновенный выход (0 мс / 0 HTTP / 0 IDB) для всех 287 пустых океанских/пустынных лесных тайлов z<=8!
    const srcHasForest = hasForestTileData(srcZ, srcX, srcY);
    if (!isLiveHd && !srcHasForest && !hitEdits.length) {
      return await makeEmptyForestTileResult(sig);
    }

    const hitClearings = clearings.length ? clearings.filter(c => {
      if (z <= 4 && c.tier >= 4) return false;
      return c.lng >= west && c.lng <= east && c.lat >= south && c.lat <= north;
    }) : [];
    const hitRoads = roads.length ? roads.filter(r => r.bbox[2] >= west && r.bbox[0] <= east && r.bbox[3] >= south && r.bbox[1] <= north) : [];
    const hitRivers = rivers.length ? rivers.filter(rv => rv.bbox[2] >= west && rv.bbox[0] <= east && rv.bbox[3] >= south && rv.bbox[1] <= north) : [];

    // Быстрый путь через выделенный Web Worker (OffscreenCanvas) для Live HD (z>=9..11) и кисти леса:
    // 0 мс блокировки главного потока и 0 декодирования trees.pack в main thread!
    const needSprites = isLiveHd || hasPlantEdits || hasClearEdits;
    const avoidRoads = needSprites
      ? allRoads.filter(r => r.bbox[2] + 0.1 >= west && r.bbox[0] - 0.1 <= east && r.bbox[3] + 0.1 >= south && r.bbox[1] - 0.1 <= north)
      : [];
    const avoidRivers = needSprites
      ? allRivers.filter(rv => rv.bbox[2] + 0.1 >= west && rv.bbox[0] - 0.1 <= east && rv.bbox[3] + 0.1 >= south && rv.bbox[1] - 0.1 <= north)
      : [];

    // Кэшируем только тяжёлые тайлы с пользовательскими правками кисти леса; обычные поляны и Live HD рендерятся за 1-3 мс!
    const tileWayRev = `${getStoreRevision("roadsOverrides")},${getStoreRevision("customRoads")},${getStoreRevision("riversOverrides")},${getStoreRevision("customRivers")}`;
    const tileLocalKey = hitEdits.length
      ? `${z}/${tx}/${ty}|rv:${tileWayRev}|`
        + hitClearings.map(c => `${c.id}:${c.lng.toFixed(3)},${c.lat.toFixed(3)}:${c.tier}:${c.scale.toFixed(1)}`).join(",")
        + "|" + hitRoads.map(r => `${r.id}:${r.coords.length}`).join(",")
        + "|" + hitRivers.map(rv => `${rv.id}:${rv.coords.length}`).join(",")
        + "|" + (needSprites ? `${avoidRoads.length}:${avoidRivers.length}` : "")
        + "|" + hitEdits.map(e => `${e.id}:${e.action}:${e.style}:${e.radiusKm}`).join(",")
      : null;

    if (tileLocalKey) {
      const cachedCv = forestRenderLruGet(tileLocalKey);
      if (cachedCv && typeof createImageBitmap === "function") {
        const bmp = await createImageBitmap(cachedCv);
        if (sig?.aborted) { bmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
        return { data: bmp };
      }
    }

    const pKey = `${srcZ}/${srcX}/${srcY}`;
    if (z >= 8 && !forestWorker && !forestWorkerDisabled) triggerForestAssetsPreload();
    const useWorker = (isLiveHd || hitEdits.length > 0) && !forestWorkerDisabled && !!ensureForestWorker();

    if (useWorker) {
      const needParentFetch = srcHasForest && (!isLiveHd || (!forestWorkerAlphaKeys.has(pKey) && !parentAlphaCache.has(pKey)));
      const [workerRawBuf, workerRes] = await Promise.all([
        needParentFetch
          ? fetchRawContinentTile("forest", srcZ, srcX, srcY, { signal: sig, demand: true })
          : Promise.resolve(null),
        ensureForestWorkerAssets({ needGrid: isLiveHd, needSprites, needProbe: hasPlantEdits || hasClearEdits })
      ]);
      if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
      if (workerRes) {
        const res = await renderForestTileInWorker({
          z, tx, ty, isLiveHd, p8Shift, srcX, srcY, srcHasForest,
          rawBuf: workerRawBuf,
          hitEdits, hitClearings, hitRoads, hitRivers,
          avoidRoads, avoidRivers, hasPlantEdits, hasClearEdits, sig
        });
        if (!res.fallback) {
          if (!res.bitmap) return await makeEmptyForestTileResult(sig);
          if (sig?.aborted) { res.bitmap.close?.(); throw new DOMException("Aborted", "AbortError"); }
          if (tileLocalKey) {
            const cacheCv = makeCanvas(TILE_PX, TILE_PX);
            const cacheCtx = cacheCv.getContext("2d");
            cacheCtx.drawImage(res.bitmap, 0, 0);
            forestRenderLruSet(tileLocalKey, cacheCv);
          }
          return { data: res.bitmap };
        }
      }
    }

    // Резервный путь в главном потоке (z<=8 без кисти или когда Worker/OffscreenCanvas недоступны)
    const [rawBuf, sprites, grid] = await Promise.all([
      srcHasForest
        ? fetchRawContinentTile("forest", srcZ, srcX, srcY, { signal: sig, demand: true })
        : Promise.resolve(null),
      needSprites ? preloadForestTreeSprites() : Promise.resolve(null),
      isLiveHd ? preloadForestGrid() : Promise.resolve(null)
    ]);
    if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
    const hasBaseTile = !!rawBuf;

    if (!isLiveHd && !hitClearings.length && !hitRoads.length && !hitRivers.length && !hitEdits.length) {
      if (!hasBaseTile) return await makeEmptyForestTileResult(sig);
      if (typeof createImageBitmap === "function") {
        const bmp = await createImageBitmap(new Blob([rawBuf], { type: "image/webp" }));
        if (sig?.aborted) { bmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
        return { data: bmp };
      }
      return { data: rawBuf.slice(0) };
    }

    // Декодируем базовый WebP (для z<=8 — сам тайл; для z>=9 — родительский z=8 для точной альфа-маски скал/рек!)
    let parentEntry = isLiveHd ? (srcHasForest ? parentAlphaCache.get(pKey) : EMPTY_PARENT_ALPHA_ENTRY) : null;
    let baseBmp = null;
    try {
      if (hasBaseTile && (!isLiveHd || !parentEntry || !grid || !sprites)) {
        baseBmp = await createImageBitmap(new Blob([rawBuf], { type: "image/webp" }));
        if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
        if (isLiveHd && !parentEntry) {
          parentEntry = getParentAlpha8(pKey, baseBmp);
        }
      }

      // Все асинхронные операции (loadNeighborParentAlpha) выполняем строго ДО захвата sharedForestCv (0 гонок между тайлами!)
      let liveNeighbors = null;
      let p8Span = 0, p8OffX = 0, p8OffY = 0;
      if (isLiveHd && grid && sprites) {
        p8Span = TILE_PX / (2 ** p8Shift);
        p8OffX = (tx - (srcX << p8Shift)) * p8Span;
        p8OffY = (ty - (srcY << p8Shift)) * p8Span;
        liveNeighbors = await loadNeighborParentAlpha(srcX, srcY, p8OffX, p8OffY, p8Span, 51.0 * 1.85 + 24, sig);
        if (sig?.aborted) throw new DOMException("Aborted", "AbortError");
        if (parentEntry?.empty && !hitEdits.length && !Object.values(liveNeighbors).some(e => e && !e.empty)) {
          return await makeEmptyForestTileResult(sig);
        }
      }

      // С этого места и до transferToImageBitmap() нет ни одного await — sharedForestCv полностью защищён от гонок!
      const useShared = !tileLocalKey && typeof OffscreenCanvas !== "undefined";
      let cv, ctx;
      if (useShared) {
        if (!sharedForestCv) {
          sharedForestCv = new OffscreenCanvas(TILE_PX, TILE_PX);
          sharedForestCtx = sharedForestCv.getContext("2d");
        }
        cv = sharedForestCv;
        ctx = sharedForestCtx;
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
        ctx.clearRect(0, 0, TILE_PX, TILE_PX);
      } else {
        cv = makeCanvas(TILE_PX, TILE_PX);
        ctx = cv.getContext("2d");
        ctx.globalCompositeOperation = "source-over";
        ctx.globalAlpha = 1;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      let origAlpha = null;
      if (isLiveHd && grid && sprites) {
        renderCanonicalHdForestTile(ctx, z, tx, ty, grid, sprites, parentEntry, p8Shift, p8OffX, p8OffY, liveNeighbors);
        if (baseBmp) { baseBmp.close?.(); baseBmp = null; }
        if (hasClearEdits) origAlpha = captureCanonicalForestAlpha(cv);
      } else if (baseBmp) {
        if (isLiveHd) {
          // Fallback до загрузки сетки: чистый кроп квадранта родительского z=8
          const span = TILE_PX / (2 ** p8Shift);
          const offX = (tx - (srcX << p8Shift)) * span;
          const offY = (ty - (srcY << p8Shift)) * span;
          ctx.drawImage(baseBmp, offX, offY, span, span, 0, 0, TILE_PX, TILE_PX);
        } else {
          if (hasClearEdits) origAlpha = captureCanonicalForestAlpha(baseBmp);
          ctx.drawImage(baseBmp, 0, 0, TILE_PX, TILE_PX);
        }
        baseBmp.close?.();
        baseBmp = null;
      }

      const zf = 2 ** (z - 6);

      // 1. Органическая чистая вырезка канонического леса по точному контуру кисти (0 размытых полупрозрачных призраков!)
      for (const ed of hitEdits) {
        if (ed.action !== "clear" && ed.action !== "replace") continue;
        carveOrganicBrush(ctx, ed, z, tx, ty);
      }

      // 2. Просеки пользовательских дорог, пользовательских рек и поляны поселений в базовом лесу
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      const steps = [[1.48, 0.28], [1.14, 0.62], [0.85, 0.96]];
      const yShift = Math.max(1.5, 3.0 * (zf ** 0.42));

      for (const r of hitRoads) {
        const baseW = r.kind === "highway" ? 10.0 : r.kind === "road" ? 7.8 : 5.8;
        const cw = Math.max(4.5, baseW * (zf ** 0.46));
        ctx.beginPath();
        r.coords.forEach(([lng, lat], i) => {
          const [px, py] = projectToTile(lng, lat, z, tx, ty);
          if (i === 0) ctx.moveTo(px, py + yShift);
          else ctx.lineTo(px, py + yShift);
        });
        for (const [mul, a] of steps) {
          ctx.strokeStyle = `rgba(0,0,0,${a})`;
          ctx.lineWidth = cw * mul;
          ctx.stroke();
        }
      }

      for (const rv of hitRivers) {
        const cw = Math.max(5.5, 11.5 * rv.widthScale * (zf ** 0.52));
        ctx.beginPath();
        rv.coords.forEach(([lng, lat], i) => {
          const [px, py] = projectToTile(lng, lat, z, tx, ty);
          if (i === 0) ctx.moveTo(px, py + yShift * 0.7);
          else ctx.lineTo(px, py + yShift * 0.7);
        });
        for (const [mul, a] of [[1.42, 0.34], [1.10, 0.72], [0.85, 0.98]]) {
          ctx.strokeStyle = `rgba(0,0,0,${a})`;
          ctx.lineWidth = cw * mul;
          ctx.stroke();
        }
      }

      for (const c of hitClearings) {
        const [px, py] = projectToTile(c.lng, c.lat, z, tx, ty);
        const baseR = { 1: 30, 2: 24, 3: 19, 4: 15, 5: 11 }[c.tier] ?? 20;
        const rad = Math.max(12, baseR * c.scale * (zf ** 0.44));
        carveGlade(ctx, px, py, rad, c.seed || 7);
      }

      // 3. Рисуем настоящие живописные 3/4-деревья посадок И целую опушку вдоль свежих вырубок!
      if ((hasPlantEdits || (hasClearEdits && !!origAlpha)) && sprites) {
        renderPlantedTreesOnTile(ctx, z, tx, ty, hitEdits, avoidRoads, avoidRivers, hitClearings, sprites, origAlpha);
      }

      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      if (sig?.aborted) {
        if (!useShared) { cv.width = 0; cv.height = 0; }
        throw new DOMException("Aborted", "AbortError");
      }
      if (tileLocalKey && typeof createImageBitmap === "function") {
        forestRenderLruSet(tileLocalKey, cv);
        const outBmp = await createImageBitmap(cv);
        if (sig?.aborted) { outBmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
        return { data: outBmp };
      }
      // Zero-copy передача GPU-текстуры без удержания 512×512 OffscreenCanvas в памяти!
      if (typeof cv.transferToImageBitmap === "function") {
        return { data: cv.transferToImageBitmap() };
      }
      if (typeof createImageBitmap === "function") {
        const outBmp = await createImageBitmap(cv);
        if (!useShared) { cv.width = 0; cv.height = 0; }
        if (sig?.aborted) { outBmp.close?.(); throw new DOMException("Aborted", "AbortError"); }
        return { data: outBmp };
      }
      return { data: await canvasToTileImage(cv) };
    } finally {
      baseBmp?.close?.();
    }
  });
}

export function currentForestTileTemplate() {
  return `continentforest://{z}/{x}/{y}?v=${forestVer}`;
}

let forestZoomWatchMap = null;
let forestZoomWatchFn = null;

/** Ручной триггер ленивой предзагрузки спрайтов и сетки леса (при z >= 7.5 или активации кисти ведущего). */
export function triggerForestAssetsPreload() {
  if (forestWorker && forestWorkerGridReady && forestWorkerSpritesReady) return;
  if (!forestWorkerDisabled && ensureForestWorker()) {
    ensureForestWorkerAssets({ needGrid: true, needSprites: true }).catch(() => {});
    return;
  }
  preloadForestGrid().catch(() => {});
  preloadForestTreeSprites().catch(() => {});
}

export function bindForestMap(map, mapId = DEFAULT_MAP_ID) {
  if (forestZoomWatchMap && forestZoomWatchFn) {
    try { forestZoomWatchMap.off("zoom", forestZoomWatchFn); } catch {}
    forestZoomWatchMap = null;
    forestZoomWatchFn = null;
  }
  activeMap = map;
  activeMapId = mapId;
  cachedShapes = null;
  const shapes = getCachedCarveShapes(mapId);
  lastSig = carveSignature(shapes);
  // Ленивый прогрев HD-спрайтов (trees.pack) и сетки биомов: НЕ тратим 3.83 МБ на z=5.0!
  // Грузим только если есть пользовательские правки леса, при приближении >= 7.5 или при активации кисти ведущего.
  if (shapes.edits.length > 0 || (map?.getZoom?.() ?? 5) >= 7.5) {
    triggerForestAssetsPreload();
  } else if (map?.on) {
    const onZoom = () => {
      if (map.getZoom() >= 7.5) {
        map.off("zoom", onZoom);
        if (forestZoomWatchMap === map) { forestZoomWatchMap = null; forestZoomWatchFn = null; }
        triggerForestAssetsPreload();
      }
    };
    forestZoomWatchMap = map;
    forestZoomWatchFn = onZoom;
    map.on("zoom", onZoom);
  }
}

/** Освобождает ссылки на уничтоженный экземпляр MapLibre, слушатель зума и GPU-кэш лесов. */
export function unbindForestMap(map) {
  if (timer) { clearTimeout(timer); timer = 0; }
  if (forestZoomWatchMap && forestZoomWatchFn && (!map || forestZoomWatchMap === map)) {
    try { forestZoomWatchMap.off("zoom", forestZoomWatchFn); } catch {}
    forestZoomWatchMap = null;
    forestZoomWatchFn = null;
  }
  if (!map || activeMap === map) {
    activeMap = null;
    for (const cv of forestRenderedCache.values()) {
      if (cv) { try { cv.width = 0; cv.height = 0; } catch {} }
    }
    forestRenderedCache.clear();
  }
}

export function refreshForestCarving(map = activeMap, mapId = activeMapId, immediate = false) {
  const m = map ?? activeMap;
  activeMapId = mapId;
  if (!m) return;
  const run = () => {
    timer = 0;
    if (!m.style) return;
    const src = m.getSource?.("vm-forest-src");
    if (!src?.setTiles) return;
    const storeSig = [
      activeMapId,
      getStoreRevision("customRoads"),
      getStoreRevision("roadsOverrides"),
      getStoreRevision("customRivers"),
      getStoreRevision("riversOverrides"),
      getStoreRevision("placesOverrides"),
      getStoreRevision("customPlaces")
    ].join("|");
    if (carveStoreSigByMap.get(m) === storeSig) return;
    carveStoreSigByMap.set(m, storeSig);
    const shapes = getCarveShapes(activeMapId);
    const sig = carveSignature(shapes);
    if (sig === lastSig) return;
    lastSig = sig;
    forestVer++;
    cachedShapes = shapes;
    cachedShapesVer = forestVer;
    cachedShapesMapId = activeMapId;
    src.setTiles([currentForestTileTemplate()]);
  };
  if (immediate) { clearTimeout(timer); run(); return; }
  clearTimeout(timer);
  timer = setTimeout(run, 100);
}

/** Интерактивная кисть деревьев (мгновенный 144fps предпросмотр мазка + 1 атомарное сохранение на отпускании — 0 глюков и мерцаний!). */
export function createForestBrushController(map, stageEl, ctx) {
  let style = "mixed";
  let radiusKm = 45;
  let painting = false;
  let lastPaintCoord = null;
  let pendingStroke = [];
  let pendingAction = "plant";
  let ringEl = null;
  let trailCanvas = null;
  let trailCtx = null;
  let cachedStageRect = null;
  let cachedCanvasRect = null;

  function invalidateRects() {
    cachedStageRect = null;
    cachedCanvasRect = null;
  }

  function getRects() {
    if (!cachedStageRect) cachedStageRect = stageEl.getBoundingClientRect();
    if (!cachedCanvasRect) cachedCanvasRect = map.getCanvas().getBoundingClientRect();
    return { sRect: cachedStageRect, cRect: cachedCanvasRect };
  }

  function ensureRing() {
    if (!ringEl) {
      ringEl = document.createElement("div");
      ringEl.className = "vm-brush-cursor";
      stageEl.appendChild(ringEl);
    }
    return ringEl;
  }

  function ensureTrailCanvas() {
    if (!trailCanvas) {
      trailCanvas = document.createElement("canvas");
      trailCanvas.className = "vm-brush-trail";
      trailCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:24;display:none;";
      stageEl.appendChild(trailCanvas);
      trailCtx = trailCanvas.getContext("2d");
    }
    return trailCanvas;
  }

  function clearTrail() {
    if (trailCanvas) {
      trailCanvas.style.display = "none";
      if (trailCtx) trailCtx.clearRect(0, 0, trailCanvas.width, trailCanvas.height);
    }
  }

  function isBrushMode() {
    const m = ctx.getMode?.();
    return m === "forest-plant" || m === "forest-replace" || m === "forest-clear";
  }

  function isUiTarget(el) {
    return !el || !!el.closest(
      ".vm-sidebar, .vm-sidebar-launcher, .vm-inspector, .vm-modal-backdrop, .vm-ruler-card, .vm-mode-banner, .vm-sel-bar, .vm-compass-rose, .vm-bottom-hud, .vm-scene-pop, .maplibregl-ctrl-group"
    );
  }

  /** Точный экранный радиус кисти в CSS-пикселях (1-в-1 с реальной областью посадки/вырубки на любом зуме!). */
  function pxRadiusAt(lng, lat) {
    const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    const dLng = radiusKm / (111.32 * cosLat);
    const p1 = map.project([lng, lat]);
    const p2 = map.project([lng + dLng, lat]);
    return Math.max(10, Math.min(1400, Math.hypot(p2.x - p1.x, p2.y - p1.y)));
  }

  function drawPendingTrail() {
    if (!pendingStroke.length) { clearTrail(); return; }
    const cv = ensureTrailCanvas();
    const w = Math.max(1, stageEl.clientWidth);
    const h = Math.max(1, stageEl.clientHeight);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    cv.style.display = "block";

    const g = trailCtx;
    g.clearRect(0, 0, w, h);
    const { sRect, cRect } = getRects();
    const ox = cRect.left - sRect.left;
    const oy = cRect.top - sRect.top;

    const isClear = pendingAction === "clear";
    const isReplace = pendingAction === "replace";
    const fillCol = isClear ? "rgba(218, 92, 74, 0.24)" : (isReplace ? "rgba(226, 184, 82, 0.24)" : "rgba(96, 204, 128, 0.24)");
    const strokeCol = isClear ? "rgba(244, 132, 114, 0.78)" : (isReplace ? "rgba(244, 210, 118, 0.78)" : "rgba(142, 232, 168, 0.78)");

    g.save();
    g.fillStyle = fillCol;
    g.strokeStyle = strokeCol;
    g.lineWidth = 1.6;
    g.setLineDash([5, 4]);
    for (let i = 0; i < pendingStroke.length; i++) {
      const st = pendingStroke[i];
      const pt = map.project([st.lng, st.lat]);
      const pxR = pxRadiusAt(st.lng, st.lat);
      g.beginPath();
      g.arc(pt.x + ox, pt.y + oy, pxR, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.restore();
  }

  function updateRing(clientX, clientY) {
    const r = ensureRing();
    if (!isBrushMode()) { r.style.display = "none"; return; }
    triggerForestAssetsPreload();
    const { sRect: rect, cRect } = getRects();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const ll = map.unproject([clientX - cRect.left, clientY - cRect.top]);
    const pxR = pxRadiusAt(ll.lng, ll.lat);
    const isClear = ctx.getMode?.() === "forest-clear";
    r.style.display = "block";
    r.classList.toggle("is-clear", isClear);
    r.style.left = `${x}px`;
    r.style.top = `${y}px`;
    r.style.width = `${pxR * 2}px`;
    r.style.height = `${pxR * 2}px`;
  }

  function queueStampAt(clientX, clientY, force = false) {
    const { cRect } = getRects();
    const ll = map.unproject([clientX - cRect.left, clientY - cRect.top]);
    if (!force && lastPaintCoord && haversineKm(lastPaintCoord, [ll.lng, ll.lat]) < radiusKm * 0.52) return;
    lastPaintCoord = [ll.lng, ll.lat];
    pendingStroke.push({
      action: pendingAction,
      style,
      lng: ll.lng,
      lat: ll.lat,
      radiusKm,
      seed: Math.floor(Math.random() * 999999)
    });
    drawPendingTrail();
  }

  async function commitPendingStroke() {
    if (!pendingStroke.length) return;
    const batch = pendingStroke;
    pendingStroke = [];
    clearTrail();
    triggerForestAssetsPreload();
    if (batch.length === 1) {
      await addForestEdit(batch[0], ctx.mapId());
    } else {
      await addForestEditsBatch(batch, ctx.mapId());
    }
  }

  const signal = ctx?.signal;
  const listenOpts = signal ? { signal } : undefined;
  window.addEventListener("resize", invalidateRects, listenOpts);
  map.on?.("resize", invalidateRects);

  stageEl.addEventListener("mousedown", e => {
    if (e.button !== 0 || !isBrushMode() || isUiTarget(e.target)) return;
    e.preventDefault();
    invalidateRects();
    const m = ctx.getMode?.();
    pendingAction = m === "forest-clear" ? "clear" : (m === "forest-replace" ? "replace" : "plant");
    triggerForestAssetsPreload();
    painting = true;
    lastPaintCoord = null;
    pendingStroke = [];
    queueStampAt(e.clientX, e.clientY, true);
  }, listenOpts);

  stageEl.addEventListener("mousemove", e => {
    if (!isBrushMode()) {
      if (ringEl) ringEl.style.display = "none";
      return;
    }
    if (isUiTarget(e.target)) {
      if (ringEl) ringEl.style.display = "none";
      return;
    }
    updateRing(e.clientX, e.clientY);
    if (painting) queueStampAt(e.clientX, e.clientY, false);
  }, listenOpts);

  stageEl.addEventListener("mouseleave", () => {
    if (ringEl) ringEl.style.display = "none";
  }, listenOpts);

  window.addEventListener("mouseup", () => {
    if (!painting) return;
    painting = false;
    lastPaintCoord = null;
    commitPendingStroke();
  }, listenOpts);

  return {
    getStyle: () => style,
    setStyle(next) { style = FOREST_STYLES[next] ? next : "mixed"; },
    getRadiusKm: () => radiusKm,
    setRadiusKm(km) { radiusKm = Math.max(15, Math.min(180, Number(km) || 45)); },
    hideCursor() {
      if (ringEl) ringEl.style.display = "none";
      painting = false;
      lastPaintCoord = null;
      pendingStroke = [];
      clearTrail();
    },
    destroy() {
      painting = false;
      lastPaintCoord = null;
      pendingStroke = [];
      clearTrail();
      invalidateRects();
      map.off?.("resize", invalidateRects);
      ringEl?.remove();
      ringEl = null;
      trailCanvas?.remove();
      trailCanvas = null;
      trailCtx = null;
    }
  };
}
