/* Морской декор старинной карты (2026-12-05): морские чудища, корабли и роза ветров в открытом море.
 * Картинки — assets/sea_decor/*.webp (лист Figma AI, нарезка continent-map-redraw/tools/17_cut_sea_decor.py).
 * Лежат «на воде» (поворот и наклон вместе с картой, в 3D не встают торчком), растут вместе с картой,
 * видны на обзорных зумах и тают при приближении к z≈7.5, чтобы не мешать работе с картой вблизи.
 * Не перекрывают подписи и значки: icon-ignore-placement, слой — под лесом, реками, границами и подписями. */
import { MOD_PATH } from "./store.mjs";
import { fetchCachedBitmap } from "./asset-cache.mjs";

export const SEA_DECOR_LAYER = "vm-sea-decor";
const SRC = "vm-sea-decor-src";

// [имя, долгота, широта, масштаб, поворот°] — места проверены по карте глубин: ≥ 25 пикселей DEM от берега,
// в стороне от Скеллиге, Бездны Седны, подписи «Великое море» и морских путей.
const DECOR = [
  ["compass", -11.6, -8.6, 1.45, 0]
  // корабли и морские чудища убраны по просьбе (2026-12-05). Картинки остались в assets/sea_decor/;
  // вернуть — добавить строку сюда, например:
  //   ["kraken", -11.8, -1.6, 0.95, 0], ["whale", -8.9, -4.4, 0.9, 0], ["leviathan", -12.0, -17.6, 1.0, 0],
  //   ["serpent", -11.4, 12.3, 1.0, 0], ["drakkar", -12.0, 8.1, 0.82, 0], ["cog", -8.6, 9.4, 0.78, 0],
  //   ["galleon", -9.6, -12.4, 0.86, 0]
];

let imagesPromise = null;

async function loadImages(map) {
  const names = [...new Set(DECOR.map(d => d[0]))];
  await Promise.all(names.map(async name => {
    const id = `vm-sea-${name}`;
    if (map.hasImage(id)) return;
    try {
      const bmp = await fetchCachedBitmap(`${MOD_PATH}/assets/sea_decor/${name}.webp`, { priority: "low" });
      if (!bmp) return;
      try {
        if (!map.hasImage(id)) map.addImage(id, bmp, { pixelRatio: 1 });
      } finally {
        bmp.close?.();
      }
    } catch (err) {
      console.warn("vedmak-map | морской декор: не загрузилась картинка", name, err);
    }
  }));
}

export function addSeaDecorLayer(map, beforeId) {
  if (map.getLayer(SEA_DECOR_LAYER)) return;
  map.addSource(SRC, {
    type: "geojson",
    maxzoom: 7,
    data: {
      type: "FeatureCollection",
      features: DECOR.map(([name, lng, lat, k, rot]) => ({
        type: "Feature",
        properties: { icon: `vm-sea-${name}`, k, rot },
        geometry: { type: "Point", coordinates: [lng, lat] }
      }))
    }
  });
  map.addLayer({
    id: SEA_DECOR_LAYER,
    type: "symbol",
    source: SRC,
    minzoom: 2.8,
    maxzoom: 8,
    layout: {
      "icon-image": ["get", "icon"],
      // растёт вместе с картой (×2 на каждый зум): на z5 спрайт 260 пикселей занимает ≈ 94 × масштаб
      "icon-size": ["interpolate", ["exponential", 2], ["zoom"],
        3, ["*", 0.09, ["get", "k"]],
        8, ["*", 2.88, ["get", "k"]]],
      "icon-rotate": ["get", "rot"],
      "icon-rotation-alignment": "map",
      "icon-pitch-alignment": "map",
      "icon-allow-overlap": true,
      "icon-ignore-placement": true
    },
    paint: {
      "icon-opacity": ["interpolate", ["linear"], ["zoom"], 2.8, 0, 3.5, 0.92, 6.6, 0.92, 7.6, 0]
    }
  }, beforeId && map.getLayer(beforeId) ? beforeId : undefined);
  imagesPromise = loadImages(map);
  return imagesPromise;
}
