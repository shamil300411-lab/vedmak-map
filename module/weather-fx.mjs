/**
 * weather-fx.mjs — Полностью аппаратный GPU WebGL-движок атмосферы и течений рек (MapLibre GL Custom Layers):
 *  - Ноль 2D Canvas в рендер-цикле и 0 пауз при перетаскивании, зуме или flyTo!
 *  - Слой 1 (`vm-gpu-river-fx`, под штампами городов и мостов): статический GPU-меш русел рек в Web Mercator +
 *    фрагментный шейдер многоструйного акварельного течения от истока к устью (1 draw call на весь Континент!).
 *  - Слой 2 (`vm-gpu-atmo-fx`, над картой и под Туманом войны):
 *      • Органичные предзапечённые FBM-облака с 3D-параллаксом (СЗ-подсветка + ЮВ-тень) и плавным сдвигом над землёй;
 *      • Мерцающие ночные огни крупных городов (аддитивный WebGL-блендинг, жёстко приклеены к городам в Mercator);
 *      • Поднимающийся дым и искры очагов угроз (100% вершинный шейдер в Mercator — 0 лага при панорамировании);
 *      • Погодные частицы (дождь, гроза, снег, метель, осенняя листва) и гряды FBM-тумана целиком на GPU.
 */

import { MOD_PATH, getViewPrefs, vedmakWeather } from "./store.mjs";
import { getStoreRevision } from "./store-core.mjs";
import { resolveEffectiveAtmosphere } from "./atmosphere.mjs";
import { getAllVisiblePlaces, probeLandFast } from "./places.mjs";
import { getVisibleHazards } from "./hazards.mjs";
import { getVisibleRivers, isPointInCanonLake, CANON_LAKES } from "./rivers.mjs";
import { getVisibleBridges } from "./roads.mjs";
import { fetchCachedBitmap } from "./asset-cache.mjs";

const TAU = Math.PI * 2;
const Z8_WORLD_PX = 512 * 256; // 131072 px на уровне z=8 (1-в-1 с terrain-worker.mjs)
const DEG2RAD = Math.PI / 180;

function lngToMercX(lng) {
  return (lng + 180) / 360;
}

function latToMercY(lat) {
  const cl = Math.max(-85.051129, Math.min(85.051129, lat)) * DEG2RAD;
  return (1 - Math.log(Math.tan(Math.PI * 0.25 + cl * 0.5)) / Math.PI) * 0.5;
}

/* ===================== ДЕТЕРМИНИРОВАННЫЙ FBM-ШУМ ДЛЯ АТЛАСА ОБЛАКОВ И ТУМАНА ===================== */

function hash2i(ix, iy, seed) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function vnoise2(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2i(ix, iy, seed);
  const n10 = hash2i(ix + 1, iy, seed);
  const n01 = hash2i(ix, iy + 1, seed);
  const n11 = hash2i(ix + 1, iy + 1, seed);
  const a = n00 + (n10 - n00) * sx;
  const b = n01 + (n11 - n01) * sx;
  return a + (b - a) * sy;
}

function fbm2(x, y, seed) {
  let val = 0, amp = 0.50, freq = 1.0;
  for (let o = 0; o < 4; o++) {
    val += vnoise2(x * freq, y * freq, seed + o * 131) * amp;
    freq *= 2.04;
    amp *= 0.50;
  }
  return val;
}

function smoothstep(e0, e1, x) {
  let t = (x - e0) / (e1 - e0);
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/**
 * Запекает 4 пары органичных FBM-облаков (тень + объёмное СЗ-освещённое облако) и 2 гряды тумана
 * в единый RGBA-атлас 1024×512 (основной путь — предзапечённый lossless `assets/textures/weather_atlas.webp`
 * из IDB-кэша с фоновым декодированием за ~1 мс; процедурная генерация оставлена как мгновенный fallback).
 */
let sharedAtlasCanvas = null;
let prebakedAtlasBmp = null;
let prebakedAtlasPromise = null;
let prebakedAtlasFailed = false;
const WEATHER_ATLAS_URL = `${MOD_PATH}/assets/textures/weather_atlas.webp?v=1`;
const ATLAS_W = 1024;
const ATLAS_H = 512;

function preloadWeatherAtlasBitmap() {
  if (prebakedAtlasBmp) return Promise.resolve(prebakedAtlasBmp);
  if (prebakedAtlasFailed) return Promise.resolve(null);
  if (prebakedAtlasPromise) return prebakedAtlasPromise;
  prebakedAtlasPromise = fetchCachedBitmap(WEATHER_ATLAS_URL, {
    priority: "high",
    bitmapOptions: { premultiplyAlpha: "premultiply" }
  })
    .then(bmp => {
      if (bmp) {
        prebakedAtlasBmp = bmp;
        return bmp;
      }
      prebakedAtlasFailed = true;
      return null;
    })
    .catch(() => {
      prebakedAtlasFailed = true;
      return null;
    });
  return prebakedAtlasPromise;
}

function uploadAtlasSourceToGl(gl, atlasTex, source) {
  const isBmp = typeof ImageBitmap !== "undefined" && source instanceof ImageBitmap;
  gl.bindTexture(gl.TEXTURE_2D, atlasTex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !isBmp);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

// Прямоугольники UV внутри атласа 1024×512 (с внутренним отступом 2px от краёв ячеек для чистого bilinear)
const ATLAS_UV = {
  shadows: [
    [2 / ATLAS_W, 2 / ATLAS_H, 226 / ATLAS_W, 146 / ATLAS_H],
    [242 / ATLAS_W, 2 / ATLAS_H, 466 / ATLAS_W, 146 / ATLAS_H],
    [482 / ATLAS_W, 2 / ATLAS_H, 706 / ATLAS_W, 146 / ATLAS_H],
    [722 / ATLAS_W, 2 / ATLAS_H, 946 / ATLAS_W, 146 / ATLAS_H]
  ],
  wisps: [
    [2 / ATLAS_W, 162 / ATLAS_H, 226 / ATLAS_W, 306 / ATLAS_H],
    [242 / ATLAS_W, 162 / ATLAS_H, 466 / ATLAS_W, 306 / ATLAS_H],
    [482 / ATLAS_W, 162 / ATLAS_H, 706 / ATLAS_W, 306 / ATLAS_H],
    [722 / ATLAS_W, 162 / ATLAS_H, 946 / ATLAS_W, 306 / ATLAS_H]
  ],
  fogs: [
    [2 / ATLAS_W, 322 / ATLAS_H, 226 / ATLAS_W, 418 / ATLAS_H],
    [242 / ATLAS_W, 322 / ATLAS_H, 466 / ATLAS_W, 418 / ATLAS_H]
  ]
};

function bakeCloudPairIntoAtlas(ctx, seed, ox, oyShadow, oyWisp, w = 224, h = 144) {
  const field = new Float32Array(w * h);
  const lobeCount = 6 + (seed % 3);
  const lobes = [];
  for (let i = 0; i < lobeCount; i++) {
    const r0 = hash2i(i, 1, seed * 17 + 5);
    const r1 = hash2i(i, 2, seed * 23 + 11);
    const r2 = hash2i(i, 3, seed * 31 + 19);
    const r3 = hash2i(i, 4, seed * 41 + 29);
    const t = lobeCount > 1 ? i / (lobeCount - 1) : 0.5;
    const lx = 0.22 + t * 0.56 + (r0 - 0.5) * 0.14;
    const ly = 0.44 + Math.sin(t * Math.PI * 1.4 + seed) * 0.12 + (r1 - 0.5) * 0.18;
    const rx = 0.14 + r2 * 0.15;
    const ry = 0.15 + r3 * 0.15;
    const wt = 0.65 + (1 - Math.abs(t - 0.48) * 1.4) * 0.42;
    lobes.push({ lx, ly, rx, ry, wt });
  }

  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    const ey = smoothstep(0.0, 0.16, ny) * smoothstep(0.0, 0.16, 1.0 - ny);
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);
      const ex = smoothstep(0.0, 0.14, nx) * smoothstep(0.0, 0.14, 1.0 - nx);
      const border = ex * ey;
      if (border <= 0.001) continue;
      const wx = (fbm2(nx * 3.8 + 1.7, ny * 2.9 + 0.4, seed + 19) - 0.5) * 0.22;
      const wy = (fbm2(nx * 3.8 + 7.3, ny * 2.9 + 4.1, seed + 53) - 0.5) * 0.22;
      const px = nx + wx;
      const py = ny + wy;
      let base = 0;
      for (let i = 0; i < lobes.length; i++) {
        const lb = lobes[i];
        const dx = (px - lb.lx) / lb.rx;
        const dy = (py - lb.ly) / lb.ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.35) {
          const v = Math.max(0, 1.0 - d2 / 1.35);
          const s = v * v * lb.wt;
          if (s > base) base = base + (s - base) * 0.78;
          else base += s * 0.22;
        }
      }
      if (base <= 0.01) continue;
      const nBillow = fbm2(nx * 6.2 + wx * 2.2, ny * 4.8 + wy * 2.2, seed + 97);
      const nWisp = fbm2(nx * 12.5 - ny * 3.5, ny * 9.5 + nx * 2.0, seed + 173);
      const raw = base * (0.58 + nBillow * 0.78) + (nWisp - 0.46) * 0.26 * base;
      field[row + x] = smoothstep(0.16, 0.86, raw) * border;
    }
  }

  const shImg = ctx.createImageData(w, h);
  const shD = shImg.data;
  const wiImg = ctx.createImageData(w, h);
  const wiD = wiImg.data;

  for (let y = 0; y < h; y++) {
    const yUp = y > 2 ? y - 2 : 0;
    const yDn = y < h - 3 ? y + 2 : h - 1;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const d = field[row + x];
      if (d <= 0.004) continue;
      const idx = (row + x) << 2;
      const shA = Math.min(255, Math.round(Math.pow(d, 0.88) * 235));
      shD[idx] = 9; shD[idx + 1] = 16; shD[idx + 2] = 25; shD[idx + 3] = shA;

      const xLt = x > 2 ? x - 2 : 0;
      const xRt = x < w - 3 ? x + 2 : w - 1;
      const gx = field[row + xRt] - field[row + xLt];
      const gy = field[yDn * w + x] - field[yUp * w + x];
      const lit = Math.max(0, Math.min(1, 0.56 + (-gx - gy) * 1.9 + d * 0.24));
      wiD[idx] = Math.round(142 + lit * 94);
      wiD[idx + 1] = Math.round(156 + lit * 84);
      wiD[idx + 2] = Math.round(170 + lit * 72);
      wiD[idx + 3] = Math.min(255, Math.round(Math.pow(d, 0.92) * 215));
    }
  }
  ctx.putImageData(shImg, ox, oyShadow);
  ctx.putImageData(wiImg, ox, oyWisp);
}

function bakeFogIntoAtlas(ctx, seed, ox, oy, w = 224, h = 96) {
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let y = 0; y < h; y++) {
    const ny = y / (h - 1);
    const vy = Math.sin(ny * Math.PI);
    const envY = vy * vy;
    for (let x = 0; x < w; x++) {
      const nx = x / (w - 1);
      const envX = smoothstep(0.0, 0.22, nx) * smoothstep(0.0, 0.22, 1.0 - nx);
      const n1 = fbm2(nx * 4.5, ny * 3.2, seed);
      const n2 = fbm2(nx * 10.0 + 3.1, ny * 6.5, seed + 61);
      const a = smoothstep(0.28, 0.82, (n1 * 0.72 + n2 * 0.28) * envX * envY * 1.45);
      if (a <= 0.004) continue;
      const idx = (y * w + x) << 2;
      d[idx] = 198; d[idx + 1] = 210; d[idx + 2] = 218; d[idx + 3] = Math.round(a * 170);
    }
  }
  ctx.putImageData(img, ox, oy);
}

function getSharedAtlasCanvas() {
  if (sharedAtlasCanvas) return sharedAtlasCanvas;
  const cv = document.createElement("canvas");
  cv.width = ATLAS_W;
  cv.height = ATLAS_H;
  const g = cv.getContext("2d");
  const cloudSeeds = [101, 233, 389, 547];
  for (let i = 0; i < cloudSeeds.length; i++) {
    bakeCloudPairIntoAtlas(g, cloudSeeds[i], 2 + i * 240, 2, 162, 224, 144);
  }
  bakeFogIntoAtlas(g, 701, 2, 322, 224, 96);
  bakeFogIntoAtlas(g, 863, 242, 322, 224, 96);
  sharedAtlasCanvas = cv;
  return cv;
}

/* ===================== WEBGL УТИЛИТЫ И ШЕЙДЕРЫ ===================== */

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    gl.deleteShader(sh);
    throw new Error(`vedmak-map GPU shader compile error: ${log}`);
  }
  return sh;
}

function createProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(prog);
    gl.deleteProgram(prog);
    throw new Error(`vedmak-map GPU program link error: ${log}`);
  }
  return prog;
}

function extractMatrix(args) {
  return args?.defaultProjectionData?.mainMatrix ?? args;
}

function isWebGL2(gl) {
  return typeof WebGL2RenderingContext !== "undefined" && gl instanceof WebGL2RenderingContext;
}

/* ---- 1. Шейдер живого многоструйного течения рек (Web Mercator -> GPU) ---- */
const RIVER_VS = `
precision highp float;
attribute vec2 a_center;
attribute vec2 a_norm;
attribute float a_side;
attribute vec4 a_meta; // x: sZ8, y: totalZ8, z: wScale, w: seed

uniform mat4 u_matrix;
uniform float u_zoom;

varying float v_s;
varying float v_total;
varying float v_across;
varying float v_wScale;
varying float v_seed;

void main() {
  float mercPerPx = 1.0 / (512.0 * pow(2.0, u_zoom));
  float worldHalfW = max(1.0, a_meta.z * 7.6) / 131072.0;
  float halfW = max(worldHalfW, mercPerPx * 2.5);
  vec2 pos = a_center + a_norm * (a_side * halfW);
  gl_Position = u_matrix * vec4(pos, 0.0, 1.0);
  v_s = a_meta.x;
  v_total = a_meta.y;
  v_across = a_side;
  v_wScale = a_meta.z;
  v_seed = a_meta.w;
}
`;

const RIVER_FS = `
precision highp float;
uniform float u_time;
uniform float u_zoom;
uniform float u_nightDim;
uniform float u_duskMix;

varying float v_s;
varying float v_total;
varying float v_across;
varying float v_wScale;
varying float v_seed;

void main() {
  float zFade = clamp((u_zoom - 5.45) / 1.15, 0.0, 1.0);
  if (zFade <= 0.004) discard;

  // Мягкое затухание у мостов, озёр, истоков и устьев + мягкий край берега
  float endFade = smoothstep(0.0, 14.0, min(v_s, v_total - v_s));
  float bankFade = 1.0 - smoothstep(0.64, 1.0, abs(v_across));
  float env = zFade * u_nightDim * endFade * bankFade;
  if (env <= 0.004) discard;

  float wSc = clamp(v_wScale, 0.55, 1.45);
  float spacing = 36.0 * (0.90 + 0.24 * wSc);
  float baseSpeed = 16.5 * (0.86 + 0.28 / max(0.65, wSc));

  // На широких реках при приближении проявляются 2–3 переплетающиеся струи
  float sideWeight = smoothstep(6.2, 7.1, u_zoom) * smoothstep(0.68, 1.02, wSc);
  float outerWeight = smoothstep(7.2, 8.0, u_zoom) * smoothstep(0.85, 1.22, wSc);

  vec3 colTrough = vec3(0.031, 0.086, 0.133);
  vec3 colStream = vec3(0.455, 0.714, 0.816);
  vec3 colCrest  = mix(vec3(0.769, 0.910, 0.965), vec3(0.886, 0.839, 0.800), u_duskMix);

  vec3 accumCol = vec3(0.0);
  float accumA = 0.0;

  for (int i = 0; i < 3; i++) {
    float lane = (i == 0) ? 0.0 : ((i == 1) ? -0.46 : 0.46);
    float wLane = (i == 0) ? 1.0 : ((i == 1) ? sideWeight : max(sideWeight * 0.85, outerWeight));
    if (wLane <= 0.01) continue;

    float stSeed = v_seed + float(i) * 193.0;
    float spd = baseSpeed * (1.0 - abs(lane) * 0.14);
    float posAlong = v_s - u_time * spd + mod(stSeed, 137.0) * 1.9;
    float cell = floor(posAlong / spacing);
    float u = fract(posAlong / spacing);

    // Плавный каплевидный импульс течения (хвост -> тело -> передний гребень)
    float bodyPulse = smoothstep(0.08, 0.56, u) * smoothstep(0.96, 0.70, u);
    if (bodyPulse <= 0.005) continue;

    float meander = lane + sin(v_s * 0.085 + stSeed * 0.21) * 0.14;
    float dy = v_across - meander;
    float invSig = (i == 0) ? 5.0 : 5.8;

    float shimmer = 0.56 + 0.44 * sin(u_time * 1.45 + cell * 2.31 + stSeed * 0.37);
    float aBase = env * wLane * shimmer * bodyPulse;

    // 1. Тёмная ложбинка волны (смещена на +0.11 к ЮВ)
    float dySh = dy - 0.11;
    float aTrough = exp(-dySh * dySh * (invSig * invSig * 0.65)) * 0.19 * aBase;
    // 2. Акварельная бирюзовая струя
    float aStream = exp(-dy * dy * (invSig * invSig)) * 0.28 * aBase;
    // 3. Мерцающий гребень на передней части струи
    float crestMask = smoothstep(0.32, 0.72, u) * smoothstep(0.95, 0.76, u);
    float aCrest = exp(-dy * dy * (invSig * invSig * 2.1)) * 0.35 * aBase * crestMask;

    accumCol += colTrough * aTrough + colStream * aStream + colCrest * aCrest;
    accumA += aTrough + aStream + aCrest;
  }

  float finalA = clamp(accumA, 0.0, 0.62);
  if (finalA <= 0.004) discard;
  vec3 finalRgb = accumCol / max(0.0001, accumA);
  gl_FragColor = vec4(finalRgb * finalA, finalA);
}
`;

/* ---- 1b. Шейдер деликатных солнечных и лунных бликов на озёрах и бухтах ---- */
const LAKE_GLINT_VS = `
precision highp float;
attribute vec2 a_pos;
attribute vec2 a_local;
attribute vec2 a_meta; // x: 1.0 = каноническое озеро, 0.0 = мягкая бухта; y: seed

uniform mat4 u_matrix;

varying vec2 v_merc;
varying vec2 v_local;
varying vec2 v_meta;

void main() {
  gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
  v_merc = a_pos;
  v_local = a_local;
  v_meta = a_meta;
}
`;

const LAKE_GLINT_FS = `
precision highp float;
uniform float u_time;
uniform float u_zoom;
uniform float u_glintVis;
uniform vec3 u_glintColor;

varying vec2 v_merc;
varying vec2 v_local;
varying vec2 v_meta;

void main() {
  float zFade = smoothstep(5.85, 7.35, u_zoom);
  if (zFade <= 0.004 || u_glintVis <= 0.004) discard;

  float r = length(v_local);
  float rNorm = r;
  if (v_meta.x > 0.5 && r > 0.0001) {
    float th = atan(v_local.y, v_local.x);
    float modR = 1.0 + 0.16 * sin(3.0 * th + 0.7) + 0.10 * cos(5.0 * th - 0.4);
    rNorm = r / max(0.4, modR);
  }
  float shoreMask = 1.0 - smoothstep(0.42, 0.88, rNorm);
  if (shoreMask <= 0.004) discard;

  // Мировые координаты мелкой ряби (неортогональные волны — никакой регулярной «сетки»!)
  vec2 wp = v_merc * 26000.0;
  float ph1 = sin(wp.x * 0.27 + wp.y * 0.13 + u_time * 0.32 + v_meta.y);
  float ph2 = cos(wp.x * 0.19 - wp.y * 0.23 - u_time * 0.28 + v_meta.y * 1.4);
  // Мягкие горизонтальные ленты солнечного отблеска с органичным фазовым сдвигом
  float r1 = sin(wp.y * 2.15 + ph1 * 2.6 + wp.x * 0.11 - u_time * 0.72);
  float r2 = sin(wp.y * 3.47 - ph2 * 2.2 - wp.x * 0.17 + u_time * 0.54 + v_meta.y * 2.3);
  float r3 = sin(wp.y * 1.31 + wp.x * 0.29 + ph1 * 1.4 + u_time * 0.39);
  float ribbon = smoothstep(0.62, 0.98, r1 * 0.48 + r2 * 0.34 + r3 * 0.18);

  // Продольная модуляция длины блика вдоль волн (разбивает ленты на тонкие живые штрихи воды)
  float dash = smoothstep(0.18, 0.88,
    0.50 + 0.30 * sin(wp.x * 0.73 + ph2 * 2.4 + u_time * 0.41 + v_meta.y)
         + 0.20 * sin(wp.x * 1.63 - wp.y * 0.37 - u_time * 0.63)
  );
  // Крупные плавные пятна тихой и блестящей воды
  float patchMask = smoothstep(0.12, 0.92,
    0.50 + 0.32 * sin(wp.x * 0.09 + wp.y * 0.08 + u_time * 0.18 + v_meta.y)
         + 0.18 * cos(wp.x * 0.15 - wp.y * 0.12 - u_time * 0.14)
  );
  float sheen = clamp(ribbon * dash * 0.21 * patchMask * shoreMask * zFade * u_glintVis, 0.0, 0.18);
  if (sheen <= 0.004) discard;

  gl_FragColor = vec4(u_glintColor * sheen, sheen);
}
`;

// 7 тихих прибрежных бухт для тонких водных бликов в дополнение к 15 каноническим озёрам
const SCENIC_COVE_GLINTS = [
  [-5.98,   9.52, 0.24, 0.15, -14], // Бухта Новиграда
  [-8.48,   3.30, 0.22, 0.14,  18], // Фьорд Каэр Трольде (Скеллиге)
  [-4.92,   4.18, 0.22, 0.14, -22], // Залив Цинтры
  [-6.88,   6.72, 0.20, 0.13,  12], // Бухта Цидариса
  [-2.35, -10.82, 0.26, 0.16, -10], // Залив устья Альбы (Нильфгаард)
  [-4.72, -15.52, 0.24, 0.15,  16], // Лагуна Гавани Ханну
  [-3.90, -17.32, 0.28, 0.16, -14]  // Залив Столицы Офира
];

function buildLakeGlintVertexData() {
  const items = [];
  for (let i = 0; i < CANON_LAKES.length; i++) {
    const lk = CANON_LAKES[i];
    items.push({ cx: lk.cx, cy: lk.cy, rx: lk.rx, ry: lk.ry, ca: lk.ca, sa: lk.sa, shape: 1.0, seed: i * 1.93 + 0.7 });
  }
  for (let i = 0; i < SCENIC_COVE_GLINTS.length; i++) {
    const [cx, cy, rx, ry, angDeg] = SCENIC_COVE_GLINTS[i];
    const rad = (angDeg * Math.PI) / 180;
    items.push({ cx, cy, rx, ry, ca: Math.cos(rad), sa: Math.sin(rad), shape: 0.0, seed: 30.0 + i * 2.37 });
  }
  // 6 вершин × 6 float: mx, my, u, v, shape, seed
  const out = new Float32Array(items.length * 6 * 6);
  const corners = [
    [-1.28, -1.28], [1.28, -1.28], [1.28, 1.28],
    [-1.28, -1.28], [1.28, 1.28], [-1.28, 1.28]
  ];
  let p = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    for (let k = 0; k < 6; k++) {
      const u = corners[k][0], v = corners[k][1];
      const lx = u * it.rx, ly = v * it.ry;
      const lng = it.cx + lx * it.ca - ly * it.sa;
      const lat = it.cy + lx * it.sa + ly * it.ca;
      out[p++] = lngToMercX(lng);
      out[p++] = latToMercY(lat);
      out[p++] = u;
      out[p++] = v;
      out[p++] = it.shape;
      out[p++] = it.seed;
    }
  }
  return out;
}

const GLINT_WEATHER_DIM = {
  clear: 1.0, leaves: 0.92, wind: 0.78, cloudy: 0.48,
  snow: 0.36, drizzle: 0.28, fog: 0.16, rain: 0.14, storm: 0.08, blizzard: 0.05
};

/* ---- 2. Шейдер атласа облаков (тени + высотные гряды) и тумана ---- */
const ATLAS_VS = `
precision highp float;
attribute vec2 a_pos; // клип-координаты [-1..+1]
attribute vec2 a_uv;
attribute float a_alpha;

varying vec2 v_uv;
varying float v_alpha;

void main() {
  gl_Position = vec4(a_pos, 0.0, 1.0);
  v_uv = a_uv;
  v_alpha = a_alpha;
}
`;

const ATLAS_FS = `
precision mediump float;
uniform sampler2D u_tex;

varying vec2 v_uv;
varying float v_alpha;

void main() {
  vec4 tex = texture2D(u_tex, v_uv);
  float a = tex.a * v_alpha;
  if (a <= 0.002) discard;
  // Текстура загружена с UNPACK_PREMULTIPLY_ALPHA_WEBGL = true -> tex.rgb уже premultiplied!
  gl_FragColor = vec4(tex.rgb * v_alpha, a);
}
`;

/* ---- 3. Шейдер ночных огней крупных городов (Web Mercator -> GPU Additive) ---- */
const LANTERN_VS = `
precision highp float;
attribute vec2 a_merc;
attribute vec2 a_corner;
attribute float a_seed;

uniform mat4 u_matrix;
uniform vec2 u_viewport;
uniform float u_time;
uniform float u_radius;
uniform float u_intensity;

varying vec2 v_uv;
varying float v_alpha;

void main() {
  vec4 clip = u_matrix * vec4(a_merc, 0.0, 1.0);
  vec2 pxOff = a_corner * u_radius + vec2(0.0, 4.0);
  clip.xy += (pxOff * 2.0 / u_viewport) * clip.w;
  gl_Position = clip;
  v_uv = a_corner;
  float flick = 0.85 + 0.15 * sin(u_time * 3.1 + a_seed);
  v_alpha = u_intensity * flick;
}
`;

const LANTERN_FS = `
precision mediump float;
varying vec2 v_uv;
varying float v_alpha;

void main() {
  float r = length(v_uv);
  if (r >= 1.0) discard;
  float core = exp(-r * r * 5.2);
  float halo = pow(max(0.0, 1.0 - r), 2.15);
  vec3 col = mix(vec3(0.92, 0.55, 0.20), vec3(1.0, 0.82, 0.48), core);
  float a = (halo * 0.58 + core * 0.52) * v_alpha;
  gl_FragColor = vec4(col * a, a);
}
`;

/* ---- 4. Шейдер дыма и искр активных очагов угроз (Web Mercator -> GPU) ---- */
const HAZARD_VS = `
precision highp float;
attribute vec2 a_merc;
attribute vec2 a_corner;
attribute vec3 a_meta; // x: layerIdx (0..2 smoke, 3 spark), y: seed, z: kind (0 smoke, 1 spark)

uniform mat4 u_matrix;
uniform vec2 u_viewport;
uniform float u_time;

varying vec2 v_uv;
varying float v_alpha;
varying float v_isSpark;

void main() {
  float idx = a_meta.x;
  float seed = a_meta.y;
  float isSpark = a_meta.z;
  float life = fract(u_time * 0.34 + idx * 0.33 + seed);
  float swayX = sin(life * 5.0 + idx) * 4.5;
  float riseY = life * 16.0;
  float rad = isSpark > 0.5 ? 2.2 : (4.0 + life * 10.0);

  vec4 clip = u_matrix * vec4(a_merc, 0.0, 1.0);
  vec2 pxOff = vec2(swayX, riseY) + a_corner * rad;
  if (isSpark > 0.5) pxOff += vec2(1.0, -1.0);
  clip.xy += (pxOff * 2.0 / u_viewport) * clip.w;
  gl_Position = clip;

  v_uv = a_corner;
  v_isSpark = isSpark;
  v_alpha = isSpark > 0.5
    ? (life < 0.7 ? (0.7 - life) * 0.95 : 0.0)
    : (1.0 - life) * 0.30;
}
`;

const HAZARD_FS = `
precision mediump float;
varying vec2 v_uv;
varying float v_alpha;
varying float v_isSpark;

void main() {
  if (v_alpha <= 0.004) discard;
  float r = length(v_uv);
  if (r >= 1.0) discard;
  if (v_isSpark > 0.5) {
    float g = smoothstep(1.0, 0.1, r);
    float a = g * v_alpha;
    gl_FragColor = vec4(vec3(0.96, 0.57, 0.27) * a, a);
  } else {
    float p = pow(max(0.0, 1.0 - r), 1.65);
    float a = p * v_alpha;
    gl_FragColor = vec4(vec3(0.15, 0.11, 0.10) * a, a);
  }
}
`;

/* ---- 5. Процедурный GPU-шейдер погодных частиц (дождь / снег / осенние листья) ---- */
const PARTICLE_VS = `
precision highp float;
attribute vec2 a_corner;
attribute vec4 a_seed; // x: x0, y: y0, z: scale, w: phase

uniform vec2 u_viewport;
uniform float u_time;
uniform float u_mode;  // 1 = rain, 2 = snow, 3 = leaves
uniform vec2 u_vel;    // (vx, vy) в долях экрана/сек

varying vec2 v_uv;
varying float v_mode;

void main() {
  float s = a_seed.z;
  float ph = a_seed.w;
  float sway = (u_mode > 1.5)
    ? -cos(u_time * (u_mode > 2.5 ? 1.5 : 1.0) + ph) * (u_mode > 2.5 ? 0.016 : 0.015)
    : 0.0;

  float nx = fract(a_seed.x + u_vel.x * s * u_time + sway + 10.0);
  float ny = fract(a_seed.y + u_vel.y * s * u_time + 10.0);
  // Экранные координаты [0..1] -> клип [-1..+1], Y направлен вниз для падения
  vec2 centerClip = vec2(nx * 2.0 - 1.0, 1.0 - ny * 2.0);

  vec2 localPx;
  if (u_mode < 1.5) {
    // Наклонная дождевая струйка
    float len = 10.5 * s;
    float wid = 1.15;
    vec2 dir = normalize(vec2(3.2, -9.5)); // в clip Y+ вверх -> падение вправо-вниз
    vec2 perp = vec2(-dir.y, dir.x);
    localPx = dir * (a_corner.y * len * 0.5) + perp * (a_corner.x * wid);
  } else if (u_mode < 2.5) {
    // Снежинка
    float rad = 1.6 + s * 1.3;
    localPx = a_corner * rad;
  } else {
    // Вращающийся осенний лист
    float ang = u_time * 1.4 + ph;
    float ca = cos(ang), sa = sin(ang);
    vec2 base = vec2(a_corner.x * 2.7, a_corner.y * 1.35);
    localPx = vec2(base.x * ca - base.y * sa, base.x * sa + base.y * ca);
  }

  vec2 posClip = centerClip + (localPx * 2.0 / u_viewport);
  gl_Position = vec4(posClip, 0.0, 1.0);
  v_uv = a_corner;
  v_mode = u_mode;
}
`;

const PARTICLE_FS = `
precision mediump float;
uniform vec4 u_color;

varying vec2 v_uv;
varying float v_mode;

void main() {
  float a = 0.0;
  if (v_mode < 1.5) {
    // Мягкая сглаженная полоска дождя с заострёнными концами
    float across = 1.0 - smoothstep(0.25, 1.0, abs(v_uv.x));
    float along  = smoothstep(-1.0, -0.35, v_uv.y) * smoothstep(1.0, 0.25, v_uv.y);
    a = across * along * u_color.a;
  } else if (v_mode < 2.5) {
    // Мягкий пушистый диск снежинки
    float r = length(v_uv);
    if (r >= 1.0) discard;
    a = smoothstep(1.0, 0.22, r) * u_color.a;
  } else {
    // Заострённый силуэт осеннего листа
    float edge = (1.0 - v_uv.x * v_uv.x) * 0.85;
    float shape = 1.0 - smoothstep(edge * 0.65, max(0.05, edge), abs(v_uv.y));
    a = shape * u_color.a;
  }
  if (a <= 0.004) discard;
  gl_FragColor = vec4(u_color.rgb * a, a);
}
`;

/* ===================== ПОСТРОЕНИЕ СТАТИЧЕСКИХ GPU-БУФЕРОВ ===================== */

function buildRiverVertexData(rivers, bridges, showRoads) {
  if (!rivers.length) return new Float32Array(0);

  // Маски мостов в Web Mercator (один раз при обновлении данных, 0 проекций на кадр!)
  const bridgeMasks = [];
  if (showRoads && bridges.length) {
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      const waterSpan8 = (br.rivW8 || 8) / Math.max(0.56, br.sinCross || 0.82);
      const roadHw8 = br.roadHalfW8 || 3.8;
      const hl8 = Math.max(waterSpan8 * 0.56 + roadHw8 * 0.50, 5.4);
      const radMerc = (Math.max(hl8, roadHw8 * 1.55) * 1.18 + 3.5) / Z8_WORLD_PX;
      bridgeMasks.push({
        x: lngToMercX(br.lng),
        y: latToMercY(br.lat),
        r2: radMerc * radMerc
      });
    }
  }

  const isBridgeMasked = (mx, my) => {
    for (let k = 0; k < bridgeMasks.length; k++) {
      const m = bridgeMasks[k];
      const dx = mx - m.x, dy = my - m.y;
      if (dx * dx + dy * dy <= m.r2) return true;
    }
    return false;
  };

  const maxSegMerc = 18.0 / Z8_WORLD_PX;
  const nearBridgeStepMerc = 5.5 / Z8_WORLD_PX;
  const minKeepMerc = 7.5 / Z8_WORLD_PX;
  const minChainMerc = 14.0 / Z8_WORLD_PX;

  const isNearBridge = (mx0, my0, mx1, my1) => {
    const midX = (mx0 + mx1) * 0.5, midY = (my0 + my1) * 0.5;
    for (let k = 0; k < bridgeMasks.length; k++) {
      const m = bridgeMasks[k];
      const dx = midX - m.x, dy = midY - m.y;
      if (dx * dx + dy * dy <= m.r2 * 16.0) return true;
    }
    return false;
  };

  const chains = [];
  let totalSegments = 0;

  // 2-проходное сглаживание Чайкина в Mercator: убирает угловатые изломы струй на крутых излучинах (как Лента в Брокилоне)
  const smoothMercChain = (flatPts, passes = 2) => {
    let cur = flatPts;
    for (let p = 0; p < passes; p++) {
      const n = cur.length >> 1;
      if (n < 3) break;
      const next = [cur[0], cur[1]];
      for (let k = 0; k < n - 1; k++) {
        const ax = cur[k * 2], ay = cur[k * 2 + 1];
        const bx = cur[(k + 1) * 2], by = cur[(k + 1) * 2 + 1];
        if (k > 0) next.push(ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25);
        if (k < n - 2) next.push(ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75);
      }
      next.push(cur[cur.length - 2], cur[cur.length - 1]);
      cur = next;
    }
    const nOut = cur.length >> 1;
    const newCum = new Array(nOut);
    newCum[0] = 0;
    let newTotal = 0;
    for (let k = 1; k < nOut; k++) {
      newTotal += Math.hypot(cur[k * 2] - cur[(k - 1) * 2], cur[k * 2 + 1] - cur[(k - 1) * 2 + 1]);
      newCum[k] = newTotal;
    }
    return { pts: cur, cum: newCum, total: newTotal };
  };

  for (let i = 0; i < rivers.length; i++) {
    const rv = rivers[i];
    const coords = rv.coords;
    if (!coords || coords.length < 2) continue;

    let pts = [];
    let cum = [0];
    let total = 0;
    let prevX = NaN, prevY = NaN;

    const flush = () => {
      const nRaw = pts.length >> 1;
      if (nRaw >= 2 && total >= minChainMerc) {
        const sm = nRaw >= 3 ? smoothMercChain(pts, 2) : { pts, cum, total };
        const nSm = sm.pts.length >> 1;
        chains.push({
          pts: sm.pts, cum: sm.cum, total: sm.total,
          wScale: rv.widthScale || 0.85,
          seed: (rv.seed || i * 37 + 11) & 1023
        });
        totalSegments += nSm - 1;
      }
      pts = [];
      cum = [0];
      total = 0;
      prevX = NaN;
      prevY = NaN;
    };

    const pushSample = (mx, my, forceKeep) => {
      if (isBridgeMasked(mx, my)) {
        flush();
        return;
      }
      if (pts.length > 0) {
        const d = Math.hypot(mx - prevX, my - prevY);
        if (!forceKeep && d < minKeepMerc) return;
        total += d;
        cum.push(total);
      }
      pts.push(mx, my);
      prevX = mx;
      prevY = my;
    };

    let lastValid = false;
    let lastMx = 0, lastMy = 0;

    for (let j = 0; j < coords.length; j++) {
      const pt = coords[j];
      if (isPointInCanonLake(pt[0], pt[1], 1.03) || probeLandFast(pt[0], pt[1]) < 0.48) {
        flush();
        lastValid = false;
        continue;
      }
      const mx = lngToMercX(pt[0]);
      const my = latToMercY(pt[1]);
      if (lastValid) {
        const segD = Math.hypot(mx - lastMx, my - lastMy);
        const stepLimit = isNearBridge(lastMx, lastMy, mx, my) ? nearBridgeStepMerc : maxSegMerc;
        if (segD > stepLimit) {
          const steps = Math.min(24, Math.ceil(segD / stepLimit));
          for (let s = 1; s < steps; s++) {
            const f = s / steps;
            pushSample(lastMx + (mx - lastMx) * f, lastMy + (my - lastMy) * f, false);
          }
        }
      }
      pushSample(mx, my, j === coords.length - 1);
      lastValid = true;
      lastMx = mx;
      lastMy = my;
    }
    flush();
  }

  if (!totalSegments) return new Float32Array(0);

  // 9 float на вершину: cx, cy, nx, ny, side, sZ8, totalZ8, wScale, seed
  // 6 вершин (2 треугольника) на каждый сегмент — 100% совместимость с WebGL1 и WebGL2 без лимита Uint16!
  const STRIDE = 9;
  const out = new Float32Array(totalSegments * 6 * STRIDE);
  let ptr = 0;

  const writeVert = (cx, cy, nx, ny, side, sZ8, totalZ8, wScale, seed) => {
    out[ptr++] = cx;
    out[ptr++] = cy;
    out[ptr++] = nx;
    out[ptr++] = ny;
    out[ptr++] = side;
    out[ptr++] = sZ8;
    out[ptr++] = totalZ8;
    out[ptr++] = wScale;
    out[ptr++] = seed;
  };

  for (let c = 0; c < chains.length; c++) {
    const ch = chains[c];
    const nPts = ch.pts.length >> 1;
    const totalZ8 = ch.total * Z8_WORLD_PX;
    const wScale = ch.wScale;
    const seed = ch.seed;

    // Сглаженные нормали на каждой вершине цепочки
    const norms = new Float32Array(nPts * 2);
    for (let i = 0; i < nPts; i++) {
      const i0 = i > 0 ? i - 1 : i;
      const i1 = i < nPts - 1 ? i + 1 : i;
      const dx = ch.pts[i1 * 2] - ch.pts[i0 * 2];
      const dy = ch.pts[i1 * 2 + 1] - ch.pts[i0 * 2 + 1];
      const inv = 1 / (Math.hypot(dx, dy) || 1);
      norms[i * 2] = -dy * inv;
      norms[i * 2 + 1] = dx * inv;
    }

    for (let i = 0; i < nPts - 1; i++) {
      const x0 = ch.pts[i * 2], y0 = ch.pts[i * 2 + 1];
      const x1 = ch.pts[(i + 1) * 2], y1 = ch.pts[(i + 1) * 2 + 1];
      const nx0 = norms[i * 2], ny0 = norms[i * 2 + 1];
      const nx1 = norms[(i + 1) * 2], ny1 = norms[(i + 1) * 2 + 1];
      const s0 = ch.cum[i] * Z8_WORLD_PX;
      const s1 = ch.cum[i + 1] * Z8_WORLD_PX;

      // Треугольник 1: (0,-1), (0,+1), (1,-1)
      writeVert(x0, y0, nx0, ny0, -1, s0, totalZ8, wScale, seed);
      writeVert(x0, y0, nx0, ny0,  1, s0, totalZ8, wScale, seed);
      writeVert(x1, y1, nx1, ny1, -1, s1, totalZ8, wScale, seed);
      // Треугольник 2: (0,+1), (1,+1), (1,-1)
      writeVert(x0, y0, nx0, ny0,  1, s0, totalZ8, wScale, seed);
      writeVert(x1, y1, nx1, ny1,  1, s1, totalZ8, wScale, seed);
      writeVert(x1, y1, nx1, ny1, -1, s1, totalZ8, wScale, seed);
    }
  }
  return out;
}

const QUAD_CORNERS = [
  [-1, -1], [1, -1], [1, 1],
  [-1, -1], [1, 1], [-1, 1]
];

function buildLanternVertexData(majorPlaces) {
  if (!majorPlaces.length) return new Float32Array(0);
  // 5 float: mx, my, cx, cy, seed
  const out = new Float32Array(majorPlaces.length * 6 * 5);
  let p = 0;
  for (let i = 0; i < majorPlaces.length; i++) {
    const pl = majorPlaces[i];
    const mx = lngToMercX(pl.lng);
    const my = latToMercY(pl.lat);
    const seed = pl.lng * 7 + pl.lat * 5;
    for (let k = 0; k < 6; k++) {
      out[p++] = mx;
      out[p++] = my;
      out[p++] = QUAD_CORNERS[k][0];
      out[p++] = QUAD_CORNERS[k][1];
      out[p++] = seed;
    }
  }
  return out;
}

function buildHazardVertexData(hazards) {
  if (!hazards.length) return new Float32Array(0);
  // 4 квада на угрозу (3 клуба дыма + 1 искра), 7 float: mx, my, cx, cy, idx, seed, isSpark
  const out = new Float32Array(hazards.length * 4 * 6 * 7);
  let p = 0;
  for (let i = 0; i < hazards.length; i++) {
    const h = hazards[i];
    const mx = lngToMercX(h.lng);
    const my = latToMercY(h.lat);
    const seed = Math.abs(h.lng);
    for (let layer = 0; layer < 4; layer++) {
      const idx = layer < 3 ? layer : 0;
      const isSpark = layer === 3 ? 1 : 0;
      for (let k = 0; k < 6; k++) {
        out[p++] = mx;
        out[p++] = my;
        out[p++] = QUAD_CORNERS[k][0];
        out[p++] = QUAD_CORNERS[k][1];
        out[p++] = idx;
        out[p++] = seed;
        out[p++] = isSpark;
      }
    }
  }
  return out;
}

function buildParticleVertexData(maxCount = 80) {
  // 6 float: cx, cy, x0, y0, s, ph
  const out = new Float32Array(maxCount * 6 * 6);
  let p = 0;
  for (let i = 0; i < maxCount; i++) {
    const x0 = Math.sin(i * 19.31) * 0.5 + 0.5;
    const y0 = Math.cos(i * 31.17) * 0.5 + 0.5;
    const s = 0.65 + (i % 5) * 0.18;
    const ph = i * 1.37;
    for (let k = 0; k < 6; k++) {
      out[p++] = QUAD_CORNERS[k][0];
      out[p++] = QUAD_CORNERS[k][1];
      out[p++] = x0;
      out[p++] = y0;
      out[p++] = s;
      out[p++] = ph;
    }
  }
  return out;
}

/* ===================== ГЛАВНЫЙ КОНТРОЛЛЕР GPU-АТМОСФЕРЫ ===================== */

export function createWeatherFxController(map, stageEl, ctx) {
  // Начинаем фоновую загрузку/декодирование предзапечённого weather_atlas.webp до style.load (0 мс FBM в главном потоке!)
  preloadWeatherAtlasBitmap();

  let running = false;
  let layersAttached = false;
  let startTs = performance.now();
  let lastRenderTs = startTs;

  // Плавный мировой параллакс облаков при панорамировании камеры (без скачков при зуме!)
  let prevCenterMx = null;
  let prevCenterMy = null;
  let cloudPanX = 0;
  let cloudPanY = 0;

  // Кэш сущностей мира + ревизии для ленивого перестроения статических GPU-буферов
  let cachedPlaces = [];
  let cachedMajor = [];
  let cachedHazards = [];
  let cachedRivers = [];
  let cachedBridges = [];
  let lastCacheRev = -1;
  let lastCacheMapId = null;
  let lastRiverSig = "";
  let lastLanternSig = "";
  let lastHazardSig = "";
  let riverDirty = true;
  let lanternDirty = true;
  let hazardDirty = true;

  // Кэш CSS-размеров сцены (обновляется на resize / start, без layout-чтений в render() каждый кадр!)
  let cachedCssW = 0;
  let cachedCssH = 0;
  let repaintTimer = null;

  const updateViewportSize = () => {
    if (!stageEl) return;
    const w = stageEl.clientWidth;
    const h = stageEl.clientHeight;
    if (w > 0 && h > 0) {
      cachedCssW = w;
      cachedCssH = h;
    }
  };
  updateViewportSize();

  const clearRepaintTimer = () => {
    if (repaintTimer !== null) {
      clearTimeout(repaintTimer);
      repaintTimer = null;
    }
  };

  const isStageVisible = () => !document.hidden && (!stageEl || stageEl.offsetParent !== null);

  // 7 разномасштабных органичных облачных гряд с естественным ветровым дрейфом СЗ->ЮВ
  const clouds = [
    { x: 0.08, y: 0.14, w: 580, h: 340, spd: 0.0046, shA: 0.095, wiA: 0.118, varIdx: 0, rot: -0.09, phase: 0.4 },
    { x: 0.44, y: 0.06, w: 680, h: 390, spd: 0.0038, shA: 0.105, wiA: 0.128, varIdx: 1, rot:  0.05, phase: 1.7 },
    { x: 0.82, y: 0.24, w: 520, h: 310, spd: 0.0054, shA: 0.085, wiA: 0.104, varIdx: 2, rot: -0.05, phase: 2.9 },
    { x: 0.22, y: 0.52, w: 740, h: 420, spd: 0.0034, shA: 0.112, wiA: 0.136, varIdx: 3, rot:  0.08, phase: 4.1 },
    { x: 0.66, y: 0.58, w: 600, h: 350, spd: 0.0049, shA: 0.092, wiA: 0.112, varIdx: 0, rot: -0.06, phase: 5.3 },
    { x: 0.12, y: 0.86, w: 640, h: 370, spd: 0.0041, shA: 0.098, wiA: 0.120, varIdx: 2, rot:  0.04, phase: 0.9 },
    { x: 0.88, y: 0.82, w: 560, h: 330, spd: 0.0052, shA: 0.088, wiA: 0.108, varIdx: 1, rot: -0.08, phase: 3.4 }
  ];

  // Динамический буфер для облаков + тумана (до 18 квадов × 6 вершин × 5 float = 540 float, 0 аллокаций в кадр!)
  const atlasQuadData = new Float32Array(20 * 6 * 5);

  function isEnabled() {
    return getViewPrefs().liveAtmosphere !== false;
  }

  function refreshEntityCache(mapId) {
    const rev = getStoreRevision();
    if (rev === lastCacheRev && mapId === lastCacheMapId) return;
    const prefs = getViewPrefs();
    cachedPlaces = getAllVisiblePlaces(mapId);
    cachedMajor = cachedPlaces.filter(p => (Number(p.tier) || 3) <= 2 && !p.personal && !p.partyPin);
    cachedHazards = getVisibleHazards(mapId);
    cachedRivers = getVisibleRivers(mapId);
    cachedBridges = getVisibleBridges(mapId);

    // Фиксируем ревизию только когда асинхронные данные мира загружены (или карта не continent)
    if (mapId !== "continent" || cachedPlaces.length > 0 || cachedRivers.length > 0) {
      lastCacheRev = rev;
      lastCacheMapId = mapId;
    }

    const showRoads = prefs.showRoads !== false ? 1 : 0;
    const wayRev = `${getStoreRevision("roadsOverrides")},${getStoreRevision("customRoads")},${getStoreRevision("riversOverrides")},${getStoreRevision("customRivers")}`;
    const rSig = `${mapId}:${wayRev}:${cachedRivers.length}:${cachedBridges.length}:${showRoads}:${cachedRivers.reduce((a, r) => a + (r.coords?.length || 0), 0)}`;
    if (rSig !== lastRiverSig) {
      lastRiverSig = rSig;
      riverDirty = true;
    }
    const lSig = `${mapId}:${cachedMajor.length}:${cachedMajor.map(p => `${p.id}@${p.lng?.toFixed?.(2)},${p.lat?.toFixed?.(2)}`).join("|")}`;
    if (lSig !== lastLanternSig) {
      lastLanternSig = lSig;
      lanternDirty = true;
    }
    const hSig = `${mapId}:${cachedHazards.length}:${cachedHazards.map(h => `${h.id}@${h.lng?.toFixed?.(2)},${h.lat?.toFixed?.(2)}`).join("|")}`;
    if (hSig !== lastHazardSig) {
      lastHazardSig = hSig;
      hazardDirty = true;
    }
  }

  /* ===================== СЛОЙ 1: ЖИВЫЕ ТЕЧЕНИЯ РЕК НА GPU (ПОД ГОРОДАМИ И МОСТАМИ) ===================== */
  let riverGpu = null;

  const riverLayer = {
    id: "vm-gpu-river-fx",
    type: "custom",
    renderingMode: "2d",

    onAdd(_map, gl) {
      const prog = createProgram(gl, RIVER_VS, RIVER_FS);
      const vbo = gl.createBuffer();
      const gl2 = isWebGL2(gl);
      const vao = gl2 ? gl.createVertexArray() : null;
      const aCenter = gl.getAttribLocation(prog, "a_center");
      const aNorm = gl.getAttribLocation(prog, "a_norm");
      const aSide = gl.getAttribLocation(prog, "a_side");
      const aMeta = gl.getAttribLocation(prog, "a_meta");

      const bindAttribs = () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
        const stride = 9 * 4;
        gl.enableVertexAttribArray(aCenter);
        gl.vertexAttribPointer(aCenter, 2, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(aNorm);
        gl.vertexAttribPointer(aNorm, 2, gl.FLOAT, false, stride, 8);
        gl.enableVertexAttribArray(aSide);
        gl.vertexAttribPointer(aSide, 1, gl.FLOAT, false, stride, 16);
        gl.enableVertexAttribArray(aMeta);
        gl.vertexAttribPointer(aMeta, 4, gl.FLOAT, false, stride, 20);
      };

      if (vao) {
        gl.bindVertexArray(vao);
        bindAttribs();
        gl.bindVertexArray(null);
      }

      // 1b. Лёгкий проход солнечных/лунных бликов на озёрах и бухтах (22 квада = 132 вершины)
      const glintProg = createProgram(gl, LAKE_GLINT_VS, LAKE_GLINT_FS);
      const glintVbo = gl.createBuffer();
      const glintData = buildLakeGlintVertexData();
      gl.bindBuffer(gl.ARRAY_BUFFER, glintVbo);
      gl.bufferData(gl.ARRAY_BUFFER, glintData, gl.STATIC_DRAW);
      const glintVao = gl2 ? gl.createVertexArray() : null;
      const gPos = gl.getAttribLocation(glintProg, "a_pos");
      const gLocal = gl.getAttribLocation(glintProg, "a_local");
      const gMeta = gl.getAttribLocation(glintProg, "a_meta");
      const bindGlintAttribs = () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, glintVbo);
        const stride = 6 * 4;
        gl.enableVertexAttribArray(gPos);
        gl.vertexAttribPointer(gPos, 2, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(gLocal);
        gl.vertexAttribPointer(gLocal, 2, gl.FLOAT, false, stride, 8);
        gl.enableVertexAttribArray(gMeta);
        gl.vertexAttribPointer(gMeta, 2, gl.FLOAT, false, stride, 16);
      };
      if (glintVao) {
        gl.bindVertexArray(glintVao);
        bindGlintAttribs();
        gl.bindVertexArray(null);
      }

      riverGpu = {
        gl2, prog, vbo, vao, bindAttribs,
        vertCount: 0,
        uMatrix: gl.getUniformLocation(prog, "u_matrix"),
        uTime: gl.getUniformLocation(prog, "u_time"),
        uZoom: gl.getUniformLocation(prog, "u_zoom"),
        uNightDim: gl.getUniformLocation(prog, "u_nightDim"),
        uDuskMix: gl.getUniformLocation(prog, "u_duskMix"),
        glintProg, glintVbo, glintVao, bindGlintAttribs,
        glintVertCount: glintData.length / 6,
        guMatrix: gl.getUniformLocation(glintProg, "u_matrix"),
        guTime: gl.getUniformLocation(glintProg, "u_time"),
        guZoom: gl.getUniformLocation(glintProg, "u_zoom"),
        guVis: gl.getUniformLocation(glintProg, "u_glintVis"),
        guColor: gl.getUniformLocation(glintProg, "u_glintColor")
      };
      riverDirty = true;
    },

    render(gl, args) {
      if (!running || !isEnabled() || !isStageVisible() || !riverGpu) return;
      const z = map?.getZoom?.() ?? 5;
      if (z < 5.45) return;

      const now = performance.now();
      refreshEntityCache(ctx.mapId?.() || "continent");

      if (riverDirty) {
        riverDirty = false;
        const prefs = getViewPrefs();
        const data = buildRiverVertexData(cachedRivers, cachedBridges, prefs.showRoads !== false);
        riverGpu.vertCount = data.length / 9;
        gl.bindBuffer(gl.ARRAY_BUFFER, riverGpu.vbo);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      }

      const matrix = extractMatrix(args);
      if (!matrix) return;
      const atmo = resolveEffectiveAtmosphere();
      const nightDim = atmo === "night" ? 0.58 : (atmo === "dusk" ? 0.78 : 1.0);
      const duskMix = atmo === "dusk" ? 1.0 : 0.0;
      const t = (now - startTs) * 0.001;

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      if (riverGpu.vertCount > 0) {
        gl.useProgram(riverGpu.prog);
        gl.uniformMatrix4fv(riverGpu.uMatrix, false, matrix);
        gl.uniform1f(riverGpu.uTime, t);
        gl.uniform1f(riverGpu.uZoom, z);
        gl.uniform1f(riverGpu.uNightDim, nightDim);
        gl.uniform1f(riverGpu.uDuskMix, duskMix);

        if (riverGpu.vao) gl.bindVertexArray(riverGpu.vao);
        else riverGpu.bindAttribs();
        gl.drawArrays(gl.TRIANGLES, 0, riverGpu.vertCount);
        if (riverGpu.vao) gl.bindVertexArray(null);
      }

      // Блики на озёрах и бухтах (поверх воды, под мостами и значками городов)
      if (z >= 5.85 && riverGpu.glintVertCount > 0 && (ctx.mapId?.() || "continent") === "continent") {
        const wKey = vedmakWeather()?.key || "clear";
        const wDim = GLINT_WEATHER_DIM[wKey] ?? 0.85;
        const atmoDim = atmo === "night" ? 0.34 : (atmo === "dusk" ? 0.88 : (atmo === "winter" ? 0.78 : 1.0));
        const vis = wDim * atmoDim;
        if (vis > 0.02) {
          gl.useProgram(riverGpu.glintProg);
          gl.uniformMatrix4fv(riverGpu.guMatrix, false, matrix);
          gl.uniform1f(riverGpu.guTime, t);
          gl.uniform1f(riverGpu.guZoom, z);
          gl.uniform1f(riverGpu.guVis, vis);
          if (atmo === "dusk") gl.uniform3f(riverGpu.guColor, 0.96, 0.81, 0.63);
          else if (atmo === "night") gl.uniform3f(riverGpu.guColor, 0.68, 0.80, 0.92);
          else if (atmo === "autumn") gl.uniform3f(riverGpu.guColor, 0.91, 0.88, 0.78);
          else gl.uniform3f(riverGpu.guColor, 0.85, 0.93, 0.96);

          if (riverGpu.glintVao) gl.bindVertexArray(riverGpu.glintVao);
          else riverGpu.bindGlintAttribs();
          gl.drawArrays(gl.TRIANGLES, 0, riverGpu.glintVertCount);
          if (riverGpu.glintVao) gl.bindVertexArray(null);
        }
      }
    },

    onRemove(_map, gl) {
      if (!riverGpu) return;
      if (riverGpu.vao) gl.deleteVertexArray(riverGpu.vao);
      gl.deleteBuffer(riverGpu.vbo);
      gl.deleteProgram(riverGpu.prog);
      if (riverGpu.glintVao) gl.deleteVertexArray(riverGpu.glintVao);
      gl.deleteBuffer(riverGpu.glintVbo);
      gl.deleteProgram(riverGpu.glintProg);
      riverGpu = null;
    }
  };

  /* ===================== СЛОЙ 2: ОБЛАКА, ОГНИ, ДЫМ УГРОЗ И ОСАДКИ НА GPU ===================== */
  let atmoGpu = null;

  const atmoLayer = {
    id: "vm-gpu-atmo-fx",
    type: "custom",
    renderingMode: "2d",

    onAdd(_map, gl) {
      const gl2 = isWebGL2(gl);

      // 1. Текстурный атлас облаков и тумана (1024×512 premultiplied RGBA из предзапечённого weather_atlas.webp)
      const atlasTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, atlasTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      let atlasReady = false;
      if (prebakedAtlasBmp) {
        uploadAtlasSourceToGl(gl, atlasTex, prebakedAtlasBmp);
        atlasReady = true;
      } else if (prebakedAtlasFailed) {
        uploadAtlasSourceToGl(gl, atlasTex, getSharedAtlasCanvas());
        atlasReady = true;
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        gl.bindTexture(gl.TEXTURE_2D, null);
        preloadWeatherAtlasBitmap().then(bmp => {
          if (!atmoGpu || atmoGpu.atlasTex !== atlasTex) return;
          if (typeof gl.isContextLost === "function" && gl.isContextLost()) return;
          uploadAtlasSourceToGl(gl, atlasTex, bmp || getSharedAtlasCanvas());
          atmoGpu.atlasReady = true;
          if (running && isEnabled() && isStageVisible()) map?.triggerRepaint?.();
        }).catch(() => {
          if (!atmoGpu || atmoGpu.atlasTex !== atlasTex) return;
          if (typeof gl.isContextLost === "function" && gl.isContextLost()) return;
          uploadAtlasSourceToGl(gl, atlasTex, getSharedAtlasCanvas());
          atmoGpu.atlasReady = true;
          if (running && isEnabled() && isStageVisible()) map?.triggerRepaint?.();
        });
      }

      // 2. Программа облаков/тумана
      const atlasProg = createProgram(gl, ATLAS_VS, ATLAS_FS);
      const atlasVbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, atlasVbo);
      gl.bufferData(gl.ARRAY_BUFFER, atlasQuadData.byteLength, gl.DYNAMIC_DRAW);
      const atlasVao = gl2 ? gl.createVertexArray() : null;
      const aPos = gl.getAttribLocation(atlasProg, "a_pos");
      const aUv = gl.getAttribLocation(atlasProg, "a_uv");
      const aAlpha = gl.getAttribLocation(atlasProg, "a_alpha");
      const bindAtlas = () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, atlasVbo);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 20, 0);
        gl.enableVertexAttribArray(aUv);
        gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 20, 8);
        gl.enableVertexAttribArray(aAlpha);
        gl.vertexAttribPointer(aAlpha, 1, gl.FLOAT, false, 20, 16);
      };
      if (atlasVao) { gl.bindVertexArray(atlasVao); bindAtlas(); gl.bindVertexArray(null); }

      // 3. Программа ночных огней городов
      const lanternProg = createProgram(gl, LANTERN_VS, LANTERN_FS);
      const lanternVbo = gl.createBuffer();
      const lanternVao = gl2 ? gl.createVertexArray() : null;
      const lMerc = gl.getAttribLocation(lanternProg, "a_merc");
      const lCorner = gl.getAttribLocation(lanternProg, "a_corner");
      const lSeed = gl.getAttribLocation(lanternProg, "a_seed");
      const bindLantern = () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, lanternVbo);
        gl.enableVertexAttribArray(lMerc);
        gl.vertexAttribPointer(lMerc, 2, gl.FLOAT, false, 20, 0);
        gl.enableVertexAttribArray(lCorner);
        gl.vertexAttribPointer(lCorner, 2, gl.FLOAT, false, 20, 8);
        gl.enableVertexAttribArray(lSeed);
        gl.vertexAttribPointer(lSeed, 1, gl.FLOAT, false, 20, 16);
      };
      if (lanternVao) { gl.bindVertexArray(lanternVao); bindLantern(); gl.bindVertexArray(null); }

      // 4. Программа дыма и искр угроз
      const hazardProg = createProgram(gl, HAZARD_VS, HAZARD_FS);
      const hazardVbo = gl.createBuffer();
      const hazardVao = gl2 ? gl.createVertexArray() : null;
      const hMerc = gl.getAttribLocation(hazardProg, "a_merc");
      const hCorner = gl.getAttribLocation(hazardProg, "a_corner");
      const hMeta = gl.getAttribLocation(hazardProg, "a_meta");
      const bindHazard = () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, hazardVbo);
        gl.enableVertexAttribArray(hMerc);
        gl.vertexAttribPointer(hMerc, 2, gl.FLOAT, false, 28, 0);
        gl.enableVertexAttribArray(hCorner);
        gl.vertexAttribPointer(hCorner, 2, gl.FLOAT, false, 28, 8);
        gl.enableVertexAttribArray(hMeta);
        gl.vertexAttribPointer(hMeta, 3, gl.FLOAT, false, 28, 16);
      };
      if (hazardVao) { gl.bindVertexArray(hazardVao); bindHazard(); gl.bindVertexArray(null); }

      // 5. Программа процедурных погодных частиц (дождь / снег / листва)
      const partProg = createProgram(gl, PARTICLE_VS, PARTICLE_FS);
      const partVbo = gl.createBuffer();
      const partData = buildParticleVertexData(80);
      gl.bindBuffer(gl.ARRAY_BUFFER, partVbo);
      gl.bufferData(gl.ARRAY_BUFFER, partData, gl.STATIC_DRAW);
      const partVao = gl2 ? gl.createVertexArray() : null;
      const pCorner = gl.getAttribLocation(partProg, "a_corner");
      const pSeed = gl.getAttribLocation(partProg, "a_seed");
      const bindPart = () => {
        gl.bindBuffer(gl.ARRAY_BUFFER, partVbo);
        gl.enableVertexAttribArray(pCorner);
        gl.vertexAttribPointer(pCorner, 2, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(pSeed);
        gl.vertexAttribPointer(pSeed, 4, gl.FLOAT, false, 24, 8);
      };
      if (partVao) { gl.bindVertexArray(partVao); bindPart(); gl.bindVertexArray(null); }

      atmoGpu = {
        gl2,
        atlasTex,
        atlasReady,
        atlas: {
          prog: atlasProg, vbo: atlasVbo, vao: atlasVao, bind: bindAtlas,
          uTex: gl.getUniformLocation(atlasProg, "u_tex")
        },
        lantern: {
          prog: lanternProg, vbo: lanternVbo, vao: lanternVao, bind: bindLantern, vertCount: 0,
          uMatrix: gl.getUniformLocation(lanternProg, "u_matrix"),
          uViewport: gl.getUniformLocation(lanternProg, "u_viewport"),
          uTime: gl.getUniformLocation(lanternProg, "u_time"),
          uRadius: gl.getUniformLocation(lanternProg, "u_radius"),
          uIntensity: gl.getUniformLocation(lanternProg, "u_intensity")
        },
        hazard: {
          prog: hazardProg, vbo: hazardVbo, vao: hazardVao, bind: bindHazard, vertCount: 0,
          uMatrix: gl.getUniformLocation(hazardProg, "u_matrix"),
          uViewport: gl.getUniformLocation(hazardProg, "u_viewport"),
          uTime: gl.getUniformLocation(hazardProg, "u_time")
        },
        part: {
          prog: partProg, vbo: partVbo, vao: partVao, bind: bindPart,
          uViewport: gl.getUniformLocation(partProg, "u_viewport"),
          uTime: gl.getUniformLocation(partProg, "u_time"),
          uMode: gl.getUniformLocation(partProg, "u_mode"),
          uVel: gl.getUniformLocation(partProg, "u_vel"),
          uColor: gl.getUniformLocation(partProg, "u_color")
        }
      };
      lanternDirty = true;
      hazardDirty = true;
    },

    render(gl, args) {
      if (!running || !isEnabled() || !isStageVisible() || !atmoGpu) {
        clearRepaintTimer();
        return;
      }
      const matrix = extractMatrix(args);
      if (!matrix) return;

      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0, (now - lastRenderTs) * 0.001));
      lastRenderTs = now;
      const t = (now - startTs) * 0.001;

      const dpr = map?.getPixelRatio?.() || globalThis.devicePixelRatio || 1;
      const cssW = cachedCssW > 0 ? cachedCssW : Math.max(1, Math.round(gl.drawingBufferWidth / dpr));
      const cssH = cachedCssH > 0 ? cachedCssH : Math.max(1, Math.round(gl.drawingBufferHeight / dpr));
      const z = map?.getZoom?.() ?? 5;
      const mapId = ctx.mapId?.() || "continent";
      const prefs = getViewPrefs();
      const atmo = resolveEffectiveAtmosphere();
      const weather = vedmakWeather();
      const wk = weather.key || "clear";

      refreshEntityCache(mapId);

      // Отслеживаем плавное панорамирование камеры -> облака скользят с 3D-параллаксом над землёй!
      const c = map?.getCenter?.();
      if (c) {
        const cmx = lngToMercX(c.lng);
        const cmy = latToMercY(c.lat);
        if (prevCenterMx !== null) {
          const worldCssPx = 512 * (2 ** z);
          const dPxX = (cmx - prevCenterMx) * worldCssPx;
          const dPxY = (cmy - prevCenterMy) * worldCssPx;
          // Коэффициент 0.34: облака высоко в небе и смещаются чуть медленнее земли — живой 3D-объём!
          cloudPanX = (cloudPanX - (dPxX * 0.34) / cssW) % 1.56;
          cloudPanY = (cloudPanY - (dPxY * 0.34) / cssH) % 1.56;
          if (cloudPanX < 0) cloudPanX += 1.56;
          if (cloudPanY < 0) cloudPanY += 1.56;
        }
        prevCenterMx = cmx;
        prevCenterMy = cmy;
      }

      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      /* ---------- 2A. Органичные FBM-облака с 3D-параллаксом + полосы тумана (1 draw call!) ---------- */
      let qPtr = 0;
      const pushRotatedQuad = (cxPx, cyPx, wPx, hPx, rot, uv, alpha) => {
        const hw = wPx * 0.5;
        const hh = hPx * 0.5;
        const ca = Math.cos(rot);
        const sa = Math.sin(rot);
        const [u0, v0, u1, v1] = uv;
        // 4 угла в CSS-пикселях (Y вниз) -> клип [-1..+1] (Y вверх)
        const invW = 2 / cssW;
        const invH = 2 / cssH;
        const x00 = (cxPx + (-hw * ca - (-hh) * sa)) * invW - 1;
        const y00 = 1 - (cyPx + (-hw * sa + (-hh) * ca)) * invH;
        const x10 = (cxPx + (hw * ca - (-hh) * sa)) * invW - 1;
        const y10 = 1 - (cyPx + (hw * sa + (-hh) * ca)) * invH;
        const x11 = (cxPx + (hw * ca - hh * sa)) * invW - 1;
        const y11 = 1 - (cyPx + (hw * sa + hh * ca)) * invH;
        const x01 = (cxPx + (-hw * ca - hh * sa)) * invW - 1;
        const y01 = 1 - (cyPx + (-hw * sa + hh * ca)) * invH;

        atlasQuadData[qPtr++] = x00; atlasQuadData[qPtr++] = y00; atlasQuadData[qPtr++] = u0; atlasQuadData[qPtr++] = v0; atlasQuadData[qPtr++] = alpha;
        atlasQuadData[qPtr++] = x10; atlasQuadData[qPtr++] = y10; atlasQuadData[qPtr++] = u1; atlasQuadData[qPtr++] = v0; atlasQuadData[qPtr++] = alpha;
        atlasQuadData[qPtr++] = x11; atlasQuadData[qPtr++] = y11; atlasQuadData[qPtr++] = u1; atlasQuadData[qPtr++] = v1; atlasQuadData[qPtr++] = alpha;
        atlasQuadData[qPtr++] = x00; atlasQuadData[qPtr++] = y00; atlasQuadData[qPtr++] = u0; atlasQuadData[qPtr++] = v0; atlasQuadData[qPtr++] = alpha;
        atlasQuadData[qPtr++] = x11; atlasQuadData[qPtr++] = y11; atlasQuadData[qPtr++] = u1; atlasQuadData[qPtr++] = v1; atlasQuadData[qPtr++] = alpha;
        atlasQuadData[qPtr++] = x01; atlasQuadData[qPtr++] = y01; atlasQuadData[qPtr++] = u0; atlasQuadData[qPtr++] = v1; atlasQuadData[qPtr++] = alpha;
      };

      const isOvercast = wk === "cloudy" || wk === "rain" || wk === "storm" || wk === "fog" || wk === "blizzard";
      const shMul = isOvercast ? 1.55 : (wk === "drizzle" || wk === "snow" ? 1.25 : (atmo === "night" ? 0.52 : 1.0));
      const zoomWispKeep = z <= 7.6 ? 1.0 : Math.max(0.22, 1.0 - ((z - 7.6) / 2.4) * 0.78);
      const wiMul = (isOvercast ? 1.65 : (atmo === "night" ? 0.34 : (atmo === "dusk" ? 0.78 : 1.02))) * zoomWispKeep;
      const parallaxShift = 24 + Math.min(34, Math.max(0, (z - 4) * 5.2));

      const terrain3D = !!map.getTerrain?.();
      for (let i = 0; i < clouds.length; i++) {
        const cl = clouds[i];
        cl.x = (cl.x + cl.spd * dt) % 1.56;
        cl.y = (cl.y + cl.spd * 0.36 * dt) % 1.56;
        const wx = (cl.x + cloudPanX) % 1.56;
        const wy = (cl.y + cloudPanY) % 1.56;
        const cx = (wx - 0.28) * cssW;
        const cy = (wy - 0.28) * cssH;
        const vi = cl.varIdx & 3;
        const breathe = 0.88 + 0.12 * Math.sin(t * 0.22 + cl.phase);

        // Тень на земле (ЮВ). В 3D тени облаков лежат на рельефе отдельным слоем (cloud-shadows.mjs) — здесь не рисуем
        if (!terrain3D) {
          const shA = Math.min(0.24, cl.shA * shMul * breathe);
          pushRotatedQuad(cx + parallaxShift * 0.58, cy + parallaxShift * 0.46, cl.w, cl.h, cl.rot, ATLAS_UV.shadows[vi], shA);
        }

        // Высотное облако (СЗ)
        const wiA = Math.min(0.26, cl.wiA * wiMul * breathe);
        if (wiA >= 0.012) {
          pushRotatedQuad(cx - parallaxShift * 0.55, cy - parallaxShift * 0.45, cl.w * 1.04, cl.h * 1.04, cl.rot, ATLAS_UV.wisps[vi], wiA);
        }
      }

      if (wk === "fog") {
        for (let i = 0; i < 4; i++) {
          const fx = ((t * 0.010 * (1 + (i % 2) * 0.4) + i * 0.29 + cloudPanX * 0.5) % 1.48 - 0.24) * cssW;
          const fy = (0.16 + i * 0.22) * cssH;
          const fw = 440 + (i % 2) * 140;
          const fh = 175 + (i % 2) * 55;
          pushRotatedQuad(fx, fy, fw, fh, 0, ATLAS_UV.fogs[i & 1], 0.16);
        }
      }

      if (qPtr > 0 && atmoGpu.atlasReady) {
        const A = atmoGpu.atlas;
        gl.useProgram(A.prog);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, atmoGpu.atlasTex);
        gl.uniform1i(A.uTex, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, A.vbo);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, atlasQuadData.subarray(0, qPtr));
        if (A.vao) gl.bindVertexArray(A.vao);
        else A.bind();
        gl.drawArrays(gl.TRIANGLES, 0, qPtr / 5);
        if (A.vao) gl.bindVertexArray(null);
      }

      /* ---------- 2B. Ночные огни крупных городов (аддитивный GPU-проход в Mercator) ---------- */
      if ((atmo === "night" || atmo === "dusk") && prefs.showPlaces !== false && cachedMajor.length) {
        const L = atmoGpu.lantern;
        if (lanternDirty) {
          lanternDirty = false;
          const data = buildLanternVertexData(cachedMajor);
          L.vertCount = data.length / 5;
          gl.bindBuffer(gl.ARRAY_BUFFER, L.vbo);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        }
        if (L.vertCount > 0) {
          const intensity = atmo === "night" ? 0.52 : 0.28;
          const rad = Math.max(10, Math.min(30, (z - 3.5) * 4.8));
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.useProgram(L.prog);
          gl.uniformMatrix4fv(L.uMatrix, false, matrix);
          gl.uniform2f(L.uViewport, cssW, cssH);
          gl.uniform1f(L.uTime, t);
          gl.uniform1f(L.uRadius, rad);
          gl.uniform1f(L.uIntensity, intensity);
          if (L.vao) gl.bindVertexArray(L.vao);
          else L.bind();
          gl.drawArrays(gl.TRIANGLES, 0, L.vertCount);
          if (L.vao) gl.bindVertexArray(null);
          gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        }
      }

      /* ---------- 2C. Дым и искры над очагами угроз (GPU в Mercator) ---------- */
      if (prefs.showHazards !== false && cachedHazards.length) {
        const H = atmoGpu.hazard;
        if (hazardDirty) {
          hazardDirty = false;
          const data = buildHazardVertexData(cachedHazards);
          H.vertCount = data.length / 7;
          gl.bindBuffer(gl.ARRAY_BUFFER, H.vbo);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        }
        if (H.vertCount > 0) {
          gl.useProgram(H.prog);
          gl.uniformMatrix4fv(H.uMatrix, false, matrix);
          gl.uniform2f(H.uViewport, cssW, cssH);
          gl.uniform1f(H.uTime, t);
          if (H.vao) gl.bindVertexArray(H.vao);
          else H.bind();
          gl.drawArrays(gl.TRIANGLES, 0, H.vertCount);
          if (H.vao) gl.bindVertexArray(null);
        }
      }

      /* ---------- 2D. Погодные осадки (дождь / снег / осенние листья — 100% GPU!) ---------- */
      let mode = 0;
      let count = 0;
      let vx = 0, vy = 0;
      let cr = 1, cg = 1, cb = 1, ca = 0;

      if (wk === "rain" || wk === "drizzle" || wk === "storm") {
        mode = 1;
        count = wk === "drizzle" ? 36 : (wk === "storm" ? 78 : 56);
        const speed = wk === "storm" ? 1.45 : (wk === "rain" ? 1.05 : 0.72);
        vx = speed * 0.24;
        vy = speed;
        cr = wk === "storm" ? 0.765 : 0.737;
        cg = wk === "storm" ? 0.843 : 0.816;
        cb = wk === "storm" ? 0.910 : 0.878;
        ca = wk === "storm" ? 0.26 : 0.18;
      } else if (wk === "snow" || wk === "blizzard" || atmo === "winter") {
        mode = 2;
        count = wk === "blizzard" ? 76 : (wk === "snow" ? 50 : 26);
        vx = wk === "blizzard" ? 0.36 : 0.05;
        vy = wk === "blizzard" ? 0.34 : 0.14;
        cr = 0.91; cg = 0.94; cb = 0.97; ca = 0.48;
      } else if (wk === "leaves" || atmo === "autumn") {
        mode = 3;
        count = 18;
        vx = 0.045;
        vy = 0.075;
        cr = 0.80; cg = 0.50; cb = 0.23; ca = 0.54;
      }

      if (mode > 0 && count > 0) {
        const P = atmoGpu.part;
        gl.useProgram(P.prog);
        gl.uniform2f(P.uViewport, cssW, cssH);
        gl.uniform1f(P.uTime, t);
        gl.uniform1f(P.uMode, mode);
        gl.uniform2f(P.uVel, vx, vy);
        gl.uniform4f(P.uColor, cr, cg, cb, ca);
        if (P.vao) gl.bindVertexArray(P.vao);
        else P.bind();
        gl.drawArrays(gl.TRIANGLES, 0, count * 6);
        if (P.vao) gl.bindVertexArray(null);
      }

      // Умный пейсинг кадров: во время движения камеры или активных осадков — нативный VSync,
      // в спокойном режиме (ясная зима/осень, облака, течение рек) — плавные ~30 FPS без 144/240 Гц простоя.
      if (!isStageVisible() || document.hidden) {
        clearRepaintTimer();
        return;
      }
      const hasActivePrecip = wk === "rain" || wk === "drizzle" || wk === "storm" || wk === "snow" || wk === "blizzard";
      if (map?.isMoving?.() || hasActivePrecip) {
        clearRepaintTimer();
        map.triggerRepaint();
      } else if (repaintTimer === null) {
        repaintTimer = setTimeout(() => {
          repaintTimer = null;
          if (running && isEnabled() && isStageVisible() && !document.hidden) {
            map?.triggerRepaint?.();
          }
        }, 33);
      }
    },

    onRemove(_map, gl) {
      if (!atmoGpu) return;
      for (const k of ["atlas", "lantern", "hazard", "part"]) {
        const g = atmoGpu[k];
        if (g.vao) gl.deleteVertexArray(g.vao);
        gl.deleteBuffer(g.vbo);
        gl.deleteProgram(g.prog);
      }
      gl.deleteTexture(atmoGpu.atlasTex);
      atmoGpu = null;
    }
  };

  function attachLayers() {
    if (layersAttached || !map) return false;
    try {
      if (!map.getLayer(riverLayer.id)) {
        const beforeRiver = map.getLayer("vm-places-glades")
          ? "vm-places-glades"
          : (map.getLayer("vm-places-stamps") ? "vm-places-stamps" : (map.getLayer("vm-fog-layer") ? "vm-fog-layer" : undefined));
        map.addLayer(riverLayer, beforeRiver);
      }
      if (!map.getLayer(atmoLayer.id)) {
        const beforeAtmo = map.getLayer("vm-fog-layer") ? "vm-fog-layer" : undefined;
        map.addLayer(atmoLayer, beforeAtmo);
      }
      layersAttached = true;
      return true;
    } catch (err) {
      console.warn("vedmak-map | GPU weather layers attach deferred:", err);
      return false;
    }
  }

  const signal = ctx?.signal;
  const onVisibilityChange = () => {
    if (document.hidden) {
      clearRepaintTimer();
    } else if (running && isEnabled() && isStageVisible()) {
      lastRenderTs = performance.now();
      map?.triggerRepaint?.();
    }
  };
  const onMapResize = () => updateViewportSize();
  const onMapMove = () => clearRepaintTimer();
  document.addEventListener("visibilitychange", onVisibilityChange, signal ? { signal } : undefined);
  window.addEventListener("resize", onMapResize, signal ? { signal } : undefined);
  map?.on?.("resize", onMapResize);
  map?.on?.("movestart", onMapMove);
  map?.on?.("move", onMapMove);

  return {
    attachLayers,
    start() {
      if (!layersAttached) attachLayers();
      running = true;
      clearRepaintTimer();
      updateViewportSize();
      lastCacheRev = -1;
      lastRenderTs = performance.now();
      prevCenterMx = null;
      prevCenterMy = null;
      if (isEnabled() && isStageVisible()) map?.triggerRepaint?.();
    },
    stop() {
      running = false;
      clearRepaintTimer();
      prevCenterMx = null;
      prevCenterMy = null;
    },
    destroy() {
      running = false;
      clearRepaintTimer();
      prevCenterMx = null;
      prevCenterMy = null;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("resize", onMapResize);
      map?.off?.("resize", onMapResize);
      map?.off?.("movestart", onMapMove);
      map?.off?.("move", onMapMove);
    },
    syncEnabled() {
      clearRepaintTimer();
      lastCacheRev = -1;
      riverDirty = true;
      lanternDirty = true;
      hazardDirty = true;
      if (!running) return;
      if (!layersAttached) attachLayers();
      if (isEnabled() && isStageVisible()) map?.triggerRepaint?.();
    },
    invalidate() {
      clearRepaintTimer();
      lastCacheRev = -1;
      riverDirty = true;
      lanternDirty = true;
      hazardDirty = true;
      if (running && isEnabled() && isStageVisible()) map?.triggerRepaint?.();
    },
    isGpuActive() {
      return !!(layersAttached && riverGpu && atmoGpu);
    },
    getStats() {
      return {
        riverVerts: riverGpu?.vertCount ?? 0,
        lanternVerts: atmoGpu?.lantern?.vertCount ?? 0,
        hazardVerts: atmoGpu?.hazard?.vertCount ?? 0
      };
    }
  };
}
