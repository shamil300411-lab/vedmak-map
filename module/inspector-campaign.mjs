/**
 * inspector-campaign.mjs — часть инспектора карты (inspector.mjs). Кампания целиком: туман войны и экспорт/импорт состояния карты.
 */

import {
  escHtml, getFogState, setFogState, exportCampaignState, importCampaignState, readAutoBackup, restoreFromAutoBackup,
  writeCampaignBackupNow
} from "./store.mjs";

/** Добавить в общий объект инспектора ins функции этой части (их зовут ядро и другие части). */
export function installCampaign(ins) {
  const { ctx, openModal } = ins;

  function openFogModal() {
    const mapId = ctx.mapId();
    const st = getFogState(mapId);
    const body = `
      <label class="vm-check"><input type="checkbox" name="enabled" ${st.enabled ? "checked" : ""}> Включить Туман войны (неизведанные земли)</label>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Начальная маска тумана</label>
          <select name="preset">
            <option value="east_south" ${st.preset === "east_south" ? "selected" : ""}>Скрыть Корат, Зерриканию, Хакланд и Офир</option>
            <option value="all" ${st.preset === "all" ? "selected" : ""}>Скрыть весь Континент (чистая разведка)</option>
          </select>
        </div>
        <div class="vm-field">
          <label>Радиус кисти ГМ (км)</label>
          <input type="number" name="brushRadiusKm" min="30" max="800" value="${Number(st.brushRadiusKm || 160)}">
        </div>
      </div>
      <div class="vm-row2">
        <label class="vm-check"><input type="checkbox" name="autoParty" ${st.autoParty !== false ? "checked" : ""}> Автооткрытие вокруг отряда игроков</label>
        <div class="vm-field">
          <label>Обзор отряда (км)</label>
          <input type="number" name="partyRadiusKm" min="30" max="500" value="${Number(st.partyRadiusKm || 150)}">
        </div>
      </div>
      <div class="vm-link-row">
        <button type="button" class="vm-btn gold" data-fg-rev><i class="fa-solid fa-sun"></i> Кисть: Открывать земли</button>
        <button type="button" class="vm-btn" data-fg-hid><i class="fa-solid fa-cloud"></i> Кисть: Скрывать туманом</button>
        <button type="button" class="vm-btn danger" data-fg-clr><i class="fa-solid fa-eraser"></i> Сбросить мазки (${(st.circles ?? []).length})</button>
      </div>
    `;
    openModal("Туман войны и разведка земель", body, (root, done) => {
      const readPatch = () => ({
        enabled: !!root.querySelector('[name="enabled"]').checked,
        preset: root.querySelector('[name="preset"]').value,
        brushRadiusKm: Number(root.querySelector('[name="brushRadiusKm"]').value || 160),
        autoParty: !!root.querySelector('[name="autoParty"]').checked,
        partyRadiusKm: Number(root.querySelector('[name="partyRadiusKm"]').value || 150)
      });
      root.querySelector("[data-fg-rev]").onclick = async () => {
        await setFogState({ ...readPatch(), enabled: true }, mapId);
        done();
        ctx.setMode?.("fog-reveal");
      };
      root.querySelector("[data-fg-hid]").onclick = async () => {
        await setFogState({ ...readPatch(), enabled: true }, mapId);
        done();
        ctx.setMode?.("fog-hide");
      };
      root.querySelector("[data-fg-clr]").onclick = async () => {
        await setFogState({ ...readPatch(), circles: [] }, mapId);
        done();
        ui.notifications?.info?.("Ручные мазки тумана сброшены.");
      };
      root.querySelector("[data-m-save]").onclick = async () => {
        await setFogState(readPatch(), mapId);
        done();
      };
    });
  }

  async function openExportImportModal() {
    const mapId = ctx.mapId();
    const snap = JSON.stringify(exportCampaignState(mapId), null, 2);
    const autoBak = await readAutoBackup(mapId);
    const bakDate = autoBak?.exportedAt ? new Date(autoBak.exportedAt).toLocaleString("ru-RU") : "пока нет";
    const body = `
      <div class="vm-backup-banner">
        <i class="fa-solid fa-shield-halved"></i>
        <div>
          <b>Сохранность при обновлении модуля:</b> все правки (поселения, границы, дороги, реки, лес, группы фишек, угрозы, летопись) хранятся в базе мира Foundry и автоматически дублируются в <code>worlds/${escHtml(game.world?.id || "world")}/vedmak-map-backup.json</code>.
          <div style="margin-top:3px;color:var(--vm-dim)">Последняя автокопия: <b>${escHtml(bakDate)}</b></div>
        </div>
      </div>
      <div class="vm-field">
        <label>Полный снимок данных кампании (JSON)</label>
        <textarea name="json" rows="10" style="font-family:monospace;font-size:11px">${escHtml(snap)}</textarea>
      </div>
      <div class="vm-link-row">
        <button type="button" class="vm-btn" data-exp-dl><i class="fa-solid fa-download"></i> Скачать .json</button>
        <label class="vm-btn" style="cursor:pointer"><i class="fa-solid fa-upload"></i> Загрузить файл<input type="file" accept=".json" data-exp-file style="display:none"></label>
        <button type="button" class="vm-btn" data-exp-snap><i class="fa-solid fa-floppy-disk"></i> Обновить автокопию</button>
        ${autoBak ? `<button type="button" class="vm-btn gold" data-exp-restore><i class="fa-solid fa-clock-rotate-left"></i> Восстановить из автокопии</button>` : ""}
      </div>
    `;
    openModal("Сохранность, экспорт и импорт кампании", body, (root, done) => {
      const ta = root.querySelector('[name="json"]');
      root.querySelector("[data-m-save]").innerHTML = `<i class="fa-solid fa-file-import"></i> Импортировать JSON`;
      root.querySelector("[data-exp-dl]").onclick = () => {
        const blob = new Blob([ta.value], { type: "application/json;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `vedmak-map-${mapId}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1500);
      };
      root.querySelector("[data-exp-file]").onchange = async e => {
        const f = e.target.files?.[0];
        if (!f) return;
        ta.value = await f.text();
      };
      root.querySelector("[data-exp-snap]")?.addEventListener("click", async () => {
        await writeCampaignBackupNow(mapId);
        ui.notifications?.info?.("Автокопия данных карты обновлена в папке мира.");
      });
      root.querySelector("[data-exp-restore]")?.addEventListener("click", async () => {
        const ok = await restoreFromAutoBackup(mapId);
        if (ok) done();
      });
      root.querySelector("[data-m-save]").onclick = async () => {
        try {
          await importCampaignState(ta.value, mapId);
          done();
          ui.notifications?.info?.("Данные карты кампании успешно импортированы.");
        } catch (err) {
          ui.notifications?.error?.(`Ошибка импорта: ${err.message}`);
        }
      };
    });
  }

  Object.assign(ins, { openFogModal, openExportImportModal });
}
