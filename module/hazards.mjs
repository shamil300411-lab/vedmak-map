/**
 * hazards.mjs — Очаги угроз и заказов ведущего (круговые зоны в км с геодезической окружностью,
 * категориями, уровнем угрозы, ссылкой на журнал и жёсткой изоляцией gmOnly от игроков).
 */

import { DEFAULT_MAP_ID, isGM, isVisibleToUser, sanitizeForUser, getViewPrefs } from "./store.mjs";
import { peekMapSlice, getStoreRevision } from "./store-core.mjs";
import { isPointFoggedForUser, getFogPlayerSig } from "./fog.mjs";
import { queryWarStateAt } from "./war-zones.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };
const hazardsSigByMap = new WeakMap();

export const HAZARD_CATEGORIES = {
  monster:   { label: "Логово чудовища",      color: "#c4472e", icon: "fa-skull" },
  contract:  { label: "Заказ ведьмаку",       color: "#cfb074", icon: "fa-scroll" },
  bandits:   { label: "Разбойники / засада",  color: "#9c4a2e", icon: "fa-mask" },
  war:       { label: "Зона боёв / набеги",   color: "#a83324", icon: "fa-fire" },
  scoiatael: { label: "Отряд скоя'таэлей",    color: "#578452", icon: "fa-leaf" },
  anomaly:   { label: "Магическая аномалия",  color: "#8761b5", icon: "fa-wand-magic-sparkles" },
  plague:    { label: "Мор / карантин",       color: "#778f42", icon: "fa-biohazard" },
  garrison:  { label: "Застава / патруль",    color: "#5c82a8", icon: "fa-shield-halved" }
};

/** Строит геодезический многоугольник круга радиусом radiusKm вокруг (lng, lat). */
function geodesicCircle(lng, lat, radiusKm, steps = 48) {
  const ring = [];
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  for (let i = 0; i <= steps; i++) {
    const a = (2 * Math.PI * i) / steps;
    ring.push([Number((lng + Math.cos(a) * dLng).toFixed(4)), Number((lat + Math.sin(a) * dLat).toFixed(4))]);
  }
  return [ring];
}

export function getVisibleHazards(mapId = DEFAULT_MAP_ID) {
  return peekMapSlice("hazards", mapId)
    .filter(h => isVisibleToUser(h) && !isPointFoggedForUser(h.lng, h.lat, mapId))
    .map(sanitizeForUser);
}

/** Эффективная опасность очага с учётом активной зоны фронта/войны под ним. */
export function getHazardEffectiveThreat(h, mapId = DEFAULT_MAP_ID) {
  const baseSkulls = Math.max(1, Math.min(5, Number(h?.skulls) || 3));
  if (!h || !Number.isFinite(Number(h.lng)) || !Number.isFinite(Number(h.lat))) {
    return { baseSkulls, boost: 0, effSkulls: baseSkulls, warState: null };
  }
  const warState = queryWarStateAt({ lng: Number(h.lng), lat: Number(h.lat), mapId });
  const boost = (warState?.active && warState.zones?.length > 0) ? Math.max(0, Number(warState.hazardThreatBoost) || 0) : 0;
  return {
    baseSkulls,
    boost,
    effSkulls: Math.min(5, baseSkulls + boost),
    warState: boost > 0 ? warState : null
  };
}

export function addHazardsLayers(map) {
  map.addSource("vm-src-hazards", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-hazards-pts", { type: "geojson", data: EMPTY_FC, maxzoom: 8 });

  map.addLayer({
    id: "vm-hazards-fill",
    type: "fill",
    source: "vm-src-hazards",
    layout: { visibility: "none" },
    paint: {
      "fill-color": ["get", "color"],
      "fill-opacity": ["case", ["==", ["get", "gmOnly"], 1], 0.14, 0.22]
    }
  });

  map.addLayer({
    id: "vm-hazards-ring",
    type: "line",
    source: "vm-src-hazards",
    layout: { visibility: "none" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["case", [">", ["get", "warBoost"], 0], 2.7, 2.0],
      "line-dasharray": [3, 2],
      "line-opacity": 0.9
    }
  });

  map.addLayer({
    id: "vm-hazards-label",
    type: "symbol",
    source: "vm-src-hazards-pts",
    layout: {
      visibility: "none",
      "text-field": ["get", "name"],
      "text-font": ["Witcher SC Bold"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.5, 10.5, 8, 13.5],
      "text-max-width": 11
    },
    paint: {
      "text-color": "#f6dfd4",
      "text-halo-color": "rgba(12, 8, 8, 0.92)",
      "text-halo-width": 1.6
    }
  });
}

export function refreshHazardsLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map || !map.getSource("vm-src-hazards")) return;
  const prefs = getViewPrefs();
  const visible = prefs.showHazards !== false;
  const sig = `${mapId}|${isGM() ? 1 : 0}|${visible ? 1 : 0}|${getStoreRevision("hazards")}|${getStoreRevision("warZones")}|${visible ? getFogPlayerSig(mapId) : ""}`;
  if (hazardsSigByMap.get(map) === sig) return;
  hazardsSigByMap.set(map, sig);
  const list = visible ? getVisibleHazards(mapId) : [];

  const polys = list.length ? {
    type: "FeatureCollection",
    features: list.map(h => {
      const cat = HAZARD_CATEGORIES[h.category] ?? HAZARD_CATEGORIES.monster;
      const eff = getHazardEffectiveThreat(h, mapId);
      return {
        type: "Feature",
        properties: {
          id: h.id,
          name: h.name,
          category: h.category,
          color: cat.color,
          warBoost: eff.boost,
          gmOnly: h.gmOnly ? 1 : 0
        },
        geometry: { type: "Polygon", coordinates: geodesicCircle(h.lng, h.lat, h.radiusKm) }
      };
    })
  } : EMPTY_FC;
  const pts = list.length ? {
    type: "FeatureCollection",
    features: list.map(h => {
      const eff = getHazardEffectiveThreat(h, mapId);
      const label = eff.boost > 0 ? `${h.name} [⚔ +${eff.boost}]` : h.name;
      return {
        type: "Feature",
        properties: { id: h.id, name: label, warBoost: eff.boost, gmOnly: h.gmOnly ? 1 : 0 },
        geometry: { type: "Point", coordinates: [h.lng, h.lat] }
      };
    })
  } : EMPTY_FC;

  map.getSource("vm-src-hazards").setData(polys);
  map.getSource("vm-src-hazards-pts").setData(pts);

  const vis = (visible && list.length > 0) ? "visible" : "none";
  for (const id of ["vm-hazards-fill", "vm-hazards-ring", "vm-hazards-label"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }
}
