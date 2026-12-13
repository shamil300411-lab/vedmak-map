/**
 * inspector-tokens.mjs — часть инспектора карты (inspector.mjs). Фишки актёров и отряды: карточка фишки, группы и выбор актёра для новой фишки.
 */

import {
  isGM, escHtml, getMapSlice, upsertToken, deleteToken, groupTokens, ungroupToken, extractMemberFromGroup,
  addMemberToGroup, updateGroupMeta, suggestGroupName, setTokenPatrol
} from "./store.mjs";
import { getAllVisiblePlaces } from "./places.mjs";
import { findRealmAtPoint } from "./realms.mjs";
import { resolveGroupMembers, ringDegForZoom, setSelectedTokenIds, clearTokenSelection, syncTokenRealmMeta } from "./tokens.mjs";
import { QUICK_BORDER_SWATCHES } from "./inspector-ui.mjs";

function canOpenMapHunt() {
  if (typeof game.vedmak?.continent?.openMapHuntDialog !== "function") return false;
  try { return Boolean(game.settings?.get?.("vedmak", "huntersPath")); } catch { return false; }
}

/** Добавить в общий объект инспектора ins функции этой части (их зовут ядро и другие части). */
export function installTokens(ins) {
  const { inspectorEl, ctx, closeInspector, openModal } = ins;

  function showToken(tok) {
    if (!tok) return closeInspector();
    const mapId = ctx.mapId();
    const freshTok = getMapSlice("tokens", mapId).find(t => t.id === tok.id) ?? tok;
    ins.current = { type: "token", id: freshTok.id };
    const tokRealm = findRealmAtPoint(Number(freshTok.lng), Number(freshTok.lat));

    const canObserveActor = a => !!a && (isGM() || !!a.testUserPermission?.(game.user, CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER));

    if (freshTok.isGroup) {
      const members = resolveGroupMembers(freshTok);
      const unitActors = members.map(m => m.actor).filter(a => a?.type === "unit" && canObserveActor(a));
      const totalSoldiers = unitActors.reduce((s, a) => s + (Number(a.system?.soldiers) || 0), 0);
      const hasChar = members.some(m => m.kind === "character");
      const kindLabels = { character: "Персонаж", monster: "Чудовище", unit: "Войско", settlement: "Поселение", loot: "Обоз / лавка" };
      const shown = members.slice(0, 4);
      const thumbHtml = freshTok.img
        ? `<img src="${escHtml(freshTok.img)}" alt="" style="border-radius:50%;object-fit:cover">`
        : (shown.length >= 2
          ? `<span class="vm-grp-mosaic n-${shown.length}" style="width:100%;height:100%;border-radius:50%">${shown.map(m => `<img src="${escHtml(m.img)}" alt="">`).join("")}</span>`
          : `<img src="${escHtml(shown[0]?.img || "icons/svg/mystery-man.svg")}" alt="" style="border-radius:50%;object-fit:cover">`);

      inspectorEl.innerHTML = `
        <div class="vm-ins-head">
          <div class="vm-ins-thumb" style="border-radius:50%;overflow:hidden;border:2px solid ${escHtml(freshTok.color || "#cfb074")}">${thumbHtml}</div>
          <div class="vm-ins-title">
            <h3>${escHtml(freshTok.name || "Группа")}</h3>
            <div class="vm-ins-meta">
              <span class="vm-badge"><i class="fa-solid fa-users"></i> Группа (${members.length})</span>
              ${tokRealm ? `<span class="vm-badge">${escHtml(tokRealm.ru)}</span>` : ""}
              ${freshTok.party ? `<span class="vm-badge" style="border-color:#b8432c;color:#f3bfb1">Отряд игроков</span>` : ""}
              ${unitActors.length && totalSoldiers ? `<span class="vm-badge">Воинов: ${totalSoldiers}</span>` : ""}
              ${freshTok.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
            </div>
          </div>
          <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="vm-ins-body">
          <div class="vm-section">
            <div class="vm-section-title">
              <span>Участники группы (${members.length})</span>
              ${isGM() ? `<button type="button" class="vm-btn vm-btn-xs gold" data-grp-add><i class="fa-solid fa-user-plus"></i> Добавить</button>` : ""}
            </div>
            <div class="vm-grp-roster">
              ${members.map((m, idx) => {
                const canSee = canObserveActor(m.actor);
                return `
                <div class="vm-grp-row" data-member-id="${escHtml(m.id)}">
                  <img class="vm-grp-ava" src="${escHtml(m.img)}" alt="">
                  <div class="vm-grp-info">
                    <b>${escHtml(m.name)}${m.gmOnly ? ` <i class="fa-solid fa-eye-slash" title="Скрыт от игроков" style="font-size:10px;opacity:.7"></i>` : ""}</b>
                    <small>${escHtml(kindLabels[m.kind] || m.kind)}${m.actor?.type === "unit" && canSee ? ` · ${m.actor.system?.soldiers ?? 0} бойцов` : ""}</small>
                  </div>
                  <div class="vm-grp-row-acts">
                    ${canSee ? `<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-open="${escHtml(m.id)}" title="Открыть лист актёра"><i class="fa-solid fa-id-card"></i></button>` : ""}
                    ${isGM() && idx > 0 ? `<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-lead="${escHtml(m.id)}" title="Сделать первым (на передний план)"><i class="fa-solid fa-crown"></i></button>` : ""}
                    ${isGM() ? `<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-detach="${escHtml(m.id)}" title="Вывести участника из группы на карту"><i class="fa-solid fa-arrow-right-from-bracket"></i></button>` : ""}
                    ${isGM() ? `<button type="button" class="vm-btn danger icon-only vm-btn-xs" data-mem-del="${escHtml(m.id)}" title="Удалить участника"><i class="fa-solid fa-xmark"></i></button>` : ""}
                  </div>
                </div>
              `;
              }).join("")}
            </div>
          </div>

          <div class="vm-section">
            <div class="vm-section-title">Действия группы</div>
            <div class="vm-link-row">
              ${(freshTok.party || hasChar) && game.vedmak?.continent?.openMapForageDialog ? `<button type="button" class="vm-btn gold" data-tk-forage><i class="fa-solid fa-leaf"></i> Искать травы</button>` : ""}
              ${(freshTok.party || hasChar) && canOpenMapHunt() ? `<button type="button" class="vm-btn gold" data-tk-hunt title="Охота и рыбалка («Путь охотника») в этой местности"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>` : ""}
              ${isGM() && (unitActors.length || freshTok.party) ? `<button type="button" class="vm-btn gold" data-tk-march title="${unitActors.length ? "Начать замер и воинский марш по линейке (24 км/дн)" : "Начать замер и поход по линейке от этой группы"}"><i class="fa-solid fa-route"></i> Марш по линейке</button>` : ""}
              ${unitActors.length && game.vedmak?.army?.battle ? `<button type="button" class="vm-btn gold" data-grp-battle><i class="fa-solid fa-shield-halved"></i> Битва армий (${unitActors.length})</button>` : ""}
              ${isGM() ? `<button type="button" class="vm-btn" data-grp-edit><i class="fa-solid fa-pen"></i> Название / цвет</button>` : ""}
              ${isGM() ? `<button type="button" class="vm-btn" data-tk-patrol title="Автоматический маршрут патруля или каравана по календарю"><i class="fa-solid fa-arrows-spin"></i> ${freshTok.patrol?.enabled ? "Патруль (вкл)" : "Патруль…"}</button>` : ""}
              ${isGM() ? `<button type="button" class="vm-btn" data-tk-party><i class="fa-solid fa-flag"></i> ${freshTok.party ? "Снять отряд" : "Отряд игроков"}</button>` : ""}
              ${isGM() ? `<button type="button" class="vm-btn gold" data-grp-ungroup><i class="fa-solid fa-object-ungroup"></i> Разделить группу</button>` : ""}
              ${isGM() ? `<button type="button" class="vm-btn danger" data-tk-del><i class="fa-solid fa-trash"></i> Удалить группу</button>` : ""}
            </div>
          </div>
        </div>
      `;
      inspectorEl.classList.add("show");
      inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;

      for (const btn of inspectorEl.querySelectorAll("[data-mem-open]")) {
        btn.onclick = () => {
          const m = members.find(x => x.id === btn.dataset.memOpen);
          if (m && canObserveActor(m.actor)) m.actor.sheet?.render({ force: true });
        };
      }
      for (const btn of inspectorEl.querySelectorAll("[data-mem-lead]")) {
        btn.onclick = async () => {
          const raw = [...(freshTok.members ?? [])];
          const idx = raw.findIndex(x => x.id === btn.dataset.memLead);
          if (idx > 0) {
            const [picked] = raw.splice(idx, 1);
            raw.unshift(picked);
            const updated = await updateGroupMeta(freshTok.id, { members: raw }, mapId);
            if (updated) showToken(updated);
          }
        };
      }
      for (const btn of inspectorEl.querySelectorAll("[data-mem-detach]")) {
        btn.onclick = async () => {
          const r = ringDegForZoom(ctx.getMap?.());
          const res = await extractMemberFromGroup(freshTok.id, btn.dataset.memDetach, { offsetLng: r, offsetLat: r * 0.35 }, mapId);
          if (!res) return;
          if (res.dissolved) {
            ui.notifications?.info?.("В группе остался один участник — группа распущена на отдельные фишки.");
            closeInspector();
          } else {
            const next = getMapSlice("tokens", mapId).find(t => t.id === freshTok.id);
            if (next) showToken(next);
            else closeInspector();
          }
        };
      }
      for (const btn of inspectorEl.querySelectorAll("[data-mem-del]")) {
        btn.onclick = async () => {
          const raw = (freshTok.members ?? []).filter(x => x.id !== btn.dataset.memDel);
          if (raw.length === 0) {
            await deleteToken(freshTok.id, mapId);
            closeInspector();
          } else if (raw.length === 1) {
            await updateGroupMeta(freshTok.id, { members: raw }, mapId);
            await ungroupToken(freshTok.id, { ringDeg: 0 }, mapId);
            closeInspector();
          } else {
            const updated = await updateGroupMeta(freshTok.id, { members: raw }, mapId);
            if (updated) showToken(updated);
          }
        };
      }
      inspectorEl.querySelector("[data-grp-add]")?.addEventListener("click", () => openAddMemberModal(freshTok));
      inspectorEl.querySelector("[data-grp-edit]")?.addEventListener("click", () => openEditGroupModal(freshTok));
      inspectorEl.querySelector("[data-tk-patrol]")?.addEventListener("click", () => openPatrolModal(freshTok));
      inspectorEl.querySelector("[data-grp-battle]")?.addEventListener("click", () => game.vedmak?.army?.battle?.(unitActors));
      inspectorEl.querySelector("[data-tk-forage]")?.addEventListener("click", () => {
        const ownedChar = members.find(m => m.actor?.type === "character" && m.actor.isOwner)?.actor ?? null;
        game.vedmak?.continent?.openMapForageDialog?.({
          lng: Number(freshTok.lng),
          lat: Number(freshTok.lat),
          realmId: tokRealm?.id || "",
          realmName: tokRealm?.ru || "",
          actor: ownedChar
        });
        ctx.closeCurtain?.();
      });
      inspectorEl.querySelector("[data-tk-hunt]")?.addEventListener("click", () => {
        const ownedChar = members.find(m => m.actor?.type === "character" && m.actor.isOwner)?.actor ?? null;
        const realmId = tokRealm?.id || "";
        const biomeKey = game.vedmak?.continent?.detectContinentBiome?.(Number(freshTok.lng), Number(freshTok.lat), realmId) || "";
        game.vedmak?.continent?.openMapHuntDialog?.({
          lng: Number(freshTok.lng),
          lat: Number(freshTok.lat),
          biomeKey,
          biome: biomeKey,
          realmId,
          realmName: tokRealm?.ru || "",
          placeName: "",
          actor: ownedChar
        });
        ctx.closeCurtain?.();
      });
      inspectorEl.querySelector("[data-tk-march]")?.addEventListener("click", () => {
        ctx.ruler?.startMarchFromToken?.(freshTok, { pace: unitActors.length ? "army" : null });
        closeInspector();
      });
      inspectorEl.querySelector("[data-tk-party]")?.addEventListener("click", async () => {
        const updated = await updateGroupMeta(freshTok.id, { party: !freshTok.party }, mapId);
        if (updated?.party) await syncTokenRealmMeta([updated.id], mapId);
        if (updated) showToken(updated);
      });
      inspectorEl.querySelector("[data-grp-ungroup]")?.addEventListener("click", async () => {
        const unpacked = await ungroupToken(freshTok.id, { ringDeg: ringDegForZoom(ctx.getMap?.()) }, mapId);
        clearTokenSelection();
        closeInspector();
        ui.notifications?.info?.(`Группа «${freshTok.name}» разделена на ${unpacked.length} фишек.`);
      });
      inspectorEl.querySelector("[data-tk-del]")?.addEventListener("click", async () => {
        await deleteToken(freshTok.id, mapId);
        clearTokenSelection();
        closeInspector();
      });
      return;
    }

    const actor = tok.actor ?? (freshTok.actorUuid ? fromUuidSync(freshTok.actorUuid) : null);
    const name = actor?.name || freshTok.name || "Фишка";
    const img = actor?.img || freshTok.img || "icons/svg/mystery-man.svg";
    const kind = actor?.type || freshTok.kind || "character";
    const otherTokens = getMapSlice("tokens", mapId).filter(t => t.id !== freshTok.id);

    // MAP-3: численность, казну и прочие цифры чужого войска или владения игрок без прав OBSERVER не видит.
    const canSeeActor = canObserveActor(actor);
    let extraSection = "";
    if (actor?.type === "unit" && canSeeActor) {
      const s = actor.system ?? {};
      extraSection = `
        <div class="vm-section">
          <div class="vm-section-title">Воинский отряд</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Численность</small><b>${s.soldiers ?? 0}</b></div>
            <div class="vm-settlement-cell"><small>Боевой дух</small><b>${s.morale ?? 0}</b></div>
            <div class="vm-settlement-cell"><small>Выучка</small><b>${s.training ?? 0}</b></div>
            <div class="vm-settlement-cell"><small>Оружие / Броня</small><b>${s.weapons ?? 0} / ${s.armor ?? 0}</b></div>
          </div>
          <div class="vm-link-row">
            ${isGM() ? `<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и воинский марш этого отряда по линейке (24 км/дн)"><i class="fa-solid fa-route"></i> Марш по линейке</button>` : ""}
            ${game.vedmak?.army?.battle ? `<button type="button" class="vm-btn gold" data-tk-battle><i class="fa-solid fa-shield-halved"></i> Открыть битву армий</button>` : ""}
          </div>
        </div>
      `;
    } else if (actor?.type === "settlement" && canSeeActor) {
      const s = actor.system ?? {};
      extraSection = `
        <div class="vm-section">
          <div class="vm-section-title">Владение на карте</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Семьи</small><b>${s.families ?? 0}</b></div>
            <div class="vm-settlement-cell"><small>Одобрение</small><b>${s.approval ?? 0} / 10</b></div>
            <div class="vm-settlement-cell"><small>Казна</small><b>${s.wealth ?? 0}</b></div>
            <div class="vm-settlement-cell"><small>Контроль</small><b>${s.control ?? 0}</b></div>
          </div>
          <div class="vm-link-row">
            ${game.vedmak?.council?.open ? `<button type="button" class="vm-btn" data-tk-council><i class="fa-solid fa-crown"></i> Совет правителя</button>` : ""}
            ${isGM() && game.vedmak?.settlement?.askWeek ? `<button type="button" class="vm-btn" data-tk-week><i class="fa-solid fa-calendar-check"></i> Неделя прошла</button>` : ""}
          </div>
        </div>
      `;
    }
    inspectorEl.innerHTML = `
      <div class="vm-ins-head">
        <div class="vm-ins-thumb"><img src="${escHtml(img)}" alt="" style="border-radius:50%;object-fit:cover"></div>
        <div class="vm-ins-title">
          <h3>${escHtml(name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${escHtml(kind)}</span>
            ${tokRealm ? `<span class="vm-badge">${escHtml(tokRealm.ru)}</span>` : ""}
            ${freshTok.party ? `<span class="vm-badge">Отряд</span>` : ""}
            ${freshTok.gmOnly ? `<span class="vm-badge gm">Только ведущему</span>` : ""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${extraSection}
        <div class="vm-link-row">
          ${canSeeActor ? `<button type="button" class="vm-btn gold" data-tk-open><i class="fa-solid fa-id-card"></i> Открыть лист актёра</button>` : ""}
          ${isGM() && !actor && kind === "unit" ? `<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и воинский марш по линейке (24 км/дн)"><i class="fa-solid fa-route"></i> Марш по линейке</button>` : ""}
          ${isGM() && freshTok.party && kind !== "unit" ? `<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и поход по линейке от этой фишки"><i class="fa-solid fa-route"></i> Поход по линейке</button>` : ""}
          ${(freshTok.party || kind === "character") && game.vedmak?.continent?.openMapForageDialog ? `<button type="button" class="vm-btn gold" data-tk-forage><i class="fa-solid fa-leaf"></i> Искать травы</button>` : ""}
          ${(freshTok.party || kind === "character") && canOpenMapHunt() ? `<button type="button" class="vm-btn gold" data-tk-hunt title="Охота и рыбалка («Путь охотника») в этой местности"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>` : ""}
          ${isGM() && otherTokens.length ? `<button type="button" class="vm-btn gold" data-tk-group title="Объединить эту фишку с другими фишками карты в группу"><i class="fa-solid fa-object-group"></i> В группу…</button>` : ""}
          ${isGM() ? `<button type="button" class="vm-btn" data-tk-patrol title="Автоматический маршрут патруля или каравана по календарю"><i class="fa-solid fa-arrows-spin"></i> ${freshTok.patrol?.enabled ? "Патруль (вкл)" : "Патруль…"}</button>` : ""}
          ${isGM() ? `<button type="button" class="vm-btn" data-tk-party><i class="fa-solid fa-flag"></i> ${freshTok.party ? "Убрать из отряда" : "В отряд"}</button>` : ""}
          ${isGM() ? `<button type="button" class="vm-btn" data-tk-gm><i class="fa-solid ${freshTok.gmOnly ? "fa-eye" : "fa-eye-slash"}"></i> ${freshTok.gmOnly ? "Показать игрокам" : "Скрыть"}</button>` : ""}
          ${isGM() ? `<button type="button" class="vm-btn danger" data-tk-del><i class="fa-solid fa-trash"></i> Убрать с карты</button>` : ""}
        </div>
      </div>
    `;
    inspectorEl.classList.add("show");
    inspectorEl.querySelector("[data-ins-close]").onclick = closeInspector;
    inspectorEl.querySelector("[data-tk-open]")?.addEventListener("click", () => actor?.sheet?.render({ force: true }));
    inspectorEl.querySelector("[data-tk-battle]")?.addEventListener("click", () => game.vedmak?.army?.battle?.([actor]));
    inspectorEl.querySelector("[data-tk-council]")?.addEventListener("click", () => game.vedmak?.council?.open?.());
    inspectorEl.querySelector("[data-tk-week]")?.addEventListener("click", async () => {
      if (!actor) return;
      await game.vedmak?.settlement?.askWeek?.(actor);
      showToken({ ...freshTok, actor });
    });
    inspectorEl.querySelector("[data-tk-forage]")?.addEventListener("click", () => {
      game.vedmak?.continent?.openMapForageDialog?.({
        lng: Number(freshTok.lng),
        lat: Number(freshTok.lat),
        realmId: tokRealm?.id || "",
        realmName: tokRealm?.ru || "",
        actor: actor?.type === "character" && actor.isOwner ? actor : null
      });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-tk-hunt]")?.addEventListener("click", () => {
      const realmId = tokRealm?.id || "";
      const biomeKey = game.vedmak?.continent?.detectContinentBiome?.(Number(freshTok.lng), Number(freshTok.lat), realmId) || "";
      game.vedmak?.continent?.openMapHuntDialog?.({
        lng: Number(freshTok.lng),
        lat: Number(freshTok.lat),
        biomeKey,
        biome: biomeKey,
        realmId,
        realmName: tokRealm?.ru || "",
        placeName: "",
        actor: actor?.type === "character" && actor.isOwner ? actor : null
      });
      ctx.closeCurtain?.();
    });
    inspectorEl.querySelector("[data-tk-march]")?.addEventListener("click", () => {
      ctx.ruler?.startMarchFromToken?.(freshTok, { pace: kind === "unit" ? "army" : null });
      closeInspector();
    });
    inspectorEl.querySelector("[data-tk-group]")?.addEventListener("click", () => openJoinGroupModal(freshTok));
    inspectorEl.querySelector("[data-tk-patrol]")?.addEventListener("click", () => openPatrolModal(freshTok));
    inspectorEl.querySelector("[data-tk-party]")?.addEventListener("click", async () => {
      const nextParty = !freshTok.party;
      await upsertToken({ ...freshTok, party: nextParty }, mapId);
      await syncTokenRealmMeta([freshTok.id], mapId);
      showToken({ ...freshTok, party: nextParty });
    });
    inspectorEl.querySelector("[data-tk-gm]")?.addEventListener("click", async () => {
      await upsertToken({ ...freshTok, gmOnly: !freshTok.gmOnly }, mapId);
      showToken({ ...freshTok, gmOnly: !freshTok.gmOnly });
    });
    inspectorEl.querySelector("[data-tk-del]")?.addEventListener("click", async () => {
      await deleteToken(freshTok.id, mapId);
      closeInspector();
    });
  }

  function openCreateGroupModal(tokenIds) {
    const mapId = ctx.mapId();
    const all = getMapSlice("tokens", mapId);
    const idSet = new Set(tokenIds ?? []);
    const picked = all.filter(t => idSet.has(t.id));
    if (picked.length < 2) return;
    const defaultName = suggestGroupName(picked);
    const existingGrp = picked.find(t => t.isGroup);
    const initColor = existingGrp?.color || "#cfb074";
    const initParty = picked.some(t => t.party) || picked.every(t => t.kind === "character");

    const body = `
      <div class="vm-field">
        <label>Название группы (отряда / каравана / войска)</label>
        <input type="text" name="name" value="${escHtml(defaultName)}" placeholder="Отряд Геральта">
      </div>
      <div class="vm-field">
        <label>Цвет оправы медальона группы</label>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <input type="color" name="color" value="${escHtml(initColor)}" style="width:42px;height:30px;padding:1px">
          ${QUICK_BORDER_SWATCHES.slice(0, 8).map(([hex, label]) => `<button type="button" class="vm-swatch" data-grp-sw="${hex}" title="${escHtml(label)}" style="background:${hex}"></button>`).join("")}
        </div>
      </div>
      <div class="vm-field">
        <label>Состав (${picked.length} шт. будет объединено в одну фишку)</label>
        <div style="display:flex;flex-wrap:wrap;gap:5px">
          ${picked.map(t => `<span class="vm-badge">${escHtml(t.name)}</span>`).join("")}
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="party" ${initParty ? "checked" : ""}> Считать отрядом игроков (работает с линейкой «Поход отряда», туманом войны и сменой региона)</label>
    `;
    openModal(existingGrp ? `Добавить в группу «${existingGrp.name}»` : "Объединить фишки в группу", body, (root, done) => {
      const cInp = root.querySelector('[name="color"]');
      for (const sw of root.querySelectorAll("[data-grp-sw]")) sw.onclick = () => { cInp.value = sw.dataset.grpSw; };
      root.querySelector("[data-m-save]").innerHTML = `<i class="fa-solid fa-object-group"></i> Объединить`;
      root.querySelector("[data-m-save]").onclick = async () => {
        const name = root.querySelector('[name="name"]').value.trim() || defaultName;
        const color = cInp.value || "#cfb074";
        const party = !!root.querySelector('[name="party"]').checked;
        const grp = await groupTokens(tokenIds, { name, color, party }, mapId);
        if (grp?.id) await syncTokenRealmMeta([grp.id], mapId);
        done();
        if (grp) {
          setSelectedTokenIds([grp.id]);
          showToken(grp);
          ui.notifications?.info?.(`Создана группа «${grp.name}» (${grp.members.length} уч.).`);
        }
      };
    });
  }

  function openEditGroupModal(grp) {
    const mapId = ctx.mapId();
    const body = `
      <div class="vm-field">
        <label>Название группы</label>
        <input type="text" name="name" value="${escHtml(grp.name || "Группа")}">
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Цвет оправы</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <input type="color" name="color" value="${escHtml(grp.color || "#cfb074")}" style="width:42px;height:30px;padding:1px">
            ${QUICK_BORDER_SWATCHES.slice(0, 6).map(([hex, label]) => `<button type="button" class="vm-swatch" data-grp-sw="${hex}" title="${escHtml(label)}" style="background:${hex}"></button>`).join("")}
          </div>
        </div>
        <div class="vm-field">
          <label>Своя иконка / герб (пусто = мозаика портретов)</label>
          <input type="text" name="img" value="${escHtml(grp.img || "")}" placeholder="необязательно">
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="party" ${grp.party ? "checked" : ""}> Отряд игроков (поход, туман, регион)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${grp.gmOnly ? "checked" : ""}> Скрыть всю группу от игроков</label>
    `;
    openModal(`Настройки группы: ${grp.name}`, body, (root, done) => {
      const cInp = root.querySelector('[name="color"]');
      for (const sw of root.querySelectorAll("[data-grp-sw]")) sw.onclick = () => { cInp.value = sw.dataset.grpSw; };
      root.querySelector("[data-m-save]").onclick = async () => {
        const updated = await updateGroupMeta(grp.id, {
          name: root.querySelector('[name="name"]').value.trim() || grp.name,
          color: cInp.value || "#cfb074",
          img: root.querySelector('[name="img"]').value.trim(),
          party: !!root.querySelector('[name="party"]').checked,
          gmOnly: !!root.querySelector('[name="gmOnly"]').checked
        }, mapId);
        done();
        if (updated) showToken(updated);
      };
    });
  }

  function openAddMemberModal(grp) {
    const mapId = ctx.mapId();
    const loose = getMapSlice("tokens", mapId).filter(t => t.id !== grp.id);
    const existingUuids = new Set((grp.members ?? []).map(m => m.actorUuid).filter(Boolean));
    const actors = [...(game.actors ?? [])]
      .filter(a => !existingUuids.has(a.uuid))
      .sort((a, b) => a.name.localeCompare(b.name, "ru"));
    const body = `
      ${loose.length ? `
        <div class="vm-field">
          <label>Присоединить существующую фишку с карты</label>
          <select name="tokenId">
            <option value="">— выбрать фишку на карте —</option>
            ${loose.map(t => `<option value="${escHtml(t.id)}">${escHtml(t.name)}${t.isGroup ? ` (группа, ${t.members?.length ?? 0})` : ""}</option>`).join("")}
          </select>
        </div>
      ` : ""}
      <div class="vm-field">
        <label>${loose.length ? "Или добавить нового актёра из мира" : "Добавить актёра из мира"}</label>
        <select name="actorUuid">
          <option value="">— выбрать актёра —</option>
          ${actors.map(a => `<option value="${escHtml(a.uuid)}">[${escHtml(a.type)}] ${escHtml(a.name)}</option>`).join("")}
        </select>
      </div>
    `;
    openModal(`Добавить в «${grp.name}»`, body, (root, done) => {
      root.querySelector("[data-m-save]").innerHTML = `<i class="fa-solid fa-user-plus"></i> Добавить`;
      root.querySelector("[data-m-save]").onclick = async () => {
        const tokenId = root.querySelector('[name="tokenId"]')?.value || "";
        const actorUuid = root.querySelector('[name="actorUuid"]')?.value || "";
        let updated = null;
        if (tokenId) {
          updated = await addMemberToGroup(grp.id, { tokenId }, mapId);
        } else if (actorUuid) {
          const actor = await fromUuid(actorUuid);
          if (actor) {
            updated = await addMemberToGroup(grp.id, {
              member: {
                actorUuid: actor.uuid,
                name: actor.name,
                img: actor.img,
                kind: actor.type,
                party: actor.type === "character" && actor.hasPlayerOwner,
                gmOnly: actor.type === "monster"
              }
            }, mapId);
          }
        }
        done();
        if (updated) showToken(updated);
      };
    });
  }

  function openJoinGroupModal(tok) {
    const mapId = ctx.mapId();
    const others = getMapSlice("tokens", mapId).filter(t => t.id !== tok.id);
    if (!others.length) return;
    const body = `
      <div class="vm-field">
        <label>Выберите фишки или существующую группу для объединения с «${escHtml(tok.name)}»</label>
        <div class="vm-grp-roster" style="max-height:220px;overflow-y:auto">
          ${others.map(t => `
            <label class="vm-check" style="padding:5px 7px;background:rgba(255,255,255,0.03);border-radius:4px">
              <input type="checkbox" name="pickId" value="${escHtml(t.id)}">
              <span>${escHtml(t.name)}${t.isGroup ? ` (группа · ${t.members?.length ?? 0})` : ""}</span>
            </label>
          `).join("")}
        </div>
      </div>
    `;
    openModal(`Объединить «${tok.name}» в группу`, body, (root, done) => {
      root.querySelector("[data-m-save]").innerHTML = `<i class="fa-solid fa-object-group"></i> Далее`;
      root.querySelector("[data-m-save]").onclick = () => {
        const ids = [tok.id, ...[...root.querySelectorAll('input[name="pickId"]:checked')].map(x => x.value)];
        if (ids.length < 2) {
          ui.notifications?.warn?.("Отметьте хотя бы одну фишку для объединения.");
          return;
        }
        done();
        openCreateGroupModal(ids);
      };
    });
  }

  function openTokenPickerModal({ lng = 0, lat = 0 } = {}) {
    const actors = [...(game.actors ?? [])].sort((a, b) => a.name.localeCompare(b.name, "ru"));
    if (!actors.length) {
      ui.notifications?.warn?.("В мире пока нет актёров для размещения на карте.");
      return;
    }
    const body = `
      <div class="vm-field">
        <label>Выберите актёра (персонаж, поселение, отряд/армия, чудовище)</label>
        <select name="actorUuid">
          ${actors.map(a => `<option value="${escHtml(a.uuid)}">[${escHtml(a.type)}] ${escHtml(a.name)}</option>`).join("")}
        </select>
      </div>
      <label class="vm-check"><input type="checkbox" name="party"> Отметить значком отряда игроков</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly"> Скрыть фишку от игроков (только ведущему)</label>
    `;
    openModal("Разместить фишку актёра на карте", body, (root, done) => {
      root.querySelector("[data-m-save]").onclick = async () => {
        const uuid = root.querySelector('[name="actorUuid"]').value;
        const actor = await fromUuid(uuid);
        if (!actor) return;
        const created = await upsertToken({
          actorUuid: actor.uuid,
          name: actor.name,
          img: actor.img,
          kind: actor.type,
          lng: Number(lng),
          lat: Number(lat),
          party: !!root.querySelector('[name="party"]').checked,
          gmOnly: !!root.querySelector('[name="gmOnly"]').checked
        }, ctx.mapId());
        if (created?.id) await syncTokenRealmMeta([created.id], ctx.mapId());
        done();
      };
    });
  }

  /** Модальное окно настройки маршрута патруля / каравана (движется по дням календаря). */
  function openPatrolModal(tok) {
    const mapId = ctx.mapId();
    const places = getAllVisiblePlaces(mapId)
      .filter(p => !p.personal && Number.isFinite(Number(p.lng)) && Number.isFinite(Number(p.lat)))
      .sort((a, b) => a.ru.localeCompare(b.ru, "ru"));
    const cur = tok.patrol ?? null;
    const placeOpts = (selLabel = "") => [
      `<option value="">— не выбрано —</option>`,
      `<option value="__cur__" ${selLabel === "Текущая позиция" ? "selected" : ""}>Текущая позиция (${Number(tok.lng).toFixed(2)}, ${Number(tok.lat).toFixed(2)})</option>`,
      ...places.map(p => `<option value="${escHtml(p.id)}" ${p.ru === selLabel ? "selected" : ""}>${escHtml(p.ru)}</option>`)
    ].join("");
    const p0 = cur?.points?.[0]?.label ?? "Текущая позиция";
    const p1 = cur?.points?.[1]?.label ?? "";
    const p2 = cur?.points?.[2]?.label ?? "";
    const body = `
      <p style="font-size:12px;color:var(--vm-dim);margin:0 0 8px">Фишка будет автоматически продвигаться вдоль маршрута при смене дней в календаре (или по кнопке «Патрули +1 дн.»).</p>
      <div class="vm-field"><label>Точка 1 (старт)</label><select name="wp0">${placeOpts(p0)}</select></div>
      <div class="vm-field"><label>Точка 2 (цель)</label><select name="wp1">${placeOpts(p1)}</select></div>
      <div class="vm-field"><label>Точка 3 (необязательно)</label><select name="wp2">${placeOpts(p2)}</select></div>
      <div class="vm-row2">
        <div class="vm-field"><label>Скорость (км/день)</label><input type="number" name="speed" min="5" max="300" value="${Number(cur?.speedKmDay || 28)}"></div>
        <div class="vm-field"><label>Режим</label>
          <select name="mode">
            <option value="bounce" ${(cur?.mode || "bounce") === "bounce" ? "selected" : ""}>Туда-обратно</option>
            <option value="loop" ${cur?.mode === "loop" ? "selected" : ""}>По кругу</option>
          </select>
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="enabled" ${cur ? (cur.enabled ? "checked" : "") : "checked"}> Включить автодвижение по календарю</label>
    `;
    openModal(`Патруль / караван: ${tok.name}`, body, (root, done) => {
      root.querySelector("[data-m-save]").onclick = async () => {
        const resolveWp = val => {
          if (!val) return null;
          if (val === "__cur__") return { lng: Number(tok.lng), lat: Number(tok.lat), label: "Текущая позиция" };
          const pl = places.find(p => p.id === val);
          return pl ? { lng: Number(pl.lng), lat: Number(pl.lat), label: pl.ru } : null;
        };
        const enabled = !!root.querySelector('[name="enabled"]').checked;
        const pts = ["wp0", "wp1", "wp2"].map(n => resolveWp(root.querySelector(`[name="${n}"]`)?.value)).filter(Boolean);
        if (pts.length < 2) {
          await setTokenPatrol(tok.id, null, mapId);
          done();
          const fresh = getMapSlice("tokens", mapId).find(t => t.id === tok.id);
          if (fresh) showToken(fresh);
          ui.notifications?.info?.("Патруль отключён.");
          return;
        }
        const saved = await setTokenPatrol(tok.id, {
          ...(cur || {}),
          enabled,
          speedKmDay: Number(root.querySelector('[name="speed"]')?.value) || 28,
          mode: root.querySelector('[name="mode"]')?.value || "bounce",
          points: pts
        }, mapId);
        done();
        if (saved) showToken(saved);
        ui.notifications?.info?.(
          enabled
            ? `Маршрут патруля для «${tok.name}» сохранён (${pts.length} точки).`
            : `Патруль «${tok.name}» приостановлен (точки маршрута сохранены).`
        );
      };
    });
  }

  Object.assign(ins, { showToken, openCreateGroupModal, openEditGroupModal, openAddMemberModal, openJoinGroupModal, openTokenPickerModal, openPatrolModal });
}
