import { DETAIL_SHARPEN, DETAIL_STRENGTH, hasDetailTexture, loadDetailTexture, setDetailBuffer, sharpenCtx, applyPaintDetail } from "./paint-detail.mjs";
import { drawRiverLife, precomputeRiverWaterfalls } from "./river-life.mjs";
import { drawRoadLife } from "./road-life.mjs";
import { drawMicroLife, clearMicroLifeCache } from "./micro-life.mjs";
/**
 * terrain-worker.mjs — Выделенный многопоточный Web Worker (`OffscreenCanvas` + zero-copy `ImageBitmap`)
 * для живого рендера рек («Русь»), адаптивных дорог с парными колеями, болотных гатей, береговых мостов,
 * городских прогалин и подъёма подлеска в вырубках полностью ВНЕ главного потока (0 мс фризов на UI/WebGL!).
 *  - Гладкие маски рек и дорог рендерятся в полуразрешении (280×280 -> в 4× быстрее Canvas2D и getImageData!)
 *    с билинейной выборкой прямо в полном 512×512 LUT-шейдере (полная чёткость колей, гатей, зерна и мостов!).
 *  - Никаких зависимостей от Foundry/DOM: мир синхронизируется 1 раз при открытии и при правках ведущего.
 */

const TILE_PX = 512;
const MASK_SZ = 64; // Для GPU-подъёма подлеска в вырубках
const PAD = 24;
const FULL_W = TILE_PX + PAD * 2; // 560×560 (для чётких брёвен гатей/ступеней)
const M_PAD = 12;
const M_W = (TILE_PX >> 1) + M_PAD * 2; // 280×280 — 1/2 маска (в 4× меньше пикселей для Canvas2D!)
const ENV_W = 140; // 1/4 маска биомов/цветов
const TERR_STEP = 32;
const TERR_N = (TILE_PX / TERR_STEP) + 1; // 17×17
const WORLD_PX_Z8 = 512 * 256;
const TAU = Math.PI * 2;

const ZOOM_SCALE = { 4: 0.22, 5: 0.32, 6: 0.46, 7: 0.68, 8: 1.00, 9: 1.82 };
const ENV_CODES = {
  low: 1, toussaint: 2, forest: 3, swamp: 4, foothill: 5, mountain: 6, alpine_snow: 7, arid: 8
};

// Предвычисленные LUT-таблицы (0 Math.sin / Math.exp / Math.pow в 262 144-пиксельном цикле!)
const SIN_LUT = new Float32Array(256);
const RUT_LUT = new Float32Array(256);
const CROWN_LUT = new Float32Array(256);
const POW106_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  SIN_LUT[i] = Math.sin((i / 256) * TAU) * 0.5 + 0.5;
  const u = (i / 255) * 2.0;
  const dr = (u - 0.46) / 0.19;
  RUT_LUT[i] = Math.exp(-(dr * dr));
  const dc = u / 0.24;
  CROWN_LUT[i] = Math.exp(-(dc * dc)) * 0.42;
  POW106_LUT[i] = (i / 255) ** 1.06;
}
const RAD_TO_LUT = 256 / TAU;

const ROAD_SOIL = [
  null,
  [148, 141, 121, 0.30, 0.80, 1.00], // 1: low
  [164, 153, 122, 0.26, 0.78, 0.95], // 2: toussaint
  [118, 114,  96, 0.36, 0.74, 0.82], // 3: forest
  [ 84,  76,  60, 0.40, 0.78, 0.12], // 4: swamp
  [142, 138, 122, 0.30, 0.78, 0.88], // 5: foothill
  [132, 133, 125, 0.38, 0.78, 0.45], // 6: mountain
  [152, 160, 168, 0.28, 0.68, 0.25], // 7: alpine_snow
  [126,  98,  64, 0.26, 0.74, 0.60]  // 8: arid
];

const FLOOD_STEPS = [
  [2.25, "rgb(0,32,0)"],
  [1.86, "rgb(0,82,0)"],
  [1.52, "rgb(0,148,0)"],
  [1.24, "rgb(0,214,0)"],
  [0.98, "rgb(0,255,0)"]
];
const WATER_STEPS = [
  [1.26, "rgb(36,0,0)"],
  [1.14, "rgb(96,0,0)"],
  [1.04, "rgb(168,0,0)"],
  [0.94, "rgb(228,0,0)"],
  [0.82, "rgb(255,0,0)"]
];
const DEPTH_STEPS = [
  [0.78, "rgb(0,0,52)"],
  [0.60, "rgb(0,0,126)"],
  [0.44, "rgb(0,0,204)"],
  [0.28, "rgb(0,0,255)"]
];

const ROAD_RINGS_R = [
  [2.32, "rgb(26,0,0)"],
  [1.80, "rgb(74,0,0)"],
  [1.36, "rgb(134,0,0)"],
  [1.04, "rgb(194,0,0)"],
  [0.78, "rgb(234,0,0)"],
  [0.52, "rgb(255,0,0)"]
];
const ROAD_RINGS_G = [
  [2.28, "rgb(0,26,0)"],
  [1.76, "rgb(0,74,0)"],
  [1.34, "rgb(0,134,0)"],
  [1.02, "rgb(0,194,0)"],
  [0.76, "rgb(0,234,0)"],
  [0.50, "rgb(0,255,0)"]
];

/* ===================== СИНХРОНИЗИРОВАННОЕ СОСТОЯНИЕ МИРА ===================== */

let stateRivers = [];
let stateRoads = [];
let statePlaces = [];
let stateBridges = [];
let stateShowRoads = true;
let stateShowPlaces = true;
let stateLakes = [];
let stateSwampPolys = [];
let stateProbe = null;

function prepPoly(pts) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0], y = pts[i][1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return { pts, minX, minY, maxX, maxY };
}

function pointInPrepPoly(x, y, p) {
  if (x < p.minX || x > p.maxX || y < p.minY || y > p.maxY) return false;
  const pts = p.pts;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0], yi = pts[i][1];
    const xj = pts[j][0], yj = pts[j][1];
    if (((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi)) {
      inside = !inside;
    }
  }
  return inside;
}

function isPointInSwamp(lng, lat) {
  for (let i = 0; i < stateSwampPolys.length; i++) {
    if (pointInPrepPoly(lng, lat, stateSwampPolys[i])) return true;
  }
  return false;
}

function probeLand(lng, lat) {
  if (!stateProbe) return 1;
  const { bounds, w, h, land } = stateProbe;
  const lng0 = bounds[0], lat0 = bounds[1], lng1 = bounds[2], lat1 = bounds[3];
  if (lng < lng0 || lng > lng1 || lat < lat0 || lat > lat1) return 0;
  let gx = ((lng - lng0) / (lng1 - lng0)) * (w - 1);
  let gy = ((lat1 - lat) / (lat1 - lat0)) * (h - 1);
  if (gx < 0) gx = 0; else if (gx > w - 1) gx = w - 1;
  if (gy < 0) gy = 0; else if (gy > h - 1) gy = h - 1;
  const x0 = gx | 0, y0 = gy | 0;
  const x1 = x0 < w - 1 ? x0 + 1 : x0;
  const y1 = y0 < h - 1 ? y0 + 1 : y0;
  const tx = gx - x0, ty = gy - y0;
  const r0 = y0 * w, r1 = y1 * w;
  return (
    land[r0 + x0] * (1 - tx) * (1 - ty) +
    land[r0 + x1] * tx * (1 - ty) +
    land[r1 + x0] * (1 - tx) * ty +
    land[r1 + x1] * tx * ty
  ) * (1 / 255);
}

function probeMtn(lng, lat) {
  if (!stateProbe || !stateProbe.mtn) return 0;
  const { bounds, w, h, mtn } = stateProbe;
  const lng0 = bounds[0], lat0 = bounds[1], lng1 = bounds[2], lat1 = bounds[3];
  if (lng < lng0 || lng > lng1 || lat < lat0 || lat > lat1) return 0;
  let gx = ((lng - lng0) / (lng1 - lng0)) * (w - 1);
  let gy = ((lat1 - lat) / (lat1 - lat0)) * (h - 1);
  if (gx < 0) gx = 0; else if (gx > w - 1) gx = w - 1;
  if (gy < 0) gy = 0; else if (gy > h - 1) gy = h - 1;
  const x0 = gx | 0, y0 = gy | 0;
  const x1 = x0 < w - 1 ? x0 + 1 : x0;
  const y1 = y0 < h - 1 ? y0 + 1 : y0;
  const tx = gx - x0, ty = gy - y0;
  const r0 = y0 * w, r1 = y1 * w;
  return (
    mtn[r0 + x0] * (1 - tx) * (1 - ty) +
    mtn[r0 + x1] * tx * (1 - ty) +
    mtn[r1 + x0] * (1 - tx) * ty +
    mtn[r1 + x1] * tx * ty
  ) * (1 / 255);
}

/* ===================== БЕСШОВНЫЕ ШУМЫ И УТИЛИТЫ ===================== */

function hash01(seed, k, salt = 0) {
  let h = (seed ^ Math.imul(k + 1, 374761393) ^ Math.imul(salt + 17, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hashStr(str) {
  const s = String(str || "x");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function parseHexRgb(hex) {
  const m = String(hex || "#183649").trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [24, 54, 73];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function smooth01(edge0, edge1, x) {
  let t = (x - edge0) / (edge1 - edge0);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

function lngLatToWorldPx(lng, lat, worldPx) {
  const wx = ((lng + 180) / 360) * worldPx;
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const wy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) * 0.5) * worldPx;
  return [wx, wy];
}

const NOISE_SZ = 256;
const fbmTable = new Float32Array(NOISE_SZ * NOISE_SZ);
const grainTable = new Float32Array(NOISE_SZ * NOISE_SZ);
(function buildNoiseTables() {
  const N = NOISE_SZ;
  function addOctave(out, freq, amp, seed) {
    const g = new Float32Array(freq * freq);
    for (let i = 0; i < g.length; i++) g[i] = hash01(seed, i, 7);
    const mask = freq - 1;
    const inv = freq / N;
    for (let y = 0; y < N; y++) {
      const fy = y * inv;
      const y0 = Math.floor(fy) & mask;
      const y1 = (y0 + 1) & mask;
      const ty = fy - Math.floor(fy);
      const sy = ty * ty * (3 - 2 * ty);
      const row0 = y0 * freq, row1 = y1 * freq;
      const dstRow = y * N;
      for (let x = 0; x < N; x++) {
        const fx = x * inv;
        const x0 = Math.floor(fx) & mask;
        const x1 = (x0 + 1) & mask;
        const tx = fx - Math.floor(fx);
        const sx = tx * tx * (3 - 2 * tx);
        const a = g[row0 + x0] * (1 - sx) + g[row0 + x1] * sx;
        const b = g[row1 + x0] * (1 - sx) + g[row1 + x1] * sx;
        out[dstRow + x] += (a * (1 - sy) + b * sy) * amp;
      }
    }
  }
  addOctave(fbmTable, 8,  0.46, 1492);
  addOctave(fbmTable, 16, 0.30, 2718);
  addOctave(fbmTable, 32, 0.16, 3141);
  addOctave(fbmTable, 64, 0.08, 6283);
  let mn = 1e9, mx = -1e9;
  for (let i = 0; i < fbmTable.length; i++) {
    if (fbmTable[i] < mn) mn = fbmTable[i];
    if (fbmTable[i] > mx) mx = fbmTable[i];
  }
  const span = (mx - mn) || 1;
  for (let i = 0; i < fbmTable.length; i++) fbmTable[i] = (fbmTable[i] - mn) / span;

  const raw = new Float32Array(N * N);
  for (let i = 0; i < raw.length; i++) raw[i] = (hash01(9001, i, 13) + hash01(4003, i, 29) - 1.0);
  const m = N - 1;
  for (let y = 0; y < N; y++) {
    const r0 = y * N, ru = ((y - 1) & m) * N, rd = ((y + 1) & m) * N;
    for (let x = 0; x < N; x++) {
      const xl = (x - 1) & m, xr = (x + 1) & m;
      const blur = (raw[r0 + x] * 4 + raw[r0 + xl] + raw[r0 + xr] + raw[ru + x] + raw[rd + x]) * 0.125;
      grainTable[r0 + x] = blur * 0.52 + raw[r0 + x] * 0.48;
    }
  }
})();

/* ===================== ПЕРЕИСПОЛЬЗУЕМЫЕ OFFSCREENCANVAS БУФЕРЫ (ЛЕНИВЫЕ ДЛЯ РЕДКИХ ПУТЕЙ!) ===================== */

const workCv = new OffscreenCanvas(TILE_PX, TILE_PX);
const workCtx = workCv.getContext("2d", { willReadFrequently: true });
const waterCv = new OffscreenCanvas(M_W, M_W);
const waterCtx = waterCv.getContext("2d", { willReadFrequently: true });
const roadCv = new OffscreenCanvas(M_W, M_W);
const roadCtx = roadCv.getContext("2d", { willReadFrequently: true });
const envCv = new OffscreenCanvas(ENV_W, ENV_W);
const envCtx = envCv.getContext("2d", { willReadFrequently: true });

// Лениво выделяемые буферы (0 МБ при старте воркера, пока не понадобятся!)
let waterColCv = null, waterColCtx = null;
function getWaterColCtx() {
  if (!waterColCtx) {
    waterColCv = new OffscreenCanvas(ENV_W, ENV_W);
    waterColCtx = waterColCv.getContext("2d", { willReadFrequently: true });
  }
  return waterColCtx;
}

let detCv = null, detCtx = null;
function getDetCtx() {
  if (!detCtx) {
    detCv = new OffscreenCanvas(FULL_W, FULL_W);
    detCtx = detCv.getContext("2d", { willReadFrequently: true });
  }
  return detCtx;
}

let gBlurCv = null, gBlurCtx = null, gDeltaCv = null, gDeltaCtx = null, gDeltaImg = null;
function getForestLiftSurfaces() {
  if (!gBlurCtx) {
    gBlurCv = new OffscreenCanvas(MASK_SZ, MASK_SZ);
    gBlurCtx = gBlurCv.getContext("2d", { willReadFrequently: true });
    gDeltaCv = new OffscreenCanvas(MASK_SZ, MASK_SZ);
    gDeltaCtx = gDeltaCv.getContext("2d");
    gDeltaImg = gDeltaCtx.createImageData(MASK_SZ, MASK_SZ);
  }
  return { gBlurCtx, gDeltaCv, gDeltaCtx, gDeltaImg };
}

let reliefCv = null, reliefCtx = null, reliefImg = null;
function getReliefSurface() {
  if (!reliefCtx) {
    reliefCv = new OffscreenCanvas(TILE_PX, TILE_PX);
    reliefCtx = reliefCv.getContext("2d");
  }
  return { reliefCv, reliefCtx };
}

const DEM_TILE_PX = 256;
let demCv = null, demCtx = null, demImg = null;
function getDemSurface() {
  if (!demCtx) {
    demCv = new OffscreenCanvas(DEM_TILE_PX, DEM_TILE_PX);
    demCtx = demCv.getContext("2d");
  }
  return { demCv, demCtx };
}

let wasmEx = null;
let wasmMem = null;
let wasmReady = false;
let demReady = false;
let wasmViews = null;
let wasmViewsBuf = null;
let lastWasmCompositeMs = 0;

function wrapImageData(clamped, w, h) {
  try {
    return new ImageData(clamped, w, h);
  } catch {
    return null;
  }
}

function getWasmViews() {
  const buf = wasmMem.buffer;
  if (wasmViews && wasmViewsBuf === buf) return wasmViews;
  const ex = wasmEx;
  wasmViewsBuf = buf;
  const groundPtr = ex.get_ground_rgba_ptr();
  const reliefPtr = ex.get_relief_rgba_ptr();
  const groundClamped = new Uint8ClampedArray(buf, groundPtr, TILE_PX * TILE_PX * 4);
  const reliefClamped = new Uint8ClampedArray(buf, reliefPtr, TILE_PX * TILE_PX * 4);
  const demClamped = typeof ex.get_dem_rgba_ptr === "function"
    ? new Uint8ClampedArray(buf, ex.get_dem_rgba_ptr(), DEM_TILE_PX * DEM_TILE_PX * 4)
    : null;
  wasmViews = {
    groundU8: new Uint8Array(buf, groundPtr, TILE_PX * TILE_PX * 4),
    groundClamped,
    groundImg: wrapImageData(groundClamped, TILE_PX, TILE_PX),
    reliefClamped,
    reliefImg: wrapImageData(reliefClamped, TILE_PX, TILE_PX),
    demClamped,
    demImg: demClamped ? wrapImageData(demClamped, DEM_TILE_PX, DEM_TILE_PX) : null,
    waterU32: new Uint32Array(buf, ex.get_water_half_ptr(), M_W * M_W),
    roadU32: new Uint32Array(buf, ex.get_road_half_ptr(), M_W * M_W),
    envU8: new Uint8Array(buf, ex.get_env_rgba_ptr(), ENV_W * ENV_W * 4),
    detailU32: new Uint32Array(buf, ex.get_detail_full_ptr(), FULL_W * FULL_W),
    waterColU8: new Uint8Array(buf, ex.get_water_col_ptr(), ENV_W * ENV_W * 4),
    terrLand: new Float32Array(buf, ex.get_terr_land_ptr(), TERR_N * TERR_N),
    terrSwamp: new Float32Array(buf, ex.get_terr_swamp_ptr(), TERR_N * TERR_N),
    terrTouss: new Float32Array(buf, ex.get_terr_touss_ptr(), TERR_N * TERR_N)
  };
  return wasmViews;
}

async function initRustWasm(wasmModOrBytes, demBytes) {
  if (!wasmModOrBytes) return false;
  const instRes = wasmModOrBytes instanceof WebAssembly.Module
    ? await WebAssembly.instantiate(wasmModOrBytes, {})
    : await WebAssembly.instantiate(wasmModOrBytes, {});
  const instance = instRes?.instance || instRes;
  const ex = instance.exports;
  const mem = ex.memory;
  ex.init_luts();
  if (demBytes && demBytes.byteLength >= 28) {
    const u8 = demBytes instanceof Uint8Array ? demBytes : new Uint8Array(demBytes);
    const ptr = ex.alloc_dem_buf(u8.byteLength);
    new Uint8Array(mem.buffer, ptr, u8.byteLength).set(u8);
    demReady = !!ex.init_dem(u8.byteLength);
  }
  wasmEx = ex;
  wasmMem = mem;
  wasmViews = null;
  wasmViewsBuf = null;
  wasmReady = true;
  return true;
}

function renderDemTileJob(msg) {
  if (!demReady || !wasmEx || !wasmMem || typeof wasmEx.render_dem_tile !== "function") return null;
  const res = wasmEx.render_dem_tile(msg.z | 0, msg.tx | 0, msg.ty | 0);
  if (!res) return null;
  const { demCv: cv, demCtx: ctx } = getDemSurface();
  const v = getWasmViews();
  if (v.demImg) {
    ctx.putImageData(v.demImg, 0, 0);
  } else {
    if (!demImg) demImg = ctx.createImageData(DEM_TILE_PX, DEM_TILE_PX);
    demImg.data.set(v.demClamped);
    ctx.putImageData(demImg, 0, 0);
  }
  return cv.transferToImageBitmap();
}

function renderReliefTileJob(msg) {
  if (!demReady || !wasmEx || !wasmMem) return null;
  const t0 = performance.now();
  const ok = wasmEx.render_relief_tile(msg.z | 0, msg.tx | 0, msg.ty | 0, (msg.mode | 0) || 0);
  if (!ok) return null;
  const { reliefCv: cv, reliefCtx: ctx } = getReliefSurface();
  const v = getWasmViews();
  if (v.reliefImg) {
    ctx.putImageData(v.reliefImg, 0, 0);
  } else {
    if (!reliefImg) reliefImg = ctx.createImageData(TILE_PX, TILE_PX);
    reliefImg.data.set(v.reliefClamped);
    ctx.putImageData(reliefImg, 0, 0);
  }
  return { bmp: cv.transferToImageBitmap(), ms: performance.now() - t0 };
}

function compositeGroundTileWasm(gD, w32, r32, d32, waterColData, envData, z, wxBase, wyBase, scaleTo8, allInland, anyWaterTint) {
  const t0 = performance.now();
  const v = getWasmViews();
  v.groundU8.set(gD);

  let flags = 0;
  if (w32) {
    flags |= 1;
    v.waterU32.set(w32);
  }
  if (r32) {
    flags |= 2;
    v.roadU32.set(r32);
    if (envData) v.envU8.set(envData);
  }
  if (d32) {
    flags |= 4;
    v.detailU32.set(d32);
  }
  if (waterColData) {
    flags |= 8;
    v.waterColU8.set(waterColData);
  }
  if (allInland) flags |= 16;
  if (anyWaterTint) flags |= 32;

  v.terrLand.set(terrLandGrid);
  if (anyWaterTint) {
    v.terrSwamp.set(terrSwampGrid);
    v.terrTouss.set(terrToussaintGrid);
  }

  wasmEx.composite_ground_tile(z | 0, wxBase, wyBase, scaleTo8, flags >>> 0);
  lastWasmCompositeMs = performance.now() - t0;
  return getWasmViews();
}

const terrLandGrid = new Float32Array(TERR_N * TERR_N);
const terrSwampGrid = new Float32Array(TERR_N * TERR_N);
const terrToussaintGrid = new Float32Array(TERR_N * TERR_N);

/* ===================== ПОДЪЁМ ПОДЛЕСКА В ВЫРУБКАХ ЛЕСА ===================== */

function brushOrganicDistNorm(lng, lat, ed, cosLat) {
  const dx = (lng - ed.lng) * cosLat * 111.32;
  const dy = (lat - ed.lat) * 111.32;
  const distKm = Math.hypot(dx, dy);
  if (distKm > ed.radiusKm * 1.24) return 2.0;
  const ang = Math.atan2(dy, dx);
  const s = (ed.seed || 17) * 0.173;
  const wobble = 0.96
    + 0.09 * Math.sin(ang * 3 + s)
    + 0.05 * Math.cos(ang * 5 - s * 1.7)
    + 0.03 * Math.sin(ang * 7 + s * 0.6);
  return distKm / Math.max(8, ed.radiusKm * wobble);
}

function worldMeadowRgb(lng, lat) {
  let r, g, b;
  if (lat >= 9.0) {
    const t = Math.max(0, Math.min(1, (lat - 9.0) / 5.0));
    r = 68 + (63 - 68) * t; g = 79 + (76 - 79) * t; b = 72 + (71 - 72) * t;
  } else if (lat >= 2.0) {
    const t = (lat - 2.0) / 7.0;
    r = 59 + (68 - 59) * t; g = 69 + (79 - 69) * t; b = 62 + (72 - 62) * t;
  } else if (lat >= -5.5) {
    const t = (lat + 5.5) / 7.5;
    r = 77 + (59 - 77) * t; g = 85 + (69 - 85) * t; b = 69 + (62 - 69) * t;
  } else {
    r = 85; g = 88; b = 68;
  }
  const n1 = Math.sin(lng * 4.3 + lat * 3.7) * 0.55 + Math.cos(lng * 9.7 - lat * 8.1) * 0.45;
  const n2 = Math.sin(lng * 19.3 - lat * 15.7) * 0.6 + Math.cos(lng * 31.1 + lat * 27.3) * 0.4;
  return [r + n1 * 4.2 + n2 * 1.9, g + n1 * 4.6 + n2 * 2.1, b + n1 * 3.4 + n2 * 1.6];
}

function applyForestClearingLift(z, tx, ty, hitEdits) {
  const { gBlurCtx, gDeltaCv, gDeltaCtx, gDeltaImg } = getForestLiftSurfaces();
  gBlurCtx.drawImage(workCv, 0, 0, MASK_SZ, MASK_SZ);
  const gBlurData = gBlurCtx.getImageData(0, 0, MASK_SZ, MASK_SZ).data;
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
    const m = Math.PI - (TAU * wy) / worldPx;
    const lat = (Math.atan(Math.sinh(m)) * 180) / Math.PI;
    const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
    const rowOff = gy * MASK_SZ;

    for (let gx = 0; gx < MASK_SZ; gx++) {
      const idx = (rowOff + gx) << 2;
      const wx = wxBase + (gx + 0.5) * cellToWorld;
      const lng = (wx / worldPx) * 360 - 180;

      let clearW = 0;
      for (let ei = 0; ei < editsMeta.length; ei++) {
        const em = editsMeta[ei];
        if (lng < em.minLng || lng > em.maxLng || lat < em.minLat || lat > em.maxLat) continue;
        const dn = brushOrganicDistNorm(lng, lat, em.ed, cosLat);
        if (dn >= 1.18) continue;
        if (em.ed.action === "clear") {
          let t = (1.16 - dn) / 0.36;
          if (t > 0) { if (t > 1) t = 1; const s = t * t * (3 - 2 * t); if (s > clearW) clearW = s; }
        } else {
          let t = (0.98 - dn) / 0.34;
          if (t > 0) { if (t > 1) t = 1; const s = t * t * (3 - 2 * t); clearW *= (1 - s * 0.88); }
        }
      }

      if (clearW <= 0.005) { dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255; continue; }
      const land = probeLand(lng, lat);
      if (land < 0.50) { dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255; continue; }
      const landKeep = Math.min(1, (land - 0.50) / 0.15);
      const mtnKeep = Math.max(0, Math.min(1, (0.45 - probeMtn(lng, lat)) / 0.16));
      if (mtnKeep <= 0.01) { dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255; continue; }

      const br = gBlurData[idx], bg = gBlurData[idx + 1], bb = gBlurData[idx + 2];
      let lakeKeep = 1;
      if (bb > 36 && bb - bg > 5 && bb - br > 20) {
        lakeKeep = Math.max(0, Math.min(1, (26 - (bb - br)) / 6));
        if (lakeKeep <= 0.01) { dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255; continue; }
      }
      const [tr, tg, tb] = worldMeadowRgb(lng, lat);
      const targetLum = 0.299 * tr + 0.587 * tg + 0.114 * tb;
      const bLum = 0.299 * br + 0.587 * bg + 0.114 * bb;
      if (bLum >= targetLum) { dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255; continue; }

      const darkNeed = Math.max(0, Math.min(1, (targetLum - bLum) / 42));
      const lift = clearW * landKeep * mtnKeep * lakeKeep * (darkNeed ** 0.92) * 0.96;
      if (lift <= 0.005) { dData[idx] = 0; dData[idx + 1] = 0; dData[idx + 2] = 0; dData[idx + 3] = 255; continue; }

      const hill = Math.max(-7, Math.min(7, (bLum - 38) * 0.12));
      const dr = Math.max(0, Math.min(255, Math.round((tr + hill - br) * lift)));
      const dg = Math.max(0, Math.min(255, Math.round((tg + hill - bg) * lift)));
      const db = Math.max(0, Math.min(255, Math.round((tb + hill * 0.85 - bb) * lift)));
      dData[idx] = dr; dData[idx + 1] = dg; dData[idx + 2] = db; dData[idx + 3] = 255;
      if (dr || dg || db) anyLifted = true;
    }
  }
  if (anyLifted) {
    gDeltaCtx.putImageData(gDeltaImg, 0, 0);
    workCtx.globalCompositeOperation = "lighter";
    workCtx.imageSmoothingEnabled = true;
    workCtx.imageSmoothingQuality = "high";
    workCtx.drawImage(gDeltaCv, 0, 0, TILE_PX, TILE_PX);
    workCtx.globalCompositeOperation = "source-over";
  }
}

/* ===================== ПРОЕКЦИЯ И БЫСТРЫЕ 1/2-МАСКИ РЕК И ДОРОГ ===================== */

function fillContinuousTerrainGrid(worldPx, wxBase, wyBase, needWaterBiomes) {
  let minLand = 1.0;
  let anySwamp = false;
  let anyTouss = false;
  const invWorldPx = 1 / worldPx;
  for (let gy = 0; gy < TERR_N; gy++) {
    const wy = wyBase + gy * TERR_STEP;
    const m = Math.PI - (TAU * wy) * invWorldPx;
    const lat = (Math.atan(Math.sinh(m)) * 180) / Math.PI;
    const rowOff = gy * TERR_N;
    for (let gx = 0; gx < TERR_N; gx++) {
      const wx = wxBase + gx * TERR_STEP;
      const lng = wx * invWorldPx * 360 - 180;
      const lv = probeLand(lng, lat);
      terrLandGrid[rowOff + gx] = lv;
      if (lv < minLand) minLand = lv;
      if (needWaterBiomes) {
        const sw = isPointInSwamp(lng, lat) ? 1.0 : 0.0;
        terrSwampGrid[rowOff + gx] = sw;
        if (sw > 0) anySwamp = true;
        const dTouss = Math.hypot((lng - 3.15) * 0.9, lat - 1.35);
        const tw = dTouss >= 2.25 ? 0.0 : (1.0 - smooth01(0.95, 2.25, dTouss));
        terrToussaintGrid[rowOff + gx] = tw;
        if (tw > 0) anyTouss = true;
      }
    }
  }
  return { allInland: minLand >= 0.56, anyWaterTint: anySwamp || anyTouss };
}

function projectPts(coords, merc8, worldPx, wxBase, wyBase, scaleMul, off, needCum = false) {
  const n = coords.length;
  const lx = new Float64Array(n);
  const ly = new Float64Array(n);
  const cum = needCum ? new Float64Array(n) : null;
  let total = 0;
  const zMul = (worldPx / WORLD_PX_Z8) * scaleMul;
  const ox = off - wxBase * scaleMul;
  const oy = off - wyBase * scaleMul;
  if (merc8 && merc8.length >= n * 2) {
    for (let i = 0; i < n; i++) {
      const x = merc8[i * 2] * zMul + ox;
      const y = merc8[i * 2 + 1] * zMul + oy;
      lx[i] = x; ly[i] = y;
      if (needCum && i > 0) { total += Math.hypot(x - lx[i - 1], y - ly[i - 1]); cum[i] = total; }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const [wx, wy] = lngLatToWorldPx(coords[i][0], coords[i][1], worldPx);
      const x = wx * scaleMul + ox;
      const y = wy * scaleMul + oy;
      lx[i] = x; ly[i] = y;
      if (needCum && i > 0) { total += Math.hypot(x - lx[i - 1], y - ly[i - 1]); cum[i] = total; }
    }
  }
  return { n, lx, ly, cum, total };
}

function strokeSubPath(ctx, lx, ly, i0, i1) {
  ctx.beginPath();
  ctx.moveTo(lx[i0], ly[i0]);
  for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(lx[i], ly[i]);
  ctx.stroke();
}

function walkArc(proj, stepPx, padPx, cb) {
  const { n, lx, ly, cum, total } = proj;
  if (n < 2 || total < 0.5) return;
  let seg = 0;
  const maxK = Math.ceil(total / stepPx);
  for (let k = 0; k <= maxK; k++) {
    const s = Math.min(total, k * stepPx);
    while (seg < n - 2 && cum[seg + 1] < s) seg++;
    const s0 = cum[seg], s1 = cum[seg + 1];
    const f = s1 > s0 ? (s - s0) / (s1 - s0) : 0;
    const px = lx[seg] + (lx[seg + 1] - lx[seg]) * f;
    const py = ly[seg] + (ly[seg + 1] - ly[seg]) * f;
    if (px < -padPx || px > FULL_W + padPx || py < -padPx || py > FULL_W + padPx) continue;
    const dx = lx[seg + 1] - lx[seg];
    const dy = ly[seg + 1] - ly[seg];
    const dLen = Math.hypot(dx, dy) || 1;
    cb(k, px, py, dx / dLen, dy / dLen, s, total);
  }
}

/** Копия riverTaper() из rivers.mjs (воркер без импортов): рост ширины реки от истока к устью по рангу. */
function riverTaperW(rank, t) {
  if (rank === 1) return 0.12 + 1.02 * (t ** 1.10);
  if (rank === 2) return 0.16 + 0.98 * t;
  return 0.24 + 0.86 * (t ** 0.80);
}

function renderWaterMasksHalf(hitRivers, z, worldPx, wxBase, wyBase, zScale, tileBounds) {
  const ctx = waterCtx;
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, M_W, M_W);

  let hasCustomCol = false;
  const riverChunks = [];
  for (let ri = 0; ri < hitRivers.length; ri++) {
    const rv = hitRivers[ri];
    if (rv.custom || (rv.overridden && rv.color && rv.color !== "#183649")) hasCustomCol = true;
    const proj = projectPts(rv.coords, rv.merc8, worldPx, wxBase, wyBase, 0.5, M_PAD, false);
    const { n, lx, ly } = proj;
    if (n < 2) continue;
    const isCanal = rv.kind === "canal";
    const wScale = rv.widthScale || 0.9;
    const baseW = Math.max(0.8, wScale * 7.0 * zScale); // 0.5× от 14.0 в полуразрешении!
    const nCh = Math.min(22, Math.max(4, Math.floor((n - 1) / 3)));
    const chunks = [];
    for (let ci = 0; ci < nCh; ci++) {
      const i0 = Math.floor((ci * (n - 1)) / nCh);
      const i1 = Math.floor(((ci + 1) * (n - 1)) / nCh);
      if (i1 <= i0) continue;
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (let k = i0; k <= i1; k++) {
        if (lx[k] < minX) minX = lx[k]; if (lx[k] > maxX) maxX = lx[k];
        if (ly[k] < minY) minY = ly[k]; if (ly[k] > maxY) maxY = ly[k];
      }
      const margin = baseW * 3.5 + 10;
      if (maxX < -margin || minX > M_W + margin || maxY < -margin || minY > M_W + margin) continue;

      const tMid = (ci + 0.5) / nCh;
      const midPt = rv.coords[Math.floor((i0 + i1) * 0.5)];
      let tp = 0.88;
      if (!isCanal) {
        tp = riverTaperW(rv.rank, tMid);
        if (ci === 0) tp *= 0.68;
        if (rv.seaMouth && tMid > 0.84) {
          const ef = (tMid - 0.84) / 0.16;
          tp *= 1.0 + (rv.rank === 1 ? 0.65 : 0.44) * (ef ** 1.35);
        }
        const breath = 1.0 + 0.14 * Math.sin(midPt[0] * 25.0 + midPt[1] * 37.0) + 0.07 * Math.cos(midPt[0] * 49.0 - midPt[1] * 41.0);
        tp *= breath;
      }
      chunks.push({ i0, i1, w: baseW * tp, t: tMid });
    }
    if (chunks.length) riverChunks.push({ rv, proj, chunks });
  }

  let wColCtx = null;
  if (hasCustomCol) {
    wColCtx = getWaterColCtx();
    wColCtx.globalCompositeOperation = "source-over";
    wColCtx.fillStyle = "#000";
    wColCtx.fillRect(0, 0, ENV_W, ENV_W);
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalCompositeOperation = "lighten";

  const drawRingSet = steps => {
    for (let si = 0; si < steps.length; si++) {
      const [wMul, col] = steps[si];
      ctx.strokeStyle = col;
      for (let ri = 0; ri < riverChunks.length; ri++) {
        const { proj, chunks } = riverChunks[ri];
        for (let ci = 0; ci < chunks.length; ci++) {
          const ch = chunks[ci];
          ctx.lineWidth = Math.max(0.65, ch.w * wMul);
          strokeSubPath(ctx, proj.lx, proj.ly, ch.i0, ch.i1);
        }
      }
    }
  };
  drawRingSet(FLOOD_STEPS);
  drawRingSet(WATER_STEPS);
  drawRingSet(DEPTH_STEPS);

  if (hasCustomCol && wColCtx) {
    wColCtx.lineCap = "round";
    wColCtx.lineJoin = "round";
    for (let ri = 0; ri < riverChunks.length; ri++) {
      const { rv, proj } = riverChunks[ri];
      if (!rv.custom && !(rv.overridden && rv.color && rv.color !== "#183649")) continue;
      const [cr, cg, cb] = parseHexRgb(rv.color);
      wColCtx.strokeStyle = `rgb(${Math.max(1, cr)},${Math.max(1, cg)},${Math.max(1, cb)})`;
      wColCtx.lineWidth = Math.max(2.4, (rv.widthScale || 0.9) * 5.2 * zScale);
      wColCtx.beginPath();
      for (let i = 0; i < proj.n; i++) {
        const px = proj.lx[i] * 0.5, py = proj.ly[i] * 0.5;
        if (i === 0) wColCtx.moveTo(px, py); else wColCtx.lineTo(px, py);
      }
      wColCtx.stroke();
    }
  }

  const [west, south, east, north] = tileBounds;
  const LAKE_RINGS = [
    [1.035, "rgba(0,0,0,0.22)"],
    [1.005, "rgba(0,0,0,0.45)"],
    [0.975, "rgba(0,0,0,0.75)"],
    [0.945, "#000"]
  ];
  for (let i = 0; i < stateLakes.length; i++) {
    const lk = stateLakes[i];
    if (lk.maxX < west || lk.minX > east || lk.maxY < south || lk.minY > north) continue;
    ctx.globalCompositeOperation = "source-over";
    for (let rk = 0; rk < LAKE_RINGS.length; rk++) {
      const [radMul, fill] = LAKE_RINGS[rk];
      ctx.fillStyle = fill;
      ctx.beginPath();
      for (let k = 0; k < 32; k++) {
        const th = (TAU * k) / 32;
        const mod = (1.0 + 0.16 * Math.sin(3 * th + 0.7) + 0.10 * Math.cos(5 * th - 0.4)) * radMul;
        const lx0 = lk.rx * mod * Math.cos(th);
        const ly0 = lk.ry * mod * Math.sin(th);
        const gx = lk.cx + lx0 * lk.ca - ly0 * lk.sa;
        const gy = lk.cy + lx0 * lk.sa + ly0 * lk.ca;
        const [wx, wy] = lngLatToWorldPx(gx, gy, worldPx);
        const px = (wx - wxBase) * 0.5 + M_PAD;
        const py = (wy - wyBase) * 0.5 + M_PAD;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  return {
    waterData: waterCtx.getImageData(0, 0, M_W, M_W).data,
    waterColData: hasCustomCol && wColCtx ? wColCtx.getImageData(0, 0, ENV_W, ENV_W).data : null
  };
}

function roadHalfW(kind, env, zScale) {
  let base = kind === "highway" ? 5.5 : (kind === "road" ? 3.8 : 2.9);
  if (env === "mountain" || env === "alpine_snow") base *= 0.86;
  else if (env === "swamp") base *= 0.90;
  return Math.max(1.0, base * zScale);
}

function renderRoadAndApronMasksHalf(hitRoads, hitPlaces, z, worldPx, wxBase, wyBase, zScale) {
  const ctx = roadCtx;
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, M_W, M_W);

  envCtx.globalCompositeOperation = "source-over";
  envCtx.fillStyle = "#000";
  envCtx.fillRect(0, 0, ENV_W, ENV_W);

  let hasDetails = false;
  const roadProjs = hitRoads.map(rd => {
    const env = rd.env || "low";
    const needDet = (env === "swamp" && z >= 6) || ((env === "mountain" || env === "alpine_snow") && z >= 7);
    if (needDet) hasDetails = true;
    return { rd, env, needDet, proj: projectPts(rd.coords, rd.merc8, worldPx, wxBase, wyBase, 0.5, M_PAD, false) };
  });

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalCompositeOperation = "lighten";

  const drawRoadRings = (isPrimary, rings) => {
    for (let si = 0; si < rings.length; si++) {
      const [wMul, col] = rings[si];
      ctx.strokeStyle = col;
      for (let i = 0; i < roadProjs.length; i++) {
        const { rd, env, proj } = roadProjs[i];
        if ((rd.kind === "highway") !== isPrimary || proj.n < 2) continue;
        const hw = roadHalfW(rd.kind, env, zScale) * 0.5;
        ctx.lineWidth = Math.max(0.55, hw * wMul);
        strokeSubPath(ctx, proj.lx, proj.ly, 0, proj.n - 1);
      }
    }
  };

  if (roadProjs.length) {
    drawRoadRings(true, ROAD_RINGS_R);
    drawRoadRings(false, ROAD_RINGS_G);

    envCtx.lineCap = "round";
    envCtx.lineJoin = "round";
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < roadProjs.length; i++) {
        const { rd, env, proj } = roadProjs[i];
        if ((rd.kind === "highway") !== (pass === 1) || proj.n < 2) continue;
        const code = ENV_CODES[env] || 1;
        const isPass = rd.kind === "pass" ? 200 : 0;
        const hw = roadHalfW(rd.kind, env, zScale);
        envCtx.strokeStyle = `rgb(${code * 24},${isPass},0)`;
        envCtx.lineWidth = Math.max(2.8, hw * 0.78);
        envCtx.beginPath();
        for (let k = 0; k < proj.n; k++) {
          const px = proj.lx[k] * 0.5, py = proj.ly[k] * 0.5;
          if (k === 0) envCtx.moveTo(px, py); else envCtx.lineTo(px, py);
        }
        envCtx.stroke();
      }
    }
  }

  // Городские прогалины-подходы (`town_apron`, канал B)
  if (hitPlaces.length) {
    for (let i = 0; i < hitPlaces.length; i++) {
      const p = hitPlaces[i];
      const tier = Number(p.tier) || 3;
      const baseR = tier === 1 ? 32 : (tier === 2 ? 24 : (tier === 3 ? 17 : 12));
      const rad = Math.max(1.8, baseR * zScale * 0.5);
      const [wx, wy] = lngLatToWorldPx(p.lng, p.lat, worldPx);
      const px = (wx - wxBase) * 0.5 + M_PAD;
      const py = (wy - wyBase) * 0.5 + M_PAD;
      const grad = ctx.createRadialGradient(px, py, rad * 0.12, px, py, rad);
      grad.addColorStop(0.0, "rgb(0,0,255)");
      grad.addColorStop(0.55, "rgb(0,0,150)");
      grad.addColorStop(1.0, "rgb(0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, TAU);
      ctx.fill();
    }
  }

  // Брёвна болотных гатей и горные ступени — в ПОЛНОМ разрешении 560×560 (читаем getImageData только если реально рисовались!)
  let detailData = null;
  if (hasDetails) {
    const dc = getDetCtx();
    dc.globalCompositeOperation = "source-over";
    dc.clearRect(0, 0, FULL_W, FULL_W);
    dc.lineCap = "round";
    let drewDetail = false;

    for (let i = 0; i < roadProjs.length; i++) {
      const { rd, env, needDet } = roadProjs[i];
      if (!needDet) continue;
      const fullProj = projectPts(rd.coords, rd.merc8, worldPx, wxBase, wyBase, 1.0, PAD, true);
      if (fullProj.n < 2) continue;

      if (env === "swamp") {
        // Плавное подавление деревянной гати в зоне каменной мостовой у крупных городов (Новиград и др.)
        const degPx = worldPx / 360;
        const paveTowns = [];
        for (let pi = 0; pi < hitPlaces.length; pi++) {
          const p = hitPlaces[pi];
          const tier = Number(p.tier) || 4;
          if (tier > 2) continue;
          const [twx, twy] = lngLatToWorldPx(p.lng, p.lat, worldPx);
          paveTowns.push({ x: twx - wxBase + PAD, y: twy - wyBase + PAD, r: (tier === 1 ? 0.28 : 0.16) * degPx });
        }
        const hw = roadHalfW(rd.kind, env, zScale);
        const seed = hashStr(rd.id || rd.baseId);
        const logStep = Math.max(2.4, hw * 0.88);
        const closeSoft = z >= 8.5 ? 0.66 : 0.84;
        walkArc(fullProj, logStep, hw * 2.5 + 8, (k, px, py, tx, ty, s, total) => {
          if (hash01(seed, k, 15) < 0.15) return; // естественные просветы вросшего в грязь настила
          let cityFade = 1;
          for (let pi = 0; pi < paveTowns.length; pi++) {
            const pt = paveTowns[pi];
            const d = Math.hypot(px - pt.x, py - pt.y);
            if (d < pt.r) {
              const cf = Math.max(0, Math.min(1, (d - pt.r * 0.62) / (pt.r * 0.38)));
              cityFade = Math.min(cityFade, cf * cf * (3 - 2 * cf));
            }
          }
          if (cityFade < 0.06) return;
          drewDetail = true;
          const endFade = Math.min(1, Math.min(s, total - s) / Math.max(6, hw * 5.8)) * cityFade;
          const nx = -ty, ny = tx;
          const tilt = (hash01(seed, k, 11) - 0.5) * 0.30;
          const c = Math.cos(tilt), sn = Math.sin(tilt);
          const lnx = nx * c - ny * sn;
          const lny = nx * sn + ny * c;
          const halfL = hw * (0.64 + hash01(seed, k, 12) * 0.22) * (0.58 + 0.42 * endFade);
          const thick = Math.max(0.85, hw * (0.21 + hash01(seed, k, 13) * 0.08));

          dc.strokeStyle = "rgba(18, 15, 11, 0.54)";
          dc.lineWidth = thick + 0.55;
          dc.globalAlpha = 0.62 * closeSoft * (0.35 + 0.65 * endFade);
          dc.beginPath();
          dc.moveTo(px - lnx * halfL + 0.3, py - lny * halfL + 0.4);
          dc.lineTo(px + lnx * halfL + 0.3, py + lny * halfL + 0.4);
          dc.stroke();

          dc.strokeStyle = hash01(seed, k, 14) > 0.5 ? "#574d3c" : "#4a4233";
          dc.lineWidth = thick;
          dc.globalAlpha = 0.72 * closeSoft * (0.35 + 0.65 * endFade);
          dc.beginPath();
          dc.moveTo(px - lnx * halfL, py - lny * halfL);
          dc.lineTo(px + lnx * halfL, py + lny * halfL);
          dc.stroke();

          dc.strokeStyle = "rgba(136, 126, 102, 0.26)";
          dc.lineWidth = Math.max(0.45, thick * 0.28);
          dc.beginPath();
          dc.moveTo(px - lnx * halfL * 0.78 - 0.25, py - lny * halfL * 0.78 - 0.25);
          dc.lineTo(px + lnx * halfL * 0.78 - 0.25, py + lny * halfL * 0.78 - 0.25);
          dc.stroke();
        });
      } else if (z >= 7 && (env === "mountain" || env === "alpine_snow")) {
        // Горная каменистая тропа: редкая неровная щебёнка по краям вместо поперечных «шпал»
        const hw = roadHalfW(rd.kind, env, zScale);
        const seed = hashStr(rd.id || rd.baseId);
        const stStep = Math.max(4.5, hw * 1.55);
        dc.fillStyle = env === "alpine_snow" ? "rgba(44, 56, 72, 0.30)" : "rgba(32, 34, 38, 0.32)";
        dc.globalAlpha = 0.55;
        walkArc(fullProj, stStep, hw * 2.5 + 8, (k, px, py, tx, ty) => {
          if (hash01(seed, k, 17) < 0.42) return;
          drewDetail = true;
          const nx = -ty, ny = tx;
          const side = hash01(seed, k, 19) < 0.5 ? -1 : 1;
          const off = side * hw * (0.28 + hash01(seed, k, 18) * 0.34);
          const rx = Math.max(0.65, hw * (0.22 + hash01(seed, k, 20) * 0.14));
          const ry = Math.max(0.45, rx * 0.62);
          dc.beginPath();
          dc.ellipse(px + nx * off, py + ny * off, rx, ry, Math.atan2(ty, tx), 0, Math.PI * 2);
          dc.fill();
        });
      }
    }
    if (drewDetail) detailData = dc.getImageData(0, 0, FULL_W, FULL_W).data;
  }

  return {
    roadData: roadCtx.getImageData(0, 0, M_W, M_W).data,
    envData: roadProjs.length ? envCtx.getImageData(0, 0, ENV_W, ENV_W).data : null,
    detailData
  };
}

/* ===================== ЖИВОПИСНЫЕ МИРОВЫЕ МОСТЫ ОТ БЕРЕГА ДО БЕРЕГА ===================== */

function drawPaintedBridgesOnTile(ctx, hitBridges, z, worldPx, wxBase, wyBase, zScale) {
  if (z < 6 || !hitBridges.length) return;
  const fadeZ = z === 6 ? 0.78 : 1.0;

  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (let i = 0; i < hitBridges.length; i++) {
    const br = hitBridges[i];
    const [wx, wy] = lngLatToWorldPx(br.lng, br.lat, worldPx);
    const cx = wx - wxBase;
    const cy = wy - wyBase;

    const waterSpan = (br.rivW8 * zScale) / Math.max(0.56, br.sinCross || 0.82);
    const roadHw = Math.max(1.8, (br.roadHalfW8 || 3.8) * zScale);
    const hl = Math.max(waterSpan * 0.56 + roadHw * 0.50, 5.4 * zScale);
    const hw = Math.max(1.70, roadHw * 0.80);
    const maxR = hl * 1.45 + 12;
    if (cx < -maxR || cx > TILE_PX + maxR || cy < -maxR || cy > TILE_PX + maxR) continue;

    const ang = br.angleRad || 0;
    const isStone = br.style === "stone";
    const isSwamp = br.style === "swamp";
    const isToussaint = br.env === "toussaint";

    // 1. Мягкая падающая ЮВ-тень моста на воде
    const shDx = Math.max(1.2, 1.8 * zScale);
    const shDy = Math.max(1.5, 2.3 * zScale);
    ctx.save();
    ctx.translate(cx + shDx, cy + shDy);
    ctx.rotate(ang);
    ctx.globalAlpha = 0.36 * fadeZ;
    ctx.fillStyle = "rgba(8, 16, 24, 1)";
    ctx.beginPath();
    ctx.roundRect(-hl * 0.90, -hw * 0.92, hl * 1.80, hw * 1.98, Math.max(1.2, hw * 0.36));
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.globalAlpha = fadeZ;

    // 2. Плавные земляные/щебёночные въездные пандусы, растворяющиеся в самой дороге
    const rampCol = isSwamp ? "rgba(76, 67, 51, 0.78)" : (isToussaint ? "rgba(148, 137, 110, 0.78)" : "rgba(122, 115, 98, 0.78)");
    for (const side of [-1, 1]) {
      const r0 = side * (hl * 0.76);
      const r1 = side * (hl + Math.max(2.8, roadHw * 1.25));
      const grad = ctx.createLinearGradient(r0, 0, r1, 0);
      grad.addColorStop(0.0, rampCol);
      grad.addColorStop(1.0, "rgba(0,0,0,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(r0, -hw * 1.06);
      ctx.lineTo(r1, -hw * 0.88);
      ctx.lineTo(r1,  hw * 0.88);
      ctx.lineTo(r0,  hw * 1.06);
      ctx.closePath();
      ctx.fill();
    }

    // 3. Опоры и ледорезы в воде
    const pierCount = waterSpan > 22 * zScale ? 3 : (waterSpan > 11 * zScale ? 2 : 1);
    const pierFracs = pierCount === 3 ? [-0.42, 0, 0.42] : (pierCount === 2 ? [-0.26, 0.26] : [0]);
    if (isStone) {
      const pW = Math.max(1.3, hw * 0.36);
      const pOut = Math.max(1.3, hw * 0.44);
      for (let pi = 0; pi < pierFracs.length; pi++) {
        const px = hl * pierFracs[pi];
        for (const sgn of [-1, 1]) {
          ctx.fillStyle = sgn < 0 ? (isToussaint ? "#968c77" : "#77756a") : (isToussaint ? "#6a6456" : "#52524a");
          ctx.strokeStyle = "rgba(24, 28, 30, 0.36)";
          ctx.lineWidth = Math.max(0.55, 0.62 * zScale);
          ctx.beginPath();
          ctx.moveTo(px - pW, sgn * hw);
          ctx.lineTo(px, sgn * (hw + pOut));
          ctx.lineTo(px + pW, sgn * hw);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    } else {
      ctx.strokeStyle = "rgba(28, 28, 24, 0.56)";
      ctx.lineWidth = Math.max(1.0, hw * 0.28);
      for (let pi = 0; pi < pierFracs.length; pi++) {
        const px = hl * pierFracs[pi];
        ctx.beginPath();
        ctx.moveTo(px, -hw * 1.20);
        ctx.lineTo(px,  hw * 1.24);
        ctx.stroke();
      }
    }

    // 4. Аккуратные расширяющиеся береговые устои (без жёсткой чёрной рамки!)
    const abutW = Math.max(1.8, hw * 0.52);
    const abutH = hw * 1.12;
    ctx.fillStyle = isStone ? (isToussaint ? "#867e6b" : "#6b6a60") : (isSwamp ? "#4a4234" : "#605a4d");
    for (const side of [-1, 1]) {
      const axIn = side * (hl - abutW);
      const axOut = side * (hl + abutW * 0.22);
      ctx.beginPath();
      ctx.moveTo(axIn, -hw * 1.02);
      ctx.lineTo(axOut, -abutH);
      ctx.lineTo(axOut,  abutH);
      ctx.lineTo(axIn,  hw * 1.02);
      ctx.closePath();
      ctx.fill();
    }

    // 5. Основное полотно моста в тон грунту дороги (с 3/4 СЗ-светом и живыми колеями!)
    const deckBase = isStone
      ? (isToussaint ? "#a0957d" : "#878273")
      : (isSwamp ? "#544938" : "#706552");
    const deckLit = isStone
      ? (isToussaint ? "rgba(188, 178, 152, 0.36)" : "rgba(164, 158, 142, 0.34)")
      : (isSwamp ? "rgba(118, 108, 84, 0.26)" : "rgba(148, 139, 118, 0.34)");
    ctx.fillStyle = deckBase;
    ctx.fillRect(-hl, -hw, hl * 2, hw * 2);
    ctx.fillStyle = deckLit;
    ctx.fillRect(-hl, -hw, hl * 2, hw * 0.90);

    if (z >= 8 && !isSwamp) {
      ctx.strokeStyle = "rgba(42, 37, 30, 0.24)";
      ctx.lineWidth = Math.max(0.65, hw * 0.20);
      for (const ry of [-hw * 0.36, hw * 0.36]) {
        ctx.beginPath();
        ctx.moveTo(-hl * 0.98, ry);
        ctx.lineTo( hl * 0.98, ry);
        ctx.stroke();
      }
    }

    const plankStep = isStone ? Math.max(2.5, hw * 0.86) : Math.max(1.85, hw * 0.56);
    ctx.strokeStyle = isStone ? "rgba(38, 38, 34, 0.24)" : "rgba(30, 25, 19, 0.38)";
    ctx.lineWidth = Math.max(0.55, 0.62 * zScale);
    ctx.beginPath();
    for (let xk = -hl + plankStep; xk < hl - plankStep * 0.4; xk += plankStep) {
      ctx.moveTo(xk, -hw * 0.94);
      ctx.lineTo(xk,  hw * 0.94);
    }
    ctx.stroke();

    // 6. Деликатные парапеты / перила (живописная тень и светлый каменный/деревянный край, 0 «мультяшной» обводки!)
    const railW = Math.max(0.85, hw * (isStone ? 0.26 : 0.20));
    ctx.strokeStyle = isStone ? "rgba(32, 34, 34, 0.42)" : "rgba(30, 27, 22, 0.46)";
    ctx.lineWidth = railW + Math.max(0.5, 0.55 * zScale);
    for (const ry of [-hw, hw]) {
      ctx.beginPath();
      ctx.moveTo(-hl * 0.99, ry);
      ctx.lineTo( hl * 0.99, ry);
      ctx.stroke();
    }

    ctx.strokeStyle = isStone
      ? (isToussaint ? "#b8ad94" : "#a39d8d")
      : (isSwamp ? "#6f6852" : "#968d7a");
    ctx.lineWidth = Math.max(0.6, railW * 0.58);
    for (const ry of [-hw - railW * 0.10, hw - railW * 0.10]) {
      ctx.beginPath();
      ctx.moveTo(-hl * 0.97, ry);
      ctx.lineTo( hl * 0.97, ry);
      ctx.stroke();
    }

    if (isStone && z >= 7) {
      const postR = Math.max(0.85, railW * 0.68);
      const postXs = pierCount >= 2 ? [-hl * 0.94, 0, hl * 0.94] : [-hl * 0.94, hl * 0.94];
      for (let pi = 0; pi < postXs.length; pi++) {
        for (const ry of [-hw, hw]) {
          ctx.fillStyle = "rgba(34, 36, 35, 0.44)";
          ctx.beginPath();
          ctx.arc(postXs[pi], ry, postR + 0.25, 0, TAU);
          ctx.fill();
          ctx.fillStyle = isToussaint ? "#bfb49b" : "#a8a292";
          ctx.beginPath();
          ctx.arc(postXs[pi] - 0.16, ry - 0.16, postR * 0.66, 0, TAU);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

/* ===================== ОСНОВНОЙ КОНВЕЙЕР ПОКРАСКИ ТАЙЛА В ВОРКЕРЕ ===================== */

function collectHits(z, tx, ty) {
  const n = 2 ** z;
  const pad = 0.30;
  const toLng = x => (x / n) * 360 - 180;
  const toLat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const west = toLng(tx - pad), east = toLng(tx + 1 + pad);
  const south = toLat(ty + 1 + pad), north = toLat(ty - pad);

  const hitRivers = [];
  for (let i = 0; i < stateRivers.length; i++) {
    const rv = stateRivers[i];
    if (z + 0.8 < (rv.minZoom || 4)) continue;
    const bb = rv.bbox;
    if (!bb || bb[2] < west || bb[0] > east || bb[3] < south || bb[1] > north) continue;
    hitRivers.push(rv);
  }
  const hitRoads = [];
  const hitBridges = [];
  if (stateShowRoads) {
    for (let i = 0; i < stateRoads.length; i++) {
      const rd = stateRoads[i];
      const bb = rd.bbox;
      if (!bb || bb[2] < west || bb[0] > east || bb[3] < south || bb[1] > north) continue;
      hitRoads.push(rd);
    }
    if (z >= 6) {
      for (let i = 0; i < stateBridges.length; i++) {
        const br = stateBridges[i];
        if (br.lng < west || br.lng > east || br.lat < south || br.lat > north) continue;
        hitBridges.push(br);
      }
    }
  }
  const hitPlaces = [];
  if (stateShowPlaces) {
    for (let i = 0; i < statePlaces.length; i++) {
      const p = statePlaces[i];
      if (p.lng < west || p.lng > east || p.lat < south || p.lat > north) continue;
      hitPlaces.push(p);
    }
  }
  return { hitRivers, hitRoads, hitPlaces, hitBridges, tileBounds: [west, south, east, north] };
}

function paintTileJob(msg) {
  const { z, tx, ty, isOverZoom9, groundBmp, hitEdits } = msg;

  // 1. Базовая земля (или 256×256 квадрант z=8 для нативного высокого разрешения z=9!)
  workCtx.globalCompositeOperation = "source-over";
  workCtx.globalAlpha = 1;
  workCtx.imageSmoothingEnabled = true;
  workCtx.imageSmoothingQuality = "high";
  if (isOverZoom9) {
    const sx = (tx & 1) * (TILE_PX >> 1);
    const sy = (ty & 1) * (TILE_PX >> 1);
    workCtx.drawImage(groundBmp, sx, sy, TILE_PX >> 1, TILE_PX >> 1, 0, 0, TILE_PX, TILE_PX);
    sharpenCtx(workCtx, TILE_PX, DETAIL_SHARPEN);
  } else {
    workCtx.drawImage(groundBmp, 0, 0, TILE_PX, TILE_PX);
  }
  groundBmp.close();

  // 2. Подъём подлеска в вырубках ведущего
  if (hitEdits && hitEdits.length) {
    applyForestClearingLift(z, tx, ty, hitEdits);
  }

  // 3. Реки, дороги, городские прогалины и мосты
  const { hitRivers, hitRoads, hitPlaces, hitBridges, tileBounds } = collectHits(z, tx, ty);
  const hasWater = hitRivers.length > 0;
  const hasRoadOrApron = hitRoads.length > 0 || hitPlaces.length > 0;
  const worldPx = TILE_PX * (2 ** z);
  const wxBase = tx * TILE_PX;
  const wyBase = ty * TILE_PX;
  const zScale = ZOOM_SCALE[z] ?? (z > 8 ? 1.82 : 1.0);
  let finalGroundData = null;

  if (hasWater || hasRoadOrApron || hitBridges.length) {
    const scaleTo8 = 2 ** (8 - z);

    if (hasWater || hasRoadOrApron) {
      const { allInland, anyWaterTint } = fillContinuousTerrainGrid(worldPx, wxBase, wyBase, hasWater);

      const { waterData, waterColData } = hasWater
        ? renderWaterMasksHalf(hitRivers, z, worldPx, wxBase, wyBase, zScale, tileBounds)
        : { waterData: null, waterColData: null };

      const { roadData, envData, detailData } = hasRoadOrApron
        ? renderRoadAndApronMasksHalf(hitRoads, hitPlaces, z, worldPx, wxBase, wyBase, zScale)
        : { roadData: null, envData: null, detailData: null };

      const w32 = waterData ? new Uint32Array(waterData.buffer) : null;
      const r32 = roadData ? new Uint32Array(roadData.buffer) : null;
      const d32 = detailData ? new Uint32Array(detailData.buffer) : null;

      const gImg = workCtx.getImageData(0, 0, TILE_PX, TILE_PX);
      const gD = gImg.data;
      if (wasmReady && wasmEx) {
        const v = compositeGroundTileWasm(gD, w32, r32, d32, waterColData, envData, z, wxBase, wyBase, scaleTo8, allInland, anyWaterTint);
        if (v.groundImg) {
          workCtx.putImageData(v.groundImg, 0, 0);
          finalGroundData = v.groundClamped;
        } else {
          gD.set(v.groundClamped);
          workCtx.putImageData(gImg, 0, 0);
          finalGroundData = gD;
        }
      } else {
      const nMask = NOISE_SZ - 1;
      const ovW = Math.max(0, Math.min(1, (6.8 - z) / 1.4));
      const doRuts = z >= 7;
      const gradStep = z >= 9 ? 2 : 1; // В 1/2-буфере: 1px = 2px, 2px = 4px в 512px пространстве!
      const fSmStep = scaleTo8 * (NOISE_SZ / 15.0);
      const fMedStep = scaleTo8 * (NOISE_SZ / 54.0);
      const grnStep = scaleTo8 * (NOISE_SZ / 22.0);
      const grnHiStep = NOISE_SZ / 16.0;
      const wx8Base = (wxBase + 0.5) * scaleTo8;
      const wxSmBase = wx8Base * (NOISE_SZ / 15.0);
      const wxMedBase = wx8Base * (NOISE_SZ / 54.0);
      const wxGrnBase = wx8Base * (NOISE_SZ / 22.0);

      for (let py = 0; py < TILE_PX; py++) {
        // Координаты билинейной выборки в 1/2-буфере M_W (280×280)
        const mfY = (py + 0.5) * 0.5 + M_PAD - 0.5;
        const my0 = mfY | 0;
        const mfy = mfY - my0;
        const mRow0 = my0 * M_W;
        const mRow1 = (my0 + 1) * M_W;
        const mRowUp = (my0 - gradStep) * M_W;
        const mRowDn = (my0 + gradStep) * M_W;
        const eRow = (my0 >> 1) * ENV_W;
        const dRow = (py + PAD) * FULL_W;
        const gRow = py * TILE_PX;

        const gy0 = py >> 5;
        const fy = (py & 31) * 0.03125;
        const tRow0 = gy0 * TERR_N;
        const tRow1 = (gy0 + 1) * TERR_N;

        const wy8 = (wyBase + py + 0.5) * scaleTo8;
        const fSmY = (Math.floor(wy8 * (NOISE_SZ / 15.0)) & nMask) * NOISE_SZ;
        const fMedY = (Math.floor(wy8 * (NOISE_SZ / 54.0)) & nMask) * NOISE_SZ;
        const grnY = (Math.floor(wy8 * (NOISE_SZ / 22.0)) & nMask) * NOISE_SZ;
        const grnHiY = (Math.floor((wyBase + py) * grnHiStep) & nMask) * NOISE_SZ;

        for (let px = 0; px < TILE_PX; px++) {
          const mfX = (px + 0.5) * 0.5 + M_PAD - 0.5;
          const mx0 = mfX | 0;
          const p00 = mRow0 + mx0, p10 = p00 + 1, p01 = mRow1 + mx0, p11 = p01 + 1;

          // Сверхбыстрый 32-битный пропуск пустых пикселей по 2×2 окрестности 1/2-буфера!
          const wAny = w32 ? ((w32[p00] | w32[p10] | w32[p01] | w32[p11]) & 0x00FFFFFF) : 0;
          const rAny = r32 ? ((r32[p00] | r32[p10] | r32[p01] | r32[p11]) & 0x00FFFFFF) : 0;
          const dPack = d32 ? d32[dRow + px + PAD] : 0;
          if ((wAny | rAny | dPack) === 0) continue;

          let landVal = 1.0;
          let dryLandKeep = 1.0;
          let estuaryKeep = 1.0;
          let gx0 = 0, fx = 0, tw00 = 0, tw10 = 0, tw01 = 0, tw11 = 0, i00 = 0;
          if (!allInland || (anyWaterTint && wAny !== 0)) {
            gx0 = px >> 5;
            fx = (px & 31) * 0.03125;
            tw00 = (1 - fx) * (1 - fy); tw10 = fx * (1 - fy); tw01 = (1 - fx) * fy; tw11 = fx * fy;
            i00 = tRow0 + gx0;
            if (!allInland) {
              landVal = terrLandGrid[i00] * tw00 + terrLandGrid[i00 + 1] * tw10 + terrLandGrid[tRow1 + gx0] * tw01 + terrLandGrid[tRow1 + gx0 + 1] * tw11;
              if (landVal <= 0.22 || (wAny === 0 && landVal <= 0.35)) continue;
              if (landVal < 0.54) dryLandKeep = smooth01(0.42, 0.54, landVal);
              if (landVal < 0.44) estuaryKeep = smooth01(0.22, 0.44, landVal);
            }
          }

          const mfx = mfX - mx0;
          const b00 = (1 - mfx) * (1 - mfy), b10 = mfx * (1 - mfy), b01 = (1 - mfx) * mfy, b11 = mfx * mfy;

          // Билинейно сэмплируем 1/2-маску воды
          let wR = 0, wG = 0, wB = 0;
          if (wAny) {
            const v00 = w32[p00], v10 = w32[p10], v01 = w32[p01], v11 = w32[p11];
            wR = (v00 & 255) * b00 + (v10 & 255) * b10 + (v01 & 255) * b01 + (v11 & 255) * b11;
            wG = ((v00 >>> 8) & 255) * b00 + ((v10 >>> 8) & 255) * b10 + ((v01 >>> 8) & 255) * b01 + ((v11 >>> 8) & 255) * b11;
            wB = ((v00 >>> 16) & 255) * b00 + ((v10 >>> 16) & 255) * b10 + ((v01 >>> 16) & 255) * b01 + ((v11 >>> 16) & 255) * b11;
          }

          // Билинейно сэмплируем 1/2-маску дорог и прогалин
          let rR = 0, rG = 0, rB = 0;
          if (rAny) {
            const v00 = r32[p00], v10 = r32[p10], v01 = r32[p01], v11 = r32[p11];
            rR = (v00 & 255) * b00 + (v10 & 255) * b10 + (v01 & 255) * b01 + (v11 & 255) * b11;
            rG = ((v00 >>> 8) & 255) * b00 + ((v10 >>> 8) & 255) * b10 + ((v01 >>> 8) & 255) * b01 + ((v11 >>> 8) & 255) * b11;
            rB = ((v00 >>> 16) & 255) * b00 + ((v10 >>> 16) & 255) * b10 + ((v01 >>> 16) & 255) * b01 + ((v11 >>> 16) & 255) * b11;
          }
          const detA = dPack >>> 24;

          const gi = (gRow + px) << 2;
          let r = gD[gi], g = gD[gi + 1], b = gD[gi + 2];
          const gLum = (0.299 * r + 0.587 * g + 0.114 * b) * (1 / 255);

          const wx8 = wx8Base + px * scaleTo8;
          const fSm = fbmTable[fSmY + (((wxSmBase + px * fSmStep) | 0) & nMask)];
          const fMed = fbmTable[fMedY + (((wxMedBase + px * fMedStep) | 0) & nMask)];
          const grain = grainTable[grnY + (((wxGrnBase + px * grnStep) | 0) & nMask)];
          const grainHi = grainTable[grnHiY + ((((wxBase + px) * grnHiStep) | 0) & nMask)];

          let waterAlpha = 0;
          if (wR > 2) {
            const ra = wR * (1 / 255);
            const edgeBand = (ra > 0.04 && ra < 0.96) ? 1.0 : 0.0;
            waterAlpha = (ra + (fSm - 0.5) * 0.30 * edgeBand) * estuaryKeep;
            if (waterAlpha < 0) waterAlpha = 0; else if (waterAlpha > 1) waterAlpha = 1;
          }
          const onLand = (waterAlpha < 0.72 ? (1.0 - waterAlpha * 1.45 > 0 ? 1.0 - waterAlpha * 1.45 : 0) : 0) * dryLandKeep;
          let roadTouch = 0;

          // 1. Органическая городская прогалина
          if (rB > 4 && onLand > 0.02) {
            let ap = (rB * (1 / 255)) * (0.80 + 0.38 * fSm) * onLand;
            if (ap > 1) ap = 1;
            const apW = ap * 0.34;
            const apTone = 0.76 + gLum * 0.56;
            const apR = (98 + (fSm - 0.5) * 12) * apTone;
            const apG = (100 + (fSm - 0.5) * 12) * apTone;
            const apB = (88 + (fSm - 0.5) * 10) * apTone;
            r = r * (1 - apW) + apR * apW;
            g = g * (1 - apW) + apG * apW;
            b = b * (1 - apW) + apB * apW;
          }

          // 2. Биом-адаптивные дороги с парными колеями и гравием
          if ((rR > 3 || rG > 3) && onLand > 0.02) {
            const roadVal = rR >= rG ? rR : rG;
            const isSec = rG > rR && rR < 74;
            const eIdx = (eRow + (mx0 >> 1)) << 2;
            const envRaw = ((envData[eIdx] * (1 / 24) + 0.5) | 0);
            const envCode = envRaw < 1 ? 1 : (envRaw > 8 ? 8 : envRaw);
            const isPass = envData[eIdx + 1] > 100;

            let passKeep = 1.0;
            if (isPass && (envCode === 8 || envCode <= 3)) {
              const driftSin = SIN_LUT[(((wx8 * 0.16 + wy8 * 0.14 + fMed * 5.2) * RAD_TO_LUT) | 0) & 255] * 2.0 - 1.0;
              passKeep = (driftSin + 0.38) * 1.45;
              if (passKeep < 0) passKeep = 0; else if (passKeep > 1) passKeep = 1;
            }

            if (passKeep > 0.03) {
              const u = (255 - roadVal) * (1 / 128);
              const edgeJit = (fSm - 0.5) * 0.34 + grainHi * 0.09;

              let coreRaw = (1.06 + edgeJit - u) * (1 / 0.56);
              if (coreRaw < 0) coreRaw = 0; else if (coreRaw > 1) coreRaw = 1;
              let core = coreRaw * coreRaw * (3 - 2 * coreRaw);
              if (isSec) core *= 0.84;
              core *= passKeep;

              let vergeRaw = (1.96 + edgeJit * 0.60 - u) * (1 / 1.05);
              if (vergeRaw < 0) vergeRaw = 0; else if (vergeRaw > 1) vergeRaw = 1;
              let verge = (vergeRaw * vergeRaw) * (1 - core * 0.72);
              if (isSec) verge *= 0.76;
              verge *= passKeep;

              const cLand = core * onLand;
              const vLand = verge * onLand;
              const sp = ROAD_SOIL[envCode];

              if (vLand > 0.01) {
                const vf = vLand * sp[3];
                r *= (1 - vf * 0.42);
                g *= (1 - vf * 0.40);
                b *= (1 - vf * 0.36);
              }

              if (cLand > 0.01) {
                roadTouch = cLand;
                const rdShade = 0.68 + gLum * 0.68 + (fSm - 0.5) * 0.24 + ovW * 0.08;
                let tr = (sp[0] + (fMed - 0.5) * 15) * rdShade;
                let tg = (sp[1] + (fMed - 0.5) * 14) * rdShade;
                let tb = (sp[2] + (fMed - 0.5) * 11) * rdShade;

                if (doRuts && sp[5] > 0.2) {
                  const rutK = cLand * sp[5] * (isSec ? 0.68 : 1.0);
                  const uIdx = u >= 2.0 ? 255 : (u <= 0 ? 0 : ((u * 127.5) | 0));
                  const rut = RUT_LUT[uIdx] * rutK;
                  const crown = CROWN_LUT[uIdx] * rutK;
                  tr += crown * 7 - rut * 28;
                  tg += crown * 9 - rut * 26;
                  tb += crown * 5 - rut * 21;
                }

                const gravel = (grainHi * 0.65 + grain * 0.35) * (9.5 * cLand);
                tr += gravel; tg += gravel * 0.96; tb += gravel * 0.84;

                const blendK = sp[4] * POW106_LUT[(cLand * 255) | 0];
                r = r * (1 - blendK) + tr * blendK;
                g = g * (1 - blendK) + tg * blendK;
                b = b * (1 - blendK) + tb * blendK;
              }
            }
          }

          // 2c. Брёвна болотных гатей и горные ступени (512×512!)
          if (detA > 4 && onLand > 0.05) {
            const da = (detA * (1 / 255)) * onLand;
            const dShade = 0.76 + gLum * 0.52;
            const dr = (dPack & 255) * dShade;
            const dg = ((dPack >>> 8) & 255) * dShade;
            const db = ((dPack >>> 16) & 255) * dShade;
            r = r * (1 - da) + dr * da;
            g = g * (1 - da) + dg * da;
            b = b * (1 - da) + db * da;
          }

          // 3. Реки «Руси» (бесшовный переход эстуария в прибрежную воду)
          if (wG > 2 || waterAlpha > 0.01) {
            if (wG > 2 && waterAlpha < 0.98 && dryLandKeep > 0.01) {
              const fp = (wG * (1 / 255)) * (1 - waterAlpha) * dryLandKeep;
              r *= (1 - fp * 0.24);
              g *= (1 - fp * 0.16);
              b *= (1 - fp * 0.13);
            }

            if (waterAlpha > 0.01) {
              const depth = wB * (1 / 255);
              const mouthCalm = landVal < 0.58 ? smooth01(0.38, 0.58, landVal) : 1.0;
              let swampW = 0, toussW = 0;
              if (anyWaterTint) {
                const i01 = tRow1 + gx0;
                swampW = terrSwampGrid[i00] * tw00 + terrSwampGrid[i00 + 1] * tw10 + terrSwampGrid[i01] * tw01 + terrSwampGrid[i01 + 1] * tw11;
                toussW = terrToussaintGrid[i00] * tw00 + terrToussaintGrid[i00 + 1] * tw10 + terrToussaintGrid[i01] * tw01 + terrToussaintGrid[i01 + 1] * tw11;
              }

              const rip1 = SIN_LUT[(((wy8 * 4.8 + fSm * 6.2 + wx8 * 0.45) * RAD_TO_LUT) | 0) & 255];
              const rip2 = SIN_LUT[(((wy8 * 10.4 - fMed * 7.5) * RAD_TO_LUT) | 0) & 255];
              const ripple = (rip1 * 0.62 + rip2 * 0.38) * (0.40 + 0.60 * fMed);
              let skyRaw = (fMed - 0.32) * 1.32;
              if (skyRaw < 0) skyRaw = 0; else if (skyRaw > 1) skyRaw = 1;
              const sky = skyRaw * (0.28 + 0.72 * depth);

              let br = 38 + toussW * 3 - swampW * 7;
              let bg = 66 + toussW * 6 - swampW * 10;
              let bb = 80 + toussW * 10 - swampW * 20;
              let dr = 17 + toussW * 1 - swampW * 3;
              let dg = 38 + toussW * 4 - swampW * 7;
              let db = 54 + toussW * 7 - swampW * 16;

              if (waterColData) {
                const cIdx = (eRow + (mx0 >> 1)) << 2;
                const cr = waterColData[cIdx], cg = waterColData[cIdx + 1], cb = waterColData[cIdx + 2];
                if ((cr | cg | cb) > 0) {
                  br = cr * 0.72 + br * 0.28; bg = cg * 0.72 + bg * 0.28; bb = cb * 0.72 + bb * 0.28;
                  dr = cr * 0.45 + 6;         dg = cg * 0.45 + 8;         db = cb * 0.45 + 10;
                }
              }

              let wr = br * (1 - depth) + dr * depth + ripple * 4.5 + sky * 7.2 + ovW * 4.5;
              let wg = bg * (1 - depth) + dg * depth + ripple * 6.2 + sky * 9.8 + ovW * 7.5;
              let wb = bb * (1 - depth) + db * depth + ripple * 7.2 + sky * 12.2 + ovW * 10.0;

              const wgx = ((w32[p00 + gradStep] & 255) - (w32[p00 - gradStep] & 255)) * (1 / 255);
              const wgy = ((w32[mRowDn + mx0] & 255) - (w32[mRowUp + mx0] & 255)) * (1 / 255);
              const gSum = wgx + wgy;
              if (gSum > 0) {
                let nwSh = gSum * 1.45;
                if (nwSh > 1) nwSh = 1;
                nwSh *= waterAlpha * mouthCalm;
                wr *= (1 - nwSh * 0.36);
                wg *= (1 - nwSh * 0.33);
                wb *= (1 - nwSh * 0.28);
              } else if (waterAlpha > 0.46) {
                let seGl = (-gSum) * 1.15;
                if (seGl > 1) seGl = 1;
                seGl *= (waterAlpha - 0.46) * 1.85 * mouthCalm;
                wr += seGl * 5.5;
                wg += seGl * 7.5;
                wb += seGl * 9.5;
              }

              r = r * (1 - waterAlpha) + wr * waterAlpha;
              g = g * (1 - waterAlpha) + wg * waterAlpha;
              b = b * (1 - waterAlpha) + wb * waterAlpha;
            }
          }

          // 4. Единое зерно темперы
          const tex = grain * (roadTouch > 0.1 ? 3.2 : 4.2);
          const rr = r + tex, gg = g + tex * 1.02, bb = b + tex * 1.04;
          gD[gi]     = rr < 0 ? 0 : (rr > 255 ? 255 : (rr + 0.5) | 0);
          gD[gi + 1] = gg < 0 ? 0 : (gg > 255 ? 255 : (gg + 0.5) | 0);
          gD[gi + 2] = bb < 0 ? 0 : (bb > 255 ? 255 : (bb + 0.5) | 0);
        }
      }
      workCtx.putImageData(gImg, 0, 0);
      finalGroundData = gD;
      }
    }

    // Фактура дорог: булыжник у городов, колеи на просёлках (road-life.mjs) — до мостов, чтобы мосты лежали сверху
    if (hitRoads.length && z >= 8) {
      drawRoadLife(workCtx, {
        roads: hitRoads, places: hitPlaces, z, worldPx, wxBase, wyBase, zScale,
        groundData: finalGroundData
      });
    }

    if (hitBridges.length) {
      drawPaintedBridgesOnTile(workCtx, hitBridges, z, worldPx, wxBase, wyBase, zScale);
    }
  }

  // 4. Живые реки: пороги, водопады, тростник (river-life.mjs) — переиспользуем hitRivers/tileBounds без повторного collectHits!
  if (z >= 6) {
    drawRiverLife(workCtx, {
      rivers: hitRivers, lakes: stateLakes, z,
      worldPx, wxBase, wyBase, zScale,
      probeMtn, probeLand, inSwamp: stateSwampPolys.length ? isPointInSwamp : null
    });

    // 4b. Микродетали на ближних зумах (z >= 8.5): живые изгороди, каменные ограды, деревянные причалы и лодки
    if (z >= 8.5 && stateShowPlaces && statePlaces.length) {
      drawMicroLife(workCtx, {
        places: statePlaces, lakes: stateLakes, z,
        worldPx, wxBase, wyBase, tileBounds,
        probeLand, probeMtn, inSwamp: stateSwampPolys.length ? isPointInSwamp : null
      });
    }
  }

  if (isOverZoom9) applyPaintDetail(workCtx, TILE_PX, tx, ty, DETAIL_STRENGTH);

  return workCv.transferToImageBitmap();
}

self.onmessage = async ev => {
  const msg = ev.data;
  if (!msg) return;
  const kind = msg.cmd || msg.type;
  if (kind === "syncStatic") {
    if (msg.canonLakes) stateLakes = msg.canonLakes;
    if (msg.canonSwampPolys) stateSwampPolys = msg.canonSwampPolys.map(prepPoly);
    if (msg.terrainProbe) stateProbe = msg.terrainProbe;
    clearMicroLifeCache();
    precomputeRiverWaterfalls(stateRivers, stateProbe ? probeMtn : null);
    return;
  }
  if (kind === "sync") {
    stateRivers = msg.rivers || [];
    stateRoads = msg.roads || [];
    statePlaces = msg.places || [];
    stateBridges = msg.bridges || [];
    stateShowRoads = msg.showRoads !== false;
    stateShowPlaces = msg.showPlaces !== false;
    if (msg.canonLakes) stateLakes = msg.canonLakes;
    if (msg.canonSwampPolys) stateSwampPolys = msg.canonSwampPolys.map(prepPoly);
    if (msg.terrainProbe) stateProbe = msg.terrainProbe;
    clearMicroLifeCache();
    precomputeRiverWaterfalls(stateRivers, stateProbe ? probeMtn : null);
    return;
  }
  if (kind === "setDetail") {
    const raw = msg.buffer;
    if (raw instanceof Uint8Array) setDetailBuffer(raw);
    else if (raw instanceof ArrayBuffer) setDetailBuffer(new Uint8Array(raw));
    else if (ArrayBuffer.isView(raw)) setDetailBuffer(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    return;
  }
  if (kind === "initWasm") {
    const wasmSrc = (msg.module instanceof WebAssembly.Module)
      ? msg.module
      : ((msg.wasmModule instanceof WebAssembly.Module) ? msg.wasmModule : (msg.wasmBytes || msg.buffer));
    const demSrc = msg.demBytes || msg.demBuffer || null;
    initRustWasm(wasmSrc, demSrc)
      .then(ok => self.postMessage({ cmd: "wasmReady", ok, demReady }))
      .catch(err => self.postMessage({ cmd: "wasmReady", ok: false, error: String(err?.message || err) }));
    return;
  }
  if (kind === "dem") {
    try {
      const bmp = renderDemTileJob(msg);
      if (bmp) self.postMessage({ jobId: msg.jobId, bmp }, [bmp]);
      else self.postMessage({ jobId: msg.jobId, empty: true });
    } catch (err) {
      self.postMessage({ jobId: msg.jobId, error: String(err?.message || err) });
    }
    return;
  }
  if (kind === "relief") {
    try {
      const res = renderReliefTileJob(msg);
      if (res?.bmp) {
        self.postMessage({ jobId: msg.jobId, bmp: res.bmp, ms: res.ms }, [res.bmp]);
      } else {
        self.postMessage({ jobId: msg.jobId, empty: true });
      }
    } catch (err) {
      self.postMessage({ jobId: msg.jobId, error: String(err?.message || err) });
    }
    return;
  }
  if (kind === "paint") {
    // Текстура детализации нужна до первой росписи z=9: иначе MapLibre закэширует тайл без неё
    if (msg.isOverZoom9 && !hasDetailTexture()) await loadDetailTexture();
    try {
      lastWasmCompositeMs = 0;
      const t0 = performance.now();
      const bmp = paintTileJob(msg);
      self.postMessage({ jobId: msg.jobId, bmp, ms: performance.now() - t0, wasmMs: lastWasmCompositeMs, usedWasm: wasmReady }, [bmp]);
    } catch (err) {
      try { msg.groundBmp?.close?.(); } catch {}
      self.postMessage({ jobId: msg.jobId, error: String(err?.message || err) });
    }
  }
};
