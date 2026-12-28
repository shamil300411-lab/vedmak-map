/**
 * kingdom.mjs — Живой стратегический слой системы «Ведьмак: НРИ» на карте Континента:
 *  - Сводные латунные плашки над поселениями (Семьи · Одобрение · Казна · Тревоги · Осада);
 *  - Изогнутые линии торговых караванов между поселениями с подписями грузов;
 *  - Алые осадные кольца вокруг осаждённых твердынь;
 *  - Автообновление при изменении актёров settlement / building / unit и при ходе недели.
 */

import {
  MOD_ID, DEFAULT_MAP_ID, isGM, isVisibleToUser, getViewPrefs, escHtml
} from "./store.mjs";
import { peekMapSlice } from "./store-core.mjs";
import { getAllVisiblePlaces } from "./places.mjs";
import { isPointFoggedForUser } from "./fog.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };
const kingdomMarkers = new Map();
const kingdomMarkerStates = new Map();

function normTitle(s) {
  return String(s ?? "").trim().toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ");
}

function summarizeSettlementActor(actor) {
  if (!actor || actor.type !== "settlement") return null;
  const viaBridge = game.vedmak?.continent?.getSettlementMapSummary?.(actor);
  if (viaBridge) return viaBridge;
  if (!isGM() && !actor.testUserPermission?.(game.user, "OBSERVER")) return null;
  const sys = actor.system ?? {};
  return {
    uuid: actor.uuid,
    name: actor.name,
    families: sys.families ?? 0,
    approval: sys.approval ?? 0,
    wealth: Math.round((Number(sys.wealth) || 0) * 10) / 10,
    control: sys.control ?? 0,
    militia: sys.militia ?? 0,
    siegeCount: sys.siege?.units?.length ?? 0,
    alerts: [],
    routes: (sys.routes ?? [])
      .filter(r => r.to && r.to !== actor.uuid && Number(r.qty) > 0)
      .map(r => ({ to: r.to, resource: r.resource, qty: Number(r.qty) }))
  };
}

/** Собирает все видимые поселения системы vedmak, сопоставленные с координатами на карте Континента. */
export function collectMappedSettlements(mapId = DEFAULT_MAP_ID) {
  const byUuid = new Map();
  const places = getAllVisiblePlaces(mapId).filter(p => !p.personal);
  const tokens = peekMapSlice("tokens", mapId).filter(isVisibleToUser);

  // 1. Явная привязка place.actorUuid -> Actor(settlement)
  for (const p of places) {
    if (!p.actorUuid) continue;
    if (isPointFoggedForUser(p.lng, p.lat, mapId)) continue;
    const actor = fromUuidSync(p.actorUuid);
    const summary = summarizeSettlementActor(actor);
    if (!summary) continue;
    byUuid.set(actor.uuid, {
      actor,
      summary,
      lng: Number(p.lng),
      lat: Number(p.lat),
      place: p,
      token: null
    });
  }

  // 2. Фишки актёров типа settlement на карте
  for (const t of tokens) {
    if (!t.actorUuid || byUuid.has(t.actorUuid)) continue;
    if (isPointFoggedForUser(t.lng, t.lat, mapId)) continue;
    const actor = fromUuidSync(t.actorUuid);
    const summary = summarizeSettlementActor(actor);
    if (!summary) continue;
    byUuid.set(actor.uuid, {
      actor,
      summary,
      lng: Number(t.lng),
      lat: Number(t.lat),
      place: null,
      token: t
    });
  }

  // 3. Автосопоставление по точному русскому названию города (например, Actor «Новиград» -> город Новиград)
  const placeByName = new Map();
  for (const p of places) {
    const key = normTitle(p.ru.replace(/\s*\([^)]*\)\s*/g, ""));
    if (key && !placeByName.has(key)) placeByName.set(key, p);
    const fullKey = normTitle(p.ru);
    if (fullKey && !placeByName.has(fullKey)) placeByName.set(fullKey, p);
  }

  for (const actor of (game.actors ?? [])) {
    if (actor.type !== "settlement" || byUuid.has(actor.uuid)) continue;
    const matchPlace = placeByName.get(normTitle(actor.name));
    if (!matchPlace) continue;
    if (isPointFoggedForUser(matchPlace.lng, matchPlace.lat, mapId)) continue;
    const summary = summarizeSettlementActor(actor);
    if (!summary) continue;
    byUuid.set(actor.uuid, {
      actor,
      summary,
      lng: Number(matchPlace.lng),
      lat: Number(matchPlace.lat),
      place: matchPlace,
      token: null
    });
  }

  return byUuid;
}

const ROMAN_RANKS = ["", "I", "II", "III", "IV", "V", "VI"];

function readEstateMapLink(actor) {
  const mf = actor?.flags?.[MOD_ID] ?? actor?.flags?.vedmak?.map ?? null;
  const vf = actor?.flags?.vedmak ?? null;
  const rawLng = mf?.lng ?? vf?.mapLng;
  const rawLat = mf?.lat ?? vf?.mapLat;
  const hasCoords = rawLng !== undefined && rawLng !== null && rawLng !== ""
    && rawLat !== undefined && rawLat !== null && rawLat !== ""
    && Number.isFinite(Number(rawLng)) && Number.isFinite(Number(rawLat));
  return {
    hasCoords,
    lng: hasCoords ? Number(rawLng) : NaN,
    lat: hasCoords ? Number(rawLat) : NaN,
    placeId: String(mf?.placeId ?? vf?.mapPlaceId ?? "").trim(),
    placeName: String(mf?.placeName ?? vf?.mapPlaceName ?? "").trim(),
    mapId: String(mf?.mapId ?? vf?.mapId ?? "").trim()
  };
}

/** Собирает владения (`Actor.estate`), привязанные к месту, фишке или координатам/флагу `vedmak-map`. */
export function collectMappedEstates(mapId = DEFAULT_MAP_ID) {
  const out = [];
  const places = getAllVisiblePlaces(mapId).filter(p => !p.personal);
  const tokens = peekMapSlice("tokens", mapId).filter(isVisibleToUser);
  const placeById = new Map(places.map(p => [p.id, p]));
  const placeByName = new Map();
  for (const p of places) {
    const key = normTitle(p.ru.replace(/\s*\([^)]*\)\s*/g, ""));
    if (key && !placeByName.has(key)) placeByName.set(key, p);
    const fullKey = normTitle(p.ru);
    if (fullKey && !placeByName.has(fullKey)) placeByName.set(fullKey, p);
  }

  for (const actor of (game.actors ?? [])) {
    if (actor.type !== "estate") continue;
    if (!isGM() && !actor.testUserPermission?.(game.user, "OBSERVER")) continue;

    let lng = NaN;
    let lat = NaN;
    let place = null;
    let token = null;

    const linkedPlace = places.find(p => p.actorUuid === actor.uuid);
    if (linkedPlace) {
      place = linkedPlace;
      lng = Number(linkedPlace.lng);
      lat = Number(linkedPlace.lat);
    } else {
      const linkedTok = tokens.find(t => t.actorUuid === actor.uuid);
      if (linkedTok) {
        token = linkedTok;
        lng = Number(linkedTok.lng);
        lat = Number(linkedTok.lat);
      } else {
        const link = readEstateMapLink(actor);
        if (!link.mapId || link.mapId === mapId) {
          if (link.hasCoords) {
            lng = link.lng;
            lat = link.lat;
          } else if (link.placeId && placeById.has(link.placeId)) {
            place = placeById.get(link.placeId);
            lng = Number(place.lng);
            lat = Number(place.lat);
          } else if (link.placeName && placeByName.has(normTitle(link.placeName))) {
            place = placeByName.get(normTitle(link.placeName));
            lng = Number(place.lng);
            lat = Number(place.lat);
          }
        }
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
          const matchPlace = placeByName.get(normTitle(actor.name));
          if (matchPlace) {
            place = matchPlace;
            lng = Number(matchPlace.lng);
            lat = Number(matchPlace.lat);
          }
        }
      }
    }

    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    if (isPointFoggedForUser(lng, lat, mapId)) continue;

    const d = actor.system?.derived ?? {};
    const rank = Math.max(1, Math.min(6, Number(d.rank) || 1));
    out.push({
      actor,
      lng,
      lat,
      place,
      token,
      rank,
      romanRank: ROMAN_RANKS[rank] || String(rank),
      tierLabel: d.tierCfg?.label || "Владение",
      sr: Number(d.sr) || 0,
      renown: Number(d.renownTotal) || 0,
      upkeep: Number(d.monthlyUpkeep) || 0,
      inDecay: Boolean(d.inDecay)
    });
  }
  return out;
}

/** Строит плавную квадратичную дугу караванного маршрута с боковым смещением (чтобы встречные пути не сливались). */
function buildCaravanArc(a, b, steps = 18) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1e-6;
  const offset = Math.min(0.55, Math.max(0.10, len * 0.14));
  const nx = -dy / len;
  const ny = dx / len;
  const cx = (a[0] + b[0]) * 0.5 + nx * offset;
  const cy = (a[1] + b[1]) * 0.5 + ny * offset;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * a[0] + 2 * u * t * cx + t * t * b[0],
      u * u * a[1] + 2 * u * t * cx + t * t * b[1]
    ]);
  }
  const mid = pts[Math.floor(steps / 2)];
  return { pts, mid };
}

export function clearKingdomMarkers() {
  for (const m of kingdomMarkers.values()) m.remove();
  kingdomMarkers.clear();
  kingdomMarkerStates.clear();
}

export function addKingdomLayers(map) {
  map.addSource("vm-src-kingdom", { type: "geojson", data: EMPTY_FC, maxzoom: 10 });

  map.addLayer({
    id: "vm-kingdom-siege-outer",
    type: "circle",
    source: "vm-src-kingdom",
    filter: ["==", ["get", "kind"], "siege"],
    layout: { visibility: "none" },
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 4, 15, 6, 26, 8, 38, 10, 58],
      "circle-color": "rgba(196, 52, 34, 0.16)",
      "circle-stroke-color": "#d94b32",
      "circle-stroke-width": 2.1,
      "circle-stroke-opacity": 0.88
    }
  });

  map.addLayer({
    id: "vm-kingdom-routes-glow",
    type: "line",
    source: "vm-src-kingdom",
    filter: ["==", ["get", "kind"], "caravan"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "rgba(10, 12, 16, 0.78)",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 3.2, 7, 5.2]
    }
  });

  map.addLayer({
    id: "vm-kingdom-routes-line",
    type: "line",
    source: "vm-src-kingdom",
    filter: ["==", ["get", "kind"], "caravan"],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#e5be6b",
      "line-width": ["interpolate", ["linear"], ["zoom"], 4, 1.5, 7, 2.5],
      "line-dasharray": [2.2, 1.4],
      "line-opacity": 0.9
    }
  });

  map.addLayer({
    id: "vm-kingdom-routes-label",
    type: "symbol",
    source: "vm-src-kingdom",
    filter: ["==", ["get", "kind"], "caravan-label"],
    minzoom: 4.7,
    layout: {
      visibility: "none",
      "text-field": ["get", "label"],
      "text-font": ["Witcher Serif Italic"],
      "text-size": ["interpolate", ["linear"], ["zoom"], 4.7, 10, 7, 12],
      "text-allow-overlap": false,
      "text-padding": 4
    },
    paint: {
      "text-color": "#f6e7c1",
      "text-halo-color": "rgba(12, 14, 18, 0.94)",
      "text-halo-width": 1.6
    }
  });
}

function setKingdomLayersVis(map, visible) {
  const vis = visible ? "visible" : "none";
  for (const id of ["vm-kingdom-siege-outer", "vm-kingdom-routes-glow", "vm-kingdom-routes-line", "vm-kingdom-routes-label"]) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
  }
}

export function refreshKingdomLayer(map, ctx) {
  if (!map) {
    clearKingdomMarkers();
    return;
  }
  const src = map.getSource("vm-src-kingdom");
  const prefs = getViewPrefs();
  if (prefs.showKingdom === false) {
    clearKingdomMarkers();
    src?.setData(EMPTY_FC);
    setKingdomLayersVis(map, false);
    return;
  }

  const mapId = ctx?.mapId?.() ?? DEFAULT_MAP_ID;
  const mapped = collectMappedSettlements(mapId);
  const mappedEstates = collectMappedEstates(mapId);
  const occupiedCoords = new Set();
  const seenKeys = new Set();
  const features = [];

  for (const entry of mapped.values()) {
    const { actor, summary, lng, lat, place, token } = entry;
    occupiedCoords.add(`${lng.toFixed(3)},${lat.toFixed(3)}`);

    if (summary.siegeCount > 0) {
      features.push({
        type: "Feature",
        properties: { kind: "siege", uuid: actor.uuid, siegeCount: summary.siegeCount },
        geometry: { type: "Point", coordinates: [lng, lat] }
      });
    }

    for (const r of summary.routes) {
      const dest = mapped.get(r.to);
      if (!dest) continue;
      const { pts, mid } = buildCaravanArc([lng, lat], [dest.lng, dest.lat]);
      features.push({
        type: "Feature",
        properties: { kind: "caravan", from: summary.name, to: dest.summary.name },
        geometry: { type: "LineString", coordinates: pts }
      });
      features.push({
        type: "Feature",
        properties: { kind: "caravan-label", label: `${r.resource} ×${r.qty} → ${dest.summary.name}` },
        geometry: { type: "Point", coordinates: mid }
      });
    }

    const key = actor.uuid;
    seenKeys.add(key);
    const hasSiege = summary.siegeCount > 0;
    const alertList = summary.alerts ?? [];
    const offsetY = place ? -34 : -30;
    const cls = `vm-kingdom-plate${hasSiege ? " is-siege" : (alertList.length ? " is-alert" : "")}`;
    const html = `
      <span class="vm-kp-stat"><i class="fa-solid fa-people-roof"></i>${summary.families}</span>
      <span class="vm-kp-stat"><i class="fa-solid fa-heart"></i>${summary.approval}</span>
      <span class="vm-kp-stat gold"><i class="fa-solid fa-coins"></i>${summary.wealth}</span>
      ${hasSiege
        ? `<span class="vm-kp-badge siege"><i class="fa-solid fa-fire"></i>${summary.siegeCount}</span>`
        : (alertList.length ? `<span class="vm-kp-badge alert"><i class="fa-solid fa-triangle-exclamation"></i>${alertList.length}</span>` : "")}
    `;
    const titleStr = [
      `Владение: ${summary.name}`,
      `Семьи: ${summary.families} · Одобрение: ${summary.approval}/10 · Казна: ${summary.wealth}`,
      `Контроль: ${summary.control} · Ополчение: ${summary.militia}`,
      hasSiege ? `В осаде (отрядов: ${summary.siegeCount})` : "",
      alertList.length ? `Тревоги: ${alertList.join("; ")}` : "",
      summary.routes.length ? `Караванов: ${summary.routes.length}` : "",
      "Клик — инспектор · Двойной клик — лист поселения"
    ].filter(Boolean).join("\n");
    const sig = `${cls}|${offsetY}|${summary.families}|${summary.approval}|${summary.wealth}|${summary.siegeCount}|${alertList.length}`;

    const existing = kingdomMarkerStates.get(key);
    if (existing && existing.map === map && existing.offsetY === offsetY) {
      existing.placeRef.current = place;
      existing.tokenRef.current = token;
      existing.actorRef.current = actor;
      existing.ctxRef.current = ctx;
      existing.marker.setLngLat([lng, lat]);
      const existEl = existing.marker.getElement();
      if (existEl) {
        if (existing.sig !== sig) {
          existEl.className = cls;
          existEl.innerHTML = html;
          existing.sig = sig;
        }
        existEl.title = titleStr;
      }
      continue;
    }

    if (existing) {
      existing.marker.remove();
      kingdomMarkers.delete(key);
      kingdomMarkerStates.delete(key);
    }

    const placeRef = { current: place };
    const tokenRef = { current: token };
    const actorRef = { current: actor };
    const ctxRef = { current: ctx };

    const el = document.createElement("div");
    el.className = cls;
    el.title = titleStr;
    el.innerHTML = html;

    el.addEventListener("click", e => {
      e.stopPropagation();
      const curPlace = placeRef.current;
      const curToken = tokenRef.current;
      const curActor = actorRef.current;
      const curCtx = ctxRef.current;
      if (curPlace && curCtx?.onSelectPlace) curCtx.onSelectPlace(curPlace);
      else if (curToken && curCtx?.onSelectToken) curCtx.onSelectToken({ ...curToken, name: curActor.name, img: curActor.img, kind: curActor.type, actor: curActor });
      else curActor.sheet?.render({ force: true });
    });
    el.addEventListener("dblclick", e => {
      e.stopPropagation();
      actorRef.current.sheet?.render({ force: true });
    });

    const marker = new window.maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, offsetY], subpixelPositioning: true })
      .setLngLat([lng, lat])
      .addTo(map);
    kingdomMarkers.set(key, marker);
    kingdomMarkerStates.set(key, { marker, map, offsetY, sig, placeRef, tokenRef, actorRef, ctxRef });
  }

  for (const est of mappedEstates) {
    const { actor, lng, lat, place, token, romanRank, tierLabel, sr, renown, upkeep, inDecay } = est;
    const key = `estate:${actor.uuid}`;
    seenKeys.add(key);
    const coordKey = `${lng.toFixed(3)},${lat.toFixed(3)}`;
    const offsetY = occupiedCoords.has(coordKey) ? -60 : (place ? -34 : (token ? -30 : -12));
    occupiedCoords.add(coordKey);

    const cls = `vm-kingdom-plate is-estate${inDecay ? " is-alert" : ""}`;
    const titleStr = [
      `Владение: ${actor.name}`,
      `${tierLabel} (Ранг ${romanRank})`,
      `РБ: ${sr} · ОИ: ${renown} · Содержание: ${upkeep} кр./мес.`,
      inDecay ? "В УПАДКЕ (3+ мес. без оплаты)" : "",
      "Клик — открыть лист владения"
    ].filter(Boolean).join("\n");
    const html = `
      <span class="vm-kp-stat gold"><i class="fa-solid fa-house-chimney"></i>${escHtml(actor.name)}</span>
      <span class="vm-kp-rank" title="${escHtml(tierLabel)}">${escHtml(romanRank)}</span>
      ${sr > 0 ? `<span class="vm-kp-stat" title="Рейтинг безопасности"><i class="fa-solid fa-shield-halved"></i>${sr}</span>` : ""}
      ${inDecay ? `<span class="vm-kp-badge alert" title="Владение в упадке"><i class="fa-solid fa-triangle-exclamation"></i></span>` : ""}
    `;
    const sig = `${cls}|${offsetY}|${actor.name}|${romanRank}|${sr}|${inDecay ? 1 : 0}`;

    const existing = kingdomMarkerStates.get(key);
    if (existing && existing.map === map && existing.offsetY === offsetY) {
      existing.actorRef.current = actor;
      existing.marker.setLngLat([lng, lat]);
      const existEl = existing.marker.getElement();
      if (existEl) {
        if (existing.sig !== sig) {
          existEl.className = cls;
          existEl.innerHTML = html;
          existing.sig = sig;
        }
        existEl.title = titleStr;
      }
      continue;
    }

    if (existing) {
      existing.marker.remove();
      kingdomMarkers.delete(key);
      kingdomMarkerStates.delete(key);
    }

    const actorRef = { current: actor };
    const el = document.createElement("div");
    el.className = cls;
    el.title = titleStr;
    el.innerHTML = html;
    el.addEventListener("click", e => {
      e.stopPropagation();
      actorRef.current.sheet?.render({ force: true });
    });

    const marker = new window.maplibregl.Marker({ element: el, anchor: "bottom", offset: [0, offsetY], subpixelPositioning: true })
      .setLngLat([lng, lat])
      .addTo(map);
    kingdomMarkers.set(key, marker);
    kingdomMarkerStates.set(key, { marker, map, offsetY, sig, actorRef });
  }

  for (const key of [...kingdomMarkers.keys()]) {
    if (!seenKeys.has(key)) {
      kingdomMarkers.get(key)?.remove();
      kingdomMarkers.delete(key);
      kingdomMarkerStates.delete(key);
    }
  }

  src?.setData(features.length ? { type: "FeatureCollection", features } : EMPTY_FC);
  setKingdomLayersVis(map, features.length > 0);
}

let hooksRegistered = false;
export function registerKingdomHooks(onRefresh) {
  if (hooksRegistered) return;
  hooksRegistered = true;
  let timer = null;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      onRefresh?.();
    }, 100);
  };
  const relevantActor = actor => ["settlement", "building", "unit", "estate"].includes(actor?.type);
  Hooks.on("createActor", a => { if (relevantActor(a)) schedule(); });
  Hooks.on("updateActor", a => { if (relevantActor(a)) schedule(); });
  Hooks.on("deleteActor", a => { if (relevantActor(a)) schedule(); });
  Hooks.on("updateSetting", s => {
    if (s?.key === "vedmak.councilTowns") schedule();
  });
}
