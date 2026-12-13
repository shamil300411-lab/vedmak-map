/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{a as z}from"./chunk-K65C6PN5.mjs";import{a as g}from"./chunk-POMXDNEP.mjs";import"./chunk-VZSWLDCN.mjs";import{A as j,x as I,y as M,z as q}from"./chunk-3YSYYRO2.mjs";import"./chunk-YNVEWDTV.mjs";import{a as w,l as p,r as e,t as h}from"./chunk-LMMPBSUV.mjs";import{a as m}from"./chunk-PJL4UZ3E.mjs";function D($){let{inspectorEl:i,ctx:r,closeInspector:f,openModal:x}=$;async function C(t){let s=Math.max(1,Math.min(5,Number(t.skulls)||3));if(game.vedmak?.contracts?.postContractNotice){await game.vedmak.contracts.postContractNotice({id:"",hazardId:t.id,title:t.name,status:"available",skulls:s,client:t.client||"Местный староста",reward:t.reward||"По уговору",location:t.threat?`Угроза: ${t.threat}`:"",summary:t.desc||"",haggled:!1},{mapId:r.mapId(),extraFlags:{[w]:{contractId:t.id}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`);return}let u="☠ ".repeat(s).trim(),d=g[t.category]??g.contract,v=game.vedmak?.continent?`
      <div style="margin-top:8px;padding-top:7px;border-top:1px solid #2e313a;display:flex;justify-content:flex-end">
        <button type="button" data-vedmak="haggleContract" style="padding:4px 10px;border-radius:4px;border:1px solid #cfb074;background:linear-gradient(180deg,#302a1f,#1e1a14);color:#f3dfb0;font-size:11.5px;cursor:pointer">
          <i class="fa-solid fa-coins"></i> Торговаться за награду
        </button>
      </div>
    `:"",l=`
      <div class="vm-chat-contract" style="background:#181a20;border:1px solid #cfb074;border-radius:5px;padding:10px 12px;color:#e8e2d5">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #3a3d46;padding-bottom:6px;margin-bottom:7px">
          <strong style="color:#e8c06c;letter-spacing:0.06em;text-transform:uppercase;font-size:13px">⚔ Ведьмачий заказ</strong>
          <span style="color:#d95338;font-size:12px" title="Опасность: ${s}/5">${u}</span>
        </div>
        <div style="font-size:15px;font-weight:700;color:#f4ecda;margin-bottom:4px">${e(t.name)}</div>
        <div style="font-size:11.5px;color:#a8a192;margin-bottom:6px">${e(d.label)} · Угроза: <b>${e(t.threat||"Опасная")}</b></div>
        ${t.desc?`<p style="margin:6px 0;font-size:12.5px;line-height:1.42;color:#dfd8c8;font-style:italic">«${e(t.desc)}»</p>`:""}
        <div style="display:flex;justify-content:space-between;gap:8px;margin-top:8px;padding-top:6px;border-top:1px dashed #383b44;font-size:12px">
          <span>Заказчик: <b>${e(t.client||"Местный староста")}</b></span>
          <span style="color:#e8c06c;font-weight:700">Награда: ${e(t.reward||"По уговору")}</span>
        </div>
        ${v}
      </div>
    `;await ChatMessage.create({content:l,speaker:{alias:"Доска объявлений"},flags:{[w]:{contractId:t.id},vedmak:{contract:{hazardId:t.id,mapId:r.mapId(),name:t.name,client:t.client||"Местный староста",reward:t.reward||"По уговору",skulls:s,haggled:!1}}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`)}m(C,"postContractToChat");function S(t){if(!t)return f();$.current={type:"hazard",id:t.id};let s=g[t.category]??g.monster,u=m(c=>c&&(p()||c.testUserPermission?.(game.user,"OBSERVER")!==!1)?c:null,"seen"),d=u(t.journalUuid?fromUuidSync(t.journalUuid):null),v=u(t.monsterUuid?fromUuidSync(t.monsterUuid):null),l=Math.max(1,Math.min(5,Number(t.skulls)||3)),b=(()=>{if(t.category!=="plague"||typeof game.vedmak?.diseases?.open!="function")return!1;try{return!!game.settings?.get?.("vedmak","medicsLedger")}catch{return!1}})();i.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${s.color}"><i class="fa-solid ${e(s.icon||"fa-skull")}" style="font-size:22px;color:${s.color}"></i></div>
        <div class="vm-ins-title">
          <h3>${e(t.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${e(s.label)}</span>
            <span class="vm-badge">Радиус ${t.radiusKm} км</span>
            <span class="vm-badge">${e(t.threat)} · ${"☠".repeat(l)}</span>
            ${t.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${t.reward||t.client?`
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Заказчик</small><b>${e(t.client||"Неизвестен")}</b></div>
            <div class="vm-settlement-cell"><small>Награда</small><b style="color:var(--vm-gold)">${e(t.reward||"По уговору")}</b></div>
          </div>
        `:""}
        ${p()&&v?`
          <div class="vm-section">
            <div class="vm-section-title">Бестиарий заказа</div>
            <div style="font-size:12.5px;color:var(--vm-silver)"><b>${e(v.name)}</b> ×${Number(t.monsterCount)||1}</div>
          </div>
        `:""}
        ${t.desc?`<div class="vm-section"><div class="vm-section-title">Слухи и доска объявлений</div><p class="vm-desc">${e(t.desc)}</p></div>`:""}
        ${p()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Заметки ведущего</div><div class="vm-gm-secret">${e(t.gmNotes)}</div></div>`:""}
        ${d||b?`
          <div class="vm-link-row">
            ${d?`<button type="button" class="vm-btn" data-hz-j><i class="fa-solid fa-book-open"></i> ${e(d.name)}</button>`:""}
            ${b?'<button type="button" class="vm-btn gold" data-hz-medics title="Открыть «Журнал медика» (болезни, диагностика и лечение)"><i class="fa-solid fa-kit-medical"></i> Журнал медика</button>':""}
          </div>
        `:""}
        ${p()?`
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-hz-chat><i class="fa-solid fa-scroll"></i> В чат</button>
            ${t.contractId&&game.vedmak?.contracts?.open?'<button type="button" class="vm-btn gold" data-hz-open-contract title="Открыть привязанный заказ на Доске заказов"><i class="fa-solid fa-clipboard-check"></i> Открыть заказ</button>':""}
            ${!t.contractId&&game.vedmak?.contracts?.upsertContractFromHazard?'<button type="button" class="vm-btn gold" data-hz-board title="Добавить или открыть этот заказ на Доске заказов кампании"><i class="fa-solid fa-clipboard-list"></i> На Доску заказов</button>':""}
            ${game.vedmak?.continent?.createMysteryFromContract?'<button type="button" class="vm-btn" data-hz-mystery title="Создать тайну с 3 уликами в окне «Расследования»"><i class="fa-solid fa-magnifying-glass"></i> В Расследования</button>':""}
            ${game.vedmak?.continent?.spawnContractEncounter?'<button type="button" class="vm-btn" data-hz-spawn title="Выставить чудовищ заказа на текущую боевую сцену"><i class="fa-solid fa-dragon"></i> На сцену</button>':""}
            <button type="button" class="vm-btn" data-hz-edit><i class="fa-solid fa-pen"></i> Изменить</button>
            <button type="button" class="vm-btn danger" data-hz-del><i class="fa-solid fa-trash"></i> Удалить</button>
          </div>
        `:""}
      </div>
    `,i.classList.add("show"),i.querySelector("[data-ins-close]").onclick=f,i.querySelector("[data-hz-j]")?.addEventListener("click",()=>d?.sheet?.render({force:!0})),i.querySelector("[data-hz-medics]")?.addEventListener("click",()=>{game.vedmak?.diseases?.open?.(),r.closeCurtain?.()}),i.querySelector("[data-hz-chat]")?.addEventListener("click",()=>C(t)),i.querySelector("[data-hz-open-contract]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:t.contractId}),r.closeCurtain?.()}),i.querySelector("[data-hz-board]")?.addEventListener("click",async()=>{let c=await game.vedmak?.contracts?.upsertContractFromHazard?.({...t,mapId:r.mapId()});c&&(await I({...t,contractId:c.id},r.mapId()),game.vedmak?.contracts?.open?.({contractId:c.id}))}),i.querySelector("[data-hz-mystery]")?.addEventListener("click",()=>game.vedmak?.continent?.createMysteryFromContract?.(t)),i.querySelector("[data-hz-spawn]")?.addEventListener("click",()=>game.vedmak?.continent?.spawnContractEncounter?.(t,{startCombat:!1})),i.querySelector("[data-hz-edit]")?.addEventListener("click",()=>N({hazard:t,lng:t.lng,lat:t.lat})),i.querySelector("[data-hz-del]")?.addEventListener("click",async()=>{await M(t.id,r.mapId()),f()})}m(S,"showHazard");function k(t){if(!t)return f();$.current={type:"chronicle",id:t.id},i.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb"><i class="fa-solid fa-feather-pointed" style="font-size:22px;color:var(--vm-gold)"></i></div>
        <div class="vm-ins-title">
          <h3>${e(t.title)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${e(t.dateLabel)}</span>
            ${t.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        <div class="vm-section"><div class="vm-section-title">Запись летописи</div><p class="vm-desc">${e(t.text||"—")}</p></div>
        ${p()?`
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-ch-edit><i class="fa-solid fa-pen"></i> Изменить</button>
            <button type="button" class="vm-btn danger" data-ch-del><i class="fa-solid fa-trash"></i> Удалить</button>
          </div>
        `:""}
      </div>
    `,i.classList.add("show"),i.querySelector("[data-ins-close]").onclick=f,i.querySelector("[data-ch-edit]")?.addEventListener("click",()=>L({ev:t,lng:t.lng,lat:t.lat})),i.querySelector("[data-ch-del]")?.addEventListener("click",async()=>{await j(t.id,r.mapId()),f()})}m(k,"showChronicle");async function N({hazard:t=null,lng:s=0,lat:u=0}={}){let d=[...game.journal??[]].sort((a,o)=>a.name.localeCompare(o.name,"ru")),v=[...game.actors??[]].filter(a=>a.type==="monster").map(a=>({uuid:a.uuid,label:`[Мир] ${a.name}`})),l=game.packs?.get?.("vedmak.bestiary");if(l&&(!l.index||l.index.size===0))try{await l.getIndex({fields:["type"]})}catch(a){console.warn("vedmak-map | bestiary getIndex:",a)}let b=[...l?.index??[]].map(a=>({uuid:a.uuid||`Compendium.vedmak.bestiary.Actor.${a._id}`,label:a.name})).sort((a,o)=>a.label.localeCompare(o.label,"ru")),c=[...v,...b],y=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название очага / заказа</label><input type="text" name="name" value="${e(t?.name||"")}" placeholder="Гнездо грифона"></div>
        <div class="vm-field">
          <label>Категория</label>
          <select name="category">${Object.entries(g).map(([a,o])=>`<option value="${a}" ${(t?.category||"monster")===a?"selected":""}>${e(o.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field"><label>Радиус (км)</label><input type="number" name="radiusKm" min="5" max="800" value="${Number(t?.radiusKm||55)}"></div>
        <div class="vm-field"><label>Угроза</label><input type="text" name="threat" value="${e(t?.threat||"Опасная")}"></div>
        <div class="vm-field">
          <label>Журнал</label>
          <select name="journalUuid">
            <option value="">— нет —</option>
            ${d.map(a=>`<option value="${e(a.uuid)}" ${t?.journalUuid===a.uuid?"selected":""}>${e(a.name)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Чудовище / противник из бестиария (для боя)</label>
          <select name="monsterUuid">
            <option value="">— не выбрано —</option>
            ${c.map(a=>`<option value="${e(a.uuid)}" ${t?.monsterUuid===a.uuid?"selected":""}>${e(a.label)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Численность на сцене</label>
          <input type="number" name="monsterCount" min="1" max="50" value="${Number(t?.monsterCount||1)}">
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field"><label>Черепа (1–5)</label><input type="number" name="skulls" min="1" max="5" value="${Number(t?.skulls||3)}"></div>
        <div class="vm-field"><label>Заказчик</label><input type="text" name="client" value="${e(t?.client||"")}" placeholder="Солтыс / гильдия"></div>
        <div class="vm-field"><label>Награда</label><input type="text" name="reward" value="${e(t?.reward||"")}" placeholder="300 крон"></div>
      </div>
      <div class="vm-field"><label>Текст объявления / слухи (видны игрокам)</label><textarea name="desc" rows="2">${e(t?.desc||"")}</textarea></div>
      <div class="vm-field"><label>Секреты ведущего</label><textarea name="gmNotes" rows="2">${e(t?.gmNotes||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть очаг от игроков (только ведущему)</label>
    `;x(t?`Угроза: ${t.name}`:"Новый очаг угрозы / ведьмачий заказ",y,(a,o)=>{a.querySelector("[data-m-save]").onclick=async()=>{let n=m(U=>a.querySelector(`[name="${U}"]`)?.value??"","v"),O=await I({...t||{},name:n("name").trim()||"Очаг угрозы",category:n("category"),radiusKm:Number(n("radiusKm")||55),threat:n("threat").trim()||"Опасная",skulls:Math.max(1,Math.min(5,Number(n("skulls")||3))),client:n("client").trim(),reward:n("reward").trim(),journalUuid:n("journalUuid"),monsterUuid:n("monsterUuid"),monsterCount:Math.max(1,Math.min(50,Number(n("monsterCount")||1))),desc:n("desc").trim(),gmNotes:n("gmNotes").trim(),gmOnly:!!a.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??s),lat:Number(t?.lat??u)},r.mapId());o(),S(O)}})}m(N,"openHazardModal");function L({ev:t=null,lng:s=0,lat:u=0}={}){let d=t?.dateLabel||h().dateLabel,v=`
      <div class="vm-row2">
        <div class="vm-field"><label>Заголовок события</label><input type="text" name="title" value="${e(t?.title||"")}" placeholder="Переправа через Понтар"></div>
        <div class="vm-field"><label>Дата (календарь vedmak)</label><input type="text" name="dateLabel" value="${e(d)}"></div>
      </div>
      <div class="vm-field"><label>Описание события</label><textarea name="text" rows="3">${e(t?.text||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="showInTrail" ${t?.showInTrail!==!1?"checked":""}> Включить точку в нить маршрута отряда</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть запись от игроков</label>
    `;x(t?"Изменить запись летописи":"Новая запись летописи",v,(l,b)=>{l.querySelector("[data-m-save]").onclick=async()=>{let c=m(a=>l.querySelector(`[name="${a}"]`)?.value??"","v"),y=await q({...t||{},title:c("title").trim()||"Событие кампании",dateLabel:c("dateLabel").trim()||d,text:c("text").trim(),showInTrail:!!l.querySelector('[name="showInTrail"]').checked,gmOnly:!!l.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??s),lat:Number(t?.lat??u)},r.mapId());b(),k(y)}})}m(L,"openChronicleModal");function E(){let t=r.mapId(),s=z(t).slice().sort((l,b)=>(Number(l.worldTime)||0)-(Number(b.worldTime)||0)),u=m(()=>s.map(l=>`### ${l.dateLabel||"—"} — ${l.title||"Событие"}
${l.text||""}`).join(`

`),"buildMd"),d=s.length?s.map(l=>`
          <div class="vm-cf-row">
            <div class="vm-cf-main">
              <div class="vm-cf-date">${e(l.dateLabel||"—")}${l.gmOnly?" · [ГМ]":""}</div>
              <div class="vm-cf-title">${e(l.title||"Событие")}</div>
              ${l.text?`<div class="vm-cf-text">${e(l.text)}</div>`:""}
            </div>
            <button type="button" class="vm-btn vm-btn-xs" data-cf-fly="${e(l.id)}" title="Показать на карте"><i class="fa-solid fa-location-crosshairs"></i></button>
          </div>
        `).join(""):'<div class="vm-cf-empty">В летописи пока нет записей.</div>',v=`
      <div class="vm-cf-bar">
        <button type="button" class="vm-btn gold" data-cf-md ${s.length?"":"disabled"}><i class="fa-solid fa-copy"></i> Скопировать Markdown</button>
        ${p()?`<button type="button" class="vm-btn" data-cf-journal ${s.length?"":"disabled"}><i class="fa-solid fa-book"></i> Сохранить в Журнал</button>`:""}
      </div>
      <div class="vm-cf-list">${d}</div>
    `;x(`Летопись Континента (${s.length})`,v,(l,b)=>{let c=l.querySelector("[data-m-save]");c&&(c.style.display="none");let y=l.querySelector("[data-m-cancel]");y&&(y.textContent="Закрыть");for(let a of l.querySelectorAll("[data-cf-fly]"))a.onclick=()=>{let o=s.find(n=>n.id===a.dataset.cfFly);o&&(b(),Number.isFinite(Number(o.lng))&&Number.isFinite(Number(o.lat))&&r.getMap?.()?.flyTo({center:[Number(o.lng),Number(o.lat)],zoom:7,duration:750}),k(o))};l.querySelector("[data-cf-md]")?.addEventListener("click",async()=>{let a=`# Летопись Континента

${u()}`;try{await navigator.clipboard.writeText(a),ui.notifications?.info?.("Летопись скопирована в буфер обмена (Markdown).")}catch{ui.notifications?.warn?.("Не удалось скопировать в буфер обмена.")}}),l.querySelector("[data-cf-journal]")?.addEventListener("click",async()=>{if(!p()||!s.length)return;let a=s.map(n=>`<h3>${e(n.dateLabel||"—")} — ${e(n.title||"Событие")}</h3><p>${e(n.text||"")}</p>`).join(`
`),o=await JournalEntry.create({name:`Летопись Континента (${h().dateLabel})`,pages:[{name:"Хроника похода",type:"text",text:{content:a}}]});ui.notifications?.info?.(`Создан журнал «${o?.name}».`),o?.sheet?.render(!0)})})}m(E,"openChronicleFeedModal"),Object.assign($,{postContractToChat:C,showHazard:S,showChronicle:k,openHazardModal:N,openChronicleModal:L,openChronicleFeedModal:E})}m(D,"installEvents");export{D as installEvents};
