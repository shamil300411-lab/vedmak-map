/**
 * store-core.mjs — Ядро хранилища vedmak-map: регистрация настроек Foundry,
 * ревизии и реактивные слушатели, чтение/запись срезов (peekMapSlice / getMapSlice / setMapSlice),
 * viewPrefs и стек истории отката (Ctrl+Z / Ctrl+Y).
 */

import {
  MOD_ID, DEFAULT_MAP_ID, WORLD_KEYS, DEFAULT_SLICES, DEFAULT_VIEW_PREFS,
  HISTORY_MAX, COALESCE_KEYS, SLICE_UNDO_LABELS, isGM, assertGM
} from "./store-defaults.mjs";

const listeners = new Set();
const sliceRevisions = new Map();
let globalRevision = 1;
let cachedViewPrefs = null;
let cachedViewPrefsRev = -1;
let backupSchedulerFn = null;

/** Подключить планировщик автокопий (из store-backup.mjs без циклического импорта). */
export function setBackupScheduler(fn) {
  backupSchedulerFn = typeof fn === "function" ? fn : null;
}

export function getStoreRevision(key = "*") {
  if (key === "*") return globalRevision;
  return sliceRevisions.get(key) || 1;
}

export function onStoreChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function emitStoreChange(key = "*") {
  globalRevision++;
  if (key === "*") {
    for (const k of WORLD_KEYS) sliceRevisions.set(k, globalRevision);
    sliceRevisions.set("viewPrefs", globalRevision);
    sliceRevisions.set("personalPins", globalRevision);
  } else {
    sliceRevisions.set(key, globalRevision);
  }
  if (key === "*" || key === "viewPrefs") cachedViewPrefsRev = -1;
  for (const fn of listeners) {
    try { fn(key); } catch (err) { console.error(`${MOD_ID} | listener error:`, err); }
  }
}

export function registerSettings() {
  for (const key of WORLD_KEYS) {
    game.settings.register(MOD_ID, key, {
      scope: "world",
      config: false,
      type: Object,
      default: {},
      onChange: () => emitStoreChange(key)
    });
  }

  game.settings.register(MOD_ID, "viewPrefs", {
    scope: "client",
    config: false,
    type: Object,
    default: { ...DEFAULT_VIEW_PREFS },
    onChange: () => emitStoreChange("viewPrefs")
  });

  game.settings.register(MOD_ID, "showHandle", {
    name: "Язычок карты «Континент» сверху",
    hint: "Показывать стальной язычок открытия карты Континента по верхнему центру экрана.",
    scope: "client",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => emitStoreChange("showHandle")
  });

  game.settings.register(MOD_ID, "hotkeyEnabled", {
    name: "Клавиша M для открытия карты",
    hint: "Открывать и закрывать шторку «Континент» клавишей M (вне полей ввода).",
    scope: "client",
    config: true,
    type: Boolean,
    default: true
  });

  game.settings.register(MOD_ID, "allowPlayerSketches", {
    name: "Разрешить игрокам «Уголь разведчика»",
    hint: "Позволять игрокам рисовать и стирать свои тактические наброски прямо на карте Континента.",
    scope: "world",
    config: true,
    type: Boolean,
    default: true,
    onChange: () => emitStoreChange("allowPlayerSketches")
  });

  game.settings.register(MOD_ID, "patrolClock", {
    scope: "world",
    config: false,
    type: Object,
    default: {}
  });

  // Живая синхронизация личных меток игроков (ведущий видит все, игрок — свои)
  Hooks.on("updateUser", (user, diff) => {
    if (!user) return;
    if (!isGM() && user.id !== game.user?.id) return;
    if (foundry.utils.hasProperty(diff, `flags.${MOD_ID}.personalPins`)) {
      emitStoreChange("personalPins");
    }
  });
}

/* ------------------------------ Пользовательские настройки вида и срезы ------------------------------ */

export function getViewPrefs() {
  const rev = getStoreRevision("viewPrefs");
  if (cachedViewPrefs && cachedViewPrefsRev === rev) return cachedViewPrefs;
  const saved = game.settings.get(MOD_ID, "viewPrefs") ?? {};
  const merged = { ...DEFAULT_VIEW_PREFS, ...saved };
  // Миграция с v1.4.0: топографические изолинии теперь опциональны и выключены по умолчанию до явного нажатия кнопки «Рельеф»
  if (!saved._reliefOptIn) merged.showRelief = false;
  cachedViewPrefs = merged;
  cachedViewPrefsRev = rev;
  return cachedViewPrefs;
}

export async function setViewPrefs(patch) {
  const next = { ...getViewPrefs(), ...patch };
  if (patch && Object.prototype.hasOwnProperty.call(patch, "showRelief")) {
    next._reliefOptIn = true;
  }
  await game.settings.set(MOD_ID, "viewPrefs", next);
  return next;
}

const EMPTY_OBJ = Object.freeze({});
const EMPTY_ARR = Object.freeze([]);

/** Проверяет, соответствует ли значение среза ожидаемой схеме из DEFAULT_SLICES (защита от битых настроек и импорта). */
export function isValidSliceShape(key, val) {
  if (key === "plannedRoute") {
    return val === null || (typeof val === "object" && !Array.isArray(val));
  }
  const def = DEFAULT_SLICES[key]?.();
  if (Array.isArray(def)) return Array.isArray(val);
  if (def && typeof def === "object") {
    if (!val || typeof val !== "object" || Array.isArray(val)) return false;
    if (key === "fog" && val.circles !== undefined && !Array.isArray(val.circles)) return false;
    return true;
  }
  return val !== undefined;
}

/** Быстрое чтение среза БЕЗ `deepClone` (только для чтения в горячих циклах рендера тайлов и кэшей!). */
export function peekMapSlice(key, mapId = DEFAULT_MAP_ID) {
  const all = game.settings.get(MOD_ID, key);
  const val = (all && typeof all === "object" && !Array.isArray(all)) ? all[mapId] : undefined;
  if (val === undefined || !isValidSliceShape(key, val)) {
    const def = DEFAULT_SLICES[key]?.();
    if (Array.isArray(def) && def.length === 0) return EMPTY_ARR;
    if (def && typeof def === "object" && Object.keys(def).length === 0) return EMPTY_OBJ;
    return def;
  }
  if (key === "fog" || key === "borderPalette") {
    const def = DEFAULT_SLICES[key]();
    return { ...def, ...val };
  }
  return val;
}

export function getMapSlice(key, mapId = DEFAULT_MAP_ID) {
  const rawAll = game.settings.get(MOD_ID, key);
  const all = (rawAll && typeof rawAll === "object" && !Array.isArray(rawAll)) ? rawAll : {};
function fastClone(val) {
  if (val == null || typeof val !== "object") return val;
  if (typeof structuredClone === "function") {
    try { return structuredClone(val); } catch { /* fallback below */ }
  }
  return foundry.utils.deepClone(val);
}

  const val = all[mapId];
  const def = DEFAULT_SLICES[key]();
  if (val === undefined || !isValidSliceShape(key, val)) return def;
  // Для объектных настроек (палитра границ, туман) мягко дополняем новыми полями по умолчанию при обновлении модуля
  if (def && !Array.isArray(def) && typeof def === "object" && Object.keys(def).length > 0 && val && typeof val === "object" && !Array.isArray(val)) {
    return { ...def, ...fastClone(val) };
  }
  return fastClone(val);
}

const sliceWriteQueues = new Map();
const activeSliceLocks = new Map();

/**
 * Выполнить операцию чтения-изменения-записи среза строго по очереди на ключ среза (общая очередь для локальных правок ГМ и входящих сокетов).
 * Внутри `fn(lockToken)` передавайте `{ _lockToken: lockToken }` в `setMapSlice`, чтобы не ставить вложенную запись повторно в очередь.
 */
export function runSerializedSlice(key, fn) {
  const prev = sliceWriteQueues.get(key) ?? Promise.resolve();
  const run = prev.then(async () => {
    const token = Symbol(String(key));
    activeSliceLocks.set(key, token);
    try {
      return await fn(token);
    } finally {
      if (activeSliceLocks.get(key) === token) activeSliceLocks.delete(key);
    }
  });
  const tail = run.catch(() => {});
  sliceWriteQueues.set(key, tail);
  tail.then(() => { if (sliceWriteQueues.get(key) === tail) sliceWriteQueues.delete(key); });
  return run;
}

async function writeMapSliceDirect(key, value, mapId = DEFAULT_MAP_ID, opts = {}) {
  assertGM(`запись ${key}`);
  const shouldRecord = applyingHistoryDepth === 0 && opts.recordHistory !== false;
  const before = shouldRecord ? getMapSlice(key, mapId) : null;
  const prevAll = game.settings.get(MOD_ID, key);
  const all = (prevAll && typeof prevAll === "object") ? { ...prevAll } : {};
  const nextClone = fastClone(value);
  all[mapId] = nextClone;
  await game.settings.set(MOD_ID, key, all);
  if (shouldRecord) {
    recordSliceHistory(key, mapId, before, fastClone(nextClone), opts.label);
  }
  backupSchedulerFn?.(mapId);
  return value;
}

export async function setMapSlice(key, value, mapId = DEFAULT_MAP_ID, opts = {}) {
  assertGM(`запись ${key}`);
  if (opts?._lockToken && activeSliceLocks.get(key) === opts._lockToken) {
    return writeMapSliceDirect(key, value, mapId, opts);
  }
  return runSerializedSlice(key, () => writeMapSliceDirect(key, value, mapId, opts));
}

/* ------------------------------ История отката (Ctrl+Z / Ctrl+Y) ------------------------------ */

const undoStack = [];
const redoStack = [];
const historyListeners = new Set();
let applyingHistoryDepth = 0;
let historyQueue = Promise.resolve();
let activeHistoryBatch = null;

function runSerializedHistory(fn) {
  const next = historyQueue.then(fn, fn);
  historyQueue = next.catch(() => {});
  return next;
}

function notifyHistoryChange() {
  for (const fn of historyListeners) {
    try { fn(); } catch (err) { console.error(`${MOD_ID} | history listener error:`, err); }
  }
}

export function onHistoryChange(fn) {
  historyListeners.add(fn);
  return () => historyListeners.delete(fn);
}

function recordSliceHistory(key, mapId, before, after, customLabel = null) {
  const now = Date.now();
  const label = customLabel || SLICE_UNDO_LABELS[key] || key;
  if (activeHistoryBatch && activeHistoryBatch.mapId === mapId) {
    const existing = activeHistoryBatch.changes.find(c => c.key === key);
    if (existing) existing.after = after;
    else activeHistoryBatch.changes.push({ key, before, after });
    return;
  }
  const top = undoStack[undoStack.length - 1];
  if (COALESCE_KEYS.has(key) && top?.kind === "slice" && top.key === key && top.mapId === mapId && (now - top.ts) < 750) {
    top.after = after;
    top.ts = now;
    redoStack.length = 0;
    notifyHistoryChange();
    return;
  }
  undoStack.push({ kind: "slice", key, mapId, label, before, after, ts: now });
  if (undoStack.length > HISTORY_MAX) undoStack.shift();
  redoStack.length = 0;
  notifyHistoryChange();
}

export function recordPersonalPinsHistory(mapId, before, after, ownerId = null) {
  if (applyingHistoryDepth > 0) return;
  undoStack.push({ kind: "personalPins", mapId, ownerId, label: SLICE_UNDO_LABELS.personalPins, before, after, ts: Date.now() });
  if (undoStack.length > HISTORY_MAX) undoStack.shift();
  redoStack.length = 0;
  notifyHistoryChange();
}

export function beginHistoryBatch(label = "пакетная правка", mapId = DEFAULT_MAP_ID) {
  activeHistoryBatch = { label, mapId, changes: [] };
}

export function endHistoryBatch() {
  const b = activeHistoryBatch;
  activeHistoryBatch = null;
  if (!b || !b.changes.length) return;
  undoStack.push({ kind: "batch", mapId: b.mapId, label: b.label, changes: b.changes, ts: Date.now() });
  if (undoStack.length > HISTORY_MAX) undoStack.shift();
  redoStack.length = 0;
  notifyHistoryChange();
}

export function getHistoryState(mapId = DEFAULT_MAP_ID) {
  let undoEntry = null;
  for (let i = undoStack.length - 1; i >= 0; i--) {
    if (undoStack[i].mapId === mapId) { undoEntry = undoStack[i]; break; }
  }
  let redoEntry = null;
  for (let i = redoStack.length - 1; i >= 0; i--) {
    if (redoStack[i].mapId === mapId) { redoEntry = redoStack[i]; break; }
  }
  return {
    canUndo: !!undoEntry,
    canRedo: !!redoEntry,
    undoLabel: undoEntry?.label || "",
    redoLabel: redoEntry?.label || "",
    undoCount: undoStack.filter(e => e.mapId === mapId).length,
    redoCount: redoStack.filter(e => e.mapId === mapId).length
  };
}

async function applyHistoryEntry(entry, direction) {
  const useBefore = direction === "undo";
  applyingHistoryDepth++;
  try {
    if (entry.kind === "personalPins") {
      const targetUser = (entry.ownerId && isGM() ? game.users?.get(entry.ownerId) : null) ?? game.user;
      if (!targetUser) return;
      const all = foundry.utils.deepClone(targetUser.getFlag(MOD_ID, "personalPins") ?? {});
      all[entry.mapId] = foundry.utils.deepClone(useBefore ? entry.before : entry.after);
      await targetUser.setFlag(MOD_ID, "personalPins", all);
      emitStoreChange("personalPins");
      return;
    }
    if (entry.kind === "slice") {
      await setMapSlice(entry.key, useBefore ? entry.before : entry.after, entry.mapId, { recordHistory: false });
      return;
    }
    if (entry.kind === "batch") {
      const items = useBefore ? [...entry.changes].reverse() : entry.changes;
      for (const ch of items) {
        await setMapSlice(ch.key, useBefore ? ch.before : ch.after, entry.mapId, { recordHistory: false });
      }
    }
  } finally {
    applyingHistoryDepth = Math.max(0, applyingHistoryDepth - 1);
  }
}

export function undoLastMapChange(mapId = DEFAULT_MAP_ID) {
  return runSerializedHistory(async () => {
    let idx = -1;
    for (let i = undoStack.length - 1; i >= 0; i--) {
      if (undoStack[i].mapId === mapId) { idx = i; break; }
    }
    if (idx < 0) return { ok: false, label: "" };
    const entry = undoStack[idx];
    if (entry.kind !== "personalPins" && !isGM()) {
      return { ok: false, label: "" };
    }
    undoStack.splice(idx, 1);
    try {
      await applyHistoryEntry(entry, "undo");
    } catch (err) {
      undoStack.splice(Math.min(idx, undoStack.length), 0, entry);
      notifyHistoryChange();
      throw err;
    }
    redoStack.push(entry);
    if (redoStack.length > HISTORY_MAX) redoStack.shift();
    notifyHistoryChange();
    return { ok: true, label: entry.label };
  });
}

export function redoLastMapChange(mapId = DEFAULT_MAP_ID) {
  return runSerializedHistory(async () => {
    let idx = -1;
    for (let i = redoStack.length - 1; i >= 0; i--) {
      if (redoStack[i].mapId === mapId) { idx = i; break; }
    }
    if (idx < 0) return { ok: false, label: "" };
    const entry = redoStack[idx];
    if (entry.kind !== "personalPins" && !isGM()) {
      return { ok: false, label: "" };
    }
    redoStack.splice(idx, 1);
    try {
      await applyHistoryEntry(entry, "redo");
    } catch (err) {
      redoStack.splice(Math.min(idx, redoStack.length), 0, entry);
      notifyHistoryChange();
      throw err;
    }
    undoStack.push(entry);
    if (undoStack.length > HISTORY_MAX) undoStack.shift();
    notifyHistoryChange();
    return { ok: true, label: entry.label };
  });
}
