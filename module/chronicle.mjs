/**
 * chronicle.mjs — Летопись кампании на карте:
 *  - Датированные отметки событий (автодата из календаря vedmak).
 *  - Опциональная золотая пунктирная нить маршрута отряда между событиями.
 *  - Полная изоляция gmOnly-записей от игроков.
 */

import { DEFAULT_MAP_ID, isGM, isVisibleToUser, getViewPrefs, onStoreChange } from "./store.mjs";
import { peekMapSlice, getStoreRevision } from "./store-core.mjs";
import { isPointFoggedForUser, getFogPlayerSig } from "./fog.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };
const chronicleSigByMap = new WeakMap();

export function getVisibleChronicle(mapId = DEFAULT_MAP_ID) {
  const gm = isGM();
  const fog = gm ? null : peekMapSlice("fog", mapId);
  const tokens = (!gm && fog?.enabled && fog.autoParty !== false) ? peekMapSlice("tokens", mapId) : null;
  return peekMapSlice("chronicle", mapId)
    .filter(ev => isVisibleToUser(ev) && (gm || !isPointFoggedForUser(Number(ev.lng), Number(ev.lat), mapId, fog, tokens)))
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

  const unsub = onStoreChange(key => {
    if ((key === "fog" || key === "tokens") && !isGM()) {
      refreshChronicleLayer(map, map._vmMapId || DEFAULT_MAP_ID);
    }
  });
  map.once("remove", unsub);
}

/** Разбить нить летописи на видимые игроку участки (скрывая отрезки, проходящие под туманом войны). */
function buildVisibleTrailFeatures(coords, mapId) {
  if (coords.length < 2) return [];
  const gm = isGM();
  const fog = gm ? null : peekMapSlice("fog", mapId);
  if (gm || !fog?.enabled) {
    return [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: coords } }];
  }
  const tokens = fog.autoParty !== false ? peekMapSlice("tokens", mapId) : null;
  const segmentHidden = (a, b) => {
    for (const t of [0.25, 0.5, 0.75]) {
      const lng = a[0] + (b[0] - a[0]) * t;
      const lat = a[1] + (b[1] - a[1]) * t;
      if (isPointFoggedForUser(lng, lat, mapId, fog, tokens)) return true;
    }
    return false;
  };
  const features = [];
  let cur = [coords[0]];
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    if (segmentHidden(a, b)) {
      if (cur.length >= 2) {
        features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: cur } });
      }
      cur = [b];
    } else {
      cur.push(b);
    }
  }
  if (cur.length >= 2) {
    features.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: cur } });
  }
  return features;
}

export function refreshChronicleLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map || !map.getSource("vm-src-chronicle-pts")) return;
  const prefs = getViewPrefs();
  const showPts = prefs.showChronicle !== false;
  const showTrail = prefs.showTrail !== false && showPts;
  const sig = `${mapId}|${isGM() ? 1 : 0}|${showPts ? 1 : 0}|${showTrail ? 1 : 0}|${getStoreRevision("chronicle")}|${showPts ? getFogPlayerSig(mapId) : ""}`;
  if (chronicleSigByMap.get(map) === sig) return;
  chronicleSigByMap.set(map, sig);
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
  const trailFeatures = showTrail ? buildVisibleTrailFeatures(trailCoords, mapId) : [];
  const trail = trailFeatures.length ? { type: "FeatureCollection", features: trailFeatures } : EMPTY_FC;

  map.getSource("vm-src-chronicle-pts").setData(pts);
  map.getSource("vm-src-chronicle-trail").setData(trail);

  const hasPts = showPts && list.length > 0;
  for (const id of ["vm-chronicle-pts", "vm-chronicle-lbl"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", hasPts ? "visible" : "none");
  }
  if (map.getLayer("vm-chronicle-trail")) {
    map.setLayoutProperty("vm-chronicle-trail", "visibility", (showTrail && trailFeatures.length > 0) ? "visible" : "none");
  }
}
