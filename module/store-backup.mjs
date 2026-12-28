/**
 * store-backup.mjs — Экспорт/импорт JSON кампании и автоматическое резервное копирование
 * правок карты в localStorage и файл мира `worlds/<worldId>/vedmak-map-backup.json`.
 */

import { MOD_ID, DEFAULT_MAP_ID, WORLD_KEYS, DEFAULT_BORDER_PALETTE, isGM, assertGM } from "./store-defaults.mjs";
import {
  getMapSlice, peekMapSlice, setMapSlice, isValidSliceShape, beginHistoryBatch, endHistoryBatch, emitStoreChange, setBackupScheduler
} from "./store-core.mjs";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const OVERRIDE_MAP_KEYS = new Set([
  "placesOverrides", "realmsOverrides", "edgesOverrides", "roadsOverrides", "riversOverrides"
]);
const ENTITY_ARRAY_KEYS = new Set([
  "customPlaces", "partyPins", "customRealms", "customEdges", "customRoads", "customRivers",
  "forestEdits", "hazards", "warZones", "chronicle", "tokens", "travelTrail", "sketches"
]);

function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function hasForbiddenOwnKey(obj) {
  for (const k of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(k)) return true;
  }
  return false;
}

/** Строгая проверка схемы резервной копии / импорта кампании. Возвращает `{ ok, keys, error }`. */
function validateCampaignPayload(obj) {
  if (!isPlainObject(obj) || !isPlainObject(obj.data)) {
    return { ok: false, keys: [], error: "Неверный формат файла экспорта vedmak-map." };
  }
  if (obj.schema !== undefined && (typeof obj.schema !== "string" || !obj.schema.startsWith("vedmak-map/"))) {
    return { ok: false, keys: [], error: "Неподдерживаемая схема файла экспорта vedmak-map." };
  }
  if (hasForbiddenOwnKey(obj.data)) {
    return { ok: false, keys: [], error: "Файл экспорта содержит недопустимые ключи." };
  }

  const validKeys = [];
  for (const key of WORLD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(obj.data, key) || obj.data[key] === undefined) continue;
    const val = obj.data[key];
    if (!isValidSliceShape(key, val)) {
      return { ok: false, keys: [], error: `Повреждённая структура среза «${key}» в файле экспорта.` };
    }
    if (ENTITY_ARRAY_KEYS.has(key)) {
      if (!Array.isArray(val) || !val.every(item => isPlainObject(item) && !hasForbiddenOwnKey(item))) {
        return { ok: false, keys: [], error: `Повреждённые элементы списка «${key}» в файле экспорта.` };
      }
    } else if (OVERRIDE_MAP_KEYS.has(key)) {
      if (!isPlainObject(val) || hasForbiddenOwnKey(val)) {
        return { ok: false, keys: [], error: `Повреждённый словарь «${key}» в файле экспорта.` };
      }
      for (const entry of Object.values(val)) {
        if (!isPlainObject(entry) || hasForbiddenOwnKey(entry)) {
          return { ok: false, keys: [], error: `Повреждённая запись в словаре «${key}» файла экспорта.` };
        }
      }
    } else if (key === "borderPalette") {
      if (!isPlainObject(val) || hasForbiddenOwnKey(val)) {
        return { ok: false, keys: [], error: "Повреждённая палитра границ в файле экспорта." };
      }
    } else if (key === "fog") {
      if (!isPlainObject(val) || hasForbiddenOwnKey(val)) {
        return { ok: false, keys: [], error: "Повреждённые данные тумана войны в файле экспорта." };
      }
      if (val.circles !== undefined && (!Array.isArray(val.circles) || !val.circles.every(isPlainObject))) {
        return { ok: false, keys: [], error: "Повреждённый список областей тумана войны в файле экспорта." };
      }
    } else if (key === "plannedRoute" && val !== null) {
      if (!isPlainObject(val) || hasForbiddenOwnKey(val)) {
        return { ok: false, keys: [], error: "Повреждённые данные плана пути в файле экспорта." };
      }
      if (val.coords !== undefined && !Array.isArray(val.coords)) {
        return { ok: false, keys: [], error: "Повреждённые координаты плана пути в файле экспорта." };
      }
      if (val.proposals !== undefined && (!Array.isArray(val.proposals) || !val.proposals.every(isPlainObject))) {
        return { ok: false, keys: [], error: "Повреждённые предложения маршрутов в файле экспорта." };
      }
    }
    validKeys.push(key);
  }

  if (!validKeys.length) {
    return { ok: false, keys: [], error: "Файл экспорта не содержит корректных данных карты vedmak-map." };
  }
  return { ok: true, keys: validKeys, error: "" };
}

/** Очистить снимок от секретов ведущего (gmOnly и gmNotes) перед записью в публично доступный файл мира. */
function stripGmSecretsFromSnapshot(snap) {
  const srcData = snap?.data || {};
  const cleanData = {};
  for (const key of WORLD_KEYS) {
    const val = srcData[key];
    if (val === undefined) continue;
    if (Array.isArray(val)) {
      const arr = [];
      for (const item of val) {
        if (!isPlainObject(item) || item.gmOnly) continue;
        const copy = foundry.utils.deepClone(item);
        delete copy.gmNotes;
        if (key === "tokens" && copy.isGroup && Array.isArray(copy.members)) {
          copy.members = copy.members
            .filter(m => isPlainObject(m) && !m.gmOnly)
            .map(m => {
              const mc = { ...m };
              delete mc.gmNotes;
              return mc;
            });
        }
        arr.push(copy);
      }
      cleanData[key] = arr;
    } else if (OVERRIDE_MAP_KEYS.has(key) && isPlainObject(val)) {
      const out = {};
      for (const [id, ov] of Object.entries(val)) {
        if (!isPlainObject(ov) || ov.gmOnly) continue;
        const copy = foundry.utils.deepClone(ov);
        delete copy.gmNotes;
        out[id] = copy;
      }
      cleanData[key] = out;
    } else {
      cleanData[key] = foundry.utils.deepClone(val);
    }
  }
  return {
    ...snap,
    secretsStripped: true,
    data: cleanData
  };
}

function peekCampaignState(mapId = DEFAULT_MAP_ID) {
  const data = {};
  for (const key of WORLD_KEYS) data[key] = peekMapSlice(key, mapId);
  return {
    schema: "vedmak-map/v2",
    moduleVersion: game.modules?.get?.(MOD_ID)?.version || "1.0.0",
    worldId: game.world?.id || "",
    mapId,
    exportedAt: new Date().toISOString(),
    data
  };
}

export function exportCampaignState(mapId = DEFAULT_MAP_ID) {
  assertGM("экспорт состояния карты");
  const data = {};
  for (const key of WORLD_KEYS) data[key] = getMapSlice(key, mapId);
  return {
    schema: "vedmak-map/v2",
    moduleVersion: game.modules?.get?.(MOD_ID)?.version || "1.0.0",
    worldId: game.world?.id || "",
    mapId,
    exportedAt: new Date().toISOString(),
    data
  };
}

/** Проверить, есть ли в текущем состоянии карты хоть какие-то пользовательские правки. */
function hasMeaningfulCampaignData(data) {
  if (!data || typeof data !== "object") return false;
  for (const key of WORLD_KEYS) {
    const v = data[key];
    if (Array.isArray(v) && v.length > 0) return true;
    if (key === "borderPalette" && v && typeof v === "object") {
      for (const [pk, pv] of Object.entries(DEFAULT_BORDER_PALETTE)) {
        if (v[pk] !== undefined && v[pk] !== pv) return true;
      }
      continue;
    }
    if (key === "fog" && v && typeof v === "object") {
      if (v.enabled || (Array.isArray(v.circles) && v.circles.length > 0)) return true;
      continue;
    }
    if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length > 0) return true;
  }
  return false;
}

function localBackupKey(mapId = DEFAULT_MAP_ID) {
  return `${MOD_ID}:backup:${game.world?.id || "world"}:${mapId}`;
}

function localBackupHashKey(mapId = DEFAULT_MAP_ID) {
  return `${MOD_ID}:backupHash:${game.world?.id || "world"}:${mapId}`;
}

function hashBackupData(data) {
  const str = JSON.stringify(data || {});
  let h1 = 2166136261 >>> 0;
  let h2 = 0x9e3779b9 >>> 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 16777619) >>> 0;
    h2 ^= ch;
    h2 = Math.imul(h2, 2246822519) >>> 0;
  }
  // Префикс v2 гарантирует перезапись старых несанитизированных файлов мира при следующем входе ведущего
  return `v2:${str.length}:${h1.toString(36)}:${h2.toString(36)}`;
}

function worldBackupPath(mapId = DEFAULT_MAP_ID) {
  const wid = game.world?.id;
  if (!wid) return null;
  const fname = mapId === DEFAULT_MAP_ID ? "vedmak-map-backup.json" : `vedmak-map-backup-${mapId}.json`;
  return { dir: `worlds/${wid}`, file: fname, url: `worlds/${wid}/${fname}` };
}

const backupTimers = new Map();
let suppressBackupDepth = 0;

function clearPendingBackupTimer(mapId = DEFAULT_MAP_ID) {
  const prev = backupTimers.get(mapId);
  if (prev) {
    clearTimeout(prev);
    backupTimers.delete(mapId);
  }
}

/** Сохранить страхующую автокопию правок кампании в localStorage ведущего (полная) и в папку мира (без секретов gmOnly/gmNotes). */
export function scheduleCampaignBackup(mapId = DEFAULT_MAP_ID) {
  if (suppressBackupDepth > 0 || !isGM()) return;
  clearPendingBackupTimer(mapId);
  const tid = setTimeout(() => {
    if (backupTimers.get(mapId) === tid) backupTimers.delete(mapId);
    writeCampaignBackupNow(mapId).catch(() => {});
  }, 4500);
  backupTimers.set(mapId, tid);
}

export async function writeCampaignBackupNow(mapId = DEFAULT_MAP_ID, opts = {}) {
  if (!isGM()) return false;
  clearPendingBackupTimer(mapId);
  const snap = opts?.preSnap || peekCampaignState(mapId);
  const dataHash = opts?.preHash || hashBackupData(snap.data);
  let prevHash = null;
  try { prevHash = localStorage.getItem(localBackupHashKey(mapId)); } catch { /* ignore */ }
  const fullJson = JSON.stringify(snap);
  try {
    localStorage.setItem(localBackupKey(mapId), fullJson);
  } catch { /* quota */ }
  if (prevHash === dataHash && !opts?.forceUpload) return true;

  // Файлы в worlds/<worldId>/ доступны игрокам по прямому HTTP-URL Foundry — пишем туда копию БЕЗ gmOnly и gmNotes
  const publicSnap = stripGmSecretsFromSnapshot(snap);
  const publicJson = JSON.stringify(publicSnap);
  const wp = worldBackupPath(mapId);
  const FP = foundry?.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (wp && FP?.upload) {
    try {
      const file = new File([publicJson], wp.file, { type: "application/json" });
      await FP.upload("data", wp.dir, file, {}, { notify: false });
      try {
        localStorage.setItem(localBackupHashKey(mapId), dataHash);
      } catch { /* quota */ }
    } catch { /* мир read-only или нет прав на upload — localStorage всё равно сохранён */ }
  }
  return true;
}

/** Прочитать последнюю автокопию (из localStorage ведущего или файла мира). */
export async function readAutoBackup(mapId = DEFAULT_MAP_ID) {
  if (!isGM()) return null;
  let fileSnap = null;
  const wp = worldBackupPath(mapId);
  if (wp) {
    try {
      const route = foundry?.utils?.getRoute ? foundry.utils.getRoute(wp.url) : `/${wp.url}`;
      const r = await fetch(`${route}?t=${Date.now()}`, { cache: "no-store" });
      if (r.ok) {
        const obj = await r.json();
        if (validateCampaignPayload(obj).ok && hasMeaningfulCampaignData(obj.data)) fileSnap = obj;
      }
    } catch { /* файла ещё нет */ }
  }
  let lsSnap = null;
  try {
    const raw = localStorage.getItem(localBackupKey(mapId));
    if (raw) {
      const obj = JSON.parse(raw);
      if (validateCampaignPayload(obj).ok && hasMeaningfulCampaignData(obj.data)) lsSnap = obj;
    }
  } catch { /* ignore */ }

  if (fileSnap && lsSnap) {
    const lsTs = Date.parse(lsSnap.exportedAt || 0) || 0;
    const fileTs = Date.parse(fileSnap.exportedAt || 0) || 0;
    // При равенстве времени предпочитаем локальную копию ведущего (она содержит и gmOnly/gmNotes)
    return (lsTs >= fileTs) ? lsSnap : fileSnap;
  }
  return lsSnap || fileSnap || null;
}

/**
 * Вызывается на `ready` для ведущего:
 *  - Все правки хранятся в БД мира Foundry (`scope: "world"`), поэтому при обновлении модуля не сбрасываются.
 *  - Если вдруг настройки мира пусты (например, после переустановки/переноса), но в папке мира или браузере
 *    есть автокопия — автоматически восстанавливает правки и создаёт свежий снимок.
 */
export async function ensureCampaignBackupSynced(mapId = DEFAULT_MAP_ID) {
  if (!isGM()) return false;
  const cur = peekCampaignState(mapId);
  if (hasMeaningfulCampaignData(cur.data)) {
    const dataHash = hashBackupData(cur.data);
    let lastHash = null;
    try { lastHash = localStorage.getItem(localBackupHashKey(mapId)); } catch { /* ignore */ }
    if (lastHash === dataHash) return false;
    // Тихо поддерживаем свежую автокопию в папке мира, только если данные реально изменились с последней выгрузки
    writeCampaignBackupNow(mapId, { preSnap: cur, preHash: dataHash }).catch(() => {});
    return false;
  }
  const backup = await readAutoBackup(mapId);
  if (!backup?.data) return false;
  suppressBackupDepth++;
  try {
    await importCampaignState(backup, mapId);
  } finally {
    suppressBackupDepth = Math.max(0, suppressBackupDepth - 1);
  }
  ui.notifications?.info?.("vedmak-map: ваши правки карты автоматически восстановлены из резервной копии мира.");
  return true;
}

export async function restoreFromAutoBackup(mapId = DEFAULT_MAP_ID) {
  assertGM("восстановление автокопии карты");
  const backup = await readAutoBackup(mapId);
  if (!backup?.data) {
    ui.notifications?.warn?.("Автоматическая резервная копия карты для этого мира не найдена.");
    return false;
  }
  await importCampaignState(backup, mapId);
  ui.notifications?.info?.("Данные карты восстановлены из резервной копии.");
  return true;
}

export async function importCampaignState(payload, mapId = DEFAULT_MAP_ID) {
  assertGM("импорт данных карты");
  let obj;
  if (typeof payload === "string") {
    try {
      obj = JSON.parse(payload);
    } catch {
      throw new Error("Не удалось разобрать JSON файла экспорта vedmak-map.");
    }
  } else {
    obj = payload;
  }
  const check = validateCampaignPayload(obj);
  if (!check.ok) {
    throw new Error(check.error || "Неверный формат файла экспорта vedmak-map.");
  }
  const rawTarget = String(mapId || obj.mapId || DEFAULT_MAP_ID);
  if (FORBIDDEN_KEYS.has(rawTarget) || !/^[\w-]{1,64}$/.test(rawTarget)) {
    throw new Error("Некорректный идентификатор карты в файле экспорта.");
  }
  const targetMap = rawTarget;
  clearPendingBackupTimer(targetMap);
  suppressBackupDepth++;
  beginHistoryBatch("импорт кампании", targetMap);
  try {
    for (const key of check.keys) {
      await setMapSlice(key, obj.data[key], targetMap);
    }
  } finally {
    endHistoryBatch();
    suppressBackupDepth = Math.max(0, suppressBackupDepth - 1);
  }
  scheduleCampaignBackup(targetMap);
  emitStoreChange("import");
  return true;
}

// Подключаем автобэкап к ядру хранилища без циклического импорта
setBackupScheduler(scheduleCampaignBackup);
