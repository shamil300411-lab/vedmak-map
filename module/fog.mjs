/**
 * fog.mjs — Интерактивный «Туман войны / Неизведанные земли» для экспедиций (Зеррикания, Корат, Офир или вся карта):
 *  - Рендерит мягкую клубящуюся пелену на HTML5 Canvas -> MapLibre image source (перекрывающиеся круги сливаются без артефактов!).
 *  - Ведущий видит карту сквозь полупрозрачную дымку (0.38), игроки видят плотный туман (0.97),
 *    а неразведанные города и очаги под туманом автоматически скрыты от игроков до открытия!
 */

import { DEFAULT_MAP_ID, isGM, getFogState, peekMapSlice, haversineKm } from "./store.mjs";
import { getStoreRevision } from "./store-core.mjs";

const FOG_BOUNDS = { west: -16.0, east: 20.0, north: 18.5, south: -22.5 };
const CW = 540;
const CH = 620;
const mapFogBounds = new Map();
const fogCanvasByMap = new WeakMap();
const fogCoordsSigByMap = new WeakMap();
const fogDrawSigByMap = new WeakMap();
let fogBaseCache = { key: "", canvas: null };

/** Зарегистрировать географические границы тумана войны для карты по её preset.bounds `[w, s, e, n]`. */
export function setFogBounds(mapId, bounds) {
  if (!mapId || !Array.isArray(bounds) || bounds.length < 4) return;
  const [w, s, e, n] = bounds.map(Number);
  if ([w, s, e, n].every(Number.isFinite) && e > w && n > s) {
    mapFogBounds.set(mapId, { west: w, south: s, east: e, north: n });
  }
}

function boundsForMap(mapId = DEFAULT_MAP_ID, map = null) {
  if (mapId && mapId !== DEFAULT_MAP_ID && mapFogBounds.has(mapId)) return mapFogBounds.get(mapId);
  const b = (mapId && mapId !== DEFAULT_MAP_ID)
    ? (map?._vmPresetBounds ?? map?.getStyle?.()?.sources?.["vm-tiles"]?.bounds)
    : null;
  if (Array.isArray(b) && b.length >= 4) {
    const [w, s, e, n] = b.map(Number);
    if ([w, s, e, n].every(Number.isFinite) && e > w && n > s) {
      return { west: w, south: s, east: e, north: n };
    }
  }
  return FOG_BOUNDS;
}

function projectCanvas(lng, lat, b = FOG_BOUNDS) {
  const x = ((lng - b.west) / (b.east - b.west)) * CW;
  const y = ((b.north - lat) / (b.north - b.south)) * CH;
  return [x, y];
}

function kmToCanvasRadii(lat, km, b = FOG_BOUNDS) {
  const dLat = km / 111.32;
  const cosLat = Math.max(0.25, Math.cos((lat * Math.PI) / 180));
  const dLng = km / (111.32 * cosLat);
  const rx = (dLng / (b.east - b.west)) * CW;
  const ry = (dLat / (b.north - b.south)) * CH;
  return [Math.max(3, rx), Math.max(3, ry)];
}

/** Базовая проверка: попадает ли точка в начальную маску пресета тумана (до кистей). */
function inPresetFog(preset, lng, lat, mapId = DEFAULT_MAP_ID) {
  if (preset === "all") return true;
  if (preset === "east_south" && mapId === DEFAULT_MAP_ID) {
    // Скрывает Пустыню Корат, Зерриканию, Хакланд, архипелаг Ханну и материк Офир
    if (lat < -13.55) return true;
    if (lng > 5.35 && lat < 16.8) return true;
  }
  return false;
}

/** Скрыта ли точка [lng, lat] туманом войны глазами игрока (без скидки на isGM — для защиты от спойлеров). */
export function isPointFoggedForPlayers(lng, lat, mapId = DEFAULT_MAP_ID, preFog = null, preTokens = null) {
  const st = preFog || peekMapSlice("fog", mapId);
  if (!st?.enabled) return false;

  let fogged = inPresetFog(st.preset, lng, lat, mapId);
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

/** Скрыта ли точка [lng, lat] туманом войны для текущего пользователя (для игроков скрывает метки под туманом). */
export function isPointFoggedForUser(lng, lat, mapId = DEFAULT_MAP_ID, preFog = null, preTokens = null) {
  if (isGM()) return false;
  return isPointFoggedForPlayers(lng, lat, mapId, preFog, preTokens);
}

function ensureFogCanvas(map) {
  let cv = fogCanvasByMap.get(map);
  if (!cv) {
    cv = document.createElement("canvas");
    cv.width = CW;
    cv.height = CH;
    fogCanvasByMap.set(map, cv);
    map?.once?.("remove", () => {
      fogCanvasByMap.delete(map);
      fogCoordsSigByMap.delete(map);
      fogDrawSigByMap.delete(map);
    });
  } else if (cv.width !== CW || cv.height !== CH) {
    cv.width = CW;
    cv.height = CH;
  }
  return cv;
}

function getFogBaseCanvas(mapId, preset, bounds) {
  const key = `${mapId}|${preset}|${bounds.west},${bounds.south},${bounds.east},${bounds.north}|${CW}x${CH}`;
  if (fogBaseCache.key === key && fogBaseCache.canvas) return fogBaseCache.canvas;

  const base = document.createElement("canvas");
  base.width = CW;
  base.height = CH;
  const g = base.getContext("2d");

  const fillFogRect = (x0, y0, w, h) => {
    const grad = g.createLinearGradient(x0, y0, x0 + w, y0 + h);
    grad.addColorStop(0, "rgba(18, 21, 26, 0.98)");
    grad.addColorStop(0.5, "rgba(25, 27, 31, 0.98)");
    grad.addColorStop(1, "rgba(16, 19, 24, 0.98)");
    g.fillStyle = grad;
    g.fillRect(x0, y0, w, h);
  };

  if (preset === "all") {
    fillFogRect(0, 0, CW, CH);
  } else if (preset === "east_south" && mapId === DEFAULT_MAP_ID) {
    const [xEast] = projectCanvas(5.35, 0, bounds);
    const [, ySouth] = projectCanvas(0, -13.55, bounds);
    fillFogRect(xEast, 0, CW - xEast, CH);
    fillFogRect(0, ySouth, CW, CH - ySouth);
    // Мягкая растушёванная кромка вдоль границы неисследованных земель
    g.filter = "blur(10px)";
    fillFogRect(xEast - 8, 0, 18, CH);
    fillFogRect(0, ySouth - 8, CW, 18);
    g.filter = "none";
  }

  // Деликатная клубящаяся текстура старой карты / облаков поверх тумана (запекается 1 раз)
  g.save();
  g.globalCompositeOperation = "source-atop";
  for (let i = 0; i < 48; i++) {
    const cx = ((i * 137) % CW);
    const cy = ((i * 251 + 43) % CH);
    const r = 38 + (i % 5) * 18;
    const rg = g.createRadialGradient(cx, cy, 4, cx, cy, r);
    rg.addColorStop(0, i % 2 === 0 ? "rgba(62, 58, 50, 0.18)" : "rgba(10, 12, 16, 0.22)");
    rg.addColorStop(1, "rgba(0, 0, 0, 0)");
    g.fillStyle = rg;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  fogBaseCache = { key, canvas: base };
  return base;
}

function partyFogCoordsSig(mapId, st) {
  if (!st?.enabled || st.autoParty === false) return "";
  const toks = peekMapSlice("tokens", mapId);
  let sig = "";
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.party && !t.gmOnly) sig += `${t.lng},${t.lat};`;
  }
  return sig;
}

export function getFogPlayerSig(mapId = DEFAULT_MAP_ID) {
  if (isGM()) return "";
  const st = getFogState(mapId);
  if (!st?.enabled) return "0";
  return `1|${getStoreRevision("fog")}|${st.preset}|${st.autoParty ? 1 : 0}|${st.partyRadiusKm}|${partyFogCoordsSig(mapId, st)}`;
}

function drawFogToCanvas(cv, mapId = DEFAULT_MAP_ID, bounds = boundsForMap(mapId)) {
  const st = getFogState(mapId);
  const g = cv.getContext("2d");
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;
  g.filter = "none";
  g.clearRect(0, 0, CW, CH);

  if (!st.enabled) return;

  // 1. Кэшированная база тумана + облаков (без повторного blur(10px) и 48 радиальных градиентов)
  g.drawImage(getFogBaseCanvas(mapId, st.preset, bounds), 0, 0);

  // 2. Кисти открытия / скрытия ведущего
  const applyCircle = (lng, lat, radiusKm, action) => {
    const [cx, cy] = projectCanvas(lng, lat, bounds);
    const [rx, ry] = kmToCanvasRadii(lat, radiusKm, bounds);
    g.save();
    g.translate(cx, cy);
    g.scale(rx, ry);
    const rg = g.createRadialGradient(0, 0, 0.35, 0, 0, 1.08);
    if (action === "reveal") {
      g.globalCompositeOperation = "destination-out";
      rg.addColorStop(0, "rgba(0,0,0,1)");
      rg.addColorStop(0.72, "rgba(0,0,0,0.92)");
      rg.addColorStop(1, "rgba(0,0,0,0)");
    } else {
      g.globalCompositeOperation = "source-over";
      rg.addColorStop(0, "rgba(20, 22, 27, 0.98)");
      rg.addColorStop(0.76, "rgba(20, 22, 27, 0.90)");
      rg.addColorStop(1, "rgba(20, 22, 27, 0)");
    }
    g.fillStyle = rg;
    g.beginPath();
    g.arc(0, 0, 1.08, 0, Math.PI * 2);
    g.fill();
    g.restore();
  };

  for (const c of (st.circles ?? [])) {
    applyCircle(Number(c.lng), Number(c.lat), Number(c.radiusKm || 140), c.action || "reveal");
  }

  // 3. Автооткрытие вокруг фишек отряда игроков (peekMapSlice — без deepClone!)
  if (st.autoParty !== false) {
    const pr = Number(st.partyRadiusKm || 140);
    const toks = peekMapSlice("tokens", mapId);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.party && !t.gmOnly) applyCircle(Number(t.lng), Number(t.lat), pr, "reveal");
    }
  }
}

export function addFogLayers(map, bounds = null) {
  const b = Array.isArray(bounds) && bounds.length >= 4
    ? { west: Number(bounds[0]), south: Number(bounds[1]), east: Number(bounds[2]), north: Number(bounds[3]) }
    : boundsForMap(map?._vmMapId ?? DEFAULT_MAP_ID, map);
  const coords = [
    [b.west, b.north],
    [b.east, b.north],
    [b.east, b.south],
    [b.west, b.south]
  ];
  const cv = ensureFogCanvas(map);
  fogCoordsSigByMap.set(map, `${b.west},${b.south},${b.east},${b.north}`);
  map.addSource("vm-src-fog", {
    type: "canvas",
    canvas: cv,
    coordinates: coords,
    animate: false
  });
  map.addLayer({
    id: "vm-fog-layer",
    type: "raster",
    source: "vm-src-fog",
    layout: { visibility: "none" },
    paint: {
      "raster-opacity": isGM() ? 0.40 : 0.97,
      "raster-fade-duration": 0
    }
  });
}

export function refreshFogLayer(map, mapId = DEFAULT_MAP_ID) {
  if (!map) return;
  const src = map.getSource("vm-src-fog");
  if (!src) return;
  const st = getFogState(mapId);
  if (map.getLayer("vm-fog-layer")) {
    map.setLayoutProperty("vm-fog-layer", "visibility", st.enabled ? "visible" : "none");
    map.setPaintProperty("vm-fog-layer", "raster-opacity", isGM() ? 0.40 : 0.97);
  }
  if (st.enabled) {
    const b = boundsForMap(mapId, map);
    const sig = `${b.west},${b.south},${b.east},${b.north}`;
    const drawSig = `${mapId}|${st.preset}|${st.autoParty ? 1 : 0}|${st.partyRadiusKm}|${getStoreRevision("fog")}|${sig}|${partyFogCoordsSig(mapId, st)}`;
    if (fogDrawSigByMap.get(map) === drawSig) return;
    fogDrawSigByMap.set(map, drawSig);
    const cv = src.getCanvas?.() || ensureFogCanvas(map);
    drawFogToCanvas(cv, mapId, b);
    if (fogCoordsSigByMap.get(map) !== sig && typeof src.setCoordinates === "function") {
      fogCoordsSigByMap.set(map, sig);
      src.setCoordinates([[b.west, b.north], [b.east, b.north], [b.east, b.south], [b.west, b.south]]);
    }
    if (typeof src.play === "function" && typeof src.pause === "function") {
      src.play();
      if (src.tiles && Object.keys(src.tiles).length > 0) {
        src.pause();
      } else {
        map.once("render", () => { try { src.pause(); } catch {} });
      }
    }
    map.triggerRepaint?.();
  } else {
    fogDrawSigByMap.delete(map);
  }
}
