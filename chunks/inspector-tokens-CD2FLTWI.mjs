/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{e as _,f as Y,g as ee,h as P,j as T}from"./chunk-WYBCSCV5.mjs";import{a as R}from"./chunk-KNCJ5P73.mjs";import{o as X}from"./chunk-JWFTNBZS.mjs";import{w as Z}from"./chunk-R6QOCZHQ.mjs";import"./chunk-VZSWLDCN.mjs";import"./chunk-3YSYYRO2.mjs";import{A as F,h as L,p as C,q as U,s as z,t as J,u as G,v as Q,w as H,x as I}from"./chunk-YNVEWDTV.mjs";import"./chunk-7HFXEJBL.mjs";import{l as b,r as i}from"./chunk-LMMPBSUV.mjs";import{a as q}from"./chunk-PJL4UZ3E.mjs";function te(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}q(te,"canOpenMapHunt");function re(D){let{inspectorEl:m,ctx:k,closeInspector:x,openModal:E}=D;function w(l){if(!l)return x();let r=k.mapId(),e=L("tokens",r).find(o=>o.id===l.id)??l;D.current={type:"token",id:e.id};let n=X(Number(e.lng),Number(e.lat)),a=q(o=>!!o&&(b()||!!o.testUserPermission?.(game.user,CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER)),"canObserveActor");if(e.isGroup){let o=ee(e),v=o.map(t=>t.actor).filter(t=>t?.type==="unit"&&a(t)),M=v.reduce((t,u)=>t+(Number(u.system?.soldiers)||0),0),S=o.some(t=>t.kind==="character"),h={character:"Персонаж",monster:"Чудовище",unit:"Войско",settlement:"Поселение",loot:"Обоз / лавка"},O=o.slice(0,4),le=e.img?`<img src="${i(e.img)}" alt="" style="border-radius:50%;object-fit:cover">`:O.length>=2?`<span class="vm-grp-mosaic n-${O.length}" style="width:100%;height:100%;border-radius:50%">${O.map(t=>`<img src="${i(t.img)}" alt="">`).join("")}</span>`:`<img src="${i(O[0]?.img||"icons/svg/mystery-man.svg")}" alt="" style="border-radius:50%;object-fit:cover">`;m.innerHTML=`
        <div class="vm-ins-head">
          <div class="vm-ins-thumb" style="border-radius:50%;overflow:hidden;border:2px solid ${i(e.color||"#cfb074")}">${le}</div>
          <div class="vm-ins-title">
            <h3>${i(e.name||"Группа")}</h3>
            <div class="vm-ins-meta">
              <span class="vm-badge"><i class="fa-solid fa-users"></i> Группа (${o.length})</span>
              ${n?`<span class="vm-badge">${i(n.ru)}</span>`:""}
              ${e.party?'<span class="vm-badge" style="border-color:#b8432c;color:#f3bfb1">Отряд игроков</span>':""}
              ${v.length&&M?`<span class="vm-badge">Воинов: ${M}</span>`:""}
              ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
            </div>
          </div>
          <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="vm-ins-body">
          <div class="vm-section">
            <div class="vm-section-title">
              <span>Участники группы (${o.length})</span>
              ${b()?'<button type="button" class="vm-btn vm-btn-xs gold" data-grp-add><i class="fa-solid fa-user-plus"></i> Добавить</button>':""}
            </div>
            <div class="vm-grp-roster">
              ${o.map((t,u)=>{let f=a(t.actor);return`
                <div class="vm-grp-row" data-member-id="${i(t.id)}">
                  <img class="vm-grp-ava" src="${i(t.img)}" alt="">
                  <div class="vm-grp-info">
                    <b>${i(t.name)}${t.gmOnly?' <i class="fa-solid fa-eye-slash" title="Скрыт от игроков" style="font-size:10px;opacity:.7"></i>':""}</b>
                    <small>${i(h[t.kind]||t.kind)}${t.actor?.type==="unit"&&f?` · ${t.actor.system?.soldiers??0} бойцов`:""}</small>
                  </div>
                  <div class="vm-grp-row-acts">
                    ${f?`<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-open="${i(t.id)}" title="Открыть лист актёра"><i class="fa-solid fa-id-card"></i></button>`:""}
                    ${b()&&u>0?`<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-lead="${i(t.id)}" title="Сделать первым (на передний план)"><i class="fa-solid fa-crown"></i></button>`:""}
                    ${b()?`<button type="button" class="vm-btn icon-only vm-btn-xs" data-mem-detach="${i(t.id)}" title="Вывести участника из группы на карту"><i class="fa-solid fa-arrow-right-from-bracket"></i></button>`:""}
                    ${b()?`<button type="button" class="vm-btn danger icon-only vm-btn-xs" data-mem-del="${i(t.id)}" title="Удалить участника"><i class="fa-solid fa-xmark"></i></button>`:""}
                  </div>
                </div>
              `}).join("")}
            </div>
          </div>

          <div class="vm-section">
            <div class="vm-section-title">Действия группы</div>
            <div class="vm-link-row">
              ${(e.party||S)&&game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-tk-forage><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
              ${(e.party||S)&&te()?'<button type="button" class="vm-btn gold" data-tk-hunt title="Охота и рыбалка («Путь охотника») в этой местности"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
              ${b()&&(v.length||e.party)?`<button type="button" class="vm-btn gold" data-tk-march title="${v.length?"Начать замер и воинский марш по линейке (24 км/дн)":"Начать замер и поход по линейке от этой группы"}"><i class="fa-solid fa-route"></i> Марш по линейке</button>`:""}
              ${v.length&&game.vedmak?.army?.battle?`<button type="button" class="vm-btn gold" data-grp-battle><i class="fa-solid fa-shield-halved"></i> Битва армий (${v.length})</button>`:""}
              ${b()?'<button type="button" class="vm-btn" data-grp-edit><i class="fa-solid fa-pen"></i> Название / цвет</button>':""}
              ${b()?`<button type="button" class="vm-btn" data-tk-patrol title="Автоматический маршрут патруля или каравана по календарю"><i class="fa-solid fa-arrows-spin"></i> ${e.patrol?.enabled?"Патруль (вкл)":"Патруль…"}</button>`:""}
              ${b()?`<button type="button" class="vm-btn" data-tk-party><i class="fa-solid fa-flag"></i> ${e.party?"Снять отряд":"Отряд игроков"}</button>`:""}
              ${b()?'<button type="button" class="vm-btn gold" data-grp-ungroup><i class="fa-solid fa-object-ungroup"></i> Разделить группу</button>':""}
              ${b()?'<button type="button" class="vm-btn danger" data-tk-del><i class="fa-solid fa-trash"></i> Удалить группу</button>':""}
            </div>
          </div>
        </div>
      `,m.classList.add("show"),m.querySelector("[data-ins-close]").onclick=x;for(let t of m.querySelectorAll("[data-mem-open]"))t.onclick=()=>{let u=o.find(f=>f.id===t.dataset.memOpen);u&&a(u.actor)&&u.actor.sheet?.render({force:!0})};for(let t of m.querySelectorAll("[data-mem-lead]"))t.onclick=async()=>{let u=[...e.members??[]],f=u.findIndex(N=>N.id===t.dataset.memLead);if(f>0){let[N]=u.splice(f,1);u.unshift(N);let j=await I(e.id,{members:u},r);j&&w(j)}};for(let t of m.querySelectorAll("[data-mem-detach]"))t.onclick=async()=>{let u=P(k.getMap?.()),f=await Q(e.id,t.dataset.memDetach,{offsetLng:u,offsetLat:u*.35},r);if(f)if(f.dissolved)ui.notifications?.info?.("В группе остался один участник — группа распущена на отдельные фишки."),x();else{let N=L("tokens",r).find(j=>j.id===e.id);N?w(N):x()}};for(let t of m.querySelectorAll("[data-mem-del]"))t.onclick=async()=>{let u=(e.members??[]).filter(f=>f.id!==t.dataset.memDel);if(u.length===0)await U(e.id,r),x();else if(u.length===1)await I(e.id,{members:u},r),await G(e.id,{ringDeg:0},r),x();else{let f=await I(e.id,{members:u},r);f&&w(f)}};m.querySelector("[data-grp-add]")?.addEventListener("click",()=>W(e)),m.querySelector("[data-grp-edit]")?.addEventListener("click",()=>K(e)),m.querySelector("[data-tk-patrol]")?.addEventListener("click",()=>A(e)),m.querySelector("[data-grp-battle]")?.addEventListener("click",()=>game.vedmak?.army?.battle?.(v)),m.querySelector("[data-tk-forage]")?.addEventListener("click",()=>{let t=o.find(u=>u.actor?.type==="character"&&u.actor.isOwner)?.actor??null;game.vedmak?.continent?.openMapForageDialog?.({lng:Number(e.lng),lat:Number(e.lat),realmId:n?.id||"",realmName:n?.ru||"",actor:t}),k.closeCurtain?.()}),m.querySelector("[data-tk-hunt]")?.addEventListener("click",()=>{let t=o.find(N=>N.actor?.type==="character"&&N.actor.isOwner)?.actor??null,u=n?.id||"",f=game.vedmak?.continent?.detectContinentBiome?.(Number(e.lng),Number(e.lat),u)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(e.lng),lat:Number(e.lat),biomeKey:f,biome:f,realmId:u,realmName:n?.ru||"",placeName:"",actor:t}),k.closeCurtain?.()}),m.querySelector("[data-tk-march]")?.addEventListener("click",()=>{k.ruler?.startMarchFromToken?.(e,{pace:v.length?"army":null}),x()}),m.querySelector("[data-tk-party]")?.addEventListener("click",async()=>{let t=await I(e.id,{party:!e.party},r);t?.party&&await T([t.id],r),t&&w(t)}),m.querySelector("[data-grp-ungroup]")?.addEventListener("click",async()=>{let t=await G(e.id,{ringDeg:P(k.getMap?.())},r);_(),x(),ui.notifications?.info?.(`Группа «${e.name}» разделена на ${t.length} фишек.`)}),m.querySelector("[data-tk-del]")?.addEventListener("click",async()=>{await U(e.id,r),_(),x()});return}let d=l.actor??(e.actorUuid?fromUuidSync(e.actorUuid):null),s=d?.name||e.name||"Фишка",g=d?.img||e.img||"icons/svg/mystery-man.svg",$=d?.type||e.kind||"character",p=L("tokens",r).filter(o=>o.id!==e.id),c=a(d),y="";if(d?.type==="unit"&&c){let o=d.system??{};y=`
        <div class="vm-section">
          <div class="vm-section-title">Воинский отряд</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Численность</small><b>${o.soldiers??0}</b></div>
            <div class="vm-settlement-cell"><small>Боевой дух</small><b>${o.morale??0}</b></div>
            <div class="vm-settlement-cell"><small>Выучка</small><b>${o.training??0}</b></div>
            <div class="vm-settlement-cell"><small>Оружие / Броня</small><b>${o.weapons??0} / ${o.armor??0}</b></div>
          </div>
          <div class="vm-link-row">
            ${b()?'<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и воинский марш этого отряда по линейке (24 км/дн)"><i class="fa-solid fa-route"></i> Марш по линейке</button>':""}
            ${game.vedmak?.army?.battle?'<button type="button" class="vm-btn gold" data-tk-battle><i class="fa-solid fa-shield-halved"></i> Открыть битву армий</button>':""}
          </div>
        </div>
      `}else if(d?.type==="settlement"&&c){let o=d.system??{};y=`
        <div class="vm-section">
          <div class="vm-section-title">Владение на карте</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Семьи</small><b>${o.families??0}</b></div>
            <div class="vm-settlement-cell"><small>Одобрение</small><b>${o.approval??0} / 10</b></div>
            <div class="vm-settlement-cell"><small>Казна</small><b>${o.wealth??0}</b></div>
            <div class="vm-settlement-cell"><small>Контроль</small><b>${o.control??0}</b></div>
          </div>
          <div class="vm-link-row">
            ${game.vedmak?.council?.open?'<button type="button" class="vm-btn" data-tk-council><i class="fa-solid fa-crown"></i> Совет правителя</button>':""}
            ${b()&&game.vedmak?.settlement?.askWeek?'<button type="button" class="vm-btn" data-tk-week><i class="fa-solid fa-calendar-check"></i> Неделя прошла</button>':""}
          </div>
        </div>
      `}m.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb"><img src="${i(g)}" alt="" style="border-radius:50%;object-fit:cover"></div>
        <div class="vm-ins-title">
          <h3>${i(s)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${i($)}</span>
            ${n?`<span class="vm-badge">${i(n.ru)}</span>`:""}
            ${e.party?'<span class="vm-badge">Отряд</span>':""}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${y}
        <div class="vm-link-row">
          ${c?'<button type="button" class="vm-btn gold" data-tk-open><i class="fa-solid fa-id-card"></i> Открыть лист актёра</button>':""}
          ${b()&&!d&&$==="unit"?'<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и воинский марш по линейке (24 км/дн)"><i class="fa-solid fa-route"></i> Марш по линейке</button>':""}
          ${b()&&e.party&&$!=="unit"?'<button type="button" class="vm-btn gold" data-tk-march title="Начать замер и поход по линейке от этой фишки"><i class="fa-solid fa-route"></i> Поход по линейке</button>':""}
          ${(e.party||$==="character")&&game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-tk-forage><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
          ${(e.party||$==="character")&&te()?'<button type="button" class="vm-btn gold" data-tk-hunt title="Охота и рыбалка («Путь охотника») в этой местности"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
          ${b()&&p.length?'<button type="button" class="vm-btn gold" data-tk-group title="Объединить эту фишку с другими фишками карты в группу"><i class="fa-solid fa-object-group"></i> В группу…</button>':""}
          ${b()?`<button type="button" class="vm-btn" data-tk-patrol title="Автоматический маршрут патруля или каравана по календарю"><i class="fa-solid fa-arrows-spin"></i> ${e.patrol?.enabled?"Патруль (вкл)":"Патруль…"}</button>`:""}
          ${b()?`<button type="button" class="vm-btn" data-tk-party><i class="fa-solid fa-flag"></i> ${e.party?"Убрать из отряда":"В отряд"}</button>`:""}
          ${b()?`<button type="button" class="vm-btn" data-tk-gm><i class="fa-solid ${e.gmOnly?"fa-eye":"fa-eye-slash"}"></i> ${e.gmOnly?"Показать игрокам":"Скрыть"}</button>`:""}
          ${b()?'<button type="button" class="vm-btn danger" data-tk-del><i class="fa-solid fa-trash"></i> Убрать с карты</button>':""}
        </div>
      </div>
    `,m.classList.add("show"),m.querySelector("[data-ins-close]").onclick=x,m.querySelector("[data-tk-open]")?.addEventListener("click",()=>d?.sheet?.render({force:!0})),m.querySelector("[data-tk-battle]")?.addEventListener("click",()=>game.vedmak?.army?.battle?.([d])),m.querySelector("[data-tk-council]")?.addEventListener("click",()=>game.vedmak?.council?.open?.()),m.querySelector("[data-tk-week]")?.addEventListener("click",async()=>{d&&(await game.vedmak?.settlement?.askWeek?.(d),w({...e,actor:d}))}),m.querySelector("[data-tk-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:Number(e.lng),lat:Number(e.lat),realmId:n?.id||"",realmName:n?.ru||"",actor:d?.type==="character"&&d.isOwner?d:null}),k.closeCurtain?.()}),m.querySelector("[data-tk-hunt]")?.addEventListener("click",()=>{let o=n?.id||"",v=game.vedmak?.continent?.detectContinentBiome?.(Number(e.lng),Number(e.lat),o)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(e.lng),lat:Number(e.lat),biomeKey:v,biome:v,realmId:o,realmName:n?.ru||"",placeName:"",actor:d?.type==="character"&&d.isOwner?d:null}),k.closeCurtain?.()}),m.querySelector("[data-tk-march]")?.addEventListener("click",()=>{k.ruler?.startMarchFromToken?.(e,{pace:$==="unit"?"army":null}),x()}),m.querySelector("[data-tk-group]")?.addEventListener("click",()=>V(e)),m.querySelector("[data-tk-patrol]")?.addEventListener("click",()=>A(e)),m.querySelector("[data-tk-party]")?.addEventListener("click",async()=>{let o=!e.party;await C({...e,party:o},r),await T([e.id],r),w({...e,party:o})}),m.querySelector("[data-tk-gm]")?.addEventListener("click",async()=>{await C({...e,gmOnly:!e.gmOnly},r),w({...e,gmOnly:!e.gmOnly})}),m.querySelector("[data-tk-del]")?.addEventListener("click",async()=>{await U(e.id,r),x()})}q(w,"showToken");function B(l){let r=k.mapId(),e=L("tokens",r),n=new Set(l??[]),a=e.filter(c=>n.has(c.id));if(a.length<2)return;let d=z(a),s=a.find(c=>c.isGroup),g=s?.color||"#cfb074",$=a.some(c=>c.party)||a.every(c=>c.kind==="character"),p=`
      <div class="vm-field">
        <label>Название группы (отряда / каравана / войска)</label>
        <input type="text" name="name" value="${i(d)}" placeholder="Отряд Геральта">
      </div>
      <div class="vm-field">
        <label>Цвет оправы медальона группы</label>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <input type="color" name="color" value="${i(g)}" style="width:42px;height:30px;padding:1px">
          ${R.slice(0,8).map(([c,y])=>`<button type="button" class="vm-swatch" data-grp-sw="${c}" title="${i(y)}" style="background:${c}"></button>`).join("")}
        </div>
      </div>
      <div class="vm-field">
        <label>Состав (${a.length} шт. будет объединено в одну фишку)</label>
        <div style="display:flex;flex-wrap:wrap;gap:5px">
          ${a.map(c=>`<span class="vm-badge">${i(c.name)}</span>`).join("")}
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="party" ${$?"checked":""}> Считать отрядом игроков (работает с линейкой «Поход отряда», туманом войны и сменой региона)</label>
    `;E(s?`Добавить в группу «${s.name}»`:"Объединить фишки в группу",p,(c,y)=>{let o=c.querySelector('[name="color"]');for(let v of c.querySelectorAll("[data-grp-sw]"))v.onclick=()=>{o.value=v.dataset.grpSw};c.querySelector("[data-m-save]").innerHTML='<i class="fa-solid fa-object-group"></i> Объединить',c.querySelector("[data-m-save]").onclick=async()=>{let v=c.querySelector('[name="name"]').value.trim()||d,M=o.value||"#cfb074",S=!!c.querySelector('[name="party"]').checked,h=await J(l,{name:v,color:M,party:S},r);h?.id&&await T([h.id],r),y(),h&&(Y([h.id]),w(h),ui.notifications?.info?.(`Создана группа «${h.name}» (${h.members.length} уч.).`))}})}q(B,"openCreateGroupModal");function K(l){let r=k.mapId(),e=`
      <div class="vm-field">
        <label>Название группы</label>
        <input type="text" name="name" value="${i(l.name||"Группа")}">
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Цвет оправы</label>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <input type="color" name="color" value="${i(l.color||"#cfb074")}" style="width:42px;height:30px;padding:1px">
            ${R.slice(0,6).map(([n,a])=>`<button type="button" class="vm-swatch" data-grp-sw="${n}" title="${i(a)}" style="background:${n}"></button>`).join("")}
          </div>
        </div>
        <div class="vm-field">
          <label>Своя иконка / герб (пусто = мозаика портретов)</label>
          <input type="text" name="img" value="${i(l.img||"")}" placeholder="необязательно">
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="party" ${l.party?"checked":""}> Отряд игроков (поход, туман, регион)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${l.gmOnly?"checked":""}> Скрыть всю группу от игроков</label>
    `;E(`Настройки группы: ${l.name}`,e,(n,a)=>{let d=n.querySelector('[name="color"]');for(let s of n.querySelectorAll("[data-grp-sw]"))s.onclick=()=>{d.value=s.dataset.grpSw};n.querySelector("[data-m-save]").onclick=async()=>{let s=await I(l.id,{name:n.querySelector('[name="name"]').value.trim()||l.name,color:d.value||"#cfb074",img:n.querySelector('[name="img"]').value.trim(),party:!!n.querySelector('[name="party"]').checked,gmOnly:!!n.querySelector('[name="gmOnly"]').checked},r);a(),s&&w(s)}})}q(K,"openEditGroupModal");function W(l){let r=k.mapId(),e=L("tokens",r).filter(s=>s.id!==l.id),n=new Set((l.members??[]).map(s=>s.actorUuid).filter(Boolean)),a=[...game.actors??[]].filter(s=>!n.has(s.uuid)).sort((s,g)=>s.name.localeCompare(g.name,"ru")),d=`
      ${e.length?`
        <div class="vm-field">
          <label>Присоединить существующую фишку с карты</label>
          <select name="tokenId">
            <option value="">— выбрать фишку на карте —</option>
            ${e.map(s=>`<option value="${i(s.id)}">${i(s.name)}${s.isGroup?` (группа, ${s.members?.length??0})`:""}</option>`).join("")}
          </select>
        </div>
      `:""}
      <div class="vm-field">
        <label>${e.length?"Или добавить нового актёра из мира":"Добавить актёра из мира"}</label>
        <select name="actorUuid">
          <option value="">— выбрать актёра —</option>
          ${a.map(s=>`<option value="${i(s.uuid)}">[${i(s.type)}] ${i(s.name)}</option>`).join("")}
        </select>
      </div>
    `;E(`Добавить в «${l.name}»`,d,(s,g)=>{s.querySelector("[data-m-save]").innerHTML='<i class="fa-solid fa-user-plus"></i> Добавить',s.querySelector("[data-m-save]").onclick=async()=>{let $=s.querySelector('[name="tokenId"]')?.value||"",p=s.querySelector('[name="actorUuid"]')?.value||"",c=null;if($)c=await H(l.id,{tokenId:$},r);else if(p){let y=await fromUuid(p);y&&(c=await H(l.id,{member:{actorUuid:y.uuid,name:y.name,img:y.img,kind:y.type,party:y.type==="character"&&y.hasPlayerOwner,gmOnly:y.type==="monster"}},r))}g(),c&&w(c)}})}q(W,"openAddMemberModal");function V(l){let r=k.mapId(),e=L("tokens",r).filter(a=>a.id!==l.id);if(!e.length)return;let n=`
      <div class="vm-field">
        <label>Выберите фишки или существующую группу для объединения с «${i(l.name)}»</label>
        <div class="vm-grp-roster" style="max-height:220px;overflow-y:auto">
          ${e.map(a=>`
            <label class="vm-check" style="padding:5px 7px;background:rgba(255,255,255,0.03);border-radius:4px">
              <input type="checkbox" name="pickId" value="${i(a.id)}">
              <span>${i(a.name)}${a.isGroup?` (группа · ${a.members?.length??0})`:""}</span>
            </label>
          `).join("")}
        </div>
      </div>
    `;E(`Объединить «${l.name}» в группу`,n,(a,d)=>{a.querySelector("[data-m-save]").innerHTML='<i class="fa-solid fa-object-group"></i> Далее',a.querySelector("[data-m-save]").onclick=()=>{let s=[l.id,...[...a.querySelectorAll('input[name="pickId"]:checked')].map(g=>g.value)];if(s.length<2){ui.notifications?.warn?.("Отметьте хотя бы одну фишку для объединения.");return}d(),B(s)}})}q(V,"openJoinGroupModal");function ae({lng:l=0,lat:r=0}={}){let e=[...game.actors??[]].sort((a,d)=>a.name.localeCompare(d.name,"ru"));if(!e.length){ui.notifications?.warn?.("В мире пока нет актёров для размещения на карте.");return}let n=`
      <div class="vm-field">
        <label>Выберите актёра (персонаж, поселение, отряд/армия, чудовище)</label>
        <select name="actorUuid">
          ${e.map(a=>`<option value="${i(a.uuid)}">[${i(a.type)}] ${i(a.name)}</option>`).join("")}
        </select>
      </div>
      <label class="vm-check"><input type="checkbox" name="party"> Отметить значком отряда игроков</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly"> Скрыть фишку от игроков (только ведущему)</label>
    `;E("Разместить фишку актёра на карте",n,(a,d)=>{a.querySelector("[data-m-save]").onclick=async()=>{let s=a.querySelector('[name="actorUuid"]').value,g=await fromUuid(s);if(!g)return;let $=await C({actorUuid:g.uuid,name:g.name,img:g.img,kind:g.type,lng:Number(l),lat:Number(r),party:!!a.querySelector('[name="party"]').checked,gmOnly:!!a.querySelector('[name="gmOnly"]').checked},k.mapId());$?.id&&await T([$.id],k.mapId()),d()}})}q(ae,"openTokenPickerModal");function A(l){let r=k.mapId(),e=Z(r).filter(p=>!p.personal&&Number.isFinite(Number(p.lng))&&Number.isFinite(Number(p.lat))).sort((p,c)=>p.ru.localeCompare(c.ru,"ru")),n=l.patrol??null,a=q((p="")=>['<option value="">— не выбрано —</option>',`<option value="__cur__" ${p==="Текущая позиция"?"selected":""}>Текущая позиция (${Number(l.lng).toFixed(2)}, ${Number(l.lat).toFixed(2)})</option>`,...e.map(c=>`<option value="${i(c.id)}" ${c.ru===p?"selected":""}>${i(c.ru)}</option>`)].join(""),"placeOpts"),d=n?.points?.[0]?.label??"Текущая позиция",s=n?.points?.[1]?.label??"",g=n?.points?.[2]?.label??"",$=`
      <p style="font-size:12px;color:var(--vm-dim);margin:0 0 8px">Фишка будет автоматически продвигаться вдоль маршрута при смене дней в календаре (или по кнопке «Патрули +1 дн.»).</p>
      <div class="vm-field"><label>Точка 1 (старт)</label><select name="wp0">${a(d)}</select></div>
      <div class="vm-field"><label>Точка 2 (цель)</label><select name="wp1">${a(s)}</select></div>
      <div class="vm-field"><label>Точка 3 (необязательно)</label><select name="wp2">${a(g)}</select></div>
      <div class="vm-row2">
        <div class="vm-field"><label>Скорость (км/день)</label><input type="number" name="speed" min="5" max="300" value="${Number(n?.speedKmDay||28)}"></div>
        <div class="vm-field"><label>Режим</label>
          <select name="mode">
            <option value="bounce" ${(n?.mode||"bounce")==="bounce"?"selected":""}>Туда-обратно</option>
            <option value="loop" ${n?.mode==="loop"?"selected":""}>По кругу</option>
          </select>
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="enabled" ${n?n.enabled?"checked":"":"checked"}> Включить автодвижение по календарю</label>
    `;E(`Патруль / караван: ${l.name}`,$,(p,c)=>{p.querySelector("[data-m-save]").onclick=async()=>{let y=q(S=>{if(!S)return null;if(S==="__cur__")return{lng:Number(l.lng),lat:Number(l.lat),label:"Текущая позиция"};let h=e.find(O=>O.id===S);return h?{lng:Number(h.lng),lat:Number(h.lat),label:h.ru}:null},"resolveWp"),o=!!p.querySelector('[name="enabled"]').checked,v=["wp0","wp1","wp2"].map(S=>y(p.querySelector(`[name="${S}"]`)?.value)).filter(Boolean);if(v.length<2){await F(l.id,null,r),c();let S=L("tokens",r).find(h=>h.id===l.id);S&&w(S),ui.notifications?.info?.("Патруль отключён.");return}let M=await F(l.id,{...n||{},enabled:o,speedKmDay:Number(p.querySelector('[name="speed"]')?.value)||28,mode:p.querySelector('[name="mode"]')?.value||"bounce",points:v},r);c(),M&&w(M),ui.notifications?.info?.(o?`Маршрут патруля для «${l.name}» сохранён (${v.length} точки).`:`Патруль «${l.name}» приостановлен (точки маршрута сохранены).`)}})}q(A,"openPatrolModal"),Object.assign(D,{showToken:w,openCreateGroupModal:B,openEditGroupModal:K,openAddMemberModal:W,openJoinGroupModal:V,openTokenPickerModal:ae,openPatrolModal:A})}q(re,"installTokens");export{re as installTokens};
