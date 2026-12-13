/**
 * realms.mjs — Политический слой 1272 года и полный конструктор границ ведущего (максимальная гибкость):
 *  - 36 канонических держав, анклавов и провинций Империи без щелей (realms_1272.geojson) + 78 точных межей (realm_edges.geojson).
 *  - Мягкая антикварная картография (отмывка на земле ПОД слоем 3/4-лесов + деликатный штрих без рези в глазах).
 *  - Индивидуальное включение/выключение: Королевства, Регионы Империи, Линия фронта, Отмывка, Подписи, Гербы, Свои границы.
 *  - Полное редактирование ведущим: клик по ЛЮБОЙ границе или провинции (скрыть/удалить, сменить тип/стиль/цвет,
 *    править вершины прямо на карте с авто-сглаживанием Чайкина, рисовать новые области «+ Область» и рубежи «+ Граница»,
 *    восстанавливать канон 1272 по одной меже или целиком).
 */

import {
  MOD_PATH, DEFAULT_MAP_ID, isGM, isVisibleToUser, sanitizeForUser,
  getMapSlice, getViewPrefs, getBorderPalette, upsertCustomRealm, upsertCustomEdge
} from "./store.mjs";
import { getStoreRevision } from "./store-core.mjs";
import { getAllVisiblePlaces } from "./places.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };

export const BLOCS = {
  north:     { label: "Свободный Север",             side: "north",     color: "#4a76a8" },
  nilfgaard: { label: "Империя Нильфгаард",          side: "south",     color: "#b48d3a" },
  occupied:  { label: "Оккупировано Нильфгаардом",   side: "south",     color: "#8c5240" },
  vassal:    { label: "Вассал Империи",              side: "south",     color: "#7c5868" },
  neutral:   { label: "Нейтральное королевство",     side: "neutral",   color: "#5f7a74" },
  east:      { label: "Восток (Корат / Зеррикания)", side: "neutral",   color: "#945c42" },
  ofir:      { label: "Королевства Офира",           side: "neutral",   color: "#447874" },
  contested: { label: "Спорная зона / бои",          side: "contested", color: "#b84432" },
  custom:    { label: "Своя фракция",                side: "neutral",   color: "#776696" }
};

export const BORDER_TIERS = {
  kingdom:           { label: "Граница королевств",         defaultColor: "#c8bca0", defaultStyle: "dashed" },
  imperial_frontier: { label: "Внешний рубеж Империи",      defaultColor: "#c8ab72", defaultStyle: "dashed" },
  imperial_province: { label: "Регион / провинция Империи", defaultColor: "#b8a47c", defaultStyle: "dotted" },
  toussaint:         { label: "Княжеский рубеж",            defaultColor: "#caa874", defaultStyle: "dashed" },
  frontline:         { label: "Линия военного фронта",      defaultColor: "#a83a2c", defaultStyle: "frontline" },
  custom:            { label: "Свой стиль и цвет",          defaultColor: "#c8bca0", defaultStyle: "dashed" }
};

export const BORDER_STYLES = {
  dashed:    { label: "Штриховая межа" },
  dotted:    { label: "Деликатный пунктир региона" },
  solid:     { label: "Сплошная линия" },
  frontline: { label: "Линия фронта (терракота и бронза)" }
};

let realmsData = EMPTY_FC;
let edgesData = EMPTY_FC;
let canonicalRealmsById = new Map();
let canonicalEdgesById = new Map();
const heraldryImages = new Map();

/** Плавное сглаживание Чайкина для открытых границ и замкнутых областей ГМ (0 ломаных углов!). */
export function smoothBorderCoords(coords, closed = false, iters = 3) {
  if (!Array.isArray(coords) || coords.length < 3) return coords;
  let pts = coords.map(p => [Number(p[0]), Number(p[1])]);
  if (closed && (pts[0][0] !== pts[pts.length - 1][0] || pts[0][1] !== pts[pts.length - 1][1])) {
    pts.push([pts[0][0], pts[0][1]]);
  }
  for (let it = 0; it < iters; it++) {
    if (pts.length < 3) break;
    if (closed) {
      const ring = pts.slice(0, -1);
      if (ring.length < 3) break;
      const out = [];
      for (let i = 0; i < ring.length; i++) {
        const [x0, y0] = ring[i];
        const [x1, y1] = ring[(i + 1) % ring.length];
        out.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1]);
        out.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
      }
      out.push([out[0][0], out[0][1]]);
      pts = out;
    } else {
      const out = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        out.push([0.75 * x0 + 0.25 * x1, 0.75 * y0 + 0.25 * y1]);
        out.push([0.25 * x0 + 0.75 * x1, 0.25 * y0 + 0.75 * y1]);
      }
      out.push(pts[pts.length - 1]);
      pts = out;
    }
  }
  return pts.map(([x, y]) => [Number(x.toFixed(4)), Number(y.toFixed(4))]);
}

async function loadHeraldryImageData(url) {
  try {
    if (typeof createImageBitmap === "function") {
      const resp = await fetch(url, { cache: "force-cache" });
      if (!resp.ok) return null;
      return await createImageBitmap(await resp.blob());
    }
  } catch { /* fallback below */ }
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function heraldryUrl(realmId) {
  return HERALDRY_SPECS[realmId] ? `${MOD_PATH}/assets/heraldry/${realmId}.webp` : null;
}

export function makeCanonicalEdgeId(a, b) {
  return `${a}__${b}`;
}

let realmsAssetsPromise = null;
let heraldryAssetsPromise = null;
let heraldryAtlasMeta = null;
let heraldryAtlasObjUrl = null;

/** Возвращает метаданные CSS-спрайта для герба из закэшированного атласа (0 лишних HTTP-запросов!) или null. */
export function getHeraldrySprite(realmId) {
  if (!realmId || !heraldryAtlasObjUrl || !heraldryAtlasMeta?.rects) return null;
  const rect = heraldryAtlasMeta.rects[realmId];
  if (!rect || !heraldryAtlasMeta.w || !heraldryAtlasMeta.h) return null;
  return {
    url: heraldryAtlasObjUrl,
    x: rect[0], y: rect[1], w: rect[2], h: rect[3],
    sheetW: heraldryAtlasMeta.w, sheetH: heraldryAtlasMeta.h
  };
}

async function startHeraldryLoading(atlasMeta = heraldryAtlasMeta) {
  if (heraldryAssetsPromise) return heraldryAssetsPromise;
  heraldryAssetsPromise = (async () => {
    // 1 HTTP-запрос общего атласа гербов вместо 33 отдельных файлов!
    if (atlasMeta?.rects && typeof createImageBitmap === "function") {
      try {
        const { fetchCachedBuffer } = await import("./asset-cache.mjs");
        const buf = await fetchCachedBuffer(`${MOD_PATH}/assets/heraldry/atlas.webp?v=3`, {
          contentType: "image/webp",
          priority: "low"
        });
        if (buf) {
          const blob = new Blob([buf], { type: "image/webp" });
          if (!heraldryAtlasObjUrl) heraldryAtlasObjUrl = URL.createObjectURL(blob);
          const atlasBmp = await createImageBitmap(blob).catch(() => null);
          if (atlasBmp) {
            try {
              await Promise.all(Object.entries(atlasMeta.rects).map(async ([id, rect]) => {
                if (!HERALDRY_SPECS[id] || heraldryImages.has(id)) return;
                const [x, y, w, h] = rect;
                const sub = await createImageBitmap(atlasBmp, x, y, w, h);
                heraldryImages.set(id, sub);
              }));
            } finally {
              atlasBmp.close?.();
            }
            if (Object.keys(HERALDRY_SPECS).every(id => heraldryImages.has(id))) return;
          }
        }
      } catch (err) {
        console.warn("vedmak-map | heraldry atlas fallback:", err);
      }
    }
    await Promise.all(
      Object.keys(HERALDRY_SPECS).map(async id => {
        if (heraldryImages.has(id)) return;
        const data = await loadHeraldryImageData(`${MOD_PATH}/assets/heraldry/${id}.webp`);
        if (data) heraldryImages.set(id, data);
      })
    );
  })();
  return heraldryAssetsPromise;
}

export async function loadRealmsAssets() {
  if (realmsAssetsPromise) return realmsAssetsPromise;
  realmsAssetsPromise = (async () => {
    const { loadWorldBundle } = await import("./asset-cache.mjs");
    const bundle = await loadWorldBundle();
    let rlm, edg;
    if (bundle?.realms && bundle?.realmEdges) {
      rlm = bundle.realms;
      edg = bundle.realmEdges;
      heraldryAtlasMeta = bundle.heraldryAtlas || null;
    } else {
      [rlm, edg] = await Promise.all([
        fetch(`${MOD_PATH}/data/realms_1272.geojson`, { cache: "force-cache" }).then(r => r.json()).catch(() => EMPTY_FC),
        fetch(`${MOD_PATH}/data/realm_edges.geojson`, { cache: "force-cache" }).then(r => r.json()).catch(() => EMPTY_FC)
      ]);
    }
    // Гербы НЕ грузим на старте Foundry, пока карта закрыта — их лениво подгружает registerHeraldryIcons() при открытии карты!
    realmsData = rlm?.features ? rlm : EMPTY_FC;
    canonicalRealmsById = new Map();
    for (const f of (realmsData.features ?? [])) {
      if (f?.properties?.id) canonicalRealmsById.set(f.properties.id, f);
    }
    canonicalEdgesById = new Map();
    if (edg?.features) {
      for (const f of edg.features) {
        const p = f.properties ?? (f.properties = {});
        if (!p.id) p.id = makeCanonicalEdgeId(p.a, p.b);
        canonicalEdgesById.set(p.id, f);
      }
      edgesData = edg;
    } else {
      edgesData = EMPTY_FC;
    }
    return { realmsData, edgesData };
  })();
  return realmsAssetsPromise;
}

export function getCanonicalRealms() {
  return realmsData.features ?? [];
}

export function getCanonicalEdges() {
  return edgesData.features ?? [];
}

function extractFirstRing(geom) {
  if (!geom) return [];
  if (geom.type === "Polygon") return geom.coordinates?.[0] ?? [];
  if (geom.type === "MultiPolygon") {
    let best = [];
    for (const poly of (geom.coordinates ?? [])) {
      if ((poly?.[0]?.length ?? 0) > best.length) best = poly[0];
    }
    return best;
  }
  return [];
}

function extractFirstLine(geom) {
  if (!geom) return [];
  if (geom.type === "LineString") return geom.coordinates ?? [];
  if (geom.type === "MultiLineString") {
    let best = [];
    for (const ln of (geom.coordinates ?? [])) {
      if ((ln?.length ?? 0) > best.length) best = ln;
    }
    return best;
  }
  return [];
}

/** Эффективные свойства провинции с учётом режима (1272 vs campaign) и пользовательских областей. */
export function getEffectiveRealm(realmId, mode = null, mapId = DEFAULT_MAP_ID) {
  const effectiveMode = mode || getViewPrefs().bordersMode || "1272";
  const feat = canonicalRealmsById.get(realmId) ?? (realmsData.features ?? []).find(f => f.properties.id === realmId);
  if (!feat) {
    const cr = getMapSlice("customRealms", mapId).find(r => r.id === realmId);
    return cr && isVisibleToUser(cr) ? sanitizeForUser({ ...cr, custom: true }) : null;
  }
  const base = {
    ...feat.properties,
    custom: false,
    canonicalRing: extractFirstRing(feat.geometry)
  };
  const ov = effectiveMode === "campaign" ? getMapSlice("realmsOverrides", mapId)[realmId] : null;
  if (ov) Object.assign(base, ov);
  if (!isVisibleToUser(base)) return null;
  return sanitizeForUser({ ...base, overridden: !!ov });
}

/** Эффективные свойства границы (канонической или пользовательской). */
export function getEffectiveEdge(edgeId, mode = null, mapId = DEFAULT_MAP_ID) {
  const effectiveMode = mode || getViewPrefs().bordersMode || "1272";
  const cEdge = getMapSlice("customEdges", mapId).find(e => e.id === edgeId);
  if (cEdge) {
    return isVisibleToUser(cEdge) ? sanitizeForUser({ ...cEdge, custom: true }) : null;
  }
  const feat = canonicalEdgesById.get(edgeId) ?? (edgesData.features ?? []).find(f => (f.properties.id || makeCanonicalEdgeId(f.properties.a, f.properties.b)) === edgeId);
  if (!feat) return null;
  const ra = canonicalRealmsById.get(feat.properties.a)?.properties?.ru?.replace(/\s*\([^)]*\)\s*/g, "") || feat.properties.a;
  const rb = canonicalRealmsById.get(feat.properties.b)?.properties?.ru?.replace(/\s*\([^)]*\)\s*/g, "") || feat.properties.b;
  const pal = getBorderPalette(mapId);
  const tier0 = feat.properties.border_tier || "kingdom";
  const defCol = tier0 === "frontline" ? pal.frontlineColor
    : tier0 === "imperial_frontier" ? pal.frontierColor
    : tier0 === "imperial_province" ? pal.provinceColor
    : tier0 === "toussaint" ? pal.toussaintColor : pal.kingdomColor;
  const defOp = tier0 === "frontline" ? pal.frontlineOpacity
    : tier0 === "imperial_frontier" ? pal.frontierOpacity
    : tier0 === "imperial_province" ? pal.provinceOpacity
    : tier0 === "toussaint" ? pal.toussaintOpacity : pal.kingdomOpacity;
  const defW = tier0 === "frontline" ? pal.frontlineWidth
    : tier0 === "imperial_frontier" ? pal.frontierWidth
    : tier0 === "imperial_province" ? pal.provinceWidth
    : tier0 === "toussaint" ? pal.toussaintWidth : pal.kingdomWidth;
  const base = {
    ...feat.properties,
    id: feat.properties.id || makeCanonicalEdgeId(feat.properties.a, feat.properties.b),
    ru: `${ra} — ${rb}`,
    color: defCol,
    accentColor: pal.frontlineAccentColor,
    opacity: defOp,
    width: defW,
    hasCustomColor: false,
    custom: false,
    canonicalCoords: extractFirstLine(feat.geometry)
  };
  const ov = effectiveMode === "campaign" ? getMapSlice("edgesOverrides", mapId)[base.id] : null;
  if (ov) {
    Object.assign(base, ov);
    base.hasCustomColor = !!ov.color;
  }
  if (!isVisibleToUser(base)) return null;
  return sanitizeForUser({ ...base, overridden: !!ov });
}

export function getCustomEdges(mapId = DEFAULT_MAP_ID) {
  return getMapSlice("customEdges", mapId).filter(isVisibleToUser).map(sanitizeForUser);
}

/** Определяет пользовательскую область ведущего по точке [lng, lat] (ray-casting, 0.01 мс на клик). */
export function findCustomRealmAtPoint(lng, lat, mapId = DEFAULT_MAP_ID) {
  const list = getMapSlice("customRealms", mapId).filter(isVisibleToUser);
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    const ring = r.coords?.[0];
    if (Array.isArray(ring) && ring.length >= 3 && pointInRing(lng, lat, ring)) {
      return sanitizeForUser({ ...r, custom: true });
    }
  }
  return null;
}

/** Определяет пользовательскую область или каноническую провинцию по точке [lng, lat] с учётом прав видимости и правок кампании. */
export function findRealmAtPoint(lng, lat, mapId = DEFAULT_MAP_ID) {
  const customHit = findCustomRealmAtPoint(lng, lat, mapId);
  if (customHit) return customHit;
  if (mapId !== DEFAULT_MAP_ID) return null;
  for (const f of (realmsData.features ?? [])) {
    const g = f.geometry;
    if (!g) continue;
    const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    for (const rings of polys) {
      if (pointInRing(lng, lat, rings[0])) {
        const eff = getEffectiveRealm(f.properties.id, null, mapId);
        if (eff) return eff;
        break;
      }
    }
  }
  return null;
}

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function isHostilePair(blocA, blocB) {
  const sA = BLOCS[blocA]?.side ?? "neutral";
  const sB = BLOCS[blocB]?.side ?? "neutral";
  if ((sA === "north" && sB === "south") || (sA === "south" && sB === "north")) return true;
  if ((sA === "contested" && (sB === "north" || sB === "south")) ||
      (sB === "contested" && (sA === "north" || sA === "south"))) return true;
  return false;
}

const IMPERIAL_PROVINCE_IDS = new Set([
  "cintra", "attre", "nazair", "metinna", "geso", "ebbing", "maecht",
  "salm", "gemmera", "etolia", "vicovaro", "rowan", "nilfgaard", "toussaint"
]);

function resolveCanonicalEdgeGeometry(edge, ov) {
  if (Array.isArray(ov?.coords) && ov.coords.length >= 2) {
    const pts = ov.smooth !== false ? smoothBorderCoords(ov.coords, false, 3) : ov.coords;
    return { type: "LineString", coordinates: pts };
  }
  return edge.geometry;
}

/** Возвращает активные линии фронта GeoJSON (используется и слоем, и проверкой пересечения в линейке!). */
export function getActiveFrontlineGeoJSON(mapId = DEFAULT_MAP_ID) {
  const prefs = getViewPrefs();
  const pal = getBorderPalette(mapId);
  const mode = prefs.bordersMode || "1272";
  const rOverrides = mode === "campaign" ? getMapSlice("realmsOverrides", mapId) : {};
  const eOverrides = mode === "campaign" ? getMapSlice("edgesOverrides", mapId) : {};
  const blocById = new Map();
  const deletedRealms = new Set();
  for (const f of (realmsData.features ?? [])) {
    const id = f.properties.id;
    if (rOverrides[id]?.deleted) deletedRealms.add(id);
    blocById.set(id, rOverrides[id]?.bloc ?? f.properties.bloc);
  }
  const features = [];
  if (mapId === DEFAULT_MAP_ID) {
    for (const edge of (edgesData.features ?? [])) {
      const { a, b } = edge.properties;
      const eid = edge.properties.id || makeCanonicalEdgeId(a, b);
      const eOv = eOverrides[eid];
      if (eOv && !isVisibleToUser(eOv)) continue;
      if (deletedRealms.has(a) && deletedRealms.has(b)) continue;
      const ba = blocById.get(a) ?? edge.properties.bloc_a;
      const bb = blocById.get(b) ?? edge.properties.bloc_b;
      const forcedFront = eOv?.border_tier === "frontline" || eOv?.style === "frontline";
      const forcedNonFront = eOv?.border_tier && eOv.border_tier !== "frontline" && eOv?.style !== "frontline";
      if (forcedFront || (!forcedNonFront && isHostilePair(ba, bb))) {
        const rBorderCol = (mode === "campaign")
          ? ((rOverrides[a]?.useBorderColor && rOverrides[a]?.borderColor) || (rOverrides[b]?.useBorderColor && rOverrides[b]?.borderColor) || null)
          : null;
        const rBorderW = (mode === "campaign")
          ? ((rOverrides[a]?.useBorderColor && Number(rOverrides[a]?.borderWidth)) || (rOverrides[b]?.useBorderColor && Number(rOverrides[b]?.borderWidth)) || null)
          : null;
        const wVal = Math.max(0.3, Math.min(8, Number(eOv?.width) || Number(rBorderW) || Number(pal.frontlineWidth) || 1.85));
        features.push({
          type: "Feature",
          properties: {
            id: eid, a, b, bloc_a: ba, bloc_b: bb, custom: 0,
            color: eOv?.color || rBorderCol || pal.frontlineColor,
            accentColor: eOv?.accentColor || pal.frontlineAccentColor,
            opacity: Number.isFinite(Number(eOv?.opacity)) ? Number(eOv.opacity) : Number(pal.frontlineOpacity ?? 0.68),
            width: wVal
          },
          geometry: resolveCanonicalEdgeGeometry(edge, eOv)
        });
      }
    }
  }
  // Также включаем пользовательские границы типа frontline для точного расчёта пересечения фронта в линейке!
  if (mode === "campaign" || prefs.showCustomBorders !== false) {
    for (const ce of getCustomEdges(mapId)) {
      if ((ce.border_tier === "frontline" || ce.style === "frontline") && Array.isArray(ce.coords) && ce.coords.length >= 2) {
        const pts = ce.smooth !== false ? smoothBorderCoords(ce.coords, false, 3) : ce.coords;
        features.push({
          type: "Feature",
          properties: {
            id: ce.id, a: "custom", b: "custom", custom: 1,
            color: ce.color || pal.frontlineColor,
            accentColor: ce.accentColor || pal.frontlineAccentColor,
            opacity: Number.isFinite(Number(ce.opacity)) ? Number(ce.opacity) : 0.74,
            width: Math.max(0.3, Math.min(8, Number(ce.width) || Number(pal.frontlineWidth) || 1.85))
          },
          geometry: { type: "LineString", coordinates: pts }
        });
      }
    }
  }
  return { type: "FeatureCollection", features };
}

/** Возвращает не-фронтовые сухопутные границы с учётом правок ведущего (скрытие, смена стиля, ЛЮБОЙ цвет и толщина, перенос вершин). */
export function getNonFrontlineEdgesGeoJSON(mapId = DEFAULT_MAP_ID) {
  if (mapId !== DEFAULT_MAP_ID) return { canonical: EMPTY_FC, overriddenStyled: [] };
  const prefs = getViewPrefs();
  const pal = getBorderPalette(mapId);
  const mode = prefs.bordersMode || "1272";
  const rOverrides = mode === "campaign" ? getMapSlice("realmsOverrides", mapId) : {};
  const eOverrides = mode === "campaign" ? getMapSlice("edgesOverrides", mapId) : {};
  const blocById = new Map();
  const deletedRealms = new Set();
  for (const f of (realmsData.features ?? [])) {
    const id = f.properties.id;
    if (rOverrides[id]?.deleted) deletedRealms.add(id);
    blocById.set(id, rOverrides[id]?.bloc ?? f.properties.bloc);
  }
  const features = [];
  const customStyled = [];
  const tierColor = t => t === "toussaint" ? pal.toussaintColor
    : t === "imperial_frontier" ? pal.frontierColor
    : t === "imperial_province" ? pal.provinceColor : pal.kingdomColor;
  const tierOpacity = t => t === "toussaint" ? pal.toussaintOpacity
    : t === "imperial_frontier" ? pal.frontierOpacity
    : t === "imperial_province" ? pal.provinceOpacity : pal.kingdomOpacity;
  const tierWidth = t => t === "toussaint" ? pal.toussaintWidth
    : t === "imperial_frontier" ? pal.frontierWidth
    : t === "imperial_province" ? pal.provinceWidth : pal.kingdomWidth;

  for (const edge of (edgesData.features ?? [])) {
    const { a, b } = edge.properties;
    const eid = edge.properties.id || makeCanonicalEdgeId(a, b);
    const eOv = eOverrides[eid];
    if (eOv && !isVisibleToUser(eOv)) continue;
    if (deletedRealms.has(a) && deletedRealms.has(b)) continue;
    const ba = blocById.get(a) ?? edge.properties.bloc_a;
    const bb = blocById.get(b) ?? edge.properties.bloc_b;
    const forcedFront = eOv?.border_tier === "frontline" || eOv?.style === "frontline";
    const forcedNonFront = eOv?.border_tier && eOv.border_tier !== "frontline" && eOv?.style !== "frontline";
    if (forcedFront || (!forcedNonFront && isHostilePair(ba, bb))) continue;

    let tier = eOv?.border_tier || edge.properties.border_tier || "kingdom";
    if (!eOv?.border_tier && mode === "campaign" && (rOverrides[a]?.bloc || rOverrides[b]?.bloc)) {
      const impA = ba === "nilfgaard" || ba === "vassal" || IMPERIAL_PROVINCE_IDS.has(a);
      const impB = bb === "nilfgaard" || bb === "vassal" || IMPERIAL_PROVINCE_IDS.has(b);
      tier = (a === "toussaint" || b === "toussaint") ? "toussaint"
        : (impA && impB ? "imperial_province" : (impA !== impB ? "imperial_frontier" : "kingdom"));
    }

    if (tier === "imperial_province" && prefs.showProvinceBorders === false) continue;
    if (tier !== "imperial_province" && prefs.showKingdomBorders === false) continue;

    const rBorderCol = (mode === "campaign")
      ? ((rOverrides[a]?.useBorderColor && rOverrides[a]?.borderColor) || (rOverrides[b]?.useBorderColor && rOverrides[b]?.borderColor) || null)
      : null;
    const rBorderW = (mode === "campaign")
      ? ((rOverrides[a]?.useBorderColor && Number(rOverrides[a]?.borderWidth)) || (rOverrides[b]?.useBorderColor && Number(rOverrides[b]?.borderWidth)) || null)
      : null;
    const effW = Math.max(0.3, Math.min(8, Number(eOv?.width) || Number(rBorderW) || Number(tierWidth(tier)) || 1.15));

    const geom = resolveCanonicalEdgeGeometry(edge, eOv);
    if (eOv?.border_tier === "custom" || eOv?.style) {
      const defT = BORDER_TIERS[tier] ?? BORDER_TIERS.kingdom;
      customStyled.push({
        type: "Feature",
        properties: {
          id: eid,
          ru: eOv.ru || `${a} — ${b}`,
          border_tier: tier,
          style: eOv.style || defT.defaultStyle,
          color: eOv.color || rBorderCol || tierColor(tier),
          accentColor: eOv.accentColor || pal.frontlineAccentColor,
          opacity: Number.isFinite(Number(eOv.opacity)) ? Number(eOv.opacity) : Number(tierOpacity(tier) ?? 0.65),
          width: effW,
          gmOnly: eOv.gmOnly ? 1 : 0,
          custom: 0
        },
        geometry: geom
      });
    } else {
      features.push({
        type: "Feature",
        properties: {
          id: eid, a, b, bloc_a: ba, bloc_b: bb, border_tier: tier, custom: 0,
          color: eOv?.color || rBorderCol || tierColor(tier),
          opacity: Number.isFinite(Number(eOv?.opacity)) ? Number(eOv.opacity) : Number(tierOpacity(tier) ?? 0.58),
          width: effW
        },
        geometry: geom
      });
    }
  }
  return {
    canonical: { type: "FeatureCollection", features },
    overriddenStyled: customStyled
  };
}

// Различимые антикварные цвета государств для политической заливки на дальнем обзоре (zoom 4.0–5.5)
const POLITICAL_MAP_COLORS = {
  redania:       "#a83228",
  novigrad:      "#c85a2c",
  kaedwen:       "#c49532",
  kovir:         "#2e7b88",
  hengfors:      "#5a8448",
  skellige:      "#366894",
  mahakam:       "#7e6a56",
  brokilon:      "#236e46",
  temeria:       "#2b5a8e",
  aedirn:        "#a8742a",
  lyria:         "#4876a8",
  cidaris:       "#3c8294",
  velen:         "#746444",
  verden:        "#587d42",
  brugge:        "#6b8252",
  sodden:        "#885442",
  angren:        "#3e6a54",
  nilfgaard:     "#c29632",
  cintra:        "#366492",
  toussaint:     "#943462",
  dol_blathanna: "#4e8a54",
  attre:         "#446c8e",
  nazair:        "#983c34",
  metinna:       "#4c7a9c",
  geso:          "#8a4e36",
  ebbing:        "#3b7474",
  maecht:        "#465c8c",
  salm:          "#843c4e",
  gemmera:       "#7a3430",
  etolia:        "#4e7a48",
  vicovaro:      "#6a4c84",
  rowan:         "#5c7240",
  korath:        "#b4945a",
  haakland:      "#7c6d5c",
  zerrikania:    "#b85a32",
  ofir:          "#2a827c"
};

const HERALDRY_SPECS = {
  temeria:       { bg: "#1c222b", rim: "#b9c4d2", fg: "#dfe7f0", motif: "lilies" },
  redania:       { bg: "#8c2622", rim: "#d8b46a", fg: "#eef0f2", motif: "eagle" },
  nilfgaard:     { bg: "#151619", rim: "#e0b85c", fg: "#e6c064", motif: "sun" },
  kaedwen:       { bg: "#b68c32", rim: "#25262a", fg: "#1b1d21", motif: "unicorn" },
  aedirn:        { bg: "#1c1d21", rim: "#d8ad52", fg: "#c83c30", motif: "chevron" },
  lyria:         { bg: "#2b5278", rim: "#dfc06e", fg: "#e5c675", motif: "lozenges" },
  cintra:        { bg: "#264d73", rim: "#e0be68", fg: "#e5c46e", motif: "lions" },
  kovir:         { bg: "#7a2626", rim: "#d8b86a", fg: "#e6c878", motif: "chalice" },
  skellige:      { bg: "#25445c", rim: "#b8cad8", fg: "#e2edf5", motif: "ship" },
  toussaint:     { bg: "#6c284c", rim: "#e2be68", fg: "#ecd082", motif: "sun_cup" },
  mahakam:       { bg: "#3a3530", rim: "#c8a25c", fg: "#d8dde2", motif: "hammers" },
  brokilon:      { bg: "#1f4734", rim: "#a9c89a", fg: "#d4ebd0", motif: "bow" },
  zerrikania:    { bg: "#863422", rim: "#e2b85c", fg: "#ecc96e", motif: "dragon" },
  ofir:          { bg: "#1e5c62", rim: "#e4be66", fg: "#f0d284", motif: "sabers" },
  novigrad:      { bg: "#7c2c22", rim: "#e4bc62", fg: "#f4cf74", motif: "flame" },
  hengfors:      { bg: "#2e4838", rim: "#c6ba9a", fg: "#e2dfd4", motif: "axes" },
  dol_blathanna: { bg: "#2c4c38", rim: "#d8c27a", fg: "#efe6c8", motif: "flower" },
  // Оккупированный Север (5 канонических княжеств и королевств)
  cidaris:       { bg: "#1c4462", rim: "#cca65c", fg: "#e8ca74", motif: "seahorse", label: "Цидарис и Керак" },
  verden:        { bg: "#18191d", rim: "#c6a054", fg: "#e2be64", motif: "chequy",   label: "Верден" },
  brugge:        { bg: "#1e3c30", rim: "#c8a862", fg: "#e2eaf0", motif: "bridge",   label: "Бругге" },
  sodden:        { bg: "#6c2224", rim: "#d2ae60", fg: "#e6ecf2", motif: "obelisk",  label: "Содден" },
  angren:        { bg: "#1b3626", rim: "#be9c56", fg: "#e4c26e", motif: "stag",     label: "Ангрен" },
  // Провинции в составе Империи Нильфгаард
  attre:         { bg: "#244366", rim: "#cfa95c", fg: "#e8c874", motif: "lions",    imperial: true, label: "Аттре" },
  nazair:        { bg: "#762220", rim: "#cfa95c", fg: "#e6d8c0", motif: "towers",   imperial: true, label: "Назаир" },
  metinna:       { bg: "#224668", rim: "#d4b264", fg: "#edf2f7", motif: "horse",    imperial: true, label: "Метинна" },
  geso:          { bg: "#5a2824", rim: "#bfa062", fg: "#e2c47c", motif: "sabers",   imperial: true, label: "Гесо" },
  ebbing:        { bg: "#1f4a50", rim: "#c8a862", fg: "#e6f0f2", motif: "heron",    imperial: true, label: "Эббинг" },
  maecht:        { bg: "#1f3254", rim: "#d4b060", fg: "#ebd07a", motif: "pikes",    imperial: true, label: "Маэхт" },
  salm:          { bg: "#642234", rim: "#d8b464", fg: "#ecd07e", motif: "griffin",  imperial: true, label: "Сальм" },
  gemmera:       { bg: "#261a1c", rim: "#c89e54", fg: "#d86452", motif: "gauntlet", imperial: true, label: "Геммера" },
  etolia:        { bg: "#22462e", rim: "#d8b664", fg: "#eed07c", motif: "wheat",    imperial: true, label: "Этолия" },
  vicovaro:      { bg: "#28224a", rim: "#d8b460", fg: "#f0d07a", motif: "chalice",  imperial: true, label: "Виковаро" },
  rowan:         { bg: "#233c28", rim: "#c6a25c", fg: "#e4c274", motif: "stag",     imperial: true, label: "Рован" }
};

const HERALDRY_LABELS_RU = {
  temeria: "Темерия", redania: "Редания", nilfgaard: "Нильфгаард", kaedwen: "Каэдвен",
  aedirn: "Аэдирн", lyria: "Лирия и Ривия", cintra: "Цинтра", kovir: "Ковир и Повисс",
  skellige: "Скеллиге", toussaint: "Туссент", mahakam: "Махакам", brokilon: "Брокилон",
  zerrikania: "Зеррикания", ofir: "Офир", novigrad: "Новиград", hengfors: "Хенгфорс",
  dol_blathanna: "Дол Блатанна", cidaris: "Цидарис и Керак", verden: "Верден",
  brugge: "Бругге", sodden: "Содден", angren: "Ангрен", attre: "Аттре", nazair: "Назаир",
  metinna: "Метинна", geso: "Гесо", ebbing: "Эббинг", maecht: "Маэхт", salm: "Сальм",
  gemmera: "Геммера", etolia: "Этолия", vicovaro: "Виковаро", rowan: "Рован"
};

export function getHeraldryCatalog() {
  return Object.keys(HERALDRY_SPECS)
    .map(id => ({ id, label: HERALDRY_LABELS_RU[id] || HERALDRY_SPECS[id]?.label || id, url: `${MOD_PATH}/assets/heraldry/${id}.webp` }))
    .sort((a, b) => a.label.localeCompare(b.label, "ru"));
}

function registerHeraldryIcons(map) {
  const paintedAdded = new Set();
  const releaseAllHeraldryBitmaps = () => {
    for (const bmp of heraldryImages.values()) bmp?.close?.();
    heraldryImages.clear();
    heraldryAssetsPromise = null;
  };
  const applyAll = () => {
    if (!map) return;
    for (const [id, sp] of Object.entries(HERALDRY_SPECS)) {
      const key = `herald_${id}`;
      const painted = heraldryImages.get(id);
      if (painted) {
        if (paintedAdded.has(id)) continue;
        try {
          if (map.hasImage(key)) map.removeImage(key);
          map.addImage(key, painted, { pixelRatio: 2 });
          paintedAdded.add(id);
        } finally {
          // Сразу освобождаем GPU ImageBitmap после копирования в атлас MapLibre (0 утечек VRAM; при переоткрытии карты декодируется за ~2 мс из IDB!)
          painted.close?.();
          heraldryImages.delete(id);
        }
        continue;
      }
      if (map.hasImage(key)) continue;
      const c = document.createElement("canvas");
      c.width = 56;
      c.height = 64;
      const g = c.getContext("2d");
      g.fillStyle = sp.bg;
      g.beginPath();
      g.moveTo(8, 6); g.lineTo(48, 6); g.lineTo(48, 28);
      g.quadraticCurveTo(48, 48, 28, 58); g.quadraticCurveTo(8, 48, 8, 28);
      g.closePath(); g.fill();
      g.lineWidth = 2.0; g.strokeStyle = sp.rim; g.stroke();
      map.addImage(key, g.getImageData(0, 0, 56, 64), { pixelRatio: 2 });
    }
    if (heraldryImages.size === 0 && paintedAdded.size > 0) {
      heraldryAssetsPromise = null;
    }
  };
  applyAll();
  // Если гербы ещё не загружены — подгружаем атлас из IDB/сети по требованию и сразу освобождаем ImageBitmap после addImage!
  if (paintedAdded.size < Object.keys(HERALDRY_SPECS).length) {
    startHeraldryLoading().then(() => {
      if (!map || !map.style) {
        releaseAllHeraldryBitmaps();
        return;
      }
      try { applyAll(); map.triggerRepaint?.(); } catch { releaseAllHeraldryBitmaps(); }
    }).catch(() => { releaseAllHeraldryBitmaps(); });
  }
}

const SAME_NAME_CITY_REALMS = new Set([
  "novigrad", "dol_blathanna", "cintra", "mahakam", "brugge", "cidaris", "attre", "salm"
]);

function geomContainsPt(geom, x, y) {
  if (!geom) return true;
  const polys = geom.type === "Polygon" ? [geom.coordinates] : geom.type === "MultiPolygon" ? geom.coordinates : [];
  for (const rings of polys) {
    if (rings?.[0] && pointInRing(x, y, rings[0])) return true;
  }
  return false;
}

function resolveClearRealmAnchor(llng, llat, places, geom, isArchipelago = false) {
  const scoreAt = (x, y) => {
    let worst = 999;
    for (const p of places) {
      if ((Number(p.tier) || 3) >= 4 && !p.custom) continue;
      // В 3/4-проекции здание растёт вверх (+lat от p.lat), а герб растёт вверх (+lat от y)
      const dx = Math.abs(x - Number(p.lng)) / 0.46;
      const dyRaw = y - Number(p.lat);
      const dy = dyRaw >= 0 ? dyRaw / 0.56 : (-dyRaw) / 0.62;
      const d = Math.hypot(dx, dy);
      if (d < worst) worst = d;
    }
    return worst;
  };
  let bestX = llng;
  let bestY = llat;
  let bestS = scoreAt(llng, llat);
  if (bestS >= 1.0) return [bestX, bestY];

  for (const rad of [0.46, 0.78]) {
    for (let k = 0; k < 12; k++) {
      const ang = (Math.PI * 2 * k) / 12;
      const cx = llng + Math.cos(ang) * rad * 1.12;
      const cy = llat + Math.sin(ang) * rad * 0.88;
      if (!isArchipelago && !geomContainsPt(geom, cx, cy)) continue;
      const sc = scoreAt(cx, cy);
      if (sc > bestS + 0.08) {
        bestS = sc;
        bestX = Number(cx.toFixed(4));
        bestY = Number(cy.toFixed(4));
      }
    }
  }
  return [bestX, bestY];
}

function buildRealmsGeoJSON(mode, mapId) {
  if (mapId !== DEFAULT_MAP_ID) return { polys: EMPTY_FC, labels: EMPTY_FC };
  const prefs = getViewPrefs();
  const showPlaces = prefs.showPlaces !== false;
  const places = showPlaces ? getAllVisiblePlaces(mapId) : [];
  const overrides = mode === "campaign" ? getMapSlice("realmsOverrides", mapId) : {};
  const polys = [];
  const labels = [];

  for (const f of (realmsData.features ?? [])) {
    const id = f.properties.id;
    const ov = overrides[id] ?? {};
    if (!isVisibleToUser({ ...f.properties, ...ov })) continue;
    const bloc = ov.bloc ?? f.properties.bloc;
    const basePolColor = POLITICAL_MAP_COLORS[id] ?? f.properties.color;
    const color = ov.color ?? (ov.bloc ? (BLOCS[ov.bloc]?.color ?? basePolColor) : basePolColor);
    const washColor = (ov.useBorderColor && ov.borderColor) ? ov.borderColor : color;
    const ru = ov.ru ?? f.properties.ru;
    const isImpProv = IMPERIAL_PROVINCE_IDS.has(id) && id !== "toussaint" && id !== "nilfgaard" && id !== "cintra";

    let geom = f.geometry;
    if (Array.isArray(ov.coords) && ov.coords[0]?.length >= 4) {
      const ring = ov.smooth !== false ? smoothBorderCoords(ov.coords[0], true, 3) : ov.coords[0];
      geom = { type: "Polygon", coordinates: [ring] };
    }

    if (!ov.hideFill) {
      polys.push({
        type: "Feature",
        properties: { id, ru, bloc, color, washColor, custom: 0, impProv: isImpProv ? 1 : 0 },
        geometry: geom
      });
    }

    const rawLng = Number.isFinite(ov.label_lng) ? ov.label_lng : f.properties.label_lng;
    const rawLat = Number.isFinite(ov.label_lat) ? ov.label_lat : f.properties.label_lat;
    if (!ov.hideLabel && Number.isFinite(rawLng) && Number.isFinite(rawLat)) {
      const [llng, llat] = places.length
        ? resolveClearRealmAnchor(rawLng, rawLat, places, geom, id === "skellige")
        : [rawLng, rawLat];
      const herald = HERALDRY_SPECS[id] ? `herald_${id}` : "";
      const sort = id === "toussaint" ? 0 : (herald ? 2 : (isImpProv ? 4 : 5));
      const cleanRu = ru.replace(/\s*\([^)]*\)\s*/g, "").replace(/^Вольный город\s+/i, "");
      const suppressDupText = (showPlaces && !ov.ru && SAME_NAME_CITY_REALMS.has(id)) || (id === "korath" && !ov.ru);
      const lbl = suppressDupText ? "" : cleanRu;
      if (herald || lbl) {
        labels.push({
          type: "Feature",
          properties: {
            id,
            ru: cleanRu,
            lbl,
            bloc,
            herald,
            impProv: isImpProv ? 1 : 0,
            sort
          },
          geometry: { type: "Point", coordinates: [llng, llat] }
        });
      }
    }
  }

  labels.sort((a, b) => (a.properties.sort ?? 5) - (b.properties.sort ?? 5));
  return {
    polys: { type: "FeatureCollection", features: polys },
    labels: { type: "FeatureCollection", features: labels }
  };
}

function ensureClockwiseRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4) return ring;
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area > 0 ? [...ring].reverse() : ring;
}

function buildCustomRealmsGeoJSON(mapId) {
  const list = getMapSlice("customRealms", mapId).filter(isVisibleToUser);
  const polys = [];
  const borders = [];
  const labels = [];
  for (const r of list) {
    if (!Array.isArray(r.coords) || !r.coords[0] || r.coords[0].length < 3) continue;
    const rawRing = r.coords[0];
    const ring = ensureClockwiseRing(r.smooth !== false ? smoothBorderCoords(rawRing, true, 3) : rawRing);
    const fillCol = r.color || "#8c5c42";
    const props = {
      id: r.id,
      ru: r.ru,
      bloc: r.bloc || "custom",
      color: fillCol,
      borderColor: r.borderColor || fillCol,
      borderWidth: Math.max(0.3, Math.min(8, Number(r.borderWidth) || 1.4)),
      borderOpacity: Number.isFinite(Number(r.borderOpacity)) ? Number(r.borderOpacity) : 0.72,
      borderStyle: r.borderStyle || "dashed",
      gmOnly: r.gmOnly ? 1 : 0,
      custom: 1
    };
    if (!r.hideFill) {
      polys.push({ type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: [ring] } });
    }
    if (r.borderStyle !== "none") {
      borders.push({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: ring } });
    }
    if (!r.hideLabel) {
      const pts = rawRing.length > 1 && rawRing[0][0] === rawRing[rawRing.length - 1][0] && rawRing[0][1] === rawRing[rawRing.length - 1][1]
        ? rawRing.slice(0, -1) : rawRing;
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      labels.push({
        type: "Feature",
        properties: {
          id: r.id,
          ru: r.ru,
          herald: r.herald && HERALDRY_SPECS[r.herald] ? `herald_${r.herald}` : "",
          gmOnly: r.gmOnly ? 1 : 0
        },
        geometry: { type: "Point", coordinates: [cx, cy] }
      });
    }
  }
  return {
    polys: { type: "FeatureCollection", features: polys },
    borders: { type: "FeatureCollection", features: borders },
    labels: { type: "FeatureCollection", features: labels }
  };
}

function buildCustomEdgesGeoJSON(mapId, extraStyled = []) {
  const features = [...extraStyled];
  for (const ce of getCustomEdges(mapId)) {
    if (!Array.isArray(ce.coords) || ce.coords.length < 2) continue;
    const pts = ce.smooth !== false ? smoothBorderCoords(ce.coords, false, 3) : ce.coords;
    const defT = BORDER_TIERS[ce.border_tier] ?? BORDER_TIERS.kingdom;
    const style = ce.border_tier === "frontline" ? "frontline" : (ce.style || defT.defaultStyle);
    features.push({
      type: "Feature",
      properties: {
        id: ce.id,
        ru: ce.ru || "Граница",
        border_tier: ce.border_tier || "kingdom",
        style,
        color: ce.color || defT.defaultColor,
        accentColor: ce.accentColor || "#cfa86e",
        opacity: Number.isFinite(Number(ce.opacity)) ? Number(ce.opacity) : (ce.gmOnly ? 0.52 : 0.72),
        width: Number(ce.width) || 1.4,
        gmOnly: ce.gmOnly ? 1 : 0,
        custom: 1
      },
      geometry: { type: "LineString", coordinates: pts }
    });
  }
  return { type: "FeatureCollection", features };
}

export const BORDER_INTERACTIVE_LAYERS = [
  "vm-custom-edges-dashed",
  "vm-custom-edges-dotted",
  "vm-custom-edges-solid",
  "vm-custom-edges-front",
  "vm-realm-edges-kingdom",
  "vm-realm-edges-province",
  "vm-frontline-line"
];

export function addRealmsLayers(map, beforeForest = undefined) {
  registerHeraldryIcons(map);
  map.addSource("vm-src-realms", { type: "geojson", data: EMPTY_FC, maxzoom: 8 });
  map.addSource("vm-src-realm-edges", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-realms-lbl", { type: "geojson", data: EMPTY_FC, maxzoom: 7 });
  map.addSource("vm-src-frontline", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-custom-realms", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-custom-realms-borders", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-custom-realms-lbl", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-custom-edges", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-realm-draft", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-geom-edit", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });

  // 1. ЦВЕТНЫЕ ЛЕНТЫ ВДОЛЬ ЛИНИЙ ГРАНИЦ ГОСУДАРСТВ (строго внутри контура границы, БЕЗ закраски всей территории
  //    и БЕЗ невидимых полигонов overdraw — клик по государству обрабатывается чистым JS ray-casting за 0.02 мс!)
  map.addLayer({
    id: "vm-realms-border-wash",
    type: "line",
    source: "vm-src-realms",
    layout: { "line-cap": "butt", "line-join": "bevel" },
    paint: {
      "line-color": ["coalesce", ["get", "washColor"], ["get", "color"]],
      "line-offset": ["interpolate", ["linear"], ["zoom"], 4.0, 4.6, 5.4, 3.4, 7.5, 2.2],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4.0, 9.6, 5.4, 6.8, 7.5, 4.0],
      "line-blur": ["interpolate", ["linear"], ["zoom"], 4.0, 4.6, 5.4, 3.2, 7.5, 2.2],
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 4.0, 0.76, 5.1, 0.56, 6.1, 0.26, 7.6, 0.14]
    }
  });

  map.addLayer({
    id: "vm-realms-border",
    type: "line",
    source: "vm-src-realms",
    layout: { "line-cap": "butt", "line-join": "bevel" },
    paint: {
      "line-color": ["coalesce", ["get", "washColor"], ["get", "color"]],
      "line-offset": ["interpolate", ["linear"], ["zoom"], 4.0, 1.35, 6.0, 1.1, 8.0, 0.85],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4.0, 2.3, 5.5, 1.85, 8.0, 1.3],
      "line-blur": 0.3,
      "line-opacity": ["interpolate", ["linear"], ["zoom"], 4.0, 0.90, 5.2, 0.72, 6.2, 0.40, 7.8, 0.22]
    }
  });

  map.addLayer({
    id: "vm-custom-realms-border-wash",
    type: "line",
    source: "vm-src-custom-realms",
    layout: { visibility: "none", "line-cap": "butt", "line-join": "bevel" },
    paint: {
      "line-color": ["coalesce", ["get", "borderColor"], ["get", "color"]],
      "line-offset": ["interpolate", ["linear"], ["zoom"], 4.0, 4.2, 5.4, 3.2, 7.5, 2.0],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4.0, 8.8, 5.4, 6.2, 7.5, 3.6],
      "line-blur": ["interpolate", ["linear"], ["zoom"], 4.0, 4.2, 5.4, 3.0, 7.5, 2.0],
      "line-opacity": [
        "interpolate", ["linear"], ["zoom"],
        4.0, ["case", ["==", ["get", "gmOnly"], 1], 0.48, 0.74],
        5.2, ["case", ["==", ["get", "gmOnly"], 1], 0.34, 0.52],
        6.2, 0.24,
        7.6, 0.12
      ]
    }
  });

  // 2. ПОВЕРХ 3/4-ЛЕСА (ПОД ГОРОДАМИ И ПОДПИСЯМИ): любые цвета и любая толщина границ по выбору ведущего
  map.addLayer({
    id: "vm-realm-edges-casing",
    type: "line",
    source: "vm-src-realm-edges",
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#100f0d",
      "line-opacity": 0.36,
      "line-blur": 0.5,
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "width"], 1.15], 1.65],
        8, ["*", ["coalesce", ["get", "width"], 1.15], 2.65]
      ]
    }
  });

  map.addLayer({
    id: "vm-realm-edges-kingdom",
    type: "line",
    source: "vm-src-realm-edges",
    filter: ["!=", ["get", "border_tier"], "imperial_province"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#c8bca0"],
      "line-opacity": ["coalesce", ["get", "opacity"], 0.58],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "width"], 1.15], 0.92],
        8, ["*", ["coalesce", ["get", "width"], 1.15], 1.55]
      ],
      "line-dasharray": [5.4, 3.0]
    }
  });

  map.addLayer({
    id: "vm-realm-edges-province",
    type: "line",
    source: "vm-src-realm-edges",
    filter: ["==", ["get", "border_tier"], "imperial_province"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#b8a47c"],
      "line-opacity": ["coalesce", ["get", "opacity"], 0.42],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "width"], 0.9], 0.92],
        8, ["*", ["coalesce", ["get", "width"], 0.9], 1.55]
      ],
      "line-dasharray": [2.6, 3.0]
    }
  });

  // Линия фронта с полной поддержкой любых цветов и любой толщины
  map.addLayer({
    id: "vm-frontline-glow",
    type: "line",
    source: "vm-src-frontline",
    filter: ["!=", ["get", "custom"], 1],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#120a09",
      "line-opacity": 0.44,
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "width"], 1.85], 1.65],
        8, ["*", ["coalesce", ["get", "width"], 1.85], 2.8]
      ],
      "line-blur": 0.9
    }
  });

  map.addLayer({
    id: "vm-frontline-line",
    type: "line",
    source: "vm-src-frontline",
    filter: ["!=", ["get", "custom"], 1],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#a83a2c"],
      "line-opacity": ["coalesce", ["get", "opacity"], 0.68],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "width"], 1.85], 0.86],
        8, ["*", ["coalesce", ["get", "width"], 1.85], 1.45]
      ]
    }
  });

  map.addLayer({
    id: "vm-frontline-gold",
    type: "line",
    source: "vm-src-frontline",
    filter: ["!=", ["get", "custom"], 1],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "accentColor"], "#cfa86e"],
      "line-opacity": ["*", 0.78, ["coalesce", ["get", "opacity"], 0.68]],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "width"], 1.85], 0.42],
        8, ["*", ["coalesce", ["get", "width"], 1.85], 0.65]
      ],
      "line-dasharray": [5.2, 3.4]
    }
  });

  // Контуры пользовательских областей ГМ (скрыты пока пользовательских областей нет!)
  map.addLayer({
    id: "vm-custom-realms-border-casing",
    type: "line",
    source: "vm-src-custom-realms-borders",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#100f0d",
      "line-opacity": 0.40,
      "line-blur": 0.5,
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 1.6],
        8, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 2.55]
      ]
    }
  });
  map.addLayer({
    id: "vm-custom-realms-border",
    type: "line",
    source: "vm-src-custom-realms-borders",
    filter: ["all", ["!=", ["get", "borderStyle"], "solid"], ["!=", ["get", "borderStyle"], "dotted"]],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "borderColor"], ["get", "color"]],
      "line-opacity": ["coalesce", ["get", "borderOpacity"], 0.72],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 0.9],
        8, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 1.5]
      ],
      "line-dasharray": [4.6, 2.6]
    }
  });
  map.addLayer({
    id: "vm-custom-realms-border-dotted",
    type: "line",
    source: "vm-src-custom-realms-borders",
    filter: ["==", ["get", "borderStyle"], "dotted"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "borderColor"], ["get", "color"]],
      "line-opacity": ["coalesce", ["get", "borderOpacity"], 0.72],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 0.85],
        8, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 1.4]
      ],
      "line-dasharray": [2.2, 2.6]
    }
  });
  map.addLayer({
    id: "vm-custom-realms-border-solid",
    type: "line",
    source: "vm-src-custom-realms-borders",
    filter: ["==", ["get", "borderStyle"], "solid"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "borderColor"], ["get", "color"]],
      "line-opacity": ["coalesce", ["get", "borderOpacity"], 0.72],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 0.9],
        8, ["*", ["coalesce", ["get", "borderWidth"], 1.4], 1.5]
      ]
    }
  });

  // Пользовательские и индивидуально окрашенные границы ГМ (скрыты пока пусты!)
  map.addLayer({
    id: "vm-custom-edges-casing",
    type: "line",
    source: "vm-src-custom-edges",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#100f0d",
      "line-opacity": 0.40,
      "line-blur": 0.55,
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, ["*", ["get", "width"], 1.55], 8, ["*", ["get", "width"], 2.35]]
    }
  });
  map.addLayer({
    id: "vm-custom-edges-dashed",
    type: "line",
    source: "vm-src-custom-edges",
    filter: ["==", ["get", "style"], "dashed"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-opacity": ["coalesce", ["get", "opacity"], 0.72],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, ["*", ["get", "width"], 0.9], 8, ["*", ["get", "width"], 1.45]],
      "line-dasharray": [5.2, 3.0]
    }
  });
  map.addLayer({
    id: "vm-custom-edges-dotted",
    type: "line",
    source: "vm-src-custom-edges",
    filter: ["==", ["get", "style"], "dotted"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-opacity": ["coalesce", ["get", "opacity"], 0.68],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, ["*", ["get", "width"], 0.85], 8, ["*", ["get", "width"], 1.35]],
      "line-dasharray": [2.4, 2.8]
    }
  });
  map.addLayer({
    id: "vm-custom-edges-solid",
    type: "line",
    source: "vm-src-custom-edges",
    filter: ["==", ["get", "style"], "solid"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-opacity": ["coalesce", ["get", "opacity"], 0.75],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, ["*", ["get", "width"], 0.9], 8, ["*", ["get", "width"], 1.45]]
    }
  });
  map.addLayer({
    id: "vm-custom-edges-front",
    type: "line",
    source: "vm-src-custom-edges",
    filter: ["==", ["get", "style"], "frontline"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-opacity": ["coalesce", ["get", "opacity"], 0.78],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, ["*", ["get", "width"], 1.15], 8, ["*", ["get", "width"], 1.9]]
    }
  });
  map.addLayer({
    id: "vm-custom-edges-front-accent",
    type: "line",
    source: "vm-src-custom-edges",
    filter: ["==", ["get", "style"], "frontline"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "accentColor"], "#cfa86e"],
      "line-opacity": ["*", 0.82, ["coalesce", ["get", "opacity"], 0.78]],
      "line-width": [
        "interpolate", ["linear"], ["zoom"],
        4, ["*", ["coalesce", ["get", "width"], 1.8], 0.42],
        8, ["*", ["coalesce", ["get", "width"], 1.8], 0.65]
      ],
      "line-dasharray": [5.0, 3.2]
    }
  });
}

/** Текстовые подписи держав и провинций — добавляются ПОВЕРХ построек (vm-places-stamps), но ПОД барьером коллизий крыш (vm-places-bldg-guard). */
export function addRealmsOverlayLabelsLayer(map) {
  // Подписи держав с гербами (строго под щитом герба)
  map.addLayer({
    id: "vm-realms-labels",
    type: "symbol",
    source: "vm-src-realms-lbl",
    minzoom: 4.0,
    maxzoom: 7.8,
    filter: ["all", ["!=", ["get", "herald"], ""], ["!=", ["get", "lbl"], ""]],
    layout: {
      "symbol-sort-key": ["get", "sort"],
      "text-field": ["get", "lbl"],
      "text-font": ["Witcher SC Bold"],
      "text-variable-anchor-offset": [
        "top", [0, 0.46],
        "left", [1.45, -0.75],
        "right", [-1.45, -0.75],
        "bottom", [0, -3.2]
      ],
      "text-padding": 1,
      "text-size": [
        "interpolate", ["linear"], ["zoom"],
        4, 11.6,
        6.5, 16.0
      ],
      "text-letter-spacing": 0.14,
      "text-transform": "uppercase",
      "text-max-width": 11
    },
    paint: {
      "text-color": [
        "case",
        ["==", ["get", "id"], "toussaint"], "rgba(244, 226, 182, 0.92)",
        "rgba(238, 228, 204, 0.86)"
      ],
      "text-halo-color": "rgba(9, 11, 15, 0.90)",
      "text-halo-width": 1.75
    }
  });

  // Подписи регионов и провинций без щитов — с 5-сторонним автообтеканием построек!
  map.addLayer({
    id: "vm-realms-labels-plain",
    type: "symbol",
    source: "vm-src-realms-lbl",
    minzoom: 4.2,
    maxzoom: 7.8,
    filter: ["all", ["==", ["get", "herald"], ""], ["!=", ["get", "lbl"], ""]],
    layout: {
      "symbol-sort-key": ["get", "sort"],
      "text-field": ["get", "lbl"],
      "text-font": ["Witcher SC Bold"],
      "text-variable-anchor": ["center", "top", "bottom", "left", "right"],
      "text-radial-offset": 0.36,
      "text-padding": 2,
      "text-size": [
        "interpolate", ["linear"], ["zoom"],
        4.2, ["case", ["==", ["get", "impProv"], 1], 9.8, 10.8],
        6.5, ["case", ["==", ["get", "impProv"], 1], 13.4, 14.8]
      ],
      "text-letter-spacing": ["case", ["==", ["get", "impProv"], 1], 0.17, 0.14],
      "text-transform": "uppercase",
      "text-max-width": 11
    },
    paint: {
      "text-color": [
        "case",
        ["==", ["get", "impProv"], 1], "rgba(232, 208, 156, 0.84)",
        "rgba(234, 224, 200, 0.84)"
      ],
      "text-halo-color": "rgba(9, 11, 15, 0.88)",
      "text-halo-width": 1.65
    }
  });

  map.addLayer({
    id: "vm-custom-realms-labels",
    type: "symbol",
    source: "vm-src-custom-realms-lbl",
    layout: {
      visibility: "none",
      "text-field": ["get", "ru"],
      "text-font": ["Witcher SC Bold"],
      "text-variable-anchor": ["center", "top", "bottom", "left", "right"],
      "text-radial-offset": 0.35,
      "text-size": ["interpolate", ["linear"], ["zoom"], 4, 12, 7.5, 16],
      "text-letter-spacing": 0.1
    },
    paint: {
      "text-color": "#efe0bc",
      "text-halo-color": "rgba(10, 12, 16, 0.90)",
      "text-halo-width": 1.6
    }
  });
}

/** Гербовые щиты 17 государств и интерактивный редактор контуров — строго ПОВЕРХ построек и барьера крыш (0 перекрытия постройками!). */
export function addRealmsHeraldryAndEditorLayers(map) {
  map.addLayer({
    id: "vm-realms-heraldry",
    type: "symbol",
    source: "vm-src-realms-lbl",
    minzoom: 4.0,
    maxzoom: 7.5,
    filter: ["!=", ["get", "herald"], ""],
    layout: {
      "symbol-sort-key": ["get", "sort"],
      "icon-image": ["get", "herald"],
      "icon-anchor": "bottom",
      "icon-size": [
        "interpolate", ["linear"], ["zoom"],
        4.0, ["case", ["==", ["get", "impProv"], 1], 0.30, 0.36],
        5.4, ["case", ["==", ["get", "impProv"], 1], 0.39, 0.46],
        7.0, ["case", ["==", ["get", "impProv"], 1], 0.50, 0.60]
      ],
      "icon-offset": [0, -6],
      "icon-padding": 1,
      "icon-allow-overlap": false
    },
    paint: { "icon-opacity": 0.96 }
  });

  map.addLayer({
    id: "vm-custom-realms-heraldry",
    type: "symbol",
    source: "vm-src-custom-realms-lbl",
    minzoom: 4.0,
    maxzoom: 7.8,
    filter: ["!=", ["get", "herald"], ""],
    layout: {
      visibility: "none",
      "icon-image": ["get", "herald"],
      "icon-anchor": "bottom",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 4.0, 0.34, 5.4, 0.44, 7.0, 0.56],
      "icon-offset": [0, -8],
      "icon-padding": 1,
      "icon-allow-overlap": false
    },
    paint: { "icon-opacity": 0.96 }
  });

  // Черновик рисования новой области или границы (скрыт пока не рисуем!)
  map.addLayer({
    id: "vm-realm-draft-fill",
    type: "fill",
    source: "vm-src-realm-draft",
    filter: ["==", ["geometry-type"], "Polygon"],
    layout: { visibility: "none" },
    paint: { "fill-color": "#cfb074", "fill-opacity": 0.16 }
  });
  map.addLayer({
    id: "vm-realm-draft-line",
    type: "line",
    source: "vm-src-realm-draft",
    layout: { visibility: "none" },
    paint: { "line-color": "#ebd094", "line-width": 2.0, "line-dasharray": [4, 2.5] }
  });
  map.addLayer({
    id: "vm-realm-draft-pts",
    type: "circle",
    source: "vm-src-realm-draft",
    filter: ["==", ["geometry-type"], "Point"],
    layout: { visibility: "none" },
    paint: { "circle-radius": 4.8, "circle-color": "#c84c38", "circle-stroke-color": "#f6f0e2", "circle-stroke-width": 1.5 }
  });

  // Интерактивный редактор вершин существующих границ и областей на карте (скрыт пока не активен!)
  map.addLayer({
    id: "vm-geom-edit-fill",
    type: "fill",
    source: "vm-src-geom-edit",
    filter: ["==", ["geometry-type"], "Polygon"],
    layout: { visibility: "none" },
    paint: { "fill-color": "#e8c06c", "fill-opacity": 0.12 }
  });
  map.addLayer({
    id: "vm-geom-edit-line",
    type: "line",
    source: "vm-src-geom-edit",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#f4d284", "line-width": 2.4, "line-dasharray": [3.5, 2.0] }
  });
  map.addLayer({
    id: "vm-geom-edit-mids",
    type: "circle",
    source: "vm-src-geom-edit",
    filter: ["all", ["==", ["geometry-type"], "Point"], ["==", ["get", "kind"], "mid"]],
    layout: { visibility: "none" },
    paint: { "circle-radius": 4.2, "circle-color": "#5ea878", "circle-stroke-color": "#14181d", "circle-stroke-width": 1.3, "circle-opacity": 0.92 }
  });
  map.addLayer({
    id: "vm-geom-edit-pts",
    type: "circle",
    source: "vm-src-geom-edit",
    filter: ["all", ["==", ["geometry-type"], "Point"], ["==", ["get", "kind"], "vtx"]],
    layout: { visibility: "none" },
    paint: { "circle-radius": 6.0, "circle-color": "#e8c06c", "circle-stroke-color": "#15171c", "circle-stroke-width": 1.8 }
  });
}

let lastRealmsUploadMap = null;
let lastRealmsUploadSig = "";
let lastRealmsCasingSig = "";
let cachedRealmsCounts = {
  canonEdges: 0,
  front: 0,
  custPolys: 0,
  custBorders: 0,
  custLabels: 0,
  custHasHeralds: false,
  custEdges: 0
};

export function refreshRealmsLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map || !map.getSource("vm-src-realms")) return;
  const prefs = getViewPrefs();
  const pal = getBorderPalette(mapId);
  const mode = prefs.bordersMode || "1272";
  const showBorders = mode !== "off";
  const showFills = showBorders && prefs.showRealmFills !== false;
  const showLabels = showBorders && prefs.showRealmLabels !== false;
  const showFront = showBorders && prefs.showFrontline !== false;
  const showCust = showBorders && prefs.showCustomBorders !== false;
  const showPlaces = prefs.showPlaces !== false;
  const showKingdom = prefs.showKingdomBorders !== false;
  const showProvince = prefs.showProvinceBorders !== false;

  const casingCol = pal.casingColor || "#100f0d";
  const casingOp = Number.isFinite(Number(pal.casingOpacity)) ? Number(pal.casingOpacity) : 0.36;
  const casingSig = `${casingCol}|${casingOp}`;
  if (lastRealmsUploadMap !== map || lastRealmsCasingSig !== casingSig) {
    lastRealmsCasingSig = casingSig;
    for (const cid of ["vm-realm-edges-casing", "vm-frontline-glow", "vm-custom-realms-border-casing", "vm-custom-edges-casing"]) {
      if (map.getLayer(cid)) {
        map.setPaintProperty(cid, "line-color", casingCol);
        map.setPaintProperty(cid, "line-opacity", cid === "vm-frontline-glow" ? Math.min(1, casingOp * 1.2) : casingOp);
      }
    }
  }

  // Мемоизируем тяжёлую сборку и загрузку 8 GeoJSON-источников по ревизиям (переключение showHeraldry / showRealmLabels / showRealmFills делает 0 setData!)
  const dataSig = [
    mapId,
    isGM() ? 1 : 0,
    mode,
    showBorders ? 1 : 0,
    showPlaces ? 1 : 0,
    showKingdom ? 1 : 0,
    showProvince ? 1 : 0,
    showFront ? 1 : 0,
    showCust ? 1 : 0,
    realmsData.features?.length ?? 0,
    edgesData.features?.length ?? 0,
    getStoreRevision("realmsOverrides"),
    getStoreRevision("edgesOverrides"),
    getStoreRevision("customRealms"),
    getStoreRevision("customEdges"),
    getStoreRevision("borderPalette"),
    getStoreRevision("placesOverrides"),
    getStoreRevision("customPlaces"),
    getStoreRevision("partyPins"),
    getStoreRevision("personalPins")
  ].join("|");

  if (lastRealmsUploadMap !== map || lastRealmsUploadSig !== dataSig) {
    const isCanonMap = mapId === DEFAULT_MAP_ID;
    const { polys, labels } = (showBorders && isCanonMap) ? buildRealmsGeoJSON(mode, mapId) : { polys: EMPTY_FC, labels: EMPTY_FC };
    const nonFront = (showBorders && isCanonMap) ? getNonFrontlineEdgesGeoJSON(mapId) : { canonical: EMPTY_FC, overriddenStyled: [] };
    const frontFC = showFront ? getActiveFrontlineGeoJSON(mapId) : EMPTY_FC;

    map.getSource("vm-src-realms").setData(showBorders ? polys : EMPTY_FC);
    map.getSource("vm-src-realms-lbl").setData(showBorders ? labels : EMPTY_FC);
    map.getSource("vm-src-realm-edges")?.setData(showBorders ? nonFront.canonical : EMPTY_FC);
    map.getSource("vm-src-frontline").setData(frontFC);

    const cust = showCust ? buildCustomRealmsGeoJSON(mapId) : { polys: EMPTY_FC, borders: EMPTY_FC, labels: EMPTY_FC };
    map.getSource("vm-src-custom-realms").setData(cust.polys.features?.length ? cust.polys : EMPTY_FC);
    map.getSource("vm-src-custom-realms-borders")?.setData(cust.borders.features?.length ? cust.borders : EMPTY_FC);
    map.getSource("vm-src-custom-realms-lbl").setData(cust.labels.features?.length ? cust.labels : EMPTY_FC);

    const custEdgesFC = buildCustomEdgesGeoJSON(
      showCust ? mapId : "__none__",
      showBorders ? nonFront.overriddenStyled : []
    );
    if (!showCust) {
      custEdgesFC.features = custEdgesFC.features.filter(f => !f.properties.custom);
    }
    map.getSource("vm-src-custom-edges")?.setData(custEdgesFC.features.length ? custEdgesFC : EMPTY_FC);

    cachedRealmsCounts = {
      canonEdges: nonFront.canonical.features?.length ?? 0,
      front: frontFC.features?.length ?? 0,
      custPolys: cust.polys.features?.length ?? 0,
      custBorders: cust.borders.features?.length ?? 0,
      custLabels: cust.labels.features?.length ?? 0,
      custHasHeralds: cust.labels.features?.some(f => f.properties?.herald) ?? false,
      custEdges: custEdgesFC.features.length
    };
    lastRealmsUploadMap = map;
    lastRealmsUploadSig = dataSig;
  }

  for (const id of ["vm-realms-border-wash", "vm-realms-border"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", showFills ? "visible" : "none");
  }
  const hasCanonEdges = showBorders && cachedRealmsCounts.canonEdges > 0;
  for (const id of ["vm-realm-edges-casing", "vm-realm-edges-kingdom", "vm-realm-edges-province"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", hasCanonEdges ? "visible" : "none");
  }
  const hasFront = showFront && cachedRealmsCounts.front > 0;
  for (const id of ["vm-frontline-glow", "vm-frontline-line", "vm-frontline-gold"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", hasFront ? "visible" : "none");
  }
  for (const id of ["vm-realms-labels", "vm-realms-labels-plain"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", showLabels ? "visible" : "none");
  }
  const heraldVis = showBorders && prefs.showHeraldry !== false;
  if (map.getLayer("vm-realms-heraldry")) {
    map.setLayoutProperty("vm-realms-heraldry", "visibility", heraldVis ? "visible" : "none");
    if (map.getLayer("vm-realms-labels")) {
      map.setLayoutProperty("vm-realms-labels", "text-variable-anchor-offset", heraldVis
        ? ["top", [0, 0.46], "left", [1.45, -0.75], "right", [-1.45, -0.75], "bottom", [0, -3.2]]
        : ["center", [0, 0], "top", [0, 0.3], "bottom", [0, -0.3]]);
    }
  }

  const hasCustPolys = showFills && cachedRealmsCounts.custPolys > 0;
  const hasCustBorders = showCust && cachedRealmsCounts.custBorders > 0;
  const hasCustLabels = showLabels && showCust && cachedRealmsCounts.custLabels > 0;
  const hasCustHeralds = heraldVis && showCust && cachedRealmsCounts.custHasHeralds;

  if (map.getLayer("vm-custom-realms-border-wash")) map.setLayoutProperty("vm-custom-realms-border-wash", "visibility", hasCustPolys ? "visible" : "none");
  for (const id of ["vm-custom-realms-border-casing", "vm-custom-realms-border", "vm-custom-realms-border-dotted", "vm-custom-realms-border-solid"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", hasCustBorders ? "visible" : "none");
  }
  if (map.getLayer("vm-custom-realms-labels")) map.setLayoutProperty("vm-custom-realms-labels", "visibility", hasCustLabels ? "visible" : "none");
  if (map.getLayer("vm-custom-realms-heraldry")) map.setLayoutProperty("vm-custom-realms-heraldry", "visibility", hasCustHeralds ? "visible" : "none");

  const hasCustEdges = cachedRealmsCounts.custEdges > 0;
  for (const id of ["vm-custom-edges-casing", "vm-custom-edges-dashed", "vm-custom-edges-dotted", "vm-custom-edges-solid", "vm-custom-edges-front", "vm-custom-edges-front-accent"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", hasCustEdges ? "visible" : "none");
  }
}

/** Контроллер рисования пользовательской замкнутой области ведущим (+ Область). */
export function createRealmDrawer(map, onComplete) {
  let pts = [];

  function syncDraft() {
    const src = map.getSource("vm-src-realm-draft");
    if (!src) return;
    const features = pts.map(p => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
    if (pts.length >= 2) {
      const line = pts.length >= 3 ? smoothBorderCoords(pts, true, 3) : pts;
      features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } });
    }
    if (pts.length >= 3) {
      const ring = smoothBorderCoords(pts, true, 3);
      features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [ring] } });
    }
    src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
    const vis = features.length ? "visible" : "none";
    for (const id of ["vm-realm-draft-fill", "vm-realm-draft-line", "vm-realm-draft-pts"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    }
  }

  return {
    addPoint(lng, lat) {
      pts.push([Number(lng.toFixed(4)), Number(lat.toFixed(4))]);
      syncDraft();
      return pts.length;
    },
    undo() {
      pts.pop();
      syncDraft();
      return pts.length;
    },
    clear() {
      pts = [];
      syncDraft();
    },
    count: () => pts.length,
    finish() {
      if (pts.length < 3) {
        ui.notifications?.warn?.("Для области нужно минимум 3 точки на карте.");
        return false;
      }
      const rawRing = [...pts, pts[0]];
      pts = [];
      syncDraft();
      onComplete([rawRing]);
      return true;
    }
  };
}

/** Контроллер рисования пользовательской незамкнутой границы (+ Граница). */
export function createEdgeDrawer(map, onComplete) {
  let pts = [];

  function syncDraft() {
    const src = map.getSource("vm-src-realm-draft");
    if (!src) return;
    const features = pts.map(p => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
    if (pts.length >= 2) {
      const sm = pts.length >= 3 ? smoothBorderCoords(pts, false, 3) : pts;
      features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: sm } });
    }
    src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
    const vis = features.length ? "visible" : "none";
    for (const id of ["vm-realm-draft-fill", "vm-realm-draft-line", "vm-realm-draft-pts"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    }
  }

  return {
    addPoint(lng, lat) {
      pts.push([Number(lng.toFixed(4)), Number(lat.toFixed(4))]);
      syncDraft();
      return pts.length;
    },
    undo() {
      pts.pop();
      syncDraft();
      return pts.length;
    },
    clear() {
      pts = [];
      syncDraft();
    },
    count: () => pts.length,
    finish() {
      if (pts.length < 2) {
        ui.notifications?.warn?.("Для границы нужно минимум 2 точки на карте.");
        return false;
      }
      const raw = [...pts];
      pts = [];
      syncDraft();
      onComplete(raw);
      return true;
    }
  };
}

function decimateControlPoints(coords, closed, maxPts = 28) {
  let pts = coords.map(p => [Number(p[0]), Number(p[1])]);
  if (closed && pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) {
    pts = pts.slice(0, -1);
  }
  if (pts.length <= maxPts) return pts;
  const step = (pts.length - 1) / (maxPts - 1);
  const out = [];
  for (let i = 0; i < maxPts - 1; i++) out.push(pts[Math.round(i * step)]);
  out.push(pts[pts.length - 1]);
  return out;
}

/**
 * Живой редактор вершин любой границы или области прямо на карте:
 *  - Перетаскивание золотых узлов мышью.
 *  - Клик по зелёной промежуточной точке — вставка новой вершины.
 *  - Правый клик по золотому узлу — удаление вершины.
 */
export function createGeometryEditor(map, onChangeUI) {
  let session = null;
  let dragIdx = -1;
  let dragRaf = 0;

  function syncOverlay() {
    const src = map.getSource("vm-src-geom-edit");
    if (!src) return;
    if (!session) {
      src.setData(EMPTY_FC);
      for (const id of ["vm-geom-edit-fill", "vm-geom-edit-line", "vm-geom-edit-mids", "vm-geom-edit-pts"]) {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
      }
      return;
    }
    const { pts, closed, smooth } = session;
    const features = [];
    if (pts.length >= 2) {
      const baseLine = closed ? [...pts, pts[0]] : pts;
      const curve = smooth && pts.length >= 3 ? smoothBorderCoords(pts, closed, 3) : baseLine;
      if (closed && pts.length >= 3) {
        features.push({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: [curve] } });
      }
      features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: curve } });

      const segCount = closed ? pts.length : pts.length - 1;
      for (let i = 0; i < segCount; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        features.push({
          type: "Feature",
          properties: { kind: "mid", afterIdx: i },
          geometry: { type: "Point", coordinates: [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5] }
        });
      }
    }
    pts.forEach((p, idx) => {
      features.push({
        type: "Feature",
        properties: { kind: "vtx", idx },
        geometry: { type: "Point", coordinates: p }
      });
    });
    src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
    const vis = features.length ? "visible" : "none";
    for (const id of ["vm-geom-edit-fill", "vm-geom-edit-line", "vm-geom-edit-mids", "vm-geom-edit-pts"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    }
  }

  function pushHistory() {
    if (!session) return;
    session.history.push(session.pts.map(p => [p[0], p[1]]));
    if (session.history.length > 40) session.history.shift();
  }

  function onMouseDown(e) {
    if (!session || e.originalEvent?.button !== 0) return;
    const hitVtx = map.queryRenderedFeatures(e.point, { layers: ["vm-geom-edit-pts"] })[0];
    if (hitVtx) {
      e.preventDefault();
      pushHistory();
      dragIdx = Number(hitVtx.properties.idx);
      map.dragPan.disable();
      map.getCanvas().style.cursor = "grabbing";
      return;
    }
    const hitMid = map.queryRenderedFeatures(e.point, { layers: ["vm-geom-edit-mids"] })[0];
    if (hitMid) {
      e.preventDefault();
      pushHistory();
      const insAt = Number(hitMid.properties.afterIdx) + 1;
      const pt = [Number(e.lngLat.lng.toFixed(4)), Number(e.lngLat.lat.toFixed(4))];
      session.pts.splice(insAt, 0, pt);
      dragIdx = insAt;
      syncOverlay();
      onChangeUI?.();
      map.dragPan.disable();
      map.getCanvas().style.cursor = "grabbing";
    }
  }

  let lastHoverTs = 0;

  function onMouseMove(e) {
    if (!session) return;
    if (dragIdx >= 0) {
      session.pts[dragIdx] = [Number(e.lngLat.lng.toFixed(4)), Number(e.lngLat.lat.toFixed(4))];
      if (!dragRaf) {
        dragRaf = requestAnimationFrame(() => {
          dragRaf = 0;
          if (session) syncOverlay();
        });
      }
      return;
    }
    const now = performance.now();
    if (now - lastHoverTs < 60) return;
    lastHoverTs = now;
    const over = map.queryRenderedFeatures(e.point, { layers: ["vm-geom-edit-pts", "vm-geom-edit-mids"] })[0];
    map.getCanvas().style.cursor = over ? (over.properties.kind === "vtx" ? "grab" : "copy") : "";
  }

  function onMouseUp() {
    if (dragIdx >= 0) {
      if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; syncOverlay(); }
      dragIdx = -1;
      map.dragPan.enable();
      map.getCanvas().style.cursor = "";
    }
  }

  function onContextMenu(e) {
    if (!session) return;
    const hitVtx = map.queryRenderedFeatures(e.point, { layers: ["vm-geom-edit-pts"] })[0];
    if (!hitVtx) return;
    e.preventDefault();
    const minPts = session.closed ? 3 : 2;
    if (session.pts.length <= minPts) {
      ui.notifications?.warn?.(`Нужно оставить минимум ${minPts} точки.`);
      return;
    }
    pushHistory();
    session.pts.splice(Number(hitVtx.properties.idx), 1);
    syncOverlay();
    onChangeUI?.();
  }

  function detach() {
    if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
    dragIdx = -1;
    map.off("mousedown", onMouseDown);
    map.off("mousemove", onMouseMove);
    map.off("mouseup", onMouseUp);
    map.off("contextmenu", onContextMenu);
    map.dragPan.enable();
    map.getCanvas().style.cursor = "";
  }

  return {
    start({ coords, closed = false, smooth = true, label = "", onSave }) {
      detach();
      const pts = decimateControlPoints(coords, closed, closed ? 26 : 30);
      session = { pts, closed, smooth: smooth !== false, label, onSave, history: [] };
      map.on("mousedown", onMouseDown);
      map.on("mousemove", onMouseMove);
      map.on("mouseup", onMouseUp);
      map.on("contextmenu", onContextMenu);
      syncOverlay();
      onChangeUI?.();
    },
    isActive: () => !!session,
    getLabel: () => session?.label || "",
    isSmooth: () => !!session?.smooth,
    count: () => session?.pts.length ?? 0,
    toggleSmooth() {
      if (!session) return false;
      session.smooth = !session.smooth;
      syncOverlay();
      onChangeUI?.();
      return session.smooth;
    },
    undo() {
      if (!session?.history.length) return;
      session.pts = session.history.pop();
      syncOverlay();
      onChangeUI?.();
    },
    async finish() {
      if (!session) return false;
      const { pts, closed, smooth, onSave } = session;
      const rawOut = closed ? [[...pts, pts[0]]] : [...pts];
      detach();
      session = null;
      syncOverlay();
      await onSave?.({ rawCoords: rawOut, coords: rawOut, smooth });
      return true;
    },
    cancel() {
      if (!session) return;
      detach();
      session = null;
      syncOverlay();
    }
  };
}

export { upsertCustomRealm, upsertCustomEdge };
