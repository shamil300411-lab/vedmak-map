/**
 * inspector.mjs — Правая карточка инспектора («Гравюра») и встроенные модальные редакторы
 * для поселений (с галереей 16 3/4-миниатюр и 10 медальонов), провинций, пользовательских
 * областей, трактов, очагов угроз, летописи, фишек актёров и экспорта/импорта JSON.
 * Все 6 подмодулей `inspector-*.mjs` подгружаются лениво по первому клику / открытию окна.
 */

import { escHtml } from "./store-defaults.mjs";

export function createInspector(inspectorEl, modalBackdropEl, ctx) {
  // Общий объект частей инспектора: параметры, выбранный объект (current), окна и функции всех частей —
  // части (inspector-*.mjs) зовут друг друга через него: ins.showPlace(…), ins.openModal(…).
  const ins = { inspectorEl, modalBackdropEl, ctx, current: null };

  function closeInspector() {
    ins.current = null;
    inspectorEl.classList.remove("show");
    inspectorEl.innerHTML = "";
  }

  function closeModal() {
    modalBackdropEl.classList.remove("show");
    modalBackdropEl.innerHTML = "";
  }

  modalBackdropEl.addEventListener("click", e => {
    if (e.target === modalBackdropEl) closeModal();
  }, ctx?.signal ? { signal: ctx.signal } : undefined);

  function openModal(title, bodyHtml, onBind) {
    modalBackdropEl.innerHTML = `
      <div class="vm-modal" role="dialog" aria-label="${escHtml(title)}">
        <div class="vm-modal-head">
          <h3>${escHtml(title)}</h3>
          <button type="button" class="vm-btn icon-only" data-m-close><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="vm-modal-body">${bodyHtml}</div>
        <div class="vm-modal-foot">
          <button type="button" class="vm-btn" data-m-cancel>Отмена</button>
          <button type="button" class="vm-btn gold active" data-m-save><i class="fa-solid fa-check"></i> Сохранить</button>
        </div>
      </div>
    `;
    modalBackdropEl.classList.add("show");
    modalBackdropEl.querySelector("[data-m-close]").onclick = closeModal;
    modalBackdropEl.querySelector("[data-m-cancel]").onclick = closeModal;
    onBind?.(modalBackdropEl, closeModal);
  }

  Object.assign(ins, { closeInspector, closeModal, openModal });

  const loaders = {
    places:   { p: null, load: () => import("./inspector-places.mjs").then(m => m.installPlaces(ins)) },
    borders:  { p: null, load: () => import("./inspector-borders.mjs").then(m => m.installBorders(ins)) },
    events:   { p: null, load: () => import("./inspector-events.mjs").then(m => m.installEvents(ins)) },
    routes:   { p: null, load: () => import("./inspector-routes.mjs").then(m => m.installRoutes(ins)) },
    tokens:   { p: null, load: () => import("./inspector-tokens.mjs").then(m => m.installTokens(ins)) },
    campaign: { p: null, load: () => import("./inspector-campaign.mjs").then(m => m.installCampaign(ins)) }
  };

  function ensurePart(key) {
    const entry = loaders[key];
    if (!entry.p) {
      entry.p = entry.load().catch(err => {
        entry.p = null;
        console.error(`vedmak-map | inspector-${key} load failed:`, err);
        throw err;
      });
    }
    return entry.p;
  }

  function lazyMethod(partKey, name) {
    const wrapper = (...args) => {
      const cur = ins[name];
      if (cur && cur !== wrapper) return cur(...args);
      return ensurePart(partKey).then(() => {
        const fn = ins[name];
        if (fn && fn !== wrapper) return fn(...args);
      });
    };
    ins[name] = wrapper;
    return wrapper;
  }

  return {
    close: closeInspector,
    showPlace: lazyMethod("places", "showPlace"),
    openPlaceModal: lazyMethod("places", "openPlaceModal"),
    showRealm: lazyMethod("borders", "showRealm"),
    showBorderEdge: lazyMethod("borders", "showBorderEdge"),
    openCustomRealmModal: lazyMethod("borders", "openCustomRealmModal"),
    openCustomEdgeModal: lazyMethod("borders", "openCustomEdgeModal"),
    openBordersManagerModal: lazyMethod("borders", "openBordersManagerModal"),
    showHazard: lazyMethod("events", "showHazard"),
    showChronicle: lazyMethod("events", "showChronicle"),
    openHazardModal: lazyMethod("events", "openHazardModal"),
    openChronicleModal: lazyMethod("events", "openChronicleModal"),
    openChronicleFeedModal: lazyMethod("events", "openChronicleFeedModal"),
    showRoad: lazyMethod("routes", "showRoad"),
    showRiver: lazyMethod("routes", "showRiver"),
    openCustomRoadModal: lazyMethod("routes", "openCustomRoadModal"),
    openCustomRiverModal: lazyMethod("routes", "openCustomRiverModal"),
    openEncounterModal: lazyMethod("routes", "openEncounterModal"),
    showToken: lazyMethod("tokens", "showToken"),
    openCreateGroupModal: lazyMethod("tokens", "openCreateGroupModal"),
    openTokenPickerModal: lazyMethod("tokens", "openTokenPickerModal"),
    openFogModal: lazyMethod("campaign", "openFogModal"),
    openExportImportModal: lazyMethod("campaign", "openExportImportModal"),
    getCurrent: () => ins.current
  };
}
