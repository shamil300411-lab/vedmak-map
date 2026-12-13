/**
 * atmosphere.mjs — Автосинхронизация атмосферы карты (день/сумерки/ночь/сезон)
 * с календарём системы vedmak + ручное переключение и отображение текущей даты/погоды.
 * Цветокоррекция выполняется нативно в WebGL-шейдере MapLibre (raster-* paint properties),
 * БЕЗ CSS filter на <canvas>, чтобы в Foundry Electron/Chromium карта и шрифты оставались бритвенно чёткими.
 */

import { getViewPrefs, vedmakDate, vedmakWeather, escHtml } from "./store.mjs";

export const ATMOSPHERE_MODES = [
  { key: "auto",   label: "Авто (календарь)" },
  { key: "day",    label: "День" },
  { key: "dusk",   label: "Сумерки" },
  { key: "night",  label: "Ночь" },
  { key: "autumn", label: "Осень" },
  { key: "winter", label: "Зима" }
];

// Нативная GPU-цветокоррекция растровых слоёв (vm-terrain, vm-forest) — без размытия текста и без 2D-прохода Chromium
const GPU_ATMO_PAINT = {
  day:    { brightnessMax: 1.00, contrast: 0.03, saturation:  0.02, hueRotate:   0 },
  dusk:   { brightnessMax: 0.87, contrast: 0.06, saturation:  0.06, hueRotate:  -6 },
  night:  { brightnessMax: 0.56, contrast: 0.11, saturation: -0.22, hueRotate: -14 },
  winter: { brightnessMax: 1.00, contrast: 0.04, saturation: -0.24, hueRotate:   8 },
  autumn: { brightnessMax: 0.94, contrast: 0.05, saturation:  0.05, hueRotate: -12 }
};

export function resolveEffectiveAtmosphere() {
  const pref = getViewPrefs().atmosphere || "auto";
  if (pref !== "auto") return pref;
  const d = vedmakDate();
  if (d.part === "night") return "night";
  if (d.part === "dusk") return "dusk";
  if (d.season === "winter") return "winter";
  if (d.season === "autumn") return "autumn";
  return "day";
}

export function applyAtmosphereToMap(map, mode = resolveEffectiveAtmosphere()) {
  if (!map || !map.isStyleLoaded?.()) return;
  const cfg = GPU_ATMO_PAINT[mode] ?? GPU_ATMO_PAINT.day;
  for (const lid of ["vm-terrain", "vm-forest"]) {
    if (!map.getLayer(lid)) continue;
    try {
      map.setPaintProperty(lid, "raster-brightness-max", cfg.brightnessMax);
      map.setPaintProperty(lid, "raster-contrast", cfg.contrast);
      map.setPaintProperty(lid, "raster-saturation", cfg.saturation);
      map.setPaintProperty(lid, "raster-hue-rotate", cfg.hueRotate);
    } catch { /* слой ещё не готов */ }
  }
}

export function applyAtmosphere(stageEl, calPillEl, map = null) {
  const mode = resolveEffectiveAtmosphere();
  if (stageEl) stageEl.dataset.atmo = mode;
  if (map) applyAtmosphereToMap(map, mode);
  if (calPillEl) {
    const d = vedmakDate();
    const w = vedmakWeather();
    calPillEl.innerHTML = `<i class="${escHtml(w.icon)}"></i> <span>${escHtml(d.dateLabel)} · ${escHtml(d.timeLabel)} · ${escHtml(w.label)}</span>`;
  }
}
