/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{b as V,c as P,d as K,e as F,f as se,g as me,h as z,i as U,j as X}from"./chunk-KNCJ5P73.mjs";import{a as H,b as j,c as re,e as D,g as G,i as $e,k as ae,l as le,r as xe}from"./chunk-QPUN3YR7.mjs";import{n as te,w as ge}from"./chunk-NNIKHEK4.mjs";import"./chunk-7HFXEJBL.mjs";import"./chunk-IR26F2ZF.mjs";import{g as ie,h as oe,i as Z,j as be,k as ye,l as J,m as ne,n as Q,o as ce,p as de,q as ee,r as fe,s as he}from"./chunk-YJGTOJ3B.mjs";import{Y as we,e as Y,f as R,h as T}from"./chunk-C2GEA3MS.mjs";import{l as E,q as ve,r as a}from"./chunk-LMMPBSUV.mjs";import{a as k}from"./chunk-PJL4UZ3E.mjs";var ke={"-3":{label:"Вражда",tone:"bad"},"-2":{label:"Неприязнь",tone:"bad"},"-1":{label:"Недоверие",tone:"warn"},0:{label:"Нейтралитет",tone:"neu"},1:{label:"Уважение",tone:"good"},2:{label:"Покровительство",tone:"good"},3:{label:"Союзники",tone:"gold"}},Se={"-3":-75,"-2":-35,"-1":-15,0:0,1:15,2:35,3:75};function Ce(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}k(Ce,"canOpenMapHunt");function qe(I,l,b){if(typeof b?.effectiveStandingInfo=="function")return b.effectiveStandingInfo(I,l);let g=l?.system?.factionStandings?.[I.id]??{},S=!1;try{S=!!game.settings?.get?.("vedmak","diplomatsLedger")}catch{S=!1}let x=Math.max(-3,Math.min(3,Math.round(Number(g.standing)||0)));if(S){let N=g.standing100!==void 0&&g.standing100!==null&&Number.isFinite(Number(g.standing100))?Math.max(-100,Math.min(100,Math.round(Number(g.standing100)))):Se[String(x)]??0,W=N<=-51?{label:"Заклятый враг",tone:"bad"}:N<=-11?{label:"Неприязнь",tone:"warn"}:N<=10?{label:"Нейтралитет",tone:"neu"}:N<=50?{label:"Союзник",tone:"good"}:{label:"Поборник",tone:"gold"};return{value:N,signed:N>0?`+${N}`:String(N),info:W,diplomat:!0}}let O=typeof b?.standingInfo=="function"?b.standingInfo(x):ke[String(x)]??ke[0];return{value:x,signed:x>0?`+${x}`:String(x),info:O,diplomat:!1}}k(qe,"resolveActorFactionStanding");function Me(I,l){if(!I)return[];let b=[...game.actors??[]],g=[];if(E())g=b.filter(S=>S.type==="character"&&S.hasPlayerOwner);else{let S=b.filter(O=>O.type==="character"&&O.isOwner),x=game.user?.character?.type==="character"?game.user.character:null;x?g=[x,...S.filter(O=>O.id!==x.id)]:g=S}return g.map(S=>({actor:S,eff:qe(I,S,l)}))}k(Me,"collectHeroFactionStandings");function Re(I){let{inspectorEl:l,ctx:b,closeInspector:g,openModal:S}=I;function x(e){if(!e)return g();I.current={type:"realm",id:e.id};let c=b.mapId(),C=H[e.bloc]??H.neutral,w=e.herald||e.id,f=G(w),B=D(w),L=e.coords?.[0]?.[0]||e.canonicalRing?.[0]||[0,0],s=Number(e.label_lng??L[0])||0,p=Number(e.label_lat??L[1])||0,m=ge(c).filter(n=>!n.personal&&n.realm===e.id).sort((n,y)=>(Number(n.tier)||3)-(Number(y.tier)||3)||n.ru.localeCompare(y.ru,"ru")).slice(0,6),h={temeria:"temeria",redania:"redania",nilfgaard:"nilfgaard",novigrad:"novigrad",skellige:"skellige",toussaint:"toussaint",mahakam:"mahakam",dol_blathanna:"scoiatael",brokilon:"scoiatael"},r=game.vedmak?.contracts,o=r?.factions?r.factions():[],t=h[e.id]||"",d=o.find(n=>n.id===e.id&&(E()||n.visible))??(t?o.find(n=>n.id===t&&(E()||n.visible)):null)??null,$=Me(d,r),q=$.length>0,i=Ce();l.innerHTML=`
      <div class="vm-ins-head">
        ${f?`<div class="vm-ins-thumb is-crest"><span class="vm-stamp-sprite" style="${te(f)}" aria-hidden="true"></span></div>`:B?`<div class="vm-ins-thumb is-crest"><img src="${a(B)}" loading="lazy" decoding="async" alt=""></div>`:`<div class="vm-ins-thumb" style="background:${a(e.color||C.color)};opacity:.9"><i class="fa-solid fa-crown" style="font-size:22px;color:#fff;text-shadow:0 2px 6px #000"></i></div>`}
        <div class="vm-ins-title">
          <h3>${a(e.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge is-bloc" style="--bloc-c:${a(e.color||C.color)}">${a(C.label)}</span>
            ${e.custom?'<span class="vm-badge">Область кампании</span>':""}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${e.ruler||q?`
          <div class="vm-ins-kv${e.ruler&&q?" cols-2":""}">
            ${e.ruler?`<div class="vm-ins-kv-cell"><small>Правитель</small><b>${a(e.ruler)}</b></div>`:""}
            ${q?`
              <div class="vm-ins-kv-cell">
                <small>Отношение к героям</small>
                <div class="vm-rep-pills">
                  ${$.map(({actor:n,eff:y})=>`<span class="vm-rep-pill t-${a(y.info.tone)}" title="${a(`${n.name}: ${y.info.label} (${y.signed})`)}">${a(n.name)}: <b>${a(y.signed)}</b></span>`).join("")}
                </div>
              </div>
            `:""}
          </div>
        `:""}
        ${e.desc?`
          <div class="vm-ins-parch">
            <div class="vm-ins-parch-cap">Сведения о крае</div>
            <p class="vm-ins-parch-txt">${a(e.desc)}</p>
          </div>
        `:""}
        ${m.length?`
          <div class="vm-section">
            <div class="vm-section-title">Ключевые места края</div>
            <div class="vm-ins-chips">
              ${m.map(n=>`<button type="button" class="vm-ins-chip" data-rlm-place="${a(n.id)}"><i class="fa-solid fa-chess-rook"></i> ${a(n.ru)}</button>`).join("")}
            </div>
          </div>
        `:""}
        <div class="vm-ins-actbar">
          ${game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold active" data-rlm-forage><i class="fa-solid fa-leaf"></i> Искать травы и минералы</button>':""}
          ${i?'<button type="button" class="vm-btn gold" data-rlm-hunt title="Охота и рыбалка («Путь охотника») в этом крае"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
          <button type="button" class="vm-btn" data-rlm-ping title="Поставить пинг на край (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
          ${d&&game.vedmak?.contracts?.open?'<button type="button" class="vm-btn" data-rlm-fac title="Открыть фракцию на Доске заказов"><i class="fa-solid fa-shield-halved"></i> Фракция</button>':""}
        </div>
        ${E()&&e.gmNotes?`<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${a(e.gmNotes)}</div></div>`:""}
        ${E()?`
          <details class="vm-ins-gm-fold">
            <summary><i class="fa-solid fa-hammer"></i> Редактор владения и границ <i class="fa-solid fa-chevron-down vm-fold-chev"></i></summary>
            <div class="vm-ins-gm-body">
              <div class="vm-field">
                <label>Сторона / блок (автопересчёт фронта)</label>
                <select data-rlm-bloc>
                  ${Object.entries(H).map(([n,y])=>`<option value="${n}" ${n===e.bloc?"selected":""}>${a(y.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-row2">
                ${P("rlmFill","Цвет заливки области",e.color||C.color,!1)}
                <div class="vm-field">
                  <label>Правитель</label>
                  <input type="text" data-rlm-ruler value="${a(e.ruler||"")}">
                </div>
              </div>
              ${e.custom?`
                  ${P("rlmBorder","Цвет границы области (любой)",e.borderColor||e.color||"#c8bca0",!0)}
                  ${z("rlmBorderW","Толщина границы области (0.3 – 8)",e.borderWidth||1.4)}
                `:`
                  <label class="vm-check"><input type="checkbox" data-rlm-usebcol ${e.useBorderColor?"checked":""}> Задать свой цвет и толщину границ этой державы</label>
                  <div data-rlm-bcol-box style="${e.useBorderColor?"":"display:none"}">
                    ${P("rlmBorder","Цвет границы державы (любой)",e.borderColor||e.color||"#c8bca0",!0)}
                    ${z("rlmBorderW","Толщина границы державы (0.3 – 8)",e.borderWidth||1.4)}
                  </div>
                `}
              <div class="vm-field">
                <label>Название</label>
                <input type="text" data-rlm-name value="${a(e.ru||"")}">
              </div>
              <div class="vm-field">
                <label>Описание</label>
                <textarea rows="2" data-rlm-desc>${a(e.desc||"")}</textarea>
              </div>
              <div class="vm-field">
                <label>Секреты ведущего</label>
                <textarea rows="2" data-rlm-gm>${a(e.gmNotes||"")}</textarea>
              </div>
              <label class="vm-check"><input type="checkbox" data-rlm-hidefill ${e.hideFill?"checked":""}> Скрыть заливку / отмывку области</label>
              <label class="vm-check"><input type="checkbox" data-rlm-hidelbl ${e.hideLabel?"checked":""}> Скрыть название области на карте</label>
              <label class="vm-check"><input type="checkbox" data-rlm-gmonly ${e.gmOnly?"checked":""}> Скрыть область от игроков (только ведущему)</label>
              <div class="vm-link-row">
                <button type="button" class="vm-btn gold active" data-rlm-save><i class="fa-solid fa-check"></i> Применить</button>
                <button type="button" class="vm-btn" data-rlm-reshape title="Перетаскивать, добавлять и удалять вершины контура на карте"><i class="fa-solid fa-bezier-curve"></i> Править контур</button>
                ${e.custom?"":'<button type="button" class="vm-btn" data-rlm-reset><i class="fa-solid fa-rotate-left"></i> Канон 1272</button>'}
                <button type="button" class="vm-btn danger" data-rlm-del><i class="fa-solid fa-trash"></i> ${e.custom?"Удалить":"Скрыть область"}</button>
              </div>
            </div>
          </details>
        `:""}
      </div>
    `,l.classList.add("show"),l.querySelector("[data-ins-close]").onclick=g,l.querySelector("[data-rlm-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:s,lat:p,realmId:e.id||"",realmName:e.ru||""}),b.closeCurtain?.()}),l.querySelector("[data-rlm-hunt]")?.addEventListener("click",()=>{let n=e.id||"",y=game.vedmak?.continent?.detectContinentBiome?.(s,p,n)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:s,lat:p,biomeKey:y,biome:y,realmId:n,realmName:e.ru||"",placeName:""}),b.closeCurtain?.()}),l.querySelector("[data-rlm-ping]")?.addEventListener("click",n=>{we({lng:s,lat:p,mapId:c,pull:E()&&n.shiftKey})}),l.querySelector("[data-rlm-fac]")?.addEventListener("click",()=>{d&&game.vedmak?.contracts?.open?.({factionId:d.id})});for(let n of l.querySelectorAll("[data-rlm-place]"))n.onclick=()=>{let y=m.find(_=>_.id===n.dataset.rlmPlace);y&&(b.getMap?.()?.flyTo?.({center:[y.lng,y.lat],zoom:Math.max(b.getMap?.()?.getZoom?.()??6.2,6.8),duration:650}),I.showPlace(y))};K(l),U(l);let u=l.querySelector("[data-rlm-bloc]"),v=l.querySelector("[data-rlm-usebcol]"),M=l.querySelector("[data-rlm-bcol-box]");v?.addEventListener("change",()=>{M&&(M.style.display=v.checked?"":"none")}),u?.addEventListener("change",()=>{H[u.value]&&se(l,"rlmFill",H[u.value].color)}),l.querySelector("[data-rlm-save]")?.addEventListener("click",async()=>{let n=F(l,"rlmFill",e.color||C.color),y=F(l,"rlmBorder",e.borderColor||n),_=X(l,"rlmBorderW",e.borderWidth||1.4),A={ru:l.querySelector("[data-rlm-name]").value.trim()||e.ru,bloc:u.value,color:n,borderColor:y,borderWidth:_,useBorderColor:e.custom?!0:!!v?.checked,ruler:l.querySelector("[data-rlm-ruler]").value.trim(),desc:l.querySelector("[data-rlm-desc]").value.trim(),gmNotes:l.querySelector("[data-rlm-gm]").value.trim(),hideFill:!!l.querySelector("[data-rlm-hidefill]")?.checked,hideLabel:!!l.querySelector("[data-rlm-hidelbl]")?.checked,gmOnly:!!l.querySelector("[data-rlm-gmonly]")?.checked};e.custom?await Z({...e,...A},c):(await ie(e.id,A,c),await R({bordersMode:"campaign"})),ui.notifications?.info?.(`Область «${A.ru}» обновлена — границы и фронт пересчитаны.`),x(ae(e.id,"campaign",c)??{...e,...A})}),l.querySelector("[data-rlm-reshape]")?.addEventListener("click",()=>{let n=e.rawCoords?.[0]||e.coords?.[0]||e.canonicalRing||[];if(n.length<3){ui.notifications?.warn?.("У этой области нет редактируемого контура.");return}b.editGeometry?.({coords:n,closed:!0,smooth:e.smooth!==!1,label:e.ru,onSave:k(async({coords:y,rawCoords:_,smooth:A})=>{e.custom?await Z({...e,coords:y,rawCoords:_,smooth:A},c):(await ie(e.id,{coords:y,rawCoords:_,smooth:A},c),await R({bordersMode:"campaign"})),ui.notifications?.info?.(`Контур области «${e.ru}» обновлён.`);let pe=ae(e.id,"campaign",c);pe&&x(pe)},"onSave")})}),l.querySelector("[data-rlm-reset]")?.addEventListener("click",async()=>{await oe(e.id,c),g()}),l.querySelector("[data-rlm-del]")?.addEventListener("click",async()=>{e.custom||await R({bordersMode:"campaign"}),await ye(e.id,!!e.custom,c),g()})}k(x,"showRealm");function O(e){if(!e)return g();I.current={type:"edge",id:e.id};let c=b.mapId(),C=e.border_tier||"kingdom",w=j[C]??j.kingdom,f=e.style||w.defaultStyle,B=e.coords||e.canonicalCoords||[],L=Math.round(ve(B));l.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${a(e.color||w.defaultColor)}">
          <i class="fa-solid fa-grip-lines" style="font-size:20px;color:${a(e.color||w.defaultColor)}"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${a(e.ru||"Граница")}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${a(w.label)}</span>
            ${L>0?`<span class="vm-badge">${L} км</span>`:""}
            ${e.custom?'<span class="vm-badge">Граница ГМ</span>':""}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${e.desc?`<div class="vm-section"><div class="vm-section-title">Описание рубежа</div><p class="vm-desc">${a(e.desc)}</p></div>`:""}
        ${E()?`
          <div class="vm-section">
            <div class="vm-section-title">Редактор границы</div>
            <div class="vm-field">
              <label>Название рубежа</label>
              <input type="text" data-edg-name value="${a(e.ru||"")}">
            </div>
            <div class="vm-row2">
              <div class="vm-field">
                <label>Ранг рубежа</label>
                <select data-edg-tier>
                  ${Object.entries(j).map(([o,t])=>`<option value="${o}" ${o===C?"selected":""}>${a(t.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-field">
                <label>Начертание линии</label>
                <select data-edg-style>
                  ${Object.entries(re).map(([o,t])=>`<option value="${o}" ${o===f?"selected":""}>${a(t.label)}</option>`).join("")}
                </select>
              </div>
            </div>
            ${P("edgMain","Цвет границы (любой #HEX или палитра)",e.color||w.defaultColor,!0)}
            <div data-edg-accent-box style="${f==="frontline"?"":"display:none"}">
              ${P("edgAccent","Доп. цвет пунктира линии фронта",e.accentColor||"#cfa86e",!1)}
            </div>
            ${z("edgW","Толщина границы (0.3 – 8)",e.width||1.4)}
            <div class="vm-field">
              <label>Непрозрачность (${Math.round(Number(e.opacity??.7)*100)}%)</label>
              <input type="range" min="0.15" max="1.0" step="0.05" data-edg-opacity value="${Number(e.opacity??.7)}">
            </div>
            <div class="vm-field">
              <label>Описание / заметка</label>
              <textarea rows="2" data-edg-desc>${a(e.desc||"")}</textarea>
            </div>
            <label class="vm-check"><input type="checkbox" data-edg-gmonly ${e.gmOnly?"checked":""}> Скрыть границу от игроков (только ведущему)</label>
            <div class="vm-link-row">
              <button type="button" class="vm-btn gold active" data-edg-save><i class="fa-solid fa-check"></i> Применить</button>
              <button type="button" class="vm-btn" data-edg-reshape title="Перетаскивать, добавлять и удалять точки линии на карте"><i class="fa-solid fa-bezier-curve"></i> Править линию</button>
              ${e.custom?"":'<button type="button" class="vm-btn" data-edg-reset><i class="fa-solid fa-rotate-left"></i> Канон 1272</button>'}
              <button type="button" class="vm-btn danger" data-edg-del><i class="fa-solid fa-trash"></i> ${e.custom?"Удалить границу":"Скрыть границу"}</button>
            </div>
          </div>
        `:""}
      </div>
    `,l.classList.add("show"),l.querySelector("[data-ins-close]").onclick=g;let s=!!(e.custom||e.hasCustomColor);K(l,o=>{o==="edgMain"&&(s=!0)}),U(l);let p=l.querySelector("[data-edg-tier]"),m=l.querySelector("[data-edg-style]"),h=l.querySelector("[data-edg-accent-box]"),r=l.querySelector("[data-edg-opacity]");r?.addEventListener("input",()=>{let o=r.closest(".vm-field")?.querySelector("label");o&&(o.textContent=`Непрозрачность (${Math.round(Number(r.value)*100)}%)`)}),m?.addEventListener("change",()=>{h&&(h.style.display=m.value==="frontline"?"":"none")}),p?.addEventListener("change",()=>{let o=j[p.value];o&&(m.value=o.defaultStyle,h&&(h.style.display=m.value==="frontline"?"":"none"),!s&&p.value!=="custom"&&se(l,"edgMain",o.defaultColor))}),l.querySelector("[data-edg-save]")?.addEventListener("click",async()=>{let o={ru:l.querySelector("[data-edg-name]").value.trim()||e.ru||"Граница",border_tier:p.value,style:m.value,color:F(l,"edgMain",e.color||w.defaultColor),accentColor:F(l,"edgAccent",e.accentColor||"#cfa86e"),opacity:Math.max(.15,Math.min(1,Number(r?.value??.7))),width:X(l,"edgW",e.width||1.4),desc:l.querySelector("[data-edg-desc]").value.trim(),gmOnly:!!l.querySelector("[data-edg-gmonly]")?.checked};e.custom?await Q({...e,...o},c):(await J(e.id,o,c),await R({bordersMode:"campaign"})),ui.notifications?.info?.(`Граница «${o.ru}» обновлена.`);let t=le(e.id,"campaign",c);t&&O(t)}),l.querySelector("[data-edg-reshape]")?.addEventListener("click",()=>{let o=e.rawCoords||e.coords||e.canonicalCoords||[];if(o.length<2){ui.notifications?.warn?.("У этой границы нет редактируемых вершин.");return}b.editGeometry?.({coords:o,closed:!1,smooth:e.smooth!==!1,label:e.ru||"Граница",onSave:k(async({coords:t,rawCoords:d,smooth:$})=>{e.custom?await Q({...e,coords:t,rawCoords:d,smooth:$},c):(await J(e.id,{coords:t,rawCoords:d,smooth:$},c),await R({bordersMode:"campaign"})),ui.notifications?.info?.(`Геометрия границы «${e.ru||e.id}» сохранена.`);let q=le(e.id,"campaign",c);q&&O(q)},"onSave")})}),l.querySelector("[data-edg-reset]")?.addEventListener("click",async()=>{await ne(e.id,c),g()}),l.querySelector("[data-edg-del]")?.addEventListener("click",async()=>{e.custom?await ce(e.id,c):(await J(e.id,{deleted:!0},c),await R({bordersMode:"campaign"})),g(),ui.notifications?.info?.("Граница скрыта / удалена (восстановить можно через «Границы»).")})}k(O,"showBorderEdge");function ue({realm:e=null,coords:c=null}={}){let C=e?.color||"#8c5c42",w=e?.borderColor||"#e8c06c",f=e?.herald||"",B=xe(),L=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название области</label><input type="text" name="ru" value="${a(e?.ru||"")}" placeholder="Баронство / марка"></div>
        <div class="vm-field">
          <label>Блок / принадлежность</label>
          <select name="bloc">${Object.entries(H).map(([s,p])=>`<option value="${s}" ${(e?.bloc||"custom")===s?"selected":""}>${a(p.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row2">
        ${P("crFill","Цвет ленты границы",C,!1)}
        ${P("crBorder","Цвет контура границы",w,!0)}
      </div>
      ${z("crBorderW","Толщина контура области (0.3 – 8)",e?.borderWidth||1.4)}
      <div class="vm-row2">
        <div class="vm-field">
          <label>Контур границы</label>
          <select name="borderStyle">
            <option value="dashed" ${(e?.borderStyle||"dashed")==="dashed"?"selected":""}>Штриховой</option>
            <option value="dotted" ${e?.borderStyle==="dotted"?"selected":""}>Пунктирный</option>
            <option value="solid" ${e?.borderStyle==="solid"?"selected":""}>Сплошной</option>
            <option value="none" ${e?.borderStyle==="none"?"selected":""}>Только цветная лента</option>
          </select>
        </div>
        <div class="vm-field"><label>Правитель</label><input type="text" name="ruler" value="${a(e?.ruler||"")}"></div>
      </div>
      <div class="vm-field">
        <label>Гербовый щит области (из 33 гербов Континента)</label>
        <div style="display:flex;align-items:center;gap:10px">
          <div class="vm-ins-thumb is-crest" style="width:44px;height:44px;flex:none" data-cr-herald-prev>
            ${f&&G(f)?`<span class="vm-stamp-sprite" style="${te(G(f))}" aria-hidden="true"></span>`:f&&D(f)?`<img src="${a(D(f))}" loading="lazy" decoding="async" alt="">`:'<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>'}
          </div>
          <select name="herald" style="flex:1">
            <option value="">— Без герба —</option>
            ${B.map(s=>`<option value="${a(s.id)}" ${f===s.id?"selected":""}>${a(s.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-field"><label>Описание</label><textarea name="desc" rows="2">${a(e?.desc||"")}</textarea></div>
      <div class="vm-field"><label>Секреты ведущего</label><textarea name="gmNotes" rows="2">${a(e?.gmNotes||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="smooth" ${e?.smooth!==!1?"checked":""}> Плавные сглаженные границы (без острых углов)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${e?.gmOnly?"checked":""}> Скрыть область от игроков</label>
    `;S(e?`Область: ${e.ru}`:"Новая область на карте",L,(s,p)=>{K(s),U(s);let m=s.querySelector('[name="herald"]'),h=s.querySelector("[data-cr-herald-prev]");m&&h&&(m.onchange=()=>{let r=G(m.value),o=D(m.value);h.innerHTML=r?`<span class="vm-stamp-sprite" style="${te(r)}" aria-hidden="true"></span>`:o?`<img src="${a(o)}" loading="lazy" decoding="async" alt="">`:'<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>'}),s.querySelector("[data-m-save]").onclick=async()=>{let r=k(d=>s.querySelector(`[name="${d}"]`)?.value??"","v");Y().bordersMode==="off"&&await R({bordersMode:"campaign",showCustomBorders:!0});let o=F(s,"crFill",C),t=await Z({...e||{},ru:r("ru").trim()||"Новая область",bloc:r("bloc"),color:o,borderColor:F(s,"crBorder",o),borderWidth:X(s,"crBorderW",e?.borderWidth||1.4),borderStyle:r("borderStyle"),ruler:r("ruler").trim(),herald:r("herald"),desc:r("desc").trim(),gmNotes:r("gmNotes").trim(),smooth:!!s.querySelector('[name="smooth"]')?.checked,gmOnly:!!s.querySelector('[name="gmOnly"]')?.checked,coords:c||e?.coords,rawCoords:c||e?.rawCoords||e?.coords},b.mapId());p(),x(t)}})}k(ue,"openCustomRealmModal");function N({edge:e=null,coords:c=null}={}){let C=de(b.mapId()),w=e?.border_tier||"kingdom",f=e?.style||j[w]?.defaultStyle||"dashed",B=e?.color||j[w]?.defaultColor||C.kingdomColor||"#c8bca0",L=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название границы / рубежа</label><input type="text" name="ru" value="${a(e?.ru||"")}" placeholder="Рубеж баронства / линия обороны"></div>
        <div class="vm-field">
          <label>Ранг рубежа</label>
          <select name="border_tier">${Object.entries(j).map(([s,p])=>`<option value="${s}" ${w===s?"selected":""}>${a(p.label)}</option>`).join("")}</select>
        </div>
      </div>
      ${P("ceMain","Цвет границы (любой #HEX или палитра)",B,!0)}
      <div data-ce-accent-box style="${f==="frontline"?"":"display:none"}">
        ${P("ceAccent","Доп. цвет пунктира линии фронта",e?.accentColor||C.frontlineAccentColor||"#cfa86e",!1)}
      </div>
      ${z("ceW","Толщина границы (0.3 – 8)",e?.width||1.4)}
      <div class="vm-row2">
        <div class="vm-field">
          <label>Начертание</label>
          <select name="style">${Object.entries(re).map(([s,p])=>`<option value="${s}" ${f===s?"selected":""}>${a(p.label)}</option>`).join("")}</select>
        </div>
        <div class="vm-field"><label>Непрозрачность (%)</label><input type="number" name="opacityPct" min="15" max="100" step="5" value="${Math.round(Number(e?.opacity??.75)*100)}"></div>
      </div>
      <div class="vm-field"><label>Описание / заметка</label><textarea name="desc" rows="2">${a(e?.desc||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="smooth" ${e?.smooth!==!1?"checked":""}> Плавная картографическая дуга (сглаживание Чайкина)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${e?.gmOnly?"checked":""}> Скрыть границу от игроков (только ведущему)</label>
    `;S(e?`Граница: ${e.ru}`:"Новая граница на карте",L,(s,p)=>{let m=!!e?.color;K(s,t=>{t==="ceMain"&&(m=!0)}),U(s);let h=s.querySelector('[name="border_tier"]'),r=s.querySelector('[name="style"]'),o=s.querySelector("[data-ce-accent-box]");r.onchange=()=>{o&&(o.style.display=r.value==="frontline"?"":"none")},h.onchange=()=>{let t=j[h.value];t&&(r.value=t.defaultStyle,o&&(o.style.display=r.value==="frontline"?"":"none"),!m&&h.value!=="custom"&&se(s,"ceMain",t.defaultColor))},s.querySelector("[data-m-save]").onclick=async()=>{let t=k($=>s.querySelector(`[name="${$}"]`)?.value??"","v");Y().bordersMode==="off"&&await R({bordersMode:"campaign",showCustomBorders:!0});let d=await Q({...e||{},ru:t("ru").trim()||"Новая граница",border_tier:t("border_tier"),style:t("style"),color:F(s,"ceMain",B),accentColor:F(s,"ceAccent","#cfa86e"),opacity:Math.max(.15,Math.min(1,(Number(t("opacityPct"))||75)/100)),width:X(s,"ceW",e?.width||1.4),desc:t("desc").trim(),smooth:!!s.querySelector('[name="smooth"]')?.checked,gmOnly:!!s.querySelector('[name="gmOnly"]')?.checked,coords:c||e?.coords,rawCoords:c||e?.rawCoords||e?.coords},b.mapId());p(),O(d)}})}k(N,"openCustomEdgeModal");function W(){let e=b.mapId(),c=Y(),C=T("realmsOverrides",e),w=T("edgesOverrides",e),f=T("customRealms",e),B=T("customEdges",e),L=new Map($e().map(t=>[t.properties.id,t.properties.ru])),s=Object.entries(C).map(([t,d])=>({id:t,label:d.ru||L.get(t)||t,status:d.deleted?"Скрыта":d.coords?"Изменён контур":"Изменена"})),p=Object.entries(w).map(([t,d])=>{let[$,q]=t.split("__"),i=`${(L.get($)||$).replace(/\s*\([^)]*\)\s*/g,"")} — ${(L.get(q)||q).replace(/\s*\([^)]*\)\s*/g,"")}`;return{id:t,label:d.ru||i,status:d.deleted?"Скрыта":d.coords?"Изменена линия":"Изменён стиль"}}),m=de(e),h=k((t,d,$,q,i=null)=>{let u=V(m[d]),v=i?V(m[i]):null,M=$?me(m[$],1.2):null,n=Math.round(Number(m[q]??.6)*100);return`
        <div style="display:grid;grid-template-columns:1.45fr auto auto auto;gap:6px;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.035);border-radius:4px">
          <span style="font-size:12px">${a(t)}</span>
          <div style="display:flex;gap:4px;align-items:center">
            <input type="color" data-pal-c="${d}" value="${u}" style="width:28px;height:24px;padding:1px;cursor:pointer" title="Цвет линии">
            <input type="text" data-pal-hex="${d}" value="${u}" maxlength="7" style="width:68px;font-family:monospace;font-size:11px;padding:2px 4px">
            ${i?`<input type="color" data-pal-c="${i}" value="${v}" style="width:24px;height:24px;padding:1px;cursor:pointer" title="Доп. цвет пунктира фронта">`:""}
          </div>
          ${$?`<label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Толщина линии (0.3 – 8.0)">Толщ. <input type="number" data-pal-w="${$}" min="0.3" max="8.0" step="0.05" value="${M}" style="width:54px;padding:2px 4px;text-align:center"></label>`:'<span style="width:86px"></span>'}
          <label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Непрозрачность (%)">Прозр. <input type="number" data-pal-op="${q}" min="5" max="100" step="5" value="${n}" style="width:50px;padding:2px 4px;text-align:center">%</label>
        </div>
      `},"palRow"),r=E()?`
      <div class="vm-section" style="margin-top:10px">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
          <div class="vm-section-title" style="margin:0">Общие цвета и толщина слоёв границ</div>
          <button type="button" class="vm-btn" data-bm-reset-pal style="padding:2px 8px;height:23px;font-size:11px" title="Вернуть базовые антикварные цвета и толщину слоёв"><i class="fa-solid fa-palette"></i> Сбросить палитру</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:4px">
          ${h("Границы королевств","kingdomColor","kingdomWidth","kingdomOpacity")}
          ${h("Внешний рубеж Империи","frontierColor","frontierWidth","frontierOpacity")}
          ${h("Регионы Империи","provinceColor","provinceWidth","provinceOpacity")}
          ${h("Княжеский рубеж (Туссент)","toussaintColor","toussaintWidth","toussaintOpacity")}
          ${h("Линия фронта + пунктир","frontlineColor","frontlineWidth","frontlineOpacity","frontlineAccentColor")}
          ${h("Тень / обводка границ","casingColor",null,"casingOpacity")}
        </div>
      </div>
      <div class="vm-section" style="margin-top:10px">
        <div class="vm-section-title">Инструменты ведущего</div>
        <div class="vm-link-row">
          <button type="button" class="vm-btn gold" data-bm-draw-edge><i class="fa-solid fa-pen-nib"></i> + Нарисовать границу</button>
          <button type="button" class="vm-btn gold" data-bm-draw-realm><i class="fa-solid fa-draw-polygon"></i> + Нарисовать область</button>
          <button type="button" class="vm-btn danger" data-bm-reset-all title="Вернуть все канонические границы и провинции к состоянию 1272 г."><i class="fa-solid fa-rotate-left"></i> Сбросить канон 1272</button>
        </div>
      </div>
      ${B.length||f.length?`
        <div class="vm-section">
          <div class="vm-section-title">Пользовательские границы и области (${B.length+f.length})</div>
          <div style="max-height:140px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${B.map(t=>`
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px"><b>${a(t.ru)}</b> <small style="opacity:.7">(граница${t.gmOnly?", ГМ":""})</small></span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="vm-btn" data-bm-open-ce="${a(t.id)}" style="padding:2px 7px;height:24px">Править</button>
                  <button type="button" class="vm-btn danger" data-bm-del-ce="${a(t.id)}" style="padding:2px 7px;height:24px"><i class="fa-solid fa-trash"></i></button>
                </div>
              </div>
            `).join("")}
            ${f.map(t=>`
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px"><b>${a(t.ru)}</b> <small style="opacity:.7">(область${t.gmOnly?", ГМ":""})</small></span>
                <div style="display:flex;gap:4px">
                  <button type="button" class="vm-btn" data-bm-open-cr="${a(t.id)}" style="padding:2px 7px;height:24px">Править</button>
                  <button type="button" class="vm-btn danger" data-bm-del-cr="${a(t.id)}" style="padding:2px 7px;height:24px"><i class="fa-solid fa-trash"></i></button>
                </div>
              </div>
            `).join("")}
          </div>
        </div>
      `:""}
      ${p.length||s.length?`
        <div class="vm-section">
          <div class="vm-section-title">Изменённые и скрытые канонические рубежи (${p.length+s.length})</div>
          <div style="max-height:150px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${p.map(t=>`
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px">${a(t.label)} <small style="color:var(--vm-gold)">(${a(t.status)})</small></span>
                <button type="button" class="vm-btn" data-bm-rst-edge="${a(t.id)}" style="padding:2px 8px;height:24px">Вернуть</button>
              </div>
            `).join("")}
            ${s.map(t=>`
              <div style="display:flex;justify-content:space-between;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.04);border-radius:4px">
                <span style="font-size:12px">${a(t.label)} <small style="color:var(--vm-gold)">(${a(t.status)})</small></span>
                <button type="button" class="vm-btn" data-bm-rst-rlm="${a(t.id)}" style="padding:2px 8px;height:24px">Вернуть</button>
              </div>
            `).join("")}
          </div>
        </div>
      `:'<p class="vm-desc" style="opacity:.75;margin-top:6px">Подсказка: кликните по любой границе или королевству прямо на карте, чтобы скрыть его, поменять стиль или перетащить точки контура.</p>'}
    `:"",o=`
      <div class="vm-section">
        <div class="vm-section-title">Видимость слоёв границ</div>
        <label class="vm-check"><input type="checkbox" name="showKingdomBorders" ${c.showKingdomBorders!==!1?"checked":""}> Границы королевств и внешние рубежи Империи</label>
        <label class="vm-check"><input type="checkbox" name="showProvinceBorders" ${c.showProvinceBorders!==!1?"checked":""}> Внутренние границы регионов Империи Нильфгаард</label>
        <label class="vm-check"><input type="checkbox" name="showFrontline" ${c.showFrontline!==!1?"checked":""}> Линия военного фронта</label>
        <label class="vm-check"><input type="checkbox" name="showRealmFills" ${c.showRealmFills!==!1?"checked":""}> Мягкая акварельная заливка и отмывка владений</label>
        <label class="vm-check"><input type="checkbox" name="showRealmLabels" ${c.showRealmLabels!==!1?"checked":""}> Названия королевств и провинций</label>
        <label class="vm-check"><input type="checkbox" name="showHeraldry" ${c.showHeraldry!==!1?"checked":""}> Геральдические щиты государств</label>
        <label class="vm-check"><input type="checkbox" name="showCustomBorders" ${c.showCustomBorders!==!1?"checked":""}> Пользовательские границы и области ведущего</label>
      </div>
      ${r}
    `;S("Управление границами и регионами",o,(t,d)=>{let $=k(()=>({showKingdomBorders:!!t.querySelector('[name="showKingdomBorders"]')?.checked,showProvinceBorders:!!t.querySelector('[name="showProvinceBorders"]')?.checked,showFrontline:!!t.querySelector('[name="showFrontline"]')?.checked,showRealmFills:!!t.querySelector('[name="showRealmFills"]')?.checked,showRealmLabels:!!t.querySelector('[name="showRealmLabels"]')?.checked,showHeraldry:!!t.querySelector('[name="showHeraldry"]')?.checked,showCustomBorders:!!t.querySelector('[name="showCustomBorders"]')?.checked}),"readToggles");for(let i of t.querySelectorAll("[data-pal-c]")){let u=i.dataset.palC,v=t.querySelector(`[data-pal-hex="${u}"]`);v&&(i.addEventListener("input",()=>{v.value=i.value.toLowerCase()}),v.addEventListener("input",()=>{let M=v.value.trim();/^#[0-9a-fA-F]{6}$/.test(M)&&(i.value=M.toLowerCase())}),v.addEventListener("blur",()=>{let M=V(v.value,i.value);i.value=M,v.value=M}))}let q=k(()=>{let i={};for(let u of t.querySelectorAll("[data-pal-c]")){let v=u.dataset.palC,M=t.querySelector(`[data-pal-hex="${v}"]`);i[v]=V(M?.value||u.value,m[v])}for(let u of t.querySelectorAll("[data-pal-w]")){let v=u.dataset.palW;i[v]=me(u.value,m[v]??1.2)}for(let u of t.querySelectorAll("[data-pal-op]")){let v=u.dataset.palOp,M=Number(u.value);i[v]=Number.isFinite(M)?Math.max(.05,Math.min(1,M/100)):m[v]??.6}return i},"readPalette");t.querySelector("[data-bm-reset-pal]")?.addEventListener("click",async()=>{await fe(e),W()}),t.querySelector("[data-bm-draw-edge]")?.addEventListener("click",async()=>{E()&&await ee(q(),e),await R({...$(),bordersMode:"campaign",showCustomBorders:!0}),d(),b.setMode?.("draw-edge")}),t.querySelector("[data-bm-draw-realm]")?.addEventListener("click",async()=>{E()&&await ee(q(),e),await R({...$(),bordersMode:"campaign",showCustomBorders:!0}),d(),b.setMode?.("draw-realm")}),t.querySelector("[data-bm-reset-all]")?.addEventListener("click",async()=>{await he(e),d(),ui.notifications?.info?.("Все канонические границы, палитра и провинции возвращены к канону 1272 года.")});for(let i of t.querySelectorAll("[data-bm-open-ce]"))i.onclick=()=>{let u=le(i.dataset.bmOpenCe,"campaign",e);d(),u&&O(u)};for(let i of t.querySelectorAll("[data-bm-del-ce]"))i.onclick=async()=>{await ce(i.dataset.bmDelCe,e),W()};for(let i of t.querySelectorAll("[data-bm-open-cr]"))i.onclick=()=>{let u=ae(i.dataset.bmOpenCr,"campaign",e);d(),u&&x(u)};for(let i of t.querySelectorAll("[data-bm-del-cr]"))i.onclick=async()=>{await be(i.dataset.bmDelCr,e),W()};for(let i of t.querySelectorAll("[data-bm-rst-edge]"))i.onclick=async()=>{await ne(i.dataset.bmRstEdge,e),W()};for(let i of t.querySelectorAll("[data-bm-rst-rlm]"))i.onclick=async()=>{await oe(i.dataset.bmRstRlm,e),W()};t.querySelector("[data-m-save]").onclick=async()=>{E()&&await ee(q(),e);let i=$();c.bordersMode==="off"&&(i.showKingdomBorders||i.showProvinceBorders||i.showFrontline)&&(i.bordersMode="1272"),await R(i),d()}})}k(W,"openBordersManagerModal"),Object.assign(I,{showRealm:x,showBorderEdge:O,openCustomRealmModal:ue,openCustomEdgeModal:N,openBordersManagerModal:W})}k(Re,"installBorders");export{Re as installBorders};
