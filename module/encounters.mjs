/**
 * encounters.mjs — Генератор дорожных событий и встреч для «Ведьмака: НРИ» по биомам Континента,
 * политическому блоку, сезону, погоде и времени суток из календаря системы vedmak.
 */

import { DEFAULT_MAP_ID, isGM, escHtml, vedmakDate, vedmakWeather } from "./store.mjs";
import { probeTerrain } from "./places.mjs";
import { findRealmAtPoint } from "./realms.mjs";
import { queryWarStateAt } from "./war-zones.mjs";
import { isPointFoggedForUser } from "./fog.mjs";

const TABLES = {
  frontline: [
    { title: "Фуражиры и горящий хутор", kind: "Война", threat: "Средняя", desc: "Над просёлком стелется едкий дым. Полурота конных фуражиров грузит на телеги мешки с зерном, а крестьяне с вилами оттеснены к колодцу. Среди обоза прячется раненый лазутчик." },
    { title: "Застава у переправы", kind: "Патруль", threat: "Высокая", desc: "На мосту натянута цепь и сложены рогатки. Командир караула требует подорожные грамоты и обыскивает вьюки; при виде нелюдей или ведьмачьих медальонов солдаты хватаются за арбалеты." },
    { title: "Поле вчерашней стычки", kind: "Чудовища", threat: "Высокая", desc: "В придорожной балке ещё не остыли кони и брошенные латы. Сквозь туман слышится хриплое чавканье: стая гулей и альгуль делят добычу, а на дереве болтается сумка офицера с запечатанным пакетом." },
    { title: "Разбитый обоз беженцев", kind: "Зацепка", threat: "Низкая", desc: "У сломанного колеса сидит купец с двумя детьми и тремя наёмниками. Повозку бросили остальные, а из ближнего ельника уже доносится хруст веток — за обозом идут мародёры." }
  ],
  north_wild: [
    { title: "Стая утопцев у гати", kind: "Чудовища", threat: "Средняя", desc: "Настил через топь прогнил, а в чёрной воде мелькают бледные спины. В камышах застряла перевёрнутая лодка с бочонком спирта и серебряным перстнем." },
    { title: "Сборщики «дорожной десятины»", kind: "Разбойники", threat: "Средняя", desc: "Поперёк тракта повалена сосна. Из-за пней выходят семеро дезертиров в потрёпанных гамбезонах с арбалетами; их атаман готов пропустить отряд за монету, добрую сталь или ценную весть." },
    { title: "Охотники за колдуньями на привале", kind: "Патруль", threat: "Высокая", desc: "У старой часовни горят два костра. Четверо реданских охотников допрашивают травницу из соседней деревни; у телеги привязана клетка с алхимическими склянками." },
    { title: "Тотем лешего в чаще", kind: "Чудовища", threat: "Опасная", desc: "Вдоль опушки на ветвях развешаны оленьи черепа, а птицы внезапно умолкли. Из густого мха выходят корни и стая чёрных волков — лес не терпит чужаков без дара." },
    { title: "Бродячий корчмарь-коробейник", kind: "Встреча", threat: "Низкая", desc: "Тележка с зельями, солониной, свежими слухами с тракта и затёртой картой старого клада в болотах — торговец просит проводить его до ближайшего постоялого двора." }
  ],
  mountains: [
    { title: "Краснолюдский рудный караван", kind: "Встреча", threat: "Низкая", desc: "Десяток мулов и бородатая охрана с арбалетами застряли перед камнепадом. Староста каравана щедро заплатит кронами или хорошей махакамской сталью за помощь с расчисткой завала." },
    { title: "Тролль у каменного моста", kind: "Чудовища", threat: "Средняя", desc: "Под аркой перевала сидит скальный тролль с обломком повозки на голове и важно требует «блестяшку за проход». С ним можно договориться, обхитрить или сразиться." },
    { title: "Тень виверны над ущельем", kind: "Чудовища", threat: "Опасная", desc: "Над скальным карнизом кружит крылатая тень — виверна высматривает коней отряда. В расселине неподалёку виднеется гнездо с обломками купеческих сундуков." },
    { title: "Горные контрабандисты", kind: "Зацепка", threat: "Средняя", desc: "По козьей тропе выше перевала тихо идут люди с мешками фисштеха и нильфгаардскими монетами. Они ещё не заметили отряд, но их дозорный уже натягивает тетиву." }
  ],
  sea_skellige: [
    { title: "Драккар клана в тумане", kind: "Встреча", threat: "Средняя", desc: "Из белой пелены вырезается драконья голова на носу длинного судна. Скеллигцы окликают корабль отряда: ищут торговцев, добровольцев на охоту или лёгкую добычу." },
    { title: "Пение сирен у рифов", kind: "Чудовища", threat: "Высокая", desc: "Над гребнями волн разносится чарующий перелив голосов, а за бортом кружат крылатые тени. На чёрных скалах белеют обломки когга с нетронутым сундуком." },
    { title: "Имперская дозорная галера", kind: "Патруль", threat: "Высокая", desc: "Чёрные паруса с золотым солнцем отрезают путь к проливу. Нильфгаардский капитан требует лечь в дрейф для досмотра трюма и пассажиров." },
    { title: "Дрейфующая шлюпка с выжившим", kind: "Зацепка", threat: "Низкая", desc: "Полузатопленная лодка несёт измождённого штурмана, сжимающего тубус с морской картой скрытой бухты и печатью купеческой гильдии." }
  ],
  south_empire: [
    { title: "Странствующий рыцарь на перекрёстке", kind: "Встреча", threat: "Низкая", desc: "Воин в начищенных латах и алом плаще преграждает дорогу: он дал обет защитить честь прекрасной дамы и вызывает достойнейшего из путников на благородный поединок." },
    { title: "Имперский разъезд с предписанием", kind: "Патруль", threat: "Средняя", desc: "Шестеро чёрных всадников проверяют путевые бумаги и ищут беглого мага или дезертира, подозрительно похожего на одного из спутников отряда." },
    { title: "Винный обоз и сколопендроморф", kind: "Чудовища", threat: "Высокая", desc: "Земля под виноградником у дороги вздыбилась, опрокинув телегу с бочками эст-эста. Виноделы в панике зовут на помощь, обещая золото и лучшую лозу княжества." },
    { title: "Сборщик имперской подати", kind: "Зацепка", threat: "Низкая", desc: "Чиновник с охраной застрял в сломанной карете и ищет надёжных людей, готовых за солидную плату вернуть похищенную ночью шкатулку с векселями." }
  ],
  desert_east: [
    { title: "Пыльная буря и старые руины", kind: "Стихия", threat: "Средняя", desc: "Горизонт темнеет стеной жёлтого песка. Единственное укрытие — полузасыпанный храм с выцветшими фресками драконов и свежими следами чьего-то костра внутри." },
    { title: "Караван пряностей у колодца", kind: "Встреча", threat: "Низкая", desc: "Зерриканские купцы с охраной из воительниц делят прохладу оазиса. За редкие северные травы, серебро или вести с Севера они готовы обменять диковинные алхимические эликсиры." },
    { title: "Песчаная засада мантикоры", kind: "Чудовища", threat: "Опасная", desc: "С верхушки красного утёса срывается тяжёлый рев — чудовище с ядовитым хвостом охраняет перевал и уже пикирует на вьючных животных." },
    { title: "Высохшее русло и мираж", kind: "Зацепка", threat: "Средняя", desc: "Посреди солончака блестят обломки золочёного паланкина. Вокруг — ни единого следа, но под песком что-то тихо шевелится, реагируя на шаги." }
  ],
  fog_unknown: [
    { title: "Пелена неизведанного", kind: "Зацепка", threat: "Средняя", desc: "Впереди лежат неразведанные земли. Местные проводники говорят о них шёпотом — без разведки трудно понять, какие опасности и чьи владения скрываются за горизонтом." },
    { title: "Остывший привал разведчиков", kind: "Встреча", threat: "Низкая", desc: "У края пути видны следы старого кострища и обрывок истёртой карты. Кто бы ни проходил здесь раньше, он ушёл поспешно и не оставил указателей." },
    { title: "Тревожные следы впереди", kind: "Чудовища", threat: "Средняя", desc: "Вдали мелькают неясные силуэты, а ветер приносит незнакомые запахи. Путникам стоит держать оружие наготове, пока местность не будет разведана." }
  ]
};

const WEATHER_TWISTS = {
  fog:      "Густой туман режет видимость до 10 шагов — засада может открыться в последний миг.",
  rain:     "Проливной дождь превратил тракт в вязкую грязь (штраф к бегу и верховой езде, отсыревшие тетивы).",
  storm:    "Гроза заглушает шаги и пугает коней; в воздухе пахнет озоном и проснувшейся магией.",
  snow:     "Свежий снег выдаёт все следы на версту вокруг, но холод требует костра и тёплого привала.",
  blizzard: "Метель сбивает с дороги — без удачной проверки Выживания легко сбиться в чащу или овраг.",
  wind:     "Штормовой ветер срывает плащи и мешает стрельбе из луков и арбалетов."
};

const CONTINENT_TO_ENCOUNTER_TABLE = {
  coast: "sea_skellige",
  mountains: "mountains",
  desert: "desert_east",
  jungle: "desert_east",
  steppe: "desert_east",
  toussaint: "south_empire",
  forest: "north_wild",
  brokilon: "north_wild",
  swamp: "north_wild",
  taiga: "north_wild"
};

const NILFGAARD_REALM_IDS = new Set([
  "nilfgaard", "toussaint", "vicovaro", "nazair", "metinna", "ebbing",
  "gemmera", "etolia", "geso", "maecht", "mag_turga", "salm", "attre"
]);

const EAST_REALM_IDS = new Set(["korath", "zerrikania", "haakland", "ofir"]);

function isEncounterPointFoggedForUser(lng, lat, mapId = DEFAULT_MAP_ID) {
  if (isGM()) return false;
  const x = Number(lng), y = Number(lat);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  return isPointFoggedForUser(x, y, mapId);
}

export function detectEncounterBiome(lng, lat, { crossesFront = false, paceKey = "ride", realmId = "", realmName = "", biomeKey = "", mapId = DEFAULT_MAP_ID } = {}) {
  // Защита от прощупывания держав и рельефа игроками под туманом войны
  if (isEncounterPointFoggedForUser(lng, lat, mapId)) {
    return { key: "fog_unknown", label: "Неизведанные земли", warState: null, fogged: true };
  }
  const warState = queryWarStateAt({ lng, lat, realmId, mapId });
  if (crossesFront) return { key: "frontline", label: warState?.zones?.[0]?.name || "Линия фронта", warState };
  if (warState?.active && (warState.zones?.length > 0 || warState.nearWarHazard)) {
    const zName = warState.zones?.[0]?.name || warState.nearWarHazard?.name || "Линия фронта";
    if (paceKey !== "ship" || warState.status === "blockade") {
      return { key: warState.encounterTable || "frontline", label: zName, warState };
    }
  }
  if (paceKey === "ship") return { key: "sea_skellige", label: "Морской путь / Скеллиге", warState };
  const realm = findRealmAtPoint(lng, lat) || (realmId ? { id: realmId, ru: realmName || "" } : null);
  if (biomeKey && TABLES[biomeKey]) return { key: biomeKey, label: realm?.ru || biomeKey, warState };
  const probe = probeTerrain(lng, lat);
  if (probe.land < 0.35 || realm?.id === "skellige" || realm?.id === "hannu") {
    return { key: "sea_skellige", label: realm?.ru || "Море и острова Скеллиге", warState };
  }
  if (realm?.bloc === "east" || realm?.bloc === "ofir" || EAST_REALM_IDS.has(realm?.id) || probe.arid > 0.45) {
    return { key: "desert_east", label: realm?.ru || "Корат, Зеррикания и Офир", warState };
  }
  if (probe.mtn > 0.45 || realm?.id === "mahakam") return { key: "mountains", label: realm?.ru || "Горный перевал", warState };
  if (realm?.bloc === "nilfgaard" || NILFGAARD_REALM_IDS.has(realm?.id)) {
    return { key: "south_empire", label: realm?.ru || "Империя Нильфгаард и Туссент", warState };
  }
  const contBiome = biomeKey || game.vedmak?.continent?.detectContinentBiome?.(lng, lat, realm?.id ?? "") || "";
  const mappedKey = CONTINENT_TO_ENCOUNTER_TABLE[contBiome];
  if (mappedKey && TABLES[mappedKey]) {
    const fallbackLabel = {
      sea_skellige: "Море и острова Скеллиге",
      desert_east: "Корат, Зеррикания и Офир",
      mountains: "Горный перевал",
      south_empire: "Империя Нильфгаард и Туссент",
      north_wild: "Северные тракты и чащи"
    }[mappedKey] || "Северные тракты и чащи";
    return { key: mappedKey, label: realm?.ru || fallbackLabel, warState };
  }
  return { key: "north_wild", label: realm?.ru || "Северные тракты и чащи", warState };
}

const ENCOUNTER_TO_CONTINENT_BIOME = {
  frontline: "forest",
  north_wild: "forest",
  mountains: "mountains",
  sea_skellige: "coast",
  south_empire: "toussaint",
  desert_east: "desert"
};

/** Преобразовать биом дорожной встречи в ключ биома Континента системы vedmak. */
export function resolveEncounterContinentBiome(enc) {
  if (!enc) return "forest";
  if (!isGM() && (enc.fogged || isEncounterPointFoggedForUser(enc.lng, enc.lat, enc.mapId || DEFAULT_MAP_ID))) {
    return "forest";
  }
  if (enc.continentBiome) return enc.continentBiome;
  if (Number.isFinite(Number(enc.lng)) && Number.isFinite(Number(enc.lat))) {
    const realm = findRealmAtPoint(enc.lng, enc.lat);
    const detected = game.vedmak?.continent?.detectContinentBiome?.(enc.lng, enc.lat, realm?.id ?? "");
    if (detected) return detected;
  }
  return ENCOUNTER_TO_CONTINENT_BIOME[enc.biomeKey] || enc.biomeKey || "forest";
}

/** Доступен ли Конструктор столкновений системы vedmak. */
export function hasVedmakEncounterBuilder() {
  return Boolean(game.vedmak?.encounters?.open || game.vedmak?.encounter?.open);
}

/** Открыть Конструктор столкновений системы vedmak с передачей биома встречи. */
export function openVedmakEncounterBuilder(biome = "", enc = null) {
  const openFn = game.vedmak?.encounters?.open ?? game.vedmak?.encounter?.open;
  if (typeof openFn !== "function") return false;
  openFn({ biome: biome || resolveEncounterContinentBiome(enc), encounter: enc });
  return true;
}

const BIOME_GENERATOR_TABLES = {
  frontline:    ["Солдаты", "Разбойники", "Трупоеды", "Редания", "Темерия", "Нильфгаард", "Полностью случайный лут"],
  north_wild:   ["Трупоеды", "Реликты", "Звери", "Разбойники", "Скоя'таэли", "Проклятые", "Генератор Ведьмачьих Заказов"],
  mountains:    ["Огры", "Дракониды", "Гибриды", "Духи Стихий", "Звери", "Полностью случайный лут"],
  sea_skellige: ["Скеллиге", "Гибриды", "Духи", "Трупоеды", "Полностью случайный лут"],
  south_empire: ["Вампиры", "Нильфгаард", "Инсектоиды", "Проклятые", "Генератор Ведьмачьих Заказов"],
  desert_east:  ["Дракониды", "Духи Стихий", "Инсектоиды", "Гибриды", "Полностью случайный лут"]
};

const CONTINENT_BIOME_GENERATOR_TABLES = {
  brokilon:  ["Реликты", "Скоя'таэли", "Звери", "Инсектоиды"],
  swamp:     ["Трупоеды", "Духи", "Инсектоиды", "Проклятые"],
  mountains: ["Огры", "Дракониды", "Гибриды", "Духи Стихий"],
  coast:     ["Скеллиге", "Гибриды", "Духи", "Трупоеды"],
  desert:    ["Дракониды", "Духи Стихий", "Инсектоиды"],
  toussaint: ["Вампиры", "Инсектоиды", "Реликты", "Проклятые"],
  jungle:    ["Дракониды", "Инсектоиды", "Гибриды"],
  steppe:    ["Звери", "Гибриды", "Разбойники", "Дракониды"],
  taiga:     ["Звери", "Огры", "Реликты", "Проклятые"],
  forest:    ["Трупоеды", "Реликты", "Звери", "Разбойники", "Генератор Ведьмачьих Заказов"]
};

const KIND_GENERATOR_TABLES = {
  "Зацепка":    ["Генератор Ведьмачьих Заказов", "Необычный заказ", "Полностью случайный лут"],
  "Встреча":    ["Полностью случайный лут", "Случайный предмет", "Генератор Ведьмачьих Заказов"],
  "Разбойники": ["Разбойники", "Гуманоиды", "Полностью случайный лут"],
  "Патруль":    ["Солдаты", "Редания", "Темерия", "Нильфгаард"],
  "Война":      ["Солдаты", "Нильфгаард", "Редания", "Темерия", "Трупоеды"]
};

/** Доступен ли компендиум таблиц-генераторов системы vedmak (`vedmak.generators`). */
export function hasVedmakGeneratorsPack() {
  return Boolean(game.packs?.get?.("vedmak.generators"));
}

/** Раскрыть инлайн-формулы бросков (`[[2d6]]`, `[[/r 1d6+1]]`) в тексте результата таблицы. */
export async function resolveInlineRollText(raw) {
  const str = String(raw ?? "");
  if (!str.includes("[[")) return str;
  const re = /\[\[(?:\/(?:r|roll|gmroll|gmr|blindroll|br|selfroll|sr)\s+)?([^\]]+?)\]\](?:\{([^}]+)\})?/gi;
  const matches = [...str.matchAll(re)];
  if (!matches.length) return str;
  const RollCls = globalThis.Roll;
  let out = "";
  let lastIdx = 0;
  for (const m of matches) {
    out += str.slice(lastIdx, m.index);
    const formula = String(m[1] ?? "").trim();
    const label = m[2] ? String(m[2]).trim() : "";
    let replacement = m[0];
    if (formula && typeof RollCls === "function") {
      try {
        const roll = new RollCls(formula);
        await roll.evaluate();
        if (Number.isFinite(roll.total)) {
          const val = Number.isInteger(roll.total)
            ? String(roll.total)
            : String(Math.round(roll.total * 10) / 10);
          replacement = label ? `${val} (${label})` : val;
        }
      } catch {
        // Невалидная формула — оставляем как есть
      }
    }
    out += replacement;
    lastIdx = m.index + m[0].length;
  }
  out += str.slice(lastIdx);
  return out;
}

/** Подобрать и бросить подходящую таблицу событий/находок из `vedmak.generators` по биому дорожной встречи. */
export async function rollVedmakGeneratorForEncounter(enc) {
  const pack = game.packs?.get?.("vedmak.generators");
  if (!pack) return null;
  const index = pack.index?.size ? pack.index : await pack.getIndex();
  const entries = [...(index ?? [])];
  if (!entries.length) return null;

  const norm = s => String(s ?? "").trim().toLowerCase().replaceAll("ё", "е");
  const byName = new Map();
  for (const e of entries) {
    const k = norm(e.name);
    if (k && !byName.has(k)) byName.set(k, e);
  }

  const contBiome = resolveEncounterContinentBiome(enc);
  const candidates = [];
  const pushUnique = arr => {
    for (const nm of (arr ?? [])) {
      const hit = byName.get(norm(nm));
      if (hit && !candidates.some(c => c._id === hit._id)) candidates.push(hit);
    }
  };

  if (enc?.kind === "Зацепка" || enc?.kind === "Встреча") {
    pushUnique(KIND_GENERATOR_TABLES[enc.kind]);
  }
  pushUnique(CONTINENT_BIOME_GENERATOR_TABLES[contBiome]);
  pushUnique(BIOME_GENERATOR_TABLES[enc?.biomeKey]);
  pushUnique(KIND_GENERATOR_TABLES[enc?.kind]);
  if (!candidates.length) {
    pushUnique(["Полностью случайный монстр", "Генератор Ведьмачьих Заказов", "Полностью случайный лут"]);
  }

  const picked = candidates.length
    ? candidates[Math.floor(Math.random() * candidates.length)]
    : entries[Math.floor(Math.random() * entries.length)];
  const table = await pack.getDocument(picked._id);
  if (!table || typeof table.draw !== "function") return null;

  const drawOpts = { displayChat: true };
  if (isGM()) {
    drawOpts.messageMode = "gm";
  }
  const draw = await table.draw(drawOpts);
  const rawText = (draw?.results ?? [])
    .map(r => String(r.description || r.text || r.name || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" · ");
  const text = await resolveInlineRollText(rawText);
  return { table, draw, text };
}

export function rollRoadEncounter(lng, lat, opts = {}) {
  const mapId = opts.mapId || DEFAULT_MAP_ID;
  const biome = detectEncounterBiome(lng, lat, { ...opts, mapId });
  const fogged = !!biome.fogged;
  const realm = fogged
    ? null
    : (findRealmAtPoint(lng, lat, mapId) || (opts.realmId ? { id: opts.realmId, ru: opts.realmName || "" } : null));
  const continentBiome = fogged
    ? "forest"
    : (game.vedmak?.continent?.detectContinentBiome?.(lng, lat, realm?.id ?? "")
      || ENCOUNTER_TO_CONTINENT_BIOME[biome.key]
      || "forest");
  const pool = TABLES[biome.key] || TABLES.north_wild;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  const d = vedmakDate();
  const w = vedmakWeather();
  const nightTwist = d.part === "night"
    ? "Глубокая ночь: нечисть смелее, а без факелов и «Кошки» легко угодить в западню."
    : (d.part === "dusk" ? "Сумерки сгущаются — самое время для засад и ночных тварей." : "");
  const weatherTwist = WEATHER_TWISTS[w.key] || "";
  const ws = fogged ? null : biome.warState;
  const warZoneNames = Array.isArray(ws?.zones) ? ws.zones.map(z => z.name).filter(Boolean) : [];
  const warZoneNote = ws?.active
    ? (warZoneNames.length
      ? `Зона боевых действий: ${warZoneNames.join(", ")}.`
      : (ws.nearWarHazard?.name
        ? `Зона боевых действий: ${ws.nearWarHazard.name}.`
        : (ws.label ? `Зона боевых действий: ${ws.label}.` : "")))
    : "";
  return {
    ...pick,
    biomeKey: biome.key,
    continentBiome,
    regionLabel: biome.label,
    dateLabel: `${d.dateLabel} · ${d.timeLabel}`,
    weatherLabel: w.label,
    warZoneNote,
    warState: ws || null,
    twist: [warZoneNote, weatherTwist, nightTwist].filter(Boolean).join(" "),
    lng: Number(Number(lng).toFixed(4)),
    lat: Number(Number(lat).toFixed(4)),
    mapId,
    fogged
  };
}

export async function postEncounterToChat(enc, whisperGM = true) {
  if (!enc || !globalThis.ChatMessage) return;
  const mapId = enc.mapId || DEFAULT_MAP_ID;
  const fogged = !isGM() && (!!enc.fogged || isEncounterPointFoggedForUser(enc.lng, enc.lat, mapId));
  const biome = fogged ? "" : resolveEncounterContinentBiome(enc);
  const regionLabel = fogged ? "Неизведанные земли" : (enc.regionLabel || "");
  // Без inline <svg> внутри ChatMessage — только Font Awesome (<i class="fa-solid ...">)
  const gmActionHtml = `
    <div class="vd-gm-only vm-chat-card-acts">
      <button type="button" data-vedmak="mapBiomeAmbush" data-biome="${escHtml(biome)}" data-realm="${escHtml(regionLabel)}" class="vm-chat-card-btn is-danger">
        <i class="fa-solid fa-khanda"></i> Сцена засады
      </button>
      <button type="button" data-vedmak="mapEncounterBuilder" data-biome="${escHtml(biome)}" class="vm-chat-card-btn">
        <i class="fa-solid fa-skull-crossbones"></i> Собрать столкновение
      </button>
    </div>
  `;
  const content = `
    <div class="vm-chat-card">
      <div class="vm-chat-card-head">
        <strong><i class="fa-solid fa-compass"></i>${escHtml(enc.title)}</strong>
        <span class="vm-chat-card-meta">${escHtml(enc.kind)} · ${escHtml(enc.threat)}</span>
      </div>
      <div class="vm-chat-card-body">
        <div class="vm-chat-card-sub">${escHtml(regionLabel)} · ${escHtml(enc.dateLabel)} (${escHtml(enc.weatherLabel)})</div>
        <p style="margin:0">${escHtml(enc.desc)}</p>
        ${enc.twist ? `<p class="vm-chat-card-twist">${escHtml(enc.twist)}</p>` : ""}
        ${gmActionHtml}
      </div>
    </div>
  `;
  const data = {
    content,
    speaker: { alias: "Дороги Континента" },
    flags: {
      "vedmak-map": {
        lng: enc.lng,
        lat: enc.lat,
        label: enc.title,
        biome,
        mapId
      }
    }
  };
  if (whisperGM) {
    data.whisper = ChatMessage.getWhisperRecipients?.("GM")?.map(u => u.id) ?? [game.user.id];
  }
  await ChatMessage.create(data);
}
