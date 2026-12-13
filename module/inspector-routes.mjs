/**
 * inspector-routes.mjs — часть инспектора карты (inspector.mjs). Тракты и реки: карточки, окна правки и дорожные встречи.
 */

import {
  isGM, escHtml, haversineKm, pathLengthKm, patchRoadOverride, resetRoadOverride, upsertCustomRoad, deleteCustomRoad,
  patchRiverOverride, resetRiverOverride, upsertCustomRiver, deleteCustomRiver, upsertHazard
} from "./store.mjs";
import { ROAD_KINDS, getRoadGroupById, snapRoadCoordsToGateways } from "./roads.mjs";
import { RIVER_KINDS, RIVER_COLOR_PRESETS, getVisibleRivers } from "./rivers.mjs";
import {
  rollRoadEncounter, postEncounterToChat, resolveEncounterContinentBiome,
  hasVedmakEncounterBuilder, openVedmakEncounterBuilder,
  hasVedmakGeneratorsPack, rollVedmakGeneratorForEncounter, resolveInlineRollText
} from "./encounters.mjs";
import { nearestPointOnLine } from "./inspector-ui.mjs";

/** Добавить в общий объект инспектора ins функции этой части (их зовут ядро и другие части). */
export function installRoutes(ins) {
  const { inspectorEl, ctx, closeInspector, openModal } = ins;

  function showRoad(road, clickCoord = null) {
    if (!road) return closeInspector();
    const mapId = ctx.mapId();
    const roadGroupId = road.baseId || road.id;
    const full = getRoadGroupById(roadGroupId, mapId) || road;
    ins.current = { type: "road", id: roadGroupId };
    const totalKm = full.lengthKm || Math.round(pathLengthKm(full.coords || []));
    const kindDef = ROAD_KINDS[full.kind] ?? ROAD_KINDS.road;
    const isSea = full.kind === "sea";
    const noun = isSea ? "морской путь" : "тракт";
    const terrainLabel = !isSea && road.terrain === "mountain"
      ? "Горный перевал / каменная тропа"
      : (!isSea && road.terrain === "foothill" ? "Предгорный подъём" : "");

    const coords = full.coords || [];
    const originOnLine = nearestPointOnLine(clickCoord, coords);
    const closerToStart = clickCoord && coords.length >= 2
      ? haversineKm(clickCoord, coords[0]) < haversineKm(clickCoord, coords[coords.length - 1])
      : false;

    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb"><i class="fa-solid ${isSea ? "fa-anchor" : (road.terrain === "mountain" ? "fa-mountain" : "fa-road")}" style="font-size:22px;color:var(--vm-gold)"></i></div>
        <div class="vm-ins-title">
          <h3>${escHtml(full.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${escHtml(kindDef.label)}</span>
            ${terrainLabel ? `<span class="vm-badge">${escHtml(terrainLabel)}</span>` : ""}
            <span class="vm-badge">${totalKm} км</span>
            ${full.custom ? `<span class="vm-badge">Свой</span>` : (full.overridden ? `<span class="vm-badge">Изменён</span>` : `<span class="vm-badge">Канон</span>`)}
            ${full.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        <div class="vm-section">
          <div class="vm-section-title">${isSea ? "Морской маршрут" : "Дорога и перевалы"}</div>
          <p class="vm-desc">${isSea
            ? "Морской маршрут можно редактировать по узлам, продлевать, разветвлять в новые порты и скрывать."
            : "Путь автоматически переходит в горный перевал в горах, прорубает просеки в лесу и ставит мосты на реках."}</p>
          ${isGM() ? `
            <div class="vm-link-row">
              <button type="button" class="vm-btn gold" data-rd-geom><i class="fa-solid fa-bezier-curve"></i> Править путь (узлы)</button>
              <button type="button" class="vm-btn gold" data-rd-branch><i class="fa-solid fa-code-branch"></i> Сделать ответвление</button>
              <button type="button" class="vm-btn" data-rd-extend><i class="fa-solid fa-arrow-right-long"></i> Продлить путь</button>
              <button type="button" class="vm-btn" data-rd-edit><i class="fa-solid fa-pen"></i> Название и тип</button>
              ${!full.custom && full.overridden ? `<button type="button" class="vm-btn" data-rd-reset><i class="fa-solid fa-rotate-left"></i> К канону</button>` : ""}
              <button type="button" class="vm-btn danger" data-rd-del><i class="fa-solid fa-trash"></i> ${full.custom ? `Удалить ${noun}` : `Удалить / скрыть`}</button>
            </div>
          ` : `<p class="vm-desc">Протяжённость пути: ${totalKm} км.</p>`}
        </div>
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;

    inspectorEl.querySelector("[data-rd-geom]")?.addEventListener("click", () => {
      const baseCoords = full.rawCoords || full.coords;
      ctx.editGeometry?.({
        label: full.ru,
        type: "LineString",
        coords: baseCoords,
        smooth: true,
        onSave: async res => {
          const newCoords = Array.isArray(res) ? res : (res?.coords || res?.rawCoords || []);
          if (newCoords.length < 2) return;
          if (full.custom) {
            await upsertCustomRoad({ ...full, id: roadGroupId, coords: newCoords }, mapId);
          } else {
            await patchRoadOverride(roadGroupId, { coords: newCoords }, mapId);
          }
          const fresh = getRoadGroupById(roadGroupId, mapId);
          if (fresh) showRoad(fresh);
          ui.notifications?.info?.(`Маршрут «${full.ru}» обновлён.`);
        }
      });
    });

    inspectorEl.querySelector("[data-rd-branch]")?.addEventListener("click", () => {
      closeInspector();
      ctx.branchRoad?.(originOnLine, full);
    });

    inspectorEl.querySelector("[data-rd-extend]")?.addEventListener("click", () => {
      closeInspector();
      ctx.extendRoad?.(full, closerToStart);
    });

    inspectorEl.querySelector("[data-rd-edit]")?.addEventListener("click", () => {
      openCustomRoadModal({ road: full, coords: full.rawCoords || full.coords });
    });

    inspectorEl.querySelector("[data-rd-reset]")?.addEventListener("click", async () => {
      await resetRoadOverride(roadGroupId, mapId);
      const fresh = getRoadGroupById(roadGroupId, mapId);
      if (fresh) showRoad(fresh);
      else closeInspector();
      ui.notifications?.info?.(`Маршрут «${full.ru}» возвращён к канону.`);
    });

    inspectorEl.querySelector("[data-rd-del]")?.addEventListener("click", async () => {
      if (full.custom) await deleteCustomRoad(roadGroupId, mapId);
      else await patchRoadOverride(roadGroupId, { deleted: true }, mapId);
      closeInspector();
      ui.notifications?.info?.(`${isSea ? "Морской путь" : "Тракт"} «${full.ru}» удалён с карты (Ctrl+Z — вернуть).`);
    });
  }

  function showRiver(river, clickCoord = null) {
    if (!river) return closeInspector();
    const mapId = ctx.mapId();
    const full = getVisibleRivers(mapId).find(x => x.id === river.id) || river;
    ins.current = { type: "river", id: full.id };
    const cfg = RIVER_KINDS[full.kind] ?? RIVER_KINDS.river;
    const coords = full.coords || [];
    const originOnLine = nearestPointOnLine(clickCoord, coords);
    const closerToStart = clickCoord && coords.length >= 2
      ? haversineKm(clickCoord, coords[0]) < haversineKm(clickCoord, coords[coords.length - 1])
      : false;

    const flowBadge = (() => {
      if (coords.length < 2) return "";
      const a = coords[0], b = coords[coords.length - 1];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (Math.hypot(dx, dy) < 1e-4) return "";
      const deg = (Math.atan2(dy, dx) * 180) / Math.PI; // 0=E, 90=N, -90=S, ±180=W
      const dirs = [
        { a: 0,    lbl: "на восток →" },
        { a: 45,   lbl: "на северо-восток ↗" },
        { a: 90,   lbl: "на север ↑" },
        { a: 135,  lbl: "на северо-запад ↖" },
        { a: 180,  lbl: "на запад ←" },
        { a: -180, lbl: "на запад ←" },
        { a: -135, lbl: "на юго-запад ↙" },
        { a: -90,  lbl: "на юг ↓" },
        { a: -45,  lbl: "на юго-восток ↘" }
      ];
      let best = dirs[0], bestDiff = 999;
      for (const d of dirs) {
        const diff = Math.abs(deg - d.a);
        if (diff < bestDiff) { bestDiff = diff; best = d; }
      }
      return `Течение ${best.lbl}`;
    })();

    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${escHtml(full.color || "#183649")};background:radial-gradient(circle at 35% 30%, ${escHtml(full.sheenColor || "#4f8fb3")}, ${escHtml(full.color || "#183649")} 70%)">
          <i class="fa-solid fa-water" style="font-size:22px;color:#dff3ff;text-shadow:0 2px 6px rgba(0,0,0,0.8)"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${escHtml(full.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${escHtml(cfg.label)}</span>
            <span class="vm-badge">${full.lengthKm} км</span>
            ${flowBadge ? `<span class="vm-badge">${escHtml(flowBadge)}</span>` : ""}
            <span class="vm-badge">Ширина ×${Number(full.width || 1).toFixed(1)}</span>
            ${full.custom ? `<span class="vm-badge">Своя</span>` : (full.overridden ? `<span class="vm-badge">Изменена</span>` : `<span class="vm-badge">Канон</span>`)}
            ${full.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        <div class="vm-section">
          <div class="vm-section-title">${full.custom ? "Река кампании" : "Река Континента"}</div>
          <p class="vm-desc">Живая бегущая рябь и естественное расширение русла показывают направление течения от истока к устью. Русло автоматически прокладывает просеки и ставит мосты на переправах.</p>
          ${isGM() ? `
            <div class="vm-link-row">
              <button type="button" class="vm-btn gold" data-rv-geom><i class="fa-solid fa-bezier-curve"></i> Править русло (узлы)</button>
              <button type="button" class="vm-btn gold" data-rv-branch><i class="fa-solid fa-code-branch"></i> Сделать приток</button>
              <button type="button" class="vm-btn" data-rv-extend><i class="fa-solid fa-arrow-right-long"></i> Продлить русло</button>
              <button type="button" class="vm-btn" data-rv-reverse><i class="fa-solid fa-arrows-left-right"></i> Развернуть течение</button>
              <button type="button" class="vm-btn" data-rv-edit><i class="fa-solid fa-palette"></i> Название и стиль</button>
              ${!full.custom && full.overridden ? `<button type="button" class="vm-btn" data-rv-reset><i class="fa-solid fa-rotate-left"></i> К канону</button>` : ""}
              <button type="button" class="vm-btn danger" data-rv-del><i class="fa-solid fa-trash"></i> ${full.custom ? "Удалить реку" : "Удалить / скрыть"}</button>
            </div>
          ` : ""}
        </div>
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;

    inspectorEl.querySelector("[data-rv-reverse]")?.addEventListener("click", async () => {
      const rev = [...(full.rawCoords || full.coords)].reverse();
      if (full.custom) {
        await upsertCustomRiver({ ...full, coords: rev }, mapId);
      } else {
        await patchRiverOverride(full.id, { coords: rev }, mapId);
      }
      await ctx.refreshAll?.();
      const fresh = getVisibleRivers(mapId).find(x => x.id === full.id);
      if (fresh) showRiver(fresh);
      ctx.showToast?.(`Течение реки «${full.ru}» развёрнуто`, "fa-water");
    });

    inspectorEl.querySelector("[data-rv-edit]")?.addEventListener("click", () => {
      openCustomRiverModal({ river: full, coords: full.rawCoords || full.coords });
    });

    inspectorEl.querySelector("[data-rv-geom]")?.addEventListener("click", () => {
      const baseCoords = full.rawCoords || full.coords;
      ctx.editGeometry?.({
        label: full.ru,
        type: "LineString",
        coords: baseCoords,
        smooth: full.kind !== "canal",
        onSave: async res => {
          const newCoords = Array.isArray(res) ? res : (res?.coords || res?.rawCoords || []);
          if (newCoords.length < 2) return;
          if (full.custom) {
            await upsertCustomRiver({ ...full, coords: newCoords }, mapId);
          } else {
            await patchRiverOverride(full.id, { coords: newCoords }, mapId);
          }
          const fresh = getVisibleRivers(mapId).find(x => x.id === full.id);
          if (fresh) showRiver(fresh);
          ui.notifications?.info?.(`Русло реки «${full.ru}» обновлено.`);
        }
      });
    });

    inspectorEl.querySelector("[data-rv-branch]")?.addEventListener("click", () => {
      closeInspector();
      ctx.branchRiver?.(originOnLine, full);
    });

    inspectorEl.querySelector("[data-rv-extend]")?.addEventListener("click", () => {
      closeInspector();
      ctx.extendRiver?.(full, closerToStart);
    });

    inspectorEl.querySelector("[data-rv-reset]")?.addEventListener("click", async () => {
      await resetRiverOverride(full.id, mapId);
      const fresh = getVisibleRivers(mapId).find(x => x.id === full.id);
      if (fresh) showRiver(fresh);
      else closeInspector();
      ui.notifications?.info?.(`Река «${full.ru}» возвращена к канону.`);
    });

    inspectorEl.querySelector("[data-rv-del]")?.addEventListener("click", async () => {
      if (full.custom) await deleteCustomRiver(full.id, mapId);
      else await patchRiverOverride(full.id, { deleted: true }, mapId);
      closeInspector();
      ui.notifications?.info?.(`Река «${full.ru}» удалена с карты (Ctrl+Z — вернуть).`);
    });
  }

  function openCustomRiverModal({ river = null, coords = [], presetKind = null, presetColor = null, suggestedName = "" } = {}) {
    const initColor = river?.color || presetColor || "#183649";
    const initWidth = Number(river?.width || 1.0);
    const initKind = river?.kind || presetKind || "river";
    const initName = river?.ru || suggestedName || "";
    const body = `
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название реки</label>
          <input type="text" name="ru" value="${escHtml(initName)}" placeholder="Например: Река Ина или Белый ручей">
        </div>
        <div class="vm-field">
          <label>Тип водотока</label>
          <select name="kind">
            ${Object.entries(RIVER_KINDS).map(([k, v]) => `<option value="${k}" ${initKind === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Ширина русла: <b data-rv-w-lbl>×${initWidth.toFixed(1)}</b></label>
          <input type="range" name="width" min="0.4" max="3.0" step="0.1" value="${initWidth}">
        </div>
        <div class="vm-field">
          <label>Цвет воды</label>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <input type="color" name="color" value="${escHtml(initColor)}" style="width:42px;height:30px;padding:1px">
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              ${RIVER_COLOR_PRESETS.map(p => `<button type="button" class="vm-swatch" data-rv-swatch="${p.hex}" title="${escHtml(p.name)}" style="background:${p.hex}"></button>`).join("")}
            </div>
          </div>
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="showLabel" ${river?.showLabel !== false ? "checked" : ""}> Показывать курсивное название вдоль русла</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${river?.gmOnly ? "checked" : ""}> Скрыть реку от игроков (только ведущему)</label>
    `;
    openModal(river ? `Река: ${river.ru}` : "Новая река на карте", body, (root, done) => {
      const wInp = root.querySelector('[name="width"]');
      const wLbl = root.querySelector("[data-rv-w-lbl]");
      const cInp = root.querySelector('[name="color"]');
      wInp.oninput = () => { wLbl.textContent = `×${Number(wInp.value).toFixed(1)}`; };
      for (const sw of root.querySelectorAll("[data-rv-swatch]")) {
        sw.onclick = () => { cInp.value = sw.dataset.rvSwatch; };
      }
      root.querySelector("[data-m-save]").onclick = async () => {
        const ru = root.querySelector('[name="ru"]').value.trim() || "Новая река";
        const kind = root.querySelector('[name="kind"]').value;
        const width = Number(wInp.value) || 1.0;
        const color = cInp.value || "#183649";
        const showLabel = !!root.querySelector('[name="showLabel"]').checked;
        const gmOnly = !!root.querySelector('[name="gmOnly"]').checked;
        const mapId = ctx.mapId();
        let savedId = river?.id;
        if (river && !river.custom) {
          await patchRiverOverride(river.id, { ru, kind, width, color, showLabel, gmOnly }, mapId);
        } else {
          const saved = await upsertCustomRiver({
            ...(river || {}),
            ru, kind, width, color, showLabel, gmOnly,
            coords: coords.length >= 2 ? coords : (river?.rawCoords || river?.coords || [])
          }, mapId);
          savedId = saved.id;
        }
        done();
        const fresh = getVisibleRivers(mapId).find(x => x.id === savedId);
        if (fresh) showRiver(fresh);
        ui.notifications?.info?.(`Река «${ru}» сохранена на карте.`);
      };
    });
  }

  function openCustomRoadModal({ road = null, coords = [], presetKind = null, suggestedName = "" } = {}) {
    const initKind = road?.kind || presetKind || "road";
    const initName = road?.ru || suggestedName || "";
    const body = `
      <div class="vm-row2">
        <div class="vm-field"><label>Название тракта / маршрута</label><input type="text" name="ru" value="${escHtml(initName)}" placeholder="Тайная тропа контрабандистов"></div>
        <div class="vm-field">
          <label>Тип пути</label>
          <select name="kind">${Object.entries(ROAD_KINDS).map(([k, v]) => `<option value="${k}" ${initKind === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}</select>
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${road?.gmOnly ? "checked" : ""}> Скрыть путь от игроков (только ведущему)</label>
    `;
    openModal(road ? `Маршрут: ${road.ru}` : "Новый тракт или морской путь", body, (root, done) => {
      root.querySelector("[data-m-save]").onclick = async () => {
        const ru = root.querySelector('[name="ru"]').value.trim() || (root.querySelector('[name="kind"]').value === "sea" ? "Новый морской путь" : "Новый тракт");
        const kind = root.querySelector('[name="kind"]').value;
        const gmOnly = !!root.querySelector('[name="gmOnly"]').checked;
        const mapId = ctx.mapId();
        let savedId = road?.baseId || road?.id;
        if (road && !road.custom) {
          await patchRoadOverride(savedId, { ru, kind, gmOnly }, mapId);
        } else {
          const baseCoords = coords.length >= 2 ? coords : (road?.rawCoords || road?.coords || []);
          const finalCoords = (road || kind === "sea") ? baseCoords : snapRoadCoordsToGateways(baseCoords, mapId, 28);
          const saved = await upsertCustomRoad({ ...(road || {}), ru, kind, gmOnly, coords: finalCoords }, mapId);
          savedId = saved.id;
        }
        done();
        const fresh = getRoadGroupById(savedId, mapId);
        if (fresh) showRoad(fresh);
        ui.notifications?.info?.(`Маршрут «${ru}» сохранён на карте.`);
      };
    });
  }

  function openEncounterModal(enc, rerollOpts = {}) {
    if (!enc) return;
    const mapId = ctx.mapId();
    const renderBody = e => `
      <div class="vm-ins-kv cols-2">
        <div class="vm-ins-kv-cell"><small>Регион / Биом</small><b>${escHtml(e.regionLabel)}</b></div>
        <div class="vm-ins-kv-cell"><small>Тип и опасность</small><b class="t-gold">${escHtml(e.kind)} · ${escHtml(e.threat)}</b></div>
      </div>
      <div class="vm-ins-parch">
        <div class="vm-ins-parch-cap">${escHtml(e.title)} · ${escHtml(e.dateLabel)} (${escHtml(e.weatherLabel)})</div>
        <p class="vm-ins-parch-txt">${escHtml(e.desc)}</p>
        ${e.twist ? `<p class="vm-ins-parch-txt" style="margin-top:7px;padding-top:6px;border-top:1px dashed rgba(90,62,32,.35);font-style:italic;color:#4a2b1c">${escHtml(e.twist)}</p>` : ""}
      </div>
      <div class="vm-link-row" style="justify-content:flex-start">
        <button type="button" class="vm-btn" data-enc-reroll><i class="fa-solid fa-dice"></i> Перебросить</button>
        ${isGM() && game.vedmak?.continent?.openBiomeAmbushScene ? `<button type="button" class="vm-btn danger" data-enc-ambush title="Открыть боевую сцену этого биома с текущей погодой/временем и перенести отряд"><i class="fa-solid fa-khanda"></i> Сцена засады</button>` : ""}
        ${isGM() && hasVedmakEncounterBuilder() ? `<button type="button" class="vm-btn gold" data-enc-builder title="Открыть Конструктор столкновений системы «Ведьмак» для этого биома"><i class="fa-solid fa-skull-crossbones"></i> Собрать столкновение</button>` : ""}
        ${isGM() && hasVedmakGeneratorsPack() ? `<button type="button" class="vm-btn" data-enc-generator title="Подобрать и бросить таблицу событий/находок из компендиума «Генераторы» (vedmak.generators) по биому"><i class="fa-solid fa-table-list"></i> Таблица генератора</button>` : ""}
        ${isGM() ? `<button type="button" class="vm-btn gold" data-enc-hazard><i class="fa-solid fa-radiation"></i> Поставить угрозой</button>` : ""}
        ${isGM() ? `<button type="button" class="vm-btn" data-enc-whisper><i class="fa-solid fa-user-secret"></i> Шёпотом ведущему</button>` : ""}
        <button type="button" class="vm-btn gold" data-enc-chat><i class="fa-solid fa-comments"></i> В общий чат</button>
      </div>
      <div class="vm-enc-gen-out" data-enc-gen-out style="display:none"></div>
    `;
    let cur = enc;
    openModal(`Дорожная встреча: ${enc.title}`, renderBody(cur), (root, done) => {
      const saveBtn = root.querySelector("[data-m-save]");
      if (saveBtn) saveBtn.style.display = "none";
      const cancelBtn = root.querySelector("[data-m-cancel]");
      if (cancelBtn) cancelBtn.textContent = "Закрыть";
      const bindBtns = () => {
        root.querySelector("[data-enc-reroll]")?.addEventListener("click", () => {
          cur = rollRoadEncounter(cur.lng, cur.lat, rerollOpts);
          root.querySelector(".vm-modal-head h3").textContent = `Дорожная встреча: ${cur.title}`;
          root.querySelector(".vm-modal-body").innerHTML = renderBody(cur);
          bindBtns();
        });
        root.querySelector("[data-enc-ambush]")?.addEventListener("click", async () => {
          const biome = resolveEncounterContinentBiome(cur);
          done();
          const scene = await game.vedmak?.continent?.openBiomeAmbushScene?.({
            biomeKey: biome,
            realmName: cur.regionLabel || "",
            encounter: cur,
            pullParty: true,
            openBuilder: true
          });
          if (scene) ctx.closeCurtain?.();
        });
        root.querySelector("[data-enc-builder]")?.addEventListener("click", () => {
          const biome = resolveEncounterContinentBiome(cur);
          openVedmakEncounterBuilder(biome, cur);
        });
        root.querySelector("[data-enc-generator]")?.addEventListener("click", async e => {
          const btn = e.currentTarget;
          if (btn.disabled) return;
          btn.disabled = true;
          try {
            const res = await rollVedmakGeneratorForEncounter(cur);
            if (!res) {
              ui.notifications?.warn?.("Компендиум таблиц «Генераторы» (vedmak.generators) недоступен.");
              return;
            }
            const outEl = root.querySelector("[data-enc-gen-out]");
            if (outEl) {
              const resolvedText = await resolveInlineRollText(res.text || "");
              outEl.style.display = "";
              outEl.innerHTML = `<b><i class="fa-solid fa-table-list"></i> ${escHtml(res.table.name)}:</b> <span>${escHtml(resolvedText || "Результат отправлен в чат")}</span>`;
            }
            ctx.showToast?.(`Таблица «${res.table.name}» брошена в чат`, "fa-table-list");
          } catch (err) {
            console.warn("vedmak-map | rollVedmakGeneratorForEncounter:", err);
          } finally {
            btn.disabled = false;
          }
        });
        root.querySelector("[data-enc-hazard]")?.addEventListener("click", async () => {
          await upsertHazard({
            name: cur.title,
            category: cur.kind === "Чудовища" ? "monster" : (cur.kind === "Война" ? "war" : (cur.kind === "Патруль" ? "garrison" : "bandits")),
            threat: cur.threat,
            skulls: cur.threat === "Опасная" ? 4 : (cur.threat === "Высокая" ? 3 : 2),
            radiusKm: 75,
            lng: cur.lng,
            lat: cur.lat,
            desc: cur.desc,
            gmNotes: cur.twist || "",
            gmOnly: false
          }, mapId);
          done();
          ctx.showToast?.(`Очаг угрозы «${cur.title}» добавлен на карту`, "fa-radiation");
        });
        root.querySelector("[data-enc-whisper]")?.addEventListener("click", async () => {
          await postEncounterToChat(cur, true);
          ctx.showToast?.("Дорожная встреча отправлена шёпотом ведущему", "fa-user-secret");
        });
        root.querySelector("[data-enc-chat]")?.addEventListener("click", async () => {
          await postEncounterToChat(cur, false);
          ctx.showToast?.("Дорожная встреча отправлена в чат", "fa-comments");
        });
      };
      bindBtns();
    });
  }

  Object.assign(ins, { showRoad, showRiver, openCustomRiverModal, openCustomRoadModal, openEncounterModal });
}
