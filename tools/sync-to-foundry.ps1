param(
  [switch]$Test
)

$ErrorActionPreference = "Stop"
$Src = "D:\Witcher\vedmak-map"
$Dst = if ($Test) {
  "D:\Witcher\_foundry_test\Data\modules\vedmak-map"
} else {
  "D:\FoundryVTT-WindowsPortable-14.365\Data\modules\vedmak-map"
}

New-Item -ItemType Directory -Force -Path $Dst | Out-Null

# Копируем строго модуль без служебных файлов разработки, неиспользуемых глифов/спрайтов и несжатых дублей
$rcArgs = @(
  $Src, $Dst, "/MIR", "/R:2", "/W:1",
  "/XD",
    "tools", ".git", "graphify-out", "module",
    "Noto Sans Regular", "Noto Sans Bold", "Noto Sans Italic",
    "Old Standard Regular", "Old Standard Bold", "Old Standard Italic",
    "Vedmak Display",
  "/XF",
    "maplibre-gl.js", "continent_dem.bin", "world_bundle.json", "vedmak_terrain.wasm", "continent-map.css",
    "galleon.webp", "drakkar.webp", "whale.webp", "cog.webp", "kraken.webp", "leviathan.webp", "serpent.webp",
    "med_*.svg",
    "realms_1272.geojson", "terrain_probe.json", "roads_sea.geojson", "rivers.geojson", "labels.json", "places_1272.json", "realm_edges.geojson",
    "tree_*.webp", "desert_*.webp", "marsh_tuft.webp",
  "/NFL", "/NDL", "/NJH", "/NJS"
)
& robocopy @rcArgs | Out-Null
$rc = $LASTEXITCODE
if ($rc -ge 8) {
  throw "Robocopy failed with exit code $rc"
}
Write-Host "Synced vedmak-map -> $Dst (robocopy exit $rc)" -ForegroundColor Green
