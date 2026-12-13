/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{a as g}from"./chunk-S254TAFY.mjs";import"./chunk-IR26F2ZF.mjs";import{A as E,x as I,y as q,z as j}from"./chunk-YJGTOJ3B.mjs";import{h as z}from"./chunk-C2GEA3MS.mjs";import{a as w,l as b,n as M,r as e,t as h}from"./chunk-LMMPBSUV.mjs";import{a as m}from"./chunk-PJL4UZ3E.mjs";function A(x){let{inspectorEl:s,ctx:r,closeInspector:y,openModal:$}=x;async function C(t){let n=Math.max(1,Math.min(5,Number(t.skulls)||3));if(game.vedmak?.contracts?.postContractNotice){await game.vedmak.contracts.postContractNotice({id:"",hazardId:t.id,title:t.name,status:"available",skulls:n,client:t.client||"Местный староста",reward:t.reward||"По уговору",location:t.threat?`Угроза: ${t.threat}`:"",summary:t.desc||"",haggled:!1},{mapId:r.mapId(),extraFlags:{[w]:{contractId:t.id}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`);return}let u="☠ ".repeat(n).trim(),c=g[t.category]??g.contract,v=game.vedmak?.continent?`
      <div style="margin-top:8px;padding-top:7px;border-top:1px solid #2e313a;display:flex;justify-content:flex-end">
        <button type="button" data-vedmak="haggleContract" style="padding:4px 10px;border-radius:4px;border:1px solid #cfb074;background:linear-gradient(180deg,#302a1f,#1e1a14);color:#f3dfb0;font-size:11.5px;cursor:pointer">
          <i class="fa-solid fa-coins"></i> Торговаться за награду
        </button>
      </div>
    `:"",l=`
      <div class="vm-chat-contract" style="background:#181a20;border:1px solid #cfb074;border-radius:5px;padding:10px 12px;color:#e8e2d5">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #3a3d46;padding-bottom:6px;margin-bottom:7px">
          <strong style="color:#e8c06c;letter-spacing:0.06em;text-transform:uppercase;font-size:13px">⚔ Ведьмачий заказ</strong>
          <span style="color:#d95338;font-size:12px" title="Опасность: ${n}/5">${u}</span>
        </div>
        <div style="font-size:15px;font-weight:700;color:#f4ecda;margin-bottom:4px">${e(t.name)}</div>
        <div style="font-size:11.5px;color:#a8a192;margin-bottom:6px">${e(c.label)} · Угроза: <b>${e(t.threat||"Опасная")}</b></div>
        ${t.desc?`<p style="margin:6px 0;font-size:12.5px;line-height:1.42;color:#dfd8c8;font-style:italic">«${e(t.desc)}»</p>`:""}
        <div style="display:flex;justify-content:space-between;gap:8px;margin-top:8px;padding-top:6px;border-top:1px dashed #383b44;font-size:12px">
          <span>Заказчик: <b>${e(t.client||"Местный староста")}</b></span>
          <span style="color:#e8c06c;font-weight:700">Награда: ${e(t.reward||"По уговору")}</span>
        </div>
        ${v}
      </div>
    `;await ChatMessage.create({content:l,speaker:{alias:"Доска объявлений"},flags:{[w]:{contractId:t.id},vedmak:{contract:{hazardId:t.id,mapId:r.mapId(),name:t.name,client:t.client||"Местный староста",reward:t.reward||"По уговору",skulls:n,haggled:!1}}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`)}m(C,"postContractToChat");function S(t){if(!t)return y();x.current={type:"hazard",id:t.id};let n=g[t.category]??g.monster,u=m(d=>d&&(b()||d.testUserPermission?.(game.user,"OBSERVER")!==!1)?d:null,"seen"),c=u(t.journalUuid?fromUuidSync(t.journalUuid):null),v=u(t.monsterUuid?fromUuidSync(t.monsterUuid):null),l=Math.max(1,Math.min(5,Number(t.skulls)||3)),p=(()=>{if(t.category!=="plague"||typeof game.vedmak?.diseases?.open!="function")return!1;try{return!!game.settings?.get?.("vedmak","medicsLedger")}catch{return!1}})();s.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${n.color}"><i class="fa-solid ${e(n.icon||"fa-skull")}" style="font-size:22px;color:${n.color}"></i></div>
        <div class="vm-ins-title">
          <h3>${e(t.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${e(n.label)}</span>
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
        ${b()&&v?`
          <div class="vm-section">
            <div class="vm-section-title">Бестиарий заказа</div>
            <div style="font-size:12.5px;color:var(--vm-silver)"><b>${e(v.name)}</b> ×${Number(t.monsterCount)||1}</div>
          </div>
        `:""}
        ${t.desc?`<div class="vm-section"><div class="vm-section-title">Слухи и доска объявлений</div><p class="vm-desc">${e(t.desc)}</p></div>`:""}
        ${b()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Заметки ведущего</div><div class="vm-gm-secret">${e(t.gmNotes)}</div></div>`:""}
        ${c||p?`
          <div class="vm-link-row">
            ${c?`<button type="button" class="vm-btn" data-hz-j><i class="fa-solid fa-book-open"></i> ${e(c.name)}</button>`:""}
            ${p?'<button type="button" class="vm-btn gold" data-hz-medics title="Открыть «Журнал медика» (болезни, диагностика и лечение)"><i class="fa-solid fa-kit-medical"></i> Журнал медика</button>':""}
          </div>
        `:""}
        ${b()?`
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
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=y,s.querySelector("[data-hz-j]")?.addEventListener("click",()=>c?.sheet?.render({force:!0})),s.querySelector("[data-hz-medics]")?.addEventListener("click",()=>{game.vedmak?.diseases?.open?.(),r.closeCurtain?.()}),s.querySelector("[data-hz-chat]")?.addEventListener("click",()=>C(t)),s.querySelector("[data-hz-open-contract]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:t.contractId}),r.closeCurtain?.()}),s.querySelector("[data-hz-board]")?.addEventListener("click",async()=>{let d=await game.vedmak?.contracts?.upsertContractFromHazard?.({...t,mapId:r.mapId()});d&&(await I({...t,contractId:d.id},r.mapId()),game.vedmak?.contracts?.open?.({contractId:d.id}))}),s.querySelector("[data-hz-mystery]")?.addEventListener("click",()=>game.vedmak?.continent?.createMysteryFromContract?.(t)),s.querySelector("[data-hz-spawn]")?.addEventListener("click",()=>game.vedmak?.continent?.spawnContractEncounter?.(t,{startCombat:!1})),s.querySelector("[data-hz-edit]")?.addEventListener("click",()=>N({hazard:t,lng:t.lng,lat:t.lat})),s.querySelector("[data-hz-del]")?.addEventListener("click",async()=>{await q(t.id,r.mapId()),y()})}m(S,"showHazard");function k(t){if(!t)return y();x.current={type:"chronicle",id:t.id},s.innerHTML=`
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
        ${b()?`
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-ch-edit><i class="fa-solid fa-pen"></i> Изменить</button>
            <button type="button" class="vm-btn danger" data-ch-del><i class="fa-solid fa-trash"></i> Удалить</button>
          </div>
        `:""}
      </div>
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=y,s.querySelector("[data-ch-edit]")?.addEventListener("click",()=>L({ev:t,lng:t.lng,lat:t.lat})),s.querySelector("[data-ch-del]")?.addEventListener("click",async()=>{await E(t.id,r.mapId()),y()})}m(k,"showChronicle");async function N({hazard:t=null,lng:n=0,lat:u=0}={}){let c=[...game.journal??[]].sort((a,o)=>a.name.localeCompare(o.name,"ru")),v=[...game.actors??[]].filter(a=>a.type==="monster").map(a=>({uuid:a.uuid,label:`[Мир] ${a.name}`})),l=game.packs?.get?.("vedmak.bestiary");if(l&&(!l.index||l.index.size===0))try{await l.getIndex({fields:["type"]})}catch(a){console.warn("vedmak-map | bestiary getIndex:",a)}let p=[...l?.index??[]].map(a=>({uuid:a.uuid||`Compendium.vedmak.bestiary.Actor.${a._id}`,label:a.name})).sort((a,o)=>a.label.localeCompare(o.label,"ru")),d=[...v,...p],f=`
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
            ${c.map(a=>`<option value="${e(a.uuid)}" ${t?.journalUuid===a.uuid?"selected":""}>${e(a.name)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Чудовище / противник из бестиария (для боя)</label>
          <select name="monsterUuid">
            <option value="">— не выбрано —</option>
            ${d.map(a=>`<option value="${e(a.uuid)}" ${t?.monsterUuid===a.uuid?"selected":""}>${e(a.label)}</option>`).join("")}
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
    `;$(t?`Угроза: ${t.name}`:"Новый очаг угрозы / ведьмачий заказ",f,(a,o)=>{a.querySelector("[data-m-save]").onclick=async()=>{let i=m(T=>a.querySelector(`[name="${T}"]`)?.value??"","v"),U=await I({...t||{},name:i("name").trim()||"Очаг угрозы",category:i("category"),radiusKm:Number(i("radiusKm")||55),threat:i("threat").trim()||"Опасная",skulls:Math.max(1,Math.min(5,Number(i("skulls")||3))),client:i("client").trim(),reward:i("reward").trim(),journalUuid:i("journalUuid"),monsterUuid:i("monsterUuid"),monsterCount:Math.max(1,Math.min(50,Number(i("monsterCount")||1))),desc:i("desc").trim(),gmNotes:i("gmNotes").trim(),gmOnly:!!a.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??n),lat:Number(t?.lat??u)},r.mapId());o(),S(U)}})}m(N,"openHazardModal");function L({ev:t=null,lng:n=0,lat:u=0}={}){let c=t?.dateLabel||h().dateLabel,v=`
      <div class="vm-row2">
        <div class="vm-field"><label>Заголовок события</label><input type="text" name="title" value="${e(t?.title||"")}" placeholder="Переправа через Понтар"></div>
        <div class="vm-field"><label>Дата (календарь vedmak)</label><input type="text" name="dateLabel" value="${e(c)}"></div>
      </div>
      <div class="vm-field"><label>Описание события</label><textarea name="text" rows="3">${e(t?.text||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="showInTrail" ${t?.showInTrail!==!1?"checked":""}> Включить точку в нить маршрута отряда</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть запись от игроков</label>
    `;$(t?"Изменить запись летописи":"Новая запись летописи",v,(l,p)=>{l.querySelector("[data-m-save]").onclick=async()=>{let d=m(a=>l.querySelector(`[name="${a}"]`)?.value??"","v"),f=await j({...t||{},title:d("title").trim()||"Событие кампании",dateLabel:d("dateLabel").trim()||c,text:d("text").trim(),showInTrail:!!l.querySelector('[name="showInTrail"]').checked,gmOnly:!!l.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??n),lat:Number(t?.lat??u)},r.mapId());p(),k(f)}})}m(L,"openChronicleModal");function O(){let t=r.mapId(),n=(z("chronicle",t)||[]).filter(M).sort((l,p)=>(Number(l.worldTime)||0)-(Number(p.worldTime)||0)),u=m(()=>n.map(l=>`### ${l.dateLabel||"—"} — ${l.title||"Событие"}
${l.text||""}`).join(`

`),"buildMd"),c=n.length?n.map(l=>`
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:7px 9px;border:1px solid rgba(207,176,116,0.22);border-radius:4px;background:rgba(18,20,25,0.72);margin-bottom:6px">
            <div style="min-width:0;flex:1">
              <div style="font-size:11px;color:var(--vm-gold);font-weight:600">${e(l.dateLabel||"—")}${l.gmOnly?" · [ГМ]":""}</div>
              <div style="font-size:13px;font-weight:700;color:#f4ecda">${e(l.title||"Событие")}</div>
              ${l.text?`<div style="font-size:12px;color:#c7c1b3;margin-top:2px;line-height:1.35">${e(l.text)}</div>`:""}
            </div>
            <button type="button" class="vm-btn vm-btn-xs" data-cf-fly="${e(l.id)}" title="Показать на карте"><i class="fa-solid fa-location-crosshairs"></i></button>
          </div>
        `).join(""):'<div style="padding:16px;text-align:center;color:var(--vm-dim)">В летописи пока нет записей.</div>',v=`
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px">
        <button type="button" class="vm-btn gold" data-cf-md ${n.length?"":"disabled"}><i class="fa-solid fa-copy"></i> Скопировать Markdown</button>
        ${b()?`<button type="button" class="vm-btn" data-cf-journal ${n.length?"":"disabled"}><i class="fa-solid fa-book"></i> Сохранить в Журнал</button>`:""}
      </div>
      <div style="max-height:56vh;overflow-y:auto;padding-right:4px">${c}</div>
    `;$(`Летопись Континента (${n.length})`,v,(l,p)=>{let d=l.querySelector("[data-m-save]");d&&(d.style.display="none");let f=l.querySelector("[data-m-cancel]");f&&(f.textContent="Закрыть");for(let a of l.querySelectorAll("[data-cf-fly]"))a.onclick=()=>{let o=n.find(i=>i.id===a.dataset.cfFly);o&&(p(),Number.isFinite(Number(o.lng))&&Number.isFinite(Number(o.lat))&&r.getMap?.()?.flyTo({center:[Number(o.lng),Number(o.lat)],zoom:7,duration:750}),k(o))};l.querySelector("[data-cf-md]")?.addEventListener("click",async()=>{let a=`# Летопись Континента

${u()}`;try{await navigator.clipboard.writeText(a),ui.notifications?.info?.("Летопись скопирована в буфер обмена (Markdown).")}catch{ui.notifications?.warn?.("Не удалось скопировать в буфер обмена.")}}),l.querySelector("[data-cf-journal]")?.addEventListener("click",async()=>{if(!b()||!n.length)return;let a=n.map(i=>`<h3>${e(i.dateLabel||"—")} — ${e(i.title||"Событие")}</h3><p>${e(i.text||"")}</p>`).join(`
`),o=await JournalEntry.create({name:`Летопись Континента (${h().dateLabel})`,pages:[{name:"Хроника похода",type:"text",text:{content:a}}]});ui.notifications?.info?.(`Создан журнал «${o?.name}».`),o?.sheet?.render(!0)})})}m(O,"openChronicleFeedModal"),Object.assign(x,{postContractToChat:C,showHazard:S,showChronicle:k,openHazardModal:N,openChronicleModal:L,openChronicleFeedModal:O})}m(A,"installEvents");export{A as installEvents};
