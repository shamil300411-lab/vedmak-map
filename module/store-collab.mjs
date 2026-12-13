/**
 * store-collab.mjs — Многопользовательское взаимодействие через сокет Foundry:
 * пинги, синхронизация камеры ведущего, живые курсоры, общие метки партии и «Уголь разведчика».
 */

import { MOD_ID, DEFAULT_MAP_ID, SOCKET_NAME, isGM, assertGM, isVisibleToUser } from "./store-defaults.mjs";
import { getMapSlice, setMapSlice } from "./store-core.mjs";

const pingListeners = new Set();
const syncViewListeners = new Set();
const cursorListeners = new Set();

export function onMapPing(fn) {
  pingListeners.add(fn);
  return () => pingListeners.delete(fn);
}

export function onSyncView(fn) {
  syncViewListeners.add(fn);
  return () => syncViewListeners.delete(fn);
}

/** Ведущий показывает текущий участок карты и зум всем игрокам. */
export function emitSyncView({ lng, lat, zoom, bearing = 0, pitch = 0, mapId = DEFAULT_MAP_ID } = {}) {
  assertGM("синхронизация вида карты игрокам");
  if (!Number.isFinite(Number(lng)) || !Number.isFinite(Number(lat))) return false;
  const payload = {
    op: "syncView",
    mapId,
    lng: Number(Number(lng).toFixed(4)),
    lat: Number(Number(lat).toFixed(4)),
    zoom: Number(Number(zoom || 5.4).toFixed(2)),
    bearing: Number(Number(bearing || 0).toFixed(1)),
    pitch: Number(Number(pitch || 0).toFixed(1)),
    userId: game.user?.id || "",
    userName: game.user?.name || "Ведущий"
  };
  game.socket?.emit?.(SOCKET_NAME, payload);
  return true;
}

/* ------------------------------ Общие метки партии ------------------------------ */

/** Общие метки партии (видны и ведущему, и всем игрокам; игроки сохраняют через сокет ведущего). */
export function getPartyPins(mapId = DEFAULT_MAP_ID) {
  return getMapSlice("partyPins", mapId);
}

export async function upsertPartyPin(pin, mapId = DEFAULT_MAP_ID) {
  const rawStamp = String(pin.stamp || "med_camp");
  const safeStamp = rawStamp.startsWith("med_") ? rawStamp : "med_camp";
  const entry = {
    id: pin.id || `pp_${foundry.utils.randomID(8)}`,
    ru: String(pin.ru ?? pin.name ?? "Метка партии").trim() || "Метка партии",
    stamp: safeStamp,
    lng: Number(Number(pin.lng).toFixed(4)),
    lat: Number(Number(pin.lat).toFixed(4)),
    desc: String(pin.desc ?? ""),
    authorId: String(pin.authorId || game.user?.id || ""),
    authorName: String(pin.authorName || game.user?.name || "Игрок"),
    partyPin: true
  };
  if (isGM()) {
    const list = getMapSlice("partyPins", mapId);
    const idx = list.findIndex(x => x.id === entry.id);
    if (idx >= 0) list[idx] = { ...list[idx], ...entry };
    else list.push(entry);
    await setMapSlice("partyPins", list, mapId);
    return entry;
  }
  if (!game.users?.activeGM) {
    ui.notifications?.warn?.("Для сохранения общей метки партии нужен ведущий в сети.");
    return null;
  }
  game.socket.emit(SOCKET_NAME, { op: "upsertPartyPin", mapId, pin: entry, userId: game.user.id });
  return entry;
}

export async function deletePartyPin(pinId, mapId = DEFAULT_MAP_ID) {
  if (isGM()) {
    const list = getMapSlice("partyPins", mapId).filter(x => x.id !== pinId);
    await setMapSlice("partyPins", list, mapId);
    return true;
  }
  if (!game.users?.activeGM) {
    ui.notifications?.warn?.("Для удаления общей метки партии нужен ведущий в сети.");
    return false;
  }
  game.socket.emit(SOCKET_NAME, { op: "deletePartyPin", mapId, pinId, userId: game.user.id });
  return true;
}

/* --------------------- «Уголь разведчика» (свободные тактические наброски на карте) --------------------- */

export function isPlayerSketchesAllowed() {
  try { return game.settings.get(MOD_ID, "allowPlayerSketches") !== false; }
  catch { return true; }
}

export async function setPlayerSketchesAllowed(on) {
  assertGM("настройка прав рисования игроков");
  await game.settings.set(MOD_ID, "allowPlayerSketches", !!on);
  return !!on;
}

export function canUserSketch() {
  return isGM() || isPlayerSketchesAllowed();
}

function normalizeSketchStroke(raw, user = game.user) {
  if (!raw || !Array.isArray(raw.coords) || raw.coords.length < 2) return null;
  const coords = [];
  for (let i = 0; i < Math.min(raw.coords.length, 240); i++) {
    const p = raw.coords[i];
    if (!Array.isArray(p) || !Number.isFinite(Number(p[0])) || !Number.isFinite(Number(p[1]))) continue;
    coords.push([Number(Number(p[0]).toFixed(4)), Number(Number(p[1]).toFixed(4))]);
  }
  if (coords.length < 2) return null;
  const isUserGM = !!user?.isGM;
  return {
    id: String(raw.id || "").startsWith("sk_") ? String(raw.id).slice(0, 32) : `sk_${foundry.utils.randomID(8)}`,
    coords,
    color: String(raw.color || user?.color?.css || user?.color || "#e8c06c").slice(0, 32),
    width: Math.max(1.5, Math.min(10, Number(raw.width) || 3.2)),
    dashed: !!raw.dashed,
    gmOnly: isUserGM ? !!raw.gmOnly : false,
    authorId: String(user?.id || ""),
    authorName: String(user?.name || (isUserGM ? "Ведущий" : "Игрок")).slice(0, 60),
    ts: Date.now()
  };
}

export function getVisibleSketches(mapId = DEFAULT_MAP_ID) {
  const list = getMapSlice("sketches", mapId) ?? [];
  return list.filter(s => Array.isArray(s?.coords) && s.coords.length >= 2 && isVisibleToUser(s));
}

export async function addSketchStroke(rawStroke, mapId = DEFAULT_MAP_ID) {
  if (!canUserSketch()) {
    ui.notifications?.warn?.("Ведущий временно отключил рисование «Углём разведчика» для игроков.");
    return null;
  }
  const entry = normalizeSketchStroke(rawStroke, game.user);
  if (!entry) return null;
  if (isGM()) {
    const list = getMapSlice("sketches", mapId);
    list.push(entry);
    if (list.length > 260) list.splice(0, list.length - 260);
    await setMapSlice("sketches", list, mapId);
    return entry;
  }
  if (!game.users?.activeGM) {
    ui.notifications?.warn?.("Чтобы сохранить набросок для всей группы, ведущий должен быть в сети.");
    return null;
  }
  game.socket?.emit?.(SOCKET_NAME, { op: "addSketch", mapId, stroke: entry, userId: game.user.id });
  return entry;
}

export async function deleteSketchStrokes(ids, mapId = DEFAULT_MAP_ID) {
  const idList = Array.isArray(ids) ? ids.filter(Boolean) : [];
  if (!idList.length) return false;
  const set = new Set(idList);
  if (isGM()) {
    const list = getMapSlice("sketches", mapId);
    const next = list.filter(s => !set.has(s.id));
    if (next.length === list.length) return false;
    await setMapSlice("sketches", next, mapId);
    return true;
  }
  if (!isPlayerSketchesAllowed() || !game.users?.activeGM) return false;
  game.socket?.emit?.(SOCKET_NAME, { op: "deleteSketches", mapId, ids: idList, userId: game.user.id });
  return true;
}

export async function undoSketchStroke(mapId = DEFAULT_MAP_ID) {
  if (isGM()) {
    const list = getMapSlice("sketches", mapId);
    if (!list.length) return false;
    list.pop();
    await setMapSlice("sketches", list, mapId);
    return true;
  }
  if (!isPlayerSketchesAllowed() || !game.users?.activeGM) return false;
  game.socket?.emit?.(SOCKET_NAME, { op: "undoSketch", mapId, userId: game.user.id });
  return true;
}

export async function clearSketches(mapId = DEFAULT_MAP_ID, onlyOwn = false) {
  if (isGM()) {
    const list = getMapSlice("sketches", mapId);
    const next = onlyOwn ? list.filter(s => s.authorId !== game.user.id) : [];
    if (next.length === list.length) return false;
    await setMapSlice("sketches", next, mapId);
    return true;
  }
  if (!isPlayerSketchesAllowed() || !game.users?.activeGM) return false;
  game.socket?.emit?.(SOCKET_NAME, { op: "clearOwnSketches", mapId, userId: game.user.id });
  return true;
}

/* --------------------- Живые курсоры и пинги --------------------- */

export function onCursorEvent(fn) {
  cursorListeners.add(fn);
  return () => cursorListeners.delete(fn);
}

export function emitCursorMove({ lng, lat, dt = 40, mapId = DEFAULT_MAP_ID, mode = "browse" } = {}) {
  if (!Number.isFinite(Number(lng)) || !Number.isFinite(Number(lat)) || !game.user?.id) return;
  game.socket?.emit?.(SOCKET_NAME, {
    op: "cursorMove",
    mapId,
    lng: Number(Number(lng).toFixed(5)),
    lat: Number(Number(lat).toFixed(5)),
    dt: Math.max(16, Math.min(200, Math.round(Number(dt) || 40))),
    mode: String(mode || "browse").slice(0, 24),
    userId: game.user.id,
    userName: game.user.name || (isGM() ? "Ведущий" : "Игрок"),
    color: String(game.user.color?.css || game.user.color || "#e8c06c")
  });
}

export function emitCursorLeave({ mapId = DEFAULT_MAP_ID } = {}) {
  if (!game.user?.id) return;
  game.socket?.emit?.(SOCKET_NAME, {
    op: "cursorLeave",
    mapId,
    userId: game.user.id
  });
}

/** Отправить живой пинг на карте всем игрокам и ведущему через сокет Foundry. */
export function emitMapPing({ lng, lat, mapId = DEFAULT_MAP_ID, pull = false } = {}) {
  if (!Number.isFinite(Number(lng)) || !Number.isFinite(Number(lat))) return;
  const payload = {
    op: "mapPing",
    mapId,
    lng: Number(Number(lng).toFixed(4)),
    lat: Number(Number(lat).toFixed(4)),
    pull: !!(pull && isGM()),
    userId: game.user?.id || "",
    userName: game.user?.name || (isGM() ? "Ведущий" : "Игрок"),
    color: String(game.user?.color?.css || game.user?.color || "#e8c06c")
  };
  // Показываем локально мгновенно и рассылаем остальным клиентам
  for (const fn of pingListeners) {
    try { fn(payload); } catch (err) { console.error(`${MOD_ID} | ping listener error:`, err); }
  }
  game.socket?.emit?.(SOCKET_NAME, payload);
}

/* Аудит R3 (SEC-1, MAP-1): автор сообщения — только от сервера Foundry (второй аргумент), id карты проверяется,
   а запись среза «прочитать — изменить — записать» идёт по очереди на ключ «срез:карта». */
const FORBIDDEN_MAP_IDS = new Set(["__proto__", "constructor", "prototype"]);
const KNOWN_SLICES = ["tokens", "places", "sketches", "partyPins", "fog", "hazards"];
function safeMapId(raw) {
  const id = String(raw || DEFAULT_MAP_ID);
  if (id === DEFAULT_MAP_ID) return id;
  if (FORBIDDEN_MAP_IDS.has(id) || !/^[\w-]{1,64}$/.test(id)) return null;
  // Чужой игрок не заводит новые карты в настройках мира: только те, у которых уже есть данные
  for (const key of KNOWN_SLICES) {
    let all = null;
    try { all = game.settings.get(MOD_ID, key); } catch { continue; }
    if (all && Object.prototype.hasOwnProperty.call(all, id)) return id;
  }
  return game.vedmakMap?.hasPreset?.(id) ? id : null;
}

const sliceQueues = new Map();
/** Выполнить fn строго после предыдущих записей с тем же ключом (одна очередь на срез карты). */
function serialByKey(key, fn) {
  const prev = sliceQueues.get(key) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => {});
  sliceQueues.set(key, tail);
  tail.then(() => { if (sliceQueues.get(key) === tail) sliceQueues.delete(key); });
  return run;
}

export function registerSocketHandler() {
  game.socket.on(SOCKET_NAME, async (msg, senderUserId) => {
    if (!msg) return;
    const sender = game.users.get(senderUserId || "") ?? null;
    // Живые пинги и синхронизация камеры ведущего приходят ВСЕМ клиентам
    if (msg.op === "mapPing") {
      if (!sender || !Number.isFinite(Number(msg.lng)) || !Number.isFinite(Number(msg.lat))) return;
      // «Притянуть всех к точке» — только от ведущего; автор пинга — настоящий отправитель
      const ping = { ...msg, pull: !!(msg.pull && sender.isGM), userId: sender.id,
        userName: sender.name || msg.userName, color: String(sender.color?.css || sender.color || msg.color || "#e8c06c") };
      for (const fn of pingListeners) {
        try { fn(ping); } catch (err) { console.error(`${MOD_ID} | ping listener error:`, err); }
      }
      return;
    }
    if (msg.op === "syncView") {
      if (!sender?.isGM || !Number.isFinite(Number(msg.lng)) || !Number.isFinite(Number(msg.lat))) return;
      for (const fn of syncViewListeners) {
        try { fn(msg); } catch (err) { console.error(`${MOD_ID} | syncView listener error:`, err); }
      }
      return;
    }
    if (msg.op === "cursorMove" || msg.op === "cursorLeave") {
      if (!sender || sender.id === game.user?.id) return;
      const cur = { ...msg, userId: sender.id };
      for (const fn of cursorListeners) {
        try { fn(cur); } catch (err) { console.error(`${MOD_ID} | cursor listener error:`, err); }
      }
      return;
    }
    if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
    const user = sender;
    if (!user) return;
    const mapId = safeMapId(msg.mapId);
    if (!mapId) return console.warn(`${MOD_ID} | отклонён id карты «${String(msg.mapId).slice(0, 40)}» от ${user.name}`);
    if (msg.op === "addSketch") {
      if (!user.isGM && !isPlayerSketchesAllowed()) return;
      const entry = normalizeSketchStroke(msg.stroke, user);
      if (!entry) return;
      return serialByKey(`sketches:${mapId}`, async () => {
        const list = getMapSlice("sketches", mapId);
        list.push(entry);
        if (list.length > 260) list.splice(0, list.length - 260);
        await setMapSlice("sketches", list, mapId, { recordHistory: false });
      });
    }
    if (msg.op === "deleteSketches") {
      if ((!user.isGM && !isPlayerSketchesAllowed()) || !Array.isArray(msg.ids)) return;
      const set = new Set(msg.ids);
      return serialByKey(`sketches:${mapId}`, async () => {
        const list = getMapSlice("sketches", mapId);
        const next = list.filter(s => !set.has(s.id) || (!user.isGM && s.authorId !== user.id));
        if (next.length !== list.length) await setMapSlice("sketches", next, mapId, { recordHistory: false });
      });
    }
    if (msg.op === "undoSketch") {
      if (!user.isGM && !isPlayerSketchesAllowed()) return;
      return serialByKey(`sketches:${mapId}`, async () => {
        const list = getMapSlice("sketches", mapId);
        let idx = -1;
        for (let i = list.length - 1; i >= 0; i--) {
          if (user.isGM || list[i].authorId === user.id) { idx = i; break; }
        }
        if (idx >= 0) {
          list.splice(idx, 1);
          await setMapSlice("sketches", list, mapId, { recordHistory: false });
        }
      });
    }
    if (msg.op === "clearOwnSketches") {
      if (!user.isGM && !isPlayerSketchesAllowed()) return;
      return serialByKey(`sketches:${mapId}`, async () => {
        const list = getMapSlice("sketches", mapId);
        const next = list.filter(s => s.authorId !== user.id);
        if (next.length !== list.length) await setMapSlice("sketches", next, mapId, { recordHistory: false });
      });
    }
    if (msg.op === "upsertPartyPin") {
      const pin = msg.pin;
      if (!pin || !Number.isFinite(Number(pin.lng)) || !Number.isFinite(Number(pin.lat))) return;
      return serialByKey(`partyPins:${mapId}`, async () => {
        const list = getMapSlice("partyPins", mapId);
        const existing = list.find(x => x.id === pin.id);
        if (existing && !user.isGM && existing.authorId && existing.authorId !== user.id) return;
        const rawStamp = String(pin.stamp || "med_camp").slice(0, 48);
        const clean = {
          id: existing ? existing.id : (String(pin.id || "").startsWith("pp_") ? String(pin.id).slice(0, 40) : `pp_${foundry.utils.randomID(8)}`),
          ru: String(pin.ru ?? "Метка партии").trim().slice(0, 80) || "Метка партии",
          stamp: rawStamp.startsWith("med_") ? rawStamp : "med_camp",
          lng: Number(Number(pin.lng).toFixed(4)),
          lat: Number(Number(pin.lat).toFixed(4)),
          desc: String(pin.desc ?? "").slice(0, 1200),
          authorId: existing?.authorId || user.id,
          authorName: existing?.authorName || user.name || "Игрок",
          partyPin: true
        };
        const idx = list.findIndex(x => x.id === clean.id);
        if (idx >= 0) list[idx] = clean;
        else list.push(clean);
        await setMapSlice("partyPins", list, mapId, { recordHistory: false });
      });
    }
    if (msg.op === "deletePartyPin") {
      if (!msg.pinId) return;
      return serialByKey(`partyPins:${mapId}`, async () => {
        const list = getMapSlice("partyPins", mapId);
        const target = list.find(x => x.id === msg.pinId);
        if (!target) return;
        if (!user.isGM && target.authorId && target.authorId !== user.id) return;
        await setMapSlice("partyPins", list.filter(x => x.id !== msg.pinId), mapId, { recordHistory: false });
      });
    }
    if (msg.op === "moveToken" || msg.op === "moveTokensBatch") {
      const batch = msg.op === "moveTokensBatch"
        ? (Array.isArray(msg.moves) ? msg.moves.slice(0, 64) : [])
        : [{ tokenId: msg.tokenId, lng: msg.lng, lat: msg.lat }];
      return serialByKey(`tokens:${mapId}`, async () => {
        const list = getMapSlice("tokens", mapId);
        // Аудит R3 (MAP-5): держава под фишкой пересчитывается сразу (у игрока ведущего-клиента для этого нет)
        const { findRealmAtPoint } = await import("./realms.mjs");
        let changed = false;
        let partyRealm = null;
        for (const item of batch) {
          const tok = list.find(t => t.id === item.tokenId);
          if (!tok || (!user.isGM && tok.gmOnly)) continue;
          if (!Number.isFinite(Number(item.lng)) || !Number.isFinite(Number(item.lat))) continue;
          let allowed = user.isGM;
          if (!allowed && tok.isGroup && Array.isArray(tok.members)) {
            for (const m of tok.members) {
              if (m.gmOnly || !m.actorUuid) continue;
              const actor = await fromUuid(m.actorUuid);
              if (actor?.testUserPermission?.(user, "OWNER")) { allowed = true; break; }
            }
          } else if (!allowed && tok.actorUuid) {
            const actor = await fromUuid(tok.actorUuid);
            allowed = !!actor?.testUserPermission?.(user, "OWNER");
          }
          if (!allowed) continue;
          tok.lng = Number(Number(item.lng).toFixed(4));
          tok.lat = Number(Number(item.lat).toFixed(4));
          const realm = findRealmAtPoint(tok.lng, tok.lat, mapId);
          tok.realmId = realm?.id || "";
          tok.realmName = realm?.ru || "";
          if (tok.party && realm) partyRealm = realm;
          changed = true;
        }
        if (changed) await setMapSlice("tokens", list, mapId, { recordHistory: false });
        if (partyRealm && !user.isGM) await game.vedmak?.continent?.syncRegionFromRealm?.(partyRealm);
      });
    }
  });
}
