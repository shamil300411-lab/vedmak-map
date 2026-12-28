/**
 * main-ui.mjs — Интерфейс полноэкранной шторки карты Континента:
 * верхний кожаный язычок, левая боковая панель картографа, поповер переключения сцен Foundry,
 * верхний баннер активного инструмента, плашка планируемого маршрута, тосты и синхронизация тулбара.
 */

import {
  MOD_ID, DEFAULT_MAP_ID, isGM, isVisibleToUser, sanitizeForUser, escHtml, getViewPrefs, setViewPrefs, emitSyncView,
  getPlannedRoute, clearPlannedRoute, getProposedRoutes, removeProposedRoute, advancePatrolTokens,
  isPlayerSketchesAllowed, setPlayerSketchesAllowed, canUserSketch, undoSketchStroke, clearSketches,
  undoForestEdit, clearForestEdits, getHistoryState
} from "./store.mjs";
import { peekMapSlice } from "./store-core.mjs";
import { getAllVisiblePlaces } from "./places.mjs";
import { getCanonicalRealms, getEffectiveRealm } from "./realms.mjs";
import { getVisibleHazards } from "./hazards.mjs";
import { getVisibleWarZones, WAR_ZONE_KINDS } from "./war-zones.mjs";
import { getVisibleChronicle } from "./chronicle.mjs";
import { isPointFoggedForUser } from "./fog.mjs";
import { framePlannedRoute, frameProposedRoute, approveProposalWithWaypoints } from "./ruler.mjs";
import { ATMOSPHERE_MODES, applyAtmosphere } from "./atmosphere.mjs";
import { FOREST_STYLES } from "./forest-layer.mjs";
import { SKETCH_COLORS, SKETCH_WIDTHS } from "./sketches.mjs";

export function createMapUI(host) {
  let handleEl = null;
  let curtainEl = null;
  let stageEl = null;
  let mapHostEl = null;
  let calPillEl = null;
  let modeBannerEl = null;
  let statusHudEl = null;
  let scenePopEl = null;
  let loadingPillEl = null;
  let toastEl = null;
  let hoverTipEl = null;
  let ctxMenuEl = null;
  let planPillEl = null;
  let toastTimer = 0;

  function createHandle() {
    if (handleEl) return;
    handleEl = document.createElement("button");
    handleEl.id = "vedmak-map-handle";
    handleEl.type = "button";
    handleEl.title = "Открыть интерактивную карту Континента (M)";
    handleEl.innerHTML = `<span class="vm-handle-medal" aria-hidden="true"><i class="fa-solid fa-compass"></i></span><span class="vm-handle-txt"><small>Карта мира</small><b>Континент</b></span><span class="vm-kbd">M</span>`;
    handleEl.onclick = () => host.toggleCurtain();
    document.body.appendChild(handleEl);
    syncHandleVisibility();
  }

  function syncHandleVisibility() {
    if (!handleEl) return;
    const show = game.settings.get(MOD_ID, "showHandle") !== false;
    handleEl.style.display = show ? "" : "none";
  }

  function updateModeBanner() {
    if (!modeBannerEl) return;
    const mode = host.getMode();
    const activeMapId = host.getMapId();
    const geomEditor = host.getGeomEditor();
    const forestBrush = host.getForestBrush();
    const sketchCtl = host.getSketchCtl();
    const realmDrawer = host.getRealmDrawer();
    const edgeDrawer = host.getEdgeDrawer();
    const roadDrawer = host.getRoadDrawer();
    const riverDrawer = host.getRiverDrawer();

    if (mode === "edit-geom" && geomEditor?.isActive()) {
      modeBannerEl.classList.add("show");
      modeBannerEl.innerHTML = `
        <span>Правка контура «${escHtml(geomEditor.getLabel())}»: тяните золотые узлы, клик по зелёной точке — добавить, ПКМ по узлу — удалить (${geomEditor.count()}).</span>
        <button type="button" class="vm-btn ${geomEditor.isSmooth() ? "gold active" : ""}" data-bn-smooth title="Переключить плавное сглаживание Чайкина">${geomEditor.isSmooth() ? "Плавная дуга" : "Ломаная"}</button>
        <button type="button" class="vm-btn" data-bn-undo><i class="fa-solid fa-rotate-left"></i> Шаг назад</button>
        <button type="button" class="vm-btn gold active" data-bn-finish><i class="fa-solid fa-check"></i> Сохранить</button>
        <button type="button" class="vm-btn" data-bn-cancel>Выход (Esc)</button>
      `;
      modeBannerEl.querySelector("[data-bn-smooth]")?.addEventListener("click", () => geomEditor.toggleSmooth());
      modeBannerEl.querySelector("[data-bn-undo]")?.addEventListener("click", () => geomEditor.undo());
      modeBannerEl.querySelector("[data-bn-finish]")?.addEventListener("click", async () => {
        if (await geomEditor.finish()) host.setMode("browse");
      });
      modeBannerEl.querySelector("[data-bn-cancel]").onclick = () => host.setMode("browse");
      return;
    }

    if (mode === "forest-plant" || mode === "forest-replace" || mode === "forest-clear") {
      const isClear = mode === "forest-clear";
      const isReplace = mode === "forest-replace";
      const curStyle = forestBrush?.getStyle?.() ?? "mixed";
      const curRad = forestBrush?.getRadiusKm?.() ?? 45;
      modeBannerEl.classList.add("show");
      modeBannerEl.innerHTML = `
        <span class="vm-bn-title"><i class="fa-solid fa-tree"></i> Кисть леса:</span>
        <div class="vm-bn-seg">
          <button type="button" class="vm-btn ${mode === "forest-plant" ? "gold active" : ""}" data-fb-mode="forest-plant" title="Посадить новые деревья поверх свободных земель"><i class="fa-solid fa-plus"></i> Сажать</button>
          <button type="button" class="vm-btn ${isReplace ? "gold active" : ""}" data-fb-mode="forest-replace" title="Заменить существующий лес на выбранную породу"><i class="fa-solid fa-repeat"></i> Заменить</button>
          <button type="button" class="vm-btn ${isClear ? "danger active" : ""}" data-fb-mode="forest-clear" title="Вырубить любые канонические и посаженные деревья"><i class="fa-solid fa-scissors"></i> Удалять</button>
        </div>
        ${!isClear ? `
          <select class="vm-bn-sel" data-fb-style title="Биом деревьев">
            ${Object.entries(FOREST_STYLES).map(([k, v]) => `<option value="${k}" ${k === curStyle ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
          </select>
        ` : ""}
        <label class="vm-bn-range" title="Радиус кисти">
          <span>Радиус <b data-fb-rad-lbl>${curRad} км</b></span>
          <input type="range" min="15" max="160" step="5" value="${curRad}" data-fb-rad>
        </label>
        <button type="button" class="vm-btn" data-fb-undo title="Отменить последний мазок кисти"><i class="fa-solid fa-rotate-left"></i> Отмена</button>
        <button type="button" class="vm-btn danger" data-fb-reset title="Сбросить все правки леса к канону"><i class="fa-solid fa-trash"></i></button>
        <button type="button" class="vm-btn" data-bn-cancel>Выход (Esc)</button>
      `;
      for (const b of modeBannerEl.querySelectorAll("[data-fb-mode]")) {
        b.onclick = () => host.setMode(b.dataset.fbMode);
      }
      const stSel = modeBannerEl.querySelector("[data-fb-style]");
      if (stSel) stSel.onchange = e => forestBrush?.setStyle(e.target.value);
      const radInp = modeBannerEl.querySelector("[data-fb-rad]");
      const radLbl = modeBannerEl.querySelector("[data-fb-rad-lbl]");
      if (radInp) {
        radInp.oninput = e => {
          forestBrush?.setRadiusKm(Number(e.target.value));
          if (radLbl) radLbl.textContent = `${e.target.value} км`;
        };
      }
      modeBannerEl.querySelector("[data-fb-undo]")?.addEventListener("click", () => undoForestEdit(activeMapId));
      modeBannerEl.querySelector("[data-fb-reset]")?.addEventListener("click", async () => {
        const ok = await foundry.applications.api.DialogV2.confirm({
          classes: ["vedmak", "vedmak-dialog", "vm-confirm-dialog"],
          window: { title: "Сбросить правки леса" },
          content: "<p>Убрать все посаженные деревья и вырубки и вернуть канонические леса?</p>"
        });
        if (ok) await clearForestEdits(activeMapId);
      });
      modeBannerEl.querySelector("[data-bn-cancel]").onclick = () => host.setMode("browse");
      return;
    }

    if (mode === "sketch-draw" || mode === "sketch-erase") {
      const isErase = mode === "sketch-erase";
      const curCol = sketchCtl?.getColor?.() ?? "#e8c06c";
      const curW = sketchCtl?.getWidth?.() ?? 3.6;
      const curDash = !!sketchCtl?.isDashed?.();
      const curGmOnly = !!sketchCtl?.isGmOnly?.();
      const userCol = sketchCtl?.getUserColor?.() ?? "#e8c06c";
      const gm = isGM();
      const allowPlayers = isPlayerSketchesAllowed();
      const swatches = [...SKETCH_COLORS];
      if (!swatches.some(s => s.hex.toLowerCase() === userCol.toLowerCase())) {
        swatches.push({ key: "user", hex: userCol, label: "Мой цвет" });
      }
      modeBannerEl.classList.add("show");
      modeBannerEl.innerHTML = `
        <span class="vm-bn-title"><i class="fa-solid fa-highlighter"></i> Уголь:</span>
        <div class="vm-bn-seg">
          <button type="button" class="vm-btn ${!isErase ? "gold active" : ""}" data-sk-mode="sketch-draw" title="Рисовать от руки на карте"><i class="fa-solid fa-pen"></i> Рисовать</button>
          <button type="button" class="vm-btn ${isErase ? "danger active" : ""}" data-sk-mode="sketch-erase" title="Кликните или проведите по линии, чтобы стереть"><i class="fa-solid fa-eraser"></i> Ластик</button>
        </div>
        ${!isErase ? `
          <div class="vm-sk-swatches">
            ${swatches.map(s => `<button type="button" class="vm-sk-swatch ${s.hex.toLowerCase() === curCol.toLowerCase() ? "active" : ""}" data-sk-col="${s.hex}" title="${escHtml(s.label)}" style="--sw:${s.hex}"></button>`).join("")}
          </div>
          <div class="vm-bn-seg">
            ${SKETCH_WIDTHS.map(w => `<button type="button" class="vm-btn ${Math.abs(curW - w.val) < 0.4 ? "gold active" : ""}" data-sk-w="${w.val}">${escHtml(w.label)}</button>`).join("")}
          </div>
          <label class="vm-check" style="margin:0 2px;white-space:nowrap"><input type="checkbox" data-sk-dash ${curDash ? "checked" : ""}> Пунктир</label>
          ${gm ? `<label class="vm-check" style="margin:0 2px;white-space:nowrap" title="Скрыть штрих от игроков"><input type="checkbox" data-sk-gmonly ${curGmOnly ? "checked" : ""}> Только ГМ</label>` : ""}
        ` : ""}
        ${gm ? `<label class="vm-check" style="margin:0 2px;white-space:nowrap" title="Разрешить игрокам рисовать углём"><input type="checkbox" data-sk-allow ${allowPlayers ? "checked" : ""}> Игрокам</label>` : ""}
        <button type="button" class="vm-btn" data-sk-undo title="Отменить последний набросок"><i class="fa-solid fa-rotate-left"></i> Отмена</button>
        <button type="button" class="vm-btn danger" data-sk-clear title="${gm ? "Стереть все наброски на карте в 1 клик" : "Стереть все свои наброски"}"><i class="fa-solid fa-trash"></i> ${gm ? "Стереть всё" : "Мои"}</button>
        <button type="button" class="vm-btn" data-bn-cancel>Выход (Esc)</button>
      `;
      for (const b of modeBannerEl.querySelectorAll("[data-sk-mode]")) b.onclick = () => host.setMode(b.dataset.skMode);
      for (const b of modeBannerEl.querySelectorAll("[data-sk-col]")) {
        b.onclick = () => { sketchCtl?.setColor(b.dataset.skCol); updateModeBanner(); };
      }
      for (const b of modeBannerEl.querySelectorAll("[data-sk-w]")) {
        b.onclick = () => { sketchCtl?.setWidth(Number(b.dataset.skW)); updateModeBanner(); };
      }
      modeBannerEl.querySelector("[data-sk-dash]")?.addEventListener("change", e => sketchCtl?.setDashed(e.target.checked));
      modeBannerEl.querySelector("[data-sk-gmonly]")?.addEventListener("change", e => sketchCtl?.setGmOnly(e.target.checked));
      modeBannerEl.querySelector("[data-sk-allow]")?.addEventListener("change", async e => {
        await setPlayerSketchesAllowed(e.target.checked);
        showMapToast(e.target.checked ? "Игрокам разрешено рисовать «Углём»" : "«Уголь» доступен только ведущему", "fa-highlighter");
      });
      modeBannerEl.querySelector("[data-sk-undo]")?.addEventListener("click", () => undoSketchStroke(activeMapId));
      modeBannerEl.querySelector("[data-sk-clear]")?.addEventListener("click", async () => {
        await clearSketches(activeMapId, !gm);
        showMapToast(gm ? "Все наброски стёрты" : "Ваши наброски стёрты", "fa-eraser");
      });
      modeBannerEl.querySelector("[data-bn-cancel]").onclick = () => host.setMode("browse");
      return;
    }

    if (mode === "ping") {
      modeBannerEl.classList.add("show");
      modeBannerEl.innerHTML = `
        <span class="vm-bn-title"><i class="fa-solid fa-bullseye"></i> Пинг на карте:</span>
        <span>кликните в любую точку (или удерживайте ЛКМ / Alt+ЛКМ в обычном режиме)</span>
        ${isGM() ? `<label class="vm-check" style="margin:0 4px;white-space:nowrap"><input type="checkbox" data-ping-pull ${host.getPingPullMode() ? "checked" : ""}> Перенести камеры игроков</label>` : ""}
        <button type="button" class="vm-btn" data-bn-cancel>Выход (Esc)</button>
      `;
      const pullChk = modeBannerEl.querySelector("[data-ping-pull]");
      if (pullChk) pullChk.onchange = e => host.setPingPullMode(!!e.target.checked);
      modeBannerEl.querySelector("[data-bn-cancel]").onclick = () => host.setMode("browse");
      return;
    }

    const rdMeta = roadDrawer?.getMeta?.();
    const rvMeta = riverDrawer?.getMeta?.();
    const roadMsg = rdMeta?.mode === "branch"
      ? `Ответвление от «${rdMeta.parentRoad?.ru || "пути"}»: кликайте точки новой ветки (${roadDrawer?.count() ?? 0}).`
      : (rdMeta?.mode === "extend"
        ? `Продление «${rdMeta.parentRoad?.ru || "пути"}»: кликайте продолжение маршрута (${roadDrawer?.count() ?? 0}).`
        : `Рисование тракта / морского пути: кликайте точки (${roadDrawer?.count() ?? 0}). Концы прилипают к городам и дорогам!`);
    const riverMsg = rvMeta?.mode === "branch"
      ? `Приток / ответвление от «${rvMeta.parentRiver?.ru || "реки"}»: кликайте точки русла (${riverDrawer?.count() ?? 0}).`
      : (rvMeta?.mode === "extend"
        ? `Продление реки «${rvMeta.parentRiver?.ru || "реки"}»: кликайте продолжение русла (${riverDrawer?.count() ?? 0}).`
        : `Рисование реки: кликайте точки вдоль русла (${riverDrawer?.count() ?? 0}). Мосты, излучины и просеки появятся автоматически!`);

    const msgs = {
      "select-tokens": { text: "Рамка фишек: зажмите ЛКМ и обведите фишки на карте (или Shift+ЛКМ в обычном режиме), затем нажмите «Объединить в группу».", finish: false },
      "add-place":     { text: "Кликните по карте, чтобы поставить новое поселение или метку.", finish: false },
      "add-personal":  { text: "Кликните по карте, чтобы поставить личную метку (видна только вам и ведущему).", finish: false },
      "add-party-pin": { text: "Кликните по карте, чтобы поставить общую метку партии (видна всем игрокам и ведущему).", finish: false },
      "drag-places":   { text: "Зажмите и перетащите любую 3/4-миниатюру поселения на новое место.", finish: false },
      "draw-realm":    { text: `Рисование области: кликайте точки контура (${realmDrawer?.count() ?? 0}).`, finish: true, undo: true },
      "draw-edge":     { text: `Рисование границы: кликайте точки вдоль рубежа (${edgeDrawer?.count() ?? 0}).`, finish: true, undo: true },
      "draw-road":     { text: roadMsg, finish: true, undo: true },
      "draw-river":    { text: riverMsg, finish: true, undo: true },
      "add-hazard":    { text: "Кликните центр очага угрозы или ведьмачьего заказа.", finish: false },
      "add-warzone":   { text: "Кликните на карте центр новой зоны фронта, осады, блокады или оккупации.", finish: false },
      "add-chronicle": { text: "Кликните место события для новой записи летописи.", finish: false },
      "add-token":     { text: "Кликните на карте, куда поставить фишку актёра (или перетащите актёра из списка).", finish: false },
      "fog-reveal":    { text: "Кисть разведки: кликайте по карте, чтобы открывать земли от тумана войны.", finish: false },
      "fog-hide":      { text: "Кисть тумана: кликайте по карте, чтобы укрывать области туманом войны.", finish: false }
    };
    const info = msgs[mode];
    if (!info) {
      modeBannerEl.classList.remove("show");
      modeBannerEl.innerHTML = "";
      return;
    }
    modeBannerEl.classList.add("show");
    modeBannerEl.innerHTML = `
      <span>${escHtml(info.text)}</span>
      ${info.undo ? `<button type="button" class="vm-btn" data-bn-undo><i class="fa-solid fa-rotate-left"></i> Отменить точку</button>` : ""}
      ${info.finish ? `<button type="button" class="vm-btn gold active" data-bn-finish><i class="fa-solid fa-check"></i> Завершить</button>` : ""}
      <button type="button" class="vm-btn" data-bn-cancel>Выход (Esc)</button>
    `;
    modeBannerEl.querySelector("[data-bn-undo]")?.addEventListener("click", () => {
      if (mode === "draw-realm") realmDrawer.undo();
      if (mode === "draw-edge") edgeDrawer.undo();
      if (mode === "draw-road") roadDrawer.undo();
      if (mode === "draw-river") riverDrawer.undo();
      updateModeBanner();
    });
    modeBannerEl.querySelector("[data-bn-finish]")?.addEventListener("click", () => {
      if (mode === "draw-realm" && realmDrawer.finish()) host.setMode("browse");
      if (mode === "draw-edge" && edgeDrawer.finish()) host.setMode("browse");
      if (mode === "draw-road" && roadDrawer.finish()) host.setMode("browse");
      if (mode === "draw-river" && riverDrawer.finish()) host.setMode("browse");
    });
    modeBannerEl.querySelector("[data-bn-cancel]").onclick = () => host.setMode("browse");
  }

  function getCurrentScene() {
    return canvas?.scene ?? game.scenes?.current ?? game.scenes?.active ?? null;
  }

  function canUserSeeScene(s) {
    if (!s) return false;
    if (isGM()) return true;
    if (s.active) return true;
    if (s.testUserPermission?.(game.user, "OBSERVER")) return true;
    // Для LIMITED показываем сцену игроку, только если она не скрыта из навигации (s.navigation)
    return !!(s.navigation && s.testUserPermission?.(game.user, "LIMITED"));
  }

  function getSceneDisplayName(s) {
    if (!s) return "Сцена";
    if (isGM()) return s.name || "Сцена";
    if (!canUserSeeScene(s)) return "Сцена";
    return s.navName || s.name || "Сцена";
  }

  function getVisibleScenesList() {
    const gm = isGM();
    const list = [...(game.scenes ?? [])].filter(s => canUserSeeScene(s));
    const labelOf = s => (gm ? (s.name || "") : (s.navName || s.name || ""));
    return list.sort((a, b) => (b.active - a.active) || ((a.navOrder ?? 0) - (b.navOrder ?? 0)) || labelOf(a).localeCompare(labelOf(b), "ru"));
  }

  function syncSceneButtons() {
    if (!curtainEl) return;
    const sc = getCurrentScene();
    const name = getSceneDisplayName(sc);
    const mainBtn = curtainEl.querySelector("[data-vm-to-scene]");
    if (mainBtn) {
      mainBtn.title = `Перейти на текущую сцену Foundry «${name}»`;
      const lbl = mainBtn.querySelector("[data-vm-scene-lbl]");
      if (lbl) lbl.textContent = name;
    }
    const miniBtn = curtainEl.querySelector("[data-vm-to-scene-mini]");
    if (miniBtn) miniBtn.title = `Перейти на сцену «${name}»`;
  }

  function renderScenePopover(anchorEl) {
    if (!scenePopEl) return;
    if (scenePopEl.classList.contains("show") && scenePopEl._anchor === anchorEl) {
      scenePopEl.classList.remove("show");
      return;
    }
    scenePopEl._anchor = anchorEl;
    const scenes = getVisibleScenesList();
    const curId = canvas?.scene?.id ?? "";
    const gm = isGM();

    scenePopEl.innerHTML = `
      <div class="vm-scene-pop-head">
        <span><i class="fa-solid fa-map"></i> Перейти на сцену</span>
        <button type="button" class="vm-btn icon-only vm-btn-xs" data-sp-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      ${scenes.length > 6 ? `<div class="vm-scene-pop-search"><input type="text" data-sp-filter placeholder="Поиск сцены…" autocomplete="off"></div>` : ""}
      <div class="vm-scene-pop-list" data-sp-list>
        ${scenes.length ? scenes.map(s => {
          const sName = getSceneDisplayName(s);
          const showThumb = !!s.thumb && (gm || s.active || !!s.testUserPermission?.(game.user, "OBSERVER"));
          return `
          <div class="vm-scene-row${s.id === curId ? " is-view" : ""}${s.active ? " is-active" : ""}" data-sp-name="${escHtml(sName.toLowerCase())}">
            <button type="button" class="vm-scene-go" data-sp-view="${escHtml(s.id)}" title="Открыть сцену «${escHtml(sName)}» и свернуть карту">
              <span class="vm-scene-thumb">${showThumb ? `<img src="${escHtml(s.thumb)}" alt="">` : `<i class="fa-solid fa-chess-board"></i>`}</span>
              <span class="vm-scene-meta">
                <b>${escHtml(sName)}</b>
                <small>${s.active ? "Активная сцена отряда" : (s.id === curId ? "Открыта сейчас" : "Нажмите для перехода")}</small>
              </span>
            </button>
            ${gm && !s.active ? `<button type="button" class="vm-btn icon-only vm-btn-xs gold" data-sp-act="${escHtml(s.id)}" title="Активировать сцену для всех игроков и свернуть карту"><i class="fa-solid fa-people-arrows"></i></button>` : ""}
          </div>
        `;
        }).join("") : `<div style="padding:10px;color:var(--vm-dim);font-size:12px">Нет доступных сцен.</div>`}
      </div>
    `;

    if (anchorEl) {
      const r = anchorEl.getBoundingClientRect();
      scenePopEl.style.left = `${Math.min(window.innerWidth - 310, Math.max(12, r.left))}px`;
      scenePopEl.style.top = `${Math.min(window.innerHeight - 340, r.bottom + 6)}px`;
    }
    scenePopEl.classList.add("show");

    scenePopEl.querySelector("[data-sp-close]")?.addEventListener("click", () => scenePopEl.classList.remove("show"));
    const flt = scenePopEl.querySelector("[data-sp-filter]");
    if (flt) {
      flt.oninput = () => {
        const q = flt.value.trim().toLowerCase();
        for (const row of scenePopEl.querySelectorAll(".vm-scene-row")) {
          row.style.display = !q || (row.dataset.spName || "").includes(q) ? "" : "none";
        }
      };
      setTimeout(() => flt.focus(), 20);
    }
    for (const btn of scenePopEl.querySelectorAll("[data-sp-view]")) {
      btn.onclick = async () => {
        const sc = game.scenes.get(btn.dataset.spView);
        if (!canUserSeeScene(sc)) return;
        scenePopEl.classList.remove("show");
        host.closeCurtain();
        if (sc && canvas?.scene?.id !== sc.id) await sc.view();
      };
    }
    for (const btn of scenePopEl.querySelectorAll("[data-sp-act]")) {
      btn.onclick = async () => {
        const sc = game.scenes.get(btn.dataset.spAct);
        scenePopEl.classList.remove("show");
        host.closeCurtain();
        if (sc) await sc.activate();
      };
    }
  }

  function createCurtainDOM() {
    if (curtainEl) return;
    const prefs = getViewPrefs();
    const preset = host.activePreset();

    curtainEl = document.createElement("section");
    curtainEl.id = "vedmak-continent-curtain";
    curtainEl.classList.toggle("vm-sidebar-collapsed", !!prefs.sidebarCollapsed);
    curtainEl.setAttribute("aria-label", "Интерактивная карта Континента");
    curtainEl.innerHTML = `
      <div class="vm-stage" data-vm-stage>
        <div class="vm-map-host" data-vm-map></div>
        <div class="vm-vignette"></div>

        <div class="vm-sidebar-launcher" data-vm-launcher>
          <button type="button" class="vm-btn gold" data-vm-sidebar-expand aria-controls="vm-left-sidebar" aria-expanded="${prefs.sidebarCollapsed ? "false" : "true"}" title="Развернуть панель картографа ([)">
            <i class="fa-solid fa-compass"></i><span>Меню</span><i class="fa-solid fa-angles-right" style="font-size:10px;opacity:.8"></i>
          </button>
          <button type="button" class="vm-btn gold" data-vm-to-scene-mini title="Перейти на текущую сцену Foundry"><i class="fa-solid fa-chess-board"></i><span>К сцене</span></button>
          <button type="button" class="vm-btn icon-only" data-vm-scenes-pick-mini title="Выбрать сцену Foundry для перехода"><i class="fa-solid fa-map"></i></button>
          <button type="button" class="vm-btn icon-only" data-act-ruler-mini title="Линейка расстояний и путевой расчёт"><i class="fa-solid fa-compass-drafting"></i></button>
          <button type="button" class="vm-btn icon-only" data-vm-overview title="Весь Континент — показать карту целиком"><i class="fa-solid fa-earth-europe"></i></button>
          ${isGM() ? `<button type="button" class="vm-btn icon-only gold" data-act-sync-view-mini title="Показать текущий вид карты всем игрокам"><i class="fa-solid fa-eye"></i></button>` : ""}
          <button type="button" class="vm-btn danger icon-only" data-vm-close-mini title="Свернуть карту (M / Esc)"><i class="fa-solid fa-xmark"></i></button>
        </div>

        <aside class="vm-sidebar" id="vm-left-sidebar" aria-label="Панель управления картой">
          <div class="vm-sb-head">
            <div class="vm-brand">
              <i class="fa-solid fa-compass vm-brand-icon"></i>
              <div class="vm-brand-text">
                <div class="vm-brand-title" data-vm-title>${escHtml(preset.title)}</div>
                <div class="vm-brand-sub" data-vm-sub>${escHtml(preset.subtitle ?? "")}</div>
              </div>
            </div>
            <div class="vm-sb-head-actions">
              <button type="button" class="vm-btn icon-only" data-vm-sidebar-collapse aria-controls="vm-left-sidebar" aria-expanded="${prefs.sidebarCollapsed ? "false" : "true"}" title="Свернуть боковое меню ([)">
                <i class="fa-solid fa-angles-left"></i>
              </button>
              <button type="button" class="vm-btn danger icon-only" data-vm-close title="Закрыть карту (M / Esc)">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
          </div>

          <div class="vm-sb-body">
            <div class="vm-scene-switch-bar">
              <button type="button" class="vm-btn gold vm-scene-jump-btn" data-vm-to-scene title="Перейти напрямую на текущую сцену Foundry">
                <i class="fa-solid fa-chess-board"></i>
                <span class="vm-scene-jump-txt"><small>На сцену</small><b data-vm-scene-lbl>${escHtml(getSceneDisplayName(getCurrentScene()))}</b></span>
              </button>
              <button type="button" class="vm-btn vm-scene-list-btn" data-vm-scenes-pick title="Выбрать любую сцену Foundry для прямого перехода">
                <i class="fa-solid fa-map"></i><span>Сцены</span><i class="fa-solid fa-caret-down" style="font-size:10px"></i>
              </button>
            </div>

            <div class="vm-search-wrap">
              <input type="text" data-vm-search placeholder="Найти город, край, крепость…" autocomplete="off">
              <i class="fa-solid fa-magnifying-glass"></i>
              <div class="vm-search-results" data-vm-search-res></div>
            </div>

            <div class="vm-sb-card">
              <div class="vm-cal-pill" data-vm-cal title="Дата и погода из календаря системы vedmak"></div>
              <select class="vm-atmo-select" data-vm-atmo title="Атмосфера и освещение карты">
                ${ATMOSPHERE_MODES.map(a => `<option value="${a.key}" ${a.key === prefs.atmosphere ? "selected" : ""}>${escHtml(a.label)}</option>`).join("")}
              </select>
            </div>

            <div class="vm-sb-card">
              <div class="vm-sb-card-head">
                <span class="vm-sb-card-title">Политическая карта</span>
                <button type="button" class="vm-btn vm-btn-xs" data-act-borders-cfg title="Слои, цвета и толщина границ">
                  <i class="fa-solid fa-sliders"></i> Настроить
                </button>
              </div>
              <div class="vm-seg3" role="group" aria-label="Режим границ">
                <button type="button" class="vm-btn" data-borders="off" title="Скрыть все политические границы">Чистая</button>
                <button type="button" class="vm-btn" data-borders="1272" title="Канонические границы 1272 года">1272</button>
                <button type="button" class="vm-btn gold" data-borders="campaign" title="Динамические границы кампании">Кампания</button>
              </div>
            </div>

            <div class="vm-sb-card">
              <div class="vm-sb-card-head">
                <span class="vm-sb-card-title">Слои и путеводитель</span>
              </div>
              <div class="vm-sb-grid2">
                <button type="button" class="vm-btn" data-toggle="showPlaces" title="Поселения и 3/4-миниатюры"><i class="fa-solid fa-chess-rook"></i> Города</button>
                <button type="button" class="vm-btn" data-toggle="showRoads" title="Тракты, мосты и морские пути"><i class="fa-solid fa-road"></i> Пути</button>
                <button type="button" class="vm-btn" data-toggle="showRelief" title="Рельеф высот: 3D-светотень гор и топографические горизонтали (Rust WebAssembly)"><i class="fa-solid fa-mountain"></i> Рельеф</button>
                <button type="button" class="vm-btn" data-toggle="show3D" title="Объёмная 3D-карта: горы и долины поднимаются по высотам. Наклон и поворот — правой кнопкой мыши"><i class="fa-solid fa-cube"></i> 3D</button>
                <button type="button" class="vm-btn" data-toggle="showHeraldry" title="Геральдические щиты государств"><i class="fa-solid fa-shield-halved"></i> Гербы</button>
                <button type="button" class="vm-btn" data-toggle="dropCaps" title="Золотые ведьмачьи буквицы столиц"><i class="fa-solid fa-font"></i> Буквицы</button>
                <button type="button" class="vm-btn" data-toggle="showHazards" title="Очаги угроз и заказы"><i class="fa-solid fa-skull"></i> Угрозы</button>
                <button type="button" class="vm-btn" data-toggle="showWarZones" title="Тактические зоны фронта, осады, блокады и оккупации"><i class="fa-solid fa-khanda"></i> Фронт</button>
                <button type="button" class="vm-btn" data-toggle="showTokens" title="Фишки отряда и актёров"><i class="fa-solid fa-users"></i> Фишки</button>
                <button type="button" class="vm-btn" data-toggle="showKingdom" title="Живые поселения, караваны и осады системы «Ведьмак»"><i class="fa-solid fa-crown"></i> Владения</button>
                <button type="button" class="vm-btn" data-toggle="showChronicle" title="Летопись кампании"><i class="fa-solid fa-feather-pointed"></i> Летопись</button>
                <button type="button" class="vm-btn" data-toggle="showTrail" title="Нить странствий — пройденный отрядом путь за кампанию"><i class="fa-solid fa-shoe-prints"></i> След пути</button>
                <button type="button" class="vm-btn" data-toggle="liveAtmosphere" title="Живая атмосфера: плывущие облака, осадки, ночные огни городов и дымок угроз"><i class="fa-solid fa-cloud-sun"></i> Живой мир</button>
                <button type="button" class="vm-btn" data-toggle="showSketches" title="Показать или скрыть наброски «Угля разведчика»"><i class="fa-solid fa-pen-fancy"></i> Наброски</button>
                <button type="button" class="vm-btn" data-toggle="showCursors" title="Показывать живые указатели игроков на карте в реальном времени"><i class="fa-solid fa-arrow-pointer"></i> Курсоры</button>
                <button type="button" class="vm-btn" data-mode-btn="select-tokens" title="Выделить фишки рамкой мышкой (также работает Shift+ЛКМ)"><i class="fa-solid fa-object-group"></i> Рамка фишек</button>
                <button type="button" class="vm-btn" data-mode-btn="ping" title="Поставить видимый всем пинг на карте (также Alt+ЛКМ или удержание ЛКМ 0.5 с)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
                <button type="button" class="vm-btn gold" data-mode-btn="sketch-draw" data-vm-sketch-btn title="Уголь разведчика: свободное рисование и тактические наброски прямо на карте"><i class="fa-solid fa-highlighter"></i> Уголь</button>
                <button type="button" class="vm-btn" data-mode-btn="add-party-pin" title="Общая метка партии (видна всем игрокам и ведущему)"><i class="fa-solid fa-map-pin"></i> Метка партии</button>
                <button type="button" class="vm-btn" data-mode-btn="add-personal" title="Личная метка (видна только вам и ведущему)"><i class="fa-solid fa-thumbtack"></i> Моя метка</button>
              </div>
              <button type="button" class="vm-btn vm-btn-wide" data-vm-overview title="Показать карту целиком: от Драконьих гор до Офира">
                <i class="fa-solid fa-earth-europe"></i> Весь Континент
              </button>
              <button type="button" class="vm-btn gold vm-btn-wide" data-act-ruler title="Линейка расстояний, автомаршрут, поход отряда и дорожные встречи">
                <i class="fa-solid fa-compass-drafting"></i> Линейка и расчёт пути
              </button>
              <button type="button" class="vm-btn vm-btn-wide" data-act-chronicle-feed title="Открыть полную ленту Летописи Континента, скопировать в Markdown или сохранить в Журнал">
                <i class="fa-solid fa-book-journal-whills"></i> Лента летописи
              </button>
              ${isGM() ? `
                <button type="button" class="vm-btn vm-btn-wide" data-act-sync-view title="Открыть карту у всех игроков и плавно перевести их камеры сюда">
                  <i class="fa-solid fa-eye"></i> Показать игрокам мой вид
                </button>
              ` : ""}
            </div>

            ${isGM() ? `
              <details class="vm-sb-details vm-gmbar" open>
                <summary class="vm-sb-summary">
                  <span><i class="fa-solid fa-hammer"></i> Редактор ведущего</span>
                  <i class="fa-solid fa-chevron-down vm-sb-chev"></i>
                </summary>
                <div class="vm-sb-details-body">
                  <div class="vm-sb-grid2">
                    <button type="button" class="vm-btn gold" data-mode-btn="add-place" title="Добавить новое поселение или метку"><i class="fa-solid fa-plus"></i> Поселение</button>
                    <button type="button" class="vm-btn" data-mode-btn="drag-places" title="Перетаскивать поселения мышью"><i class="fa-solid fa-up-down-left-right"></i> Двигать</button>
                    <button type="button" class="vm-btn" data-mode-btn="draw-edge" title="Нарисовать новую линию границы или фронта"><i class="fa-solid fa-pen-nib"></i> + Граница</button>
                    <button type="button" class="vm-btn" data-mode-btn="draw-realm" title="Нарисовать новую область или баронство"><i class="fa-solid fa-draw-polygon"></i> + Область</button>
                    <button type="button" class="vm-btn" data-act-borders-gm title="Палитра цветов, толщина и список границ"><i class="fa-solid fa-border-all"></i> Границы</button>
                    <button type="button" class="vm-btn" data-mode-btn="draw-road" title="Проложить новый тракт или морской маршрут"><i class="fa-solid fa-route"></i> + Тракт</button>
                    <button type="button" class="vm-btn" data-mode-btn="draw-river" title="Нарисовать реку, ручей или канал (автоматически ставит мосты и прорубает лес)"><i class="fa-solid fa-water"></i> + Река</button>
                    <button type="button" class="vm-btn" data-mode-btn="forest-plant" title="Кисть деревьев: посадка 3/4-лесов и вырубка просек"><i class="fa-solid fa-tree"></i> Лес + / −</button>
                    <button type="button" class="vm-btn" data-mode-btn="add-hazard" title="Поставить очаг угрозы или ведьмачий заказ"><i class="fa-solid fa-radiation"></i> + Угроза</button>
                    <button type="button" class="vm-btn" data-mode-btn="add-warzone" title="Поставить динамическую зону фронта, осады, блокады или оккупации"><i class="fa-solid fa-khanda"></i> + Фронт</button>
                    <button type="button" class="vm-btn" data-mode-btn="add-token" title="Выставить фишку актёра или отряда"><i class="fa-solid fa-user-plus"></i> + Фишка</button>
                    <button type="button" class="vm-btn" data-mode-btn="add-chronicle" title="Добавить запись в летопись похода"><i class="fa-solid fa-scroll"></i> + Летопись</button>
                    <button type="button" class="vm-btn" data-act-fog title="Туман войны и кисть открытия земель"><i class="fa-solid fa-cloud-moon"></i> Туман войны</button>
                  </div>
                  <div class="vm-sb-grid2">
                    <button type="button" class="vm-btn" data-act-undo disabled title="Отменить последнее изменение карты (Ctrl+Z)"><i class="fa-solid fa-rotate-left"></i> Отменить</button>
                    <button type="button" class="vm-btn" data-act-redo disabled title="Вернуть отменённое изменение (Ctrl+Y)"><i class="fa-solid fa-rotate-right"></i> Вернуть</button>
                  </div>
                  <button type="button" class="vm-btn gold vm-btn-wide" data-act-snapshot title="Сделать состаренный ведьмачий снимок карты региона для свитка, фолианта или раздатки">
                    <i class="fa-solid fa-camera-retro"></i> Снимок карты
                  </button>
                  <button type="button" class="vm-btn vm-btn-wide" data-act-advance-patrols title="Продвинуть все патрули и караваны на карте на 1 день пути">
                    <i class="fa-solid fa-arrows-spin"></i> Патрули / караваны (+1 дн.)
                  </button>
                  <button type="button" class="vm-btn vm-btn-wide" data-act-expimp title="Сохранить или загрузить состояние кампании в JSON">
                    <i class="fa-solid fa-file-export"></i> Экспорт / Импорт JSON
                  </button>
                </div>
              </details>
            ` : ""}
          </div>
        </aside>

        <button type="button" class="vm-compass-rose" data-vm-compass title="Роза ветров Континента (клик — выровнять на Север)">
          <svg viewBox="0 0 80 80" width="58" height="58" aria-hidden="true">
            <defs>
              <radialGradient id="vm-cmp-bg" cx="42%" cy="32%" r="68%">
                <stop offset="0%" stop-color="#2c2e34"/>
                <stop offset="68%" stop-color="#141619"/>
                <stop offset="100%" stop-color="#090a0c"/>
              </radialGradient>
              <linearGradient id="vm-cmp-brass" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#f6e3a6"/>
                <stop offset="50%" stop-color="#c9a352"/>
                <stop offset="100%" stop-color="#7a5a25"/>
              </linearGradient>
            </defs>
            <circle cx="40" cy="40" r="36" fill="#060708"/>
            <circle cx="40" cy="40" r="34.5" fill="url(#vm-cmp-bg)" stroke="url(#vm-cmp-brass)" stroke-width="1.8"/>
            <circle cx="40" cy="40" r="29" fill="none" stroke="rgba(201,163,82,0.34)" stroke-width="0.9" stroke-dasharray="2 2"/>
            <polygon points="40,18 43,37 62,40 43,43 40,62 37,43 18,40 37,37" fill="#47443d" opacity="0.55"/>
            <polygon points="40,6 45,35 40,31" fill="#c94b31"/>
            <polygon points="40,6 35,35 40,31" fill="#f0d68f"/>
            <polygon points="40,74 44,45 40,49 36,45" fill="#9b958a"/>
            <polygon points="6,40 35,36 31,40 35,44" fill="#9b958a"/>
            <polygon points="74,40 45,36 49,40 45,44" fill="#9b958a"/>
            <circle cx="40" cy="40" r="5.2" fill="#14161a" stroke="#f0d68f" stroke-width="1.4"/>
            <circle cx="40" cy="40" r="1.8" fill="#c9a352"/>
            <text x="40" y="21" text-anchor="middle" fill="#fdf9ef" font-size="8.5" font-weight="700" font-family="Vedmak Display, Witcher SC, Georgia, serif">С</text>
          </svg>
        </button>

        <div class="vm-bottom-hud">
          <div class="vm-scale-pill" data-vm-scalebar><div class="vm-scale-line" data-vm-scale-line style="width:90px"></div><span><b data-vm-scale-km>100 км</b><span data-vm-scale-days> · ~3 дн. пешком</span></span></div>
          <div class="vm-status-hud" data-vm-hud><span data-vm-hud-coords>Загрузка карты…</span><b data-vm-hud-zoom></b></div>
        </div>

        <div class="vm-loading-pill" data-vm-loading><i class="fa-solid fa-compass fa-spin"></i><span>Загрузка карты Континента…</span></div>
        <div class="vm-plan-pill" data-vm-plan-pill></div>
        <div class="vm-toast" data-vm-toast role="status" aria-live="polite"></div>
        <div class="vm-hover-tip" data-vm-hover-tip></div>
        <div class="vm-ctx-menu" data-vm-ctx-menu role="menu"></div>
        <div class="vm-ruler-card" data-vm-ruler-card></div>
        <aside class="vm-inspector" data-vm-inspector></aside>
        <div class="vm-mode-banner" data-vm-banner></div>
        <div class="vm-scene-pop" data-vm-scene-pop></div>
        <div class="vm-modal-backdrop" data-vm-modal></div>
      </div>
    `;

    document.body.appendChild(curtainEl);
    let wasCurtainOpen = curtainEl.classList.contains("open");
    new MutationObserver(() => {
      const nowOpen = curtainEl.classList.contains("open");
      if (nowOpen && !wasCurtainOpen) game.vedmak?.playSound?.("parchment");
      wasCurtainOpen = nowOpen;
    }).observe(curtainEl, { attributes: true, attributeFilter: ["class"] });
    stageEl = curtainEl.querySelector("[data-vm-stage]");
    mapHostEl = curtainEl.querySelector("[data-vm-map]");
    calPillEl = curtainEl.querySelector("[data-vm-cal]");
    modeBannerEl = curtainEl.querySelector("[data-vm-banner]");
    statusHudEl = curtainEl.querySelector("[data-vm-hud]");
    scenePopEl = curtainEl.querySelector("[data-vm-scene-pop]");
    loadingPillEl = curtainEl.querySelector("[data-vm-loading]");
    toastEl = curtainEl.querySelector("[data-vm-toast]");
    hoverTipEl = curtainEl.querySelector("[data-vm-hover-tip]");
    ctxMenuEl = curtainEl.querySelector("[data-vm-ctx-menu]");
    planPillEl = curtainEl.querySelector("[data-vm-plan-pill]");

    curtainEl.querySelector("[data-vm-close]").onclick = () => host.closeCurtain();
    curtainEl.querySelector("[data-vm-close-mini]").onclick = () => host.closeCurtain();
    curtainEl.querySelector("[data-vm-sidebar-collapse]").onclick = () => setSidebarCollapsed(true);
    curtainEl.querySelector("[data-vm-sidebar-expand]").onclick = () => setSidebarCollapsed(false);
    for (const b of curtainEl.querySelectorAll("[data-vm-overview]")) b.onclick = () => host.showWholeMap();
    const jumpToCurrentScene = async () => {
      const sc = getCurrentScene();
      host.closeCurtain();
      if (sc && canvas?.scene?.id !== sc.id) await sc.view();
    };
    curtainEl.querySelector("[data-vm-to-scene]")?.addEventListener("click", jumpToCurrentScene);
    curtainEl.querySelector("[data-vm-to-scene-mini]")?.addEventListener("click", jumpToCurrentScene);
    curtainEl.querySelector("[data-vm-scenes-pick]")?.addEventListener("click", e => {
      e.stopPropagation();
      renderScenePopover(e.currentTarget);
    });
    curtainEl.querySelector("[data-vm-scenes-pick-mini]")?.addEventListener("click", e => {
      e.stopPropagation();
      renderScenePopover(e.currentTarget);
    });
    document.addEventListener("click", e => {
      if (scenePopEl?.classList.contains("show") && !scenePopEl.contains(e.target) && !e.target.closest?.("[data-vm-scenes-pick], [data-vm-scenes-pick-mini]")) {
        scenePopEl.classList.remove("show");
      }
    });

    for (const btn of curtainEl.querySelectorAll("[data-borders]")) {
      btn.onclick = () => setViewPrefs({ bordersMode: btn.dataset.borders });
    }
    for (const btn of curtainEl.querySelectorAll("[data-toggle]")) {
      btn.onclick = () => {
        const k = btn.dataset.toggle;
        setViewPrefs({ [k]: !getViewPrefs()[k] });
      };
    }
    for (const btn of curtainEl.querySelectorAll("[data-mode-btn]")) {
      btn.onclick = () => host.setMode(host.getMode() === btn.dataset.modeBtn ? "browse" : btn.dataset.modeBtn);
    }
    curtainEl.querySelector("[data-vm-atmo]").onchange = e => setViewPrefs({ atmosphere: e.target.value });
    curtainEl.querySelector("[data-act-ruler]").onclick = () => { const r = host.getRuler(); r?.setActive(!r.isActive()); };
    curtainEl.querySelector("[data-act-ruler-mini]").onclick = () => { const r = host.getRuler(); r?.setActive(!r.isActive()); };
    const broadcastCurrentView = () => {
      const m = host.getMap();
      if (!m || !isGM()) return;
      const c = m.getCenter();
      emitSyncView({ lng: c.lng, lat: c.lat, zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch(), mapId: host.getMapId() });
      showMapToast("Вид карты отправлен всем игрокам", "fa-eye");
    };
    curtainEl.querySelector("[data-act-sync-view]")?.addEventListener("click", broadcastCurrentView);
    curtainEl.querySelector("[data-act-sync-view-mini]")?.addEventListener("click", broadcastCurrentView);
    curtainEl.querySelector("[data-act-borders-cfg]")?.addEventListener("click", () => host.getInspector()?.openBordersManagerModal());
    curtainEl.querySelector("[data-act-borders-gm]")?.addEventListener("click", () => host.getInspector()?.openBordersManagerModal());
    curtainEl.querySelector("[data-act-fog]")?.addEventListener("click", () => host.getInspector()?.openFogModal());
    curtainEl.querySelector("[data-act-undo]")?.addEventListener("click", () => host.runMapUndo());
    curtainEl.querySelector("[data-act-redo]")?.addEventListener("click", () => host.runMapRedo());
    curtainEl.querySelector("[data-act-chronicle-feed]")?.addEventListener("click", () => host.getInspector()?.openChronicleFeedModal());
    curtainEl.querySelector("[data-act-snapshot]")?.addEventListener("click", () => host.captureSnapshot?.());
    curtainEl.querySelector("[data-act-advance-patrols]")?.addEventListener("click", async () => {
      if (!isGM()) return;
      const res = await advancePatrolTokens(1, host.getMapId());
      showMapToast(res.moved ? `Сдвинуто патрулей / караванов: ${res.moved}` : "Нет активных патрулей на карте", "fa-arrows-spin");
    });
    curtainEl.querySelector("[data-act-expimp]")?.addEventListener("click", () => host.getInspector()?.openExportImportModal());
    curtainEl.querySelector("[data-vm-compass]")?.addEventListener("click", () => host.getMap()?.easeTo({ bearing: 0, pitch: 0, duration: 450 }));

    // Глобальный поиск по городам, королевствам, фишкам, угрозам, летописи и владениям мира (PLAN 4.363)
    const searchInp = curtainEl.querySelector("[data-vm-search]");
    const searchRes = curtainEl.querySelector("[data-vm-search-res]");
    const renderSearch = q => {
      const query = q.trim().toLowerCase();
      if (!query) { searchRes.classList.remove("show"); return; }
      const mapId = host.getMapId();
      const gm = isGM();
      const preFog = gm ? null : peekMapSlice("fog", mapId);
      const preTokens = (!gm && preFog?.enabled && preFog.autoParty !== false) ? peekMapSlice("tokens", mapId) : null;
      const hits = [];
      for (const p of getAllVisiblePlaces(mapId)) {
        if (!gm && !p.personal && isPointFoggedForUser(Number(p.lng), Number(p.lat), mapId, preFog, preTokens)) continue;
        if (String(p.ru || "").toLowerCase().includes(query)) {
          hits.push({
            kind: "place",
            label: p.ru,
            sub: p.personal
              ? (p.foreignPersonal && p.ownerName ? `Личная метка · ${p.ownerName}` : "Личная метка")
              : (p.partyPin ? "Метка партии" : "Поселение"),
            lng: p.lng,
            lat: p.lat,
            item: gm ? p : sanitizeForUser(p)
          });
        }
      }
      if (mapId === DEFAULT_MAP_ID) {
        for (const f of getCanonicalRealms()) {
          const r = getEffectiveRealm(f.properties.id, null, mapId);
          if (!r) continue;
          const rLng = Number(r.label_lng ?? f.properties.label_lng);
          const rLat = Number(r.label_lat ?? f.properties.label_lat);
          if (!gm && Number.isFinite(rLng) && Number.isFinite(rLat) && isPointFoggedForUser(rLng, rLat, mapId, preFog, preTokens)) continue;
          if (String(r.ru || "").toLowerCase().includes(query)) {
            hits.push({ kind: "realm", label: r.ru, sub: "Королевство", lng: rLng, lat: rLat, item: gm ? r : sanitizeForUser(r) });
          }
        }
      }
      for (const rawCr of (peekMapSlice("customRealms", mapId) || [])) {
        if (!isVisibleToUser(rawCr)) continue;
        const ring = Array.isArray(rawCr.coords?.[0]) ? rawCr.coords[0] : [];
        let cLng = Number(rawCr.label_lng);
        let cLat = Number(rawCr.label_lat);
        if ((!Number.isFinite(cLng) || !Number.isFinite(cLat)) && ring.length) {
          let sx = 0, sy = 0, cnt = 0;
          for (const pt of ring) {
            if (Array.isArray(pt) && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1]))) {
              sx += Number(pt[0]); sy += Number(pt[1]); cnt++;
            }
          }
          if (cnt) { cLng = sx / cnt; cLat = sy / cnt; }
        }
        if (!gm && Number.isFinite(cLng) && Number.isFinite(cLat) && isPointFoggedForUser(cLng, cLat, mapId, preFog, preTokens)) continue;
        const r = gm ? { ...rawCr, custom: true } : sanitizeForUser({ ...rawCr, custom: true });
        if (String(r.ru || "").toLowerCase().includes(query)) {
          hits.push({ kind: "realm", label: r.ru, sub: "Область", lng: cLng, lat: cLat, item: r });
        }
      }
      for (const tok of (peekMapSlice("tokens", mapId) || [])) {
        if (!isVisibleToUser(tok)) continue;
        if (!gm && isPointFoggedForUser(Number(tok.lng), Number(tok.lat), mapId, preFog, preTokens)) continue;
        if (String(tok.name || "").toLowerCase().includes(query)) {
          hits.push({
            kind: "token",
            label: tok.name,
            sub: tok.isGroup ? "Группа / отряд" : "Фишка",
            lng: tok.lng,
            lat: tok.lat,
            item: gm ? tok : sanitizeForUser(tok)
          });
        }
      }
      for (const hz of getVisibleHazards(mapId)) {
        if (!gm && isPointFoggedForUser(Number(hz.lng), Number(hz.lat), mapId, preFog, preTokens)) continue;
        if (String(hz.name || "").toLowerCase().includes(query) || String(hz.desc || "").toLowerCase().includes(query)) {
          hits.push({
            kind: "hazard",
            label: hz.name,
            sub: "Угроза / заказ",
            lng: hz.lng,
            lat: hz.lat,
            item: gm ? hz : sanitizeForUser(hz)
          });
        }
      }
      for (const wz of getVisibleWarZones(mapId)) {
        if (String(wz.name || "").toLowerCase().includes(query) || String(wz.desc || "").toLowerCase().includes(query)) {
          const kLbl = WAR_ZONE_KINDS[wz.kind]?.label ?? "Зона фронта";
          hits.push({
            kind: "warZone",
            label: wz.name,
            sub: `${kLbl} · накал ${wz.intensity || 2}/3`,
            lng: wz.lng,
            lat: wz.lat,
            item: gm ? wz : sanitizeForUser(wz)
          });
        }
      }
      for (const ch of getVisibleChronicle(mapId)) {
        if (!gm && Number.isFinite(Number(ch.lng)) && Number.isFinite(Number(ch.lat)) && isPointFoggedForUser(Number(ch.lng), Number(ch.lat), mapId, preFog, preTokens)) continue;
        if (String(ch.title || "").toLowerCase().includes(query) || String(ch.text || "").toLowerCase().includes(query)) {
          hits.push({
            kind: "chronicle",
            label: ch.title,
            sub: `Летопись · ${ch.dateLabel || ""}`,
            lng: ch.lng,
            lat: ch.lat,
            item: gm ? ch : sanitizeForUser(ch)
          });
        }
      }
      for (const a of game.actors ?? []) {
        if (!["settlement", "estate"].includes(a.type)) continue;
        if (!gm && a.testUserPermission?.(game.user, "OBSERVER") === false) continue;
        if (String(a.name || "").toLowerCase().includes(query)) {
          hits.push({ kind: "actor", label: a.name, sub: a.type === "settlement" ? "Поселение (лист)" : "Владение (лист)", item: a });
        }
      }
      if (!hits.length) {
        searchRes.innerHTML = `<div style="padding:8px 10px;color:var(--vm-dim);font-size:12px">Ничего не найдено</div>`;
      } else {
        searchRes.innerHTML = hits.slice(0, 18).map((h, i) => `
          <button type="button" class="vm-search-item" data-sh-idx="${i}">
            <span>${escHtml(h.label)}</span><small>${escHtml(h.sub)}</small>
          </button>
        `).join("");
        searchRes.querySelectorAll("[data-sh-idx]").forEach(b => {
          b.onclick = () => {
            const h = hits[Number(b.dataset.shIdx)];
            searchRes.classList.remove("show");
            searchInp.value = "";
            if (Number.isFinite(Number(h.lng)) && Number.isFinite(Number(h.lat))) {
              host.getMap()?.flyTo({ center: [Number(h.lng), Number(h.lat)], zoom: h.kind === "realm" ? 5.8 : 7.2, duration: 750 });
            }
            if (h.kind === "place") host.getInspector()?.showPlace(h.item);
            else if (h.kind === "realm") host.getInspector()?.showRealm(h.item);
            else if (h.kind === "token") host.getInspector()?.showToken(h.item);
            else if (h.kind === "hazard") host.getInspector()?.showHazard(h.item);
            else if (h.kind === "warZone") host.getInspector()?.showWarZone?.(h.item);
            else if (h.kind === "chronicle") host.getInspector()?.showChronicle(h.item);
            else if (h.kind === "actor") h.item?.sheet?.render({ force: true });
          };
        });
      }
      searchRes.classList.add("show");
    };
    let searchTimer = 0;
    searchInp.addEventListener("input", e => {
      const val = e.target.value;
      clearTimeout(searchTimer);
      if (!val.trim()) { searchRes.classList.remove("show"); return; }
      searchTimer = setTimeout(() => renderSearch(val), 90);
    });
    searchInp.addEventListener("focus", e => { if (e.target.value.trim()) renderSearch(e.target.value); });
    document.addEventListener("click", e => {
      if (!curtainEl.querySelector(".vm-search-wrap")?.contains(e.target)) searchRes.classList.remove("show");
    });

    host.setLastAppliedPrefs({ ...getViewPrefs() });
    syncToolbarState();
  }

  function applySidebarCollapsed(collapsed) {
    if (!curtainEl) return;
    const flag = !!collapsed;
    curtainEl.classList.toggle("vm-sidebar-collapsed", flag);
    curtainEl.querySelector("[data-vm-sidebar-collapse]")?.setAttribute("aria-expanded", flag ? "false" : "true");
    curtainEl.querySelector("[data-vm-sidebar-expand]")?.setAttribute("aria-expanded", flag ? "false" : "true");
  }

  function setSidebarCollapsed(collapsed) {
    const flag = !!collapsed;
    applySidebarCollapsed(flag);
    const prev = host.getLastAppliedPrefs();
    if (prev) host.setLastAppliedPrefs({ ...prev, sidebarCollapsed: flag });
    setViewPrefs({ sidebarCollapsed: flag }).catch(() => {});
  }

  function syncHistoryButtons() {
    if (!curtainEl) return;
    const st = getHistoryState(host.getMapId());
    const uBtn = curtainEl.querySelector("[data-act-undo]");
    const rBtn = curtainEl.querySelector("[data-act-redo]");
    if (uBtn) {
      uBtn.disabled = !st.canUndo;
      uBtn.title = st.canUndo
        ? `Отменить: ${st.undoLabel} (Ctrl+Z · шагов: ${st.undoCount})`
        : "Нет изменений для отката (Ctrl+Z)";
    }
    if (rBtn) {
      rBtn.disabled = !st.canRedo;
      rBtn.title = st.canRedo
        ? `Вернуть: ${st.redoLabel} (Ctrl+Y · шагов: ${st.redoCount})`
        : "Нет отменённых изменений (Ctrl+Y)";
    }
  }

  function syncPlannedRoutePill() {
    if (!planPillEl) return;
    const activeMapId = host.getMapId();
    const showPlan = getViewPrefs().showPlannedRoute !== false;
    const plan = showPlan ? getPlannedRoute(activeMapId) : null;
    const proposals = showPlan ? getProposedRoutes(activeMapId) : [];
    const gm = isGM();

    if (!plan && !proposals.length) {
      planPillEl.classList.remove("show", "is-proposal");
      planPillEl.innerHTML = "";
      return;
    }

    if (!plan && proposals.length > 0) {
      const prop = proposals[proposals.length - 1];
      const title = (prop.from && prop.to) ? `${prop.from} → ${prop.to}` : (prop.to || prop.from || "Предложенный путь");
      const canRemove = gm || (prop.authorId && prop.authorId === game.user?.id);
      planPillEl.classList.add("is-proposal");
      planPillEl.style.setProperty("--plan-col", "#e6a654");
      planPillEl.innerHTML = `
        <span class="vm-plan-dot"></span>
        <span class="vm-plan-txt">
          <b>Предложение (${escHtml(prop.authorName || "Игрок")}): ${escHtml(title)}</b>
          <small>${prop.km} км${prop.daysLabel ? ` · ~${escHtml(prop.daysLabel)}` : ""}${proposals.length > 1 ? ` · всего предложений: ${proposals.length}` : ""}</small>
        </span>
        <div class="vm-plan-acts">
          <button type="button" class="vm-btn vm-btn-xs" data-pp-frame-prop="${escHtml(prop.id)}" title="Показать предложенный маршрут целиком"><i class="fa-solid fa-expand"></i></button>
          ${gm ? `
            <button type="button" class="vm-btn vm-btn-xs gold" data-pp-approve-prop="${escHtml(prop.id)}" title="Утвердить как общий «План пути»"><i class="fa-solid fa-check"></i> Утвердить</button>
            <button type="button" class="vm-btn vm-btn-xs danger" data-pp-reject-prop="${escHtml(prop.id)}" title="Отклонить предложение"><i class="fa-solid fa-xmark"></i></button>
            ${proposals.length > 1 ? `<button type="button" class="vm-btn vm-btn-xs" data-pp-open-props title="Открыть все предложения в линейке">+${proposals.length - 1}</button>` : ""}
          ` : (canRemove ? `<button type="button" class="vm-btn vm-btn-xs danger" data-pp-reject-prop="${escHtml(prop.id)}" title="Отозвать своё предложение"><i class="fa-solid fa-xmark"></i></button>` : "")}
        </div>
      `;
      planPillEl.classList.add("show");
      planPillEl.querySelector("[data-pp-frame-prop]")?.addEventListener("click", () => frameProposedRoute(host.getMap(), prop.id, activeMapId));
      planPillEl.querySelector("[data-pp-approve-prop]")?.addEventListener("click", async () => {
        const saved = await approveProposalWithWaypoints(prop.id, activeMapId);
        if (saved) {
          showMapToast(`Маршрут «${saved.title}» утверждён как план пути`, "fa-check");
          framePlannedRoute(host.getMap(), activeMapId);
        }
      });
      planPillEl.querySelector("[data-pp-reject-prop]")?.addEventListener("click", async () => {
        const ok = await removeProposedRoute(prop.id, activeMapId);
        if (ok) showMapToast(gm ? "Предложение маршрута отклонено" : "Предложение маршрута отозвано", "fa-xmark");
      });
      planPillEl.querySelector("[data-pp-open-props]")?.addEventListener("click", () => host.getRuler()?.setActive?.(true));
      return;
    }

    planPillEl.classList.remove("is-proposal");
    const col = plan.color || "#5ed6b8";
    planPillEl.style.setProperty("--plan-col", col);
    planPillEl.innerHTML = `
      <span class="vm-plan-dot"></span>
      <span class="vm-plan-txt">
        <b>${escHtml(plan.title || "План пути")}</b>
        <small>${plan.distanceKm} км${plan.daysLabel ? ` · ~${escHtml(plan.daysLabel)}` : ""}${plan.paceLabel ? ` · ${escHtml(plan.paceLabel)}` : ""}</small>
      </span>
      <div class="vm-plan-acts">
        <button type="button" class="vm-btn vm-btn-xs" data-pp-frame title="Показать весь планируемый маршрут целиком"><i class="fa-solid fa-expand"></i></button>
        ${gm && proposals.length ? `<button type="button" class="vm-btn vm-btn-xs vm-prop-badge-btn" data-pp-open-props title="Новые предложенные маршруты игроков (${proposals.length})"><i class="fa-solid fa-paper-plane"></i> +${proposals.length}</button>` : ""}
        ${gm ? `
          <button type="button" class="vm-btn vm-btn-xs gold" data-pp-edit title="Открыть маршрут в линейке (изменить или начать поход)"><i class="fa-solid fa-compass-drafting"></i></button>
          <button type="button" class="vm-btn vm-btn-xs" data-pp-sync title="Показать этот участок карты всем игрокам"><i class="fa-solid fa-eye"></i></button>
          <button type="button" class="vm-btn vm-btn-xs danger" data-pp-clear title="Убрать общий план пути для всех"><i class="fa-solid fa-xmark"></i></button>
        ` : ""}
      </div>
    `;
    planPillEl.classList.add("show");
    planPillEl.querySelector("[data-pp-frame]")?.addEventListener("click", () => framePlannedRoute(host.getMap(), activeMapId));
    planPillEl.querySelector("[data-pp-open-props]")?.addEventListener("click", () => host.getRuler()?.setActive?.(true));
    planPillEl.querySelector("[data-pp-edit]")?.addEventListener("click", () => host.getRuler()?.loadPlannedRoute?.());
    planPillEl.querySelector("[data-pp-sync]")?.addEventListener("click", () => {
      framePlannedRoute(host.getMap(), activeMapId);
      setTimeout(() => {
        const m = host.getMap();
        if (!m) return;
        const c = m.getCenter();
        emitSyncView({ lng: c.lng, lat: c.lat, zoom: m.getZoom(), bearing: m.getBearing(), pitch: m.getPitch(), mapId: activeMapId });
        showMapToast("Вид маршрута отправлен всем игрокам", "fa-eye");
      }, 820);
    });
    planPillEl.querySelector("[data-pp-clear]")?.addEventListener("click", async () => {
      await clearPlannedRoute(activeMapId);
      showMapToast("План пути убран", "fa-eye-slash");
    });
  }

  function showMapToast(text, icon = "fa-compass") {
    if (!toastEl) {
      ui.notifications?.info?.(text);
      return;
    }
    clearTimeout(toastTimer);
    toastEl.innerHTML = `<i class="fa-solid ${escHtml(icon)}"></i><span>${escHtml(text)}</span>`;
    toastEl.classList.add("show");
    toastTimer = setTimeout(() => toastEl?.classList.remove("show"), 2300);
  }

  function syncToolbarState() {
    if (!curtainEl) return;
    const prefs = getViewPrefs();
    const m = host.getMap();
    applySidebarCollapsed(prefs.sidebarCollapsed);
    for (const btn of curtainEl.querySelectorAll("[data-borders]")) {
      btn.classList.toggle("active", btn.dataset.borders === prefs.bordersMode);
    }
    for (const btn of curtainEl.querySelectorAll("[data-toggle]")) {
      btn.classList.toggle("active", prefs[btn.dataset.toggle] !== false);
    }
    const atmoSel = curtainEl.querySelector("[data-vm-atmo]");
    if (atmoSel) atmoSel.value = prefs.atmosphere || "auto";
    const skBtn = curtainEl.querySelector("[data-vm-sketch-btn]");
    if (skBtn) skBtn.style.display = canUserSketch() ? "" : "none";
    applyAtmosphere(stageEl, calPillEl, m);
    host.refresh3DAtmo(m);
    syncHistoryButtons();
  }

  function hideHoverTip() {
    if (hoverTipEl) hoverTipEl.classList.remove("show");
  }

  function hideContextMenu() {
    if (ctxMenuEl) ctxMenuEl.classList.remove("show");
  }

  function getDom() {
    return {
      handleEl, curtainEl, stageEl, mapHostEl, calPillEl, modeBannerEl,
      statusHudEl, scenePopEl, loadingPillEl, toastEl, hoverTipEl, ctxMenuEl, planPillEl
    };
  }

  return {
    getDom,
    createHandle,
    syncHandleVisibility,
    createCurtainDOM,
    updateModeBanner,
    getCurrentScene,
    syncSceneButtons,
    renderScenePopover,
    applySidebarCollapsed,
    setSidebarCollapsed,
    syncHistoryButtons,
    syncPlannedRoutePill,
    showMapToast,
    syncToolbarState,
    hideHoverTip,
    hideContextMenu
  };
}
