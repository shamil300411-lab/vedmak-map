/**
 * micro-life.mjs — Живые микродетали ландшафта на ближних зумах (z >= 8.5):
 *  1. Мягкие кустарниковые межи / виноградные гряды и каменные кладки у сельских поселений
 *     (только вокруг реальных городов и деревень — никогда у руин/крепостей, без резких «царапин»).
 *  2. Деревянные и каменные причалы, мостки и пришвартованные лодки у точной береговой кромки портов и озёр
 *     (Новиград, Вызима, Боклер, Цинтра, Каэр Трольде, Нильфгаард, Гавань Ханну, Офир и др.).
 *
 * 100% детерминировано от мировых координат (0 тайловых швов, 0 МБ веса архива, < 1.2 мс на тайл z=9).
 */

const TAU = Math.PI * 2;
const DEG2RAD = Math.PI / 180;
const PAD = 32;

function hash01(seed, k, salt = 0) {
  let h = (seed ^ Math.imul(k + 1, 374761393) ^ Math.imul(salt + 29, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hashStr(str) {
  const s = String(str || "m");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function lngLatToWorldPx(lng, lat, worldPx) {
  const wx = ((lng + 180) / 360) * worldPx;
  const rad = Math.max(-85.0511, Math.min(85.0511, lat)) * DEG2RAD;
  const wy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) * 0.5) * worldPx;
  return [wx, wy];
}

function singleLakeNormDist(x, y, lk) {
  const dx = x - lk.cx, dy = y - lk.cy;
  const lx = dx * lk.ca + dy * lk.sa;
  const ly = -dx * lk.sa + dy * lk.ca;
  const u = lx / lk.rx, v = ly / lk.ry;
  const r = Math.hypot(u, v);
  if (r < 1e-6) return 0;
  const th = Math.atan2(v, u);
  const mod = 1.0 + 0.16 * Math.sin(3 * th + 0.7) + 0.10 * Math.cos(5 * th - 0.4);
  return r / mod;
}

function isInLake(lng, lat, lakes) {
  if (!lakes || !lakes.length) return false;
  for (let i = 0; i < lakes.length; i++) {
    const lk = lakes[i];
    if (lng < lk.minX || lng > lk.maxX || lat < lk.minY || lat > lk.maxY) continue;
    if (singleLakeNormDist(lng, lat, lk) < 1.0) return true;
  }
  return false;
}

function isInBrokilon(lng, lat) {
  return lng > -5.35 && lng < -2.85 && lat > 5.05 && lat < 6.80;
}

function isInSkellige(lng, lat) {
  return lng > -9.9 && lng < -6.1 && lat > 1.25 && lat < 4.55;
}

function isAridRegion(lng, lat) {
  if (lng > 6.8 && lat < 4.5) return true;
  if (lat < -13.0) return true;
  return false;
}

function isAlpineZone(lng, lat) {
  return (lng > 4.2 && lat > 13.6) || (lng < -6.5 && lat > 15.2);
}

// Штампы, вокруг которых НЕ должно быть сельских оград/живых изгородей (руины, форты, лагеря, школы ведьмаков)
function isRuralSettlement(place) {
  const st = String(place.stamp || "");
  if (!st) return (Number(place.tier) || 4) <= 2;
  if (/ruin|fort|tower|witcher|camp|monolith|shrine|temple|citadel|castle_mtn|mine|cave|elven/i.test(st)) {
    return false;
  }
  return true;
}

// Штампы, у которых уже нарисован собственный пирс/причал с кораблём — процедурный дубль не нужен
const BUILT_IN_PIER_IDS = new Set(["hannu_port", "kaer_trolde"]);

const HARBOR_STYLE_BY_ID = {
  novigrad: "port",
  oxenfurt: "river",
  vizima: "lake",
  beauclair: "lake",
  cintra: "port",
  cidaris: "port",
  blaviken: "port",
  nilfgaard_city: "south",
  ofir_capital: "south",
  lan_exeter: "port",
  pont_vanis: "port",
  bremervoord: "port",
  ebbing_port: "south",
  gemmera: "south"
};

const shoreAnchorCache = new Map();

/** Сброс кэша береговых привязок причалов (вызывается при sync / syncStatic воркера). */
export function clearMicroLifeCache() {
  shoreAnchorCache.clear();
}

/**
 * Ищет ближайший точный переход суша -> вода в мировых координатах чуть в стороне от центра штампа города
 * (чтобы причалы не прятались под башнями и были одинаковыми на соседних тайлах).
 * Результат мемоизируется по городу, чтобы 800 шагов лучей выполнялись 1 раз вместо каждого тайла z=9!
 */
function findShoreAnchors(place, probeLand, lakes, maxCount) {
  if (!probeLand) return [];
  const cacheKey = `${place.id || ""}|${place.lng}|${place.lat}|${Number(place.tier) || 3}|${maxCount}`;
  const cached = shoreAnchorCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const cx = place.lng, cy = place.lat;
  const tier = Number(place.tier) || 3;
  // Минимальный отступ от центра, чтобы причал начинался у реальной кромки, а не под центром замка
  const minDist = tier === 1 ? 0.055 : 0.036;
  const maxR = 0.28;
  const step = 0.011;
  const anchors = [];
  const nRays = 32;

  for (let rIdx = 0; rIdx < nRays; rIdx++) {
    const ang = (rIdx / nRays) * TAU;
    const dx = Math.cos(ang), dy = Math.sin(ang);
    let wasLand = false;
    for (let d = 0.018; d <= maxR; d += step) {
      const x = cx + dx * d;
      const y = cy + dy * d;
      const lVal = probeLand(x, y);
      const inLk = isInLake(x, y, lakes);
      const isDry = lVal > 0.55 && !inLk;
      const isWet = lVal < 0.45 || inLk;
      if (isDry) {
        wasLand = true;
      } else if (wasLand && isWet) {
        let lo = d - step, hi = d;
        for (let it = 0; it < 4; it++) {
          const mid = (lo + hi) * 0.5;
          const mx = cx + dx * mid, my = cy + dy * mid;
          if (probeLand(mx, my) > 0.50 && !isInLake(mx, my, lakes)) lo = mid;
          else hi = mid;
        }
        const shoreD = (lo + hi) * 0.5;
        if (shoreD < minDist) break;
        const sx = cx + dx * shoreD, sy = cy + dy * shoreD;
        const wx2 = cx + dx * (shoreD + 0.036), wy2 = cy + dy * (shoreD + 0.036);
        const wetAhead = probeLand(wx2, wy2) < 0.42 || isInLake(wx2, wy2, lakes);
        if (wetAhead) {
          anchors.push({ lng: sx, lat: sy, ang, dist: shoreD, isLake: inLk });
        }
        break;
      }
    }
  }

  if (!anchors.length) {
    shoreAnchorCache.set(cacheKey, []);
    return [];
  }
  anchors.sort((a, b) => a.dist - b.dist);

  const picked = [];
  for (let i = 0; i < anchors.length && picked.length < maxCount; i++) {
    const a = anchors[i];
    let tooClose = false;
    for (let j = 0; j < picked.length; j++) {
      if (Math.hypot(a.lng - picked[j].lng, a.lat - picked[j].lat) < 0.068) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) picked.push(a);
  }
  shoreAnchorCache.set(cacheKey, picked);
  return picked;
}

function drawWoodenPierAndBoats(ctx, sx, sy, angRad, seed, style, scale, isWaterPx) {
  const dirX = Math.cos(angRad);
  const dirY = -Math.sin(angRad);
  const perpX = -dirY;
  const perpY = dirX;

  // Точно притягиваем основание причала по реальным пикселям готового тайла к кромке суши (0 «отплывших» причалов!)
  const inTile = (x, y) => x >= 6 && x <= 505 && y >= 6 && y <= 505;
  if (inTile(sx, sy)) {
    let found = false;
    if (isWaterPx(sx, sy)) {
      // Идём назад к суше, пока не найдём сухой береговой пиксель
      for (let step = 1; step <= 26; step++) {
        const tx = sx - dirX * step, ty = sy - dirY * step;
        if (!inTile(tx, ty)) break;
        if (!isWaterPx(tx, ty)) {
          sx = tx; sy = ty; found = true;
          break;
        }
      }
    } else {
      // Идём вперёд к воде, пока не найдём урез воды
      for (let step = 1; step <= 22; step++) {
        const tx = sx + dirX * step, ty = sy + dirY * step;
        if (!inTile(tx, ty)) break;
        if (isWaterPx(tx, ty)) {
          sx = tx - dirX; sy = ty - dirY; found = true;
          break;
        }
      }
    }
    if (!found) return;
  }

  const len = (style === "port" || style === "south" ? 13.5 : 10.5) * scale * (0.88 + hash01(seed, 1, 7) * 0.28);
  const hw = (style === "port" || style === "south" ? 1.85 : 1.45) * scale;

  const tipX = sx + dirX * len;
  const tipY = sy + dirY * len;
  const midX = sx + dirX * (len * 0.55);
  const midY = sy + dirY * (len * 0.55);
  if (inTile(tipX, tipY) && !isWaterPx(tipX, tipY)) return;
  if (inTile(midX, midY) && !isWaterPx(midX, midY)) return;

  const baseX = sx - dirX * (2.8 * scale);
  const baseY = sy - dirY * (2.8 * scale);
  if (inTile(baseX, baseY) && isWaterPx(baseX, baseY)) return;

  ctx.save();
  // 1. Тень причала на воде к ЮВ
  ctx.beginPath();
  ctx.moveTo(baseX + 1.3 * scale, baseY + 1.5 * scale);
  ctx.lineTo(tipX + 1.3 * scale, tipY + 1.5 * scale);
  ctx.strokeStyle = "rgba(7, 15, 24, 0.44)";
  ctx.lineWidth = hw * 2.35;
  ctx.lineCap = "butt";
  ctx.stroke();

  // 2. Настил причала
  const isStoneQuay = style === "south";
  ctx.beginPath();
  ctx.moveTo(baseX, baseY);
  ctx.lineTo(tipX, tipY);
  ctx.strokeStyle = isStoneQuay ? "rgba(154, 140, 112, 0.92)" : "rgba(122, 95, 65, 0.92)";
  ctx.lineWidth = hw * 2.0;
  ctx.stroke();

  // СЗ-подсветка кромки
  ctx.beginPath();
  ctx.moveTo(baseX - perpX * hw * 0.48, baseY - perpY * hw * 0.48);
  ctx.lineTo(tipX - perpX * hw * 0.48, tipY - perpY * hw * 0.48);
  ctx.strokeStyle = isStoneQuay ? "rgba(212, 198, 168, 0.62)" : "rgba(178, 146, 102, 0.60)";
  ctx.lineWidth = Math.max(0.75, hw * 0.52);
  ctx.stroke();

  // Т-образная площадка на конце портового причала
  if (style === "port" || style === "south") {
    const tHw = hw * 2.2;
    ctx.beginPath();
    ctx.moveTo(tipX - perpX * tHw, tipY - perpY * tHw);
    ctx.lineTo(tipX + perpX * tHw, tipY + perpY * tHw);
    ctx.strokeStyle = isStoneQuay ? "rgba(148, 134, 106, 0.92)" : "rgba(116, 90, 62, 0.92)";
    ctx.lineWidth = hw * 1.45;
    ctx.stroke();
  }

  // Поперечные доски и сваи
  const steps = Math.max(4, Math.round(len / (2.4 * scale)));
  ctx.strokeStyle = "rgba(38, 26, 17, 0.56)";
  ctx.lineWidth = Math.max(0.55, 0.65 * scale);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = baseX + (tipX - baseX) * t;
    const py = baseY + (tipY - baseY) * t;
    ctx.beginPath();
    ctx.moveTo(px - perpX * hw * 0.98, py - perpY * hw * 0.98);
    ctx.lineTo(px + perpX * hw * 0.98, py + perpY * hw * 0.98);
    ctx.stroke();

    if (i === steps || (i % 2 === 0)) {
      ctx.fillStyle = "rgba(42, 28, 17, 0.88)";
      const postR = Math.max(0.7, 0.85 * scale);
      ctx.beginPath();
      ctx.arc(px - perpX * hw * 1.08, py - perpY * hw * 1.08, postR, 0, TAU);
      ctx.arc(px + perpX * hw * 1.08, py + perpY * hw * 1.08, postR, 0, TAU);
      ctx.fill();
    }
  }

  // 3. Пришвартованные лодки (1–3 шт.) в воде рядом с причалом
  const boatCount = style === "port" || style === "south" ? 2 + (seed & 1) : 1 + (seed & 1);
  for (let bi = 0; bi < boatCount; bi++) {
    const side = (bi % 2 === 0 ? 1 : -1) * (hash01(seed, bi, 13) > 0.25 ? 1 : -1);
    const along = 0.42 + 0.58 * hash01(seed, bi, 17);
    const offSide = (hw * 2.5 + 3.2 * scale + bi * 2.8 * scale) * side;
    const bx = sx + dirX * (len * along) + perpX * offSide;
    const by = sy + dirY * (len * along) + perpY * offSide;
    if (bx < 4 || bx > 507 || by < 4 || by > 507 || !isWaterPx(bx, by)) continue;

    const bAng = Math.atan2(dirY, dirX) + (hash01(seed, bi, 23) - 0.5) * 0.80;
    const bLen = (4.0 + hash01(seed, bi, 31) * 2.0) * scale;
    const bWid = bLen * 0.36;

    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(bAng);

    ctx.beginPath();
    ctx.ellipse(0.35 * scale, 0.45 * scale, bLen * 0.70, bWid * 1.38, 0, 0, TAU);
    ctx.fillStyle = "rgba(7, 16, 26, 0.32)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-bLen * 0.56, 0);
    ctx.quadraticCurveTo(0, -bWid, bLen * 0.64, 0);
    ctx.quadraticCurveTo(0, bWid, -bLen * 0.56, 0);
    ctx.closePath();
    ctx.fillStyle = style === "skellige" ? "rgba(96, 68, 46, 0.94)"
      : style === "south" ? "rgba(166, 134, 94, 0.94)"
      : "rgba(124, 92, 58, 0.94)";
    ctx.fill();
    ctx.strokeStyle = "rgba(38, 25, 16, 0.76)";
    ctx.lineWidth = Math.max(0.5, 0.58 * scale);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-bLen * 0.14, -bWid * 0.58);
    ctx.lineTo(-bLen * 0.14, bWid * 0.58);
    ctx.moveTo(bLen * 0.18, -bWid * 0.48);
    ctx.lineTo(bLen * 0.18, bWid * 0.48);
    ctx.strokeStyle = "rgba(194, 166, 124, 0.72)";
    ctx.lineWidth = Math.max(0.45, 0.55 * scale);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(bLen * 0.60, 0, bWid * 0.55, -0.8, 0.8);
    ctx.strokeStyle = "rgba(218, 234, 240, 0.38)";
    ctx.lineWidth = Math.max(0.4, 0.5 * scale);
    ctx.stroke();

    ctx.restore();
  }
  ctx.restore();
}

/**
 * Рисует органичный кустарниковый куст / каменную кладку-межи БЕЗ резких прямых «царапин»:
 * цепочка мягких пушистых кустиков (север/Туссент) или разорванная замшелая каменная кладка (Скеллиге/Юг).
 */
function drawOrganicHedgeCluster(ctx, pts, style, seed, scale) {
  if (pts.length < 3) return;
  const isStone = style === "stone_skellige" || style === "stone_south";

  ctx.save();
  if (isStone) {
    // Прерывистая мягкая сухая кладка из мелких валунов (без сплошной тонкой чёрной линии!)
    const shadowCol = "rgba(20, 20, 16, 0.24)";
    const baseCol = style === "stone_skellige" ? "rgba(104, 108, 112, 0.52)" : "rgba(144, 132, 108, 0.50)";
    const litCol = style === "stone_skellige" ? "rgba(166, 170, 174, 0.54)" : "rgba(198, 186, 158, 0.52)";
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], ay = pts[i][1], bx = pts[i + 1][0], by = pts[i + 1][1];
      const segL = Math.hypot(bx - ax, by - ay);
      const cnt = Math.max(2, Math.floor(segL / (2.5 * scale)));
      for (let k = 0; k < cnt; k++) {
        // Небольшие естественные разрывы в кладке
        if (hash01(seed, i * 31 + k, 39) < 0.14) continue;
        const f = (k + 0.25 + hash01(seed, i * 19 + k, 41) * 0.5) / cnt;
        const x = ax + (bx - ax) * f + (hash01(seed, i * 19 + k, 42) - 0.5) * 0.9 * scale;
        const y = ay + (by - ay) * f + (hash01(seed, i * 19 + k, 44) - 0.5) * 0.9 * scale;
        const rx = (1.05 + hash01(seed, i * 19 + k, 43) * 0.75) * scale;
        const ry = rx * 0.72;
        ctx.fillStyle = shadowCol;
        ctx.beginPath();
        ctx.ellipse(x + 0.65 * scale, y + 0.75 * scale, rx * 1.15, ry * 1.15, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = baseCol;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
        ctx.fill();
        ctx.fillStyle = litCol;
        ctx.beginPath();
        ctx.arc(x - 0.30 * scale, y - 0.30 * scale, ry * 0.65, 0, TAU);
        ctx.fill();
      }
    }
  } else {
    // Живые кустарниковые изгороди — пушистые неравномерные куртины кустов с мягкой СЗ-подсветкой (0 ровных линий!)
    const shadowCol = "rgba(14, 22, 11, 0.24)";
    const bushDark = style === "hedge_toussaint" ? "rgba(38, 58, 25, 0.56)" : "rgba(32, 48, 24, 0.54)";
    const bushMid  = style === "hedge_toussaint" ? "rgba(58, 82, 34, 0.52)" : "rgba(48, 68, 34, 0.48)";
    const bushLit  = style === "hedge_toussaint" ? "rgba(112, 134, 62, 0.46)" : "rgba(92, 114, 58, 0.44)";

    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], ay = pts[i][1], bx = pts[i + 1][0], by = pts[i + 1][1];
      const segL = Math.hypot(bx - ax, by - ay);
      const cnt = Math.max(2, Math.floor(segL / (3.2 * scale)));
      for (let k = 0; k < cnt; k++) {
        if (hash01(seed, i * 29 + k, 49) < 0.12) continue;
        const f = (k + 0.15 + hash01(seed, i * 23 + k, 51) * 0.7) / cnt;
        const jx = (hash01(seed, i * 23 + k, 53) - 0.5) * 2.2 * scale;
        const jy = (hash01(seed, i * 23 + k, 59) - 0.5) * 2.2 * scale;
        const x = ax + (bx - ax) * f + jx;
        const y = ay + (by - ay) * f + jy;
        const r = (1.65 + hash01(seed, i * 23 + k, 61) * 1.35) * scale;

        ctx.fillStyle = shadowCol;
        ctx.beginPath();
        ctx.arc(x + 0.9 * scale, y + 1.0 * scale, r * 1.08, 0, TAU);
        ctx.fill();

        ctx.fillStyle = bushDark;
        ctx.beginPath();
        ctx.arc(x + 0.25 * scale, y + 0.25 * scale, r, 0, TAU);
        ctx.fill();

        ctx.fillStyle = bushMid;
        ctx.beginPath();
        ctx.arc(x - 0.15 * scale, y - 0.15 * scale, r * 0.82, 0, TAU);
        ctx.fill();

        ctx.fillStyle = bushLit;
        ctx.beginPath();
        ctx.arc(x - 0.45 * scale, y - 0.45 * scale, r * 0.52, 0, TAU);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

/**
 * Рисует микродетали на готовом тайле z >= 8.5 (до финальной текстуры paint-detail).
 * opts: { places, lakes, z, worldPx, wxBase, wyBase, tileBounds, probeLand, probeMtn, inSwamp }
 */
export function drawMicroLife(ctx, opts) {
  const { places, lakes, z, worldPx, wxBase, wyBase, tileBounds, probeLand, probeMtn, inSwamp } = opts;
  if (z < 8.5 || !places || !places.length || !tileBounds) return;

  const [west, south, east, north] = tileBounds;
  const margin = 0.36;
  const nearby = [];
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    if (p.lng < west - margin || p.lng > east + margin || p.lat < south - margin || p.lat > north + margin) continue;
    nearby.push(p);
  }
  if (!nearby.length) return;

  const scale = z >= 9.5 ? 1.18 : 0.98;

  // Предварительно фильтруем активные элементы и считаем точный пиксельный bbox на тайле,
  // чтобы читать getImageData только по узкому прямоугольнику вместо всех 512×512 пикселей!
  const workItems = [];
  let rx0 = 512, ry0 = 512, rx1 = 0, ry1 = 0;
  const expandRect = (x0, y0, x1, y1) => {
    if (x0 < rx0) rx0 = x0;
    if (y0 < ry0) ry0 = y0;
    if (x1 > rx1) rx1 = x1;
    if (y1 > ry1) ry1 = y1;
  };

  for (let pi = 0; pi < nearby.length; pi++) {
    const p = nearby[pi];
    const tier = Number(p.tier) || 4;
    const doHedges = (
      tier <= 3 &&
      isRuralSettlement(p) &&
      !isInBrokilon(p.lng, p.lat) &&
      !isAridRegion(p.lng, p.lat) &&
      !isAlpineZone(p.lng, p.lat) &&
      !(inSwamp && inSwamp(p.lng, p.lat)) &&
      (!probeMtn || probeMtn(p.lng, p.lat) < 0.30)
    );
    const harborStyle = BUILT_IN_PIER_IDS.has(p.id) ? null : (HARBOR_STYLE_BY_ID[p.id] || (tier <= 2 && isRuralSettlement(p)
      ? (isInSkellige(p.lng, p.lat) ? "skellige" : (p.lat < -6 ? "south" : "port"))
      : null));
    let anchors = null;
    if (harborStyle && probeLand) {
      const wantCount = harborStyle === "port" || harborStyle === "south" ? (tier === 1 ? 3 : 2) : (tier === 1 ? 2 : 1);
      const rawAnchors = findShoreAnchors(p, probeLand, lakes, wantCount);
      const visAnchors = [];
      for (let ai = 0; ai < rawAnchors.length; ai++) {
        const a = rawAnchors[ai];
        const [wx, wy] = lngLatToWorldPx(a.lng, a.lat, worldPx);
        const sx = wx - wxBase, sy = wy - wyBase;
        if (sx < -PAD || sx > 512 + PAD || sy < -PAD || sy > 512 + PAD) continue;
        visAnchors.push({ a, sx, sy, ai });
        expandRect(sx - 68, sy - 68, sx + 68, sy + 68);
      }
      if (visAnchors.length) anchors = visAnchors;
    }

    if (doHedges) {
      const rOuter = tier === 1 ? 0.255 : (tier === 2 ? 0.195 : 0.145);
      const maxDeg = rOuter + 0.072;
      const [wxMin, wyMin] = lngLatToWorldPx(p.lng - maxDeg, p.lat + maxDeg, worldPx);
      const [wxMax, wyMax] = lngLatToWorldPx(p.lng + maxDeg, p.lat - maxDeg, worldPx);
      const bx0 = wxMin - wxBase - 4, by0 = wyMin - wyBase - 4;
      const bx1 = wxMax - wxBase + 4, by1 = wyMax - wyBase + 4;
      if (bx1 >= 0 && bx0 <= 512 && by1 >= 0 && by0 <= 512) {
        expandRect(bx0, by0, bx1, by1);
        workItems.push({ p, tier, doHedges: true, harborStyle, anchors });
        continue;
      }
    }
    if (anchors) {
      workItems.push({ p, tier, doHedges: false, harborStyle, anchors });
    }
  }
  if (!workItems.length) return;

  const ix0 = Math.max(0, Math.floor(rx0));
  const iy0 = Math.max(0, Math.floor(ry0));
  const ix1 = Math.min(512, Math.ceil(rx1));
  const iy1 = Math.min(512, Math.ceil(ry1));
  if (ix1 <= ix0 || iy1 <= iy0) return;

  const rw = ix1 - ix0;
  const rh = iy1 - iy0;
  const img = ctx.getImageData(ix0, iy0, rw, rh).data;
  const isWaterPx = (x, y) => {
    const xi = x | 0, yi = y | 0;
    if (xi < ix0 || yi < iy0 || xi >= ix1 || yi >= iy1) return false;
    const i = ((yi - iy0) * rw + (xi - ix0)) << 2;
    const r = img[i], g = img[i + 1], b = img[i + 2];
    return b > r + 11 && b >= g - 5;
  };
  const isGoodFieldPx = (x, y) => {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi > 511 || yi > 511) return true;
    if (xi < ix0 || yi < iy0 || xi >= ix1 || yi >= iy1) return true;
    const i = ((yi - iy0) * rw + (xi - ix0)) << 2;
    const r = img[i], g = img[i + 1], b = img[i + 2];
    if (b > r + 9) return false;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < 52 || lum > 184) return false;
    const maxC = Math.max(r, g, b), minC = Math.min(r, g, b);
    if (maxC - minC < 8 && lum > 112) return false;
    return true;
  };

  for (let wi = 0; wi < workItems.length; wi++) {
    const { p, tier, doHedges, harborStyle, anchors } = workItems[wi];
    const seed = hashStr(p.id || `${p.lng.toFixed(3)},${p.lat.toFixed(3)}`);

    // ── A. Кустарниковые межи и сухие каменные кладки только вокруг живых городов и деревень ──
    if (doHedges) {
      const style = isInSkellige(p.lng, p.lat)
        ? "stone_skellige"
        : (p.lat < -1.5 ? "stone_south" : (p.lng > 1.0 && p.lng < 5.5 && p.lat > -1.0 && p.lat < 3.6 ? "hedge_toussaint" : "hedge_north"));
      const rInner = tier === 1 ? 0.125 : (tier === 2 ? 0.095 : 0.068);
      const rOuter = tier === 1 ? 0.255 : (tier === 2 ? 0.195 : 0.145);
      const clusterCount = tier === 1 ? 6 : (tier === 2 ? 5 : 4);
      const baseTilt = hash01(seed, 0, 3) * Math.PI;

      for (let li = 0; li < clusterCount; li++) {
        const ang = (li / clusterCount) * TAU + (hash01(seed, li, 11) - 0.5) * 0.45;
        const rad = rInner + hash01(seed, li, 17) * (rOuter - rInner);
        const mx = p.lng + Math.cos(ang) * rad;
        const my = p.lat + Math.sin(ang) * rad;
        const segDeg = 0.036 + hash01(seed, li, 23) * 0.036;
        const dirAng = baseTilt + (li % 2 === 0 ? 0 : Math.PI * 0.5) + (hash01(seed, li, 29) - 0.5) * 0.45;

        // Строим мягкую L-образную дугу-межи (выглядит как настоящий край надела, а не одинокая чёрточка)
        const nNodes = 7;
        const bendSign = hash01(seed, li, 37) > 0.5 ? 1 : -1;
        const elbow = 0.012 + hash01(seed, li, 38) * 0.014;
        let run = [];
        const flushRun = () => {
          if (run.length >= 3) drawOrganicHedgeCluster(ctx, run, style, seed ^ (li * 131), scale);
          run = [];
        };

        for (let ni = 0; ni < nNodes; ni++) {
          const t = ni / (nNodes - 1);
          const u = (t - 0.5) * segDeg;
          const v = Math.sin(t * Math.PI) * elbow * bendSign + (hash01(seed, li * 11 + ni, 47) - 0.5) * 0.004;
          const lng = mx + Math.cos(dirAng) * u - Math.sin(dirAng) * v;
          const lat = my + Math.sin(dirAng) * u + Math.cos(dirAng) * v;

          if (
            isInBrokilon(lng, lat) ||
            (probeLand && probeLand(lng, lat) < 0.64) ||
            (probeMtn && probeMtn(lng, lat) > 0.28) ||
            (inSwamp && inSwamp(lng, lat)) ||
            isInLake(lng, lat, lakes)
          ) {
            flushRun();
            continue;
          }
          const [wx, wy] = lngLatToWorldPx(lng, lat, worldPx);
          const tx = wx - wxBase, ty = wy - wyBase;
          if (tx < -PAD || tx > 512 + PAD || ty < -PAD || ty > 512 + PAD) {
            flushRun();
            continue;
          }
          if (!isGoodFieldPx(tx, ty)) {
            flushRun();
            continue;
          }
          run.push([tx, ty]);
        }
        flushRun();
      }
    }

    // ── B. Деревянные и каменные причалы + лодки у портов и озёрных городов ──
    if (anchors && harborStyle) {
      for (let k = 0; k < anchors.length; k++) {
        const { a, sx, sy, ai } = anchors[k];
        drawWoodenPierAndBoats(ctx, sx, sy, a.ang, seed ^ (ai * 257 + 19), harborStyle, scale, isWaterPx);
      }
    }
  }
}
