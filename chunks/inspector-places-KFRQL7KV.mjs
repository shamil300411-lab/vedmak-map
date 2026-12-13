/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{x as rt}from"./chunk-LULSD625.mjs";import{i as Q,o as X}from"./chunk-JWFTNBZS.mjs";import{E as Y,d as V,e as _,m as G,n as J,o as st,p as it,r as ot,s as K,w as W}from"./chunk-R6QOCZHQ.mjs";import"./chunk-VZSWLDCN.mjs";import{b as et,d as at,f as nt}from"./chunk-3YSYYRO2.mjs";import{M as lt,aa as dt}from"./chunk-YNVEWDTV.mjs";import"./chunk-7HFXEJBL.mjs";import{l as g,p as Z,r as n,s as tt}from"./chunk-LMMPBSUV.mjs";import{a as h}from"./chunk-PJL4UZ3E.mjs";var ct=/новиград|вызим|оксенфурт|третогор|боклер|махакам|цинтр|лан\s+эксетер|понт?\s+ванис|город\s+золотых\s+башен|горс\s+велен|нильфгаард/i;function mt(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}h(mt,"canOpenMapHunt");function ut(u){if(!u)return"";let i=!1;try{i=!!game.settings?.get?.("vedmak","wantedHeat")}catch{return""}if(!i)return"";let l=game.vedmak?.continent?.wantedRegionForRealm?.(u)??"";if(!l)return"";let A=game.vedmak?.continent?.wantedRegionLabel?.(l)||l,z=g(),C=[];for(let c of game.actors??[]){if(c.type!=="character"||!c.hasPlayerOwner||!z&&!c.isOwner)continue;let w=Number(c.system?.wanted?.[l]?.heat??0),U=Math.max(0,Math.min(5,Math.round(w*2)/2));U>=.5&&C.push({id:c.id,name:c.name,heat:U,level:Math.floor(U)})}return C.length?(C.sort((c,w)=>w.heat-c.heat||c.name.localeCompare(w.name,"ru")),`
    <div class="vm-section">
      <div class="vm-section-title">
        <span>Розыск в юрисдикции (${n(A)})</span>
        <button type="button" class="vm-btn vm-btn-xs gold" data-act-wanted-region="${n(l)}" title="Открыть окно «Розыск» по этому региону"><i class="fa-solid fa-fire"></i> Розыск</button>
      </div>
      <div class="vm-rep-pills">
        ${C.map(c=>`<span class="vm-rep-pill ${c.level>=3?"t-bad":c.level>=1?"t-warn":"t-neu"}">${n(c.name)}: <b>Ур. ${c.level} (${c.heat})</b></span>`).join("")}
      </div>
    </div>
  `):""}h(ut,"collectRegionalWantedHtml");function vt(u){if(!u||u.personal||u.partyPin||u.naval||_.has(u.stamp)||typeof game.vedmak?.bank?.open!="function")return!1;let i=!1;try{i=!!game.settings?.get?.("vedmak","continentalBank")}catch{i=!1}if(!i)return!1;let l=Number(u.tier);return Number.isFinite(l)&&l>0&&l<=2?!0:ct.test(String(u.ru||""))}h(vt,"canOpenBankForPlace");function yt(u){let{inspectorEl:i,ctx:l,closeInspector:A,openModal:z}=u;function C(t,r="",{deferPending:v=!1}={}){let p=G(t,r);return p?`<span class="vm-stamp-sprite" style="${J(p)}" aria-hidden="true"></span>`:v&&!r&&st()?`<span class="vm-stamp-sprite is-pending" data-pending-stamp="${n(t)}" aria-hidden="true"></span>`:`<img src="${n(K(t,r))}" loading="lazy" decoding="async" alt="">`}h(C,"renderStampVisual");function c(t){let r=[...t.querySelectorAll("[data-pending-stamp]")];r.length&&it({needHd:!0}).then(()=>{if(t.isConnected)for(let v of r){let p=v.dataset.pendingStamp,$=G(p);if($)v.removeAttribute("data-pending-stamp"),v.classList.remove("is-pending"),v.setAttribute("style",J($));else{let S=document.createElement("img");S.src=K(p),S.loading="lazy",S.decoding="async",S.alt="",v.replaceWith(S)}}}).catch(()=>{if(t.isConnected)for(let v of r){let p=v.dataset.pendingStamp,$=document.createElement("img");$.src=K(p),$.loading="lazy",$.decoding="async",$.alt="",v.replaceWith($)}})}h(c,"hydratePendingStampSprites");function w(t){if(!t)return A();u.current={type:"place",id:t.id};let r=l.mapId(),p=Q().find(e=>e.properties.id===t.realm)?.properties?.ru||t.realm||(t.partyPin?`Общая метка партии${t.authorName?` · ${t.authorName}`:""}`:t.personal?"Личная метка игрока":"Дикие земли"),$=t.partyPin?"Метка партии":t.personal?"Личная метка":V[t.tier]||"Поселение",S=W(r).filter(e=>e.id!==t.id&&!e.personal).map(e=>({p:e,km:Math.round(Z([t.lng,t.lat],[e.lng,e.lat]))})).sort((e,s)=>e.km-s.km).slice(0,4),E=String(t.ru??"").replace(/\s*\([^)]*\)\s*/g,"").trim().toLowerCase(),L=h(e=>e&&(g()||e.testUserPermission?.(game.user,"OBSERVER")!==!1)?e:null,"seen"),d=L(t.actorUuid?fromUuidSync(t.actorUuid):null)??(t.personal?null:game.actors?.find?.(e=>e.type==="settlement"&&e.name.trim().toLowerCase()===E&&(g()||e.testUserPermission?.(game.user,"OBSERVER")))),f=L(t.sceneUuid?fromUuidSync(t.sceneUuid):null),k=f&&t.sceneLevelId?f.levels?.get?.(t.sceneLevelId)??null:null,q=L(t.journalUuid?fromUuidSync(t.journalUuid):null),I=String(t.ru??"").trim().toLowerCase(),y=h(e=>I.length>=3&&String(e??"").toLowerCase().includes(I),"matchPlaceText"),R=g(),j=[],O=[];if(I.length>=3)for(let e of game.actors??[]){if(!R&&e.testUserPermission?.(game.user,"OBSERVER")===!1)continue;let s=e.flags?.vedmak?.npcMeta;s&&y(s.location)?j.push({uuid:e.uuid,name:e.name,role:s.role||"",status:s.status||"alive"}):e.type==="loot"&&y(e.name)&&O.push({uuid:e.uuid,name:e.name})}let M=[];try{let e=game.settings.get("vedmak","contracts")?.list??[];for(let s of e)s.status==="done"||s.status==="failed"||!R&&s.visible===!1||(y(s.location)||y(s.title)||y(s.summary))&&M.push({id:s.id,title:s.title||"Заказ",reward:s.reward||""})}catch{}let x=[];try{let e=game.settings.get("vedmak","mysteries")?.list??[];for(let s of e)s.solved||!R&&!s.visible||(y(s.goal)||y(s.notes))&&x.push({id:s.id,goal:s.goal||"Тайна"})}catch{}let b=j.length||O.length||M.length||x.length?`
      <div class="vm-section">
        <div class="vm-section-title">Досье места (${j.length+O.length+M.length+x.length})</div>
        <div class="vm-link-row">
          ${j.slice(0,8).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${n(e.uuid)}" title="НИП · ${n(e.role||"персонаж")}"><i class="fa-solid fa-user"></i> ${n(e.name)}${e.status==="dead"?" ☠":""}</button>`).join("")}
          ${O.slice(0,5).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${n(e.uuid)}" title="Лавка / склад"><i class="fa-solid fa-store"></i> ${n(e.name)}</button>`).join("")}
          ${M.slice(0,5).map(e=>`<button type="button" class="vm-btn gold" data-dos-contract="${n(e.id)}" title="${n(e.reward)}"><i class="fa-solid fa-scroll"></i> ${n(e.title)}</button>`).join("")}
          ${x.slice(0,4).map(e=>`<button type="button" class="vm-btn gold" data-dos-mystery="${n(e.id)}"><i class="fa-solid fa-magnifying-glass"></i> ${n(e.goal)}</button>`).join("")}
        </div>
      </div>
    `:"",P="";if(d?.type==="settlement"){let e=d.system,s=e.siege?.units?.length??0;P=`
        <div class="vm-section">
          <div class="vm-section-title">Поселение в системе «Ведьмак»</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Семьи</small><b>${e.families??0}</b></div>
            <div class="vm-settlement-cell"><small>Одобрение</small><b>${e.approval??0} / 10</b></div>
            <div class="vm-settlement-cell"><small>Казна (Богатство)</small><b>${e.wealth??0}</b></div>
            <div class="vm-settlement-cell"><small>Контроль / Ополчение</small><b>${e.control??0} / ${e.militia??0}</b></div>
          </div>
          ${s?`<div class="vm-warn-pill"><i class="fa-solid fa-fire"></i> В осаде (отрядов под стенами: ${s})</div>`:""}
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-act-open-actor><i class="fa-solid fa-fort-awesome"></i> Лист поселения</button>
            ${game.vedmak?.council?.open?'<button type="button" class="vm-btn" data-act-council><i class="fa-solid fa-crown"></i> Совет правителя</button>':""}
            ${g()&&game.vedmak?.settlement?.askWeek?'<button type="button" class="vm-btn" data-act-week><i class="fa-solid fa-calendar-check"></i> Неделя прошла</button>':""}
          </div>
        </div>
      `}else d&&(P=`
        <div class="vm-section">
          <div class="vm-section-title">Связанный актёр</div>
          <button type="button" class="vm-btn" data-act-open-actor><i class="fa-solid fa-user"></i> ${n(d.name)}</button>
        </div>
      `);let F=g()||t.personal||t.partyPin&&(!t.authorId||t.authorId===game.user?.id),B=t.personal?null:t.realm||X(Number(t.lng),Number(t.lat),r),H=B?ut(B):"";i.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb">${C(t.stamp,t.customImg)}</div>
        <div class="vm-ins-title">
          <h3>${n(t.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${n($)}</span>
            <span class="vm-badge">${n(p)}</span>
            ${t.gmOnly?'<span class="vm-badge gm"><i class="fa-solid fa-eye-slash"></i> Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${t.desc?`<div class="vm-ins-parch"><div class="vm-ins-parch-cap">Описание</div><p class="vm-ins-parch-txt">${n(t.desc)}</p></div>`:""}
        ${H}
        ${g()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${n(t.gmNotes)}</div></div>`:""}
        ${P}
        ${b}
        ${f||q?`
          <div class="vm-section">
            <div class="vm-section-title">Сцены и хроники</div>
            <div class="vm-link-row">
              ${f?`<button type="button" class="vm-btn" data-act-view-scene><i class="fa-solid fa-map"></i> Открыть «${n(f.name)}»${k?` · ${n(k.name)}`:""}</button>`:""}
              ${f&&g()?`<button type="button" class="vm-btn gold" data-act-activate-scene><i class="fa-solid fa-people-arrows"></i> Перенести отряд${k?` (${n(k.name)})`:""}</button>`:""}
              ${q?`<button type="button" class="vm-btn" data-act-open-journal><i class="fa-solid fa-book-open"></i> ${n(q.name)}</button>`:""}
            </div>
          </div>
        `:""}
        ${S.length?`
          <div class="vm-section">
            <div class="vm-section-title">Ближайшие пункты</div>
            <div class="vm-nearby-list">
              ${S.map(({p:e,km:s})=>`
                <div class="vm-nearby-item">
                  <span>${n(e.ru)} <small style="color:var(--vm-dim)">(${s} км)</small></span>
                  <button type="button" class="vm-btn" data-route-to="${n(e.id)}" title="Проложить маршрут"><i class="fa-solid fa-route"></i> Путь</button>
                </div>
              `).join("")}
            </div>
          </div>
        `:""}
        <div class="vm-section">
          <div class="vm-section-title">Координаты и действия</div>
          <div style="font-size:11px;color:var(--vm-dim)">${tt(t.lng,t.lat,3)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-act-ping title="Поставить пинг на это место (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${!t.personal&&!t.naval&&game.vedmak?.shop?.openForPlace?'<button type="button" class="vm-btn gold" data-act-shop title="Открыть или создать умную лавку этого поселения в системе «Ведьмак»"><i class="fa-solid fa-store"></i> Лавка</button>':""}
            ${!t.personal&&!t.naval&&!_.has(t.stamp)&&(game.vedmak?.inn?.openForPlace||game.vedmak?.inn?.open||game.vedmak?.tavern?.open)?'<button type="button" class="vm-btn gold" data-act-inn title="Открыть корчму и генератор заведений («Покидая Дорогу») для этого поселения"><i class="fa-solid fa-beer-mug-empty"></i> Корчма</button>':""}
            ${!t.personal&&!t.naval&&!_.has(t.stamp)&&game.vedmak?.contracts?.open?'<button type="button" class="vm-btn gold" data-act-contracts title="Открыть Доску заказов поселения и королевства"><i class="fa-solid fa-scroll"></i> Заказы</button>':""}
            ${g()&&!t.personal&&!t.naval&&game.vedmak?.npcForge?.open?'<button type="button" class="vm-btn gold" data-act-forge-npc title="Создать живого НИП в Кузнице с привязкой к этому городу"><i class="fa-solid fa-user-plus"></i> Выковать НИП</button>':""}
            ${vt(t)?'<button type="button" class="vm-btn gold" data-act-bank title="Открыть отделение «Континентального банка»"><i class="fa-solid fa-landmark"></i> Континентальный банк</button>':""}
            ${game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-act-forage title="Поиск алхимических трав и минералов по биому окрестностей"><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
            ${mt()?'<button type="button" class="vm-btn gold" data-act-hunt title="Охота и рыбалка («Путь охотника») в окрестностях"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
            ${F?'<button type="button" class="vm-btn gold" data-act-edit><i class="fa-solid fa-pen"></i> Редактировать</button>':""}
            ${g()&&!t.personal&&!t.naval&&!_.has(t.stamp)?'<button type="button" class="vm-btn" data-act-connect-road title="Автоматически проложить плавную дорогу до ближайшего сухопутного тракта"><i class="fa-solid fa-road"></i> Дорога к тракту</button>':""}
            ${g()&&!t.personal?`<button type="button" class="vm-btn" data-act-toggle-gm><i class="fa-solid ${t.gmOnly?"fa-eye":"fa-eye-slash"}"></i> ${t.gmOnly?"Показать игрокам":"Скрыть от игроков"}</button>`:""}
            ${g()&&t.canonical&&t.hasOverride?'<button type="button" class="vm-btn" data-act-reset><i class="fa-solid fa-rotate-left"></i> Канон</button>':""}
            ${F?'<button type="button" class="vm-btn danger" data-act-delete><i class="fa-solid fa-trash"></i> Удалить</button>':""}
          </div>
        </div>
      </div>
    `,i.classList.add("show"),i.querySelector("[data-ins-close]").onclick=A,i.querySelector("[data-act-wanted-region]")?.addEventListener("click",e=>{let s=e.currentTarget.dataset.actWantedRegion;game.vedmak?.contracts?.open?.({tab:"wanted",region:s}),l.closeCurtain?.()}),i.querySelector("[data-act-open-actor]")?.addEventListener("click",()=>d?.sheet?.render({force:!0})),i.querySelector("[data-act-council]")?.addEventListener("click",()=>game.vedmak?.council?.open?.()),i.querySelector("[data-act-week]")?.addEventListener("click",async()=>{d&&(await game.vedmak?.settlement?.askWeek?.(d),w(t))}),i.querySelector("[data-act-ping]")?.addEventListener("click",e=>{dt({lng:Number(t.lng),lat:Number(t.lat),mapId:r,pull:g()&&e.shiftKey})}),i.querySelector("[data-act-shop]")?.addEventListener("click",async()=>{await game.vedmak?.shop?.openForPlace?.({name:t.ru,tier:t.tier||"town",realmId:t.realm||""})&&l.closeCurtain?.()}),i.querySelector("[data-act-inn]")?.addEventListener("click",async()=>{let e=Number(t.tier)||3,s=e<=1?"large":e>=4?"small":"medium",T=e<=2,o={placeId:t.id,placeName:t.ru,size:s,bigCity:T,realmId:t.realm||""};if(game.vedmak?.inn?.openForPlace)await game.vedmak.inn.openForPlace(o),l.closeCurtain?.();else if(game.vedmak?.inn?.open)await game.vedmak.inn.open(o),l.closeCurtain?.();else if(game.vedmak?.tavern?.open){let m=await game.vedmak.tavern.open(o)??foundry.applications?.instances?.get?.("vedmak-tavern");m&&!m.locked&&(m.game="inn",m.innOpts&&(m.innOpts.sizeKey=s,m.innOpts.bigCity=T),m.render?.()),l.closeCurtain?.()}}),i.querySelector("[data-act-contracts]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({realmId:t.realm||"",placeName:t.ru})&&l.closeCurtain?.()}),i.querySelector("[data-act-forge-npc]")?.addEventListener("click",()=>{game.vedmak?.npcForge?.open?.({location:t.ru||""}),l.closeCurtain?.()});for(let e of i.querySelectorAll("[data-dos-actor]"))e.addEventListener("click",async()=>{(await fromUuid(e.dataset.dosActor))?.sheet?.render({force:!0})});for(let e of i.querySelectorAll("[data-dos-contract]"))e.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:e.dataset.dosContract}),l.closeCurtain?.()});for(let e of i.querySelectorAll("[data-dos-mystery]"))e.addEventListener("click",()=>{game.vedmak?.investigation?.open?.({mysteryId:e.dataset.dosMystery}),l.closeCurtain?.()});i.querySelector("[data-act-bank]")?.addEventListener("click",()=>{game.vedmak?.bank?.open?.({placeName:t.ru,realmId:t.realm||""}),l.closeCurtain?.()}),i.querySelector("[data-act-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:Number(t.lng),lat:Number(t.lat),realmId:t.realm||"",realmName:p}),l.closeCurtain?.()}),i.querySelector("[data-act-hunt]")?.addEventListener("click",()=>{let e=t.realm||"",s=game.vedmak?.continent?.detectContinentBiome?.(Number(t.lng),Number(t.lat),e)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(t.lng),lat:Number(t.lat),biomeKey:s,biome:s,realmId:e,realmName:p,placeName:t.ru||""}),l.closeCurtain?.()}),i.querySelector("[data-act-view-scene]")?.addEventListener("click",async()=>{await f?.view(k?{level:k.id}:{}),l.closeCurtain?.()}),i.querySelector("[data-act-activate-scene]")?.addEventListener("click",async()=>{f&&game.vedmak?.continent?.travelPartyToScene?await game.vedmak.continent.travelPartyToScene(f,{levelId:k?.id??null}):f&&(await f.activate(),k&&await f.view({level:k.id})),l.closeCurtain?.()}),i.querySelector("[data-act-open-journal]")?.addEventListener("click",()=>q?.sheet?.render({force:!0}));for(let e of i.querySelectorAll("[data-route-to]"))e.addEventListener("click",()=>l.ruler?.routeBetween(t.id,e.dataset.routeTo));i.querySelector("[data-act-edit]")?.addEventListener("click",()=>{U({place:t,lng:t.lng,lat:t.lat,personal:t.personal,partyPin:t.partyPin})}),i.querySelector("[data-act-connect-road]")?.addEventListener("click",async()=>{let e=await rt(t,r,350);if(e){if(e.alreadyConnected){ui.notifications?.info?.(`Поселение «${t.ru}» уже стоит прямо на тракте.`);return}if(e.error){ui.notifications?.warn?.(`В радиусе 350 км от «${t.ru}» не найдено сухопутных трактов.`);return}ui.notifications?.info?.(`Проложена «${e.road.ru}» (${e.distKm} км до тракта «${e.roadName}»).`)}}),i.querySelector("[data-act-toggle-gm]")?.addEventListener("click",async()=>{await Y(t,{...t,gmOnly:!t.gmOnly},r);let e=W(r).find(s=>s.id===t.id);w(e)}),i.querySelector("[data-act-reset]")?.addEventListener("click",async()=>{await et(t.id,r);let e=W(r).find(s=>s.id===t.id);w(e)}),i.querySelector("[data-act-delete]")?.addEventListener("click",async()=>{t.partyPin?await lt(t.id,r):t.personal?await nt(t.id,r):await at(t.id,t.custom,r),A(),ui.notifications?.info?.(`Метка «${t.ru}» удалена с карты (без следов на растре).`)})}h(w,"showPlace");function U({place:t=null,lng:r=0,lat:v=0,personal:p=!1,partyPin:$=!1}={}){let S=l.mapId(),E=$||!!t?.partyPin,L=!E&&(p||!!t?.personal),d=L||E,f=!t?.realm&&!d?X(r,v):null,k=ot(),q=d?k.filter(a=>a.group==="medallion"||String(a.id||"").startsWith("med_")):k,I=t?.stamp||(d?"med_camp":"town_fortified"),y=q.some(a=>a.id===I)?I:q[0]?.id||(d?"med_camp":"town_fortified"),R=Q().map(a=>a.properties).sort((a,b)=>a.ru.localeCompare(b.ru,"ru")),j=[...game.actors??[]].sort((a,b)=>a.name.localeCompare(b.name,"ru")),O=[...game.scenes??[]].sort((a,b)=>a.name.localeCompare(b.name,"ru")),M=[...game.journal??[]].sort((a,b)=>a.name.localeCompare(b.name,"ru")),x=`
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название</label>
          <input type="text" name="ru" value="${n(t?.ru||"")}" placeholder="${E?"Например: Наш лагерь / зацепка":L?"Например: Тайник у брода":"Например: Башня Ворона"}">
        </div>
        ${d?`
          <div class="vm-field">
            <label>Видимость</label>
            <input type="text" value="${E?"Всем игрокам и ведущему (метка партии)":"Только вам (личная метка)"}" disabled>
          </div>
        `:`
          <div class="vm-field">
            <label>Ранг поселения</label>
            <select name="tier">
              ${Object.entries(V).map(([a,b])=>`<option value="${a}" ${Number(t?.tier||3)===Number(a)?"selected":""}>${n(b)}</option>`).join("")}
            </select>
          </div>
        `}
      </div>

      <div class="vm-field">
        <label>${d?"Значок метки (гравёрный медальон)":"3/4-миниатюра постройки или медальон"}</label>
        <div class="vm-stamp-preview-bar">
          <div class="vm-stamp-preview-ico" data-stamp-prev-ico>${C(y,"",{deferPending:!0})}</div>
          <div class="vm-stamp-preview-meta">
            <small>Выбранный значок</small>
            <b data-stamp-prev-lbl>${n(q.find(a=>a.id===y)?.label||y)}</b>
          </div>
          ${d?"":'<input type="text" class="vm-stamp-filter" data-stamp-filter placeholder="Фильтр иконок…" autocomplete="off">'}
        </div>
        <div class="vm-stamp-grid" data-stamp-grid>
          ${q.map(a=>`
            <button type="button" class="vm-stamp-opt ${a.id===y?"selected":""}" data-stamp-id="${n(a.id)}" data-stamp-label="${n(a.label)}" title="${n(a.label)}">
              <span class="vm-stamp-thumb">${C(a.id,"",{deferPending:!0})}</span>
              <span class="vm-stamp-name">${n(a.label)}</span>
            </button>
          `).join("")}
        </div>
        <input type="hidden" name="stamp" value="${n(y)}">
      </div>

      ${d?"":`
        <div class="vm-row3">
          <div class="vm-field">
            <label>Королевство / край</label>
            <select name="realm">
              <option value="">— Дикие земли —</option>
              ${R.map(a=>`<option value="${n(a.id)}" ${(t?.realm??f?.id??"")===a.id?"selected":""}>${n(a.ru)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Масштаб штампа</label>
            <input type="number" name="scale" step="0.1" min="0.4" max="2.5" value="${Number(t?.scale||1)}">
          </div>
          <div class="vm-field">
            <label>Своя картинка (URL)</label>
            <input type="text" name="customImg" value="${n(t?.customImg||"")}" placeholder="необязательно">
          </div>
        </div>
        <div class="vm-row3">
          <div class="vm-field">
            <label>Поселение / Актёр</label>
            <select name="actorUuid">
              <option value="">— нет —</option>
              ${j.map(a=>`<option value="${n(a.uuid)}" ${t?.actorUuid===a.uuid?"selected":""}>[${n(a.type)}] ${n(a.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Сцена</label>
            <select name="sceneUuid">
              <option value="">— нет —</option>
              ${O.map(a=>`<option value="${n(a.uuid)}" ${t?.sceneUuid===a.uuid?"selected":""}>${n(a.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Этаж прибытия (v14)</label>
            <select name="sceneLevelId">
              <option value="">— стартовый этаж —</option>
              ${(()=>{let a=t?.sceneUuid?fromUuidSync(t.sceneUuid):null;return(a?.levels?.sorted?[...a.levels.sorted]:[]).map(P=>`<option value="${n(P.id)}" ${t?.sceneLevelId===P.id?"selected":""}>${n(P.name)}</option>`).join("")})()}
            </select>
          </div>
          <div class="vm-field">
            <label>Журнал</label>
            <select name="journalUuid">
              <option value="">— нет —</option>
              ${M.map(a=>`<option value="${n(a.uuid)}" ${t?.journalUuid===a.uuid?"selected":""}>${n(a.name)}</option>`).join("")}
            </select>
          </div>
        </div>
      `}

      <div class="vm-field">
        <label>Описание ${L?"(только для вас)":"(видно всей партии)"}</label>
        <textarea name="desc" rows="2">${n(t?.desc||"")}</textarea>
      </div>

      ${d?"":`
        <div class="vm-field">
          <label>Тайные заметки ведущего</label>
          <textarea name="gmNotes" rows="2">${n(t?.gmNotes||"")}</textarea>
        </div>
        <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть метку от игроков (только ведущему)</label>
      `}
    `;z(t?`Редактировать: ${t.ru}`:E?"Новая метка партии":L?"Новая личная метка":"Новое поселение / метка",x,(a,b)=>{c(a);let P=a.querySelector('input[name="stamp"]'),F=a.querySelector("[data-stamp-prev-ico]"),B=a.querySelector("[data-stamp-prev-lbl]"),H=a.querySelector("[data-stamp-filter]"),e=[...a.querySelectorAll("[data-stamp-id]")];for(let o of e)o.onclick=()=>{e.forEach(N=>N.classList.remove("selected")),o.classList.add("selected"),P.value=o.dataset.stampId,F&&(F.innerHTML=C(o.dataset.stampId)),B&&(B.textContent=o.dataset.stampLabel||o.dataset.stampId)};H&&(H.oninput=()=>{let o=H.value.trim().toLowerCase();for(let N of e){let m=(N.dataset.stampLabel||N.dataset.stampId||"").toLowerCase();N.style.display=!o||m.includes(o)?"":"none"}});let s=a.querySelector('select[name="sceneUuid"]'),T=a.querySelector('select[name="sceneLevelId"]');s&&T&&s.addEventListener("change",()=>{let o=s.value?fromUuidSync(s.value):null,N=o?.levels?.sorted?[...o.levels.sorted]:[];T.innerHTML='<option value="">— стартовый этаж —</option>'+N.map(m=>`<option value="${n(m.id)}">${n(m.name)}</option>`).join("")}),a.querySelector("[data-m-save]").onclick=async()=>{let o=h(D=>a.querySelector(`[name="${D}"]`)?.value??"","val"),N={ru:o("ru").trim()||(E?"Метка партии":L?"Моя метка":"Новое поселение"),tier:d?4:Number(o("tier")||3),stamp:P.value,realm:d?"":o("realm"),scale:d?1:Number(o("scale")||1),customImg:d?"":o("customImg").trim(),actorUuid:d?"":o("actorUuid"),sceneUuid:d?"":o("sceneUuid"),sceneLevelId:d?"":o("sceneLevelId"),journalUuid:d?"":o("journalUuid"),desc:o("desc").trim(),gmNotes:d?"":o("gmNotes").trim(),gmOnly:d?!1:!!a.querySelector('[name="gmOnly"]')?.checked,lng:Number(t?.lng??r),lat:Number(t?.lat??v),personal:L,partyPin:E},m=await Y(t,N,S);b(),m&&w(W(S).find(D=>D.id===m.id)??m)}})}h(U,"openPlaceModal"),Object.assign(u,{showPlace:w,openPlaceModal:U})}h(yt,"installPlaces");export{yt as installPlaces};
