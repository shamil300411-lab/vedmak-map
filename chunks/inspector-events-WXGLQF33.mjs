/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{a as tt}from"./chunk-MNGOOZC4.mjs";import{a as q,c as Y}from"./chunk-2UB2TNLM.mjs";import{a as P,b as T,c as K}from"./chunk-RR3JXBHV.mjs";import{i as H,o as R}from"./chunk-6RJJH4IR.mjs";import"./chunk-HJC2YZFS.mjs";import"./chunk-TNQLL5FR.mjs";import{A as C,B as G,C as J,D as Q,y as j,z as B}from"./chunk-NKFL3TNE.mjs";import{aa as X,e as D,f as V}from"./chunk-VX66CSDK.mjs";import"./chunk-43KXJVVN.mjs";import{a as W,l as h,r as e,s as z,t as F}from"./chunk-7YKKMSQA.mjs";import{a as b}from"./chunk-PJL4UZ3E.mjs";function lt(k){let{inspectorEl:s,ctx:r,closeInspector:g,openModal:x}=k;async function U(t){let i=Math.max(1,Math.min(5,Number(t.skulls)||3));if(game.vedmak?.contracts?.postContractNotice){await game.vedmak.contracts.postContractNotice({id:"",hazardId:t.id,title:t.name,status:"available",skulls:i,client:t.client||"Местный староста",reward:t.reward||"По уговору",location:t.threat?`Угроза: ${t.threat}`:"",summary:t.desc||"",haggled:!1},{mapId:r.mapId(),extraFlags:{[W]:{contractId:t.id}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`);return}let m="☠ ".repeat(i).trim(),u=q[t.category]??q.contract,o=game.vedmak?.continent?`
      <div style="margin-top:8px;padding-top:7px;border-top:1px solid #2e313a;display:flex;justify-content:flex-end">
        <button type="button" data-vedmak="haggleContract" style="padding:4px 10px;border-radius:4px;border:1px solid #cfb074;background:linear-gradient(180deg,#302a1f,#1e1a14);color:#f3dfb0;font-size:11.5px;cursor:pointer">
          <i class="fa-solid fa-coins"></i> Торговаться за награду
        </button>
      </div>
    `:"",n=`
      <div class="vm-chat-contract" style="background:#181a20;border:1px solid #cfb074;border-radius:5px;padding:10px 12px;color:#e8e2d5">
        <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #3a3d46;padding-bottom:6px;margin-bottom:7px">
          <strong style="color:#e8c06c;letter-spacing:0.06em;text-transform:uppercase;font-size:13px">⚔ Ведьмачий заказ</strong>
          <span style="color:#d95338;font-size:12px" title="Опасность: ${i}/5">${m}</span>
        </div>
        <div style="font-size:15px;font-weight:700;color:#f4ecda;margin-bottom:4px">${e(t.name)}</div>
        <div style="font-size:11.5px;color:#a8a192;margin-bottom:6px">${e(u.label)} · Угроза: <b>${e(t.threat||"Опасная")}</b></div>
        ${t.desc?`<p style="margin:6px 0;font-size:12.5px;line-height:1.42;color:#dfd8c8;font-style:italic">«${e(t.desc)}»</p>`:""}
        <div style="display:flex;justify-content:space-between;gap:8px;margin-top:8px;padding-top:6px;border-top:1px dashed #383b44;font-size:12px">
          <span>Заказчик: <b>${e(t.client||"Местный староста")}</b></span>
          <span style="color:#e8c06c;font-weight:700">Награда: ${e(t.reward||"По уговору")}</span>
        </div>
        ${o}
      </div>
    `;await ChatMessage.create({content:n,speaker:{alias:"Доска объявлений"},flags:{[W]:{contractId:t.id},vedmak:{contract:{hazardId:t.id,mapId:r.mapId(),name:t.name,client:t.client||"Местный староста",reward:t.reward||"По уговору",skulls:i,haggled:!1}}}}),ui.notifications?.info?.(`Объявление «${t.name}» отправлено в чат!`)}b(U,"postContractToChat");function N(t){if(!t)return g();k.current={type:"hazard",id:t.id};let i=q[t.category]??q.monster,m=b(a=>a&&(h()||a.testUserPermission?.(game.user,"OBSERVER")!==!1)?a:null,"seen"),u=m(t.journalUuid?fromUuidSync(t.journalUuid):null),o=m(t.monsterUuid?fromUuidSync(t.monsterUuid):null),n=Math.max(1,Math.min(5,Number(t.skulls)||3)),f=Y(t,r.mapId()),p=f.warState?.zones?.[0]??null,$=(()=>{if(t.category!=="plague"||typeof game.vedmak?.diseases?.open!="function")return!1;try{return!!game.settings?.get?.("vedmak","medicsLedger")}catch{return!1}})();s.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${i.color}"><i class="fa-solid ${e(i.icon||"fa-skull")}" style="font-size:22px;color:${i.color}"></i></div>
        <div class="vm-ins-title">
          <h3>${e(t.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${e(i.label)}</span>
            <span class="vm-badge">Радиус ${t.radiusKm} км</span>
            <span class="vm-badge">${e(t.threat)} · ${"☠".repeat(f.effSkulls)}</span>
            ${f.boost>0?`<span class="vm-badge vm-badge-war" title="Усиление от активной зоны фронта: ${e(f.warState?.label||"")}"><i class="fa-solid fa-khanda"></i> +${f.boost} фронт</span>`:""}
            ${t.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${f.boost>0?`
          <div class="vm-warn-pill vm-wz-inline-warn">
            <i class="fa-solid fa-khanda"></i>
            <span>Зона боевых действий усиливает угрозу на +${f.boost} ☠ (${e(f.warState?.label||"Фронт")}).</span>
            ${p?'<button type="button" class="vm-btn vm-btn-xs" data-hz-open-wz title="Открыть зону фронта">Зона</button>':""}
          </div>
        `:""}
        ${t.reward||t.client?`
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Заказчик</small><b>${e(t.client||"Неизвестен")}</b></div>
            <div class="vm-settlement-cell"><small>Награда</small><b style="color:var(--vm-gold)">${e(t.reward||"По уговору")}</b></div>
          </div>
        `:""}
        ${h()&&o?`
          <div class="vm-section">
            <div class="vm-section-title">Бестиарий заказа</div>
            <div style="font-size:12.5px;color:var(--vm-silver)"><b>${e(o.name)}</b> ×${Number(t.monsterCount)||1}</div>
          </div>
        `:""}
        ${t.desc?`<div class="vm-section"><div class="vm-section-title">Слухи и доска объявлений</div><p class="vm-desc">${e(t.desc)}</p></div>`:""}
        ${h()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Заметки ведущего</div><div class="vm-gm-secret">${e(t.gmNotes)}</div></div>`:""}
        ${u||$?`
          <div class="vm-link-row">
            ${u?`<button type="button" class="vm-btn" data-hz-j><i class="fa-solid fa-book-open"></i> ${e(u.name)}</button>`:""}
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
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=g,p&&s.querySelector("[data-hz-open-wz]")?.addEventListener("click",()=>M(p)),s.querySelector("[data-hz-j]")?.addEventListener("click",()=>u?.sheet?.render({force:!0})),s.querySelector("[data-hz-medics]")?.addEventListener("click",()=>{game.vedmak?.diseases?.open?.(),r.closeCurtain?.()}),s.querySelector("[data-hz-chat]")?.addEventListener("click",()=>U(t)),s.querySelector("[data-hz-open-contract]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:t.contractId}),r.closeCurtain?.()}),s.querySelector("[data-hz-board]")?.addEventListener("click",async()=>{let a=await game.vedmak?.contracts?.upsertContractFromHazard?.({...t,mapId:r.mapId()});a&&(await j({...t,contractId:a.id},r.mapId()),game.vedmak?.contracts?.open?.({contractId:a.id}))}),s.querySelector("[data-hz-mystery]")?.addEventListener("click",()=>game.vedmak?.continent?.createMysteryFromContract?.(t)),s.querySelector("[data-hz-spawn]")?.addEventListener("click",()=>game.vedmak?.continent?.spawnContractEncounter?.(t,{startCombat:!1})),s.querySelector("[data-hz-edit]")?.addEventListener("click",()=>E({hazard:t,lng:t.lng,lat:t.lat})),s.querySelector("[data-hz-del]")?.addEventListener("click",async()=>{await B(t.id,r.mapId()),g()})}b(N,"showHazard");function S(t){if(!t)return g();k.current={type:"chronicle",id:t.id},s.innerHTML=`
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
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=g,topWz&&s.querySelector("[data-hz-open-wz]")?.addEventListener("click",()=>M(topWz)),s.querySelector("[data-ch-edit]")?.addEventListener("click",()=>O({ev:t,lng:t.lng,lat:t.lat})),s.querySelector("[data-ch-del]")?.addEventListener("click",async()=>{await Q(t.id,r.mapId()),g()})}b(S,"showChronicle");async function E({hazard:t=null,lng:i=0,lat:m=0}={}){let u=[...game.journal??[]].sort((a,d)=>a.name.localeCompare(d.name,"ru")),o=[...game.actors??[]].filter(a=>a.type==="monster").map(a=>({uuid:a.uuid,label:`[Мир] ${a.name}`})),n=game.packs?.get?.("vedmak.bestiary");if(n&&(!n.index||n.index.size===0))try{await n.getIndex({fields:["type"]})}catch(a){console.warn("vedmak-map | bestiary getIndex:",a)}let f=[...n?.index??[]].map(a=>({uuid:a.uuid||`Compendium.vedmak.bestiary.Actor.${a._id}`,label:a.name})).sort((a,d)=>a.label.localeCompare(d.label,"ru")),p=[...o,...f],$=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название очага / заказа</label><input type="text" name="name" value="${e(t?.name||"")}" placeholder="Гнездо грифона"></div>
        <div class="vm-field">
          <label>Категория</label>
          <select name="category">${Object.entries(q).map(([a,d])=>`<option value="${a}" ${(t?.category||"monster")===a?"selected":""}>${e(d.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field"><label>Радиус (км)</label><input type="number" name="radiusKm" min="5" max="800" value="${Number(t?.radiusKm||55)}"></div>
        <div class="vm-field"><label>Угроза</label><input type="text" name="threat" value="${e(t?.threat||"Опасная")}"></div>
        <div class="vm-field">
          <label>Журнал</label>
          <select name="journalUuid">
            <option value="">— нет —</option>
            ${u.map(a=>`<option value="${e(a.uuid)}" ${t?.journalUuid===a.uuid?"selected":""}>${e(a.name)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Чудовище / противник из бестиария (для боя)</label>
          <select name="monsterUuid">
            <option value="">— не выбрано —</option>
            ${p.map(a=>`<option value="${e(a.uuid)}" ${t?.monsterUuid===a.uuid?"selected":""}>${e(a.label)}</option>`).join("")}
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
    `;x(t?`Угроза: ${t.name}`:"Новый очаг угрозы / ведьмачий заказ",$,(a,d)=>{a.querySelector("[data-m-save]").onclick=async()=>{let c=b(L=>a.querySelector(`[name="${L}"]`)?.value??"","v"),I=await j({...t||{},name:c("name").trim()||"Очаг угрозы",category:c("category"),radiusKm:Number(c("radiusKm")||55),threat:c("threat").trim()||"Опасная",skulls:Math.max(1,Math.min(5,Number(c("skulls")||3))),client:c("client").trim(),reward:c("reward").trim(),journalUuid:c("journalUuid"),monsterUuid:c("monsterUuid"),monsterCount:Math.max(1,Math.min(50,Number(c("monsterCount")||1))),desc:c("desc").trim(),gmNotes:c("gmNotes").trim(),gmOnly:!!a.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??i),lat:Number(t?.lat??m)},r.mapId());d(),N(I)}})}b(E,"openHazardModal");function O({ev:t=null,lng:i=0,lat:m=0}={}){let u=t?.dateLabel||F().dateLabel,o=`
      <div class="vm-row2">
        <div class="vm-field"><label>Заголовок события</label><input type="text" name="title" value="${e(t?.title||"")}" placeholder="Переправа через Понтар"></div>
        <div class="vm-field"><label>Дата (календарь vedmak)</label><input type="text" name="dateLabel" value="${e(u)}"></div>
      </div>
      <div class="vm-field"><label>Описание события</label><textarea name="text" rows="3">${e(t?.text||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="showInTrail" ${t?.showInTrail!==!1?"checked":""}> Включить точку в нить маршрута отряда</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть запись от игроков</label>
    `;x(t?"Изменить запись летописи":"Новая запись летописи",o,(n,f)=>{n.querySelector("[data-m-save]").onclick=async()=>{let p=b(a=>n.querySelector(`[name="${a}"]`)?.value??"","v"),$=await J({...t||{},title:p("title").trim()||"Событие кампании",dateLabel:p("dateLabel").trim()||u,text:p("text").trim(),showInTrail:!!n.querySelector('[name="showInTrail"]').checked,gmOnly:!!n.querySelector('[name="gmOnly"]').checked,lng:Number(t?.lng??i),lat:Number(t?.lat??m)},r.mapId());f(),S($)}})}b(O,"openChronicleModal");function at(){let t=r.mapId(),i=tt(t).slice().sort((n,f)=>(Number(n.worldTime)||0)-(Number(f.worldTime)||0)),m=b(()=>i.map(n=>`### ${n.dateLabel||"—"} — ${n.title||"Событие"}
${n.text||""}`).join(`

`),"buildMd"),u=i.length?i.map(n=>`
          <div class="vm-cf-row">
            <div class="vm-cf-main">
              <div class="vm-cf-date">${e(n.dateLabel||"—")}${n.gmOnly?" · [ГМ]":""}</div>
              <div class="vm-cf-title">${e(n.title||"Событие")}</div>
              ${n.text?`<div class="vm-cf-text">${e(n.text)}</div>`:""}
            </div>
            <button type="button" class="vm-btn vm-btn-xs" data-cf-fly="${e(n.id)}" title="Показать на карте"><i class="fa-solid fa-location-crosshairs"></i></button>
          </div>
        `).join(""):'<div class="vm-cf-empty">В летописи пока нет записей.</div>',o=`
      <div class="vm-cf-bar">
        <button type="button" class="vm-btn gold" data-cf-md ${i.length?"":"disabled"}><i class="fa-solid fa-copy"></i> Скопировать Markdown</button>
        ${h()?`<button type="button" class="vm-btn" data-cf-journal ${i.length?"":"disabled"}><i class="fa-solid fa-book"></i> Сохранить в Журнал</button>`:""}
      </div>
      <div class="vm-cf-list">${u}</div>
    `;x(`Летопись Континента (${i.length})`,o,(n,f)=>{let p=n.querySelector("[data-m-save]");p&&(p.style.display="none");let $=n.querySelector("[data-m-cancel]");$&&($.textContent="Закрыть");for(let a of n.querySelectorAll("[data-cf-fly]"))a.onclick=()=>{let d=i.find(c=>c.id===a.dataset.cfFly);d&&(f(),Number.isFinite(Number(d.lng))&&Number.isFinite(Number(d.lat))&&r.getMap?.()?.flyTo({center:[Number(d.lng),Number(d.lat)],zoom:7,duration:750}),S(d))};n.querySelector("[data-cf-md]")?.addEventListener("click",async()=>{let a=`# Летопись Континента

${m()}`;try{await navigator.clipboard.writeText(a),ui.notifications?.info?.("Летопись скопирована в буфер обмена (Markdown).")}catch{ui.notifications?.warn?.("Не удалось скопировать в буфер обмена.")}}),n.querySelector("[data-cf-journal]")?.addEventListener("click",async()=>{if(!h()||!i.length)return;let a=i.map(c=>`<h3>${e(c.dateLabel||"—")} — ${e(c.title||"Событие")}</h3><p>${e(c.text||"")}</p>`).join(`
`),d=await JournalEntry.create({name:`Летопись Континента (${F().dateLabel})`,pages:[{name:"Хроника похода",type:"text",text:{content:a}}]});ui.notifications?.info?.(`Создан журнал «${d?.name}».`),d?.sheet?.render(!0)})})}b(at,"openChronicleFeedModal");function M(t){if(!t)return g();k.current={type:"warZone",id:t.id};let i=r.mapId(),m=P[t.kind]??P.frontline,u=T[t.controller]??T.contested,o=Math.max(1,Math.min(3,Math.round(Number(t.intensity)||2))),n=K[o]??K[2],p=t.priceModPct!==null&&t.priceModPct!==void 0&&t.priceModPct!==""&&Number.isFinite(Number(t.priceModPct))?Math.round(Number(t.priceModPct)):Math.round(m.pricePct*n.mult/5)*5,$=m.buybackPct>0?Math.max(5,Math.round(m.buybackPct*(o>=3?1.25:1)/5)*5):0,a=Math.min(2,m.threatBoost+(o>=3&&m.threatBoost>0?1:0)),d=Math.round(Number(t.radiusKm)||90),c=t.shape==="polygon",I=t.realmId?H().find(l=>l.properties.id===t.realmId)?.properties?.ru||t.realmId:"",L=t.controller==="contested"?m.color:u.stroke;if(s.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${e(L)}">
          <i class="fa-solid ${e(m.icon||"fa-khanda")}" style="font-size:22px;color:${e(L)}"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${e(t.name)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge vm-badge-war">${e(m.label)}</span>
            <span class="vm-badge">${e(u.short)}</span>
            <span class="vm-badge">Накал ${o}/3</span>
            <span class="vm-badge">${c?"Полигон":`Радиус ${d} км`}</span>
            ${I?`<span class="vm-badge">${e(I)}</span>`:""}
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
              <b class="${p>0?"is-bad":p<0?"is-ok":""}">${p>=0?`+${p}%`:`${p}%`}</b>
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
              ${[1,2,3].map(l=>`<button type="button" class="vm-btn vm-btn-xs ${o===l?"gold active":""}" data-wz-int="${l}">${l}</button>`).join("")}
              ${c?"":`
                <span class="vm-wz-quick-lbl" style="margin-left:auto">Радиус:</span>
                <button type="button" class="vm-btn vm-btn-xs" data-wz-rad="-25" title="Уменьшить радиус на 25 км">−25</button>
                <button type="button" class="vm-btn vm-btn-xs" data-wz-rad="25" title="Увеличить радиус на 25 км">+25</button>
              `}
            </div>
          </div>
        `:""}

        <div class="vm-section">
          <div class="vm-section-title">Координаты и действия</div>
          <div style="font-size:11px;color:var(--vm-dim)">${z(t.lng,t.lat,3)} · ${e(n.label)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-wz-ping title="Пинг на центр зоны (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${h()?`
              <button type="button" class="vm-btn gold" data-wz-spawn-hazard title="Создать очаг угрозы категории «Зона боёв» в центре этой зоны"><i class="fa-solid fa-fire"></i> Очаг «Зона боёв»</button>
              ${c?"":'<button type="button" class="vm-btn" data-wz-recenter title="Перенести центр зоны в текущий центр экрана карты"><i class="fa-solid fa-crosshairs"></i> Центр сюда</button>'}
              <button type="button" class="vm-btn gold" data-wz-edit><i class="fa-solid fa-pen"></i> Изменить</button>
              <button type="button" class="vm-btn danger" data-wz-del><i class="fa-solid fa-trash"></i> Удалить</button>
            `:""}
          </div>
        </div>
      </div>
    `,s.classList.add("show"),s.querySelector("[data-ins-close]").onclick=g,s.querySelector("[data-wz-ping]")?.addEventListener("click",l=>{X({lng:Number(t.lng),lat:Number(t.lat),mapId:i,pull:h()&&l.shiftKey})}),h()){for(let l of s.querySelectorAll("[data-wz-int]"))l.addEventListener("click",async()=>{let y=Number(l.dataset.wzInt)||2,v=await C({...t,intensity:y},i);v&&M(v)});for(let l of s.querySelectorAll("[data-wz-rad]"))l.addEventListener("click",async()=>{let y=Number(l.dataset.wzRad)||0,v=Math.max(10,Math.min(600,d+y)),w=await C({...t,radiusKm:v},i);w&&M(w)});s.querySelector("[data-wz-recenter]")?.addEventListener("click",async()=>{let l=r.getMap?.()?.getCenter?.();if(!l)return;let y=R(l.lng,l.lat,i),v=await C({...t,lng:Number(l.lng.toFixed(4)),lat:Number(l.lat.toFixed(4)),realmId:y?.id||t.realmId||""},i);v&&(ui.notifications?.info?.(`Зона «${v.name}» перенесена в центр вида.`),M(v))}),s.querySelector("[data-wz-spawn-hazard]")?.addEventListener("click",async()=>{let l=Math.max(25,Math.min(180,Math.round(d*.6))),y=Math.max(2,Math.min(5,2+o)),v=o>=3?"Смертельная":o===2?"Опасная":"Умеренная",w=await j({name:`Зона боёв: ${t.name}`,category:"war",radiusKm:l,threat:v,skulls:y,client:u.short,reward:"Военные трофеи",desc:t.desc||`Активные столкновения в зоне «${t.name}» (${m.label}, ${u.label}).`,gmNotes:t.gmNotes||"",gmOnly:!!t.gmOnly,lng:Number(t.lng),lat:Number(t.lat)},i);w&&(ui.notifications?.info?.(`Создан очаг «${w.name}».`),N(w))}),s.querySelector("[data-wz-edit]")?.addEventListener("click",()=>{Z({zone:t,lng:t.lng,lat:t.lat})}),s.querySelector("[data-wz-del]")?.addEventListener("click",async()=>{await G(t.id,i),g(),ui.notifications?.info?.(`Зона фронта «${t.name}» удалена.`)})}}b(M,"showWarZone");function Z({zone:t=null,lng:i=0,lat:m=0}={}){let u=r.mapId(),o=Number(t?.lng??i)||0,n=Number(t?.lat??m)||0,f=t?.realmId?null:R(o,n,u),p=H().map(l=>l.properties).sort((l,y)=>l.ru.localeCompare(y.ru,"ru")),$=t?.realmId??f?.id??"",a=t?.kind||"frontline",d=t?.controller||"contested",c=Math.max(1,Math.min(3,Number(t?.intensity)||2)),I=t?.priceModPct!==null&&t?.priceModPct!==void 0&&t?.priceModPct!==""?String(t.priceModPct):"",L=`
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название зоны фронта / контроля</label>
          <input type="text" name="name" value="${e(t?.name||"")}" placeholder="Переправа через Яругу / Осада Венгерберга">
        </div>
        <div class="vm-field">
          <label>Тип обстановки</label>
          <select name="kind">
            ${Object.entries(P).map(([l,y])=>`<option value="${l}" ${a===l?"selected":""}>${e(y.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row3">
        <div class="vm-field">
          <label>Контроль / сторона</label>
          <select name="controller">
            ${Object.entries(T).map(([l,y])=>`<option value="${l}" ${d===l?"selected":""}>${e(y.label)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Накал боёв (1–3)</label>
          <select name="intensity">
            ${Object.entries(K).map(([l,y])=>`<option value="${l}" ${c===Number(l)?"selected":""}>${e(y.label)}</option>`).join("")}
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
            ${p.map(l=>`<option value="${e(l.id)}" ${$===l.id?"selected":""}>${e(l.ru)}</option>`).join("")}
          </select>
        </div>
        <div class="vm-field">
          <label>Поправка цен % (пусто = авто)</label>
          <input type="number" name="priceModPct" min="-50" max="100" step="5" value="${e(I)}" placeholder="авто">
        </div>
        <div class="vm-field">
          <label>Координаты (долг., шир.)</label>
          <div style="display:flex;gap:4px">
            <input type="number" name="lng" step="0.01" value="${o.toFixed(3)}" aria-label="Долгота">
            <input type="number" name="lat" step="0.01" value="${n.toFixed(3)}" aria-label="Широта">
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
    `;x(t?`Зона фронта: ${t.name}`:"Новая зона фронта / контроля",L,(l,y)=>{l.querySelector("[data-m-save]").onclick=async()=>{let v=b(st=>l.querySelector(`[name="${st}"]`)?.value??"","v"),w=v("priceModPct").trim(),A=w===""?null:Number(w),_=await C({...t||{},name:v("name").trim()||"Зона фронта",kind:v("kind")||"frontline",controller:v("controller")||"contested",intensity:Math.max(1,Math.min(3,Number(v("intensity")||2))),shape:t?.shape||"circle",radiusKm:Math.max(10,Math.min(600,Number(v("radiusKm")||90))),lng:Number(v("lng"))||o,lat:Number(v("lat"))||n,realmId:v("realmId"),priceModPct:Number.isFinite(A)?A:null,desc:v("desc").trim(),gmNotes:v("gmNotes").trim(),gmOnly:!!l.querySelector('[name="gmOnly"]')?.checked},u);D().showWarZones===!1&&await V({showWarZones:!0}),y(),_&&M(_)}})}b(Z,"openWarZoneModal"),Object.assign(k,{postContractToChat:U,showHazard:N,showChronicle:S,showWarZone:M,openHazardModal:E,openChronicleModal:O,openChronicleFeedModal:at,openWarZoneModal:Z})}b(lt,"installEvents");function et(k,s,r,g){let x=b(()=>{s.classList.remove("show"),s.innerHTML=""},"closeModal"),N={inspectorEl:k,modalBackdropEl:s,ctx:r,current:null,closeInspector:b(()=>g?.close?.(),"closeInspector"),closeModal:x,openModal:b((S,E,O)=>{s.innerHTML=`
      <div class="vm-modal" role="dialog" aria-label="${e(S)}">
        <div class="vm-modal-head">
          <h3>${e(S)}</h3>
          <button type="button" class="vm-btn icon-only" data-m-close><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="vm-modal-body">${E}</div>
        <div class="vm-modal-foot">
          <button type="button" class="vm-btn" data-m-cancel>Отмена</button>
          <button type="button" class="vm-btn gold active" data-m-save><i class="fa-solid fa-check"></i> Сохранить</button>
        </div>
      </div>
    `,s.classList.add("show"),s.querySelector("[data-m-close]").onclick=x,s.querySelector("[data-m-cancel]").onclick=x,O?.(s,x)},"openModal")};return lt(N),N}b(et,"buildStandaloneEventsIns");function vt(k,s,r,g,x){return et(k,s,r,g).showWarZone(x)}b(vt,"showWarZoneStandalone");function ut(k,s,r,g,x){return et(k,s,r,g).openWarZoneModal(x)}b(ut,"openWarZoneModalStandalone");export{lt as installEvents,ut as openWarZoneModalStandalone,vt as showWarZoneStandalone};
