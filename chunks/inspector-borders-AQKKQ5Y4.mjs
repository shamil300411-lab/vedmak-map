/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{b as X,c as j,d as Y,e as A,f as ne,g as ve,h as D,i as Z,j as J}from"./chunk-BLFA4FWG.mjs";import{i as qe}from"./chunk-NFQTYX74.mjs";import{a as z,b as F,c as pe,e as V,g as U,i as ke,k as ie,l as oe,r as Se}from"./chunk-YRI5PXS6.mjs";import{n as se,x as we}from"./chunk-LDFGNXCV.mjs";import"./chunk-HPCYXNY4.mjs";import{h as ce,i as de,j as ee,k as he,l as ge,m as te,n as re,o as ae,p as me,q as ue,r as le,s as $e,t as xe}from"./chunk-UP2XHQER.mjs";import{aa as Ce,e as Q,f as W,h as K}from"./chunk-LP46HZ6R.mjs";import"./chunk-43KXJVVN.mjs";import{l as O,q as fe,r as a}from"./chunk-7YKKMSQA.mjs";import{a as q}from"./chunk-PJL4UZ3E.mjs";var Me={"-3":{label:"Вражда",tone:"bad"},"-2":{label:"Неприязнь",tone:"bad"},"-1":{label:"Недоверие",tone:"warn"},0:{label:"Нейтралитет",tone:"neu"},1:{label:"Уважение",tone:"good"},2:{label:"Покровительство",tone:"good"},3:{label:"Союзники",tone:"gold"}},Le={"-3":-75,"-2":-35,"-1":-15,0:0,1:15,2:35,3:75};function Oe(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}q(Oe,"canOpenMapHunt");function Be(N,l,u){if(typeof u?.effectiveStandingInfo=="function")return u.effectiveStandingInfo(N,l);let g=l?.system?.factionStandings?.[N.id]??{},M=!1;try{M=!!game.settings?.get?.("vedmak","diplomatsLedger")}catch{M=!1}let x=Math.max(-3,Math.min(3,Math.round(Number(g.standing)||0)));if(M){let P=g.standing100!==void 0&&g.standing100!==null&&Number.isFinite(Number(g.standing100))?Math.max(-100,Math.min(100,Math.round(Number(g.standing100)))):Le[String(x)]??0,H=P<=-51?{label:"Заклятый враг",tone:"bad"}:P<=-11?{label:"Неприязнь",tone:"warn"}:P<=10?{label:"Нейтралитет",tone:"neu"}:P<=50?{label:"Союзник",tone:"good"}:{label:"Поборник",tone:"gold"};return{value:P,signed:P>0?`+${P}`:String(P),info:H,diplomat:!0}}let R=typeof u?.standingInfo=="function"?u.standingInfo(x):Me[String(x)]??Me[0];return{value:x,signed:x>0?`+${x}`:String(x),info:R,diplomat:!1}}q(Be,"resolveActorFactionStanding");function Ee(N,l){if(!N)return[];let u=[...game.actors??[]],g=[];if(O())g=u.filter(M=>M.type==="character"&&M.hasPlayerOwner);else{let M=u.filter(R=>R.type==="character"&&R.isOwner),x=game.user?.character?.type==="character"?game.user.character:null;x?g=[x,...M.filter(R=>R.id!==x.id)]:g=M}return g.map(M=>({actor:M,eff:Be(N,M,l)}))}q(Ee,"collectHeroFactionStandings");function je(N){let{inspectorEl:l,ctx:u,closeInspector:g,openModal:M}=N;function x(e){if(!e)return g();N.current={type:"realm",id:e.id};let c=u.mapId(),w=z[e.bloc]??z.neutral,k=e.herald||e.id,f=U(k),B=V(k),E=e.coords?.[0]?.[0]||e.canonicalRing?.[0]||[0,0],s=Number(e.label_lng??E[0])||0,v=Number(e.label_lat??E[1])||0,p=we(c).filter(n=>!n.personal&&n.realm===e.id).sort((n,m)=>(Number(n.tier)||3)-(Number(m.tier)||3)||n.ru.localeCompare(m.ru,"ru")).slice(0,6),h={temeria:"temeria",redania:"redania",nilfgaard:"nilfgaard",novigrad:"novigrad",skellige:"skellige",toussaint:"toussaint",mahakam:"mahakam",dol_blathanna:"scoiatael",brokilon:"scoiatael"},r=game.vedmak?.contracts,o=r?.factions?r.factions():[],t=h[e.id]||"",d=o.find(n=>n.id===e.id&&(O()||n.visible))??(t?o.find(n=>n.id===t&&(O()||n.visible)):null)??null,$=Ee(d,r),L=$.length>0,i=Oe(),b=qe({realmId:e.id,mapId:c}),y=(()=>{let n=!1;try{n=!!game.settings?.get?.("vedmak","wantedHeat")}catch{return""}if(!n)return"";let m=game.vedmak?.continent?.wantedRegionForRealm?.(e)??"";if(!m)return"";let _=O(),I=[];for(let C of game.actors??[]){if(C.type!=="character"||!C.hasPlayerOwner||!_&&!C.isOwner)continue;let T=Math.max(0,Math.min(5,Math.round(Number(C.system?.wanted?.[m]?.heat??0)*2)/2));T>=.5&&I.push({name:C.name,heat:T,level:Math.floor(T)})}return I.length?(I.sort((C,T)=>T.heat-C.heat||C.name.localeCompare(T.name,"ru")),`
        <div class="vm-section">
          <div class="vm-section-title">
            <span>Личный розыск в крае</span>
            <button type="button" class="vm-btn vm-btn-xs gold" data-rlm-wanted="${a(m)}"><i class="fa-solid fa-fire"></i> Розыск</button>
          </div>
          <div class="vm-rep-pills">
            ${I.map(C=>`<span class="vm-rep-pill ${C.level>=3?"t-bad":C.level>=1?"t-warn":"t-neu"}">${a(C.name)}: <b>Ур. ${C.level} (${C.heat})</b></span>`).join("")}
          </div>
        </div>
      `):""})();l.innerHTML=`
      <div class="vm-ins-head">
        ${f?`<div class="vm-ins-thumb is-crest"><span class="vm-stamp-sprite" style="${se(f)}" aria-hidden="true"></span></div>`:B?`<div class="vm-ins-thumb is-crest"><img src="${a(B)}" loading="lazy" decoding="async" alt=""></div>`:`<div class="vm-ins-thumb" style="background:${a(e.color||w.color)};opacity:.9"><i class="fa-solid fa-crown" style="font-size:22px;color:#fff;text-shadow:0 2px 6px #000"></i></div>`}
        <div class="vm-ins-title">
          <h3>${a(e.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge is-bloc" style="--bloc-c:${a(e.color||w.color)}">${a(w.label)}</span>
            ${b?.active?`<span class="vm-badge vm-badge-war" title="${a(b.label)}"><i class="fa-solid fa-khanda"></i> ${a(b.label)}</span>`:""}
            ${e.custom?'<span class="vm-badge">Область кампании</span>':""}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${e.ruler||L?`
          <div class="vm-ins-kv${e.ruler&&L?" cols-2":""}">
            ${e.ruler?`<div class="vm-ins-kv-cell"><small>Правитель</small><b>${a(e.ruler)}</b></div>`:""}
            ${L?`
              <div class="vm-ins-kv-cell">
                <small>Отношение к героям</small>
                <div class="vm-rep-pills">
                  ${$.map(({actor:n,eff:m})=>`<span class="vm-rep-pill t-${a(m.info.tone)}" title="${a(`${n.name}: ${m.info.label} (${m.signed})`)}">${a(n.name)}: <b>${a(m.signed)}</b></span>`).join("")}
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
        ${y}
        ${p.length?`
          <div class="vm-section">
            <div class="vm-section-title">Ключевые места края</div>
            <div class="vm-ins-chips">
              ${p.map(n=>`<button type="button" class="vm-ins-chip" data-rlm-place="${a(n.id)}"><i class="fa-solid fa-chess-rook"></i> ${a(n.ru)}</button>`).join("")}
            </div>
          </div>
        `:""}
        <div class="vm-ins-actbar">
          ${game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold active" data-rlm-forage><i class="fa-solid fa-leaf"></i> Искать травы и минералы</button>':""}
          ${i?'<button type="button" class="vm-btn gold" data-rlm-hunt title="Охота и рыбалка («Путь охотника») в этом крае"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
          <button type="button" class="vm-btn" data-rlm-ping title="Поставить пинг на край (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
          ${d&&game.vedmak?.contracts?.open?'<button type="button" class="vm-btn" data-rlm-fac title="Открыть фракцию на Доске заказов"><i class="fa-solid fa-shield-halved"></i> Фракция</button>':""}
          ${O()?'<button type="button" class="vm-btn gold" data-rlm-snapshot title="Сделать состаренный снимок карты края в свиток или раздатку"><i class="fa-solid fa-camera-retro"></i> Снимок края</button>':""}
        </div>
        ${O()&&e.gmNotes?`<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${a(e.gmNotes)}</div></div>`:""}
        ${O()?`
          <details class="vm-ins-gm-fold">
            <summary><i class="fa-solid fa-hammer"></i> Редактор владения и границ <i class="fa-solid fa-chevron-down vm-fold-chev"></i></summary>
            <div class="vm-ins-gm-body">
              <div class="vm-field">
                <label>Сторона / блок (автопересчёт фронта)</label>
                <select data-rlm-bloc>
                  ${Object.entries(z).map(([n,m])=>`<option value="${n}" ${n===e.bloc?"selected":""}>${a(m.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-row2">
                ${j("rlmFill","Цвет заливки области",e.color||w.color,!1)}
                <div class="vm-field">
                  <label>Правитель</label>
                  <input type="text" data-rlm-ruler value="${a(e.ruler||"")}">
                </div>
              </div>
              ${e.custom?`
                  ${j("rlmBorder","Цвет границы области (любой)",e.borderColor||e.color||"#c8bca0",!0)}
                  ${D("rlmBorderW","Толщина границы области (0.3 – 8)",e.borderWidth||1.4)}
                `:`
                  <label class="vm-check"><input type="checkbox" data-rlm-usebcol ${e.useBorderColor?"checked":""}> Задать свой цвет и толщину границ этой державы</label>
                  <div data-rlm-bcol-box style="${e.useBorderColor?"":"display:none"}">
                    ${j("rlmBorder","Цвет границы державы (любой)",e.borderColor||e.color||"#c8bca0",!0)}
                    ${D("rlmBorderW","Толщина границы державы (0.3 – 8)",e.borderWidth||1.4)}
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
    `,l.classList.add("show"),l.querySelector("[data-ins-close]").onclick=g,l.querySelector("[data-rlm-wanted]")?.addEventListener("click",n=>{game.vedmak?.contracts?.open?.({tab:"wanted",region:n.currentTarget.dataset.rlmWanted}),u.closeCurtain?.()}),l.querySelector("[data-rlm-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:s,lat:v,realmId:e.id||"",realmName:e.ru||""}),u.closeCurtain?.()}),l.querySelector("[data-rlm-hunt]")?.addEventListener("click",()=>{let n=e.id||"",m=game.vedmak?.continent?.detectContinentBiome?.(s,v,n)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:s,lat:v,biomeKey:m,biome:m,realmId:n,realmName:e.ru||"",placeName:""}),u.closeCurtain?.()}),l.querySelector("[data-rlm-ping]")?.addEventListener("click",n=>{Ce({lng:s,lat:v,mapId:c,pull:O()&&n.shiftKey})}),l.querySelector("[data-rlm-fac]")?.addEventListener("click",()=>{d&&game.vedmak?.contracts?.open?.({factionId:d.id})}),l.querySelector("[data-rlm-snapshot]")?.addEventListener("click",()=>{u.captureSnapshot?.({title:e.ru,subtitle:w.label})});for(let n of l.querySelectorAll("[data-rlm-place]"))n.onclick=()=>{let m=p.find(_=>_.id===n.dataset.rlmPlace);m&&(u.getMap?.()?.flyTo?.({center:[m.lng,m.lat],zoom:Math.max(u.getMap?.()?.getZoom?.()??6.2,6.8),duration:650}),N.showPlace(m))};Y(l),Z(l);let S=l.querySelector("[data-rlm-bloc]"),G=l.querySelector("[data-rlm-usebcol]"),ye=l.querySelector("[data-rlm-bcol-box]");G?.addEventListener("change",()=>{ye&&(ye.style.display=G.checked?"":"none")}),S?.addEventListener("change",()=>{z[S.value]&&ne(l,"rlmFill",z[S.value].color)}),l.querySelector("[data-rlm-save]")?.addEventListener("click",async()=>{let n=A(l,"rlmFill",e.color||w.color),m=A(l,"rlmBorder",e.borderColor||n),_=J(l,"rlmBorderW",e.borderWidth||1.4),I={ru:l.querySelector("[data-rlm-name]").value.trim()||e.ru,bloc:S.value,color:n,borderColor:m,borderWidth:_,useBorderColor:e.custom?!0:!!G?.checked,ruler:l.querySelector("[data-rlm-ruler]").value.trim(),desc:l.querySelector("[data-rlm-desc]").value.trim(),gmNotes:l.querySelector("[data-rlm-gm]").value.trim(),hideFill:!!l.querySelector("[data-rlm-hidefill]")?.checked,hideLabel:!!l.querySelector("[data-rlm-hidelbl]")?.checked,gmOnly:!!l.querySelector("[data-rlm-gmonly]")?.checked};e.custom?await ee({...e,...I},c):(await ce(e.id,I,c),await W({bordersMode:"campaign"})),ui.notifications?.info?.(`Область «${I.ru}» обновлена — границы и фронт пересчитаны.`),x(ie(e.id,"campaign",c)??{...e,...I})}),l.querySelector("[data-rlm-reshape]")?.addEventListener("click",()=>{let n=e.rawCoords?.[0]||e.coords?.[0]||e.canonicalRing||[];if(n.length<3){ui.notifications?.warn?.("У этой области нет редактируемого контура.");return}u.editGeometry?.({coords:n,closed:!0,smooth:e.smooth!==!1,label:e.ru,onSave:q(async({coords:m,rawCoords:_,smooth:I})=>{e.custom?await ee({...e,coords:m,rawCoords:_,smooth:I},c):(await ce(e.id,{coords:m,rawCoords:_,smooth:I},c),await W({bordersMode:"campaign"})),ui.notifications?.info?.(`Контур области «${e.ru}» обновлён.`);let C=ie(e.id,"campaign",c);C&&x(C)},"onSave")})}),l.querySelector("[data-rlm-reset]")?.addEventListener("click",async()=>{await de(e.id,c),g()}),l.querySelector("[data-rlm-del]")?.addEventListener("click",async()=>{e.custom||await W({bordersMode:"campaign"}),await ge(e.id,!!e.custom,c),g()})}q(x,"showRealm");function R(e){if(!e)return g();N.current={type:"edge",id:e.id};let c=u.mapId(),w=e.border_tier||"kingdom",k=F[w]??F.kingdom,f=e.style||k.defaultStyle,B=e.coords||e.canonicalCoords||[],E=Math.round(fe(B));l.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${a(e.color||k.defaultColor)}">
          <i class="fa-solid fa-grip-lines" style="font-size:20px;color:${a(e.color||k.defaultColor)}"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${a(e.ru||"Граница")}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${a(k.label)}</span>
            ${E>0?`<span class="vm-badge">${E} км</span>`:""}
            ${e.custom?'<span class="vm-badge">Граница ГМ</span>':""}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${e.desc?`<div class="vm-section"><div class="vm-section-title">Описание рубежа</div><p class="vm-desc">${a(e.desc)}</p></div>`:""}
        ${O()?`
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
                  ${Object.entries(F).map(([o,t])=>`<option value="${o}" ${o===w?"selected":""}>${a(t.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-field">
                <label>Начертание линии</label>
                <select data-edg-style>
                  ${Object.entries(pe).map(([o,t])=>`<option value="${o}" ${o===f?"selected":""}>${a(t.label)}</option>`).join("")}
                </select>
              </div>
            </div>
            ${j("edgMain","Цвет границы (любой #HEX или палитра)",e.color||k.defaultColor,!0)}
            <div data-edg-accent-box style="${f==="frontline"?"":"display:none"}">
              ${j("edgAccent","Доп. цвет пунктира линии фронта",e.accentColor||"#cfa86e",!1)}
            </div>
            ${D("edgW","Толщина границы (0.3 – 8)",e.width||1.4)}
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
    `,l.classList.add("show"),l.querySelector("[data-ins-close]").onclick=g,l.querySelector("[data-rlm-wanted]")?.addEventListener("click",o=>{game.vedmak?.contracts?.open?.({tab:"wanted",region:o.currentTarget.dataset.rlmWanted}),u.closeCurtain?.()});let s=!!(e.custom||e.hasCustomColor);Y(l,o=>{o==="edgMain"&&(s=!0)}),Z(l);let v=l.querySelector("[data-edg-tier]"),p=l.querySelector("[data-edg-style]"),h=l.querySelector("[data-edg-accent-box]"),r=l.querySelector("[data-edg-opacity]");r?.addEventListener("input",()=>{let o=r.closest(".vm-field")?.querySelector("label");o&&(o.textContent=`Непрозрачность (${Math.round(Number(r.value)*100)}%)`)}),p?.addEventListener("change",()=>{h&&(h.style.display=p.value==="frontline"?"":"none")}),v?.addEventListener("change",()=>{let o=F[v.value];o&&(p.value=o.defaultStyle,h&&(h.style.display=p.value==="frontline"?"":"none"),!s&&v.value!=="custom"&&ne(l,"edgMain",o.defaultColor))}),l.querySelector("[data-edg-save]")?.addEventListener("click",async()=>{let o={ru:l.querySelector("[data-edg-name]").value.trim()||e.ru||"Граница",border_tier:v.value,style:p.value,color:A(l,"edgMain",e.color||k.defaultColor),accentColor:A(l,"edgAccent",e.accentColor||"#cfa86e"),opacity:Math.max(.15,Math.min(1,Number(r?.value??.7))),width:J(l,"edgW",e.width||1.4),desc:l.querySelector("[data-edg-desc]").value.trim(),gmOnly:!!l.querySelector("[data-edg-gmonly]")?.checked};e.custom?await ae({...e,...o},c):(await te(e.id,o,c),await W({bordersMode:"campaign"})),ui.notifications?.info?.(`Граница «${o.ru}» обновлена.`);let t=oe(e.id,"campaign",c);t&&R(t)}),l.querySelector("[data-edg-reshape]")?.addEventListener("click",()=>{let o=e.rawCoords||e.coords||e.canonicalCoords||[];if(o.length<2){ui.notifications?.warn?.("У этой границы нет редактируемых вершин.");return}u.editGeometry?.({coords:o,closed:!1,smooth:e.smooth!==!1,label:e.ru||"Граница",onSave:q(async({coords:t,rawCoords:d,smooth:$})=>{e.custom?await ae({...e,coords:t,rawCoords:d,smooth:$},c):(await te(e.id,{coords:t,rawCoords:d,smooth:$},c),await W({bordersMode:"campaign"})),ui.notifications?.info?.(`Геометрия границы «${e.ru||e.id}» сохранена.`);let L=oe(e.id,"campaign",c);L&&R(L)},"onSave")})}),l.querySelector("[data-edg-reset]")?.addEventListener("click",async()=>{await re(e.id,c),g()}),l.querySelector("[data-edg-del]")?.addEventListener("click",async()=>{e.custom?await me(e.id,c):(await te(e.id,{deleted:!0},c),await W({bordersMode:"campaign"})),g(),ui.notifications?.info?.("Граница скрыта / удалена (восстановить можно через «Границы»).")})}q(R,"showBorderEdge");function be({realm:e=null,coords:c=null}={}){let w=e?.color||"#8c5c42",k=e?.borderColor||"#e8c06c",f=e?.herald||"",B=Se(),E=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название области</label><input type="text" name="ru" value="${a(e?.ru||"")}" placeholder="Баронство / марка"></div>
        <div class="vm-field">
          <label>Блок / принадлежность</label>
          <select name="bloc">${Object.entries(z).map(([s,v])=>`<option value="${s}" ${(e?.bloc||"custom")===s?"selected":""}>${a(v.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row2">
        ${j("crFill","Цвет ленты границы",w,!1)}
        ${j("crBorder","Цвет контура границы",k,!0)}
      </div>
      ${D("crBorderW","Толщина контура области (0.3 – 8)",e?.borderWidth||1.4)}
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
            ${f&&U(f)?`<span class="vm-stamp-sprite" style="${se(U(f))}" aria-hidden="true"></span>`:f&&V(f)?`<img src="${a(V(f))}" loading="lazy" decoding="async" alt="">`:'<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>'}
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
    `;M(e?`Область: ${e.ru}`:"Новая область на карте",E,(s,v)=>{Y(s),Z(s);let p=s.querySelector('[name="herald"]'),h=s.querySelector("[data-cr-herald-prev]");p&&h&&(p.onchange=()=>{let r=U(p.value),o=V(p.value);h.innerHTML=r?`<span class="vm-stamp-sprite" style="${se(r)}" aria-hidden="true"></span>`:o?`<img src="${a(o)}" loading="lazy" decoding="async" alt="">`:'<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>'}),s.querySelector("[data-m-save]").onclick=async()=>{let r=q(d=>s.querySelector(`[name="${d}"]`)?.value??"","v");Q().bordersMode==="off"&&await W({bordersMode:"campaign",showCustomBorders:!0});let o=A(s,"crFill",w),t=await ee({...e||{},ru:r("ru").trim()||"Новая область",bloc:r("bloc"),color:o,borderColor:A(s,"crBorder",o),borderWidth:J(s,"crBorderW",e?.borderWidth||1.4),borderStyle:r("borderStyle"),ruler:r("ruler").trim(),herald:r("herald"),desc:r("desc").trim(),gmNotes:r("gmNotes").trim(),smooth:!!s.querySelector('[name="smooth"]')?.checked,gmOnly:!!s.querySelector('[name="gmOnly"]')?.checked,coords:c||e?.coords,rawCoords:c||e?.rawCoords||e?.coords},u.mapId());v(),x(t)}})}q(be,"openCustomRealmModal");function P({edge:e=null,coords:c=null}={}){let w=ue(u.mapId()),k=e?.border_tier||"kingdom",f=e?.style||F[k]?.defaultStyle||"dashed",B=e?.color||F[k]?.defaultColor||w.kingdomColor||"#c8bca0",E=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название границы / рубежа</label><input type="text" name="ru" value="${a(e?.ru||"")}" placeholder="Рубеж баронства / линия обороны"></div>
        <div class="vm-field">
          <label>Ранг рубежа</label>
          <select name="border_tier">${Object.entries(F).map(([s,v])=>`<option value="${s}" ${k===s?"selected":""}>${a(v.label)}</option>`).join("")}</select>
        </div>
      </div>
      ${j("ceMain","Цвет границы (любой #HEX или палитра)",B,!0)}
      <div data-ce-accent-box style="${f==="frontline"?"":"display:none"}">
        ${j("ceAccent","Доп. цвет пунктира линии фронта",e?.accentColor||w.frontlineAccentColor||"#cfa86e",!1)}
      </div>
      ${D("ceW","Толщина границы (0.3 – 8)",e?.width||1.4)}
      <div class="vm-row2">
        <div class="vm-field">
          <label>Начертание</label>
          <select name="style">${Object.entries(pe).map(([s,v])=>`<option value="${s}" ${f===s?"selected":""}>${a(v.label)}</option>`).join("")}</select>
        </div>
        <div class="vm-field"><label>Непрозрачность (%)</label><input type="number" name="opacityPct" min="15" max="100" step="5" value="${Math.round(Number(e?.opacity??.75)*100)}"></div>
      </div>
      <div class="vm-field"><label>Описание / заметка</label><textarea name="desc" rows="2">${a(e?.desc||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="smooth" ${e?.smooth!==!1?"checked":""}> Плавная картографическая дуга (сглаживание Чайкина)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${e?.gmOnly?"checked":""}> Скрыть границу от игроков (только ведущему)</label>
    `;M(e?`Граница: ${e.ru}`:"Новая граница на карте",E,(s,v)=>{let p=!!e?.color;Y(s,t=>{t==="ceMain"&&(p=!0)}),Z(s);let h=s.querySelector('[name="border_tier"]'),r=s.querySelector('[name="style"]'),o=s.querySelector("[data-ce-accent-box]");r.onchange=()=>{o&&(o.style.display=r.value==="frontline"?"":"none")},h.onchange=()=>{let t=F[h.value];t&&(r.value=t.defaultStyle,o&&(o.style.display=r.value==="frontline"?"":"none"),!p&&h.value!=="custom"&&ne(s,"ceMain",t.defaultColor))},s.querySelector("[data-m-save]").onclick=async()=>{let t=q($=>s.querySelector(`[name="${$}"]`)?.value??"","v");Q().bordersMode==="off"&&await W({bordersMode:"campaign",showCustomBorders:!0});let d=await ae({...e||{},ru:t("ru").trim()||"Новая граница",border_tier:t("border_tier"),style:t("style"),color:A(s,"ceMain",B),accentColor:A(s,"ceAccent","#cfa86e"),opacity:Math.max(.15,Math.min(1,(Number(t("opacityPct"))||75)/100)),width:J(s,"ceW",e?.width||1.4),desc:t("desc").trim(),smooth:!!s.querySelector('[name="smooth"]')?.checked,gmOnly:!!s.querySelector('[name="gmOnly"]')?.checked,coords:c||e?.coords,rawCoords:c||e?.rawCoords||e?.coords},u.mapId());v(),R(d)}})}q(P,"openCustomEdgeModal");function H(){let e=u.mapId(),c=Q(),w=K("realmsOverrides",e),k=K("edgesOverrides",e),f=K("customRealms",e),B=K("customEdges",e),E=new Map(ke().map(t=>[t.properties.id,t.properties.ru])),s=Object.entries(w).map(([t,d])=>({id:t,label:d.ru||E.get(t)||t,status:d.deleted?"Скрыта":d.coords?"Изменён контур":"Изменена"})),v=Object.entries(k).map(([t,d])=>{let[$,L]=t.split("__"),i=`${(E.get($)||$).replace(/\s*\([^)]*\)\s*/g,"")} — ${(E.get(L)||L).replace(/\s*\([^)]*\)\s*/g,"")}`;return{id:t,label:d.ru||i,status:d.deleted?"Скрыта":d.coords?"Изменена линия":"Изменён стиль"}}),p=ue(e),h=q((t,d,$,L,i=null)=>{let b=X(p[d]),y=i?X(p[i]):null,S=$?ve(p[$],1.2):null,G=Math.round(Number(p[L]??.6)*100);return`
        <div style="display:grid;grid-template-columns:1.45fr auto auto auto;gap:6px;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.035);border-radius:4px">
          <span style="font-size:12px">${a(t)}</span>
          <div style="display:flex;gap:4px;align-items:center">
            <input type="color" data-pal-c="${d}" value="${b}" style="width:28px;height:24px;padding:1px;cursor:pointer" title="Цвет линии">
            <input type="text" data-pal-hex="${d}" value="${b}" maxlength="7" style="width:68px;font-family:monospace;font-size:11px;padding:2px 4px">
            ${i?`<input type="color" data-pal-c="${i}" value="${y}" style="width:24px;height:24px;padding:1px;cursor:pointer" title="Доп. цвет пунктира фронта">`:""}
          </div>
          ${$?`<label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Толщина линии (0.3 – 8.0)">Толщ. <input type="number" data-pal-w="${$}" min="0.3" max="8.0" step="0.05" value="${S}" style="width:54px;padding:2px 4px;text-align:center"></label>`:'<span style="width:86px"></span>'}
          <label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Непрозрачность (%)">Прозр. <input type="number" data-pal-op="${L}" min="5" max="100" step="5" value="${G}" style="width:50px;padding:2px 4px;text-align:center">%</label>
        </div>
      `},"palRow"),r=O()?`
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
      ${v.length||s.length?`
        <div class="vm-section">
          <div class="vm-section-title">Изменённые и скрытые канонические рубежи (${v.length+s.length})</div>
          <div style="max-height:150px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${v.map(t=>`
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
    `;M("Управление границами и регионами",o,(t,d)=>{let $=q(()=>({showKingdomBorders:!!t.querySelector('[name="showKingdomBorders"]')?.checked,showProvinceBorders:!!t.querySelector('[name="showProvinceBorders"]')?.checked,showFrontline:!!t.querySelector('[name="showFrontline"]')?.checked,showRealmFills:!!t.querySelector('[name="showRealmFills"]')?.checked,showRealmLabels:!!t.querySelector('[name="showRealmLabels"]')?.checked,showHeraldry:!!t.querySelector('[name="showHeraldry"]')?.checked,showCustomBorders:!!t.querySelector('[name="showCustomBorders"]')?.checked}),"readToggles");for(let i of t.querySelectorAll("[data-pal-c]")){let b=i.dataset.palC,y=t.querySelector(`[data-pal-hex="${b}"]`);y&&(i.addEventListener("input",()=>{y.value=i.value.toLowerCase()}),y.addEventListener("input",()=>{let S=y.value.trim();/^#[0-9a-fA-F]{6}$/.test(S)&&(i.value=S.toLowerCase())}),y.addEventListener("blur",()=>{let S=X(y.value,i.value);i.value=S,y.value=S}))}let L=q(()=>{let i={};for(let b of t.querySelectorAll("[data-pal-c]")){let y=b.dataset.palC,S=t.querySelector(`[data-pal-hex="${y}"]`);i[y]=X(S?.value||b.value,p[y])}for(let b of t.querySelectorAll("[data-pal-w]")){let y=b.dataset.palW;i[y]=ve(b.value,p[y]??1.2)}for(let b of t.querySelectorAll("[data-pal-op]")){let y=b.dataset.palOp,S=Number(b.value);i[y]=Number.isFinite(S)?Math.max(.05,Math.min(1,S/100)):p[y]??.6}return i},"readPalette");t.querySelector("[data-bm-reset-pal]")?.addEventListener("click",async()=>{await $e(e),H()}),t.querySelector("[data-bm-draw-edge]")?.addEventListener("click",async()=>{O()&&await le(L(),e),await W({...$(),bordersMode:"campaign",showCustomBorders:!0}),d(),u.setMode?.("draw-edge")}),t.querySelector("[data-bm-draw-realm]")?.addEventListener("click",async()=>{O()&&await le(L(),e),await W({...$(),bordersMode:"campaign",showCustomBorders:!0}),d(),u.setMode?.("draw-realm")}),t.querySelector("[data-bm-reset-all]")?.addEventListener("click",async()=>{await xe(e),d(),ui.notifications?.info?.("Все канонические границы, палитра и провинции возвращены к канону 1272 года.")});for(let i of t.querySelectorAll("[data-bm-open-ce]"))i.onclick=()=>{let b=oe(i.dataset.bmOpenCe,"campaign",e);d(),b&&R(b)};for(let i of t.querySelectorAll("[data-bm-del-ce]"))i.onclick=async()=>{await me(i.dataset.bmDelCe,e),H()};for(let i of t.querySelectorAll("[data-bm-open-cr]"))i.onclick=()=>{let b=ie(i.dataset.bmOpenCr,"campaign",e);d(),b&&x(b)};for(let i of t.querySelectorAll("[data-bm-del-cr]"))i.onclick=async()=>{await he(i.dataset.bmDelCr,e),H()};for(let i of t.querySelectorAll("[data-bm-rst-edge]"))i.onclick=async()=>{await re(i.dataset.bmRstEdge,e),H()};for(let i of t.querySelectorAll("[data-bm-rst-rlm]"))i.onclick=async()=>{await de(i.dataset.bmRstRlm,e),H()};t.querySelector("[data-m-save]").onclick=async()=>{O()&&await le(L(),e);let i=$();c.bordersMode==="off"&&(i.showKingdomBorders||i.showProvinceBorders||i.showFrontline)&&(i.bordersMode="1272"),await W(i),d()}})}q(H,"openBordersManagerModal"),Object.assign(N,{showRealm:x,showBorderEdge:R,openCustomRealmModal:be,openCustomEdgeModal:P,openBordersManagerModal:H})}q(je,"installBorders");export{je as installBorders};
