/**
 * roads.mjs — Живые векторные дороги, горные перевалы, морские пути и мосты на переправах через реки
 * (принцип «Чистой земли»: 0 вшитых дорог на растре — ведущий может скрыть, изменить или начертить любой тракт!).
 * Включает алгоритм Дейкстры findRoute(fromId, toId, paceKey) для автомаршрутов линейки.
 */

import {
  MOD_PATH, DEFAULT_MAP_ID, isGM, isVisibleToUser, getMapSlice, peekMapSlice, getStoreRevision, getViewPrefs, haversineKm,
  upsertCustomRoad, patchRoadOverride, resetRoadOverride
} from "./store.mjs";
import { getAllVisiblePlaces, NAVAL_STAMPS, probeTerrain, classifyLandscapeEnv, getTerrainProbeMeta } from "./places.mjs";
import { getVisibleRivers, isPointInCanonLake, nudgeOutsideCanonLake, riverTaper } from "./rivers.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };

export const ROAD_KINDS = {
  highway: { label: "Имперский / большой тракт", speedMult: 1.0, sea: false },
  road:    { label: "Просёлочный / торговый тракт", speedMult: 0.9, sea: false },
  pass:    { label: "Горный перевал / тропа", speedMult: 0.65, sea: false },
  sea:     { label: "Морской путь", speedMult: 1.0, sea: true }
};

let canonicalRoads = EMPTY_FC;
let cachedRoadsSig = "";
let cachedRoadsList = null;
let lastUploadedRoadsSig = "";
let lastUploadedRoadsMap = null;

let roadsAssetsPromise = null;
export async function loadRoadsAssets() {
  if (roadsAssetsPromise) return roadsAssetsPromise;
  roadsAssetsPromise = (async () => {
    const { loadWorldBundle } = await import("./asset-cache.mjs");
    const bundle = await loadWorldBundle();
    const data = bundle?.roadsSea?.features
      ? bundle.roadsSea
      : await fetch(`${MOD_PATH}/data/roads_sea.geojson`, { cache: "force-cache" }).then(r => r.json()).catch(() => EMPTY_FC);
    canonicalRoads = data?.features ? data : EMPTY_FC;
    return canonicalRoads;
  })();
  return roadsAssetsPromise;
}

/** Плавное сглаживание Catmull-Rom и уплотнение длинных пролётов для пользовательских дорог (шаг ~8-10 км). */
export function smoothRoadCoords(pts, steps = 6) {
  if (!Array.isArray(pts) || pts.length < 2) return pts || [];
  if (pts.length === 2) {
    const [a, b] = pts;
    const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nSteps = Math.max(steps, Math.min(36, Math.ceil(span / 0.08)));
    const out = [];
    for (let s = 0; s <= nSteps; s++) {
      const t = s / nSteps;
      out.push([
        Number((a[0] + (b[0] - a[0]) * t).toFixed(4)),
        Number((a[1] + (b[1] - a[1]) * t).toFixed(4))
      ]);
    }
    return out;
  }
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const span = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const nSteps = Math.max(steps, Math.min(36, Math.ceil(span / 0.08)));
    for (let s = 0; s < nSteps; s++) {
      const t = s / nSteps, t2 = t * t, t3 = t2 * t;
      const x = 0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y = 0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([Number(x.toFixed(4)), Number(y.toFixed(4))]);
    }
  }
  out.push([Number(pts[pts.length - 1][0]), Number(pts[pts.length - 1][1])]);
  return out;
}

function hashRoadSeed(str) {
  const s = String(str || "road");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function chaikinSpan(span, passes = 2) {
  if (span.length < 3) return span;
  let cur = span;
  for (let p = 0; p < passes; p++) {
    const next = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      if (i > 0) next.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]]);
      if (i < cur.length - 2) next.push([0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    next.push(cur[cur.length - 1]);
    cur = next;
  }
  return cur;
}

function resampleSpan(span, targetStep = 0.062) {
  if (span.length < 2) return span;
  const out = [span[0]];
  let accum = 0;
  for (let i = 1; i < span.length; i++) {
    const a = span[i - 1], b = span[i];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d < 1e-6) continue;
    if (d > targetStep * 1.45) {
      const nSub = Math.min(28, Math.ceil(d / targetStep));
      for (let s = 1; s < nSub; s++) {
        const t = s / nSub;
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      out.push(b);
      accum = 0;
    } else {
      accum += d;
      if (accum >= targetStep || i === span.length - 1) {
        out.push(b);
        accum = 0;
      }
    }
  }
  const last = span[span.length - 1];
  const tail = out[out.length - 1];
  if (Math.hypot(tail[0] - last[0], tail[1] - last[1]) > 1e-5) out.push(last);
  else out[out.length - 1] = last;
  return out;
}

/**
 * Превращает прямолинейные/сеточные участки тракта в живую дорогу, повторяющую рельеф местности:
 *  - на 100% фиксирует ворота всех поселений и все перекрёстки/развилки дорог (0 разрывов!),
 *  - мягко огибает крутые горные уклоны в сторону перевальных седловин,
 *  - добавляет естественные изгибы гужевого тракта вместо «линеечных» 45°/90° прямых,
 *  - гарантированно не заходит в океан и аккуратно огибает берега канонических озёр.
 */
function organicizeRoadCoords(rawCoords, seed, kind = "road", anchorPts = null) {
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) return rawCoords || [];
  const n = rawCoords.length;

  // 1. Определяем закреплённые узлы (начала/концы тракта + все города и развилки рядом с трактом)
  const pinned = new Uint8Array(n);
  pinned[0] = 1;
  pinned[n - 1] = 1;

  if (Array.isArray(anchorPts) && anchorPts.length && n >= 3) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) {
      const x = rawCoords[i][0], y = rawCoords[i][1];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
    const pad = 0.08;
    for (let a = 0; a < anchorPts.length; a++) {
      const ax = anchorPts[a][0], ay = anchorPts[a][1];
      if (ax < minX - pad || ax > maxX + pad || ay < minY - pad || ay > maxY + pad) continue;
      let bestIdx = -1;
      let bestD2 = 0.062 * 0.062;
      for (let i = 1; i < n - 1; i++) {
        const dx = rawCoords[i][0] - ax;
        const dy = rawCoords[i][1] - ay;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; bestIdx = i; }
      }
      if (bestIdx > 0) pinned[bestIdx] = 1;
    }
  }

  // Также фиксируем резкие тупиковые развороты (шпоры к городам)
  for (let i = 1; i < n - 1; i++) {
    const dx1 = rawCoords[i][0] - rawCoords[i - 1][0], dy1 = rawCoords[i][1] - rawCoords[i - 1][1];
    const dx2 = rawCoords[i + 1][0] - rawCoords[i][0], dy2 = rawCoords[i + 1][1] - rawCoords[i][1];
    const l1 = Math.hypot(dx1, dy1), l2 = Math.hypot(dx2, dy2);
    if (l1 > 1e-5 && l2 > 1e-5 && (dx1 * dx2 + dy1 * dy2) / (l1 * l2) < -0.55) {
      pinned[i] = 1;
    }
  }

  const pinIdxs = [];
  for (let i = 0; i < n; i++) if (pinned[i]) pinIdxs.push(i);

  const ph1 = ((seed & 0xFFFF) / 65536) * Math.PI * 2;
  const ph2 = (((seed >>> 16) & 0xFFFF) / 65536) * Math.PI * 2;
  const ph3 = (((seed >>> 8) & 0xFFFF) / 65536) * Math.PI * 2;

  const result = [];
  for (let p = 0; p < pinIdxs.length - 1; p++) {
    const iA = pinIdxs[p], iB = pinIdxs[p + 1];
    const slice = rawCoords.slice(iA, iB + 1);
    const resampled = resampleSpan(slice, 0.064);
    const smoothed = chaikinSpan(resampled, 2);
    const m = smoothed.length;

    const midLat = (smoothed[0][1] + smoothed[m - 1][1]) * 0.5;
    const cosLat = Math.max(0.32, Math.cos((midLat * Math.PI) / 180));
    const arc = new Float64Array(m);
    for (let i = 1; i < m; i++) {
      arc[i] = arc[i - 1] + Math.hypot((smoothed[i][0] - smoothed[i - 1][0]) * cosLat, smoothed[i][1] - smoothed[i - 1][1]);
    }
    const totalLen = arc[m - 1];

    const bent = [smoothed[0]];
    if (totalLen >= 0.09 && m >= 3) {
      const spanSeed = (seed ^ Math.imul(p + 1, 2654435761)) >>> 0;
      const spPh = ((spanSeed & 0xFFFF) / 65536) * Math.PI * 2;
      for (let i = 1; i < m - 1; i++) {
        const [x, y] = smoothed[i];
        const dEnd = Math.min(arc[i], totalLen - arc[i]);
        const u = Math.min(1, dEnd / 0.16);
        const fade = u * u * (3 - 2 * u);

        const prev = smoothed[Math.max(0, i - 1)];
        const next = smoothed[Math.min(m - 1, i + 1)];
        const tx = (next[0] - prev[0]) * cosLat;
        const ty = next[1] - prev[1];
        const tLen = Math.hypot(tx, ty) || 1;
        const nx = -ty / tLen;
        const ny = tx / tLen;

        const env = classifyLandscapeEnv(x, y, kind);
        const s = arc[i];
        const eps = 0.048;
        const mPlus = probeTerrain(x + (nx * eps) / cosLat, y + ny * eps).mtn;
        const mMinus = probeTerrain(x - (nx * eps) / cosLat, y - ny * eps).mtn;
        const dmtn = mPlus - mMinus;

        let disp = 0;
        if (env === "mountain" || env === "alpine_snow") {
          // В горах: мягкий серпантин + естественный спуск к перевальным седловинам
          const sw = 0.018 * (0.58 * Math.sin((s / 0.28) * Math.PI * 2 + ph1 + spPh) + 0.42 * Math.sin((s / 0.13) * Math.PI * 2 + ph2));
          const saddle = -Math.max(-0.028, Math.min(0.028, dmtn * 0.095));
          disp = sw + saddle;
        } else if (env === "swamp") {
          // В топях: осторожная извилистая гать, огибающая глубокие окна
          disp = 0.017 * (0.62 * Math.sin((s / 0.42) * Math.PI * 2 + ph1 + spPh) + 0.38 * Math.sin((s / 0.19) * Math.PI * 2 + ph3));
        } else {
          // Долины, Туссент, леса, степи: плавная органическая кривизна без «линейки» + огибание подножий холмов
          const baseAmp = kind === "highway" ? 0.025 : 0.034;
          const meander = baseAmp * (
            0.54 * Math.sin((s / 0.78) * Math.PI * 2 + ph1 + spPh) +
            0.31 * Math.sin((s / 0.34) * Math.PI * 2 + ph2) +
            0.15 * Math.sin((s / 0.16) * Math.PI * 2 + ph3)
          );
          const contour = -Math.max(-0.022, Math.min(0.022, dmtn * 0.065));
          disp = meander + contour;
        }

        let cx = x + (nx * disp * fade) / cosLat;
        let cy = y + ny * disp * fade;

        // Защита от попадания в море: если сдвиг завёл в воду, гасим или отражаем к суше
        if (probeTerrain(cx, cy).land < 0.48) {
          const rx = x - (nx * disp * fade * 0.5) / cosLat;
          const ry = y - ny * disp * fade * 0.5;
          if (probeTerrain(rx, ry).land >= 0.52) { cx = rx; cy = ry; }
          else { cx = x; cy = y; }
        }

        // Аккуратно огибаем берега канонических озёр (Селави, Вызима, Каэд Ду и др.)
        if (fade > 0.15) {
          const [lx, ly] = nudgeOutsideCanonLake(cx, cy, 1.07);
          cx = cx + (lx - cx) * fade;
          cy = cy + (ly - cy) * fade;
        }
        bent.push([cx, cy]);
      }
      bent.push(smoothed[m - 1]);
    } else {
      for (let i = 1; i < m; i++) bent.push(smoothed[i]);
    }

    const finalSpan = chaikinSpan(bent, 1);
    const startIdx = result.length > 0 ? 1 : 0;
    for (let i = startIdx; i < finalSpan.length; i++) {
      result.push([Number(finalSpan[i][0].toFixed(4)), Number(finalSpan[i][1].toFixed(4))]);
    }
  }
  return result.length >= 2 ? result : rawCoords;
}

function envToBaseTerrain(env) {
  if (env === "alpine_snow" || env === "mountain") return "mountain";
  if (env === "foothill") return "foothill";
  if (env === "sea") return "sea";
  return "low";
}

/**
 * Автоматически адаптирует и разрезает сухопутный тракт по рельефу и биомам Континента
 * (`swamp` / `alpine_snow` / `mountain` / `foothill` / `toussaint` / `arid` / `forest` / `low`),
 * чтобы и канонические, и пользовательские дороги естественно встраивались в окружение!
 */
export function splitRoadByTerrain(road, anchorPts = null, organic = true) {
  const baseId = road.baseId || road.id;
  if (road.kind === "sea" || !Array.isArray(road.coords) || road.coords.length < 2) {
    return [{
      ...road,
      baseId,
      env: road.kind === "sea" ? "sea" : "low",
      terrain: road.kind === "sea" ? "sea" : "low",
      preSmoothed: false
    }];
  }
  const seed = hashRoadSeed(baseId);
  const baseCoords = road.coords.length <= 4 && (road.custom || road.editedCoords)
    ? smoothRoadCoords(road.coords, 6)
    : road.coords;
  const coords = organic
    ? organicizeRoadCoords(baseCoords, seed, road.kind, anchorPts)
    : smoothRoadCoords(baseCoords, 6);

  // Сэмплируем биом с шагом ~0.028° (и уточняем середину при смене биома): 3–4× меньше probeTerrain на сглаженных Chaikin-вершинах
  const rawEnvs = new Array(coords.length);
  let lastIdx = -1;
  let lastLng = 0;
  let lastLat = 0;
  let lastEnv = "low";
  for (let idx = 0; idx < coords.length; idx++) {
    const [lng, lat] = coords[idx];
    if (idx === 0 || idx === coords.length - 1 || Math.hypot(lng - lastLng, lat - lastLat) >= 0.028) {
      const env = classifyLandscapeEnv(lng, lat, road.kind);
      if (lastIdx >= 0 && idx - lastIdx > 1) {
        if (env === lastEnv) {
          for (let j = lastIdx + 1; j < idx; j++) rawEnvs[j] = env;
        } else {
          for (let j = lastIdx + 1; j < idx; j++) {
            rawEnvs[j] = classifyLandscapeEnv(coords[j][0], coords[j][1], road.kind);
          }
        }
      }
      rawEnvs[idx] = env;
      lastIdx = idx;
      lastLng = lng;
      lastLat = lat;
      lastEnv = env;
    }
  }
  // 3-точечный медианный фильтр убирает случайные одиночные 1-вершинные перескоки биома
  const ptEnvs = rawEnvs.map((cur, idx) => {
    const prev = rawEnvs[Math.max(0, idx - 1)];
    const next = rawEnvs[Math.min(rawEnvs.length - 1, idx + 1)];
    return (prev === next && prev !== cur) ? prev : cur;
  });

  const segs = [];
  let curEnv = ptEnvs[0];
  let curPts = [coords[0]];
  for (let k = 1; k < coords.length; k++) {
    curPts.push(coords[k]);
    const nxtEnv = ptEnvs[k];
    if (nxtEnv !== curEnv && k < coords.length - 1) {
      segs.push({ env: curEnv, coords: curPts });
      curEnv = nxtEnv;
      curPts = [coords[k]];
    }
  }
  if (curPts.length >= 2) segs.push({ env: curEnv, coords: curPts });

  return segs.map((s, idx) => ({
    ...road,
    id: segs.length === 1 ? baseId : `${baseId}_s${idx}`,
    baseId,
    env: s.env,
    terrain: envToBaseTerrain(s.env),
    coords: s.coords,
    preSmoothed: true
  }));
}

/** Сшивает последовательность сегментов одного baseId в единую непрерывную линию. */
function stitchRoadSegments(segs) {
  const out = [];
  for (const s of segs) {
    const cs = s.coords || [];
    for (let i = 0; i < cs.length; i++) {
      const p = cs[i];
      if (!out.length) { out.push([Number(p[0]), Number(p[1])]); continue; }
      const prev = out[out.length - 1];
      if (Math.hypot(prev[0] - p[0], prev[1] - p[1]) > 1e-4) {
        out.push([Number(p[0]), Number(p[1])]);
      }
    }
  }
  return out;
}

/** Все видимые дороги и морские пути с учётом правок ведущего, разветвлений и живой адаптации к биомам и рельефу (O(1) ревизионная мемоизация!). */
export function getVisibleRoads(mapId = DEFAULT_MAP_ID) {
  const tpLoaded = getTerrainProbeMeta().loaded ? 1 : 0;
  const sig = `${mapId}|${isGM() ? 1 : 0}|tp:${tpLoaded}|c:${canonicalRoads.features?.length ?? 0}|ov:${getStoreRevision("roadsOverrides")}|cu:${getStoreRevision("customRoads")}|po:${getStoreRevision("placesOverrides")}|cp:${getStoreRevision("customPlaces")}`;
  if (cachedRoadsList && cachedRoadsSig === sig) return cachedRoadsList;
  const overrides = peekMapSlice("roadsOverrides", mapId);
  const custom = peekMapSlice("customRoads", mapId);
  const places = getAllVisiblePlaces(mapId);
  const out = [];

  // Группируем канонические сегменты по baseId только на карте Континента 1272
  const canonGroups = new Map();
  if (mapId === DEFAULT_MAP_ID) {
    for (const f of (canonicalRoads.features ?? [])) {
      const id = f.properties.id;
      const baseId = f.properties.baseId || id;
      let g = canonGroups.get(baseId);
      if (!g) { g = []; canonGroups.set(baseId, g); }
      g.push(f);
    }
  }

  // Собираем якоря: ворота всех поселений + начала/концы всех дорог, чтобы развилки и въезды в города оставались на 100% точными!
  const anchorPts = [];
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (p.naval || NAVAL_STAMPS.has(p.stamp)) continue;
    if (Number.isFinite(p.lng) && Number.isFinite(p.lat)) anchorPts.push([Number(p.lng), Number(p.lat)]);
  }
  for (const feats of canonGroups.values()) {
    const k0 = feats[0]?.properties?.kind;
    if (k0 === "sea") continue;
    const cFirst = feats[0]?.geometry?.coordinates;
    const cLast = feats[feats.length - 1]?.geometry?.coordinates;
    if (cFirst?.length) anchorPts.push(cFirst[0]);
    if (cLast?.length) anchorPts.push(cLast[cLast.length - 1]);
  }
  for (let i = 0; i < custom.length; i++) {
    const r = custom[i];
    if (r.kind === "sea" || !Array.isArray(r.coords) || r.coords.length < 2) continue;
    anchorPts.push(r.coords[0], r.coords[r.coords.length - 1]);
  }

  for (const [baseId, feats] of canonGroups.entries()) {
    const firstP = feats[0].properties || {};
    const ov = overrides[baseId] ?? overrides[firstP.id];
    if (ov?.deleted || ov?.hidden) continue;
    const gmOnly = !!ov?.gmOnly;
    if (!isVisibleToUser({ deleted: false, gmOnly })) continue;

    const kind = ov?.kind ?? firstP.kind ?? "road";
    const ru = ov?.ru ?? firstP.ru;
    const hasOv = !!ov && Object.keys(ov).length > 0;
    const editedCoords = Array.isArray(ov?.coords) && ov.coords.length >= 2;

    if (editedCoords) {
      const baseEntry = {
        id: baseId,
        baseId,
        ru,
        kind,
        env: kind === "sea" ? "sea" : "low",
        terrain: kind === "sea" ? "sea" : "low",
        nodes: firstP.nodes ?? [],
        coords: kind === "sea" ? smoothRoadCoords(ov.coords, 6) : ov.coords,
        rawCoords: ov.coords,
        custom: false,
        overridden: true,
        editedCoords: true,
        gmOnly,
        preSmoothed: kind === "sea"
      };
      if (kind !== "sea") out.push(...splitRoadByTerrain(baseEntry, anchorPts, true));
      else out.push(baseEntry);
    } else if (kind === "sea") {
      for (const f of feats) {
        out.push({
          id: f.properties.id,
          baseId,
          ru,
          kind: "sea",
          env: "sea",
          terrain: "sea",
          nodes: f.properties.nodes ?? [],
          coords: f.geometry.coordinates,
          custom: false,
          overridden: hasOv,
          editedCoords: false,
          gmOnly,
          preSmoothed: false
        });
      }
    } else {
      // Сшиваем канонические куски тракта в цельную нить и адаптируем к рельефу + всем 8 биомам (топи, горы, снег, Туссент, пустыня, лес)!
      const stitched = stitchRoadSegments(feats.map(f => ({ coords: f.geometry.coordinates })));
      const baseEntry = {
        id: baseId,
        baseId,
        ru,
        kind,
        env: "low",
        terrain: firstP.terrain ?? "low",
        nodes: firstP.nodes ?? [],
        coords: stitched,
        rawCoords: stitched,
        custom: false,
        overridden: hasOv,
        editedCoords: false,
        gmOnly,
        preSmoothed: false
      };
      out.push(...splitRoadByTerrain(baseEntry, anchorPts, true));
    }
  }

  for (const r of custom) {
    if (!isVisibleToUser(r) || !Array.isArray(r.coords) || r.coords.length < 2) continue;
    const baseEntry = {
      ...r,
      baseId: r.id,
      rawCoords: r.coords,
      custom: true,
      overridden: false,
      editedCoords: true
    };
    if (r.kind === "sea") {
      out.push({ ...baseEntry, env: "sea", terrain: "sea", coords: smoothRoadCoords(r.coords, 6), preSmoothed: true });
    } else {
      out.push(...splitRoadByTerrain(baseEntry, anchorPts, true));
    }
  }
  const WORLD_PX_Z8 = 512 * 256;
  const HIT_CHUNK_SZ = 24;
  for (let i = 0; i < out.length; i++) {
    const cs = out[i].coords || [];
    const n = cs.length;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const merc8 = new Float64Array(n * 2);
    for (let j = 0; j < n; j++) {
      const x = cs[j][0], y = cs[j][1];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      merc8[j * 2] = ((x + 180) / 360) * WORLD_PX_Z8;
      const rad = (Math.max(-85.0511, Math.min(85.0511, y)) * Math.PI) / 180;
      merc8[j * 2 + 1] = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) * 0.5) * WORLD_PX_Z8;
    }
    const numChunks = n >= 2 ? Math.ceil((n - 1) / HIT_CHUNK_SZ) : 0;
    const chunkBboxes = new Float64Array(numChunks * 4);
    for (let c = 0; c < numChunks; c++) {
      const j0 = 1 + c * HIT_CHUNK_SZ;
      const j1 = Math.min(n - 1, j0 + HIT_CHUNK_SZ - 1);
      let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;
      for (let k = j0 - 1; k <= j1; k++) {
        const x = cs[k][0], y = cs[k][1];
        if (x < cMinX) cMinX = x; if (x > cMaxX) cMaxX = x;
        if (y < cMinY) cMinY = y; if (y > cMaxY) cMaxY = y;
      }
      const off = c << 2;
      chunkBboxes[off] = cMinX;
      chunkBboxes[off + 1] = cMinY;
      chunkBboxes[off + 2] = cMaxX;
      chunkBboxes[off + 3] = cMaxY;
    }
    out[i].bbox = [minX, minY, maxX, maxY];
    out[i].merc8 = merc8;
    out[i].chunkBboxes = chunkBboxes;
  }
  cachedRoadsSig = sig;
  cachedRoadsList = out;
  return out;
}

/** Мгновенный поиск тракта или морского пути под курсором (0 аллокаций, чанковые bbox, точный haversine только для победителя!). */
export function findRoadAtPoint(lng, lat, mapId = DEFAULT_MAP_ID, maxKm = 12) {
  if (getViewPrefs().showRoads === false) return null;
  const list = getVisibleRoads(mapId);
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
    const rd = list[i];
    const bb = rd.bbox;
    if (!bb || px + padLng < bb[0] || px - padLng > bb[2] || py + padLat < bb[1] || py - padLat > bb[3]) continue;
    const rc = rd.coords;
    const n = rc.length;
    if (n < 2) continue;
    const cb = rd.chunkBboxes;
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
            best = rd;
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
          best = rd;
          bestQx = qx;
          bestQy = qy;
        }
      }
    }
  }
  if (!best) return null;
  return haversineKm([px, py], [bestQx, bestQy]) <= maxKm ? best : null;
}

/** Получить единый сшитый маршрут (дорогу или морской путь) по baseId или id для инспектора, правки узлов и ответвлений. */
export function getRoadGroupById(roadOrBaseId, mapId = DEFAULT_MAP_ID) {
  const all = getVisibleRoads(mapId);
  const direct = all.find(r => r.baseId === roadOrBaseId || r.id === roadOrBaseId);
  if (!direct) return null;
  const baseId = direct.baseId || direct.id;
  const segs = all.filter(r => (r.baseId || r.id) === baseId);
  const stitched = stitchRoadSegments(segs);
  const rawCoords = direct.rawCoords && direct.rawCoords.length >= 2 ? direct.rawCoords : stitched;
  let totalKm = 0;
  for (let i = 1; i < stitched.length; i++) totalKm += haversineKm(stitched[i - 1], stitched[i]);
  return {
    ...direct,
    id: baseId,
    baseId,
    coords: stitched,
    rawCoords,
    lengthKm: Math.round(totalKm),
    segmentsCount: segs.length
  };
}

/** Пересечение двух отрезков 2D (для автоматического поиска мостов на реках). */
function segIntersect(a, b, c, d) {
  const rX = b[0] - a[0], rY = b[1] - a[1];
  const sX = d[0] - c[0], sY = d[1] - c[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-10) return null;
  const qpX = c[0] - a[0], qpY = c[1] - a[1];
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return [a[0] + t * rX, a[1] + t * rY];
  }
  return null;
}

function isToussaintBridgeCoord(lng, lat) {
  return lng >= 1.40 && lng <= 4.95 && lat >= 0.20 && lat <= 3.00;
}

let cachedBridgesSig = "";
let cachedBridgesList = null;

function bridgeRoadHalfW8(kind, env) {
  let base = kind === "highway" ? 5.5 : (kind === "road" ? 3.8 : 2.9);
  if (env === "mountain" || env === "alpine_snow") base *= 0.86;
  else if (env === "swamp") base *= 0.90;
  return base;
}

/**
 * Автоматически находит настоящие переправы дорог через реки для живописного впечатывания прямо в тайлы земли:
 *  - Кластерный анализ чётности (roadBaseId, riverId): парные задевы излучины в пределах 28 км («поцелуй меандра»
 *    с одного берега и обратно на тот же берег) полностью отсекаются — никаких мостов «в лес в никуда»!
 *  - Исключает озёра, открытое море (land < 0.44) и центры городов (7.5 км столицы, 4.8 км города).
 *  - Вычисляет точную локальную ширину реки (`rivW8`) и дороги (`roadHalfW8`) на z=8, чтобы каждый мост
 *    гарантированно упирался устоями в ОБА сухих берега без «плавающих в воде» обрубков!
 */
export function getVisibleBridges(mapId = DEFAULT_MAP_ID) {
  const prefs = getViewPrefs();
  if (prefs.showRoads === false) return [];
  const roads = getVisibleRoads(mapId);
  const rivers = getVisibleRivers(mapId);
  const sig = `${mapId}|${isGM() ? 1 : 0}|tp:${getTerrainProbeMeta().loaded ? 1 : 0}|rn:${roads.length}|vn:${rivers.length}|ro:${getStoreRevision("roadsOverrides")}|ru:${getStoreRevision("customRoads")}|vo:${getStoreRevision("riversOverrides")}|vu:${getStoreRevision("customRivers")}|po:${getStoreRevision("placesOverrides")}|pc:${getStoreRevision("customPlaces")}`;
  if (cachedBridgesList && cachedBridgesSig === sig) return cachedBridgesList;
  const places = getAllVisiblePlaces(mapId).filter(
    p => !p.naval && !p.personal && !p.partyPin && !NAVAL_STAMPS.has(p.stamp) && p.id !== "yaruga_bridge"
  );

  const rvData = rivers.map(rv => {
    const vc = rv.coords;
    let bb = rv.bbox;
    if (!bb) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (let i = 0; i < vc.length; i++) {
        const p = vc[i];
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
      }
      bb = [minX, minY, maxX, maxY];
    }
    // Разбиваем реку на чанки по 24 сегмента с собственными bbox — ускоряет поиск переправ в ~15×!
    const chunks = [];
    const CH = 24;
    for (let j0 = 1; j0 < vc.length; j0 += CH) {
      const j1 = Math.min(vc.length - 1, j0 + CH - 1);
      let cMinX = Infinity, cMinY = Infinity, cMaxX = -Infinity, cMaxY = -Infinity;
      for (let k = j0 - 1; k <= j1; k++) {
        const p = vc[k];
        if (p[0] < cMinX) cMinX = p[0]; if (p[0] > cMaxX) cMaxX = p[0];
        if (p[1] < cMinY) cMinY = p[1]; if (p[1] > cMaxY) cMaxY = p[1];
      }
      chunks.push({ j0, j1, minX: cMinX, minY: cMinY, maxX: cMaxX, maxY: cMaxY });
    }
    return { rv, bb, vc, chunks, rank: Number(rv.rank ?? 2) };
  });

  // Собираем сырые пересечения, сгруппированные по паре (baseRoadId | riverId), с дуговой координатой вдоль дороги
  const pairHits = new Map();
  const roadArcOffset = new Map();

  for (let ri = 0; ri < roads.length; ri++) {
    const rd = roads[ri];
    if (rd.kind === "sea") continue;
    const rc = rd.coords;
    if (rc.length < 2) continue;

    const rdBaseId = rd.baseId || rd.id;
    let baseArcKm = roadArcOffset.get(rdBaseId) || 0;
    const segArc = new Float64Array(rc.length);
    segArc[0] = baseArcKm;
    for (let k = 1; k < rc.length; k++) {
      segArc[k] = segArc[k - 1] + haversineKm(rc[k - 1], rc[k]);
    }
    roadArcOffset.set(rdBaseId, segArc[rc.length - 1]);

    let rdMinX = Infinity, rdMinY = Infinity, rdMaxX = -Infinity, rdMaxY = -Infinity;
    if (rd.bbox) {
      [rdMinX, rdMinY, rdMaxX, rdMaxY] = rd.bbox;
    } else {
      for (let k = 0; k < rc.length; k++) {
        const px = rc[k][0], py = rc[k][1];
        if (px < rdMinX) rdMinX = px; if (px > rdMaxX) rdMaxX = px;
        if (py < rdMinY) rdMinY = py; if (py > rdMaxY) rdMaxY = py;
      }
    }

    const nearRivers = [];
    for (let vi = 0; vi < rvData.length; vi++) {
      const rb = rvData[vi].bb;
      if (rdMaxX < rb[0] || rdMinX > rb[2] || rdMaxY < rb[1] || rdMinY > rb[3]) continue;
      nearRivers.push(rvData[vi]);
    }
    if (!nearRivers.length) continue;

    for (let i = 1; i < rc.length; i++) {
      const a = rc[i - 1], b = rc[i];
      const sMinX = a[0] < b[0] ? a[0] : b[0], sMaxX = a[0] > b[0] ? a[0] : b[0];
      const sMinY = a[1] < b[1] ? a[1] : b[1], sMaxY = a[1] > b[1] ? a[1] : b[1];

      for (let vi = 0; vi < nearRivers.length; vi++) {
        const entry = nearRivers[vi];
        const rb = entry.bb;
        if (sMaxX < rb[0] || sMinX > rb[2] || sMaxY < rb[1] || sMinY > rb[3]) continue;
        const vc = entry.vc;
        const rv = entry.rv;
        const chunks = entry.chunks;
        for (let ci = 0; ci < chunks.length; ci++) {
          const ch = chunks[ci];
          if (sMaxX < ch.minX || sMinX > ch.maxX || sMaxY < ch.minY || sMinY > ch.maxY) continue;
          for (let j = ch.j0; j <= ch.j1; j++) {
            const c = vc[j - 1], d = vc[j];
            const cMinX = c[0] < d[0] ? c[0] : d[0], cMaxX = c[0] > d[0] ? c[0] : d[0];
            if (sMaxX < cMinX || sMinX > cMaxX) continue;
            const cMinY = c[1] < d[1] ? c[1] : d[1], cMaxY = c[1] > d[1] ? c[1] : d[1];
            if (sMaxY < cMinY || sMinY > cMaxY) continue;

            const hit = segIntersect(a, b, c, d);
            if (!hit) continue;

            const arcKm = segArc[i - 1] + haversineKm(a, hit);
            const cosLat = Math.max(0.25, Math.cos((hit[1] * Math.PI) / 180));

            // Точное направление дороги в самой точке переправы (74% сам пересекающий сегмент + 26% соседние вершины)
            const segMx = b[0] - a[0];
            const segMy = -(b[1] - a[1]) / cosLat;
            const segL = Math.hypot(segMx, segMy) || 1;
            const segUx = segMx / segL, segUy = segMy / segL;
            const rPrev1 = rc[Math.max(0, i - 2)];
            const rNext1 = rc[Math.min(rc.length - 1, i + 1)];
            const nbrMx = rNext1[0] - rPrev1[0];
            const nbrMy = -(rNext1[1] - rPrev1[1]) / cosLat;
            const nbrL = Math.hypot(nbrMx, nbrMy) || 1;
            const nbrUx = nbrMx / nbrL, nbrUy = nbrMy / nbrL;
            const dotSN = segUx * nbrUx + segUy * nbrUy;
            const blendNbr = dotSN > 0.5 ? 0.26 : 0.0;
            const rdMx = segUx * (1 - blendNbr) + nbrUx * blendNbr;
            const rdMy = segUy * (1 - blendNbr) + nbrUy * blendNbr;
            const rdLen = Math.hypot(rdMx, rdMy) || 1;
            const rdUx = rdMx / rdLen, rdUy = rdMy / rdLen;

            // Более широкое окно для проверки перехода на другой берег (sBefore / sAfter)
            const rPrev = rc[Math.max(0, i - 3)];
            const rNext = rc[Math.min(rc.length - 1, i + 2)];

            const vPrev = vc[Math.max(0, j - 4)];
            const vNext = vc[Math.min(vc.length - 1, j + 3)];
            const rvMx = vNext[0] - vPrev[0];
            const rvMy = -(vNext[1] - vPrev[1]) / cosLat;
            const rvLen = Math.hypot(rvMx, rvMy) || 1;
            const rvUx = rvMx / rvLen, rvUy = rvMy / rvLen;

            const crossSin = Math.abs(rdUx * rvUy - rdUy * rvUx);
            const sBefore = (rPrev[0] - hit[0]) * rvUy - (-(rPrev[1] - hit[1]) / cosLat) * rvUx;
            const sAfter  = (rNext[0] - hit[0]) * rvUy - (-(rNext[1] - hit[1]) / cosLat) * rvUx;

            const pKey = `${rdBaseId}|${rv.id}`;
            if (!pairHits.has(pKey)) pairHits.set(pKey, []);
            pairHits.get(pKey).push({
              hit, arcKm, rd, rv, rank: entry.rank, rdBaseId,
              j, vcLen: vc.length,
              rdUx, rdUy, rvUx, rvUy, crossSin, sBefore, sAfter
            });
          }
        }
      }
    }
  }

  // Кластерная фильтрация чётности: 2 пересечения одной реки подряд (< 28 км) = «поцелуй излучины» -> 0 мостов!
  // Нечётное число (1, 3) = настоящая переправа с берега на берег -> берём 1 самый перпендикулярный мост!
  const candidates = [];
  for (const list of pairHits.values()) {
    list.sort((a, b) => a.arcKm - b.arcKm);
    // Сливаем микро-пересечения в одной вершине (< 1.2 км) в 1 контакт
    const collapsed = [];
    for (let k = 0; k < list.length; k++) {
      const h = list[k];
      const prev = collapsed[collapsed.length - 1];
      if (prev && Math.abs(h.arcKm - prev.arcKm) < 1.2 && haversineKm(h.hit, prev.hit) < 1.2) {
        if (h.crossSin > prev.crossSin) collapsed[collapsed.length - 1] = h;
      } else {
        collapsed.push(h);
      }
    }

    // Группируем контакты на расстоянии < 28 км вдоль дороги в кластеры
    const clusters = [];
    for (let k = 0; k < collapsed.length; k++) {
      const h = collapsed[k];
      const cur = clusters[clusters.length - 1];
      if (cur && (h.arcKm - cur[cur.length - 1].arcKm) < 28) cur.push(h);
      else clusters.push([h]);
    }

    for (let ci = 0; ci < clusters.length; ci++) {
      const cl = clusters[ci];
      // Чётный кластер (2, 4...) — дорога зашла в излучину и сразу вышла на тот же берег -> НИКАКИХ мостов!
      if (cl.length % 2 === 0) continue;
      // Выбираем самый чистый (максимально перпендикулярный) переход в кластере
      let best = cl[0];
      for (let k = 1; k < cl.length; k++) {
        if (cl[k].crossSin > best.crossSin) best = cl[k];
      }
      candidates.push(best);
    }
  }

  // Сортируем приоритетно (главные тракты первыми, затем широкие реки), чтобы при дедупликации побеждал главный мост!
  candidates.sort((a, b) => {
    const pa = a.rd.kind === "highway" ? 0 : (a.rd.kind === "road" ? 1 : 2);
    const pb = b.rd.kind === "highway" ? 0 : (b.rd.kind === "road" ? 1 : 2);
    if (pa !== pb) return pa - pb;
    return b.crossSin - a.crossSin;
  });

  const bridges = [];
  for (let k = 0; k < candidates.length; k++) {
    const item = candidates[k];
    const { hit, rd, rv, rdBaseId, rdUx, rdUy, rvUx, rvUy, crossSin, sBefore, sAfter, j, vcLen } = item;

    if (crossSin < 0.42) continue;
    if (sBefore * sAfter > 0 && Math.abs(sBefore) > 0.012 && Math.abs(sAfter) > 0.012) continue;
    if (isPointInCanonLake(hit[0], hit[1], 0.96)) continue;
    if (probeTerrain(hit[0], hit[1]).land < 0.44) continue;

    // Не лепим мосты под миниатюрой города (9.0 км для столиц, 6.8 км для крупных городов вроде Оксенфурта, 4.8 км для остальных)
    let inCity = false;
    for (let pi = 0; pi < places.length; pi++) {
      const pl = places[pi];
      const t = Number(pl.tier) || 3;
      const cRad = t <= 1 ? 9.0 : (t === 2 ? 6.8 : 4.8);
      if (haversineKm(hit, [pl.lng, pl.lat]) < cRad) { inCity = true; break; }
    }
    if (inCity) continue;

    // Дедупликация соседних мостов (16 км по той же реке+дороге, 6.5 км глобально)
    if (bridges.some(b => haversineKm([b.lng, b.lat], hit) < (b.river === rv.name && b.roadId === rdBaseId ? 16 : 6.5))) continue;

    // Ориентация моста: строго ВДОЛЬ ДОРОГИ (95% ось дороги + 5% нормаль реки) — никакого «креста X» с дорогой!
    let nx = -rvUy, ny = rvUx;
    if (nx * rdUx + ny * rdUy < 0) { nx = -nx; ny = -ny; }
    const bxDir = rdUx * 0.95 + nx * 0.05;
    const byDir = rdUy * 0.95 + ny * 0.05;
    const bLen = Math.hypot(bxDir, byDir) || 1;
    const bux = bxDir / bLen, buy = byDir / bLen;
    let angleRad = Math.atan2(buy, bux);
    if (angleRad > Math.PI * 0.5) angleRad -= Math.PI;
    else if (angleRad < -Math.PI * 0.5) angleRad += Math.PI;
    const sinBridgeToRiver = Math.max(0.56, Math.abs(bux * rvUy - buy * rvUx));

    // Точная расчётная ширина русла в пикселях z=8 (1-в-1 с renderWaterMasks в terrain-paint.mjs!)
    const tFlow = j / Math.max(1, vcLen - 1);
    const isCanal = rv.kind === "canal";
    let tp = 0.88;
    if (!isCanal) {
      tp = riverTaper(rv.rank, tFlow);
      if (rv.seaMouth && tFlow > 0.84) {
        const ef = (tFlow - 0.84) / 0.16;
        tp *= 1.0 + (rv.rank === 1 ? 0.65 : 0.44) * (ef ** 1.35);
      }
      const breath = 1.0 + 0.14 * Math.sin(hit[0] * 25.0 + hit[1] * 37.0) + 0.07 * Math.cos(hit[0] * 49.0 - hit[1] * 41.0);
      tp *= breath;
    }
    const rivW8 = Math.max(2.2, (rv.widthScale || 0.9) * 14.0 * tp * 1.08);
    const hitEnv = rd.env || classifyLandscapeEnv(hit[0], hit[1], rd.kind);
    const roadHalfW8 = bridgeRoadHalfW8(rd.kind, hitEnv);
    const style = hitEnv === "swamp"
      ? "swamp"
      : (rd.kind === "highway" || hitEnv === "mountain" || hitEnv === "alpine_snow" || hitEnv === "foothill" || hitEnv === "toussaint" || isToussaintBridgeCoord(hit[0], hit[1]) || rivW8 > 14.5
        ? "stone"
        : "wood");

    bridges.push({
      id: `br_${bridges.length}`,
      lng: hit[0],
      lat: hit[1],
      angleRad,
      deg: Number(((angleRad * 180) / Math.PI).toFixed(1)),
      sinCross: sinBridgeToRiver,
      rivW8,
      roadHalfW8,
      rank: item.rank,
      kind: rd.kind,
      env: hitEnv,
      style,
      river: rv.name,
      roadId: rdBaseId
    });
  }

  cachedBridgesSig = sig;
  cachedBridgesList = bridges;
  return cachedBridgesList;
}

export function addRoadsLayers(map, beforeId = undefined) {
  map.addSource("vm-src-roads", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-roads-lbl", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-road-draft", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });

  const add = (layer, before) => map.addLayer(layer, before);

  // Морские пути — мягкий пунктир морского сланца (над землёй и водой)
  add({
    id: "vm-sea-lanes",
    type: "line",
    source: "vm-src-roads",
    filter: ["==", ["get", "kind"], "sea"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#8eb9d2",
      "line-opacity": 0.45,
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.0, 8, 1.9, 10, 3.0],
      "line-dasharray": [4.5, 4.5]
    }
  }, beforeId);

  // Сухопутные дороги и береговые мосты (от берега до берега с каменными/дубовыми устоями и тенью на воде)
  // живописно впечатываются прямо в тайлы земли (`continentground://` в `terrain-paint.mjs`) — 0 висящих в воде иконок!

  // Изогнутые подписи главных трактов, перевалов и морских путей (по сшитым baseId без дублей на стыках рельефа!)
  add({
    id: "vm-roads-labels",
    type: "symbol",
    source: "vm-src-roads-lbl",
    filter: ["in", ["get", "kind"], ["literal", ["highway", "pass"]]],
    minzoom: 5.9,
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 460,
      "text-field": ["get", "shortName"],
      "text-font": ["Witcher Serif Italic"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 5.9, 10.2, 8.0, 12.6, 10.0, 14.5],
      "text-max-angle": 30,
      "text-padding": 6,
      "text-pitch-alignment": "viewport"
    },
    paint: {
      "text-color": "rgba(214, 204, 180, 0.80)",
      "text-halo-color": "rgba(9, 11, 12, 0.86)",
      "text-halo-width": 1.35
    }
  });

  add({
    id: "vm-sea-labels",
    type: "symbol",
    source: "vm-src-roads-lbl",
    filter: ["==", ["get", "kind"], "sea"],
    minzoom: 5.7,
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": 480,
      "text-field": ["get", "shortName"],
      "text-font": ["Witcher Serif Italic"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 5.7, 10.0, 8.0, 12.2, 10.0, 14.2],
      "text-offset": [0, -0.75],
      "text-max-angle": 34,
      "text-padding": 6,
      "text-pitch-alignment": "viewport"
    },
    paint: {
      "text-color": "rgba(168, 206, 228, 0.72)",
      "text-halo-color": "rgba(7, 15, 24, 0.86)",
      "text-halo-width": 1.3
    }
  });

  // Черновик рисования нового тракта ведущим (поверх всего, скрыт пока не активен)
  add({
    id: "vm-road-draft-line",
    type: "line",
    source: "vm-src-road-draft",
    layout: { visibility: "none" },
    paint: { "line-color": "#f0c878", "line-width": 2.6, "line-dasharray": [3, 2] }
  });
  add({
    id: "vm-road-draft-pts",
    type: "circle",
    source: "vm-src-road-draft",
    filter: ["==", ["geometry-type"], "Point"],
    layout: { visibility: "none" },
    paint: { "circle-radius": 4.5, "circle-color": "#d94b32", "circle-stroke-color": "#fff", "circle-stroke-width": 1.3 }
  });
}

/**
 * Сшивает разрезные подсегменты рельефа (`low` / `foothill` / `mountain`) с общим `baseId`
 * в единые непрерывные линии для `vm-roads-labels`, чтобы не спамить дубли подписей на стыках
 * высотных поясов и не терять подписи на коротких горных участках.
 */
function buildRoadLabelsGeoJSON(roads) {
  const byGroup = new Map();
  for (const r of roads) {
    if (r.kind !== "highway" && r.kind !== "pass" && r.kind !== "sea") continue;
    const coords = r.preSmoothed ? r.coords : (r.custom ? smoothRoadCoords(r.coords, 6) : r.coords);
    if (!Array.isArray(coords) || coords.length < 2) continue;
    const baseId = r.baseId || r.id;
    let g = byGroup.get(baseId);
    if (!g) {
      g = {
        baseId,
        ru: r.ru,
        shortName: String(r.ru || "").split(" (")[0],
        kind: r.kind,
        custom: r.custom ? 1 : 0,
        gmOnly: r.gmOnly ? 1 : 0,
        chains: []
      };
      byGroup.set(baseId, g);
    }
    const prevChain = g.chains[g.chains.length - 1];
    if (prevChain) {
      const end = prevChain[prevChain.length - 1];
      const start = coords[0];
      if (Math.hypot(end[0] - start[0], end[1] - start[1]) < 1e-3) {
        for (let i = 1; i < coords.length; i++) prevChain.push(coords[i]);
        continue;
      }
    }
    g.chains.push([...coords]);
  }

  const features = [];
  for (const g of byGroup.values()) {
    for (let idx = 0; idx < g.chains.length; idx++) {
      const chain = g.chains[idx];
      let lenKm = 0;
      for (let i = 1; i < chain.length; i++) lenKm += haversineKm(chain[i - 1], chain[i]);
      if (!g.custom && lenKm < 35) continue;
      features.push({
        type: "Feature",
        properties: {
          id: idx === 0 ? g.baseId : `${g.baseId}_lbl_${idx}`,
          baseId: g.baseId,
          ru: g.ru,
          shortName: g.shortName,
          kind: g.kind,
          custom: g.custom,
          gmOnly: g.gmOnly
        },
        geometry: { type: "LineString", coordinates: chain }
      });
    }
  }
  return { type: "FeatureCollection", features };
}

export function refreshRoadsLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map || !map.getSource("vm-src-roads")) return;
  const prefs = getViewPrefs();
  const visible = prefs.showRoads !== false;
  const roads = getVisibleRoads(mapId);

  const vis = visible ? "visible" : "none";
  for (const id of ["vm-sea-lanes", "vm-roads-labels", "vm-sea-labels"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }

  const uploadSig = `${cachedRoadsSig}`;
  if (lastUploadedRoadsMap === map && lastUploadedRoadsSig === uploadSig) return;
  lastUploadedRoadsMap = map;
  lastUploadedRoadsSig = uploadSig;

  const fc = {
    type: "FeatureCollection",
    features: roads.filter(r => r.kind === "sea").map(r => ({
      type: "Feature",
      properties: {
        id: r.id,
        baseId: r.baseId || r.id,
        ru: r.ru,
        shortName: String(r.ru || "").split(" (")[0],
        kind: r.kind,
        env: "sea",
        terrain: "sea",
        custom: r.custom ? 1 : 0,
        gmOnly: r.gmOnly ? 1 : 0
      },
      geometry: { type: "LineString", coordinates: r.preSmoothed ? r.coords : (r.custom ? smoothRoadCoords(r.coords, 6) : r.coords) }
    }))
  };
  map.getSource("vm-src-roads").setData(fc);
  map.getSource("vm-src-roads-lbl")?.setData(buildRoadLabelsGeoJSON(roads));
}

/**
 * Внутренний поиск по графу трактов/морей между произвольными точками или узлами поселений.
 */
function runRoadDijkstra(startCoord, goalCoord, { fromId = "", toId = "", paceKey = "ride", mapId = DEFAULT_MAP_ID } = {}) {
  const places = getAllVisiblePlaces(mapId);
  const startPlace = fromId ? places.find(p => p.id === fromId) : null;
  const goalPlace = toId ? places.find(p => p.id === toId) : null;
  const sPt = startPlace ? [Number(startPlace.lng), Number(startPlace.lat)] : startCoord;
  const gPt = goalPlace ? [Number(goalPlace.lng), Number(goalPlace.lat)] : goalCoord;
  if (!Array.isArray(sPt) || !Array.isArray(gPt)) return null;
  if ((fromId && fromId === toId) || haversineKm(sPt, gPt) < 0.5) {
    return { coords: [sPt], distanceKm: 0, roadNames: [], viaNetwork: true };
  }

  const roads = getVisibleRoads(mapId);
  const nodes = new Map();
  const adj = new Map();
  const addNode = (key, coord) => {
    if (!nodes.has(key)) {
      nodes.set(key, coord);
      adj.set(key, []);
    }
  };
  const addEdge = (u, v, cost, km, roadName, coordsSeg) => {
    adj.get(u).push({ to: v, cost, km, roadName, coordsSeg });
    adj.get(v).push({ to: u, cost, km, roadName, coordsSeg: [...coordsSeg].reverse() });
  };

  for (const p of places) addNode(`p:${p.id}`, [p.lng, p.lat]);

  for (const rd of roads) {
    const isSea = rd.kind === "sea";
    const baseMult = isSea ? (paceKey === "ship" ? 0.55 : 2.2) : (rd.kind === "highway" ? 0.92 : rd.kind === "pass" ? 1.45 : 1.05);
    const terrainMult = isSea ? 1.0
      : rd.env === "alpine_snow" ? 1.42
      : rd.terrain === "mountain" ? 1.32
      : rd.env === "swamp" ? 1.26
      : rd.env === "arid" ? 1.18
      : rd.terrain === "foothill" ? 1.12
      : 1.0;
    const mult = baseMult * terrainMult;
    const pts = rd.coords;
    if (!pts || pts.length < 2) continue;

    const step = Math.max(1, Math.floor(pts.length / 18));
    const sampled = [];
    for (let i = 0; i < pts.length; i += step) sampled.push(pts[i]);
    if (sampled[sampled.length - 1] !== pts[pts.length - 1]) sampled.push(pts[pts.length - 1]);

    const nodeKeys = [];
    for (let i = 0; i < sampled.length; i++) {
      const c = sampled[i];
      let bestP = null, bestD = 18;
      for (const p of places) {
        const d = haversineKm(c, [p.lng, p.lat]);
        if (d < bestD) { bestD = d; bestP = p; }
      }
      const key = bestP ? `p:${bestP.id}` : `r:${c[0].toFixed(2)},${c[1].toFixed(2)}`;
      addNode(key, bestP ? [bestP.lng, bestP.lat] : c);
      nodeKeys.push({ key, idx: Math.min(pts.length - 1, i * step) });
    }
    for (let i = 1; i < nodeKeys.length; i++) {
      const u = nodeKeys[i - 1], v = nodeKeys[i];
      if (u.key === v.key) continue;
      const seg = pts.slice(u.idx, v.idx + 1);
      if (seg.length < 2) seg.push(nodes.get(v.key));
      let km = 0;
      for (let k = 1; k < seg.length; k++) km += haversineKm(seg[k - 1], seg[k]);
      addEdge(u.key, v.key, km * mult, km, rd.ru, seg);
    }
  }

  // Лёгкие локальные связки бездорожьем для поселений в радиусе 240 км
  for (const p of places) {
    const pk = `p:${p.id}`;
    if ((adj.get(pk)?.length ?? 0) === 0) {
      let nearest = null, best = 240;
      for (const [k, c] of nodes) {
        if (k === pk || (adj.get(k)?.length ?? 0) === 0) continue;
        const d = haversineKm([p.lng, p.lat], c);
        if (d < best) { best = d; nearest = { k, c }; }
      }
      if (nearest) addEdge(pk, nearest.k, best * 1.5, best, "Просёлок", [[p.lng, p.lat], nearest.c]);
    }
  }

  const attachPointNode = (nodeKey, coord) => {
    addNode(nodeKey, coord);
    const ranked = [];
    for (const [k, c] of nodes) {
      if (k === nodeKey || k === "__start__" || k === "__goal__" || (adj.get(k)?.length ?? 0) === 0) continue;
      const d = haversineKm(coord, c);
      if (d <= 240) ranked.push({ k, c, d });
    }
    ranked.sort((a, b) => a.d - b.d);
    for (const hit of ranked.slice(0, 2)) {
      addEdge(nodeKey, hit.k, hit.d * 1.35, hit.d, hit.d > 14 ? "Подход к тракту" : "", [coord, hit.c]);
    }
  };

  let startKey = startPlace ? `p:${startPlace.id}` : "__start__";
  let goalKey = goalPlace ? `p:${goalPlace.id}` : "__goal__";
  if (!startPlace) attachPointNode(startKey, sPt);
  if (!goalPlace) attachPointNode(goalKey, gPt);

  const dist = new Map([[startKey, 0]]);
  const prev = new Map();
  const visited = new Set();
  const heap = [{ k: startKey, d: 0 }];
  const heapPush = item => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].d <= item.d) break;
      heap[i] = heap[p];
      i = p;
    }
    heap[i] = item;
  };
  const heapPop = () => {
    const top = heap[0];
    const last = heap.pop();
    const len = heap.length;
    if (len > 0) {
      let i = 0;
      while (true) {
        const l = (i << 1) + 1;
        if (l >= len) break;
        const r = l + 1;
        const c = (r < len && heap[r].d < heap[l].d) ? r : l;
        if (last.d <= heap[c].d) break;
        heap[i] = heap[c];
        i = c;
      }
      heap[i] = last;
    }
    return top;
  };

  while (heap.length) {
    const { k } = heapPop();
    if (visited.has(k)) continue;
    visited.add(k);
    if (k === goalKey) break;
    const baseD = dist.get(k);
    for (const e of (adj.get(k) ?? [])) {
      const nd = baseD + e.cost;
      if (nd < (dist.get(e.to) ?? Infinity)) {
        dist.set(e.to, nd);
        prev.set(e.to, { from: k, edge: e });
        heapPush({ k: e.to, d: nd });
      }
    }
  }

  if (!prev.has(goalKey)) {
    const direct = haversineKm(sPt, gPt);
    return {
      coords: [sPt, gPt],
      distanceKm: direct,
      roadNames: ["Прямой переход"],
      viaNetwork: false
    };
  }

  const segs = [];
  const names = new Set();
  let cur = goalKey;
  let totalKm = 0;
  while (cur !== startKey) {
    const step = prev.get(cur);
    segs.push(step.edge.coordsSeg);
    if (step.edge.roadName) names.add(step.edge.roadName);
    totalKm += step.edge.km;
    cur = step.from;
  }
  segs.reverse();
  const coords = [];
  for (const s of segs) {
    for (const pt of s) {
      if (!coords.length || coords[coords.length - 1][0] !== pt[0] || coords[coords.length - 1][1] !== pt[1]) {
        coords.push(pt);
      }
    }
  }
  return { coords, distanceKm: totalKm, roadNames: [...names], viaNetwork: true };
}

/**
 * Алгоритм Дейкстры для поиска маршрута А → Б по графу трактов и морских путей.
 * Возвращает { coords, distanceKm, roadNames, viaNetwork }.
 */
export function findRoute(fromId, toId, paceKey = "ride", mapId = DEFAULT_MAP_ID) {
  const places = getAllVisiblePlaces(mapId);
  const start = places.find(p => p.id === fromId);
  const goal = places.find(p => p.id === toId);
  if (!start || !goal) return null;
  return runRoadDijkstra([start.lng, start.lat], [goal.lng, goal.lat], { fromId, toId, paceKey, mapId });
}

/** Маршрут по сети дорог и морей между двумя произвольными точками карты (с опциональной привязкой к placeId). */
export function findRouteBetweenPoints(startPt, goalPt, { fromId = "", toId = "", paceKey = "ride", mapId = DEFAULT_MAP_ID } = {}) {
  return runRoadDijkstra(startPt, goalPt, { fromId, toId, paceKey, mapId });
}

/** Привязывает конечную точку тракта к воротам ближайшего поселения в радиусе maxKm (по умолчанию 28 км). */
export function snapRoadEndpoint(lng, lat, mapId = DEFAULT_MAP_ID, maxKm = 28) {
  const x = Number(lng), y = Number(lat);
  const pt = [Number(x.toFixed(4)), Number(y.toFixed(4))];
  let best = null;
  let bestKm = maxKm;
  for (const p of getAllVisiblePlaces(mapId)) {
    if (p.naval || NAVAL_STAMPS.has(p.stamp)) continue;
    if (!Number.isFinite(p.lng) || !Number.isFinite(p.lat)) continue;
    const d = haversineKm(pt, [p.lng, p.lat]);
    if (d <= bestKm) {
      bestKm = d;
      best = p;
    }
  }
  if (!best) return { coord: pt, place: null, distKm: Infinity };
  return { coord: [Number(best.lng), Number(best.lat)], place: best, distKm: bestKm };
}

/** Привязывает первую и последнюю точку пути к ближайшим поселениям (в пределах 28 км), чтобы дороги входили точно в ворота! */
export function snapRoadCoordsToGateways(coords, mapId = DEFAULT_MAP_ID, maxKm = 28) {
  if (!Array.isArray(coords) || !coords.length) return [];
  const out = coords.map(c => [Number(Number(c[0]).toFixed(4)), Number(Number(c[1]).toFixed(4))]);
  const s0 = snapRoadEndpoint(out[0][0], out[0][1], mapId, maxKm);
  if (s0.place) out[0] = s0.coord;
  if (out.length >= 2) {
    const lastIdx = out.length - 1;
    const s1 = snapRoadEndpoint(out[lastIdx][0], out[lastIdx][1], mapId, maxKm);
    if (s1.place && !(out.length === 2 && s0.place && s1.place.id === s0.place.id)) {
      out[lastIdx] = s1.coord;
    }
  }
  return out;
}

function projectPointOnSegment(pt, a, b) {
  const cosLat = Math.max(0.25, Math.cos((((a[1] + b[1]) * 0.5) * Math.PI) / 180));
  const dx = (b[0] - a[0]) * cosLat;
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return a;
  const px = (pt[0] - a[0]) * cosLat;
  const py = pt[1] - a[1];
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / len2));
  return [
    Number((a[0] + t * (b[0] - a[0])).toFixed(4)),
    Number((a[1] + t * (b[1] - a[1])).toFixed(4))
  ];
}

function seaFractionAlong(a, b, samples = 9) {
  let seaHits = 0;
  for (let i = 1; i < samples; i++) {
    const t = i / samples;
    const lng = a[0] + (b[0] - a[0]) * t;
    const lat = a[1] + (b[1] - a[1]) * t;
    if (probeTerrain(lng, lat).land < 0.25) seaHits++;
  }
  return seaHits / (samples - 1);
}

function buildNaturalConnectorCoords(start, goal) {
  const dx = goal[0] - start[0];
  const dy = goal[1] - start[1];
  const span = Math.hypot(dx, dy);
  if (span < 0.14) return [start, goal];

  const cosLat = Math.max(0.30, Math.cos((((start[1] + goal[1]) * 0.5) * Math.PI) / 180));
  const nx = -dy / (span * cosLat);
  const ny = (dx * cosLat) / span;

  // Если прямая задевает залив или крутой пик, выбираем мягкую сухопутную дугу обхода
  const midX = (start[0] + goal[0]) * 0.5;
  const midY = (start[1] + goal[1]) * 0.5;
  let bestSign = 1;
  let bestAmp = Math.min(0.28, span * 0.08);
  let bestScore = Infinity;

  for (const ampFrac of [0.06, 0.14, 0.24]) {
    const amp = Math.min(0.65, span * ampFrac);
    for (const sign of [1, -1]) {
      const cx = midX + nx * amp * sign;
      const cy = midY + ny * amp * sign;
      const pr = probeTerrain(cx, cy);
      const sea1 = seaFractionAlong(start, [cx, cy], 6);
      const sea2 = seaFractionAlong([cx, cy], goal, 6);
      const seaPen = (sea1 + sea2) * 8.0 + (pr.land < 0.35 ? 4.0 : 0);
      const mtnPen = pr.rawMtn * 0.45;
      const score = seaPen + mtnPen + ampFrac * 0.35;
      if (score < bestScore) {
        bestScore = score;
        bestSign = sign;
        bestAmp = amp;
      }
    }
  }

  const pts = [start];
  for (const t of [0.25, 0.50, 0.75]) {
    const arch = Math.sin(Math.PI * t) * bestAmp * bestSign;
    const wobble = Math.sin(Math.PI * 2 * t) * bestAmp * 0.22 * bestSign;
    const off = arch + wobble;
    pts.push([
      Number((start[0] + dx * t + nx * off).toFixed(4)),
      Number((start[1] + dy * t + ny * off).toFixed(4))
    ]);
  }
  pts.push(goal);
  return pts;
}

/**
 * 1-клик: находит ближайший сухопутный тракт в пределах maxKm (350 км), обходя море при наличии суши,
 * и создаёт плавную пользовательскую дорогу от [place.lng, place.lat] до тракта.
 */
export async function connectPlaceToNearestRoad(place, mapId = DEFAULT_MAP_ID, maxKm = 350) {
  if (!place || !Number.isFinite(place.lng) || !Number.isFinite(place.lat)) return null;
  const origin = [Number(place.lng), Number(place.lat)];
  const landRoads = getVisibleRoads(mapId).filter(r => r.kind !== "sea" && Array.isArray(r.coords) && r.coords.length >= 2);
  if (!landRoads.length) return { error: "no-roads" };

  let alreadyNear = false;
  let best = null;

  for (const rd of landRoads) {
    const rc = rd.coords;
    let minRoadDist = Infinity;
    let roadCandidate = null;
    for (let i = 1; i < rc.length; i++) {
      const q = projectPointOnSegment(origin, rc[i - 1], rc[i]);
      const dKm = haversineKm(origin, q);
      if (dKm < minRoadDist) {
        minRoadDist = dKm;
        roadCandidate = q;
      }
    }
    if (minRoadDist < 5.5) {
      alreadyNear = true;
      continue;
    }
    if (!roadCandidate || minRoadDist > maxKm) continue;

    // Если точка врезки близка к существующему городу на тракте (<= 22 км) — прилипаем прямо к перекрёстку у ворот!
    const snap = snapRoadEndpoint(roadCandidate[0], roadCandidate[1], mapId, 22);
    const target = snap.place && snap.place.id !== place.id ? snap.coord : roadCandidate;
    const distKm = haversineKm(origin, target);
    if (distKm < 2.0 || distKm > maxKm) continue;

    const seaFrac = seaFractionAlong(origin, target, 9);
    const score = distKm * (1 + seaFrac * 6.0);
    if (!best || score < best.score) {
      best = {
        target,
        distKm,
        score,
        seaFrac,
        roadName: String(rd.ru || "Тракт").split(" (")[0]
      };
    }
  }

  if (!best) {
    return alreadyNear ? { alreadyConnected: true } : { error: "too-far" };
  }

  const coords = buildNaturalConnectorCoords(origin, best.target);
  const kind = Number(place.tier) === 1 ? "highway" : "road";
  const ru = `Дорога на ${place.ru}`;
  const road = await upsertCustomRoad({
    ru,
    kind,
    gmOnly: !!place.gmOnly,
    coords
  }, mapId);

  return {
    road,
    distKm: Math.round(best.distKm),
    roadName: best.roadName
  };
}

/** Найти ближайшую точку на существующем тракте или морском пути для чистого примыкания ответвлений. */
export function snapPointToExistingWay(lng, lat, isSea, mapId = DEFAULT_MAP_ID, maxKm = 18, excludeBaseId = "") {
  const pt = [Number(lng), Number(lat)];
  let best = null;
  let bestD = maxKm;
  for (const rd of getVisibleRoads(mapId)) {
    if (excludeBaseId && (rd.baseId || rd.id) === excludeBaseId) continue;
    if (isSea ? rd.kind !== "sea" : rd.kind === "sea") continue;
    const rc = rd.coords;
    for (let i = 1; i < rc.length; i++) {
      const q = projectPointOnSegment(pt, rc[i - 1], rc[i]);
      const d = haversineKm(pt, q);
      if (d < bestD) { bestD = d; best = { coord: q, road: rd, distKm: d }; }
    }
  }
  return best;
}

/** Контроллер рисования нового тракта/морского пути, ответвления (branch) или продления (extend) с автоприлипанием к городам и развилкам! */
export function createRoadDrawer(map, onComplete, getMapId = () => DEFAULT_MAP_ID) {
  let pts = [];
  let draftMeta = null; // { mode: "new"|"branch"|"extend", presetKind?, suggestedName?, parentRoad?, fromStart? }

  function snappedPts() {
    if (!pts.length) return [];
    const mapId = typeof getMapId === "function" ? getMapId() : DEFAULT_MAP_ID;
    const isSea = draftMeta?.presetKind === "sea";
    const exBase = draftMeta?.mode === "extend" ? (draftMeta.parentRoad?.baseId || draftMeta.parentRoad?.id) : "";
    const out = pts.map(c => [Number(Number(c[0]).toFixed(4)), Number(Number(c[1]).toFixed(4))]);

    const snapOne = idx => {
      const [x, y] = out[idx];
      const pSnap = snapRoadEndpoint(x, y, mapId, 24);
      const wSnap = snapPointToExistingWay(x, y, isSea, mapId, isSea ? 22 : 16, exBase);
      if (pSnap.place && (!wSnap || pSnap.distKm <= wSnap.distKm + 4)) return pSnap.coord;
      if (wSnap) return wSnap.coord;
      return out[idx];
    };

    if (draftMeta?.mode !== "extend" && draftMeta?.mode !== "branch") {
      out[0] = snapOne(0);
    }
    if (out.length >= 2) {
      out[out.length - 1] = snapOne(out.length - 1);
    }
    return out;
  }

  function sync() {
    const src = map.getSource("vm-src-road-draft");
    if (!src) return;
    const cur = snappedPts();
    const features = cur.map(p => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: p } }));
    if (cur.length >= 2) {
      const lineCoords = cur.length >= 3 ? smoothRoadCoords(cur, 5) : cur;
      features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: lineCoords } });
    }
    src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
    const vis = features.length ? "visible" : "none";
    for (const id of ["vm-road-draft-line", "vm-road-draft-pts"]) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
    }
  }

  return {
    startNew(presetKind = null) {
      pts = [];
      draftMeta = { mode: "new", presetKind };
      sync();
    },
    startBranch(originCoord, parentRoad) {
      let anchor = originCoord ? [Number(originCoord[0].toFixed(4)), Number(originCoord[1].toFixed(4))] : null;
      const rc = parentRoad?.coords;
      if (anchor && Array.isArray(rc) && rc.length >= 2) {
        let best = anchor, bestD = Infinity;
        for (let i = 1; i < rc.length; i++) {
          const q = projectPointOnSegment(anchor, rc[i - 1], rc[i]);
          const d = haversineKm(anchor, q);
          if (d < bestD) { bestD = d; best = q; }
        }
        anchor = best;
      }
      pts = anchor ? [anchor] : [];
      const baseName = String(parentRoad?.ru || "Тракт").split(" (")[0];
      draftMeta = {
        mode: "branch",
        presetKind: parentRoad?.kind || "road",
        suggestedName: parentRoad?.kind === "sea" ? `Ответвление: ${baseName}` : `Ответвление (${baseName})`,
        parentRoad
      };
      sync();
    },
    startExtend(parentRoad, fromStart = false) {
      const base = parentRoad?.rawCoords || parentRoad?.coords || [];
      const anchor = fromStart ? base[0] : base[base.length - 1];
      pts = anchor ? [[Number(anchor[0].toFixed(4)), Number(anchor[1].toFixed(4))]] : [];
      draftMeta = {
        mode: "extend",
        presetKind: parentRoad?.kind || "road",
        parentRoad,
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
        ui.notifications?.warn?.("Для пути нужно минимум 2 точки на карте.");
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

export { upsertCustomRoad, patchRoadOverride, resetRoadOverride };
