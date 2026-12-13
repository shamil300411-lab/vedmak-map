/**
 * inspector-events.mjs — часть инспектора карты (inspector.mjs). Очаги угроз (и контракт в чат) и события летописи: карточки и окна правки.
 */

import {
  MOD_ID, isGM, isVisibleToUser, escHtml, vedmakDate, getMapSlice, upsertHazard, deleteHazard, upsertChronicle, deleteChronicle
} from "./store.mjs";
import { HAZARD_CATEGORIES } from "./hazards.mjs";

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
            <span class="vm-badge">${escHtml(h.threat)} · ${"☠".repeat(skulls)}</span>
            ${h.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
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
      .filter(a => a.type === "monster")
      .map(a => ({ uuid: a.uuid, label: `[Мир] ${a.name}` }));
    const pack = game.packs?.get?.("vedmak.bestiary");
    if (pack && (!pack.index || pack.index.size === 0)) {
      try { await pack.getIndex({ fields: ["type"] }); } catch (err) { console.warn("vedmak-map | bestiary getIndex:", err); }
    }
    const packMonsters = [...(pack?.index ?? [])]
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
    const list = (getMapSlice("chronicle", mapId) || [])
      .filter(isVisibleToUser)
      .sort((a, b) => (Number(a.worldTime) || 0) - (Number(b.worldTime) || 0));

    const buildMd = () => list.map(ev =>
      `### ${ev.dateLabel || "—"} — ${ev.title || "Событие"}\n${ev.text || ""}`
    ).join("\n\n");

    const rowsHtml = list.length
      ? list.map(ev => `
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:7px 9px;border:1px solid rgba(207,176,116,0.22);border-radius:4px;background:rgba(18,20,25,0.72);margin-bottom:6px">
            <div style="min-width:0;flex:1">
              <div style="font-size:11px;color:var(--vm-gold);font-weight:600">${escHtml(ev.dateLabel || "—")}${ev.gmOnly ? " · [ГМ]" : ""}</div>
              <div style="font-size:13px;font-weight:700;color:#f4ecda">${escHtml(ev.title || "Событие")}</div>
              ${ev.text ? `<div style="font-size:12px;color:#c7c1b3;margin-top:2px;line-height:1.35">${escHtml(ev.text)}</div>` : ""}
            </div>
            <button type="button" class="vm-btn vm-btn-xs" data-cf-fly="${escHtml(ev.id)}" title="Показать на карте"><i class="fa-solid fa-location-crosshairs"></i></button>
          </div>
        `).join("")
      : `<div style="padding:16px;text-align:center;color:var(--vm-dim)">В летописи пока нет записей.</div>`;

    const body = `
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
        <button type="button" class="vm-btn gold" data-cf-md ${!list.length ? "disabled" : ""}><i class="fa-solid fa-copy"></i> Скопировать Markdown</button>
        ${isGM() ? `<button type="button" class="vm-btn" data-cf-journal ${!list.length ? "disabled" : ""}><i class="fa-solid fa-book"></i> Сохранить в Журнал</button>` : ""}
      </div>
      <div style="max-height:56vh;overflow-y:auto;padding-right:4px">${rowsHtml}</div>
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

  Object.assign(ins, { postContractToChat, showHazard, showChronicle, openHazardModal, openChronicleModal, openChronicleFeedModal });
}
