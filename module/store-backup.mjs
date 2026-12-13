/**
 * store-backup.mjs — Экспорт/импорт JSON кампании и автоматическое резервное копирование
 * правок карты в localStorage и файл мира `worlds/<worldId>/vedmak-map-backup.json`.
 */

import { MOD_ID, DEFAULT_MAP_ID, WORLD_KEYS, DEFAULT_BORDER_PALETTE, isGM, assertGM } from "./store-defaults.mjs";
import {
  getMapSlice, setMapSlice, isValidSliceShape, beginHistoryBatch, endHistoryBatch, emitStoreChange, setBackupScheduler
} from "./store-core.mjs";

export function exportCampaignState(mapId = DEFAULT_MAP_ID) {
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
  return `${str.length}:${h1.toString(36)}:${h2.toString(36)}`;
}

function worldBackupPath(mapId = DEFAULT_MAP_ID) {
  const wid = game.world?.id;
  if (!wid) return null;
  const fname = mapId === DEFAULT_MAP_ID ? "vedmak-map-backup.json" : `vedmak-map-backup-${mapId}.json`;
  return { dir: `worlds/${wid}`, file: fname, url: `worlds/${wid}/${fname}` };
}

let backupTimer = 0;
let suppressBackup = false;

/** Сохранить страхующую автокопию правок кампании в localStorage и в папку мира `worlds/<worldId>/vedmak-map-backup.json`. */
export function scheduleCampaignBackup(mapId = DEFAULT_MAP_ID) {
  if (suppressBackup || !isGM()) return;
  clearTimeout(backupTimer);
  backupTimer = setTimeout(() => {
    backupTimer = 0;
    writeCampaignBackupNow(mapId).catch(() => {});
  }, 1200);
}

export async function writeCampaignBackupNow(mapId = DEFAULT_MAP_ID, opts = {}) {
  if (!isGM()) return false;
  const snap = opts?.preSnap || exportCampaignState(mapId);
  const dataHash = opts?.preHash || hashBackupData(snap.data);
  const json = JSON.stringify(snap);
  try {
    localStorage.setItem(localBackupKey(mapId), json);
  } catch { /* quota */ }

  const wp = worldBackupPath(mapId);
  const FP = foundry?.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (wp && FP?.upload) {
    try {
      const file = new File([json], wp.file, { type: "application/json" });
      await FP.upload("data", wp.dir, file, {}, { notify: false });
      try {
        localStorage.setItem(localBackupHashKey(mapId), dataHash);
      } catch { /* quota */ }
    } catch { /* мир read-only или нет прав на upload — localStorage всё равно сохранён */ }
  }
  return true;
}

/** Прочитать последнюю автокопию (из файла мира или localStorage). */
export async function readAutoBackup(mapId = DEFAULT_MAP_ID) {
  let fileSnap = null;
  const wp = worldBackupPath(mapId);
  if (wp) {
    try {
      const route = foundry?.utils?.getRoute ? foundry.utils.getRoute(wp.url) : `/${wp.url}`;
      const r = await fetch(`${route}?t=${Date.now()}`, { cache: "no-store" });
      if (r.ok) {
        const obj = await r.json();
        if (obj?.data && hasMeaningfulCampaignData(obj.data)) fileSnap = obj;
      }
    } catch { /* файла ещё нет */ }
  }
  let lsSnap = null;
  try {
    const raw = localStorage.getItem(localBackupKey(mapId));
    if (raw) {
      const obj = JSON.parse(raw);
      if (obj?.data && hasMeaningfulCampaignData(obj.data)) lsSnap = obj;
    }
  } catch { /* ignore */ }

  if (fileSnap && lsSnap) {
    return (Date.parse(fileSnap.exportedAt || 0) >= Date.parse(lsSnap.exportedAt || 0)) ? fileSnap : lsSnap;
  }
  return fileSnap || lsSnap || null;
}

/**
 * Вызывается на `ready` для ведущего:
 *  - Все правки хранятся в БД мира Foundry (`scope: "world"`), поэтому при обновлении модуля не сбрасываются.
 *  - Если вдруг настройки мира пусты (например, после переустановки/переноса), но в папке мира или браузере
 *    есть автокопия — автоматически восстанавливает правки и создаёт свежий снимок.
 */
export async function ensureCampaignBackupSynced(mapId = DEFAULT_MAP_ID) {
  if (!isGM()) return false;
  const cur = exportCampaignState(mapId);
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
  suppressBackup = true;
  try {
    await importCampaignState(backup, mapId);
  } finally {
    suppressBackup = false;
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
  const obj = typeof payload === "string" ? JSON.parse(payload) : payload;
  if (!obj || typeof obj !== "object" || !obj.data || typeof obj.data !== "object") {
    throw new Error("Неверный формат файла экспорта vedmak-map.");
  }
  const targetMap = mapId || obj.mapId || DEFAULT_MAP_ID;
  suppressBackup = true;
  beginHistoryBatch("импорт кампании", targetMap);
  try {
    for (const key of WORLD_KEYS) {
      if (obj.data[key] !== undefined && isValidSliceShape(key, obj.data[key])) {
        await setMapSlice(key, obj.data[key], targetMap);
      }
    }
  } finally {
    endHistoryBatch();
    suppressBackup = false;
  }
  scheduleCampaignBackup(targetMap);
  emitStoreChange("import");
  return true;
}

// Подключаем автобэкап к ядру хранилища без циклического импорта
setBackupScheduler(scheduleCampaignBackup);
