/**
 * store-collab.mjs — Многопользовательское взаимодействие через сокет Foundry:
 * пинги, синхронизация камеры ведущего, живые курсоры, общие метки партии и «Уголь разведчика».
 */

import { MOD_ID, DEFAULT_MAP_ID, SOCKET_NAME, WORLD_KEYS, isGM, assertGM, isVisibleToUser, pathLengthKm, escHtml } from "./store-defaults.mjs";
import { getMapSlice, setMapSlice, runSerializedSlice } from "./store-core.mjs";

const MAX_PARTY_PINS = 150;
const PACE_SPEEDS = { foot: 24, army: 24, ride: 36, fast: 55, cart: 18, river: 45, ship: 120 };
const PACE_LABELS = {
  foot: "Пешком",
  army: "Воинский марш (армия)",
  ride: "Верхом",
  fast: "Почта / форсированный марш",
  cart: "Обоз / телега",
  river: "Речное судно",
  ship: "Морской корабль / драккар"
};

function clampCoord(lng, lat, digits = 4) {
  const x = Number(lng);
  const y = Number(lat);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const cx = Math.max(-180, Math.min(180, x));
  const cy = Math.max(-85, Math.min(85, y));
  return [Number(cx.toFixed(digits)), Number(cy.toFixed(digits))];
}

const pingListeners = new Set();
const syncViewListeners = new Set();
const cursorListeners = new Set();
const remoteMapPeers = new Set();
let localMapOpen = false;
let presenceHookBound = false;

export function hasRemoteMapPeers() {
  if (!remoteMapPeers.size) return false;
  for (const uid of remoteMapPeers) {
    if (!game.users?.get?.(uid)?.active) remoteMapPeers.delete(uid);
  }
  return remoteMapPeers.size > 0;
}

export function setLocalMapOpen(open) {
  const next = !!open;
  if (localMapOpen === next) return;
  localMapOpen = next;
  if (!localMapOpen) remoteMapPeers.clear();
  const hasOtherUsers = !!game.users?.some?.(u => u.active && !u.isSelf);
  if (!hasOtherUsers) return;
  game.socket?.emit?.(SOCKET_NAME, { op: "mapPresence", open: localMapOpen, wantReply: localMapOpen });
}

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

function sanitizeTomeUuids(raw, user = null) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const s = String(item ?? "").trim();
    if (!s || s.length > 140 || /[<>"'\u0000-\u001f]/.test(s) || seen.has(s)) continue;
    if (!/^(?:JournalEntry|Compendium)\./.test(s)) continue;
    if (user && !user.isGM && typeof fromUuidSync === "function") {
      const doc = fromUuidSync(s);
      if (doc && doc.testUserPermission?.(user, "OBSERVER") === false) continue;
    }
    seen.add(s);
    out.push(s);
    if (out.length >= 24) break;
  }
  return out;
}

export async function upsertPartyPin(pin, mapId = DEFAULT_MAP_ID) {
  const pt = clampCoord(pin?.lng, pin?.lat, 4);
  if (!pt) return null;
  const rawStamp = String(pin.stamp || "med_camp");
  const safeStamp = rawStamp.startsWith("med_") ? rawStamp : "med_camp";
  const gm = isGM();
  const entry = {
    id: pin.id || `pp_${foundry.utils.randomID(8)}`,
    ru: String(pin.ru ?? pin.name ?? "Метка партии").trim() || "Метка партии",
    stamp: safeStamp,
    lng: pt[0],
    lat: pt[1],
    desc: String(pin.desc ?? ""),
    tomeUuids: sanitizeTomeUuids(pin.tomeUuids, game.user),
    authorId: String(pin.authorId || game.user?.id || ""),
    authorName: String(pin.authorName || game.user?.name || "Игрок"),
    gmOnly: gm ? !!pin.gmOnly : false,
    partyPin: true
  };
  if (gm) {
    return runSerializedSlice("partyPins", async lock => {
      const list = getMapSlice("partyPins", mapId);
      const idx = list.findIndex(x => x.id === entry.id);
      if (idx >= 0) {
        const existing = list[idx];
        const merged = {
          ...existing,
          ...entry,
          authorId: existing.authorId || entry.authorId,
          authorName: existing.authorName || entry.authorName,
          gmOnly: pin.gmOnly !== undefined ? !!pin.gmOnly : !!existing.gmOnly
        };
        list[idx] = merged;
        await setMapSlice("partyPins", list, mapId, { _lockToken: lock });
        return merged;
      }
      list.push(entry);
      if (list.length > MAX_PARTY_PINS) list.splice(0, list.length - MAX_PARTY_PINS);
      await setMapSlice("partyPins", list, mapId, { _lockToken: lock });
      return entry;
    });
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
    return runSerializedSlice("partyPins", async lock => {
      const list = getMapSlice("partyPins", mapId).filter(x => x.id !== pinId);
      await setMapSlice("partyPins", list, mapId, { _lockToken: lock });
      return true;
    });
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
    if (!Array.isArray(p)) continue;
    const pt = clampCoord(p[0], p[1], 4);
    if (pt) coords.push(pt);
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
    return runSerializedSlice("sketches", async lock => {
      const list = getMapSlice("sketches", mapId);
      list.push(entry);
      if (list.length > 260) list.splice(0, list.length - 260);
      await setMapSlice("sketches", list, mapId, { _lockToken: lock });
      return entry;
    });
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
    return runSerializedSlice("sketches", async lock => {
      const list = getMapSlice("sketches", mapId);
      const next = list.filter(s => !set.has(s.id));
      if (next.length === list.length) return false;
      await setMapSlice("sketches", next, mapId, { _lockToken: lock });
      return true;
    });
  }
  if (!isPlayerSketchesAllowed() || !game.users?.activeGM) return false;
  game.socket?.emit?.(SOCKET_NAME, { op: "deleteSketches", mapId, ids: idList, userId: game.user.id });
  return true;
}

export async function undoSketchStroke(mapId = DEFAULT_MAP_ID) {
  if (isGM()) {
    return runSerializedSlice("sketches", async lock => {
      const list = getMapSlice("sketches", mapId);
      if (!list.length) return false;
      list.pop();
      await setMapSlice("sketches", list, mapId, { _lockToken: lock });
      return true;
    });
  }
  if (!isPlayerSketchesAllowed() || !game.users?.activeGM) return false;
  game.socket?.emit?.(SOCKET_NAME, { op: "undoSketch", mapId, userId: game.user.id });
  return true;
}

export async function clearSketches(mapId = DEFAULT_MAP_ID, onlyOwn = false) {
  if (isGM()) {
    return runSerializedSlice("sketches", async lock => {
      const list = getMapSlice("sketches", mapId);
      const next = onlyOwn ? list.filter(s => s.authorId !== game.user.id) : [];
      if (next.length === list.length) return false;
      await setMapSlice("sketches", next, mapId, { _lockToken: lock });
      return true;
    });
  }
  if (!isPlayerSketchesAllowed() || !game.users?.activeGM) return false;
  game.socket?.emit?.(SOCKET_NAME, { op: "clearOwnSketches", mapId, userId: game.user.id });
  return true;
}

/* --------------------- Предложенные игроками маршруты (PLAN 4.366) --------------------- */

function normalizeProposedRoute(raw, user = game.user) {
  if (!raw || !Array.isArray(raw.coords) || raw.coords.length < 2) return null;
  const coords = [];
  for (let i = 0; i < Math.min(raw.coords.length, 300); i++) {
    const p = raw.coords[i];
    if (!Array.isArray(p)) continue;
    const pt = clampCoord(p[0], p[1], 4);
    if (pt) coords.push(pt);
  }
  if (coords.length < 2) return null;
  // Серверный пересчёт дистанции и сроков по проверенным координатам Меркатора
  const kmVal = Math.max(0, Math.round(pathLengthKm(coords)));
  const rawPaceKey = String(raw.paceKey || "ride").slice(0, 24);
  const paceKey = Object.prototype.hasOwnProperty.call(PACE_SPEEDS, rawPaceKey) ? rawPaceKey : "ride";
  const baseSpeed = PACE_SPEEDS[paceKey];
  const minDays = kmVal > 0 ? kmVal / (baseSpeed * 1.5) : 0;
  const maxDays = kmVal > 0 ? kmVal / Math.max(4, baseSpeed * 0.25) : 0;
  const rawDays = Number(raw.days);
  const daysVal = kmVal <= 0
    ? 0
    : (Number.isFinite(rawDays) && rawDays > 0
      ? Math.max(minDays, Math.min(maxDays, rawDays))
      : kmVal / baseSpeed);
  const daysLabel = daysVal < 0.1
    ? "0 дн."
    : daysVal < 1
      ? `${Math.max(1, Math.round(daysVal * 24))} ч.`
      : `${daysVal.toFixed(1)} дн.`;
  return {
    id: String(raw.id || "").startsWith("prop_") ? String(raw.id).slice(0, 40) : `prop_${foundry.utils.randomID(8)}`,
    authorId: String(user?.id || ""),
    authorName: String(user?.name || (user?.isGM ? "Ведущий" : "Игрок")).slice(0, 60),
    from: String(raw.from ?? "").trim().slice(0, 80),
    to: String(raw.to ?? "").trim().slice(0, 80),
    km: kmVal,
    days: Number(daysVal.toFixed(2)),
    daysLabel,
    paceKey,
    paceLabel: PACE_LABELS[paceKey],
    roadNames: Array.isArray(raw.roadNames) ? raw.roadNames.slice(0, 12).map(s => String(s).slice(0, 60)) : [],
    fromPlaceId: String(raw.fromPlaceId || "").slice(0, 64),
    toPlaceId: String(raw.toPlaceId || "").slice(0, 64),
    coords,
    createdAt: Date.now()
  };
}

/** Список активных предложенных маршрутов игроков для карты mapId. */
export function getProposedRoutes(mapId = DEFAULT_MAP_ID) {
  const raw = getMapSlice("plannedRoute", mapId);
  const list = Array.isArray(raw?.proposals) ? raw.proposals : [];
  return list.filter(p => p && Array.isArray(p.coords) && p.coords.length >= 2);
}

async function writeProposalsSlice(mapId, nextProposals, { activePlan = undefined, recordHistory = false, _lockToken = null } = {}) {
  const cur = getMapSlice("plannedRoute", mapId);
  let base = activePlan;
  if (base === undefined) {
    if (cur && Array.isArray(cur.coords) && cur.coords.length >= 2) {
      const { proposals: _old, ...rest } = cur;
      base = rest;
    } else {
      base = null;
    }
  }
  const cleanProps = Array.isArray(nextProposals) ? nextProposals : [];
  const value = base
    ? { ...base, ...(cleanProps.length ? { proposals: cleanProps } : {}) }
    : (cleanProps.length ? { proposals: cleanProps } : null);
  await setMapSlice("plannedRoute", value, mapId, { recordHistory, ...(_lockToken ? { _lockToken } : {}) });
  return value;
}

function appendProposalList(existingList, entry, actorUser = null) {
  const existing = existingList.find(p => p.id === entry.id);
  const canReplace = !!(existing && (actorUser?.isGM || (existing.authorId && existing.authorId === entry.authorId)));
  const finalEntry = (existing && !canReplace)
    ? { ...entry, id: `prop_${foundry.utils.randomID(8)}` }
    : entry;
  const list = canReplace
    ? existingList.filter(p => p.id !== finalEntry.id)
    : [...existingList];
  // Не более 3 одновременных предложений от одного игрока (старое вытесняется)
  const own = list.filter(p => p.authorId === finalEntry.authorId);
  if (own.length >= 3) {
    const oldestId = own[0].id;
    const rmIdx = list.findIndex(p => p.id === oldestId);
    if (rmIdx >= 0) list.splice(rmIdx, 1);
  }
  list.push(finalEntry);
  if (list.length > 12) list.splice(0, list.length - 12);
  return list;
}

/** Предложить рассчитанный маршрут ведущему (работает у игроков по сокету и у ведущего напрямую). */
export async function proposeRoute(rawProposal, mapId = DEFAULT_MAP_ID) {
  const entry = normalizeProposedRoute(rawProposal, game.user);
  if (!entry) return null;
  if (isGM()) {
    return runSerializedSlice("plannedRoute", async lock => {
      const next = appendProposalList(getProposedRoutes(mapId), entry, game.user);
      await writeProposalsSlice(mapId, next, { _lockToken: lock });
      return entry;
    });
  }
  if (!game.users?.activeGM) {
    ui.notifications?.warn?.("Чтобы предложить маршрут ведущему, ведущий должен быть в сети.");
    return null;
  }
  game.socket?.emit?.(SOCKET_NAME, { op: "proposeRoute", mapId, proposal: entry, userId: game.user.id });
  return entry;
}

/** Удалить/отклонить предложенный маршрут (ГМ — любой; игрок — только свой по сокету). */
export async function removeProposedRoute(proposalId, mapId = DEFAULT_MAP_ID) {
  if (!proposalId) return false;
  if (isGM()) {
    return runSerializedSlice("plannedRoute", async lock => {
      const cur = getProposedRoutes(mapId);
      const next = cur.filter(p => p.id !== proposalId);
      if (next.length === cur.length) return false;
      await writeProposalsSlice(mapId, next, { _lockToken: lock });
      return true;
    });
  }
  if (!game.users?.activeGM) {
    ui.notifications?.warn?.("Для отзыва предложенного маршрута нужен ведущий в сети.");
    return false;
  }
  game.socket?.emit?.(SOCKET_NAME, { op: "removeProposedRoute", mapId, proposalId, userId: game.user.id });
  return true;
}

/** Утвердить предложенный маршрут игрока как официальный «План пути» (только ГМ) и убрать его из предложений. */
export async function approveProposedRoute(proposalId, mapId = DEFAULT_MAP_ID, opts = {}) {
  assertGM("утверждение маршрута");
  return runSerializedSlice("plannedRoute", async lock => {
    const cur = getProposedRoutes(mapId);
    const target = cur.find(p => p.id === proposalId);
    if (!target) return null;
    const remaining = cur.filter(p => p.id !== proposalId);
    const autoTitle = (target.from && target.to)
      ? `${target.from} → ${target.to}`
      : (target.to ? `Путь к ${target.to}` : (target.from ? `Из ${target.from}` : "План пути"));
    const plan = {
      id: `pr_${foundry.utils.randomID(7)}`,
      title: String(opts.title || autoTitle).trim() || "План пути",
      coords: target.coords.map(p => [Number(Number(p[0]).toFixed(4)), Number(Number(p[1]).toFixed(4))]),
      paceKey: String(target.paceKey || "ride"),
      paceLabel: String(target.paceLabel || "Верхом"),
      distanceKm: Math.round(Number(target.km) || 0),
      days: Number(Number(target.days || 0).toFixed(2)),
      daysLabel: String(target.daysLabel || ""),
      roadNames: Array.isArray(target.roadNames) ? target.roadNames.slice(0, 12) : [],
      waypoints: Array.isArray(opts.waypoints) ? opts.waypoints.slice(0, 40) : [],
      color: String(opts.color || "#5ed6b8"),
      fromPlaceId: String(target.fromPlaceId || ""),
      toPlaceId: String(target.toPlaceId || ""),
      proposedBy: String(target.authorName || ""),
      updatedAt: Date.now()
    };
    await writeProposalsSlice(mapId, remaining, { activePlan: plan, recordHistory: true, _lockToken: lock });
    return plan;
  });
}

/* --------------------- Живые курсоры и пинги --------------------- */

export function onCursorEvent(fn) {
  cursorListeners.add(fn);
  return () => cursorListeners.delete(fn);
}

export function emitCursorMove({ lng, lat, dt = 115, mapId = DEFAULT_MAP_ID, mode = "browse" } = {}) {
  if (!hasRemoteMapPeers() || !Number.isFinite(Number(lng)) || !Number.isFinite(Number(lat)) || !game.user?.id) return;
  const pkt = {
    op: "cursorMove",
    lng: Number(Number(lng).toFixed(4)),
    lat: Number(Number(lat).toFixed(4)),
    dt: Math.max(20, Math.min(240, Math.round(Number(dt) || 115)))
  };
  if (mapId && mapId !== DEFAULT_MAP_ID) pkt.mapId = mapId;
  if (mode && mode !== "browse") pkt.mode = String(mode).slice(0, 16);
  game.socket?.emit?.(SOCKET_NAME, pkt);
}

export function emitCursorLeave({ mapId = DEFAULT_MAP_ID } = {}) {
  if (!hasRemoteMapPeers() || !game.user?.id) return;
  const pkt = { op: "cursorLeave" };
  if (mapId && mapId !== DEFAULT_MAP_ID) pkt.mapId = mapId;
  game.socket?.emit?.(SOCKET_NAME, pkt);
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
   а запись среза «прочитать — изменить — записать» идёт по общей очереди `runSerializedSlice` с локальными правками ГМ. */
const FORBIDDEN_MAP_IDS = new Set(["__proto__", "constructor", "prototype"]);
function safeMapId(raw) {
  const id = String(raw || DEFAULT_MAP_ID);
  if (id === DEFAULT_MAP_ID) return id;
  if (FORBIDDEN_MAP_IDS.has(id) || !/^[\w-]{1,64}$/.test(id)) return null;
  // Зарегистрированный пресет карты (включая кастомные карты до первой записи в БД мира)
  if (game.vedmakMap?.hasPreset?.(id)) return id;
  // Или карта, для которой уже есть сохранённые срезы в настройках мира
  for (const key of WORLD_KEYS) {
    let all = null;
    try { all = game.settings.get(MOD_ID, key); } catch { continue; }
    if (all && Object.prototype.hasOwnProperty.call(all, id)) return id;
  }
  return null;
}

export function registerSocketHandler() {
  if (!presenceHookBound && globalThis.Hooks?.on) {
    presenceHookBound = true;
    Hooks.on("userConnected", (u, connected) => {
      if (!connected && u?.id) remoteMapPeers.delete(u.id);
    });
  }
  game.socket.on(SOCKET_NAME, async (msg, senderUserId) => {
    if (!msg) return;
    const sender = game.users.get(senderUserId || "") ?? null;
    if (msg.op === "mapPresence") {
      if (!sender || sender.id === game.user?.id) return;
      if (msg.open) {
        remoteMapPeers.add(sender.id);
        if (msg.wantReply && localMapOpen) {
          game.socket?.emit?.(SOCKET_NAME, { op: "mapPresence", open: true });
        }
      } else {
        remoteMapPeers.delete(sender.id);
        if (cursorListeners.size) {
          const cur = { op: "cursorLeave", userId: sender.id };
          for (const fn of cursorListeners) {
            try { fn(cur); } catch (err) { console.error(`${MOD_ID} | cursor listener error:`, err); }
          }
        }
      }
      return;
    }
    // Живые пинги и синхронизация камеры ведущего приходят ВСЕМ клиентам
    if (msg.op === "mapPing") {
      if (!sender) return;
      const pt = clampCoord(msg.lng, msg.lat, 4);
      if (!pt) return;
      // «Притянуть всех к точке» — только от ведущего; автор пинга — настоящий отправитель
      const ping = {
        ...msg,
        lng: pt[0],
        lat: pt[1],
        pull: !!(msg.pull && sender.isGM),
        userId: sender.id,
        userName: sender.name || (sender.isGM ? "Ведущий" : "Игрок"),
        color: String(sender.color?.css || sender.color || "#e8c06c")
      };
      for (const fn of pingListeners) {
        try { fn(ping); } catch (err) { console.error(`${MOD_ID} | ping listener error:`, err); }
      }
      return;
    }
    if (msg.op === "syncView") {
      if (!sender?.isGM) return;
      const pt = clampCoord(msg.lng, msg.lat, 4);
      if (!pt) return;
      const cleanView = {
        ...msg,
        lng: pt[0],
        lat: pt[1],
        zoom: Number.isFinite(Number(msg.zoom)) ? Math.max(0, Math.min(22, Number(msg.zoom))) : 5.4,
        bearing: Number.isFinite(Number(msg.bearing)) ? Math.max(-360, Math.min(360, Number(msg.bearing))) : 0,
        pitch: Number.isFinite(Number(msg.pitch)) ? Math.max(0, Math.min(85, Number(msg.pitch))) : 0,
        userId: sender.id,
        userName: sender.name || "Ведущий"
      };
      for (const fn of syncViewListeners) {
        try { fn(cleanView); } catch (err) { console.error(`${MOD_ID} | syncView listener error:`, err); }
      }
      return;
    }
    if (msg.op === "cursorMove" || msg.op === "cursorLeave") {
      if (!sender || sender.id === game.user?.id) return;
      if (msg.op === "cursorMove") {
        remoteMapPeers.add(sender.id);
        if (!localMapOpen || !cursorListeners.size) return;
        const pt = clampCoord(msg.lng, msg.lat, 4);
        if (!pt) return;
        const cur = {
          op: "cursorMove",
          mapId: msg.mapId || DEFAULT_MAP_ID,
          lng: pt[0],
          lat: pt[1],
          dt: Math.max(20, Math.min(240, Math.round(Number(msg.dt) || 115))),
          mode: String(msg.mode || "browse").slice(0, 16),
          userId: sender.id,
          userName: String(sender.name || (sender.isGM ? "Ведущий" : "Игрок")).slice(0, 60),
          color: String(sender.color?.css || sender.color || "#e8c06c").slice(0, 32)
        };
        for (const fn of cursorListeners) {
          try { fn(cur); } catch (err) { console.error(`${MOD_ID} | cursor listener error:`, err); }
        }
        return;
      }
      if (!cursorListeners.size) return;
      const cur = { op: "cursorLeave", mapId: msg.mapId || DEFAULT_MAP_ID, userId: sender.id };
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
      return runSerializedSlice("sketches", async lock => {
        const list = getMapSlice("sketches", mapId);
        list.push(entry);
        if (list.length > 260) list.splice(0, list.length - 260);
        await setMapSlice("sketches", list, mapId, { recordHistory: false, _lockToken: lock });
      });
    }
    if (msg.op === "deleteSketches") {
      if ((!user.isGM && !isPlayerSketchesAllowed()) || !Array.isArray(msg.ids)) return;
      const set = new Set(msg.ids);
      return runSerializedSlice("sketches", async lock => {
        const list = getMapSlice("sketches", mapId);
        const next = list.filter(s => !set.has(s.id) || (!user.isGM && s.authorId !== user.id));
        if (next.length !== list.length) await setMapSlice("sketches", next, mapId, { recordHistory: false, _lockToken: lock });
      });
    }
    if (msg.op === "undoSketch") {
      if (!user.isGM && !isPlayerSketchesAllowed()) return;
      return runSerializedSlice("sketches", async lock => {
        const list = getMapSlice("sketches", mapId);
        let idx = -1;
        for (let i = list.length - 1; i >= 0; i--) {
          if (user.isGM || list[i].authorId === user.id) { idx = i; break; }
        }
        if (idx >= 0) {
          list.splice(idx, 1);
          await setMapSlice("sketches", list, mapId, { recordHistory: false, _lockToken: lock });
        }
      });
    }
    if (msg.op === "clearOwnSketches") {
      if (!user.isGM && !isPlayerSketchesAllowed()) return;
      return runSerializedSlice("sketches", async lock => {
        const list = getMapSlice("sketches", mapId);
        const next = list.filter(s => s.authorId !== user.id);
        if (next.length !== list.length) await setMapSlice("sketches", next, mapId, { recordHistory: false, _lockToken: lock });
      });
    }
    if (msg.op === "upsertPartyPin") {
      const pin = msg.pin;
      const pt = clampCoord(pin?.lng, pin?.lat, 4);
      if (!pin || !pt) return;
      return runSerializedSlice("partyPins", async lock => {
        const list = getMapSlice("partyPins", mapId);
        const existing = list.find(x => x.id === pin.id);
        if (existing && !user.isGM && (existing.gmOnly || !existing.authorId || existing.authorId !== user.id)) return;
        const rawStamp = String(pin.stamp || "med_camp").slice(0, 48);
        const clean = {
          id: existing ? existing.id : (String(pin.id || "").startsWith("pp_") ? String(pin.id).slice(0, 40) : `pp_${foundry.utils.randomID(8)}`),
          ru: String(pin.ru ?? "Метка партии").trim().slice(0, 80) || "Метка партии",
          stamp: rawStamp.startsWith("med_") ? rawStamp : "med_camp",
          lng: pt[0],
          lat: pt[1],
          desc: String(pin.desc ?? "").slice(0, 1200),
          tomeUuids: sanitizeTomeUuids(pin.tomeUuids, user),
          authorId: existing?.authorId || user.id,
          authorName: existing?.authorName || user.name || "Игрок",
          gmOnly: user.isGM ? !!pin.gmOnly : false,
          partyPin: true
        };
        const idx = list.findIndex(x => x.id === clean.id);
        if (idx >= 0) {
          list[idx] = clean;
        } else {
          if (list.length >= MAX_PARTY_PINS) {
            if (!user.isGM) return;
            list.splice(0, list.length - (MAX_PARTY_PINS - 1));
          }
          list.push(clean);
        }
        await setMapSlice("partyPins", list, mapId, { recordHistory: false, _lockToken: lock });
      });
    }
    if (msg.op === "deletePartyPin") {
      if (!msg.pinId) return;
      return runSerializedSlice("partyPins", async lock => {
        const list = getMapSlice("partyPins", mapId);
        const target = list.find(x => x.id === msg.pinId);
        if (!target) return;
        if (!user.isGM && (target.gmOnly || target.authorId !== user.id)) return;
        await setMapSlice("partyPins", list.filter(x => x.id !== msg.pinId), mapId, { recordHistory: false, _lockToken: lock });
      });
    }
    if (msg.op === "proposeRoute") {
      const entry = normalizeProposedRoute(msg.proposal, user);
      if (!entry) return;
      return runSerializedSlice("plannedRoute", async lock => {
        const next = appendProposalList(getProposedRoutes(mapId), entry, user);
        await writeProposalsSlice(mapId, next, { _lockToken: lock });
        const routeTitle = (entry.from && entry.to)
          ? `${entry.from} → ${entry.to}`
          : (entry.to || entry.from || "маршрут");
        ui.notifications?.info?.(`${escHtml(entry.authorName)} предложил маршрут: ${escHtml(routeTitle)} (${entry.km} км).`);
      });
    }
    if (msg.op === "removeProposedRoute") {
      if (!msg.proposalId) return;
      return runSerializedSlice("plannedRoute", async lock => {
        const cur = getProposedRoutes(mapId);
        const target = cur.find(x => x.id === msg.proposalId);
        if (!target) return;
        if (!user.isGM && target.authorId !== user.id) return;
        const next = cur.filter(x => x.id !== msg.proposalId);
        await writeProposalsSlice(mapId, next, { _lockToken: lock });
      });
    }
    if (msg.op === "moveToken" || msg.op === "moveTokensBatch") {
      const batch = msg.op === "moveTokensBatch"
        ? (Array.isArray(msg.moves) ? msg.moves.slice(0, 64) : [])
        : [{ tokenId: msg.tokenId, lng: msg.lng, lat: msg.lat }];
      // Прогреваем полигоны держав ДО захвата очереди и расчёта realmId (защита от «холодного» клиента ГМ, не открывавшего карту)
      const { findRealmAtPoint, loadRealmsAssets, getCanonicalRealms } = await import("./realms.mjs");
      await loadRealmsAssets().catch(() => {});
      const realmsReady = mapId !== DEFAULT_MAP_ID || getCanonicalRealms().length > 0;
      return runSerializedSlice("tokens", async lock => {
        const list = getMapSlice("tokens", mapId);
        let changed = false;
        let partyRealm = null;
        for (const item of batch) {
          const tok = list.find(t => t.id === item.tokenId);
          if (!tok || (!user.isGM && tok.gmOnly)) continue;
          const pt = clampCoord(item.lng, item.lat, 4);
          if (!pt) continue;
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
          tok.lng = pt[0];
          tok.lat = pt[1];
          const realm = findRealmAtPoint(tok.lng, tok.lat, mapId);
          if (realm) {
            tok.realmId = realm.id || "";
            tok.realmName = realm.ru || "";
          } else if (realmsReady) {
            tok.realmId = "";
            tok.realmName = "";
          }
          if (tok.party && realm) partyRealm = realm;
          changed = true;
        }
        if (changed) await setMapSlice("tokens", list, mapId, { recordHistory: false, _lockToken: lock });
        if (partyRealm && !user.isGM) await game.vedmak?.continent?.syncRegionFromRealm?.(partyRealm);
      });
    }
  });
}
