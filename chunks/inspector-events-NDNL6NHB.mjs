/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{a as it}from"./chunk-E4HO67Y5.mjs";import{a as q,c as lt}from"./chunk-KG4IIU2V.mjs";import{a as T,b as F,c as U}from"./chunk-NFQTYX74.mjs";import{i as Z,o as W}from"./chunk-YRI5PXS6.mjs";import"./chunk-LDFGNXCV.mjs";import"./chunk-HPCYXNY4.mjs";import{A as E,B as et,C as at,D as st,y as P,z as tt}from"./chunk-UP2XHQER.mjs";import{aa as nt,e as Y,f as z}from"./chunk-LP46HZ6R.mjs";import"./chunk-43KXJVVN.mjs";import{a as H,l as h,r as e,s as X,t as R}from"./chunk-7YKKMSQA.mjs";import{a as f}from"./chunk-PJL4UZ3E.mjs";function rt(k){let{inspectorEl:s,ctx:r,closeInspector:g,openModal:x}=k;async function K(t){let l=Math.max(1,Math.min(5,Number(t.skulls)||3));if(game.vedmak?.contracts?.postContractNotice){await game.vedmak.contracts.postContractNotice({id:"",hazardId:t.id,title:t.name,status:"available",skulls:l,client:t.client||"Местный староста",reward:t.reward||"По уговору",location:t.threat?`Угроза: ${t.threat}`:"",summary:t.desc||"",haggled:!1},{mapId:r.mapId(),extraFlags:{[H]:{contractId:t.id}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`);return}let m="☠ ".repeat(l).trim(),b=q[t.category]??q.contract,v=game.vedmak?.continent?`
      <div style="margin-top:8px;padding-top:7px;border-top:1px solid #2e313a;display:flex;justify-content:flex-end">
        <button type="button" data-vedmak="haggleContract" style="padding:4px 10px;border-radius:4px;border:1px solid #cfb074;background:linear-gradient(180deg,#302a1f,#1e1a14);color:#f3dfb0;font-size:11.5px;cursor:pointer">
          <i class="fa-solid fa-coins"></i> Торговаться за награду
        </button>
      </div>
    `:"",n=`
      <div class="vm-chat-contract" style="background:#181a20;border:1px solid #cfb074;border-radius:5px;padding:10px 12px;color:#e8e2d5">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #3a3d46;padding-bottom:6px;margin-bottom:7px">
          <strong style="color:#e8c06c;letter-spacing:0.06em;text-transform:uppercase;font-size:13px">⚔ Ведьмачий заказ</strong>
          <span style="color:#d95338;font-size:12px" title="Опасность: ${l}/5">${m}</span>
        </div>
        <div style="font-size:15px;font-weight:700;color:#f4ecda;margin-bottom:4px">${e(t.name)}</div>
        <div style="font-size:11.5px;color:#a8a192;margin-bottom:6px">${e(b.label)} · Угроза: <b>${e(t.threat||"Опасная")}</b></div>
        ${t.desc?`<p style="margin:6px 0;font-size:12.5px;line-height:1.42;color:#dfd8c8;font-style:italic">«${e(t.desc)}»</p>`:""}
        <div style="display:flex;justify-content:space-between;gap:8px;margin-top:8px;padding-top:6px;border-top:1px dashed #383b44;font-size:12px">
          <span>Заказчик: <b>${e(t.client||"Местный староста")}</b></span>
          <span style="color:#e8c06c;font-weight:700">Награда: ${e(t.reward||"По уговору")}</span>
        </div>
        ${v}
      </div>
    `;await ChatMessage.create({content:n,speaker:{alias:"Доска объявлений"},flags:{[H]:{contractId:t.id},vedmak:{contract:{hazardId:t.id,mapId:r.mapId(),name:t.name,client:t.client||"Местный староста",reward:t.reward||"По уговору",skulls:l,haggled:!1}}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`)}f(K,"postContractToChat");function M(t){if(!t)return g();k.current={type:"hazard",id:t.id};let l=q[t.category]??q.monster,m=f(a=>a&&(h()||a.testUserPermission?.(game.user,"OBSERVER")!==!1)?a:null,"seen"),b=m(t.journalUuid?fromUuidSync(t.journalUuid):null),v=m(t.monsterUuid?fromUuidSync(t.monsterUuid):null),n=Math.max(1,Math.min(5,Number(t.skulls)||3)),p=lt(t,r.mapId()),u=p.warState?.zones?.[0]??null,$=(()=>{if(t.category!=="plague"||typeof game.vedmak?.diseases?.open!="function")return!1;try{return!!game.settings?.get?.("vedmak","medicsLedger")}catch{return!1}})();s.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${l.color}"><i class="fa-solid ${e(l.icon||"fa-skull")}" style="font-size:22px;color:${l.color}"></i></div>
        <div class="vm-ins-title">
          <h3>${e(t.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${e(l.label)}</span>
            <span class="vm-badge">Радиус ${t.radiusKm} км</span>
            <span class="vm-badge">${e(t.threat)} · ${"☠".repeat(p.effSkulls)}</span>
            ${p.boost>0?`<span class="vm-badge vm-badge-war" title="Усиление от активной зоны фронта: ${e(p.warState?.label||"")}"><i class="fa-solid fa-khanda"></i> +${p.boost} фронт</span>`:""}
            ${t.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${p.boost>0?`
          <div class="vm-warn-pill vm-wz-inline-warn">
            <i class="fa-solid fa-khanda"></i>
            <span>Зона боевых действий усиливает угрозу на +${p.boost} ☠ (${e(p.warState?.label||"Фронт")}).</span>
            ${u?'<button type="button" class="vm-btn vm-btn-xs" data-hz-open-wz title="Открыть зону фронта">Зона</button>':""}
          </div>
        `:""}
        ${t.reward||t.client?`
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Заказчик</small><b>${e(t.client||"Неизвестен")}</b></div>
            <div class="vm-settlement-cell"><small>Награда</small><b style="color:var(--vm-gold)">${e(t.reward||"По уговору")}</b></div>
          </div>
        `:""}
        ${h()&&v?`
          <div class="vm-section">
            <div class="vm-section-title">Бестиарий заказа</div>
            <div style="font-size:12.5px;color:var(--vm-silver)"><b>${e(v.name)}</b> ×${Number(t.monsterCount)||1}</div>
          </div>
        `:""}
        ${t.desc?`<div class="vm-section"><div class="vm-section-title">Слухи и доска объявлений</div><p class="vm-desc">${e(t.desc)}</p></div>`:""}
        ${h()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Заметки ведущего</div><div class="vm-gm-secret">${e(t.gmNotes)}</div></div>`:""}
        ${b||$?`
          <div class="vm-link-row">
            ${b?`<button type="button" class="vm-btn" data-hz-j><i class="fa-solid fa-book-open"></i> ${e(b.name)}</button>`:""}
            ${$?'<button type="button" class="vm-btn gold" data-hz-medics title="Открыть «Журнал медика» (болезни, диагностика и лечение)"><i class="fa-solid fa-kit-medical"></i> Журнал медика</button>':""}
          </div>
        `:""}
        ${h()?`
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
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=g,u&&s.querySelector("[data-hz-open-wz]")?.addEventListener("click",()=>S(u)),s.querySelector("[data-hz-j]")?.addEventListener("click",()=>b?.sheet?.render({force:!0})),s.querySelector("[data-hz-medics]")?.addEventListener("click",()=>{game.vedmak?.diseases?.open?.(),r.closeCurtain?.()}),s.querySelector("[data-hz-chat]")?.addEventListener("click",()=>K(t)),s.querySelector("[data-hz-open-contract]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:t.contractId}),r.closeCurtain?.()}),s.querySelector("[data-hz-board]")?.addEventListener("click",async()=>{let a=await game.vedmak?.contracts?.upsertContractFromHazard?.({...t,mapId:r.mapId()});a&&(await P({...t,contractId:a.id},r.mapId()),game.vedmak?.contracts?.open?.({contractId:a.id}))}),s.querySelector("[data-hz-mystery]")?.addEventListener("click",()=>game.vedmak?.continent?.createMysteryFromContract?.(t)),s.querySelector("[data-hz-spawn]")?.addEventListener("click",()=>game.vedmak?.continent?.spawnContractEncounter?.(t,{startCombat:!1})),s.querySelector("[data-hz-edit]")?.addEventListener("click",()=>O({hazard:t,lng:t.lng,lat:t.lat})),s.querySelector("[data-hz-del]")?.addEventListener("click",async()=>{await tt(t.id,r.mapId()),g()})}f(M,"showHazard");function I(t){if(!t)return g();k.current={type:"chronicle",id:t.id},s.innerHTML=`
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
        ${h()?`
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-ch-edit><i class="fa-solid fa-pen"></i> Изменить</button>
            <button type="button" class="vm-btn danger" data-ch-del><i class="fa-solid fa-trash"></i> Удалить</button>
          </div>
        `:""}
      </div>
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=g,s.querySelector("[data-ch-edit]")?.addEventListener("click",()=>j({ev:t,lng:t.lng,lat:t.lat})),s.querySelector("[data-ch-del]")?.addEventListener("click",async()=>{await st(t.id,r.mapId()),g()})}f(I,"showChronicle");async function O({hazard:t=null,lng:l=0,lat:m=0}={}){let b=[...game.journal??[]].sort((a,c)=>a.name.localeCompare(c.name,"ru")),v=[...game.actors??[]].filter(a=>a.type==="monster"&&(a.system?.monsterClass!=="beast"||a.uuid===t?.monsterUuid)).map(a=>({uuid:a.uuid,label:`[Мир] ${a.name}`})),n=game.packs?.get?.("vedmak.bestiary");if(n)try{await n.getIndex({fields:["type","system.monsterClass"]})}catch(a){console.warn("vedmak-map | bestiary getIndex:",a)}let p=[...n?.index??[]].filter(a=>{let c=a.uuid||`Compendium.vedmak.bestiary.Actor.${a._id}`;return a.system?.monsterClass!=="beast"||c===t?.monsterUuid}).map(a=>({uuid:a.uuid||`Compendium.vedmak.bestiary.Actor.${a._id}`,label:a.name})).sort((a,c)=>a.label.localeCompare(c.label,"ru")),u=[...v,...p],$=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название очага / заказа</label><input type="text" name="name" value="${e(t?.name||"")}" placeholder="Гнездо грифона"></div>
        <div class="vm-field">
          <label>Категория</label>
          <select name="category">${Object.entries(q).map(([a,c])=>`<option value="${a}" ${(t?.category||"monster")===a?"selected":""}>${e(c.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field"><label>Радиус (км)</label><input type="number" name="radiusKm" min="5" max="800" value="${Number(t?.radiusKm||55)}"></div>
        <div class="vm-field"><label>Угроза</label><input type="text" name="threat" value="${e(t?.threat||"Опасная")}"></div>
        <div class="vm-field">
          <label>Журнал</label>
          <select name="journalUuid">
            <option value="">— нет —</option>
            ${b.map(a=>`<option value="${e(a.uuid)}" ${t?.journalUuid===a.uuid?"selected":""}>${e(a.name)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Чудовище / противник из бестиария (для боя)</label>
          <select name="monsterUuid">
            <option value="">— не выбрано —</option>
            ${u.map(a=>`<option value="${e(a.uuid)}" ${t?.monsterUuid===a.uuid?"selected":""}>${e(a.label)}</option>`).join("")}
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
    `;x(t?`Угроза: ${t.name}`:"Новый очаг угрозы / ведьмачий заказ",$,(a,c)=>{a.querySelector("[data-m-save]").onclick=async()=>{let o=f(C=>a.querySelector(`[name="${C}"]`)?.value??"","v"),L=await P({...t||{},name:o("name").trim()||"Очаг угрозы",category:o("category"),radiusKm:Number(o("radiusKm")||55),threat:o("threat").trim()||"Опасная",skulls:Math.max(1,Math.min(5,Number(o("skulls")||3))),client:o("client").trim(),reward:o("reward").trim(),journalUuid:o("journalUuid"),monsterUuid:o("monsterUuid"),monsterCount:Math.max(1,Math.min(50,Number(o("monsterCount")||1))),desc:o("desc").trim(),gmNotes:o("gmNotes").trim(),gmOnly:!!a.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??l),lat:Number(t?.lat??m)},r.mapId());c(),M(L)}})}f(O,"openHazardModal");function j({ev:t=null,lng:l=0,lat:m=0}={}){let b=t?.dateLabel||R().dateLabel,v=`
      <div class="vm-row2">
        <div class="vm-field"><label>Заголовок события</label><input type="text" name="title" value="${e(t?.title||"")}" placeholder="Переправа через Понтар"></div>
        <div class="vm-field"><label>Дата (календарь vedmak)</label><input type="text" name="dateLabel" value="${e(b)}"></div>
      </div>
      <div class="vm-field"><label>Описание события</label><textarea name="text" rows="3">${e(t?.text||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="showInTrail" ${t?.showInTrail!==!1?"checked":""}> Включить точку в нить маршрута отряда</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть запись от игроков</label>
    `;x(t?"Изменить запись летописи":"Новая запись летописи",v,(n,p)=>{n.querySelector("[data-m-save]").onclick=async()=>{let u=f(a=>n.querySelector(`[name="${a}"]`)?.value??"","v"),$=await at({...t||{},title:u("title").trim()||"Событие кампании",dateLabel:u("dateLabel").trim()||b,text:u("text").trim(),showInTrail:!!n.querySelector('[name="showInTrail"]').checked,gmOnly:!!n.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??l),lat:Number(t?.lat??m)},r.mapId());p(),I($)}})}f(j,"openChronicleModal");function ot(){let t=r.mapId(),l=it(t).slice().sort((n,p)=>(Number(n.worldTime)||0)-(Number(p.worldTime)||0)),m=f(()=>l.map(n=>`### ${n.dateLabel||"—"} — ${n.title||"Событие"}
${n.text||""}`).join(`

`),"buildMd"),b=l.length?l.map(n=>`
          <div class="vm-cf-row">
            <div class="vm-cf-main">
              <div class="vm-cf-date">${e(n.dateLabel||"—")}${n.gmOnly?" · [ГМ]":""}</div>
              <div class="vm-cf-title">${e(n.title||"Событие")}</div>
              ${n.text?`<div class="vm-cf-text">${e(n.text)}</div>`:""}
            </div>
            <button type="button" class="vm-btn vm-btn-xs" data-cf-fly="${e(n.id)}" title="Показать на карте"><i class="fa-solid fa-location-crosshairs"></i></button>
          </div>
        `).join(""):'<div class="vm-cf-empty">В летописи пока нет записей.</div>',v=`
      <div class="vm-cf-bar">
        <button type="button" class="vm-btn gold" data-cf-md ${l.length?"":"disabled"}><i class="fa-solid fa-copy"></i> Скопировать Markdown</button>
        ${h()?`<button type="button" class="vm-btn" data-cf-journal ${l.length?"":"disabled"}><i class="fa-solid fa-book"></i> Сохранить в Журнал</button>`:""}
      </div>
      <div class="vm-cf-list">${b}</div>
    `;x(`Летопись Континента (${l.length})`,v,(n,p)=>{let u=n.querySelector("[data-m-save]");u&&(u.style.display="none");let $=n.querySelector("[data-m-cancel]");$&&($.textContent="Закрыть");for(let a of n.querySelectorAll("[data-cf-fly]"))a.onclick=()=>{let c=l.find(o=>o.id===a.dataset.cfFly);c&&(p(),Number.isFinite(Number(c.lng))&&Number.isFinite(Number(c.lat))&&r.getMap?.()?.flyTo({center:[Number(c.lng),Number(c.lat)],zoom:7,duration:750}),I(c))};n.querySelector("[data-cf-md]")?.addEventListener("click",async()=>{let a=`# Летопись Континента

${m()}`;try{await navigator.clipboard.writeText(a),ui.notifications?.info?.("Летопись скопирована в буфер обмена (Markdown).")}catch{ui.notifications?.warn?.("Не удалось скопировать в буфер обмена.")}}),n.querySelector("[data-cf-journal]")?.addEventListener("click",async()=>{if(!h()||!l.length)return;let a=l.map(o=>`<h3>${e(o.dateLabel||"—")} — ${e(o.title||"Событие")}</h3><p>${e(o.text||"")}</p>`).join(`
`),c=await JournalEntry.create({name:`Летопись Континента (${R().dateLabel})`,pages:[{name:"Хроника похода",type:"text",text:{content:a}}]});ui.notifications?.info?.(`Создан журнал «${c?.name}».`),c?.sheet?.render(!0)})})}f(ot,"openChronicleFeedModal");function S(t){if(!t)return g();k.current={type:"warZone",id:t.id};let l=r.mapId(),m=T[t.kind]??T.frontline,b=F[t.controller]??F.contested,v=Math.max(1,Math.min(3,Math.round(Number(t.intensity)||2))),n=U[v]??U[2],u=t.priceModPct!==null&&t.priceModPct!==void 0&&t.priceModPct!==""&&Number.isFinite(Number(t.priceModPct))?Math.round(Number(t.priceModPct)):Math.round(m.pricePct*n.mult/5)*5,$=m.buybackPct>0?Math.max(5,Math.round(m.buybackPct*(v>=3?1.25:1)/5)*5):0,a=Math.min(2,m.threatBoost+(v>=3&&m.threatBoost>0?1:0)),c=Math.round(Number(t.radiusKm)||90),o=t.shape==="polygon",L=t.realmId?Z().find(d=>d.properties.id===t.realmId)?.properties?.ru||t.realmId:"",C=t.controller==="contested"?m.color:b.stroke;if(s.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${e(C)}">
          <i class="fa-solid ${e(m.icon||"fa-khanda")}" style="font-size:22px;color:${e(C)}"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${e(t.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge vm-badge-war">${e(m.label)}</span>
            <span class="vm-badge">${e(b.short)}</span>
            <span class="vm-badge">Накал ${v}/3</span>
            <span class="vm-badge">${o?"Полигон":`Радиус ${c} км`}</span>
            ${L?`<span class="vm-badge">${e(L)}</span>`:""}
            ${t.gmOnly?'<span class="vm-badge gm"><i class="fa-solid fa-eye-slash"></i> Только ведущему</span>':""}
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
              <b class="${u>0?"is-bad":u<0?"is-ok":""}">${u>=0?`+${u}%`:`${u}%`}</b>
            </div>
            <div class="vm-wz-impact-cell">
              <small>Выкуп снаряжения</small>
              <b class="${$>0?"is-ok":""}">${$>0?`+${$}%`:"0%"}</b>
            </div>
            <div class="vm-wz-impact-cell">
              <small>Угроза очагов</small>
              <b class="${a>0?"is-bad":""}">${a>0?`+${a} ☠`:"без усиления"}</b>
            </div>
            <div class="vm-wz-impact-cell">
              <small>Дорожные встречи</small>
              <b>Фронт / Война</b>
            </div>
          </div>
        </div>

        ${t.desc?`<div class="vm-ins-parch"><div class="vm-ins-parch-cap">Обстановка</div><p class="vm-ins-parch-txt">${e(t.desc)}</p></div>`:""}
        ${h()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${e(t.gmNotes)}</div></div>`:""}

        ${h()?`
          <div class="vm-section">
            <div class="vm-section-title">Быстрая настройка зоны</div>
            <div class="vm-wz-quick-row">
              <span class="vm-wz-quick-lbl">Накал:</span>
              ${[1,2,3].map(d=>`<button type="button" class="vm-btn vm-btn-xs ${v===d?"gold active":""}" data-wz-int="${d}">${d}</button>`).join("")}
              ${o?"":`
                <span class="vm-wz-quick-lbl" style="margin-left:auto">Радиус:</span>
                <button type="button" class="vm-btn vm-btn-xs" data-wz-rad="-25" title="Уменьшить радиус на 25 км">−25</button>
                <button type="button" class="vm-btn vm-btn-xs" data-wz-rad="25" title="Увеличить радиус на 25 км">+25</button>
              `}
            </div>
          </div>
        `:""}

        <div class="vm-section">
          <div class="vm-section-title">Координаты и действия</div>
          <div style="font-size:11px;color:var(--vm-dim)">${X(t.lng,t.lat,3)} · ${e(n.label)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-wz-ping title="Пинг на центр зоны (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${h()?`
              <button type="button" class="vm-btn gold" data-wz-spawn-hazard title="Создать очаг угрозы категории «Зона боёв» в центре этой зоны"><i class="fa-solid fa-fire"></i> Очаг «Зона боёв»</button>
              ${o?"":'<button type="button" class="vm-btn" data-wz-recenter title="Перенести центр зоны в текущий центр экрана карты"><i class="fa-solid fa-crosshairs"></i> Центр сюда</button>'}
              <button type="button" class="vm-btn gold" data-wz-edit><i class="fa-solid fa-pen"></i> Изменить</button>
              <button type="button" class="vm-btn danger" data-wz-del><i class="fa-solid fa-trash"></i> Удалить</button>
            `:""}
          </div>
        </div>
      </div>
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=g,s.querySelector("[data-wz-ping]")?.addEventListener("click",d=>{nt({lng:Number(t.lng),lat:Number(t.lat),mapId:l,pull:h()&&d.shiftKey})}),h()){for(let d of s.querySelectorAll("[data-wz-int]"))d.addEventListener("click",async()=>{let N=Number(d.dataset.wzInt)||2,i=await E({...t,intensity:N},l);i&&S(i)});for(let d of s.querySelectorAll("[data-wz-rad]"))d.addEventListener("click",async()=>{let N=Number(d.dataset.wzRad)||0,i=Math.max(10,Math.min(600,c+N)),y=await E({...t,radiusKm:i},l);y&&S(y)});s.querySelector("[data-wz-recenter]")?.addEventListener("click",async()=>{let d=r.getMap?.()?.getCenter?.();if(!d)return;let N=W(d.lng,d.lat,l),i=await E({...t,lng:Number(d.lng.toFixed(4)),lat:Number(d.lat.toFixed(4)),realmId:N?.id||t.realmId||""},l);i&&(ui.notifications?.info?.(`Зона «${i.name}» перенесена в центр вида.`),S(i))}),s.querySelector("[data-wz-spawn-hazard]")?.addEventListener("click",async()=>{let d=Math.max(25,Math.min(180,Math.round(c*.6))),N=Math.max(2,Math.min(5,2+v)),i=v>=3?"Смертельная":v===2?"Опасная":"Умеренная",y=await P({name:`Зона боёв: ${t.name}`,category:"war",radiusKm:d,threat:i,skulls:N,client:b.short,reward:"Военные трофеи",desc:t.desc||`Активные столкновения в зоне «${t.name}» (${m.label}, ${b.label}).`,gmNotes:t.gmNotes||"",gmOnly:!!t.gmOnly,lng:Number(t.lng),lat:Number(t.lat)},l);y&&(ui.notifications?.info?.(`Создан очаг «${y.name}».`),M(y))}),s.querySelector("[data-wz-edit]")?.addEventListener("click",()=>{A({zone:t,lng:t.lng,lat:t.lat})}),s.querySelector("[data-wz-del]")?.addEventListener("click",async()=>{await et(t.id,l),g(),ui.notifications?.info?.(`Зона фронта «${t.name}» удалена.`)})}}f(S,"showWarZone");function A({zone:t=null,lng:l=0,lat:m=0}={}){let b=r.mapId(),v=Number(t?.lng??l),n=Number(t?.lat??m),p=Number.isFinite(v)?v:0,u=Number.isFinite(n)?n:0,$=t?.realmId?null:W(p,u,b),a=Z().map(i=>i.properties).sort((i,y)=>i.ru.localeCompare(y.ru,"ru")),c=t?.realmId??$?.id??"",o=t?.kind||"frontline",L=t?.controller||"contested",C=Math.max(1,Math.min(3,Number(t?.intensity)||2)),d=t?.priceModPct!==null&&t?.priceModPct!==void 0&&t?.priceModPct!==""?String(t.priceModPct):"",N=`
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название зоны фронта / контроля</label>
          <input type="text" name="name" value="${e(t?.name||"")}" placeholder="Переправа через Яругу / Осада Венгерберга">
        </div>
        <div class="vm-field">
          <label>Тип обстановки</label>
          <select name="kind">
            ${Object.entries(T).map(([i,y])=>`<option value="${i}" ${o===i?"selected":""}>${e(y.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field">
          <label>Контроль / сторона</label>
          <select name="controller">
            ${Object.entries(F).map(([i,y])=>`<option value="${i}" ${L===i?"selected":""}>${e(y.label)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Накал боёв (1–3)</label>
          <select name="intensity">
            ${Object.entries(U).map(([i,y])=>`<option value="${i}" ${C===Number(i)?"selected":""}>${e(y.label)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Радиус (км)</label>
          <input type="number" name="radiusKm" min="10" max="600" step="5" value="${Number(t?.radiusKm||90)}">
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field">
          <label>Королевство / край</label>
          <select name="realmId">
            <option value="">— По координатам —</option>
            ${a.map(i=>`<option value="${e(i.id)}" ${c===i.id?"selected":""}>${e(i.ru)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Поправка цен % (пусто = авто)</label>
          <input type="number" name="priceModPct" min="-50" max="100" step="5" value="${e(d)}" placeholder="авто">
        </div>
        <div class="vm-field">
          <label>Координаты (долг., шир.)</label>
          <div style="display:flex;gap:4px">
            <input type="number" name="lng" step="0.01" value="${p.toFixed(3)}" aria-label="Долгота">
            <input type="number" name="lat" step="0.01" value="${u.toFixed(3)}" aria-label="Широта">
          </div>
        </div>
      </div>
      <div class="vm-field">
        <label>Описание обстановки (видно игрокам)</label>
        <textarea name="desc" rows="2" placeholder="Сожжённые деревни, заставы на мостах, обозы под конвоем…">${e(t?.desc||"")}</textarea>
      </div>
      <div class="vm-field">
        <label>Секреты ведущего (дислокация, планы штаба)</label>
        <textarea name="gmNotes" rows="2">${e(t?.gmNotes||"")}</textarea>
      </div>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть зону фронта от игроков (только ведущему)</label>
    `;x(t?`Зона фронта: ${t.name}`:"Новая зона фронта / контроля",N,(i,y)=>{i.querySelector("[data-m-save]").onclick=async()=>{let w=f(dt=>i.querySelector(`[name="${dt}"]`)?.value??"","v"),_=w("priceModPct").trim(),D=_===""?null:Number(_),V=w("lng").trim(),B=w("lat").trim(),G=V===""?NaN:Number(V),J=B===""?NaN:Number(B),Q=await E({...t||{},name:w("name").trim()||"Зона фронта",kind:w("kind")||"frontline",controller:w("controller")||"contested",intensity:Math.max(1,Math.min(3,Number(w("intensity")||2))),shape:t?.shape||"circle",radiusKm:Math.max(10,Math.min(600,Number(w("radiusKm")||90))),lng:Number.isFinite(G)?G:p,lat:Number.isFinite(J)?J:u,realmId:w("realmId"),priceModPct:Number.isFinite(D)?D:null,desc:w("desc").trim(),gmNotes:w("gmNotes").trim(),gmOnly:!!i.querySelector('[name="gmOnly"]')?.checked},b);Y().showWarZones===!1&&await z({showWarZones:!0}),y(),Q&&S(Q)}})}f(A,"openWarZoneModal"),Object.assign(k,{postContractToChat:K,showHazard:M,showChronicle:I,showWarZone:S,openHazardModal:O,openChronicleModal:j,openChronicleFeedModal:ot,openWarZoneModal:A})}f(rt,"installEvents");function ct(k,s,r,g){let x=f(()=>{s.classList.remove("show"),s.innerHTML=""},"closeModal"),M={inspectorEl:k,modalBackdropEl:s,ctx:r,current:null,closeInspector:f(()=>g?.close?.(),"closeInspector"),closeModal:x,openModal:f((I,O,j)=>{s.innerHTML=`
      <div class="vm-modal" role="dialog" aria-label="${e(I)}">
        <div class="vm-modal-head">
          <h3>${e(I)}</h3>
          <button type="button" class="vm-btn icon-only" data-m-close><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="vm-modal-body">${O}</div>
        <div class="vm-modal-foot">
          <button type="button" class="vm-btn" data-m-cancel>Отмена</button>
          <button type="button" class="vm-btn gold active" data-m-save><i class="fa-solid fa-check"></i> Сохранить</button>
        </div>
      </div>
    `,s.classList.add("show"),s.querySelector("[data-m-close]").onclick=x,s.querySelector("[data-m-cancel]").onclick=x,j?.(s,x)},"openModal")};return rt(M),M}f(ct,"buildStandaloneEventsIns");function gt(k,s,r,g,x){return ct(k,s,r,g).showWarZone(x)}f(gt,"showWarZoneStandalone");function $t(k,s,r,g,x){return ct(k,s,r,g).openWarZoneModal(x)}f($t,"openWarZoneModalStandalone");export{rt as installEvents,$t as openWarZoneModalStandalone,gt as showWarZoneStandalone};
