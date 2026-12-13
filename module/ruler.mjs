/**
 * ruler.mjs — Линейка расстояний, автомаршрут и поход отряда (свободный замер кликами + А → Б).
 * Темпы «Ведьмака: НРИ» (с автоподбором по скакунам/обозу партии), поправки сезона/погоды из календаря vedmak,
 * проверка пересечения линии фронта и очагов угроз, проведение похода с переносом фишек отряда,
 * раскрытием тумана войны, обновлением территории социального статуса и записью в летопись.
 */

import {
  DEFAULT_MAP_ID, isGM, isVisibleToUser, getMapSlice, haversineKm, pathLengthKm,
  getViewPrefs, travelSeasonMultiplier, advanceVedmakDays,
  addFogRevealAlongPath, upsertChronicle, vedmakDate, escHtml,
  getTravelTrail, addTravelTrailSegment, clearTravelTrail,
  getPlannedRoute, setPlannedRoute, clearPlannedRoute
} from "./store.mjs";
import { getAllVisiblePlaces } from "./places.mjs";
import { getActiveFrontlineGeoJSON, findRealmAtPoint } from "./realms.mjs";
import { findRoute } from "./roads.mjs";
import { getVisibleHazards } from "./hazards.mjs";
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

/** Проверяет, пересекает ли ломаная coords активную линию фронта и какие очаги угроз задевает. */
function analyzeRouteWarnings(coords, mapId) {
  const warnings = [];
  if (!coords || coords.length < 2) return warnings;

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
    warnings.push("Маршрут пересекает линию фронта Третьей Северной войны!");
  }

  // 2. Видимые зоны угроз (игрокам НЕ утекают скрытые gmOnly-очаги!)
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
    if (hit) warnings.push(`Опасная зона: ${h.name} (${h.threat})`);
  }
  return warnings;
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
      "circle-radius": 5.5,
      "circle-color": "#d94b32",
      "circle-stroke-color": "#f6f0e2",
      "circle-stroke-width": 1.8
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

export function refreshPlannedRouteLayer(map, mapId = DEFAULT_MAP_ID) {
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

export function framePlannedRoute(map, mapId = DEFAULT_MAP_ID) {
  const plan = getPlannedRoute(mapId);
  if (!map || !plan?.coords?.length) return false;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of plan.coords) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const padX = Math.max(0.45, (maxX - minX) * 0.22);
  const padY = Math.max(0.35, (maxY - minY) * 0.22);
  map.fitBounds([[minX - padX, minY - padY], [maxX + padX, maxY + padY]], { padding: 70, maxZoom: 7.2, duration: 750 });
  return true;
}

export function createRulerController(map, cardEl, ctx) {
  let active = false;
  let points = [];        // [[lng, lat], ...]
  let paceKey = "ride";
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
      toPlaceId
    };
  }

  function scheduleLivePlanSync() {
    if (!liveSharePlan || !isGM()) return;
    clearTimeout(liveShareTimer);
    liveShareTimer = setTimeout(() => {
      liveShareTimer = 0;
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
      features.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: points[0] } });
      features.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: points[points.length - 1] } });
    } else if (points.length === 1) {
      features.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: points[0] } });
    }
    src.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
    const rVis = features.length ? "visible" : "none";
    for (const lid of ["vm-ruler-glow", "vm-ruler-line", "vm-ruler-pts"]) {
      if (map.getLayer(lid)) map.setLayoutProperty(lid, "visibility", rVis);
    }
    scheduleLivePlanSync();
  }

  function renderCard() {
    if (!active) {
      cardEl.classList.remove("show");
      return;
    }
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
    const allTokens = getMapSlice("tokens", mapId).filter(isVisibleToUser);
    const unitTokens = allTokens.filter(t => t.kind === "unit" || (t.isGroup && (t.members ?? []).some(m => m.kind === "unit")));
    let activeTargetTok = marchTarget ? (allTokens.find(t => t.id === marchTarget.tokenId) ?? null) : null;
    if (marchTarget && !activeTargetTok) marchTarget = null;

    const opts = `<option value="">— выбрать город —</option>` + places
      .map(p => `<option value="${escHtml(p.id)}">${escHtml(p.ru)}</option>`)
      .join("");

    cardEl.innerHTML = `
      <div class="vm-card-head">
        <h3><i class="fa-solid ${activeTargetTok ? "fa-shield-halved" : "fa-compass-drafting"}"></i> ${activeTargetTok ? "Марш отряда" : "Линейка и поход"}</h3>
        <button type="button" class="vm-btn icon-only" data-r-close title="Закрыть"><i class="fa-solid fa-xmark"></i></button>
      </div>
      ${activeTargetTok ? `
        <div class="vm-ruler-target">
          <span><i class="fa-solid fa-shield-halved"></i> Войско: <b>${escHtml(activeTargetTok.name)}</b></span>
          <button type="button" class="vm-btn vm-btn-xs" data-r-target-party title="Переключить линейку обратно на отряд игроков">К партии</button>
        </div>
      ` : ""}
      <div class="vm-row2">
        <div class="vm-field">
          <label>Откуда (А)</label>
          <select data-r-from>${opts}</select>
        </div>
        <div class="vm-field">
          <label>Куда (Б)</label>
          <select data-r-to>${opts}</select>
        </div>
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
      ${roadNames.length ? `<div style="font-size:11px;color:var(--vm-dim)">Тракты: ${escHtml(roadNames.join(" → "))}</div>` : `<div style="font-size:11px;color:var(--vm-dim)">Кликайте по карте (прилипает к городам) или выберите А → Б.</div>`}
      ${warns.length ? `<div class="vm-warnings">${warns.map(w => `<div class="vm-warn-pill"><i class="fa-solid fa-triangle-exclamation"></i><span>${escHtml(w)}</span></div>`).join("")}</div>` : ""}
      <div class="vm-link-row">
        <button type="button" class="vm-btn" data-r-route><i class="fa-solid fa-route"></i> Автомаршрут</button>
        <button type="button" class="vm-btn" data-r-undo><i class="fa-solid fa-rotate-left"></i> Назад</button>
        <button type="button" class="vm-btn" data-r-clear><i class="fa-solid fa-eraser"></i> Сброс</button>
        ${points.length >= 2 || partyPos ? `<button type="button" class="vm-btn gold" data-r-encounter title="Сгенерировать дорожное событие по биому, сезону и погоде маршрута"><i class="fa-solid fa-dice-d20"></i> Встреча</button>` : ""}
      </div>
      ${isGM() ? `
        <div style="margin-top:6px;padding:7px 8px;border:1px solid rgba(94,214,184,0.28);background:rgba(14,32,34,0.45);border-radius:5px;display:flex;flex-direction:column;gap:6px">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
            <span style="font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#9de8d4;font-weight:600"><i class="fa-solid fa-eye"></i> План пути для всех</span>
            <div style="display:flex;gap:4px">
              ${PLAN_COLORS.map(c => `<button type="button" class="vm-swatch${c.hex === planColor ? " active" : ""}" data-r-plan-col="${c.hex}" title="${escHtml(c.name)}" style="background:${c.hex};width:16px;height:16px;border-radius:50%;border:${c.hex === planColor ? "2px solid #fff" : "1px solid rgba(255,255,255,0.35)"}"></button>`).join("")}
            </div>
          </div>
          <input type="text" data-r-plan-title value="${escHtml(planTitle)}" placeholder="Название маршрута (авто: Город А → Город Б)" style="font-size:11.5px;padding:4px 7px">
          <label class="vm-check" style="font-size:11.5px;margin:0"><input type="checkbox" data-r-liveshare ${liveSharePlan ? "checked" : ""}> Показывать игрокам в реальном времени</label>
          <div class="vm-link-row">
            ${points.length >= 2 ? `<button type="button" class="vm-btn gold" style="flex:1 1 auto" data-r-publish title="Опубликовать этот маршрут на карте у всех игроков (с дневными привалами и сроком пути)"><i class="fa-solid fa-share-nodes"></i> Показать всем</button>` : ""}
            ${getPlannedRoute(mapId) ? `
              <button type="button" class="vm-btn" data-r-loadplan title="Загрузить текущий общий план в линейку"><i class="fa-solid fa-download"></i> В линейку</button>
              <button type="button" class="vm-btn danger" data-r-clearplan title="Скрыть планируемый путь у всех игроков"><i class="fa-solid fa-eye-slash"></i> Скрыть</button>
            ` : ""}
          </div>
        </div>
      ` : ""}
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
        <div style="display:flex;justify-content:space-between;align-items:center;padding-top:4px;border-top:1px solid rgba(255,255,255,0.06);font-size:11px;color:var(--vm-dim)">
          <span>Нить странствий: ${getTravelTrail(mapId).length} перех.</span>
          <button type="button" class="vm-btn vm-btn-xs" data-r-clear-trail title="Очистить сохранённый след пройденных маршрутов"><i class="fa-solid fa-broom"></i> Очистить след</button>
        </div>
      ` : ""}
    `;

    cardEl.querySelector("[data-r-from]").value = fromPlaceId;
    cardEl.querySelector("[data-r-to]").value = toPlaceId;

    cardEl.querySelector("[data-r-close]").onclick = () => api.setActive(false);
    cardEl.querySelector("[data-r-from]").onchange = e => { fromPlaceId = e.target.value; if (fromPlaceId && toPlaceId) api.runAutoRoute(); };
    cardEl.querySelector("[data-r-to]").onchange = e => { toPlaceId = e.target.value; if (fromPlaceId && toPlaceId) api.runAutoRoute(); };
    cardEl.querySelector("[data-r-pace]").onchange = e => { paceKey = e.target.value; if (fromPlaceId && toPlaceId) api.runAutoRoute(); else renderCard(); };
    cardEl.querySelector("[data-r-route]").onclick = () => api.runAutoRoute();
    cardEl.querySelector("[data-r-undo]").onclick = () => { points.pop(); roadNames = []; syncGeometry(); renderCard(); };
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
      const enc = rollRoadEncounter(midPt[0], midPt[1], { crossesFront, paceKey });
      ctx.openEncounter?.(enc, { crossesFront, paceKey });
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
        if (p.personal) continue;
        const d = haversineKm([pos.lng, pos.lat], [p.lng, p.lat]);
        if (d < bestKm) { bestKm = d; nearest = p; }
      }
      if (nearest && bestKm <= 55) {
        fromPlaceId = nearest.id;
        if (toPlaceId) { api.runAutoRoute(); return; }
      }
      points = [[pos.lng, pos.lat]];
      roadNames = [];
      syncGeometry();
      renderCard();
    });

    cardEl.querySelector("[data-r-autopace]")?.addEventListener("click", () => {
      const res = game.vedmak?.continent?.detectPartyTravelPace?.();
      if (!res?.paceKey) return;
      paceKey = res.paceKey;
      const pObj = TRAVEL_PACES.find(p => p.key === paceKey);
      ui.notifications?.info?.(`Темп отряда: ${pObj?.label ?? paceKey} (${res.reason}).`);
      if (fromPlaceId && toPlaceId) api.runAutoRoute();
      else renderCard();
    });

    cardEl.querySelector("[data-r-journal]")?.addEventListener("click", () => {
      if (points.length < 2 || !game.vedmak?.travel?.open) return;
      const routeCoords = [...points];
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

      let prevIdx = 0;
      const onStepFraction = async frac => {
        const idx = Math.max(1, Math.min(routeCoords.length - 1, Math.round(frac * (routeCoords.length - 1))));
        const seg = routeCoords.slice(Math.min(prevIdx, idx), idx + 1);
        prevIdx = idx;
        const pt = routeCoords[idx];
        if (seg.length >= 2) {
          await animatePartyTokensAlongPath(seg, 650).catch(() => {});
          await addFogRevealAlongPath(seg, null, 75, mapId).catch(() => {});
        }
        await movePartyTokensWithRealm(pt[0], pt[1], mapId).catch(() => {});
      };

      game.vedmak.travel.open({
        startTitle: fromPlace?.ru || "Отправная точка",
        destTitle: destPlace?.ru || destRealm?.ru || `${endPt[0].toFixed(2)}°, ${endPt[1].toFixed(2)}°`,
        totalKm,
        paceKey,
        biomeKey,
        warnings: warnsNow,
        crossesFront,
        realmIds,
        lng: midPt[0],
        lat: midPt[1],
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
        const destRealm = findRealmAtPoint(dest[0], dest[1]);
        const destTitle = threatStop
          ? threatStop.reason
          : (destPlace?.ru || destRealm?.ru || `${dest[0].toFixed(2)}°, ${dest[1].toFixed(2)}°`);

        const unitTarget = activeTargetTok;
        const isUnitMarch = Boolean(unitTarget);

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
            toName: destTitle,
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
          const chTitle = isUnitMarch
            ? (threatStop ? `Остановка марша: ${unitTarget.name} (${destTitle})` : `Марш: ${unitTarget.name} → ${destTitle}`)
            : (threatStop ? `Остановка в пути: ${destTitle}` : `Прибытие: ${destTitle}`);
          await upsertChronicle({
            title: chTitle,
            dateLabel: dt.dateLabel,
            lng: dest[0],
            lat: dest[1],
            text: `Переход ${Math.round(marchedKm)} км (${pace.label.toLowerCase()}, ${marchedDaysLabel})${roadNames.length ? ` по трактам: ${roadNames.join(" → ")}` : ""}.`,
            showInTrail: !isUnitMarch,
            gmOnly: isUnitMarch ? !!unitTarget.gmOnly : false
          }, mapId);
        }

        const warnHtml = threatStop
          ? `<div style="margin-top:6px;padding-top:5px;border-top:1px dashed #4a3530;color:#f0a896;font-size:11.5px"><i class="fa-solid fa-triangle-exclamation"></i> ${isUnitMarch ? `Отряд «${escHtml(unitTarget.name)}»` : "Отряд"} остановился в пути: <b>${escHtml(threatStop.reason)}</b></div>`
          : (warns.length ? `<div style="margin-top:6px;padding-top:5px;border-top:1px dashed #4a3530;color:#e69b88;font-size:11.5px"><i class="fa-solid fa-triangle-exclamation"></i> ${warns.map(escHtml).join(" · ")}</div>` : "");
        const hasCamp = !isUnitMarch && Boolean(game.vedmak?.camp?.open || game.vedmak?.partyCamp);
        const rationDays = Math.max(1, Math.ceil(marchedDays));
        const hasRations = !isUnitMarch && Boolean(game.vedmak?.continent?.consumeTravelRations || game.vedmak?.camp?.consumeTravelRations);
        const followChatBtns = (hasCamp || hasRations) ? `
          <div class="vd-gm-only" style="margin-top:8px;padding-top:7px;border-top:1px solid #2e313a;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px">
            ${hasCamp ? `<button type="button" data-vm-chat-camp style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:4px;border:1px solid #cfb074;background:linear-gradient(180deg,#302a1f,#1e1a14);color:#f3dfb0;font-size:11.5px;cursor:pointer"><i class="fa-solid fa-campground"></i> Привал отряда</button>` : ""}
            ${hasRations ? `<button type="button" data-vm-chat-rations="${advDays}" style="display:inline-flex;align-items:center;gap:5px;padding:4px 10px;border-radius:4px;border:1px solid #6b5b43;background:linear-gradient(180deg,#252830,#181a20);color:#dfd8c8;font-size:11.5px;cursor:pointer"><i class="fa-solid fa-bread-slice"></i> Списать пайки (${rationDays} дн.)</button>` : ""}
          </div>
        ` : "";
        const cardHeadTitle = isUnitMarch
          ? (threatStop ? `Марш прерван: ${escHtml(unitTarget.name)}` : `Марш войска завершён: ${escHtml(unitTarget.name)}`)
          : (threatStop ? "Поход прерван опасностью" : "Поход отряда завершён");
        await ChatMessage.create({
          speaker: { alias: "Карта Континента" },
          flags: { "vedmak-map": { lng: dest[0], lat: dest[1], label: destTitle, mapId } },
          content: `
            <div style="background:#181a20;border:1px solid #cfb074;border-radius:5px;padding:9px 11px;color:#e8e2d5">
              <div style="font-weight:700;color:#e8c06c;text-transform:uppercase;letter-spacing:0.05em;font-size:12.5px;margin-bottom:4px"><i class="fa-solid ${threatStop ? "fa-triangle-exclamation" : (isUnitMarch ? "fa-shield-halved" : "fa-person-hiking")}" style="margin-right:5px"></i>${cardHeadTitle}</div>
              <div style="font-size:13.5px;color:#f4ecda">${threatStop ? "Точка остановки" : "Пункт прибытия"}: <b>${escHtml(destTitle)}</b>${destRealm && destPlace ? ` <span style="color:#a8a192">(${escHtml(destRealm.ru)})</span>` : ""}</div>
              <div style="font-size:12px;color:#cfc8b8;margin-top:4px">Пройдено <b>${Math.round(marchedKm)} км</b> за <b>${marchedDays >= 1 ? `${Math.ceil(marchedDays)} дн.` : `${Math.max(1, Math.round(marchedDays * 24))} ч.`}</b> · ${escHtml(pace.label)} · ${escHtml(mod.seasonLabel)} (${escHtml(mod.weatherLabel)})</div>
              ${!isUnitMarch && movedCount ? `<div style="font-size:11px;color:#9d978a;margin-top:3px">Перемещено фишек отряда: ${movedCount}</div>` : ""}
              ${warnHtml}
              ${followChatBtns}
            </div>
          `
        });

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
        points = [];
        roadNames = [];
        marchTarget = null;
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
      fromPlaceId = (nearest && bestKm <= 55) ? nearest.id : "";
      toPlaceId = "";
      points = [[Number(fresh.lng), Number(fresh.lat)]];
      roadNames = [];
      lastJourney = null;
      syncGeometry();
      renderCard();
    },
    clear() {
      points = [];
      fromPlaceId = "";
      toPlaceId = "";
      roadNames = [];
      lastJourney = null;
      syncGeometry();
      renderCard();
    },
    addPoint(lng, lat) {
      // Прилипание к ближайшему видимому поселению в пределах 16 px
      const clickPx = map.project([lng, lat]);
      let snapped = [Number(lng.toFixed(4)), Number(lat.toFixed(4))];
      for (const p of getAllVisiblePlaces(ctx.mapId())) {
        const px = map.project([p.lng, p.lat]);
        if (Math.hypot(px.x - clickPx.x, px.y - clickPx.y) <= 16) {
          snapped = [p.lng, p.lat];
          break;
        }
      }
      points.push(snapped);
      roadNames = [];
      syncGeometry();
      renderCard();
    },
    routeBetween(aId, bId) {
      fromPlaceId = aId;
      toPlaceId = bId;
      active = true;
      ctx.onRulerToggled?.(true);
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
      if (pos) {
        let startId = "";
        let best = Infinity;
        for (const p of places) {
          if (p.personal || p.partyPin) continue;
          const d = haversineKm([pos.lng, pos.lat], [p.lng, p.lat]);
          if (d < best) { best = d; startId = p.id; }
        }
        if (startId && best <= 55 && targetPlaceId) {
          fromPlaceId = startId;
          toPlaceId = targetPlaceId;
          api.runAutoRoute();
          return;
        }
        fromPlaceId = "";
        toPlaceId = targetPlaceId || "";
        points = [[pos.lng, pos.lat], [Number(lng.toFixed(4)), Number(lat.toFixed(4))]];
        roadNames = [];
        syncGeometry();
        renderCard();
        return;
      }
      points = [[Number(lng.toFixed(4)), Number(lat.toFixed(4))]];
      roadNames = [];
      syncGeometry();
      renderCard();
    },
    runAutoRoute() {
      if (!fromPlaceId || !toPlaceId) {
        ui.notifications?.info?.("Выберите города «Откуда» и «Куда» для автомаршрута.");
        return;
      }
      const res = findRoute(fromPlaceId, toPlaceId, paceKey, ctx.mapId());
      if (!res) { renderCard(); return; }
      points = res.coords;
      roadNames = res.roadNames;
      syncGeometry();
      renderCard();
    },
    count: () => points.length,
    undo() {
      if (!points.length) return false;
      points.pop();
      roadNames = [];
      syncGeometry();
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
      ctx.onRulerToggled?.(true);
      syncGeometry();
      renderCard();
      framePlannedRoute(map, ctx.mapId());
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
      if (active) renderCard();
    }
  };

  return api;
}
