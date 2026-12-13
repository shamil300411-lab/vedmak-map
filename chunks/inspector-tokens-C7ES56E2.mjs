/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{e as P,f as Y,g as ee,h as _,j as O}from"./chunk-4D5DKFES.mjs";import{a as B}from"./chunk-KNCJ5P73.mjs";import{o as X}from"./chunk-QPUN3YR7.mjs";import{w as Z}from"./chunk-NNIKHEK4.mjs";import"./chunk-7HFXEJBL.mjs";import"./chunk-IR26F2ZF.mjs";import"./chunk-YJGTOJ3B.mjs";import{A as H,h as L,p as j,q as C,s as V,t as J,u as A,v as Q,w as F,x as I}from"./chunk-C2GEA3MS.mjs";import{l as b,r as o}from"./chunk-LMMPBSUV.mjs";import{a as S}from"./chunk-PJL4UZ3E.mjs";function te(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}S(te,"canOpenMapHunt");function ce(U){let{inspectorEl:r,ctx:f,closeInspector:h,openModal:E}=U;function $(n){if(!n)return h();let d=f.mapId(),e=L("tokens",d).find(l=>l.id===n.id)??n;U.current={type:"token",id:e.id};let s=X(Number(e.lng),Number(e.lat));if(e.isGroup){let l=ee(e),g=l.map(a=>a.actor).filter(a=>a?.type==="unit"),x=g.reduce((a,u)=>a+(Number(u.system?.soldiers)||0),0),M=l.some(a=>a.kind==="character"),w={character:"Персонаж",monster:"Чудовище",unit:"Войско",settlement:"Поселение",loot:"Обоз / лавка"},v=l.slice(0,4),G=e.img?`<img src="${o(e.img)}" alt="" style="border-radius:50%;object-fit:cover">`:v.length>=2?`<span class="vm-grp-mosaic n-${v.length}" style="width:100%;height:100%;border-radius:50%">${v.map(a=>`<img src="${o(a.img)}" alt="">`).join("")}</span>`:`<img src="${o(v[0]?.img||"icons/svg/mystery-man.svg")}" alt="" style="border-radius:50%;object-fit:cover">`;r.innerHTML=`
        <div class="vm-ins-head">
          <div class="vm-ins-thumb" style="border-radius:50%;overflow:hidden;border:2px solid ${o(e.color||"#cfb074")}">${G}</div>
          <div class="vm-ins-title">
            <h3>${o(e.name||"Группа")}</h3>
            <div class="vm-ins-meta">
              <span class="vm-badge"><i class="fa-solid fa-users"></i> Группа (${l.length})</span>
              ${s?`<span class="vm-badge">${o(s.ru)}</span>`:""}
              ${e.party?'<span class="vm-badge" style="border-color:#b8432c;color:#f3bfb1">Отряд игроков</span>':""}
              ${x?`<span class="vm-badge">Воинов: ${x}</span>`:""}
              ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
            </div>
          </div>
          <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="vm-ins-body">
          <div class="vm-section">
            <div class="vm-section-title" style="display:flex;justify-content:space-between;align-items:center">
              <span>Участники группы (${l.length})</span>
              ${b()?'<button type="button" class="vm-btn vm-btn-xs gold" data-grp-add><i class="fa-solid fa-user-plus"></i> Добавить</button>':""}
            </div>
            <div class="vm-grp-roster">
              ${l.map((a,u)=>`
                <div class="vm-grp-row" data-member-id="${o(a.id)}">
                  <img class="vm-grp-ava" src="${o(a.img)}" alt="">
                  <div class="vm-grp-info">
                    <b>${o(a.name)}${a.gmOnly?' <i class="fa-solid fa-eye-slash" title="Скрыт от игроков" style="font-size:10px;opacity:.7"></i>':""}</b>
                    <small>${o(w[a.kind]||a.kind)}${a.actor?.type==="unit"?` · ${a.actor.system?.soldiers??0} бойцов`:""}</small>
                  </div>
                  <div class="vm-grp-row-acts">
                    ${a.actor?`<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-open="${o(a.id)}" title="Открыть лист актёра"><i class="fa-solid fa-id-card"></i></button>`:""}
                    ${b()&&u>0?`<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-lead="${o(a.id)}" title="Сделать первым (на передний план)"><i class="fa-solid fa-crown"></i></button>`:""}
                    ${b()?`<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-detach="${o(a.id)}" title="Вывести участника из группы на карту"><i class="fa-solid fa-arrow-right-from-bracket"></i></button>`:""}
                    ${b()?`<button type="button" class="vm-btn danger icon-only vm-btn-xs" data-mem-del="${o(a.id)}" title="Удалить участника"><i class="fa-solid fa-xmark"></i></button>`:""}
                  </div>
                </div>
              `).join("")}
            </div>
          </div>

          <div class="vm-section">
            <div class="vm-section-title">Действия группы</div>
            <div class="vm-link-row">
              ${(e.party||M)&&game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-tk-forage><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
              ${(e.party||M)&&te()?'<button type="button" class="vm-btn gold" data-tk-hunt title="Охота и рыбалка («Путь охотника») в этой местности"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
              ${b()&&(g.length||e.party)?`<button type="button" class="vm-btn gold" data-tk-march title="${g.length?"Начать замер и воинский марш по линейке (24 км/дн)":"Начать замер и поход по линейке от этой группы"}"><i class="fa-solid fa-route"></i> Марш по линейке</button>`:""}
              ${g.length&&game.vedmak?.army?.battle?`<button type="button" class="vm-btn gold" data-grp-battle><i class="fa-solid fa-shield-halved"></i> Битва армий (${g.length})</button>`:""}
              ${b()?'<button type="button" class="vm-btn" data-grp-edit><i class="fa-solid fa-pen"></i> Название / цвет</button>':""}
              ${b()?`<button type="button" class="vm-btn" data-tk-patrol title="Автоматический маршрут патруля или каравана по календарю"><i class="fa-solid fa-arrows-spin"></i> ${e.patrol?.enabled?"Патруль (вкл)":"Патруль…"}</button>`:""}
              ${b()?`<button type="button" class="vm-btn" data-tk-party><i class="fa-solid fa-flag"></i> ${e.party?"Снять отряд":"Отряд игроков"}</button>`:""}
              ${b()?'<button type="button" class="vm-btn gold" data-grp-ungroup><i class="fa-solid fa-object-ungroup"></i> Разделить группу</button>':""}
              ${b()?'<button type="button" class="vm-btn danger" data-tk-del><i class="fa-solid fa-trash"></i> Удалить группу</button>':""}
            </div>
          </div>
        </div>
      `,r.classList.add("show"),r.querySelector("[data-ins-close]").onclick=h;for(let a of r.querySelectorAll("[data-mem-open]"))a.onclick=()=>{l.find(k=>k.id===a.dataset.memOpen)?.actor?.sheet?.render({force:!0})};for(let a of r.querySelectorAll("[data-mem-lead]"))a.onclick=async()=>{let u=[...e.members??[]],k=u.findIndex(N=>N.id===a.dataset.memLead);if(k>0){let[N]=u.splice(k,1);u.unshift(N);let T=await I(e.id,{members:u},d);T&&$(T)}};for(let a of r.querySelectorAll("[data-mem-detach]"))a.onclick=async()=>{let u=_(f.getMap?.()),k=await Q(e.id,a.dataset.memDetach,{offsetLng:u,offsetLat:u*.35},d);if(k)if(k.dissolved)ui.notifications?.info?.("В группе остался один участник — группа распущена на отдельные фишки."),h();else{let N=L("tokens",d).find(T=>T.id===e.id);N?$(N):h()}};for(let a of r.querySelectorAll("[data-mem-del]"))a.onclick=async()=>{let u=(e.members??[]).filter(k=>k.id!==a.dataset.memDel);if(u.length===0)await C(e.id,d),h();else if(u.length===1)await I(e.id,{members:u},d),await A(e.id,{ringDeg:0},d),h();else{let k=await I(e.id,{members:u},d);k&&$(k)}};r.querySelector("[data-grp-add]")?.addEventListener("click",()=>W(e)),r.querySelector("[data-grp-edit]")?.addEventListener("click",()=>K(e)),r.querySelector("[data-tk-patrol]")?.addEventListener("click",()=>D(e)),r.querySelector("[data-grp-battle]")?.addEventListener("click",()=>game.vedmak?.army?.battle?.(g)),r.querySelector("[data-tk-forage]")?.addEventListener("click",()=>{let a=l.find(u=>u.actor?.type==="character"&&u.actor.isOwner)?.actor??null;game.vedmak?.continent?.openMapForageDialog?.({lng:Number(e.lng),lat:Number(e.lat),realmId:s?.id||"",realmName:s?.ru||"",actor:a}),f.closeCurtain?.()}),r.querySelector("[data-tk-hunt]")?.addEventListener("click",()=>{let a=l.find(N=>N.actor?.type==="character"&&N.actor.isOwner)?.actor??null,u=s?.id||"",k=game.vedmak?.continent?.detectContinentBiome?.(Number(e.lng),Number(e.lat),u)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(e.lng),lat:Number(e.lat),biomeKey:k,biome:k,realmId:u,realmName:s?.ru||"",placeName:"",actor:a}),f.closeCurtain?.()}),r.querySelector("[data-tk-march]")?.addEventListener("click",()=>{f.ruler?.startMarchFromToken?.(e,{pace:g.length?"army":null}),h()}),r.querySelector("[data-tk-party]")?.addEventListener("click",async()=>{let a=await I(e.id,{party:!e.party},d);a?.party&&await O([a.id],d),a&&$(a)}),r.querySelector("[data-grp-ungroup]")?.addEventListener("click",async()=>{let a=await A(e.id,{ringDeg:_(f.getMap?.())},d);P(),h(),ui.notifications?.info?.(`Группа «${e.name}» разделена на ${a.length} фишек.`)}),r.querySelector("[data-tk-del]")?.addEventListener("click",async()=>{await C(e.id,d),P(),h()});return}let t=n.actor??(e.actorUuid?fromUuidSync(e.actorUuid):null),y=t?.name||e.name||"Фишка",i=t?.img||e.img||"icons/svg/mystery-man.svg",p=t?.type||e.kind||"character",q=L("tokens",d).filter(l=>l.id!==e.id),m=!!t&&(b()||t.testUserPermission?.(game.user,"OBSERVER")!==!1),c="";if(t?.type==="unit"&&m){let l=t.system??{};c=`
        <div class="vm-section">
          <div class="vm-section-title">Воинский отряд</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Численность</small><b>${l.soldiers??0}</b></div>
            <div class="vm-settlement-cell"><small>Боевой дух</small><b>${l.morale??0}</b></div>
            <div class="vm-settlement-cell"><small>Выучка</small><b>${l.training??0}</b></div>
            <div class="vm-settlement-cell"><small>Оружие / Броня</small><b>${l.weapons??0} / ${l.armor??0}</b></div>
          </div>
          <div class="vm-link-row">
            ${b()?'<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и воинский марш этого отряда по линейке (24 км/дн)"><i class="fa-solid fa-route"></i> Марш по линейке</button>':""}
            ${game.vedmak?.army?.battle?'<button type="button" class="vm-btn gold" data-tk-battle><i class="fa-solid fa-shield-halved"></i> Открыть битву армий</button>':""}
          </div>
        </div>
      `}else if(t?.type==="settlement"&&m){let l=t.system??{};c=`
        <div class="vm-section">
          <div class="vm-section-title">Владение на карте</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Семьи</small><b>${l.families??0}</b></div>
            <div class="vm-settlement-cell"><small>Одобрение</small><b>${l.approval??0} / 10</b></div>
            <div class="vm-settlement-cell"><small>Казна</small><b>${l.wealth??0}</b></div>
            <div class="vm-settlement-cell"><small>Контроль</small><b>${l.control??0}</b></div>
          </div>
          <div class="vm-link-row">
            ${game.vedmak?.council?.open?'<button type="button" class="vm-btn" data-tk-council><i class="fa-solid fa-crown"></i> Совет правителя</button>':""}
            ${b()&&game.vedmak?.settlement?.askWeek?'<button type="button" class="vm-btn" data-tk-week><i class="fa-solid fa-calendar-check"></i> Неделя прошла</button>':""}
          </div>
        </div>
      `}r.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb"><img src="${o(i)}" alt="" style="border-radius:50%;object-fit:cover"></div>
        <div class="vm-ins-title">
          <h3>${o(y)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${o(p)}</span>
            ${s?`<span class="vm-badge">${o(s.ru)}</span>`:""}
            ${e.party?'<span class="vm-badge">Отряд</span>':""}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${c}
        <div class="vm-link-row">
          ${m?'<button type="button" class="vm-btn gold" data-tk-open><i class="fa-solid fa-id-card"></i> Открыть лист актёра</button>':""}
          ${b()&&!t&&p==="unit"?'<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и воинский марш по линейке (24 км/дн)"><i class="fa-solid fa-route"></i> Марш по линейке</button>':""}
          ${b()&&e.party&&p!=="unit"?'<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и поход по линейке от этой фишки"><i class="fa-solid fa-route"></i> Поход по линейке</button>':""}
          ${(e.party||p==="character")&&game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-tk-forage><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
          ${(e.party||p==="character")&&te()?'<button type="button" class="vm-btn gold" data-tk-hunt title="Охота и рыбалка («Путь охотника») в этой местности"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
          ${b()&&q.length?'<button type="button" class="vm-btn gold" data-tk-group title="Объединить эту фишку с другими фишками карты в группу"><i class="fa-solid fa-object-group"></i> В группу…</button>':""}
          ${b()?`<button type="button" class="vm-btn" data-tk-patrol title="Автоматический маршрут патруля или каравана по календарю"><i class="fa-solid fa-arrows-spin"></i> ${e.patrol?.enabled?"Патруль (вкл)":"Патруль…"}</button>`:""}
          ${b()?`<button type="button" class="vm-btn" data-tk-party><i class="fa-solid fa-flag"></i> ${e.party?"Убрать из отряда":"В отряд"}</button>`:""}
          ${b()?`<button type="button" class="vm-btn" data-tk-gm><i class="fa-solid ${e.gmOnly?"fa-eye":"fa-eye-slash"}"></i> ${e.gmOnly?"Показать игрокам":"Скрыть"}</button>`:""}
          ${b()?'<button type="button" class="vm-btn danger" data-tk-del><i class="fa-solid fa-trash"></i> Убрать с карты</button>':""}
        </div>
      </div>
    `,r.classList.add("show"),r.querySelector("[data-ins-close]").onclick=h,r.querySelector("[data-tk-open]")?.addEventListener("click",()=>t?.sheet?.render({force:!0})),r.querySelector("[data-tk-battle]")?.addEventListener("click",()=>game.vedmak?.army?.battle?.([t])),r.querySelector("[data-tk-council]")?.addEventListener("click",()=>game.vedmak?.council?.open?.()),r.querySelector("[data-tk-week]")?.addEventListener("click",async()=>{t&&(await game.vedmak?.settlement?.askWeek?.(t),$({...e,actor:t}))}),r.querySelector("[data-tk-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:Number(e.lng),lat:Number(e.lat),realmId:s?.id||"",realmName:s?.ru||"",actor:t?.type==="character"&&t.isOwner?t:null}),f.closeCurtain?.()}),r.querySelector("[data-tk-hunt]")?.addEventListener("click",()=>{let l=s?.id||"",g=game.vedmak?.continent?.detectContinentBiome?.(Number(e.lng),Number(e.lat),l)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(e.lng),lat:Number(e.lat),biomeKey:g,biome:g,realmId:l,realmName:s?.ru||"",placeName:"",actor:t?.type==="character"&&t.isOwner?t:null}),f.closeCurtain?.()}),r.querySelector("[data-tk-march]")?.addEventListener("click",()=>{f.ruler?.startMarchFromToken?.(e,{pace:p==="unit"?"army":null}),h()}),r.querySelector("[data-tk-group]")?.addEventListener("click",()=>z(e)),r.querySelector("[data-tk-patrol]")?.addEventListener("click",()=>D(e)),r.querySelector("[data-tk-party]")?.addEventListener("click",async()=>{let l=!e.party;await j({...e,party:l},d),await O([e.id],d),$({...e,party:l})}),r.querySelector("[data-tk-gm]")?.addEventListener("click",async()=>{await j({...e,gmOnly:!e.gmOnly},d),$({...e,gmOnly:!e.gmOnly})}),r.querySelector("[data-tk-del]")?.addEventListener("click",async()=>{await C(e.id,d),h()})}S($,"showToken");function R(n){let d=f.mapId(),e=L("tokens",d),s=new Set(n??[]),t=e.filter(c=>s.has(c.id));if(t.length<2)return;let y=V(t),i=t.find(c=>c.isGroup),p=i?.color||"#cfb074",q=t.some(c=>c.party)||t.every(c=>c.kind==="character"),m=`
      <div class="vm-field">
        <label>Название группы (отряда / каравана / войска)</label>
        <input type="text" name="name" value="${o(y)}" placeholder="Отряд Геральта">
      </div>
      <div class="vm-field">
        <label>Цвет оправы медальона группы</label>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <input type="color" name="color" value="${o(p)}" style="width:42px;height:30px;padding:1px">
          ${B.slice(0,8).map(([c,l])=>`<button type="button" class="vm-swatch" data-grp-sw="${c}" title="${o(l)}" style="background:${c}"></button>`).join("")}
        </div>
      </div>
      <div class="vm-field">
        <label>Состав (${t.length} шт. будет объединено в одну фишку)</label>
        <div style="display:flex;flex-wrap:wrap;gap:5px">
          ${t.map(c=>`<span class="vm-badge">${o(c.name)}</span>`).join("")}
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="party" ${q?"checked":""}> Считать отрядом игроков (работает с линейкой «Поход отряда», туманом войны и сменой региона)</label>
    `;E(i?`Добавить в группу «${i.name}»`:"Объединить фишки в группу",m,(c,l)=>{let g=c.querySelector('[name="color"]');for(let x of c.querySelectorAll("[data-grp-sw]"))x.onclick=()=>{g.value=x.dataset.grpSw};c.querySelector("[data-m-save]").innerHTML='<i class="fa-solid fa-object-group"></i> Объединить',c.querySelector("[data-m-save]").onclick=async()=>{let x=c.querySelector('[name="name"]').value.trim()||y,M=g.value||"#cfb074",w=!!c.querySelector('[name="party"]').checked,v=await J(n,{name:x,color:M,party:w},d);v?.id&&await O([v.id],d),l(),v&&(Y([v.id]),$(v),ui.notifications?.info?.(`Создана группа «${v.name}» (${v.members.length} уч.).`))}})}S(R,"openCreateGroupModal");function K(n){let d=f.mapId(),e=`
      <div class="vm-field">
        <label>Название группы</label>
        <input type="text" name="name" value="${o(n.name||"Группа")}">
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Цвет оправы</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <input type="color" name="color" value="${o(n.color||"#cfb074")}" style="width:42px;height:30px;padding:1px">
            ${B.slice(0,6).map(([s,t])=>`<button type="button" class="vm-swatch" data-grp-sw="${s}" title="${o(t)}" style="background:${s}"></button>`).join("")}
          </div>
        </div>
        <div class="vm-field">
          <label>Своя иконка / герб (пусто = мозаика портретов)</label>
          <input type="text" name="img" value="${o(n.img||"")}" placeholder="необязательно">
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="party" ${n.party?"checked":""}> Отряд игроков (поход, туман, регион)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${n.gmOnly?"checked":""}> Скрыть всю группу от игроков</label>
    `;E(`Настройки группы: ${n.name}`,e,(s,t)=>{let y=s.querySelector('[name="color"]');for(let i of s.querySelectorAll("[data-grp-sw]"))i.onclick=()=>{y.value=i.dataset.grpSw};s.querySelector("[data-m-save]").onclick=async()=>{let i=await I(n.id,{name:s.querySelector('[name="name"]').value.trim()||n.name,color:y.value||"#cfb074",img:s.querySelector('[name="img"]').value.trim(),party:!!s.querySelector('[name="party"]').checked,gmOnly:!!s.querySelector('[name="gmOnly"]').checked},d);t(),i&&$(i)}})}S(K,"openEditGroupModal");function W(n){let d=f.mapId(),e=L("tokens",d).filter(i=>i.id!==n.id),s=new Set((n.members??[]).map(i=>i.actorUuid).filter(Boolean)),t=[...game.actors??[]].filter(i=>!s.has(i.uuid)).sort((i,p)=>i.name.localeCompare(p.name,"ru")),y=`
      ${e.length?`
        <div class="vm-field">
          <label>Присоединить существующую фишку с карты</label>
          <select name="tokenId">
            <option value="">— выбрать фишку на карте —</option>
            ${e.map(i=>`<option value="${o(i.id)}">${o(i.name)}${i.isGroup?` (группа, ${i.members?.length??0})`:""}</option>`).join("")}
          </select>
        </div>
      `:""}
      <div class="vm-field">
        <label>${e.length?"Или добавить нового актёра из мира":"Добавить актёра из мира"}</label>
        <select name="actorUuid">
          <option value="">— выбрать актёра —</option>
          ${t.map(i=>`<option value="${o(i.uuid)}">[${o(i.type)}] ${o(i.name)}</option>`).join("")}
        </select>
      </div>
    `;E(`Добавить в «${n.name}»`,y,(i,p)=>{i.querySelector("[data-m-save]").innerHTML='<i class="fa-solid fa-user-plus"></i> Добавить',i.querySelector("[data-m-save]").onclick=async()=>{let q=i.querySelector('[name="tokenId"]')?.value||"",m=i.querySelector('[name="actorUuid"]')?.value||"",c=null;if(q)c=await F(n.id,{tokenId:q},d);else if(m){let l=await fromUuid(m);l&&(c=await F(n.id,{member:{actorUuid:l.uuid,name:l.name,img:l.img,kind:l.type,party:l.type==="character"&&l.hasPlayerOwner,gmOnly:l.type==="monster"}},d))}p(),c&&$(c)}})}S(W,"openAddMemberModal");function z(n){let d=f.mapId(),e=L("tokens",d).filter(t=>t.id!==n.id);if(!e.length)return;let s=`
      <div class="vm-field">
        <label>Выберите фишки или существующую группу для объединения с «${o(n.name)}»</label>
        <div class="vm-grp-roster" style="max-height:220px;overflow-y:auto">
          ${e.map(t=>`
            <label class="vm-check" style="padding:5px 7px;background:rgba(255,255,255,0.03);border-radius:4px">
              <input type="checkbox" name="pickId" value="${o(t.id)}">
              <span>${o(t.name)}${t.isGroup?` (группа · ${t.members?.length??0})`:""}</span>
            </label>
          `).join("")}
        </div>
      </div>
    `;E(`Объединить «${n.name}» в группу`,s,(t,y)=>{t.querySelector("[data-m-save]").innerHTML='<i class="fa-solid fa-object-group"></i> Далее',t.querySelector("[data-m-save]").onclick=()=>{let i=[n.id,...[...t.querySelectorAll('input[name="pickId"]:checked')].map(p=>p.value)];if(i.length<2){ui.notifications?.warn?.("Отметьте хотя бы одну фишку для объединения.");return}y(),R(i)}})}S(z,"openJoinGroupModal");function ae({lng:n=0,lat:d=0}={}){let e=[...game.actors??[]].sort((t,y)=>t.name.localeCompare(y.name,"ru"));if(!e.length){ui.notifications?.warn?.("В мире пока нет актёров для размещения на карте.");return}let s=`
      <div class="vm-field">
        <label>Выберите актёра (персонаж, поселение, отряд/армия, чудовище)</label>
        <select name="actorUuid">
          ${e.map(t=>`<option value="${o(t.uuid)}">[${o(t.type)}] ${o(t.name)}</option>`).join("")}
        </select>
      </div>
      <label class="vm-check"><input type="checkbox" name="party"> Отметить значком отряда игроков</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly"> Скрыть фишку от игроков (только ведущему)</label>
    `;E("Разместить фишку актёра на карте",s,(t,y)=>{t.querySelector("[data-m-save]").onclick=async()=>{let i=t.querySelector('[name="actorUuid"]').value,p=await fromUuid(i);if(!p)return;let q=await j({actorUuid:p.uuid,name:p.name,img:p.img,kind:p.type,lng:Number(n),lat:Number(d),party:!!t.querySelector('[name="party"]').checked,gmOnly:!!t.querySelector('[name="gmOnly"]').checked},f.mapId());q?.id&&await O([q.id],f.mapId()),y()}})}S(ae,"openTokenPickerModal");function D(n){let d=f.mapId(),e=Z(d).filter(m=>!m.personal&&Number.isFinite(Number(m.lng))&&Number.isFinite(Number(m.lat))).sort((m,c)=>m.ru.localeCompare(c.ru,"ru")),s=n.patrol??null,t=S((m="")=>['<option value="">— не выбрано —</option>',`<option value="__cur__" ${m==="Текущая позиция"?"selected":""}>Текущая позиция (${Number(n.lng).toFixed(2)}, ${Number(n.lat).toFixed(2)})</option>`,...e.map(c=>`<option value="${o(c.id)}" ${c.ru===m?"selected":""}>${o(c.ru)}</option>`)].join(""),"placeOpts"),y=s?.points?.[0]?.label??"Текущая позиция",i=s?.points?.[1]?.label??"",p=s?.points?.[2]?.label??"",q=`
      <p style="font-size:12px;color:var(--vm-dim);margin:0 0 8px">Фишка будет автоматически продвигаться вдоль маршрута при смене дней в календаре (или по кнопке «Патрули +1 дн.»).</p>
      <div class="vm-field"><label>Точка 1 (старт)</label><select name="wp0">${t(y)}</select></div>
      <div class="vm-field"><label>Точка 2 (цель)</label><select name="wp1">${t(i)}</select></div>
      <div class="vm-field"><label>Точка 3 (необязательно)</label><select name="wp2">${t(p)}</select></div>
      <div class="vm-row2">
        <div class="vm-field"><label>Скорость (км/день)</label><input type="number" name="speed" min="5" max="300" value="${Number(s?.speedKmDay||28)}"></div>
        <div class="vm-field"><label>Режим</label>
          <select name="mode">
            <option value="bounce" ${(s?.mode||"bounce")==="bounce"?"selected":""}>Туда-обратно</option>
            <option value="loop" ${s?.mode==="loop"?"selected":""}>По кругу</option>
          </select>
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="enabled" ${s?s.enabled?"checked":"":"checked"}> Включить автодвижение по календарю</label>
    `;E(`Патруль / караван: ${n.name}`,q,(m,c)=>{m.querySelector("[data-m-save]").onclick=async()=>{let l=S(w=>{if(!w)return null;if(w==="__cur__")return{lng:Number(n.lng),lat:Number(n.lat),label:"Текущая позиция"};let v=e.find(G=>G.id===w);return v?{lng:Number(v.lng),lat:Number(v.lat),label:v.ru}:null},"resolveWp"),g=!!m.querySelector('[name="enabled"]').checked,x=["wp0","wp1","wp2"].map(w=>l(m.querySelector(`[name="${w}"]`)?.value)).filter(Boolean);if(!g||x.length<2){await H(n.id,null,d),c();let w=L("tokens",d).find(v=>v.id===n.id);w&&$(w),ui.notifications?.info?.("Патруль отключён.");return}let M=await H(n.id,{enabled:!0,speedKmDay:Number(m.querySelector('[name="speed"]')?.value)||28,mode:m.querySelector('[name="mode"]')?.value||"bounce",points:x},d);c(),M&&$(M),ui.notifications?.info?.(`Маршрут патруля для «${n.name}» сохранён (${x.length} точки).`)}})}S(D,"openPatrolModal"),Object.assign(U,{showToken:$,openCreateGroupModal:R,openEditGroupModal:K,openAddMemberModal:W,openJoinGroupModal:z,openTokenPickerModal:ae,openPatrolModal:D})}S(ce,"installTokens");export{ce as installTokens};
