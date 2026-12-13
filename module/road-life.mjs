/* Фактура дорог (2026-12-05): рисунок поверх готовой земли тайла после рек и дорог, до мостов.
 *   • мощёный камень у городов: булыжник рядами поперёк полотна; к окраине камни редеют и тают в грунт;
 *   • грунтовые дороги между сёлами: две тёмные колеи с разрывами, на просёлках трава по гребню, редкие лужи.
 * Видно с z≈7.5 (раньше камни и колеи мельче пикселя). Шаг идёт вдоль всей дороги от её начала, хэши — от id дороги,
 * поэтому соседние тайлы рисуют одно и то же и швов нет. Над водой (брод без моста) ничего не рисуется:
 * цвет пикселя под точкой берётся из уже готового тайла.
 * Общий код воркера terrain-worker.mjs и запасного пути в главном потоке.
 *
 * opts: { roads, places:[{lng,lat,tier}], z, worldPx, wxBase, wyBase, zScale } */

const TAU = Math.PI * 2;
const WORLD_PX_Z8 = 512 * 256;
const PAD = 16;
// радиус мостовой вокруг поселения, градусы: столицы и большие города / города / местечки
const PAVE_R = { 1: 0.24, 2: 0.14, 3: 0.07 };

function hash01(seed, k, salt = 0) {
  let h = (seed ^ Math.imul(k + 1, 374761393) ^ Math.imul(salt + 17, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hashStr(str) {
  const s = String(str || "x");
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

function lngLatToWorldPx(lng, lat, worldPx) {
  const wx = ((lng + 180) / 360) * worldPx;
  const rad = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  const wy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) * 0.5) * worldPx;
  return [wx, wy];
}

/** Видимая полуширина полотна (пиксели тайла) — как в масках дорог воркера (roadHalfW × ≈0.6). */
function roadVisHalf(kind, env, zScale) {
  let base = kind === "highway" ? 5.5 : (kind === "road" ? 3.8 : 2.9);
  if (env === "mountain" || env === "alpine_snow") base *= 0.86;
  else if (env === "swamp") base *= 0.90;
  return Math.max(1.0, base * zScale) * 0.6;
}

const smooth = (e0, e1, x) => {
  let t = (x - e0) / (e1 - e0);
  t = t < 0 ? 0 : (t > 1 ? 1 : t);
  return t * t * (3 - 2 * t);
};

export function drawRoadLife(ctx, opts) {
  const { roads, places, z, worldPx, wxBase, wyBase, zScale, groundData } = opts;
  if (z < 7.5 || !roads || !roads.length) return;
  const img = (groundData && groundData.length >= 512 * 512 * 4)
    ? groundData
    : ctx.getImageData(0, 0, 512, 512).data;
  const isWater = (x, y) => {
    const xi = x | 0, yi = y | 0;
    if (xi < 0 || yi < 0 || xi > 511 || yi > 511) return false;
    const i = (yi * 512 + xi) << 2;
    return img[i + 2] > img[i] + 14 && img[i + 2] > img[i + 1] - 4;
  };
  const degPx = worldPx / 360;
  const towns = [];
  for (const p of places || []) {
    const r = PAVE_R[Number(p.tier) || 4];
    if (!r) continue;
    const [px, py] = lngLatToWorldPx(p.lng, p.lat, worldPx);
    const tx = px - wxBase, ty = py - wyBase, tr = r * degPx;
    if (tx + tr < -PAD || tx - tr > 512 + PAD || ty + tr < -PAD || ty - tr > 512 + PAD) continue;
    towns.push({ x: tx, y: ty, r: tr, r2: tr * tr });
  }
  const paveAt = (x, y) => {
    if (!towns.length) return 0;
    let best = 0;
    for (let i = 0; i < towns.length; i++) {
      const t = towns[i];
      const ddx = x - t.x, ddy = y - t.y;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < t.r2) {
        const v = 1 - smooth(t.r * 0.45, t.r, Math.sqrt(d2));
        if (v > best) best = v;
      }
    }
    return best;
  };

  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.lineCap = "round";
  const zMul = worldPx / WORLD_PX_Z8;

  for (let ri = 0; ri < roads.length; ri++) {
    const rd = roads[ri];
    const n = rd.coords?.length || 0;
    if (n < 2) continue;
    const env = rd.env || "low";
    const hv = roadVisHalf(rd.kind, env, zScale);
    if (hv < 1.1) continue;
    const seed = hashStr(rd.id || rd.baseId || ri);
    // проекция и длины
    const lx = new Float64Array(n), ly = new Float64Array(n), cum = new Float64Array(n);
    let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
    for (let i = 0; i < n; i++) {
      let x, y;
      if (rd.merc8 && rd.merc8.length >= n * 2) { x = rd.merc8[i * 2] * zMul; y = rd.merc8[i * 2 + 1] * zMul; }
      else [x, y] = lngLatToWorldPx(rd.coords[i][0], rd.coords[i][1], worldPx);
      x -= wxBase; y -= wyBase;
      lx[i] = x; ly[i] = y;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (i) cum[i] = cum[i - 1] + Math.hypot(x - lx[i - 1], y - ly[i - 1]);
    }
    if (maxX < -PAD || minX > 512 + PAD || maxY < -PAD || minY > 512 + PAD) continue;
    const total = cum[n - 1];
    const step = Math.max(1.6, hv * 0.62);
    const m = Math.floor(total / step);
    const isTrack = rd.kind !== "highway";
    const wetEnv = env === "low" || env === "forest" || env === "swamp" || env === "toussaint";
    let prevX = 0, prevY = 0, prevOk = false, prevPave = 0, prevK = -2;

    // Отсекаем целые сегменты дороги вне [-PAD, 512 + PAD] ДО пошагового обхода k = 0..m!
    for (let seg = 0; seg < n - 1; seg++) {
      const ax = lx[seg], ay = ly[seg], bx = lx[seg + 1], by = ly[seg + 1];
      if (
        (ax < -PAD && bx < -PAD) || (ax > 512 + PAD && bx > 512 + PAD) ||
        (ay < -PAD && by < -PAD) || (ay > 512 + PAD && by > 512 + PAD)
      ) {
        prevOk = false;
        continue;
      }
      const s0 = cum[seg], s1 = cum[seg + 1];
      let kStart = seg === 0 ? 0 : Math.floor(s0 / step) + 1;
      if (seg > 0 && kStart * step <= s0) kStart++;
      let kEnd = seg === n - 2 ? m : Math.min(m, Math.floor(s1 / step));
      if (seg < n - 2) {
        while (kEnd < m && (kEnd + 1) * step <= s1) kEnd++;
        while (kEnd >= kStart && kEnd * step > s1) kEnd--;
      }
      if (kStart > kEnd) continue;

      let dx = bx - ax, dy = by - ay;
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      const nx = -dy, ny = dx;
      const ang = Math.atan2(dy, dx);
      const invSeg = s1 > s0 ? 1 / (s1 - s0) : 0;

      for (let k = kStart; k <= kEnd; k++) {
        if (k !== prevK + 1) prevOk = false;
        prevK = k;
        const s = k * step;
        const f = invSeg > 0 ? Math.min(1, (s - s0) * invSeg) : 0;
        const x = ax + (bx - ax) * f;
        const y = ay + (by - ay) * f;
        if (x <= -PAD || x >= 512 + PAD || y <= -PAD || y >= 512 + PAD) { prevOk = false; continue; }
        const water = isWater(x, y);
        const pave = water ? 0 : paveAt(x, y);
        const paved = pave > 0 && hash01(seed, k, 1) < pave * 1.15;

        if (!water && paved) {
          // мощёный участок: тёмная «подушка» между камнями, затем булыжники рядами
          if (prevOk && prevPave > 0) {
            ctx.strokeStyle = "rgba(104,98,86,0.80)";
            ctx.lineWidth = hv * 1.75;
            ctx.beginPath(); ctx.moveTo(prevX, prevY); ctx.lineTo(x, y); ctx.stroke();
          }
          const rows = Math.max(2, Math.min(4, Math.round(hv / 1.25)));
          const rw = (hv * 1.7) / rows;
          const shift = (k & 1) ? 0.5 : 0;
          for (let r = 0; r < rows; r++) {
            const o = -hv * 0.85 + rw * (r + 0.5 + shift * 0.5) - (shift ? rw * 0.25 : 0);
            if (Math.abs(o) > hv * 0.92) continue;
            if (hash01(seed, k * 7 + r, 2) > 0.35 + pave * 0.65) continue; // к окраине камни редеют
            const cx = x + nx * o, cy = y + ny * o;
            const tone = 0.86 + 0.28 * hash01(seed, k * 7 + r, 3);
            const warm = hash01(seed, k * 7 + r, 4) * 14;
            ctx.fillStyle = `rgba(${(156 * tone + warm) | 0},${(150 * tone + warm * 0.6) | 0},${(134 * tone) | 0},0.95)`;
            ctx.beginPath();
            ctx.ellipse(cx, cy, step * 0.44, rw * 0.38, ang, 0, TAU);
            ctx.fill();
            if (z >= 8.5) {
              ctx.strokeStyle = "rgba(74,68,58,0.45)";
              ctx.lineWidth = 0.6;
              ctx.stroke();
              ctx.fillStyle = "rgba(196,190,174,0.40)";
              ctx.beginPath();
              ctx.ellipse(cx - nx * rw * 0.10 - dx * step * 0.10, cy - ny * rw * 0.10 - dy * step * 0.10, step * 0.22, rw * 0.16, ang, 0, TAU);
              ctx.fill();
            }
          }
        } else if (!water && prevOk && !prevPave && z >= 7.8) {
          // просёлок: две колеи с разрывами и лёгким вилянием
          for (const side of [-1, 1]) {
            if (hash01(seed, k, side > 0 ? 5 : 6) < 0.14) continue;
            const wob = Math.sin(s * 0.09 + side * 1.7 + (seed & 255)) * hv * 0.06;
            const off = side * hv * 0.42 + wob;
            ctx.strokeStyle = "rgba(62,48,32,0.55)";
            ctx.lineWidth = Math.max(0.6, hv * 0.17);
            ctx.beginPath();
            ctx.moveTo(prevX + nx * off, prevY + ny * off);
            ctx.lineTo(x + nx * off, y + ny * off);
            ctx.stroke();
          }
          // трава на гребне между колеями
          if (isTrack && (rd.kind !== "road" || hash01(seed, k, 7) < 0.35)) {
            if (hash01(seed, k, 8) < 0.45) {
              ctx.fillStyle = `rgba(${86 + ((hash01(seed, k, 9) * 24) | 0)},${104 + ((hash01(seed, k, 10) * 18) | 0)},56,0.55)`;
              ctx.beginPath();
              ctx.ellipse(x + (hash01(seed, k, 11) - 0.5) * hv * 0.2, y, Math.max(0.5, hv * 0.12), Math.max(0.5, hv * 0.09), 0, 0, TAU);
              ctx.fill();
            }
          }
          // редкие лужи в колее
          if (wetEnv && z >= 8.5 && hash01(seed, k, 12) < 0.018) {
            const side = hash01(seed, k, 13) < 0.5 ? -1 : 1;
            const px = x + nx * side * hv * 0.38, py = y + ny * side * hv * 0.38;
            const pr = hv * (0.35 + 0.3 * hash01(seed, k, 14));
            ctx.fillStyle = "rgba(48,60,66,0.62)";
            ctx.beginPath(); ctx.ellipse(px, py, pr * 1.6, pr * 0.7, ang, 0, TAU); ctx.fill();
            ctx.fillStyle = "rgba(150,170,176,0.35)";
            ctx.beginPath(); ctx.ellipse(px - nx * pr * 0.2, py - ny * pr * 0.2, pr * 0.8, pr * 0.22, ang, 0, TAU); ctx.fill();
          }
        }
        prevX = x; prevY = y; prevOk = !water; prevPave = paved ? pave : 0;
      }
    }
  }
  ctx.restore();
}
