/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{x as lt}from"./chunk-3WS2BP3I.mjs";import{i as G,o as nt}from"./chunk-QPUN3YR7.mjs";import{E as W,d as D,e as M,m as K,n as V,o as et,p as at,r as st,s as T,w as F}from"./chunk-NNIKHEK4.mjs";import"./chunk-7HFXEJBL.mjs";import"./chunk-IR26F2ZF.mjs";import{b as X,d as Z,f as tt}from"./chunk-YJGTOJ3B.mjs";import{M as it,Y as ot}from"./chunk-C2GEA3MS.mjs";import{l as b,p as Y,r as s,s as Q}from"./chunk-LMMPBSUV.mjs";import{a as k}from"./chunk-PJL4UZ3E.mjs";var ct=/новиград|вызим|оксенфурт|третогор|боклер|махакам|цинтр|лан\s+эксетер|понт?\s+ванис|город\s+золотых\s+башен|горс\s+велен|нильфгаард/i;function mt(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}k(mt,"canOpenMapHunt");function ut(y){if(!y||y.personal||y.partyPin||y.naval||M.has(y.stamp)||typeof game.vedmak?.bank?.open!="function")return!1;let o=!1;try{o=!!game.settings?.get?.("vedmak","continentalBank")}catch{o=!1}if(!o)return!1;let r=Number(y.tier);return Number.isFinite(r)&&r>0&&r<=2?!0:ct.test(String(y.ru||""))}k(ut,"canOpenBankForPlace");function gt(y){let{inspectorEl:o,ctx:r,closeInspector:H,openModal:dt}=y;function B(t,d="",{deferPending:c=!1}={}){let v=K(t,d);return v?`<span class="vm-stamp-sprite" style="${V(v)}" aria-hidden="true"></span>`:c&&!d&&et()?`<span class="vm-stamp-sprite is-pending" data-pending-stamp="${s(t)}" aria-hidden="true"></span>`:`<img src="${s(T(t,d))}" loading="lazy" decoding="async" alt="">`}k(B,"renderStampVisual");function rt(t){let d=[...t.querySelectorAll("[data-pending-stamp]")];d.length&&at({needHd:!0}).then(()=>{if(t.isConnected)for(let c of d){let v=c.dataset.pendingStamp,p=K(v);if(p)c.removeAttribute("data-pending-stamp"),c.classList.remove("is-pending"),c.setAttribute("style",V(p));else{let $=document.createElement("img");$.src=T(v),$.loading="lazy",$.decoding="async",$.alt="",c.replaceWith($)}}}).catch(()=>{if(t.isConnected)for(let c of d){let v=c.dataset.pendingStamp,p=document.createElement("img");p.src=T(v),p.loading="lazy",p.decoding="async",p.alt="",c.replaceWith(p)}})}k(rt,"hydratePendingStampSprites");function A(t){if(!t)return H();y.current={type:"place",id:t.id};let d=r.mapId(),v=G().find(e=>e.properties.id===t.realm)?.properties?.ru||t.realm||(t.partyPin?`Общая метка партии${t.authorName?` · ${t.authorName}`:""}`:t.personal?"Личная метка игрока":"Дикие земли"),p=t.partyPin?"Метка партии":t.personal?"Личная метка":D[t.tier]||"Поселение",$=F(d).filter(e=>e.id!==t.id&&!e.personal).map(e=>({p:e,km:Math.round(Y([t.lng,t.lat],[e.lng,e.lat]))})).sort((e,n)=>e.km-n.km).slice(0,4),w=String(t.ru??"").replace(/\s*\([^)]*\)\s*/g,"").trim().toLowerCase(),h=k(e=>e&&(b()||e.testUserPermission?.(game.user,"OBSERVER")!==!1)?e:null,"seen"),l=h(t.actorUuid?fromUuidSync(t.actorUuid):null)??(t.personal?null:game.actors?.find?.(e=>e.type==="settlement"&&e.name.trim().toLowerCase()===w&&(b()||e.testUserPermission?.(game.user,"OBSERVER")))),m=h(t.sceneUuid?fromUuidSync(t.sceneUuid):null),g=m&&t.sceneLevelId?m.levels?.get?.(t.sceneLevelId)??null:null,L=h(t.journalUuid?fromUuidSync(t.journalUuid):null),E=String(t.ru??"").trim().toLowerCase(),f=k(e=>E.length>=3&&String(e??"").toLowerCase().includes(E),"matchPlaceText"),R=b(),q=[],I=[];if(E.length>=3)for(let e of game.actors??[]){if(!R&&e.testUserPermission?.(game.user,"OBSERVER")===!1)continue;let n=e.flags?.vedmak?.npcMeta;n&&f(n.location)?q.push({uuid:e.uuid,name:e.name,role:n.role||"",status:n.status||"alive"}):e.type==="loot"&&f(e.name)&&I.push({uuid:e.uuid,name:e.name})}let U=[];try{let e=game.settings.get("vedmak","contracts")?.list??[];for(let n of e)n.status==="done"||n.status==="failed"||(f(n.location)||f(n.title)||f(n.summary))&&U.push({id:n.id,title:n.title||"Заказ",reward:n.reward||""})}catch{}let j=[];try{let e=game.settings.get("vedmak","mysteries")?.list??[];for(let n of e)n.solved||!R&&!n.visible||(f(n.goal)||f(n.notes))&&j.push({id:n.id,goal:n.goal||"Тайна"})}catch{}let u=q.length||I.length||U.length||j.length?`
      <div class="vm-section">
        <div class="vm-section-title">Досье места (${q.length+I.length+U.length+j.length})</div>
        <div class="vm-link-row">
          ${q.slice(0,8).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${s(e.uuid)}" title="НИП · ${s(e.role||"персонаж")}"><i class="fa-solid fa-user"></i> ${s(e.name)}${e.status==="dead"?" ☠":""}</button>`).join("")}
          ${I.slice(0,5).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${s(e.uuid)}" title="Лавка / склад"><i class="fa-solid fa-store"></i> ${s(e.name)}</button>`).join("")}
          ${U.slice(0,5).map(e=>`<button type="button" class="vm-btn gold" data-dos-contract="${s(e.id)}" title="${s(e.reward)}"><i class="fa-solid fa-scroll"></i> ${s(e.title)}</button>`).join("")}
          ${j.slice(0,4).map(e=>`<button type="button" class="vm-btn gold" data-dos-mystery="${s(e.id)}"><i class="fa-solid fa-magnifying-glass"></i> ${s(e.goal)}</button>`).join("")}
        </div>
      </div>
    `:"",S="";if(l?.type==="settlement"){let e=l.system,n=e.siege?.units?.length??0;S=`
        <div class="vm-section">
          <div class="vm-section-title">Поселение в системе «Ведьмак»</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Семьи</small><b>${e.families??0}</b></div>
            <div class="vm-settlement-cell"><small>Одобрение</small><b>${e.approval??0} / 10</b></div>
            <div class="vm-settlement-cell"><small>Казна (Богатство)</small><b>${e.wealth??0}</b></div>
            <div class="vm-settlement-cell"><small>Контроль / Ополчение</small><b>${e.control??0} / ${e.militia??0}</b></div>
          </div>
          ${n?`<div class="vm-warn-pill"><i class="fa-solid fa-fire"></i> В осаде (отрядов под стенами: ${n})</div>`:""}
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-act-open-actor><i class="fa-solid fa-fort-awesome"></i> Лист поселения</button>
            ${game.vedmak?.council?.open?'<button type="button" class="vm-btn" data-act-council><i class="fa-solid fa-crown"></i> Совет правителя</button>':""}
            ${b()&&game.vedmak?.settlement?.askWeek?'<button type="button" class="vm-btn" data-act-week><i class="fa-solid fa-calendar-check"></i> Неделя прошла</button>':""}
          </div>
        </div>
      `}else l&&(S=`
        <div class="vm-section">
          <div class="vm-section-title">Связанный актёр</div>
          <button type="button" class="vm-btn" data-act-open-actor><i class="fa-solid fa-user"></i> ${s(l.name)}</button>
        </div>
      `);let x=b()||t.personal||t.partyPin&&(!t.authorId||t.authorId===game.user?.id);o.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb">${B(t.stamp,t.customImg)}</div>
        <div class="vm-ins-title">
          <h3>${s(t.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${s(p)}</span>
            <span class="vm-badge">${s(v)}</span>
            ${t.gmOnly?'<span class="vm-badge gm"><i class="fa-solid fa-eye-slash"></i> Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${t.desc?`<div class="vm-ins-parch"><div class="vm-ins-parch-cap">Описание</div><p class="vm-ins-parch-txt">${s(t.desc)}</p></div>`:""}
        ${b()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${s(t.gmNotes)}</div></div>`:""}
        ${S}
        ${u}
        ${m||L?`
          <div class="vm-section">
            <div class="vm-section-title">Сцены и хроники</div>
            <div class="vm-link-row">
              ${m?`<button type="button" class="vm-btn" data-act-view-scene><i class="fa-solid fa-map"></i> Открыть «${s(m.name)}»${g?` · ${s(g.name)}`:""}</button>`:""}
              ${m&&b()?`<button type="button" class="vm-btn gold" data-act-activate-scene><i class="fa-solid fa-people-arrows"></i> Перенести отряд${g?` (${s(g.name)})`:""}</button>`:""}
              ${L?`<button type="button" class="vm-btn" data-act-open-journal><i class="fa-solid fa-book-open"></i> ${s(L.name)}</button>`:""}
            </div>
          </div>
        `:""}
        ${$.length?`
          <div class="vm-section">
            <div class="vm-section-title">Ближайшие пункты</div>
            <div class="vm-nearby-list">
              ${$.map(({p:e,km:n})=>`
                <div class="vm-nearby-item">
                  <span>${s(e.ru)} <small style="color:var(--vm-dim)">(${n} км)</small></span>
                  <button type="button" class="vm-btn" data-route-to="${s(e.id)}" title="Проложить маршрут"><i class="fa-solid fa-route"></i> Путь</button>
                </div>
              `).join("")}
            </div>
          </div>
        `:""}
        <div class="vm-section">
          <div class="vm-section-title">Координаты и действия</div>
          <div style="font-size:11px;color:var(--vm-dim)">${Q(t.lng,t.lat,3)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-act-ping title="Поставить пинг на это место (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${!t.personal&&!t.naval&&game.vedmak?.shop?.openForPlace?'<button type="button" class="vm-btn gold" data-act-shop title="Открыть или создать умную лавку этого поселения в системе «Ведьмак»"><i class="fa-solid fa-store"></i> Лавка</button>':""}
            ${!t.personal&&!t.naval&&!M.has(t.stamp)&&(game.vedmak?.inn?.openForPlace||game.vedmak?.inn?.open||game.vedmak?.tavern?.open)?'<button type="button" class="vm-btn gold" data-act-inn title="Открыть корчму и генератор заведений («Покидая Дорогу») для этого поселения"><i class="fa-solid fa-beer-mug-empty"></i> Корчма</button>':""}
            ${!t.personal&&!t.naval&&!M.has(t.stamp)&&game.vedmak?.contracts?.open?'<button type="button" class="vm-btn gold" data-act-contracts title="Открыть Доску заказов поселения и королевства"><i class="fa-solid fa-scroll"></i> Заказы</button>':""}
            ${b()&&!t.personal&&!t.naval&&game.vedmak?.npcForge?.open?'<button type="button" class="vm-btn gold" data-act-forge-npc title="Создать живого НИП в Кузнице с привязкой к этому городу"><i class="fa-solid fa-user-plus"></i> Выковать НИП</button>':""}
            ${ut(t)?'<button type="button" class="vm-btn gold" data-act-bank title="Открыть отделение «Континентального банка»"><i class="fa-solid fa-landmark"></i> Континентальный банк</button>':""}
            ${game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-act-forage title="Поиск алхимических трав и минералов по биому окрестностей"><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
            ${mt()?'<button type="button" class="vm-btn gold" data-act-hunt title="Охота и рыбалка («Путь охотника») в окрестностях"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
            ${x?'<button type="button" class="vm-btn gold" data-act-edit><i class="fa-solid fa-pen"></i> Редактировать</button>':""}
            ${b()&&!t.personal&&!t.naval&&!M.has(t.stamp)?'<button type="button" class="vm-btn" data-act-connect-road title="Автоматически проложить плавную дорогу до ближайшего сухопутного тракта"><i class="fa-solid fa-road"></i> Дорога к тракту</button>':""}
            ${b()&&!t.personal?`<button type="button" class="vm-btn" data-act-toggle-gm><i class="fa-solid ${t.gmOnly?"fa-eye":"fa-eye-slash"}"></i> ${t.gmOnly?"Показать игрокам":"Скрыть от игроков"}</button>`:""}
            ${b()&&t.canonical&&t.hasOverride?'<button type="button" class="vm-btn" data-act-reset><i class="fa-solid fa-rotate-left"></i> Канон</button>':""}
            ${x?'<button type="button" class="vm-btn danger" data-act-delete><i class="fa-solid fa-trash"></i> Удалить</button>':""}
          </div>
        </div>
      </div>
    `,o.classList.add("show"),o.querySelector("[data-ins-close]").onclick=H,o.querySelector("[data-act-open-actor]")?.addEventListener("click",()=>l?.sheet?.render({force:!0})),o.querySelector("[data-act-council]")?.addEventListener("click",()=>game.vedmak?.council?.open?.()),o.querySelector("[data-act-week]")?.addEventListener("click",async()=>{l&&(await game.vedmak?.settlement?.askWeek?.(l),A(t))}),o.querySelector("[data-act-ping]")?.addEventListener("click",e=>{ot({lng:Number(t.lng),lat:Number(t.lat),mapId:d,pull:b()&&e.shiftKey})}),o.querySelector("[data-act-shop]")?.addEventListener("click",async()=>{await game.vedmak?.shop?.openForPlace?.({name:t.ru,tier:t.tier||"town",realmId:t.realm||""})&&r.closeCurtain?.()}),o.querySelector("[data-act-inn]")?.addEventListener("click",async()=>{let e=Number(t.tier)||3,n=e<=1?"large":e>=4?"small":"medium",O=e<=2,N={placeId:t.id,placeName:t.ru,size:n,bigCity:O,realmId:t.realm||""};if(game.vedmak?.inn?.openForPlace)await game.vedmak.inn.openForPlace(N),r.closeCurtain?.();else if(game.vedmak?.inn?.open)await game.vedmak.inn.open(N),r.closeCurtain?.();else if(game.vedmak?.tavern?.open){let i=await game.vedmak.tavern.open(N)??foundry.applications?.instances?.get?.("vedmak-tavern");i&&!i.locked&&(i.game="inn",i.innOpts&&(i.innOpts.sizeKey=n,i.innOpts.bigCity=O),i.render?.()),r.closeCurtain?.()}}),o.querySelector("[data-act-contracts]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({realmId:t.realm||"",placeName:t.ru})&&r.closeCurtain?.()}),o.querySelector("[data-act-forge-npc]")?.addEventListener("click",()=>{game.vedmak?.npcForge?.open?.({location:t.ru||""}),r.closeCurtain?.()});for(let e of o.querySelectorAll("[data-dos-actor]"))e.addEventListener("click",async()=>{(await fromUuid(e.dataset.dosActor))?.sheet?.render({force:!0})});for(let e of o.querySelectorAll("[data-dos-contract]"))e.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:e.dataset.dosContract}),r.closeCurtain?.()});for(let e of o.querySelectorAll("[data-dos-mystery]"))e.addEventListener("click",()=>{game.vedmak?.investigation?.open?.({mysteryId:e.dataset.dosMystery}),r.closeCurtain?.()});o.querySelector("[data-act-bank]")?.addEventListener("click",()=>{game.vedmak?.bank?.open?.({placeName:t.ru,realmId:t.realm||""}),r.closeCurtain?.()}),o.querySelector("[data-act-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:Number(t.lng),lat:Number(t.lat),realmId:t.realm||"",realmName:v}),r.closeCurtain?.()}),o.querySelector("[data-act-hunt]")?.addEventListener("click",()=>{let e=t.realm||"",n=game.vedmak?.continent?.detectContinentBiome?.(Number(t.lng),Number(t.lat),e)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(t.lng),lat:Number(t.lat),biomeKey:n,biome:n,realmId:e,realmName:v,placeName:t.ru||""}),r.closeCurtain?.()}),o.querySelector("[data-act-view-scene]")?.addEventListener("click",async()=>{await m?.view(g?{level:g.id}:{}),r.closeCurtain?.()}),o.querySelector("[data-act-activate-scene]")?.addEventListener("click",async()=>{m&&game.vedmak?.continent?.travelPartyToScene?await game.vedmak.continent.travelPartyToScene(m,{levelId:g?.id??null}):m&&(await m.activate(),g&&await m.view({level:g.id})),r.closeCurtain?.()}),o.querySelector("[data-act-open-journal]")?.addEventListener("click",()=>L?.sheet?.render({force:!0}));for(let e of o.querySelectorAll("[data-route-to]"))e.addEventListener("click",()=>r.ruler?.routeBetween(t.id,e.dataset.routeTo));o.querySelector("[data-act-edit]")?.addEventListener("click",()=>{J({place:t,lng:t.lng,lat:t.lat,personal:t.personal,partyPin:t.partyPin})}),o.querySelector("[data-act-connect-road]")?.addEventListener("click",async()=>{let e=await lt(t,d,350);if(e){if(e.alreadyConnected){ui.notifications?.info?.(`Поселение «${t.ru}» уже стоит прямо на тракте.`);return}if(e.error){ui.notifications?.warn?.(`В радиусе 350 км от «${t.ru}» не найдено сухопутных трактов.`);return}ui.notifications?.info?.(`Проложена «${e.road.ru}» (${e.distKm} км до тракта «${e.roadName}»).`)}}),o.querySelector("[data-act-toggle-gm]")?.addEventListener("click",async()=>{await W(t,{...t,gmOnly:!t.gmOnly},d);let e=F(d).find(n=>n.id===t.id);A(e)}),o.querySelector("[data-act-reset]")?.addEventListener("click",async()=>{await X(t.id,d);let e=F(d).find(n=>n.id===t.id);A(e)}),o.querySelector("[data-act-delete]")?.addEventListener("click",async()=>{t.partyPin?await it(t.id,d):t.personal?await tt(t.id,d):await Z(t.id,t.custom,d),H(),ui.notifications?.info?.(`Метка «${t.ru}» удалена с карты (без следов на растре).`)})}k(A,"showPlace");function J({place:t=null,lng:d=0,lat:c=0,personal:v=!1,partyPin:p=!1}={}){let $=r.mapId(),w=p||!!t?.partyPin,h=!w&&(v||!!t?.personal),l=h||w,m=!t?.realm&&!l?nt(d,c):null,g=st(),L=l?g.filter(a=>a.group==="medallion"||String(a.id||"").startsWith("med_")):g,E=t?.stamp||(l?"med_camp":"town_fortified"),f=L.some(a=>a.id===E)?E:L[0]?.id||(l?"med_camp":"town_fortified"),R=G().map(a=>a.properties).sort((a,u)=>a.ru.localeCompare(u.ru,"ru")),q=[...game.actors??[]].sort((a,u)=>a.name.localeCompare(u.name,"ru")),I=[...game.scenes??[]].sort((a,u)=>a.name.localeCompare(u.name,"ru")),U=[...game.journal??[]].sort((a,u)=>a.name.localeCompare(u.name,"ru")),j=`
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название</label>
          <input type="text" name="ru" value="${s(t?.ru||"")}" placeholder="${w?"Например: Наш лагерь / зацепка":h?"Например: Тайник у брода":"Например: Башня Ворона"}">
        </div>
        ${l?`
          <div class="vm-field">
            <label>Видимость</label>
            <input type="text" value="${w?"Всем игрокам и ведущему (метка партии)":"Только вам (личная метка)"}" disabled>
          </div>
        `:`
          <div class="vm-field">
            <label>Ранг поселения</label>
            <select name="tier">
              ${Object.entries(D).map(([a,u])=>`<option value="${a}" ${Number(t?.tier||3)===Number(a)?"selected":""}>${s(u)}</option>`).join("")}
            </select>
          </div>
        `}
      </div>

      <div class="vm-field">
        <label>${l?"Значок метки (гравёрный медальон)":"3/4-миниатюра постройки или медальон"}</label>
        <div class="vm-stamp-preview-bar">
          <div class="vm-stamp-preview-ico" data-stamp-prev-ico>${B(f,"",{deferPending:!0})}</div>
          <div class="vm-stamp-preview-meta">
            <small>Выбранный значок</small>
            <b data-stamp-prev-lbl>${s(L.find(a=>a.id===f)?.label||f)}</b>
          </div>
          ${l?"":'<input type="text" class="vm-stamp-filter" data-stamp-filter placeholder="Фильтр иконок…" autocomplete="off">'}
        </div>
        <div class="vm-stamp-grid" data-stamp-grid>
          ${L.map(a=>`
            <button type="button" class="vm-stamp-opt ${a.id===f?"selected":""}" data-stamp-id="${s(a.id)}" data-stamp-label="${s(a.label)}" title="${s(a.label)}">
              <span class="vm-stamp-thumb">${B(a.id,"",{deferPending:!0})}</span>
              <span class="vm-stamp-name">${s(a.label)}</span>
            </button>
          `).join("")}
        </div>
        <input type="hidden" name="stamp" value="${s(f)}">
      </div>

      ${l?"":`
        <div class="vm-row3">
          <div class="vm-field">
            <label>Королевство / край</label>
            <select name="realm">
              <option value="">— Дикие земли —</option>
              ${R.map(a=>`<option value="${s(a.id)}" ${(t?.realm??m?.id??"")===a.id?"selected":""}>${s(a.ru)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Масштаб штампа</label>
            <input type="number" name="scale" step="0.1" min="0.4" max="2.5" value="${Number(t?.scale||1)}">
          </div>
          <div class="vm-field">
            <label>Своя картинка (URL)</label>
            <input type="text" name="customImg" value="${s(t?.customImg||"")}" placeholder="необязательно">
          </div>
        </div>
        <div class="vm-row3">
          <div class="vm-field">
            <label>Поселение / Актёр</label>
            <select name="actorUuid">
              <option value="">— нет —</option>
              ${q.map(a=>`<option value="${s(a.uuid)}" ${t?.actorUuid===a.uuid?"selected":""}>[${s(a.type)}] ${s(a.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Сцена</label>
            <select name="sceneUuid">
              <option value="">— нет —</option>
              ${I.map(a=>`<option value="${s(a.uuid)}" ${t?.sceneUuid===a.uuid?"selected":""}>${s(a.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Этаж прибытия (v14)</label>
            <select name="sceneLevelId">
              <option value="">— стартовый этаж —</option>
              ${(()=>{let a=t?.sceneUuid?fromUuidSync(t.sceneUuid):null;return(a?.levels?.sorted?[...a.levels.sorted]:[]).map(S=>`<option value="${s(S.id)}" ${t?.sceneLevelId===S.id?"selected":""}>${s(S.name)}</option>`).join("")})()}
            </select>
          </div>
          <div class="vm-field">
            <label>Журнал</label>
            <select name="journalUuid">
              <option value="">— нет —</option>
              ${U.map(a=>`<option value="${s(a.uuid)}" ${t?.journalUuid===a.uuid?"selected":""}>${s(a.name)}</option>`).join("")}
            </select>
          </div>
        </div>
      `}

      <div class="vm-field">
        <label>Описание ${h?"(только для вас)":"(видно всей партии)"}</label>
        <textarea name="desc" rows="2">${s(t?.desc||"")}</textarea>
      </div>

      ${l?"":`
        <div class="vm-field">
          <label>Тайные заметки ведущего</label>
          <textarea name="gmNotes" rows="2">${s(t?.gmNotes||"")}</textarea>
        </div>
        <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть метку от игроков (только ведущему)</label>
      `}
    `;dt(t?`Редактировать: ${t.ru}`:w?"Новая метка партии":h?"Новая личная метка":"Новое поселение / метка",j,(a,u)=>{rt(a);let S=a.querySelector('input[name="stamp"]'),x=a.querySelector("[data-stamp-prev-ico]"),e=a.querySelector("[data-stamp-prev-lbl]"),n=a.querySelector("[data-stamp-filter]"),O=[...a.querySelectorAll("[data-stamp-id]")];for(let i of O)i.onclick=()=>{O.forEach(P=>P.classList.remove("selected")),i.classList.add("selected"),S.value=i.dataset.stampId,x&&(x.innerHTML=B(i.dataset.stampId)),e&&(e.textContent=i.dataset.stampLabel||i.dataset.stampId)};n&&(n.oninput=()=>{let i=n.value.trim().toLowerCase();for(let P of O){let C=(P.dataset.stampLabel||P.dataset.stampId||"").toLowerCase();P.style.display=!i||C.includes(i)?"":"none"}});let N=a.querySelector('select[name="sceneUuid"]'),_=a.querySelector('select[name="sceneLevelId"]');N&&_&&N.addEventListener("change",()=>{let i=N.value?fromUuidSync(N.value):null,P=i?.levels?.sorted?[...i.levels.sorted]:[];_.innerHTML='<option value="">— стартовый этаж —</option>'+P.map(C=>`<option value="${s(C.id)}">${s(C.name)}</option>`).join("")}),a.querySelector("[data-m-save]").onclick=async()=>{let i=k(z=>a.querySelector(`[name="${z}"]`)?.value??"","val"),P={ru:i("ru").trim()||(w?"Метка партии":h?"Моя метка":"Новое поселение"),tier:l?4:Number(i("tier")||3),stamp:S.value,realm:l?"":i("realm"),scale:l?1:Number(i("scale")||1),customImg:l?"":i("customImg").trim(),actorUuid:l?"":i("actorUuid"),sceneUuid:l?"":i("sceneUuid"),sceneLevelId:l?"":i("sceneLevelId"),journalUuid:l?"":i("journalUuid"),desc:i("desc").trim(),gmNotes:l?"":i("gmNotes").trim(),gmOnly:l?!1:!!a.querySelector('[name="gmOnly"]')?.checked,lng:Number(t?.lng??d),lat:Number(t?.lat??c),personal:h,partyPin:w},C=await W(t,P,$);u(),C&&A(F($).find(z=>z.id===C.id)??C)}})}k(J,"openPlaceModal"),Object.assign(y,{showPlace:A,openPlaceModal:J})}k(gt,"installPlaces");export{gt as installPlaces};
