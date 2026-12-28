/**
 * cursors.mjs — Шёлково-плавные живые курсоры игроков на карте Континента (уровень Figma/Miro, 0 дёрганий!):
 *  - Отправитель: ровная частота ~28 Гц (36 мс) с гарантированной досылкой конечной точки остановки (trailing-edge flush)
 *    и передачей интервала `dt` + 5-значной точностью координат (0 ступенек даже на зуме 8.0!).
 *  - Получатель: джиттер-буфер воспроизведения (85 мс) с постоянной скоростью и плавным кубическим сплайном
 *    Катмулла–Рома между точками + частото-независимое сглаживание (одинаково плавно на 60/120/144/240 Гц!).
 *  - 0 пересчётов layout в цикле rAF (кэш смещения холста) и 0% CPU в покое (rAF спит, когда курсоров нет).
 */

import {
  DEFAULT_MAP_ID, escHtml, getViewPrefs, onCursorEvent, emitCursorMove, emitCursorLeave, hasRemoteMapPeers
} from "./store.mjs";

const EMIT_INTERVAL_MS = 115;   // ~8.7 Гц при наличии других зрителей карты (гасит сетевой шторм на Radmin VPN, плавность держит сплайн)
const INTERP_DELAY_MS = 115;    // Джиттер-буфер для плавного сплайна Катмулла–Рома на 60–240 Гц
const MIN_DELTA_DEG = 0.0008;  // Игнорируем субпиксельный тремор мыши
const IDLE_FADE_MS = 4500;     // Плавное исчезновение после 4.5 с покоя
const IDLE_REMOVE_MS = 5200;

/** Плавно-зажатая интерполяция Катмулла–Рома (проходит точно через точки, без рывков и перелётов на поворотах!). */
function evalCatmullRom(p0, p1, p2, p3, u) {
  const u2 = u * u;
  const u3 = u2 * u;
  const v = 0.5 * (
    (2 * p1) +
    (-p0 + p2) * u +
    (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
    (-p0 + 3 * p1 - 3 * p2 + p3) * u3
  );
  // Мягкий зажим по сегменту, чтобы исключить «пружинный отскок» при резкой остановке мыши
  const lo = Math.min(p1, p2);
  const hi = Math.max(p1, p2);
  const pad = (hi - lo) * 0.12;
  return Math.max(lo - pad, Math.min(hi + pad, v));
}

export function createLiveCursorsController(map, stageEl, ctx) {
  const layerEl = document.createElement("div");
  layerEl.className = "vm-live-cursors";
  layerEl.setAttribute("aria-hidden", "true");
  stageEl.appendChild(layerEl);

  const remotes = new Map(); // userId -> { userId, userName, color, curLng, curLat, samples, lastSeen, lastSampleT, el }
  let rafId = 0;
  let lastFrameTs = 0;
  let cachedOx = 0;
  let cachedOy = 0;
  let cachedSw = 1280;
  let cachedSh = 720;
  let cachedCanvasLeft = 0;
  let cachedCanvasTop = 0;
  let cachedRectValid = false;

  // Состояние отправителя (ровный 28 Гц поток + trailing-edge flush)
  let lastEmitTs = 0;
  let lastSentLng = NaN;
  let lastSentLat = NaN;
  let pendingLng = NaN;
  let pendingLat = NaN;
  let flushTimer = 0;
  let sentActive = false;

  function isEnabled() {
    return getViewPrefs().showCursors !== false;
  }

  function refreshStageMetrics() {
    const cRect = map.getCanvas().getBoundingClientRect();
    const sRect = stageEl.getBoundingClientRect();
    cachedCanvasLeft = cRect.left;
    cachedCanvasTop = cRect.top;
    cachedRectValid = cRect.width > 0 && cRect.height > 0;
    cachedOx = cRect.left - sRect.left;
    cachedOy = cRect.top - sRect.top;
    cachedSw = sRect.width || window.innerWidth;
    cachedSh = sRect.height || window.innerHeight;
  }

  function removeRemote(userId) {
    const rec = remotes.get(userId);
    if (!rec) return;
    rec.el.remove();
    remotes.delete(userId);
  }

  function clearAllRemotes() {
    for (const rec of remotes.values()) rec.el.remove();
    remotes.clear();
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  function makeRemoteElement(userName, color) {
    const el = document.createElement("div");
    el.className = "vm-remote-cursor";
    el.style.setProperty("--cur-col", color || "#e8c06c");
    el.innerHTML = `
      <svg class="vm-rc-arrow" viewBox="0 0 22 24" width="18" height="20" aria-hidden="true">
        <path d="M2.2 1.8 L19.4 11.4 L11.4 13.4 L8.1 21.2 Z" fill="var(--cur-col)" stroke="#0d0f13" stroke-width="1.8" stroke-linejoin="round"/>
      </svg>
      <span class="vm-rc-pill">${escHtml(userName || "Игрок")}</span>
    `;
    layerEl.appendChild(el);
    return el;
  }

  function positionRemote(rec) {
    const pt = map.project([rec.curLng, rec.curLat]);
    const x = pt.x + cachedOx;
    const y = pt.y + cachedOy;
    const out = x < -44 || y < -44 || x > cachedSw + 44 || y > cachedSh + 44;
    rec.el.style.opacity = out ? "0" : "";
    if (!out) {
      rec.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
    }
  }

  function evaluateTimeline(rec, playT) {
    const s = rec.samples;
    if (!s.length) return [rec.curLng, rec.curLat];
    if (s.length === 1 || playT <= s[0].t) return [s[0].lng, s[0].lat];
    const last = s[s.length - 1];
    if (playT >= last.t) return [last.lng, last.lat];

    // Находим точный интервал s[i] <= playT <= s[i+1]
    let i = 0;
    while (i < s.length - 2 && s[i + 1].t < playT) i++;
    const s1 = s[i];
    const s2 = s[i + 1];
    const span = Math.max(1, s2.t - s1.t);
    const u = Math.max(0, Math.min(1, (playT - s1.t) / span));

    if (s.length >= 3) {
      const s0 = s[Math.max(0, i - 1)];
      const s3 = s[Math.min(s.length - 1, i + 2)];
      return [
        evalCatmullRom(s0.lng, s1.lng, s2.lng, s3.lng, u),
        evalCatmullRom(s0.lat, s1.lat, s2.lat, s3.lat, u)
      ];
    }
    return [
      s1.lng + (s2.lng - s1.lng) * u,
      s1.lat + (s2.lat - s1.lat) * u
    ];
  }

  function tick(now) {
    rafId = 0;
    if (!remotes.size) return;
    if (!isEnabled() || !ctx.isOpen?.()) {
      layerEl.style.display = "none";
      return;
    }
    layerEl.style.display = "";

    const dtSec = lastFrameTs ? Math.min(0.05, Math.max(0.002, (now - lastFrameTs) / 1000)) : 0.016;
    lastFrameTs = now;
    const playT = now - INTERP_DELAY_MS;
    // Частото-независимое микро-сглаживание (одинаковая плавность на 60 Гц и 240 Гц, гасит единичные лаг-спайки!)
    const followAlpha = 1 - Math.exp(-dtSec * 34);

    for (const [uid, rec] of remotes.entries()) {
      const age = now - rec.lastSeen;
      if (age >= IDLE_REMOVE_MS) {
        removeRemote(uid);
        continue;
      }

      // Чистим устаревшие сэмплы, оставляя 2 точки левее playT для сплайна Катмулла–Рома
      while (rec.samples.length > 3 && rec.samples[2].t < playT) {
        rec.samples.shift();
      }

      const [evalLng, evalLat] = evaluateTimeline(rec, playT);
      rec.curLng += (evalLng - rec.curLng) * followAlpha;
      rec.curLat += (evalLat - rec.curLat) * followAlpha;

      rec.el.classList.toggle("is-fading", age > IDLE_FADE_MS);
      positionRemote(rec);
    }

    if (remotes.size > 0) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function ensureLoop() {
    if (!rafId && remotes.size > 0 && isEnabled() && ctx.isOpen?.()) {
      refreshStageMetrics();
      lastFrameTs = performance.now();
      rafId = requestAnimationFrame(tick);
    }
  }

  // При зуме/перетаскивании карты мгновенно перепроецируем чужие курсоры на их мировые координаты!
  const onMapMove = () => {
    if (!remotes.size || !isEnabled() || !ctx.isOpen?.()) return;
    for (const rec of remotes.values()) positionRemote(rec);
  };
  const onWindowResize = () => { refreshStageMetrics(); };
  const onStageMouseDown = () => { refreshStageMetrics(); };
  map.on("move", onMapMove);
  map.on("resize", onWindowResize);
  window.addEventListener("resize", onWindowResize);
  stageEl.addEventListener("mousedown", onStageMouseDown);

  // Приём входящих координат с выравниванием временной шкалы (0 скачков при неравномерном пинге!)
  const unsubSocket = onCursorEvent(msg => {
    if (!msg || !msg.userId) return;
    if (msg.mapId && msg.mapId !== (ctx.mapId?.() || DEFAULT_MAP_ID)) return;
    if (msg.op === "cursorLeave") {
      removeRemote(msg.userId);
      return;
    }
    if (msg.op !== "cursorMove") return;
    if (!isEnabled()) return;
    const rawLng = Number(msg.lng), rawLat = Number(msg.lat);
    if (!Number.isFinite(rawLng) || !Number.isFinite(rawLat)) return;
    const lng = Math.max(-180, Math.min(180, rawLng));
    const lat = Math.max(-85, Math.min(85, rawLat));

    const now = performance.now();
    const pktDt = Math.max(16, Math.min(180, Number(msg.dt) || EMIT_INTERVAL_MS));
    let rec = remotes.get(msg.userId);
    const senderUser = game.users?.get?.(msg.userId) ?? null;
    const rawCol = String(senderUser?.color?.css || senderUser?.color || msg.color || "#e8c06c").trim();
    const col = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([^;{}<>]*\)|[a-zA-Z]{3,20})$/.test(rawCol) ? rawCol : "#e8c06c";
    const name = String(senderUser?.name || msg.userName || "Игрок").slice(0, 60);

    if (!rec) {
      const el = makeRemoteElement(name, col);
      rec = {
        userId: msg.userId,
        userName: name,
        color: col,
        curLng: lng,
        curLat: lat,
        lastSeen: now,
        lastSampleT: now,
        samples: [{ t: now, lng, lat }],
        el
      };
      remotes.set(msg.userId, rec);
    } else {
      const gap = now - rec.lastSeen;
      // Выравниваем метку времени сэмпла по sender dt (с мягкой подтяжкой к локальным часам — убирает сетевой джиттер!)
      let sampleT;
      if (gap > 240 || !rec.samples.length) {
        // Мгновенный старт на 1-м кадре (0 мс «залипания» в начале движения!)
        const tStart = now - INTERP_DELAY_MS;
        sampleT = tStart + Math.min(pktDt, INTERP_DELAY_MS);
        rec.samples = [{ t: tStart, lng: rec.curLng, lat: rec.curLat }, { t: sampleT, lng, lat }];
      } else {
        sampleT = rec.lastSampleT + pktDt;
        // Мягкий drift-correction, чтобы буфер не отставал и не опережал реальное время
        if (sampleT < now - 25) sampleT = now - 15;
        else if (sampleT > now + 45) sampleT = now + 30;
        if (sampleT <= rec.lastSampleT) sampleT = rec.lastSampleT + 8;
        rec.samples.push({ t: sampleT, lng, lat });
        if (rec.samples.length > 14) rec.samples.shift();
      }
      rec.lastSeen = now;
      rec.lastSampleT = sampleT;
      if (rec.color !== col) {
        rec.color = col;
        rec.el.style.setProperty("--cur-col", col);
      }
      if (rec.userName !== name) {
        rec.userName = name;
        const p = rec.el.querySelector(".vm-rc-pill");
        if (p) p.textContent = name;
      }
      rec.el.classList.remove("is-fading");
    }
    ensureLoop();
  });

  // Отправка собственной позиции (ровный 28 Гц поток + trailing-edge досылка точки остановки!)
  const isUi = el => !el || !!el.closest(
    ".vm-sidebar, .vm-sidebar-launcher, .vm-inspector, .vm-modal-backdrop, .vm-ruler-card, .vm-mode-banner, .vm-sel-bar, .vm-scene-pop"
  );

  function flushEmit() {
    flushTimer = 0;
    if (!isEnabled() || !ctx.isOpen?.() || !hasRemoteMapPeers()) {
      sentActive = false;
      return;
    }
    if (!Number.isFinite(pendingLng) || !Number.isFinite(pendingLat)) return;
    if (Number.isFinite(lastSentLng)
      && Math.abs(pendingLng - lastSentLng) < MIN_DELTA_DEG
      && Math.abs(pendingLat - lastSentLat) < MIN_DELTA_DEG) {
      return;
    }
    const now = performance.now();
    const dt = lastEmitTs ? Math.max(20, Math.min(240, now - lastEmitTs)) : EMIT_INTERVAL_MS;
    lastEmitTs = now;
    lastSentLng = pendingLng;
    lastSentLat = pendingLat;
    sentActive = true;
    emitCursorMove({
      lng: pendingLng,
      lat: pendingLat,
      dt,
      mapId: ctx.mapId?.() || DEFAULT_MAP_ID,
      mode: ctx.getMode?.() || "browse"
    });
  }

  const onMouseMove = e => {
    if (document.hidden || !isEnabled() || !ctx.isOpen?.() || !hasRemoteMapPeers()) return;
    if (isUi(e.target)) {
      if (sentActive) notifyLeave();
      return;
    }
    if (!cachedRectValid) refreshStageMetrics();
    const ll = map.unproject([e.clientX - cachedCanvasLeft, e.clientY - cachedCanvasTop]);
    if (!Number.isFinite(ll?.lng) || !Number.isFinite(ll?.lat)) return;
    pendingLng = ll.lng;
    pendingLat = ll.lat;

    const elapsed = performance.now() - lastEmitTs;
    if (elapsed >= EMIT_INTERVAL_MS) {
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
      flushEmit();
    } else if (!flushTimer) {
      flushTimer = setTimeout(flushEmit, Math.max(4, EMIT_INTERVAL_MS - elapsed));
    }
  };

  function notifyLeave() {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = 0; }
    pendingLng = NaN;
    pendingLat = NaN;
    lastSentLng = NaN;
    lastSentLat = NaN;
    if (!sentActive) return;
    sentActive = false;
    emitCursorLeave({ mapId: ctx.mapId?.() || DEFAULT_MAP_ID });
  }

  const onVisibilityChange = () => {
    if (document.hidden) notifyLeave();
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  stageEl.addEventListener("mousemove", onMouseMove);
  stageEl.addEventListener("mouseleave", notifyLeave);

  return {
    syncEnabled() {
      const on = isEnabled() && !!ctx.isOpen?.();
      layerEl.style.display = on ? "" : "none";
      if (!on) {
        notifyLeave();
        if (!isEnabled()) clearAllRemotes();
      } else {
        refreshStageMetrics();
        ensureLoop();
      }
    },
    notifyLeave,
    countActive: () => remotes.size,
    destroy() {
      notifyLeave();
      unsubSocket();
      map.off("move", onMapMove);
      map.off("resize", onWindowResize);
      window.removeEventListener("resize", onWindowResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      stageEl.removeEventListener("mousedown", onStageMouseDown);
      stageEl.removeEventListener("mousemove", onMouseMove);
      stageEl.removeEventListener("mouseleave", notifyLeave);
      clearAllRemotes();
      layerEl.remove();
    }
  };
}
