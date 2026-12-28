/**
 * asset-cache.mjs — Постоянный дисковый кэш (Cache Storage + автоматический IndexedDB для Radmin VPN / http://IP:30000!)
 * и единый загрузчик сжатых пакетов (`.gz`, `glyphs.pack.gz`, `tiles_start.pack`) для мгновенной загрузки по сети:
 *  - Использует нативный `DecompressionStream("gzip")`: `maplibre-gl.js.gz` (270 КБ вместо 1 МБ),
 *    `world_bundle.json.gz` (198 КБ вместо 642 КБ), `glyphs.pack.gz` (1 запрос вместо 16!).
 *  - Кэширует ВСЁ (MapLibre, бандл, глифы, атласы и тайлы) на локальный SSD игрока через IndexedDB
 *    даже на plain HTTP (Radmin VPN / ZeroTier).
 *  - После первого захода повторное открытие и F5 требуют 0 сетевых запросов по Radmin VPN!
 */

import { MOD_PATH } from "./store-defaults.mjs";

export const CACHE_NAME = "vedmak-map-v31";
export const START_PACK_MARK = `vm_start_pack_v25_${CACHE_NAME}`;
export const START_PACK_URL = `${MOD_PATH}/data/tiles_start.pack?v=25`;
const IDB_STORE = "blobs";

let cacheStoragePromise = null;
let idbPromise = null;
let worldBundlePromise = null;
let lookupMetaPromise = null;
let glyphPackPromise = null;
const memJsonCache = new Map();

export function absAssetUrl(relOrUrl) {
  if (/^https?:\/\//i.test(relOrUrl)) return relOrUrl;
  const route = globalThis.foundry?.utils?.getRoute ? foundry.utils.getRoute(relOrUrl) : `/${relOrUrl.replace(/^\/+/, "")}`;
  return `${window.location.origin}${route.startsWith("/") ? route : "/" + route}`;
}

function getCacheStorage() {
  if (typeof globalThis.caches?.open !== "function") return Promise.resolve(null);
  if (!cacheStoragePromise) {
    cacheStoragePromise = globalThis.caches.open(CACHE_NAME)
      .then(cache => {
        globalThis.caches.keys?.().then(keys => {
          for (const k of keys) {
            if (k.startsWith("vedmak-map-") && k !== CACHE_NAME) globalThis.caches.delete(k).catch(() => {});
          }
        }).catch(() => {});
        return cache;
      })
      .catch(() => null);
  }
  return cacheStoragePromise;
}

function getIDB() {
  if (typeof globalThis.indexedDB?.open !== "function") return Promise.resolve(null);
  if (!idbPromise) {
    idbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(CACHE_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(IDB_STORE)) db.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => {
          // Тихо чистим старые базы IndexedDB предыдущих версий (освобождает место на SSD игроков)
          if (typeof indexedDB.databases === "function") {
            indexedDB.databases().then(dbs => {
              for (const d of dbs) {
                if (d?.name?.startsWith("vedmak-map-") && d.name !== CACHE_NAME) {
                  try { indexedDB.deleteDatabase(d.name); } catch {}
                }
              }
            }).catch(() => {});
          }
          resolve(req.result);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return idbPromise;
}

async function diskGetBuffer(url) {
  const cs = await getCacheStorage();
  if (cs) {
    try {
      const hit = await cs.match(url);
      if (hit?.ok) return await hit.arrayBuffer();
    } catch { /* ignore */ }
    return null;
  }
  const db = await getIDB();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const req = tx.objectStore(IDB_STORE).get(url);
      req.onsuccess = () => resolve(req.result instanceof ArrayBuffer ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function diskHasKey(url) {
  const cs = await getCacheStorage();
  if (cs) {
    try {
      const hit = await cs.match(url);
      return !!hit?.ok;
    } catch { return false; }
  }
  const db = await getIDB();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, "readonly");
      const st = tx.objectStore(IDB_STORE);
      const req = typeof st.getKey === "function" ? st.getKey(url) : st.count(url);
      req.onsuccess = () => resolve(!!req.result);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function diskPutBuffer(url, buf, contentType = "application/octet-stream") {
  if (!buf || !(buf instanceof ArrayBuffer)) return;
  getCacheStorage().then(cs => {
    if (cs) {
      cs.put(url, new Response(buf, { headers: { "Content-Type": contentType } })).catch(() => {});
      return;
    }
    getIDB().then(db => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        tx.objectStore(IDB_STORE).put(buf, url);
      } catch { /* ignore quota */ }
    }).catch(() => {});
  }).catch(() => {});
}

/** Пакетная запись множества бинарных записей за 1 транзакцию IndexedDB (в 40× быстрее поштучной записи!). */
export function diskPutBatch(entries, contentType = "image/webp") {
  if (!entries?.length) return;
  getCacheStorage().then(cs => {
    if (cs) {
      for (const [url, buf] of entries) {
        if (!buf) continue;
        cs.put(url, new Response(buf, { headers: { "Content-Type": contentType } })).catch(() => {});
      }
      return;
    }
    getIDB().then(db => {
      if (!db) return;
      try {
        const tx = db.transaction(IDB_STORE, "readwrite");
        const st = tx.objectStore(IDB_STORE);
        for (const [url, buf] of entries) {
          if (buf) st.put(buf, url);
        }
      } catch { /* ignore quota */ }
    }).catch(() => {});
  }).catch(() => {});
}

/** Нативная быстрая распаковка gzip-буфера (DecompressionStream, ~3–5 мс на 1 МБ). */
export async function gunzipBuffer(gzBuf) {
  if (typeof DecompressionStream !== "function") return null;
  const bytes = new Uint8Array(gzBuf);
  // Проверяем gzip magic bytes (0x1f 0x8b): если сервер уже прозрачно распаковал (Content-Encoding: gzip), возвращаем как есть!
  if (bytes.length < 2 || bytes[0] !== 0x1f || bytes[1] !== 0x8b) return gzBuf;
  const ds = new DecompressionStream("gzip");
  const resp = new Response(new Blob([gzBuf]).stream().pipeThrough(ds));
  return await resp.arrayBuffer();
}

/**
 * Загружает бинарный ассет через постоянный локальный дисковый кэш.
 * При попадании в кэш — 0 сетевых запросов и 0 ETag/304-задержек по Radmin VPN!
 */
export async function fetchCachedBuffer(relOrUrl, { contentType = "application/octet-stream", priority = "auto" } = {}) {
  const url = absAssetUrl(relOrUrl);
  const fromDisk = await diskGetBuffer(url);
  if (fromDisk) return fromDisk;

  const opts = { cache: "force-cache" };
  if (priority && priority !== "auto") opts.priority = priority;
  const resp = await fetch(url, opts);
  if (!resp?.ok) return null;
  const buf = await resp.arrayBuffer();
  diskPutBuffer(url, buf, resp.headers?.get("content-type") || contentType);
  return buf;
}

/**
 * Загружает сжатый `.gz` файл (с fallback на обычный), распаковывает через DecompressionStream
 * и сохраняет РАСПАКОВАННЫЙ буфер в IndexedDB/CacheStorage (на повторных входах — 0 сети и 0 распаковки!).
 */
export async function fetchCachedGzipBuffer(relGz, relFallback, { contentType = "application/octet-stream", priority = "high" } = {}) {
  const cacheKey = absAssetUrl(relFallback || relGz);
  const fromDisk = await diskGetBuffer(cacheKey);
  if (fromDisk) return fromDisk;

  if (typeof DecompressionStream === "function" && relGz) {
    try {
      const opts = { cache: "force-cache" };
      if (priority && priority !== "auto") opts.priority = priority;
      const resp = await fetch(absAssetUrl(relGz), opts);
      if (resp?.ok) {
        const gz = await resp.arrayBuffer();
        const raw = await gunzipBuffer(gz);
        if (raw && raw.byteLength > 0) {
          diskPutBuffer(cacheKey, raw, contentType);
          return raw;
        }
      }
    } catch { /* fallback below */ }
  }

  if (relFallback) {
    return await fetchCachedBuffer(relFallback, { contentType, priority });
  }
  return null;
}

/** Тихий прогрев сжатого `.gz` ассета в локальный дисковый кэш (без парсинга, eval и удержания буфера в ОЗУ!). */
export async function warmGzipAssetToDisk(relGz, relFallback, { contentType = "application/octet-stream" } = {}) {
  const cacheKey = absAssetUrl(relFallback || relGz);
  if (await diskHasKey(cacheKey)) return true;
  const buf = await fetchCachedGzipBuffer(relGz, relFallback, { contentType, priority: "low" });
  return !!buf;
}

let warmStartPackPromise = null;

/**
 * Тихий фоновый прогрев `data/tiles_start.pack` напрямую на диск (IndexedDB/CacheStorage)
 * без удержания тайлов в RAM и без загрузки тяжёлого `tile-stream.mjs` пока карта закрыта.
 */
export function warmStartTilesPackToDisk() {
  if (warmStartPackPromise) return warmStartPackPromise;
  warmStartPackPromise = (async () => {
    try {
      if (globalThis.localStorage?.getItem(START_PACK_MARK) === "1") return true;
      const resp = await fetch(absAssetUrl(START_PACK_URL), { cache: "force-cache", priority: "low" });
      if (!resp?.ok) return false;
      const buf = await resp.arrayBuffer();
      if (!buf || buf.byteLength < 8) return false;
      const dv = new DataView(buf);
      const hdrLen = dv.getUint32(0, true);
      if (hdrLen <= 0 || 4 + hdrLen > buf.byteLength) return false;
      const index = JSON.parse(new TextDecoder("utf-8").decode(new Uint8Array(buf, 4, hdrLen)));
      const bodyOff = 4 + hdrLen;
      const batch = [];
      for (const [k, [off, len]] of Object.entries(index)) {
        const folder = k.startsWith("f:") ? "continent-forest" : "continent-ground";
        const subKey = k.slice(2);
        const url = absAssetUrl(`${MOD_PATH}/assets/maps/${folder}/${subKey}.webp?v=24`);
        batch.push([url, buf.slice(bodyOff + off, bodyOff + off + len)]);
      }
      if (batch.length) diskPutBatch(batch, "image/webp");
      try { globalThis.localStorage?.setItem(START_PACK_MARK, "1"); } catch {}
      return true;
    } catch {
      return false;
    }
  })();
  return warmStartPackPromise;
}

/** Загружает и декодирует изображение (атлас / спрайт) из постоянного дискового кэша в ImageBitmap. */
export async function fetchCachedBitmap(relOrUrl, { priority = "high", bitmapOptions } = {}) {
  const buf = await fetchCachedBuffer(relOrUrl, { contentType: "image/webp", priority });
  if (!buf) return null;
  const blob = new Blob([buf], { type: "image/webp" });
  if (typeof createImageBitmap === "function") {
    return bitmapOptions ? createImageBitmap(blob, bitmapOptions) : createImageBitmap(blob);
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const objUrl = URL.createObjectURL(blob);
    img.onload = () => { URL.revokeObjectURL(objUrl); resolve(img); };
    img.onerror = err => { URL.revokeObjectURL(objUrl); reject(err); };
    img.src = objUrl;
  });
}

/**
 * Лёгкие метаданные поиска (~8.5 КБ gzip вместо 673 КБ world_bundle на старте мира).
 */
export async function loadLookupMeta() {
  if (lookupMetaPromise) return lookupMetaPromise;
  lookupMetaPromise = (async () => {
    try {
      const buf = await fetchCachedGzipBuffer(
        `${MOD_PATH}/data/lookup_meta.json.gz?v=1`,
        null,
        { contentType: "application/json", priority: "low" }
      );
      if (buf) {
        const data = JSON.parse(new TextDecoder("utf-8").decode(buf));
        if (data && Array.isArray(data.places)) return data;
      }
    } catch { /* fallback below */ }
    const wb = await loadWorldBundle();
    return wb ? { places: wb.places || [], realms: wb.realms?.features || [] } : null;
  })();
  return lookupMetaPromise;
}

/**
 * Единый сжатый пакет данных карты (`world_bundle.json.gz`, ~198 КБ вместо 642 КБ!):
 * 1 HTTP-запрос вместо 10 + постоянный кэш в IndexedDB игрока.
 */
export async function loadWorldBundle() {
  if (worldBundlePromise) return worldBundlePromise;
  worldBundlePromise = (async () => {
    try {
      const buf = await fetchCachedGzipBuffer(
        `${MOD_PATH}/data/world_bundle.json.gz?v=12`,
        `${MOD_PATH}/data/world_bundle.json?v=12`,
        { contentType: "application/json", priority: "high" }
      );
      if (!buf) return null;
      const text = new TextDecoder("utf-8").decode(buf);
      const data = JSON.parse(text);
      if (data && data.places && data.realms && data.roadsSea && data.rivers) {
        return data;
      }
      return null;
    } catch {
      return null;
    }
  })();
  return worldBundlePromise;
}

/**
 * Единый сжатый пакет всех PBF-шрифтов карты (`glyphs.pack.gz`, ~441 КБ = 1 HTTP-запрос вместо 16!):
 * кэшируется в IndexedDB, после 1-го захода отдаёт все глифы за 0 мс по сети!
 */
export async function loadGlyphPack() {
  if (glyphPackPromise) return glyphPackPromise;
  glyphPackPromise = (async () => {
    try {
      const buf = await fetchCachedGzipBuffer(
        `${MOD_PATH}/assets/glyphs/glyphs.pack.gz?v=1`,
        `${MOD_PATH}/assets/glyphs/glyphs.pack.bin?v=1`,
        { contentType: "application/octet-stream", priority: "high" }
      );
      if (!buf || buf.byteLength < 8) return null;
      const dv = new DataView(buf);
      const hdrLen = dv.getUint32(0, true);
      if (hdrLen <= 0 || 4 + hdrLen > buf.byteLength) return null;
      const hdrJson = new TextDecoder("utf-8").decode(new Uint8Array(buf, 4, hdrLen));
      const index = JSON.parse(hdrJson);
      const bodyOff = 4 + hdrLen;
      const map = new Map();
      for (const [key, [off, len]] of Object.entries(index)) {
        map.set(key, { buf, off: bodyOff + off, len });
      }
      return map;
    } catch {
      return null;
    }
  })();
  return glyphPackPromise;
}

/** Вспомогательный кэшированный JSON-запрос (fallback, если бандл недоступен). */
export async function fetchCachedJson(relOrUrl) {
  if (memJsonCache.has(relOrUrl)) return memJsonCache.get(relOrUrl);
  try {
    const buf = await fetchCachedBuffer(relOrUrl, { contentType: "application/json" });
    if (!buf) return null;
    const obj = JSON.parse(new TextDecoder("utf-8").decode(buf));
    memJsonCache.set(relOrUrl, obj);
    return obj;
  } catch {
    return null;
  }
}
