/* «Живые реки» (2026-12-05): рисунок поверх готовой земли тайла, после рек и дорог.
 *   • пороги — белые гребни поперёк русла и струйки пены там, где река течёт по горам;
 *   • водопады — у выхода реки из гор (горная маска падает вдоль русла): белая ступень, тень под ней, брызги;
 *   • тростник — пучки стеблей с початками по берегам рек в болотах, у озёр и в устьях (только на суше).
 * Дельты пробовались (островки, протоки) — выглядели искусственно на эстуариях этой карты, убраны.
 * Всё детерминировано от данных реки (шаг вдоль всей реки, хэши от её id), поэтому соседние тайлы рисуют одно и то же
 * и швов нет: тайл рисует только то, что попадает в его поле с запасом.
 * Общий код воркера terrain-worker.mjs и запасного пути в главном потоке.
 *
 * opts: { rivers, lakes, z, worldPx, wxBase, wyBase, zScale, probeMtn(lng,lat)→0..1, probeLand(lng,lat)→0..1, inSwamp(lng,lat)→bool } */

const TAU = Math.PI * 2;
const WORLD_PX_Z8 = 512 * 256;
const PAD = 40;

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

function worldPxToLngLat(wx, wy, worldPx) {
  const lng = (wx / worldPx) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * wy) / worldPx))) * 180) / Math.PI;
  return [lng, lat];
}

/** Копия riverTaperW() воркера: ширина реки от истока (t=0) к устью (t=1) по рангу. */
function taper(rank, t) {
  if (rank === 1) return 0.12 + 1.02 * (t ** 1.10);
  if (rank === 2) return 0.16 + 0.98 * t;
  return 0.24 + 0.86 * (t ** 0.80);
}

/** Точки вдоль ВСЕЙ реки с шагом step (в пикселях тайла): x, y, единичное направление, доля длины t. */
function sampleRiver(rv, worldPx, wxBase, wyBase, step) {
  const n = rv.coords.length;
  if (n < 2) return null;
  const lx = new Float64Array(n), ly = new Float64Array(n), cum = new Float64Array(n);
  const zMul = worldPx / WORLD_PX_Z8;
  for (let i = 0; i < n; i++) {
    let x, y;
    if (rv.merc8 && rv.merc8.length >= n * 2) { x = rv.merc8[i * 2] * zMul; y = rv.merc8[i * 2 + 1] * zMul; }
    else [x, y] = lngLatToWorldPx(rv.coords[i][0], rv.coords[i][1], worldPx);
    lx[i] = x - wxBase; ly[i] = y - wyBase;
    if (i) cum[i] = cum[i - 1] + Math.hypot(lx[i] - lx[i - 1], ly[i] - ly[i - 1]);
  }
  const total = cum[n - 1];
  if (total < step * 2) return null;
  const m = Math.floor(total / step) + 1;
  const out = { m, total, x: new Float64Array(m), y: new Float64Array(m), dx: new Float64Array(m), dy: new Float64Array(m), t: new Float64Array(m) };
  let seg = 0;
  for (let k = 0; k < m; k++) {
    const s = k * step;
    while (seg < n - 2 && cum[seg + 1] < s) seg++;
    const s0 = cum[seg], s1 = cum[seg + 1];
    const f = s1 > s0 ? Math.min(1, (s - s0) / (s1 - s0)) : 0;
    out.x[k] = lx[seg] + (lx[seg + 1] - lx[seg]) * f;
    out.y[k] = ly[seg] + (ly[seg + 1] - ly[seg]) * f;
    const ddx = lx[seg + 1] - lx[seg], ddy = ly[seg + 1] - ly[seg];
    const dl = Math.hypot(ddx, ddy) || 1;
    out.dx[k] = ddx / dl; out.dy[k] = ddy / dl;
    out.t[k] = s / total;
  }
  return out;
}

const inTile = (x, y, r) => x > -PAD - r && x < 512 + PAD + r && y > -PAD - r && y < 512 + PAD + r;

/** Полуширина видимой воды реки в точке (пиксели тайла), как в маске воды воркера. */
function halfWidth(rv, t, lng, lat, zScale) {
  const base = Math.max(1.6, (rv.widthScale || 0.9) * 14.0 * zScale);
  let tp = rv.kind === "canal" ? 0.88 : taper(rv.rank, t);
  if (rv.seaMouth && t > 0.84) tp *= 1.0 + (rv.rank === 1 ? 0.65 : 0.44) * (((t - 0.84) / 0.16) ** 1.35);
  tp *= 1.0 + 0.14 * Math.sin(lng * 25.0 + lat * 37.0) + 0.07 * Math.cos(lng * 49.0 - lat * 41.0);
  return base * tp * 0.5 * 1.04;
}

/* ---------------- тростник ---------------- */
const REED_COLS = [
  [74, 88, 44], [92, 104, 52], [62, 76, 40], [108, 112, 58], [138, 126, 70]
];

function drawReedTuft(ctx, x, y, s, seed, z) {
  const nStem = 5 + Math.floor(hash01(seed, 1) * 4);
  ctx.lineCap = "round";
  // тень у основания пучка
  ctx.fillStyle = "rgba(18,26,14,0.20)";
  ctx.beginPath();
  ctx.ellipse(x + s * 0.10, y + s * 0.04, s * 0.38, s * 0.10, 0, 0, TAU);
  ctx.fill();
  for (let i = 0; i < nStem; i++) {
    const h = s * (0.55 + 0.6 * hash01(seed, 10 + i));
    const lean = (hash01(seed, 20 + i) - 0.5) * 1.1 + ((i / (nStem - 1)) - 0.5) * 0.7;
    const bx = x + (hash01(seed, 30 + i) - 0.5) * s * 0.42;
    const tx = bx + lean * h * 0.42, ty = y - h;
    const c = REED_COLS[Math.floor(hash01(seed, 40 + i) * REED_COLS.length)];
    const sh = 0.85 + 0.3 * hash01(seed, 45 + i);
    ctx.strokeStyle = `rgba(${(c[0] * sh) | 0},${(c[1] * sh) | 0},${(c[2] * sh) | 0},0.95)`;
    ctx.lineWidth = Math.max(0.6, s * 0.07);
    ctx.beginPath();
    ctx.moveTo(bx, y);
    ctx.quadraticCurveTo(bx + lean * h * 0.06, y - h * 0.55, tx, ty);
    ctx.stroke();
    if (z >= 7.5 && hash01(seed, 50 + i) < 0.30) {
      ctx.fillStyle = "rgba(86,54,28,0.95)";
      ctx.beginPath();
      ctx.ellipse(bx + lean * h * 0.30, y - h * 0.74, Math.max(0.55, s * 0.055), Math.max(0.9, s * 0.13), lean * 0.4, 0, TAU);
      ctx.fill();
    }
  }
}

/** Куртина тростника: 2–4 пучка вокруг точки (rx, ry), разброс поперёк берега (nx, ny) — и в воду, и на берег. */
function drawReedClump(ctx, x, y, nx, ny, s, seed, z) {
  const n = 2 + Math.floor(hash01(seed, 900) * 3);
  for (let i = 0; i < n; i++) {
    const a = (hash01(seed, 910 + i) - 0.5) * s * 1.6;
    const b = (hash01(seed, 920 + i) - 0.45) * s * 0.9;
    drawReedTuft(ctx, x - ny * a + nx * b, y + nx * a + ny * b, s * (0.75 + 0.45 * hash01(seed, 930 + i)), seed ^ (i * 40503 + 1), z);
  }
}

/* ---------------- пороги и водопады ---------------- */
function drawRapid(ctx, x, y, dx, dy, hw, seed) {
  // Мягкая белая рябь и пенные струйки СТРОГО внутри русла (без «лесенки» и без вылета за берега)
  const nx = -dy, ny = dx;
  const maxOff = hw * 0.44;
  ctx.lineCap = "round";
  // 2–3 тонкие прерывистые пенные струи вдоль течения (естественный бурный поток, а не шпалы поперёк)
  const streaks = 2 + (hash01(seed, 1) > 0.45 ? 1 : 0);
  for (let i = 0; i < streaks; i++) {
    const o = (hash01(seed, 5 + i) - 0.5) * 2 * maxOff;
    const L = hw * (0.75 + 0.85 * hash01(seed, 9 + i));
    const jitter = (hash01(seed, 14 + i) - 0.5) * hw * 0.14;
    const sx = x + nx * o - dx * L * 0.35;
    const sy = y + ny * o - dy * L * 0.35;
    const mx = sx + dx * L * 0.5 + nx * jitter;
    const my = sy + dy * L * 0.5 + ny * jitter;
    const ex = sx + dx * L;
    const ey = sy + dy * L;
    ctx.lineWidth = Math.max(0.45, hw * (0.065 + 0.035 * hash01(seed, 18 + i)));
    ctx.strokeStyle = `rgba(218,234,238,${(0.16 + 0.12 * hash01(seed, 22 + i)).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(mx, my, ex, ey);
    ctx.stroke();
  }
  // Едва заметная внутренняя дуга пенного гребня на части порогов (уже половины русла, полупрозрачная)
  if (hash01(seed, 30) < 0.45) {
    const span = hw * (0.24 + 0.16 * hash01(seed, 2));
    const bow = hw * 0.22;
    ctx.strokeStyle = `rgba(224,238,242,${(0.18 + 0.10 * hash01(seed, 3)).toFixed(3)})`;
    ctx.lineWidth = Math.max(0.45, hw * 0.085);
    ctx.beginPath();
    ctx.moveTo(x + nx * span, y + ny * span);
    ctx.quadraticCurveTo(x + dx * bow, y + dy * bow, x - nx * span, y - ny * span);
    ctx.stroke();
  }
}

function drawWaterfall(ctx, x, y, dx, dy, hw, seed, zScale) {
  const nx = -dy, ny = dx;
  const span = hw * 1.05 + 0.6;
  const drop = Math.max(2.5, hw * 1.3 + 2.5 * zScale);
  const bow = span * 0.35;
  // точка на гребне порога: дуга, выгнутая вниз по течению
  const lip = o => {
    const u = o / span;
    const b = bow * (1 - u * u);
    return [x + nx * o + dx * b, y + ny * o + dy * b];
  };
  ctx.lineCap = "round";
  // камни по краям порога
  for (const side of [-1, 1]) {
    const nR = 2 + Math.floor(hash01(seed, side > 0 ? 300 : 310) * 2);
    for (let i = 0; i < nR; i++) {
      const o = side * span * (1.0 + 0.35 * hash01(seed, 320 + i + (side > 0 ? 10 : 0)));
      const [rx, ry] = lip(o * 0.98);
      const rr = Math.max(0.9, hw * (0.28 + 0.22 * hash01(seed, 340 + i + (side > 0 ? 10 : 0))));
      const ox = dx * (hash01(seed, 360 + i) - 0.5) * hw * 0.8, oy = dy * (hash01(seed, 370 + i) - 0.5) * hw * 0.8;
      ctx.fillStyle = "rgba(70,68,62,0.92)";
      ctx.beginPath(); ctx.ellipse(rx + ox, ry + oy, rr * 1.2, rr, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "rgba(128,124,112,0.85)";
      ctx.beginPath(); ctx.ellipse(rx + ox - rr * 0.3, ry + oy - rr * 0.35, rr * 0.55, rr * 0.4, 0, 0, TAU); ctx.fill();
    }
  }
  // тёмная вода над порогом (затишье перед сливом)
  ctx.strokeStyle = "rgba(14,34,46,0.35)";
  ctx.lineWidth = Math.max(1, hw * 0.55);
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) { const [px, py] = lip(-span + (2 * span * i) / 8); const qx = px - dx * hw * 0.35, qy = py - dy * hw * 0.35; if (i) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy); }
  ctx.stroke();
  // облако пены у подножия (под струями)
  const fx = x + dx * (bow + drop * 0.95), fy = y + dy * (bow + drop * 0.95);
  const fr = span * 1.35 + drop * 0.3;
  const g = ctx.createRadialGradient(fx, fy, 0, fx, fy, fr);
  g.addColorStop(0, "rgba(238,244,246,0.78)");
  g.addColorStop(0.55, "rgba(226,236,240,0.38)");
  g.addColorStop(1, "rgba(220,232,236,0)");
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.ellipse(fx, fy, fr, fr * 0.75, Math.atan2(dy, dx), 0, TAU); ctx.fill();
  // падающая вода: струи от гребня вниз, светлые у гребня и тающие книзу
  const nJ = Math.max(5, Math.round(span * 2.2));
  for (let i = 0; i < nJ; i++) {
    const o = ((i + 0.5) / nJ - 0.5) * 2 * span * 0.96;
    const [px, py] = lip(o);
    const L = drop * (0.7 + 0.55 * hash01(seed, 60 + i));
    const ex = px + dx * L + nx * o * 0.06, ey = py + dy * L + ny * o * 0.06;
    const lg = ctx.createLinearGradient(px, py, ex, ey);
    const a0 = 0.78 + 0.2 * hash01(seed, 80 + i);
    lg.addColorStop(0, `rgba(246,250,251,${a0})`);
    lg.addColorStop(0.6, `rgba(228,238,242,${a0 * 0.55})`);
    lg.addColorStop(1, "rgba(220,232,238,0)");
    ctx.strokeStyle = lg;
    ctx.lineWidth = Math.max(0.6, ((2 * span) / nJ) * (0.7 + 0.5 * hash01(seed, 90 + i)));
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(ex, ey); ctx.stroke();
  }
  // яркий гребень
  ctx.strokeStyle = "rgba(250,252,252,0.9)";
  ctx.lineWidth = Math.max(0.7, hw * 0.18);
  ctx.beginPath();
  for (let i = 0; i <= 10; i++) { const [px, py] = lip(-span + (2 * span * i) / 10); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
  ctx.stroke();
  // брызги
  for (let i = 0; i < 10; i++) {
    const a = hash01(seed, 100 + i) * TAU;
    const r = fr * (0.4 + 0.7 * hash01(seed, 120 + i));
    const rr = Math.max(0.45, (0.3 + 0.5 * hash01(seed, 140 + i)) * Math.max(0.8, hw * 0.2));
    ctx.fillStyle = `rgba(246,250,251,${0.35 + 0.4 * hash01(seed, 160 + i)})`;
    ctx.beginPath(); ctx.arc(fx + Math.cos(a) * r, fy + Math.sin(a) * r * 0.7, rr, 0, TAU); ctx.fill();
  }
}

/** Индексы водопадов вдоль реки: окно «выше по течению» ≈ 420 пикселей z=8 (одинаково на всех зумах),
 *  максимум маски в окне ≥ 0.40, а в точке маска опустилась ниже 0.20; не чаще раза на два окна. */
function detectFalls(mt, worldPx, step) {
  const look = Math.max(4, Math.round((420 * worldPx) / WORLD_PX_Z8 / step));
  const out = [];
  let lastFall = -1e9;
  for (let k = look; k < mt.length; k++) {
    if (mt[k] >= 0.20 || mt[k - 1] < 0.20) continue;
    let mx = 0;
    for (let j = k - look; j < k; j++) if (mt[j] > mx) mx = mt[j];
    if (mx < 0.40 || k - lastFall < look * 2) continue;
    lastFall = k;
    out.push(k);
  }
  return out;
}

// Кэш предвычисленных водопадов по ссылке на объект реки (заполняется 1 раз при sync / первом вызове)
const waterfallCache = new Map();

function computeWaterfallsForRiver(rv, probeMtn) {
  if (!probeMtn || rv.kind === "canal") return [];
  const step = 7.0;
  const S = sampleRiver(rv, WORLD_PX_Z8, 0, 0, step);
  if (!S) return [];
  const mt = new Float32Array(S.m);
  const llLng = new Float64Array(S.m);
  const llLat = new Float64Array(S.m);
  for (let k = 0; k < S.m; k++) {
    const p = worldPxToLngLat(S.x[k], S.y[k], WORLD_PX_Z8);
    llLng[k] = p[0];
    llLat[k] = p[1];
    mt[k] = probeMtn(p[0], p[1]);
  }
  const idxs = detectFalls(mt, WORLD_PX_Z8, step);
  const falls = [];
  for (let i = 0; i < idxs.length; i++) {
    const k = idxs[i];
    falls.push({
      k,
      wx8: S.x[k],
      wy8: S.y[k],
      dx: S.dx[k],
      dy: S.dy[k],
      t: S.t[k],
      lng: llLng[k],
      lat: llLat[k]
    });
  }
  return falls;
}

/** Предвычисляет водопады для всех рек один раз при sync / syncStatic (0 лишних проходов по всей реке на каждом тайле!). */
export function precomputeRiverWaterfalls(rivers, probeMtn) {
  waterfallCache.clear();
  if (!rivers || !probeMtn) return;
  for (let i = 0; i < rivers.length; i++) {
    const rv = rivers[i];
    if (!rv || rv.kind === "canal") continue;
    waterfallCache.set(rv, computeWaterfallsForRiver(rv, probeMtn));
  }
}

/** Для проверки: где на карте встанут водопады (на z=8). */
export function listWaterfalls(rivers, probeMtn) {
  const res = [];
  for (const rv of rivers) {
    if (rv.kind === "canal") continue;
    const falls = computeWaterfallsForRiver(rv, probeMtn);
    for (let i = 0; i < falls.length; i++) {
      res.push([rv.id, +falls[i].lng.toFixed(3), +falls[i].lat.toFixed(3)]);
    }
  }
  return res;
}

export function drawRiverLife(ctx, opts) {
  const { rivers, lakes, z, worldPx, wxBase, wyBase, zScale, probeMtn, probeLand, inSwamp } = opts;
  if (z < 6) return;
  ctx.save();
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  const reedS = Math.max(3.6, 9.0 * zScale);
  const zMul = worldPx / WORLD_PX_Z8;

  for (let ri = 0; ri < rivers.length; ri++) {
    const rv = rivers[ri];
    if (rv.kind === "canal") continue;
    const seed = hashStr(rv.id || rv.name || ri);

    // Водопады: используем предвычисленный кэш по всей реке (1 раз на sync, без O(N) тригонометрии на каждом тайле!)
    if (z >= 6.5 && probeMtn) {
      let falls = waterfallCache.get(rv);
      if (falls === undefined) {
        falls = computeWaterfallsForRiver(rv, probeMtn);
        waterfallCache.set(rv, falls);
      }
      for (let fi = 0; fi < falls.length; fi++) {
        const f = falls[fi];
        const fx = f.wx8 * zMul - wxBase;
        const fy = f.wy8 * zMul - wyBase;
        const hw = halfWidth(rv, f.t, f.lng, f.lat, zScale);
        if (hw < 0.9 || !inTile(fx, fy, hw * 6)) continue;
        drawWaterfall(ctx, fx, fy, f.dx, f.dy, hw, seed ^ (f.k * 7919), zScale);
      }
    }

    // Пороги и тростник рисуются только с z >= 7 — на z=6 пропускаем sampleRiver целиком!
    if (z < 7) continue;

    const step = Math.max(3.0, 7.0 * zScale);
    const S = sampleRiver(rv, worldPx, wxBase, wyBase, step);
    if (!S) continue;
    // быстрый отсев: река целиком вне тайла
    let any = false;
    for (let k = 0; k < S.m; k += 4) if (inTile(S.x[k], S.y[k], 20)) { any = true; break; }
    if (!any && !inTile(S.x[S.m - 1], S.y[S.m - 1], 20)) continue;

    for (let k = 1; k < S.m - 1; k++) {
      const x = S.x[k], y = S.y[k];
      if (!inTile(x, y, 12)) continue;
      // Перевод в lng/lat и probeMtn только для точек ВНУТРИ тайла (экономит 90–98% вызовов Math.atan(Math.sinh)!)
      const [lng, lat] = worldPxToLngLat(x + wxBase, y + wyBase, worldPx);
      const mtn = probeMtn ? probeMtn(lng, lat) : 0;
      const t = S.t[k];
      const hw = halfWidth(rv, t, lng, lat, zScale);
      // пороги на крутых горных участках: редкие естественные скопления пены, без сплошной «лесенки»
      const rapidCluster = Math.sin(k * 0.34 + (seed & 1023)) > 0.25;
      if (mtn > 0.44 && hw >= 1.5 && rapidCluster && hash01(seed, k, 3) < 0.16 + 0.14 * Math.min(1, (mtn - 0.44) / 0.35)) {
        drawRapid(ctx, x, y, S.dx[k], S.dy[k], hw, seed ^ (k * 2654435761));
      }
      // тростник по берегам: болота и устья
      const mouth = rv.seaMouth && t > 0.90;
      if ((mouth || (inSwamp && inSwamp(lng, lat))) && mtn < 0.15) {
        for (const side of [-1, 1]) {
          if (hash01(seed, k, side > 0 ? 11 : 12) > 0.40) continue;
          const off = hw + reedS * (0.25 + 0.35 * hash01(seed, k, side > 0 ? 13 : 14));
          const bx = x - S.dy[k] * off * side, by = y + S.dx[k] * off * side;
          if (probeLand) {
            const [bl, bt] = worldPxToLngLat(bx + wxBase, by + wyBase, worldPx);
            if (probeLand(bl, bt) < 0.6) continue;
          }
          drawReedClump(ctx, bx, by, -S.dy[k] * side, S.dx[k] * side, reedS * (0.8 + 0.4 * hash01(seed, k, 15)), seed ^ (k * 131 + (side > 0 ? 7 : 3)), z);
        }
      }
    }

  }

  // тростник по берегам озёр (не по всему берегу — участками)
  if (z >= 7 && lakes) {
    for (let li = 0; li < lakes.length; li++) {
      const lk = lakes[li];
      const [cxw, cyw] = lngLatToWorldPx(lk.cx, lk.cy, worldPx);
      const rPx = (Math.max(lk.rx, lk.ry) / 360) * worldPx * 1.3;
      if (!inTile(cxw - wxBase, cyw - wyBase, rPx)) continue;
      const seed = 7001 + li * 977;
      const nPts = Math.max(40, Math.round((TAU * rPx) / Math.max(4, 9.0 * zScale)));
      for (let k = 0; k < nPts; k++) {
        const th = (TAU * k) / nPts;
        const band = Math.sin(th * 3 + li) * 0.6 + Math.sin(th * 7 + li * 2.1) * 0.4;
        if (band < 0.15 || hash01(seed, k) > 0.45) continue;
        const mod = (1.0 + 0.16 * Math.sin(3 * th + 0.7) + 0.10 * Math.cos(5 * th - 0.4)) * (1.0 + 0.03 * hash01(seed, k, 2));
        const lx0 = lk.rx * mod * Math.cos(th), ly0 = lk.ry * mod * Math.sin(th);
        const gx = lk.cx + lx0 * lk.ca - ly0 * lk.sa;
        const gy = lk.cy + lx0 * lk.sa + ly0 * lk.ca;
        const [wx, wy] = lngLatToWorldPx(gx, gy, worldPx);
        const x = wx - wxBase, y = wy - wyBase;
        if (!inTile(x, y, 10)) continue;
        if (probeMtn && probeMtn(gx, gy) > 0.2) continue;
        const nxl = Math.cos(th) * lk.ca - Math.sin(th) * lk.sa, nyl = -(Math.cos(th) * lk.sa + Math.sin(th) * lk.ca);
        drawReedClump(ctx, x, y, nxl, nyl, reedS * (0.8 + 0.45 * hash01(seed, k, 3)), seed ^ (k * 977), z);
      }
    }
  }
  ctx.restore();
}
