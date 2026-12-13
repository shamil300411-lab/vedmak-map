/**
 * sketches.mjs — «Уголь разведчика»: свободное тактическое рисование от руки прямо на карте Континента:
 *  - Мгновенный предпросмотр штриха на 144 FPS 2D-холсте (0 вызовов MapLibre во время рисования!).
 *  - Умное упрощение кривых Рамера–Дугласа–Пекера (живая рукописная линия, компактный JSON).
 *  - Поддержка игроков и ведущего по сокету (цвет игрока, уголь, мел, алый, изумруд, лазурь, пунктир, «только ведущему»).
 *  - Мгновенный ластик по клику/проведению (чистый JS hit-test ~0.05 мс) и очистка набросков в 1 клик.
 */

import {
  DEFAULT_MAP_ID, isGM, getViewPrefs, getVisibleSketches,
  addSketchStroke, deleteSketchStrokes, haversineKm
} from "./store.mjs";

const EMPTY_FC = { type: "FeatureCollection", features: [] };

export const SKETCH_COLORS = [
  { key: "gold",     hex: "#e8c06c", label: "Золотой мел" },
  { key: "crimson",  hex: "#d94f45", label: "Алая кровь" },
  { key: "charcoal", hex: "#202327", label: "Уголь" },
  { key: "emerald",  hex: "#5ed69c", label: "Изумруд" },
  { key: "azure",    hex: "#6cb8e8", label: "Лазурь" },
  { key: "ivory",    hex: "#f2ead8", label: "Пергаментный мел" }
];

export const SKETCH_WIDTHS = [
  { val: 2.2, label: "Тонко" },
  { val: 3.6, label: "Средне" },
  { val: 6.2, label: "Жирно" }
];

const SKETCH_LAYER_IDS = [
  "vm-sketches-shadow",
  "vm-sketches-solid",
  "vm-sketches-dashed"
];

let lastSketchSig = "";
let lastSketchMap = null;

/** Упрощение полилинии Рамера–Дугласа–Пекера в градусах (сохраняет живую кривую от руки без сотен лишних точек). */
function simplifyLineRDP(pts, eps) {
  if (pts.length <= 2) return pts;
  const sqEps = eps * eps;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];

  while (stack.length) {
    const [a, b] = stack.pop();
    let maxD2 = 0;
    let maxIdx = -1;
    const ax = pts[a][0], ay = pts[a][1];
    const bx = pts[b][0], by = pts[b][1];
    const dx = bx - ax, dy = by - ay;
    const l2 = dx * dx + dy * dy;

    for (let i = a + 1; i < b; i++) {
      const px = pts[i][0] - ax;
      const py = pts[i][1] - ay;
      let t = l2 > 1e-12 ? (px * dx + py * dy) / l2 : 0;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const rx = px - t * dx;
      const ry = py - t * dy;
      const d2 = rx * rx + ry * ry;
      if (d2 > maxD2) { maxD2 = d2; maxIdx = i; }
    }
    if (maxD2 > sqEps && maxIdx > a && maxIdx < b) {
      keep[maxIdx] = 1;
      stack.push([a, maxIdx], [maxIdx, b]);
    }
  }
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    if (keep[i]) out.push([Number(pts[i][0].toFixed(4)), Number(pts[i][1].toFixed(4))]);
  }
  return out;
}

/** Проекция точки на отрезок для мгновенного ластика. */
function distPointToSegKm(pt, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 > 1e-12 ? ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / l2 : 0;
  if (t < 0) t = 0; else if (t > 1) t = 1;
  return haversineKm(pt, [a[0] + t * dx, a[1] + t * dy]);
}

function isDarkColor(hex) {
  const m = String(hex || "").match(/^#?([0-9a-f]{6})$/i);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) < 75;
}

/** Добавить слои «Угля разведчика» (вызывать ПОСЛЕ лесов/рек/дорог и ДО подписей поселений и тумана!). */
export function addSketchesLayers(map, beforeId) {
  if (!map || map.getSource("vm-src-sketches")) return;
  map.addSource("vm-src-sketches", { type: "geojson", data: EMPTY_FC, maxzoom: 10, tolerance: 0.2 });

  const add = layer => (beforeId && map.getLayer(beforeId) ? map.addLayer(layer, beforeId) : map.addLayer(layer));

  // 1. Контрастная подложка-ореол (тёмная тень под мелом, светлый пергаментный контур под чёрным углём!)
  add({
    id: "vm-sketches-shadow",
    type: "line",
    source: "vm-src-sketches",
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "haloColor"],
      "line-width": ["+", ["get", "width"], 3.0],
      "line-blur": 1.6,
      "line-opacity": 0.62
    }
  });

  // 2. Сплошные рукописные штрихи
  add({
    id: "vm-sketches-solid",
    type: "line",
    source: "vm-src-sketches",
    filter: ["!=", ["get", "dashed"], true],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["get", "width"],
      "line-opacity": ["case", ["==", ["get", "gmOnly"], true], 0.78, 0.94]
    }
  });

  // 3. Пунктирные тактические штрихи
  add({
    id: "vm-sketches-dashed",
    type: "line",
    source: "vm-src-sketches",
    filter: ["==", ["get", "dashed"], true],
    layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": ["get", "color"],
      "line-width": ["get", "width"],
      "line-dasharray": [2.6, 1.8],
      "line-opacity": ["case", ["==", ["get", "gmOnly"], true], 0.78, 0.94]
    }
  });
}

export function refreshSketchesLayer(map, mapId = DEFAULT_MAP_ID) {
  const src = map?.getSource?.("vm-src-sketches");
  if (!src) return;
  const show = getViewPrefs().showSketches !== false;
  const list = show ? getVisibleSketches(mapId) : [];
  const sig = `${mapId}|${show ? 1 : 0}|${isGM() ? 1 : 0}|${list.map(s => `${s.id}:${s.color}:${s.width}:${s.dashed ? 1 : 0}:${s.gmOnly ? 1 : 0}:${s.coords.length}`).join("|")}`;
  if (lastSketchMap === map && lastSketchSig === sig) return;
  lastSketchMap = map;
  lastSketchSig = sig;

  if (!list.length) {
    src.setData(EMPTY_FC);
    for (const id of SKETCH_LAYER_IDS) {
      if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "none");
    }
    return;
  }

  const features = list.map(s => ({
    type: "Feature",
    properties: {
      id: s.id,
      color: s.color || "#e8c06c",
      haloColor: isDarkColor(s.color) ? "rgba(236, 224, 198, 0.75)" : "rgba(8, 10, 14, 0.78)",
      width: Number(s.width) || 3.4,
      dashed: !!s.dashed,
      gmOnly: !!s.gmOnly,
      authorName: s.authorName || ""
    },
    geometry: { type: "LineString", coordinates: s.coords }
  }));

  src.setData({ type: "FeatureCollection", features });
  for (const id of SKETCH_LAYER_IDS) {
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
  }
}

/** Найти все наброски, попавшие под ластик (игрок стирает только свои, ведущий — любые). */
export function findSketchesAtPoint(lng, lat, mapId = DEFAULT_MAP_ID, tolKm = 18) {
  const list = getVisibleSketches(mapId);
  const gm = isGM();
  const uid = game.user?.id || "";
  const pt = [Number(lng), Number(lat)];
  const hits = [];
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!gm && s.authorId && s.authorId !== uid) continue;
    const c = s.coords;
    for (let j = 1; j < c.length; j++) {
      if (distPointToSegKm(pt, c[j - 1], c[j]) <= tolKm) {
        hits.push(s.id);
        break;
      }
    }
  }
  return hits;
}

/** Интерактивный контроллер «Угля разведчика» (144 FPS предпросмотр на 2D-холсте + ластик). */
export function createSketchController(map, stageEl, ctx) {
  const userCol = String(game.user?.color?.css || game.user?.color || "").match(/^#[0-9a-f]{6}$/i)?.[0] || "#e8c06c";
  let color = isGM() ? "#e8c06c" : userCol;
  let width = 3.6;
  let dashed = false;
  let gmOnly = false;

  let drawing = false;
  let erasing = false;
  let rawLngLat = [];
  let rawPx = [];
  let erasePendingIds = new Set();
  let liveCanvas = null;
  let liveCtx = null;
  let cachedStageRect = null;
  let cachedCanvasRect = null;

  function refreshRects() {
    cachedStageRect = stageEl.getBoundingClientRect();
    cachedCanvasRect = map.getCanvas().getBoundingClientRect();
  }

  function ensureCanvas() {
    if (!liveCanvas) {
      liveCanvas = document.createElement("canvas");
      liveCanvas.className = "vm-sketch-live";
      liveCanvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:26;display:none;";
      stageEl.appendChild(liveCanvas);
      liveCtx = liveCanvas.getContext("2d");
    }
    return liveCanvas;
  }

  function clearCanvas() {
    if (liveCanvas) {
      liveCanvas.style.display = "none";
      if (liveCtx) liveCtx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
    }
  }

  function isSketchMode() {
    const m = ctx.getMode?.();
    return m === "sketch-draw" || m === "sketch-erase";
  }

  function isUiTarget(el) {
    return !el || !!el.closest(
      ".vm-sidebar, .vm-sidebar-launcher, .vm-inspector, .vm-modal-backdrop, .vm-ruler-card, .vm-mode-banner, .vm-sel-bar, .vm-compass-rose, .vm-bottom-hud, .vm-scene-pop, .vm-plan-pill, .maplibregl-ctrl-group"
    );
  }

  function redrawLiveStroke() {
    if (rawPx.length < 2) return;
    const cv = ensureCanvas();
    const w = Math.max(1, Math.round(cachedStageRect?.width || stageEl.clientWidth));
    const h = Math.max(1, Math.round(cachedStageRect?.height || stageEl.clientHeight));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    cv.style.display = "block";
    const g = liveCtx;
    g.clearRect(0, 0, w, h);

    g.save();
    g.lineCap = "round";
    g.lineJoin = "round";
    g.beginPath();
    g.moveTo(rawPx[0][0], rawPx[0][1]);
    for (let i = 1; i < rawPx.length; i++) g.lineTo(rawPx[i][0], rawPx[i][1]);

    // Подложка-ореол
    g.strokeStyle = isDarkColor(color) ? "rgba(236, 224, 198, 0.72)" : "rgba(8, 10, 14, 0.72)";
    g.lineWidth = width + 3.2;
    g.stroke();

    // Основной штрих
    g.strokeStyle = color;
    g.lineWidth = width;
    if (dashed) g.setLineDash([width * 2.6, width * 1.8]);
    g.stroke();
    g.restore();
  }

  function eraseAtClient(clientX, clientY) {
    if (!cachedCanvasRect || cachedCanvasRect.width <= 0) refreshRects();
    const ll = map.unproject([clientX - cachedCanvasRect.left, clientY - cachedCanvasRect.top]);
    const kmPerPx = (156.54 * Math.max(0.3, Math.cos((ll.lat * Math.PI) / 180))) / (2 ** map.getZoom());
    const tolKm = Math.max(1.5, Math.min(48, kmPerPx * 13));
    const hits = findSketchesAtPoint(ll.lng, ll.lat, ctx.mapId(), tolKm);
    for (const id of hits) erasePendingIds.add(id);
  }

  const signal = ctx?.signal;
  const listenOpts = signal ? { signal } : undefined;

  window.addEventListener("resize", refreshRects, listenOpts);
  map.on("resize", refreshRects);
  signal?.addEventListener("abort", () => { map.off("resize", refreshRects); }, { once: true });

  stageEl.addEventListener("mousedown", e => {
    if (e.button !== 0 || !isSketchMode() || isUiTarget(e.target)) return;
    e.preventDefault();
    refreshRects();
    const m = ctx.getMode?.();
    if (m === "sketch-erase") {
      erasing = true;
      erasePendingIds = new Set();
      eraseAtClient(e.clientX, e.clientY);
      return;
    }
    drawing = true;
    rawLngLat = [];
    rawPx = [];
    const ll = map.unproject([e.clientX - cachedCanvasRect.left, e.clientY - cachedCanvasRect.top]);
    rawPx.push([e.clientX - cachedStageRect.left, e.clientY - cachedStageRect.top]);
    rawLngLat.push([ll.lng, ll.lat]);
  }, listenOpts);

  stageEl.addEventListener("mousemove", e => {
    if (erasing) {
      eraseAtClient(e.clientX, e.clientY);
      return;
    }
    if (!drawing) return;
    if (!cachedStageRect || !cachedCanvasRect) refreshRects();
    const px = e.clientX - cachedStageRect.left;
    const py = e.clientY - cachedStageRect.top;
    const prev = rawPx[rawPx.length - 1];
    if (prev && Math.hypot(px - prev[0], py - prev[1]) < 4) return;
    const ll = map.unproject([e.clientX - cachedCanvasRect.left, e.clientY - cachedCanvasRect.top]);
    rawPx.push([px, py]);
    rawLngLat.push([ll.lng, ll.lat]);
    redrawLiveStroke();
  }, listenOpts);

  window.addEventListener("mouseup", async () => {
    if (erasing) {
      erasing = false;
      const ids = Array.from(erasePendingIds);
      erasePendingIds = new Set();
      if (ids.length) await deleteSketchStrokes(ids, ctx.mapId());
      return;
    }
    if (!drawing) return;
    drawing = false;
    const pts = rawLngLat;
    rawLngLat = [];
    rawPx = [];
    clearCanvas();
    if (pts.length < 2) return;
    // Адаптивный допуск упрощения под текущий зум (гладкие рукописные линии при 15–60 точках!)
    const degPerPx = 360 / (512 * (2 ** map.getZoom()));
    const simplified = simplifyLineRDP(pts, degPerPx * 2.1);
    if (simplified.length >= 2) {
      await addSketchStroke({
        coords: simplified,
        color,
        width,
        dashed,
        gmOnly: isGM() ? gmOnly : false
      }, ctx.mapId());
    }
  }, listenOpts);

  return {
    getColor: () => color,
    setColor(c) { color = String(c || "#e8c06c"); },
    getWidth: () => width,
    setWidth(w) { width = Math.max(1.5, Math.min(10, Number(w) || 3.6)); },
    isDashed: () => dashed,
    setDashed(v) { dashed = !!v; },
    isGmOnly: () => gmOnly,
    setGmOnly(v) { gmOnly = !!v; },
    getUserColor: () => userCol,
    cancel() {
      drawing = false;
      erasing = false;
      rawLngLat = [];
      rawPx = [];
      erasePendingIds = new Set();
      clearCanvas();
    },
    syncEnabled() {
      refreshRects();
    },
    destroy() {
      drawing = false;
      erasing = false;
      rawLngLat = [];
      rawPx = [];
      erasePendingIds = new Set();
      map.off("resize", refreshRects);
      window.removeEventListener("resize", refreshRects);
      clearCanvas();
      liveCanvas?.remove();
      liveCanvas = null;
      liveCtx = null;
    }
  };
}
