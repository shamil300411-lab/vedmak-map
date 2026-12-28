/**
 * main-style.mjs — Сборка стиля MapLibre GL, 3D-рельеф и атмосфера/небо (Rust-WASM DEM),
 * пресет Континента, протокол локальных PBF-глифов и ленивая загрузка MapLibre из .gz + IndexedDB.
 */

import { MOD_PATH, DEFAULT_MAP_ID, getViewPrefs, vedmakDate, vedmakWeather } from "./store.mjs";
import { resolveEffectiveAtmosphere } from "./atmosphere.mjs";
import { currentForestTileTemplate } from "./forest-layer.mjs";
import {
  currentGroundTileTemplate, currentReliefTileTemplate, currentDemTileTemplate
} from "./tile-stream.mjs";
import { fetchCachedGzipBuffer, fetchCachedBuffer, loadGlyphPack } from "./asset-cache.mjs";

let glyphProtocolRegistered = false;

/** Динамическое небо и воздушная перспектива 3D-режима по времени суток и погоде. */
const SKY_3D = {
  dawn:   { sky: "#2c3f56", horizon: "#cfa17a", fog: "#8f8b85", fogGround: 0.28, skyBlend: 0.74, fogBlend: 0.80 },
  day:    { sky: "#2b4256", horizon: "#b9b7a2", fog: "#8f9a93", fogGround: 0.24, skyBlend: 0.72, fogBlend: 0.78 },
  autumn: { sky: "#33404c", horizon: "#b8a888", fog: "#8e8a78", fogGround: 0.24, skyBlend: 0.72, fogBlend: 0.78 },
  winter: { sky: "#3a4a5a", horizon: "#c8ced2", fog: "#a3abb0", fogGround: 0.23, skyBlend: 0.72, fogBlend: 0.78 },
  dusk:   { sky: "#24233b", horizon: "#c47e5a", fog: "#6e5c5d", fogGround: 0.26, skyBlend: 0.74, fogBlend: 0.80 },
  night:  { sky: "#0b1220", horizon: "#253244", fog: "#192330", fogGround: 0.30, skyBlend: 0.70, fogBlend: 0.82 }
};

const WEATHER_3D_MOD = {
  clear:    { sky: null,      horizon: null,      fog: null,      t: 0.00, fogAdd: 0.00, atmoBoost: 0.00 },
  leaves:   { sky: "#393e46", horizon: "#bfa17b", fog: "#90846f", t: 0.22, fogAdd: 0.02, atmoBoost: 0.02 },
  wind:     { sky: "#324352", horizon: "#a8b2b6", fog: "#839095", t: 0.28, fogAdd: 0.05, atmoBoost: 0.04 },
  cloudy:   { sky: "#3f4b56", horizon: "#9ea7ac", fog: "#808c90", t: 0.48, fogAdd: 0.07, atmoBoost: 0.05 },
  fog:      { sky: "#68767b", horizon: "#b5bdbb", fog: "#9ba7a5", t: 0.72, fogAdd: 0.24, atmoBoost: 0.14 },
  drizzle:  { sky: "#3b4752", horizon: "#8c979c", fog: "#738188", t: 0.58, fogAdd: 0.13, atmoBoost: 0.09 },
  rain:     { sky: "#2e3945", horizon: "#79858c", fog: "#637079", t: 0.70, fogAdd: 0.17, atmoBoost: 0.12 },
  storm:    { sky: "#151c29", horizon: "#424d5c", fog: "#323d4a", t: 0.82, fogAdd: 0.20, atmoBoost: 0.15 },
  snow:     { sky: "#5c6e7d", horizon: "#c2cdd4", fog: "#a7b4bc", t: 0.64, fogAdd: 0.16, atmoBoost: 0.11 },
  blizzard: { sky: "#6c7c88", horizon: "#ccd6dc", fog: "#b4c1c8", t: 0.82, fogAdd: 0.26, atmoBoost: 0.18 }
};

function mixHexColor(a, b, t) {
  if (!b || t <= 0.001) return a;
  if (t >= 0.999) return b;
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round(((pa >> 16) & 255) * (1 - t) + ((pb >> 16) & 255) * t);
  const g = Math.round(((pa >> 8) & 255) * (1 - t) + ((pb >> 8) & 255) * t);
  const bl = Math.round((pa & 255) * (1 - t) + (pb & 255) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

function darkenHex(hex, mult) {
  const p = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.round(((p >> 16) & 255) * mult));
  const g = Math.min(255, Math.round(((p >> 8) & 255) * mult));
  const b = Math.min(255, Math.round((p & 255) * mult));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

// Адаптивный масштаб 3D-рельефа по зуму: выразительные панорамы хребтов вдали (~3.05x) и естественные
// незаострённые холмы рядом с городами и причалами вблизи (~1.75x на z=9+).
function terrainExaggerationForZoom(z) {
  const zc = Math.max(4, Math.min(10, Number(z) || 6));
  let ex;
  if (zc <= 5.5) ex = 3.05;
  else if (zc <= 7.2) ex = 3.05 - ((zc - 5.5) / 1.7) * 0.40;
  else if (zc <= 9.0) ex = 2.65 - ((zc - 7.2) / 1.8) * 0.90;
  else ex = 1.75;
  return Math.round(ex * 20) / 20;
}

/** Контроллер 3D-рельефа и атмосферного неба (MapLibre setTerrain + setSky) с ленивым cloud-shadows.mjs. */
export function createTerrain3DController(getCloudShadows, ensureCloudShadows = null) {
  let lastTerrainEx = 0;
  let terrainZoomBoundMap = null;
  let lastSkyKey = "day";
  let lastWeatherKey = "clear";

  function refresh3DAtmo(m) {
    if (!m || !m.getTerrain?.()) return;
    const mode = resolveEffectiveAtmosphere();
    const pref = getViewPrefs().atmosphere || "auto";
    const d = vedmakDate();
    const wKey = vedmakWeather()?.key || "clear";
    // В режиме Авто различаем ранний рассвет (05:00–07:59) и вечерний закат
    const skyKey = (pref === "auto" && mode === "dusk" && d.hour >= 5 && d.hour < 8) ? "dawn" : mode;
    lastSkyKey = skyKey;
    lastWeatherKey = wKey;
    const base = SKY_3D[skyKey] ?? SKY_3D.day;
    const wm = WEATHER_3D_MOD[wKey] ?? WEATHER_3D_MOD.clear;
    const isNight = skyKey === "night";
    const isDuskOrDawn = skyKey === "dusk" || skyKey === "dawn";
    const lightMul = isNight ? 0.34 : (isDuskOrDawn ? 0.78 : 1.0);
    const t = wm.t * (isNight ? 0.65 : 1.0);
    const skyCol = wm.sky ? mixHexColor(base.sky, darkenHex(wm.sky, lightMul), t) : base.sky;
    const horCol = wm.horizon ? mixHexColor(base.horizon, darkenHex(wm.horizon, lightMul), t) : base.horizon;
    const fogCol = wm.fog ? mixHexColor(base.fog, darkenHex(wm.fog, lightMul), t) : base.fog;
    const fogGround = Math.min(0.62, base.fogGround + wm.fogAdd);
    const b4 = Math.min(0.96, 0.85 + wm.atmoBoost * 0.5);
    const b7 = Math.min(0.84, 0.55 + wm.atmoBoost);
    const b10 = Math.min(0.64, 0.30 + wm.atmoBoost * 0.9);
    try {
      m.setSky?.({
        "sky-color": skyCol,
        "horizon-color": horCol,
        "fog-color": fogCol,
        "sky-horizon-blend": base.skyBlend,
        "horizon-fog-blend": base.fogBlend,
        "fog-ground-blend": fogGround,
        "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 4, b4, 7, b7, 10, b10]
      });
    } catch (err) {
      console.warn("vedmak-map | 3D sky failed:", err);
    }
    getCloudShadows?.()?.setMode?.(skyKey, wKey);
  }

  function sync3DExaggeration(m, minDelta = 0.10) {
    if (!m || !m.getTerrain?.()) return;
    const ex = terrainExaggerationForZoom(m.getZoom?.() ?? 6);
    if (Math.abs(ex - lastTerrainEx) < minDelta) return;
    lastTerrainEx = ex;
    try {
      m.setTerrain({ source: "vm-dem-src", exaggeration: ex });
    } catch { /* стиль перезагружается */ }
  }

  function apply3DTerrain(m, on, animate = true) {
    if (!m || !m.getSource?.("vm-dem-src")) return;
    try {
      if (on) {
        const ex = terrainExaggerationForZoom(m.getZoom?.() ?? 6);
        lastTerrainEx = ex;
        m.setTerrain({ source: "vm-dem-src", exaggeration: ex });
        if (terrainZoomBoundMap !== m) {
          terrainZoomBoundMap = m;
          m.on("zoom", () => sync3DExaggeration(m, 0.14));
          m.on("zoomend", () => sync3DExaggeration(m, 0.04));
        }
        refresh3DAtmo(m);
        const existingCs = getCloudShadows?.();
        if (existingCs) {
          existingCs.setMode?.(lastSkyKey, lastWeatherKey);
          existingCs.setEnabled?.(true);
        } else if (typeof ensureCloudShadows === "function") {
          Promise.resolve(ensureCloudShadows(m)).then(cs => {
            if (!cs || !m.getTerrain?.()) return;
            cs.setMode?.(lastSkyKey, lastWeatherKey);
            cs.setEnabled?.(true);
          }).catch(() => {});
        }
        if (m.getPitch() < 20) m.easeTo({ pitch: 52, duration: animate ? 900 : 0 });
      } else {
        lastTerrainEx = 0;
        m.setTerrain(null);
        getCloudShadows?.()?.setEnabled?.(false);
        if (m.getPitch() > 0.5) m.easeTo({ pitch: 0, duration: animate ? 600 : 0 });
      }
    } catch (err) {
      console.warn("vedmak-map | 3D terrain toggle failed:", err);
    }
  }

  return { refresh3DAtmo, apply3DTerrain };
}

export function registerGlyphProtocol(lib) {
  if (glyphProtocolRegistered || !lib?.addProtocol) return;
  glyphProtocolRegistered = true;
  lib.addProtocol("vmglyph", async (params) => {
    const clean = params.url.replace(/^vmglyph:\/\//, "").split("?")[0];
    const slash = clean.lastIndexOf("/");
    const fontstack = decodeURIComponent(clean.slice(0, slash));
    const range = clean.slice(slash + 1).replace(/\.pbf$/i, "");
    const pack = await loadGlyphPack();
    const hit = pack?.get(`${fontstack}/${range}`);
    if (hit) {
      const data = hit.buf ? hit.buf.slice(hit.off, hit.off + hit.len) : hit.slice(0);
      return { data };
    }
    const buf = await fetchCachedBuffer(
      `${MOD_PATH}/assets/glyphs/${encodeURIComponent(fontstack)}/${range}.pbf`,
      { contentType: "application/x-protobuf", priority: "high" }
    );
    if (buf) return { data: buf.slice(0) };
    return { data: new ArrayBuffer(0) };
  });
}

export const CONTINENT_PRESET = {
  id: DEFAULT_MAP_ID,
  title: "Континент (1272)",
  subtitle: "Север · Скеллиге · Нильфгаард · Корат · Зеррикания · Офир",
  bounds: [-14.0, -21.0, 18.0, 18.8],
  maxBounds: [-14.05, -21.0, 18.0, 18.6],
  center: [-1.8, 7.6],
  zoom: 5.0,
  minZoom: 4.0,
  maxZoom: 10.0,
  tileMaxZoom: 8,
  scaleUnit: "km",
  layeredForest: true,
  tilesUrl: `${MOD_PATH}/assets/maps/continent-ground/{z}/{x}/{y}.webp`
};

export function computeMapPixelRatio() {
  // На Retina/HiDPI сохраняем нативный DPR (до 2.25), а на 1080p/1440p (dpr=1) берём 1.5 вместо 2.0:
  // при тайлах 512×512 текст и штампы остаются чёткими, а площадь фрагментных шейдеров падает на ~44%.
  return Math.min(2.25, Math.max(window.devicePixelRatio || 1, 1.5));
}

/**
 * Рамки тумана у края листа: N вложенных многоугольников «край листа минус волнистая внутренняя кромка на глубине d_k».
 * Точка на расстоянии x от края накрыта всеми рамками глубже x, их прозрачности подобраны так, что вместе дают
 * плотность ≈0.985·(1 − x/D)^1.6 — у самого края почти сплошная дымка, к середине листа сходит на нет.
 */
export function sheetMistFrames([w, s, e, n], N = 24, maxD = 1.8) {
  const W = Math.abs(e - w), H = Math.abs(n - s);
  const minSpan = Math.min(W, H);
  if (!(minSpan > 0)) return [];
  const D = Math.min(maxD, minSpan * 0.08);
  const wave = p => 1 + 0.22 * Math.sin(p * 0.9 + 1.3) + 0.12 * Math.sin(p * 2.3 + 0.4);
  const STEP = Math.min(0.25, minSpan / 20);
  const innerRing = d => {
    const pts = [];
    const side = (x0, y0, x1, y1, p0, horiz, inward) => {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const k = Math.max(1, Math.ceil(len / STEP));
      for (let i = 0; i < k; i++) {
        const t = i / k;
        const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        const off = d * wave(p0 + (horiz ? Math.abs(x - x0) : Math.abs(y - y0)));
        pts.push(horiz ? [x, y + inward * off] : [x + inward * off, y]);
      }
    };
    // Против часовой стрелки: юг (запад→восток), восток (юг→север), север (восток→запад), запад (север→юг).
    side(w + d * wave(0), s, e - d * wave(W), s, d * wave(0), true, 1);
    side(e, s + d * wave(W), e, n - d * wave(W + H), W + d * wave(W), false, -1);
    side(e - d * wave(W + H), n, w + d * wave(2 * W + H), n, W + H + d * wave(W + H), true, -1);
    side(w, n - d * wave(2 * W + H), w, s + d * wave(0), 2 * W + H + d * wave(2 * W + H), false, 1);
    pts.push(pts[0]);
    return pts.reverse();
  };
  const outer = [[w, s], [e, s], [e, n], [w, n], [w, s]];
  const target = k => (k >= N ? 0 : 0.985 * Math.pow(1 - (k + 0.3) / N, 1.6));
  const out = [];
  for (let k = 0; k < N; k++) {
    const a = 1 - (1 - target(k)) / (1 - target(k + 1));
    out.push({ type: "Feature", properties: { a: +a.toFixed(4) }, geometry: { type: "Polygon", coordinates: [outer, innerRing(D * (k + 1) / N)] } });
  }
  return out;
}

const sheetMistDataUrlCache = new Map();

/**
 * Запекает 24 волнистых кадра тумана края листа 1 раз в 512×640 PNG data URL (< 2 мс):
 * 0 триангуляций earcut на 12 000 вершин и 1× заливка вместо 24× overdraw каждый кадр!
 */
function bakeSheetMistDataUrl(bounds, color = "#7b878e", N = 24, maxD = 1.8) {
  const key = `${bounds.join(",")}|${color}|${N}|${maxD}`;
  if (sheetMistDataUrlCache.has(key)) return sheetMistDataUrlCache.get(key);
  const [w, s, e, n] = bounds;
  const CW = 512, CH = 640;
  const cv = document.createElement("canvas");
  cv.width = CW;
  cv.height = CH;
  const ctx = cv.getContext("2d");
  if (!ctx) return null;

  const mercY = lat => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const myN = mercY(n);
  const myS = mercY(s);
  const mySpan = (myN - myS) || 1;
  const lonSpan = (e - w) || 1;
  const toX = lng => ((lng - w) / lonSpan) * CW;
  const toY = lat => ((myN - mercY(lat)) / mySpan) * CH;

  const frames = sheetMistFrames(bounds, N, maxD);
  ctx.fillStyle = color;
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const hole = f.geometry.coordinates[1];
    ctx.globalAlpha = f.properties.a;
    ctx.beginPath();
    ctx.rect(0, 0, CW, CH);
    for (let j = 0; j < hole.length; j++) {
      const px = toX(hole[j][0]);
      const py = toY(hole[j][1]);
      if (j === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill("evenodd");
  }
  const url = cv.toDataURL("image/png");
  cv.width = 0;
  cv.height = 0;
  sheetMistDataUrlCache.set(key, url);
  return url;
}

export function buildMapStyle(preset) {
  const base = window.location.origin + window.location.pathname.replace(/\/[^/]*$/, "/");
  const abs = rel => (rel.startsWith("http") || rel.startsWith("/") ? rel : `${base}${rel}`);
  const groundTileUrl = preset.id === DEFAULT_MAP_ID ? currentGroundTileTemplate() : abs(preset.tilesUrl);
  const rasterMinZoom = Math.floor(preset.minZoom);
  const rasterMaxZoom = Math.floor(preset.tileMaxZoom ?? preset.maxZoom);
  const sources = {
    "vm-tiles": {
      type: "raster",
      tiles: [groundTileUrl],
      tileSize: preset.id === DEFAULT_MAP_ID ? 512 : 256,
      minzoom: rasterMinZoom,
      maxzoom: preset.id === DEFAULT_MAP_ID ? Math.max(rasterMaxZoom, 9) : rasterMaxZoom,
      bounds: preset.bounds
    }
  };
  const layers = [
    { id: "vm-ocean-bg", type: "background", paint: { "background-color": "#0d1b28" } },
    {
      id: "vm-terrain",
      type: "raster",
      source: "vm-tiles",
      paint: { "raster-resampling": "linear", "raster-fade-duration": 0 }
    }
  ];
  if (preset.id === DEFAULT_MAP_ID) {
    sources["vm-dem-src"] = {
      type: "raster-dem",
      tiles: [currentDemTileTemplate()],
      encoding: "terrarium",
      tileSize: 256,
      minzoom: 3,
      maxzoom: 7,
      bounds: preset.bounds
    };
    sources["vm-relief-src"] = {
      type: "raster",
      tiles: [currentReliefTileTemplate()],
      tileSize: 512,
      minzoom: rasterMinZoom,
      maxzoom: Math.max(rasterMaxZoom, 9),
      bounds: preset.bounds
    };
    layers.push({
      id: "vm-relief",
      type: "raster",
      source: "vm-relief-src",
      layout: { visibility: getViewPrefs().showRelief ? "visible" : "none" },
      paint: { "raster-resampling": "linear", "raster-fade-duration": 0, "raster-opacity": 0.68 }
    });
  }
  if (preset.layeredForest) {
    sources["vm-forest-src"] = {
      type: "raster",
      tiles: [currentForestTileTemplate()],
      tileSize: 256,
      minzoom: rasterMinZoom,
      maxzoom: preset.id === DEFAULT_MAP_ID ? Math.max(rasterMaxZoom, 11) : rasterMaxZoom,
      bounds: preset.bounds
    };
    layers.push({
      id: "vm-forest",
      type: "raster",
      source: "vm-forest-src",
      paint: { "raster-resampling": "linear", "raster-fade-duration": 0 }
    });
  }
  const [w, s, e, n] = preset.bounds;
  const MIST = "#7b878e";
  const ring = [[w, s], [e, s], [e, n], [w, n], [w, s]];
  // Внешняя маска мира за пределами листа (всего 10 вершин / 8 треугольников!)
  sources["vm-sheet-edge-src"] = {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: [{
        type: "Feature",
        properties: { a: 1 },
        geometry: {
          type: "Polygon",
          coordinates: [
            [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]],
            ring.slice().reverse()
          ]
        }
      }]
    }
  };
  layers.push({
    id: "vm-sheet-outer",
    type: "fill",
    source: "vm-sheet-edge-src",
    paint: { "fill-color": MIST, "fill-opacity": 1, "fill-antialias": false }
  });

  // Волнистая дымка по периметру листа — единый предзапечённый растровый слой 512×640 (1× проход вместо 24×!)
  const mistUrl = bakeSheetMistDataUrl(preset.bounds, MIST);
  if (mistUrl) {
    sources["vm-sheet-mist-src"] = {
      type: "image",
      url: mistUrl,
      coordinates: [[w, n], [e, n], [e, s], [w, s]]
    };
    layers.push({
      id: "vm-sheet-mist",
      type: "raster",
      source: "vm-sheet-mist-src",
      paint: { "raster-resampling": "linear", "raster-fade-duration": 0 }
    });
  } else {
    sources["vm-sheet-edge-src"].data.features.push(...sheetMistFrames(preset.bounds));
    layers.push({
      id: "vm-sheet-mist",
      type: "fill",
      source: "vm-sheet-edge-src",
      paint: { "fill-color": MIST, "fill-opacity": ["get", "a"], "fill-antialias": false }
    });
  }
  return {
    version: 8,
    glyphs: "vmglyph://{fontstack}/{range}.pbf",
    sources,
    layers
  };
}

let mapLibrePromise = null;
let mapLibreCssPromise = null;

function ensureMapLibreCssLoaded() {
  if (mapLibreCssPromise) return mapLibreCssPromise;
  if (document.querySelector('[data-vm-maplibre-css]')) {
    mapLibreCssPromise = Promise.resolve();
    return mapLibreCssPromise;
  }
  const rel = `${MOD_PATH}/lib/maplibre/maplibre-gl.css`;
  const href = globalThis.foundry?.utils?.getRoute ? foundry.utils.getRoute(rel) : `/${rel}`;
  mapLibreCssPromise = (async () => {
    try {
      const resp = await fetch(href, { cache: "force-cache" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const css = await resp.text();
      const style = document.createElement("style");
      style.dataset.vmMaplibreCss = "1";
      // Foundry v14 объявляет порядок @layer в foundry2.css, а стили модулей грузит через <style>@import ... layer(modules)</style>.
      // Вставляем @layer modules{maplibre-gl.css} СТРОГО ПОСЛЕ foundry2.css (чтобы не сломать порядок слоёв!)
      // и ПЕРЕД <style> с continent-map, чтобы каскад был на 100% идентичен исходному module.json.
      style.textContent = `@layer modules{\n${css}\n}`;
      const modStyle = [...document.head.querySelectorAll("style, link[rel='stylesheet']")]
        .find(el => (el.getAttribute("href") || el.textContent || "").includes("continent-map"));
      const foundryCss = document.head.querySelector('link[href*="foundry2.css"]');
      if (modStyle) modStyle.before(style);
      else if (foundryCss) foundryCss.after(style);
      else document.head.appendChild(style);
    } catch {
      // Резервный вариант через <link>
      await new Promise(resolve => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = href;
        link.dataset.vmMaplibreCss = "1";
        link.onload = () => resolve();
        link.onerror = () => resolve();
        const modStyle = [...document.head.querySelectorAll("style, link[rel='stylesheet']")]
          .find(el => (el.getAttribute("href") || el.textContent || "").includes("continent-map"));
        if (modStyle) modStyle.before(link);
        else document.head.appendChild(link);
      });
    }
  })();
  return mapLibreCssPromise;
}

/**
 * Ленивая загрузка MapLibre GL CSS + JS через сжатый `.gz` (~270 КБ вместо 1.03 МБ!) + постоянный кэш IndexedDB:
 * на Radmin VPN (plain HTTP) после первого захода библиотека грузится с SSD игрока за 0 байт по сети!
 */
export function ensureMapLibreLoaded() {
  ensureMapLibreCssLoaded();
  if (window.maplibregl) return Promise.resolve(window.maplibregl);
  if (mapLibrePromise) return mapLibrePromise;
  mapLibrePromise = (async () => {
    const cssDone = ensureMapLibreCssLoaded();
    const existing = document.querySelector(`script[data-vm-maplibre]`);
    if (existing) {
      if (window.maplibregl) { await cssDone; return window.maplibregl; }
      return new Promise((resolve, reject) => {
        existing.addEventListener("load", () => cssDone.then(() => resolve(window.maplibregl)), { once: true });
        existing.addEventListener("error", reject, { once: true });
      });
    }
    const injectScript = (srcUrl, revokeAfter = false) => new Promise((resolve, reject) => {
      const el = document.createElement("script");
      el.src = srcUrl;
      el.async = true;
      el.dataset.vmMaplibre = "1";
      el.onload = () => {
        if (revokeAfter) try { URL.revokeObjectURL(srcUrl); } catch {}
        window.maplibregl ? cssDone.then(() => resolve(window.maplibregl)) : reject(new Error("maplibregl missing"));
      };
      el.onerror = err => {
        if (revokeAfter) try { URL.revokeObjectURL(srcUrl); } catch {}
        el.remove();
        reject(err);
      };
      document.head.appendChild(el);
    });
    try {
      const buf = await fetchCachedGzipBuffer(
        `${MOD_PATH}/lib/maplibre/maplibre-gl.js.gz?v=1`,
        `${MOD_PATH}/lib/maplibre/maplibre-gl.js?v=1`,
        { contentType: "text/javascript", priority: "high" }
      );
      if (buf && buf.byteLength > 10000) {
        const blobUrl = URL.createObjectURL(new Blob([buf], { type: "text/javascript" }));
        return await injectScript(blobUrl, true);
      }
    } catch { /* fallback to direct script tag */ }
    const rel = `${MOD_PATH}/lib/maplibre/maplibre-gl.js`;
    const src = globalThis.foundry?.utils?.getRoute ? foundry.utils.getRoute(rel) : `/${rel}`;
    try {
      return await injectScript(src, false);
    } catch (err) {
      mapLibrePromise = null;
      throw err;
    }
  })();
  return mapLibrePromise;
}
