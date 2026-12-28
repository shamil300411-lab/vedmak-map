/**
 * store.mjs — Единая точка доступа к хранилищу кампании vedmak-map (с сегментацией по mapId).
 * Делегирует базовые подсистемы в специализированные модули (без циклических импортов):
 *  - store-defaults.mjs — константы, схемы срезов по умолчанию, права, геодезия и календарь vedmak;
 *  - store-core.mjs     — настройки Foundry, ревизии, чтение/запись срезов и стек Ctrl+Z/Ctrl+Y;
 *  - store-tokens.mjs   — фишки актёров и группировка отряда;
 *  - store-collab.mjs   — сокеты, пинги, синхронизация камеры, курсоры, метки партии и «Уголь»;
 *  - store-backup.mjs   — экспорт/импорт JSON и страхующие автокопии мира.
 * Здесь оставлены компактные CRUD-операции над сущностями карты (поселения, границы, пути, реки, лес, угрозы, летопись, туман).
 */

import {
  MOD_ID, DEFAULT_MAP_ID, DEFAULT_BORDER_PALETTE, DEFAULT_SLICES,
  isGM, assertGM, haversineKm, vedmakDate
} from "./store-defaults.mjs";
import {
  emitStoreChange, getMapSlice, setMapSlice, recordPersonalPinsHistory
} from "./store-core.mjs";

export {
  MOD_ID, MOD_PATH, DEFAULT_MAP_ID, SOCKET_NAME, DEFAULT_BORDER_PALETTE, DEFAULT_VIEW_PREFS,
  isGM, assertGM, isVisibleToUser, sanitizeForUser,
  haversineKm, pathLengthKm, escHtml, formatLngLat,
  vedmakDate, vedmakWeather, travelSeasonMultiplier, advanceVedmakDays
} from "./store-defaults.mjs";

export {
  getStoreRevision, onStoreChange, emitStoreChange, registerSettings,
  getViewPrefs, setViewPrefs, peekMapSlice, getMapSlice, setMapSlice, runSerializedSlice,
  onHistoryChange, beginHistoryBatch, endHistoryBatch, getHistoryState,
  undoLastMapChange, redoLastMapChange
} from "./store-core.mjs";

export {
  canUserMoveToken, upsertToken, deleteToken, deleteTokensBatch,
  suggestGroupName, groupTokens, ungroupToken, extractMemberFromGroup,
  addMemberToGroup, updateGroupMeta, movePartyTokens, moveToken, moveTokensBatch,
  setTokenPatrol, advancePatrolTokens
} from "./store-tokens.mjs";

export {
  onMapPing, onSyncView, emitSyncView,
  getPartyPins, upsertPartyPin, deletePartyPin,
  isPlayerSketchesAllowed, setPlayerSketchesAllowed, canUserSketch,
  getVisibleSketches, addSketchStroke, deleteSketchStrokes, undoSketchStroke, clearSketches,
  getProposedRoutes, proposeRoute, removeProposedRoute, approveProposedRoute,
  onCursorEvent, emitCursorMove, emitCursorLeave, emitMapPing, registerSocketHandler,
  setLocalMapOpen, hasRemoteMapPeers
} from "./store-collab.mjs";

export {
  exportCampaignState, scheduleCampaignBackup, writeCampaignBackupNow,
  readAutoBackup, ensureCampaignBackupSynced, restoreFromAutoBackup, importCampaignState
} from "./store-backup.mjs";

/* ------------------------------ Операции с поселениями ------------------------------ */

export function normalizeTomeUuids(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const s = String(item ?? "").trim();
    if (!s || s.length > 140 || /[<>"'\u0000-\u001f]/.test(s) || seen.has(s)) continue;
    if (!/^(?:JournalEntry|Compendium)\./.test(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= 24) break;
  }
  return out;
}

export async function patchPlaceOverride(placeId, patch, mapId = DEFAULT_MAP_ID) {
  assertGM("правка поселения");
  const map = getMapSlice("placesOverrides", mapId);
  const cur = map[placeId] ?? {};
  const next = { ...cur, ...patch };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) delete next[k];
  }
  map[placeId] = next;
  return setMapSlice("placesOverrides", map, mapId);
}

export async function resetPlaceOverride(placeId, mapId = DEFAULT_MAP_ID) {
  assertGM("сброс поселения");
  const map = getMapSlice("placesOverrides", mapId);
  delete map[placeId];
  return setMapSlice("placesOverrides", map, mapId);
}

export async function upsertCustomPlace(place, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение поселения");
  const list = getMapSlice("customPlaces", mapId);
  const id = place.id || `cp_${foundry.utils.randomID(8)}`;
  const entry = {
    id,
    ru: String(place.ru ?? place.name ?? "Новое поселение").trim() || "Новое поселение",
    realm: String(place.realm ?? ""),
    tier: Math.min(4, Math.max(1, Number(place.tier) || 3)),
    stamp: String(place.stamp || "town_fortified"),
    lng: Number(place.lng),
    lat: Number(place.lat),
    scale: Number(place.scale) || 1,
    minZoom: (place.minZoom !== null && place.minZoom !== undefined && place.minZoom !== "" && Number.isFinite(Number(place.minZoom)) && Number(place.minZoom) > 0)
      ? Number(place.minZoom)
      : null,
    desc: String(place.desc ?? ""),
    gmNotes: String(place.gmNotes ?? ""),
    gmOnly: !!place.gmOnly,
    actorUuid: String(place.actorUuid ?? ""),
    sceneUuid: String(place.sceneUuid ?? ""),
    sceneLevelId: String(place.sceneLevelId ?? ""),
    journalUuid: String(place.journalUuid ?? ""),
    tomeUuids: normalizeTomeUuids(place.tomeUuids),
    marketNotes: String(place.marketNotes ?? ""),
    customImg: String(place.customImg ?? ""),
    custom: true
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  await setMapSlice("customPlaces", list, mapId);
  return entry;
}

export async function deletePlace(placeId, isCustom, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление поселения");
  if (isCustom) {
    const list = getMapSlice("customPlaces", mapId).filter(x => x.id !== placeId);
    await setMapSlice("customPlaces", list, mapId);
  } else {
    await patchPlaceOverride(placeId, { deleted: true }, mapId);
  }
}

/* ------------------------------ Личные метки игроков («Мои метки») ------------------------------ */

function resolvePersonalPinOwner(ownerId, pinId, mapId) {
  if (isGM()) {
    if (ownerId) {
      const byOwner = game.users?.get?.(ownerId);
      if (byOwner) return byOwner;
    }
    if (pinId) {
      for (const u of (game.users ?? [])) {
        const list = u?.getFlag?.(MOD_ID, "personalPins")?.[mapId];
        if (Array.isArray(list) && list.some(x => x.id === pinId)) return u;
      }
    }
  }
  return game.user;
}

export function getPersonalPins(mapId = DEFAULT_MAP_ID) {
  const curId = game.user?.id ?? "";
  if (!isGM()) {
    const all = game.user?.getFlag?.(MOD_ID, "personalPins") ?? {};
    const list = Array.isArray(all[mapId]) ? all[mapId] : [];
    return foundry.utils.deepClone(list).map(pin => ({
      ...pin,
      ownerId: curId,
      ownerName: game.user?.name ?? "",
      foreignPersonal: false
    }));
  }
  const out = [];
  const users = [...(game.users ?? (game.user ? [game.user] : []))];
  for (const u of users) {
    const all = u?.getFlag?.(MOD_ID, "personalPins");
    const list = all && Array.isArray(all[mapId]) ? all[mapId] : [];
    for (const pin of list) {
      out.push({
        ...foundry.utils.deepClone(pin),
        ownerId: u.id,
        ownerName: u.name ?? "",
        foreignPersonal: u.id !== curId
      });
    }
  }
  return out;
}

export async function upsertPersonalPin(pin, mapId = DEFAULT_MAP_ID) {
  const id = pin.id || `pin_${foundry.utils.randomID(8)}`;
  const targetUser = resolvePersonalPinOwner(pin.ownerId, pin.id, mapId);
  if (!targetUser) return null;
  const all = foundry.utils.deepClone(targetUser.getFlag(MOD_ID, "personalPins") ?? {});
  const before = foundry.utils.deepClone(Array.isArray(all[mapId]) ? all[mapId] : []);
  const list = Array.isArray(all[mapId]) ? [...all[mapId]] : [];
  const rawStamp = String(pin.stamp || "med_camp");
  const entry = {
    id,
    ru: String(pin.ru ?? pin.name ?? "Моя метка").trim() || "Моя метка",
    stamp: rawStamp.startsWith("med_") ? rawStamp : "med_camp",
    lng: Number(pin.lng),
    lat: Number(pin.lat),
    desc: String(pin.desc ?? ""),
    tomeUuids: normalizeTomeUuids(pin.tomeUuids),
    personal: true
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  all[mapId] = list;
  await targetUser.setFlag(MOD_ID, "personalPins", all);
  recordPersonalPinsHistory(mapId, before, foundry.utils.deepClone(list), targetUser.id);
  emitStoreChange("personalPins");
  return {
    ...entry,
    ownerId: targetUser.id,
    ownerName: targetUser.name ?? "",
    foreignPersonal: targetUser.id !== game.user?.id
  };
}

export async function deletePersonalPin(pinId, mapId = DEFAULT_MAP_ID, ownerId = null) {
  const targetUser = resolvePersonalPinOwner(ownerId, pinId, mapId);
  if (!targetUser) return;
  const all = foundry.utils.deepClone(targetUser.getFlag(MOD_ID, "personalPins") ?? {});
  const before = foundry.utils.deepClone(Array.isArray(all[mapId]) ? all[mapId] : []);
  all[mapId] = (all[mapId] ?? []).filter(x => x.id !== pinId);
  await targetUser.setFlag(MOD_ID, "personalPins", all);
  recordPersonalPinsHistory(mapId, before, foundry.utils.deepClone(all[mapId]), targetUser.id);
  emitStoreChange("personalPins");
}

/* ------------------------------ Провинции, границы и пользовательские области ------------------------------ */

export async function patchRealmOverride(realmId, patch, mapId = DEFAULT_MAP_ID) {
  assertGM("правка провинции");
  const map = getMapSlice("realmsOverrides", mapId);
  const next = { ...(map[realmId] ?? {}), ...patch };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) delete next[k];
  }
  map[realmId] = next;
  return setMapSlice("realmsOverrides", map, mapId);
}

export async function resetRealmOverride(realmId, mapId = DEFAULT_MAP_ID) {
  assertGM("сброс провинции");
  const map = getMapSlice("realmsOverrides", mapId);
  delete map[realmId];
  return setMapSlice("realmsOverrides", map, mapId);
}

export async function upsertCustomRealm(realm, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение области");
  const list = getMapSlice("customRealms", mapId);
  const id = realm.id || `cr_${foundry.utils.randomID(8)}`;
  const fillCol = String(realm.color || "#8c5c42");
  const entry = {
    id,
    ru: String(realm.ru ?? "Новая область").trim() || "Новая область",
    bloc: String(realm.bloc || "custom"),
    color: fillCol,
    borderColor: String(realm.borderColor || fillCol),
    borderWidth: Math.max(0.3, Math.min(8, Number(realm.borderWidth) || 1.4)),
    borderOpacity: Number.isFinite(Number(realm.borderOpacity)) ? Math.max(0.1, Math.min(1, Number(realm.borderOpacity))) : 0.72,
    ruler: String(realm.ruler ?? ""),
    herald: String(realm.herald ?? ""),
    borderStyle: String(realm.borderStyle || "dashed"),
    smooth: realm.smooth !== false,
    hideFill: !!realm.hideFill,
    hideLabel: !!realm.hideLabel,
    desc: String(realm.desc ?? ""),
    gmNotes: String(realm.gmNotes ?? ""),
    gmOnly: !!realm.gmOnly,
    coords: realm.coords,
    rawCoords: realm.rawCoords || realm.coords,
    custom: true
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  await setMapSlice("customRealms", list, mapId);
  return entry;
}

export async function deleteCustomRealm(realmId, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление области");
  const list = getMapSlice("customRealms", mapId).filter(x => x.id !== realmId);
  return setMapSlice("customRealms", list, mapId);
}

export async function deleteRealm(realmId, isCustom, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление области");
  if (isCustom) return deleteCustomRealm(realmId, mapId);
  return patchRealmOverride(realmId, { deleted: true }, mapId);
}

export async function patchEdgeOverride(edgeId, patch, mapId = DEFAULT_MAP_ID) {
  assertGM("правка границы");
  const map = getMapSlice("edgesOverrides", mapId);
  const next = { ...(map[edgeId] ?? {}), ...patch };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) delete next[k];
  }
  map[edgeId] = next;
  return setMapSlice("edgesOverrides", map, mapId);
}

export async function resetEdgeOverride(edgeId, mapId = DEFAULT_MAP_ID) {
  assertGM("сброс границы");
  const map = getMapSlice("edgesOverrides", mapId);
  delete map[edgeId];
  return setMapSlice("edgesOverrides", map, mapId);
}

export async function upsertCustomEdge(edge, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение границы");
  const list = getMapSlice("customEdges", mapId);
  const id = edge.id || `ce_${foundry.utils.randomID(8)}`;
  const entry = {
    id,
    ru: String(edge.ru ?? "Новая граница").trim() || "Новая граница",
    border_tier: String(edge.border_tier || "kingdom"),
    style: String(edge.style || "dashed"),     // "dashed" | "dotted" | "solid" | "frontline"
    color: String(edge.color || "#c8bca2"),
    accentColor: String(edge.accentColor || "#cfa86e"),
    opacity: Number.isFinite(Number(edge.opacity)) ? Math.max(0.1, Math.min(1, Number(edge.opacity))) : 0.72,
    width: Math.max(0.3, Math.min(8, Number(edge.width) || 1.4)),
    smooth: edge.smooth !== false,
    gmOnly: !!edge.gmOnly,
    desc: String(edge.desc ?? ""),
    gmNotes: String(edge.gmNotes ?? ""),
    coords: edge.coords,
    rawCoords: edge.rawCoords || edge.coords,
    custom: true
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  await setMapSlice("customEdges", list, mapId);
  return entry;
}

export async function deleteCustomEdge(edgeId, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление границы");
  const list = getMapSlice("customEdges", mapId).filter(x => x.id !== edgeId);
  return setMapSlice("customEdges", list, mapId);
}

export function getBorderPalette(mapId = DEFAULT_MAP_ID) {
  const saved = getMapSlice("borderPalette", mapId) || {};
  return { ...DEFAULT_BORDER_PALETTE, ...saved };
}

export async function setBorderPalette(patch, mapId = DEFAULT_MAP_ID) {
  assertGM("палитра цветов границ");
  const next = { ...getBorderPalette(mapId), ...patch };
  return setMapSlice("borderPalette", next, mapId);
}

export async function resetBorderPalette(mapId = DEFAULT_MAP_ID) {
  assertGM("сброс палитры границ");
  return setMapSlice("borderPalette", { ...DEFAULT_BORDER_PALETTE }, mapId);
}

export async function resetAllBordersToCanon(mapId = DEFAULT_MAP_ID) {
  assertGM("полный сброс границ к канону 1272");
  await setMapSlice("realmsOverrides", {}, mapId);
  await setMapSlice("edgesOverrides", {}, mapId);
  await setMapSlice("borderPalette", { ...DEFAULT_BORDER_PALETTE }, mapId);
  return true;
}

/* ------------------------------ Дороги, угрозы и летопись ------------------------------ */

export async function patchRoadOverride(roadId, patch, mapId = DEFAULT_MAP_ID) {
  assertGM("правка тракта");
  const map = getMapSlice("roadsOverrides", mapId);
  const next = { ...(map[roadId] ?? {}), ...patch };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) delete next[k];
  }
  map[roadId] = next;
  return setMapSlice("roadsOverrides", map, mapId);
}

export async function resetRoadOverride(roadId, mapId = DEFAULT_MAP_ID) {
  assertGM("сброс тракта к канону");
  const map = getMapSlice("roadsOverrides", mapId);
  delete map[roadId];
  return setMapSlice("roadsOverrides", map, mapId);
}

export async function upsertCustomRoad(road, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение тракта");
  const list = getMapSlice("customRoads", mapId);
  const id = road.id || `rd_${foundry.utils.randomID(8)}`;
  const entry = {
    id,
    ru: String(road.ru ?? "Новый тракт").trim() || "Новый тракт",
    kind: String(road.kind || "road"),
    speedKmDay: road.speedKmDay ? Number(road.speedKmDay) : null,
    gmOnly: !!road.gmOnly,
    coords: road.coords,
    custom: true
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  await setMapSlice("customRoads", list, mapId);
  return entry;
}

export async function deleteCustomRoad(roadId, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление тракта");
  const list = getMapSlice("customRoads", mapId).filter(x => x.id !== roadId);
  return setMapSlice("customRoads", list, mapId);
}

export async function upsertHazard(hazard, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение зоны угрозы");
  const list = getMapSlice("hazards", mapId);
  const id = hazard.id || `hz_${foundry.utils.randomID(8)}`;
  const entry = {
    id,
    name: String(hazard.name ?? "Очаг угрозы").trim() || "Очаг угрозы",
    category: String(hazard.category || "monster"),
    threat: String(hazard.threat || "Средняя"),
    skulls: Math.max(1, Math.min(5, Number(hazard.skulls) || 3)),
    client: String(hazard.client ?? ""),
    reward: String(hazard.reward ?? ""),
    lng: Number(hazard.lng),
    lat: Number(hazard.lat),
    radiusKm: Math.max(5, Math.min(800, Number(hazard.radiusKm) || 45)),
    desc: String(hazard.desc ?? ""),
    gmNotes: String(hazard.gmNotes ?? ""),
    journalUuid: String(hazard.journalUuid ?? ""),
    monsterUuid: String(hazard.monsterUuid ?? ""),
    monsterCount: Math.max(1, Math.min(50, Number(hazard.monsterCount) || 1)),
    contractId: String(hazard.contractId ?? ""),
    gmOnly: !!hazard.gmOnly
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  await setMapSlice("hazards", list, mapId);
  return entry;
}

export async function updateHazardReward(hazardId, reward, mapId = DEFAULT_MAP_ID) {
  if (!isGM()) return null;
  const list = getMapSlice("hazards", mapId);
  const hz = list.find(x => x.id === hazardId);
  if (!hz) return null;
  hz.reward = String(reward ?? "");
  await setMapSlice("hazards", list, mapId);
  return hz;
}

export async function deleteHazard(id, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление зоны угрозы");
  return setMapSlice("hazards", getMapSlice("hazards", mapId).filter(x => x.id !== id), mapId);
}

const VALID_WAR_KINDS = new Set(["frontline", "occupied", "besieged", "raids", "blockade", "patrol"]);
const VALID_WAR_CONTROLLERS = new Set(["north", "south", "contested", "neutral"]);

export async function upsertWarZone(zone, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение зоны фронта");
  const list = getMapSlice("warZones", mapId);
  const id = zone.id || `wz_${foundry.utils.randomID(8)}`;
  const isPoly = zone.shape === "polygon" && Array.isArray(zone.coords) && zone.coords.length > 0;
  const rawPct = zone.priceModPct;
  const hasCustomPct = rawPct !== undefined && rawPct !== null && rawPct !== "" && Number.isFinite(Number(rawPct));
  const entry = {
    id,
    name: String(zone.name ?? "Зона боевых действий").trim() || "Зона боевых действий",
    kind: VALID_WAR_KINDS.has(zone.kind) ? zone.kind : "frontline",
    controller: VALID_WAR_CONTROLLERS.has(zone.controller) ? zone.controller : "contested",
    intensity: Math.max(1, Math.min(3, Math.round(Number(zone.intensity) || 2))),
    shape: isPoly ? "polygon" : "circle",
    lng: Number((Number.isFinite(Number(zone.lng)) ? Number(zone.lng) : 0).toFixed(4)),
    lat: Number((Number.isFinite(Number(zone.lat)) ? Number(zone.lat) : 0).toFixed(4)),
    radiusKm: Math.max(10, Math.min(900, Number(zone.radiusKm) || 90)),
    ...(isPoly ? { coords: zone.coords } : {}),
    realmId: String(zone.realmId ?? "").trim(),
    priceModPct: hasCustomPct ? Math.max(-50, Math.min(100, Math.round(Number(rawPct)))) : null,
    gmOnly: !!zone.gmOnly,
    desc: String(zone.desc ?? ""),
    gmNotes: String(zone.gmNotes ?? "")
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  await setMapSlice("warZones", list, mapId);
  return entry;
}

export async function deleteWarZone(id, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление зоны фронта");
  return setMapSlice("warZones", getMapSlice("warZones", mapId).filter(x => x.id !== id), mapId);
}

export async function upsertChronicle(ev, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение записи летописи");
  const list = getMapSlice("chronicle", mapId);
  const id = ev.id || `ch_${foundry.utils.randomID(8)}`;
  const entry = {
    id,
    title: String(ev.title ?? "Событие").trim() || "Событие",
    dateLabel: String(ev.dateLabel ?? vedmakDate().dateLabel),
    worldTime: Number.isFinite(Number(ev.worldTime)) ? Number(ev.worldTime) : (game.time?.worldTime ?? 0),
    lng: Number(ev.lng),
    lat: Number(ev.lat),
    text: String(ev.text ?? ""),
    showInTrail: ev.showInTrail !== false,
    gmOnly: !!ev.gmOnly
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  list.sort((a, b) => (a.worldTime ?? 0) - (b.worldTime ?? 0));
  await setMapSlice("chronicle", list, mapId);
  return entry;
}

export async function deleteChronicle(id, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление записи летописи");
  return setMapSlice("chronicle", getMapSlice("chronicle", mapId).filter(x => x.id !== id), mapId);
}

/* ------------------------------ Реки и кисть леса ------------------------------ */

export async function patchRiverOverride(riverId, patch, mapId = DEFAULT_MAP_ID) {
  assertGM("правка реки");
  const map = getMapSlice("riversOverrides", mapId);
  const next = { ...(map[riverId] ?? {}), ...patch };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined) delete next[k];
  }
  map[riverId] = next;
  return setMapSlice("riversOverrides", map, mapId);
}

export async function resetRiverOverride(riverId, mapId = DEFAULT_MAP_ID) {
  assertGM("сброс реки к канону");
  const map = getMapSlice("riversOverrides", mapId);
  delete map[riverId];
  return setMapSlice("riversOverrides", map, mapId);
}

export async function upsertCustomRiver(river, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение реки");
  const list = getMapSlice("customRivers", mapId);
  const id = river.id || `rv_${foundry.utils.randomID(8)}`;
  const entry = {
    id,
    ru: String(river.ru ?? river.name ?? "Новая река").trim() || "Новая река",
    kind: ["stream", "river", "wide", "canal"].includes(river.kind) ? river.kind : "river",
    width: Math.max(0.4, Math.min(3.0, Number(river.width) || 1.0)),
    color: String(river.color || "#183649"),
    showLabel: river.showLabel !== false,
    gmOnly: !!river.gmOnly,
    coords: Array.isArray(river.coords) ? river.coords : [],
    custom: true
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  await setMapSlice("customRivers", list, mapId);
  return entry;
}

export async function deleteCustomRiver(id, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление реки");
  return setMapSlice("customRivers", getMapSlice("customRivers", mapId).filter(x => x.id !== id), mapId);
}

function normalizeForestEditEntry(edit, strokeId = null) {
  const action = edit.action === "clear" ? "clear" : (edit.action === "replace" ? "replace" : "plant");
  const entry = {
    id: edit.id || `fe_${foundry.utils.randomID(8)}`,
    action,
    style: String(edit.style || "mixed"),
    lng: Number(Number(edit.lng).toFixed(4)),
    lat: Number(Number(edit.lat).toFixed(4)),
    radiusKm: Math.max(10, Math.min(260, Number(edit.radiusKm) || 45)),
    density: Math.max(0.4, Math.min(2.0, Number(edit.density) || 1.0)),
    seed: Number.isFinite(Number(edit.seed)) ? Number(edit.seed) : Math.floor(Math.random() * 999999)
  };
  if (strokeId || edit.strokeId) entry.strokeId = String(strokeId || edit.strokeId);
  return entry;
}

export async function addForestEdit(edit, mapId = DEFAULT_MAP_ID) {
  assertGM("правка леса");
  const list = getMapSlice("forestEdits", mapId);
  const entry = normalizeForestEditEntry(edit);
  list.push(entry);
  await setMapSlice("forestEdits", list, mapId);
  return entry;
}

/** Атомарно сохраняет целый мазок кисти леса за 1 запись настроек (0 мерцаний тайлов и 1 шаг Отмены!). */
export async function addForestEditsBatch(edits, mapId = DEFAULT_MAP_ID) {
  assertGM("правка леса");
  if (!Array.isArray(edits) || !edits.length) return [];
  const list = getMapSlice("forestEdits", mapId);
  const strokeId = `fs_${foundry.utils.randomID(6)}`;
  const added = [];
  for (const ed of edits) {
    if (!Number.isFinite(Number(ed?.lng)) || !Number.isFinite(Number(ed?.lat))) continue;
    const entry = normalizeForestEditEntry(ed, strokeId);
    list.push(entry);
    added.push(entry);
  }
  if (!added.length) return [];
  await setMapSlice("forestEdits", list, mapId);
  return added;
}

export async function undoForestEdit(mapId = DEFAULT_MAP_ID) {
  assertGM("отмена правки леса");
  const list = getMapSlice("forestEdits", mapId);
  if (!list.length) return false;
  const last = list[list.length - 1];
  if (last?.strokeId) {
    const sid = last.strokeId;
    while (list.length && list[list.length - 1]?.strokeId === sid) list.pop();
  } else {
    list.pop();
  }
  await setMapSlice("forestEdits", list, mapId);
  return true;
}

export async function clearForestEdits(mapId = DEFAULT_MAP_ID) {
  assertGM("сброс правок леса");
  await setMapSlice("forestEdits", [], mapId);
  return true;
}

/* ------------------------------ Нить странствий, план пути и туман войны ------------------------------ */

/** Нить странствий — сохранённая история переходов отряда за кампанию. */
export function getTravelTrail(mapId = DEFAULT_MAP_ID) {
  return getMapSlice("travelTrail", mapId);
}

export async function addTravelTrailSegment(seg, mapId = DEFAULT_MAP_ID) {
  assertGM("запись пути отряда");
  if (!Array.isArray(seg?.coords) || seg.coords.length < 2) return null;
  const list = getMapSlice("travelTrail", mapId);
  const entry = {
    id: seg.id || `tr_${foundry.utils.randomID(7)}`,
    coords: seg.coords.map(p => [Number(Number(p[0]).toFixed(4)), Number(Number(p[1]).toFixed(4))]),
    fromName: String(seg.fromName ?? ""),
    toName: String(seg.toName ?? ""),
    dateLabel: String(seg.dateLabel ?? ""),
    days: Number(seg.days || 0),
    paceLabel: String(seg.paceLabel ?? "")
  };
  list.push(entry);
  if (list.length > 160) list.shift();
  await setMapSlice("travelTrail", list, mapId);
  return entry;
}

export async function clearTravelTrail(mapId = DEFAULT_MAP_ID) {
  assertGM("очистка следа пути");
  await setMapSlice("travelTrail", [], mapId);
}

/** Общий планируемый путь отряда (создаёт ведущий — мгновенно виден всем игрокам на карте!). */
export function getPlannedRoute(mapId = DEFAULT_MAP_ID) {
  const r = getMapSlice("plannedRoute", mapId);
  if (!r || !Array.isArray(r.coords) || r.coords.length < 2) return null;
  return r;
}

export async function setPlannedRoute(route, mapId = DEFAULT_MAP_ID) {
  assertGM("планирование общего пути");
  const prev = getMapSlice("plannedRoute", mapId);
  const proposals = Array.isArray(prev?.proposals) ? prev.proposals : [];
  if (!route || !Array.isArray(route.coords) || route.coords.length < 2) {
    await setMapSlice("plannedRoute", proposals.length ? { proposals } : null, mapId);
    return null;
  }
  const entry = {
    id: route.id || `pr_${foundry.utils.randomID(7)}`,
    title: String(route.title ?? "").trim() || "План пути",
    coords: route.coords.map(p => [Number(Number(p[0]).toFixed(4)), Number(Number(p[1]).toFixed(4))]),
    paceKey: String(route.paceKey || "ride"),
    paceLabel: String(route.paceLabel || "Верхом"),
    distanceKm: Math.round(Number(route.distanceKm) || 0),
    days: Number(Number(route.days || 0).toFixed(2)),
    daysLabel: String(route.daysLabel || ""),
    roadNames: Array.isArray(route.roadNames) ? route.roadNames.slice(0, 12) : [],
    waypoints: Array.isArray(route.waypoints) ? route.waypoints.slice(0, 40) : [],
    color: String(route.color || "#5ed6b8"),
    fromPlaceId: String(route.fromPlaceId || ""),
    toPlaceId: String(route.toPlaceId || ""),
    stops: Array.isArray(route.stops)
      ? route.stops.slice(0, 24).map(s => ({
        placeId: String(s?.placeId || ""),
        label: String(s?.label || ""),
        coord: Array.isArray(s?.coord) && s.coord.length >= 2 ? [Number(Number(s.coord[0]).toFixed(4)), Number(Number(s.coord[1]).toFixed(4))] : null,
        linkMode: s?.linkMode === "straight" ? "straight" : "road"
      })).filter(s => s.coord)
      : [],
    updatedAt: Date.now()
  };
  if (proposals.length) entry.proposals = proposals;
  await setMapSlice("plannedRoute", entry, mapId);
  return entry;
}

export async function clearPlannedRoute(mapId = DEFAULT_MAP_ID) {
  assertGM("удаление плана пути");
  const prev = getMapSlice("plannedRoute", mapId);
  const proposals = Array.isArray(prev?.proposals) ? prev.proposals : [];
  await setMapSlice("plannedRoute", proposals.length ? { proposals } : null, mapId);
  return true;
}

export function getFogState(mapId = DEFAULT_MAP_ID) {
  const def = DEFAULT_SLICES.fog();
  const cur = getMapSlice("fog", mapId) || {};
  return { ...def, ...cur, circles: Array.isArray(cur.circles) ? cur.circles : [] };
}

export async function setFogState(patch, mapId = DEFAULT_MAP_ID) {
  assertGM("управление туманом войны");
  const next = { ...getFogState(mapId), ...patch };
  await setMapSlice("fog", next, mapId);
  return next;
}

export async function addFogBrush(lng, lat, radiusKm = 160, action = "reveal", mapId = DEFAULT_MAP_ID) {
  assertGM("кисть тумана войны");
  const cur = getFogState(mapId);
  const circles = [...cur.circles, {
    id: `fg_${foundry.utils.randomID(6)}`,
    lng: Number(lng.toFixed(4)),
    lat: Number(lat.toFixed(4)),
    radiusKm: Math.max(20, Math.min(900, Number(radiusKm) || 160)),
    action: action === "hide" ? "hide" : "reveal"
  }];
  return setFogState({ enabled: true, circles }, mapId);
}

/** Раскрыть туман войны вдоль ломаной маршрута (если туман включён и разрешено автооткрытие отряда). */
export async function addFogRevealAlongPath(coords, radiusKm = null, stepKm = 85, mapId = DEFAULT_MAP_ID) {
  assertGM("разведка маршрута");
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const cur = getFogState(mapId);
  if (!cur.enabled || cur.autoParty === false) return false;
  const rKm = Math.max(30, Math.min(500, Number(radiusKm) || Number(cur.partyRadiusKm) || 140));
  const samples = [coords[0]];
  let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const seg = haversineKm(a, b);
    if (acc + seg >= stepKm && seg > 1) {
      const steps = Math.max(1, Math.floor(seg / stepKm));
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1);
        samples.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
      acc = 0;
    } else {
      acc += seg;
    }
  }
  samples.push(coords[coords.length - 1]);

  const circles = [...(cur.circles ?? [])];
  for (const [x, y] of samples) {
    let lastHideIdx = -1;
    for (let i = circles.length - 1; i >= 0; i--) {
      const c = circles[i];
      if (c.action === "hide" && haversineKm([x, y], [c.lng, c.lat]) <= Number(c.radiusKm || 120)) {
        lastHideIdx = i;
        break;
      }
    }
    let dup = false;
    for (let i = lastHideIdx + 1; i < circles.length; i++) {
      const c = circles[i];
      if (c.action === "reveal" && haversineKm([x, y], [c.lng, c.lat]) < rKm * 0.45) {
        dup = true;
        break;
      }
    }
    if (!dup) {
      circles.push({
        id: `fg_${foundry.utils.randomID(6)}`,
        lng: Number(x.toFixed(4)),
        lat: Number(y.toFixed(4)),
        radiusKm: rKm,
        action: "reveal"
      });
    }
  }
  await setFogState({ enabled: true, circles }, mapId);
  return true;
}
