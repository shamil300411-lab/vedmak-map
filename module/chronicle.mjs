/**
 * chronicle.mjs — Летопись кампании на карте:
 *  - Датированные отметки событий (автодата из календаря vedmak).
 *  - Опциональная золотая пунктирная нить маршрута отряда между событиями.
 *  - Полная изоляция gmOnly-записей от игроков.
 */

import { DEFAULT_MAP_ID, isVisibleToUser, getViewPrefs } from "./store.mjs";
import { peekMapSlice } from "./store-core.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };

export function getVisibleChronicle(mapId = DEFAULT_MAP_ID) {
  return peekMapSlice("chronicle", mapId)
    .filter(isVisibleToUser)
    .sort((a, b) => (a.worldTime ?? 0) - (b.worldTime ?? 0));
}

export function addChronicleLayers(map) {
  map.addSource("vm-src-chronicle-trail", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });
  map.addSource("vm-src-chronicle-pts", { type: "geojson", data: EMPTY_FC, maxzoom: 8 });

  map.addLayer({
    id: "vm-chronicle-trail",
    type: "line",
    source: "vm-src-chronicle-trail",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#e0b868",
      "line-width": 2.4,
      "line-dasharray": [2.5, 2.5],
      "line-opacity": 0.85
    }
  });

  map.addLayer({
    id: "vm-chronicle-pts",
    type: "circle",
    source: "vm-src-chronicle-pts",
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 5.5, 8, 8],
      "circle-color": ["case", ["==", ["get", "gmOnly"], 1], "#7d352a", "#c9a45c"],
      "circle-stroke-color": "#121318",
      "circle-stroke-width": 2
    }
  });

  map.addLayer({
    id: "vm-chronicle-lbl",
    type: "symbol",
    source: "vm-src-chronicle-pts",
    minzoom: 4.8,
    layout: {
      visibility: "none",
      "text-field": ["concat", ["get", "dateLabel"], " · ", ["get", "title"]],
      "text-font": ["Witcher Serif Italic"],
      "text-anchor": "bottom",
      "text-offset": [0, -0.7],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.8, 10.5, 8, 13],
      "text-max-width": 13
    },
    paint: {
      "text-color": "#f3dda8",
      "text-halo-color": "rgba(10, 12, 16, 0.92)",
      "text-halo-width": 1.5
    }
  });
}

export function refreshChronicleLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map || !map.getSource("vm-src-chronicle-pts")) return;
  const prefs = getViewPrefs();
  const showPts = prefs.showChronicle !== false;
  const showTrail = prefs.showTrail !== false && showPts;
  const list = showPts ? getVisibleChronicle(mapId) : [];

  const pts = list.length ? {
    type: "FeatureCollection",
    features: list.map((ev, idx) => ({
      type: "Feature",
      properties: {
        id: ev.id,
        idx: idx + 1,
        title: ev.title,
        dateLabel: ev.dateLabel || "",
        gmOnly: ev.gmOnly ? 1 : 0
      },
      geometry: { type: "Point", coordinates: [Number(ev.lng), Number(ev.lat)] }
    }))
  } : EMPTY_FC;

  const trailCoords = showTrail ? list.filter(ev => ev.showInTrail !== false).map(ev => [Number(ev.lng), Number(ev.lat)]) : [];
  const trail = trailCoords.length >= 2
    ? { type: "FeatureCollection", features: [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: trailCoords } }] }
    : EMPTY_FC;

  map.getSource("vm-src-chronicle-pts").setData(pts);
  map.getSource("vm-src-chronicle-trail").setData(trail);

  const hasPts = showPts && list.length > 0;
  for (const id of ["vm-chronicle-pts", "vm-chronicle-lbl"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", hasPts ? "visible" : "none");
  }
  if (map.getLayer("vm-chronicle-trail")) {
    map.setLayoutProperty("vm-chronicle-trail", "visibility", (showTrail && trailCoords.length >= 2) ? "visible" : "none");
  }
}
