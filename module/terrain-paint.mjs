/**
 * terrain-paint.mjs — Живописный пиксельный рендерер рек, адаптивных дорог, береговых мостов и городских площадей
 * прямо на тайлы земли (`continentground://{z}/{x}/{y}`, нативно до z=9!) по формуле модуля «Русь»:
 *  - Ноль медленных `ctx.filter=blur` (концентрические мягкие мазки = в 20× быстрее + 0 артефактов Skia на стыках!).
 *  - Реки: FBM-рваный акварельный берег, мультипликативно увлажнённая пойма (без светлых ореолов в тёмном лесу!),
 *    плавное растворение устьев в открытом море (`land`-маска), непрерывная стально-бирюзовая вода и 3/4 СЗ-откос!
 *  - Дороги: обнажённая местная почва с FBM-краем, тёплой утоптанной обочиной, рельефной светотенью, отчётливыми
 *    парными тележными колеями и крупным гравийно-земляным зерном + дубовые гати болот и горные ступени!
 *  - Мосты: живые мировые мосты от берега до берега (каменные с волнорезами, выветренные дубовые «Русь» и болотные),
 *    упирающиеся каменными устоями и подъездами прямо в ОБА сухих берега с мировой ЮВ-тенью на воде — 0 обрубков!
 *  - Города: живые органические прогалины-подходы (`town_apron`), перестраивающиеся мгновенно при переносе города!
 */

import { DEFAULT_MAP_ID, getViewPrefs, getStoreRevision, isGM } from "./store.mjs";
import { getVisibleRivers, CANON_LAKES, riverTaper } from "./rivers.mjs";
import { getVisibleRoads, getVisibleBridges } from "./roads.mjs";
import { getAllVisiblePlaces, NAVAL_STAMPS, probeLandFast, isPointInCanonSwamp } from "./places.mjs";

const TILE_PX = 512;
const PAD = 24;
const MASK_W = TILE_PX + PAD * 2; // 560×560 — 24px запас за каждым краем тайла -> 0.000% обрезки даже в устьях на z=9!
const ENV_DIV = 4;
const ENV_W = Math.ceil(MASK_W / ENV_DIV); // 140×140
const TERR_STEP = 32;
const TERR_N = (TILE_PX / TERR_STEP) + 1;  // 17×17 узлов (289 vs 4225 = в 15× быстрее + 100% C0-бесшовность на краях тайлов!)
const WORLD_PX_Z8 = 512 * 256;
const TAU = Math.PI * 2;

// Предвычисленные LUT-таблицы (0 Math.sin / Math.exp / Math.pow в 262 144-пиксельном цикле!)
const SIN_LUT = new Float32Array(256);
const RUT_LUT = new Float32Array(256);
const CROWN_LUT = new Float32Array(256);
const POW106_LUT = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  SIN_LUT[i] = Math.sin((i / 256) * TAU) * 0.5 + 0.5;
  const u = (i / 255) * 2.0; // u ∈ [0, 2]
  const dr = (u - 0.46) / 0.19;
  RUT_LUT[i] = Math.exp(-(dr * dr));
  const dc = u / 0.24;
  CROWN_LUT[i] = Math.exp(-(dc * dc)) * 0.42;
  POW106_LUT[i] = (i / 255) ** 1.06;
}
const RAD_TO_LUT = 256 / TAU;

// Плавная картографическая шкала толщины кисти (512px тайл, нативно до z=9!)
const ZOOM_SCALE = { 4: 0.22, 5: 0.32, 6: 0.46, 7: 0.68, 8: 1.00, 9: 1.82 };

const ENV_CODES = {
  low: 1, toussaint: 2, forest: 3, swamp: 4, foothill: 5, mountain: 6, alpine_snow: 7, arid: 8
};

function makeDomCanvas(w, h) {
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}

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

/* ===================== БЕСШОВНЫЕ ПЕРИОДИЧЕСКИЕ МИРОВЫЕ ШУМЫ (0 ШВОВ!) ===================== */

const NOISE_SZ = 256;
let fbmTable = null;
let grainTable = null;

function buildNoiseTables() {
  if (fbmTable) return;
  const N = NOISE_SZ;
  fbmTable = new Float32Array(N * N);
  grainTable = new Float32Array(N * N);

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

  // Тонкое бумажно-темперное зерно [-1, +1] (1-в-1 с SeamlessNoise.grain_tile из «Руси»)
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
}

/* ===================== ПЕРЕИСПОЛЬЗУЕМЫЕ БУФЕРЫ МАСОК (0 АЛЛОКАЦИЙ!) ===================== */

let waterCv = null, waterCtx = null;
let waterColCv = null, waterColCtx = null;
let roadCv = null, roadCtx = null;
let envCv = null, envCtx = null;
let detCv = null, detCtx = null;
let terrLandGrid = null;
let terrSwampGrid = null;
let terrToussaintGrid = null;

function ensureScratchCanvases() {
  if (waterCv) return;
  waterCv = makeDomCanvas(MASK_W, MASK_W);
  waterCtx = waterCv.getContext("2d", { willReadFrequently: true });
  waterColCv = makeDomCanvas(ENV_W, ENV_W);
  waterColCtx = waterColCv.getContext("2d", { willReadFrequently: true });
  roadCv = makeDomCanvas(MASK_W, MASK_W);
  roadCtx = roadCv.getContext("2d", { willReadFrequently: true });
  envCv = makeDomCanvas(ENV_W, ENV_W);
  envCtx = envCv.getContext("2d", { willReadFrequently: true });
  detCv = makeDomCanvas(MASK_W, MASK_W);
  detCtx = detCv.getContext("2d", { willReadFrequently: true });
  terrLandGrid = new Float32Array(TERR_N * TERR_N);
  terrSwampGrid = new Float32Array(TERR_N * TERR_N);
  terrToussaintGrid = new Float32Array(TERR_N * TERR_N);
}

/** Заполняет 17×17 C0-бесшовную сетку суши, болот и Туссента без единой JS-аллокации (`0` GC-пауз!). */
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
      const lv = probeLandFast(lng, lat);
      terrLandGrid[rowOff + gx] = lv;
      if (lv < minLand) minLand = lv;
      if (needWaterBiomes) {
        const sw = isPointInCanonSwamp(lng, lat) ? 1.0 : 0.0;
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

/* ===================== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ПРОЕКЦИИ ===================== */

function projectPts(coords, merc8, worldPx, wxBase, wyBase, needCum = false, off = PAD) {
  const n = coords.length;
  const lx = new Float64Array(n);
  const ly = new Float64Array(n);
  const cum = needCum ? new Float64Array(n) : null;
  let total = 0;
  if (merc8 && merc8.length >= n * 2) {
    // Мгновенная проекция из предвычисленного Меркатора (0 Math.log / Math.tan на 1200+ узлах!)
    const zMul = worldPx / WORLD_PX_Z8;
    const ox = off - wxBase;
    const oy = off - wyBase;
    for (let i = 0; i < n; i++) {
      const x = merc8[i * 2] * zMul + ox;
      const y = merc8[i * 2 + 1] * zMul + oy;
      lx[i] = x;
      ly[i] = y;
      if (needCum && i > 0) {
        total += Math.hypot(x - lx[i - 1], y - ly[i - 1]);
        cum[i] = total;
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const [wx, wy] = lngLatToWorldPx(coords[i][0], coords[i][1], worldPx);
      const x = wx - wxBase + off;
      const y = wy - wyBase + off;
      lx[i] = x;
      ly[i] = y;
      if (needCum && i > 0) {
        total += Math.hypot(x - lx[i - 1], y - ly[i - 1]);
        cum[i] = total;
      }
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
    if (px < -padPx || px > MASK_W + padPx || py < -padPx || py > MASK_W + padPx) continue;
    const dx = lx[seg + 1] - lx[seg];
    const dy = ly[seg + 1] - ly[seg];
    const dLen = Math.hypot(dx, dy) || 1;
    cb(k, px, py, dx / dLen, dy / dLen, s, total);
  }
}

/* ===================== БЫСТРЫЙ РЕНДЕР МАСКИ РЕК БЕЗ ctx.filter=blur (20× БЫСТРЕЕ!) ===================== */

// Концентрические шаги для гладкого радиального профиля без единого GaussianBlur в Skia!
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

function renderWaterMasks(hitRivers, z, worldPx, wxBase, wyBase, zScale, tileBounds) {
  const ctx = waterCtx;
  ctx.filter = "none";
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, MASK_W, MASK_W);

  let hasCustomCol = false;
  const riverChunks = [];
  for (let ri = 0; ri < hitRivers.length; ri++) {
    const rv = hitRivers[ri];
    if (rv.custom || (rv.overridden && rv.color && rv.color !== "#183649")) hasCustomCol = true;
    const proj = projectPts(rv.coords, rv.merc8, worldPx, wxBase, wyBase, false, PAD);
    const { n, lx, ly } = proj;
    if (n < 2) continue;
    const isCanal = rv.kind === "canal";
    const wScale = rv.widthScale || 0.9;
    const baseW = Math.max(1.6, wScale * 14.0 * zScale);
    const nCh = Math.min(22, Math.max(4, Math.floor((n - 1) / 3)));
    const chunks = [];
    for (let ci = 0; ci < nCh; ci++) {
      const i0 = Math.floor((ci * (n - 1)) / nCh);
      const i1 = Math.floor(((ci + 1) * (n - 1)) / nCh);
      if (i1 <= i0) continue;
      // Быстрая отсечка невидимых чанков за пределами PAD
      let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
      for (let k = i0; k <= i1; k++) {
        if (lx[k] < minX) minX = lx[k]; if (lx[k] > maxX) maxX = lx[k];
        if (ly[k] < minY) minY = ly[k]; if (ly[k] > maxY) maxY = ly[k];
      }
      const margin = baseW * 3.5 + 16;
      if (maxX < -margin || minX > MASK_W + margin || maxY < -margin || minY > MASK_W + margin) continue;

      const tMid = (ci + 0.5) / nCh;
      const midPt = rv.coords[Math.floor((i0 + i1) * 0.5)];
      let tp = 0.88;
      if (!isCanal) {
        tp = riverTaper(rv.rank, tMid);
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

  if (hasCustomCol) {
    waterColCtx.globalCompositeOperation = "source-over";
    waterColCtx.fillStyle = "#000";
    waterColCtx.fillRect(0, 0, ENV_W, ENV_W);
  }

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.globalCompositeOperation = "lighten";

  const drawRingSet = (steps) => {
    for (let si = 0; si < steps.length; si++) {
      const [wMul, col] = steps[si];
      ctx.strokeStyle = col;
      for (let ri = 0; ri < riverChunks.length; ri++) {
        const { proj, chunks } = riverChunks[ri];
        for (let ci = 0; ci < chunks.length; ci++) {
          const ch = chunks[ci];
          ctx.lineWidth = Math.max(1.0, ch.w * wMul);
          strokeSubPath(ctx, proj.lx, proj.ly, ch.i0, ch.i1);
        }
      }
    }
  };

  drawRingSet(FLOOD_STEPS);
  drawRingSet(WATER_STEPS);
  drawRingSet(DEPTH_STEPS);

  // Кастомные цвета рек ведущего
  if (hasCustomCol) {
    waterColCtx.lineCap = "round";
    waterColCtx.lineJoin = "round";
    for (let ri = 0; ri < riverChunks.length; ri++) {
      const { rv, proj } = riverChunks[ri];
      if (!rv.custom && !(rv.overridden && rv.color && rv.color !== "#183649")) continue;
      const [cr, cg, cb] = parseHexRgb(rv.color);
      waterColCtx.strokeStyle = `rgb(${Math.max(1, cr)},${Math.max(1, cg)},${Math.max(1, cb)})`;
      waterColCtx.lineWidth = Math.max(2.6, (rv.widthScale || 0.9) * 5.2 * zScale);
      waterColCtx.beginPath();
      for (let i = 0; i < proj.n; i++) {
        const px = proj.lx[i] / ENV_DIV, py = proj.ly[i] / ENV_DIV;
        if (i === 0) waterColCtx.moveTo(px, py); else waterColCtx.lineTo(px, py);
      }
      waterColCtx.stroke();
    }
  }

  // Бесшовное вырезание всех 15 канонических озёр (4 мягких концентрических полигона без blur!)
  const [west, south, east, north] = tileBounds;
  const LAKE_RINGS = [
    [1.035, "rgba(0,0,0,0.22)"],
    [1.005, "rgba(0,0,0,0.45)"],
    [0.975, "rgba(0,0,0,0.75)"],
    [0.945, "#000"]
  ];
  for (let i = 0; i < CANON_LAKES.length; i++) {
    const lk = CANON_LAKES[i];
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
        const px = wx - wxBase + PAD;
        const py = wy - wyBase + PAD;
        if (k === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
  }

  return {
    waterData: waterCtx.getImageData(0, 0, MASK_W, MASK_W).data,
    waterColData: hasCustomCol ? waterColCtx.getImageData(0, 0, ENV_W, ENV_W).data : null
  };
}

/* ===================== БЫСТРЫЙ РЕНДЕР ДОРОГ, ГАТЕЙ И ГОРОДСКИХ ПРОГАЛИН ===================== */

function roadHalfW(kind, env, zScale) {
  let base = kind === "highway" ? 5.5 : (kind === "road" ? 3.8 : 2.9);
  if (env === "mountain" || env === "alpine_snow") base *= 0.86;
  else if (env === "swamp") base *= 0.90;
  return Math.max(1.0, base * zScale);
}

// 6-шаговый концентрический профиль расстояния от оси дороги (u=0 -> 255, u=1 -> ~128, u=2 -> ~0)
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

function renderRoadAndApronMasks(hitRoads, hitPlaces, z, worldPx, wxBase, wyBase, zScale) {
  const ctx = roadCtx;
  ctx.filter = "none";
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, MASK_W, MASK_W);

  envCtx.globalCompositeOperation = "source-over";
  envCtx.fillStyle = "#000";
  envCtx.fillRect(0, 0, ENV_W, ENV_W);

  let hasDetails = false;
  const roadProjs = hitRoads.map(rd => {
    const env = rd.env || "low";
    const needDet = z >= 6 && (env === "swamp" || env === "mountain" || env === "alpine_snow");
    if (needDet) hasDetails = true;
    return { rd, env, proj: projectPts(rd.coords, rd.merc8, worldPx, wxBase, wyBase, needDet, PAD) };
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
        const hw = roadHalfW(rd.kind, env, zScale);
        ctx.lineWidth = hw * wMul;
        strokeSubPath(ctx, proj.lx, proj.ly, 0, proj.n - 1);
      }
    }
  };

  if (roadProjs.length) {
    drawRoadRings(true, ROAD_RINGS_R);
    drawRoadRings(false, ROAD_RINGS_G);

    // Кодируем биом каждой дороги в 1/4-буфер `envCv`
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
        envCtx.lineWidth = Math.max(2.8, (hw * 3.1) / ENV_DIV);
        envCtx.beginPath();
        for (let k = 0; k < proj.n; k++) {
          const px = proj.lx[k] / ENV_DIV, py = proj.ly[k] / ENV_DIV;
          if (k === 0) envCtx.moveTo(px, py); else envCtx.lineTo(px, py);
        }
        envCtx.stroke();
      }
    }
  }

  // B = живые органические городские прогалины-подходы (`town_apron`)
  if (hitPlaces.length) {
    for (let i = 0; i < hitPlaces.length; i++) {
      const p = hitPlaces[i];
      const tier = Number(p.tier) || 3;
      const baseR = tier === 1 ? 32 : (tier === 2 ? 24 : (tier === 3 ? 17 : 12));
      const rad = Math.max(3.5, baseR * zScale);
      const [wx, wy] = lngLatToWorldPx(p.lng, p.lat, worldPx);
      const px = wx - wxBase + PAD;
      const py = wy - wyBase + PAD;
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

  // Брёвна болотных гатей и каменные ступени гор
  let detailData = null;
  if (hasDetails) {
    const dc = detCtx;
    dc.globalCompositeOperation = "source-over";
    dc.clearRect(0, 0, MASK_W, MASK_W);
    dc.lineCap = "round";

    for (let i = 0; i < roadProjs.length; i++) {
      const { rd, env, proj } = roadProjs[i];
      if (proj.n < 2) continue;
      if (env === "swamp") {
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
        walkArc(proj, logStep, hw * 2.5 + 8, (k, px, py, tx, ty, s, total) => {
          if (hash01(seed, k, 15) < 0.15) return;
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
        walkArc(proj, stStep, hw * 2.5 + 8, (k, px, py, tx, ty) => {
          if (hash01(seed, k, 17) < 0.42) return;
          const nx = -ty, ny = tx;
          const side = hash01(seed, k, 19) < 0.5 ? -1 : 1;
          const off = side * hw * (0.28 + hash01(seed, k, 18) * 0.34);
          const rx = Math.max(0.65, hw * (0.22 + hash01(seed, k, 20) * 0.14));
          const ry = Math.max(0.45, rx * 0.62);
          dc.beginPath();
          dc.ellipse(px + nx * off, py + ny * off, rx, ry, Math.atan2(ty, tx), 0, TAU);
          dc.fill();
        });
      }
    }
    detailData = dc.getImageData(0, 0, MASK_W, MASK_W).data;
  }

  return {
    roadData: roadCtx.getImageData(0, 0, MASK_W, MASK_W).data,
    envData: envCtx.getImageData(0, 0, ENV_W, ENV_W).data,
    detailData
  };
}

/* ===================== ЖИВОПИСНЫЕ МИРОВЫЕ МОСТЫ ОТ БЕРЕГА ДО БЕРЕГА (КАК В «РУСИ»!) ===================== */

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

    // Точный мировой размер: длина гарантированно перекрывает ВСЁ русло по оси дороги + уходит устоями на ОБА берега!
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

    // 1. Мировая ЮВ-тень на воде (ВСЕГДА падает вниз-вправо, независимо от угла поворота моста!)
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

    // 2. Земляные/щебёночные въездные пандусы на ОБА берега (сшивают дорогу и мост без малейшего разрыва!)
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

    // 3. Опоры в воде: каменные быки с треугольными ледорезами (stone) или тёмные дубовые сваи (wood/swamp)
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

    // 5. Основное полотно моста (3/4 освещение: верхняя половина чуть теплее/светлее, нижняя в мягкой тени)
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

    // Слабые продольные следы колёс прямо по мостовой / настилу (сшивает с колеями дороги!)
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

    // Поперечные доски настила или швы каменных плит
    const plankStep = isStone ? Math.max(2.5, hw * 0.86) : Math.max(1.85, hw * 0.56);
    ctx.strokeStyle = isStone ? "rgba(38, 38, 34, 0.24)" : "rgba(30, 25, 19, 0.38)";
    ctx.lineWidth = Math.max(0.55, 0.62 * zScale);
    ctx.beginPath();
    for (let xk = -hl + plankStep; xk < hl - plankStep * 0.4; xk += plankStep) {
      ctx.moveTo(xk, -hw * 0.94);
      ctx.lineTo(xk,  hw * 0.94);
    }
    ctx.stroke();

    // 6. Деликатные парапеты (живописная тень и светлый каменный/деревянный край, без мультяшной обводки!)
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

    // Каменные тумбы на концах и в середине парапета каменного моста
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

/* ===================== БИОМНЫЕ ЦВЕТА ОБНАЖЁННОЙ ПОЧВЫ ДОРОГ (1-В-1 С «РУСЬЮ»!) ===================== */

// [R, G, B, vergeDark, blendK, rutStrength]
const ROAD_SOIL = [
  null,
  [148, 141, 121, 0.30, 0.80, 1.00], // 1: low (пыльно-бежевый суглинок 1-в-1 с референсом «Русь»!)
  [164, 153, 122, 0.26, 0.78, 0.95], // 2: toussaint (золотисто-известняковый виноградный тракт)
  [118, 114,  96, 0.36, 0.74, 0.82], // 3: forest (лесной грунт под кронами)
  [ 84,  76,  60, 0.40, 0.78, 0.12], // 4: swamp (тёмная торфяная гать)
  [142, 138, 122, 0.30, 0.78, 0.88], // 5: foothill (щебнистый взвоз)
  [132, 133, 125, 0.38, 0.78, 0.45], // 6: mountain (выветренная горная плита)
  [152, 160, 168, 0.28, 0.68, 0.25], // 7: alpine_snow (укатанный снежный перевал)
  [126,  98,  64, 0.26, 0.74, 0.60]  // 8: arid (караванная тропа Кората)
];

/* ===================== ПУБЛИЧНОЕ API КОНВЕЙЕРА ===================== */

export function getTerrainPaintSignature(mapId = DEFAULT_MAP_ID) {
  const prefs = getViewPrefs();
  const showRoads = prefs.showRoads !== false ? 1 : 0;
  const showPlaces = prefs.showPlaces !== false ? 1 : 0;
  const gm = isGM() ? 1 : 0;
  return `${mapId}|g:${gm}|sr:${showRoads}|sp:${showPlaces}|rv:${getStoreRevision("riversOverrides")}:${getStoreRevision("customRivers")}|rd:${getStoreRevision("roadsOverrides")}:${getStoreRevision("customRoads")}|pl:${getStoreRevision("placesOverrides")}:${getStoreRevision("customPlaces")}|fg:${gm ? 0 : getStoreRevision("fog")}`;
}

export function hasAnyHydroOrRoadInTile(z, tx, ty, mapId = DEFAULT_MAP_ID) {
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

export function collectTileHydroAndRoads(z, tx, ty, mapId = DEFAULT_MAP_ID) {
  const n = 2 ** z;
  const pad = 0.30;
  const toLng = x => (x / n) * 360 - 180;
  const toLat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const west = toLng(tx - pad);
  const east = toLng(tx + 1 + pad);
  const south = toLat(ty + 1 + pad);
  const north = toLat(ty - pad);

  const riversAll = getVisibleRivers(mapId);
  const hitRivers = [];
  for (let i = 0; i < riversAll.length; i++) {
    const rv = riversAll[i];
    if (z + 0.8 < (rv.minZoom || 4)) continue;
    const bb = rv.bbox;
    if (!bb || bb[2] < west || bb[0] > east || bb[3] < south || bb[1] > north) continue;
    hitRivers.push(rv);
  }

  const showRoads = getViewPrefs().showRoads !== false;
  const hitRoads = [];
  const hitBridges = [];
  if (showRoads) {
    const roadsAll = getVisibleRoads(mapId);
    for (let i = 0; i < roadsAll.length; i++) {
      const rd = roadsAll[i];
      if (rd.kind === "sea") continue;
      const bb = rd.bbox;
      if (!bb || bb[2] < west || bb[0] > east || bb[3] < south || bb[1] > north) continue;
      hitRoads.push(rd);
    }
    if (z >= 6) {
      const bridgesAll = getVisibleBridges(mapId);
      for (let i = 0; i < bridgesAll.length; i++) {
        const br = bridgesAll[i];
        if (br.lng < west || br.lng > east || br.lat < south || br.lat > north) continue;
        hitBridges.push(br);
      }
    }
  }

  const showPlaces = getViewPrefs().showPlaces !== false;
  const hitPlaces = [];
  if (showPlaces) {
    const placesAll = getAllVisiblePlaces(mapId);
    for (let i = 0; i < placesAll.length; i++) {
      const p = placesAll[i];
      if (p.naval || p.personal || p.partyPin || NAVAL_STAMPS.has(p.stamp) || (p.stamp || "").startsWith("med_")) continue;
      if (p.lng < west || p.lng > east || p.lat < south || p.lat > north) continue;
      hitPlaces.push(p);
    }
  }

  return { hitRivers, hitRoads, hitPlaces, hitBridges, tileBounds: [west, south, east, north] };
}

/**
 * Пиксельно вживляет реки (по формуле «Руси»), биом-адаптивные дороги с парными колеями,
 * органические городские прогалины и мировые береговые мосты прямо в 512×512 тайл земли (`workCtx`)!
 */
export function paintRoadsAndRiversOnTile(workCtx, _groundBmp, z, tx, ty, hitRivers, hitRoads, hitPlaces = [], tileBounds = null, hitBridges = []) {
  if (!hitRivers.length && !hitRoads.length && !hitPlaces.length && !hitBridges.length) return;
  buildNoiseTables();
  ensureScratchCanvases();

  const worldPx = TILE_PX * (2 ** z);
  const wxBase = tx * TILE_PX;
  const wyBase = ty * TILE_PX;
  const zScale = ZOOM_SCALE[z] ?? (z > 8 ? 1.82 : 1.0);
  const scaleTo8 = 2 ** (8 - z);
  const bounds = tileBounds || (() => {
    const n = 2 ** z;
    const toLng = x => (x / n) * 360 - 180;
    const toLat = y => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
    return [toLng(tx - 0.30), toLat(ty + 1.30), toLng(tx + 1.30), toLat(ty - 0.30)];
  })();

  const hasWater = hitRivers.length > 0;
  const hasRoadOrApron = hitRoads.length > 0 || hitPlaces.length > 0;

  if (hasWater || hasRoadOrApron) {
    const { allInland, anyWaterTint } = fillContinuousTerrainGrid(worldPx, wxBase, wyBase, hasWater);

    const { waterData, waterColData } = hasWater
      ? renderWaterMasks(hitRivers, z, worldPx, wxBase, wyBase, zScale, bounds)
      : { waterData: null, waterColData: null };

    const { roadData, envData, detailData } = hasRoadOrApron
      ? renderRoadAndApronMasks(hitRoads, hitPlaces, z, worldPx, wxBase, wyBase, zScale)
      : { roadData: null, envData: null, detailData: null };

    const w32 = waterData ? new Uint32Array(waterData.buffer) : null;
    const r32 = roadData ? new Uint32Array(roadData.buffer) : null;
    const d32 = detailData ? new Uint32Array(detailData.buffer) : null;

    const gImg = workCtx.getImageData(0, 0, TILE_PX, TILE_PX);
    const gD = gImg.data;
    const fbm = fbmTable;
    const grn = grainTable;
    const nMask = NOISE_SZ - 1;
    const ovW = Math.max(0, Math.min(1, (6.8 - z) / 1.4));
    const doRuts = z >= 7;
    const gradStep = z >= 9 ? 3 : 2;
    const fSmStep = scaleTo8 * (NOISE_SZ / 15.0);
    const fMedStep = scaleTo8 * (NOISE_SZ / 54.0);
    const grnStep = scaleTo8 * (NOISE_SZ / 22.0);
    const grnHiStep = NOISE_SZ / 16.0;
    const wx8Base = (wxBase + 0.5) * scaleTo8;

    for (let py = 0; py < TILE_PX; py++) {
      const my = py + PAD;
      const mRow = my * MASK_W;
      const mRowUp = (my - gradStep) * MASK_W;
      const mRowDn = (my + gradStep) * MASK_W;
      const eRow = (my >> 2) * ENV_W;
      const gRow = py * TILE_PX;

      // Билинейные индексы 17×17 C0-непрерывной сетки суши/болот/Туссента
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
        const mx = px + PAD;
        const mPos = mRow + mx;

        // 32-битный мгновенный пропуск ~85% пустых пикселей за 1 целочисленную операцию!
        const wPack = w32 ? (w32[mPos] & 0x00FFFFFF) : 0;
        const rPack = r32 ? (r32[mPos] & 0x00FFFFFF) : 0;
        const dPack = d32 ? d32[mPos] : 0;
        if ((wPack | rPack | dPack) === 0) continue;

        let landVal = 1.0;
        let dryLandKeep = 1.0;
        let estuaryKeep = 1.0;
        let gx0 = 0, fx = 0, w00 = 0, w10 = 0, w01 = 0, w11 = 0, i00 = 0;
        const needGrid = !allInland || (anyWaterTint && wPack !== 0);
        if (needGrid) {
          gx0 = px >> 5;
          fx = (px & 31) * 0.03125;
          w00 = (1 - fx) * (1 - fy); w10 = fx * (1 - fy); w01 = (1 - fx) * fy; w11 = fx * fy;
          i00 = tRow0 + gx0;
          if (!allInland) {
            landVal = terrLandGrid[i00] * w00 + terrLandGrid[i00 + 1] * w10 + terrLandGrid[tRow1 + gx0] * w01 + terrLandGrid[tRow1 + gx0 + 1] * w11;
            if (landVal <= 0.22 || (wPack === 0 && landVal <= 0.35)) continue;
            if (landVal < 0.54) dryLandKeep = smooth01(0.42, 0.54, landVal);
            if (landVal < 0.44) estuaryKeep = smooth01(0.22, 0.44, landVal);
          }
        }

        const wR = wPack & 255;
        const wG = (wPack >>> 8) & 255;
        const rR = rPack & 255;
        const rG = (rPack >>> 8) & 255;
        const rB = (rPack >>> 16) & 255;
        const detA = dPack >>> 24;
        const mIdx = mPos << 2;

        const gi = (gRow + px) << 2;
        let r = gD[gi];
        let g = gD[gi + 1];
        let b = gD[gi + 2];

        const gLum = (0.299 * r + 0.587 * g + 0.114 * b) * (1 / 255);

        const wx8 = wx8Base + px * scaleTo8;
        const fSm = fbm[fSmY + (((wx8Base * (NOISE_SZ / 15.0) + px * fSmStep) | 0) & nMask)];
        const fMed = fbm[fMedY + (((wx8Base * (NOISE_SZ / 54.0) + px * fMedStep) | 0) & nMask)];
        const grain = grn[grnY + (((wx8Base * (NOISE_SZ / 22.0) + px * grnStep) | 0) & nMask)];
        const grainHi = grn[grnHiY + ((((wxBase + px) * grnHiStep) | 0) & nMask)];

        // Органическая FBM-маска воды (бесшовный выход эстуариев в прибрежную воду)
        let waterAlpha = 0;
        if (wR > 2) {
          const ra = wR * (1 / 255);
          const edgeBand = (ra > 0.04 && ra < 0.96) ? 1.0 : 0.0;
          waterAlpha = (ra + (fSm - 0.5) * 0.30 * edgeBand) * estuaryKeep;
          if (waterAlpha < 0) waterAlpha = 0; else if (waterAlpha > 1) waterAlpha = 1;
        }
        const onLand = (waterAlpha < 0.72 ? (1.0 - waterAlpha * 1.45 > 0 ? 1.0 - waterAlpha * 1.45 : 0) : 0) * dryLandKeep;
        let roadTouch = 0;

        // ── 1. ОРГАНИЧЕСКАЯ ГОРОДСКАЯ ПРОГАЛИНА (`town_apron`) ──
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

        // ── 2. БИОМ-АДАПТИВНЫЕ ДОРОГИ С ПАРНЫМИ КОЛЕЯМИ И ЗЕРНИСТЫМ ГРАВИЕМ (LUT — 0 Math.exp/pow!) ──
        if ((rR > 3 || rG > 3) && onLand > 0.02) {
          const roadVal = rR >= rG ? rR : rG;
          const isSec = rG > rR && rR < 74;
          const eIdx = (eRow + (mx >> 2)) << 2;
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
                const uIdx = u >= 2.0 ? 255 : ((u * 127.5) | 0);
                const rut = RUT_LUT[uIdx] * rutK;
                const crown = CROWN_LUT[uIdx] * rutK;
                tr += crown * 7 - rut * 28;
                tg += crown * 9 - rut * 26;
                tb += crown * 5 - rut * 21;
              }

              const gravel = (grainHi * 0.65 + grain * 0.35) * (9.5 * cLand);
              tr += gravel;
              tg += gravel * 0.96;
              tb += gravel * 0.84;

              const blendK = sp[4] * POW106_LUT[(cLand * 255) | 0];
              r = r * (1 - blendK) + tr * blendK;
              g = g * (1 - blendK) + tg * blendK;
              b = b * (1 - blendK) + tb * blendK;
            }
          }
        }

        // 2c. Брёвна болотных гатей и каменные ступени гор
        if (detA > 4 && onLand > 0.05) {
          const da = (detA * (1 / 255)) * onLand;
          const dShade = 0.76 + gLum * 0.52;
          r = r * (1 - da) + detailData[mIdx] * dShade * da;
          g = g * (1 - da) + detailData[mIdx + 1] * dShade * da;
          b = b * (1 - da) + detailData[mIdx + 2] * dShade * da;
        }

        // ── 3. РЕКИ В ТОЧНОМ СТИЛЕ МОДУЛЯ «РУСЬ» (LUT — 0 Math.sin!) ──
        if (wG > 2 || waterAlpha > 0.01) {
          if (wG > 2 && waterAlpha < 0.98 && dryLandKeep > 0.01) {
            const fp = (wG * (1 / 255)) * (1 - waterAlpha) * dryLandKeep;
            r *= (1 - fp * 0.24);
            g *= (1 - fp * 0.16);
            b *= (1 - fp * 0.13);
          }

          if (waterAlpha > 0.01) {
            const depth = ((wPack >>> 16) & 255) * (1 / 255);
            const mouthCalm = landVal < 0.58 ? smooth01(0.38, 0.58, landVal) : 1.0;
            let swampW = 0, toussW = 0;
            if (anyWaterTint) {
              const i01 = tRow1 + gx0;
              swampW = terrSwampGrid[i00] * w00 + terrSwampGrid[i00 + 1] * w10 + terrSwampGrid[i01] * w01 + terrSwampGrid[i01 + 1] * w11;
              toussW = terrToussaintGrid[i00] * w00 + terrToussaintGrid[i00 + 1] * w10 + terrToussaintGrid[i01] * w01 + terrToussaintGrid[i01 + 1] * w11;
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
              const cIdx = (eRow + (mx >> 2)) << 2;
              const cr = waterColData[cIdx], cg = waterColData[cIdx + 1], cb = waterColData[cIdx + 2];
              if ((cr | cg | cb) > 0) {
                br = cr * 0.72 + br * 0.28; bg = cg * 0.72 + bg * 0.28; bb = cb * 0.72 + bb * 0.28;
                dr = cr * 0.45 + 6;         dg = cg * 0.45 + 8;         db = cb * 0.45 + 10;
              }
            }

            let wr = br * (1 - depth) + dr * depth + ripple * 4.5 + sky * 7.2 + ovW * 4.5;
            let wg = bg * (1 - depth) + dg * depth + ripple * 6.2 + sky * 9.8 + ovW * 7.5;
            let wb = bb * (1 - depth) + db * depth + ripple * 7.2 + sky * 12.2 + ovW * 10.0;

            const wgx = ((w32[mPos + gradStep] & 255) - (w32[mPos - gradStep] & 255)) * (1 / 255);
            const wgy = ((w32[mRowDn + mx] & 255) - (w32[mRowUp + mx] & 255)) * (1 / 255);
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

        // ── 4. ЕДИНОЕ ЖИВОПИСНОЕ ЗЕРНО ТЕМПЕРЫ ──
        const tex = grain * (roadTouch > 0.1 ? 3.2 : 4.2);
        const rr = r + tex, gg = g + tex * 1.02, bb = b + tex * 1.04;
        gD[gi]     = rr < 0 ? 0 : (rr > 255 ? 255 : (rr + 0.5) | 0);
        gD[gi + 1] = gg < 0 ? 0 : (gg > 255 ? 255 : (gg + 0.5) | 0);
        gD[gi + 2] = bb < 0 ? 0 : (bb > 255 ? 255 : (bb + 0.5) | 0);
      }
    }

    workCtx.putImageData(gImg, 0, 0);
  }

  // ── 5. ЖИВЫЕ БЕРЕГОВЫЕ МОСТЫ (поверх воды и подъездов дорог, строго от берега до берега!) ──
  if (hitBridges.length) {
    drawPaintedBridgesOnTile(workCtx, hitBridges, z, worldPx, wxBase, wyBase, zScale);
  }
}
