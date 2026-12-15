/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{T as S,U as d}from"./chunk-YQTYWJQ6.mjs";import{C as f,D as y,E as k,G as g,H as h}from"./chunk-TDE4ZZEA.mjs";import{r as u}from"./chunk-7YKKMSQA.mjs";import{a as o}from"./chunk-PJL4UZ3E.mjs";function R(p){let{ctx:r,openModal:b}=p;function w(){let e=r.mapId(),l=S(e),c=`
      <label class="vm-check"><input type="checkbox" name="enabled" ${l.enabled?"checked":""}> Включить Туман войны (неизведанные земли)</label>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Начальная маска тумана</label>
          <select name="preset">
            <option value="east_south" ${l.preset==="east_south"?"selected":""}>Скрыть Корат, Зерриканию, Хакланд и Офир</option>
            <option value="all" ${l.preset==="all"?"selected":""}>Скрыть весь Континент (чистая разведка)</option>
          </select>
        </div>
        <div class="vm-field">
          <label>Радиус кисти ГМ (км)</label>
          <input type="number" name="brushRadiusKm" min="30" max="800" value="${Number(l.brushRadiusKm||160)}">
        </div>
      </div>
      <div class="vm-row2">
        <label class="vm-check"><input type="checkbox" name="autoParty" ${l.autoParty!==!1?"checked":""}> Автооткрытие вокруг отряда игроков</label>
        <div class="vm-field">
          <label>Обзор отряда (км)</label>
          <input type="number" name="partyRadiusKm" min="30" max="500" value="${Number(l.partyRadiusKm||150)}">
        </div>
      </div>
      <div class="vm-link-row">
        <button type="button" class="vm-btn gold" data-fg-rev><i class="fa-solid fa-sun"></i> Кисть: Открывать земли</button>
        <button type="button" class="vm-btn" data-fg-hid><i class="fa-solid fa-cloud"></i> Кисть: Скрывать туманом</button>
        <button type="button" class="vm-btn danger" data-fg-clr><i class="fa-solid fa-eraser"></i> Сбросить мазки (${(l.circles??[]).length})</button>
      </div>
    `;b("Туман войны и разведка земель",c,(t,i)=>{let a=o(()=>({enabled:!!t.querySelector('[name="enabled"]').checked,preset:t.querySelector('[name="preset"]').value,brushRadiusKm:Number(t.querySelector('[name="brushRadiusKm"]').value||160),autoParty:!!t.querySelector('[name="autoParty"]').checked,partyRadiusKm:Number(t.querySelector('[name="partyRadiusKm"]').value||150)}),"readPatch");t.querySelector("[data-fg-rev]").onclick=async()=>{await d({...a(),enabled:!0},e),i(),r.setMode?.("fog-reveal")},t.querySelector("[data-fg-hid]").onclick=async()=>{await d({...a(),enabled:!0},e),i(),r.setMode?.("fog-hide")},t.querySelector("[data-fg-clr]").onclick=async()=>{await d({...a(),circles:[]},e),i(),ui.notifications?.info?.("Ручные мазки тумана сброшены.")},t.querySelector("[data-m-save]").onclick=async()=>{await d(a(),e),i()}})}o(w,"openFogModal");async function x(){let e=r.mapId(),l=JSON.stringify(f(e),null,2),c=await k(e),t=c?.exportedAt?new Date(c.exportedAt).toLocaleString("ru-RU"):"пока нет",i=`
      <div class="vm-backup-banner">
        <i class="fa-solid fa-shield-halved"></i>
        <div>
          <b>Сохранность при обновлении модуля:</b> все правки (поселения, границы, дороги, реки, лес, группы фишек, угрозы, летопись) хранятся в базе мира Foundry и автоматически дублируются в <code>worlds/${u(game.world?.id||"world")}/vedmak-map-backup.json</code>.
          <div style="margin-top:3px;color:var(--vm-dim)">Последняя автокопия: <b>${u(t)}</b></div>
        </div>
      </div>
      <div class="vm-field">
        <label>Полный снимок данных кампании (JSON)</label>
        <textarea name="json" rows="10" style="font-family:monospace;font-size:11px">${u(l)}</textarea>
      </div>
      <div class="vm-link-row">
        <button type="button" class="vm-btn" data-exp-dl><i class="fa-solid fa-download"></i> Скачать .json</button>
        <label class="vm-btn" style="cursor:pointer"><i class="fa-solid fa-upload"></i> Загрузить файл<input type="file" accept=".json" data-exp-file style="display:none"></label>
        <button type="button" class="vm-btn" data-exp-snap><i class="fa-solid fa-floppy-disk"></i> Обновить автокопию</button>
        ${c?'<button type="button" class="vm-btn gold" data-exp-restore><i class="fa-solid fa-clock-rotate-left"></i> Восстановить из автокопии</button>':""}
      </div>
    `;b("Сохранность, экспорт и импорт кампании",i,(a,v)=>{let m=a.querySelector('[name="json"]');a.querySelector("[data-m-save]").innerHTML='<i class="fa-solid fa-file-import"></i> Импортировать JSON',a.querySelector("[data-exp-dl]").onclick=()=>{let n=new Blob([m.value],{type:"application/json;charset=utf-8"}),s=document.createElement("a");s.href=URL.createObjectURL(n),s.download=`vedmak-map-${e}.json`,s.click(),setTimeout(()=>URL.revokeObjectURL(s.href),1500)},a.querySelector("[data-exp-file]").onchange=async n=>{let s=n.target.files?.[0];s&&(m.value=await s.text())},a.querySelector("[data-exp-snap]")?.addEventListener("click",async()=>{await y(e),ui.notifications?.info?.("Автокопия данных карты обновлена в папке мира.")}),a.querySelector("[data-exp-restore]")?.addEventListener("click",async()=>{await g(e)&&v()}),a.querySelector("[data-m-save]").onclick=async()=>{try{await h(m.value,e),v(),ui.notifications?.info?.("Данные карты кампании успешно импортированы.")}catch(n){ui.notifications?.error?.(`Ошибка импорта: ${n.message}`)}}})}o(x,"openExportImportModal"),Object.assign(p,{openFogModal:w,openExportImportModal:x})}o(R,"installCampaign");export{R as installCampaign};
