// Пересборка бинарных пакетов `data/tiles_start.pack` и `assets/trees/trees.pack`
// + вычисление компактной битовой маски непустых лесных тайлов для `module/tile-stream.mjs`.
// Запуск: node tools/rebuild-packs.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Exact CONTINENT_TILE_RANGES matching module/tile-stream.mjs
const CONTINENT_TILE_RANGES = {
  4: [6, 9, 6, 9],
  5: [13, 18, 13, 18],
  6: [29, 35, 28, 35],
  7: [59, 70, 57, 71],
  8: [118, 140, 114, 143]
};

// Reference 582-byte 100%-transparent empty forest WebP tile (verified alpha_max === 0 across all 287 tiles)
const EMPTY_FOREST_SAMPLE = fs.readFileSync(path.join(ROOT, "assets/maps/continent-forest/4/6/6.webp"));

function isEmptyForestBuf(buf) {
  return buf.length === EMPTY_FOREST_SAMPLE.length && buf.equals(EMPTY_FOREST_SAMPLE);
}

function packBinary(headerObj, blobs) {
  const hdrBuf = Buffer.from(JSON.stringify(headerObj), "utf8");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32LE(hdrBuf.length, 0);
  return Buffer.concat([lenBuf, hdrBuf, ...blobs]);
}

/* 1. Rebuild data/tiles_start.pack:
 *    - g:5 x=14..17, y=14..16 (all 12 initial visible ground tiles at center=[-1.8, 7.6], zoom=5.0, tileSize=512)
 *    - f:6 x=29..35, y=28..32 (all non-empty initial visible forest tiles up to 1920x1080, tileSize=256)
 *    - g:4 x=7..8, y=7..8     (all 4 bounds-clipped z=4 overview ground tiles)
 *    - f:4 x=7..8, y=7..8     (all 4 non-empty bounds-clipped z=4 overview forest tiles)
 */
function buildStartTilesPack() {
  const index = {};
  const blobs = [];
  let offset = 0;
  let skippedEmpty = 0;
  const counts = {};

  const addTile = (kind, z, x, y) => {
    const folder = kind === "forest" ? "continent-forest" : "continent-ground";
    const p = path.join(ROOT, "assets/maps", folder, String(z), String(x), `${y}.webp`);
    if (!fs.existsSync(p)) return;
    const buf = fs.readFileSync(p);
    if (kind === "forest" && isEmptyForestBuf(buf)) {
      skippedEmpty++;
      return;
    }
    const prefix = kind === "forest" ? "f" : "g";
    const key = `${prefix}:${z}/${x}/${y}`;
    index[key] = [offset, buf.length];
    blobs.push(buf);
    offset += buf.length;
    const ck = `${prefix}:${z}`;
    counts[ck] = (counts[ck] || 0) + 1;
  };

  for (let x = 14; x <= 17; x++) for (let y = 14; y <= 16; y++) addTile("ground", 5, x, y);
  for (let x = 29; x <= 35; x++) for (let y = 28; y <= 32; y++) addTile("forest", 6, x, y);
  for (let x = 7; x <= 8; x++) for (let y = 7; y <= 8; y++) addTile("ground", 4, x, y);
  for (let x = 7; x <= 8; x++) for (let y = 7; y <= 8; y++) addTile("forest", 4, x, y);

  const outPath = path.join(ROOT, "data/tiles_start.pack");
  const prevSize = fs.existsSync(outPath) ? fs.statSync(outPath).size : 0;
  const packed = packBinary(index, blobs);
  fs.writeFileSync(outPath, packed);
  console.log(`data/tiles_start.pack: ${prevSize} -> ${packed.length} bytes (${Object.keys(index).length} tiles, skipped ${skippedEmpty} empty):`, counts);
}

/* 2. Build assets/trees/trees.pack:
 *    All 82 untouched assets/trees/*.webp + catalog.json metadata in 1 binary file.
 */
function buildTreesPack() {
  const treesDir = path.join(ROOT, "assets/trees");
  const catalog = JSON.parse(fs.readFileSync(path.join(treesDir, "catalog.json"), "utf8"));
  const entries = {};
  const blobs = [];
  let offset = 0;

  for (const key of Object.keys(catalog).sort()) {
    const p = path.join(treesDir, `${key}.webp`);
    const buf = fs.readFileSync(p);
    entries[key] = [offset, buf.length];
    blobs.push(buf);
    offset += buf.length;
  }

  const outPath = path.join(treesDir, "trees.pack");
  const packed = packBinary({ catalog, entries }, blobs);
  fs.writeFileSync(outPath, packed);
  console.log(`assets/trees/trees.pack: ${packed.length} bytes (${Object.keys(entries).length} sprites + catalog.json)`);
}

/* 3. Compute exact non-empty forest tile bitset across z=4..8 */
function computeForestBitset() {
  let totalBits = 0;
  const zOffsets = {};
  for (const z of [4, 5, 6, 7, 8]) {
    const [x0, x1, y0, y1] = CONTINENT_TILE_RANGES[z];
    zOffsets[z] = totalBits;
    totalBits += (x1 - x0 + 1) * (y1 - y0 + 1);
  }
  const bytes = Buffer.alloc(Math.ceil(totalBits / 8));
  let bit = 0;
  let nonEmpty = 0;
  let empty = 0;
  for (const z of [4, 5, 6, 7, 8]) {
    const [x0, x1, y0, y1] = CONTINENT_TILE_RANGES[z];
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const p = path.join(ROOT, "assets/maps/continent-forest", String(z), String(x), `${y}.webp`);
        const buf = fs.readFileSync(p);
        if (isEmptyForestBuf(buf)) {
          empty++;
        } else {
          bytes[bit >> 3] |= (1 << (bit & 7));
          nonEmpty++;
        }
        bit++;
      }
    }
  }
  const b64 = bytes.toString("base64");
  console.log(`Forest non-empty bitset: ${totalBits} tiles (${nonEmpty} non-empty, ${empty} empty), ${bytes.length} raw bytes, ${b64.length} base64 chars`);
  console.log("FOREST_NONEMPTY_B64 =", JSON.stringify(b64));
  console.log("FOREST_BITSET_OFFSETS =", JSON.stringify(zOffsets));
}

buildStartTilesPack();
buildTreesPack();
computeForestBitset();
