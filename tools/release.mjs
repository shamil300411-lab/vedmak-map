// Собрать выпуск модуля `vedmak-map` для установки в Foundry VTT по ссылке-манифесту.
// Запуск: node tools/release.mjs 1.9.0
// Результат: dist/vedmak-map/ (содержимое архива) и dist/module.json (манифест выпуска).
// Архив dist/vedmak-map.zip делает workflow выпуска (.github/workflows/release.yml).
//
// В выпуск попадают только боевые бандлы, сжатые ассеты и манифест — без исходников module/,
// служебных скриптов tools/, документации docs/, графа graphify-out/ и несжатых дублей.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "https://github.com/shamil300411-lab/vedmak-map";
const DIST = path.join(ROOT, "dist");
const OUT = path.join(DIST, "vedmak-map");

const version = (process.argv[2] ?? "").replace(/^v/, "");
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("Укажите версию: node tools/release.mjs 1.9.0");
  process.exit(1);
}

/** Папки, которые не входят в установочный архив модуля (разработка, исходники, дубли шрифтов). */
const EXCLUDE_DIRS = [
  ".github/",
  ".claude/",
  "tools/",
  "docs/",
  "module/",
  "graphify-out/",
  "assets/glyphs/Noto Sans Regular/",
  "assets/glyphs/Noto Sans Bold/",
  "assets/glyphs/Noto Sans Italic/",
  "assets/glyphs/Old Standard Regular/",
  "assets/glyphs/Old Standard Bold/",
  "assets/glyphs/Old Standard Italic/",
  "assets/glyphs/Vedmak Display/"
];

/** Точные файлы и маски, исключаемые из архива (несжатые дубли .gz/.pack и служебные файлы). */
const EXCLUDE_NAMES = new Set([
  ".gitignore", ".gitattributes", ".graphifyignore", "README.md",
  "maplibre-gl.js", "continent_dem.bin", "world_bundle.json", "vedmak_terrain.wasm", "continent-map.css",
  "galleon.webp", "drakkar.webp", "whale.webp", "cog.webp", "kraken.webp", "leviathan.webp", "serpent.webp",
  "realms_1272.geojson", "terrain_probe.json", "roads_sea.geojson", "rivers.geojson",
  "labels.json", "places_1272.json", "realm_edges.geojson", "marsh_tuft.webp"
]);

function shouldExclude(relPath) {
  if (EXCLUDE_DIRS.some(p => relPath === p.slice(0, -1) || relPath.startsWith(p))) return true;
  const base = path.posix.basename(relPath);
  if (EXCLUDE_NAMES.has(base)) return true;
  if (/^med_.*\.svg$/i.test(base)) return true;
  if (/^(?:tree|desert)_.*\.webp$/i.test(base)) return true;
  return false;
}

// 1. Собрать список файлов из git (fallback: рекурсивный обход, если тест без git)
fs.rmSync(DIST, { recursive: true, force: true });
let files = [];
try {
  files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8" }).split("\0").filter(Boolean);
} catch {
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if ([".git", "dist", "node_modules"].includes(e.name)) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else files.push(path.relative(ROOT, full).split(path.sep).join("/"));
    }
  };
  walk(ROOT);
}

let copied = 0;
let skipped = 0;
for (const file of files) {
  if (shouldExclude(file)) { skipped++; continue; }
  const src = path.join(ROOT, file);
  if (!fs.existsSync(src)) continue;
  const dst = path.join(OUT, file);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
  copied++;
}

// 2. Манифест выпуска: версия и закреплённая ссылка на архив именно этой версии
const manifestPath = path.join(OUT, "module.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
manifest.version = version;
manifest.url = REPO;
manifest.manifest = `${REPO}/releases/latest/download/module.json`;
manifest.download = `${REPO}/releases/download/v${version}/vedmak-map.zip`;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

// 3. Проверка обязательных бандлов внутри выпуска
for (const req of ["module.json", "vedmak-map.bundle.mjs", "terrain-worker.bundle.mjs", "forest-worker.bundle.mjs", "styles/continent-map.min.css"]) {
  if (!fs.existsSync(path.join(OUT, req))) {
    throw new Error(`В выпуске отсутствует обязательный файл: ${req}`);
  }
}

fs.copyFileSync(manifestPath, path.join(DIST, "module.json"));
console.log(`Выпуск vedmak-map ${version}: ${copied} файлов (исключено служебных/дублей: ${skipped}).`);
console.log("Готово: dist/vedmak-map/ и dist/module.json.");
