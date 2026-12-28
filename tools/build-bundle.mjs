// Пересобрать бандлы `vedmak-map` для быстрого старта и работы по Radmin VPN:
// - vedmak-map.bundle.mjs + chunks/*.mjs — code-split ESM из module/main.mjs;
// - terrain-worker.bundle.mjs            — автономный ESM-бандл воркера покраски тайлов из module/terrain-worker.mjs;
// - forest-worker.bundle.mjs             — автономный ESM-бандл воркера Live HD лесов из module/forest-worker.mjs;
// - styles/continent-map.min.css         — минифицированный CSS из styles/continent-map.css.
//
//   node tools/build-bundle.mjs          — собрать всё
//   node tools/build-bundle.mjs --check  — сравнить с собранным (код выхода 1, если устарело)
//
// Нужен esbuild: путь в переменной ESBUILD, локальный .ds-sync или соседний ../vedmak/.ds-sync.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PARENT = path.dirname(ROOT);
const NAME = path.basename(ROOT);
const OUT_MAIN = path.join(ROOT, "vedmak-map.bundle.mjs");
const OUT_WORKER = path.join(ROOT, "terrain-worker.bundle.mjs");
const OUT_FOREST_WORKER = path.join(ROOT, "forest-worker.bundle.mjs");
const CHUNKS_DIR = path.join(ROOT, "chunks");
const CSS_DIR = path.join(ROOT, "styles");
const CSS_OUT = path.join(CSS_DIR, "continent-map.min.css");
const check = process.argv.includes("--check");

const candidates = [
  process.env.ESBUILD,
  path.join(ROOT, ".ds-sync/node_modules/esbuild/bin/esbuild"),
  path.join(PARENT, "vedmak/.ds-sync/node_modules/esbuild/bin/esbuild")
].filter(Boolean);
const esbuild = candidates.find(p => fs.existsSync(p));
if (!esbuild) {
  console.error(`esbuild не найден: ${candidates.join(", ")}. Укажите путь в переменной ESBUILD.`);
  process.exit(2);
}

const outDir = check ? path.join(os.tmpdir(), `vedmak-map-bundle-check-${process.pid}`) : ROOT;
if (check) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
} else {
  fs.rmSync(CHUNKS_DIR, { recursive: true, force: true });
}

// 1. Основной code-split ESM-бандл (лёгкий boot + ленивые чанки map-runtime / inspector-* / cloud-shadows / fallback)
execFileSync(process.execPath, [
  esbuild,
  `vedmak-map.bundle=${NAME}/module/main.mjs`,
  "--bundle", "--splitting", "--format=esm",
  "--out-extension:.js=.mjs", "--minify", "--keep-names", "--charset=utf8", "--legal-comments=none",
  "--define:__VM_BUNDLED__=true",
  "--banner:js=/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */",
  "--chunk-names=chunks/[name]-[hash]",
  `--outdir=${outDir}`,
  "--log-level=warning"
], { cwd: PARENT, stdio: "inherit" });

// 2. Автономный бандл Web Worker (`terrain-worker.bundle.mjs`)
const workerOutPath = path.join(outDir, "terrain-worker.bundle.mjs");
execFileSync(process.execPath, [
  esbuild,
  `${NAME}/module/terrain-worker.mjs`,
  "--bundle", "--format=esm",
  "--minify", "--charset=utf8", "--legal-comments=none",
  "--define:__VM_BUNDLED__=true",
  "--banner:js=/* vedmak-map terrain worker bundle — built from module/terrain-worker.mjs */",
  `--outfile=${workerOutPath}`,
  "--log-level=warning"
], { cwd: PARENT, stdio: "inherit" });

// 2b. Автономный бандл Web Worker Live HD лесов (`forest-worker.bundle.mjs`)
const forestWorkerOutPath = path.join(outDir, "forest-worker.bundle.mjs");
execFileSync(process.execPath, [
  esbuild,
  `${NAME}/module/forest-worker.mjs`,
  "--bundle", "--format=esm",
  "--minify", "--charset=utf8", "--legal-comments=none",
  "--define:__VM_BUNDLED__=true",
  "--banner:js=/* vedmak-map forest worker bundle — built from module/forest-worker.mjs */",
  `--outfile=${forestWorkerOutPath}`,
  "--log-level=warning"
], { cwd: PARENT, stdio: "inherit" });

// 3.5. Компактные метаданные поиска (data/lookup_meta.json.gz ~8.5 КБ вместо полного 673 КБ world_bundle на ready)
const wbPath = path.join(ROOT, "data", "world_bundle.json");
const lmOut = path.join(ROOT, "data", "lookup_meta.json.gz");
if (!check && fs.existsSync(wbPath)) {
  const wb = JSON.parse(fs.readFileSync(wbPath, "utf8"));
  const meta = {
    places: (wb.places || []).map(p => ({
      id: p.id, ru: p.ru, lng: p.lng, lat: p.lat, tier: p.tier, minZoom: p.minZoom,
      stamp: p.stamp, naval: p.naval, realm: p.realm,
      actorUuid: p.actorUuid, sceneUuid: p.sceneUuid, journalUuid: p.journalUuid,
      tomeUuids: p.tomeUuids, gmOnly: p.gmOnly
    })),
    realms: (wb.realms?.features || []).map(f => ({ properties: f.properties }))
  };
  const nextLm = zlib.gzipSync(Buffer.from(JSON.stringify(meta)), { level: 9 });
  const prevLm = fs.existsSync(lmOut) ? fs.readFileSync(lmOut) : null;
  if (!prevLm || !prevLm.equals(nextLm)) fs.writeFileSync(lmOut, nextLm);
}

// 4. Минифицированный CSS (`styles/continent-map.min.css`)
const cssEntry = `@imp` + `ort "./continent-map.css";`;
const cssBuf = execFileSync(process.execPath, [
  esbuild,
  "--bundle", "--minify", "--loader=css",
  "--external:../assets/*", "--external:assets/*"
], { cwd: CSS_DIR, input: cssEntry });

function listChunkMap(baseDir) {
  const dir = path.join(baseDir, "chunks");
  if (!fs.existsSync(dir)) return new Map();
  return new Map(
    fs.readdirSync(dir).filter(f => f.endsWith(".mjs")).sort()
      .map(f => [f, fs.readFileSync(path.join(dir, f))])
  );
}

const cssOld = fs.existsSync(CSS_OUT) ? fs.readFileSync(CSS_OUT) : null;
const cssSame = !!cssOld && cssBuf.toString("utf8").trim() === cssOld.toString("utf8").trim();

if (check) {
  const targetMain = path.join(outDir, "vedmak-map.bundle.mjs");
  const mainSame = fs.existsSync(OUT_MAIN) && fs.readFileSync(targetMain).equals(fs.readFileSync(OUT_MAIN));
  const workerSame = fs.existsSync(OUT_WORKER) && fs.readFileSync(workerOutPath).equals(fs.readFileSync(OUT_WORKER));
  const forestWorkerSame = fs.existsSync(OUT_FOREST_WORKER) && fs.readFileSync(forestWorkerOutPath).equals(fs.readFileSync(OUT_FOREST_WORKER));
  const nextChunks = listChunkMap(outDir);
  const curChunks = listChunkMap(ROOT);
  const chunksSame = nextChunks.size === curChunks.size
    && [...nextChunks.entries()].every(([k, v]) => curChunks.has(k) && curChunks.get(k).equals(v));
  fs.rmSync(outDir, { recursive: true, force: true });

  console.log(mainSame && chunksSame
    ? `vedmak-map.bundle.mjs + chunks/ (${curChunks.size} шт.) совпадают с исходниками.`
    : "vedmak-map.bundle.mjs / chunks/ устарели: node tools/build-bundle.mjs");
  console.log(workerSame
    ? "terrain-worker.bundle.mjs совпадает с исходниками."
    : "terrain-worker.bundle.mjs устарел: node tools/build-bundle.mjs");
  console.log(forestWorkerSame
    ? "forest-worker.bundle.mjs совпадает с исходниками."
    : "forest-worker.bundle.mjs устарел: node tools/build-bundle.mjs");
  console.log(cssSame
    ? "styles/continent-map.min.css совпадает со стилями."
    : "styles/continent-map.min.css устарел: node tools/build-bundle.mjs");
  process.exit(mainSame && chunksSame && workerSame && forestWorkerSame && cssSame ? 0 : 1);
}

const builtChunks = listChunkMap(ROOT);
const chunksKb = [...builtChunks.values()].reduce((s, b) => s + b.length, 0) / 1024;
console.log(`Собран ${path.relative(ROOT, OUT_MAIN)} (${(fs.statSync(OUT_MAIN).size / 1024).toFixed(1)} КБ старт) + chunks/ (${builtChunks.size} шт., ${chunksKb.toFixed(1)} КБ лениво).`);
console.log(`Собран ${path.relative(ROOT, OUT_WORKER)} (${(fs.statSync(OUT_WORKER).size / 1024).toFixed(1)} КБ).`);
console.log(`Собран ${path.relative(ROOT, OUT_FOREST_WORKER)} (${(fs.statSync(OUT_FOREST_WORKER).size / 1024).toFixed(1)} КБ).`);
if (cssSame) {
  console.log("Стили не менялись: styles/continent-map.min.css прежний.");
} else {
  fs.writeFileSync(CSS_OUT, cssBuf);
  console.log(`Собран styles/continent-map.min.css (${(cssBuf.length / 1024).toFixed(1)} КБ).`);
}
