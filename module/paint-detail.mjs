/* Живописная детализация земли на приближении z=9 (2026-12-05). Общий код воркера terrain-worker.mjs
 * и запасного пути tile-stream.mjs (роспись в главном потоке).
 *
 * Земля z=9 — растянутый вдвое квадрант z=8: без доработки она «мылится». Перерисовка z=9 рендерером не помогает
 * (исходным данным не хватает мелких деталей), поэтому:
 *   1) sharpenCtx — мягкая нерезкая маска растянутой основы (два прохода боксового размытия радиуса 2);
 *   2) applyPaintDetail — живописное зерно: бесшовная текстура assets/textures/paint_detail.webp (зерно гуаши,
 *      пятна, короткие мазки; генератор — continent-map-redraw/tools/16_make_paint_detail.py) в режиме «перекрытие»
 *      по мировым координатам z=9. Два слоя с разным масштабом и поворотом, чтобы повтор текстуры не читался;
 *      привязка к миру, поэтому швов между тайлами нет. */

export const DETAIL_SHARPEN = 0.6;
export const DETAIL_STRENGTH = 0.2;
const N = 1024;
const N_MASK = N - 1;
const INV_128 = 1 / 128;

let detailTex = null; // Uint8Array(1024*1024) — 1 МБ вместо 4 МБ Float32Array (без потерь, т.к. исходник 8-бит!)
let detailPromise = null;

// Переиспользуемый буфер для горизонтального прохода боксового размытия (0 аллокаций на тайл вместо 9.4 МБ!)
let sharpenScratch = null;
let sharpenScratchLen = 0;

export function hasDetailTexture() {
  return !!detailTex;
}

/** Принять готовый 1-канальный Uint8Array (1024×1024) из главного потока (без повторного декодирования WebP в каждом воркере). */
export function setDetailBuffer(u8) {
  if (u8 instanceof Uint8Array && u8.length >= N * N) {
    detailTex = u8;
  } else if (u8 instanceof ArrayBuffer && u8.byteLength >= N * N) {
    detailTex = new Uint8Array(u8);
  } else if (ArrayBuffer.isView(u8) && u8.byteLength >= N * N) {
    detailTex = new Uint8Array(u8.buffer, u8.byteOffset, N * N);
  } else {
    return null;
  }
  detailPromise = Promise.resolve(detailTex);
  return detailTex;
}

export function loadDetailTexture() {
  if (detailTex) return Promise.resolve(detailTex);
  if (detailPromise) return detailPromise;
  detailPromise = (async () => {
    try {
      const resp = await fetch(new URL("../assets/textures/paint_detail.webp", import.meta.url), { cache: "force-cache" });
      if (!resp.ok) return null;
      const bmp = await createImageBitmap(await resp.blob());
      const cv = new OffscreenCanvas(N, N);
      const cx = cv.getContext("2d", { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0, N, N);
      bmp.close?.();
      const src = cx.getImageData(0, 0, N, N).data;
      const t = new Uint8Array(N * N);
      for (let i = 0; i < t.length; i++) t[i] = src[i << 2];
      detailTex = t;
    } catch {
      detailTex = null;
    }
    return detailTex;
  })();
  return detailPromise;
}

/** Нерезкая маска всего холста n×n (эквивалент 2-проходного боксового размытия радиуса 2 без замыканий и аллокаций). */
export function sharpenCtx(ctx, n, amount = DETAIL_SHARPEN) {
  const img = ctx.getImageData(0, 0, n, n);
  const d = img.data;
  const row3 = n * 3;
  const needLen = n * row3;
  if (sharpenScratchLen < needLen) {
    sharpenScratch = new Float32Array(needLen);
    sharpenScratchLen = needLen;
  }
  const b = sharpenScratch;
  const inv5 = 0.2;
  const lastX = n - 1;

  // Проход 1: горизонтальное 5-точечное боксовое размытие прямо из Uint8ClampedArray d -> Float32Array b
  for (let y = 0; y < n; y++) {
    const dRow = (y * n) << 2;
    const bRow = y * row3;
    const d0 = dRow;
    const dLast = dRow + (lastX << 2);

    // Левый край (x = 0, 1) с повтором крайнего пикселя
    let bi = bRow;
    const p1 = n > 1 ? dRow + 4 : d0;
    const p2 = n > 2 ? dRow + 8 : dLast;
    b[bi]     = (d[d0]     * 3 + d[p1]     + d[p2])     * inv5;
    b[bi + 1] = (d[d0 + 1] * 3 + d[p1 + 1] + d[p2 + 1]) * inv5;
    b[bi + 2] = (d[d0 + 2] * 3 + d[p1 + 2] + d[p2 + 2]) * inv5;

    if (n > 1) {
      bi = bRow + 3;
      const p3 = n > 3 ? dRow + 12 : dLast;
      b[bi]     = (d[d0]     * 2 + d[p1]     + d[p2]     + d[p3])     * inv5;
      b[bi + 1] = (d[d0 + 1] * 2 + d[p1 + 1] + d[p2 + 1] + d[p3 + 1]) * inv5;
      b[bi + 2] = (d[d0 + 2] * 2 + d[p1 + 2] + d[p2 + 2] + d[p3 + 2]) * inv5;
    }

    // Основная внутренняя часть строки (без проверок границ)
    const xEnd = n - 2;
    for (let x = 2; x < xEnd; x++) {
      const di = dRow + (x << 2);
      bi = bRow + x * 3;
      b[bi]     = (d[di - 8] + d[di - 4] + d[di]     + d[di + 4] + d[di + 8])  * inv5;
      b[bi + 1] = (d[di - 7] + d[di - 3] + d[di + 1] + d[di + 5] + d[di + 9])  * inv5;
      b[bi + 2] = (d[di - 6] + d[di - 2] + d[di + 2] + d[di + 6] + d[di + 10]) * inv5;
    }

    // Правый край (x = n-2, n-1)
    if (n > 2) {
      const xM2 = n - 2;
      const di = dRow + (xM2 << 2);
      const dm2 = xM2 >= 2 ? di - 8 : d0;
      const dm1 = xM2 >= 1 ? di - 4 : d0;
      bi = bRow + xM2 * 3;
      b[bi]     = (d[dm2]     + d[dm1]     + d[di]     + d[dLast]     * 2) * inv5;
      b[bi + 1] = (d[dm2 + 1] + d[dm1 + 1] + d[di + 1] + d[dLast + 1] * 2) * inv5;
      b[bi + 2] = (d[dm2 + 2] + d[dm1 + 2] + d[di + 2] + d[dLast + 2] * 2) * inv5;

      const dlM2 = lastX >= 2 ? dLast - 8 : d0;
      const dlM1 = lastX >= 1 ? dLast - 4 : d0;
      bi = bRow + lastX * 3;
      b[bi]     = (d[dlM2]     + d[dlM1]     + d[dLast]     * 3) * inv5;
      b[bi + 1] = (d[dlM2 + 1] + d[dlM1 + 1] + d[dLast + 1] * 3) * inv5;
      b[bi + 2] = (d[dlM2 + 2] + d[dlM1 + 2] + d[dLast + 2] * 3) * inv5;
    }
  }

  // Проход 2: вертикальное 5-точечное боксовое размытие построчно + нерезкая маска сразу в d (0 третьих буферов!)
  const lastY = n - 1;
  for (let y = 0; y < n; y++) {
    const r0 = (y >= 2 ? y - 2 : 0) * row3;
    const r1 = (y >= 1 ? y - 1 : 0) * row3;
    const r2 = y * row3;
    const r3 = (y + 1 <= lastY ? y + 1 : lastY) * row3;
    const r4 = (y + 2 <= lastY ? y + 2 : lastY) * row3;
    let di = (y * n) << 2;
    for (let x3 = 0; x3 < row3; x3 += 3, di += 4) {
      const c0 = (b[r0 + x3]     + b[r1 + x3]     + b[r2 + x3]     + b[r3 + x3]     + b[r4 + x3])     * inv5;
      const c1 = (b[r0 + x3 + 1] + b[r1 + x3 + 1] + b[r2 + x3 + 1] + b[r3 + x3 + 1] + b[r4 + x3 + 1]) * inv5;
      const c2 = (b[r0 + x3 + 2] + b[r1 + x3 + 2] + b[r2 + x3 + 2] + b[r3 + x3 + 2] + b[r4 + x3 + 2]) * inv5;
      const a0 = d[di], a1 = d[di + 1], a2 = d[di + 2];
      const v0 = a0 + amount * (a0 - c0);
      const v1 = a1 + amount * (a1 - c1);
      const v2 = a2 + amount * (a2 - c2);
      d[di]     = v0 < 0 ? 0 : (v0 > 255 ? 255 : v0);
      d[di + 1] = v1 < 0 ? 0 : (v1 > 255 ? 255 : v1);
      d[di + 2] = v2 < 0 ? 0 : (v2 > 255 ? 255 : v2);
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Живописное зерно в режиме «перекрытие»; tx, ty — номер тайла z=9 (мировая привязка). */
export function applyPaintDetail(ctx, n, tx, ty, strength = DETAIL_STRENGTH) {
  if (!detailTex) return;
  const t = detailTex;
  const img = ctx.getImageData(0, 0, n, n);
  const d = img.data;
  const wx0 = tx * n, wy0 = ty * n;
  const inv255 = 1 / 255;
  for (let y = 0; y < n; y++) {
    const wy = wy0 + y;
    const row1 = (wy & N_MASK) * N;
    const wy029 = wy * 0.29;
    const wy061 = wy * 0.61;
    let i = (y * n) << 2;
    for (let x = 0; x < n; x++, i += 4) {
      const wx = wx0 + x;
      const g1 = (t[row1 + (wx & N_MASK)] - 128) * INV_128;
      const u = Math.floor(wx * 0.61 + wy029);
      const v = Math.floor(wy061 - wx * 0.29);
      const g2 = (t[((v & N_MASK) * N) + (u & N_MASK)] - 128) * INV_128;
      const g = (g1 * 0.72 + g2 * 0.48) * 0.86;
      const o = 0.5 + (g > 1 ? 1 : (g < -1 ? -1 : g)) * 0.5;
      const twoO = 2 * o;
      const two1mO = 2 * (1 - o);

      let bv = d[i] * inv255;
      let res = bv < 0.5 ? bv * twoO : 1 - (1 - bv) * two1mO;
      d[i] = (bv + (res - bv) * strength) * 255;

      bv = d[i + 1] * inv255;
      res = bv < 0.5 ? bv * twoO : 1 - (1 - bv) * two1mO;
      d[i + 1] = (bv + (res - bv) * strength) * 255;

      bv = d[i + 2] * inv255;
      res = bv < 0.5 ? bv * twoO : 1 - (1 - bv) * two1mO;
      d[i + 2] = (bv + (res - bv) * strength) * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
