/**
 * war-zones.mjs — Динамические тактические зоны фронта, осады, блокады и оккупации (PLAN 4.368).
 * Лёгкий модуль без тяжёлых зависимостей: `queryWarStateAt` работает синхронно даже ДО запуска MapLibre
 * (для «Живых цен» в лавках, дорожных встреч, линейки маршрутов и расчёта усиления очагов угроз).
 */

import {
  DEFAULT_MAP_ID, isGM, isVisibleToUser, sanitizeForUser, haversineKm
} from "./store-defaults.mjs";
import { peekMapSlice, getViewPrefs, getStoreRevision } from "./store-core.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };
const warZonesSigByMap = new WeakMap();

export const WAR_ZONE_KINDS = {
  frontline: {
    label: "Линия фронта",
    short: "Фронт",
    icon: "fa-fire",
    color: "#c94630",
    severity: 5,
    pricePct: 20,
    buybackPct: 10,
    threatBoost: 1,
    encounterTable: "frontline"
  },
  besieged: {
    label: "Осада",
    short: "Осада",
    icon: "fa-chess-rook",
    color: "#d63b2f",
    severity: 6,
    pricePct: 30,
    buybackPct: 15,
    threatBoost: 2,
    encounterTable: "frontline"
  },
  blockade: {
    label: "Блокада / эмбарго",
    short: "Блокада",
    icon: "fa-anchor",
    color: "#7a5ca8",
    severity: 4,
    pricePct: 25,
    buybackPct: 10,
    threatBoost: 1,
    encounterTable: "frontline"
  },
  occupied: {
    label: "Оккупация",
    short: "Оккупация",
    icon: "fa-flag",
    color: "#b06a32",
    severity: 3,
    pricePct: 15,
    buybackPct: 5,
    threatBoost: 1,
    encounterTable: "frontline"
  },
  raids: {
    label: "Набеги / партизаны",
    short: "Набеги",
    icon: "fa-skull-crossbones",
    color: "#c8742e",
    severity: 2,
    pricePct: 15,
    buybackPct: 5,
    threatBoost: 1,
    encounterTable: "frontline"
  },
  patrol: {
    label: "Военные заставы / патрули",
    short: "Патрули",
    icon: "fa-shield-halved",
    color: "#4e7ea8",
    severity: 1,
    pricePct: 10,
    buybackPct: 0,
    threatBoost: 0,
    encounterTable: "frontline"
  }
};

export const WAR_ZONE_CONTROLLERS = {
  north: {
    label: "Северные королевства",
    short: "Север",
    fill: "#366596",
    stroke: "#7cb4ea",
    hatch: "rgba(130, 186, 238, 0.44)",
    patternId: "vm-wz-hatch-north"
  },
  south: {
    label: "Империя Нильфгаард",
    short: "Нильфгаард",
    fill: "#9c7426",
    stroke: "#e2bc64",
    hatch: "rgba(226, 188, 100, 0.44)",
    patternId: "vm-wz-hatch-south"
  },
  contested: {
    label: "Спорная зона / бои",
    short: "Спорная",
    fill: "#b83a28",
    stroke: "#ee8268",
    hatch: "rgba(238, 130, 104, 0.50)",
    patternId: "vm-wz-hatch-contested"
  },
  neutral: {
    label: "Нейтральные / вольные",
    short: "Нейтрал",
    fill: "#556e68",
    stroke: "#9ec0b6",
    hatch: "rgba(164, 198, 188, 0.40)",
    patternId: "vm-wz-hatch-neutral"
  }
};

export const WAR_ZONE_INTENSITIES = {
  1: { label: "1 — Стычки и заставы", short: "Низкий", mult: 0.75 },
  2: { label: "2 — Активные бои", short: "Средний", mult: 1.0 },
  3: { label: "3 — Тотальная война / штурм", short: "Высокий", mult: 1.35 }
};

export const WAR_ZONE_LAYERS = [
  "vm-war-zones-fill",
  "vm-war-zones-hatch",
  "vm-war-zones-border",
  "vm-war-zones-label"
];

const CANON_FRONTLINE_REALMS = new Set([
  "temeria", "velen", "aedirn", "lyria", "sodden", "brugge", "cintra", "verden", "angren", "redania_east"
]);

function normText(s) {
  return String(s ?? "").trim().toLowerCase().replaceAll("ё", "е");
}

function normKey(s) {
  return normText(s).replace(/[\s-]+/g, "_");
}

/** Лёгкая проверка тумана войны для игрока без импорта тяжёлого fog.mjs. */
function isPointFoggedLite(lng, lat, mapId, preFog = null, preTokens = null) {
  if (isGM()) return false;
  const st = preFog || peekMapSlice("fog", mapId);
  if (!st?.enabled) return false;
  let fogged = false;
  if (st.preset === "all") fogged = true;
  else if (st.preset === "east_south" && mapId === DEFAULT_MAP_ID) {
    if (lat < -13.55 || (lng > 5.35 && lat < 16.8)) fogged = true;
  }
  const circles = st.circles;
  if (circles && circles.length) {
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      if (haversineKm([lng, lat], [c.lng, c.lat]) <= Number(c.radiusKm || 120)) {
        fogged = c.action === "hide";
      }
    }
  }
  if (fogged && st.autoParty !== false) {
    const partyRadius = Number(st.partyRadiusKm || 140);
    const toks = preTokens || peekMapSlice("tokens", mapId);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.party && !t.gmOnly && haversineKm([lng, lat], [t.lng, t.lat]) <= partyRadius) {
        return false;
      }
    }
  }
  return fogged;
}

/** Строит геодезический многоугольник круга радиусом radiusKm вокруг (lng, lat). */
function geodesicCircle(lng, lat, radiusKm, steps = 56) {
  const ring = [];
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i++) {
    const a = (2 * Math.PI * i) / steps;
    ring.push([Number((lng + Math.cos(a) * dLng).toFixed(4)), Number((lat + Math.sin(a) * dLat).toFixed(4))]);
  }
  return [ring];
}

function pointInRing(x, y, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return false;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = Number(ring[i][0]), yi = Number(ring[i][1]);
    const xj = Number(ring[j][0]), yj = Number(ring[j][1]);
    const hit = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (hit) inside = !inside;
  }
  return inside;
}

function extractZoneRing(zone) {
  if (!Array.isArray(zone?.coords) || !zone.coords.length) return null;
  if (Array.isArray(zone.coords[0]) && Array.isArray(zone.coords[0][0])) return zone.coords[0];
  if (Array.isArray(zone.coords[0]) && typeof zone.coords[0][0] === "number") return zone.coords;
  return null;
}

function zoneCenter(zone) {
  const lng = Number(zone?.lng);
  const lat = Number(zone?.lat);
  if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  const ring = extractZoneRing(zone);
  if (ring && ring.length) {
    let sx = 0, sy = 0, n = 0;
    for (const pt of ring) {
      const px = Number(pt?.[0]), py = Number(pt?.[1]);
      if (Number.isFinite(px) && Number.isFinite(py)) { sx += px; sy += py; n++; }
    }
    if (n) return [sx / n, sy / n];
  }
  return [0, 0];
}

/** Проверка попадания географической точки [lng, lat] внутрь зоны фронта (круг Хаверсина или полигон). */
export function pointInWarZone(lng, lat, zone) {
  if (!zone || !Number.isFinite(Number(lng)) || !Number.isFinite(Number(lat))) return false;
  const x = Number(lng), y = Number(lat);
  if (zone.shape === "polygon") {
    const ring = extractZoneRing(zone);
    if (ring && ring.length >= 3) return pointInRing(x, y, ring);
  }
  const zLng = Number(zone.lng), zLat = Number(zone.lat);
  const rKm = Math.max(5, Number(zone.radiusKm) || 90);
  if (!Number.isFinite(zLng) || !Number.isFinite(zLat)) return false;
  return haversineKm([x, y], [zLng, zLat]) <= rKm;
}

/** Все видимые текущему пользователю зоны фронта (скрывает gmOnly и туман от игроков). */
export function getVisibleWarZones(mapId = DEFAULT_MAP_ID) {
  const gm = isGM();
  const fog = gm ? null : peekMapSlice("fog", mapId);
  const tokens = (!gm && fog?.enabled && fog.autoParty !== false) ? peekMapSlice("tokens", mapId) : null;
  const list = peekMapSlice("warZones", mapId) || [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const z = list[i];
    if (!isVisibleToUser(z)) continue;
    const [cx, cy] = zoneCenter(z);
    if (!gm && isPointFoggedLite(cx, cy, mapId, fog, tokens)) continue;
    out.push(gm ? z : sanitizeForUser(z));
  }
  return out;
}

/** Проверяет, какие видимые зоны фронта пересекает ломаная маршрута coords. */
export function routeCrossesWarZones(coords, mapId = DEFAULT_MAP_ID) {
  if (!Array.isArray(coords) || coords.length < 2) return [];
  const zones = getVisibleWarZones(mapId);
  if (!zones.length) return [];

  // Подсэмплируем длинные сегменты шагом ~25 км, чтобы не пропустить компактную зону осады
  const samples = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const segKm = haversineKm(a, b);
    const steps = Math.max(1, Math.min(24, Math.ceil(segKm / 25)));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }

  const hits = [];
  for (const z of zones) {
    for (let i = 0; i < samples.length; i++) {
      if (pointInWarZone(samples[i][0], samples[i][1], z)) {
        hits.push(z);
        break;
      }
    }
  }
  return hits;
}

/** Регистрирует процедурные Canvas2D-паттерны диагональной тактической штриховки (один раз на карту). */
function registerWarZoneHatchPatterns(map) {
  if (!map || typeof document === "undefined") return;
  const S = 32;
  const step = 16;
  for (const ctrl of Object.values(WAR_ZONE_CONTROLLERS)) {
    if (map.hasImage(ctrl.patternId)) continue;
    const cv = document.createElement("canvas");
    cv.width = S;
    cv.height = S;
    const g = cv.getContext("2d");
    g.clearRect(0, 0, S, S);
    // Тонкая тёмная гравёрная тень под линией штриха для читаемости на светлых землях
    g.strokeStyle = "rgba(8, 8, 10, 0.36)";
    g.lineWidth = 3.0;
    g.beginPath();
    for (let d = -S; d <= S * 2; d += step) {
      g.moveTo(d + 1, 0);
      g.lineTo(d - S + 1, S);
    }
    g.stroke();
    // Основная цветная тактическая штриховка
    g.strokeStyle = ctrl.hatch;
    g.lineWidth = 2.0;
    g.beginPath();
    for (let d = -S; d <= S * 2; d += step) {
      g.moveTo(d, 0);
      g.lineTo(d - S, S);
    }
    g.stroke();
    map.addImage(ctrl.patternId, g.getImageData(0, 0, S, S), { pixelRatio: 2 });
  }
}

export function addWarZonesLayers(map, beforeId = undefined) {
  if (!map) return;
  registerWarZoneHatchPatterns(map);

  if (!map.getSource("vm-src-war-zones")) {
    map.addSource("vm-src-war-zones", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  }
  if (!map.getSource("vm-src-war-zones-pts")) {
    map.addSource("vm-src-war-zones-pts", { type: "geojson", data: EMPTY_FC, maxzoom: 9 });
  }

  const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;

  if (!map.getLayer("vm-war-zones-fill")) {
    map.addLayer({
      id: "vm-war-zones-fill",
      type: "fill",
      source: "vm-src-war-zones",
      layout: { visibility: "none" },
      paint: {
        "fill-color": ["get", "fillColor"],
        "fill-opacity": [
          "case",
          ["==", ["get", "gmOnly"], 1],
          ["match", ["get", "intensity"], 3, 0.16, 2, 0.12, 0.09],
          ["match", ["get", "intensity"], 3, 0.25, 2, 0.19, 0.13]
        ]
      }
    }, before);
  }

  if (!map.getLayer("vm-war-zones-hatch")) {
    map.addLayer({
      id: "vm-war-zones-hatch",
      type: "fill",
      source: "vm-src-war-zones",
      layout: { visibility: "none" },
      paint: {
        "fill-pattern": ["get", "hatchPattern"],
        "fill-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.42, 0.78]
      }
    }, before);
  }

  if (!map.getLayer("vm-war-zones-border")) {
    map.addLayer({
      id: "vm-war-zones-border",
      type: "line",
      source: "vm-src-war-zones",
      layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["get", "strokeColor"],
        "line-width": ["match", ["get", "intensity"], 3, 2.8, 2, 2.2, 1.7],
        "line-dasharray": [4, 2.2],
        "line-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.62, 0.92]
      }
    }, before);
  }

  if (!map.getLayer("vm-war-zones-label")) {
    map.addLayer({
      id: "vm-war-zones-label",
      type: "symbol",
      source: "vm-src-war-zones-pts",
      minzoom: 4.1,
      layout: {
        visibility: "none",
        "text-field": ["get", "badgeLabel"],
        "text-font": ["Witcher SC Bold"],
        "text-size": ["interpolate", ["linear"], ["zoom"], 4.2, 9.8, 7.5, 13.0],
        "text-letter-spacing": 0.08,
        "text-max-width": 12,
        "text-padding": 3
      },
      paint: {
        "text-color": ["get", "strokeColor"],
        "text-halo-color": "rgba(11, 8, 8, 0.94)",
        "text-halo-width": 1.8,
        "text-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.75, 0.96]
      }
    }, before);
  }
}

export function setWarZonesVisibility(map, visible, mapId = DEFAULT_MAP_ID) {
  if (!map) return;
  const hasData = visible && getVisibleWarZones(mapId).length > 0;
  const vis = hasData ? "visible" : "none";
  for (const id of WAR_ZONE_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }
}

export function refreshWarZonesLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map || !map.getSource("vm-src-war-zones")) return;
  registerWarZoneHatchPatterns(map);
  const prefs = getViewPrefs();
  const visible = prefs.showWarZones !== false;
  const gm = isGM();
  const fogPart = !gm && visible ? `${getStoreRevision("fog")}|${getStoreRevision("tokens")}` : "";
  const sig = `${mapId}|${gm ? 1 : 0}|${visible ? 1 : 0}|${getStoreRevision("warZones")}|${fogPart}`;
  if (warZonesSigByMap.get(map) === sig) return;
  warZonesSigByMap.set(map, sig);
  const list = visible ? getVisibleWarZones(mapId) : [];

  const polyFeatures = [];
  const ptFeatures = [];

  for (const z of list) {
    const kindMeta = WAR_ZONE_KINDS[z.kind] ?? WAR_ZONE_KINDS.frontline;
    const ctrlMeta = WAR_ZONE_CONTROLLERS[z.controller] ?? WAR_ZONE_CONTROLLERS.contested;
    const intensity = Math.max(1, Math.min(3, Math.round(Number(z.intensity) || 2)));
    const [cx, cy] = zoneCenter(z);
    const fillColor = z.controller === "contested" ? kindMeta.color : ctrlMeta.fill;
    const strokeColor = z.controller === "contested" ? (z.kind === "blockade" ? "#b496e8" : "#f09076") : ctrlMeta.stroke;
    const ring = z.shape === "polygon" ? extractZoneRing(z) : null;
    const coordinates = (ring && ring.length >= 3)
      ? [ring]
      : geodesicCircle(cx, cy, Math.max(10, Number(z.radiusKm) || 90));
    const badgeLabel = `${kindMeta.short.toUpperCase()} · ${z.name}`;

    polyFeatures.push({
      type: "Feature",
      properties: {
        id: z.id,
        name: z.name,
        kind: z.kind,
        controller: z.controller,
        intensity,
        fillColor,
        strokeColor,
        hatchPattern: ctrlMeta.patternId,
        gmOnly: z.gmOnly ? 1 : 0
      },
      geometry: { type: "Polygon", coordinates }
    });

    ptFeatures.push({
      type: "Feature",
      properties: {
        id: z.id,
        name: z.name,
        badgeLabel,
        strokeColor,
        intensity,
        gmOnly: z.gmOnly ? 1 : 0
      },
      geometry: { type: "Point", coordinates: [cx, cy] }
    });
  }

  map.getSource("vm-src-war-zones").setData(polyFeatures.length ? { type: "FeatureCollection", features: polyFeatures } : EMPTY_FC);
  map.getSource("vm-src-war-zones-pts").setData(ptFeatures.length ? { type: "FeatureCollection", features: ptFeatures } : EMPTY_FC);

  const vis = (visible && list.length > 0) ? "visible" : "none";
  for (const id of WAR_ZONE_LAYERS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }
}

function roundToFive(n) {
  return Math.round(n / 5) * 5;
}

/**
 * Запросить сводку военного положения в точке/державе/поселении БЕЗ запуска MapLibre.
 * Читает `warZones`, `hazards` (категория `"war"`) и `realmsOverrides` через `peekMapSlice`.
 *
 * @param {{ lng?: number, lat?: number, realmId?: string, placeName?: string, mapId?: string, includeHidden?: boolean }} [opts]
 * @returns {{
 *   active: boolean,
 *   status: string,
 *   intensity: number,
 *   controller: string,
 *   zones: Array<object>,
 *   nearWarHazard: object|null,
 *   priceDeltaPct: number,
 *   buybackDeltaPct: number,
 *   hazardThreatBoost: number,
 *   encounterTable: string,
 *   label: string
 * }}
 */
export function queryWarStateAt({
  lng = NaN,
  lat = NaN,
  realmId = "",
  placeName = "",
  mapId = DEFAULT_MAP_ID,
  includeHidden = false
} = {}) {
  const gm = isGM();
  const allowHidden = Boolean(includeHidden && gm);
  const hasCoords = Number.isFinite(Number(lng)) && Number.isFinite(Number(lat));
  const x = hasCoords ? Number(lng) : NaN;
  const y = hasCoords ? Number(lat) : NaN;
  const rKey = normKey(realmId);
  const pNorm = normText(placeName);

  const fog = (gm || allowHidden) ? null : peekMapSlice("fog", mapId);
  const tokens = (!gm && !allowHidden && fog?.enabled && fog.autoParty !== false) ? peekMapSlice("tokens", mapId) : null;

  const canSeeItem = item => {
    if (!item || item.deleted) return false;
    if (!allowHidden && !isVisibleToUser(item)) return false;
    if (!gm && !allowHidden && Number.isFinite(Number(item.lng)) && Number.isFinite(Number(item.lat))) {
      if (isPointFoggedLite(Number(item.lng), Number(item.lat), mapId, fog, tokens)) return false;
    }
    return true;
  };

  // 1. Явные тактические зоны фронта (warZones)
  const rawZones = peekMapSlice("warZones", mapId) || [];
  const matchedZones = [];
  for (let i = 0; i < rawZones.length; i++) {
    const z = rawZones[i];
    if (!canSeeItem(z)) continue;
    let hit = false;
    if (hasCoords) {
      hit = pointInWarZone(x, y, z);
    } else {
      if (rKey && z.realmId && normKey(z.realmId) === rKey) hit = true;
      else if (pNorm.length >= 3 && (normText(z.name).includes(pNorm) || normText(z.desc).includes(pNorm))) hit = true;
    }
    if (hit) matchedZones.push(gm ? z : sanitizeForUser(z));
  }

  // Сортируем по тяжести (осада > фронт > блокада > оккупация > набеги > патрули) и накалу
  matchedZones.sort((a, b) => {
    const sa = WAR_ZONE_KINDS[a.kind]?.severity ?? 1;
    const sb = WAR_ZONE_KINDS[b.kind]?.severity ?? 1;
    return (sb - sa) || ((Number(b.intensity) || 1) - (Number(a.intensity) || 1));
  });

  // 2. Ближайший военный очаг угрозы (hazards категории "war")
  let nearWarHazard = null;
  const rawHazards = peekMapSlice("hazards", mapId) || [];
  for (let i = 0; i < rawHazards.length; i++) {
    const h = rawHazards[i];
    if (h?.category !== "war" || !canSeeItem(h)) continue;
    let hit = false;
    if (hasCoords && Number.isFinite(Number(h.lng)) && Number.isFinite(Number(h.lat))) {
      const rKm = Math.max(Number(h.radiusKm) || 45, 55);
      hit = haversineKm([x, y], [Number(h.lng), Number(h.lat)]) <= rKm;
    } else if (pNorm.length >= 3 && (normText(h.name).includes(pNorm) || normText(h.desc).includes(pNorm))) {
      hit = true;
    } else if (rKey && (normText(h.name).includes(rKey) || normText(h.desc).includes(rKey))) {
      hit = true;
    }
    if (hit) {
      nearWarHazard = gm ? h : sanitizeForUser(h);
      break;
    }
  }

  // 3. Доминирующая явная зона фронта
  if (matchedZones.length > 0) {
    const top = matchedZones[0];
    const kMeta = WAR_ZONE_KINDS[top.kind] ?? WAR_ZONE_KINDS.frontline;
    const intensity = Math.max(1, Math.min(3, Math.round(Number(top.intensity) || 2)));
    const iMult = WAR_ZONE_INTENSITIES[intensity]?.mult ?? 1.0;
    const hasCustomPrice = top.priceModPct !== null && top.priceModPct !== undefined && top.priceModPct !== "" && Number.isFinite(Number(top.priceModPct));
    const priceDeltaPct = hasCustomPrice
      ? Math.round(Number(top.priceModPct))
      : roundToFive(kMeta.pricePct * iMult);
    const buybackDeltaPct = kMeta.buybackPct > 0
      ? Math.max(5, roundToFive(kMeta.buybackPct * (intensity >= 3 ? 1.25 : 1)))
      : 0;
    const hazardThreatBoost = Math.min(2, kMeta.threatBoost + (intensity >= 3 && kMeta.threatBoost > 0 ? 1 : 0));
    const ctrlMeta = WAR_ZONE_CONTROLLERS[top.controller] ?? WAR_ZONE_CONTROLLERS.contested;
    return {
      active: true,
      status: top.kind,
      intensity,
      controller: top.controller || "contested",
      zones: matchedZones,
      nearWarHazard,
      priceDeltaPct,
      buybackDeltaPct,
      hazardThreatBoost,
      encounterTable: kMeta.encounterTable || "frontline",
      label: `${kMeta.label} · ${top.name} (${ctrlMeta.short})`
    };
  }

  // 4. Активный очаг угрозы «Зона боёв» поблизости
  if (nearWarHazard) {
    const skulls = Math.max(1, Math.min(5, Number(nearWarHazard.skulls) || 3));
    const intensity = skulls >= 4 ? 3 : (skulls >= 2 ? 2 : 1);
    return {
      active: true,
      status: "raids",
      intensity,
      controller: "contested",
      zones: [],
      nearWarHazard,
      priceDeltaPct: intensity >= 3 ? 20 : 15,
      buybackDeltaPct: 5,
      hazardThreatBoost: 1,
      encounterTable: "frontline",
      label: `Зона боёв · ${nearWarHazard.name}`
    };
  }

  // 5. Правки политической карты кампании (realmsOverrides) и канонический фронт 1272
  // Важно: военное положение мира не зависит от клиентских визуальных настроек viewPrefs (bordersMode / showFrontline).
  if (rKey) {
    const overrides = peekMapSlice("realmsOverrides", mapId) || {};
    const ov = overrides[rKey] ?? overrides[realmId] ?? null;
    if (ov && !ov.deleted && (allowHidden || !ov.gmOnly)) {
      if (ov.bloc === "contested") {
        return {
          active: true,
          status: "frontline",
          intensity: 2,
          controller: "contested",
          zones: [],
          nearWarHazard: null,
          priceDeltaPct: 20,
          buybackDeltaPct: 10,
          hazardThreatBoost: 1,
          encounterTable: "frontline",
          label: `Спорная зона кампании (${ov.ru || realmId})`
        };
      }
      if (ov.bloc === "occupied") {
        return {
          active: true,
          status: "occupied",
          intensity: 1,
          controller: "south",
          zones: [],
          nearWarHazard: null,
          priceDeltaPct: 15,
          buybackDeltaPct: 5,
          hazardThreatBoost: 0,
          encounterTable: "frontline",
          label: `Оккупация (${ov.ru || realmId})`
        };
      }
      if (ov.bloc && ["north", "neutral", "nilfgaard", "vassal", "east", "ofir"].includes(ov.bloc)) {
        // Ведущий явно перевёл державу в мирный/тыловой статус в кампании
        return {
          active: false,
          status: "peace",
          intensity: 0,
          controller: ov.bloc === "nilfgaard" || ov.bloc === "vassal" ? "south" : (ov.bloc === "north" ? "north" : "neutral"),
          zones: [],
          nearWarHazard: null,
          priceDeltaPct: 0,
          buybackDeltaPct: 0,
          hazardThreatBoost: 0,
          encounterTable: "",
          label: ""
        };
      }
    }

    if (rKey === "frontline" || (mapId === DEFAULT_MAP_ID && !ov?.deleted && CANON_FRONTLINE_REALMS.has(rKey))) {
      return {
        active: true,
        status: "frontline",
        intensity: 2,
        controller: "contested",
        zones: [],
        nearWarHazard: null,
        priceDeltaPct: 20,
        buybackDeltaPct: 10,
        hazardThreatBoost: 0,
        encounterTable: "frontline",
        label: "Прифронтовая полоса (1272)"
      };
    }
  }

  return {
    active: false,
    status: "peace",
    intensity: 0,
    controller: "neutral",
    zones: [],
    nearWarHazard: null,
    priceDeltaPct: 0,
    buybackDeltaPct: 0,
    hazardThreatBoost: 0,
    encounterTable: "",
    label: ""
  };
}
