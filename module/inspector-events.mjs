/**
 * inspector-events.mjs — часть инспектора карты (inspector.mjs). Очаги угроз (и контракт в чат) и события летописи: карточки и окна правки.
 */

import {
  MOD_ID, isGM, isVisibleToUser, escHtml, vedmakDate, formatLngLat, emitMapPing,
  getMapSlice, getViewPrefs, setViewPrefs, upsertHazard, deleteHazard,
  upsertChronicle, deleteChronicle, upsertWarZone, deleteWarZone
} from "./store.mjs";
import { HAZARD_CATEGORIES, getHazardEffectiveThreat } from "./hazards.mjs";
import { getVisibleChronicle } from "./chronicle.mjs";
import { WAR_ZONE_KINDS, WAR_ZONE_CONTROLLERS, WAR_ZONE_INTENSITIES } from "./war-zones.mjs";
import { getCanonicalRealms, findRealmAtPoint } from "./realms.mjs";

/** Добавить в общий объект инспектора ins функции этой части (их зовут ядро и другие части). */
export function installEvents(ins) {
  const { inspectorEl, ctx, closeInspector, openModal } = ins;

  async function postContractToChat(h) {
    const skulls = Math.max(1, Math.min(5, Number(h.skulls) || 3));
    if (game.vedmak?.contracts?.postContractNotice) {
      await game.vedmak.contracts.postContractNotice({
        id: "",
        hazardId: h.id,
        title: h.name,
        status: "available",
        skulls,
        client: h.client || "Местный староста",
        reward: h.reward || "По уговору",
        location: h.threat ? `Угроза: ${h.threat}` : "",
        summary: h.desc || "",
        haggled: false
      }, { mapId: ctx.mapId(), extraFlags: { [MOD_ID]: { contractId: h.id } } });
      ui.notifications?.info?.(`Объявление «${h.name}» отправлено в чат!`);
      return;
    }
    const skullIcons = "☠ ".repeat(skulls).trim();
    const cat = HAZARD_CATEGORIES[h.category] ?? HAZARD_CATEGORIES.contract;
    const haggleBtn = game.vedmak?.continent ? `
      <div style="margin-top:8px;padding-top:7px;border-top:1px solid #2e313a;display:flex;justify-content:flex-end">
        <button type="button" data-vedmak="haggleContract" style="padding:4px 10px;border-radius:4px;border:1px solid #cfb074;background:linear-gradient(180deg,#302a1f,#1e1a14);color:#f3dfb0;font-size:11.5px;cursor:pointer">
          <i class="fa-solid fa-coins"></i> Торговаться за награду
        </button>
      </div>
    ` : "";
    const content = `
      <div class="vm-chat-contract" style="background:#181a20;border:1px solid #cfb074;border-radius:5px;padding:10px 12px;color:#e8e2d5">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #3a3d46;padding-bottom:6px;margin-bottom:7px">
          <strong style="color:#e8c06c;letter-spacing:0.06em;text-transform:uppercase;font-size:13px">⚔ Ведьмачий заказ</strong>
          <span style="color:#d95338;font-size:12px" title="Опасность: ${skulls}/5">${skullIcons}</span>
        </div>
        <div style="font-size:15px;font-weight:700;color:#f4ecda;margin-bottom:4px">${escHtml(h.name)}</div>
        <div style="font-size:11.5px;color:#a8a192;margin-bottom:6px">${escHtml(cat.label)} · Угроза: <b>${escHtml(h.threat || "Опасная")}</b></div>
        ${h.desc ? `<p style="margin:6px 0;font-size:12.5px;line-height:1.42;color:#dfd8c8;font-style:italic">«${escHtml(h.desc)}»</p>` : ""}
        <div style="display:flex;justify-content:space-between;gap:8px;margin-top:8px;padding-top:6px;border-top:1px dashed #383b44;font-size:12px">
          <span>Заказчик: <b>${escHtml(h.client || "Местный староста")}</b></span>
          <span style="color:#e8c06c;font-weight:700">Награда: ${escHtml(h.reward || "По уговору")}</span>
        </div>
        ${haggleBtn}
      </div>
    `;
    await ChatMessage.create({
      content,
      speaker: { alias: "Доска объявлений" },
      flags: {
        [MOD_ID]: { contractId: h.id },
        vedmak: {
          contract: {
            hazardId: h.id,
            mapId: ctx.mapId(),
            name: h.name,
            client: h.client || "Местный староста",
            reward: h.reward || "По уговору",
            skulls,
            haggled: false
          }
        }
      }
    });
    ui.notifications?.info?.(`Объявление «${h.name}» отправлено в чат!`);
  }

  function showHazard(h) {
    if (!h) return closeInspector();
    ins.current = { type: "hazard", id: h.id };
    const cat = HAZARD_CATEGORIES[h.category] ?? HAZARD_CATEGORIES.monster;
    // MAP-3: журнал и чудовище угрозы — только если игрок вправе их видеть (OBSERVER).
    const seen = doc => (doc && (isGM() || doc.testUserPermission?.(game.user, "OBSERVER") !== false)) ? doc : null;
    const j = seen(h.journalUuid ? fromUuidSync(h.journalUuid) : null);
    const monsterEntry = seen(h.monsterUuid ? fromUuidSync(h.monsterUuid) : null);
    const skulls = Math.max(1, Math.min(5, Number(h.skulls) || 3));
    const eff = getHazardEffectiveThreat(h, ctx.mapId());
    const topWz = eff.warState?.zones?.[0] ?? null;
    const medicsOn = (() => {
      if (h.category !== "plague" || typeof game.vedmak?.diseases?.open !== "function") return false;
      try { return Boolean(game.settings?.get?.("vedmak", "medicsLedger")); } catch { return false; }
    })();
    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${cat.color}"><i class="fa-solid ${escHtml(cat.icon || "fa-skull")}" style="font-size:22px;color:${cat.color}"></i></div>
        <div class="vm-ins-title">
          <h3>${escHtml(h.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${escHtml(cat.label)}</span>
            <span class="vm-badge">Радиус ${h.radiusKm} км</span>
            <span class="vm-badge">${escHtml(h.threat)} · ${"☠".repeat(eff.effSkulls)}</span>
            ${eff.boost > 0 ? `<span class="vm-badge vm-badge-war" title="Усиление от активной зоны фронта: ${escHtml(eff.warState?.label || "")}"><i class="fa-solid fa-khanda"></i> +${eff.boost} фронт</span>` : ""}
            ${h.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${eff.boost > 0 ? `
          <div class="vm-warn-pill vm-wz-inline-warn">
            <i class="fa-solid fa-khanda"></i>
            <span>Зона боевых действий усиливает угрозу на +${eff.boost} ☠ (${escHtml(eff.warState?.label || "Фронт")}).</span>
            ${topWz ? `<button type="button" class="vm-btn vm-btn-xs" data-hz-open-wz title="Открыть зону фронта">Зона</button>` : ""}
          </div>
        ` : ""}
        ${(h.reward || h.client) ? `
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Заказчик</small><b>${escHtml(h.client || "Неизвестен")}</b></div>
            <div class="vm-settlement-cell"><small>Награда</small><b style="color:var(--vm-gold)">${escHtml(h.reward || "По уговору")}</b></div>
          </div>
        ` : ""}
        ${isGM() && monsterEntry ? `
          <div class="vm-section">
            <div class="vm-section-title">Бестиарий заказа</div>
            <div style="font-size:12.5px;color:var(--vm-silver)"><b>${escHtml(monsterEntry.name)}</b> ×${Number(h.monsterCount) || 1}</div>
          </div>
        ` : ""}
        ${h.desc ? `<div class="vm-section"><div class="vm-section-title">Слухи и доска объявлений</div><p class="vm-desc">${escHtml(h.desc)}</p></div>` : ""}
        ${isGM() && h.gmNotes ? `<div class="vm-section"><div class="vm-section-title">Заметки ведущего</div><div class="vm-gm-secret">${escHtml(h.gmNotes)}</div></div>` : ""}
        ${(j || medicsOn) ? `
          <div class="vm-link-row">
            ${j ? `<button type="button" class="vm-btn" data-hz-j><i class="fa-solid fa-book-open"></i> ${escHtml(j.name)}</button>` : ""}
            ${medicsOn ? `<button type="button" class="vm-btn gold" data-hz-medics title="Открыть «Журнал медика» (болезни, диагностика и лечение)"><i class="fa-solid fa-kit-medical"></i> Журнал медика</button>` : ""}
          </div>
        ` : ""}
        ${isGM() ? `
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-hz-chat><i class="fa-solid fa-scroll"></i> В чат</button>
            ${h.contractId && game.vedmak?.contracts?.open ? `<button type="button" class="vm-btn gold" data-hz-open-contract title="Открыть привязанный заказ на Доске заказов"><i class="fa-solid fa-clipboard-check"></i> Открыть заказ</button>` : ""}
            ${!h.contractId && game.vedmak?.contracts?.upsertContractFromHazard ? `<button type="button" class="vm-btn gold" data-hz-board title="Добавить или открыть этот заказ на Доске заказов кампании"><i class="fa-solid fa-clipboard-list"></i> На Доску заказов</button>` : ""}
            ${game.vedmak?.continent?.createMysteryFromContract ? `<button type="button" class="vm-btn" data-hz-mystery title="Создать тайну с 3 уликами в окне «Расследования»"><i class="fa-solid fa-magnifying-glass"></i> В Расследования</button>` : ""}
            ${game.vedmak?.continent?.spawnContractEncounter ? `<button type="button" class="vm-btn" data-hz-spawn title="Выставить чудовищ заказа на текущую боевую сцену"><i class="fa-solid fa-dragon"></i> На сцену</button>` : ""}
            <button type="button" class="vm-btn" data-hz-edit><i class="fa-solid fa-pen"></i> Изменить</button>
            <button type="button" class="vm-btn danger" data-hz-del><i class="fa-solid fa-trash"></i> Удалить</button>
          </div>
        ` : ""}
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;
    if (topWz) {
      inspectorEl.querySelector("[data-hz-open-wz]")?.addEventListener("click", () => showWarZone(topWz));
    }
    inspectorEl.querySelector("[data-hz-j]")?.addEventListener("click", () => j?.sheet?.render({ force: true }));
    inspectorEl.querySelector("[data-hz-medics]")?.addEventListener("click", () => {
      game.vedmak?.diseases?.open?.();
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-hz-chat]")?.addEventListener("click", () => postContractToChat(h));
    inspectorEl.querySelector("[data-hz-open-contract]")?.addEventListener("click", () => {
      game.vedmak?.contracts?.open?.({ contractId: h.contractId });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-hz-board]")?.addEventListener("click", async () => {
      const saved = await game.vedmak?.contracts?.upsertContractFromHazard?.({ ...h, mapId: ctx.mapId() });
      if (saved) {
        await upsertHazard({ ...h, contractId: saved.id }, ctx.mapId());
        game.vedmak?.contracts?.open?.({ contractId: saved.id });
      }
    });
    inspectorEl.querySelector("[data-hz-mystery]")?.addEventListener("click", () => game.vedmak?.continent?.createMysteryFromContract?.(h));
    inspectorEl.querySelector("[data-hz-spawn]")?.addEventListener("click", () => game.vedmak?.continent?.spawnContractEncounter?.(h, { startCombat: false }));
    inspectorEl.querySelector("[data-hz-edit]")?.addEventListener("click", () => openHazardModal({ hazard: h, lng: h.lng, lat: h.lat }));
    inspectorEl.querySelector("[data-hz-del]")?.addEventListener("click", async () => { await deleteHazard(h.id, ctx.mapId()); closeInspector(); });
  }

  function showChronicle(ev) {
    if (!ev) return closeInspector();
    ins.current = { type: "chronicle", id: ev.id };
    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb"><i class="fa-solid fa-feather-pointed" style="font-size:22px;color:var(--vm-gold)"></i></div>
        <div class="vm-ins-title">
          <h3>${escHtml(ev.title)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${escHtml(ev.dateLabel)}</span>
            ${ev.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        <div class="vm-section"><div class="vm-section-title">Запись летописи</div><p class="vm-desc">${escHtml(ev.text || "—")}</p></div>
        ${isGM() ? `
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-ch-edit><i class="fa-solid fa-pen"></i> Изменить</button>
            <button type="button" class="vm-btn danger" data-ch-del><i class="fa-solid fa-trash"></i> Удалить</button>
          </div>
        ` : ""}
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;
    inspectorEl.querySelector("[data-ch-edit]")?.addEventListener("click", () => openChronicleModal({ ev, lng: ev.lng, lat: ev.lat }));
    inspectorEl.querySelector("[data-ch-del]")?.addEventListener("click", async () => { await deleteChronicle(ev.id, ctx.mapId()); closeInspector(); });
  }

  async function openHazardModal({ hazard = null, lng = 0, lat = 0 } = {}) {
    const journals = [...(game.journal ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const worldMonsters = [...(game.actors ?? [])]
      .filter(a => a.type === "monster" && (a.system?.monsterClass !== "beast" || a.uuid === hazard?.monsterUuid))
      .map(a => ({ uuid: a.uuid, label: `[Мир] ${a.name}` }));
    const pack = game.packs?.get?.("vedmak.bestiary");
    if (pack) {
      try { await pack.getIndex({ fields: ["type", "system.monsterClass"] }); } catch (err) { console.warn("vedmak-map | bestiary getIndex:", err); }
    }
    const packMonsters = [...(pack?.index ?? [])]
      .filter(e => {
        const u = e.uuid || `Compendium.vedmak.bestiary.Actor.${e._id}`;
        return e.system?.monsterClass !== "beast" || u === hazard?.monsterUuid;
      })
      .map(e => ({ uuid: e.uuid || `Compendium.vedmak.bestiary.Actor.${e._id}`, label: e.name }))
      .sort((a, b) => a.label.localeCompare(b.label, "ru"));
    const allMonsters = [...worldMonsters, ...packMonsters];

    const body = `
      <div class="vm-row2">
        <div class="vm-field"><label>Название очага / заказа</label><input type="text" name="name" value="${escHtml(hazard?.name || "")}" placeholder="Гнездо грифона"></div>
        <div class="vm-field">
          <label>Категория</label>
          <select name="category">${Object.entries(HAZARD_CATEGORIES).map(([k, v]) => `<option value="${k}" ${(hazard?.category || "monster") === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field"><label>Радиус (км)</label><input type="number" name="radiusKm" min="5" max="800" value="${Number(hazard?.radiusKm || 55)}"></div>
        <div class="vm-field"><label>Угроза</label><input type="text" name="threat" value="${escHtml(hazard?.threat || "Опасная")}"></div>
        <div class="vm-field">
          <label>Журнал</label>
          <select name="journalUuid">
            <option value="">— нет —</option>
            ${journals.map(j => `<option value="${escHtml(j.uuid)}" ${hazard?.journalUuid === j.uuid ? "selected" : ""}>${escHtml(j.name)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Чудовище / противник из бестиария (для боя)</label>
          <select name="monsterUuid">
            <option value="">— не выбрано —</option>
            ${allMonsters.map(m => `<option value="${escHtml(m.uuid)}" ${hazard?.monsterUuid === m.uuid ? "selected" : ""}>${escHtml(m.label)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Численность на сцене</label>
          <input type="number" name="monsterCount" min="1" max="50" value="${Number(hazard?.monsterCount || 1)}">
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field"><label>Черепа (1–5)</label><input type="number" name="skulls" min="1" max="5" value="${Number(hazard?.skulls || 3)}"></div>
        <div class="vm-field"><label>Заказчик</label><input type="text" name="client" value="${escHtml(hazard?.client || "")}" placeholder="Солтыс / гильдия"></div>
        <div class="vm-field"><label>Награда</label><input type="text" name="reward" value="${escHtml(hazard?.reward || "")}" placeholder="300 крон"></div>
      </div>
      <div class="vm-field"><label>Текст объявления / слухи (видны игрокам)</label><textarea name="desc" rows="2">${escHtml(hazard?.desc || "")}</textarea></div>
      <div class="vm-field"><label>Секреты ведущего</label><textarea name="gmNotes" rows="2">${escHtml(hazard?.gmNotes || "")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${hazard?.gmOnly ? "checked" : ""}> Скрыть очаг от игроков (только ведущему)</label>
    `;
    openModal(hazard ? `Угроза: ${hazard.name}` : "Новый очаг угрозы / ведьмачий заказ", body, (root, done) => {
      root.querySelector("[data-m-save]").onclick = async () => {
        const v = n => root.querySelector(`[name="${n}"]`)?.value ?? "";
        const saved = await upsertHazard({
          ...(hazard || {}),
          name: v("name").trim() || "Очаг угрозы",
          category: v("category"),
          radiusKm: Number(v("radiusKm") || 55),
          threat: v("threat").trim() || "Опасная",
          skulls: Math.max(1, Math.min(5, Number(v("skulls") || 3))),
          client: v("client").trim(),
          reward: v("reward").trim(),
          journalUuid: v("journalUuid"),
          monsterUuid: v("monsterUuid"),
          monsterCount: Math.max(1, Math.min(50, Number(v("monsterCount") || 1))),
          desc: v("desc").trim(),
          gmNotes: v("gmNotes").trim(),
          gmOnly: !!root.querySelector('[name="gmOnly"]').checked,
          lng: Number(hazard?.lng ?? lng),
          lat: Number(hazard?.lat ?? lat)
        }, ctx.mapId());
        done();
        showHazard(saved);
      };
    });
  }

  function openChronicleModal({ ev = null, lng = 0, lat = 0 } = {}) {
    const defDate = ev?.dateLabel || vedmakDate().dateLabel;
    const body = `
      <div class="vm-row2">
        <div class="vm-field"><label>Заголовок события</label><input type="text" name="title" value="${escHtml(ev?.title || "")}" placeholder="Переправа через Понтар"></div>
        <div class="vm-field"><label>Дата (календарь vedmak)</label><input type="text" name="dateLabel" value="${escHtml(defDate)}"></div>
      </div>
      <div class="vm-field"><label>Описание события</label><textarea name="text" rows="3">${escHtml(ev?.text || "")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="showInTrail" ${ev?.showInTrail !== false ? "checked" : ""}> Включить точку в нить маршрута отряда</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${ev?.gmOnly ? "checked" : ""}> Скрыть запись от игроков</label>
    `;
    openModal(ev ? "Изменить запись летописи" : "Новая запись летописи", body, (root, done) => {
      root.querySelector("[data-m-save]").onclick = async () => {
        const v = n => root.querySelector(`[name="${n}"]`)?.value ?? "";
        const saved = await upsertChronicle({
          ...(ev || {}),
          title: v("title").trim() || "Событие кампании",
          dateLabel: v("dateLabel").trim() || defDate,
          text: v("text").trim(),
          showInTrail: !!root.querySelector('[name="showInTrail"]').checked,
          gmOnly: !!root.querySelector('[name="gmOnly"]').checked,
          lng: Number(ev?.lng ?? lng),
          lat: Number(ev?.lat ?? lat)
        }, ctx.mapId());
        done();
        showChronicle(saved);
      };
    });
  }

  /** Модальная лента всей Летописи Континента с перелётом, копированием Markdown и экспортом в Журнал. */
  function openChronicleFeedModal() {
    const mapId = ctx.mapId();
    const list = getVisibleChronicle(mapId)
      .slice()
      .sort((a, b) => (Number(a.worldTime) || 0) - (Number(b.worldTime) || 0));

    const buildMd = () => list.map(ev =>
      `### ${ev.dateLabel || "—"} — ${ev.title || "Событие"}\n${ev.text || ""}`
    ).join("\n\n");

    const rowsHtml = list.length
      ? list.map(ev => `
          <div class="vm-cf-row">
            <div class="vm-cf-main">
              <div class="vm-cf-date">${escHtml(ev.dateLabel || "—")}${ev.gmOnly ? " · [ГМ]" : ""}</div>
              <div class="vm-cf-title">${escHtml(ev.title || "Событие")}</div>
              ${ev.text ? `<div class="vm-cf-text">${escHtml(ev.text)}</div>` : ""}
            </div>
            <button type="button" class="vm-btn vm-btn-xs" data-cf-fly="${escHtml(ev.id)}" title="Показать на карте"><i class="fa-solid fa-location-crosshairs"></i></button>
          </div>
        `).join("")
      : `<div class="vm-cf-empty">В летописи пока нет записей.</div>`;

    const body = `
      <div class="vm-cf-bar">
        <button type="button" class="vm-btn gold" data-cf-md ${!list.length ? "disabled" : ""}><i class="fa-solid fa-copy"></i> Скопировать Markdown</button>
        ${isGM() ? `<button type="button" class="vm-btn" data-cf-journal ${!list.length ? "disabled" : ""}><i class="fa-solid fa-book"></i> Сохранить в Журнал</button>` : ""}
      </div>
      <div class="vm-cf-list">${rowsHtml}</div>
    `;

    openModal(`Летопись Континента (${list.length})`, body, (root, done) => {
      const saveBtn = root.querySelector("[data-m-save]");
      if (saveBtn) saveBtn.style.display = "none";
      const cancelBtn = root.querySelector("[data-m-cancel]");
      if (cancelBtn) cancelBtn.textContent = "Закрыть";

      for (const btn of root.querySelectorAll("[data-cf-fly]")) {
        btn.onclick = () => {
          const ev = list.find(x => x.id === btn.dataset.cfFly);
          if (!ev) return;
          done();
          if (Number.isFinite(Number(ev.lng)) && Number.isFinite(Number(ev.lat))) {
            ctx.getMap?.()?.flyTo({ center: [Number(ev.lng), Number(ev.lat)], zoom: 7.0, duration: 750 });
          }
          showChronicle(ev);
        };
      }
      root.querySelector("[data-cf-md]")?.addEventListener("click", async () => {
        const md = `# Летопись Континента\n\n${buildMd()}`;
        try {
          await navigator.clipboard.writeText(md);
          ui.notifications?.info?.("Летопись скопирована в буфер обмена (Markdown).");
        } catch {
          ui.notifications?.warn?.("Не удалось скопировать в буфер обмена.");
        }
      });
      root.querySelector("[data-cf-journal]")?.addEventListener("click", async () => {
        if (!isGM() || !list.length) return;
        const html = list.map(ev =>
          `<h3>${escHtml(ev.dateLabel || "—")} — ${escHtml(ev.title || "Событие")}</h3><p>${escHtml(ev.text || "")}</p>`
        ).join("\n");
        const j = await JournalEntry.create({
          name: `Летопись Континента (${vedmakDate().dateLabel})`,
          pages: [{ name: "Хроника похода", type: "text", text: { content: html } }]
        });
        ui.notifications?.info?.(`Создан журнал «${j?.name}».`);
        j?.sheet?.render(true);
      });
    });
  }

  function showWarZone(wz) {
    if (!wz) return closeInspector();
    ins.current = { type: "warZone", id: wz.id };
    const mapId = ctx.mapId();
    const kindMeta = WAR_ZONE_KINDS[wz.kind] ?? WAR_ZONE_KINDS.frontline;
    const ctrlMeta = WAR_ZONE_CONTROLLERS[wz.controller] ?? WAR_ZONE_CONTROLLERS.contested;
    const intensity = Math.max(1, Math.min(3, Math.round(Number(wz.intensity) || 2)));
    const intMeta = WAR_ZONE_INTENSITIES[intensity] ?? WAR_ZONE_INTENSITIES[2];
    const hasCustomPrice = wz.priceModPct !== null && wz.priceModPct !== undefined && wz.priceModPct !== "" && Number.isFinite(Number(wz.priceModPct));
    const pricePct = hasCustomPrice
      ? Math.round(Number(wz.priceModPct))
      : Math.round((kindMeta.pricePct * intMeta.mult) / 5) * 5;
    const buybackPct = kindMeta.buybackPct > 0
      ? Math.max(5, Math.round((kindMeta.buybackPct * (intensity >= 3 ? 1.25 : 1)) / 5) * 5)
      : 0;
    const threatBoost = Math.min(2, kindMeta.threatBoost + (intensity >= 3 && kindMeta.threatBoost > 0 ? 1 : 0));
    const radiusKm = Math.round(Number(wz.radiusKm) || 90);
    const isPoly = wz.shape === "polygon";
    const realmName = wz.realmId
      ? (getCanonicalRealms().find(f => f.properties.id === wz.realmId)?.properties?.ru || wz.realmId)
      : "";
    const accentColor = wz.controller === "contested" ? kindMeta.color : ctrlMeta.stroke;

    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${escHtml(accentColor)}">
          <i class="fa-solid ${escHtml(kindMeta.icon || "fa-khanda")}" style="font-size:22px;color:${escHtml(accentColor)}"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${escHtml(wz.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge vm-badge-war">${escHtml(kindMeta.label)}</span>
            <span class="vm-badge">${escHtml(ctrlMeta.short)}</span>
            <span class="vm-badge">Накал ${intensity}/3</span>
            <span class="vm-badge">${isPoly ? "Полигон" : `Радиус ${radiusKm} км`}</span>
            ${realmName ? `<span class="vm-badge">${escHtml(realmName)}</span>` : ""}
            ${wz.gmOnly ? `<span class="vm-badge gm"><i class="fa-solid fa-eye-slash"></i> Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        <div class="vm-section">
          <div class="vm-section-title">Влияние на регион</div>
          <div class="vm-wz-impact-grid">
            <div class="vm-wz-impact-cell">
              <small>Цены в лавках</small>
              <b class="${pricePct > 0 ? "is-bad" : pricePct < 0 ? "is-ok" : ""}">${pricePct >= 0 ? `+${pricePct}%` : `${pricePct}%`}</b>
            </div>
            <div class="vm-wz-impact-cell">
              <small>Выкуп снаряжения</small>
              <b class="${buybackPct > 0 ? "is-ok" : ""}">${buybackPct > 0 ? `+${buybackPct}%` : "0%"}</b>
            </div>
            <div class="vm-wz-impact-cell">
              <small>Угроза очагов</small>
              <b class="${threatBoost > 0 ? "is-bad" : ""}">${threatBoost > 0 ? `+${threatBoost} ☠` : "без усиления"}</b>
            </div>
            <div class="vm-wz-impact-cell">
              <small>Дорожные встречи</small>
              <b>Фронт / Война</b>
            </div>
          </div>
        </div>

        ${wz.desc ? `<div class="vm-ins-parch"><div class="vm-ins-parch-cap">Обстановка</div><p class="vm-ins-parch-txt">${escHtml(wz.desc)}</p></div>` : ""}
        ${isGM() && wz.gmNotes ? `<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${escHtml(wz.gmNotes)}</div></div>` : ""}

        ${isGM() ? `
          <div class="vm-section">
            <div class="vm-section-title">Быстрая настройка зоны</div>
            <div class="vm-wz-quick-row">
              <span class="vm-wz-quick-lbl">Накал:</span>
              ${[1, 2, 3].map(lvl => `<button type="button" class="vm-btn vm-btn-xs ${intensity === lvl ? "gold active" : ""}" data-wz-int="${lvl}">${lvl}</button>`).join("")}
              ${!isPoly ? `
                <span class="vm-wz-quick-lbl" style="margin-left:auto">Радиус:</span>
                <button type="button" class="vm-btn vm-btn-xs" data-wz-rad="-25" title="Уменьшить радиус на 25 км">−25</button>
                <button type="button" class="vm-btn vm-btn-xs" data-wz-rad="25" title="Увеличить радиус на 25 км">+25</button>
              ` : ""}
            </div>
          </div>
        ` : ""}

        <div class="vm-section">
          <div class="vm-section-title">Координаты и действия</div>
          <div style="font-size:11px;color:var(--vm-dim)">${formatLngLat(wz.lng, wz.lat, 3)} · ${escHtml(intMeta.label)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-wz-ping title="Пинг на центр зоны (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${isGM() ? `
              <button type="button" class="vm-btn gold" data-wz-spawn-hazard title="Создать очаг угрозы категории «Зона боёв» в центре этой зоны"><i class="fa-solid fa-fire"></i> Очаг «Зона боёв»</button>
              ${!isPoly ? `<button type="button" class="vm-btn" data-wz-recenter title="Перенести центр зоны в текущий центр экрана карты"><i class="fa-solid fa-crosshairs"></i> Центр сюда</button>` : ""}
              <button type="button" class="vm-btn gold" data-wz-edit><i class="fa-solid fa-pen"></i> Изменить</button>
              <button type="button" class="vm-btn danger" data-wz-del><i class="fa-solid fa-trash"></i> Удалить</button>
            ` : ""}
          </div>
        </div>
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;
    inspectorEl.querySelector("[data-wz-ping]")?.addEventListener("click", e => {
      emitMapPing({ lng: Number(wz.lng), lat: Number(wz.lat), mapId, pull: isGM() && e.shiftKey });
    });

    if (isGM()) {
      for (const btn of inspectorEl.querySelectorAll("[data-wz-int]")) {
        btn.addEventListener("click", async () => {
          const nextInt = Number(btn.dataset.wzInt) || 2;
          const saved = await upsertWarZone({ ...wz, intensity: nextInt }, mapId);
          if (saved) showWarZone(saved);
        });
      }
      for (const btn of inspectorEl.querySelectorAll("[data-wz-rad]")) {
        btn.addEventListener("click", async () => {
          const delta = Number(btn.dataset.wzRad) || 0;
          const nextRad = Math.max(10, Math.min(600, radiusKm + delta));
          const saved = await upsertWarZone({ ...wz, radiusKm: nextRad }, mapId);
          if (saved) showWarZone(saved);
        });
      }
      inspectorEl.querySelector("[data-wz-recenter]")?.addEventListener("click", async () => {
        const c = ctx.getMap?.()?.getCenter?.();
        if (!c) return;
        const det = findRealmAtPoint(c.lng, c.lat, mapId);
        const saved = await upsertWarZone({
          ...wz,
          lng: Number(c.lng.toFixed(4)),
          lat: Number(c.lat.toFixed(4)),
          realmId: det?.id || wz.realmId || ""
        }, mapId);
        if (saved) {
          ui.notifications?.info?.(`Зона «${saved.name}» перенесена в центр вида.`);
          showWarZone(saved);
        }
      });
      inspectorEl.querySelector("[data-wz-spawn-hazard]")?.addEventListener("click", async () => {
        const hzRadius = Math.max(25, Math.min(180, Math.round(radiusKm * 0.6)));
        const skulls = Math.max(2, Math.min(5, 2 + intensity));
        const threat = intensity >= 3 ? "Смертельная" : (intensity === 2 ? "Опасная" : "Умеренная");
        const created = await upsertHazard({
          name: `Зона боёв: ${wz.name}`,
          category: "war",
          radiusKm: hzRadius,
          threat,
          skulls,
          client: ctrlMeta.short,
          reward: "Военные трофеи",
          desc: wz.desc || `Активные столкновения в зоне «${wz.name}» (${kindMeta.label}, ${ctrlMeta.label}).`,
          gmNotes: wz.gmNotes || "",
          gmOnly: Boolean(wz.gmOnly),
          lng: Number(wz.lng),
          lat: Number(wz.lat)
        }, mapId);
        if (created) {
          ui.notifications?.info?.(`Создан очаг «${created.name}».`);
          showHazard(created);
        }
      });
      inspectorEl.querySelector("[data-wz-edit]")?.addEventListener("click", () => {
        openWarZoneModal({ zone: wz, lng: wz.lng, lat: wz.lat });
      });
      inspectorEl.querySelector("[data-wz-del]")?.addEventListener("click", async () => {
        await deleteWarZone(wz.id, mapId);
        closeInspector();
        ui.notifications?.info?.(`Зона фронта «${wz.name}» удалена.`);
      });
    }
  }

  function openWarZoneModal({ zone = null, lng = 0, lat = 0 } = {}) {
    const mapId = ctx.mapId();
    const rawCurLng = Number(zone?.lng ?? lng);
    const rawCurLat = Number(zone?.lat ?? lat);
    const curLng = Number.isFinite(rawCurLng) ? rawCurLng : 0;
    const curLat = Number.isFinite(rawCurLat) ? rawCurLat : 0;
    const detected = !zone?.realmId ? findRealmAtPoint(curLng, curLat, mapId) : null;
    const realms = getCanonicalRealms().map(f => f.properties).sort((a, b) => a.ru.localeCompare(b.ru, "ru"));
    const initRealm = zone?.realmId ?? detected?.id ?? "";
    const initKind = zone?.kind || "frontline";
    const initCtrl = zone?.controller || "contested";
    const initInt = Math.max(1, Math.min(3, Number(zone?.intensity) || 2));
    const initPrice = (zone?.priceModPct !== null && zone?.priceModPct !== undefined && zone?.priceModPct !== "")
      ? String(zone.priceModPct)
      : "";

    const body = `
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название зоны фронта / контроля</label>
          <input type="text" name="name" value="${escHtml(zone?.name || "")}" placeholder="Переправа через Яругу / Осада Венгерберга">
        </div>
        <div class="vm-field">
          <label>Тип обстановки</label>
          <select name="kind">
            ${Object.entries(WAR_ZONE_KINDS).map(([k, v]) => `<option value="${k}" ${initKind === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field">
          <label>Контроль / сторона</label>
          <select name="controller">
            ${Object.entries(WAR_ZONE_CONTROLLERS).map(([k, v]) => `<option value="${k}" ${initCtrl === k ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Накал боёв (1–3)</label>
          <select name="intensity">
            ${Object.entries(WAR_ZONE_INTENSITIES).map(([k, v]) => `<option value="${k}" ${initInt === Number(k) ? "selected" : ""}>${escHtml(v.label)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Радиус (км)</label>
          <input type="number" name="radiusKm" min="10" max="600" step="5" value="${Number(zone?.radiusKm || 90)}">
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field">
          <label>Королевство / край</label>
          <select name="realmId">
            <option value="">— По координатам —</option>
            ${realms.map(r => `<option value="${escHtml(r.id)}" ${initRealm === r.id ? "selected" : ""}>${escHtml(r.ru)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Поправка цен % (пусто = авто)</label>
          <input type="number" name="priceModPct" min="-50" max="100" step="5" value="${escHtml(initPrice)}" placeholder="авто">
        </div>
        <div class="vm-field">
          <label>Координаты (долг., шир.)</label>
          <div style="display:flex;gap:4px">
            <input type="number" name="lng" step="0.01" value="${curLng.toFixed(3)}" aria-label="Долгота">
            <input type="number" name="lat" step="0.01" value="${curLat.toFixed(3)}" aria-label="Широта">
          </div>
        </div>
      </div>
      <div class="vm-field">
        <label>Описание обстановки (видно игрокам)</label>
        <textarea name="desc" rows="2" placeholder="Сожжённые деревни, заставы на мостах, обозы под конвоем…">${escHtml(zone?.desc || "")}</textarea>
      </div>
      <div class="vm-field">
        <label>Секреты ведущего (дислокация, планы штаба)</label>
        <textarea name="gmNotes" rows="2">${escHtml(zone?.gmNotes || "")}</textarea>
      </div>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${zone?.gmOnly ? "checked" : ""}> Скрыть зону фронта от игроков (только ведущему)</label>
    `;

    openModal(zone ? `Зона фронта: ${zone.name}` : "Новая зона фронта / контроля", body, (root, done) => {
      root.querySelector("[data-m-save]").onclick = async () => {
        const v = n => root.querySelector(`[name="${n}"]`)?.value ?? "";
        const rawPrice = v("priceModPct").trim();
        const priceModPct = rawPrice === "" ? null : Number(rawPrice);
        const rawLng = v("lng").trim();
        const rawLat = v("lat").trim();
        const parsedLng = rawLng === "" ? NaN : Number(rawLng);
        const parsedLat = rawLat === "" ? NaN : Number(rawLat);
        const saved = await upsertWarZone({
          ...(zone || {}),
          name: v("name").trim() || "Зона фронта",
          kind: v("kind") || "frontline",
          controller: v("controller") || "contested",
          intensity: Math.max(1, Math.min(3, Number(v("intensity") || 2))),
          shape: zone?.shape || "circle",
          radiusKm: Math.max(10, Math.min(600, Number(v("radiusKm") || 90))),
          lng: Number.isFinite(parsedLng) ? parsedLng : curLng,
          lat: Number.isFinite(parsedLat) ? parsedLat : curLat,
          realmId: v("realmId"),
          priceModPct: Number.isFinite(priceModPct) ? priceModPct : null,
          desc: v("desc").trim(),
          gmNotes: v("gmNotes").trim(),
          gmOnly: !!root.querySelector('[name="gmOnly"]')?.checked
        }, mapId);
        if (getViewPrefs().showWarZones === false) {
          await setViewPrefs({ showWarZones: true });
        }
        done();
        if (saved) showWarZone(saved);
      };
    });
  }

  Object.assign(ins, {
    postContractToChat, showHazard, showChronicle, showWarZone,
    openHazardModal, openChronicleModal, openChronicleFeedModal, openWarZoneModal
  });
}

function buildStandaloneEventsIns(inspectorEl, modalBackdropEl, ctx, inspectorApi) {
  const closeModal = () => {
    modalBackdropEl.classList.remove("show");
    modalBackdropEl.innerHTML = "";
  };
  const openModal = (title, bodyHtml, onBind) => {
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
  };
  const ins = {
    inspectorEl,
    modalBackdropEl,
    ctx,
    current: null,
    closeInspector: () => inspectorApi?.close?.(),
    closeModal,
    openModal
  };
  installEvents(ins);
  return ins;
}

/** Открыть карточку зоны фронта из runtime-оболочки без правки ядра `inspector.mjs`. */
export function showWarZoneStandalone(inspectorEl, modalBackdropEl, ctx, inspectorApi, wz) {
  return buildStandaloneEventsIns(inspectorEl, modalBackdropEl, ctx, inspectorApi).showWarZone(wz);
}

/** Открыть модалку создания/правки зоны фронта из runtime-оболочки. */
export function openWarZoneModalStandalone(inspectorEl, modalBackdropEl, ctx, inspectorApi, opts) {
  return buildStandaloneEventsIns(inspectorEl, modalBackdropEl, ctx, inspectorApi).openWarZoneModal(opts);
}
