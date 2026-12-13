/* Тени облаков для 3D-режима (2026-12-05): мягкие пятна лежат прямо на рельефе (слой image натягивается на 3D-землю)
 * и медленно плывут. В плоском режиме слой скрыт — там тени облаков рисует weather-fx.mjs в экранных координатах,
 * а в 3D он их не рисует, чтобы тени не двоились и не «отрывались» от гор.
 * Текстура — assets/textures/cloud_shadows.webp (генератор continent-map-redraw/tools/18_make_cloud_shadows.py). */
import { MOD_PATH } from "./store.mjs";
import { fetchCachedBuffer } from "./asset-cache.mjs";

const SRC = "vm-cloud-shadows-src";
export const CLOUD_SHADOWS_LAYER = "vm-cloud-shadows";
const MARGIN = 6;      // запас картинки за листом, градусы (больше амплитуды сдвига)
const AMP_X = 2.6, AMP_Y = 1.1;
const PERIOD_X = 620, PERIOD_Y = 870; // секунды
const OPACITY = { dawn: 0.38, day: 0.50, autumn: 0.52, winter: 0.44, dusk: 0.36, night: 0.16 };
const WEATHER_SHADOW_MULT = {
  clear: 1.0, leaves: 1.0, wind: 0.92, cloudy: 1.18,
  drizzle: 0.85, rain: 0.72, storm: 0.90,
  fog: 0.28, snow: 0.55, blizzard: 0.22
};

export function createCloudShadows(map, bounds) {
  const [w, s, e, n] = bounds;
  const reduceMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const corners = (dx, dy) => {
    const W = w - MARGIN + dx, E = e + MARGIN + dx;
    const S = Math.max(-84, s - MARGIN + dy), N = Math.min(84, n + MARGIN + dy);
    return [[W, N], [E, N], [E, S], [W, S]];
  };

  let timer = null;
  let t0 = performance.now();
  let enabled = false;
  let paused = false;
  let destroyed = false;
  let sourceReady = false;
  let loadPromise = null;
  let objectUrl = null;
  let currentOpacity = OPACITY.day;

  const stopTimer = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const tick = () => {
    if (destroyed || paused || !enabled || document.hidden || !map.getSource(SRC)) return;
    const t = (performance.now() - t0) / 1000;
    const dx = AMP_X * Math.sin((t * Math.PI * 2) / PERIOD_X);
    const dy = AMP_Y * Math.sin((t * Math.PI * 2) / PERIOD_Y + 1.3);
    try { map.getSource(SRC).setCoordinates(corners(dx, dy)); } catch { /* стиль перезагружается */ }
  };

  const syncTimer = () => {
    stopTimer();
    if (!destroyed && enabled && !paused && !document.hidden && !reduceMotion && sourceReady) {
      timer = setInterval(tick, 150);
    }
  };

  const ensureLoaded = () => {
    if (sourceReady || destroyed) return;
    if (loadPromise) return;
    const relUrl = `${MOD_PATH}/assets/textures/cloud_shadows.webp`;
    loadPromise = fetchCachedBuffer(relUrl, { contentType: "image/webp" })
      .then(buf => {
        if (destroyed) return;
        let url = relUrl;
        if (buf && buf.byteLength > 0) {
          objectUrl = URL.createObjectURL(new Blob([buf], { type: "image/webp" }));
          url = objectUrl;
        }
        try {
          if (!map.getSource(SRC)) {
            map.addSource(SRC, { type: "image", url, coordinates: corners(0, 0) });
          }
          if (!map.getLayer(CLOUD_SHADOWS_LAYER)) {
            // над лесом (тень ложится и на кроны), но под реками-линиями, границами, значками и подписями
            const layers = map.getStyle()?.layers || [];
            const fi = layers.findIndex(l => l.id === "vm-forest");
            const before = fi >= 0 ? layers[fi + 1]?.id : undefined;
            map.addLayer({
              id: CLOUD_SHADOWS_LAYER,
              type: "raster",
              source: SRC,
              layout: { visibility: enabled ? "visible" : "none" },
              paint: { "raster-opacity": currentOpacity, "raster-fade-duration": 0, "raster-resampling": "linear" }
            }, before);
          } else {
            map.setLayoutProperty(CLOUD_SHADOWS_LAYER, "visibility", enabled ? "visible" : "none");
            map.setPaintProperty(CLOUD_SHADOWS_LAYER, "raster-opacity", currentOpacity);
          }
          sourceReady = true;
          syncTimer();
        } catch {
          /* карта могла быть уничтожена во время загрузки */
        }
      })
      .catch(() => { /* ignore */ })
      .finally(() => {
        if (!sourceReady) loadPromise = null;
      });
  };

  const onVisibilityChange = () => {
    syncTimer();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    stopTimer();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    if (objectUrl) {
      try { URL.revokeObjectURL(objectUrl); } catch { /* ignore */ }
      objectUrl = null;
    }
  };

  map.once("remove", destroy);

  return {
    setEnabled(on) {
      enabled = !!on;
      if (enabled && !sourceReady && !destroyed) {
        ensureLoaded();
      }
      if (map.getLayer(CLOUD_SHADOWS_LAYER)) {
        map.setLayoutProperty(CLOUD_SHADOWS_LAYER, "visibility", enabled ? "visible" : "none");
      }
      syncTimer();
    },
    setMode(mode, weatherKey = "clear") {
      const base = OPACITY[mode] ?? OPACITY.day;
      const mult = WEATHER_SHADOW_MULT[weatherKey] ?? 1.0;
      currentOpacity = Math.min(0.68, base * mult);
      if (map.getLayer(CLOUD_SHADOWS_LAYER)) {
        map.setPaintProperty(CLOUD_SHADOWS_LAYER, "raster-opacity", currentOpacity);
      }
    },
    pause() {
      paused = true;
      syncTimer();
    },
    resume() {
      paused = false;
      syncTimer();
    },
    destroy
  };
}
