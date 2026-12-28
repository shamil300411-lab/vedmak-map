/**
 * store-tokens.mjs — Операции хранилища с фишками актёров и группами отряда на карте:
 * создание, редактирование, группировка/расформирование, перемещение и проверка прав владельца.
 */

import { DEFAULT_MAP_ID, SOCKET_NAME, isGM, assertGM, haversineKm } from "./store-defaults.mjs";
import { getMapSlice, setMapSlice, runSerializedSlice } from "./store-core.mjs";

function sanitizeMember(m) {
  return {
    id: m.id || `tk_${foundry.utils.randomID(8)}`,
    actorUuid: String(m.actorUuid ?? ""),
    name: String(m.name ?? "Фишка"),
    img: String(m.img ?? "icons/svg/mystery-man.svg"),
    kind: String(m.kind ?? "character"),
    party: !!m.party,
    gmOnly: !!m.gmOnly
  };
}

/** Проверить, имеет ли пользователь право перемещать конкретную фишку или группу фишек. */
export function canUserMoveToken(tok, user = game.user) {
  if (!tok || !user) return false;
  if (user.isGM) return true;
  if (tok.gmOnly) return false;
  if (tok.isGroup && Array.isArray(tok.members)) {
    for (const m of tok.members) {
      if (m.gmOnly || !m.actorUuid) continue;
      const actor = fromUuidSync(m.actorUuid);
      if (actor?.testUserPermission?.(user, "OWNER")) return true;
    }
    return false;
  }
  const actor = tok.actorUuid ? fromUuidSync(tok.actorUuid) : null;
  return !!actor?.testUserPermission?.(user, "OWNER");
}

export async function upsertToken(tok, mapId = DEFAULT_MAP_ID) {
  assertGM("сохранение фишки на карте");
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const id = tok.id || (tok.isGroup ? `grp_${foundry.utils.randomID(8)}` : `tk_${foundry.utils.randomID(8)}`);
    const isGroup = !!tok.isGroup || (Array.isArray(tok.members) && tok.members.length > 0);
    const entry = {
      id,
      actorUuid: isGroup ? "" : String(tok.actorUuid ?? ""),
      name: String(tok.name ?? (isGroup ? "Группа" : "Фишка")),
      img: String(tok.img ?? (isGroup ? "" : "icons/svg/mystery-man.svg")),
      kind: isGroup ? "group" : String(tok.kind ?? "character"),
      lng: Number(tok.lng),
      lat: Number(tok.lat),
      party: !!tok.party,
      gmOnly: !!tok.gmOnly,
      ...(tok.realmId !== undefined ? { realmId: String(tok.realmId || "") } : {}),
      ...(tok.realmName !== undefined ? { realmName: String(tok.realmName || "") } : {}),
      ...(tok.patrol ? { patrol: sanitizePatrol(tok.patrol) } : {}),
      ...(isGroup ? {
        isGroup: true,
        color: String(tok.color || "#cfb074"),
        members: (tok.members ?? []).map(sanitizeMember)
      } : {})
    };
    const idx = list.findIndex(x => x.id === id);
    if (idx >= 0) list[idx] = entry;
    else list.push(entry);
    await setMapSlice("tokens", list, mapId, { _lockToken: lock });
    return entry;
  });
}

export async function deleteToken(id, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление фишки");
  return runSerializedSlice("tokens", lock =>
    setMapSlice("tokens", getMapSlice("tokens", mapId).filter(x => x.id !== id), mapId, { _lockToken: lock })
  );
}

export async function deleteTokensBatch(ids, mapId = DEFAULT_MAP_ID) {
  assertGM("удаление фишек");
  const delSet = new Set(ids ?? []);
  if (!delSet.size) return;
  return runSerializedSlice("tokens", lock =>
    setMapSlice("tokens", getMapSlice("tokens", mapId).filter(x => !delSet.has(x.id)), mapId, { _lockToken: lock })
  );
}

/** Умное название по умолчанию при объединении фишек в группу. */
export function suggestGroupName(tokensList) {
  const existingGrp = tokensList.find(t => t.isGroup && t.name);
  if (existingGrp) return existingGrp.name;
  const members = tokensList.flatMap(t => (t.isGroup && Array.isArray(t.members) ? t.members : [t]));
  if (members.length && members.every(m => m.kind === "unit")) {
    return `Войско (${members.length})`;
  }
  const lead = members[0]?.name || "Отряд";
  const allChars = members.length && members.every(m => m.kind === "character");
  if (allChars) return members.length <= 2 ? members.map(m => m.name).join(" и ") : `Отряд: ${lead} (+${members.length - 1})`;
  return `${lead} (+${Math.max(1, members.length - 1)})`;
}

/** Объединить 2+ фишек (включая существующие группы) в одну реальную группу на карте. */
export async function groupTokens(tokenIds, { name = "", color = "", party = null, gmOnly = null } = {}, mapId = DEFAULT_MAP_ID) {
  assertGM("объединение фишек в группу");
  const idSet = new Set(tokenIds ?? []);
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const picked = list.filter(t => idSet.has(t.id));
    if (picked.length < 2) return null;

    const existingGroup = picked.find(t => t.isGroup);
    const flatMembers = [];
    const seenActors = new Set();
    for (const t of picked) {
      const src = t.isGroup && Array.isArray(t.members) ? t.members : [t];
      for (const m of src) {
        const clean = sanitizeMember(m);
        if (clean.actorUuid && seenActors.has(clean.actorUuid)) continue;
        if (clean.actorUuid) seenActors.add(clean.actorUuid);
        flatMembers.push(clean);
      }
    }
    if (flatMembers.length < 2) return null;

    // Если добавляем в существующую группу — остаёмся в её координатах, иначе берём центроид
    const lng = existingGroup
      ? Number(existingGroup.lng)
      : Number((picked.reduce((s, t) => s + Number(t.lng), 0) / picked.length).toFixed(4));
    const lat = existingGroup
      ? Number(existingGroup.lat)
      : Number((picked.reduce((s, t) => s + Number(t.lat), 0) / picked.length).toFixed(4));

    const groupEntry = {
      id: existingGroup?.id || `grp_${foundry.utils.randomID(8)}`,
      isGroup: true,
      kind: "group",
      actorUuid: "",
      name: String(name || "").trim() || suggestGroupName(picked),
      img: existingGroup?.img || "",
      color: String(color || existingGroup?.color || "#cfb074"),
      lng,
      lat,
      party: party !== null ? !!party : (picked.some(t => t.party) || flatMembers.some(m => m.party)),
      gmOnly: gmOnly !== null ? !!gmOnly : picked.every(t => t.gmOnly),
      members: flatMembers
    };

    const remaining = list.filter(t => !idSet.has(t.id));
    remaining.push(groupEntry);
    await setMapSlice("tokens", remaining, mapId, { _lockToken: lock });
    return groupEntry;
  });
}

/** Разделить группу обратно на отдельные фишки (аккуратным кольцом вокруг точки группы). */
export async function ungroupToken(groupId, { ringDeg = 0.22 } = {}, mapId = DEFAULT_MAP_ID) {
  assertGM("разделение группы фишек");
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const idx = list.findIndex(t => t.id === groupId);
    if (idx < 0) return [];
    const grp = list[idx];
    if (!grp.isGroup || !Array.isArray(grp.members) || !grp.members.length) return [];

    const n = grp.members.length;
    const cosLat = Math.max(0.35, Math.cos((Number(grp.lat) * Math.PI) / 180));
    const r = Math.max(0.06, Math.min(1.2, Number(ringDeg) || 0.22));
    const unpacked = grp.members.map((m, i) => {
      const ang = (Math.PI * 2 * i) / n - Math.PI / 2;
      const dx = n === 1 ? 0 : (Math.cos(ang) * r) / cosLat;
      const dy = n === 1 ? 0 : Math.sin(ang) * r;
      return {
        ...sanitizeMember(m),
        id: m.id || `tk_${foundry.utils.randomID(8)}`,
        lng: Number((Number(grp.lng) + dx).toFixed(4)),
        lat: Number((Number(grp.lat) + dy).toFixed(4)),
        party: !!(m.party || grp.party),
        gmOnly: !!(m.gmOnly || grp.gmOnly)
      };
    });

    const next = list.filter(t => t.id !== groupId).concat(unpacked);
    await setMapSlice("tokens", next, mapId, { _lockToken: lock });
    return unpacked;
  });
}

/** Вывести одного участника из группы на карту рядом с ней (если остался 1 участник — группа распускается). */
export async function extractMemberFromGroup(groupId, memberId, { offsetLng = 0.22, offsetLat = 0.06 } = {}, mapId = DEFAULT_MAP_ID) {
  assertGM("вывод участника из группы");
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const grp = list.find(t => t.id === groupId && t.isGroup);
    if (!grp || !Array.isArray(grp.members)) return null;
    const mIdx = grp.members.findIndex(m => m.id === memberId);
    if (mIdx < 0) return null;

    const [member] = grp.members.splice(mIdx, 1);
    const extracted = {
      ...sanitizeMember(member),
      id: member.id || `tk_${foundry.utils.randomID(8)}`,
      lng: Number((Number(grp.lng) + Number(offsetLng || 0.22)).toFixed(4)),
      lat: Number((Number(grp.lat) + Number(offsetLat || 0.06)).toFixed(4)),
      gmOnly: !!(member.gmOnly || grp.gmOnly)
    };

    let next = list;
    if (grp.members.length === 1) {
      const last = grp.members[0];
      const single = {
        ...sanitizeMember(last),
        id: last.id || `tk_${foundry.utils.randomID(8)}`,
        lng: Number(grp.lng),
        lat: Number(grp.lat),
        party: !!(last.party || grp.party),
        gmOnly: !!(last.gmOnly || grp.gmOnly)
      };
      next = list.filter(t => t.id !== groupId);
      next.push(single, extracted);
    } else if (grp.members.length === 0) {
      next = list.filter(t => t.id !== groupId);
      next.push(extracted);
    } else {
      next.push(extracted);
    }
    await setMapSlice("tokens", next, mapId, { _lockToken: lock });
    return { extracted, dissolved: grp.members.length <= 1 };
  });
}

/** Добавить существующую фишку карты или нового актёра прямо в указанную группу. */
export async function addMemberToGroup(groupId, { tokenId = null, member = null } = {}, mapId = DEFAULT_MAP_ID) {
  assertGM("добавление участника в группу");
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const grp = list.find(t => t.id === groupId && t.isGroup);
    if (!grp) return null;
    grp.members ??= [];

    let next = list;
    if (tokenId) {
      const src = list.find(t => t.id === tokenId);
      if (!src || src.id === groupId) return grp;
      const toAdd = src.isGroup && Array.isArray(src.members) ? src.members : [src];
      for (const item of toAdd) {
        const clean = sanitizeMember(item);
        if (clean.actorUuid && grp.members.some(x => x.actorUuid === clean.actorUuid)) continue;
        grp.members.push(clean);
      }
      if (src.party) grp.party = true;
      next = list.filter(t => t.id !== tokenId);
    } else if (member) {
      const clean = sanitizeMember(member);
      if (!clean.actorUuid || !grp.members.some(x => x.actorUuid === clean.actorUuid)) {
        grp.members.push(clean);
      }
    }
    await setMapSlice("tokens", next, mapId, { _lockToken: lock });
    return grp;
  });
}

/** Обновить параметры группы (название, цвет, иконку, отряд, скрытие или порядок участников). */
export async function updateGroupMeta(groupId, patch, mapId = DEFAULT_MAP_ID) {
  assertGM("правка группы фишек");
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const grp = list.find(t => t.id === groupId && t.isGroup);
    if (!grp) return null;
    if (patch.name !== undefined) grp.name = String(patch.name).trim() || grp.name;
    if (patch.color !== undefined) grp.color = String(patch.color || "#cfb074");
    if (patch.img !== undefined) grp.img = String(patch.img ?? "");
    if (patch.party !== undefined) grp.party = !!patch.party;
    if (patch.gmOnly !== undefined) grp.gmOnly = !!patch.gmOnly;
    if (Array.isArray(patch.members)) grp.members = patch.members.map(sanitizeMember);
    await setMapSlice("tokens", list, mapId, { _lockToken: lock });
    return grp;
  });
}

/** Переместить все фишки отряда (party: true) в указанную точку за одну запись настроек. */
export async function movePartyTokens(lng, lat, mapId = DEFAULT_MAP_ID) {
  assertGM("перемещение отряда");
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const moved = [];
    for (const tok of list) {
      if (!tok.party) continue;
      tok.lng = Number(Number(lng).toFixed(4));
      tok.lat = Number(Number(lat).toFixed(4));
      moved.push(tok);
    }
    if (moved.length) await setMapSlice("tokens", list, mapId, { _lockToken: lock });
    return moved;
  });
}

export async function moveToken(tokenId, lng, lat, mapId = DEFAULT_MAP_ID, opts = null) {
  const move = { tokenId, lng, lat };
  if (opts && opts.realmId !== undefined) move.realmId = opts.realmId;
  if (opts && opts.realmName !== undefined) move.realmName = opts.realmName;
  return moveTokensBatch([move], mapId);
}

/** Атомарно переместить 1 или несколько фишек (поддерживает и группы, и права игроков через сокет). */
export async function moveTokensBatch(moves, mapId = DEFAULT_MAP_ID) {
  if (!Array.isArray(moves) || !moves.length) return false;
  if (isGM()) {
    return runSerializedSlice("tokens", async lock => {
      const list = getMapSlice("tokens", mapId);
      let moved = false;
      for (const m of moves) {
        const tok = list.find(t => t.id === m.tokenId);
        if (!tok || !Number.isFinite(Number(m.lng)) || !Number.isFinite(Number(m.lat))) continue;
        tok.lng = Number(Number(m.lng).toFixed(4));
        tok.lat = Number(Number(m.lat).toFixed(4));
        if (m.realmId !== undefined) tok.realmId = String(m.realmId || "");
        if (m.realmName !== undefined) tok.realmName = String(m.realmName || "");
        moved = true;
      }
      if (!moved) return false;
      await setMapSlice("tokens", list, mapId, { _lockToken: lock });
      return true;
    });
  }
  const list = getMapSlice("tokens", mapId);
  const valid = [];
  for (const m of moves) {
    const tok = list.find(t => t.id === m.tokenId);
    if (!tok || !Number.isFinite(Number(m.lng)) || !Number.isFinite(Number(m.lat))) continue;
    if (!canUserMoveToken(tok, game.user)) continue;
    valid.push({
      tokenId: tok.id,
      lng: Number(Number(m.lng).toFixed(4)),
      lat: Number(Number(m.lat).toFixed(4)),
      ...(m.realmId !== undefined ? { realmId: String(m.realmId || "") } : {}),
      ...(m.realmName !== undefined ? { realmName: String(m.realmName || "") } : {})
    });
  }
  if (!valid.length) {
    ui.notifications?.warn?.("Перемещать можно только фишки и группы своих персонажей.");
    return false;
  }
  game.socket.emit(SOCKET_NAME, {
    op: "moveTokensBatch",
    mapId,
    moves: valid,
    userId: game.user.id
  });
  return true;
}

/** Нормализовать маршрут патруля / каравана на фишке. */
export function sanitizePatrol(patrol) {
  if (!patrol || typeof patrol !== "object") return null;
  const points = Array.isArray(patrol.points)
    ? patrol.points
      .filter(p => Number.isFinite(Number(p?.lng)) && Number.isFinite(Number(p?.lat)))
      .map(p => ({
        lng: Number(Number(p.lng).toFixed(4)),
        lat: Number(Number(p.lat).toFixed(4)),
        label: String(p.label ?? "").trim()
      }))
    : [];
  if (points.length < 2) return null;
  return {
    enabled: patrol.enabled !== false,
    speedKmDay: Math.max(5, Math.min(300, Math.round(Number(patrol.speedKmDay) || 28))),
    mode: patrol.mode === "loop" ? "loop" : "bounce",
    points,
    segIdx: Math.max(0, Math.min(points.length - 2, Math.floor(Number(patrol.segIdx) || 0))),
    segT: Math.max(0, Math.min(1, Number(patrol.segT) || 0)),
    dir: Number(patrol.dir) < 0 ? -1 : 1
  };
}

/** Задать или отключить автоматический маршрут патруля / каравана у фишки. */
export async function setTokenPatrol(tokenId, patrol, mapId = DEFAULT_MAP_ID) {
  assertGM("настройка маршрута патруля");
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const tok = list.find(t => t.id === tokenId);
    if (!tok) return null;
    const clean = sanitizePatrol(patrol);
    if (clean) {
      tok.patrol = clean;
    } else {
      delete tok.patrol;
    }
    await setMapSlice("tokens", list, mapId, { _lockToken: lock });
    return tok;
  });
}

/** Продвинуть все фишки с активным патрулём / караваном на `days` дней пути. */
export async function advancePatrolTokens(days = 1, mapId = DEFAULT_MAP_ID) {
  if (!isGM()) return { moved: 0, tokens: [] };
  const stepDays = Number(days);
  if (!Number.isFinite(stepDays) || stepDays <= 0) return { moved: 0, tokens: [] };
  return runSerializedSlice("tokens", async lock => {
    const list = getMapSlice("tokens", mapId);
    const moved = [];

    for (const tok of list) {
      const p = tok.patrol;
      if (!p?.enabled || !Array.isArray(p.points) || p.points.length < 2) continue;
      let remKm = stepDays * Math.max(5, Number(p.speedKmDay) || 28);
      let idx = Math.max(0, Math.min(p.points.length - 2, Number(p.segIdx) || 0));
      let t = Math.max(0, Math.min(1, Number(p.segT) || 0));
      let dir = Number(p.dir) < 0 ? -1 : 1;
      let guard = 0;

      while (remKm > 0.01 && guard++ < 64) {
        const a = p.points[idx];
        const b = p.points[idx + 1];
        const segKm = Math.max(0.5, haversineKm([a.lng, a.lat], [b.lng, b.lat]));
        if (dir > 0) {
          const leftKm = (1 - t) * segKm;
          if (remKm < leftKm) {
            t += remKm / segKm;
            remKm = 0;
          } else {
            remKm -= leftKm;
            if (idx < p.points.length - 2) {
              idx++;
              t = 0;
            } else if (p.mode === "loop") {
              idx = 0;
              t = 0;
            } else {
              dir = -1;
              t = 1;
            }
          }
        } else {
          const leftKm = t * segKm;
          if (remKm < leftKm) {
            t -= remKm / segKm;
            remKm = 0;
          } else {
            remKm -= leftKm;
            if (idx > 0) {
              idx--;
              t = 1;
            } else if (p.mode === "loop") {
              idx = p.points.length - 2;
              t = 1;
            } else {
              dir = 1;
              t = 0;
            }
          }
        }
      }

      const a = p.points[idx];
      const b = p.points[idx + 1];
      tok.lng = Number((a.lng + (b.lng - a.lng) * t).toFixed(4));
      tok.lat = Number((a.lat + (b.lat - a.lat) * t).toFixed(4));
      tok.patrol = { ...p, segIdx: idx, segT: Number(t.toFixed(4)), dir };
      moved.push({ id: tok.id, name: tok.name, lng: tok.lng, lat: tok.lat });
    }

    if (moved.length) await setMapSlice("tokens", list, mapId, { _lockToken: lock });
    return { moved: moved.length, tokens: moved };
  });
}
