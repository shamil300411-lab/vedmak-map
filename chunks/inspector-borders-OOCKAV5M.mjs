/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{b as U,c as j,d as X,e as H,f as ne,g as ve,h as D,i as Y,j as Z}from"./chunk-KNCJ5P73.mjs";import{a as z,b as F,c as pe,e as K,g as V,i as we,k as ie,l as oe,r as ke}from"./chunk-JWFTNBZS.mjs";import{n as se,w as xe}from"./chunk-R6QOCZHQ.mjs";import"./chunk-VZSWLDCN.mjs";import{g as ce,h as de,i as ee,j as fe,k as he,l as te,m as re,n as ae,o as me,p as ue,q as le,r as ge,s as $e}from"./chunk-3YSYYRO2.mjs";import{aa as Se,e as Q,f as N,h as G}from"./chunk-YNVEWDTV.mjs";import"./chunk-7HFXEJBL.mjs";import{l as E,q as ye,r as a}from"./chunk-LMMPBSUV.mjs";import{a as S}from"./chunk-PJL4UZ3E.mjs";var Ce={"-3":{label:"Вражда",tone:"bad"},"-2":{label:"Неприязнь",tone:"bad"},"-1":{label:"Недоверие",tone:"warn"},0:{label:"Нейтралитет",tone:"neu"},1:{label:"Уважение",tone:"good"},2:{label:"Покровительство",tone:"good"},3:{label:"Союзники",tone:"gold"}},qe={"-3":-75,"-2":-35,"-1":-15,0:0,1:15,2:35,3:75};function Me(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}S(Me,"canOpenMapHunt");function Le(P,l,p){if(typeof p?.effectiveStandingInfo=="function")return p.effectiveStandingInfo(P,l);let g=l?.system?.factionStandings?.[P.id]??{},C=!1;try{C=!!game.settings?.get?.("vedmak","diplomatsLedger")}catch{C=!1}let x=Math.max(-3,Math.min(3,Math.round(Number(g.standing)||0)));if(C){let W=g.standing100!==void 0&&g.standing100!==null&&Number.isFinite(Number(g.standing100))?Math.max(-100,Math.min(100,Math.round(Number(g.standing100)))):qe[String(x)]??0,A=W<=-51?{label:"Заклятый враг",tone:"bad"}:W<=-11?{label:"Неприязнь",tone:"warn"}:W<=10?{label:"Нейтралитет",tone:"neu"}:W<=50?{label:"Союзник",tone:"good"}:{label:"Поборник",tone:"gold"};return{value:W,signed:W>0?`+${W}`:String(W),info:A,diplomat:!0}}let R=typeof p?.standingInfo=="function"?p.standingInfo(x):Ce[String(x)]??Ce[0];return{value:x,signed:x>0?`+${x}`:String(x),info:R,diplomat:!1}}S(Le,"resolveActorFactionStanding");function Oe(P,l){if(!P)return[];let p=[...game.actors??[]],g=[];if(E())g=p.filter(C=>C.type==="character"&&C.hasPlayerOwner);else{let C=p.filter(R=>R.type==="character"&&R.isOwner),x=game.user?.character?.type==="character"?game.user.character:null;x?g=[x,...C.filter(R=>R.id!==x.id)]:g=C}return g.map(C=>({actor:C,eff:Le(P,C,l)}))}S(Oe,"collectHeroFactionStandings");function Ne(P){let{inspectorEl:l,ctx:p,closeInspector:g,openModal:C}=P;function x(e){if(!e)return g();P.current={type:"realm",id:e.id};let c=p.mapId(),q=z[e.bloc]??z.neutral,w=e.herald||e.id,f=V(w),O=K(w),B=e.coords?.[0]?.[0]||e.canonicalRing?.[0]||[0,0],s=Number(e.label_lng??B[0])||0,b=Number(e.label_lat??B[1])||0,u=xe(c).filter(n=>!n.personal&&n.realm===e.id).sort((n,m)=>(Number(n.tier)||3)-(Number(m.tier)||3)||n.ru.localeCompare(m.ru,"ru")).slice(0,6),h={temeria:"temeria",redania:"redania",nilfgaard:"nilfgaard",novigrad:"novigrad",skellige:"skellige",toussaint:"toussaint",mahakam:"mahakam",dol_blathanna:"scoiatael",brokilon:"scoiatael"},r=game.vedmak?.contracts,o=r?.factions?r.factions():[],t=h[e.id]||"",d=o.find(n=>n.id===e.id&&(E()||n.visible))??(t?o.find(n=>n.id===t&&(E()||n.visible)):null)??null,$=Oe(d,r),M=$.length>0,i=Me(),y=(()=>{let n=!1;try{n=!!game.settings?.get?.("vedmak","wantedHeat")}catch{return""}if(!n)return"";let m=game.vedmak?.continent?.wantedRegionForRealm?.(e)??"";if(!m)return"";let _=E(),I=[];for(let k of game.actors??[]){if(k.type!=="character"||!k.hasPlayerOwner||!_&&!k.isOwner)continue;let T=Math.max(0,Math.min(5,Math.round(Number(k.system?.wanted?.[m]?.heat??0)*2)/2));T>=.5&&I.push({name:k.name,heat:T,level:Math.floor(T)})}return I.length?(I.sort((k,T)=>T.heat-k.heat||k.name.localeCompare(T.name,"ru")),`
        <div class="vm-section">
          <div class="vm-section-title">
            <span>Личный розыск в крае</span>
            <button type="button" class="vm-btn vm-btn-xs gold" data-rlm-wanted="${a(m)}"><i class="fa-solid fa-fire"></i> Розыск</button>
          </div>
          <div class="vm-rep-pills">
            ${I.map(k=>`<span class="vm-rep-pill ${k.level>=3?"t-bad":k.level>=1?"t-warn":"t-neu"}">${a(k.name)}: <b>Ур. ${k.level} (${k.heat})</b></span>`).join("")}
          </div>
        </div>
      `):""})();l.innerHTML=`
      <div class="vm-ins-head">
        ${f?`<div class="vm-ins-thumb is-crest"><span class="vm-stamp-sprite" style="${se(f)}" aria-hidden="true"></span></div>`:O?`<div class="vm-ins-thumb is-crest"><img src="${a(O)}" loading="lazy" decoding="async" alt=""></div>`:`<div class="vm-ins-thumb" style="background:${a(e.color||q.color)};opacity:.9"><i class="fa-solid fa-crown" style="font-size:22px;color:#fff;text-shadow:0 2px 6px #000"></i></div>`}
        <div class="vm-ins-title">
          <h3>${a(e.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge is-bloc" style="--bloc-c:${a(e.color||q.color)}">${a(q.label)}</span>
            ${e.custom?'<span class="vm-badge">Область кампании</span>':""}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${e.ruler||M?`
          <div class="vm-ins-kv${e.ruler&&M?" cols-2":""}">
            ${e.ruler?`<div class="vm-ins-kv-cell"><small>Правитель</small><b>${a(e.ruler)}</b></div>`:""}
            ${M?`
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
        ${u.length?`
          <div class="vm-section">
            <div class="vm-section-title">Ключевые места края</div>
            <div class="vm-ins-chips">
              ${u.map(n=>`<button type="button" class="vm-ins-chip" data-rlm-place="${a(n.id)}"><i class="fa-solid fa-chess-rook"></i> ${a(n.ru)}</button>`).join("")}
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
                  ${Object.entries(z).map(([n,m])=>`<option value="${n}" ${n===e.bloc?"selected":""}>${a(m.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-row2">
                ${j("rlmFill","Цвет заливки области",e.color||q.color,!1)}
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
    `,l.classList.add("show"),l.querySelector("[data-ins-close]").onclick=g,l.querySelector("[data-rlm-wanted]")?.addEventListener("click",n=>{game.vedmak?.contracts?.open?.({tab:"wanted",region:n.currentTarget.dataset.rlmWanted}),p.closeCurtain?.()}),l.querySelector("[data-rlm-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:s,lat:b,realmId:e.id||"",realmName:e.ru||""}),p.closeCurtain?.()}),l.querySelector("[data-rlm-hunt]")?.addEventListener("click",()=>{let n=e.id||"",m=game.vedmak?.continent?.detectContinentBiome?.(s,b,n)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:s,lat:b,biomeKey:m,biome:m,realmId:n,realmName:e.ru||"",placeName:""}),p.closeCurtain?.()}),l.querySelector("[data-rlm-ping]")?.addEventListener("click",n=>{Se({lng:s,lat:b,mapId:c,pull:E()&&n.shiftKey})}),l.querySelector("[data-rlm-fac]")?.addEventListener("click",()=>{d&&game.vedmak?.contracts?.open?.({factionId:d.id})});for(let n of l.querySelectorAll("[data-rlm-place]"))n.onclick=()=>{let m=u.find(_=>_.id===n.dataset.rlmPlace);m&&(p.getMap?.()?.flyTo?.({center:[m.lng,m.lat],zoom:Math.max(p.getMap?.()?.getZoom?.()??6.2,6.8),duration:650}),P.showPlace(m))};X(l),Y(l);let v=l.querySelector("[data-rlm-bloc]"),L=l.querySelector("[data-rlm-usebcol]"),J=l.querySelector("[data-rlm-bcol-box]");L?.addEventListener("change",()=>{J&&(J.style.display=L.checked?"":"none")}),v?.addEventListener("change",()=>{z[v.value]&&ne(l,"rlmFill",z[v.value].color)}),l.querySelector("[data-rlm-save]")?.addEventListener("click",async()=>{let n=H(l,"rlmFill",e.color||q.color),m=H(l,"rlmBorder",e.borderColor||n),_=Z(l,"rlmBorderW",e.borderWidth||1.4),I={ru:l.querySelector("[data-rlm-name]").value.trim()||e.ru,bloc:v.value,color:n,borderColor:m,borderWidth:_,useBorderColor:e.custom?!0:!!L?.checked,ruler:l.querySelector("[data-rlm-ruler]").value.trim(),desc:l.querySelector("[data-rlm-desc]").value.trim(),gmNotes:l.querySelector("[data-rlm-gm]").value.trim(),hideFill:!!l.querySelector("[data-rlm-hidefill]")?.checked,hideLabel:!!l.querySelector("[data-rlm-hidelbl]")?.checked,gmOnly:!!l.querySelector("[data-rlm-gmonly]")?.checked};e.custom?await ee({...e,...I},c):(await ce(e.id,I,c),await N({bordersMode:"campaign"})),ui.notifications?.info?.(`Область «${I.ru}» обновлена — границы и фронт пересчитаны.`),x(ie(e.id,"campaign",c)??{...e,...I})}),l.querySelector("[data-rlm-reshape]")?.addEventListener("click",()=>{let n=e.rawCoords?.[0]||e.coords?.[0]||e.canonicalRing||[];if(n.length<3){ui.notifications?.warn?.("У этой области нет редактируемого контура.");return}p.editGeometry?.({coords:n,closed:!0,smooth:e.smooth!==!1,label:e.ru,onSave:S(async({coords:m,rawCoords:_,smooth:I})=>{e.custom?await ee({...e,coords:m,rawCoords:_,smooth:I},c):(await ce(e.id,{coords:m,rawCoords:_,smooth:I},c),await N({bordersMode:"campaign"})),ui.notifications?.info?.(`Контур области «${e.ru}» обновлён.`);let k=ie(e.id,"campaign",c);k&&x(k)},"onSave")})}),l.querySelector("[data-rlm-reset]")?.addEventListener("click",async()=>{await de(e.id,c),g()}),l.querySelector("[data-rlm-del]")?.addEventListener("click",async()=>{e.custom||await N({bordersMode:"campaign"}),await he(e.id,!!e.custom,c),g()})}S(x,"showRealm");function R(e){if(!e)return g();P.current={type:"edge",id:e.id};let c=p.mapId(),q=e.border_tier||"kingdom",w=F[q]??F.kingdom,f=e.style||w.defaultStyle,O=e.coords||e.canonicalCoords||[],B=Math.round(ye(O));l.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${a(e.color||w.defaultColor)}">
          <i class="fa-solid fa-grip-lines" style="font-size:20px;color:${a(e.color||w.defaultColor)}"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${a(e.ru||"Граница")}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${a(w.label)}</span>
            ${B>0?`<span class="vm-badge">${B} км</span>`:""}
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
                  ${Object.entries(F).map(([o,t])=>`<option value="${o}" ${o===q?"selected":""}>${a(t.label)}</option>`).join("")}
                </select>
              </div>
              <div class="vm-field">
                <label>Начертание линии</label>
                <select data-edg-style>
                  ${Object.entries(pe).map(([o,t])=>`<option value="${o}" ${o===f?"selected":""}>${a(t.label)}</option>`).join("")}
                </select>
              </div>
            </div>
            ${j("edgMain","Цвет границы (любой #HEX или палитра)",e.color||w.defaultColor,!0)}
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
    `,l.classList.add("show"),l.querySelector("[data-ins-close]").onclick=g,l.querySelector("[data-rlm-wanted]")?.addEventListener("click",o=>{game.vedmak?.contracts?.open?.({tab:"wanted",region:o.currentTarget.dataset.rlmWanted}),p.closeCurtain?.()});let s=!!(e.custom||e.hasCustomColor);X(l,o=>{o==="edgMain"&&(s=!0)}),Y(l);let b=l.querySelector("[data-edg-tier]"),u=l.querySelector("[data-edg-style]"),h=l.querySelector("[data-edg-accent-box]"),r=l.querySelector("[data-edg-opacity]");r?.addEventListener("input",()=>{let o=r.closest(".vm-field")?.querySelector("label");o&&(o.textContent=`Непрозрачность (${Math.round(Number(r.value)*100)}%)`)}),u?.addEventListener("change",()=>{h&&(h.style.display=u.value==="frontline"?"":"none")}),b?.addEventListener("change",()=>{let o=F[b.value];o&&(u.value=o.defaultStyle,h&&(h.style.display=u.value==="frontline"?"":"none"),!s&&b.value!=="custom"&&ne(l,"edgMain",o.defaultColor))}),l.querySelector("[data-edg-save]")?.addEventListener("click",async()=>{let o={ru:l.querySelector("[data-edg-name]").value.trim()||e.ru||"Граница",border_tier:b.value,style:u.value,color:H(l,"edgMain",e.color||w.defaultColor),accentColor:H(l,"edgAccent",e.accentColor||"#cfa86e"),opacity:Math.max(.15,Math.min(1,Number(r?.value??.7))),width:Z(l,"edgW",e.width||1.4),desc:l.querySelector("[data-edg-desc]").value.trim(),gmOnly:!!l.querySelector("[data-edg-gmonly]")?.checked};e.custom?await ae({...e,...o},c):(await te(e.id,o,c),await N({bordersMode:"campaign"})),ui.notifications?.info?.(`Граница «${o.ru}» обновлена.`);let t=oe(e.id,"campaign",c);t&&R(t)}),l.querySelector("[data-edg-reshape]")?.addEventListener("click",()=>{let o=e.rawCoords||e.coords||e.canonicalCoords||[];if(o.length<2){ui.notifications?.warn?.("У этой границы нет редактируемых вершин.");return}p.editGeometry?.({coords:o,closed:!1,smooth:e.smooth!==!1,label:e.ru||"Граница",onSave:S(async({coords:t,rawCoords:d,smooth:$})=>{e.custom?await ae({...e,coords:t,rawCoords:d,smooth:$},c):(await te(e.id,{coords:t,rawCoords:d,smooth:$},c),await N({bordersMode:"campaign"})),ui.notifications?.info?.(`Геометрия границы «${e.ru||e.id}» сохранена.`);let M=oe(e.id,"campaign",c);M&&R(M)},"onSave")})}),l.querySelector("[data-edg-reset]")?.addEventListener("click",async()=>{await re(e.id,c),g()}),l.querySelector("[data-edg-del]")?.addEventListener("click",async()=>{e.custom?await me(e.id,c):(await te(e.id,{deleted:!0},c),await N({bordersMode:"campaign"})),g(),ui.notifications?.info?.("Граница скрыта / удалена (восстановить можно через «Границы»).")})}S(R,"showBorderEdge");function be({realm:e=null,coords:c=null}={}){let q=e?.color||"#8c5c42",w=e?.borderColor||"#e8c06c",f=e?.herald||"",O=ke(),B=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название области</label><input type="text" name="ru" value="${a(e?.ru||"")}" placeholder="Баронство / марка"></div>
        <div class="vm-field">
          <label>Блок / принадлежность</label>
          <select name="bloc">${Object.entries(z).map(([s,b])=>`<option value="${s}" ${(e?.bloc||"custom")===s?"selected":""}>${a(b.label)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="vm-row2">
        ${j("crFill","Цвет ленты границы",q,!1)}
        ${j("crBorder","Цвет контура границы",w,!0)}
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
            ${f&&V(f)?`<span class="vm-stamp-sprite" style="${se(V(f))}" aria-hidden="true"></span>`:f&&K(f)?`<img src="${a(K(f))}" loading="lazy" decoding="async" alt="">`:'<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>'}
          </div>
          <select name="herald" style="flex:1">
            <option value="">— Без герба —</option>
            ${O.map(s=>`<option value="${a(s.id)}" ${f===s.id?"selected":""}>${a(s.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-field"><label>Описание</label><textarea name="desc" rows="2">${a(e?.desc||"")}</textarea></div>
      <div class="vm-field"><label>Секреты ведущего</label><textarea name="gmNotes" rows="2">${a(e?.gmNotes||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="smooth" ${e?.smooth!==!1?"checked":""}> Плавные сглаженные границы (без острых углов)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${e?.gmOnly?"checked":""}> Скрыть область от игроков</label>
    `;C(e?`Область: ${e.ru}`:"Новая область на карте",B,(s,b)=>{X(s),Y(s);let u=s.querySelector('[name="herald"]'),h=s.querySelector("[data-cr-herald-prev]");u&&h&&(u.onchange=()=>{let r=V(u.value),o=K(u.value);h.innerHTML=r?`<span class="vm-stamp-sprite" style="${se(r)}" aria-hidden="true"></span>`:o?`<img src="${a(o)}" loading="lazy" decoding="async" alt="">`:'<i class="fa-solid fa-shield-halved" style="color:var(--vm-dim)"></i>'}),s.querySelector("[data-m-save]").onclick=async()=>{let r=S(d=>s.querySelector(`[name="${d}"]`)?.value??"","v");Q().bordersMode==="off"&&await N({bordersMode:"campaign",showCustomBorders:!0});let o=H(s,"crFill",q),t=await ee({...e||{},ru:r("ru").trim()||"Новая область",bloc:r("bloc"),color:o,borderColor:H(s,"crBorder",o),borderWidth:Z(s,"crBorderW",e?.borderWidth||1.4),borderStyle:r("borderStyle"),ruler:r("ruler").trim(),herald:r("herald"),desc:r("desc").trim(),gmNotes:r("gmNotes").trim(),smooth:!!s.querySelector('[name="smooth"]')?.checked,gmOnly:!!s.querySelector('[name="gmOnly"]')?.checked,coords:c||e?.coords,rawCoords:c||e?.rawCoords||e?.coords},p.mapId());b(),x(t)}})}S(be,"openCustomRealmModal");function W({edge:e=null,coords:c=null}={}){let q=ue(p.mapId()),w=e?.border_tier||"kingdom",f=e?.style||F[w]?.defaultStyle||"dashed",O=e?.color||F[w]?.defaultColor||q.kingdomColor||"#c8bca0",B=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название границы / рубежа</label><input type="text" name="ru" value="${a(e?.ru||"")}" placeholder="Рубеж баронства / линия обороны"></div>
        <div class="vm-field">
          <label>Ранг рубежа</label>
          <select name="border_tier">${Object.entries(F).map(([s,b])=>`<option value="${s}" ${w===s?"selected":""}>${a(b.label)}</option>`).join("")}</select>
        </div>
      </div>
      ${j("ceMain","Цвет границы (любой #HEX или палитра)",O,!0)}
      <div data-ce-accent-box style="${f==="frontline"?"":"display:none"}">
        ${j("ceAccent","Доп. цвет пунктира линии фронта",e?.accentColor||q.frontlineAccentColor||"#cfa86e",!1)}
      </div>
      ${D("ceW","Толщина границы (0.3 – 8)",e?.width||1.4)}
      <div class="vm-row2">
        <div class="vm-field">
          <label>Начертание</label>
          <select name="style">${Object.entries(pe).map(([s,b])=>`<option value="${s}" ${f===s?"selected":""}>${a(b.label)}</option>`).join("")}</select>
        </div>
        <div class="vm-field"><label>Непрозрачность (%)</label><input type="number" name="opacityPct" min="15" max="100" step="5" value="${Math.round(Number(e?.opacity??.75)*100)}"></div>
      </div>
      <div class="vm-field"><label>Описание / заметка</label><textarea name="desc" rows="2">${a(e?.desc||"")}</textarea></div>
      <label class="vm-check"><input type="checkbox" name="smooth" ${e?.smooth!==!1?"checked":""}> Плавная картографическая дуга (сглаживание Чайкина)</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${e?.gmOnly?"checked":""}> Скрыть границу от игроков (только ведущему)</label>
    `;C(e?`Граница: ${e.ru}`:"Новая граница на карте",B,(s,b)=>{let u=!!e?.color;X(s,t=>{t==="ceMain"&&(u=!0)}),Y(s);let h=s.querySelector('[name="border_tier"]'),r=s.querySelector('[name="style"]'),o=s.querySelector("[data-ce-accent-box]");r.onchange=()=>{o&&(o.style.display=r.value==="frontline"?"":"none")},h.onchange=()=>{let t=F[h.value];t&&(r.value=t.defaultStyle,o&&(o.style.display=r.value==="frontline"?"":"none"),!u&&h.value!=="custom"&&ne(s,"ceMain",t.defaultColor))},s.querySelector("[data-m-save]").onclick=async()=>{let t=S($=>s.querySelector(`[name="${$}"]`)?.value??"","v");Q().bordersMode==="off"&&await N({bordersMode:"campaign",showCustomBorders:!0});let d=await ae({...e||{},ru:t("ru").trim()||"Новая граница",border_tier:t("border_tier"),style:t("style"),color:H(s,"ceMain",O),accentColor:H(s,"ceAccent","#cfa86e"),opacity:Math.max(.15,Math.min(1,(Number(t("opacityPct"))||75)/100)),width:Z(s,"ceW",e?.width||1.4),desc:t("desc").trim(),smooth:!!s.querySelector('[name="smooth"]')?.checked,gmOnly:!!s.querySelector('[name="gmOnly"]')?.checked,coords:c||e?.coords,rawCoords:c||e?.rawCoords||e?.coords},p.mapId());b(),R(d)}})}S(W,"openCustomEdgeModal");function A(){let e=p.mapId(),c=Q(),q=G("realmsOverrides",e),w=G("edgesOverrides",e),f=G("customRealms",e),O=G("customEdges",e),B=new Map(we().map(t=>[t.properties.id,t.properties.ru])),s=Object.entries(q).map(([t,d])=>({id:t,label:d.ru||B.get(t)||t,status:d.deleted?"Скрыта":d.coords?"Изменён контур":"Изменена"})),b=Object.entries(w).map(([t,d])=>{let[$,M]=t.split("__"),i=`${(B.get($)||$).replace(/\s*\([^)]*\)\s*/g,"")} — ${(B.get(M)||M).replace(/\s*\([^)]*\)\s*/g,"")}`;return{id:t,label:d.ru||i,status:d.deleted?"Скрыта":d.coords?"Изменена линия":"Изменён стиль"}}),u=ue(e),h=S((t,d,$,M,i=null)=>{let y=U(u[d]),v=i?U(u[i]):null,L=$?ve(u[$],1.2):null,J=Math.round(Number(u[M]??.6)*100);return`
        <div style="display:grid;grid-template-columns:1.45fr auto auto auto;gap:6px;align-items:center;padding:4px 6px;background:rgba(255,255,255,0.035);border-radius:4px">
          <span style="font-size:12px">${a(t)}</span>
          <div style="display:flex;gap:4px;align-items:center">
            <input type="color" data-pal-c="${d}" value="${y}" style="width:28px;height:24px;padding:1px;cursor:pointer" title="Цвет линии">
            <input type="text" data-pal-hex="${d}" value="${y}" maxlength="7" style="width:68px;font-family:monospace;font-size:11px;padding:2px 4px">
            ${i?`<input type="color" data-pal-c="${i}" value="${v}" style="width:24px;height:24px;padding:1px;cursor:pointer" title="Доп. цвет пунктира фронта">`:""}
          </div>
          ${$?`<label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Толщина линии (0.3 – 8.0)">Толщ. <input type="number" data-pal-w="${$}" min="0.3" max="8.0" step="0.05" value="${L}" style="width:54px;padding:2px 4px;text-align:center"></label>`:'<span style="width:86px"></span>'}
          <label style="display:flex;align-items:center;gap:3px;margin:0;font-size:11px;color:var(--vm-dim)" title="Непрозрачность (%)">Прозр. <input type="number" data-pal-op="${M}" min="5" max="100" step="5" value="${J}" style="width:50px;padding:2px 4px;text-align:center">%</label>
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
      ${O.length||f.length?`
        <div class="vm-section">
          <div class="vm-section-title">Пользовательские границы и области (${O.length+f.length})</div>
          <div style="max-height:140px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${O.map(t=>`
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
      ${b.length||s.length?`
        <div class="vm-section">
          <div class="vm-section-title">Изменённые и скрытые канонические рубежи (${b.length+s.length})</div>
          <div style="max-height:150px;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
            ${b.map(t=>`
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
    `;C("Управление границами и регионами",o,(t,d)=>{let $=S(()=>({showKingdomBorders:!!t.querySelector('[name="showKingdomBorders"]')?.checked,showProvinceBorders:!!t.querySelector('[name="showProvinceBorders"]')?.checked,showFrontline:!!t.querySelector('[name="showFrontline"]')?.checked,showRealmFills:!!t.querySelector('[name="showRealmFills"]')?.checked,showRealmLabels:!!t.querySelector('[name="showRealmLabels"]')?.checked,showHeraldry:!!t.querySelector('[name="showHeraldry"]')?.checked,showCustomBorders:!!t.querySelector('[name="showCustomBorders"]')?.checked}),"readToggles");for(let i of t.querySelectorAll("[data-pal-c]")){let y=i.dataset.palC,v=t.querySelector(`[data-pal-hex="${y}"]`);v&&(i.addEventListener("input",()=>{v.value=i.value.toLowerCase()}),v.addEventListener("input",()=>{let L=v.value.trim();/^#[0-9a-fA-F]{6}$/.test(L)&&(i.value=L.toLowerCase())}),v.addEventListener("blur",()=>{let L=U(v.value,i.value);i.value=L,v.value=L}))}let M=S(()=>{let i={};for(let y of t.querySelectorAll("[data-pal-c]")){let v=y.dataset.palC,L=t.querySelector(`[data-pal-hex="${v}"]`);i[v]=U(L?.value||y.value,u[v])}for(let y of t.querySelectorAll("[data-pal-w]")){let v=y.dataset.palW;i[v]=ve(y.value,u[v]??1.2)}for(let y of t.querySelectorAll("[data-pal-op]")){let v=y.dataset.palOp,L=Number(y.value);i[v]=Number.isFinite(L)?Math.max(.05,Math.min(1,L/100)):u[v]??.6}return i},"readPalette");t.querySelector("[data-bm-reset-pal]")?.addEventListener("click",async()=>{await ge(e),A()}),t.querySelector("[data-bm-draw-edge]")?.addEventListener("click",async()=>{E()&&await le(M(),e),await N({...$(),bordersMode:"campaign",showCustomBorders:!0}),d(),p.setMode?.("draw-edge")}),t.querySelector("[data-bm-draw-realm]")?.addEventListener("click",async()=>{E()&&await le(M(),e),await N({...$(),bordersMode:"campaign",showCustomBorders:!0}),d(),p.setMode?.("draw-realm")}),t.querySelector("[data-bm-reset-all]")?.addEventListener("click",async()=>{await $e(e),d(),ui.notifications?.info?.("Все канонические границы, палитра и провинции возвращены к канону 1272 года.")});for(let i of t.querySelectorAll("[data-bm-open-ce]"))i.onclick=()=>{let y=oe(i.dataset.bmOpenCe,"campaign",e);d(),y&&R(y)};for(let i of t.querySelectorAll("[data-bm-del-ce]"))i.onclick=async()=>{await me(i.dataset.bmDelCe,e),A()};for(let i of t.querySelectorAll("[data-bm-open-cr]"))i.onclick=()=>{let y=ie(i.dataset.bmOpenCr,"campaign",e);d(),y&&x(y)};for(let i of t.querySelectorAll("[data-bm-del-cr]"))i.onclick=async()=>{await fe(i.dataset.bmDelCr,e),A()};for(let i of t.querySelectorAll("[data-bm-rst-edge]"))i.onclick=async()=>{await re(i.dataset.bmRstEdge,e),A()};for(let i of t.querySelectorAll("[data-bm-rst-rlm]"))i.onclick=async()=>{await de(i.dataset.bmRstRlm,e),A()};t.querySelector("[data-m-save]").onclick=async()=>{E()&&await le(M(),e);let i=$();c.bordersMode==="off"&&(i.showKingdomBorders||i.showProvinceBorders||i.showFrontline)&&(i.bordersMode="1272"),await N(i),d()}})}S(A,"openBordersManagerModal"),Object.assign(P,{showRealm:x,showBorderEdge:R,openCustomRealmModal:be,openCustomEdgeModal:W,openBordersManagerModal:A})}S(Ne,"installBorders");export{Ne as installBorders};
