/**
 * map-snapshot.mjs — Снимок состаренной карты региона в 1 клик (PLAN 4.368):
 *  - Синхронный захват WebGL-кадра MapLibre внутри `map.once("render")` после `map.triggerRepaint()`
 *    (гарантированно без чёрного/пустого кадра при `preserveDrawingBuffer: false`).
 *  - Художественная постобработка на offscreen 2D-холсте в стиле старой ведьмачьей карты:
 *    охристый пергамент, зерно бумаги, складки сгиба, тёмная виньетка, резная рамка,
 *    антикварный картуш с датой календаря `vedmak`, роза ветров и шкала в км.
 *  - Загрузка WebP в `worlds/<id>/map-snapshots/` через FilePicker v14 и отправка в:
 *    1) Новый ведьмачий свиток / карту (с опциональной автопривязкой к месту);
 *    2) Новую страницу существующего фолианта;
 *    3) Раздатку игрокам или Art Spotlight.
 */

import {
  DEFAULT_MAP_ID, isGM, assertGM, escHtml, haversineKm, vedmakDate,
  patchPlaceOverride, upsertCustomPlace, upsertPartyPin, upsertPersonalPin, normalizeTomeUuids
} from "./store.mjs";

const MAX_OUT_W = 1520;
const MAX_OUT_H = 960;

let cachedGrainCanvas = null;

function getPaperGrainCanvas() {
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const cv = document.createElement("canvas");
  cv.width = 128;
  cv.height = 128;
  const g = cv.getContext("2d");
  const img = g.createImageData(128, 128);
  const d = img.data;
  let seed = 1272091;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < d.length; i += 4) {
    const v = rnd();
    const warm = v > 0.52;
    d[i] = warm ? 214 : 46;
    d[i + 1] = warm ? 188 : 34;
    d[i + 2] = warm ? 140 : 22;
    d[i + 3] = Math.round((Math.abs(v - 0.5) * 2) * 26);
  }
  g.putImageData(img, 0, 0);
  cachedGrainCanvas = cv;
  return cv;
}

/** Захватить живой кадр WebGL-холста MapLibre синхронно в момент отрисовки. */
export function captureMapWebGLFrame(map) {
  return new Promise((resolve, reject) => {
    if (!map || typeof map.getCanvas !== "function") {
      reject(new Error("Карта MapLibre не инициализирована"));
      return;
    }
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      map.off("render", onRender);
      reject(new Error("Истекло время ожидания кадра карты"));
    }, 4500);

    const onRender = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        const glCanvas = map.getCanvas();
        const w = glCanvas?.width || 0;
        const h = glCanvas?.height || 0;
        if (!w || !h) {
          reject(new Error("Пустой холст карты"));
          return;
        }
        const copy = document.createElement("canvas");
        copy.width = w;
        copy.height = h;
        const g = copy.getContext("2d");
        g.drawImage(glCanvas, 0, 0);

        // Считаем реальный масштаб в км для текущего центра карты
        let kmPerCssPx = 1.5;
        let bearing = 0;
        try {
          const c = map.getCenter();
          const p1 = map.project(c);
          const ll2 = map.unproject([p1.x + 120, p1.y]);
          const km120 = Math.max(0.5, haversineKm([c.lng, c.lat], [ll2.lng, ll2.lat]));
          kmPerCssPx = km120 / 120;
          bearing = Number(map.getBearing?.() || 0);
        } catch { /* fallback */ }

        const cssW = glCanvas.clientWidth || w;
        resolve({
          canvas: copy,
          width: w,
          height: h,
          cssWidth: cssW,
          kmPerCssPx,
          bearing
        });
      } catch (err) {
        reject(err);
      }
    };

    map.once("render", onRender);
    map.triggerRepaint();
  });
}

function drawCompassRose(g, cx, cy, r, bearingDeg = 0) {
  g.save();
  g.translate(cx, cy);
  g.rotate((-bearingDeg * Math.PI) / 180);

  // Тёмная подложка медальона
  g.save();
  g.beginPath();
  g.arc(0, 0, r + 6, 0, Math.PI * 2);
  g.fillStyle = "rgba(18, 13, 9, 0.72)";
  g.fill();
  g.lineWidth = 1.6;
  g.strokeStyle = "rgba(218, 184, 114, 0.72)";
  g.stroke();

  g.beginPath();
  g.arc(0, 0, r + 1.5, 0, Math.PI * 2);
  g.setLineDash([2.5, 2.5]);
  g.lineWidth = 1;
  g.strokeStyle = "rgba(218, 184, 114, 0.42)";
  g.stroke();
  g.restore();

  // Малые лучи (СВ, ЮВ, ЮЗ, СЗ)
  for (let i = 0; i < 4; i++) {
    const ang = (i * Math.PI) / 2 + Math.PI / 4;
    g.save();
    g.rotate(ang);
    g.beginPath();
    g.moveTo(0, -r * 0.64);
    g.lineTo(r * 0.14, 0);
    g.lineTo(0, r * 0.64);
    g.lineTo(-r * 0.14, 0);
    g.closePath();
    g.fillStyle = "rgba(162, 134, 82, 0.68)";
    g.fill();
    g.restore();
  }

  // Главные лучи (С, В, Ю, З)
  const dirs = [
    { ang: 0, right: "#c94630", left: "#f2d68d" },
    { ang: Math.PI / 2, right: "#8f7d58", left: "#dfd0ac" },
    { ang: Math.PI, right: "#8f7d58", left: "#dfd0ac" },
    { ang: (3 * Math.PI) / 2, right: "#8f7d58", left: "#dfd0ac" }
  ];
  for (const d of dirs) {
    g.save();
    g.rotate(d.ang);
    g.beginPath();
    g.moveTo(0, -r * 0.96);
    g.lineTo(r * 0.19, 0);
    g.lineTo(0, 0);
    g.closePath();
    g.fillStyle = d.right;
    g.fill();

    g.beginPath();
    g.moveTo(0, -r * 0.96);
    g.lineTo(-r * 0.19, 0);
    g.lineTo(0, 0);
    g.closePath();
    g.fillStyle = d.left;
    g.fill();
    g.restore();
  }

  // Центральная булавка
  g.beginPath();
  g.arc(0, 0, r * 0.16, 0, Math.PI * 2);
  g.fillStyle = "#1a140e";
  g.fill();
  g.lineWidth = 1.6;
  g.strokeStyle = "#f2d68d";
  g.stroke();

  g.beginPath();
  g.arc(0, 0, r * 0.06, 0, Math.PI * 2);
  g.fillStyle = "#c9a352";
  g.fill();

  // Литера «С» над северным лучом
  g.font = `700 ${Math.round(r * 0.34)}px "Witcher SC", "Bona Nova SC", Georgia, serif`;
  g.textAlign = "center";
  g.textBaseline = "bottom";
  g.lineWidth = 3;
  g.strokeStyle = "rgba(12, 9, 6, 0.9)";
  g.strokeText("С", 0, -r - 8);
  g.fillStyle = "#f6e5bc";
  g.fillText("С", 0, -r - 8);

  g.restore();
}

function drawScaleBar(g, x, y, kmPerOutPx) {
  const targetPx = 150;
  const rawKm = Math.max(1, kmPerOutPx * targetPx);
  const steps = [1, 2, 5, 10, 15, 20, 25, 50, 100, 150, 200, 300, 500, 1000];
  const niceKm = steps.reduce((best, s) => (Math.abs(s - rawKm) < Math.abs(best - rawKm) ? s : best), 100);
  const barW = Math.max(84, Math.min(220, Math.round(niceKm / Math.max(0.01, kmPerOutPx))));
  const barH = 8;
  const walkLabel = niceKm < 15
    ? `~${Math.max(1, Math.round(niceKm / 3.75))} ч. пешком`
    : `~${(niceKm / 30).toFixed(niceKm < 30 ? 1 : 0)} дн. пешком`;

  g.save();
  // Плашка под шкалу
  const padX = 12;
  const padY = 9;
  const boxW = Math.max(barW + padX * 2, 168);
  const boxH = 44;
  g.fillStyle = "rgba(22, 16, 11, 0.78)";
  g.fillRect(x, y - boxH, boxW, boxH);
  g.strokeStyle = "rgba(208, 174, 104, 0.56)";
  g.lineWidth = 1.2;
  g.strokeRect(x + 0.5, y - boxH + 0.5, boxW - 1, boxH - 1);

  const bx = x + padX;
  const by = y - padY - barH;
  const segs = 4;
  const segW = barW / segs;
  for (let i = 0; i < segs; i++) {
    g.fillStyle = (i & 1) === 0 ? "#dec17d" : "#251c14";
    g.fillRect(bx + i * segW, by, segW, barH);
  }
  g.strokeStyle = "#f2dca4";
  g.lineWidth = 1;
  g.strokeRect(bx, by, barW, barH);

  g.font = `600 11.5px "Witcher Serif", "Bona Nova", Georgia, serif`;
  g.fillStyle = "#f4e5c0";
  g.textBaseline = "bottom";
  g.textAlign = "left";
  g.fillText("0", bx, by - 4);
  g.textAlign = "right";
  g.fillText(`${niceKm} км`, bx + barW, by - 4);

  g.font = `italic 10.5px "Witcher Serif", "Bona Nova", Georgia, serif`;
  g.fillStyle = "#c8b38a";
  g.textAlign = "center";
  g.fillText(walkLabel, bx + barW / 2, by - 4);

  g.restore();
}

function drawCartouche(g, x, y, title, subtitle) {
  const cleanTitle = String(title || "Карта Континента").trim().slice(0, 64);
  const cleanSub = String(subtitle || vedmakDate().dateLabel).trim().slice(0, 80);

  g.save();
  g.font = `700 22px "Witcher SC", "Bona Nova SC", Georgia, serif`;
  const tw = g.measureText(cleanTitle).width;
  g.font = `italic 13px "Witcher Serif", "Bona Nova", Georgia, serif`;
  const sw = g.measureText(cleanSub).width;

  const boxW = Math.min(540, Math.max(210, Math.ceil(Math.max(tw, sw)) + 44));
  const boxH = cleanSub ? 74 : 52;

  // Тень под картушем
  g.shadowColor = "rgba(0, 0, 0, 0.62)";
  g.shadowBlur = 14;
  g.shadowOffsetY = 4;

  // Состаренная тёмная табличка
  const bg = g.createLinearGradient(x, y, x, y + boxH);
  bg.addColorStop(0, "rgba(38, 28, 19, 0.90)");
  bg.addColorStop(1, "rgba(21, 15, 10, 0.92)");
  g.fillStyle = bg;
  g.fillRect(x, y, boxW, boxH);

  g.shadowColor = "transparent";
  g.shadowBlur = 0;
  g.shadowOffsetY = 0;

  // Двойная латунная рамка
  g.strokeStyle = "rgba(216, 180, 106, 0.80)";
  g.lineWidth = 1.6;
  g.strokeRect(x + 1, y + 1, boxW - 2, boxH - 2);

  g.strokeStyle = "rgba(216, 180, 106, 0.34)";
  g.lineWidth = 1;
  g.strokeRect(x + 5, y + 5, boxW - 10, boxH - 10);

  // Угловые латунные заклёпки
  const rivets = [
    [x + 9, y + 9],
    [x + boxW - 9, y + 9],
    [x + 9, y + boxH - 9],
    [x + boxW - 9, y + boxH - 9]
  ];
  g.fillStyle = "#e8c878";
  for (const [rx, ry] of rivets) {
    g.beginPath();
    g.arc(rx, ry, 2.1, 0, Math.PI * 2);
    g.fill();
  }

  // Заголовок и дата
  g.textAlign = "left";
  g.textBaseline = "top";
  g.font = `700 21px "Witcher SC", "Bona Nova SC", Georgia, serif`;
  g.fillStyle = "#0b0805";
  g.fillText(cleanTitle, x + 21, y + 15, boxW - 42);
  g.fillStyle = "#f6e6be";
  g.fillText(cleanTitle, x + 20, y + 14, boxW - 42);

  if (cleanSub) {
    g.font = `italic 13px "Witcher Serif", "Bona Nova", Georgia, serif`;
    g.fillStyle = "#cdb686";
    g.fillText(cleanSub, x + 20, y + 44, boxW - 42);
  }
  g.restore();
}

/**
 * Скомпоновать состаренный ведьмачий снимок карты из захваченного WebGL-кадра.
 * @returns {HTMLCanvasElement}
 */
export function composeAntiqueParchmentMap(frame, {
  title = "Карта Континента",
  subtitle = "",
  showFolds = true,
  showCartouche = true,
  showCompass = true,
  showScale = true
} = {}) {
  const scale = Math.min(1, MAX_OUT_W / frame.width, MAX_OUT_H / frame.height);
  const outW = Math.max(480, Math.round(frame.width * scale));
  const outH = Math.max(320, Math.round(frame.height * scale));

  const out = document.createElement("canvas");
  out.width = outW;
  out.height = outH;
  const g = out.getContext("2d");

  // 1. Исходный кадр WebGL
  g.fillStyle = "#1a140e";
  g.fillRect(0, 0, outW, outH);
  g.drawImage(frame.canvas, 0, 0, outW, outH);

  // 2. Тёплая состаренная охра (антикварный пергамент)
  g.save();
  g.globalCompositeOperation = "multiply";
  g.fillStyle = "rgba(232, 211, 170, 0.36)";
  g.fillRect(0, 0, outW, outH);

  g.globalCompositeOperation = "soft-light";
  const warmGlow = g.createRadialGradient(outW * 0.5, outH * 0.48, outW * 0.08, outW * 0.5, outH * 0.5, Math.max(outW, outH) * 0.72);
  warmGlow.addColorStop(0, "rgba(246, 224, 168, 0.22)");
  warmGlow.addColorStop(0.65, "rgba(180, 140, 86, 0.06)");
  warmGlow.addColorStop(1, "rgba(42, 26, 12, 0.34)");
  g.fillStyle = warmGlow;
  g.fillRect(0, 0, outW, outH);
  g.restore();

  // 3. Мелкое зерно бумаги
  g.save();
  const pat = g.createPattern(getPaperGrainCanvas(), "repeat");
  if (pat) {
    g.globalAlpha = 0.72;
    g.fillStyle = pat;
    g.fillRect(0, 0, outW, outH);
  }
  g.restore();

  // 4. Деликатные линии сгибов сложенной дорожной карты (3×2)
  if (showFolds) {
    g.save();
    const xs = [Math.round(outW / 3), Math.round((outW * 2) / 3)];
    const ys = [Math.round(outH / 2)];
    for (const fx of xs) {
      g.fillStyle = "rgba(18, 12, 7, 0.16)";
      g.fillRect(fx - 1, 0, 2, outH);
      g.fillStyle = "rgba(246, 228, 186, 0.11)";
      g.fillRect(fx + 1, 0, 1, outH);
    }
    for (const fy of ys) {
      g.fillStyle = "rgba(18, 12, 7, 0.16)";
      g.fillRect(0, fy - 1, outW, 2);
      g.fillStyle = "rgba(246, 228, 186, 0.11)";
      g.fillRect(0, fy + 1, outW, 1);
    }
    g.restore();
  }

  // 5. Выветренная тёмная виньетка по краям
  g.save();
  const vig = g.createRadialGradient(
    outW * 0.5, outH * 0.5, Math.min(outW, outH) * 0.34,
    outW * 0.5, outH * 0.5, Math.hypot(outW, outH) * 0.56
  );
  vig.addColorStop(0, "rgba(16, 11, 7, 0)");
  vig.addColorStop(0.72, "rgba(16, 11, 7, 0.18)");
  vig.addColorStop(1, "rgba(11, 7, 4, 0.68)");
  g.fillStyle = vig;
  g.fillRect(0, 0, outW, outH);
  g.restore();

  // 6. Двойная гравёрная рамка по периметру
  g.save();
  g.strokeStyle = "rgba(32, 22, 14, 0.85)";
  g.lineWidth = 10;
  g.strokeRect(5, 5, outW - 10, outH - 10);

  g.strokeStyle = "rgba(212, 176, 104, 0.66)";
  g.lineWidth = 1.8;
  g.strokeRect(12, 12, outW - 24, outH - 24);

  g.strokeStyle = "rgba(212, 176, 104, 0.28)";
  g.lineWidth = 1;
  g.strokeRect(17, 17, outW - 34, outH - 34);

  // Угловые скобы рамки
  const cLen = 16;
  const corners = [
    [12, 12, 1, 1],
    [outW - 12, 12, -1, 1],
    [12, outH - 12, 1, -1],
    [outW - 12, outH - 12, -1, -1]
  ];
  g.strokeStyle = "#f2d68d";
  g.lineWidth = 2.2;
  for (const [cx, cy, dx, dy] of corners) {
    g.beginPath();
    g.moveTo(cx + dx * cLen, cy);
    g.lineTo(cx, cy);
    g.lineTo(cx, cy + dy * cLen);
    g.stroke();
  }
  g.restore();

  // 7. Антикварный картуш (слева сверху)
  if (showCartouche) {
    const sub = subtitle || vedmakDate().dateLabel;
    drawCartouche(g, 30, 28, title, sub);
  }

  // 8. Роза ветров (справа снизу)
  if (showCompass) {
    const r = Math.max(30, Math.min(42, Math.round(Math.min(outW, outH) * 0.052)));
    drawCompassRose(g, outW - r - 34, outH - r - 30, r, frame.bearing || 0);
  }

  // 9. Масштабная шкала в км (слева снизу)
  if (showScale) {
    const kmPerOutPx = (frame.kmPerCssPx || 1.5) * ((frame.cssWidth || outW) / outW);
    drawScaleBar(g, 30, outH - 28, kmPerOutPx);
  }

  return out;
}

const RU_TRANSLIT = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f",
  х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya"
};

function slugifyFileName(raw) {
  const s = String(raw || "region").trim().toLowerCase()
    .split("").map(ch => (ch in RU_TRANSLIT ? RU_TRANSLIT[ch] : ch)).join("")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return s || "region";
}

/** Сохранить отрендеренный холст в WebP через Foundry FilePicker (`worlds/<id>/map-snapshots/`). */
export async function uploadSnapshotWebP(canvas, title = "region") {
  assertGM("загрузка снимка карты");
  const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
  if (!FP?.upload) throw new Error("Foundry FilePicker недоступен.");

  const worldId = String(game.world?.id || "default").replace(/[^a-zA-Z0-9_-]/g, "");
  const dir = `worlds/${worldId}/map-snapshots`;

  try {
    await FP.browse("data", dir);
  } catch {
    try {
      await FP.createDirectory("data", dir);
    } catch { /* каталог мог уже появиться */ }
  }

  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob(b => (b ? resolve(b) : reject(new Error("Не удалось закодировать WebP"))), "image/webp", 0.88);
  });
  const ts = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const filename = `map-${slugifyFileName(title)}-${ts}.webp`;
  const file = new File([blob], filename, { type: "image/webp" });

  const uploaded = await FP.upload("data", dir, file, {}, { notify: false });
  const relPath = String(uploaded?.path || `${dir}/${filename}`).trim();
  return relPath;
}

async function bindTomeUuidToPlace(place, tomeUuid, mapId = DEFAULT_MAP_ID) {
  if (!place || !tomeUuid) return null;
  const nextUuids = normalizeTomeUuids([...(Array.isArray(place.tomeUuids) ? place.tomeUuids : []), tomeUuid]);
  if (place.partyPin) {
    return upsertPartyPin({ ...place, tomeUuids: nextUuids }, mapId);
  }
  if (place.personal) {
    return upsertPersonalPin({ ...place, tomeUuids: nextUuids }, mapId);
  }
  if (place.custom) {
    return upsertCustomPlace({ ...place, tomeUuids: nextUuids }, mapId);
  }
  await patchPlaceOverride(place.id, { tomeUuids: nextUuids }, mapId);
  return { ...place, tomeUuids: nextUuids };
}

function listWorldTomes() {
  return [...(game.journal?.contents ?? [])]
    .filter(j => Boolean(j.flags?.vedmak?.tome || j.flags?.core?.sheetClass === "vedmak.TomeJournalSheet"))
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
}

async function deliverSnapshot({ destination, path, title, subtitle, note, place = null, targetTomeId = "", bindToPlace = false, host = null }) {
  const mapId = host?.getMapId?.() || DEFAULT_MAP_ID;
  const caption = subtitle ? `${title} · ${subtitle}` : title;
  const noteHtml = note
    ? `<p>${escHtml(note).replace(/\n/g, "<br>")}</p>`
    : `<p><em>Картографический снимок региона «${escHtml(title)}» (${escHtml(subtitle || vedmakDate().dateLabel)}).</em></p>`;

  if (destination === "upload") {
    return { ok: true, path, title, subtitle };
  }

  if (destination === "tome") {
    if (!game.vedmak?.tomes?.create) {
      ui.notifications?.warn?.("Система фолиантов «Ведьмак» недоступна.");
      return { ok: false, path };
    }
    const journal = await game.vedmak.tomes.create({
      name: `Карта: ${title}`,
      preset: "ancientScroll",
      subtitle: subtitle || vedmakDate().dateLabel,
      folderName: "Фолианты и свитки",
      initialPageTitle: title,
      initialContent: noteHtml,
      initialPageImg: path,
      initialPageCaption: caption,
      initialPageImgPos: "full",
      initialPageImgStyle: "framed",
      open: true
    });
    if (journal?.uuid && bindToPlace && place) {
      const updated = await bindTomeUuidToPlace(place, journal.uuid, mapId);
      if (updated && host?.getInspector?.()?.getCurrent?.()?.id === place.id) {
        host.getInspector()?.showPlace?.(updated);
      }
    }
    ui.notifications?.info?.(`Создан ведьмачий свиток-карта «Карта: ${title}».`);
    return { ok: true, path, journal };
  }

  if (destination === "append") {
    const journal = targetTomeId ? game.journal?.get(targetTomeId) : null;
    if (!journal) {
      ui.notifications?.warn?.("Выберите существующий фолиант для добавления страницы.");
      return { ok: false, path };
    }
    let page = null;
    if (typeof game.vedmak?.tomes?.appendImagePage === "function") {
      page = await game.vedmak.tomes.appendImagePage(journal, {
        name: title,
        img: path,
        caption,
        content: noteHtml,
        imgPos: "full",
        imgStyle: "framed",
        open: true
      });
    } else {
      const pages = [...(journal.pages?.contents ?? [])];
      const maxSort = pages.reduce((m, p) => Math.max(m, Number(p.sort) || 0), 0);
      const [created] = await journal.createEmbeddedDocuments("JournalEntryPage", [{
        name: title,
        type: "text",
        sort: maxSort + 100000,
        text: { content: noteHtml, format: 1 },
        flags: {
          vedmak: {
            tomePage: {
              dropCap: false,
              img: path,
              imgPos: "full",
              imgStyle: "framed",
              imgCaption: caption.slice(0, 160)
            }
          }
        }
      }]);
      page = created ?? null;
      await journal.sheet?.render({ force: true, pageId: page?.id, vedmakStartClosed: false });
    }
    ui.notifications?.info?.(`Страница «${title}» добавлена в фолиант «${journal.name}».`);
    return { ok: true, path, journal, page };
  }

  if (destination === "handout") {
    if (!game.vedmak?.handouts?.show) {
      ui.notifications?.warn?.("Окно раздаток системы «Ведьмак» недоступно.");
      return { ok: false, path };
    }
    const res = await game.vedmak.handouts.show({
      title,
      body: note || `Карта региона «${title}» (${subtitle || vedmakDate().dateLabel}).`,
      img: path,
      style: "parchment",
      seal: subtitle || vedmakDate().dateLabel,
      saveJournal: true
    });
    return { ok: true, path, handout: res };
  }

  if (destination === "spotlight") {
    if (!game.vedmak?.handouts?.spotlight) {
      ui.notifications?.warn?.("Показ артов (Spotlight) системы «Ведьмак» недоступен.");
      return { ok: false, path };
    }
    const res = await game.vedmak.handouts.spotlight({
      img: path,
      title,
      subtitle: subtitle || vedmakDate().dateLabel
    });
    return { ok: true, path, spotlight: res };
  }

  return { ok: true, path };
}

/**
 * Захватить текущий вид карты, состарить его и открыть модальное окно выбора назначения
 * (или выполнить программно, если передан `opts.destination`).
 */
export async function captureAndOpenSnapshotModal(map, host, opts = {}) {
  assertGM("снимок состаренной карты");
  if (!map) {
    ui.notifications?.warn?.("Откройте карту Континента перед созданием снимка.");
    return null;
  }

  const defaultTitle = String(opts.title || opts.place?.ru || host?.activePreset?.()?.title || "Карта Континента").trim();
  const dateStr = vedmakDate().dateLabel;
  const defaultSubtitle = String(opts.subtitle ? `${opts.subtitle} · ${dateStr}` : dateStr).trim();

  let frame;
  try {
    frame = await captureMapWebGLFrame(map);
  } catch (err) {
    console.error("vedmak-map | snapshot capture failed:", err);
    ui.notifications?.error?.(`Не удалось сделать снимок карты: ${err.message || err}`);
    return null;
  }

  // Программный режим (без модалки, для макросов и тестов)
  if (opts.destination) {
    const outCanvas = composeAntiqueParchmentMap(frame, {
      title: defaultTitle,
      subtitle: defaultSubtitle,
      showFolds: opts.showFolds !== false
    });
    const path = await uploadSnapshotWebP(outCanvas, defaultTitle);
    return deliverSnapshot({
      destination: opts.destination,
      path,
      title: defaultTitle,
      subtitle: defaultSubtitle,
      note: String(opts.note || ""),
      place: opts.place || null,
      targetTomeId: String(opts.targetTomeId || ""),
      bindToPlace: Boolean(opts.bindToPlace),
      host
    });
  }

  const { curtainEl } = host?.getDom?.() ?? {};
  const backdrop = curtainEl?.querySelector("[data-vm-modal]");
  if (!backdrop) return null;

  const worldTomes = listWorldTomes();
  const hasTomesApi = Boolean(game.vedmak?.tomes?.create);
  const hasHandoutsApi = Boolean(game.vedmak?.handouts?.show || game.vedmak?.handouts?.spotlight);
  const place = opts.place || null;

  let currentCanvas = composeAntiqueParchmentMap(frame, {
    title: defaultTitle,
    subtitle: defaultSubtitle,
    showFolds: true
  });
  let previewUrl = "";

  const closeModal = () => {
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ""; }
    backdrop.classList.remove("show");
    backdrop.innerHTML = "";
  };

  backdrop.innerHTML = `
    <div class="vm-modal vm-snap-modal" role="dialog" aria-label="Снимок состаренной карты региона">
      <div class="vm-modal-head">
        <h3><i class="fa-solid fa-camera-retro"></i> Снимок состаренной карты</h3>
        <button type="button" class="vm-btn icon-only" data-m-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-modal-body">
        <div class="vm-snap-preview-wrap">
          <img class="vm-snap-preview" data-snap-img alt="Предпросмотр состаренной карты">
        </div>
        <div class="vm-row2">
          <div class="vm-field">
            <label>Заголовок на картуше</label>
            <input type="text" data-snap-title value="${escHtml(defaultTitle)}" maxlength="64" placeholder="Окрестности Новиграда">
          </div>
          <div class="vm-field">
            <label>Подпись / дата</label>
            <input type="text" data-snap-sub value="${escHtml(defaultSubtitle)}" maxlength="80">
          </div>
        </div>
        <div class="vm-field">
          <label>Заметка для свитка или раздатки (опционально)</label>
          <textarea rows="2" data-snap-note placeholder="Пометки разведчика, тайные тропы, указания заказчика…">${escHtml(opts.note || "")}</textarea>
        </div>
        <div class="vm-snap-opts-row">
          <label class="vm-check"><input type="checkbox" data-snap-folds checked> Линии сгибов дорожной карты</label>
          ${place ? `<label class="vm-check"><input type="checkbox" data-snap-bind checked> Привязать свиток к «${escHtml(place.ru)}»</label>` : ""}
        </div>

        <div class="vm-snap-dest-grid">
          <div class="vm-snap-dest-card">
            <div class="vm-snap-dest-head"><i class="fa-solid fa-scroll"></i> <b>Ведьмачий свиток / карта</b></div>
            <p>Создаст новый свиток с состаренной картой на всю страницу и откроет его.</p>
            <button type="button" class="vm-btn gold active" data-snap-go="tome" ${hasTomesApi ? "" : "disabled"}>
              <i class="fa-solid fa-feather-pointed"></i> Создать свиток
            </button>
          </div>

          <div class="vm-snap-dest-card">
            <div class="vm-snap-dest-head"><i class="fa-solid fa-book-open"></i> <b>В существующий фолиант</b></div>
            ${worldTomes.length ? `
              <select data-snap-tome-id>
                ${worldTomes.map(j => `<option value="${escHtml(j.id)}">${escHtml(j.name)}</option>`).join("")}
              </select>
              <button type="button" class="vm-btn gold" data-snap-go="append">
                <i class="fa-solid fa-file-circle-plus"></i> Добавить страницей
              </button>
            ` : `<p>В мире пока нет ведьмачьих фолиантов — сначала создайте первый свиток.</p>`}
          </div>

          <div class="vm-snap-dest-card">
            <div class="vm-snap-dest-head"><i class="fa-solid fa-paper-plane"></i> <b>Показать игрокам</b></div>
            <p>Отправит карту всем игрокам поверх стола и сохранит в «Раздатки».</p>
            <div class="vm-link-row">
              <button type="button" class="vm-btn gold" data-snap-go="handout" ${hasHandoutsApi ? "" : "disabled"}>
                <i class="fa-solid fa-envelope-open-text"></i> Раздаткой
              </button>
              <button type="button" class="vm-btn" data-snap-go="spotlight" ${hasHandoutsApi ? "" : "disabled"}>
                <i class="fa-solid fa-image"></i> Spotlight
              </button>
            </div>
          </div>
        </div>
        <div class="vm-snap-status" data-snap-status></div>
      </div>
      <div class="vm-modal-foot">
        <button type="button" class="vm-btn" data-m-cancel>Закрыть</button>
      </div>
    </div>
  `;
  backdrop.classList.add("show");

  const imgEl = backdrop.querySelector("[data-snap-img]");
  const titleInp = backdrop.querySelector("[data-snap-title]");
  const subInp = backdrop.querySelector("[data-snap-sub]");
  const noteInp = backdrop.querySelector("[data-snap-note]");
  const foldsChk = backdrop.querySelector("[data-snap-folds]");
  const bindChk = backdrop.querySelector("[data-snap-bind]");
  const statusEl = backdrop.querySelector("[data-snap-status]");

  const updatePreview = () => {
    currentCanvas = composeAntiqueParchmentMap(frame, {
      title: titleInp?.value?.trim() || defaultTitle,
      subtitle: subInp?.value?.trim() || defaultSubtitle,
      showFolds: Boolean(foldsChk?.checked)
    });
    currentCanvas.toBlob(b => {
      if (!b || !imgEl?.isConnected) return;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(b);
      imgEl.src = previewUrl;
    }, "image/webp", 0.82);
  };
  updatePreview();

  let debTimer = 0;
  const schedulePreview = () => {
    clearTimeout(debTimer);
    debTimer = setTimeout(updatePreview, 160);
  };
  titleInp?.addEventListener("input", schedulePreview);
  subInp?.addEventListener("input", schedulePreview);
  foldsChk?.addEventListener("change", updatePreview);

  backdrop.querySelector("[data-m-close]").onclick = closeModal;
  backdrop.querySelector("[data-m-cancel]").onclick = closeModal;

  let busy = false;
  for (const btn of backdrop.querySelectorAll("[data-snap-go]")) {
    btn.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      const dest = btn.dataset.snapGo;
      const allBtns = [...backdrop.querySelectorAll("[data-snap-go]")];
      allBtns.forEach(b => { b.disabled = true; });
      if (statusEl) statusEl.textContent = "Сохраняем состаренную карту в WebP…";
      try {
        const finalTitle = titleInp?.value?.trim() || defaultTitle;
        const finalSub = subInp?.value?.trim() || defaultSubtitle;
        currentCanvas = composeAntiqueParchmentMap(frame, {
          title: finalTitle,
          subtitle: finalSub,
          showFolds: Boolean(foldsChk?.checked)
        });
        const path = await uploadSnapshotWebP(currentCanvas, finalTitle);
        const res = await deliverSnapshot({
          destination: dest,
          path,
          title: finalTitle,
          subtitle: finalSub,
          note: noteInp?.value?.trim() || "",
          place,
          targetTomeId: backdrop.querySelector("[data-snap-tome-id]")?.value || "",
          bindToPlace: Boolean(bindChk?.checked),
          host
        });
        closeModal();
        if (res?.ok && (dest === "tome" || dest === "append" || dest === "handout" || dest === "spotlight")) {
          host?.closeCurtain?.();
        }
      } catch (err) {
        console.error("vedmak-map | snapshot delivery error:", err);
        if (statusEl) statusEl.textContent = `Ошибка: ${err.message || err}`;
        ui.notifications?.error?.(`Не удалось сохранить снимок: ${err.message || err}`);
        allBtns.forEach(b => { b.disabled = false; });
        busy = false;
      }
    });
  }
  return true;
}
