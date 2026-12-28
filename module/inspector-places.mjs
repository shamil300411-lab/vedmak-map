/**
 * inspector-places.mjs — часть инспектора карты (inspector.mjs). Поселения: карточка поселения и окно его правки (а также личные и отрядные метки).
 */

import {
  isGM, escHtml, formatLngLat, haversineKm, emitMapPing, vedmakDate, normalizeTomeUuids,
  resetPlaceOverride, deletePlace, deletePersonalPin, deletePartyPin
} from "./store.mjs";
import {
  TIER_LABELS, NAVAL_STAMPS, getStampsCatalog, stampUrl, getStampSprite, atlasSpriteStyle,
  hasStampAtlasMeta, ensureStampAtlasUrls, getAllVisiblePlaces, savePlaceForm, appendTomeUuidToPlace
} from "./places.mjs";
import { getCanonicalRealms, findRealmAtPoint } from "./realms.mjs";
import { connectPlaceToNearestRoad } from "./roads.mjs";
import { queryWarStateAt } from "./war-zones.mjs";

let actorDossierCache = null;
let actorDossierHooksBound = false;
function getActorDossierCache() {
  if (!actorDossierHooksBound) {
    actorDossierHooksBound = true;
    const inv = () => { actorDossierCache = null; };
    Hooks.on("createActor", inv);
    Hooks.on("updateActor", (a, ch) => {
      if (a?.type === "loot" || ch?.name !== undefined || ch?.flags?.vedmak || ch?.system?.shopProfile !== undefined || ch?.system?.kind !== undefined) inv();
    });
    Hooks.on("deleteActor", inv);
  }
  if (actorDossierCache) return actorDossierCache;
  const npcs = [];
  const shops = [];
  for (const a of game.actors ?? []) {
    const loc = a.flags?.vedmak?.npcMeta?.location;
    if (loc) {
      npcs.push({
        actor: a,
        locLower: String(loc).toLowerCase(),
        role: a.flags.vedmak.npcMeta.role || "",
        status: a.flags.vedmak.npcMeta.status || "alive"
      });
    } else if (a.type === "loot") {
      shops.push({
        actor: a,
        flagPlace: String(a.flags?.vedmak?.mapPlace ?? "").trim().toLowerCase(),
        flagPlaceNameLower: String(a.flags?.vedmak?.mapPlaceName ?? "").toLowerCase(),
        nameLower: String(a.name ?? "").toLowerCase(),
        profile: String(a.system?.shopProfile ?? ""),
        kind: String(a.system?.kind ?? "loot")
      });
    }
  }
  actorDossierCache = { npcs, shops };
  return actorDossierCache;
}

const BANK_CITY_RE = /новиград|вызим|оксенфурт|третогор|боклер|махакам|цинтр|лан\s+эксетер|понт?\s+ванис|город\s+золотых\s+башен|горс\s+велен|нильфгаард/i;

const FALLBACK_DAYS_PER_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const FALLBACK_MONTHS_OF = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const FALLBACK_FESTIVALS = [
  { id: "imbaelk", name: "Имбаэлк", month: 2, day: 1, glyph: "fa-solid fa-seedling", text: "Праздник пробуждения: зима отступает, у очагов зажигают свечи." },
  { id: "birke", name: "Бирке", month: 3, day: 21, glyph: "fa-solid fa-scale-balanced", text: "Весеннее равноденствие: в деревнях украшают берёзы." },
  { id: "belleteyn", name: "Беллетейн", month: 5, day: 1, glyph: "fa-solid fa-fire", text: "Майская ночь костров, весенние ярмарки и гулянья до рассвета." },
  { id: "midaete", name: "Мидаэте", month: 6, day: 21, glyph: "fa-solid fa-sun", text: "Летнее солнцестояние: собирают травы — их сила сегодня в зените." },
  { id: "lammas", name: "Ламмас", month: 8, day: 1, glyph: "fa-solid fa-wheat-awn", text: "Праздник первого хлеба: на ярмарках — торг, свежее зерно и песни." },
  { id: "velen", name: "Велен", month: 9, day: 21, glyph: "fa-solid fa-scale-balanced", text: "Осеннее равноденствие: дожинки, ярмарки и расчёты по долгам до зимы." },
  { id: "saovine", name: "Саовине", month: 10, day: 31, glyph: "fa-solid fa-ghost", text: "Ночь, когда граница миров истончается: спрос на обереги и зелья." },
  { id: "midinvaerne", name: "Мидинваэрне", month: 12, day: 21, glyph: "fa-solid fa-snowflake", text: "Зимнее солнцестояние — Йуле: жгут полено и пируют до рассвета." }
];

const QUICK_SHOP_PROFILES = [
  { key: "merchant", label: "Купец", icon: "fa-scale-balanced" },
  { key: "blacksmith", label: "Кузнец", icon: "fa-hammer" },
  { key: "armorer", label: "Бронник", icon: "fa-shield-halved" },
  { key: "alchemist", label: "Алхимик", icon: "fa-flask" },
  { key: "innkeeper", label: "Корчмарь", icon: "fa-beer-mug-empty" }
];

const TOME_FORMAT_ICONS = {
  tome: { icon: "fa-book-open", label: "Фолиант" },
  scroll: { icon: "fa-scroll", label: "Свиток" },
  tablet: { icon: "fa-monument", label: "Табличка" },
  diary: { icon: "fa-book-journal-whills", label: "Дневник" }
};

function doyFromMonthDay(month, day) {
  let sum = 0;
  const m = Math.max(1, Math.min(12, Number(month) || 1));
  for (let i = 0; i < m - 1; i++) sum += FALLBACK_DAYS_PER_MONTH[i];
  return sum + Math.max(1, Math.min(FALLBACK_DAYS_PER_MONTH[m - 1], Number(day) || 1)) - 1;
}

function resolveCalendarFestivalInfo() {
  const cal = game.vedmak?.calendar;
  let now = null;
  try {
    now = cal?.dateOf?.();
  } catch { /* fallback */ }
  if (!now || !Number.isFinite(Number(now.month)) || !Number.isFinite(Number(now.day))) {
    const v = vedmakDate();
    now = { year: v.year || 1272, month: v.month || 5, day: v.day || 1, dateLabel: v.dateLabel || "" };
  }
  const curDoy = Number.isFinite(Number(now.doy)) ? Number(now.doy) : doyFromMonthDay(now.month, now.day);

  let today = [];
  try {
    if (typeof cal?.holidaysOn === "function") {
      today = cal.holidaysOn(now.year, now.month, now.day) || [];
    }
  } catch { /* fallback */ }

  let yearList = [];
  try {
    if (typeof cal?.holidaysOfYear === "function") {
      yearList = (cal.holidaysOfYear(now.year) || []).filter(h => !h.hidden);
    } else if (Array.isArray(cal?.FESTIVALS)) {
      const own = typeof cal?.customHolidays === "function" ? (cal.customHolidays() || []) : [];
      yearList = [...cal.FESTIVALS, ...own.filter(h => !h.year || h.year === now.year)];
    }
  } catch { /* fallback */ }

  if (!yearList.length) {
    yearList = FALLBACK_FESTIVALS.slice();
  }
  if (!today.length) {
    today = yearList.filter(h => Number(h.month) === Number(now.month) && Number(h.day) === Number(now.day));
  }

  let upcoming = null;
  if (!today.length) {
    let bestDiff = 999;
    for (const h of yearList) {
      if (h.hidden) continue;
      const hDoy = doyFromMonthDay(h.month, h.day);
      let diff = hDoy - curDoy;
      if (diff <= 0) diff += 365;
      if (diff <= 35 && diff < bestDiff) {
        bestDiff = diff;
        const mIdx = Math.max(0, Math.min(11, (Number(h.month) || 1) - 1));
        upcoming = {
          holiday: h,
          daysUntil: diff,
          dateStr: `${Number(h.day) || 1} ${FALLBACK_MONTHS_OF[mIdx]}`
        };
      }
    }
  }

  return {
    now,
    today,
    upcoming,
    canOpenCalendar: typeof cal?.open === "function"
  };
}

function buildFallbackMarketPreview({ place, realmId, settlementActor, festivalInfo, mapId }) {
  const chips = [];
  let markupDelta = 0;
  let buybackDelta = 0;

  if (settlementActor?.type === "settlement") {
    const sys = settlementActor.system ?? {};
    const sum = sys.summary ?? {};
    const shortages = sys.forecast?.shortages ?? [];
    const hasSiege = (sys.siege?.units?.length ?? 0) > 0;
    const hasFamine = shortages.some(s => /еда|food|провиз|зерн/i.test(String(s.resource ?? "")));
    const hasUnrest = (Number(sum.revolt) || 0) >= 20;
    if (hasSiege) {
      markupDelta += 25;
      buybackDelta += 10;
      chips.push({ label: `Осада (${settlementActor.name})`, pct: 25, tone: "danger" });
    } else if (hasFamine) {
      markupDelta += 30;
      chips.push({ label: `Дефицит провианта`, pct: 30, tone: "warn" });
    } else if (hasUnrest) {
      markupDelta += 15;
      chips.push({ label: `Нестабильность`, pct: 15, tone: "warn" });
    } else if ((Number(sys.approval) || 0) >= 7 || (Number(sum.trade) || 0) >= 5) {
      markupDelta -= 10;
      buybackDelta += 5;
      chips.push({ label: `Процветание`, pct: -10, tone: "ok" });
    }
  }

  const warState = queryWarStateAt({
    lng: Number(place.lng),
    lat: Number(place.lat),
    realmId: realmId || "",
    placeName: place.ru || "",
    mapId
  });
  if (warState?.active && warState.priceDeltaPct) {
    markupDelta += warState.priceDeltaPct;
    buybackDelta += warState.buybackDeltaPct || 0;
    chips.push({ label: warState.label || "Зона боевых действий", pct: warState.priceDeltaPct, tone: warState.priceDeltaPct >= 20 ? "danger" : "warn" });
  } else {
    const rLow = String(realmId || "").toLowerCase();
    if (rLow === "mahakam") {
      markupDelta -= 10;
      chips.push({ label: "Махакам (сталь и латы)", pct: -10, tone: "ok" });
    } else if (rLow === "toussaint") {
      markupDelta -= 10;
      chips.push({ label: "Туссент (вина и алхимия)", pct: -10, tone: "ok" });
    } else if (rLow === "skellige") {
      markupDelta += 10;
      chips.push({ label: "Скеллиге (морской ввоз)", pct: 10, tone: "warn" });
    } else if (rLow === "dol_blathanna" || rLow === "dolblathanna") {
      markupDelta -= 10;
      chips.push({ label: "Дол Блатанна (травы)", pct: -10, tone: "ok" });
    } else if (rLow === "nilfgaard") {
      markupDelta -= 5;
      chips.push({ label: "Имперские тракты", pct: -5, tone: "ok" });
    }
  }

  const activeFest = festivalInfo?.today?.[0] ?? null;
  if (activeFest) {
    const fid = String(activeFest.id || "").toLowerCase();
    if (fid === "saovine") {
      markupDelta += 10;
      chips.push({ label: `Саовине (спрос на алхимию)`, pct: 10, tone: "warn" });
    } else if (["lammas", "belleteyn", "velen", "midinvaerne", "midaete"].includes(fid) || activeFest.custom) {
      markupDelta -= 5;
      chips.push({ label: `Ярмарка: ${activeFest.name}`, pct: -5, tone: "ok" });
    }
  }

  if (!chips.length) {
    chips.push({ label: "Рынок спокоен", pct: 0, tone: "muted" });
  }

  const buyPct = Math.max(50, Math.min(250, 100 + markupDelta));
  const sellPct = Math.max(20, Math.min(90, 50 + buybackDelta));
  return {
    chips,
    markupDelta,
    buybackDelta,
    buyMult: Number((buyPct / 100).toFixed(2)),
    sellMult: Number((sellPct / 100).toFixed(2)),
    buyPct,
    sellPct,
    warState,
    festival: activeFest
  };
}

function renderMarketChipsHtml(chips) {
  return (chips || []).map(c => {
    const tone = ["danger", "warn", "ok", "muted"].includes(c.tone) ? c.tone : "muted";
    const pctNum = Number(c.pct) || 0;
    const pctText = pctNum !== 0 ? ` <b>${pctNum > 0 ? `+${pctNum}%` : `${pctNum}%`}</b>` : "";
    return `<span class="vm-mkt-chip t-${tone}">${escHtml(c.label)}${pctText}</span>`;
  }).join("");
}

function isTomeDoc(doc) {
  if (!doc || doc.documentName !== "JournalEntry") return false;
  return Boolean(doc.flags?.vedmak?.tome || doc.flags?.core?.sheetClass === "vedmak.TomeJournalSheet");
}

function tomeFormatMeta(doc) {
  const fmt = doc?.flags?.vedmak?.tome?.format || "";
  return TOME_FORMAT_ICONS[fmt] ?? { icon: "fa-book", label: "Журнал" };
}

function canOpenMapHunt() {
  if (typeof game.vedmak?.continent?.openMapHuntDialog !== "function") return false;
  try { return Boolean(game.settings?.get?.("vedmak", "huntersPath")); } catch { return false; }
}

function collectRegionalWantedHtml(realmId) {
  if (!realmId) return "";
  let enabled = false;
  try { enabled = Boolean(game.settings?.get?.("vedmak", "wantedHeat")); } catch { return ""; }
  if (!enabled) return "";
  const wantedKey = game.vedmak?.continent?.wantedRegionForRealm?.(realmId) ?? "";
  if (!wantedKey) return "";
  const regLabel = game.vedmak?.continent?.wantedRegionLabel?.(wantedKey) || wantedKey;
  const gm = isGM();
  const hits = [];
  for (const a of game.actors ?? []) {
    if (a.type !== "character" || !a.hasPlayerOwner) continue;
    if (!gm && !a.isOwner) continue;
    const raw = Number(a.system?.wanted?.[wantedKey]?.heat ?? 0);
    const heat = Math.max(0, Math.min(5, Math.round(raw * 2) / 2));
    if (heat >= 0.5) hits.push({ id: a.id, name: a.name, heat, level: Math.floor(heat) });
  }
  if (!hits.length) return "";
  hits.sort((a, b) => b.heat - a.heat || a.name.localeCompare(b.name, "ru"));
  return `
    <div class="vm-section">
      <div class="vm-section-title">
        <span>Розыск в юрисдикции (${escHtml(regLabel)})</span>
        <button type="button" class="vm-btn vm-btn-xs gold" data-act-wanted-region="${escHtml(wantedKey)}" title="Открыть окно «Розыск» по этому региону"><i class="fa-solid fa-fire"></i> Розыск</button>
      </div>
      <div class="vm-rep-pills">
        ${hits.map(h => `<span class="vm-rep-pill ${h.level >= 3 ? "t-bad" : h.level >= 1 ? "t-warn" : "t-neu"}">${escHtml(h.name)}: <b>Ур. ${h.level} (${h.heat})</b></span>`).join("")}
      </div>
    </div>
  `;
}

function canOpenBankForPlace(place) {
  if (!place || place.personal || place.partyPin || place.naval || NAVAL_STAMPS.has(place.stamp)) return false;
  if (typeof game.vedmak?.bank?.open !== "function") return false;
  let enabled = false;
  try { enabled = Boolean(game.settings?.get?.("vedmak", "continentalBank")); } catch { enabled = false; }
  if (!enabled) return false;
  const tierNum = Number(place.tier);
  if (Number.isFinite(tierNum) && tierNum > 0 && tierNum <= 2) return true;
  return BANK_CITY_RE.test(String(place.ru || ""));
}

/** Добавить в общий объект инспектора ins функции этой части (их зовут ядро и другие части). */
export function installPlaces(ins) {
  const { inspectorEl, ctx, closeInspector, openModal } = ins;

  function renderStampVisual(stampId, customImg = "", { deferPending = false } = {}) {
    const sp = getStampSprite(stampId, customImg);
    if (sp) return `<span class="vm-stamp-sprite" style="${atlasSpriteStyle(sp)}" aria-hidden="true"></span>`;
    if (deferPending && !customImg && hasStampAtlasMeta()) {
      return `<span class="vm-stamp-sprite is-pending" data-pending-stamp="${escHtml(stampId)}" aria-hidden="true"></span>`;
    }
    return `<img src="${escHtml(stampUrl(stampId, customImg))}" loading="lazy" decoding="async" alt="">`;
  }

  function hydratePendingStampSprites(root) {
    const pending = [...root.querySelectorAll("[data-pending-stamp]")];
    if (!pending.length) return;
    ensureStampAtlasUrls({ needHd: true }).then(() => {
      if (!root.isConnected) return;
      for (const el of pending) {
        const id = el.dataset.pendingStamp;
        const sp = getStampSprite(id);
        if (sp) {
          el.removeAttribute("data-pending-stamp");
          el.classList.remove("is-pending");
          el.setAttribute("style", atlasSpriteStyle(sp));
        } else {
          const img = document.createElement("img");
          img.src = stampUrl(id);
          img.loading = "lazy";
          img.decoding = "async";
          img.alt = "";
          el.replaceWith(img);
        }
      }
    }).catch(() => {
      if (!root.isConnected) return;
      for (const el of pending) {
        const id = el.dataset.pendingStamp;
        const img = document.createElement("img");
        img.src = stampUrl(id);
        img.loading = "lazy";
        img.decoding = "async";
        img.alt = "";
        el.replaceWith(img);
      }
    });
  }

  function showPlace(place) {
    if (!place) return closeInspector();
    ins.current = { type: "place", id: place.id };
    const mapId = ctx.mapId();
    const realmFeat = getCanonicalRealms().find(f => f.properties.id === place.realm);
    const realmName = realmFeat?.properties?.ru || place.realm
      || (place.partyPin ? `Общая метка партии${place.authorName ? ` · ${place.authorName}` : ""}`
        : (place.personal
          ? (place.foreignPersonal && place.ownerName ? `Личная метка · ${place.ownerName}` : "Личная метка игрока")
          : "Дикие земли"));
    const tierLabel = place.partyPin
      ? "Метка партии"
      : (place.personal
        ? (place.foreignPersonal && place.ownerName ? `Личная метка (${place.ownerName})` : "Личная метка")
        : (TIER_LABELS[place.tier] || "Поселение"));

    // Ближайшие 4 поселения
    const nearby = getAllVisiblePlaces(mapId)
      .filter(p => p.id !== place.id && !p.personal)
      .map(p => ({ p, km: Math.round(haversineKm([place.lng, place.lat], [p.lng, p.lat])) }))
      .sort((a, b) => a.km - b.km)
      .slice(0, 4);

    // Живые связи с документами Foundry / vedmak (включая автосопоставление по названию города)
    const normCity = String(place.ru ?? "").replace(/\s*\([^)]*\)\s*/g, "").trim().toLowerCase();
    // MAP-3: связанные документы показываем игроку, только если он вправе их видеть (OBSERVER).
    const seen = doc => (doc && (isGM() || doc.testUserPermission?.(game.user, "OBSERVER") !== false)) ? doc : null;
    const linkedActor = seen(place.actorUuid ? fromUuidSync(place.actorUuid) : null)
      ?? (!place.personal ? game.actors?.find?.(a => a.type === "settlement" && a.name.trim().toLowerCase() === normCity && (isGM() || a.testUserPermission?.(game.user, "OBSERVER"))) : null);
    const linkedScene = seen(place.sceneUuid ? fromUuidSync(place.sceneUuid) : null);
    const linkedLevel = linkedScene && place.sceneLevelId ? linkedScene.levels?.get?.(place.sceneLevelId) ?? null : null;
    const linkedJournal = seen(place.journalUuid ? fromUuidSync(place.journalUuid) : null);
    // Досье места «1 ко многим» (PLAN 4.363 + PLAN 4.368): НИПы из CRM, активные заказы/тайны и лавки этого города
    const placeNeedle = String(place.ru ?? "").trim().toLowerCase();
    const matchPlaceText = s => placeNeedle.length >= 3 && String(s ?? "").toLowerCase().includes(placeNeedle);
    const gm = isGM();
    const isSettlementPlace = !place.personal && !place.partyPin && !place.naval && !NAVAL_STAMPS.has(place.stamp);
    const dossierNpcs = [];
    const dossierShops = [];
    const seenShopUuids = new Set();
    if (placeNeedle.length >= 2) {
      const { npcs, shops } = getActorDossierCache();
      for (const n of npcs) {
        if (!gm && n.actor.testUserPermission?.(game.user, "OBSERVER") === false) continue;
        if (placeNeedle.length >= 3 && n.locLower.includes(placeNeedle)) {
          dossierNpcs.push({ uuid: n.actor.uuid, name: n.actor.name, role: n.role, status: n.status });
        }
      }
      for (const s of shops) {
        if (!gm && s.actor.testUserPermission?.(game.user, "OBSERVER") === false) continue;
        const hit = (normCity && s.flagPlace === normCity)
          || (placeNeedle.length >= 3 && (s.flagPlaceNameLower.includes(placeNeedle) || s.nameLower.includes(placeNeedle)));
        if (hit && !seenShopUuids.has(s.actor.uuid)) {
          seenShopUuids.add(s.actor.uuid);
          dossierShops.push({ uuid: s.actor.uuid, name: s.actor.name, profile: s.profile, kind: s.kind });
        }
      }
    }
    const dossierContracts = [];
    try {
      const cList = game.settings.get("vedmak", "contracts")?.list ?? [];
      for (const c of cList) {
        if (c.status === "done" || c.status === "failed") continue;
        if (!gm && c.visible === false) continue;
        if (matchPlaceText(c.location) || matchPlaceText(c.title) || matchPlaceText(c.summary)) {
          dossierContracts.push({ id: c.id, title: c.title || "Заказ", reward: c.reward || "" });
        }
      }
    } catch { /* ignore */ }
    const dossierMysteries = [];
    try {
      const mList = game.settings.get("vedmak", "mysteries")?.list ?? [];
      for (const m of mList) {
        if (m.solved) continue;
        if (!gm && !m.visible) continue;
        // Для игроков никогда не ищем по скрытым заметкам ведущего (m.notes)
        if (matchPlaceText(m.goal) || (gm && matchPlaceText(m.notes))) {
          dossierMysteries.push({ id: m.id, goal: m.goal || "Тайна" });
        }
      }
    } catch { /* ignore */ }

    // Праздники и ярмарки по календарю системы vedmak
    const festivalInfo = isSettlementPlace ? resolveCalendarFestivalInfo() : null;
    const festivalHtml = (() => {
      if (!isSettlementPlace || !festivalInfo) return "";
      const todayList = festivalInfo.today || [];
      const up = festivalInfo.upcoming;
      if (!todayList.length && !up && !festivalInfo.canOpenCalendar) return "";
      const bodyPart = todayList.length
        ? todayList.map(h => `
            <div class="vm-fest-row is-today">
              <div class="vm-fest-ico"><i class="${escHtml(h.glyph || "fa-solid fa-star")}"></i></div>
              <div class="vm-fest-meta">
                <div class="vm-fest-head"><b>${escHtml(h.name)}</b><span class="vm-fest-tag">Сегодня</span></div>
                ${h.text ? `<p>${escHtml(h.text)}</p>` : ""}
              </div>
            </div>
          `).join("")
        : (up ? `
            <div class="vm-fest-row">
              <div class="vm-fest-ico"><i class="${escHtml(up.holiday.glyph || "fa-solid fa-star")}"></i></div>
              <div class="vm-fest-meta">
                <div class="vm-fest-head"><b>${escHtml(up.holiday.name)}</b><span class="vm-fest-tag is-soon">Через ${up.daysUntil} дн. · ${escHtml(up.dateStr)}</span></div>
                ${up.holiday.text ? `<p>${escHtml(up.holiday.text)}</p>` : ""}
              </div>
            </div>
          ` : `<div class="vm-fest-empty">В ближайшие 35 дней крупных праздников нет (${escHtml(festivalInfo.now?.dateLabel || "")}).</div>`);
      return `
        <div class="vm-section vm-fest-card">
          <div class="vm-section-title">
            <span><i class="fa-solid fa-wheat-awn"></i> Праздники и ярмарки</span>
            ${festivalInfo.canOpenCalendar ? `<button type="button" class="vm-btn vm-btn-xs" data-act-calendar title="Открыть календарь Континента"><i class="fa-solid fa-calendar-days"></i> Календарь</button>` : ""}
          </div>
          ${bodyPart}
        </div>
      `;
    })();

    // Рынок и торговля (PLAN 4.368): живые цены, существующие лавки и быстрый запуск профилей
    let marketPreview = null;
    let marketPromise = null;
    if (isSettlementPlace) {
      const mktOpts = {
        placeName: place.ru,
        realmId: place.realm || "",
        tier: place.tier,
        settlementActor: linkedActor,
        lng: Number(place.lng),
        lat: Number(place.lat)
      };
      try {
        const res = game.vedmak?.shop?.previewPlaceMarket?.(mktOpts);
        if (res && typeof res.then === "function") {
          marketPromise = res;
        } else if (res && Array.isArray(res.chips)) {
          marketPreview = res;
        }
      } catch { /* fallback below */ }
      if (!marketPreview) {
        marketPreview = buildFallbackMarketPreview({
          place,
          realmId: place.realm || "",
          settlementActor: linkedActor,
          festivalInfo,
          mapId
        });
      }
    }
    const marketHtml = isSettlementPlace ? (() => {
      const buyPct = Math.round((marketPreview?.buyMult ?? 1) * 100);
      const sellPct = Math.round((marketPreview?.sellMult ?? 0.5) * 100);
      const canOpenShop = typeof game.vedmak?.shop?.openForPlace === "function";
      return `
        <div class="vm-section vm-mkt-card" data-mkt-card>
          <div class="vm-section-title">
            <span><i class="fa-solid fa-coins"></i> Рынок и торговля</span>
            <span class="vm-mkt-summary" data-mkt-summary title="Ориентир цен в умных лавках поселения">Цены <b>${buyPct}%</b> · Выкуп <b>${sellPct}%</b></span>
          </div>
          <div class="vm-mkt-chips" data-mkt-chips>${renderMarketChipsHtml(marketPreview?.chips)}</div>
          ${place.marketNotes ? `<p class="vm-mkt-notes">${escHtml(place.marketNotes)}</p>` : ""}
          ${dossierShops.length ? `
            <div class="vm-mkt-sub">Лавки в городе (${dossierShops.length})</div>
            <div class="vm-link-row">
              ${dossierShops.slice(0, 6).map(s => `<button type="button" class="vm-btn" data-dos-actor="${escHtml(s.uuid)}" title="Открыть лавку / склад"><i class="fa-solid fa-store"></i> ${escHtml(s.name)}</button>`).join("")}
            </div>
          ` : ""}
          ${canOpenShop && gm ? `
            <div class="vm-mkt-sub">Быстро открыть лавку</div>
            <div class="vm-mkt-profiles">
              ${QUICK_SHOP_PROFILES.map(pr => `<button type="button" class="vm-btn vm-btn-xs" data-mkt-prof="${pr.key}" title="Открыть или создать лавку «${pr.label}: ${escHtml(place.ru)}»"><i class="fa-solid ${pr.icon}"></i> ${pr.label}</button>`).join("")}
            </div>
          ` : ""}
        </div>
      `;
    })() : "";

    // Привязанные ведьмачьи фолианты, свитки и таблички (строгая проверка OBSERVER для игроков)
    const boundTomeUuids = normalizeTomeUuids(place.tomeUuids);
    const boundTomes = [];
    for (const uuid of boundTomeUuids) {
      const doc = seen(fromUuidSync(uuid));
      if (!doc || doc.documentName !== "JournalEntry") continue;
      const fm = tomeFormatMeta(doc);
      boundTomes.push({
        uuid: doc.uuid,
        doc,
        name: doc.name,
        icon: fm.icon,
        formatLabel: fm.label,
        subtitle: String(doc.flags?.vedmak?.tome?.subtitle ?? ""),
        isTome: isTomeDoc(doc)
      });
    }
    const canCreateTome = gm && typeof (game.vedmak?.tomes?.openCreate ?? game.vedmak?.tomes?.create) === "function";
    const tomesHtml = (boundTomes.length || canCreateTome) ? `
      <div class="vm-section vm-tomes-card">
        <div class="vm-section-title">
          <span><i class="fa-solid fa-book-open"></i> Фолианты, свитки и таблички${boundTomes.length ? ` (${boundTomes.length})` : ""}</span>
          ${canCreateTome ? `<button type="button" class="vm-btn vm-btn-xs gold" data-tome-create title="Создать новый ведьмачий фолиант / свиток и привязать к этой точке"><i class="fa-solid fa-plus"></i> Новый</button>` : ""}
        </div>
        ${boundTomes.length ? `
          <div class="vm-tome-list">
            ${boundTomes.map(t => `
              <div class="vm-tome-row">
                <button type="button" class="vm-tome-main" data-tome-open="${escHtml(t.uuid)}" title="Открыть «${escHtml(t.name)}»">
                  <i class="fa-solid ${escHtml(t.icon)}"></i>
                  <span class="vm-tome-txt">
                    <b>${escHtml(t.name)}</b>
                    <small>${escHtml(t.formatLabel)}${t.subtitle ? ` · ${escHtml(t.subtitle)}` : ""}</small>
                  </span>
                </button>
                ${gm && t.isTome ? `
                  <div class="vm-tome-acts">
                    ${typeof game.vedmak?.tomes?.show === "function" ? `<button type="button" class="vm-btn vm-btn-xs gold" data-tome-show="${escHtml(t.uuid)}" title="Положить фолиант на стол игрокам"><i class="fa-solid fa-paper-plane"></i> На стол</button>` : ""}
                    ${typeof game.vedmak?.tomes?.giveAsItem === "function" ? `<button type="button" class="vm-btn vm-btn-xs" data-tome-item="${escHtml(t.uuid)}" title="Выдать фолиант физическим предметом"><i class="fa-solid fa-suitcase"></i> Предметом</button>` : ""}
                  </div>
                ` : ""}
              </div>
            `).join("")}
          </div>
        ` : `<div class="vm-tome-empty">К этой точке пока не привязаны фолианты. Нажмите «+ Новый» или добавьте через «Редактировать».</div>`}
      </div>
    ` : "";

    const dossierShopsForCard = isSettlementPlace ? [] : dossierShops;
    const hasDossier = dossierNpcs.length || dossierShopsForCard.length || dossierContracts.length || dossierMysteries.length;
    const dossierHtml = hasDossier ? `
      <div class="vm-section">
        <div class="vm-section-title">Досье места (${dossierNpcs.length + dossierShopsForCard.length + dossierContracts.length + dossierMysteries.length})</div>
        <div class="vm-link-row">
          ${dossierNpcs.slice(0, 8).map(n => `<button type="button" class="vm-btn" data-dos-actor="${escHtml(n.uuid)}" title="НИП · ${escHtml(n.role || "персонаж")}"><i class="fa-solid fa-user"></i> ${escHtml(n.name)}${n.status === "dead" ? " ☠" : ""}</button>`).join("")}
          ${dossierShopsForCard.slice(0, 5).map(s => `<button type="button" class="vm-btn" data-dos-actor="${escHtml(s.uuid)}" title="Лавка / склад"><i class="fa-solid fa-store"></i> ${escHtml(s.name)}</button>`).join("")}
          ${dossierContracts.slice(0, 5).map(c => `<button type="button" class="vm-btn gold" data-dos-contract="${escHtml(c.id)}" title="${escHtml(c.reward)}"><i class="fa-solid fa-scroll"></i> ${escHtml(c.title)}</button>`).join("")}
          ${dossierMysteries.slice(0, 4).map(m => `<button type="button" class="vm-btn gold" data-dos-mystery="${escHtml(m.id)}"><i class="fa-solid fa-magnifying-glass"></i> ${escHtml(m.goal)}</button>`).join("")}
        </div>
      </div>
    ` : "";

    let settlementHtml = "";
    if (linkedActor?.type === "settlement") {
      const s = linkedActor.system;
      const siegeCnt = s.siege?.units?.length ?? 0;
      settlementHtml = `
        <div class="vm-section">
          <div class="vm-section-title">Поселение в системе «Ведьмак»</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Семьи</small><b>${s.families ?? 0}</b></div>
            <div class="vm-settlement-cell"><small>Одобрение</small><b>${s.approval ?? 0} / 10</b></div>
            <div class="vm-settlement-cell"><small>Казна (Богатство)</small><b>${s.wealth ?? 0}</b></div>
            <div class="vm-settlement-cell"><small>Контроль / Ополчение</small><b>${s.control ?? 0} / ${s.militia ?? 0}</b></div>
          </div>
          ${siegeCnt ? `<div class="vm-warn-pill"><i class="fa-solid fa-fire"></i> В осаде (отрядов под стенами: ${siegeCnt})</div>` : ""}
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-act-open-actor><i class="fa-solid fa-chess-rook"></i> Лист поселения</button>
            ${game.vedmak?.council?.open ? `<button type="button" class="vm-btn" data-act-council><i class="fa-solid fa-crown"></i> Совет правителя</button>` : ""}
            ${isGM() && game.vedmak?.settlement?.askWeek ? `<button type="button" class="vm-btn" data-act-week><i class="fa-solid fa-calendar-check"></i> Неделя прошла</button>` : ""}
          </div>
        </div>
      `;
    } else if (linkedActor) {
      settlementHtml = `
        <div class="vm-section">
          <div class="vm-section-title">Связанный актёр</div>
          <button type="button" class="vm-btn" data-act-open-actor><i class="fa-solid fa-user"></i> ${escHtml(linkedActor.name)}</button>
        </div>
      `;
    }

    const canEdit = isGM() || place.personal || (place.partyPin && (!place.authorId || place.authorId === game.user?.id));

    const wantedRealm = !place.personal
      ? (place.realm || findRealmAtPoint(Number(place.lng), Number(place.lat), mapId))
      : null;
    const regionalWantedHtml = wantedRealm ? collectRegionalWantedHtml(wantedRealm) : "";

    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb">${renderStampVisual(place.stamp, place.customImg)}</div>
        <div class="vm-ins-title">
          <h3>${escHtml(place.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${escHtml(tierLabel)}</span>
            <span class="vm-badge">${escHtml(realmName)}</span>
            ${place.gmOnly ? `<span class="vm-badge gm"><i class="fa-solid fa-eye-slash"></i> Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${place.desc ? `<div class="vm-ins-parch"><div class="vm-ins-parch-cap">Описание</div><p class="vm-ins-parch-txt">${escHtml(place.desc)}</p></div>` : ""}
        ${regionalWantedHtml}
        ${isGM() && place.gmNotes ? `<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${escHtml(place.gmNotes)}</div></div>` : ""}
        ${settlementHtml}
        ${marketHtml}
        ${festivalHtml}
        ${tomesHtml}
        ${dossierHtml}
        ${(linkedScene || linkedJournal) ? `
          <div class="vm-section">
            <div class="vm-section-title">Сцены и хроники</div>
            <div class="vm-link-row">
              ${linkedScene ? `<button type="button" class="vm-btn" data-act-view-scene><i class="fa-solid fa-map"></i> Открыть «${escHtml(linkedScene.name)}»${linkedLevel ? ` · ${escHtml(linkedLevel.name)}` : ""}</button>` : ""}
              ${linkedScene && isGM() ? `<button type="button" class="vm-btn gold" data-act-activate-scene><i class="fa-solid fa-people-arrows"></i> Перенести отряд${linkedLevel ? ` (${escHtml(linkedLevel.name)})` : ""}</button>` : ""}
              ${linkedJournal ? `<button type="button" class="vm-btn" data-act-open-journal><i class="fa-solid fa-book-open"></i> ${escHtml(linkedJournal.name)}</button>` : ""}
            </div>
          </div>
        ` : ""}
        ${nearby.length ? `
          <div class="vm-section">
            <div class="vm-section-title">Ближайшие пункты</div>
            <div class="vm-nearby-list">
              ${nearby.map(({ p, km }) => `
                <div class="vm-nearby-item">
                  <span>${escHtml(p.ru)} <small style="color:var(--vm-dim)">(${km} км)</small></span>
                  <button type="button" class="vm-btn" data-route-to="${escHtml(p.id)}" title="Проложить маршрут"><i class="fa-solid fa-route"></i> Путь</button>
                </div>
              `).join("")}
            </div>
          </div>
        ` : ""}
        <div class="vm-section">
          <div class="vm-section-title">Координаты и действия</div>
          <div style="font-size:11px;color:var(--vm-dim)">${formatLngLat(place.lng, place.lat, 3)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-act-ping title="Поставить пинг на это место (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${!place.personal && !place.naval && game.vedmak?.shop?.openForPlace ? `<button type="button" class="vm-btn gold" data-act-shop title="Открыть или создать умную лавку этого поселения в системе «Ведьмак»"><i class="fa-solid fa-store"></i> Лавка</button>` : ""}
            ${!place.personal && !place.naval && !NAVAL_STAMPS.has(place.stamp) && (game.vedmak?.inn?.openForPlace || game.vedmak?.inn?.open || game.vedmak?.tavern?.open) ? `<button type="button" class="vm-btn gold" data-act-inn title="Открыть корчму и генератор заведений («Покидая Дорогу») для этого поселения"><i class="fa-solid fa-beer-mug-empty"></i> Корчма</button>` : ""}
            ${!place.personal && !place.naval && !NAVAL_STAMPS.has(place.stamp) && game.vedmak?.contracts?.open ? `<button type="button" class="vm-btn gold" data-act-contracts title="Открыть Доску заказов поселения и королевства"><i class="fa-solid fa-scroll"></i> Заказы</button>` : ""}
            ${isGM() && !place.personal && !place.naval && game.vedmak?.npcForge?.open ? `<button type="button" class="vm-btn gold" data-act-forge-npc title="Создать живого НИП в Кузнице с привязкой к этому городу"><i class="fa-solid fa-user-plus"></i> Выковать НИП</button>` : ""}
            ${canOpenBankForPlace(place) ? `<button type="button" class="vm-btn gold" data-act-bank title="Открыть отделение «Континентального банка»"><i class="fa-solid fa-landmark"></i> Континентальный банк</button>` : ""}
            ${game.vedmak?.continent?.openMapForageDialog ? `<button type="button" class="vm-btn gold" data-act-forage title="Поиск алхимических трав и минералов по биому окрестностей"><i class="fa-solid fa-leaf"></i> Искать травы</button>` : ""}
            ${canOpenMapHunt() ? `<button type="button" class="vm-btn gold" data-act-hunt title="Охота и рыбалка («Путь охотника») в окрестностях"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>` : ""}
            ${canEdit ? `<button type="button" class="vm-btn gold" data-act-edit><i class="fa-solid fa-pen"></i> Редактировать</button>` : ""}
            ${isGM() ? `<button type="button" class="vm-btn gold" data-act-snapshot title="Сделать состаренный снимок карты региона в свиток или раздатку"><i class="fa-solid fa-camera-retro"></i> Снимок карты</button>` : ""}
            ${isGM() && !place.personal && !place.naval && !NAVAL_STAMPS.has(place.stamp) ? `<button type="button" class="vm-btn" data-act-connect-road title="Автоматически проложить плавную дорогу до ближайшего сухопутного тракта"><i class="fa-solid fa-road"></i> Дорога к тракту</button>` : ""}
            ${isGM() && !place.personal ? `<button type="button" class="vm-btn" data-act-toggle-gm><i class="fa-solid ${place.gmOnly ? "fa-eye" : "fa-eye-slash"}"></i> ${place.gmOnly ? "Показать игрокам" : "Скрыть от игроков"}</button>` : ""}
            ${isGM() && place.canonical && place.hasOverride ? `<button type="button" class="vm-btn" data-act-reset><i class="fa-solid fa-rotate-left"></i> Канон</button>` : ""}
            ${canEdit ? `<button type="button" class="vm-btn danger" data-act-delete><i class="fa-solid fa-trash"></i> Удалить</button>` : ""}
          </div>
        </div>
      </div>
    `;
    inspectorEl.classList.add("show");

    if (marketPromise) {
      marketPromise.then(live => {
        if (!live || !inspectorEl.isConnected || ins.current?.type !== "place" || ins.current?.id !== place.id) return;
        const chipsEl = inspectorEl.querySelector("[data-mkt-chips]");
        if (chipsEl && Array.isArray(live.chips)) chipsEl.innerHTML = renderMarketChipsHtml(live.chips);
        const sumEl = inspectorEl.querySelector("[data-mkt-summary]");
        if (sumEl && Number.isFinite(Number(live.buyMult))) {
          const bp = Math.round(Number(live.buyMult) * 100);
          const sp = Math.round((Number(live.sellMult) || 0.5) * 100);
          sumEl.innerHTML = `Цены <b>${bp}%</b> · Выкуп <b>${sp}%</b>`;
        }
      }).catch(() => { /* fallback already rendered */ });
    }

    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;
    inspectorEl.querySelector("[data-act-calendar]")?.addEventListener("click", () => {
      game.vedmak?.calendar?.open?.();
      ctx.closeCurtain?.();
    });
    for (const btn of inspectorEl.querySelectorAll("[data-mkt-prof]")) {
      btn.addEventListener("click", async () => {
        const prof = btn.dataset.mktProf;
        const existingProf = dossierShops.find(s => s.profile === prof);
        if (existingProf) {
          const doc = await fromUuid(existingProf.uuid);
          if (doc) {
            doc.sheet?.render({ force: true });
            ctx.closeCurtain?.();
            return;
          }
        }
        const opened = await game.vedmak?.shop?.openForPlace?.({
          name: place.ru,
          tier: place.tier || 3,
          realmId: place.realm || "",
          profile: prof
        });
        if (opened) ctx.closeCurtain?.();
      });
    }
    inspectorEl.querySelector("[data-tome-create]")?.addEventListener("click", async () => {
      const fn = game.vedmak?.tomes?.openCreate ?? game.vedmak?.tomes?.create;
      if (typeof fn !== "function") return;
      const created = await fn({ name: `Записи: ${place.ru}`, subtitle: place.ru });
      if (created?.uuid) {
        const updated = await appendTomeUuidToPlace(place, created.uuid, mapId);
        const fresh = getAllVisiblePlaces(mapId).find(p => p.id === place.id) ?? updated ?? place;
        showPlace(fresh);
      }
    });
    for (const btn of inspectorEl.querySelectorAll("[data-tome-open]")) {
      btn.addEventListener("click", async () => {
        const doc = await fromUuid(btn.dataset.tomeOpen);
        if (!doc) return;
        if (!isGM() && !doc.testUserPermission?.(game.user, "OBSERVER")) return;
        doc.sheet?.render({ force: true });
      });
    }
    for (const btn of inspectorEl.querySelectorAll("[data-tome-show]")) {
      btn.addEventListener("click", async () => {
        const doc = await fromUuid(btn.dataset.tomeShow);
        if (doc) await game.vedmak?.tomes?.show?.(doc);
      });
    }
    for (const btn of inspectorEl.querySelectorAll("[data-tome-item]")) {
      btn.addEventListener("click", async () => {
        const doc = await fromUuid(btn.dataset.tomeItem);
        if (doc) await game.vedmak?.tomes?.giveAsItem?.(doc);
      });
    }
    inspectorEl.querySelector("[data-act-snapshot]")?.addEventListener("click", () => {
      ctx.captureSnapshot?.({ title: place.ru, subtitle: realmName, place });
    });
    inspectorEl.querySelector("[data-act-wanted-region]")?.addEventListener("click", ev => {
      const reg = ev.currentTarget.dataset.actWantedRegion;
      game.vedmak?.contracts?.open?.({ tab: "wanted", region: reg });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-open-actor]")?.addEventListener("click", () => linkedActor?.sheet?.render({ force: true }));
    inspectorEl.querySelector("[data-act-council]")?.addEventListener("click", () => game.vedmak?.council?.open?.());
    inspectorEl.querySelector("[data-act-week]")?.addEventListener("click", async () => {
      if (!linkedActor) return;
      await game.vedmak?.settlement?.askWeek?.(linkedActor);
      showPlace(place);
    });
    inspectorEl.querySelector("[data-act-ping]")?.addEventListener("click", e => {
      emitMapPing({ lng: Number(place.lng), lat: Number(place.lat), mapId, pull: isGM() && e.shiftKey });
    });
    inspectorEl.querySelector("[data-act-shop]")?.addEventListener("click", async () => {
      const opened = await game.vedmak?.shop?.openForPlace?.({
        name: place.ru,
        tier: place.tier || "town",
        realmId: place.realm || ""
      });
      if (opened) ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-inn]")?.addEventListener("click", async () => {
      const tierNum = Number(place.tier) || 3;
      const size = tierNum <= 1 ? "large" : (tierNum >= 4 ? "small" : "medium");
      const bigCity = tierNum <= 2;
      const payload = { placeId: place.id, placeName: place.ru, size, bigCity, realmId: place.realm || "" };
      if (game.vedmak?.inn?.openForPlace) {
        await game.vedmak.inn.openForPlace(payload);
        ctx.closeCurtain?.();
      } else if (game.vedmak?.inn?.open) {
        await game.vedmak.inn.open(payload);
        ctx.closeCurtain?.();
      } else if (game.vedmak?.tavern?.open) {
        const app = await game.vedmak.tavern.open(payload);
        const tavern = app ?? foundry.applications?.instances?.get?.("vedmak-tavern");
        if (tavern && !tavern.locked) {
          tavern.game = "inn";
          if (tavern.innOpts) {
            tavern.innOpts.sizeKey = size;
            tavern.innOpts.bigCity = bigCity;
          }
          tavern.render?.();
        }
        ctx.closeCurtain?.();
      }
    });
    inspectorEl.querySelector("[data-act-contracts]")?.addEventListener("click", () => {
      const opened = game.vedmak?.contracts?.open?.({
        realmId: place.realm || "",
        placeName: place.ru
      });
      if (opened) ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-forge-npc]")?.addEventListener("click", () => {
      game.vedmak?.npcForge?.open?.({ location: place.ru || "" });
      ctx.closeCurtain?.();
    });
    for (const btn of inspectorEl.querySelectorAll("[data-dos-actor]")) {
      btn.addEventListener("click", async () => {
        const doc = await fromUuid(btn.dataset.dosActor);
        doc?.sheet?.render({ force: true });
      });
    }
    for (const btn of inspectorEl.querySelectorAll("[data-dos-contract]")) {
      btn.addEventListener("click", () => {
        game.vedmak?.contracts?.open?.({ contractId: btn.dataset.dosContract });
        ctx.closeCurtain?.();
      });
    }
    for (const btn of inspectorEl.querySelectorAll("[data-dos-mystery]")) {
      btn.addEventListener("click", () => {
        game.vedmak?.investigation?.open?.({ mysteryId: btn.dataset.dosMystery });
        ctx.closeCurtain?.();
      });
    }
    inspectorEl.querySelector("[data-act-bank]")?.addEventListener("click", () => {
      game.vedmak?.bank?.open?.({ placeName: place.ru, realmId: place.realm || "" });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-forage]")?.addEventListener("click", () => {
      game.vedmak?.continent?.openMapForageDialog?.({
        lng: Number(place.lng),
        lat: Number(place.lat),
        realmId: place.realm || "",
        realmName
      });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-hunt]")?.addEventListener("click", () => {
      const realmId = place.realm || "";
      const biomeKey = game.vedmak?.continent?.detectContinentBiome?.(Number(place.lng), Number(place.lat), realmId) || "";
      game.vedmak?.continent?.openMapHuntDialog?.({
        lng: Number(place.lng),
        lat: Number(place.lat),
        biomeKey,
        biome: biomeKey,
        realmId,
        realmName,
        placeName: place.ru || ""
      });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-view-scene]")?.addEventListener("click", async () => {
      await linkedScene?.view(linkedLevel ? { level: linkedLevel.id } : {});
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-activate-scene]")?.addEventListener("click", async () => {
      if (linkedScene && game.vedmak?.continent?.travelPartyToScene) {
        await game.vedmak.continent.travelPartyToScene(linkedScene, { levelId: linkedLevel?.id ?? null });
      } else if (linkedScene) {
        await linkedScene.activate();
        if (linkedLevel) await linkedScene.view({ level: linkedLevel.id });
      }
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-act-open-journal]")?.addEventListener("click", () => linkedJournal?.sheet?.render({ force: true }));
    for (const btn of inspectorEl.querySelectorAll("[data-route-to]")) {
      btn.addEventListener("click", () => ctx.ruler?.routeBetween(place.id, btn.dataset.routeTo));
    }
    inspectorEl.querySelector("[data-act-edit]")?.addEventListener("click", () => {
      openPlaceModal({ place, lng: place.lng, lat: place.lat, personal: place.personal, partyPin: place.partyPin });
    });
    inspectorEl.querySelector("[data-act-connect-road]")?.addEventListener("click", async () => {
      const res = await connectPlaceToNearestRoad(place, mapId, 350);
      if (!res) return;
      if (res.alreadyConnected) {
        ui.notifications?.info?.(`Поселение «${place.ru}» уже стоит прямо на тракте.`);
        return;
      }
      if (res.error) {
        ui.notifications?.warn?.(`В радиусе 350 км от «${place.ru}» не найдено сухопутных трактов.`);
        return;
      }
      ui.notifications?.info?.(`Проложена «${res.road.ru}» (${res.distKm} км до тракта «${res.roadName}»).`);
    });
    inspectorEl.querySelector("[data-act-toggle-gm]")?.addEventListener("click", async () => {
      await savePlaceForm(place, { ...place, gmOnly: !place.gmOnly }, mapId);
      const fresh = getAllVisiblePlaces(mapId).find(p => p.id === place.id);
      showPlace(fresh);
    });
    inspectorEl.querySelector("[data-act-reset]")?.addEventListener("click", async () => {
      await resetPlaceOverride(place.id, mapId);
      const fresh = getAllVisiblePlaces(mapId).find(p => p.id === place.id);
      showPlace(fresh);
    });
    inspectorEl.querySelector("[data-act-delete]")?.addEventListener("click", async () => {
      if (place.partyPin) await deletePartyPin(place.id, mapId);
      else if (place.personal) await deletePersonalPin(place.id, mapId, place.ownerId);
      else await deletePlace(place.id, place.custom, mapId);
      closeInspector();
      ui.notifications?.info?.(`Метка «${place.ru}» удалена с карты (без следов на растре).`);
    });
  }

  function openPlaceModal({ place = null, lng = 0, lat = 0, personal = false, partyPin = false } = {}) {
    const mapId = ctx.mapId();
    const isPartyPin = partyPin || !!place?.partyPin;
    const isPersonal = !isPartyPin && (personal || !!place?.personal);
    const isSimplePin = isPersonal || isPartyPin;
    const detected = !place?.realm && !isSimplePin ? findRealmAtPoint(lng, lat) : null;
    const allCat = getStampsCatalog();
    // Для меток партии и личных меток — только гравёрные медальоны (никаких замков, городов и построек!)
    const cat = isSimplePin
      ? allCat.filter(s => s.group === "medallion" || String(s.id || "").startsWith("med_"))
      : allCat;
    const rawStamp = place?.stamp || (isSimplePin ? "med_camp" : "town_fortified");
    const initStamp = cat.some(s => s.id === rawStamp) ? rawStamp : (cat[0]?.id || (isSimplePin ? "med_camp" : "town_fortified"));
    const realms = getCanonicalRealms().map(f => f.properties).sort((a, b) => a.ru.localeCompare(b.ru, "ru"));
    const actors = [...(game.actors ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const scenes = [...(game.scenes ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const journals = [...(game.journal ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const gm = isGM();
    const visibleJournals = journals.filter(j => gm || j.testUserPermission?.(game.user, "OBSERVER"));
    const visibleTomes = visibleJournals.filter(j => isTomeDoc(j));
    const visibleOtherJournals = visibleJournals.filter(j => !isTomeDoc(j));
    let boundTomeUuids = normalizeTomeUuids(place?.tomeUuids).filter(uuid => {
      if (gm) return true;
      const doc = fromUuidSync(uuid);
      return Boolean(doc && doc.testUserPermission?.(game.user, "OBSERVER"));
    });

    const tomePickerOptsHtml = (() => {
      const parts = [];
      if (visibleTomes.length) {
        parts.push(`<optgroup label="Ведьмачьи фолианты, свитки и таблички">${visibleTomes.map(j => `<option value="${escHtml(j.uuid)}">${escHtml(j.name)}</option>`).join("")}</optgroup>`);
      }
      if (visibleOtherJournals.length) {
        parts.push(`<optgroup label="Прочие журналы">${visibleOtherJournals.map(j => `<option value="${escHtml(j.uuid)}">${escHtml(j.name)}</option>`).join("")}</optgroup>`);
      }
      return parts.join("");
    })();

    const body = `
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название</label>
          <input type="text" name="ru" value="${escHtml(place?.ru || "")}" placeholder="${isPartyPin ? "Например: Наш лагерь / зацепка" : (isPersonal ? "Например: Тайник у брода" : "Например: Башня Ворона")}">
        </div>
        ${!isSimplePin ? `
          <div class="vm-field">
            <label>Ранг поселения</label>
            <select name="tier">
              ${Object.entries(TIER_LABELS).map(([k, v]) => `<option value="${k}" ${Number(place?.tier || 3) === Number(k) ? "selected" : ""}>${escHtml(v)}</option>`).join("")}
            </select>
          </div>
        ` : `
          <div class="vm-field">
            <label>Видимость</label>
            <input type="text" value="${isPartyPin ? "Всем игрокам и ведущему (метка партии)" : "Только вам (личная метка)"}" disabled>
          </div>
        `}
      </div>

      <div class="vm-field">
        <label>${isSimplePin ? "Значок метки (гравёрный медальон)" : "3/4-миниатюра постройки или медальон"}</label>
        <div class="vm-stamp-preview-bar">
          <div class="vm-stamp-preview-ico" data-stamp-prev-ico>${renderStampVisual(initStamp, "", { deferPending: true })}</div>
          <div class="vm-stamp-preview-meta">
            <small>Выбранный значок</small>
            <b data-stamp-prev-lbl>${escHtml(cat.find(s => s.id === initStamp)?.label || initStamp)}</b>
          </div>
          ${!isSimplePin ? `<input type="text" class="vm-stamp-filter" data-stamp-filter placeholder="Фильтр иконок…" autocomplete="off">` : ""}
        </div>
        <div class="vm-stamp-grid" data-stamp-grid>
          ${cat.map(s => `
            <button type="button" class="vm-stamp-opt ${s.id === initStamp ? "selected" : ""}" data-stamp-id="${escHtml(s.id)}" data-stamp-label="${escHtml(s.label)}" title="${escHtml(s.label)}">
              <span class="vm-stamp-thumb">${renderStampVisual(s.id, "", { deferPending: true })}</span>
              <span class="vm-stamp-name">${escHtml(s.label)}</span>
            </button>
          `).join("")}
        </div>
        <input type="hidden" name="stamp" value="${escHtml(initStamp)}">
      </div>

      ${!isSimplePin ? `
        <div class="vm-row3">
          <div class="vm-field">
            <label>Королевство / край</label>
            <select name="realm">
              <option value="">— Дикие земли —</option>
              ${realms.map(r => `<option value="${escHtml(r.id)}" ${(place?.realm ?? detected?.id ?? "") === r.id ? "selected" : ""}>${escHtml(r.ru)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Масштаб штампа</label>
            <input type="number" name="scale" step="0.1" min="0.4" max="2.5" value="${Number(place?.scale || 1)}">
          </div>
          <div class="vm-field">
            <label>Своя картинка (URL)</label>
            <input type="text" name="customImg" value="${escHtml(place?.customImg || "")}" placeholder="необязательно">
          </div>
        </div>
        <div class="vm-row3">
          <div class="vm-field">
            <label>Поселение / Актёр</label>
            <select name="actorUuid">
              <option value="">— нет —</option>
              ${actors.map(a => `<option value="${escHtml(a.uuid)}" ${place?.actorUuid === a.uuid ? "selected" : ""}>[${escHtml(a.type)}] ${escHtml(a.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Сцена</label>
            <select name="sceneUuid">
              <option value="">— нет —</option>
              ${scenes.map(s => `<option value="${escHtml(s.uuid)}" ${place?.sceneUuid === s.uuid ? "selected" : ""}>${escHtml(s.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Этаж прибытия (v14)</label>
            <select name="sceneLevelId">
              <option value="">— стартовый этаж —</option>
              ${(() => {
                const sc = place?.sceneUuid ? fromUuidSync(place.sceneUuid) : null;
                const lvls = sc?.levels?.sorted ? [...sc.levels.sorted] : [];
                return lvls.map(l => `<option value="${escHtml(l.id)}" ${place?.sceneLevelId === l.id ? "selected" : ""}>${escHtml(l.name)}</option>`).join("");
              })()}
            </select>
          </div>
          <div class="vm-field">
            <label>Журнал</label>
            <select name="journalUuid">
              <option value="">— нет —</option>
              ${journals.map(j => `<option value="${escHtml(j.uuid)}" ${place?.journalUuid === j.uuid ? "selected" : ""}>${escHtml(j.name)}</option>`).join("")}
            </select>
          </div>
        </div>
      ` : ""}

      <div class="vm-field">
        <label>Описание ${isPersonal ? "(только для вас)" : "(видно всей партии)"}</label>
        <textarea name="desc" rows="2">${escHtml(place?.desc || "")}</textarea>
      </div>

      ${!isSimplePin ? `
        <div class="vm-field">
          <label>Заметки о рынке и торговле (видно игрокам)</label>
          <textarea name="marketNotes" rows="2" placeholder="Специализация ярмарки, ремесленные гильдии, пошлины…">${escHtml(place?.marketNotes || "")}</textarea>
        </div>
      ` : ""}

      <div class="vm-field">
        <label>Привязанные фолианты, свитки и таблички</label>
        <div class="vm-tome-chips" data-tome-chips></div>
        ${visibleJournals.length ? `
          <div class="vm-tome-pick-row">
            <select data-tome-pick>
              <option value="">— Выбрать фолиант или журнал —</option>
              ${tomePickerOptsHtml}
            </select>
            <button type="button" class="vm-btn" data-tome-add><i class="fa-solid fa-plus"></i> Привязать</button>
          </div>
        ` : `<div class="vm-tome-empty">Нет доступных фолиантов или журналов для привязки.</div>`}
      </div>

      ${!isSimplePin ? `
        <div class="vm-field">
          <label>Тайные заметки ведущего</label>
          <textarea name="gmNotes" rows="2">${escHtml(place?.gmNotes || "")}</textarea>
        </div>
        <label class="vm-check"><input type="checkbox" name="gmOnly" ${place?.gmOnly ? "checked" : ""}> Скрыть метку от игроков (только ведущему)</label>
      ` : ""}
    `;

    openModal(place ? `Редактировать: ${place.ru}` : (isPartyPin ? "Новая метка партии" : (isPersonal ? "Новая личная метка" : "Новое поселение / метка")), body, (root, done) => {
      hydratePendingStampSprites(root);
      const hidden = root.querySelector('input[name="stamp"]');
      const prevIco = root.querySelector("[data-stamp-prev-ico]");
      const prevLbl = root.querySelector("[data-stamp-prev-lbl]");
      const fltInp = root.querySelector("[data-stamp-filter]");
      const stampBtns = [...root.querySelectorAll("[data-stamp-id]")];
      for (const btn of stampBtns) {
        btn.onclick = () => {
          stampBtns.forEach(x => x.classList.remove("selected"));
          btn.classList.add("selected");
          hidden.value = btn.dataset.stampId;
          if (prevIco) prevIco.innerHTML = renderStampVisual(btn.dataset.stampId);
          if (prevLbl) prevLbl.textContent = btn.dataset.stampLabel || btn.dataset.stampId;
        };
      }
      if (fltInp) {
        fltInp.oninput = () => {
          const q = fltInp.value.trim().toLowerCase();
          for (const btn of stampBtns) {
            const txt = (btn.dataset.stampLabel || btn.dataset.stampId || "").toLowerCase();
            btn.style.display = !q || txt.includes(q) ? "" : "none";
          }
        };
      }
      const scSel = root.querySelector('select[name="sceneUuid"]');
      const lvlSel = root.querySelector('select[name="sceneLevelId"]');
      if (scSel && lvlSel) {
        scSel.addEventListener("change", () => {
          const sc = scSel.value ? fromUuidSync(scSel.value) : null;
          const lvls = sc?.levels?.sorted ? [...sc.levels.sorted] : [];
          lvlSel.innerHTML = `<option value="">— стартовый этаж —</option>`
            + lvls.map(l => `<option value="${escHtml(l.id)}">${escHtml(l.name)}</option>`).join("");
        });
      }
      const tomeChipsEl = root.querySelector("[data-tome-chips]");
      const tomePickSel = root.querySelector("[data-tome-pick]");
      const renderTomeChips = () => {
        if (!tomeChipsEl) return;
        if (!boundTomeUuids.length) {
          tomeChipsEl.innerHTML = `<span class="vm-tome-none">Пока ничего не привязано</span>`;
          return;
        }
        tomeChipsEl.innerHTML = boundTomeUuids.map(uuid => {
          const doc = fromUuidSync(uuid);
          const fm = tomeFormatMeta(doc);
          const label = doc?.name || uuid;
          return `
            <span class="vm-tome-chip">
              <i class="fa-solid ${escHtml(fm.icon)}"></i>
              <span>${escHtml(label)}</span>
              <button type="button" data-tome-rm="${escHtml(uuid)}" title="Отвязать">&times;</button>
            </span>
          `;
        }).join("");
        for (const rmBtn of tomeChipsEl.querySelectorAll("[data-tome-rm]")) {
          rmBtn.onclick = () => {
            boundTomeUuids = boundTomeUuids.filter(u => u !== rmBtn.dataset.tomeRm);
            renderTomeChips();
          };
        }
      };
      renderTomeChips();
      root.querySelector("[data-tome-add]")?.addEventListener("click", () => {
        const picked = String(tomePickSel?.value || "").trim();
        if (!picked) return;
        if (!boundTomeUuids.includes(picked)) {
          boundTomeUuids = normalizeTomeUuids([...boundTomeUuids, picked]);
          renderTomeChips();
        }
        if (tomePickSel) tomePickSel.value = "";
      });

      root.querySelector("[data-m-save]").onclick = async () => {
        const val = n => root.querySelector(`[name="${n}"]`)?.value ?? "";
        const data = {
          ru: val("ru").trim() || (isPartyPin ? "Метка партии" : (isPersonal ? "Моя метка" : "Новое поселение")),
          tier: isSimplePin ? 4 : Number(val("tier") || 3),
          stamp: hidden.value,
          realm: isSimplePin ? "" : val("realm"),
          scale: isSimplePin ? 1 : Number(val("scale") || 1),
          customImg: isSimplePin ? "" : val("customImg").trim(),
          actorUuid: isSimplePin ? "" : val("actorUuid"),
          sceneUuid: isSimplePin ? "" : val("sceneUuid"),
          sceneLevelId: isSimplePin ? "" : val("sceneLevelId"),
          journalUuid: isSimplePin ? "" : val("journalUuid"),
          tomeUuids: boundTomeUuids,
          marketNotes: isSimplePin ? "" : val("marketNotes").trim(),
          desc: val("desc").trim(),
          gmNotes: isSimplePin ? "" : val("gmNotes").trim(),
          gmOnly: isSimplePin ? (isPartyPin ? !!place?.gmOnly : false) : !!root.querySelector('[name="gmOnly"]')?.checked,
          lng: Number(place?.lng ?? lng),
          lat: Number(place?.lat ?? lat),
          personal: isPersonal,
          partyPin: isPartyPin
        };
        const saved = await savePlaceForm(place, data, mapId);
        done();
        if (saved) showPlace(getAllVisiblePlaces(mapId).find(p => p.id === saved.id) ?? saved);
      };
    });
  }

  Object.assign(ins, { showPlace, openPlaceModal });
}
