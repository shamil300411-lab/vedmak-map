/**
 * main-api.mjs — Лёгкое публичное API `game.vedmakMap` и связка с листами,
 * экраном ведущего, карточками чата и игровыми циклами системы «Ведьмак: НРИ».
 * Не подгружает тяжёлые модули карты, WASM или геральдику при старте Foundry и при рендере листов/чата!
 */

import { MOD_ID, DEFAULT_MAP_ID, isGM, isVisibleToUser, sanitizeForUser, escHtml, vedmakDate, haversineKm } from "./store-defaults.mjs";
import { getMapSlice, peekMapSlice, setMapSlice, getHistoryState } from "./store-core.mjs";
import {
  emitMapPing, emitSyncView, clearSketches, undoSketchStroke,
  getProposedRoutes, proposeRoute, removeProposedRoute
} from "./store-collab.mjs";
import { exportCampaignState, importCampaignState } from "./store-backup.mjs";
import { advancePatrolTokens } from "./store-tokens.mjs";
import { loadLookupMeta } from "./asset-cache.mjs";
import { queryWarStateAt } from "./war-zones.mjs";

export function normalizeTitle(s) {
  return String(s ?? "").replace(/\s*\([^)]*\)\s*/g, "").trim().toLowerCase();
}

let liteMetaPromise = null;
let cachedLitePlaces = [];

/** Лёгкая загрузка только метаданных поселений и держав (lookup_meta.json.gz ~8.5 КБ; 0 WASM, 0 дорог/рек!). */
export function loadLightweightLookupMeta() {
  if (!liteMetaPromise) {
    liteMetaPromise = loadLookupMeta()
      .then(meta => {
        if (!meta) return { places: [], realms: [] };
        cachedLitePlaces = Array.isArray(meta.places) ? meta.places : [];
        return {
          places: cachedLitePlaces,
          realms: Array.isArray(meta.realms) ? meta.realms : (Array.isArray(meta.realms?.features) ? meta.realms.features : [])
        };
      })
      .catch(() => ({ places: [], realms: [] }));
  }
  return liteMetaPromise;
}

function isPointFoggedLite(lng, lat, mapId, preFog = null, preTokens = null) {
  if (isGM()) return false;
  const st = preFog || peekMapSlice("fog", mapId);
  if (!st?.enabled) return false;
  let fogged = false;
  if (st.preset === "all") fogged = true;
  else if (st.preset === "east_south" && mapId === DEFAULT_MAP_ID) {
    if (lat < -13.55 || (lng > 5.35 && lat < 16.8)) fogged = true;
  }
  const circles = st.circles;
  if (circles && circles.length) {
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i];
      if (haversineKm([lng, lat], [c.lng, c.lat]) <= Number(c.radiusKm || 120)) {
        fogged = c.action === "hide";
      }
    }
  }
  if (fogged && st.autoParty !== false) {
    const partyRadius = Number(st.partyRadiusKm || 140);
    const toks = preTokens || peekMapSlice("tokens", mapId);
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      if (t.party && !t.gmOnly && haversineKm([lng, lat], [t.lng, t.lat]) <= partyRadius) {
        return false;
      }
    }
  }
  return fogged;
}

function readLitePersonalPins(mapId) {
  const gm = isGM();
  const curId = game.user?.id ?? "";
  if (!gm) {
    const raw = game.user?.getFlag?.(MOD_ID, "personalPins")?.[mapId];
    const list = Array.isArray(raw) ? raw : [];
    return list.map(pin => ({
      ...pin,
      ru: pin.ru ?? pin.name ?? "Моя метка",
      tier: 4,
      personal: true,
      partyPin: false,
      ownerId: curId,
      ownerName: game.user?.name ?? "",
      foreignPersonal: false
    }));
  }
  const out = [];
  for (const u of (game.users ?? (game.user ? [game.user] : []))) {
    const raw = u?.getFlag?.(MOD_ID, "personalPins")?.[mapId];
    if (!Array.isArray(raw)) continue;
    for (const pin of raw) {
      out.push({
        ...pin,
        ru: pin.ru ?? pin.name ?? "Моя метка",
        tier: 4,
        personal: true,
        partyPin: false,
        ownerId: u.id,
        ownerName: u.name ?? "",
        foreignPersonal: u.id !== curId
      });
    }
  }
  return out;
}

function getLiteVisiblePlaces(mapId, canonPlaces) {
  const gm = isGM();
  const fog = gm ? null : peekMapSlice("fog", mapId);
  const tokens = (!gm && fog?.enabled && fog.autoParty !== false) ? peekMapSlice("tokens", mapId) : null;
  const overrides = peekMapSlice("placesOverrides", mapId) || {};
  const custom = peekMapSlice("customPlaces", mapId) || [];
  const partyPins = peekMapSlice("partyPins", mapId) || [];
  const personalPins = readLitePersonalPins(mapId);
  const out = [];
  if (mapId === DEFAULT_MAP_ID && Array.isArray(canonPlaces)) {
    for (let i = 0; i < canonPlaces.length; i++) {
      const base = canonPlaces[i];
      const ov = overrides[base.id];
      const item = ov ? { ...base, ...ov, ru: ov.ru ?? ov.name ?? base.ru } : base;
      if (!isVisibleToUser(item)) continue;
      if (!gm && isPointFoggedLite(Number(item.lng), Number(item.lat), mapId, fog, tokens)) continue;
      out.push(gm ? item : sanitizeForUser(item));
    }
  }
  if (Array.isArray(custom)) {
    for (let i = 0; i < custom.length; i++) {
      const cp = custom[i];
      const item = { ...cp, ru: cp.ru ?? cp.name ?? "Поселение", custom: true };
      if (!isVisibleToUser(item)) continue;
      if (!gm && isPointFoggedLite(Number(item.lng), Number(item.lat), mapId, fog, tokens)) continue;
      out.push(gm ? item : sanitizeForUser(item));
    }
  }
  if (Array.isArray(partyPins)) {
    for (let i = 0; i < partyPins.length; i++) {
      const pp = partyPins[i];
      if (!isVisibleToUser(pp)) continue;
      if (!gm && isPointFoggedLite(Number(pp.lng), Number(pp.lat), mapId, fog, tokens)) continue;
      out.push({ ...pp, ru: pp.ru ?? pp.name ?? "Метка партии", tier: 4, personal: false, partyPin: true });
    }
  }
  for (let i = 0; i < personalPins.length; i++) {
    out.push(personalPins[i]);
  }
  return out;
}

const ESTATE_REGION_TO_REALM = {
  novigrad: "novigrad",
  skellige: "skellige",
  toussaint: "toussaint",
  kaedwen: "kaedwen",
  dolBlathanna: "dol_blathanna",
  nilfgaard: "nilfgaard",
  cintra: "cintra"
};

function readEstateMapLink(actor) {
  const mf = actor?.flags?.[MOD_ID] ?? actor?.flags?.vedmak?.map ?? null;
  const vf = actor?.flags?.vedmak ?? null;
  const rawLng = mf?.lng ?? vf?.mapLng;
  const rawLat = mf?.lat ?? vf?.mapLat;
  const hasCoords = rawLng !== undefined && rawLng !== null && rawLng !== ""
    && rawLat !== undefined && rawLat !== null && rawLat !== ""
    && Number.isFinite(Number(rawLng)) && Number.isFinite(Number(rawLat));
  return {
    hasCoords,
    lng: hasCoords ? Number(rawLng) : NaN,
    lat: hasCoords ? Number(rawLat) : NaN,
    placeId: String(mf?.placeId ?? vf?.mapPlaceId ?? "").trim(),
    placeName: String(mf?.placeName ?? vf?.mapPlaceName ?? "").trim(),
    mapId: String(mf?.mapId ?? vf?.mapId ?? "").trim()
  };
}

/** MAP-3: игроку не показываем фишку, угрозу, державу или точку под туманом войны (туман грузится лениво, вне основного бандла). */
async function hideFoggedTarget(target, mapId) {
  if (!target || isGM() || !["token", "hazard", "realm", "point"].includes(target.kind)) return target;
  const lng = Number(target.lng), lat = Number(target.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return target;
  const { isPointFoggedForUser } = await import("./fog.mjs");
  return isPointFoggedForUser(lng, lat, mapId) ? null : target;
}

function resolveLiteRealm(baseProps, mapId) {
  if (!baseProps) return null;
  const overrides = peekMapSlice("realmsOverrides", mapId) || {};
  const ov = overrides[baseProps.id];
  const merged = ov ? { ...baseProps, ...ov } : { ...baseProps };
  if (!isVisibleToUser(merged)) return null;
  return isGM() ? merged : sanitizeForUser(merged);
}

export function findMapTargetByUuidOrName(mapId, { uuid = "", name = "", doc = null } = {}, meta = null) {
  const gm = isGM();
  const places = getLiteVisiblePlaces(mapId, meta?.places);
  const hazards = (peekMapSlice("hazards", mapId) || []).filter(isVisibleToUser).map(h => (gm ? h : sanitizeForUser(h)));
  const resolvedDoc = doc ?? (uuid ? fromUuidSync(uuid) : null);
  const isEstate = resolvedDoc?.documentName === "Actor" && resolvedDoc?.type === "estate";

  if (uuid) {
    const byPlace = places.find(p =>
      p.actorUuid === uuid || p.sceneUuid === uuid || p.journalUuid === uuid
      || (Array.isArray(p.tomeUuids) && p.tomeUuids.includes(uuid))
    );
    if (byPlace) return { kind: "place", item: byPlace, lng: byPlace.lng, lat: byPlace.lat, label: byPlace.ru };
    const fog = gm ? null : peekMapSlice("fog", mapId);
    const fogToks = (!gm && fog?.enabled && fog.autoParty !== false) ? peekMapSlice("tokens", mapId) : null;
    const partyPins = peekMapSlice("partyPins", mapId) || [];
    const byPartyPin = partyPins.find(pp =>
      Array.isArray(pp?.tomeUuids) && pp.tomeUuids.includes(uuid)
      && (gm || !isPointFoggedLite(Number(pp.lng), Number(pp.lat), mapId, fog, fogToks))
    );
    if (byPartyPin) {
      return {
        kind: "place",
        item: { ...byPartyPin, ru: byPartyPin.ru ?? byPartyPin.name ?? "Метка партии", tier: 4, partyPin: true },
        lng: byPartyPin.lng,
        lat: byPartyPin.lat,
        label: byPartyPin.ru ?? byPartyPin.name ?? "Метка партии"
      };
    }
    const personalPins = readLitePersonalPins(mapId);
    const byPersonalPin = personalPins.find(pin => Array.isArray(pin?.tomeUuids) && pin.tomeUuids.includes(uuid)) ?? null;
    if (byPersonalPin) {
      return {
        kind: "place",
        item: byPersonalPin,
        lng: byPersonalPin.lng,
        lat: byPersonalPin.lat,
        label: byPersonalPin.ru ?? byPersonalPin.name ?? "Моя метка"
      };
    }
    const tok = (peekMapSlice("tokens", mapId) || []).find(t =>
      isVisibleToUser(t) && (t.actorUuid === uuid || (t.isGroup && t.members?.some(m => (gm || !m.gmOnly) && m.actorUuid === uuid)))
    );
    if (tok) return { kind: "token", item: gm ? tok : sanitizeForUser(tok), lng: tok.lng, lat: tok.lat, label: tok.name };
    const hz = hazards.find(h => h.journalUuid === uuid || h.monsterUuid === uuid);
    if (hz) return { kind: "hazard", item: hz, lng: hz.lng, lat: hz.lat, label: hz.name };
  }

  if (isEstate) {
    const link = readEstateMapLink(resolvedDoc);
    if (!link.mapId || link.mapId === mapId) {
      if (link.hasCoords) {
        return { kind: "point", lng: link.lng, lat: link.lat, label: resolvedDoc.name, mapId: link.mapId || mapId };
      }
      if (link.placeId) {
        const byId = places.find(p => p.id === link.placeId);
        if (byId) return { kind: "place", item: byId, lng: byId.lng, lat: byId.lat, label: `${resolvedDoc.name} · ${byId.ru}` };
      }
      if (link.placeName) {
        const pq = normalizeTitle(link.placeName);
        const byPn = places.find(p => normalizeTitle(p.ru) === pq);
        if (byPn) return { kind: "place", item: byPn, lng: byPn.lng, lat: byPn.lat, label: `${resolvedDoc.name} · ${byPn.ru}` };
      }
    }
  }

  const q = normalizeTitle(name || resolvedDoc?.name || "");
  if (q && q.length >= 3) {
    const exactPlace = places.find(p => normalizeTitle(p.ru) === q);
    if (exactPlace) return { kind: "place", item: exactPlace, lng: exactPlace.lng, lat: exactPlace.lat, label: exactPlace.ru };
    const exactHz = hazards.find(h => normalizeTitle(h.name) === q);
    if (exactHz) return { kind: "hazard", item: exactHz, lng: exactHz.lng, lat: exactHz.lat, label: exactHz.name };
    const customRealms = peekMapSlice("customRealms", mapId) || [];
    for (const cr of customRealms) {
      if (!isVisibleToUser(cr) || normalizeTitle(cr.ru) !== q) continue;
      const ring = Array.isArray(cr.coords?.[0]) ? cr.coords[0] : [];
      let cLng = Number(cr.label_lng), cLat = Number(cr.label_lat);
      if ((!Number.isFinite(cLng) || !Number.isFinite(cLat)) && ring.length) {
        let sx = 0, sy = 0, cnt = 0;
        for (const pt of ring) {
          if (Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
            sx += Number(pt[0]); sy += Number(pt[1]); cnt++;
          }
        }
        if (cnt) { cLng = sx / cnt; cLat = sy / cnt; }
      }
      if (Number.isFinite(cLng) && Number.isFinite(cLat)) {
        const item = gm ? { ...cr, custom: true } : sanitizeForUser({ ...cr, custom: true });
        return { kind: "realm", id: cr.id, item, lng: cLng, lat: cLat, label: cr.ru };
      }
    }
    if (mapId === DEFAULT_MAP_ID && Array.isArray(meta?.realms)) {
      for (const f of meta.realms) {
        const r = resolveLiteRealm(f.properties, mapId);
        if (r && normalizeTitle(r.ru) === q) {
          return {
            kind: "realm",
            id: r.id,
            item: r,
            lng: r.label_lng ?? f.properties?.label_lng,
            lat: r.label_lat ?? f.properties?.label_lat,
            label: r.ru
          };
        }
      }
    }
  }

  if (isEstate && mapId === DEFAULT_MAP_ID && Array.isArray(meta?.realms)) {
    const realmId = ESTATE_REGION_TO_REALM[resolvedDoc.system?.region];
    if (realmId) {
      const realmFeat = meta.realms.find(f => f.properties?.id === realmId);
      const r = resolveLiteRealm(realmFeat?.properties, mapId);
      if (r) {
        return {
          kind: "realm",
          id: r.id,
          item: r,
          lng: r.label_lng ?? realmFeat.properties?.label_lng,
          lat: r.label_lat ?? realmFeat.properties?.label_lat,
          label: `${resolvedDoc.name} (${r.ru})`
        };
      }
    }
  }
  return null;
}

export async function focusMapTarget(target, host) {
  if (!target || !Number.isFinite(Number(target.lng)) || !Number.isFinite(Number(target.lat))) return false;
  const rt = await host.ensureRuntime();
  return rt.focusMapTarget(target);
}

function openVedmakEncounterBuilderLite(biome = "") {
  const api = game.vedmak?.encounters ?? game.vedmak?.encounter;
  if (typeof api?.open !== "function") return false;
  api.open({ biome });
  return true;
}

async function updateHazardRewardLite(hazardId, reward, mapId = DEFAULT_MAP_ID) {
  if (!isGM()) return null;
  const list = getMapSlice("hazards", mapId);
  const hz = list.find(x => x.id === hazardId);
  if (!hz) return null;
  hz.reward = String(reward ?? "");
  await setMapSlice("hazards", list, mapId);
  return hz;
}

function getPartyPositionLite(mapId = DEFAULT_MAP_ID) {
  const list = (peekMapSlice("tokens", mapId) || []).filter(isVisibleToUser);
  const tok = list.find(t => t.party && t.isGroup) ?? list.find(t => t.party) ?? null;
  if (!tok) return null;
  const realmId = String(tok.realmId || "");
  const realmName = String(tok.realmName || "");
  return {
    tokenId: tok.id,
    name: tok.name || "Отряд",
    isGroup: !!tok.isGroup,
    lng: Number(tok.lng),
    lat: Number(tok.lat),
    realm: realmId ? { id: realmId, ru: realmName } : null,
    realmId,
    realmName
  };
}

async function addChronicleEntryLite(entry, mapId = DEFAULT_MAP_ID, host = null) {
  if (!isGM() || !entry || typeof entry !== "object") return null;
  const targetMapId = entry.mapId || mapId || DEFAULT_MAP_ID;
  let lng = Number(entry.lng);
  let lat = Number(entry.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    const pos = host?.getRuntime?.()?.getPartyPosition?.(targetMapId) ?? getPartyPositionLite(targetMapId);
    if (pos && Number.isFinite(pos.lng) && Number.isFinite(pos.lat)) {
      lng = pos.lng;
      lat = pos.lat;
    } else {
      return null;
    }
  }
  const list = getMapSlice("chronicle", targetMapId);
  const id = entry.id || `ch_${foundry.utils.randomID(8)}`;
  const item = {
    id,
    title: String(entry.title ?? "Событие").trim() || "Событие",
    dateLabel: String(entry.dateLabel ?? vedmakDate().dateLabel),
    worldTime: Number.isFinite(Number(entry.worldTime)) ? Number(entry.worldTime) : (game.time?.worldTime ?? 0),
    lng: Number(lng.toFixed(4)),
    lat: Number(lat.toFixed(4)),
    text: String(entry.text ?? ""),
    showInTrail: entry.showInTrail !== false,
    gmOnly: !!entry.gmOnly
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = item;
  else list.push(item);
  list.sort((a, b) => (a.worldTime ?? 0) - (b.worldTime ?? 0));
  await setMapSlice("chronicle", list, targetMapId);
  return item;
}

async function resolveHazardLite(hazardId, opts = {}, host = null) {
  if (!isGM() || !hazardId) return null;
  const mapId = opts?.mapId || host?.getMapId?.() || DEFAULT_MAP_ID;
  const list = getMapSlice("hazards", mapId);
  const hz = list.find(x => x.id === hazardId);
  if (!hz) return null;
  const next = list.filter(x => x.id !== hazardId);
  await setMapSlice("hazards", next, mapId);
  let chronicle = null;
  if (opts?.chronicle !== false && Number.isFinite(Number(hz.lng)) && Number.isFinite(Number(hz.lat))) {
    const summaryText = opts?.text || [
      hz.client ? `Заказчик: ${hz.client}.` : "",
      hz.reward ? `Награда: ${hz.reward}.` : "",
      hz.desc || ""
    ].filter(Boolean).join(" ");
    chronicle = await addChronicleEntryLite({
      title: opts?.title || (opts?.status === "failed" ? `Заказ провален: ${hz.name}` : `Угроза устранена: ${hz.name}`),
      dateLabel: opts?.dateLabel || vedmakDate().dateLabel,
      lng: Number(hz.lng),
      lat: Number(hz.lat),
      text: summaryText,
      showInTrail: opts?.showInTrail ?? false,
      gmOnly: opts?.gmOnly !== undefined && opts?.gmOnly !== null ? !!opts.gmOnly : !!hz.gmOnly,
      mapId
    }, mapId, host);
  }
  return { ok: true, id: hz.id, hazard: hz, chronicle };
}

async function addHazardLite(entry, mapId = DEFAULT_MAP_ID, host = null) {
  if (!isGM() || !entry || typeof entry !== "object") return null;
  const targetMapId = entry.mapId || mapId || DEFAULT_MAP_ID;
  let lng = Number(entry.lng);
  let lat = Number(entry.lat);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    const loc = normalizeTitle(entry.location || "");
    if (loc) {
      const meta = await loadLightweightLookupMeta();
      const places = getLiteVisiblePlaces(targetMapId, meta?.places);
      const hit = places.find(p => normalizeTitle(p.ru) === loc || normalizeTitle(p.ru).includes(loc) || loc.includes(normalizeTitle(p.ru)));
      if (hit && Number.isFinite(Number(hit.lng)) && Number.isFinite(Number(hit.lat))) {
        lng = Number(hit.lng) + 0.14;
        lat = Number(hit.lat) + 0.08;
      }
    }
  }
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    const pos = host?.getRuntime?.()?.getPartyPosition?.(targetMapId) ?? getPartyPositionLite(targetMapId);
    if (pos && Number.isFinite(pos.lng) && Number.isFinite(pos.lat)) {
      lng = pos.lng + 0.18;
      lat = pos.lat + 0.1;
    } else {
      lng = -1.3;
      lat = 7.5;
    }
  }
  const list = getMapSlice("hazards", targetMapId);
  const id = entry.id || `hz_${foundry.utils.randomID(8)}`;
  const item = {
    id,
    name: String(entry.name ?? "Очаг угрозы").trim() || "Очаг угрозы",
    category: String(entry.category || entry.type || "monster"),
    radiusKm: Math.max(5, Math.min(800, Number(entry.radiusKm) || 55)),
    threat: String(entry.threat || "Опасная"),
    skulls: Math.max(1, Math.min(5, Number(entry.skulls) || 3)),
    client: String(entry.client || ""),
    reward: String(entry.reward || ""),
    contractId: String(entry.contractId || ""),
    journalUuid: String(entry.journalUuid || ""),
    monsterUuid: String(entry.monsterUuid || ""),
    monsterCount: Math.max(1, Math.min(50, Number(entry.monsterCount) || 1)),
    desc: String(entry.desc ?? entry.notes ?? ""),
    gmNotes: String(entry.gmNotes || ""),
    gmOnly: !!entry.gmOnly,
    lng: Number(lng.toFixed(4)),
    lat: Number(lat.toFixed(4))
  };
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = item;
  else list.push(item);
  await setMapSlice("hazards", list, targetMapId);
  return item;
}

/**
 * Подключает интеграции в интерфейс Foundry / vedmak:
 *  - кнопка «Континент» на Экране ведущего и кнопка компаса в шапках связанных листов;
 *  - кнопка «На Континенте» в карточках чата;
 *  - кнопки дорожных встреч («Собрать столкновение») и похода («Привал отряда», «Списать пайки»).
 */
export function registerFoundryIntegrations(host) {
  // Кнопка «Континент» в шапке Экрана ведущего + кнопка «На карте» в шапках связанных листов актёров/журналов/сцен vedmak
  Hooks.on("renderApplicationV2", (app, element) => {
    if (app?.id === "vedmak-gm-screen") {
      const nav = element?.querySelector?.(".gs-launch");
      if (!nav || nav.querySelector("[data-vm-open-map]")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "rs-btn";
      btn.dataset.vmOpenMap = "1";
      btn.title = "Открыть интерактивную карту Континента (M)";
      btn.textContent = "Континент";
      btn.onclick = () => host.openCurtain();
      const checkBtn = nav.querySelector(".gs-check-btn");
      if (checkBtn) nav.insertBefore(btn, checkBtn);
      else nav.appendChild(btn);
      return;
    }

    const doc = app?.document;
    if (!doc?.uuid || !element) return;
    if (!["Actor", "Scene", "JournalEntry"].includes(doc.documentName)) return;
    const hdr = element.querySelector?.(".window-header");
    if (!hdr || hdr.querySelector("[data-vm-doc-locate]")) return;
    loadLightweightLookupMeta().then(meta => {
      if (!hdr.isConnected || hdr.querySelector("[data-vm-doc-locate]")) return;
      return hideFoggedTarget(findMapTargetByUuidOrName(host.getMapId(), { uuid: doc.uuid, name: doc.name, doc }, meta), host.getMapId());
    }).then(target => {
      if (!target || !hdr.isConnected || hdr.querySelector("[data-vm-doc-locate]")) return;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "header-control icon vm-hdr-locate";
      btn.dataset.vmDocLocate = "1";
      btn.title = `Показать «${target.label}» на карте Континента`;
      btn.innerHTML = `<i class="fa-solid fa-compass"></i>`;
      btn.onclick = ev => {
        ev.preventDefault();
        ev.stopPropagation();
        focusMapTarget(target, host);
      };
      const closeBtn = hdr.querySelector('[data-action="close"], .close');
      if (closeBtn) hdr.insertBefore(btn, closeBtn);
      else hdr.appendChild(btn);
    }).catch(() => {});
  });

  // Кнопки карточек чата: «Показать на Континенте», «Собрать столкновение», «Привал отряда», «Списать пайки»
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (!html) return;
    const fl = message?.flags?.[MOD_ID];

    // 1. Кнопка «Собрать столкновение» в карточке дорожной встречи (фолбэк, если vedmak не перехватил data-vedmak сам)
    for (const btn of html.querySelectorAll('[data-vedmak="mapEncounterBuilder"]')) {
      if (!isGM()) { btn.closest(".vd-gm-only")?.remove?.(); btn.remove(); continue; }
      if (btn.dataset.vmBound) continue;
      btn.dataset.vmBound = "1";
      btn.addEventListener("click", () => {
        if (btn.disabled || (game.vedmak?.chatActionsRunning?.() ?? 0) > 0) return;
        const opened = openVedmakEncounterBuilderLite(btn.dataset.biome || fl?.biome || "");
        if (!opened) ui.notifications?.warn?.("Конструктор столкновений системы «Ведьмак» недоступен.");
      });
    }

    // 2. Кнопки завершения похода в карточке чата («Привал отряда» и «Списать пайки»)
    for (const btn of html.querySelectorAll("[data-vm-chat-camp]")) {
      if (!isGM()) { btn.remove(); continue; }
      if (btn.dataset.vmBound) continue;
      btn.dataset.vmBound = "1";
      btn.addEventListener("click", () => {
        (game.vedmak?.camp?.open ?? game.vedmak?.partyCamp)?.();
      });
    }
    for (const btn of html.querySelectorAll("[data-vm-chat-rations]")) {
      if (!isGM()) { btn.remove(); continue; }
      if (btn.dataset.vmBound) continue;
      btn.dataset.vmBound = "1";
      btn.addEventListener("click", async () => {
        if (btn.disabled) return;
        const days = Number(btn.dataset.vmChatRations) || 1;
        const helper = game.vedmak?.continent?.consumeTravelRations ?? game.vedmak?.camp?.consumeTravelRations;
        if (typeof helper !== "function") return;
        btn.disabled = true;
        try {
          const ok = await helper(days);
          if (ok !== false && ok !== null) {
            btn.innerHTML = `<i class="fa-solid fa-check"></i> Пайки списаны`;
          } else {
            btn.disabled = false;
          }
        } catch (err) {
          console.warn("vedmak-map | consumeTravelRations:", err);
          btn.disabled = false;
        }
      });
    }

    // 3. Кнопка «Показать на Континенте» в карточках чата
    if (html.querySelector?.("[data-vm-chat-locate]")) return;
    const injectBtn = (label, onClick) => {
      const box = html.querySelector?.(".message-content") ?? html;
      const wrap = document.createElement("div");
      wrap.className = "vm-chat-locate-wrap";
      wrap.innerHTML = `<button type="button" class="vm-chat-map-btn" data-vm-chat-locate><i class="fa-solid fa-compass"></i><span>${escHtml(label)}</span></button>`;
      wrap.querySelector("button").onclick = onClick;
      box.appendChild(wrap);
    };

    if (fl && Number.isFinite(Number(fl.lng)) && Number.isFinite(Number(fl.lat))) {
      injectBtn(`На Континенте: ${fl.label || "точка"}`, () => {
        focusMapTarget({ kind: "point", lng: Number(fl.lng), lat: Number(fl.lat), label: fl.label || "Точка", mapId: fl.mapId || "" }, host);
      });
      return;
    }

    // Автораспознавание карточек контрактов и поселений системы vedmak в чате (без WASM и геральдики!)
    const isContractCard = !!html.querySelector?.(".vedmak-card.vd-cn-card, .vedmak-card.settlement-week, .vedmak-contract, .vd-contract");
    if (!isContractCard) return;
    loadLightweightLookupMeta().then(meta => {
      if (!html.isConnected || html.querySelector("[data-vm-chat-locate]")) return;
      const txt = (html.textContent || "").toLowerCase();
      const places = getLiteVisiblePlaces(host.getMapId(), meta?.places).filter(p => !p.personal && String(p.ru || "").length >= 4);
      const hit = places.find(p => txt.includes(normalizeTitle(p.ru)));
      if (hit) {
        injectBtn(`На Континенте: ${hit.ru}`, () => {
          focusMapTarget({ kind: "place", item: hit, lng: hit.lng, lat: hit.lat, label: hit.ru }, host);
        });
      }
    }).catch(() => {});
  });
}

/** Собрать публичное API `game.vedmakMap` и `game.modules.get("vedmak-map").api` (полная обратная совместимость + ленивая загрузка рантайма). */
export function buildPublicApi(host) {
  const api = {
    open: () => host.openCurtain(),
    close: () => host.closeCurtain(),
    toggle: () => host.toggleCurtain(),
    isOpen: () => host.isOpen(),
    getMap: () => host.getRuntime()?.getMap?.() ?? null,
    /** Весь лист карты на экране (кнопка «Весь Континент»). */
    overview: opts => host.getRuntime()?.showWholeMap?.(opts),
    isGpuWeatherActive: () => !!host.getRuntime()?.isGpuWeatherActive?.(),
    getGpuWeatherStats: () => host.getRuntime()?.getGpuWeatherStats?.() ?? null,
    refresh: () => host.getRuntime()?.refreshAllLayers?.(),
    flyTo: async (lng, lat, zoom = 6.8, opts = {}) => {
      const rt = await host.ensureRuntime();
      return rt.flyTo(lng, lat, zoom, opts);
    },
    registerMapPreset: spec => host.registerMapPreset(spec),
    hasPreset: mapId => !!host.hasPreset?.(mapId),
    setActiveMap: async mapId => {
      const rt = await host.ensureRuntime();
      return rt.setActiveMap(mapId);
    },
    getPartyPosition: (mapId = host.getMapId()) => {
      const rt = host.getRuntime();
      return rt ? rt.getPartyPosition(mapId) : getPartyPositionLite(mapId);
    },
    getWarState: (opts = {}) => queryWarStateAt({ mapId: host.getMapId(), ...(opts || {}) }),
    captureSnapshot: async (opts = {}) => {
      const rt = await host.ensureRuntime();
      return rt.captureSnapshot(opts);
    },
    updateHazardReward: (hazardId, reward, mapId = host.getMapId()) => updateHazardRewardLite(hazardId, reward, mapId),
    addHazard: (entry, mapId = host.getMapId()) => addHazardLite(entry, mapId, host),
    upsertHazard: (entry, mapId = host.getMapId()) => addHazardLite(entry, mapId, host),
    resolveHazard: (hazardId, opts = {}) => resolveHazardLite(hazardId, opts, host),
    addChronicleEntry: (entry, mapId = host.getMapId()) => addChronicleEntryLite(entry, mapId, host),
    upsertChronicle: (entry, mapId = host.getMapId()) => addChronicleEntryLite(entry, mapId, host),
    advancePatrols: (days = 1, mapId = host.getMapId()) => advancePatrolTokens(days, mapId),
    groupTokens: async (ids, opts, mapId = host.getMapId()) => {
      const rt = await host.ensureRuntime();
      return rt.groupTokens(ids, opts, mapId);
    },
    ungroupToken: async (id, opts, mapId = host.getMapId()) => {
      const rt = await host.ensureRuntime();
      return rt.ungroupToken(id, opts, mapId);
    },
    selectTokens: ids => host.getRuntime()?.selectTokens?.(ids),
    getSelectedTokens: () => host.getRuntime()?.getSelectedTokens?.() ?? [],
    ping: (lng, lat, { pull = false } = {}) => emitMapPing({ lng, lat, mapId: host.getMapId(), pull }),
    syncView: () => {
      const rt = host.getRuntime();
      const view = rt?.syncView?.();
      if (!view) return false;
      return emitSyncView(view);
    },
    focusUuid: async uuid => {
      const rt = await host.ensureRuntime();
      const found = await rt.focusByLookup({ uuid });
      if (found) return true;
      const doc = uuid ? fromUuidSync(uuid) : null;
      const meta = await loadLightweightLookupMeta();
      const target = await hideFoggedTarget(findMapTargetByUuidOrName(host.getMapId(), { uuid, name: doc?.name || "", doc }, meta), host.getMapId());
      return target ? rt.focusMapTarget(target) : false;
    },
    focusPlaceByName: async name => {
      const rt = await host.ensureRuntime();
      return rt.focusByLookup({ name });
    },
    getPlaces: (mapId = host.getMapId()) => {
      if (!cachedLitePlaces.length) loadLightweightLookupMeta();
      return getLiteVisiblePlaces(mapId, cachedLitePlaces);
    },
    getPlacesAsync: async (mapId = host.getMapId()) => {
      const meta = await loadLightweightLookupMeta();
      return getLiteVisiblePlaces(mapId, meta.places);
    },
    rollEncounter: async (lng, lat, opts = {}) => {
      const rt = await host.ensureRuntime();
      return rt.rollEncounter(lng, lat, opts);
    },
    rollRoadEncounter: async (optsOrLng = {}, maybeLat = null, maybeOpts = {}) => {
      const isPositional = typeof optsOrLng === "number" && typeof maybeLat === "number";
      const opts = isPositional ? (maybeOpts ?? {}) : (optsOrLng && typeof optsOrLng === "object" ? optsOrLng : {});
      const targetMapId = opts.mapId || host.getMapId();
      const pos = host.getRuntime()?.getPartyPosition?.(targetMapId) ?? getPartyPositionLite(targetMapId);
      let lng = isPositional ? optsOrLng : Number(opts.lng);
      let lat = isPositional ? maybeLat : Number(opts.lat);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        if (pos && Number.isFinite(pos.lng) && Number.isFinite(pos.lat)) {
          lng = pos.lng;
          lat = pos.lat;
        } else {
          const center = host.getRuntime()?.getMap?.()?.getCenter?.();
          lng = Number.isFinite(center?.lng) ? center.lng : -1.3;
          lat = Number.isFinite(center?.lat) ? center.lat : 7.5;
        }
      }
      const encOpts = {
        ...opts,
        realmId: opts.realmId || pos?.realmId || "",
        realmName: opts.realmName || pos?.realmName || ""
      };
      if (opts.openModal) {
        const rt = await host.ensureRuntime();
        return rt.rollEncounter(lng, lat, encOpts);
      }
      const { rollRoadEncounter, postEncounterToChat } = await import("./encounters.mjs");
      const enc = rollRoadEncounter(lng, lat, encOpts);
      const shouldPost = (opts.toChat === true || opts.postToChat === true)
        || (opts.toChat !== false && opts.postToChat !== false && !opts.silent);
      if (shouldPost) {
        await postEncounterToChat(enc, opts.whisperGM ?? opts.whisper ?? true);
      }
      return enc;
    },
    getPlannedRoute: (mapId = host.getMapId()) => {
      const r = getMapSlice("plannedRoute", mapId);
      return (r && Array.isArray(r.coords) && r.coords.length >= 2) ? r : null;
    },
    setPlannedRoute: async (route, mapId = host.getMapId()) => {
      const rt = await host.ensureRuntime();
      return rt.setPlannedRoute(route, mapId);
    },
    clearPlannedRoute: async (mapId = host.getMapId()) => {
      const rt = await host.ensureRuntime();
      return rt.clearPlannedRoute(mapId);
    },
    framePlannedRoute: (mapId = host.getMapId()) => host.getRuntime()?.framePlannedRoute?.(mapId),
    stepTravelRoute: async (routeCoords, fromFrac, toFrac, opts = {}) => {
      const { stepTravelRoute } = await import("./ruler.mjs");
      return stepTravelRoute(routeCoords, fromFrac, toFrac, { mapId: host.getMapId(), ...opts });
    },
    getProposedRoutes: (mapId = host.getMapId()) => getProposedRoutes(mapId),
    proposeRoute: (proposal, mapId = host.getMapId()) => proposeRoute(proposal, mapId),
    removeProposedRoute: (proposalId, mapId = host.getMapId()) => removeProposedRoute(proposalId, mapId),
    approveProposedRoute: async (proposalId, mapId = host.getMapId(), opts = {}) => {
      const { approveProposalWithWaypoints } = await import("./ruler.mjs");
      return approveProposalWithWaypoints(proposalId, mapId, opts);
    },
    clearSketches: (onlyOwn = false, mapId = host.getMapId()) => clearSketches(mapId, onlyOwn),
    undoSketch: (mapId = host.getMapId()) => undoSketchStroke(mapId),
    setMode: m => host.getRuntime()?.setMode?.(m),
    getActiveCursorsCount: () => host.getRuntime()?.getActiveCursorsCount?.() ?? 0,
    undo: () => host.getRuntime()?.runMapUndo?.() ?? Promise.resolve(false),
    redo: () => host.getRuntime()?.runMapRedo?.() ?? Promise.resolve(false),
    getHistory: () => getHistoryState(host.getMapId()),
    exportState: (mapId = host.getMapId()) => {
      if (!game.user?.isGM) {
        ui.notifications?.warn?.("Недостаточно прав: экспорт состояния карты доступен только ведущему.");
        return null;
      }
      return exportCampaignState(mapId);
    },
    importState: (payload, mapId = host.getMapId()) => importCampaignState(payload, mapId),
    getTileStreamStats: () => host.getRuntime()?.getTileStreamStats?.() ?? null,
    elevation: {
      isReady: () => host.getRuntime()?.isElevationReady?.() ?? false,
      sample: (lng, lat) => host.getRuntime()?.sampleElevation?.(lng, lat) ?? null,
      analyzeRoute: (coords, samples) => host.getRuntime()?.analyzeRouteElevation?.(coords, samples) ?? null
    }
  };
  const mod = game.modules?.get?.(MOD_ID);
  if (mod) mod.api = api;
  return api;
}
