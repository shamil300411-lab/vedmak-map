/**
 * places.mjs — Живые 3/4-миниатюры поселений (16 архитектурных штампов + 10 гравёрных медальонов)
 * и векторная GPU SDF-типографика (Vedmak Display + алые буквицы KJV1611 + курсив Old Standard Italic).
 * Никакого растрового текста и вшитых зданий на тайлах: перенос, переименование, смена миниатюры,
 * скрытие и удаление работают одинаково для канонических и пользовательских поселений!
 */

import {
  MOD_ID, MOD_PATH, DEFAULT_MAP_ID, isGM, isVisibleToUser, sanitizeForUser, escHtml,
  getMapSlice, peekMapSlice, getStoreRevision, getPersonalPins, getPartyPins, getViewPrefs,
  patchPlaceOverride, upsertCustomPlace, deletePlace, upsertPersonalPin, upsertPartyPin, normalizeTomeUuids
} from "./store.mjs";
import { resolveEffectiveAtmosphere } from "./atmosphere.mjs";
import { isPointFoggedForUser } from "./fog.mjs";
import { loadWorldBundle, fetchCachedBuffer } from "./asset-cache.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };

export const TIER_LABELS = {
  1: "Столица / мегаполис",
  2: "Крупный город / крепость",
  3: "Город / замок / порт",
  4: "Деревня / посад / метка"
};

export const NAVAL_STAMPS = new Set([
  "ship_nilfgaard_galleon",
  "ship_skellige_longship",
  "ship_northern_cog",
  "sea_monster_kraken"
]);

const HARBOR_STAMPS = new Set([
  "port_harbor", "skellige_hold", "kovir_venice", "ofir_port_bazaar", "med_pier",
  "city_blaviken", "city_gors_velen", "city_cidaris", "city_kerack", "city_roggeveen",
  "city_inis_porhoet", "city_faroe", "city_attre", "city_tonnerre", "city_baccala",
  "city_castell_graupian", "city_spice_harbor", "city_silk_haven", "city_east_strait_port", "city_bremervoord"
]);

let canonicalPlaces = [];
let labelsData = null;
let stampsCatalog = [];
let stampsCatalogById = new Map();
let terrainProbe = null;
const loadedCustomImagesByMap = new WeakMap();

function decodeProbeChannel(raw, expectedLen) {
  if (!raw) return null;
  if (typeof raw === "string") {
    const bin = atob(raw);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.length === expectedLen ? out : null;
  }
  if (Array.isArray(raw) && raw.length === expectedLen) {
    return Uint8Array.from(raw);
  }
  return null;
}

function parseTerrainProbe(raw) {
  if (!raw || !Array.isArray(raw.bounds) || raw.bounds.length < 4) return null;
  const w = Number(raw.w) || 0;
  const h = Number(raw.h) || 0;
  const len = w * h;
  if (!len) return null;
  const mtn = decodeProbeChannel(raw.mtn, len);
  const rawMtn = decodeProbeChannel(raw.rawMtn, len) ?? mtn;
  const land = decodeProbeChannel(raw.land, len);
  const arid = decodeProbeChannel(raw.arid, len);
  if (!mtn || !land || !arid) return null;
  return { bounds: raw.bounds.map(Number), w, h, mtn, rawMtn, land, arid };
}

/** Быстрая билинейная выборка рельефа и биомов Континента (0..1): { mtn, rawMtn, land, arid }. */
export function probeTerrain(lng, lat) {
  const x = Number(lng), y = Number(lat);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { mtn: 0, rawMtn: 0, land: 1, arid: 0 };
  }
  if (!terrainProbe) {
    return { mtn: 0, rawMtn: 0, land: 1, arid: 0 };
  }
  const { bounds, w, h, mtn, rawMtn, land, arid } = terrainProbe;
  const [lng0, lat0, lng1, lat1] = bounds;
  if (x < lng0 || x > lng1 || y < lat0 || y > lat1) {
    return { mtn: 0, rawMtn: 0, land: 0, arid: 0 };
  }
  const gx = Math.max(0, Math.min(w - 1, ((x - lng0) / (lng1 - lng0)) * (w - 1)));
  const gy = Math.max(0, Math.min(h - 1, ((lat1 - y) / (lat1 - lat0)) * (h - 1)));
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const tx = gx - x0, ty = gy - y0;
  const i00 = y0 * w + x0, i10 = y0 * w + x1, i01 = y1 * w + x0, i11 = y1 * w + x1;
  const bilerp = ch => (
    ch[i00] * (1 - tx) * (1 - ty) +
    ch[i10] * tx * (1 - ty) +
    ch[i01] * (1 - tx) * ty +
    ch[i11] * tx * ty
  ) / 255;
  return {
    mtn: bilerp(mtn),
    rawMtn: bilerp(rawMtn),
    land: bilerp(land),
    arid: bilerp(arid)
  };
}

/** Сверхбыстрая выборка только `land` (0..1) без аллокации JS-объекта (для горячих циклов `terrain-paint.mjs`!). */
export function probeLandFast(lng, lat) {
  if (!terrainProbe) return 1;
  const { bounds, w, h, land } = terrainProbe;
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

export function getTerrainProbeMeta() {
  return {
    loaded: !!terrainProbe,
    w: terrainProbe?.w ?? 0,
    h: terrainProbe?.h ?? 0,
    bounds: terrainProbe?.bounds ?? null
  };
}

/** Возвращает компактный read-only снимок маски суши/гор для передачи в Web Worker (`terrain-worker.mjs`). */
export function getTerrainProbeSnapshot() {
  if (!terrainProbe) return null;
  return {
    bounds: terrainProbe.bounds,
    w: terrainProbe.w,
    h: terrainProbe.h,
    land: terrainProbe.land,
    mtn: terrainProbe.mtn
  };
}

// ======================= КАНОНИЧЕСКИЕ БИОМЫ КОНТИНЕНТА (1-в-1 с 01_build_geo.py) =======================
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
    const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

export const CANON_SWAMP_POLYS_RAW = [
  // Кривоуховы топи (Велен)
  [[-4.62, 8.68], [-3.85, 8.82], [-3.02, 8.74], [-2.88, 8.12], [-3.65, 7.82], [-4.55, 7.98]],
  // Плавни дельты Понтара
  [[-5.55, 9.48], [-4.42, 9.52], [-4.32, 9.02], [-5.28, 9.05]],
  // Болота Вызимы (Вызимские топи)
  [[-3.18, 9.68], [-2.02, 9.72], [-1.92, 9.18], [-2.95, 9.05]],
  // Топи Ангрена и Йсгит
  [[-0.32, 6.22], [1.15, 6.32], [2.25, 6.18], [2.48, 4.95], [1.15, 4.55], [-0.38, 5.25]],
  // Плавни низовья Яруги (Содден и Бругге)
  [[-4.35, 4.78], [-2.45, 5.32], [-1.05, 5.40], [-0.98, 4.65], [-2.85, 4.18], [-4.48, 4.25]],
  // Переплютские топи (Эббинг)
  [[-4.72, -3.88], [-2.68, -4.02], [-2.28, -5.45], [-3.85, -5.78], [-4.82, -4.92]],
  // Прибрежные топи устья Буины
  [[-5.75, 12.65], [-4.55, 12.68], [-4.45, 11.95], [-5.62, 11.98]]
];
const CANON_SWAMP_POLYS = CANON_SWAMP_POLYS_RAW.map(prepPoly);

const CANON_TOUSSAINT_POLYS = [
  // Долина Туссента
  [[1.62, 2.55], [2.95, 2.78], [4.55, 2.42], [4.78, 0.95], [3.75, 0.28], [2.15, 0.35], [1.52, 1.15]],
  // Дол Блатанна
  [[3.30, 10.95], [5.20, 11.00], [5.30, 9.95], [3.45, 9.95]]
].map(prepPoly);

const CANON_FOREST_POLYS = [
  // Брокилон
  [[-5.15, 6.70], [-3.85, 6.65], [-2.95, 5.95], [-3.25, 5.25], [-4.40, 5.15], [-5.20, 5.90]],
  // Северные леса Каэдвена
  [[0.30, 15.80], [5.90, 15.70], [6.00, 11.40], [0.20, 11.50]],
  // Леса Ковира и Хенгфорса
  [[-6.20, 15.80], [-0.10, 15.80], [-0.40, 12.60], [-5.60, 12.80]]
].map(prepPoly);

export function isPointInCanonSwamp(lng, lat) {
  const x = Number(lng), y = Number(lat);
  for (let i = 0; i < CANON_SWAMP_POLYS.length; i++) {
    if (pointInPrepPoly(x, y, CANON_SWAMP_POLYS[i])) return true;
  }
  return false;
}

export function isPointInToussaint(lng, lat) {
  const x = Number(lng), y = Number(lat);
  for (let i = 0; i < CANON_TOUSSAINT_POLYS.length; i++) {
    if (pointInPrepPoly(x, y, CANON_TOUSSAINT_POLYS[i])) return true;
  }
  return false;
}

function isSnowyAlpineRegion(x, y) {
  // Драконьи и Пустельжьи горы (север)
  if (y >= 11.4 && x >= -12.6 && x <= 6.8) return true;
  // Синие горы
  if (y >= 9.0 && y <= 16.2 && x >= 4.0 && x <= 7.0) return true;
  // Горы Амелл, Горгона и подкова Туссента
  if (y >= -0.1 && y <= 3.7 && x >= -3.4 && x <= 5.5) return true;
  // Хребет Ард Скеллига
  if (y >= 2.2 && y <= 3.7 && x >= -8.7 && x <= -7.5) return true;
  return false;
}

/**
 * Классифицирует природное окружение точки Континента для адаптации дорог, мостов, рек и цоколей:
 * `"alpine_snow" | "mountain" | "swamp" | "arid" | "foothill" | "toussaint" | "forest" | "low"`.
 */
export function classifyLandscapeEnv(lng, lat, kind = "road") {
  const x = Number(lng), y = Number(lat);
  const pr = probeTerrain(x, y);
  const mv = Math.max(pr.mtn, pr.rawMtn * 0.85);
  if (mv >= 0.36 && pr.arid < 0.22 && isSnowyAlpineRegion(x, y)) return "alpine_snow";
  if (mv >= 0.28 || (kind === "pass" && mv >= 0.17)) return "mountain";
  if (isPointInCanonSwamp(x, y)) return "swamp";
  if (pr.arid >= 0.24) return "arid";
  if (mv >= 0.13) return "foothill";
  if (isPointInToussaint(x, y)) return "toussaint";
  for (let i = 0; i < CANON_FOREST_POLYS.length; i++) {
    if (pointInPrepPoly(x, y, CANON_FOREST_POLYS[i])) return "forest";
  }
  return "low";
}

let placesAssetsPromise = null;
let stampsAtlasMeta = null;
let stampsAtlasHdMeta = null;
let stampsAtlasObjUrl = null;
let stampsAtlasHdObjUrl = null;
let stampsAtlasBufPromise = null;
let stampsAtlasHdBufPromise = null;
const STAMPS_ATLAS_URL = `${MOD_PATH}/assets/stamps/atlas.webp?v=9`;
const STAMPS_ATLAS_HD_URL = `${MOD_PATH}/assets/stamps/atlas_hd.webp?v=9`;

function fetchStampsAtlasBlob(url, priority, isHd) {
  const existing = isHd ? stampsAtlasHdBufPromise : stampsAtlasBufPromise;
  if (existing) return existing;
  const p = fetchCachedBuffer(url, { contentType: "image/webp", priority })
    .then(buf => {
      if (!buf) {
        if (isHd) stampsAtlasHdBufPromise = null;
        else stampsAtlasBufPromise = null;
        return null;
      }
      const blob = new Blob([buf], { type: "image/webp" });
      if (isHd) {
        if (!stampsAtlasHdObjUrl) stampsAtlasHdObjUrl = URL.createObjectURL(blob);
      } else {
        if (!stampsAtlasObjUrl) stampsAtlasObjUrl = URL.createObjectURL(blob);
      }
      return blob;
    })
    .catch(() => {
      if (isHd) stampsAtlasHdBufPromise = null;
      else stampsAtlasBufPromise = null;
      return null;
    });
  if (isHd) stampsAtlasHdBufPromise = p;
  else stampsAtlasBufPromise = p;
  return p;
}

/** Возвращает метаданные CSS-спрайта для штампа из закэшированного атласа (0 лишних HTTP-запросов!) или null. */
export function getStampSprite(stampId, customImg = "") {
  if (customImg || !stampId) return null;
  const hdRect = stampsAtlasHdObjUrl ? stampsAtlasHdMeta?.rects?.[stampId] : null;
  if (hdRect && stampsAtlasHdMeta.w && stampsAtlasHdMeta.h) {
    return {
      url: stampsAtlasHdObjUrl,
      x: hdRect[0], y: hdRect[1], w: hdRect[2], h: hdRect[3],
      sheetW: stampsAtlasHdMeta.w, sheetH: stampsAtlasHdMeta.h
    };
  }
  const baseRect = stampsAtlasObjUrl ? stampsAtlasMeta?.rects?.[stampId] : null;
  if (baseRect && stampsAtlasMeta.w && stampsAtlasMeta.h) {
    return {
      url: stampsAtlasObjUrl,
      x: baseRect[0], y: baseRect[1], w: baseRect[2], h: baseRect[3],
      sheetW: stampsAtlasMeta.w, sheetH: stampsAtlasMeta.h
    };
  }
  return null;
}

/** Строит inline CSS для рендера ячейки спрайт-атласа (независимо от размера контейнера!). */
export function atlasSpriteStyle(sp) {
  if (!sp) return "";
  const bgW = (sp.sheetW / sp.w) * 100;
  const bgH = (sp.sheetH / sp.h) * 100;
  const posX = sp.sheetW > sp.w ? (sp.x / (sp.sheetW - sp.w)) * 100 : 0;
  const posY = sp.sheetH > sp.h ? (sp.y / (sp.sheetH - sp.h)) * 100 : 0;
  return `background-image:url('${sp.url}');background-size:${bgW.toFixed(4)}% ${bgH.toFixed(4)}%;background-position:${posX.toFixed(4)}% ${posY.toFixed(4)}%`;
}

/** Есть ли загруженные метаданные обоих/базового атласов штампов для CSS-спрайтов. */
export function hasStampAtlasMeta() {
  return !!(stampsAtlasMeta?.rects);
}

/** Прогревает ObjectURL обоих атласов штампов из IDB/сети (1–2 запроса вместо 173 в пикере ГМ!). */
export async function ensureStampAtlasUrls({ needHd = true } = {}) {
  const tasks = [];
  if (stampsAtlasMeta?.rects && !stampsAtlasObjUrl) {
    tasks.push(fetchStampsAtlasBlob(STAMPS_ATLAS_URL, "high", false));
  }
  if (needHd && stampsAtlasHdMeta?.rects && !stampsAtlasHdObjUrl) {
    tasks.push(fetchStampsAtlasBlob(STAMPS_ATLAS_HD_URL, "high", true));
  }
  if (tasks.length) await Promise.all(tasks);
  return { base: !!stampsAtlasObjUrl, hd: !!stampsAtlasHdObjUrl };
}
export async function loadPlacesAssets() {
  if (placesAssetsPromise) return placesAssetsPromise;
  placesAssetsPromise = (async () => {
    const bundle = await loadWorldBundle();
    if (bundle) {
      canonicalPlaces = Array.isArray(bundle.places) ? bundle.places : [];
      labelsData = bundle.labels || { rivers: [], lakes: [], seas: [], landforms: [] };
      stampsCatalog = Array.isArray(bundle.stampsCatalog) ? bundle.stampsCatalog : [];
      stampsCatalogById = new Map(stampsCatalog.map(s => [s.id, s]));
      terrainProbe = parseTerrainProbe(bundle.terrainProbe);
      stampsAtlasMeta = bundle.stampsAtlas || null;
      stampsAtlasHdMeta = bundle.stampsAtlasHd || null;
      return { canonicalPlaces, labelsData, stampsCatalog, terrainProbe };
    }
    const [pl, lbl, cat, prb] = await Promise.all([
      fetch(`${MOD_PATH}/data/places_1272.json`, { cache: "force-cache" }).then(r => r.json()).catch(() => []),
      fetch(`${MOD_PATH}/data/labels.json`, { cache: "force-cache" }).then(r => r.json()).catch(() => ({ rivers: [], lakes: [], seas: [], landforms: [] })),
      fetch(`${MOD_PATH}/assets/stamps/catalog.json`, { cache: "force-cache" }).then(r => r.json()).catch(() => []),
      fetch(`${MOD_PATH}/data/terrain_probe.json`, { cache: "force-cache" }).then(r => r.json()).catch(() => null)
    ]);
    canonicalPlaces = Array.isArray(pl) ? pl : [];
    labelsData = lbl || { rivers: [], lakes: [], seas: [], landforms: [] };
    stampsCatalog = Array.isArray(cat) ? cat : [];
    stampsCatalogById = new Map(stampsCatalog.map(s => [s.id, s]));
    terrainProbe = parseTerrainProbe(prb);
    return { canonicalPlaces, labelsData, stampsCatalog, terrainProbe };
  })();
  return placesAssetsPromise;
}

export function getStampsCatalog() {
  return stampsCatalog;
}

export function getLabelsData() {
  return labelsData || { rivers: [], lakes: [], seas: [], landforms: [] };
}

export function stampUrl(stampId, customImg = "") {
  if (customImg) return customImg;
  const item = stampsCatalogById.get(stampId);
  return `${MOD_PATH}/assets/stamps/${item ? item.file : "town_fortified.webp"}`;
}

/** Загружает изображение в MapLibre с pixelRatio=2 через force-cache и фоновый createImageBitmap (0 ETag-задержек!). */
async function loadImg(map, id, url, pixelRatio = 2, signal = null) {
  if (!map || !map.style || signal?.aborted || map.hasImage(id)) return;
  try {
    if (typeof createImageBitmap === "function") {
      const resp = await fetch(url, { cache: "force-cache", ...(signal ? { signal } : {}) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      if (signal?.aborted || !map.style) return;
      const bmp = await createImageBitmap(blob);
      try {
        if (!signal?.aborted && map.style && !map.hasImage(id)) map.addImage(id, bmp, { pixelRatio });
      } finally {
        bmp.close?.();
      }
      return;
    }
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    if (!signal?.aborted && map.style && !map.hasImage(id)) map.addImage(id, img, { pixelRatio });
  } catch (err) {
    if (err?.name === "AbortError" || signal?.aborted || !map?.style) return;
    console.warn(`vedmak-map | stamp load failed (${id}):`, err);
  }
}

function fillPoly(g, pts, fill, stroke = null, lw = 1.2) {
  g.beginPath();
  g.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
  g.closePath();
  if (fill) { g.fillStyle = fill; g.fill(); }
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = lw; g.lineJoin = "round"; g.stroke(); }
}

function drawEllipticalShadow(g, cx, cy, rx, ry, innerCol, midCol) {
  g.save();
  g.translate(cx, cy);
  g.scale(rx, ry);
  const grd = g.createRadialGradient(0, 0, 0.08, 0, 0, 1.0);
  grd.addColorStop(0.0, innerCol);
  grd.addColorStop(0.58, midCol);
  grd.addColorStop(1.0, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.beginPath();
  g.arc(0, 0, 1.0, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/**
 * Рисует органичное, мягко растушёванное основание-подложку (0 жёстких круглых «подставок» или векторных шестиугольников!):
 * здания естественно врастают в землю, скалу, гавань или песок с той же СЗ→ЮВ тенью, что у 3/4-гор и 3/4-деревьев!
 */
function drawOrganicPatch(g, cx, cy, rx, ry, seed, colorStops) {
  g.save();
  g.translate(cx, cy);
  g.beginPath();
  const N = 28;
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const wob = 1.0 + 0.12 * Math.sin(a * 3 + seed) + 0.08 * Math.cos(a * 5 - seed * 1.7) + 0.05 * Math.sin(a * 7 + seed * 0.6);
    const x = Math.cos(a) * rx * wob;
    const y = Math.sin(a) * ry * wob;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath();
  g.scale(rx * 1.15, ry * 1.15);
  const grd = g.createRadialGradient(-0.15, -0.15, 0.06, 0, 0, 1.0);
  for (const [stop, col] of colorStops) grd.addColorStop(stop, col);
  g.fillStyle = grd;
  g.fill();
  g.restore();
}

function registerProceduralPlinths(map) {
  const S = 288;
  const sc = S / 144;
  const cx = 72 * sc, cy = 56 * sc;

  const makePlinth = (id, drawFn) => {
    if (map.hasImage(id)) return;
    const cv = document.createElement("canvas");
    cv.width = S;
    cv.height = S;
    const g = cv.getContext("2d");
    g.save();
    g.scale(sc, sc);
    drawFn(g);
    g.restore();
    map.addImage(id, g.getImageData(0, 0, S, S), { pixelRatio: 4 });
  };

  const lx = 72, ly = 56;

  // 1. plinth_alpine — мягкий выветренный гранитный уступ + ЮВ-тень склона (без угловатой коробки!)
  makePlinth("plinth_alpine", g => {
    drawEllipticalShadow(g, lx + 10, ly + 11, 56, 19, "rgba(7, 11, 17, 0.54)", "rgba(9, 14, 21, 0.22)");
    drawOrganicPatch(g, lx, ly + 2, 50, 16, 1.3, [
      [0.0, "rgba(104, 108, 112, 0.50)"],
      [0.52, "rgba(78, 82, 88, 0.32)"],
      [0.82, "rgba(48, 52, 60, 0.12)"],
      [1.0, "rgba(32, 36, 44, 0)"]
    ]);
    drawOrganicPatch(g, lx - 6, ly - 2, 33, 10, 2.7, [
      [0.0, "rgba(154, 152, 144, 0.34)"],
      [0.62, "rgba(124, 122, 116, 0.14)"],
      [1.0, "rgba(100, 100, 96, 0)"]
    ]);
    drawEllipticalShadow(g, lx + 1, ly + 1, 37, 10, "rgba(9, 13, 19, 0.58)", "rgba(11, 15, 22, 0.22)");
  });

  // 2. plinth_arid — мягкий выдутый песчаниковый шлейф и тёплая знойная ЮВ-тень
  makePlinth("plinth_arid", g => {
    drawEllipticalShadow(g, lx + 9, ly + 10, 54, 18, "rgba(30, 20, 12, 0.46)", "rgba(34, 23, 14, 0.16)");
    drawOrganicPatch(g, lx, ly + 3, 52, 17, 3.1, [
      [0.0, "rgba(164, 136, 94, 0.44)"],
      [0.55, "rgba(142, 114, 78, 0.22)"],
      [1.0, "rgba(120, 94, 62, 0)"]
    ]);
    drawEllipticalShadow(g, lx + 1, ly + 1, 36, 10, "rgba(26, 17, 10, 0.54)", "rgba(30, 19, 11, 0.18)");
  });

  // 3. plinth_harbor — мягкий прибрежный каменный мол с тёмным отражением в воде гавани
  makePlinth("plinth_harbor", g => {
    drawEllipticalShadow(g, lx + 6, ly + 12, 54, 18, "rgba(7, 16, 24, 0.50)", "rgba(9, 21, 30, 0.20)");
    drawOrganicPatch(g, lx, ly + 2, 46, 14.5, 4.4, [
      [0.0, "rgba(118, 116, 108, 0.44)"],
      [0.55, "rgba(84, 86, 84, 0.26)"],
      [1.0, "rgba(50, 56, 62, 0)"]
    ]);
    drawEllipticalShadow(g, lx + 1, ly + 1, 36, 10, "rgba(9, 15, 21, 0.54)", "rgba(11, 18, 25, 0.20)");
  });

  // 4. plinth_earth — органичная утоптанная земляная опушка и мягкая СЗ→ЮВ тень (1-в-1 с лесом и травой!)
  makePlinth("plinth_earth", g => {
    drawOrganicPatch(g, lx, ly + 3, 53, 18, 5.2, [
      [0.0, "rgba(116, 104, 80, 0.36)"],
      [0.52, "rgba(96, 88, 68, 0.20)"],
      [0.82, "rgba(74, 72, 56, 0.07)"],
      [1.0, "rgba(60, 62, 48, 0)"]
    ]);
    drawEllipticalShadow(g, lx + 9, ly + 9, 48, 15, "rgba(8, 13, 18, 0.42)", "rgba(10, 15, 20, 0.16)");
    drawEllipticalShadow(g, lx + 1, ly + 1, 36, 10, "rgba(10, 14, 18, 0.54)", "rgba(12, 16, 20, 0.20)");
  });

  // 5. plinth_swamp — влажная мшисто-торфяная кочка в топях Велена/Вызимы/Ангрена
  makePlinth("plinth_swamp", g => {
    drawOrganicPatch(g, lx, ly + 3, 54, 18, 6.4, [
      [0.0, "rgba(38, 42, 28, 0.52)"],
      [0.54, "rgba(24, 32, 22, 0.32)"],
      [0.84, "rgba(16, 24, 18, 0.12)"],
      [1.0, "rgba(12, 20, 16, 0)"]
    ]);
    drawEllipticalShadow(g, lx + 8, ly + 9, 48, 15, "rgba(7, 12, 10, 0.48)", "rgba(9, 15, 13, 0.18)");
    drawEllipticalShadow(g, lx + 1, ly + 1, 36, 10, "rgba(8, 12, 10, 0.58)", "rgba(10, 14, 12, 0.22)");
  });

  // 6. plinth_toussaint — тёплый золотисто-оливковый виноградный двор Туссента и Дол Блатанны
  makePlinth("plinth_toussaint", g => {
    drawOrganicPatch(g, lx, ly + 3, 54, 18, 7.1, [
      [0.0, "rgba(138, 128, 88, 0.34)"],
      [0.54, "rgba(114, 108, 72, 0.18)"],
      [0.84, "rgba(88, 88, 56, 0.07)"],
      [1.0, "rgba(74, 78, 48, 0)"]
    ]);
    drawEllipticalShadow(g, lx + 9, ly + 9, 48, 15, "rgba(16, 20, 12, 0.40)", "rgba(18, 22, 14, 0.15)");
    drawEllipticalShadow(g, lx + 1, ly + 1, 36, 10, "rgba(16, 18, 12, 0.52)", "rgba(18, 20, 14, 0.18)");
  });
}

let stampWorkCv = null;
let stampWorkCtx = null;

/**
 * Деликатно «вживляет» основание штампа в землю (лёгкое контактное AO по самому низу стен).
 * Для предзапечённых атласов (`harmonized: true`) вообще не вызывается (0 мс на старте, 0 МБ кэша!);
 * используется только как fallback для кастомных/отдельных иконок.
 */
function harmonizeStampBitmap(srcBmp, id) {
  const isMed = id.startsWith("med_") || id === "_glade";
  if (isMed) return srcBmp;
  try {
    const w = srcBmp.width || 288;
    const h = srcBmp.height || 288;
    if (!stampWorkCv || stampWorkCv.width !== w || stampWorkCv.height !== h) {
      stampWorkCv = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : document.createElement("canvas");
      stampWorkCv.width = w;
      stampWorkCv.height = h;
      stampWorkCtx = stampWorkCv.getContext("2d", { willReadFrequently: true });
    }
    const g = stampWorkCtx;
    g.clearRect(0, 0, w, h);
    g.drawImage(srcBmp, 0, 0, w, h);
    const img = g.getImageData(0, 0, w, h);
    const d = img.data;

    // Находим нижнюю границу непрозрачного цоколя по каждому столбцу (исключая полупрозрачную тень)
    const colBottom = new Int16Array(w).fill(-1);
    for (let x = 0; x < w; x++) {
      for (let y = h - 1; y >= 0; y--) {
        if (d[((y * w + x) << 2) + 3] >= 165) { colBottom[x] = y; break; }
      }
    }

    const aoBand = Math.max(8, Math.round(h * 0.055));
    const invBand = 1 / aoBand;
    for (let x = 0; x < w; x++) {
      const botY = colBottom[x];
      if (botY < 0) continue;
      const yStart = Math.max(0, botY - aoBand);
      for (let y = yStart; y <= botY; y++) {
        const i = (y * w + x) << 2;
        const a = d[i + 3];
        if (a < 24) continue;
        const ft = 1 - (botY - y) * invBand;
        const ao = ft * ft * 0.22;
        d[i]     = (d[i] * (1 - ao) + 28 * ao + 0.5) | 0;
        d[i + 1] = (d[i + 1] * (1 - ao) + 32 * ao + 0.5) | 0;
        d[i + 2] = (d[i + 2] * (1 - ao) + 26 * ao + 0.5) | 0;
      }
    }
    return img;
  } catch {
    return srcBmp;
  }
}

export function resolvePlacePlinth(p) {
  const stamp = p.stamp || "town_fortified";
  const isNaval = !!p.naval || NAVAL_STAMPS.has(stamp);
  if (isNaval) return "";
  const pr = probeTerrain(p.lng, p.lat);
  if (HARBOR_STAMPS.has(stamp)) return "plinth_harbor";
  if (pr.rawMtn > 0.16 || pr.mtn > 0.34 || stamp === "dwarven_hold") return "plinth_alpine";
  if (pr.arid > 0.35 || stamp === "witcher_school_desert" || stamp === "zerrikania_citadel" || stamp === "oasis_ofir") return "plinth_arid";
  if (stamp === "swamp_shrine" || isPointInCanonSwamp(p.lng, p.lat)) return "plinth_swamp";
  if (pr.land >= 0.05 && pr.land <= 0.58) return "plinth_harbor";
  if (isPointInToussaint(p.lng, p.lat)) return "plinth_toussaint";
  return "plinth_earth";
}

/**
 * Регистрирует 5 гравёрных стратегических значков поселений (128×128 @4x = 32×32 CSS px) для обзорного масштаба z=4..6.5:
 *  - vm_sigil_capital: золотая 8-лучевая звезда-цитадель с ало-обсидиановой эмалью (столицы / мегаполисы)
 *  - vm_sigil_city:    восьмигранный бронзовый бастионный медальон (крупные города)
 *  - vm_sigil_fort:    стально-латунный ромб-бастион (крепости, замки, школы ведьмаков, башни магов)
 *  - vm_sigil_town:    изящный гравёрный круг с латунным ободком (города, порты, посады)
 *  - vm_sigil_village: компактная антикварная точка с тёмной обводкой (деревни и хутора)
 */
function registerStrategicMarkers(map) {
  const S = 128;
  const c = S * 0.5;
  const makeSigil = (id, drawFn) => {
    if (map.hasImage(id)) return;
    const cv = document.createElement("canvas");
    cv.width = S;
    cv.height = S;
    const g = cv.getContext("2d");
    drawFn(g);
    map.addImage(id, g.getImageData(0, 0, S, S), { pixelRatio: 4 });
  };

  const drawStar = (g, cx, cy, pts, rOut, rIn, rot = -Math.PI / 2) => {
    g.beginPath();
    for (let i = 0; i < pts * 2; i++) {
      const a = rot + (i * Math.PI) / pts;
      const r = (i & 1) === 0 ? rOut : rIn;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  };

  const drawPoly = (g, cx, cy, sides, r, rot = -Math.PI / 2) => {
    g.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rot + (i * Math.PI * 2) / sides;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  };

  // 1. Столица (tier 1) — золотая восьмилучевая звезда-цитадель с алым ядром
  makeSigil("vm_sigil_capital", g => {
    drawEllipticalShadow(g, c + 3, c + 6, 48, 44, "rgba(4, 7, 12, 0.72)", "rgba(5, 9, 15, 0.28)");
    // Тёмный чеканный контур звезды
    drawStar(g, c, c, 8, 50, 35);
    g.fillStyle = "#12151a";
    g.fill();
    // Кованое состаренное золото
    const grd = g.createLinearGradient(c - 42, c - 42, c + 42, c + 42);
    grd.addColorStop(0.0, "#f4d88c");
    grd.addColorStop(0.45, "#cfa24c");
    grd.addColorStop(1.0, "#7c5822");
    drawStar(g, c, c, 8, 44, 30);
    g.fillStyle = grd;
    g.fill();
    // Внутренний тёмный медальон
    g.beginPath();
    g.arc(c, c, 25, 0, Math.PI * 2);
    g.fillStyle = "#16181e";
    g.fill();
    // Глубокая киноварь внутри
    const rub = g.createRadialGradient(c - 5, c - 5, 2, c, c, 20);
    rub.addColorStop(0.0, "#b83c32");
    rub.addColorStop(0.65, "#6e1c18");
    rub.addColorStop(1.0, "#380d0c");
    g.beginPath();
    g.arc(c, c, 19.5, 0, Math.PI * 2);
    g.fillStyle = rub;
    g.fill();
    // Золотой ромб-корона в центре
    drawPoly(g, c, c, 4, 10.5);
    g.fillStyle = "#f7df9c";
    g.fill();
  });

  // 2. Крупный город (tier 2) — восьмигранный бронзово-латунный щиток
  makeSigil("vm_sigil_city", g => {
    drawEllipticalShadow(g, c + 2.5, c + 5, 40, 36, "rgba(4, 7, 12, 0.68)", "rgba(5, 9, 15, 0.24)");
    drawPoly(g, c, c, 8, 40, Math.PI / 8);
    g.fillStyle = "#12161c";
    g.fill();
    const grd = g.createLinearGradient(c - 32, c - 32, c + 32, c + 32);
    grd.addColorStop(0.0, "#e2d0a2");
    grd.addColorStop(0.5, "#b39660");
    grd.addColorStop(1.0, "#6c5632");
    drawPoly(g, c, c, 8, 34, Math.PI / 8);
    g.fillStyle = grd;
    g.fill();
    g.beginPath();
    g.arc(c, c, 21, 0, Math.PI * 2);
    g.fillStyle = "#1b1f26";
    g.fill();
    g.beginPath();
    g.arc(c, c, 10.5, 0, Math.PI * 2);
    g.fillStyle = "#e6d6b0";
    g.fill();
  });

  // 3. Крепость / замок / школа ведьмаков — воронёный стальной ромб с латунной гранью
  makeSigil("vm_sigil_fort", g => {
    drawEllipticalShadow(g, c + 2.5, c + 5, 42, 38, "rgba(4, 7, 12, 0.68)", "rgba(5, 9, 15, 0.24)");
    drawPoly(g, c, c, 4, 44);
    g.fillStyle = "#10141a";
    g.fill();
    const grd = g.createLinearGradient(c - 34, c - 34, c + 34, c + 34);
    grd.addColorStop(0.0, "#d4d8de");
    grd.addColorStop(0.5, "#8b929e");
    grd.addColorStop(1.0, "#464c56");
    drawPoly(g, c, c, 4, 37);
    g.fillStyle = grd;
    g.fill();
    drawPoly(g, c, c, 4, 22);
    g.fillStyle = "#1c2028";
    g.fill();
    drawPoly(g, c, c, 4, 10.5);
    g.fillStyle = "#dfc17c";
    g.fill();
  });

  // 4. Город / порт / посад (tier 3) — тонкий гравёрный круг
  makeSigil("vm_sigil_town", g => {
    drawEllipticalShadow(g, c + 2, c + 4, 32, 29, "rgba(4, 7, 12, 0.62)", "rgba(5, 9, 15, 0.20)");
    g.beginPath();
    g.arc(c, c, 31, 0, Math.PI * 2);
    g.fillStyle = "#13171d";
    g.fill();
    const grd = g.createLinearGradient(c - 22, c - 22, c + 22, c + 22);
    grd.addColorStop(0.0, "#dfd2b4");
    grd.addColorStop(1.0, "#8f7d58");
    g.beginPath();
    g.arc(c, c, 25, 0, Math.PI * 2);
    g.fillStyle = grd;
    g.fill();
    g.beginPath();
    g.arc(c, c, 13, 0, Math.PI * 2);
    g.fillStyle = "#20242c";
    g.fill();
    g.beginPath();
    g.arc(c, c, 6, 0, Math.PI * 2);
    g.fillStyle = "#e6dbc0";
    g.fill();
  });

  // 5. Деревня / хутор (tier 4) — деликатная антикварная точка
  makeSigil("vm_sigil_village", g => {
    drawEllipticalShadow(g, c + 1.5, c + 3, 24, 22, "rgba(4, 7, 12, 0.56)", "rgba(5, 9, 15, 0.18)");
    g.beginPath();
    g.arc(c, c, 23, 0, Math.PI * 2);
    g.fillStyle = "#14181e";
    g.fill();
    g.beginPath();
    g.arc(c, c, 16, 0, Math.PI * 2);
    g.fillStyle = "#cfc3a6";
    g.fill();
    g.beginPath();
    g.arc(c, c, 6, 0, Math.PI * 2);
    g.fillStyle = "#3c362a";
    g.fill();
  });
}

const FORT_SIGIL_STAMPS = new Set([
  "witcher_keep", "witcher_school_desert", "dwarven_hold", "skellige_hold",
  "fort_border", "nilfgaard_castle", "mage_tower", "ruins_battle", "camp_military", "camp_bandit",
  "city_stygga", "city_haern_caduch", "city_kaer_seren", "city_dinas_marv", "city_manticore_keep",
  "city_fire_citadel", "city_elskerdeg", "city_drakenborg", "city_ban_ard", "city_vergen",
  "city_assengard", "city_thurn", "city_salm", "city_tarnhann", "city_narok", "city_leyda",
  "city_bialy_most", "city_rosberg", "city_hagge", "city_scala", "city_nastrog", "city_rozrog",
  "city_vidort", "city_kaer_muire", "city_tigg", "city_rhys_rhun", "city_pomerol",
  "city_tesham_mutna", "city_sarda", "city_darn_rowan", "city_sand_riders_fort",
  "city_varburg", "city_mayena", "city_spalla", "city_bodrog", "city_armerya"
]);

let hdStampsUpgradeMap = null;
let hdStampsUpgradePromise = null;

/** Мгновенная (0 байт по сети, ~2 мс) регистрация обзорных значков, цоколей и хитбоксов для старта на z=5.0! */
export function registerInstantPlaceSprites(map) {
  registerProceduralPlinths(map);
  registerStrategicMarkers(map);
  if (!map.hasImage("vm_bldg_guard")) {
    map.addImage("vm_bldg_guard", { width: 46, height: 36, data: new Uint8Array(46 * 36 * 4) }, { pixelRatio: 1 });
  }
}

/** Освобождает ссылки на уничтоженный экземпляр MapLibre при разборе/смене карты. */
export function unbindPlacesMap(map) {
  if (map) loadedCustomImagesByMap.delete(map);
  if (!map || lastUploadedPlacesMap === map) {
    lastUploadedPlacesMap = null;
    lastUploadedPlacesSig = "";
  }
  if (!map || hdStampsUpgradeMap === map) {
    hdStampsUpgradeMap = null;
    hdStampsUpgradePromise = null;
  }
}

/** Регистрирует 42 Ultra-HD столицы и великие крепости (576×576 @8x из `atlas_hd.webp`, без дублей в `atlas.webp`). */
export async function upgradeStampsToHd(map, signal = null) {
  if (!map || !map.style || signal?.aborted || !stampsAtlasHdMeta?.rects || typeof createImageBitmap !== "function") return;
  if (hdStampsUpgradeMap === map && hdStampsUpgradePromise) return hdStampsUpgradePromise;
  hdStampsUpgradeMap = map;
  hdStampsUpgradePromise = (async () => {
    let hdBmp = null;
    try {
      const hdBlob = await fetchStampsAtlasBlob(STAMPS_ATLAS_HD_URL, "high", true);
      if (signal?.aborted || !map.style) return;
      hdBmp = hdBlob ? await createImageBitmap(hdBlob).catch(() => null) : null;
      if (!hdBmp || signal?.aborted || !map.style) return;
      const hdEntries = Object.entries(stampsAtlasHdMeta.rects);
      const hdCell = Number(stampsAtlasHdMeta.cell) || 576;
      const hdPr = hdCell >= 500 ? 8 : 4;
      const hdPreBaked = !!stampsAtlasHdMeta.harmonized;
      const yieldFrame = () => new Promise(r => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(r) : setTimeout(r, 0)));
      for (let i = 0; i < hdEntries.length; i += 14) {
        if (signal?.aborted || !map.style) return;
        const chunk = hdEntries.slice(i, i + 14);
        await Promise.all(chunk.map(async ([id, rect]) => {
          if (signal?.aborted || !map.style) return;
          const imgId = `st_${id}`;
          const [x, y, w, h] = rect;
          const sub = await createImageBitmap(hdBmp, x, y, w, h);
          try {
            if (signal?.aborted || !map.style) return;
            const toned = hdPreBaked ? sub : harmonizeStampBitmap(sub, id);
            if (map.hasImage(imgId)) map.removeImage(imgId);
            map.addImage(imgId, toned, { pixelRatio: hdPr });
          } finally {
            sub.close?.();
          }
        }));
        if (i + 14 < hdEntries.length) await yieldFrame();
      }
      if (!signal?.aborted && map.style) map.triggerRepaint?.();
    } catch (err) {
      if (!signal?.aborted && map?.style) console.warn("vedmak-map | hd stamps upgrade:", err);
      if (hdStampsUpgradeMap === map) hdStampsUpgradePromise = null;
    } finally {
      hdBmp?.close?.();
    }
  })();
  return hdStampsUpgradePromise;
}

export async function registerAllStamps(map, mapId = DEFAULT_MAP_ID, { deferHd = false, signal = null } = {}) {
  if (!map || !map.style || signal?.aborted) return;
  loadedCustomImagesByMap.delete(map);
  registerInstantPlaceSprites(map);

  // 1. Загружаем базовый HD-атлас 132 не-HD штампов (288×288 @4x, 1.95 МБ — 0 дублей с atlas_hd.webp!);
  //    при deferHd=true Ultra-HD атлас 42 столиц (1.89 МБ) подгружается отдельно при z >= 5.5 (до minzoom: 6.0)!
  if (stampsAtlasMeta?.rects && typeof createImageBitmap === "function") {
    let hdBmp = null;
    let baseBmp = null;
    try {
      const [hdBlob, baseBlob] = await Promise.all([
        (!deferHd && stampsAtlasHdMeta?.rects)
          ? fetchStampsAtlasBlob(STAMPS_ATLAS_HD_URL, "high", true)
          : Promise.resolve(null),
        fetchStampsAtlasBlob(STAMPS_ATLAS_URL, deferHd ? "low" : "high", false)
      ]);
      if (signal?.aborted || !map.style) return;
      [hdBmp, baseBmp] = await Promise.all([
        hdBlob ? createImageBitmap(hdBlob).catch(() => null) : Promise.resolve(null),
        baseBlob ? createImageBitmap(baseBlob).catch(() => null) : Promise.resolve(null)
      ]);
      if (signal?.aborted || !map.style) return;

      const yieldFrame = () => new Promise(r => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(r) : setTimeout(r, 0)));
      const registerBatch = async (entriesList, srcBmp, pr, preBaked, skipSet) => {
        for (let i = 0; i < entriesList.length; i += 16) {
          if (signal?.aborted || !map.style) return;
          const chunk = entriesList.slice(i, i + 16);
          await Promise.all(chunk.map(async ([id, rect]) => {
            if (signal?.aborted || !map.style) return;
            if (skipSet?.has(id)) return;
            const imgId = `st_${id}`;
            if (map.hasImage(imgId)) return;
            const [x, y, w, h] = rect;
            const sub = await createImageBitmap(srcBmp, x, y, w, h);
            try {
              if (signal?.aborted || !map.style || map.hasImage(imgId)) return;
              const toned = preBaked ? sub : harmonizeStampBitmap(sub, id);
              map.addImage(imgId, toned, { pixelRatio: pr });
            } finally {
              sub.close?.();
            }
          }));
          if (i + 16 < entriesList.length) await yieldFrame();
        }
      };

      const registeredHd = new Set();
      if (hdBmp && stampsAtlasHdMeta?.rects) {
        hdStampsUpgradeMap = map;
        hdStampsUpgradePromise = Promise.resolve();
        const hdEntries = Object.entries(stampsAtlasHdMeta.rects);
        for (const [id] of hdEntries) registeredHd.add(id);
        const hdCell = Number(stampsAtlasHdMeta.cell) || 576;
        const hdPr = hdCell >= 500 ? 8 : 4;
        await registerBatch(hdEntries, hdBmp, hdPr, !!stampsAtlasHdMeta.harmonized, null);
      }

      if (baseBmp && !signal?.aborted && map.style) {
        const entries = Object.entries(stampsAtlasMeta.rects);
        const cellSz = Number(stampsAtlasMeta.cell) || (entries[0]?.[1]?.[2] ?? 144);
        const pr = cellSz >= 240 ? 4 : 2;
        await registerBatch(entries, baseBmp, pr, !!stampsAtlasMeta.harmonized, registeredHd);
        if (stampWorkCv) { stampWorkCv.width = 0; stampWorkCv.height = 0; stampWorkCv = null; stampWorkCtx = null; }
        if (signal?.aborted || !map.style) return;
        map.triggerRepaint?.();
        const hdRects = stampsAtlasHdMeta?.rects;
        if (map.hasImage("st__glade") && stampsCatalog.every(s => map.hasImage(`st_${s.id}`) || (deferHd && !!hdRects?.[s.id]))) return;
      }
    } catch (err) {
      if (signal?.aborted || !map.style) return;
      console.warn("vedmak-map | stamps atlas fallback:", err);
    } finally {
      hdBmp?.close?.();
      baseBmp?.close?.();
    }
  }

  // Если карта уже закрыта/разобрана — ни в коем случае не запускаем 173 поштучных запроса фолбэка!
  if (signal?.aborted || !map.style) return;

  // Запасной путь (поштучная загрузка, если атлас не найден)
  const used = new Set();
  for (const p of getAllVisiblePlaces(mapId)) {
    if (p.stamp) used.add(p.stamp);
  }
  const primary = stampsCatalog.filter(s => !used.size || used.has(s.id));
  const deferred = stampsCatalog.filter(s => used.size && !used.has(s.id));

  await Promise.all([
    loadImg(map, "st__glade", `${MOD_PATH}/assets/stamps/_glade.webp?v=6`, 4, signal),
    ...primary.map(s => loadImg(map, `st_${s.id}`, `${MOD_PATH}/assets/stamps/${s.file}?v=6`, (s.size || 288) >= 240 ? 4 : 2, signal))
  ]);

  if (deferred.length && !signal?.aborted && map.style) {
    const tid = setTimeout(() => {
      if (signal?.aborted || !map.style) return;
      Promise.all(deferred.map(s => loadImg(map, `st_${s.id}`, `${MOD_PATH}/assets/stamps/${s.file}?v=6`, (s.size || 288) >= 240 ? 4 : 2, signal))).catch(() => {});
    }, 600);
    signal?.addEventListener("abort", () => clearTimeout(tid), { once: true });
  }
}

let cachedPlacesKey = "";
let cachedPlacesList = null;
let cachedPlacesById = new Map();
let lastUploadedPlacesMap = null;
let lastUploadedPlacesSig = "";

/** Возвращает объединённый список всех видимых текущему пользователю мест (канон + правки + свои + личные, O(1)-мемоизация!). */
export function getAllVisiblePlaces(mapId = DEFAULT_MAP_ID) {
  const gm = isGM();
  const key = `${mapId}|${gm ? 1 : 0}|c:${canonicalPlaces.length}|po:${getStoreRevision("placesOverrides")}|cp:${getStoreRevision("customPlaces")}|pp:${getStoreRevision("partyPins")}|pe:${getStoreRevision("personalPins")}|f:${gm ? 0 : getStoreRevision("fog")}|t:${gm ? 0 : getStoreRevision("tokens")}`;
  if (cachedPlacesList && cachedPlacesKey === key) return cachedPlacesList;

  const overrides = peekMapSlice("placesOverrides", mapId);
  const custom = peekMapSlice("customPlaces", mapId);
  const partyPins = peekMapSlice("partyPins", mapId);
  const personal = getPersonalPins(mapId);
  const preFog = gm ? null : peekMapSlice("fog", mapId);
  const preTokens = (!gm && preFog?.enabled && preFog.autoParty !== false) ? peekMapSlice("tokens", mapId) : null;
  const out = [];

  if (mapId === DEFAULT_MAP_ID) {
    for (let i = 0; i < canonicalPlaces.length; i++) {
      const base = canonicalPlaces[i];
      const ov = overrides[base.id];
      const merged = ov ? { ...base, ...ov, ru: ov.ru ?? ov.name ?? base.ru } : { ...base };
      merged.canonical = true;
      merged.custom = false;
      merged.personal = false;
      merged.partyPin = false;
      merged.hasOverride = !!ov;
      if (!isVisibleToUser(merged)) continue;
      if (!gm && isPointFoggedForUser(merged.lng, merged.lat, mapId, preFog, preTokens)) continue;
      out.push(gm ? merged : sanitizeForUser(merged));
    }
  }

  for (let i = 0; i < custom.length; i++) {
    const cp = custom[i];
    const item = { ...cp, ru: cp.ru ?? cp.name ?? "Поселение", canonical: false, custom: true, personal: false, partyPin: false };
    if (!isVisibleToUser(item)) continue;
    if (!gm && isPointFoggedForUser(item.lng, item.lat, mapId, preFog, preTokens)) continue;
    out.push(gm ? item : sanitizeForUser(item));
  }

  for (let i = 0; i < partyPins.length; i++) {
    const pp = partyPins[i];
    if (!isVisibleToUser(pp)) continue;
    if (!gm && isPointFoggedForUser(pp.lng, pp.lat, mapId, preFog, preTokens)) continue;
    out.push({
      ...pp,
      ru: pp.ru ?? pp.name ?? "Метка партии",
      tier: 4,
      realm: "",
      canonical: false,
      custom: false,
      personal: false,
      partyPin: true
    });
  }

  for (let i = 0; i < personal.length; i++) {
    const pin = personal[i];
    out.push({
      ...pin,
      ru: pin.ru ?? pin.name ?? "Моя метка",
      tier: 4,
      realm: "",
      canonical: false,
      custom: false,
      personal: true,
      partyPin: false,
      ownerId: pin.ownerId ?? game.user?.id ?? "",
      ownerName: pin.ownerName ?? game.user?.name ?? "",
      foreignPersonal: !!pin.foreignPersonal
    });
  }

  cachedPlacesKey = key;
  cachedPlacesList = out;
  const byId = new Map();
  for (let i = 0; i < out.length; i++) byId.set(out[i].id, out[i]);
  cachedPlacesById = byId;
  return out;
}

export function getPlaceById(id, mapId = DEFAULT_MAP_ID) {
  getAllVisiblePlaces(mapId);
  return cachedPlacesById.get(id) ?? null;
}

/** Загружает пользовательские картинки customImg, если ГМ указал свой путь к файлу. */
async function ensureCustomStampImages(map, places) {
  let imgMap = loadedCustomImagesByMap.get(map);
  if (!imgMap) {
    imgMap = new Map();
    loadedCustomImagesByMap.set(map, imgMap);
  }
  const tasks = [];
  for (const p of places) {
    if (!p.customImg) continue;
    const imgKey = `cust_${p.id}`;
    const prevUrl = imgMap.get(imgKey);
    if (!map.hasImage(imgKey) || prevUrl !== p.customImg) {
      imgMap.set(imgKey, p.customImg);
      if (map.hasImage(imgKey)) {
        try { map.removeImage(imgKey); } catch { /* ignore */ }
      }
      tasks.push(
        loadImg(map, imgKey, p.customImg, 2).then(() => {
          if (!map.hasImage(imgKey) && imgMap.get(imgKey) === p.customImg) imgMap.delete(imgKey);
        })
      );
    }
  }
  if (tasks.length) await Promise.all(tasks);
}

function buildPlacesGeoJSON(places) {
  return {
    type: "FeatureCollection",
    features: places.map(p => {
      const stamp = p.stamp || "town_fortified";
      const iconId = p.customImg ? `cust_${p.id}` : `st_${stamp}`;
      const isMed = stamp.startsWith("med_") || p.personal || p.partyPin;
      const tier = Number(p.tier) || 3;
      // Выразительные мировые 3/4-пропорции (столицы величественно возвышаются в честном мировом масштабе 2^z!)
      const baseScale = isMed ? 0.56 : (tier === 1 ? 1.05 : tier === 2 ? 0.85 : tier === 3 ? 0.69 : 0.57);
      const scale = Math.max(0.24, Math.min(2.4, baseScale * (Number(p.scale) || 1)));
      const isNaval = !!p.naval || NAVAL_STAMPS.has(stamp);
      const useLod = (!isMed && !isNaval) ? 1 : 0;
      const sigil = tier === 1
        ? "vm_sigil_capital"
        : (FORT_SIGIL_STAMPS.has(stamp)
          ? "vm_sigil_fort"
          : (tier === 2 ? "vm_sigil_city" : (tier === 3 ? "vm_sigil_town" : "vm_sigil_village")));
      const sigilScale = tier === 1 ? 1.04 : (tier === 2 ? 0.82 : (tier === 3 ? 0.66 : 0.50));
      const plinthIcon = resolvePlacePlinth(p);
      const hasGlade = !isMed && !isNaval && (plinthIcon === "plinth_earth" || plinthIcon === "plinth_toussaint") && stamp !== "brokilon_tree";
      const hasLights = !isMed && !isNaval && tier <= 3 && !["ruins_battle", "elven_ruins", "brokilon_tree", "swamp_shrine"].includes(stamp);
      const rawName = String(p.ru || "");
      const baseName = rawName.replace(/\s*\([^)]*\)\s*/g, "").trim() || rawName;
      const name = (p.personal && p.foreignPersonal && p.ownerName) ? `${baseName} · ${p.ownerName}` : baseName;
      const rawMinz = p.minZoom;
      const parsedMinz = (rawMinz !== null && rawMinz !== undefined && rawMinz !== "") ? Number(rawMinz) : NaN;
      const minz = (Number.isFinite(parsedMinz) && parsedMinz > 0)
        ? parsedMinz
        : ((p.personal || p.partyPin) ? 4.0 : tier === 1 ? 3.5 : tier === 2 ? 4.8 : tier === 3 ? 5.9 : 6.7);
      return {
        type: "Feature",
        properties: {
          id: p.id,
          name,
          init: name.slice(0, 1),
          rest: name.slice(1),
          tier,
          stamp,
          icon: iconId,
          sigil,
          sigilScale,
          useLod,
          plinth: plinthIcon,
          scale,
          glade: hasGlade ? 1 : 0,
          lights: hasLights ? 1 : 0,
          minz,
          gmOnly: p.gmOnly ? 1 : 0,
          personal: p.personal ? 1 : 0,
          partyPin: p.partyPin ? 1 : 0,
          sort: Math.round((25 - Number(p.lat)) * 100)
        },
        geometry: { type: "Point", coordinates: [Number(p.lng), Number(p.lat)] }
      };
    })
  };
}

function buildStaticGeoLabels() {
  const d = getLabelsData();
  const lakes = {
    type: "FeatureCollection",
    features: (d.lakes ?? []).map(l => ({
      type: "Feature",
      properties: { name: l.name },
      geometry: { type: "Point", coordinates: [l.lng, l.lat] }
    }))
  };
  const seas = {
    type: "FeatureCollection",
    features: (d.seas ?? []).map(s => ({
      type: "Feature",
      properties: { name: s.name, size: Number(s.size) || 16, minz: Number(s.minz) || 4.0 },
      geometry: { type: "Point", coordinates: [s.lng, s.lat] }
    }))
  };
  const landforms = {
    type: "FeatureCollection",
    features: (d.landforms ?? []).map(f => ({
      type: "Feature",
      properties: { name: f.name, kind: f.kind || "mtn", minz: Number(f.minz) || 4.8 },
      geometry: { type: "Point", coordinates: [f.lng, f.lat] }
    }))
  };
  return { lakes, seas, landforms };
}

export function addPlacesAndLabelLayers(map) {
  const isContinent = (map._vmMapId || DEFAULT_MAP_ID) === DEFAULT_MAP_ID;
  const stat = isContinent ? buildStaticGeoLabels() : { lakes: EMPTY_FC, seas: EMPTY_FC, landforms: EMPTY_FC };

  map.addSource("vm-src-lakes", { type: "geojson", data: stat.lakes, maxzoom: 8 });
  map.addSource("vm-src-seas", { type: "geojson", data: stat.seas, maxzoom: 8 });
  map.addSource("vm-src-landforms", { type: "geojson", data: stat.landforms, maxzoom: 8 });
  map.addSource("vm-src-places", { type: "geojson", data: EMPTY_FC, maxzoom: 8 });

  // 1. СТРАТЕГИЧЕСКИЕ ГРАВЁРНЫЕ ЗНАЧКИ ПОСЕЛЕНИЙ (z=4..6.5 -> плавный кроссфейд в честные 2^z 3/4-города!)
  map.addLayer({
    id: "vm-places-markers",
    type: "symbol",
    source: "vm-src-places",
    maxzoom: 6.95,
    filter: ["all", ["==", ["get", "useLod"], 1], ["<=", ["get", "minz"], ["zoom"]]],
    layout: {
      "icon-image": ["get", "sigil"],
      "icon-anchor": "center",
      "icon-size": [
        "interpolate", ["linear"], ["zoom"],
        4,   ["*", ["get", "sigilScale"], 0.62],
        5.8, ["*", ["get", "sigilScale"], 0.80],
        6.8, ["*", ["get", "sigilScale"], 0.92]
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "icon-opacity": [
        "interpolate", ["linear"], ["zoom"],
        4.0,  ["case", ["==", ["get", "gmOnly"], 1], 0.72, 0.98],
        6.10, ["case", ["==", ["get", "gmOnly"], 1], 0.72, 0.98],
        6.72, 0.0
      ]
    }
  });

  // 2. ЧЕСТНЫЕ МИРОВЫЕ 3/4-ПОСТРОЙКИ И ЦОКОЛИ В МАСШТАБЕ 2^z (z=6.05..10 — намертво приварены к земле, дорогам и лесам!)
  // Мягкие органические полянки (_glade.webp) под основаниями городов
  map.addLayer({
    id: "vm-places-glades",
    type: "symbol",
    source: "vm-src-places",
    minzoom: 6.0,
    filter: ["all", ["==", ["get", "useLod"], 1], ["==", ["get", "glade"], 1], ["<=", ["get", "minz"], ["zoom"]]],
    layout: {
      "icon-image": "st__glade",
      "icon-anchor": "center",
      "icon-size": [
        "interpolate", ["exponential", 2], ["zoom"],
        6,  ["*", ["get", "scale"], 0.30],
        10, ["*", ["get", "scale"], 4.80]
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true
    },
    paint: {
      "icon-opacity": [
        "interpolate", ["linear"], ["zoom"],
        6.05, 0.0,
        6.72, ["case", ["==", ["get", "gmOnly"], 1], 0.14, 0.22]
      ]
    }
  });

  // Адаптивные 3/4-цоколи рельефа в точном мировом масштабе 2^z
  map.addLayer({
    id: "vm-places-plinths",
    type: "symbol",
    source: "vm-src-places",
    minzoom: 6.0,
    filter: ["all", ["==", ["get", "useLod"], 1], ["!=", ["get", "plinth"], ""], ["<=", ["get", "minz"], ["zoom"]]],
    layout: {
      "icon-image": ["get", "plinth"],
      "icon-anchor": "center",
      "icon-size": [
        "interpolate", ["exponential", 2], ["zoom"],
        6,  ["*", ["get", "scale"], 0.36],
        10, ["*", ["get", "scale"], 5.76]
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "icon-opacity": [
        "interpolate", ["linear"], ["zoom"],
        6.05, 0.0,
        6.72, ["case", ["==", ["get", "gmOnly"], 1], 0.68, 0.94]
      ]
    }
  });

  // Тёплый ночной свет окон, факелов и корчем в городах (автоматически зажигается в сумерки и ночью!)
  map.addLayer({
    id: "vm-places-nightglow",
    type: "circle",
    source: "vm-src-places",
    filter: ["all", ["==", ["get", "lights"], 1], ["<=", ["get", "minz"], ["zoom"]]],
    paint: {
      "circle-radius": [
        "interpolate", ["exponential", 2], ["zoom"],
        4,  ["match", ["get", "tier"], 1, 12, 2, 8, 5],
        6,  ["match", ["get", "tier"], 1, 18, 2, 13, 9],
        10, ["match", ["get", "tier"], 1, 140, 2, 102, 72]
      ],
      "circle-color": "#ff9e3b",
      "circle-blur": 1.15,
      "circle-translate": [0, -10],
      "circle-opacity": 0
    }
  });
  map.addLayer({
    id: "vm-places-nightcore",
    type: "circle",
    source: "vm-src-places",
    filter: ["all", ["==", ["get", "lights"], 1], ["<=", ["get", "minz"], ["zoom"]]],
    paint: {
      "circle-radius": [
        "interpolate", ["exponential", 2], ["zoom"],
        4,  ["match", ["get", "tier"], 1, 4.0, 2, 2.8, 1.8],
        6,  ["match", ["get", "tier"], 1, 6.0, 2, 4.2, 2.8],
        10, ["match", ["get", "tier"], 1, 44.0, 2, 32.0, 22.0]
      ],
      "circle-color": "#ffe08c",
      "circle-blur": 0.75,
      "circle-translate": [0, -10],
      "circle-opacity": 0
    }
  });

  // 3/4-миниатюры поселений в ЧЕСТНОМ мировом масштабе 2^z (576×576 @8x для столиц + 288×288 @4x для всех остальных!)
  map.addLayer({
    id: "vm-places-stamps",
    type: "symbol",
    source: "vm-src-places",
    minzoom: 6.0,
    filter: ["all", ["==", ["get", "useLod"], 1], ["<=", ["get", "minz"], ["zoom"]]],
    layout: {
      "icon-image": ["get", "icon"],
      "icon-anchor": "bottom",
      "icon-size": [
        "interpolate", ["exponential", 2], ["zoom"],
        6,  ["*", ["get", "scale"], 0.36],
        10, ["*", ["get", "scale"], 5.76]
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "icon-opacity": [
        "interpolate", ["linear"], ["zoom"],
        6.05, 0.0,
        6.72, ["case", ["==", ["get", "gmOnly"], 1], 0.72, 1.0]
      ]
    }
  });

  // Пользовательские медальоны (корчмы, логова, метки партии, личные заметки) и корабли — всегда читаемы на любом зуме!
  map.addLayer({
    id: "vm-places-pins",
    type: "symbol",
    source: "vm-src-places",
    filter: ["all", ["==", ["get", "useLod"], 0], ["<=", ["get", "minz"], ["zoom"]]],
    layout: {
      "icon-image": ["get", "icon"],
      "icon-anchor": "bottom",
      "icon-size": [
        "interpolate", ["linear"], ["zoom"],
        4,  ["*", ["get", "scale"], 0.56],
        7,  ["*", ["get", "scale"], 0.96],
        10, ["*", ["get", "scale"], 1.85]
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "icon-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.72, 1.0]
    }
  });

  // 2. ВСЕ ПОДПИСИ МОРЯ, РЕК, ГОР И ГОРОДОВ — ПОВЕРХ ПОСТРОЕК + УМНОЕ ОБТЕКАНИЕ (text-variable-anchor-offset)!
  // Моря — разреженный резной капительный Witcher SC Bold
  map.addLayer({
    id: "vm-lbl-seas",
    type: "symbol",
    source: "vm-src-seas",
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Witcher SC Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4, ["*", ["get", "size"], 0.85], 7, ["*", ["get", "size"], 1.25]],
      "text-letter-spacing": 0.24,
      "text-allow-overlap": false
    },
    paint: {
      "text-color": "rgba(182, 212, 232, 0.72)",
      "text-halo-color": "rgba(8, 17, 26, 0.85)",
      "text-halo-width": 1.6
    }
  });

  // (Живые подписи всех канонических и пользовательских рек теперь рисуются в rivers.mjs -> vm-custom-rivers-labels!)

  // Озёра
  map.addLayer({
    id: "vm-lbl-lakes",
    type: "symbol",
    source: "vm-src-lakes",
    minzoom: 5.6,
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Witcher Serif Italic"],
      "text-variable-anchor": ["center", "top", "bottom", "left", "right"],
      "text-radial-offset": 0.35,
      "text-size": ["interpolate", ["linear"], ["zoom"], 5.6, 11, 8, 13.5, 10, 15.5]
    },
    paint: {
      "text-color": "#c9e2f2",
      "text-halo-color": "rgba(8, 15, 22, 0.88)",
      "text-halo-width": 1.4
    }
  });

  // Горные хребты, леса, пустыни и каньон
  map.addLayer({
    id: "vm-lbl-landforms",
    type: "symbol",
    source: "vm-src-landforms",
    minzoom: 4.3,
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["case", ["==", ["get", "kind"], "mtn"], ["literal", ["Witcher SC Bold"]], ["literal", ["Witcher Serif Italic"]]],
      "text-variable-anchor": ["center", "top", "bottom", "left", "right"],
      "text-radial-offset": 0.45,
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.3, 11.5, 7.5, 15],
      "text-letter-spacing": ["case", ["==", ["get", "kind"], "mtn"], 0.14, 0.06],
      "text-max-width": 14
    },
    paint: {
      "text-color": [
        "match", ["get", "kind"],
        "mtn", "#e4d5b2",
        "desert", "#e6c998",
        "forest", "#b6d1b0",
        "swamp", "#a9bdb0",
        "#dcd4c2"
      ],
      "text-halo-color": "rgba(10, 12, 16, 0.90)",
      "text-halo-width": 1.6
    }
  });

  // Малые города, деревни, форты и личные метки игроков (tier 3-4) — с автообтеканием соседних построек!
  map.addLayer({
    id: "vm-lbl-places-minor",
    type: "symbol",
    source: "vm-src-places",
    minzoom: 5.5,
    filter: ["all", [">=", ["get", "tier"], 3], ["<=", ["get", "minz"], ["zoom"]]],
    layout: {
      "text-field": ["get", "name"],
      "text-font": ["Witcher Serif Regular"],
      "text-variable-anchor-offset": [
        "top", [0, 0.34],
        "left", [2.05, -1.05],
        "right", [-2.05, -1.05],
        "bottom", [0, -3.25],
        "top-left", [1.55, 0.22],
        "top-right", [-1.55, 0.22]
      ],
      "text-padding": 2,
      "text-size": ["interpolate", ["linear"], ["zoom"], 5.5, 11.2, 8, 14.2, 10, 18.2],
      "text-max-width": 10,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "text-color": ["case", ["==", ["get", "personal"], 1], "#f0c975", "#d4cbb8"],
      "text-halo-color": "rgba(7, 9, 12, 0.92)",
      "text-halo-width": 1.4,
      "text-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.74, 1.0]
    }
  });

  // Крупные города и крепости (tier 2) — резная капитель Witcher SC Regular с автообтеканием построек
  map.addLayer({
    id: "vm-lbl-places-mid",
    type: "symbol",
    source: "vm-src-places",
    minzoom: 4.8,
    filter: ["==", ["get", "tier"], 2],
    layout: {
      "text-field": ["upcase", ["get", "name"]],
      "text-font": ["Witcher SC Regular"],
      "text-variable-anchor-offset": [
        "top", [0, 0.36],
        "left", [2.45, -1.25],
        "right", [-2.45, -1.25],
        "bottom", [0, -3.75],
        "top-left", [1.80, 0.24],
        "top-right", [-1.80, 0.24]
      ],
      "text-padding": 2,
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.8, 10.6, 7.5, 14.0, 9, 17.0, 10, 20.0],
      "text-letter-spacing": 0.08,
      "text-max-width": 11,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "text-color": "#e4dac4",
      "text-halo-color": "rgba(7, 9, 12, 0.92)",
      "text-halo-width": 1.6,
      "text-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.76, 1.0]
    }
  });

  // Подписи великих столиц (tier 1) — резная польская капитель Witcher SC Bold + золотая буквица + автообтекание построек
  map.addLayer({
    id: "vm-lbl-places-major",
    type: "symbol",
    source: "vm-src-places",
    filter: ["==", ["get", "tier"], 1],
    layout: {
      "text-field": buildMajorLabelExpr(getViewPrefs().dropCaps),
      "text-variable-anchor-offset": [
        "top", [0, 0.40],
        "left", [2.85, -1.45],
        "right", [-2.85, -1.45],
        "bottom", [0, -4.25],
        "top-left", [2.05, 0.28],
        "top-right", [-2.05, 0.28]
      ],
      "text-padding": 2,
      "text-size": ["interpolate", ["linear"], ["zoom"], 4, 13.5, 6, 16.5, 8, 21.0, 9, 24.5, 10, 28.0],
      "text-letter-spacing": 0.06,
      "text-max-width": 12,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "text-color": "#f0e6cc",
      "text-halo-color": "rgba(7, 9, 12, 0.94)",
      "text-halo-width": 1.9,
      "text-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.78, 1.0]
    }
  });
}

/** Невидимый барьер силуэтов 3/4-зданий поверх всех подписей (резервирует крыши построек в сетке коллизий MapLibre, чтобы текст огибал замки!). */
export function addPlacesBuildingGuardLayer(map) {
  if (!map || map.getLayer("vm-places-bldg-guard")) return;
  map.addLayer({
    id: "vm-places-bldg-guard",
    type: "symbol",
    source: "vm-src-places",
    minzoom: 6.2,
    filter: ["all", ["==", ["get", "useLod"], 1], ["<=", ["get", "minz"], ["zoom"]]],
    layout: {
      "icon-image": "vm_bldg_guard",
      "icon-anchor": "bottom",
      "icon-offset": [0, -4],
      "icon-size": [
        "interpolate", ["exponential", 2], ["zoom"],
        6,  ["*", ["get", "scale"], 0.34],
        10, ["*", ["get", "scale"], 5.44]
      ],
      "icon-allow-overlap": true,
      "icon-ignore-placement": false,
      "symbol-sort-key": ["get", "sort"]
    },
    paint: {
      "icon-opacity": 0
    }
  });
}

function buildMajorLabelExpr(useDropCaps) {
  if (!useDropCaps) {
    return ["format", ["upcase", ["get", "name"]], { "text-font": ["literal", ["Witcher SC Bold"]] }];
  }
  return [
    "format",
    ["upcase", ["get", "init"]], { "text-font": ["literal", ["Witcher SC Bold"]], "font-scale": 1.24, "text-color": "#e8c06c" },
    ["upcase", ["get", "rest"]], { "text-font": ["literal", ["Witcher SC Bold"]], "font-scale": 0.86 }
  ];
}

export const PLACE_INTERACTIVE_LAYERS = [
  "vm-places-markers",
  "vm-places-stamps",
  "vm-places-pins",
  "vm-places-plinths",
  "vm-lbl-places-major",
  "vm-lbl-places-mid",
  "vm-lbl-places-minor"
];

export async function refreshPlacesLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map || !map.getSource("vm-src-places")) return;
  const prefs = getViewPrefs();
  const visible = prefs.showPlaces !== false;
  const places = getAllVisiblePlaces(mapId);
  const uploadSig = `${cachedPlacesKey}|tp:${terrainProbe ? 1 : 0}`;
  if (lastUploadedPlacesMap !== map || lastUploadedPlacesSig !== uploadSig) {
    await ensureCustomStampImages(map, places);
    if (!map.style) return;
    map.getSource("vm-src-places")?.setData(buildPlacesGeoJSON(places));
    lastUploadedPlacesMap = map;
    lastUploadedPlacesSig = uploadSig;
  }

  const vis = visible ? "visible" : "none";
  for (const id of ["vm-places-glades", "vm-places-nightglow", "vm-places-nightcore", "vm-places-bldg-guard", ...PLACE_INTERACTIVE_LAYERS]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }
  syncPlacesNightLights(map);
  if (map.getLayer("vm-lbl-places-major")) {
    map.setLayoutProperty("vm-lbl-places-major", "text-field", buildMajorLabelExpr(prefs.dropCaps !== false));
  }
}

export function syncPlacesNightLights(map) {
  if (!map) return;
  const showPlaces = getViewPrefs().showPlaces !== false;
  const atmo = resolveEffectiveAtmosphere();
  const glowOp = atmo === "night" ? 0.56 : atmo === "dusk" ? 0.28 : 0.0;
  const coreOp = atmo === "night" ? 0.76 : atmo === "dusk" ? 0.36 : 0.0;
  const vis = (showPlaces && glowOp > 0) ? "visible" : "none";
  if (map.getLayer("vm-places-nightglow")) {
    map.setLayoutProperty("vm-places-nightglow", "visibility", vis);
    if (glowOp > 0) map.setPaintProperty("vm-places-nightglow", "circle-opacity", glowOp);
  }
  if (map.getLayer("vm-places-nightcore")) {
    map.setLayoutProperty("vm-places-nightcore", "visibility", vis);
    if (coreOp > 0) map.setPaintProperty("vm-places-nightcore", "circle-opacity", coreOp);
  }
}

/** Привязка сверхплавного перетаскивания поселений (GPU-призрак 144 FPS, 0 пересборок MapLibre во время драга!). */
export function setupPlaceDragging(map, ctx) {
  let dragging = null;
  let ghostEl = null;
  let ghostRaf = 0;
  let ghostPos = null;

  function removeGhost() {
    if (ghostRaf) { cancelAnimationFrame(ghostRaf); ghostRaf = 0; }
    ghostPos = null;
    if (ghostEl) { ghostEl.remove(); ghostEl = null; }
  }

  function createGhost(place, clientX, clientY) {
    removeGhost();
    const stage = map.getCanvas().closest(".vm-stage") || map.getContainer();
    const sRect = stage.getBoundingClientRect();
    const el = document.createElement("div");
    el.className = "vm-drag-place-ghost";
    const imgUrl = stampUrl(place.stamp, place.customImg);
    const tier = Math.max(1, Math.min(4, Number(place.tier) || 3));
    const scale = Math.max(0.5, Math.min(2.0, Number(place.scale) || 1));
    const zNow = map.getZoom();
    const isMedPin = !!place.personal || !!place.partyPin || !!place.naval || NAVAL_STAMPS.has(place.stamp) || (place.stamp || "").startsWith("med_");
    let sizePx;
    if (isMedPin) {
      sizePx = Math.round(44 * scale * Math.max(0.7, Math.min(1.4, 0.72 + (zNow - 4) * 0.11)));
    } else if (zNow < 6.45) {
      sizePx = Math.round(({ 1: 44, 2: 36, 3: 30, 4: 26 }[tier] ?? 32) * scale);
    } else {
      const tierMul = { 1: 1.05, 2: 0.85, 3: 0.69, 4: 0.57 }[tier] ?? 0.69;
      sizePx = Math.round(Math.min(340, Math.max(36, 72 * tierMul * scale * 0.36 * (2 ** (zNow - 6)))));
    }
    el.innerHTML = `
      <span class="vm-dpg-cross" aria-hidden="true"></span>
      <img src="${escHtml(imgUrl)}" alt="" style="width:${sizePx}px;height:auto">
      <span class="vm-dpg-lbl">${place.ru ? escHtml(place.ru) : ""}</span>
    `;
    const x = clientX - sRect.left;
    const y = clientY - sRect.top;
    el.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    stage.appendChild(el);
    ghostEl = el;
  }

  function scheduleGhostMove(clientX, clientY) {
    ghostPos = [clientX, clientY];
    if (ghostRaf) return;
    ghostRaf = requestAnimationFrame(() => {
      ghostRaf = 0;
      if (!ghostEl || !ghostPos) return;
      const stage = ghostEl.parentElement;
      if (!stage) return;
      const sRect = stage.getBoundingClientRect();
      const x = ghostPos[0] - sRect.left;
      const y = ghostPos[1] - sRect.top;
      ghostEl.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    });
  }

  const startDrag = e => {
    if (dragging || ctx.getMode() !== "drag-places") return;
    const feat = e.features?.[0];
    if (!feat) return;
    const place = getPlaceById(feat.properties.id, ctx.mapId());
    if (!place) return;
    if (!isGM() && !place.personal && !(place.partyPin && place.authorId === game.user?.id)) return;

    e.preventDefault();
    map.dragPan.disable();
    dragging = {
      place,
      origLng: Number(place.lng),
      origLat: Number(place.lat),
      lng: Number(place.lng),
      lat: Number(place.lat)
    };
    map.getCanvas().style.cursor = "grabbing";

    // Прячем перетаскиваемое здание в источнике 1 раз на старте — во время движения 0 обращений к MapLibre!
    lastUploadedPlacesSig = "";
    const rest = getAllVisiblePlaces(ctx.mapId()).filter(p => p.id !== place.id);
    map.getSource("vm-src-places")?.setData(buildPlacesGeoJSON(rest));
    const oe = e.originalEvent;
    const pt = oe ? [oe.clientX, oe.clientY] : (() => {
      const r = map.getCanvas().getBoundingClientRect();
      return [r.left + e.point.x, r.top + e.point.y];
    })();
    createGhost(place, pt[0], pt[1]);
  };

  map.on("mousedown", "vm-places-markers", startDrag);
  map.on("mousedown", "vm-places-stamps", startDrag);
  map.on("mousedown", "vm-places-pins", startDrag);
  map.on("mousedown", "vm-places-plinths", startDrag);

  map.on("mousemove", e => {
    if (!dragging) return;
    dragging.lng = Number(e.lngLat.lng.toFixed(4));
    dragging.lat = Number(e.lngLat.lat.toFixed(4));
    const oe = e.originalEvent;
    if (oe) scheduleGhostMove(oe.clientX, oe.clientY);
    else {
      const r = map.getCanvas().getBoundingClientRect();
      scheduleGhostMove(r.left + e.point.x, r.top + e.point.y);
    }
  });

  const finishDrag = async () => {
    if (!dragging) return;
    const d = dragging;
    dragging = null;
    removeGhost();
    map.dragPan.enable();
    map.getCanvas().style.cursor = "";

    // Если кликнули без сдвига — просто возвращаем здание на место без записи настроек и пересборки лесов
    if (Math.hypot(d.lng - d.origLng, d.lat - d.origLat) < 0.0005) {
      await refreshPlacesLayer(map, ctx.mapId());
      return;
    }

    try {
      if (d.place.personal) {
        await upsertPersonalPin({ ...d.place, lng: d.lng, lat: d.lat }, ctx.mapId());
      } else if (d.place.partyPin) {
        await upsertPartyPin({ ...d.place, lng: d.lng, lat: d.lat }, ctx.mapId());
      } else if (d.place.custom) {
        await upsertCustomPlace({ ...d.place, lng: d.lng, lat: d.lat }, ctx.mapId());
      } else {
        await patchPlaceOverride(d.place.id, { lng: d.lng, lat: d.lat }, ctx.mapId());
      }
      ctx.showToast?.(`Поселение «${d.place.ru}» перемещено`, "fa-chess-rook");
    } catch (err) {
      console.error("vedmak-map | drag place:", err);
      await refreshPlacesLayer(map, ctx.mapId());
    }
  };

  const signal = ctx?.signal;
  map.on("mouseup", finishDrag);
  window.addEventListener("mouseup", finishDrag, signal ? { signal } : undefined);
  signal?.addEventListener("abort", () => {
    dragging = null;
    removeGhost();
  }, { once: true });
}

/** Сохраняет форму создания/редактирования поселения, общей метки партии или личной метки. */
export async function savePlaceForm(place, formData, mapId = DEFAULT_MAP_ID) {
  const tomeUuids = normalizeTomeUuids(formData.tomeUuids !== undefined ? formData.tomeUuids : place?.tomeUuids);
  if (formData.partyPin) {
    return upsertPartyPin({
      id: place?.id,
      ru: formData.ru,
      stamp: formData.stamp,
      lng: formData.lng,
      lat: formData.lat,
      desc: formData.desc,
      tomeUuids,
      authorId: place?.authorId,
      authorName: place?.authorName,
      gmOnly: isGM() ? (formData.gmOnly !== undefined ? !!formData.gmOnly : !!place?.gmOnly) : !!place?.gmOnly
    }, mapId);
  }
  if (formData.personal) {
    return upsertPersonalPin({
      id: place?.id,
      ru: formData.ru,
      stamp: formData.stamp,
      lng: formData.lng,
      lat: formData.lat,
      desc: formData.desc,
      tomeUuids,
      ownerId: place?.ownerId
    }, mapId);
  }
  const rawMinZoom = formData.minZoom !== undefined ? formData.minZoom : place?.minZoom;
  const parsedMinZoom = (rawMinZoom !== null && rawMinZoom !== undefined && rawMinZoom !== "") ? Number(rawMinZoom) : NaN;
  const cleanMinZoom = (Number.isFinite(parsedMinZoom) && parsedMinZoom > 0) ? parsedMinZoom : null;
  if (!place || place.custom) {
    return upsertCustomPlace({
      ...(place || {}),
      ...formData,
      minZoom: cleanMinZoom,
      tomeUuids,
      marketNotes: formData.marketNotes !== undefined ? String(formData.marketNotes ?? "") : String(place?.marketNotes ?? "")
    }, mapId);
  }
  await patchPlaceOverride(place.id, {
    ru: formData.ru,
    tier: Number(formData.tier),
    stamp: formData.stamp,
    realm: formData.realm,
    lng: Number(formData.lng),
    lat: Number(formData.lat),
    scale: Number(formData.scale) || 1,
    minZoom: cleanMinZoom,
    desc: formData.desc,
    marketNotes: formData.marketNotes !== undefined ? String(formData.marketNotes ?? "") : String(place?.marketNotes ?? ""),
    gmNotes: formData.gmNotes,
    gmOnly: !!formData.gmOnly,
    actorUuid: formData.actorUuid || "",
    sceneUuid: formData.sceneUuid || "",
    sceneLevelId: String(formData.sceneLevelId ?? ""),
    journalUuid: formData.journalUuid || "",
    tomeUuids,
    customImg: formData.customImg || "",
    deleted: false
  }, mapId);
  return getPlaceById(place.id, mapId);
}

/** Привязать UUID ведьмачьего фолианта к поселению, метке партии или личной метке. */
export async function appendTomeUuidToPlace(place, tomeUuid, mapId = DEFAULT_MAP_ID) {
  if (!place || !tomeUuid) return null;
  const nextUuids = normalizeTomeUuids([...(Array.isArray(place.tomeUuids) ? place.tomeUuids : []), tomeUuid]);
  if (place.partyPin) {
    await upsertPartyPin({ ...place, tomeUuids: nextUuids }, mapId);
  } else if (place.personal) {
    await upsertPersonalPin({ ...place, tomeUuids: nextUuids }, mapId);
  } else if (place.custom) {
    await upsertCustomPlace({ ...place, tomeUuids: nextUuids }, mapId);
  } else {
    await patchPlaceOverride(place.id, { tomeUuids: nextUuids }, mapId);
  }
  return getPlaceById(place.id, mapId) ?? { ...place, tomeUuids: nextUuids };
}

export { deletePlace };
