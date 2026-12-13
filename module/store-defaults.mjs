/**
 * store-defaults.mjs — Константы хранилища, схемы срезов по умолчанию, проверки прав,
 * геодезия Хаверсина, форматирование координат и интеграция календаря системы vedmak.
 * Чистый листовой модуль (0 внутренних импортов).
 */

export const MOD_ID = "vedmak-map";
export const MOD_PATH = `modules/${MOD_ID}`;
export const DEFAULT_MAP_ID = "continent";
export const SOCKET_NAME = `module.${MOD_ID}`;

export const WORLD_KEYS = [
  "placesOverrides",
  "customPlaces",
  "partyPins",
  "realmsOverrides",
  "customRealms",
  "edgesOverrides",
  "customEdges",
  "borderPalette",
  "roadsOverrides",
  "customRoads",
  "riversOverrides",
  "customRivers",
  "forestEdits",
  "hazards",
  "warZones",
  "chronicle",
  "tokens",
  "travelTrail",
  "plannedRoute",
  "sketches",
  "fog"
];

export const DEFAULT_BORDER_PALETTE = {
  kingdomColor: "#c8bca0",
  kingdomWidth: 1.15,
  kingdomOpacity: 0.58,
  frontierColor: "#c8ab72",
  frontierWidth: 1.25,
  frontierOpacity: 0.62,
  provinceColor: "#b8a47c",
  provinceWidth: 0.90,
  provinceOpacity: 0.42,
  toussaintColor: "#caa874",
  toussaintWidth: 1.25,
  toussaintOpacity: 0.62,
  frontlineColor: "#a83a2c",
  frontlineAccentColor: "#cfa86e",
  frontlineWidth: 1.85,
  frontlineOpacity: 0.68,
  casingColor: "#100f0d",
  casingOpacity: 0.36
};

export const DEFAULT_SLICES = {
  placesOverrides: () => ({}),
  customPlaces: () => [],
  partyPins: () => [],
  realmsOverrides: () => ({}),
  customRealms: () => [],
  edgesOverrides: () => ({}),
  customEdges: () => [],
  borderPalette: () => ({ ...DEFAULT_BORDER_PALETTE }),
  roadsOverrides: () => ({}),
  customRoads: () => [],
  riversOverrides: () => ({}),
  customRivers: () => [],
  forestEdits: () => [],
  hazards: () => [],
  warZones: () => [],
  chronicle: () => [],
  tokens: () => [],
  travelTrail: () => [],
  plannedRoute: () => null,
  sketches: () => [],
  fog: () => ({ enabled: false, preset: "east_south", autoParty: true, partyRadiusKm: 150, brushRadiusKm: 160, circles: [] })
};

export const DEFAULT_VIEW_PREFS = {
  mapId: DEFAULT_MAP_ID,
  sidebarCollapsed: false,       // свёрнута ли левая боковая панель управления
  bordersMode: "1272",           // "off" | "1272" | "campaign"
  showKingdomBorders: true,      // границы королевств и внешних рубежей
  showProvinceBorders: true,     // внутренние границы регионов Империи
  showFrontline: true,           // линия фронта
  showRealmFills: true,          // цветные контурные ленты владений
  showRealmLabels: true,         // названия держав и провинций
  showCustomBorders: true,       // свои области и границы ведущего
  showRoads: true,
  showRelief: false,             // Опциональные топографические горизонтали (Rust WebAssembly; выкл. по умолчанию для чистой 3/4-живописи)
  show3D: false,                 // Объёмная 3D-карта (MapLibre setTerrain по DEM Континента)
  showPlaces: true,
  showHazards: true,
  showWarZones: true,
  showTokens: true,
  showKingdom: true,             // сводка поселений, караваны и осады системы vedmak
  showChronicle: true,
  showHeraldry: true,
  showTrail: true,               // «Нить странствий» (пройденный путь отряда)
  showPlannedRoute: true,        // общий планируемый маршрут ведущего (виден всем)
  showSketches: true,            // «Уголь разведчика» — тактические наброски от руки
  showCursors: true,             // живые курсоры игроков на карте
  liveAtmosphere: true,          // живая атмосфера (облака, осадки, ночные огни, дым угроз)
  dropCaps: true,
  atmosphere: "auto"             // "auto" | "day" | "dusk" | "night" | "winter" | "autumn"
};

export const HISTORY_MAX = 50;
export const COALESCE_KEYS = new Set(["forestEdits", "fog"]);
export const SLICE_UNDO_LABELS = {
  placesOverrides: "правка поселения",
  customPlaces:    "поселения",
  partyPins:       "метки партии",
  realmsOverrides: "правка королевства",
  customRealms:    "области",
  edgesOverrides:  "правка границы",
  customEdges:     "линии границ",
  borderPrefs:     "настройки границ",
  customRoads:     "тракты",
  customRivers:    "реки",
  forestEdits:     "кисть леса",
  hazards:         "угрозы",
  warZones:        "зоны фронта",
  chronicle:       "летопись",
  tokens:          "фишки отряда",
  travelTrail:     "нить странствий",
  plannedRoute:    "план пути",
  sketches:        "уголь разведчика",
  fog:             "туман войны",
  personalPins:    "личные метки"
};

/* ------------------------------ Права доступа и фильтрация gmOnly ------------------------------ */

export function isGM() {
  return !!game.user?.isGM;
}

export function assertGM(actionLabel = "изменение карты") {
  if (!isGM()) {
    ui.notifications?.warn?.(`Недостаточно прав: ${actionLabel} доступно только ведущему.`);
    throw new Error(`${MOD_ID}: GM permission required (${actionLabel})`);
  }
}

/** Видимость сущности текущему пользователю (игроки не видят gmOnly). */
export function isVisibleToUser(item) {
  if (!item) return false;
  if (item.deleted) return false;
  if (!isGM() && item.gmOnly) return false;
  return true;
}

/** Убирает тайные заметки ведущего у игроков. */
export function sanitizeForUser(item) {
  if (!item || isGM()) return item;
  const copy = { ...item };
  delete copy.gmNotes;
  return copy;
}

/* ------------------------------ Геодезия (Хаверсин) и утилиты ------------------------------ */

export function haversineKm(a, b) {
  const R = 6371.0088;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pathLengthKm(coords) {
  let sum = 0;
  for (let i = 1; i < coords.length; i++) sum += haversineKm(coords[i - 1], coords[i]);
  return sum;
}

export function escHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Координаты словами: «2.50° з.д., 10.30° ю.ш.». Знак числа переходит в сторону света — без «−2.50° в.д.»
 * (запад от нулевого меридиана карты) и «−10° с.ш.» (весь юг: Нильфгаард, Офир).
 * @param {number} lng
 * @param {number} lat
 * @param {number} [digits=2]
 */
export function formatLngLat(lng, lat, digits = 2) {
  const part = (v, pos, neg) => {
    const n = Number(v) || 0;
    const abs = Math.abs(n).toFixed(digits);
    // 0.00 без стороны: «−0.00° в.д.» при округлении крошечного отрицательного числа не нужно
    if (Number(abs) === 0) return `${abs}°`;
    return `${abs}° ${n < 0 ? neg : pos}`;
  };
  return `${part(lng, "в.д.", "з.д.")}, ${part(lat, "с.ш.", "ю.ш.")}`;
}

/* ------------------------------ Интеграция календаря vedmak ------------------------------ */

const DAY_SEC = 86400;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const MONTHS_OF = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const SEASON_LABELS = { winter: "Зима", spring: "Весна", summer: "Лето", autumn: "Осень" };
const WEATHER_MAP = {
  clear: { label: "Ясно", mult: 1.0, icon: "fa-solid fa-sun" },
  cloudy: { label: "Облачно", mult: 1.0, icon: "fa-solid fa-cloud" },
  fog: { label: "Туман", mult: 0.9, icon: "fa-solid fa-smog" },
  drizzle: { label: "Морось", mult: 0.95, icon: "fa-solid fa-cloud-rain" },
  rain: { label: "Ливень", mult: 0.85, icon: "fa-solid fa-cloud-showers-heavy" },
  storm: { label: "Гроза", mult: 0.65, icon: "fa-solid fa-cloud-bolt" },
  wind: { label: "Штормовой ветер", mult: 0.85, icon: "fa-solid fa-wind" },
  snow: { label: "Снег", mult: 0.8, icon: "fa-solid fa-snowflake" },
  blizzard: { label: "Метель", mult: 0.55, icon: "fa-solid fa-icicles" },
  leaves: { label: "Листопад", mult: 1.0, icon: "fa-solid fa-leaf" }
};

export function vedmakDate(t = game.time?.worldTime ?? 0) {
  const di = Math.floor(t / DAY_SEC);
  const yi = Math.floor(di / 365);
  let doy = di - yi * 365;
  if (doy < 0) doy += 365;
  const dayOfYear = doy;
  let m = 0;
  while (m < 11 && doy >= DAYS_IN_MONTH[m]) { doy -= DAYS_IN_MONTH[m]; m++; }
  const month = m + 1;
  const day = doy + 1;
  const year = 1272 + yi;
  const sec = ((t % DAY_SEC) + DAY_SEC) % DAY_SEC;
  const hour = Math.floor(sec / 3600);
  const minute = Math.floor((sec % 3600) / 60);
  const season = (month === 12 || month <= 2) ? "winter" : month <= 5 ? "spring" : month <= 8 ? "summer" : "autumn";
  const h = hour + minute / 60;
  let sun = null;
  try {
    const raw = game.vedmak?.calendar?.sunTimes?.(dayOfYear);
    if (raw && Number.isFinite(raw.rise) && Number.isFinite(raw.set)) sun = raw;
  } catch { /* fallback */ }
  if (!sun) {
    // Формула сезонного восхода/заката синхронизирована с vedmak/module/calendar (зима 08:06–16:06, лето 04:24–21:12)
    const k = (1 + Math.cos((2 * Math.PI * (dayOfYear - 171)) / 365)) / 2;
    sun = {
      rise: 8.1 + (4.4 - 8.1) * k,
      set: 16.1 + (21.2 - 16.1) * k
    };
  }
  const twilight = 0.75;
  const part = (h < sun.rise - twilight || h > sun.set + twilight)
    ? "night"
    : (Math.abs(h - sun.rise) <= twilight || Math.abs(h - sun.set) <= twilight) ? "dusk" : "day";
  const pad = n => String(n).padStart(2, "0");
  return {
    year, month, day, doy: dayOfYear, hour, minute, season, part,
    sunrise: sun.rise, sunset: sun.set,
    seasonLabel: SEASON_LABELS[season],
    dateLabel: `${day} ${MONTHS_OF[m]} ${year}`,
    timeLabel: `${pad(hour)}:${pad(minute)}`
  };
}

export function vedmakWeather() {
  try {
    const w = game.settings.get("vedmak", "calendarWeather");
    const key = w?.key && WEATHER_MAP[w.key] ? w.key : "clear";
    return { key, ...WEATHER_MAP[key] };
  } catch {
    return { key: "clear", ...WEATHER_MAP.clear };
  }
}

export function travelSeasonMultiplier() {
  const d = vedmakDate();
  const w = vedmakWeather();
  const seasonMult = d.season === "winter" ? 0.78 : d.season === "autumn" ? 0.92 : d.season === "spring" ? 0.95 : 1.0;
  return {
    season: d.season,
    seasonLabel: d.seasonLabel,
    weatherLabel: w.label,
    mult: Math.round(seasonMult * w.mult * 100) / 100
  };
}

export async function advanceVedmakDays(days) {
  assertGM("перевод времени календаря");
  const sec = Math.max(3600, Math.round(Number(days) * DAY_SEC));
  await game.time.advance(sec);
}
