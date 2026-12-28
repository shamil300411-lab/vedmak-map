/**
 * ruler.mjs — Линейка расстояний, автомаршрут и поход отряда (свободный замер кликами + А → Б).
 * Темпы «Ведьмака: НРИ» (с автоподбором по скакунам/обозу партии), поправки сезона/погоды из календаря vedmak,
 * проверка пересечения линии фронта и очагов угроз, проведение похода с переносом фишек отряда,
 * раскрытием тумана войны, обновлением территории социального статуса и записью в летопись.
 */

import {
  DEFAULT_MAP_ID, isGM, assertGM, isVisibleToUser, getMapSlice, haversineKm, pathLengthKm,
  getViewPrefs, travelSeasonMultiplier, advanceVedmakDays,
  addFogRevealAlongPath, upsertChronicle, vedmakDate, escHtml,
  getTravelTrail, addTravelTrailSegment, clearTravelTrail,
  getPlannedRoute, setPlannedRoute, clearPlannedRoute,
  getProposedRoutes, proposeRoute, removeProposedRoute, approveProposedRoute
} from "./store.mjs";
import { getAllVisiblePlaces } from "./places.mjs";
import { getActiveFrontlineGeoJSON, findRealmAtPoint, loadRealmsAssets } from "./realms.mjs";
import { findRoute, findRouteBetweenPoints } from "./roads.mjs";
import { getVisibleHazards } from "./hazards.mjs";
import { getVisibleWarZones, routeCrossesWarZones, pointInWarZone, WAR_ZONE_KINDS, WAR_ZONE_CONTROLLERS } from "./war-zones.mjs";
import { isPointFoggedForPlayers } from "./fog.mjs";
import {
  getPartyMapPosition, animatePartyTokensAlongPath, animateTokensAlongPath,
  movePartyTokensWithRealm, moveTokenWithRealm
} from "./tokens.mjs";
import { rollRoadEncounter } from "./encounters.mjs";
import { analyzeRouteElevation, renderElevationProfileSvg } from "./elevation.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };

export const PLAN_COLORS = [
  { hex: "#5ed6b8", name: "Изумрудный" },
  { hex: "#f2cb72", name: "Золотой" },
  { hex: "#68b8f0", name: "Лазурный" },
  { hex: "#e26450", name: "Алый" }
];

export const TRAVEL_PACES = [
  { key: "foot",  label: "Пешком",                    kmDay: 24 },
  { key: "army",  label: "Воинский марш (армия)",     kmDay: 24 },
  { key: "ride",  label: "Верхом",                    kmDay: 36 },
  { key: "fast",  label: "Почта / форсированный марш", kmDay: 55 },
  { key: "cart",  label: "Обоз / телега",             kmDay: 18 },
  { key: "river", label: "Речное судно",              kmDay: 45 },
  { key: "ship",  label: "Морской корабль / драккар", kmDay: 120 }
];

function segCrosses(a, b, c, d) {
  const ccw = (p1, p2, p3) => (p3[1] - p1[1]) * (p2[0] - p1[0]) > (p2[1] - p1[1]) * (p3[0] - p1[0]);
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

/** Проверяет, пересекает ли ломаная coords активную линию фронта и какие очаги угроз задевает (с разделением на открытые и тайные/в тумане). */
function analyzeRouteWarningsDetailed(coords, mapId) {
  const publicWarnings = [];
  const secretWarnings = [];
  if (!coords || coords.length < 2) return { publicWarnings, secretWarnings, allWarnings: [] };

  // 1. Линия фронта
  const front = getActiveFrontlineGeoJSON(mapId);
  let crossesFront = false;
  outer: for (const f of (front.features ?? [])) {
    const lines = f.geometry?.type === "MultiLineString"
      ? f.geometry.coordinates
      : f.geometry?.type === "LineString" ? [f.geometry.coordinates] : [];
    for (const line of lines) {
      for (let i = 1; i < coords.length; i++) {
        for (let j = 1; j < line.length; j++) {
          if (segCrosses(coords[i - 1], coords[i], line[j - 1], line[j])) {
            crossesFront = true;
            break outer;
          }
        }
      }
    }
  }
  if (crossesFront) {
    publicWarnings.push("Маршрут пересекает линию фронта Третьей Северной войны!");
  }

  // 2. Видимые зоны угроз (игрокам НЕ утекают скрытые gmOnly и затуманенные очаги!)
  const hazards = getVisibleHazards(mapId);
  for (const h of hazards) {
    const center = [h.lng, h.lat];
    let hit = false;
    for (let i = 0; i < coords.length; i++) {
      if (haversineKm(coords[i], center) <= h.radiusKm) { hit = true; break; }
      if (i > 0) {
        const mid = [(coords[i - 1][0] + coords[i][0]) / 2, (coords[i - 1][1] + coords[i][1]) / 2];
        if (haversineKm(mid, center) <= h.radiusKm) { hit = true; break; }
      }
    }
    if (hit) {
      const text = `Опасная зона: ${h.name} (${h.threat})`;
      const isSecret = !!h.gmOnly || isPointFoggedForPlayers(Number(h.lng), Number(h.lat), mapId);
      if (isSecret) secretWarnings.push(text);
      else publicWarnings.push(text);
    }
  }

  // 3. Видимые тактические зоны фронта и войны (gmOnly и затуманенные скрываются от игроков!)
  const crossedWarZones = routeCrossesWarZones(coords, mapId);
  for (const wz of crossedWarZones) {
    const kindLbl = WAR_ZONE_KINDS[wz.kind]?.label ?? "Зона фронта";
    const ctrlLbl = WAR_ZONE_CONTROLLERS[wz.controller]?.short ?? "Спорная";
    const text = `Зона войны (${kindLbl}): ${wz.name} — ${ctrlLbl}, накал ${wz.intensity || 2}/3`;
    const isSecret = !!wz.gmOnly || isPointFoggedForPlayers(Number(wz.lng), Number(wz.lat), mapId);
    if (isSecret) secretWarnings.push(text);
    else publicWarnings.push(text);
  }
  return { publicWarnings, secretWarnings, allWarnings: [...publicWarnings, ...secretWarnings] };
}

/** Проверяет, пересекает ли ломаная coords активную линию фронта и какие очаги угроз задевает. */
function analyzeRouteWarnings(coords, mapId) {
  return analyzeRouteWarningsDetailed(coords, mapId).allWarnings;
}

/** Находит первую точку пересечения маршрута с линией фронта или входом в зону угрозы. */
function findFirstThreatStop(coords, mapId) {
  if (!coords || coords.length < 2) return null;
  const front = getActiveFrontlineGeoJSON(mapId);
  const frontLines = [];
  for (const f of (front.features ?? [])) {
    if (f.geometry?.type === "MultiLineString") frontLines.push(...f.geometry.coordinates);
    else if (f.geometry?.type === "LineString") frontLines.push(f.geometry.coordinates);
  }
  const hazards = getVisibleHazards(mapId);
  const hostileWarZones = getVisibleWarZones(mapId).filter(z =>
    z.kind !== "patrol" || z.controller === "contested"
  );

  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    // Проверяем пересечение сегмента с линией фронта
    for (const line of frontLines) {
      for (let j = 1; j < line.length; j++) {
        if (segCrosses(a, b, line[j - 1], line[j])) {
          const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          return {
            kind: "frontline",
            reason: "Линия военного фронта",
            point: mid,
            prefix: [...coords.slice(0, i), mid],
            remaining: [mid, ...coords.slice(i)]
          };
        }
      }
    }
    // Проверяем вход в активную зону боевых действий (если отряд не стартовал уже внутри неё)
    for (const wz of hostileWarZones) {
      if (pointInWarZone(coords[0][0], coords[0][1], wz)) continue;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const hitMid = pointInWarZone(mid[0], mid[1], wz);
      const hitB = !hitMid && pointInWarZone(b[0], b[1], wz);
      if (hitMid || hitB) {
        const stopPt = hitMid ? mid : b;
        const kindLbl = WAR_ZONE_KINDS[wz.kind]?.label ?? "Зона фронта";
        return {
          kind: "warZone",
          warZone: wz,
          reason: `${kindLbl}: ${wz.name}`,
          point: stopPt,
          prefix: [...coords.slice(0, i), stopPt],
          remaining: [stopPt, ...coords.slice(i)]
        };
      }
    }
    // Проверяем вход в очаг угрозы (если отряд не стартовал уже внутри него)
    for (const h of hazards) {
      const center = [h.lng, h.lat];
      const startInside = haversineKm(coords[0], center) <= h.radiusKm;
      if (startInside) continue;
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (haversineKm(mid, center) <= h.radiusKm || haversineKm(b, center) <= h.radiusKm) {
        const stopPt = haversineKm(mid, center) <= h.radiusKm ? mid : b;
        return {
          kind: "hazard",
          hazard: h,
          reason: `Очаг угрозы: ${h.name}`,
          point: stopPt,
          prefix: [...coords.slice(0, i), stopPt],
          remaining: [stopPt, ...coords.slice(i)]
        };
      }
    }
  }
  return null;
}

export function addRulerLayers(map) {
  // «Нить странствий» — сохранённый след походов отряда за кампанию
  map.addSource("vm-src-travel-trail", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addLayer({
    id: "vm-trail-casing",
    type: "line",
    source: "vm-src-travel-trail",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "rgba(10, 8, 8, 0.72)",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 3.6, 8, 5.4, 10, 7.0],
      "line-opacity": 0.7
    }
  });
  map.addLayer({
    id: "vm-trail-line",
    type: "line",
    source: "vm-src-travel-trail",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#d8845a",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.8, 8, 2.8, 10, 3.6],
      "line-dasharray": [2.6, 2.4],
      "line-opacity": 0.88
    }
  });
  map.addLayer({
    id: "vm-trail-nodes",
    type: "circle",
    source: "vm-src-travel-trail",
    filter: ["==", ["geometry-type"], "Point"],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 2.5, 8, 4.2, 10, 5.4],
      "circle-color": "#e8c06c",
      "circle-stroke-color": "#1a1410",
      "circle-stroke-width": 1.2,
      "circle-opacity": 0.9
    }
  });

  map.addSource("vm-src-planned-route", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addLayer({
    id: "vm-plan-casing",
    type: "line",
    source: "vm-src-planned-route",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "rgba(7, 14, 18, 0.86)",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 5.2, 8, 8.2, 10, 10.5],
      "line-blur": 0.9
    }
  });
  map.addLayer({
    id: "vm-plan-line",
    type: "line",
    source: "vm-src-planned-route",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["coalesce", ["get", "color"], "#5ed6b8"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.5, 8, 3.9, 10, 5.0],
      "line-dasharray": [3.2, 1.8],
      "line-opacity": 0.96
    }
  });
  map.addLayer({
    id: "vm-plan-camps",
    type: "circle",
    source: "vm-src-planned-route",
    filter: ["==", ["geometry-type"], "Point"],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": [
        "match", ["get", "role"],
        "end", 6.2,
        "start", 5.2,
        3.8
      ],
      "circle-color": [
        "match", ["get", "role"],
        "end", "#f0c975",
        "start", ["coalesce", ["get", "color"], "#5ed6b8"],
        "#15222a"
      ],
      "circle-stroke-color": [
        "match", ["get", "role"],
        "end", "#15110d",
        "start", "#0b1419",
        ["coalesce", ["get", "color"], "#5ed6b8"]
      ],
      "circle-stroke-width": [
        "match", ["get", "role"],
        "end", 2.1,
        "start", 1.8,
        1.7
      ]
    }
  });
  map.addLayer({
    id: "vm-plan-camp-labels",
    type: "symbol",
    source: "vm-src-planned-route",
    filter: ["all", ["==", ["geometry-type"], "Point"], ["!=", ["get", "badge"], ""]],
    minzoom: 4.4,
    layout: {
      visibility: "none",
      "text-field": ["get", "badge"],
      "text-font": ["Witcher Serif Regular"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.4, 10.2, 7.5, 12.2],
      "text-offset": [0, -1.15],
      "text-anchor": "bottom",
      "text-padding": 3,
      "text-allow-overlap": false
    },
    paint: {
      "text-color": ["match", ["get", "role"], "end", "#f8e2a6", "#d8f6ee"],
      "text-halo-color": "rgba(7, 13, 18, 0.94)",
      "text-halo-width": 1.6
    }
  });
  map.addLayer({
    id: "vm-plan-line-label",
    type: "symbol",
    source: "vm-src-planned-route",
    filter: ["==", ["geometry-type"], "LineString"],
    minzoom: 4.5,
    layout: {
      visibility: "none",
      "symbol-placement": "line",
      "symbol-spacing": 360,
      "text-field": ["get", "lineLabel"],
      "text-font": ["Witcher Serif Italic"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 10.5, 7.5, 13.0],
      "text-offset": [0, -0.95],
      "text-max-angle": 40
    },
    paint: {
      "text-color": "#c9f3e7",
      "text-halo-color": "rgba(7, 13, 18, 0.92)",
      "text-halo-width": 1.45
    }
  });

  map.addSource("vm-src-proposed-routes", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addLayer({
    id: "vm-proposed-casing",
    type: "line",
    source: "vm-src-proposed-routes",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "rgba(18, 12, 8, 0.82)",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 4.6, 8, 7.2, 10, 9.2],
      "line-blur": 0.7
    }
  });
  map.addLayer({
    id: "vm-proposed-line",
    type: "line",
    source: "vm-src-proposed-routes",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#e6a654",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 2.2, 8, 3.4, 10, 4.4],
      "line-dasharray": [1.5, 2.0],
      "line-opacity": 0.94
    }
  });
  map.addLayer({
    id: "vm-proposed-pts",
    type: "circle",
    source: "vm-src-proposed-routes",
    filter: ["==", ["geometry-type"], "Point"],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["match", ["get", "role"], "end", 5.2, 4.4],
      "circle-color": ["match", ["get", "role"], "end", "#f4c878", "#e6a654"],
      "circle-stroke-color": "#14100b",
      "circle-stroke-width": 1.8
    }
  });
  map.addLayer({
    id: "vm-proposed-label",
    type: "symbol",
    source: "vm-src-proposed-routes",
    filter: ["==", ["geometry-type"], "LineString"],
    minzoom: 4.5,
    layout: {
      visibility: "none",
      "symbol-placement": "line",
      "symbol-spacing": 340,
      "text-field": ["get", "lineLabel"],
      "text-font": ["Witcher Serif Italic"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 10.0, 7.5, 12.4],
      "text-offset": [0, -0.95],
      "text-max-angle": 40
    },
    paint: {
      "text-color": "#f7dba2",
      "text-halo-color": "rgba(14, 10, 6, 0.94)",
      "text-halo-width": 1.5
    }
  });

  map.addSource("vm-src-ruler", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });

  map.addLayer({
    id: "vm-ruler-glow",
    type: "line",
    source: "vm-src-ruler",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "rgba(12, 10, 8, 0.85)", "line-width": 6.5 }
  });

  map.addLayer({
    id: "vm-ruler-line",
    type: "line",
    source: "vm-src-ruler",
    filter: ["==", ["geometry-type"], "LineString"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: { "line-color": "#f0c975", "line-width": 3.0, "line-dasharray": [3, 1.5] }
  });

  map.addLayer({
    id: "vm-ruler-pts",
    type: "circle",
    source: "vm-src-ruler",
    filter: ["==", ["geometry-type"], "Point"],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["match", ["get", "role"], "start", 7, "end", 7, 6],
      "circle-color": ["match", ["get", "role"], "start", "#5ed6b8", "end", "#d94b32", "#e8c474"],
      "circle-stroke-color": "#110f0c",
      "circle-stroke-width": 2
    }
  });

  map.addLayer({
    id: "vm-ruler-pt-labels",
    type: "symbol",
    source: "vm-src-ruler",
    filter: ["==", ["geometry-type"], "Point"],
    layout: {
      visibility: "none",
      "text-field": ["get", "num"],
      "text-font": ["Witcher Serif Bold"],
      "text-size": 10,
      "text-allow-overlap": true,
      "text-ignore-placement": true
    },
    paint: {
      "text-color": "#0d0c0a"
    }
  });
}

export function refreshTravelTrailLayer(map, mapId = DEFAULT_MAP_ID) {
  const src = map?.getSource?.("vm-src-travel-trail");
  if (!src) return;
  const show = getViewPrefs().showTrail !== false;
  const segs = show ? getTravelTrail(mapId) : [];
  const features = [];
  for (const s of segs) {
    if (!Array.isArray(s.coords) || s.coords.length < 2) continue;
    features.push({
      type: "Feature",
      properties: { id: s.id, fromName: s.fromName || "", toName: s.toName || "", dateLabel: s.dateLabel || "" },
      geometry: { type: "LineString", coordinates: s.coords }
    });
    const end = s.coords[s.coords.length - 1];
    features.push({
      type: "Feature",
      properties: { id: s.id },
      geometry: { type: "Point", coordinates: end }
    });
  }
  src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
  const vis = (show && features.length > 0) ? "visible" : "none";
  for (const lid of ["vm-trail-casing", "vm-trail-line", "vm-trail-nodes"]) {
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", vis);
  }
}

/** Вычисляет точки дневных привалов (День 1, День 2...) вдоль планируемого маршрута. */
function computeDayWaypoints(coords, kmPerDay) {
  if (!Array.isArray(coords) || coords.length < 2 || !kmPerDay || kmPerDay <= 0) return [];
  const totalKm = pathLengthKm(coords);
  const totalDays = totalKm / kmPerDay;
  if (totalDays < 1.25) return [];
  // Чтобы на дальних походах не рябило от меток — для >14 дней ставим привалы раз в 2 дня
  const stepDays = totalDays > 16 ? 2 : 1;
  const stepKm = kmPerDay * stepDays;
  const out = [];
  let acc = 0;
  let nextMarkKm = stepKm;
  let dayNum = stepDays;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const segKm = haversineKm(a, b);
    if (segKm <= 1e-4) continue;
    while (acc + segKm >= nextMarkKm && nextMarkKm < totalKm - kmPerDay * 0.25 && out.length < 18) {
      const f = (nextMarkKm - acc) / segKm;
      out.push({
        lng: Number((a[0] + (b[0] - a[0]) * f).toFixed(4)),
        lat: Number((a[1] + (b[1] - a[1]) * f).toFixed(4)),
        day: dayNum
      });
      dayNum += stepDays;
      nextMarkKm += stepKm;
    }
    acc += segKm;
  }
  return out;
}

const PLAN_LAYERS = ["vm-plan-casing", "vm-plan-line", "vm-plan-camps", "vm-plan-camp-labels", "vm-plan-line-label"];
const PROPOSED_LAYERS = ["vm-proposed-casing", "vm-proposed-line", "vm-proposed-pts", "vm-proposed-label"];

export function refreshProposedRoutesLayer(map, mapId = DEFAULT_MAP_ID) {
  const src = map?.getSource?.("vm-src-proposed-routes");
  if (!src) return;
  const show = getViewPrefs().showPlannedRoute !== false;
  const list = show ? getProposedRoutes(mapId) : [];
  if (!list.length) {
    src.setData(EMPTY_FC);
    for (const lid of PROPOSED_LAYERS) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", "none");
    }
    return;
  }
  const features = [];
  for (const p of list) {
    const title = (p.from && p.to) ? `${p.from} → ${p.to}` : (p.to || p.from || "Предложенный путь");
    const lineLabel = `Предложение (${p.authorName || "Игрок"}): ${title} · ${p.km} км`;
    features.push(
      {
        type: "Feature",
        properties: { id: p.id, authorName: p.authorName || "", lineLabel },
        geometry: { type: "LineString", coordinates: p.coords }
      },
      {
        type: "Feature",
        properties: { id: p.id, role: "start" },
        geometry: { type: "Point", coordinates: p.coords[0] }
      },
      {
        type: "Feature",
        properties: { id: p.id, role: "end" },
        geometry: { type: "Point", coordinates: p.coords[p.coords.length - 1] }
      }
    );
  }
  src.setData({ type: "FeatureCollection", features });
  for (const lid of PROPOSED_LAYERS) {
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", "visible");
  }
}

export function refreshPlannedRouteLayer(map, mapId = DEFAULT_MAP_ID) {
  refreshProposedRoutesLayer(map, mapId);
  const src = map?.getSource?.("vm-src-planned-route");
  if (!src) return;
  const show = getViewPrefs().showPlannedRoute !== false;
  const plan = show ? getPlannedRoute(mapId) : null;
  if (!plan || !Array.isArray(plan.coords) || plan.coords.length < 2) {
    src.setData(EMPTY_FC);
    for (const lid of PLAN_LAYERS) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", "none");
    }
    return;
  }

  const col = plan.color || "#5ed6b8";
  const lineLabel = `${plan.title || "План пути"} · ${plan.distanceKm} км${plan.daysLabel ? ` (${plan.daysLabel})` : ""}`;
  const features = [
    {
      type: "Feature",
      properties: { id: plan.id, color: col, lineLabel },
      geometry: { type: "LineString", coordinates: plan.coords }
    },
    {
      type: "Feature",
      properties: { role: "start", color: col, badge: "Старт" },
      geometry: { type: "Point", coordinates: plan.coords[0] }
    },
    {
      type: "Feature",
      properties: { role: "end", color: col, badge: plan.daysLabel ? `Цель · ${plan.daysLabel}` : "Цель" },
      geometry: { type: "Point", coordinates: plan.coords[plan.coords.length - 1] }
    }
  ];

  for (const wp of (plan.waypoints ?? [])) {
    if (!Number.isFinite(wp?.lng) || !Number.isFinite(wp?.lat)) continue;
    features.push({
      type: "Feature",
      properties: { role: "camp", color: col, badge: `Д. ${wp.day}` },
      geometry: { type: "Point", coordinates: [wp.lng, wp.lat] }
    });
  }

  src.setData({ type: "FeatureCollection", features });
  for (const lid of PLAN_LAYERS) {
    if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", "visible");
  }
}

function fitCoordsOnMap(map, coords) {
  if (!map || !Array.isArray(coords) || !coords.length) return false;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of coords) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const padX = Math.max(0.45, (maxX - minX) * 0.22);
  const padY = Math.max(0.35, (maxY - minY) * 0.22);
  map.fitBounds([[minX - padX, minY - padY], [maxX + padX, maxY + padY]], { padding: 70, maxZoom: 7.2, duration: 750 });
  return true;
}

export function framePlannedRoute(map, mapId = DEFAULT_MAP_ID) {
  const plan = getPlannedRoute(mapId);
  if (!plan?.coords?.length) return false;
  return fitCoordsOnMap(map, plan.coords);
}

export function frameProposedRoute(map, proposalId = null, mapId = DEFAULT_MAP_ID) {
  const list = getProposedRoutes(mapId);
  if (!list.length) return false;
  const target = proposalId ? list.find(p => p.id === proposalId) : list[list.length - 1];
  if (!target?.coords?.length) return false;
  return fitCoordsOnMap(map, target.coords);
}

/** Утвердить предложенный игроком маршрут с расчётом дневных привалов (waypoints). */
export async function approveProposalWithWaypoints(proposalId, mapId = DEFAULT_MAP_ID, opts = {}) {
  assertGM("утверждение маршрута");
  const list = getProposedRoutes(mapId);
  const target = list.find(p => p.id === proposalId);
  if (!target) return null;
  const pace = TRAVEL_PACES.find(p => p.key === target.paceKey) ?? TRAVEL_PACES.find(p => p.key === "ride") ?? TRAVEL_PACES[0];
  const mod = travelSeasonMultiplier();
  const isNaval = pace.key === "ship" || pace.key === "river";
  const elev = analyzeRouteElevation(target.coords, 96);
  const reliefMult = (!isNaval && elev?.paceMult) ? elev.paceMult : 1.0;
  const effSpeed = pace.kmDay * (pace.key === "ship" ? Math.max(0.75, mod.mult) : mod.mult) * reliefMult;
  const waypoints = computeDayWaypoints(target.coords, Math.max(4, effSpeed));
  return approveProposedRoute(proposalId, mapId, { waypoints, ...opts });
}

/** Вырезать участок ломаной маршрута между долями [fromFrac, toFrac] (по геодезической длине). */
export function sliceRouteByFractions(routeCoords, fromFrac = 0, toFrac = 1) {
  if (!Array.isArray(routeCoords)) return null;
  const coords = [];
  for (const p of routeCoords) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Number(p[0]), y = Number(p[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) coords.push([x, y]);
  }
  if (coords.length < 2) return null;

  const f0 = Math.max(0, Math.min(1, Number(fromFrac) || 0));
  const f1 = Math.max(f0, Math.min(1, Number(toFrac) || 0));
  const cum = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineKm(coords[i - 1], coords[i]);
    cum.push(total);
  }
  const roundPt = p => [Number(p[0].toFixed(4)), Number(p[1].toFixed(4))];
  if (total <= 1e-6) {
    const pt = roundPt(coords[coords.length - 1]);
    return { startPoint: pt, point: pt, segment: [pt], totalKm: 0, segmentKm: 0 };
  }
  const pointAt = dist => {
    if (dist <= 0) return roundPt(coords[0]);
    if (dist >= total) return roundPt(coords[coords.length - 1]);
    let idx = 1;
    while (idx < cum.length - 1 && cum[idx] < dist) idx++;
    const d0 = cum[idx - 1];
    const d1 = cum[idx];
    const t = d1 > d0 ? (dist - d0) / (d1 - d0) : 0;
    const a = coords[idx - 1];
    const b = coords[idx];
    return roundPt([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  };

  const dStart = f0 * total;
  const dEnd = f1 * total;
  const startPoint = pointAt(dStart);
  const endPoint = pointAt(dEnd);
  const segment = [startPoint];
  for (let i = 1; i < coords.length - 1; i++) {
    if (cum[i] > dStart + 1e-5 && cum[i] < dEnd - 1e-5) {
      segment.push(roundPt(coords[i]));
    }
  }
  const lastSeg = segment[segment.length - 1];
  if (lastSeg[0] !== endPoint[0] || lastSeg[1] !== endPoint[1]) {
    segment.push(endPoint);
  }
  return {
    startPoint,
    point: endPoint,
    segment,
    totalKm: total,
    segmentKm: Math.max(0, dEnd - dStart)
  };
}

/**
 * Постоянный API пошагового перехода отряда по маршруту (вызывается из TravelPlannerApp даже после закрытия/перезагрузки):
 * интерполирует [lng, lat] по routeCoords, двигает фишку отряда, раскрывает туман войны вдоль пройденного участка,
 * дописывает отрезок в «Нить странствий» (travelTrail) и при finish && clearPlanned очищает plannedRoute.
 */
export async function stepTravelRoute(
  routeCoords,
  fromFrac,
  toFrac,
  {
    finish = false,
    clearPlanned = true,
    mapId = DEFAULT_MAP_ID,
    trailLabel = "",
    fromName = "",
    toName = "",
    paceLabel = "",
    days = 1,
    animate = true
  } = {}
) {
  assertGM("шаг похода по карте");
  if (mapId === DEFAULT_MAP_ID) await loadRealmsAssets().catch(() => {});
  const sliced = sliceRouteByFractions(routeCoords, fromFrac, toFrac);
  if (!sliced) return null;
  const { segment, point } = sliced;

  if (segment.length >= 2) {
    if (animate !== false) {
      await animatePartyTokensAlongPath(segment, 650).catch(() => {});
    }
    await addFogRevealAlongPath(segment, null, 75, mapId).catch(() => {});
    await addTravelTrailSegment({
      coords: segment,
      fromName: String(fromName || ""),
      toName: String(toName || trailLabel || ""),
      dateLabel: vedmakDate().dateLabel,
      days: Number(days) || 1,
      paceLabel: String(paceLabel || "")
    }, mapId);
  }

  const { moved, realm } = await movePartyTokensWithRealm(point[0], point[1], mapId);
  if (finish && clearPlanned && getPlannedRoute(mapId)) {
    await clearPlannedRoute(mapId);
  }
  return {
    ok: true,
    point,
    segment,
    movedCount: moved.length,
    realm,
    finished: !!finish
  };
}

export function createRulerController(map, cardEl, ctx) {
  let active = false;
  let stops = [];         // [{ uid, placeId, label, coord: [lng, lat], linkMode: "road"|"straight" }]
  let points = [];        // [[lng, lat], ...] — полная геометрия маршрута
  let paceKey = "ride";
  let defaultLinkMode = "road";
  let stopSeq = 1;
  let draggingStopIdx = -1;
  let dragCooldownUntil = 0;
  let fromPlaceId = "";
  let toPlaceId = "";
  let roadNames = [];
  let lastDays = 0;
  let logChronicle = true;
  let stopOnThreat = true;
  let marching = false;
  let liveSharePlan = false;
  let planColor = "#5ed6b8";
  let planTitle = "";
  let liveShareTimer = 0;
  let lastJourney = null; // { destTitle, marchedKm, advDays, rationDays, marchedDaysLabel, threatStop, rationsDone, isUnit, unitName }
  let marchTarget = null; // null = отряд игроков | { tokenId, name, isUnit }
  let addQuery = "";
  let acActiveIdx = -1;
  let deferredRefresh = false;
  let focusRefreshTimer = 0;

  cardEl.addEventListener("focusout", () => {
    if (!deferredRefresh) return;
    clearTimeout(focusRefreshTimer);
    focusRefreshTimer = setTimeout(() => {
      focusRefreshTimer = 0;
      if (!deferredRefresh || !active) return;
      const focused = cardEl.contains(document.activeElement)
        ? document.activeElement.closest("input, select, textarea")
        : null;
      if (!focused) {
        deferredRefresh = false;
        renderCard();
      }
    }, 150);
  });

  const nextUid = () => `st_${stopSeq++}`;

  function formatPointLabel(coord) {
    return `Точка (${Number(coord[0]).toFixed(1)}°, ${Number(coord[1]).toFixed(1)}°)`;
  }

  function makeStopFromPlace(p, linkMode = defaultLinkMode) {
    return {
      uid: nextUid(),
      placeId: p.id,
      label: p.ru || p.name || "Поселение",
      coord: [Number(p.lng), Number(p.lat)],
      linkMode
    };
  }

  function makeStopFromCoord(lng, lat, places = null, linkMode = defaultLinkMode) {
    const list = places || getAllVisiblePlaces(ctx.mapId());
    const clickPx = map.project([lng, lat]);
    let snappedPlace = null;
    let bestPx = 18;
    for (const p of list) {
      const px = map.project([p.lng, p.lat]);
      const d = Math.hypot(px.x - clickPx.x, px.y - clickPx.y);
      if (d <= bestPx) {
        bestPx = d;
        snappedPlace = p;
      }
    }
    if (snappedPlace) return makeStopFromPlace(snappedPlace, linkMode);
    const coord = [Number(Number(lng).toFixed(4)), Number(Number(lat).toFixed(4))];
    return { uid: nextUid(), placeId: "", label: formatPointLabel(coord), coord, linkMode };
  }

  function rebuildPointsFromStops({ sync = true } = {}) {
    const mapId = ctx.mapId();
    if (!stops.length) {
      points = [];
      roadNames = [];
      fromPlaceId = "";
      toPlaceId = "";
      if (sync) syncGeometry();
      return;
    }
    fromPlaceId = stops[0].placeId || "";
    toPlaceId = stops[stops.length - 1].placeId || "";
    if (stops.length === 1) {
      points = [[...stops[0].coord]];
      roadNames = [];
      if (sync) syncGeometry();
      return;
    }
    const nextPoints = [[...stops[0].coord]];
    const roadSet = new Set();
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1];
      const b = stops[i];
      if (b.linkMode === "straight" || haversineKm(a.coord, b.coord) < 1) {
        const last = nextPoints[nextPoints.length - 1];
        if (!last || last[0] !== b.coord[0] || last[1] !== b.coord[1]) nextPoints.push([...b.coord]);
        if (stops.every((s, idx) => idx === 0 || s.linkMode === "straight")) roadSet.add("Прямой переход");
      } else {
        const res = findRouteBetweenPoints(a.coord, b.coord, {
          fromId: a.placeId,
          toId: b.placeId,
          paceKey,
          mapId
        });
        const seg = res?.coords?.length ? res.coords : [a.coord, b.coord];
        for (const pt of seg) {
          const last = nextPoints[nextPoints.length - 1];
          if (!last || last[0] !== pt[0] || last[1] !== pt[1]) nextPoints.push([...pt]);
        }
        for (const rn of (res?.roadNames ?? [])) roadSet.add(rn);
      }
    }
    points = nextPoints;
    roadNames = [...roadSet];
    if (sync) syncGeometry();
  }

  /** Списать дорожные пайки за переход: сначала через хелпер vedmak, при его отсутствии — мягкий фолбэк. */
  async function consumePartyTravelRations(days) {
    const rationDays = Math.max(1, Math.ceil(Number(days) || 1));
    const helper = game.vedmak?.continent?.consumeTravelRations
      ?? game.vedmak?.camp?.consumeTravelRations
      ?? game.vedmak?.consumeTravelRations;
    if (typeof helper === "function") {
      try {
        const res = await helper(days);
        return res !== false && res !== null;
      } catch (err) {
        console.warn("vedmak-map | consumeTravelRations:", err);
        ui.notifications?.warn?.("Не удалось списать пайки через систему «Ведьмак».");
        return false;
      }
    }
    if (!isGM()) return false;
    const party = (game.actors ?? []).filter(a =>
      a.type === "character" && a.hasPlayerOwner && (a.system?.hp?.value ?? 1) > 0 && !a.statuses?.has?.("dead")
    );
    if (!party.length) {
      ui.notifications?.info?.("В мире нет живых персонажей партии для списания пайков.");
      return false;
    }
    const rationRe = /сухой\s+па[её]к|па[её]к|провиз|рацион/i;
    const spent = [];
    const short = [];
    for (const actor of party) {
      let need = rationDays;
      const items = (actor.itemTypes?.gear ?? []).filter(i =>
        (Number(i.system?.quantity) || 0) > 0 && rationRe.test(String(i.name ?? ""))
      );
      let taken = 0;
      for (const item of items) {
        if (need <= 0) break;
        const have = Number(item.system?.quantity) || 0;
        const use = Math.min(have, need);
        need -= use;
        taken += use;
        if (have - use <= 0) await item.delete();
        else await item.update({ "system.quantity": have - use });
      }
      if (taken > 0) spent.push(`${actor.name} (−${taken})`);
      if (need > 0) short.push(`${actor.name} (не хватило ${need})`);
    }
    if (!spent.length && !short.length) {
      ui.notifications?.info?.("У персонажей партии не найдено сухих пайков в снаряжении.");
      return false;
    }
    const parts = [];
    if (spent.length) parts.push(`Списаны пайки (${rationDays} дн.): ${spent.join(", ")}`);
    if (short.length) parts.push(`Без запаса: ${short.join(", ")}`);
    ui.notifications?.info?.(parts.join(" · "));
    return spent.length > 0;
  }

  function buildPlannedRoutePayload(mapId) {
    if (points.length < 2) return null;
    const places = getAllVisiblePlaces(mapId);
    const pace = TRAVEL_PACES.find(p => p.key === paceKey) ?? TRAVEL_PACES.find(p => p.key === "ride") ?? TRAVEL_PACES[0];
    const km = pathLengthKm(points);
    const mod = travelSeasonMultiplier();
    const isNaval = pace.key === "ship" || pace.key === "river";
    const elev = analyzeRouteElevation(points, 96);
    const reliefMult = (!isNaval && elev?.paceMult) ? elev.paceMult : 1.0;
    const effSpeed = pace.kmDay * (pace.key === "ship" ? Math.max(0.75, mod.mult) : mod.mult) * reliefMult;
    const days = km > 0 ? km / Math.max(4, effSpeed) : 0;
    const daysLabel = days < 0.1 ? "0 дн." : days < 1 ? `${Math.max(1, Math.round(days * 24))} ч.` : `${days.toFixed(1)} дн.`;
    const pStart = places.find(p => p.id === fromPlaceId) ?? places.find(p => haversineKm(points[0], [p.lng, p.lat]) <= 24);
    const pEnd = places.find(p => p.id === toPlaceId) ?? places.find(p => haversineKm(points[points.length - 1], [p.lng, p.lat]) <= 24);
    const autoTitle = (pStart && pEnd)
      ? `${pStart.ru} → ${pEnd.ru}`
      : (pEnd ? `Путь к ${pEnd.ru}` : (pStart ? `Из ${pStart.ru}` : "План пути"));
    return {
      title: planTitle.trim() || autoTitle,
      coords: points,
      paceKey,
      paceLabel: pace.label,
      distanceKm: Math.round(km),
      days,
      daysLabel,
      roadNames,
      waypoints: computeDayWaypoints(points, Math.max(4, effSpeed)),
      color: planColor,
      fromPlaceId,
      toPlaceId,
      stops: stops.map(s => ({
        placeId: s.placeId || "",
        label: s.label || "",
        coord: [...s.coord],
        linkMode: s.linkMode || "road"
      }))
    };
  }

  function scheduleLivePlanSync() {
    if (!active || !liveSharePlan || !isGM()) return;
    clearTimeout(liveShareTimer);
    liveShareTimer = setTimeout(() => {
      liveShareTimer = 0;
      if (!active || !liveSharePlan || !isGM()) return;
      const mapId = ctx.mapId();
      const payload = buildPlannedRoutePayload(mapId);
      if (payload) setPlannedRoute(payload, mapId).catch(() => {});
      else clearPlannedRoute(mapId).catch(() => {});
    }, 180);
  }

  function syncGeometry() {
    const src = map.getSource("vm-src-ruler");
    if (!src) return;
    const features = [];
    if (points.length >= 2) {
      features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: points } });
    }
    const handleStops = stops.length
      ? stops
      : (points.length === 1
        ? [{ coord: points[0], label: "Старт" }]
        : (points.length >= 2 ? [{ coord: points[0], label: "Старт" }, { coord: points[points.length - 1], label: "Финиш" }] : []));
    for (let i = 0; i < handleStops.length; i++) {
      const s = handleStops[i];
      const role = i === 0 ? "start" : (i === handleStops.length - 1 ? "end" : "via");
      features.push({
        type: "Feature",
        properties: { stopIndex: i, num: String(i + 1), role, label: s.label || "" },
        geometry: { type: "Point", coordinates: s.coord }
      });
    }
    src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
    const rVis = features.length ? "visible" : "none";
    for (const lid of ["vm-ruler-glow", "vm-ruler-line", "vm-ruler-pts", "vm-ruler-pt-labels"]) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", rVis);
    }
    scheduleLivePlanSync();
  }

  function renderCard({ refocusAdd = false } = {}) {
    if (!active) {
      cardEl.classList.remove("show");
      return;
    }
    const prevBodyScroll = cardEl.querySelector(".vm-ruler-body")?.scrollTop ?? 0;
    deferredRefresh = false;
    cardEl.classList.add("show");
    const mapId = ctx.mapId();
    const places = getAllVisiblePlaces(mapId).sort((a, b) => a.ru.localeCompare(b.ru, "ru"));
    const pace = TRAVEL_PACES.find(p => p.key === paceKey) ?? TRAVEL_PACES.find(p => p.key === "ride") ?? TRAVEL_PACES[0];
    const km = pathLengthKm(points);
    const mod = travelSeasonMultiplier();
    const isNaval = pace.key === "ship" || pace.key === "river";
    const elev = points.length >= 2 ? analyzeRouteElevation(points, 96) : null;
    const reliefMult = (!isNaval && elev?.paceMult) ? elev.paceMult : 1.0;
    const effSpeed = pace.kmDay * (pace.key === "ship" ? Math.max(0.75, mod.mult) : mod.mult) * reliefMult;
    const days = km > 0 ? km / Math.max(4, effSpeed) : 0;
    lastDays = days;
    const daysLabel = days < 0.1 ? "0 дн." : days < 1 ? `${Math.max(1, Math.round(days * 24))} ч.` : `${days.toFixed(1)} дн.`;
    const warns = analyzeRouteWarnings(points, mapId);
    const unitLabel = ctx.scaleUnit?.() === "m" ? `${Math.round(km * 1000)} м` : `${Math.round(km)} км`;
    const partyPos = getPartyMapPosition(mapId);
    const allTokens = peekMapSlice("tokens", mapId).filter(isVisibleToUser);
    const unitTokens = allTokens.filter(t => t.kind === "unit" || (t.isGroup && (t.members ?? []).some(m => m.kind === "unit")));
    let activeTargetTok = marchTarget ? (allTokens.find(t => t.id === marchTarget.tokenId) ?? null) : null;
    if (marchTarget && !activeTargetTok) marchTarget = null;

    const stopsHtml = stops.length
      ? stops.map((s, idx) => {
        const roleCls = idx === 0 ? "is-start" : (idx === stops.length - 1 ? "is-end" : "is-via");
        const isRoad = s.linkMode !== "straight";
        const legChip = idx > 0
          ? `<div class="vm-ruler-leg"><button type="button" class="vm-leg-btn${isRoad ? " is-road" : ""}" data-r-toggle-leg="${idx}" title="Переключить способ прокладки этого участка (По трактам / Напрямик)"><i class="fa-solid ${isRoad ? "fa-road" : "fa-ruler"}"></i> ${isRoad ? "По трактам" : "Напрямик"}</button></div>`
          : "";
        return `${legChip}
          <div class="vm-ruler-stop" data-stop-idx="${idx}">
            <span class="vm-stop-num ${roleCls}" title="${idx === 0 ? "Старт" : (idx === stops.length - 1 ? "Финиш" : `Остановка ${idx + 1}`)}">${idx + 1}</span>
            <select class="vm-stop-sel" data-r-stop-sel="${idx}">
              <option value="${escHtml(s.placeId || "")}" selected>${escHtml(s.label)}</option>
            </select>
            <button type="button" class="vm-btn vm-btn-xs icon-only" data-r-stop-up="${idx}" ${idx === 0 ? "disabled" : ""} title="Поднять выше"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="vm-btn vm-btn-xs icon-only" data-r-stop-down="${idx}" ${idx === stops.length - 1 ? "disabled" : ""} title="Опустить ниже"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="vm-btn vm-btn-xs icon-only danger" data-r-stop-del="${idx}" title="Удалить точку (ПКМ по точке на карте)"><i class="fa-solid fa-xmark"></i></button>
          </div>`;
      }).join("")
      : `<div class="vm-ruler-empty">Кликайте по городам на карте или добавьте остановки ниже. Узлы можно перетаскивать.</div>`;

    cardEl.innerHTML = `
      <div class="vm-card-head">
        <h3><i class="fa-solid ${activeTargetTok ? "fa-shield-halved" : "fa-compass-drafting"}"></i> ${activeTargetTok ? "Марш отряда" : "Линейка и маршрут"}</h3>
        <button type="button" class="vm-btn icon-only" data-r-close title="Закрыть"><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ruler-body">
      ${activeTargetTok ? `
        <div class="vm-ruler-target">
          <span><i class="fa-solid fa-shield-halved"></i> Войско: <b>${escHtml(activeTargetTok.name)}</b></span>
          <button type="button" class="vm-btn vm-btn-xs" data-r-target-party title="Переключить линейку обратно на отряд игроков">К партии</button>
        </div>
      ` : ""}
      <div class="vm-ruler-mode-row">
        <div class="vm-seg">
          <button type="button" class="${defaultLinkMode === "road" ? "active" : ""}" data-r-mode="road" title="Строить путь по сети трактов и морских линий"><i class="fa-solid fa-road"></i> По трактам</button>
          <button type="button" class="${defaultLinkMode === "straight" ? "active" : ""}" data-r-mode="straight" title="Прокладывать путь прямыми отрезками"><i class="fa-solid fa-ruler"></i> Напрямик</button>
        </div>
        <div style="display:flex;gap:4px">
          ${stops.length >= 2 ? `<button type="button" class="vm-btn vm-btn-xs" data-r-reverse title="Развернуть маршрут в обратном направлении"><i class="fa-solid fa-arrow-right-arrow-left"></i></button>` : ""}
          ${stops.length >= 2 && defaultLinkMode === "road" ? `<button type="button" class="vm-btn vm-btn-xs" data-r-route title="Пересчитать маршрут по трактам"><i class="fa-solid fa-route"></i></button>` : ""}
        </div>
      </div>
      <div class="vm-ruler-stops">${stopsHtml}</div>
      <div class="vm-ruler-add-stop">
        <div class="vm-place-ac">
          <input type="search" value="${escHtml(addQuery)}" data-r-add-input placeholder="+ Добавить город по пути…" autocomplete="off" role="combobox" aria-autocomplete="list" aria-expanded="false">
          <div class="vm-place-ac-pop" data-r-add-list role="listbox" hidden></div>
        </div>
        <button type="button" class="vm-btn gold vm-btn-xs" data-r-add-btn title="Добавить город в маршрут"><i class="fa-solid fa-plus"></i> Добавить</button>
      </div>
      <div class="vm-field">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
          <label style="margin:0">Темп перехода</label>
          <div style="display:flex;gap:4px;flex-wrap:wrap">
            ${partyPos ? `<button type="button" class="vm-btn vm-btn-xs" data-r-party-start title="Начать маршрут от текущей фишки отряда (${escHtml(partyPos.name)})"><i class="fa-solid fa-flag"></i> От отряда</button>` : ""}
            ${isGM() && unitTokens.length === 1 ? `<button type="button" class="vm-btn vm-btn-xs" data-r-unit-start="${escHtml(unitTokens[0].id)}" title="Начать воинский марш отряда «${escHtml(unitTokens[0].name)}» (24 км/дн)"><i class="fa-solid fa-shield-halved"></i> От войска</button>` : ""}
            ${isGM() && unitTokens.length > 1 ? `<select class="vm-ruler-unit-sel" data-r-unit-pick title="Выбрать воинский отряд для марша по линейке"><option value="">От войска…</option>${unitTokens.map(u => `<option value="${escHtml(u.id)}" ${activeTargetTok?.id === u.id ? "selected" : ""}>${escHtml(u.name)}</option>`).join("")}</select>` : ""}
            ${!activeTargetTok && game.vedmak?.continent?.detectPartyTravelPace ? `<button type="button" class="vm-btn vm-btn-xs" data-r-autopace title="Подобрать темп по скакунам и повозкам героев партии"><i class="fa-solid fa-horse"></i> Автотемп</button>` : ""}
          </div>
        </div>
        <select data-r-pace>
          ${TRAVEL_PACES.map(p => `<option value="${p.key}" ${p.key === paceKey ? "selected" : ""}>${escHtml(p.label)} (${p.kmDay} км/д)</option>`).join("")}
        </select>
      </div>
      <div class="vm-ruler-stats">
        <div class="vm-stat-box"><small>Расстояние</small><b>${unitLabel}</b></div>
        <div class="vm-stat-box"><small>В пути (${escHtml(mod.seasonLabel)}, ×${(mod.mult * reliefMult).toFixed(2)})</small><b>${daysLabel}</b></div>
      </div>
      ${elev ? renderElevationProfileSvg(elev, { isNaval }) : ""}
      ${roadNames.length ? `<div style="font-size:11px;color:var(--vm-dim)">Тракты: ${escHtml(roadNames.join(" → "))}</div>` : ""}
      ${warns.length ? `<div class="vm-warnings">${warns.map(w => `<div class="vm-warn-pill"><i class="fa-solid fa-triangle-exclamation"></i><span>${escHtml(w)}</span></div>`).join("")}</div>` : ""}
      <div class="vm-link-row">
        <button type="button" class="vm-btn" data-r-undo title="Убрать последнюю остановку"><i class="fa-solid fa-rotate-left"></i> Назад</button>
        <button type="button" class="vm-btn" data-r-clear><i class="fa-solid fa-eraser"></i> Сброс</button>
        ${points.length >= 2 || partyPos ? `<button type="button" class="vm-btn gold" data-r-encounter title="Сгенерировать дорожное событие по биому, сезону и погоде маршрута"><i class="fa-solid fa-dice-d20"></i> Встреча</button>` : ""}
      </div>
      ${isGM() ? `
        <div class="vm-plan-box">
          <div class="vm-plan-box-head">
            <span class="vm-plan-box-title"><i class="fa-solid fa-eye"></i> План пути для всех</span>
            <div class="vm-plan-swatches">
              ${PLAN_COLORS.map(c => `<button type="button" class="vm-plan-swatch${c.hex === planColor ? " active" : ""}" data-r-plan-col="${c.hex}" title="${escHtml(c.name)}" style="background:${c.hex}"></button>`).join("")}
            </div>
          </div>
          <input type="text" data-r-plan-title value="${escHtml(planTitle)}" placeholder="Название маршрута (авто: Город А → Город Б)">
          <label class="vm-check"><input type="checkbox" data-r-liveshare ${liveSharePlan ? "checked" : ""}> Показывать игрокам в реальном времени</label>
          <div class="vm-link-row">
            ${points.length >= 2 ? `<button type="button" class="vm-btn gold" style="flex:1 1 auto" data-r-publish title="Опубликовать этот маршрут на карте у всех игроков (с дневными привалами и сроком пути)"><i class="fa-solid fa-share-nodes"></i> Показать всем</button>` : ""}
            ${getPlannedRoute(mapId) ? `
              <button type="button" class="vm-btn" data-r-loadplan title="Загрузить текущий общий план в линейку"><i class="fa-solid fa-download"></i> В линейку</button>
              <button type="button" class="vm-btn danger" data-r-clearplan title="Скрыть планируемый путь у всех игроков"><i class="fa-solid fa-eye-slash"></i> Скрыть</button>
            ` : ""}
          </div>
        </div>
      ` : (points.length >= 2 ? `
        <div class="vm-plan-box vm-propose-box">
          <div class="vm-plan-box-head">
            <span class="vm-plan-box-title"><i class="fa-solid fa-paper-plane"></i> Предложить маршрут</span>
          </div>
          <button type="button" class="vm-btn gold" style="width:100%" data-r-propose title="Отправить этот маршрут ведущему на утверждение — он появится пунктиром на карте">
            <i class="fa-solid fa-paper-plane"></i> Предложить маршрут ведущему
          </button>
        </div>
      ` : "")}
      ${(() => {
        const proposals = getProposedRoutes(mapId);
        if (!proposals.length) return "";
        const gm = isGM();
        return `
          <div class="vm-plan-box vm-proposals-list">
            <div class="vm-plan-box-head">
              <span class="vm-plan-box-title"><i class="fa-solid fa-route"></i> Предложенные маршруты (${proposals.length})</span>
            </div>
            ${proposals.map(p => {
              const title = (p.from && p.to) ? `${p.from} → ${p.to}` : (p.to || p.from || "Маршрут");
              const canRemove = gm || (p.authorId && p.authorId === game.user?.id);
              return `
                <div class="vm-prop-item">
                  <div class="vm-prop-meta">
                    <b>${escHtml(title)}</b>
                    <small>${escHtml(p.authorName || "Игрок")} · ${p.km} км${p.daysLabel ? ` · ~${escHtml(p.daysLabel)}` : ""}</small>
                  </div>
                  <div class="vm-prop-acts">
                    ${gm ? `
                      <button type="button" class="vm-btn vm-btn-xs gold" data-r-approve-prop="${escHtml(p.id)}" title="Утвердить как общий «План пути» и убрать предложение"><i class="fa-solid fa-check"></i> Утвердить как план пути</button>
                      <button type="button" class="vm-btn vm-btn-xs icon-only" data-r-load-prop="${escHtml(p.id)}" title="Загрузить маршрут в линейку"><i class="fa-solid fa-compass-drafting"></i></button>
                      <button type="button" class="vm-btn vm-btn-xs danger" data-r-reject-prop="${escHtml(p.id)}" title="Отклонить предложение"><i class="fa-solid fa-xmark"></i> Отклонить</button>
                    ` : `
                      <button type="button" class="vm-btn vm-btn-xs" data-r-frame-prop="${escHtml(p.id)}" title="Показать на карте"><i class="fa-solid fa-expand"></i></button>
                      ${canRemove ? `<button type="button" class="vm-btn vm-btn-xs danger" data-r-reject-prop="${escHtml(p.id)}" title="Отозвать своё предложение"><i class="fa-solid fa-xmark"></i> Отозвать</button>` : ""}
                    `}
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      })()}
      ${isGM() && points.length >= 2 && days >= 0.05 ? `
        <label class="vm-check" style="font-size:11.5px"><input type="checkbox" data-r-stopthreat ${stopOnThreat ? "checked" : ""}> Тормозить у очагов угроз и линии фронта</label>
        <label class="vm-check" style="font-size:11.5px"><input type="checkbox" data-r-logch ${logChronicle ? "checked" : ""}> Записать переход в летопись</label>
        <div class="vm-link-row">
          <button type="button" class="vm-btn gold active" style="flex:1 1 auto" data-r-march ${marching ? "disabled" : ""} title="${activeTargetTok ? `Плавно провести воинский отряд «${escHtml(activeTargetTok.name)}» по маршруту и обновить его позицию` : "Плавно провести фишки отряда по маршруту, сохранить след пути, перевести календарь и открыть туман войны"}"><i class="fa-solid ${activeTargetTok ? "fa-shield-halved" : "fa-person-hiking"}"></i> ${marching ? "В пути…" : `${activeTargetTok ? `Марш «${escHtml(activeTargetTok.name)}»` : "Поход отряда"} (+${days >= 1 ? `${Math.ceil(days)} дн.` : `${Math.max(1, Math.round(days * 24))} ч.`})`}</button>
          ${!activeTargetTok && game.vedmak?.travel?.open ? `<button type="button" class="vm-btn" data-r-journal title="Открыть Походный журнал «Ведьмака»: переход день за днём с пайками, розыском, встречами и засадами"><i class="fa-solid fa-route"></i> Журнал</button>` : ""}
          <button type="button" class="vm-btn" data-r-advance title="Только перевести время календаря без перемещения фишек"><i class="fa-solid fa-hourglass-half"></i> Время</button>
        </div>
      ` : ""}
      ${isGM() && lastJourney ? (() => {
        const hasCamp = !lastJourney.isUnit && Boolean(game.vedmak?.camp?.open || game.vedmak?.partyCamp);
        const hasRationHelper = !lastJourney.isUnit && Boolean(
          game.vedmak?.continent?.consumeTravelRations
          || game.vedmak?.camp?.consumeTravelRations
          || game.vedmak?.consumeTravelRations
          || game.actors?.some?.(a => a.type === "character" && a.hasPlayerOwner)
        );
        return `
          <div class="vm-journey-followup">
            <div class="vm-journey-followup-head">
              <span><i class="fa-solid ${lastJourney.threatStop ? "fa-triangle-exclamation" : (lastJourney.isUnit ? "fa-shield-halved" : "fa-flag-checkered")}"></i> ${escHtml(lastJourney.threatStop ? "Остановка" : (lastJourney.isUnit ? `Марш (${lastJourney.unitName})` : "Прибытие"))}: <b>${escHtml(lastJourney.destTitle)}</b> <small>(${lastJourney.marchedKm} км · ${escHtml(lastJourney.marchedDaysLabel)})</small></span>
              <button type="button" class="vm-btn vm-btn-xs icon-only" data-r-followup-close title="Скрыть итог перехода"><i class="fa-solid fa-xmark"></i></button>
            </div>
            ${(hasCamp || hasRationHelper) ? `
              <div class="vm-link-row">
                ${hasCamp ? `<button type="button" class="vm-btn gold" style="flex:1 1 auto" data-r-camp title="Открыть окно «Привал отряда» системы «Ведьмак»"><i class="fa-solid fa-campground"></i> Привал отряда</button>` : ""}
                ${hasRationHelper ? `<button type="button" class="vm-btn${lastJourney.rationsDone ? "" : " gold"}" style="flex:1 1 auto" data-r-rations ${lastJourney.rationsDone ? "disabled" : ""} title="Списать дорожные пайки партии за переход (${lastJourney.rationDays} дн.)"><i class="fa-solid ${lastJourney.rationsDone ? "fa-check" : "fa-bread-slice"}"></i> ${lastJourney.rationsDone ? "Пайки списаны" : `Списать пайки (${lastJourney.rationDays} дн.)`}</button>` : ""}
              </div>
            ` : ""}
          </div>
        `;
      })() : ""}
      ${isGM() && getTravelTrail(mapId).length ? `
        <div class="vm-ruler-trail-row">
          <span>Нить странствий: ${getTravelTrail(mapId).length} перех.</span>
          <button type="button" class="vm-btn vm-btn-xs" data-r-clear-trail title="Очистить сохранённый след пройденных маршрутов"><i class="fa-solid fa-broom"></i> Очистить след</button>
        </div>
      ` : ""}
      </div>
    `;

    cardEl.querySelector("[data-r-close]").onclick = () => api.setActive(false);

    for (const btn of cardEl.querySelectorAll("[data-r-mode]")) {
      btn.onclick = () => {
        defaultLinkMode = btn.dataset.rMode === "straight" ? "straight" : "road";
        for (let i = 1; i < stops.length; i++) stops[i].linkMode = defaultLinkMode;
        if (stops.length) rebuildPointsFromStops();
        renderCard();
      };
    }

    cardEl.querySelector("[data-r-reverse]")?.addEventListener("click", () => {
      if (stops.length < 2) return;
      const legModes = stops.map(s => s.linkMode);
      stops.reverse();
      for (let i = 1; i < stops.length; i++) stops[i].linkMode = legModes[stops.length - i] ?? defaultLinkMode;
      stops[0].linkMode = defaultLinkMode;
      rebuildPointsFromStops();
      renderCard();
    });

    for (const btn of cardEl.querySelectorAll("[data-r-toggle-leg]")) {
      btn.onclick = () => {
        const i = Number(btn.dataset.rToggleLeg);
        if (!stops[i]) return;
        stops[i].linkMode = stops[i].linkMode === "straight" ? "road" : "straight";
        rebuildPointsFromStops();
        renderCard();
      };
    }

    let cachedPlaceOptsHtml = "";
    const ensureStopOptions = sel => {
      if (sel.dataset.pop === "1") return;
      sel.dataset.pop = "1";
      const i = Number(sel.dataset.rStopSel);
      const curStop = stops[i];
      if (!cachedPlaceOptsHtml) {
        cachedPlaceOptsHtml = places.map(p => `<option value="${escHtml(p.id)}">${escHtml(p.ru)}</option>`).join("");
      }
      const customOpt = curStop && !curStop.placeId ? `<option value="">${escHtml(curStop.label)}</option>` : "";
      sel.innerHTML = customOpt + cachedPlaceOptsHtml;
      sel.value = curStop?.placeId || "";
    };
    for (const sel of cardEl.querySelectorAll("[data-r-stop-sel]")) {
      sel.addEventListener("pointerdown", () => ensureStopOptions(sel), { once: true });
      sel.addEventListener("focus", () => ensureStopOptions(sel), { once: true });
      sel.onchange = () => {
        const i = Number(sel.dataset.rStopSel);
        const pid = sel.value;
        if (!stops[i] || !pid) return;
        const p = places.find(x => x.id === pid);
        if (!p) return;
        const prevMode = stops[i].linkMode;
        stops[i] = makeStopFromPlace(p, prevMode);
        rebuildPointsFromStops();
        renderCard();
      };
    }

    for (const btn of cardEl.querySelectorAll("[data-r-stop-up]")) {
      btn.onclick = () => {
        const i = Number(btn.dataset.rStopUp);
        if (i <= 0 || i >= stops.length) return;
        [stops[i - 1], stops[i]] = [stops[i], stops[i - 1]];
        rebuildPointsFromStops();
        renderCard();
      };
    }

    for (const btn of cardEl.querySelectorAll("[data-r-stop-down]")) {
      btn.onclick = () => {
        const i = Number(btn.dataset.rStopDown);
        if (i < 0 || i >= stops.length - 1) return;
        [stops[i], stops[i + 1]] = [stops[i + 1], stops[i]];
        rebuildPointsFromStops();
        renderCard();
      };
    }

    for (const btn of cardEl.querySelectorAll("[data-r-stop-del]")) {
      btn.onclick = () => {
        const i = Number(btn.dataset.rStopDel);
        if (i < 0 || i >= stops.length) return;
        stops.splice(i, 1);
        rebuildPointsFromStops();
        renderCard();
      };
    }

    const nextBody = cardEl.querySelector(".vm-ruler-body");
    if (nextBody && prevBodyScroll > 0) nextBody.scrollTop = prevBodyScroll;

    const addInput = cardEl.querySelector("[data-r-add-input]");
    const addList = cardEl.querySelector("[data-r-add-list]");
    let acMatches = [];

    const rankPlaces = rawQ => {
      const q = String(rawQ ?? "").trim().toLowerCase();
      if (!q) return places.slice(0, 36);
      const exact = [];
      const starts = [];
      const wordStarts = [];
      const contains = [];
      const wordRe = new RegExp(`(?:^|[\\s\\-(«"])${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
      for (const p of places) {
        const name = p.ru.trim().toLowerCase();
        if (name === q) exact.push(p);
        else if (name.startsWith(q)) starts.push(p);
        else if (wordRe.test(name)) wordStarts.push(p);
        else if (name.includes(q)) contains.push(p);
      }
      return [...exact, ...starts, ...wordStarts, ...contains].slice(0, 36);
    };

    const closeAc = () => {
      if (!addList) return;
      addList.hidden = true;
      addList.innerHTML = "";
      acActiveIdx = -1;
      addInput?.setAttribute("aria-expanded", "false");
    };

    const positionAc = () => {
      if (!addInput || !addList || addList.hidden) return;
      const r = addInput.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = Math.max(Math.round(r.width), 220);
      const left = Math.max(8, Math.min(r.left, vw - w - 8));
      const spaceBelow = vh - r.bottom - 10;
      const spaceAbove = r.top - 10;
      const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
      const maxH = Math.max(110, Math.min(240, (openUp ? spaceAbove : spaceBelow) - 4));
      addList.style.left = `${Math.round(left)}px`;
      addList.style.width = `${w}px`;
      addList.style.maxHeight = `${Math.floor(maxH)}px`;
      if (openUp) {
        addList.style.top = "auto";
        addList.style.bottom = `${Math.round(vh - r.top + 3)}px`;
      } else {
        addList.style.bottom = "auto";
        addList.style.top = `${Math.round(r.bottom + 3)}px`;
      }
    };

    const addPlaceStop = (place, { keepFocus = true } = {}) => {
      if (!place) return false;
      addQuery = "";
      acActiveIdx = -1;
      closeAc();
      stops.push(makeStopFromPlace(place, defaultLinkMode));
      rebuildPointsFromStops();
      renderCard({ refocusAdd: keepFocus });
      return true;
    };

    const highlightAc = nextIdx => {
      if (!addList || addList.hidden) return;
      const rows = addList.querySelectorAll(".vm-place-ac-opt");
      if (!rows.length) { acActiveIdx = -1; return; }
      acActiveIdx = ((nextIdx % rows.length) + rows.length) % rows.length;
      rows.forEach((el, i) => el.classList.toggle("is-active", i === acActiveIdx));
      rows[acActiveIdx]?.scrollIntoView({ block: "nearest" });
    };

    const renderAc = () => {
      if (!addInput || !addList) return;
      acMatches = rankPlaces(addInput.value);
      if (!acMatches.length) {
        addList.innerHTML = `<div class="vm-place-ac-empty">Город не найден</div>`;
        addList.hidden = false;
        acActiveIdx = -1;
        addInput.setAttribute("aria-expanded", "true");
        positionAc();
        return;
      }
      acActiveIdx = addQuery.trim() ? 0 : -1;
      addList.innerHTML = acMatches.map((p, i) => `
        <button type="button" class="vm-place-ac-opt${i === acActiveIdx ? " is-active" : ""}" data-place-id="${escHtml(p.id)}" role="option">
          <i class="fa-solid ${p.partyPin ? "fa-flag" : (p.personal ? "fa-bookmark" : "fa-location-dot")}" aria-hidden="true"></i>
          <span>${escHtml(p.ru)}</span>
        </button>
      `).join("");
      addList.hidden = false;
      addInput.setAttribute("aria-expanded", "true");
      positionAc();
    };

    const tryAddPlaceByName = () => {
      const q = String(addInput?.value ?? addQuery ?? "").trim();
      if (!q) return;
      const matches = rankPlaces(q);
      const picked = (acActiveIdx >= 0 && acMatches[acActiveIdx]) || matches[0];
      if (!picked) {
        ui.notifications?.info?.("Город не найден на карте.");
        return;
      }
      addPlaceStop(picked, { keepFocus: true });
    };

    addList?.addEventListener("mousedown", e => {
      const opt = e.target?.closest?.("[data-place-id]");
      if (!opt) return;
      e.preventDefault();
      e.stopPropagation();
      const place = places.find(p => p.id === opt.dataset.placeId);
      if (place) addPlaceStop(place, { keepFocus: true });
    });
    cardEl.querySelector("[data-r-add-btn]")?.addEventListener("click", tryAddPlaceByName);
    addInput?.addEventListener("focus", () => { renderAc(); });
    addInput?.addEventListener("input", () => {
      addQuery = addInput.value;
      renderAc();
    });
    addInput?.addEventListener("blur", () => {
      setTimeout(() => { if (document.activeElement !== addInput) closeAc(); }, 100);
    });
    addInput?.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (addList?.hidden) renderAc();
        else highlightAc(acActiveIdx + 1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        if (addList?.hidden) renderAc();
        else highlightAc(acActiveIdx <= 0 ? acMatches.length - 1 : acActiveIdx - 1);
      } else if (e.key === "Escape") {
        if (addList && !addList.hidden) { e.preventDefault(); e.stopPropagation(); closeAc(); }
      } else if (e.key === "Enter") {
        e.preventDefault();
        tryAddPlaceByName();
      }
    });
    if (refocusAdd && addInput) {
      addInput.focus({ preventScroll: true });
    }

    cardEl.querySelector("[data-r-pace]").onchange = e => {
      paceKey = e.target.value;
      if (stops.length >= 2) rebuildPointsFromStops();
      renderCard();
    };
    cardEl.querySelector("[data-r-route]")?.addEventListener("click", () => api.runAutoRoute());
    cardEl.querySelector("[data-r-undo]").onclick = () => api.undo();
    cardEl.querySelector("[data-r-clear]").onclick = () => api.clear();
    cardEl.querySelector("[data-r-logch]")?.addEventListener("change", e => { logChronicle = !!e.target.checked; });
    cardEl.querySelector("[data-r-stopthreat]")?.addEventListener("change", e => { stopOnThreat = !!e.target.checked; });
    cardEl.querySelector("[data-r-plan-title]")?.addEventListener("input", e => {
      planTitle = e.target.value;
      if (liveSharePlan) scheduleLivePlanSync();
    });
    for (const sw of cardEl.querySelectorAll("[data-r-plan-col]")) {
      sw.onclick = () => {
        planColor = sw.dataset.rPlanCol;
        if (liveSharePlan) scheduleLivePlanSync();
        renderCard();
      };
    }
    cardEl.querySelector("[data-r-liveshare]")?.addEventListener("change", async e => {
      liveSharePlan = !!e.target.checked;
      if (liveSharePlan && points.length >= 2) {
        const payload = buildPlannedRoutePayload(mapId);
        if (payload) await setPlannedRoute(payload, mapId);
        ctx.showToast?.("План пути транслируется всем игрокам", "fa-share-nodes");
      }
      renderCard();
    });
    cardEl.querySelector("[data-r-publish]")?.addEventListener("click", async () => {
      const payload = buildPlannedRoutePayload(mapId);
      if (!payload) return;
      await setPlannedRoute(payload, mapId);
      ctx.showToast?.(`План «${payload.title}» показан всем игрокам`, "fa-share-nodes");
      renderCard();
    });
    cardEl.querySelector("[data-r-loadplan]")?.addEventListener("click", () => api.loadPlannedRoute());
    cardEl.querySelector("[data-r-clearplan]")?.addEventListener("click", async () => {
      liveSharePlan = false;
      await clearPlannedRoute(mapId);
      ctx.showToast?.("Общий план пути убран", "fa-eye-slash");
      renderCard();
    });
    cardEl.querySelector("[data-r-propose]")?.addEventListener("click", async () => {
      if (points.length < 2) return;
      const pStart = places.find(p => p.id === fromPlaceId) ?? places.find(p => haversineKm(points[0], [p.lng, p.lat]) <= 24);
      const pEnd = places.find(p => p.id === toPlaceId) ?? places.find(p => haversineKm(points[points.length - 1], [p.lng, p.lat]) <= 24);
      const saved = await proposeRoute({
        from: pStart?.ru || "Отправная точка",
        to: pEnd?.ru || `${points[points.length - 1][0].toFixed(2)}°, ${points[points.length - 1][1].toFixed(2)}°`,
        km: Math.round(km),
        days,
        daysLabel,
        paceKey,
        paceLabel: pace.label,
        roadNames,
        fromPlaceId,
        toPlaceId,
        coords: points
      }, mapId);
      if (saved) {
        ctx.showToast?.("Маршрут предложен ведущему", "fa-paper-plane");
        renderCard();
      }
    });
    for (const btn of cardEl.querySelectorAll("[data-r-approve-prop]")) {
      btn.onclick = async () => {
        const pid = btn.dataset.rApproveProp;
        const plan = await approveProposalWithWaypoints(pid, mapId);
        if (plan) {
          ctx.showToast?.(`Маршрут «${plan.title}» утверждён как план пути`, "fa-check");
          framePlannedRoute(map, mapId);
          renderCard();
        }
      };
    }
    for (const btn of cardEl.querySelectorAll("[data-r-load-prop]")) {
      btn.onclick = () => api.loadProposedRoute(btn.dataset.rLoadProp);
    }
    for (const btn of cardEl.querySelectorAll("[data-r-frame-prop]")) {
      btn.onclick = () => frameProposedRoute(map, btn.dataset.rFrameProp, mapId);
    }
    for (const btn of cardEl.querySelectorAll("[data-r-reject-prop]")) {
      btn.onclick = async () => {
        const pid = btn.dataset.rRejectProp;
        const ok = await removeProposedRoute(pid, mapId);
        if (ok) {
          ctx.showToast?.(isGM() ? "Предложение маршрута отклонено" : "Предложение маршрута отозвано", "fa-xmark");
          renderCard();
        }
      };
    }
    cardEl.querySelector("[data-r-clear-trail]")?.addEventListener("click", async () => {
      await clearTravelTrail(mapId);
      renderCard();
    });
    cardEl.querySelector("[data-r-followup-close]")?.addEventListener("click", () => {
      lastJourney = null;
      renderCard();
    });
    cardEl.querySelector("[data-r-camp]")?.addEventListener("click", () => {
      (game.vedmak?.camp?.open ?? game.vedmak?.partyCamp)?.();
    });
    cardEl.querySelector("[data-r-rations]")?.addEventListener("click", async () => {
      if (!lastJourney || lastJourney.rationsDone) return;
      const ok = await consumePartyTravelRations(lastJourney.advDays);
      if (ok && lastJourney) {
        lastJourney.rationsDone = true;
        ctx.showToast?.(`Пайки партии списаны (${lastJourney.rationDays} дн.)`, "fa-bread-slice");
        renderCard();
      }
    });
    cardEl.querySelector("[data-r-encounter]")?.addEventListener("click", () => {
      const midPt = points.length >= 2
        ? points[Math.floor(points.length / 2)]
        : (partyPos ? [partyPos.lng, partyPos.lat] : [map.getCenter().lng, map.getCenter().lat]);
      const crossesFront = warns.some(w => /фронт/i.test(w));
      const enc = rollRoadEncounter(midPt[0], midPt[1], { crossesFront, paceKey, mapId });
      ctx.openEncounter?.(enc, { crossesFront, paceKey, mapId });
    });

    cardEl.querySelector("[data-r-target-party]")?.addEventListener("click", () => {
      marchTarget = null;
      if (paceKey === "army") paceKey = "ride";
      renderCard();
    });
    cardEl.querySelector("[data-r-unit-start]")?.addEventListener("click", e => {
      const uid = e.currentTarget.dataset.rUnitStart;
      const u = unitTokens.find(t => t.id === uid);
      if (u) api.startMarchFromToken(u, { pace: "army" });
    });
    cardEl.querySelector("[data-r-unit-pick]")?.addEventListener("change", e => {
      const uid = e.target.value;
      if (!uid) return;
      const u = unitTokens.find(t => t.id === uid);
      if (u) api.startMarchFromToken(u, { pace: "army" });
    });

    cardEl.querySelector("[data-r-party-start]")?.addEventListener("click", () => {
      marchTarget = null;
      if (paceKey === "army") paceKey = "ride";
      const pos = getPartyMapPosition(mapId);
      if (!pos) return;
      let nearest = null;
      let bestKm = Infinity;
      for (const p of places) {
        if (p.personal || p.partyPin) continue;
        const d = haversineKm([pos.lng, pos.lat], [p.lng, p.lat]);
        if (d < bestKm) { bestKm = d; nearest = p; }
      }
      const startStop = (nearest && bestKm <= 55)
        ? makeStopFromPlace(nearest, defaultLinkMode)
        : { uid: nextUid(), placeId: "", label: pos.name || formatPointLabel([pos.lng, pos.lat]), coord: [Number(pos.lng), Number(pos.lat)], linkMode: defaultLinkMode };
      if (stops.length >= 2) stops = [startStop, ...stops.slice(1)];
      else if (stops.length === 1 && (stops[0].placeId !== startStop.placeId || haversineKm(stops[0].coord, startStop.coord) > 1)) stops = [startStop, stops[0]];
      else stops = [startStop];
      rebuildPointsFromStops();
      renderCard();
    });

    cardEl.querySelector("[data-r-autopace]")?.addEventListener("click", () => {
      const res = game.vedmak?.continent?.detectPartyTravelPace?.();
      if (!res?.paceKey) return;
      paceKey = res.paceKey;
      const pObj = TRAVEL_PACES.find(p => p.key === paceKey);
      ui.notifications?.info?.(`Темп отряда: ${pObj?.label ?? paceKey} (${res.reason}).`);
      if (stops.length >= 2) rebuildPointsFromStops();
      renderCard();
    });

    cardEl.querySelector("[data-r-journal]")?.addEventListener("click", () => {
      if (points.length < 2 || !game.vedmak?.travel?.open) return;
      const routeCoords = points.map(p => [Number(Number(p[0]).toFixed(4)), Number(Number(p[1]).toFixed(4))]);
      const totalKm = Math.round(pathLengthKm(routeCoords));
      const startPt = routeCoords[0];
      const endPt = routeCoords[routeCoords.length - 1];
      const fromPlace = places.find(p => p.id === fromPlaceId) ?? places.find(p => haversineKm(startPt, [p.lng, p.lat]) <= 22);
      const destPlace = places.find(p => p.id === toPlaceId) ?? places.find(p => haversineKm(endPt, [p.lng, p.lat]) <= 22);
      const destRealm = findRealmAtPoint(endPt[0], endPt[1], mapId);
      const realmIds = [];
      for (let i = 0; i < routeCoords.length; i += Math.max(1, Math.floor(routeCoords.length / 6))) {
        const r = findRealmAtPoint(routeCoords[i][0], routeCoords[i][1], mapId);
        if (r?.id && !realmIds.includes(r.id)) realmIds.push(r.id);
      }
      if (destRealm?.id && !realmIds.includes(destRealm.id)) realmIds.push(destRealm.id);
      const midPt = routeCoords[Math.floor(routeCoords.length / 2)];
      const biomeKey = game.vedmak?.continent?.detectContinentBiome?.(midPt[0], midPt[1], destRealm?.id ?? "") || "forest";
      const warnsNow = analyzeRouteWarnings(routeCoords, mapId);
      const crossesFront = warnsNow.some(w => /фронт/i.test(w));

      const seasonWeatherMult = pace.key === "ship" ? Math.max(0.75, mod.mult) : mod.mult;
      const speedMult = Math.round(seasonWeatherMult * reliefMult * 100) / 100;
      const effDailyKm = Math.max(4, pace.kmDay * speedMult);
      const totalSteps = Math.max(1, Math.ceil(totalKm / effDailyKm));

      let prevFrac = 0;
      const onStepFraction = async frac => {
        const nextFrac = Math.max(prevFrac, Math.min(1, Number(frac) || 0));
        await stepTravelRoute(routeCoords, prevFrac, nextFrac, {
          finish: nextFrac >= 1,
          clearPlanned: true,
          mapId,
          paceLabel: pace.label
        });
        prevFrac = nextFrac;
      };

      game.vedmak.travel.open({
        mapId,
        startTitle: fromPlace?.ru || "Отправная точка",
        destTitle: destPlace?.ru || destRealm?.ru || `${endPt[0].toFixed(2)}°, ${endPt[1].toFixed(2)}°`,
        totalKm,
        paceKey,
        speedMult,
        totalSteps,
        routeCoords,
        biomeKey,
        warnings: warnsNow,
        crossesFront,
        realmIds,
        lng: startPt[0],
        lat: startPt[1],
        onStepFraction
      });
    });

    cardEl.querySelector("[data-r-advance]")?.addEventListener("click", async () => {
      const advDays = lastDays >= 1 ? Math.ceil(lastDays) : Math.max(1 / 24, lastDays);
      await advanceVedmakDays(advDays);
      ui.notifications?.info?.(`Календарь Континента переведён на ${advDays >= 1 ? `${advDays} дн.` : `${Math.round(advDays * 24)} ч.`} пути.`);
      renderCard();
    });

    cardEl.querySelector("[data-r-march]")?.addEventListener("click", async () => {
      if (points.length < 2 || marching) return;
      marching = true;
      renderCard();
      try {
        const threatStop = stopOnThreat ? findFirstThreatStop(points, mapId) : null;
        const marchedCoords = threatStop ? threatStop.prefix : [...points];
        const marchedKm = pathLengthKm(marchedCoords);
        const marchedDays = marchedKm > 0 ? marchedKm / Math.max(4, effSpeed) : 0;
        const advDays = marchedDays >= 1 ? Math.ceil(marchedDays) : Math.max(1 / 24, marchedDays);
        const dest = marchedCoords[marchedCoords.length - 1];
        const startPt = marchedCoords[0];
        const fromPlace = places.find(p => p.id === fromPlaceId) ?? places.find(p => haversineKm(startPt, [p.lng, p.lat]) <= 22);
        const destPlace = threatStop
          ? null
          : (places.find(p => p.id === toPlaceId) ?? places.find(p => haversineKm(dest, [p.lng, p.lat]) <= 22));
        const destRealm = findRealmAtPoint(dest[0], dest[1], mapId);
        const destTitle = threatStop
          ? threatStop.reason
          : (destPlace?.ru || destRealm?.ru || `${dest[0].toFixed(2)}°, ${dest[1].toFixed(2)}°`);

        const unitTarget = activeTargetTok;
        const isUnitMarch = Boolean(unitTarget);
        const isSecretUnit = isUnitMarch && !!unitTarget.gmOnly;
        const gmIds = ChatMessage.getWhisperRecipients("GM").map(u => u.id);

        // Классифицируем тайные/затуманенные угрозы ДО раскрытия тумана вдоль маршрута, чтобы не спойлерить игрокам
        const detailedWarns = analyzeRouteWarningsDetailed(points, mapId);
        const stopPointFogged = Array.isArray(threatStop?.point)
          && Number.isFinite(Number(threatStop.point[0]))
          && Number.isFinite(Number(threatStop.point[1]))
          && isPointFoggedForPlayers(Number(threatStop.point[0]), Number(threatStop.point[1]), mapId);
        const isSecretHazardStop = !!(
          threatStop?.kind === "hazard"
          && threatStop.hazard
          && (
            threatStop.hazard.gmOnly
            || (Number.isFinite(Number(threatStop.hazard.lng)) && Number.isFinite(Number(threatStop.hazard.lat))
              && isPointFoggedForPlayers(Number(threatStop.hazard.lng), Number(threatStop.hazard.lat), mapId))
            || stopPointFogged
          )
        );
        const isSecretWarZoneStop = !!(
          threatStop?.kind === "warZone"
          && threatStop.warZone
          && (
            threatStop.warZone.gmOnly
            || (Number.isFinite(Number(threatStop.warZone.lng)) && Number.isFinite(Number(threatStop.warZone.lat))
              && isPointFoggedForPlayers(Number(threatStop.warZone.lng), Number(threatStop.warZone.lat), mapId))
            || stopPointFogged
          )
        );
        const threatStopIsSecret = isSecretHazardStop || isSecretWarZoneStop;
        const destFoggedForPlayers = isPointFoggedForPlayers(dest[0], dest[1], mapId);
        const publicDestTitle = (threatStop && threatStopIsSecret)
          ? (destRealm?.ru && (!isUnitMarch || !destFoggedForPlayers) ? `Остановка в пути (${destRealm.ru})` : "Остановка в пути")
          : destTitle;

        // 1. Плавный переезд фишки отряда / войска по маршруту!
        game.vedmak?.playSound?.("map-march");
        const animDur = Math.max(900, Math.min(2600, Math.round(marchedKm * 3.8 + 750)));
        if (isUnitMarch) {
          await animateTokensAlongPath(marchedCoords, { tokenIds: [unitTarget.id], durationMs: animDur });
        } else {
          await animatePartyTokensAlongPath(marchedCoords, animDur);
        }

        // 2. Сохраняем новую позицию (+ державу на фишке), след пути, туман войны и календарь
        let movedCount = 0;
        if (isUnitMarch) {
          const { moved } = await moveTokenWithRealm(unitTarget.id, dest[0], dest[1], mapId);
          movedCount = moved ? 1 : 0;
          await advanceVedmakDays(advDays);
        } else {
          const { moved, realm: movedRealm } = await movePartyTokensWithRealm(dest[0], dest[1], mapId);
          movedCount = moved.length;
          await addTravelTrailSegment({
            coords: marchedCoords,
            fromName: fromPlace?.ru || "",
            toName: publicDestTitle,
            dateLabel: vedmakDate().dateLabel,
            days: Number(marchedDays.toFixed(1)),
            paceLabel: pace.label
          }, mapId);
          await addFogRevealAlongPath(marchedCoords, null, 85, mapId);
          await advanceVedmakDays(advDays);
          const syncRealm = movedRealm || destRealm;
          if (syncRealm) await game.vedmak?.continent?.syncRegionFromRealm?.(syncRealm);
        }

        const marchedDaysLabel = marchedDays < 1 ? `${Math.max(1, Math.round(marchedDays * 24))} ч.` : `${marchedDays.toFixed(1)} дн.`;
        if (logChronicle) {
          const dt = vedmakDate();
          const chDest = isSecretUnit ? destTitle : publicDestTitle;
          const chTitle = isUnitMarch
            ? (threatStop ? `Остановка марша: ${unitTarget.name} (${chDest})` : `Марш: ${unitTarget.name} → ${chDest}`)
            : (threatStop ? (threatStopIsSecret ? chDest : `Остановка в пути: ${chDest}`) : `Прибытие: ${chDest}`);
          await upsertChronicle({
            title: chTitle,
            dateLabel: dt.dateLabel,
            lng: dest[0],
            lat: dest[1],
            text: `Переход ${Math.round(marchedKm)} км (${pace.label.toLowerCase()}, ${marchedDaysLabel})${roadNames.length ? ` по трактам: ${roadNames.join(" → ")}` : ""}.`,
            showInTrail: !isUnitMarch,
            gmOnly: isSecretUnit
          }, mapId);
        }

        const chatDestTitle = isSecretUnit ? destTitle : publicDestTitle;
        const warnHtml = isSecretUnit
          ? (threatStop
            ? `<div class="vm-chat-card-warn"><i class="fa-solid fa-triangle-exclamation"></i> Отряд «${escHtml(unitTarget.name)}» остановился в пути: <b>${escHtml(threatStop.reason)}</b></div>`
            : (detailedWarns.allWarnings.length ? `<div class="vm-chat-card-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${detailedWarns.allWarnings.map(escHtml).join(" · ")}</div>` : ""))
          : (threatStop
            ? (threatStopIsSecret
              ? `<div class="vm-chat-card-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${isUnitMarch ? `Отряд «${escHtml(unitTarget.name)}»` : "Отряд"} остановился в пути.</div>`
              : `<div class="vm-chat-card-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${isUnitMarch ? `Отряд «${escHtml(unitTarget.name)}»` : "Отряд"} остановился в пути: <b>${escHtml(threatStop.reason)}</b></div>`)
            : (detailedWarns.publicWarnings.length ? `<div class="vm-chat-card-warn"><i class="fa-solid fa-triangle-exclamation"></i> ${detailedWarns.publicWarnings.map(escHtml).join(" · ")}</div>` : ""));
        const hasCamp = !isUnitMarch && Boolean(game.vedmak?.camp?.open || game.vedmak?.partyCamp);
        const rationDays = Math.max(1, Math.ceil(marchedDays));
        const hasRations = !isUnitMarch && Boolean(game.vedmak?.continent?.consumeTravelRations || game.vedmak?.camp?.consumeTravelRations);
        const hasArrivalCard = !isUnitMarch && !threatStop && Boolean(publicDestTitle && game.vedmak);
        const followChatBtns = (hasCamp || hasRations || hasArrivalCard) ? `
          <div class="vd-gm-only vm-chat-card-acts">
            ${hasCamp ? `<button type="button" data-vm-chat-camp class="vm-chat-card-btn"><i class="fa-solid fa-campground"></i> Привал отряда</button>` : ""}
            ${hasRations ? `<button type="button" data-vm-chat-rations="${advDays}" class="vm-chat-card-btn"><i class="fa-solid fa-bread-slice"></i> Списать пайки (${rationDays} дн.)</button>` : ""}
            ${hasArrivalCard ? `<button type="button" data-vedmak="mapArrivalTitleCard" data-title="${escHtml(publicDestTitle)}" data-realm="${escHtml(destRealm?.ru || "")}" class="vm-chat-card-btn"><i class="fa-solid fa-film"></i> Заставка прибытия</button>` : ""}
          </div>
        ` : "";
        const cardHeadTitle = isUnitMarch
          ? (threatStop
            ? (threatStopIsSecret ? `Марш приостановлен: ${escHtml(unitTarget.name)}` : `Марш прерван: ${escHtml(unitTarget.name)}`)
            : `Марш войска завершён: ${escHtml(unitTarget.name)}`)
          : (threatStop ? (threatStopIsSecret ? "Поход приостановлен" : "Поход прерван опасностью") : "Поход отряда завершён");
        await ChatMessage.create({
          speaker: { alias: "Карта Континента" },
          ...(isSecretUnit ? { whisper: gmIds } : {}),
          flags: { "vedmak-map": { lng: dest[0], lat: dest[1], label: chatDestTitle, mapId } },
          content: `
            <div class="vm-chat-card">
              <div class="vm-chat-card-head">
                <strong><i class="fa-solid ${threatStop ? "fa-triangle-exclamation" : (isUnitMarch ? "fa-shield-halved" : "fa-person-hiking")}"></i>${cardHeadTitle}</strong>
              </div>
              <div class="vm-chat-card-body">
                <div>${threatStop ? "Точка остановки" : "Пункт прибытия"}: <b>${escHtml(chatDestTitle)}</b>${destRealm && destPlace ? ` <span style="color:#a8a192">(${escHtml(destRealm.ru)})</span>` : ""}</div>
                <div style="margin-top:4px;color:#cfc8b8">Пройдено <b>${Math.round(marchedKm)} км</b> за <b>${marchedDays >= 1 ? `${Math.ceil(marchedDays)} дн.` : `${Math.max(1, Math.round(marchedDays * 24))} ч.`}</b> · ${escHtml(pace.label)} · ${escHtml(mod.seasonLabel)} (${escHtml(mod.weatherLabel)})</div>
                ${!isUnitMarch && movedCount ? `<div style="font-size:11px;color:#a8a296;margin-top:3px">Перемещено фишек отряда: ${movedCount}</div>` : ""}
                ${warnHtml}
                ${followChatBtns}
              </div>
            </div>
          `
        });

        // Тайные/затуманенные угрозы отправляем отдельным шёпотом ведущему, чтобы не спойлерить игрокам
        if (!isSecretUnit && (threatStopIsSecret || detailedWarns.secretWarnings.length > 0)) {
          const gmLines = [];
          if (threatStopIsSecret && threatStop) {
            gmLines.push(`<div>Остановка вызвана скрытой угрозой: <b>${escHtml(threatStop.reason)}</b></div>`);
          }
          if (detailedWarns.secretWarnings.length > 0) {
            gmLines.push(`<div class="vm-chat-card-warn"><i class="fa-solid fa-eye-slash"></i> ${detailedWarns.secretWarnings.map(escHtml).join(" · ")}</div>`);
          }
          await ChatMessage.create({
            speaker: { alias: "Карта Континента (Ведущему)" },
            whisper: gmIds,
            flags: { "vedmak-map": { lng: dest[0], lat: dest[1], label: destTitle, mapId } },
            content: `
              <div class="vm-chat-card">
                <div class="vm-chat-card-head">
                  <strong><i class="fa-solid fa-eye-slash"></i>Скрытые угрозы на маршруте</strong>
                </div>
                <div class="vm-chat-card-body">
                  ${gmLines.join("")}
                </div>
              </div>
            `
          });
        }

        lastJourney = {
          destTitle,
          marchedKm: Math.round(marchedKm),
          advDays,
          rationDays,
          marchedDaysLabel,
          threatStop: !!threatStop,
          rationsDone: false,
          isUnit: isUnitMarch,
          unitName: isUnitMarch ? unitTarget.name : ""
        };

        if (threatStop) {
          // Оставляем остаток маршрута в линейке (и обновляем общий план пути, если он был опубликован!)
          points = threatStop.remaining;
          if (threatStop.remaining?.length >= 2) {
            const remStart = { uid: nextUid(), placeId: "", label: formatPointLabel(threatStop.remaining[0]), coord: [...threatStop.remaining[0]], linkMode: defaultLinkMode };
            const remEnd = stops.length >= 2 ? stops[stops.length - 1] : { uid: nextUid(), placeId: "", label: formatPointLabel(threatStop.remaining.at(-1)), coord: [...threatStop.remaining.at(-1)], linkMode: defaultLinkMode };
            stops = [remStart, remEnd];
          }
          syncGeometry();
          if (!isUnitMarch && getPlannedRoute(mapId)) {
            const remPayload = buildPlannedRoutePayload(mapId);
            if (remPayload) await setPlannedRoute(remPayload, mapId);
          }
          if (!isUnitMarch) {
            const enc = rollRoadEncounter(dest[0], dest[1], { crossesFront: threatStop.kind === "frontline", paceKey });
            ctx.openEncounter?.(enc, { crossesFront: threatStop.kind === "frontline", paceKey });
          } else {
            ctx.showToast?.(`Марш «${unitTarget.name}» остановлен: ${threatStop.reason}`, "fa-triangle-exclamation");
          }
        } else {
          if (!isUnitMarch && getPlannedRoute(mapId)) await clearPlannedRoute(mapId);
          if (!isUnitMarch) {
            Hooks.callAll("vedmakMapPartyArrived", {
              place: destPlace,
              realm: destRealm,
              title: publicDestTitle,
              km: Math.round(marchedKm),
              days: marchedDays
            });
          }
          ctx.showToast?.(
            isUnitMarch ? `«${unitTarget.name}» прибыл: ${destTitle} (${Math.round(marchedKm)} км)` : `Отряд прибыл: ${destTitle} (${Math.round(marchedKm)} км)`,
            isUnitMarch ? "fa-shield-halved" : "fa-person-hiking"
          );
        }
      } finally {
        marching = false;
        renderCard();
      }
    });
  }

  const api = {
    isActive: () => active,
    setActive(on) {
      active = !!on;
      if (!active) {
        if (liveShareTimer) { clearTimeout(liveShareTimer); liveShareTimer = 0; }
        liveSharePlan = false;
        stops = [];
        points = [];
        roadNames = [];
        fromPlaceId = "";
        toPlaceId = "";
        marchTarget = null;
        addQuery = "";
        acActiveIdx = -1;
        deferredRefresh = false;
        if (draggingStopIdx >= 0) {
          draggingStopIdx = -1;
          map.dragPan?.enable?.();
          map.getCanvas().style.cursor = "";
        }
        syncGeometry();
      }
      renderCard();
      ctx.onRulerToggled?.(active);
    },
    startMarchFromToken(tok, { pace = null } = {}) {
      if (!tok) return;
      const mapId = ctx.mapId();
      const fresh = getMapSlice("tokens", mapId).find(t => t.id === tok.id) ?? tok;
      const isUnit = fresh.kind === "unit" || (fresh.isGroup && (fresh.members ?? []).some(m => m.kind === "unit"));
      marchTarget = (fresh.party && !isUnit)
        ? null
        : { tokenId: fresh.id, name: fresh.name || "Отряд", isUnit };
      if (pace && TRAVEL_PACES.some(p => p.key === pace)) paceKey = pace;
      else if (isUnit) paceKey = "army";
      active = true;
      ctx.onRulerToggled?.(true);
      const places = getAllVisiblePlaces(mapId);
      let nearest = null;
      let bestKm = Infinity;
      for (const p of places) {
        if (p.personal || p.partyPin) continue;
        const d = haversineKm([Number(fresh.lng), Number(fresh.lat)], [p.lng, p.lat]);
        if (d < bestKm) { bestKm = d; nearest = p; }
      }
      const startStop = (nearest && bestKm <= 55)
        ? makeStopFromPlace(nearest, defaultLinkMode)
        : { uid: nextUid(), placeId: "", label: fresh.name || formatPointLabel([Number(fresh.lng), Number(fresh.lat)]), coord: [Number(fresh.lng), Number(fresh.lat)], linkMode: defaultLinkMode };
      stops = [startStop];
      lastJourney = null;
      rebuildPointsFromStops();
      renderCard();
    },
    clear() {
      stops = [];
      points = [];
      fromPlaceId = "";
      toPlaceId = "";
      roadNames = [];
      lastJourney = null;
      addQuery = "";
      acActiveIdx = -1;
      syncGeometry();
      renderCard();
    },
    addPoint(lng, lat) {
      if (Date.now() < dragCooldownUntil) return;
      const stop = makeStopFromCoord(lng, lat);
      const last = stops[stops.length - 1];
      if (last && ((stop.placeId && last.placeId === stop.placeId) || haversineKm(last.coord, stop.coord) < 0.8)) {
        return;
      }
      stops.push(stop);
      rebuildPointsFromStops();
      renderCard();
    },
    routeBetween(aId, bId) {
      const places = getAllVisiblePlaces(ctx.mapId());
      const pA = places.find(p => p.id === aId);
      const pB = places.find(p => p.id === bId);
      active = true;
      ctx.onRulerToggled?.(true);
      if (pA && pB) {
        stops = [makeStopFromPlace(pA, defaultLinkMode), makeStopFromPlace(pB, defaultLinkMode)];
        rebuildPointsFromStops();
        renderCard();
        return;
      }
      fromPlaceId = aId;
      toPlaceId = bId;
      api.runAutoRoute();
    },
    routeFromPartyTo(lng, lat, targetPlaceId = "") {
      marchTarget = null;
      if (paceKey === "army") paceKey = "ride";
      const mapId = ctx.mapId();
      const pos = getPartyMapPosition(mapId);
      const places = getAllVisiblePlaces(mapId);
      active = true;
      ctx.onRulerToggled?.(true);
      const endPlace = targetPlaceId ? places.find(p => p.id === targetPlaceId) : null;
      const endStop = endPlace
        ? makeStopFromPlace(endPlace, defaultLinkMode)
        : makeStopFromCoord(lng, lat, places, defaultLinkMode);
      if (pos) {
        let nearest = null;
        let best = Infinity;
        for (const p of places) {
          if (p.personal || p.partyPin) continue;
          const d = haversineKm([pos.lng, pos.lat], [p.lng, p.lat]);
          if (d < best) { best = d; nearest = p; }
        }
        const startStop = (nearest && best <= 55)
          ? makeStopFromPlace(nearest, defaultLinkMode)
          : { uid: nextUid(), placeId: "", label: pos.name || formatPointLabel([pos.lng, pos.lat]), coord: [pos.lng, pos.lat], linkMode: defaultLinkMode };
        stops = [startStop, endStop];
        rebuildPointsFromStops();
        renderCard();
        return;
      }
      stops = [endStop];
      rebuildPointsFromStops();
      renderCard();
    },
    runAutoRoute() {
      if (stops.length >= 2) {
        for (let i = 1; i < stops.length; i++) stops[i].linkMode = "road";
        defaultLinkMode = "road";
        rebuildPointsFromStops();
        renderCard();
        return;
      }
      if (!fromPlaceId || !toPlaceId) {
        ui.notifications?.info?.("Добавьте минимум две остановки или кликните по двум городам на карте.");
        return;
      }
      const res = findRoute(fromPlaceId, toPlaceId, paceKey, ctx.mapId());
      if (!res) { renderCard(); return; }
      points = res.coords;
      roadNames = res.roadNames;
      syncGeometry();
      renderCard();
    },
    count: () => stops.length || points.length,
    getStops: () => stops.map(s => ({ ...s, coord: [...s.coord] })),
    undo() {
      if (!stops.length && !points.length) return false;
      if (stops.length) stops.pop();
      else points.pop();
      rebuildPointsFromStops();
      renderCard();
      return true;
    },
    loadPlannedRoute() {
      const plan = getPlannedRoute(ctx.mapId());
      if (!plan) return false;
      marchTarget = null;
      active = true;
      points = plan.coords.map(p => [...p]);
      paceKey = plan.paceKey || "ride";
      fromPlaceId = plan.fromPlaceId || "";
      toPlaceId = plan.toPlaceId || "";
      roadNames = [...(plan.roadNames || [])];
      planColor = plan.color || "#5ed6b8";
      planTitle = plan.title || "";
      const places = getAllVisiblePlaces(ctx.mapId());
      if (Array.isArray(plan.stops) && plan.stops.length >= 2) {
        stops = plan.stops.map(s => ({
          uid: nextUid(),
          placeId: s.placeId || "",
          label: s.label || formatPointLabel(s.coord),
          coord: [...s.coord],
          linkMode: s.linkMode === "straight" ? "straight" : "road"
        }));
      } else if (points.length >= 2) {
        const pA = fromPlaceId ? places.find(p => p.id === fromPlaceId) : null;
        const pB = toPlaceId ? places.find(p => p.id === toPlaceId) : null;
        stops = [
          pA ? makeStopFromPlace(pA, "road") : { uid: nextUid(), placeId: "", label: formatPointLabel(points[0]), coord: [...points[0]], linkMode: "road" },
          pB ? makeStopFromPlace(pB, "road") : { uid: nextUid(), placeId: "", label: formatPointLabel(points[points.length - 1]), coord: [...points[points.length - 1]], linkMode: "road" }
        ];
      } else {
        stops = [];
      }
      ctx.onRulerToggled?.(true);
      syncGeometry();
      renderCard();
      framePlannedRoute(map, ctx.mapId());
      return true;
    },
    loadProposedRoute(proposalId) {
      const prop = getProposedRoutes(ctx.mapId()).find(p => p.id === proposalId);
      if (!prop) return false;
      marchTarget = null;
      active = true;
      points = prop.coords.map(p => [...p]);
      paceKey = prop.paceKey || "ride";
      fromPlaceId = prop.fromPlaceId || "";
      toPlaceId = prop.toPlaceId || "";
      roadNames = [...(prop.roadNames || [])];
      planTitle = (prop.from && prop.to) ? `${prop.from} → ${prop.to}` : (prop.to || prop.from || "");
      const places = getAllVisiblePlaces(ctx.mapId());
      if (points.length >= 2) {
        const pA = fromPlaceId ? places.find(p => p.id === fromPlaceId) : null;
        const pB = toPlaceId ? places.find(p => p.id === toPlaceId) : null;
        stops = [
          pA ? makeStopFromPlace(pA, "road") : { uid: nextUid(), placeId: "", label: formatPointLabel(points[0]), coord: [...points[0]], linkMode: "road" },
          pB ? makeStopFromPlace(pB, "road") : { uid: nextUid(), placeId: "", label: formatPointLabel(points[points.length - 1]), coord: [...points[points.length - 1]], linkMode: "road" }
        ];
      } else {
        stops = [];
      }
      ctx.onRulerToggled?.(true);
      syncGeometry();
      renderCard();
      frameProposedRoute(map, proposalId, ctx.mapId());
      return true;
    },
    async planFromPartyAndPublish(lng, lat, targetPlaceId = "") {
      marchTarget = null;
      if (paceKey === "army") paceKey = "ride";
      api.routeFromPartyTo(lng, lat, targetPlaceId);
      const mapId = ctx.mapId();
      const payload = buildPlannedRoutePayload(mapId);
      if (payload) {
        await setPlannedRoute(payload, mapId);
        ctx.showToast?.(`План «${payload.title}» показан всем игрокам`, "fa-share-nodes");
        renderCard();
      }
    },
    refresh() {
      if (!active) return;
      const focused = cardEl.contains(document.activeElement)
        ? document.activeElement.closest("input, select, textarea")
        : null;
      if (focused) {
        deferredRefresh = true;
        return;
      }
      renderCard();
    }
  };

  // Интерактивное перетаскивание и удаление узлов прямо на карте
  map.on("mouseenter", "vm-ruler-pts", () => {
    if (active && draggingStopIdx < 0) map.getCanvas().style.cursor = "grab";
  });
  map.on("mouseleave", "vm-ruler-pts", () => {
    if (draggingStopIdx < 0) map.getCanvas().style.cursor = "";
  });
  map.on("mousedown", "vm-ruler-pts", e => {
    if (!active || e.originalEvent?.button !== 0) return;
    const idx = Number(e.features?.[0]?.properties?.stopIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= stops.length) return;
    e.preventDefault?.();
    draggingStopIdx = idx;
    map.dragPan?.disable?.();
    map.getCanvas().style.cursor = "grabbing";
  });
  map.on("mousemove", e => {
    if (draggingStopIdx < 0 || draggingStopIdx >= stops.length) return;
    const coord = [Number(e.lngLat.lng.toFixed(4)), Number(e.lngLat.lat.toFixed(4))];
    stops[draggingStopIdx].coord = coord;
    stops[draggingStopIdx].placeId = "";
    stops[draggingStopIdx].label = formatPointLabel(coord);
    points = stops.map(s => [...s.coord]);
    syncGeometry();
  });
  const finishStopDrag = e => {
    if (draggingStopIdx < 0) return;
    const idx = draggingStopIdx;
    draggingStopIdx = -1;
    dragCooldownUntil = Date.now() + 260;
    map.dragPan?.enable?.();
    map.getCanvas().style.cursor = "";
    if (stops[idx] && e?.lngLat) {
      const prevMode = stops[idx].linkMode;
      stops[idx] = makeStopFromCoord(e.lngLat.lng, e.lngLat.lat, null, prevMode);
    }
    rebuildPointsFromStops();
    renderCard();
  };
  map.on("mouseup", finishStopDrag);
  window.addEventListener("mouseup", () => {
    if (draggingStopIdx < 0) return;
    draggingStopIdx = -1;
    dragCooldownUntil = Date.now() + 260;
    map.dragPan?.enable?.();
    map.getCanvas().style.cursor = "";
    rebuildPointsFromStops();
    renderCard();
  }, ctx?.signal ? { signal: ctx.signal } : undefined);
  map.on("contextmenu", "vm-ruler-pts", e => {
    if (!active) return;
    const idx = Number(e.features?.[0]?.properties?.stopIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= stops.length) return;
    e.preventDefault?.();
    dragCooldownUntil = Date.now() + 200;
    stops.splice(idx, 1);
    rebuildPointsFromStops();
    renderCard();
  });

  return api;
}
