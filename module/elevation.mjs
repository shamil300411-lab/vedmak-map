/**
 * elevation.mjs — Клиентский мост к Rust WebAssembly движку высот и рельефа (`lib/vedmak_terrain.wasm.gz`)
 * и предзапечённой 16-битной цифровой модели рельефа Континента (`data/continent_dem.bin.gz`, 640×760).
 *  - Мгновенная выборка высоты (м), крутизны склона (°) и класса рельефа под курсором (< 0.001 мс).
 *  - Полный высотный профиль маршрута (набор/спуск, макс. перевал, поправка темпа в горах) + гравёрный SVG-график.
 *  - Кэширует WASM и DEM на диск через `asset-cache.mjs` (0 сетевых запросов после 1-го захода по Radmin VPN!).
 */

import { MOD_PATH, escHtml } from "./store-defaults.mjs";
import { fetchCachedGzipBuffer } from "./asset-cache.mjs";

const TERRAIN_CLASS_RU = [
  "глубокое море",      // 0
  "прибрежные воды",    // 1
  "равнина",            // 2
  "холмы",              // 3
  "предгорья",          // 4
  "горы",               // 5
  "высокогорье",        // 6
  "альпийский пик"      // 7
];

let initPromise = null;
let wasmExports = null;
let wasmMemory = null;
let cachedWasmModule = null;
let cachedWasmBytes = null;
let cachedDemBytes = null;
let cachedMemBuf = null;
let cachedOutSampleF32 = null;
let cachedOutF32 = null;
let cachedRouteInF64 = null;
let cachedMemU8C = null;
let ready = false;

function ensureWasmViews() {
  const buf = wasmMemory?.buffer;
  if (!buf || !wasmExports) return false;
  if (buf === cachedMemBuf) return true;
  cachedMemBuf = buf;
  const outPtr = wasmExports.get_out_f32_ptr();
  const inPtr = wasmExports.get_route_in_ptr();
  cachedOutSampleF32 = new Float32Array(buf, outPtr, 4);
  cachedOutF32 = new Float32Array(buf, outPtr, Math.floor((buf.byteLength - outPtr) / 4));
  cachedRouteInF64 = new Float64Array(buf, inPtr, Math.min(4096, Math.floor((buf.byteLength - inPtr) / 8)));
  cachedMemU8C = new Uint8ClampedArray(buf);
  return true;
}

export function isElevationReady() {
  return ready && !!wasmExports;
}

export function getTerrainClassLabel(code) {
  const i = Math.max(0, Math.min(TERRAIN_CLASS_RU.length - 1, Math.round(Number(code) || 0)));
  return TERRAIN_CLASS_RU[i];
}

export function formatElevationShort(elevM) {
  const m = Math.round(Number(elevM) || 0);
  if (m <= -5) return `≈ −${Math.abs(m).toLocaleString("ru-RU")} м`;
  if (m < 5) return "0 м";
  return `▲ ${m.toLocaleString("ru-RU")} м`;
}

/** Возвращает скомпилированный один раз `WebAssembly.Module` для расшаривания между всеми воркерами. */
export function getCompiledWasmModule() {
  return cachedWasmModule;
}

/** Возвращает закэшированный скомпилированный модуль/байты WASM и DEM для передачи в пул `terrain-worker.mjs`. */
export function getElevationWorkerPayload() {
  if ((!cachedWasmModule && !cachedWasmBytes) || !cachedDemBytes) return null;
  return { wasmModule: cachedWasmModule, wasmBytes: cachedWasmBytes, demBytes: cachedDemBytes };
}

/** Инициализирует Rust-WASM движок высот и загружает 640×760 DEM (идемпотентно, оффлайн-кэш). */
export function initElevationEngine() {
  if (ready && wasmExports) return Promise.resolve(true);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const wasmGzUrl = `${MOD_PATH}/lib/vedmak_terrain.wasm.gz?v=4`;
      const wasmRawUrl = `${MOD_PATH}/lib/vedmak_terrain.wasm?v=4`;
      const demGzUrl = `${MOD_PATH}/data/continent_dem.bin.gz?v=4`;
      const demRawUrl = `${MOD_PATH}/data/continent_dem.bin?v=4`;

      const [wasmBuf, demBuf] = await Promise.all([
        fetchCachedGzipBuffer(wasmGzUrl, wasmRawUrl, { contentType: "application/wasm", priority: "high" }),
        fetchCachedGzipBuffer(demGzUrl, demRawUrl, { contentType: "application/octet-stream", priority: "high" })
      ]);

      if (!wasmBuf || !demBuf) {
        console.warn("vedmak-map | Rust-WASM elevation assets unavailable");
        return false;
      }

      cachedWasmBytes = wasmBuf;
      cachedDemBytes = demBuf;

      let instance;
      if (typeof WebAssembly.compile === "function") {
        cachedWasmModule = await WebAssembly.compile(wasmBuf);
        instance = await WebAssembly.instantiate(cachedWasmModule, {});
      } else {
        const res = await WebAssembly.instantiate(wasmBuf.slice(0), {});
        cachedWasmModule = res.module ?? null;
        instance = res.instance;
      }
      const ex = instance.exports;
      const mem = ex.memory;
      const demU8 = new Uint8Array(demBuf);
      const ptr = ex.alloc_dem_buf(demU8.byteLength);
      new Uint8Array(mem.buffer, ptr, demU8.byteLength).set(demU8);
      const ok = ex.init_dem(demU8.byteLength);
      if (!ok) {
        console.warn("vedmak-map | init_dem rejected DEM binary");
        return false;
      }

      wasmExports = ex;
      wasmMemory = mem;
      cachedMemBuf = null;
      ensureWasmViews();
      ready = true;
      return true;
    } catch (err) {
      console.warn("vedmak-map | Rust-WASM elevation init failed:", err);
      initPromise = null;
      return false;
    }
  })();

  return initPromise;
}

/** Мгновенная выборка высоты (м), крутизны (°) и класса местности в точке (lng, lat) через Rust WASM. */
export function sampleElevation(lng, lat) {
  if (!ready || !wasmExports || !Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (!wasmExports.sample_elevation_at(lng, lat)) return null;
  if (!ensureWasmViews()) return null;
  const out = cachedOutSampleF32;
  const elevM = out[0];
  const slopeDeg = out[1];
  const aspectRad = out[2];
  const classCode = Math.round(out[3]);
  const classLabel = getTerrainClassLabel(classCode);
  return {
    elevM,
    slopeDeg,
    aspectRad,
    classCode,
    classLabel,
    formatted: `${formatElevationShort(elevM)} · ${classLabel}`
  };
}

/**
 * Просчитывает полный высотный профиль маршрута [[lng, lat], ...] в Rust WASM (< 0.1 мс):
 * мин/макс высота, суммарный набор/спуск, крутизна, точка наивысшего перевала и поправка темпа.
 */
export function analyzeRouteElevation(coords, samples = 96) {
  if (!ready || !wasmExports || !Array.isArray(coords) || coords.length < 2) return null;
  if (!ensureWasmViews()) return null;
  const nPts = Math.min(2048, coords.length);
  const inF64 = cachedRouteInF64;
  for (let i = 0; i < nPts; i++) {
    inF64[i * 2] = Number(coords[i][0]) || 0;
    inF64[i * 2 + 1] = Number(coords[i][1]) || 0;
  }

  const count = wasmExports.analyze_route(nPts, samples);
  if (count <= 0) return null;
  if (!ensureWasmViews()) return null;

  const out = cachedOutF32;
  const profile = new Float32Array(count);
  profile.set(out.subarray(12, 12 + count));

  return {
    minM: out[0],
    maxM: out[1],
    gainM: out[2],
    lossM: out[3],
    avgSlopeDeg: out[4],
    maxSlopeDeg: out[5],
    paceMult: out[6],
    passLng: out[7],
    passLat: out[8],
    highestIdx: Math.round(out[9]),
    seaRatio: out[10],
    totalKm: out[11],
    profile
  };
}

/** Гравёрный SVG-график высотного профиля маршрута для карточки Линейки. */
export function renderElevationProfileSvg(analysis, { isNaval = false } = {}) {
  if (!analysis || !analysis.profile?.length) return "";
  const prof = analysis.profile;
  const n = prof.length;
  const W = 256;
  const H = 56;
  const padL = 4;
  const padR = 4;
  const padT = 8;
  const padB = 6;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const minVal = Math.min(0, analysis.minM);
  const maxVal = Math.max(400, analysis.maxM * 1.12);
  const span = Math.max(100, maxVal - minVal);
  const toX = i => padL + (i / Math.max(1, n - 1)) * plotW;
  const toY = v => padT + plotH - ((v - minVal) / span) * plotH;

  let linePts = "";
  for (let i = 0; i < n; i++) {
    linePts += `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(prof[i]).toFixed(1)}`;
  }
  const baseY = toY(minVal).toFixed(1);
  const areaPath = `${linePts} L${toX(n - 1).toFixed(1)},${baseY} L${toX(0).toFixed(1)},${baseY} Z`;
  const zeroY = toY(0);
  const peakX = toX(analysis.highestIdx);
  const peakY = toY(analysis.maxM);

  const gainTxt = `+${Math.round(analysis.gainM).toLocaleString("ru-RU")} м`;
  const lossTxt = `−${Math.round(analysis.lossM).toLocaleString("ru-RU")} м`;
  const maxTxt = formatElevationShort(analysis.maxM);
  const penPct = !isNaval && analysis.paceMult < 0.96 ? Math.round((1 - analysis.paceMult) * 100) : 0;

  return `
    <div class="vm-elev-box" title="Профиль высот Континента (просчёт Rust WebAssembly по 640×760 DEM)">
      <div class="vm-elev-head">
        <span><i class="fa-solid fa-mountain"></i> Рельеф пути</span>
        <span class="vm-elev-meta">
          <b>${escHtml(maxTxt)}</b>
          <span>↗ ${escHtml(gainTxt)}</span>
          <span>↘ ${escHtml(lossTxt)}</span>
          ${penPct > 0 ? `<span class="vm-elev-pen" title="Замедление отряда на горных перевалах и подъёмах">−${penPct}% темп</span>` : ""}
        </span>
      </div>
      <svg class="vm-elev-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="vmElevGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#e2bd74" stop-opacity="0.52"/>
            <stop offset="68%" stop-color="#9e7f4a" stop-opacity="0.22"/>
            <stop offset="100%" stop-color="#364758" stop-opacity="0.06"/>
          </linearGradient>
        </defs>
        ${zeroY > padT + 2 && zeroY < H - 3 ? `<line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${W - padR}" y2="${zeroY.toFixed(1)}" stroke="rgba(110,175,204,0.36)" stroke-width="0.9" stroke-dasharray="3 2"/>` : ""}
        <path d="${areaPath}" fill="url(#vmElevGrad)"/>
        <path d="${linePts}" fill="none" stroke="#e2bd74" stroke-width="1.5" stroke-linejoin="round"/>
        ${analysis.maxM > 120 ? `<circle cx="${peakX.toFixed(1)}" cy="${peakY.toFixed(1)}" r="2.6" fill="#fff4d6" stroke="#b8432c" stroke-width="1.1"/>` : ""}
      </svg>
    </div>
  `;
}
