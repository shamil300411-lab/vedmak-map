// Статические проверки модуля vedmak-map без запуска Foundry.
// Запуск: node tools/check.mjs                    — всё
//         node tools/check.mjs code manifest data assets — только выбранные разделы
//
//  code     — синтаксис модулей (node --check), именованные импорты/экспорты (включая реэкспорты),
//             отсутствие циклических импортов (DFS), отсутствие устаревшего «-=…» и inline <svg> в ChatMessage;
//  manifest — валидность module.json и существование всех esmodules, styles, languages, packs;
//  data     — валидность JSON/GeoJSON в data/ и каталогах assets/*/*.json;
//  assets   — наличие критических ресурсов (assets/heraldry, assets/stamps, assets/trees и явных путей из кода/CSS).
// Ошибки дают код выхода 1, предупреждения — нет.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const SECTIONS = {
  code: "код",
  manifest: "манифест",
  data: "данные",
  assets: "ресурсы"
};
const selected = process.argv.slice(2).filter(a => a in SECTIONS);
const run = key => !selected.length || selected.includes(key);

const errors = new Map();
const warnings = new Map();
const add = (map, section, msg) => map.set(`[${section}] ${msg}`, (map.get(`[${section}] ${msg}`) ?? 0) + 1);
const err = (section, msg) => add(errors, section, msg);
const warn = (section, msg) => add(warnings, section, msg);

const read = f => fs.readFileSync(f, "utf8");
const rel = f => path.relative(ROOT, f).split(path.sep).join("/");

/** Рекурсивный список файлов с расширением в папке, если она существует. */
function listFiles(dir, ext) {
  if (!fs.existsSync(dir)) return [];
  const skip = new Set([".git", "node_modules", "dist", "graphify-out"]);
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skip.has(entry.name)) out.push(...listFiles(path.join(dir, entry.name), ext));
    } else if (entry.name.endsWith(ext)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out.sort();
}

/** Все строковые значения внутри JSON-объекта. */
function* walkStrings(obj) {
  if (typeof obj === "string") yield obj;
  else if (Array.isArray(obj)) for (const v of obj) yield* walkStrings(v);
  else if (obj && typeof obj === "object") for (const v of Object.values(obj)) yield* walkStrings(v);
}

/**
 * Убрать однострочные и многострочные комментарии, сохраняя строковые литералы и переносы строк,
 * чтобы регулярные выражения не срабатывали на закомментированные import/export.
 */
function stripComments(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];
    // Строки '...', "..." и шаблонные `...` (грубо, достаточно для верхнего уровня import/export)
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = src[i];
        out += c;
        if (c === "\\" && i + 1 < n) {
          out += src[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
        if (quote !== "`" && c === "\n") break;
      }
      continue;
    }
    if (ch === "/" && next === "/") {
      i += 2;
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && next === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Разобрать список вида `a, b as c, default as d` в массив `{ imported, local }`. */
function parseSpecList(raw) {
  const specs = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^([\w$]+)(?:\s+as\s+([\w$]+))?$/);
    if (m) specs.push({ imported: m[1], local: m[2] ?? m[1] });
  }
  return specs;
}

/* -------------------------------------------------------------------------- */
/*  1. Код: синтаксис, импорты/экспорты, циклы                                */
/* -------------------------------------------------------------------------- */

function parseModuleMeta(filePath) {
  const clean = stripComments(read(filePath));
  const localExports = new Set();
  const reExportsNamed = []; // { spec, specs: [{ imported, local }] }
  const reExportsStar = [];  // { spec, alias }
  const imports = [];        // { spec, kind, names: string[] }
  let hasDefault = false;

  // Прямые объявления: export [async] function|class|const|let|var name
  for (const m of clean.matchAll(/(?:^|[;\n])\s*export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([\w$]+)/g)) {
    localExports.add(m[1]);
  }
  // export default ...
  if (/(?:^|[;\n])\s*export\s+default\b/.test(clean)) {
    hasDefault = true;
    localExports.add("default");
  }
  // export { a, b as c } [from "./x.mjs"]
  for (const m of clean.matchAll(/(?:^|[;\n])\s*export\s*\{([^}]*)\}(?:\s*from\s*["']([^"']+)["'])?/g)) {
    const specs = parseSpecList(m[1]);
    if (m[2]) {
      reExportsNamed.push({ spec: m[2], specs });
    } else {
      for (const s of specs) {
        localExports.add(s.local);
        if (s.local === "default") hasDefault = true;
      }
    }
  }
  // export * [as ns] from "./x.mjs"
  for (const m of clean.matchAll(/(?:^|[;\n])\s*export\s*\*(?:\s+as\s+([\w$]+))?\s+from\s*["']([^"']+)["']/g)) {
    reExportsStar.push({ spec: m[2], alias: m[1] ?? null });
    if (m[1]) localExports.add(m[1]);
  }

  // Статические import ... from "..." и side-effect import "..."
  for (const m of clean.matchAll(/(?:^|[;\n])\s*import\s+([\s\S]*?)\s+from\s*["']([^"']+)["']/g)) {
    const clause = m[1].trim();
    const spec = m[2];
    const names = [];
    let needsDefault = false;
    const braceMatch = clause.match(/\{([^}]*)\}/);
    if (braceMatch) {
      for (const s of parseSpecList(braceMatch[1])) names.push(s.imported);
    }
    const beforeBrace = braceMatch ? clause.slice(0, braceMatch.index).replace(/,\s*$/, "").trim() : clause;
    if (beforeBrace && !beforeBrace.startsWith("*")) {
      needsDefault = true;
    }
    imports.push({ spec, names, needsDefault });
  }
  for (const m of clean.matchAll(/(?:^|[;\n])\s*import\s*["']([^"']+)["']/g)) {
    imports.push({ spec: m[1], names: [], needsDefault: false });
  }

  return { filePath, localExports, hasDefault, reExportsNamed, reExportsStar, imports };
}

function checkCode() {
  const S = SECTIONS.code;
  const moduleFiles = listFiles(path.join(ROOT, "module"), ".mjs");
  const toolFiles = listFiles(path.join(ROOT, "tools"), ".mjs");
  const allFiles = [...moduleFiles, ...toolFiles];

  // 1a. Синтаксис через node --check
  for (const f of allFiles) {
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    if (r.status !== 0) {
      const line = (r.stderr || "").split("\n").find(l => /Error|SyntaxError/.test(l)) ?? (r.stderr || "").trim();
      err(S, `${rel(f)}: ошибка синтаксиса — ${line}`);
    }
  }

  // 1b. Разбор экспортов и импортов
  const metaByPath = new Map();
  for (const f of allFiles) {
    metaByPath.set(path.normalize(f), parseModuleMeta(f));
  }

  const resolveRel = (fromFile, spec) => path.normalize(path.join(path.dirname(fromFile), spec));

  // Разрешаем эффективный набор экспортов каждого файла (с учётом реэкспортов, защищённо от циклов)
  const resolvedExports = new Map();
  const resolveExportsOf = (normPath, stack = new Set()) => {
    if (resolvedExports.has(normPath)) return resolvedExports.get(normPath);
    const meta = metaByPath.get(normPath);
    if (!meta) return null;
    if (stack.has(normPath)) return new Set(meta.localExports);
    stack.add(normPath);
    const names = new Set(meta.localExports);
    for (const rx of meta.reExportsNamed) {
      for (const s of rx.specs) names.add(s.local);
    }
    for (const rs of meta.reExportsStar) {
      if (rs.alias) {
        names.add(rs.alias);
      } else if (rs.spec.startsWith(".")) {
        const target = resolveRel(normPath, rs.spec);
        const sub = resolveExportsOf(target, stack);
        if (sub) {
          for (const n of sub) if (n !== "default") names.add(n);
        }
      }
    }
    stack.delete(normPath);
    resolvedExports.set(normPath, names);
    return names;
  };
  for (const normPath of metaByPath.keys()) resolveExportsOf(normPath);

  // 1c. Проверка всех относительных импортов и реэкспортов
  const graph = new Map(); // normPath -> Set<normPath>
  for (const [normPath, meta] of metaByPath) {
    const deps = new Set();
    graph.set(normPath, deps);

    for (const imp of meta.imports) {
      if (!imp.spec.startsWith(".")) continue;
      const target = resolveRel(normPath, imp.spec);
      deps.add(target);
      const targetExports = resolvedExports.get(target);
      if (!targetExports) {
        if (!fs.existsSync(target)) err(S, `${rel(normPath)}: нет модуля ${imp.spec}`);
        continue;
      }
      if (imp.needsDefault && !targetExports.has("default")) {
        err(S, `${rel(normPath)}: ${imp.spec} не имеет default-экспорта`);
      }
      for (const name of imp.names) {
        if (!targetExports.has(name)) {
          err(S, `${rel(normPath)}: ${imp.spec} не экспортирует «${name}»`);
        }
      }
    }

    for (const rx of meta.reExportsNamed) {
      if (!rx.spec.startsWith(".")) continue;
      const target = resolveRel(normPath, rx.spec);
      deps.add(target);
      const targetExports = resolvedExports.get(target);
      if (!targetExports) {
        if (!fs.existsSync(target)) err(S, `${rel(normPath)}: нет модуля для реэкспорта ${rx.spec}`);
        continue;
      }
      for (const s of rx.specs) {
        if (!targetExports.has(s.imported)) {
          err(S, `${rel(normPath)}: реэкспорт «${s.imported}» отсутствует в ${rx.spec}`);
        }
      }
    }

    for (const rs of meta.reExportsStar) {
      if (!rs.spec.startsWith(".")) continue;
      const target = resolveRel(normPath, rs.spec);
      deps.add(target);
      if (!resolvedExports.has(target) && !fs.existsSync(target)) {
        err(S, `${rel(normPath)}: нет модуля для export * from ${rs.spec}`);
      }
    }
  }

  // 1d. Детектор циклических импортов (3-цветный DFS по module/*.mjs)
  const moduleSet = new Set(moduleFiles.map(f => path.normalize(f)));
  const color = new Map(); // 0/undef = white, 1 = gray, 2 = black
  const pathStack = [];
  const reportedCycles = new Set();

  const dfs = node => {
    color.set(node, 1);
    pathStack.push(node);
    for (const next of (graph.get(node) ?? [])) {
      if (!moduleSet.has(next)) continue;
      const st = color.get(next) ?? 0;
      if (st === 1) {
        const idx = pathStack.indexOf(next);
        const cycle = [...pathStack.slice(idx), next].map(rel);
        // Канонизируем ключ цикла, чтобы не дублировать его с разных точек входа
        const loop = cycle.slice(0, -1);
        const minIdx = loop.reduce((bi, v, i) => (v < loop[bi] ? i : bi), 0);
        const canon = [...loop.slice(minIdx), ...loop.slice(0, minIdx), loop[minIdx]].join(" → ");
        if (!reportedCycles.has(canon)) {
          reportedCycles.add(canon);
          err(S, `циклический импорт: ${canon}`);
        }
      } else if (st === 0) {
        dfs(next);
      }
    }
    pathStack.pop();
    color.set(node, 2);
  };

  for (const node of moduleSet) {
    if ((color.get(node) ?? 0) === 0) dfs(node);
  }

  // 1e. Проверка устаревших ключей Foundry v14 («-=…») и inline <svg> внутри ChatMessage.create
  for (const f of moduleFiles) {
    const raw = read(f);
    raw.split("\n").forEach((line, i) => {
      if (/["'`.]-=[\w$]/.test(line) && !/^\s*\/\//.test(line)) {
        err(S, `${rel(f)}:${i + 1}: удаление ключа «-=…» устарело в Foundry v14 — используйте _del`);
      }
    });
    // Проверяем все вызовы ChatMessage.create(...) на отсутствие inline <svg>
    for (const m of raw.matchAll(/ChatMessage\.create\s*\(/g)) {
      let depth = 1;
      let j = m.index + m[0].length;
      const start = j;
      while (depth > 0 && j < raw.length) {
        if (raw[j] === "(") depth++;
        else if (raw[j] === ")") depth--;
        j++;
      }
      const snippet = raw.slice(start, j);
      if (/<svg\b/i.test(snippet)) {
        const lineNum = raw.slice(0, m.index).split("\n").length;
        err(S, `${rel(f)}:${lineNum}: inline <svg> внутри ChatMessage.create запрещён — используйте Font Awesome (<i class="fa-solid ...">)`);
      }
    }
  }

  return `${moduleFiles.length} модулей, ${toolFiles.length} утилит, циклов — ${reportedCycles.size}`;
}

/* -------------------------------------------------------------------------- */
/*  2. Манифест module.json                                                   */
/* -------------------------------------------------------------------------- */

function checkManifest() {
  const S = SECTIONS.manifest;
  const manifestPath = path.join(ROOT, "module.json");
  if (!fs.existsSync(manifestPath)) {
    err(S, "module.json отсутствует");
    return "нет файла";
  }
  let manifest;
  try {
    manifest = JSON.parse(read(manifestPath));
  } catch (e) {
    err(S, `module.json: невалидный JSON — ${e.message}`);
    return "ошибка JSON";
  }

  for (const reqField of ["id", "title", "version"]) {
    if (!manifest[reqField]) err(S, `module.json: отсутствует обязательное поле «${reqField}»`);
  }

  const needed = [
    ...(manifest.esmodules ?? []),
    ...(manifest.scripts ?? []),
    ...(manifest.styles ?? []),
    ...(manifest.languages ?? []).map(l => l.path),
    ...(manifest.packs ?? []).map(p => p.path)
  ];
  for (const s of walkStrings(manifest)) {
    if (s.startsWith("modules/vedmak-map/")) needed.push(s.slice("modules/vedmak-map/".length));
  }

  const unique = [...new Set(needed.filter(Boolean))];
  for (const p of unique) {
    if (!fs.existsSync(path.join(ROOT, p))) err(S, `module.json: нет файла ${p}`);
  }
  return `v${manifest.version || "?"}, ${unique.length} путей`;
}

/* -------------------------------------------------------------------------- */
/*  3. Данные: data/*.json и data/*.geojson                                   */
/* -------------------------------------------------------------------------- */

function checkGeoJSON(filePath, obj, S) {
  if (!obj || obj.type !== "FeatureCollection" || !Array.isArray(obj.features)) {
    err(S, `${rel(filePath)}: ожидался FeatureCollection с массивом features`);
    return 0;
  }
  let bad = 0;
  for (let i = 0; i < obj.features.length; i++) {
    const feat = obj.features[i];
    if (!feat || feat.type !== "Feature" || !feat.geometry?.type || !Array.isArray(feat.geometry.coordinates)) {
      bad++;
    }
  }
  if (bad > 0) err(S, `${rel(filePath)}: некорректных объектов Feature — ${bad}`);
  return obj.features.length;
}

function checkData() {
  const S = SECTIONS.data;
  const dataDir = path.join(ROOT, "data");
  const jsonFiles = listFiles(dataDir, ".json");
  const geoFiles = listFiles(dataDir, ".geojson");
  const catalogJsonFiles = [
    path.join(ROOT, "assets/heraldry/atlas.json"),
    path.join(ROOT, "assets/stamps/catalog.json"),
    path.join(ROOT, "assets/stamps/atlas.json"),
    path.join(ROOT, "assets/stamps/atlas_hd.json"),
    path.join(ROOT, "assets/trees/catalog.json")
  ].filter(f => fs.existsSync(f));

  let totalFeatures = 0;
  let parsedCount = 0;

  for (const f of [...jsonFiles, ...catalogJsonFiles]) {
    try {
      const obj = JSON.parse(read(f));
      parsedCount++;
      if (path.basename(f) === "places_1272.json") {
        if (!Array.isArray(obj)) {
          err(S, `${rel(f)}: ожидался массив поселений`);
        } else {
          const seenIds = new Set();
          for (const p of obj) {
            if (!p?.id || !p?.ru || !Number.isFinite(Number(p.lng)) || !Number.isFinite(Number(p.lat))) {
              err(S, `${rel(f)}: некорректная запись поселения (${p?.id || p?.ru || "?"})`);
            }
            if (p?.id) {
              if (seenIds.has(p.id)) err(S, `${rel(f)}: дубликат id поселения «${p.id}»`);
              seenIds.add(p.id);
            }
          }
        }
      }
    } catch (e) {
      err(S, `${rel(f)}: невалидный JSON — ${e.message}`);
    }
  }

  for (const f of geoFiles) {
    try {
      const obj = JSON.parse(read(f));
      parsedCount++;
      totalFeatures += checkGeoJSON(f, obj, S);
    } catch (e) {
      err(S, `${rel(f)}: невалидный GeoJSON — ${e.message}`);
    }
  }

  return `${parsedCount} JSON/GeoJSON (${totalFeatures} геообъектов)`;
}

/* -------------------------------------------------------------------------- */
/*  4. Критические ресурсы: heraldry, stamps, trees, ссылки в коде и стилях   */
/* -------------------------------------------------------------------------- */

function checkAssets() {
  const S = SECTIONS.assets;
  let checked = 0;
  const requireFile = (relPath, origin) => {
    checked++;
    const full = path.join(ROOT, relPath);
    if (!fs.existsSync(full)) err(S, `${origin}: отсутствует ресурс ${relPath}`);
  };

  // 4a. Геральдика (assets/heraldry)
  const heraldryAtlasJson = path.join(ROOT, "assets/heraldry/atlas.json");
  requireFile("assets/heraldry/atlas.json", "heraldry");
  requireFile("assets/heraldry/atlas.webp", "heraldry");
  const heraldIds = new Set();
  if (fs.existsSync(heraldryAtlasJson)) {
    try {
      const atlas = JSON.parse(read(heraldryAtlasJson));
      for (const id of Object.keys(atlas?.rects ?? {})) heraldIds.add(id);
    } catch { /* уже поймано в checkData */ }
  }
  // Также берём ключи HERALDRY_SPECS из module/realms.mjs
  const realmsPath = path.join(ROOT, "module/realms.mjs");
  if (fs.existsSync(realmsPath)) {
    const src = stripComments(read(realmsPath));
    const m = src.match(/const\s+HERALDRY_SPECS\s*=\s*\{([\s\S]*?)\n\};/);
    if (m) {
      for (const km of m[1].matchAll(/^\s*([\w$]+)\s*:\s*\{/gm)) heraldIds.add(km[1]);
    }
  }
  for (const id of heraldIds) {
    requireFile(`assets/heraldry/${id}.webp`, `heraldry(${id})`);
  }

  // 4b. Штампы поселений (assets/stamps) и ссылки из data/places_1272.json
  const stampsCatalogPath = path.join(ROOT, "assets/stamps/catalog.json");
  requireFile("assets/stamps/catalog.json", "stamps");
  requireFile("assets/stamps/atlas.json", "stamps");
  requireFile("assets/stamps/atlas.webp", "stamps");
  requireFile("assets/stamps/atlas_hd.json", "stamps");
  requireFile("assets/stamps/atlas_hd.webp", "stamps");
  requireFile("assets/stamps/_glade.webp", "stamps");
  const stampIds = new Set();
  if (fs.existsSync(stampsCatalogPath)) {
    try {
      const cat = JSON.parse(read(stampsCatalogPath));
      if (Array.isArray(cat)) {
        for (const item of cat) {
          if (item?.id) stampIds.add(item.id);
          if (item?.file) requireFile(`assets/stamps/${item.file}`, `stamps/catalog.json(${item.id})`);
        }
      }
    } catch { /* поймано в checkData */ }
  }
  // Проверяем объединение atlas.json ∪ atlas_hd.json (без дублей и пропусков)
  const atlasPath = path.join(ROOT, "assets/stamps/atlas.json");
  const atlasHdPath = path.join(ROOT, "assets/stamps/atlas_hd.json");
  if (fs.existsSync(atlasPath) && fs.existsSync(atlasHdPath) && stampIds.size) {
    try {
      const aBase = JSON.parse(read(atlasPath));
      const aHd = JSON.parse(read(atlasHdPath));
      const baseKeys = new Set(Object.keys(aBase?.rects ?? {}));
      const hdKeys = new Set(Object.keys(aHd?.rects ?? {}));
      const unionKeys = new Set([...baseKeys, ...hdKeys]);
      if (!unionKeys.has("_glade")) err(S, "stamps atlas: отсутствует _glade в atlas.json ∪ atlas_hd.json");
      for (const id of stampIds) {
        if (!unionKeys.has(id)) err(S, `stamps atlas: штамп «${id}» отсутствует в atlas.json ∪ atlas_hd.json`);
      }
      for (const [label, meta] of [["atlas.json", aBase], ["atlas_hd.json", aHd]]) {
        const sw = Number(meta?.w) || 0, sh = Number(meta?.h) || 0;
        for (const [id, r] of Object.entries(meta?.rects ?? {})) {
          if (!Array.isArray(r) || r.length < 4 || r[0] < 0 || r[1] < 0 || r[0] + r[2] > sw || r[1] + r[3] > sh) {
            err(S, `assets/stamps/${label} (${id}): некорректные границы rect [${r}] при размере ${sw}×${sh}`);
          }
        }
      }
    } catch { /* поймано в checkData */ }
  }
  const placesPath = path.join(ROOT, "data/places_1272.json");
  if (fs.existsSync(placesPath) && stampIds.size) {
    try {
      const places = JSON.parse(read(placesPath));
      if (Array.isArray(places)) {
        for (const p of places) {
          if (p?.stamp && !stampIds.has(p.stamp)) {
            err(S, `data/places_1272.json (${p.id}): штамп «${p.stamp}» отсутствует в assets/stamps/catalog.json`);
          }
        }
      }
    } catch { /* поймано в checkData */ }
  }

  // 4c. Деревья (assets/trees)
  const treesCatalogPath = path.join(ROOT, "assets/trees/catalog.json");
  requireFile("assets/trees/catalog.json", "trees");
  let treeCount = 0;
  if (fs.existsSync(treesCatalogPath)) {
    try {
      const tcat = JSON.parse(read(treesCatalogPath));
      if (tcat && typeof tcat === "object") {
        for (const key of Object.keys(tcat)) {
          treeCount++;
          requireFile(`assets/trees/${key}.webp`, `trees/catalog.json(${key})`);
        }
      }
    } catch { /* поймано в checkData */ }
  }

  // 4d. Явные статические пути assets/... в module/*.mjs и styles/*.css
  const moduleFiles = listFiles(path.join(ROOT, "module"), ".mjs");
  const seenRefs = new Set();
  for (const f of moduleFiles) {
    const clean = stripComments(read(f));
    for (const m of clean.matchAll(/(?:\$\{MOD_PATH\}\/|\.\.\/)(assets\/[A-Za-z0-9_\-./]+?\.(?:webp|png|jpe?g|svg|json|bin|gz|woff2|ttf|wasm))/g)) {
      const p = m[1];
      if (p.includes("${") || p.includes("*")) continue;
      // glyphs.pack.bin — опциональный fallback рядом с glyphs.pack.gz
      if (p === "assets/glyphs/glyphs.pack.bin" && fs.existsSync(path.join(ROOT, "assets/glyphs/glyphs.pack.gz"))) continue;
      const key = `${rel(f)}|${p}`;
      if (seenRefs.has(key)) continue;
      seenRefs.add(key);
      requireFile(p, rel(f));
    }
  }
  const cssFiles = listFiles(path.join(ROOT, "styles"), ".css");
  for (const f of cssFiles) {
    const css = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/url\(\s*["']?\.\.\/(assets\/[^"')?#]+)["']?\s*\)/g)) {
      requireFile(m[1], rel(f));
    }
  }

  return `${checked} проверок (${heraldIds.size} гербов, ${stampIds.size} штампов, ${treeCount} деревьев и ссылки кода)`;
}

/* -------------------------------------------------------------------------- */

const summary = [];
if (run("code")) summary.push(`${SECTIONS.code}: ${checkCode()}`);
if (run("manifest")) summary.push(`${SECTIONS.manifest}: ${checkManifest()}`);
if (run("data")) summary.push(`${SECTIONS.data}: ${checkData()}`);
if (run("assets")) summary.push(`${SECTIONS.assets}: ${checkAssets()}`);

const print = (title, map, limit) => {
  if (!map.size) return;
  console.log(`\n${title} (${map.size}):`);
  const lines = [...map].map(([msg, n]) => (n > 1 ? `${msg} — ${n}×` : msg));
  for (const line of lines.slice(0, limit)) console.log(`  ${line}`);
  if (lines.length > limit) console.log(`  … и ещё ${lines.length - limit}`);
};

console.log(`Проверено — ${summary.join("; ")}.`);
print("Ошибки", errors, 100);
print("Предупреждения", warnings, 25);
console.log(errors.size ? `\nИтог: ошибок ${errors.size}.` : "\nИтог: ошибок нет.");
process.exitCode = errors.size ? 1 : 0;
