/**
 * rivers.mjs — Единый живой слой ВСЕХ рек Континента (34 канонических + пользовательские реки, притоки и каналы):
 *  - Принцип «Чистой земли»: 0 вшитых рек на растре `continent-ground` — ведущий может кликнуть,
 *    отредактировать узлы русла, продлить, пустить приток/ответвление, переименовать, перекрасить,
 *    расширить или полностью удалить/скрыть ЛЮБУЮ реку на карте (Понтар, Яругу, Ину, Альбу или свою)!
 *  - Даже из 2 кликов ведущего строит живое извилистое русло с естественными меандрами (кроме каналов).
 *  - Сужающиеся органические чанки (24 сегмента от тонкого острого истока к устью + «дыхание» берегов +
 *    авто-эстуарий при выходе в море) — 100% иммунитет к разрывам на любых крутых излучинах (как Яруга!),
 *    всего 4 лёгких WebGL-слоя на всех зумах и 3/4 СЗ→ЮВ освещение 1-в-1 с 03_renderer.py!
 */

import {
  MOD_PATH, DEFAULT_MAP_ID, isGM, isVisibleToUser, getMapSlice, peekMapSlice, getStoreRevision, haversineKm,
  upsertCustomRiver, deleteCustomRiver, patchRiverOverride, resetRiverOverride
} from "./store.mjs";
import { probeTerrain, classifyLandscapeEnv, getAllVisiblePlaces } from "./places.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };

// 15 канонических озёр Континента (1-в-1 с LAKES_SPEC из 01_build_geo.py), чтобы реки плавно впадали
// в береговую кромку озёр и НИКОГДА не чертили полосу поверх водной глади Селави, Горгоны, Вызимы и Каэд Ду!
export const CANON_LAKES = [
  [-2.50,   9.15, 0.34, 0.22,  18], // Вызимское озеро
  [ 5.45,  11.65, 0.26, 0.16, -20], // Лок Муинне
  [-1.15,  -6.25, 0.28, 0.18,  12], // Тарн Мира
  [ 1.60,   5.75, 0.36, 0.20,  -8], // Каэд Ду
  [ 3.08,   1.02, 0.24, 0.15, -14], // Озеро Селави (Туссент)
  [12.65,  -1.55, 0.34, 0.17, -45], // Оазис Великого Каньона
  [14.45,  12.85, 0.36, 0.20,  12], // Озеро Степных Ветров
  [ 5.72,  12.18, 0.17, 0.11, -22], // Ледниковое око Понтара
  [ 6.42,   6.20, 0.18, 0.11,  18], // Исток Яруги
  [ 4.12,  -8.48, 0.18, 0.12, -28], // Горное зеркало Альбы
  [ 3.25,   2.88, 0.15, 0.10,   8], // Озеро Горгоны
  [-9.94,  16.04, 0.16, 0.10,  24], // Озеро Драконьих пиков
  [-4.85, -18.55, 0.56, 0.30,  14], // Озеро Зеркальное
  [ 3.15, -18.55, 0.64, 0.34, -16], // Озеро Лазурное
  [11.75, -18.10, 0.52, 0.28,  18]  // Озеро Нефритовое
].map(([cx, cy, rx, ry, angDeg]) => {
  const rad = (angDeg * Math.PI) / 180;
  const ca = Math.cos(rad), sa = Math.sin(rad);
  const pad = Math.max(rx, ry) * 1.38;
  return { cx, cy, rx, ry, ca, sa, minX: cx - pad, maxX: cx + pad, minY: cy - pad, maxY: cy + pad };
});

function singleLakeNormDist(x, y, lk) {
  const dx = x - lk.cx, dy = y - lk.cy;
  const lx =  dx * lk.ca + dy * lk.sa;
  const ly = -dx * lk.sa + dy * lk.ca;
  const u = lx / lk.rx, v = ly / lk.ry;
  const r = Math.hypot(u, v);
  if (r < 1e-6) return 0;
  const th = Math.atan2(v, u);
  // Точная волнистая береговая формула из 01_build_geo.py!
  const mod = 1.0 + 0.16 * Math.sin(3 * th + 0.7) + 0.10 * Math.cos(5 * th - 0.4);
  return r / mod;
}

/** Нормированное расстояние до ближайшего канонического озера (<1.0 — внутри озера). */
export function lakeNormDist(lng, lat) {
  const x = Number(lng), y = Number(lat);
  let best = Infinity;
  for (let i = 0; i < CANON_LAKES.length; i++) {
    const lk = CANON_LAKES[i];
    if (x < lk.minX || x > lk.maxX || y < lk.minY || y > lk.maxY) continue;
    const d = singleLakeNormDist(x, y, lk);
    if (d < best) best = d;
  }
  return best;
}

export function isPointInCanonLake(lng, lat, margin = 0.88) {
  return lakeNormDist(lng, lat) < margin;
}

/** Возвращает мягкий вектор выталкивания дороги наружу, если точка заходит внутрь берега озера. */
export function nudgeOutsideCanonLake(lng, lat, margin = 1.08) {
  const x = Number(lng), y = Number(lat);
  for (let i = 0; i < CANON_LAKES.length; i++) {
    const lk = CANON_LAKES[i];
    if (x < lk.minX || x > lk.maxX || y < lk.minY || y > lk.maxY) continue;
    const d = singleLakeNormDist(x, y, lk);
    if (d < margin) {
      const dx = x - lk.cx, dy = y - lk.cy;
      const len = Math.hypot(dx, dy) || 1e-4;
      const push = (margin - d) * Math.max(lk.rx, lk.ry) * 0.95;
      return [Number((x + (dx / len) * push).toFixed(4)), Number((y + (dy / len) * push).toFixed(4))];
    }
  }
  return [x, y];
}

function chaikinSmoothPreserveEnds(pts, passes = 2) {
  if (!Array.isArray(pts) || pts.length < 3) return pts || [];
  let cur = pts;
  for (let p = 0; p < passes; p++) {
    const next = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      if (i > 0) {
        next.push([Number((0.75 * a[0] + 0.25 * b[0]).toFixed(4)), Number((0.75 * a[1] + 0.25 * b[1]).toFixed(4))]);
      }
      if (i < cur.length - 2) {
        next.push([Number((0.25 * a[0] + 0.75 * b[0]).toFixed(4)), Number((0.25 * a[1] + 0.75 * b[1]).toFixed(4))]);
      }
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

/** Обрезает полилинию по точному контуру канонических озёр (с аккуратным заходом на 12% в прибрежную воду). */
function clipCoordsOutsideLakes(coords, margin = 0.88) {
  if (!Array.isArray(coords) || coords.length < 2) return [];
  // Быстрая проверка: пересекает ли bbox отрезка хоть одно озеро
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < coords.length; i++) {
    const x = coords[i][0], y = coords[i][1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  let nearAny = false;
  for (let i = 0; i < CANON_LAKES.length; i++) {
    const lk = CANON_LAKES[i];
    if (!(maxX < lk.minX || minX > lk.maxX || maxY < lk.minY || minY > lk.maxY)) { nearAny = true; break; }
  }
  if (!nearAny) return [coords];

  // Уплотняем длинные пролёты рядом с озером, чтобы не проскочить озеро одним длинным сегментом
  const dense = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = span > 0.03 ? Math.min(18, Math.ceil(span / 0.024)) : 1;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }

  const findCrossing = (a, b, aInside) => {
    let lo = 0, hi = 1;
    for (let it = 0; it < 6; it++) {
      const mid = (lo + hi) * 0.5;
      const mx = a[0] + (b[0] - a[0]) * mid;
      const my = a[1] + (b[1] - a[1]) * mid;
      const mIn = lakeNormDist(mx, my) < margin;
      if (mIn === aInside) lo = mid; else hi = mid;
    }
    const t = (lo + hi) * 0.5;
    return [Number((a[0] + (b[0] - a[0]) * t).toFixed(4)), Number((a[1] + (b[1] - a[1]) * t).toFixed(4))];
  };

  const chains = [];
  let cur = [];
  let prev = dense[0];
  let prevIn = lakeNormDist(prev[0], prev[1]) < margin;
  if (!prevIn) cur.push([Number(prev[0].toFixed(4)), Number(prev[1].toFixed(4))]);

  for (let i = 1; i < dense.length; i++) {
    const pt = dense[i];
    const ptIn = lakeNormDist(pt[0], pt[1]) < margin;
    if (!prevIn && !ptIn) {
      cur.push([Number(pt[0].toFixed(4)), Number(pt[1].toFixed(4))]);
    } else if (!prevIn && ptIn) {
      cur.push(findCrossing(prev, pt, false));
      if (cur.length >= 2) chains.push(cur);
      cur = [];
    } else if (prevIn && !ptIn) {
      cur = [findCrossing(prev, pt, true), [Number(pt[0].toFixed(4)), Number(pt[1].toFixed(4))]];
    }
    prev = pt;
    prevIn = ptIn;
  }
  if (cur.length >= 2) chains.push(cur);
  return chains;
}

export const RIVER_KINDS = {
  stream: { label: "Ручей / протока",       baseWidth: 0.56, smooth: true,  meander: 1.05, taper: true },
  river:  { label: "Река",                  baseWidth: 0.94, smooth: true,  meander: 1.00, taper: true },
  wide:   { label: "Широкая река / дельта", baseWidth: 1.54, smooth: true,  meander: 0.85, taper: true },
  canal:  { label: "Судоходный канал",      baseWidth: 0.78, smooth: false, meander: 0.00, taper: false }
};

/**
 * Рост ширины реки от истока (t = 0) к устью (t = 1), без устьевого раструба и «дыхания».
 * Ширина в низовьях — прежняя (города и мосты стоят по берегам), а верховья тонкие: великая река (ранг 1)
 * растёт от истока к устью в 8–9 раз, река второго ранга — в 6, ручей — почти в 4. Та же кривая — в
 * terrain-worker.mjs (riverTaperW) и tools/03_renderer.py (_render_rivers_and_lakes).
 */
export function riverTaper(rank, t) {
  if (rank === 1) return 0.12 + 1.02 * (t ** 1.10);
  if (rank === 2) return 0.16 + 0.98 * t;
  return 0.24 + 0.86 * (t ** 0.80);
}

export const RIVER_COLOR_PRESETS = [
  { hex: "#183649", name: "Северная река" },
  { hex: "#153042", name: "Глубокий Понтар" },
  { hex: "#1f4b5e", name: "Лазурь Туссента" },
  { hex: "#1d3f38", name: "Лесная (Брокилон)" },
  { hex: "#2b3c35", name: "Топи Велена" },
  { hex: "#52231e", name: "Проклятые воды" }
];

// Без WebGL-векторных полос русел: все реки впечатываются акварельной кистью прямо в тайлы земли (`terrain-paint.mjs`),
// а клики и ховер проверяются чистой математикой за ~0.05 мс (findRiverAtPoint)!
export const RIVER_INTERACTIVE_LAYERS = [];

let canonicalRivers = EMPTY_FC;
let riversAssetsPromise = null;
let cachedRiversSig = "";
let cachedRiversList = null;
let lastUploadedRiversSig = "";
let lastUploadedRiversMap = null;

export async function loadRiversAssets() {
  if (riversAssetsPromise) return riversAssetsPromise;
  riversAssetsPromise = (async () => {
    const { loadWorldBundle } = await import("./asset-cache.mjs");
    const bundle = await loadWorldBundle();
    const data = bundle?.rivers?.features
      ? bundle.rivers
      : await fetch(`${MOD_PATH}/data/rivers.geojson`, { cache: "force-cache" }).then(r => (r.ok ? r.json() : EMPTY_FC)).catch(() => EMPTY_FC);
    canonicalRivers = data?.features ? data : EMPTY_FC;
    cachedRiversSig = "";
    cachedRiversList = null;
    return canonicalRivers;
  })();
  return riversAssetsPromise;
}

function parseHex(hex) {
  const m = String(hex || "#183649").trim().match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [24, 54, 73];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(hex, targetRgb, t) {
  const [r, g, b] = parseHex(hex);
  const f = (a, c) => Math.max(0, Math.min(255, Math.round(a + (c - a) * t)));
  const toH = v => v.toString(16).padStart(2, "0");
  return `#${toH(f(r, targetRgb[0]))}${toH(f(g, targetRgb[1]))}${toH(f(b, targetRgb[2]))}`;
}

function hashSeed(str) {
  const s = String(str || "river");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Проекция точки на отрезок [a, b] (для точного прилипания притоков и hit-test). */
function projectOnSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 < 1e-12) return a;
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  return [Number((a[0] + t * dx).toFixed(4)), Number((a[1] + t * dy).toFixed(4))];
}

/** Найти ближайшую точку на любом видимом русле реки (в пределах maxKm) для аккуратного слияния притоков. */
export function snapPointToRiver(lng, lat, mapId = DEFAULT_MAP_ID, maxKm = 16, excludeId = "") {
  const pt = [Number(lng), Number(lat)];
  let best = null;
  let bestD = maxKm;
  for (const rv of getVisibleRivers(mapId)) {
    if (excludeId && rv.id === excludeId) continue;
    const rc = rv.coords;
    for (let i = 1; i < rc.length; i++) {
      const q = projectOnSeg(pt, rc[i - 1], rc[i]);
      const d = haversineKm(pt, q);
      if (d < bestD) { bestD = d; best = { coord: q, river: rv, distKm: d }; }
    }
  }
  return best;
}

/** Плавное сглаживание русла Catmull-Rom + органические речные меандры (даже из 2 точек!). */
export function smoothRiverCoords(pts, steps = 8, opts = {}) {
  if (!Array.isArray(pts) || pts.length < 2) return pts || [];
  const meanderAmp = opts.meander ?? 1.0;
  const seed = opts.seed ?? hashSeed(`${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}_${pts[pts.length - 1][0].toFixed(2)},${pts[pts.length - 1][1].toFixed(2)}`);

  const rawSmooth = [];
  const segBreaks = [0];
  if (pts.length === 2) {
    const [a, b] = pts;
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nSteps = Math.max(steps * 2, Math.min(84, Math.ceil(span / 0.032)));
    for (let s = 0; s <= nSteps; s++) {
      const t = s / nSteps;
      rawSmooth.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
    segBreaks.push(rawSmooth.length - 1);
  } else {
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)];
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = pts[Math.min(pts.length - 1, i + 2)];
      const span = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const nSteps = Math.max(steps, Math.min(48, Math.ceil(span / 0.035)));
      for (let s = 0; s < nSteps; s++) {
        const t = s / nSteps, t2 = t * t, t3 = t2 * t;
        const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
        const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
        rawSmooth.push([x, y]);
      }
      segBreaks.push(rawSmooth.length);
    }
    rawSmooth.push([Number(pts[pts.length - 1][0]), Number(pts[pts.length - 1][1])]);
    segBreaks[segBreaks.length - 1] = rawSmooth.length - 1;
  }

  if (meanderAmp <= 0.01 || rawSmooth.length < 4) {
    return rawSmooth.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))]);
  }

  const midLat = (pts[0][1] + pts[pts.length - 1][1]) * 0.5;
  const cosLat = Math.max(0.32, Math.cos((midLat * Math.PI) / 180));
  const arc = new Float64Array(rawSmooth.length);
  for (let i = 1; i < rawSmooth.length; i++) {
    const dx = (rawSmooth[i][0] - rawSmooth[i - 1][0]) * cosLat;
    const dy = rawSmooth[i][1] - rawSmooth[i - 1][1];
    arc[i] = arc[i - 1] + Math.hypot(dx, dy);
  }
  const totalLen = arc[rawSmooth.length - 1];
  if (totalLen < 0.025) {
    return rawSmooth.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))]);
  }

  const avgSeg = totalLen / Math.max(1, pts.length - 1);
  const baseAmp = Math.min(0.15, Math.max(0.012, avgSeg * 0.088)) * meanderAmp;
  const ph1 = ((seed & 0xFFFF) / 65536) * Math.PI * 2;
  const ph2 = (((seed >>> 16) & 0xFFFF) / 65536) * Math.PI * 2;
  const ph3 = (((seed >>> 8) & 0xFFFF) / 65536) * Math.PI * 2;

  const w1 = Math.max(0.24, Math.min(1.15, totalLen * 0.58));
  const w2 = Math.max(0.11, Math.min(0.46, totalLen * 0.25));
  const w3 = Math.max(0.055, Math.min(0.19, totalLen * 0.11));

  let curSeg = 0;
  const out = [];
  for (let i = 0; i < rawSmooth.length; i++) {
    const [x, y] = rawSmooth[i];
    if (i === 0 || i === rawSmooth.length - 1) {
      out.push([Number(x.toFixed(4)), Number(y.toFixed(4))]);
      continue;
    }
    while (curSeg < segBreaks.length - 2 && i >= segBreaks[curSeg + 1]) curSeg++;
    const iA = segBreaks[curSeg];
    const iB = segBreaks[curSeg + 1];
    const uSeg = iB > iA ? (i - iA) / (iB - iA) : 0.5;
    const tAll = arc[i] / totalLen;

    const endFade = Math.sin(Math.PI * tAll) ** 0.72;
    const wpPin = pts.length === 2 ? 1.0 : (0.34 + 0.66 * Math.sin(Math.PI * uSeg));

    const prev = rawSmooth[Math.max(0, i - 2)];
    const next = rawSmooth[Math.min(rawSmooth.length - 1, i + 2)];
    const tx = (next[0] - prev[0]) * cosLat;
    const ty = next[1] - prev[1];
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;

    const s = arc[i];
    const disp = baseAmp * endFade * wpPin * (
      0.56 * Math.sin((s / w1) * Math.PI * 2 + ph1) +
      0.30 * Math.sin((s / w2) * Math.PI * 2 + ph2) +
      0.14 * Math.sin((s / w3) * Math.PI * 2 + ph3)
    );

    const mx = x + (nx * disp) / cosLat;
    const my = y + ny * disp;
    out.push([Number(mx.toFixed(4)), Number(my.toFixed(4))]);
  }
  return out;
}

function riverPaletteForEnv(baseColor, env) {
  if (env === "swamp") {
    return {
      vergeColor: "#142116",
      waterColor: mixHex(baseColor, [34, 58, 52], 0.36),
      deepColor:  mixHex(baseColor, [12, 26, 28], 0.48),
      bankColor:  mixHex(baseColor, [12, 22, 18], 0.72)
    };
  }
  if (env === "toussaint") {
    return {
      vergeColor: "#24341e",
      waterColor: mixHex(baseColor, [30, 72, 86], 0.38),
      deepColor:  mixHex(baseColor, [11, 32, 44], 0.44),
      bankColor:  mixHex(baseColor, [16, 29, 28], 0.68)
    };
  }
  if (env === "alpine_snow" || env === "mountain") {
    return {
      vergeColor: "#19222a",
      waterColor: mixHex(baseColor, [38, 70, 86], 0.36),
      deepColor:  mixHex(baseColor, [12, 27, 38], 0.46),
      bankColor:  mixHex(baseColor, [12, 18, 24], 0.70)
    };
  }
  if (env === "arid") {
    return {
      vergeColor: "#3a2e1e",
      waterColor: mixHex(baseColor, [40, 72, 76], 0.34),
      deepColor:  mixHex(baseColor, [16, 36, 42], 0.44),
      bankColor:  mixHex(baseColor, [28, 26, 20], 0.68)
    };
  }
  return {
    vergeColor: "#1a281d",
    waterColor: mixHex(baseColor, [34, 66, 78], 0.35),
    deepColor:  mixHex(baseColor, [12, 28, 38], 0.44),
    bankColor:  mixHex(baseColor, [12, 22, 24], 0.70)
  };
}

/**
 * Разбивает русло на 16–24 плавно сужающихся органических чанка (1-в-1 с 03_renderer.py):
 *  - тонкий острый исток (0.18× ширины) → естественное расширение к устью + «дыхание» русла ±14%,
 *  - автоматическое воронкообразное расширение (эстуарий) при впадении в море,
 *  - чистая обрезка по берегам канонических озёр + биомная адаптация берегов и воды (топи, горы, Туссент, пустыня)!
 */
function buildTaperedRiverChunks(r) {
  const coords = r.coords;
  const n = coords.length;
  if (n < 2) return [];
  const cfg = RIVER_KINDS[r.kind] ?? RIVER_KINDS.river;
  const nCh = Math.min(24, Math.max(4, Math.floor((n - 1) / 3)));
  const feats = [];

  for (let ci = 0; ci < nCh; ci++) {
    const i0 = Math.floor((ci * (n - 1)) / nCh);
    const i1 = Math.floor(((ci + 1) * (n - 1)) / nCh);
    if (i1 <= i0) continue;
    const tMid = (ci + 0.5) / nCh;
    const midPt = coords[Math.floor((i0 + i1) * 0.5)];

    let tp = 1.0;
    if (cfg.taper) {
      // Выразительное природное расширение от тонкого истока (0.18) к полноводному устью (1.14)
      tp = riverTaper(r.rank, tMid);
      if (ci === 0) tp *= 0.62;
      if (r.seaMouth && tMid > 0.84) {
        const ef = (tMid - 0.84) / 0.16;
        tp *= 1.0 + (r.rank === 1 ? 0.68 : 0.45) * (ef ** 1.35);
      }
      const breath = 1.0 + 0.13 * Math.sin(midPt[0] * 23.0 + midPt[1] * 35.0) + 0.07 * Math.cos(midPt[0] * 51.0 - midPt[1] * 41.0);
      tp *= breath;
    } else {
      tp = 0.88;
    }

    const taperW = Number(Math.max(0.16, r.widthScale * tp).toFixed(3));
    const subChains = clipCoordsOutsideLakes(coords.slice(i0, i1 + 1), 0.995);
    for (let si = 0; si < subChains.length; si++) {
      const seg = subChains[si];
      if (seg.length < 2) continue;
      const segMid = seg[Math.floor(seg.length * 0.5)];
      const env = classifyLandscapeEnv(segMid[0], segMid[1], "river");
      const pal = riverPaletteForEnv(r.color, env);
      feats.push({
        type: "Feature",
        properties: {
          id: r.id,
          rank: r.rank,
          minZoom: r.minZoom,
          taperW,
          vergeColor: pal.vergeColor,
          waterColor: pal.waterColor,
          deepColor: pal.deepColor,
          bankColor: pal.bankColor
        },
        geometry: { type: "LineString", coordinates: seg }
      });
    }
  }
  return feats;
}

/**
 * Обогащает равнинные и долинные участки канонических рек мягкими природными S-излучинами (как в модуле «Русь»),
 * плавно затухающими у истоков, устий, горных ущелий, озёр и городов (0 наползания на стены поселений!).
 */
function enrichPlainMeanders(pts, seed, kind = "river", places = null) {
  if (!Array.isArray(pts) || pts.length < 3 || kind === "canal") return pts;
  // 1. Уплотняем длинные прямые пролёты до шага ~0.042°
  const dense = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = span > 0.048 ? Math.min(24, Math.ceil(span / 0.042)) : 1;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      dense.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  const n = dense.length;
  if (n < 5) return pts;

  const midLat = (dense[0][1] + dense[n - 1][1]) * 0.5;
  const cosLat = Math.max(0.32, Math.cos((midLat * Math.PI) / 180));
  const arc = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    arc[i] = arc[i - 1] + Math.hypot((dense[i][0] - dense[i - 1][0]) * cosLat, dense[i][1] - dense[i - 1][1]);
  }
  const totalLen = arc[n - 1];
  if (totalLen < 0.25) return pts;

  // Отбираем только поселения рядом с bbox реки
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    if (dense[i][0] < minX) minX = dense[i][0];
    if (dense[i][0] > maxX) maxX = dense[i][0];
    if (dense[i][1] < minY) minY = dense[i][1];
    if (dense[i][1] > maxY) maxY = dense[i][1];
  }
  const nearPlaces = [];
  if (Array.isArray(places)) {
    for (let i = 0; i < places.length; i++) {
      const p = places[i];
      if (!p || p.naval) continue;
      if (p.lng >= minX - 0.16 && p.lng <= maxX + 0.16 && p.lat >= minY - 0.16 && p.lat <= maxY + 0.16) {
        nearPlaces.push([p.lng, p.lat]);
      }
    }
  }

  const ph1 = ((seed & 0xFFFF) / 65536) * Math.PI * 2;
  const ph2 = (((seed >>> 16) & 0xFFFF) / 65536) * Math.PI * 2;
  const ph3 = (((seed >>> 8) & 0xFFFF) / 65536) * Math.PI * 2;
  const baseAmp = kind === "wide" ? 0.026 : (kind === "river" ? 0.023 : 0.017);

  const out = [dense[0]];
  for (let i = 1; i < n - 1; i++) {
    const [x, y] = dense[i];
    const dEnd = Math.min(arc[i], totalLen - arc[i]);
    const endFade = Math.min(1, dEnd / 0.14);

    // Ослабляем меандры в крутых горах, вблизи озёр и рядом с городами
    const pr = probeTerrain(x, y);
    const mtnFade = Math.max(0.18, Math.min(1, (0.32 - pr.mtn) / 0.22));
    const ld = lakeNormDist(x, y);
    const lakeFade = ld < 1.35 ? Math.max(0, (ld - 1.02) / 0.33) : 1.0;

    let cityFade = 1.0;
    for (let c = 0; c < nearPlaces.length; c++) {
      const dC = Math.hypot((x - nearPlaces[c][0]) * cosLat, y - nearPlaces[c][1]);
      if (dC < 0.12) cityFade = Math.min(cityFade, Math.max(0, (dC - 0.045) / 0.075));
    }

    const fade = endFade * endFade * mtnFade * lakeFade * cityFade;
    if (fade < 0.02) { out.push([Number(x.toFixed(4)), Number(y.toFixed(4))]); continue; }

    const prev = dense[Math.max(0, i - 2)];
    const next = dense[Math.min(n - 1, i + 2)];
    const tx = (next[0] - prev[0]) * cosLat;
    const ty = next[1] - prev[1];
    const tLen = Math.hypot(tx, ty) || 1;
    const nx = -ty / tLen;
    const ny = tx / tLen;

    const s = arc[i];
    const wave =
      0.55 * Math.sin((s / 0.26) * Math.PI * 2 + ph1) +
      0.31 * Math.sin((s / 0.13) * Math.PI * 2 + ph2) +
      0.14 * Math.sin((s / 0.075) * Math.PI * 2 + ph3);
    const disp = baseAmp * fade * wave;
    const cx = x + (nx * disp) / cosLat;
    const cy = y + ny * disp;
    if (probeTerrain(cx, cy).land < 0.45 && pr.land >= 0.55) {
      out.push([Number(x.toFixed(4)), Number(y.toFixed(4))]);
    } else {
      out.push([Number(cx.toFixed(4)), Number(cy.toFixed(4))]);
    }
  }
  out.push(dense[n - 1]);
  return chaikinSmoothPreserveEnds(out, 1);
}

function decorateRiverEntry(raw, { custom = false, overridden = false, editedCoords = false, preMeandered = false, places = null } = {}) {
  const kind = RIVER_KINDS[raw.kind] ? raw.kind : "river";
  const cfg = RIVER_KINDS[kind];
  const seed = hashSeed(raw.id || raw.ru || "rv");

  let coords;
  if (preMeandered && !editedCoords) {
    // Плавные Чайкин-изгибы + живые пойменные S-меандры в духе модуля «Русь» (с защитой городов и озёр!)
    const smoothBase = cfg.smooth ? chaikinSmoothPreserveEnds(raw.coords, 2) : raw.coords;
    coords = cfg.smooth ? enrichPlainMeanders(smoothBase, seed, kind, places) : smoothBase;
  } else {
    coords = cfg.smooth
      ? smoothRiverCoords(raw.coords, 8, { meander: cfg.meander, seed })
      : smoothRiverCoords(raw.coords, 4, { meander: 0, seed });
  }

  let km = 0;
  for (let i = 1; i < coords.length; i++) km += haversineKm(coords[i - 1], coords[i]);
  const width = Math.max(0.4, Math.min(3.0, Number(raw.width) || 1.0));
  const scale = cfg.baseWidth * width;
  const color = raw.color || "#183649";
  const endPt = coords[coords.length - 1];
  const seaMouth = raw.seaMouth !== undefined && !editedCoords
    ? !!raw.seaMouth
    : (cfg.taper && probeTerrain(endPt[0], endPt[1]).land < 0.62);

  const rank = Number(raw.rank) || (kind === "wide" ? 1 : kind === "river" ? 2 : 3);
  const minZoom = custom ? 4.0 : (rank >= 3 ? 5.1 : 4.0);
  const minLabelZoom = rank === 1 ? 4.7 : (rank === 2 ? 5.2 : 5.9);

  // Живописная гуашевая оптика воды, согласованная с каноническими озёрами (Озеро Селави / Вызима)
  const waterColor = mixHex(color, [34, 66, 78], 0.35);
  const deepColor  = mixHex(color, [12, 28, 38], 0.44);
  const bankColor  = mixHex(color, [12, 22, 24], 0.70);
  const sheenColor = mixHex(color, [148, 190, 206], 0.36);

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const WORLD_PX_Z8 = 512 * 256;
  const HIT_CHUNK_SZ = 24;
  const nCoords = coords.length;
  const merc8 = new Float64Array(nCoords * 2);
  for (let i = 0; i < nCoords; i++) {
    const x = coords[i][0], y = coords[i][1];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    merc8[i * 2] = ((x + 180) / 360) * WORLD_PX_Z8;
    const rad = (Math.max(-85.0511, Math.min(85.0511, y)) * Math.PI) / 180;
    merc8[i * 2 + 1] = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) * 0.5) * WORLD_PX_Z8;
  }
  const numChunks = nCoords >= 2 ? Math.ceil((nCoords - 1) / HIT_CHUNK_SZ) : 0;
  const chunkBboxes = new Float64Array(numChunks * 4);
  for (let c = 0; c < numChunks; c++) {
    const j0 = 1 + c * HIT_CHUNK_SZ;
    const j1 = Math.min(nCoords - 1, j0 + HIT_CHUNK_SZ - 1);
    let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;
    for (let k = j0 - 1; k <= j1; k++) {
      const x = coords[k][0], y = coords[k][1];
      if (x < cMinX) cMinX = x; if (x > cMaxX) cMaxX = x;
      if (y < cMinY) cMinY = y; if (y > cMaxY) cMaxY = y;
    }
    const off = c << 2;
    chunkBboxes[off] = cMinX;
    chunkBboxes[off + 1] = cMinY;
    chunkBboxes[off + 2] = cMaxX;
    chunkBboxes[off + 3] = cMaxY;
  }

  return {
    id: raw.id,
    ru: raw.ru || raw.name || "Река",
    name: raw.ru || raw.name || "Река",
    kind,
    rank,
    width,
    color,
    showLabel: raw.showLabel !== false,
    gmOnly: !!raw.gmOnly,
    custom,
    overridden,
    editedCoords,
    rawCoords: raw.coords,
    coords,
    merc8,
    bbox: [minX, minY, maxX, maxY],
    chunkBboxes,
    seed,
    seaMouth,
    minZoom,
    minLabelZoom,
    lengthKm: Math.round(km),
    widthScale: Number(scale.toFixed(2)),
    waterColor,
    deepColor,
    bankColor,
    sheenColor
  };
}

/** Все видимые реки Континента: 34 канонических + пользовательские (O(1) ревизионная мемоизация без deepClone/JSON.stringify!). */
export function getVisibleRivers(mapId = DEFAULT_MAP_ID) {
  const sig = `${mapId}|${isGM() ? 1 : 0}|c:${canonicalRivers.features?.length ?? 0}|ov:${getStoreRevision("riversOverrides")}|cu:${getStoreRevision("customRivers")}|po:${getStoreRevision("placesOverrides")}|cp:${getStoreRevision("customPlaces")}`;
  if (cachedRiversList && cachedRiversSig === sig) return cachedRiversList;
  const overrides = peekMapSlice("riversOverrides", mapId);
  const custom = peekMapSlice("customRivers", mapId);
  const places = getAllVisiblePlaces(mapId);
  const out = [];

  if (mapId === DEFAULT_MAP_ID) {
    for (const f of (canonicalRivers.features ?? [])) {
      const p = f.properties || {};
      const id = p.id;
      const ov = overrides[id];
      if (ov?.deleted || ov?.hidden) continue;
      const entry = {
        id,
        ru: ov?.ru ?? p.ru,
        rank: p.rank ?? 2,
        kind: ov?.kind ?? p.kind ?? "river",
        width: ov?.width ?? p.width ?? 1.0,
        color: ov?.color ?? p.color ?? "#183649",
        seaMouth: p.seaMouth,
        showLabel: ov?.showLabel !== undefined ? ov.showLabel : (p.showLabel !== false),
        gmOnly: ov?.gmOnly !== undefined ? !!ov.gmOnly : false,
        coords: Array.isArray(ov?.coords) && ov.coords.length >= 2 ? ov.coords : f.geometry.coordinates
      };
      if (!isVisibleToUser(entry)) continue;
      const hasOv = !!ov && Object.keys(ov).length > 0;
      const editedCoords = Array.isArray(ov?.coords) && ov.coords.length >= 2;
      out.push(decorateRiverEntry(entry, { custom: false, overridden: hasOv, editedCoords, preMeandered: !editedCoords, places }));
    }
  }

  for (const r of custom) {
    if (!isVisibleToUser(r) || !Array.isArray(r.coords) || r.coords.length < 2) continue;
    out.push(decorateRiverEntry(r, { custom: true, overridden: false, editedCoords: true, preMeandered: false }));
  }
  cachedRiversSig = sig;
  cachedRiversList = out;
  return out;
}

/** Мгновенный поиск реки под курсором (0 аллокаций, чанковые bbox, точный haversine только для победителя!). */
export function findRiverAtPoint(lng, lat, mapId = DEFAULT_MAP_ID, maxKm = 12, zoom = 6) {
  const list = getVisibleRivers(mapId);
  if (!list.length) return null;
  const px = Number(lng), py = Number(lat);
  const cosLat = Math.max(0.25, Math.cos((py * Math.PI) / 180));
  const cosLat2 = cosLat * cosLat;
  const maxDeg = (maxKm / 111.32) * 1.05;
  const padLat = maxDeg;
  const padLng = maxDeg / cosLat;
  const HIT_CHUNK_SZ = 24;
  let best = null;
  let bestD2 = maxDeg * maxDeg;
  let bestQx = 0, bestQy = 0;

  for (let i = 0; i < list.length; i++) {
    const rv = list[i];
    if (zoom < rv.minZoom) continue;
    const bb = rv.bbox;
    if (!bb || px + padLng < bb[0] || px - padLng > bb[2] || py + padLat < bb[1] || py - padLat > bb[3]) continue;
    const rc = rv.coords;
    const n = rc.length;
    if (n < 2) continue;
    const cb = rv.chunkBboxes;
    if (cb && cb.length) {
      const numChunks = cb.length >>> 2;
      for (let c = 0; c < numChunks; c++) {
        const off = c << 2;
        if (px + padLng < cb[off] || px - padLng > cb[off + 2] || py + padLat < cb[off + 1] || py - padLat > cb[off + 3]) continue;
        const j0 = 1 + c * HIT_CHUNK_SZ;
        const j1 = Math.min(n - 1, j0 + HIT_CHUNK_SZ - 1);
        for (let j = j0; j <= j1; j++) {
          const a = rc[j - 1], b = rc[j];
          const ax = a[0], ay = a[1];
          const abx = b[0] - ax, aby = b[1] - ay;
          const l2 = abx * abx * cosLat2 + aby * aby;
          let t = l2 > 1e-12 ? ((px - ax) * abx * cosLat2 + (py - ay) * aby) / l2 : 0;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          const qx = ax + t * abx;
          const qy = ay + t * aby;
          const dx = px - qx;
          const dy = py - qy;
          const d2 = dx * dx * cosLat2 + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = rv;
            bestQx = qx;
            bestQy = qy;
          }
        }
      }
    } else {
      for (let j = 1; j < n; j++) {
        const a = rc[j - 1], b = rc[j];
        const ax = a[0], ay = a[1];
        const abx = b[0] - ax, aby = b[1] - ay;
        const l2 = abx * abx * cosLat2 + aby * aby;
        let t = l2 > 1e-12 ? ((px - ax) * abx * cosLat2 + (py - ay) * aby) / l2 : 0;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const qx = ax + t * abx;
        const qy = ay + t * aby;
        const dx = px - qx;
        const dy = py - qy;
        const d2 = dx * dx * cosLat2 + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = rv;
          bestQx = qx;
          bestQy = qy;
        }
      }
    }
  }
  if (!best) return null;
  return haversineKm([px, py], [bestQx, bestQy]) <= maxKm ? best : null;
}

/** Алиас для обратной совместимости. */
export function getVisibleCustomRivers(mapId = DEFAULT_MAP_ID, onlyCarve = false) {
  const all = getVisibleRivers(mapId);
  return onlyCarve ? all.filter(r => r.custom || r.editedCoords) : all;
}

const RIVER_ALL_LAYERS = [
  "vm-custom-rivers-labels"
];

/**
 * Регистрирует источники подписей и черновика рисования рек (сами русла всех рек теперь живописно
 * впечатываются прямо на тайлы земли `continentground://` в `terrain-paint.mjs` без плоского векторного глянца!).
 */
export function addRiversLayers(map, _beforeId) {
  map.addSource("vm-src-custom-rivers-lines", { type: "geojson", data: EMPTY_FC, maxzoom: 10, buffer: 64, tolerance: 0.25 });
  map.addSource("vm-src-river-draft",         { type: "geojson", data: EMPTY_FC, maxzoom: 10 });

  // Черновик рисования новой реки / притока / продления
  map.addLayer({
    id: "vm-river-draft-line",
    type: "line",
    source: "vm-src-river-draft",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#7bb6d4",
      "line-width": 2.8,
      "line-dasharray": [2.4, 1.5],
      "line-opacity": 0.92
    }
  });
  map.addLayer({
    id: "vm-river-draft-pts",
    type: "circle",
    source: "vm-src-river-draft",
    filter: ["==", ["geometry-type"], "Point"],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": 4.5,
      "circle-color": "#d4f0ff",
      "circle-stroke-color": "#0c2233",
      "circle-stroke-width": 1.5
    }
  });
}

/** Живые подписи ВСЕХ видимых рек (канонических и пользовательских) вдоль русла. */
export function addRiversLabelsLayer(map) {
  if (!map.getSource("vm-src-custom-rivers-lines")) return;
  map.addLayer({
    id: "vm-custom-rivers-labels",
    type: "symbol",
    source: "vm-src-custom-rivers-lines",
    filter: ["all", ["==", ["get", "showLabel"], true], ["<=", ["get", "minLabelZoom"], ["zoom"]]],
    minzoom: 4.7,
    layout: {
      visibility: "none",
      "symbol-placement": "line",
      "symbol-spacing": 280,
      "text-field": ["get", "name"],
      "text-font": ["Witcher Serif Italic"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.7, 11.0, 8.0, 14.2, 10.0, 16.5],
      "text-offset": [0, -0.82],
      "text-padding": 2,
      "text-max-angle": 46,
      "text-pitch-alignment": "viewport"
    },
    paint: {
      "text-color": "#c8e1f0",
      "text-halo-color": "rgba(9, 17, 25, 0.84)",
      "text-halo-width": 1.3,
      "text-halo-blur": 0.45
    }
  });
}

export function refreshRiversLayer(map, mapId = DEFAULT_MAP_ID) {
  const lineSrc = map?.getSource?.("vm-src-custom-rivers-lines");
  if (!lineSrc) return;

  const list = getVisibleRivers(mapId);
  if (lastUploadedRiversMap === map && lastUploadedRiversSig === cachedRiversSig) return;
  lastUploadedRiversMap = map;
  lastUploadedRiversSig = cachedRiversSig;

  if (!list.length) {
    lineSrc.setData(EMPTY_FC);
    for (const id of RIVER_ALL_LAYERS) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
    }
    return;
  }

  const lineFeats = [];
  for (const r of list) {
    // Обрезаем устьевой хвост реки в открытом море, чтобы подписи вроде «Понтар» не уплывали в залив поверх морских путей
    let baseCoords = r.coords;
    if (r.seaMouth && Array.isArray(baseCoords) && baseCoords.length > 4) {
      let end = baseCoords.length;
      while (end > 3 && probeTerrain(baseCoords[end - 1][0], baseCoords[end - 1][1]).land < 0.50) end--;
      if (end < baseCoords.length && end > 4) end = Math.max(3, end - 2);
      baseCoords = baseCoords.slice(0, end);
    }
    const lblChains = clipCoordsOutsideLakes(baseCoords, 1.04);
    for (let li = 0; li < lblChains.length; li++) {
      lineFeats.push({
        type: "Feature",
        properties: {
          id: li === 0 ? r.id : `${r.id}_l${li}`,
          name: r.ru,
          kind: r.kind,
          rank: r.rank,
          minZoom: r.minZoom,
          minLabelZoom: r.minLabelZoom,
          widthScale: r.widthScale,
          showLabel: r.showLabel !== false
        },
        geometry: { type: "LineString", coordinates: lblChains[li] }
      });
    }
  }

  lineSrc.setData({ type: "FeatureCollection", features: lineFeats });

  for (const id of RIVER_ALL_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
  }
}

/** Контроллер рисования новой реки, притока (branch) или продления (extend) ведущим с автоприлипанием к устьям! */
export function createRiverDrawer(map, onComplete, getMapId = () => DEFAULT_MAP_ID) {
  let pts = [];
  let draftMeta = null;

  function snappedPts() {
    if (!pts.length) return [];
    const mapId = typeof getMapId === "function" ? getMapId() : DEFAULT_MAP_ID;
    const out = pts.map(p => [...p]);
    const exId = draftMeta?.mode === "extend" ? draftMeta.parentRiver?.id : "";
    if (out.length >= 2) {
      if (draftMeta?.mode !== "extend") {
        const s0 = snapPointToRiver(out[0][0], out[0][1], mapId, 14, exId);
        if (s0) out[0] = s0.coord;
      }
      const sLast = snapPointToRiver(out[out.length - 1][0], out[out.length - 1][1], mapId, 14, exId);
      if (sLast) out[out.length - 1] = sLast.coord;
    }
    return out;
  }

  function sync() {
    const src = map.getSource("vm-src-river-draft");
    if (!src) return;
    const cur = snappedPts();
    const features = cur.map(p => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
    if (cur.length >= 2) {
      features.push({
        type: "Feature",
        properties: {},
        geometry: { type: "LineString", coordinates: smoothRiverCoords(cur, 7, { meander: draftMeta?.presetKind === "canal" ? 0 : 1.0 }) }
      });
    }
    src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
    const vis = features.length ? "visible" : "none";
    for (const id of ["vm-river-draft-line", "vm-river-draft-pts"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    }
  }

  return {
    startNew() {
      pts = [];
      draftMeta = { mode: "new" };
      sync();
    },
    startBranch(originCoord, parentRiver) {
      let anchor = originCoord ? [Number(originCoord[0].toFixed(4)), Number(originCoord[1].toFixed(4))] : null;
      const rc = parentRiver?.coords;
      if (anchor && Array.isArray(rc) && rc.length >= 2) {
        let best = anchor, bestD = Infinity;
        for (let i = 1; i < rc.length; i++) {
          const q = projectOnSeg(anchor, rc[i - 1], rc[i]);
          const d = haversineKm(anchor, q);
          if (d < bestD) { bestD = d; best = q; }
        }
        anchor = best;
      }
      pts = anchor ? [anchor] : [];
      const childKind = parentRiver?.kind === "wide" ? "river" : "stream";
      draftMeta = {
        mode: "branch",
        presetKind: childKind,
        presetColor: parentRiver?.color || "#183649",
        suggestedName: parentRiver?.ru ? `Приток (${parentRiver.ru})` : "Приток",
        parentRiver
      };
      sync();
    },
    startExtend(parentRiver, fromStart = false) {
      const base = parentRiver?.rawCoords || parentRiver?.coords || [];
      const anchor = fromStart ? base[0] : base[base.length - 1];
      pts = anchor ? [[Number(anchor[0].toFixed(4)), Number(anchor[1].toFixed(4))]] : [];
      draftMeta = {
        mode: "extend",
        presetKind: parentRiver?.kind || "river",
        parentRiver,
        fromStart
      };
      sync();
    },
    getMeta: () => draftMeta,
    addPoint(lng, lat) {
      pts.push([Number(lng.toFixed(4)), Number(lat.toFixed(4))]);
      sync();
      return pts.length;
    },
    undo() {
      const minKeep = (draftMeta?.mode === "extend" || draftMeta?.mode === "branch") ? 1 : 0;
      if (pts.length > minKeep) pts.pop();
      sync();
      return pts.length;
    },
    clear() { pts = []; draftMeta = null; sync(); },
    count: () => pts.length,
    finish() {
      if (pts.length < 2) {
        ui.notifications?.warn?.("Для реки нужно минимум 2 точки на карте.");
        return false;
      }
      const line = snappedPts();
      const meta = draftMeta;
      pts = [];
      draftMeta = null;
      sync();
      onComplete(line, meta);
      return true;
    }
  };
}

export { upsertCustomRiver, deleteCustomRiver, patchRiverOverride, resetRiverOverride };
