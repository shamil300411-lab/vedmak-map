/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{b as V,c as et,d as at,e as st,f as nt,g as lt,h as it,i as j}from"./chunk-JS6RA7BC.mjs";import{c as B,e as ot,g as x,m as K,r as C,w as ct}from"./chunk-LLJFYVQB.mjs";import{k as z}from"./chunk-BLFA4FWG.mjs";import"./chunk-NFQTYX74.mjs";import"./chunk-YRI5PXS6.mjs";import"./chunk-LDFGNXCV.mjs";import"./chunk-HPCYXNY4.mjs";import{E as R,F as Y,G as M,H as tt,u as T,v as Q,w as G,x as U,y as X}from"./chunk-UP2XHQER.mjs";import"./chunk-LP46HZ6R.mjs";import"./chunk-43KXJVVN.mjs";import{l as k,p as E,q as J,r as i}from"./chunk-7YKKMSQA.mjs";import{a as w}from"./chunk-PJL4UZ3E.mjs";function ft(I){let{inspectorEl:u,ctx:v,closeInspector:h,openModal:N}=I;function O(a,b=null){if(!a)return h();let l=v.mapId(),t=a.baseId||a.id,e=C(t,l)||a;I.current={type:"road",id:t};let n=e.lengthKm||Math.round(J(e.coords||[])),g=K[e.kind]??K.road,c=e.kind==="sea",y=c?"морской путь":"тракт",o=!c&&a.terrain==="mountain"?"Горный перевал / каменная тропа":!c&&a.terrain==="foothill"?"Предгорный подъём":"",s=e.coords||[],r=z(b,s),d=b&&s.length>=2?E(b,s[0])<E(b,s[s.length-1]):!1;u.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb"><i class="fa-solid ${c?"fa-anchor":a.terrain==="mountain"?"fa-mountain":"fa-road"}" style="font-size:22px;color:var(--vm-gold)"></i></div>
        <div class="vm-ins-title">
          <h3>${i(e.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${i(g.label)}</span>
            ${o?`<span class="vm-badge">${i(o)}</span>`:""}
            <span class="vm-badge">${n} км</span>
            ${e.custom?'<span class="vm-badge">Свой</span>':e.overridden?'<span class="vm-badge">Изменён</span>':'<span class="vm-badge">Канон</span>'}
            ${e.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        <div class="vm-section">
          <div class="vm-section-title">${c?"Морской маршрут":"Дорога и перевалы"}</div>
          <p class="vm-desc">${c?"Морской маршрут можно редактировать по узлам, продлевать, разветвлять в новые порты и скрывать.":"Путь автоматически переходит в горный перевал в горах, прорубает просеки в лесу и ставит мосты на реках."}</p>
          ${k()?`
            <div class="vm-link-row">
              <button type="button" class="vm-btn gold" data-rd-geom><i class="fa-solid fa-bezier-curve"></i> Править путь (узлы)</button>
              <button type="button" class="vm-btn gold" data-rd-branch><i class="fa-solid fa-code-branch"></i> Сделать ответвление</button>
              <button type="button" class="vm-btn" data-rd-extend><i class="fa-solid fa-arrow-right-long"></i> Продлить путь</button>
              <button type="button" class="vm-btn" data-rd-edit><i class="fa-solid fa-pen"></i> Название и тип</button>
              ${!e.custom&&e.overridden?'<button type="button" class="vm-btn" data-rd-reset><i class="fa-solid fa-rotate-left"></i> К канону</button>':""}
              <button type="button" class="vm-btn danger" data-rd-del><i class="fa-solid fa-trash"></i> ${e.custom?`Удалить ${y}`:"Удалить / скрыть"}</button>
            </div>
          `:`<p class="vm-desc">Протяжённость пути: ${n} км.</p>`}
        </div>
      </div>
    `,u.classList.add("show"),u.querySelector("[data-ins-close]").onclick=h,u.querySelector("[data-rd-geom]")?.addEventListener("click",()=>{let m=e.rawCoords||e.coords;v.editGeometry?.({label:e.ru,type:"LineString",coords:m,smooth:!0,onSave:w(async p=>{let f=Array.isArray(p)?p:p?.coords||p?.rawCoords||[];if(f.length<2)return;e.custom?await G({...e,id:t,coords:f},l):await T(t,{coords:f},l);let $=C(t,l);$&&O($),ui.notifications?.info?.(`Маршрут «${e.ru}» обновлён.`)},"onSave")})}),u.querySelector("[data-rd-branch]")?.addEventListener("click",()=>{h(),v.branchRoad?.(r,e)}),u.querySelector("[data-rd-extend]")?.addEventListener("click",()=>{h(),v.extendRoad?.(e,d)}),u.querySelector("[data-rd-edit]")?.addEventListener("click",()=>{D({road:e,coords:e.rawCoords||e.coords})}),u.querySelector("[data-rd-reset]")?.addEventListener("click",async()=>{await Q(t,l);let m=C(t,l);m?O(m):h(),ui.notifications?.info?.(`Маршрут «${e.ru}» возвращён к канону.`)}),u.querySelector("[data-rd-del]")?.addEventListener("click",async()=>{e.custom?await U(t,l):await T(t,{deleted:!0},l),h(),ui.notifications?.info?.(`${c?"Морской путь":"Тракт"} «${e.ru}» удалён с карты (Ctrl+Z — вернуть).`)})}w(O,"showRoad");function L(a,b=null){if(!a)return h();let l=v.mapId(),t=x(l).find(o=>o.id===a.id)||a;I.current={type:"river",id:t.id};let e=B[t.kind]??B.river,n=t.coords||[],g=z(b,n),c=b&&n.length>=2?E(b,n[0])<E(b,n[n.length-1]):!1,y=(()=>{if(n.length<2)return"";let o=n[0],s=n[n.length-1],r=s[0]-o[0],d=s[1]-o[1];if(Math.hypot(r,d)<1e-4)return"";let m=Math.atan2(d,r)*180/Math.PI,p=[{a:0,lbl:"на восток →"},{a:45,lbl:"на северо-восток ↗"},{a:90,lbl:"на север ↑"},{a:135,lbl:"на северо-запад ↖"},{a:180,lbl:"на запад ←"},{a:-180,lbl:"на запад ←"},{a:-135,lbl:"на юго-запад ↙"},{a:-90,lbl:"на юг ↓"},{a:-45,lbl:"на юго-восток ↘"}],f=p[0],$=999;for(let S of p){let q=Math.abs(m-S.a);q<$&&($=q,f=S)}return`Течение ${f.lbl}`})();u.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb" style="border-color:${i(t.color||"#183649")};background:radial-gradient(circle at 35% 30%, ${i(t.sheenColor||"#4f8fb3")}, ${i(t.color||"#183649")} 70%)">
          <i class="fa-solid fa-water" style="font-size:22px;color:#dff3ff;text-shadow:0 2px 6px rgba(0,0,0,0.8)"></i>
        </div>
        <div class="vm-ins-title">
          <h3>${i(t.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${i(e.label)}</span>
            <span class="vm-badge">${t.lengthKm} км</span>
            ${y?`<span class="vm-badge">${i(y)}</span>`:""}
            <span class="vm-badge">Ширина ×${Number(t.width||1).toFixed(1)}</span>
            ${t.custom?'<span class="vm-badge">Своя</span>':t.overridden?'<span class="vm-badge">Изменена</span>':'<span class="vm-badge">Канон</span>'}
            ${t.gmOnly?'<span class="vm-badge gm">Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        <div class="vm-section">
          <div class="vm-section-title">${t.custom?"Река кампании":"Река Континента"}</div>
          <p class="vm-desc">Живая бегущая рябь и естественное расширение русла показывают направление течения от истока к устью. Русло автоматически прокладывает просеки и ставит мосты на переправах.</p>
          ${k()?`
            <div class="vm-link-row">
              <button type="button" class="vm-btn gold" data-rv-geom><i class="fa-solid fa-bezier-curve"></i> Править русло (узлы)</button>
              <button type="button" class="vm-btn gold" data-rv-branch><i class="fa-solid fa-code-branch"></i> Сделать приток</button>
              <button type="button" class="vm-btn" data-rv-extend><i class="fa-solid fa-arrow-right-long"></i> Продлить русло</button>
              <button type="button" class="vm-btn" data-rv-reverse><i class="fa-solid fa-arrows-left-right"></i> Развернуть течение</button>
              <button type="button" class="vm-btn" data-rv-edit><i class="fa-solid fa-palette"></i> Название и стиль</button>
              ${!t.custom&&t.overridden?'<button type="button" class="vm-btn" data-rv-reset><i class="fa-solid fa-rotate-left"></i> К канону</button>':""}
              <button type="button" class="vm-btn danger" data-rv-del><i class="fa-solid fa-trash"></i> ${t.custom?"Удалить реку":"Удалить / скрыть"}</button>
            </div>
          `:""}
        </div>
      </div>
    `,u.classList.add("show"),u.querySelector("[data-ins-close]").onclick=h,u.querySelector("[data-rv-reverse]")?.addEventListener("click",async()=>{let o=[...t.rawCoords||t.coords].reverse();t.custom?await M({...t,coords:o},l):await R(t.id,{coords:o},l),await v.refreshAll?.();let s=x(l).find(r=>r.id===t.id);s&&L(s),v.showToast?.(`Течение реки «${t.ru}» развёрнуто`,"fa-water")}),u.querySelector("[data-rv-edit]")?.addEventListener("click",()=>{H({river:t,coords:t.rawCoords||t.coords})}),u.querySelector("[data-rv-geom]")?.addEventListener("click",()=>{let o=t.rawCoords||t.coords;v.editGeometry?.({label:t.ru,type:"LineString",coords:o,smooth:t.kind!=="canal",onSave:w(async s=>{let r=Array.isArray(s)?s:s?.coords||s?.rawCoords||[];if(r.length<2)return;t.custom?await M({...t,coords:r},l):await R(t.id,{coords:r},l);let d=x(l).find(m=>m.id===t.id);d&&L(d),ui.notifications?.info?.(`Русло реки «${t.ru}» обновлено.`)},"onSave")})}),u.querySelector("[data-rv-branch]")?.addEventListener("click",()=>{h(),v.branchRiver?.(g,t)}),u.querySelector("[data-rv-extend]")?.addEventListener("click",()=>{h(),v.extendRiver?.(t,c)}),u.querySelector("[data-rv-reset]")?.addEventListener("click",async()=>{await Y(t.id,l);let o=x(l).find(s=>s.id===t.id);o?L(o):h(),ui.notifications?.info?.(`Река «${t.ru}» возвращена к канону.`)}),u.querySelector("[data-rv-del]")?.addEventListener("click",async()=>{t.custom?await tt(t.id,l):await R(t.id,{deleted:!0},l),h(),ui.notifications?.info?.(`Река «${t.ru}» удалена с карты (Ctrl+Z — вернуть).`)})}w(L,"showRiver");function H({river:a=null,coords:b=[],presetKind:l=null,presetColor:t=null,suggestedName:e=""}={}){let n=a?.color||t||"#183649",g=Number(a?.width||1),c=a?.kind||l||"river",y=a?.ru||e||"",o=`
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название реки</label>
          <input type="text" name="ru" value="${i(y)}" placeholder="Например: Река Ина или Белый ручей">
        </div>
        <div class="vm-field">
          <label>Тип водотока</label>
          <select name="kind">
            ${Object.entries(B).map(([s,r])=>`<option value="${s}" ${c===s?"selected":""}>${i(r.label)}</option>`).join("")}
          </select>
        </div>
      </div>
      <div class="vm-row2">
        <div class="vm-field">
          <label>Ширина русла: <b data-rv-w-lbl>×${g.toFixed(1)}</b></label>
          <input type="range" name="width" min="0.4" max="3.0" step="0.1" value="${g}">
        </div>
        <div class="vm-field">
          <label>Цвет воды</label>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <input type="color" name="color" value="${i(n)}" style="width:42px;height:30px;padding:1px">
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              ${ot.map(s=>`<button type="button" class="vm-swatch" data-rv-swatch="${s.hex}" title="${i(s.name)}" style="background:${s.hex}"></button>`).join("")}
            </div>
          </div>
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="showLabel" ${a?.showLabel!==!1?"checked":""}> Показывать курсивное название вдоль русла</label>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${a?.gmOnly?"checked":""}> Скрыть реку от игроков (только ведущему)</label>
    `;N(a?`Река: ${a.ru}`:"Новая река на карте",o,(s,r)=>{let d=s.querySelector('[name="width"]'),m=s.querySelector("[data-rv-w-lbl]"),p=s.querySelector('[name="color"]');d.oninput=()=>{m.textContent=`×${Number(d.value).toFixed(1)}`};for(let f of s.querySelectorAll("[data-rv-swatch]"))f.onclick=()=>{p.value=f.dataset.rvSwatch};s.querySelector("[data-m-save]").onclick=async()=>{let f=s.querySelector('[name="ru"]').value.trim()||"Новая река",$=s.querySelector('[name="kind"]').value,S=Number(d.value)||1,q=p.value||"#183649",F=!!s.querySelector('[name="showLabel"]').checked,P=!!s.querySelector('[name="gmOnly"]').checked,A=v.mapId(),_=a?.id;a&&!a.custom?await R(a.id,{ru:f,kind:$,width:S,color:q,showLabel:F,gmOnly:P},A):_=(await M({...a||{},ru:f,kind:$,width:S,color:q,showLabel:F,gmOnly:P,coords:b.length>=2?b:a?.rawCoords||a?.coords||[]},A)).id,r();let Z=x(A).find(W=>W.id===_);Z&&L(Z),ui.notifications?.info?.(`Река «${f}» сохранена на карте.`)}})}w(H,"openCustomRiverModal");function D({road:a=null,coords:b=[],presetKind:l=null,suggestedName:t=""}={}){let e=a?.kind||l||"road",n=a?.ru||t||"",g=`
      <div class="vm-row2">
        <div class="vm-field"><label>Название тракта / маршрута</label><input type="text" name="ru" value="${i(n)}" placeholder="Тайная тропа контрабандистов"></div>
        <div class="vm-field">
          <label>Тип пути</label>
          <select name="kind">${Object.entries(K).map(([c,y])=>`<option value="${c}" ${e===c?"selected":""}>${i(y.label)}</option>`).join("")}</select>
        </div>
      </div>
      <label class="vm-check"><input type="checkbox" name="gmOnly" ${a?.gmOnly?"checked":""}> Скрыть путь от игроков (только ведущему)</label>
    `;N(a?`Маршрут: ${a.ru}`:"Новый тракт или морской путь",g,(c,y)=>{c.querySelector("[data-m-save]").onclick=async()=>{let o=c.querySelector('[name="ru"]').value.trim()||(c.querySelector('[name="kind"]').value==="sea"?"Новый морской путь":"Новый тракт"),s=c.querySelector('[name="kind"]').value,r=!!c.querySelector('[name="gmOnly"]').checked,d=v.mapId(),m=a?.baseId||a?.id;if(a&&!a.custom)await T(m,{ru:o,kind:s,gmOnly:r},d);else{let f=b.length>=2?b:a?.rawCoords||a?.coords||[],$=a||s==="sea"?f:ct(f,d,28);m=(await G({...a||{},ru:o,kind:s,gmOnly:r,coords:$},d)).id}y();let p=C(m,d);p&&O(p),ui.notifications?.info?.(`Маршрут «${o}» сохранён на карте.`)}})}w(D,"openCustomRoadModal");function dt(a,b={}){if(!a)return;let l=v.mapId(),t=w(n=>`
      <div class="vm-ins-kv cols-2">
        <div class="vm-ins-kv-cell"><small>Регион / Биом</small><b>${i(n.regionLabel)}</b></div>
        <div class="vm-ins-kv-cell"><small>Тип и опасность</small><b class="t-gold">${i(n.kind)} · ${i(n.threat)}</b></div>
      </div>
      <div class="vm-ins-parch">
        <div class="vm-ins-parch-cap">${i(n.title)} · ${i(n.dateLabel)} (${i(n.weatherLabel)})</div>
        <p class="vm-ins-parch-txt">${i(n.desc)}</p>
        ${n.twist?`<p class="vm-ins-parch-txt" style="margin-top:7px;padding-top:6px;border-top:1px dashed rgba(90,62,32,.35);font-style:italic;color:#4a2b1c">${i(n.twist)}</p>`:""}
      </div>
      <div class="vm-link-row" style="justify-content:flex-start">
        <button type="button" class="vm-btn" data-enc-reroll><i class="fa-solid fa-dice"></i> Перебросить</button>
        ${k()&&game.vedmak?.continent?.openBiomeAmbushScene?'<button type="button" class="vm-btn danger" data-enc-ambush title="Открыть боевую сцену этого биома с текущей погодой/временем и перенести отряд"><i class="fa-solid fa-khanda"></i> Сцена засады</button>':""}
        ${k()&&et()?'<button type="button" class="vm-btn gold" data-enc-builder title="Открыть Конструктор столкновений системы «Ведьмак» для этого биома"><i class="fa-solid fa-skull-crossbones"></i> Собрать столкновение</button>':""}
        ${k()&&st()?'<button type="button" class="vm-btn" data-enc-generator title="Подобрать и бросить таблицу событий/находок из компендиума «Генераторы» (vedmak.generators) по биому"><i class="fa-solid fa-table-list"></i> Таблица генератора</button>':""}
        ${k()?'<button type="button" class="vm-btn gold" data-enc-hazard><i class="fa-solid fa-radiation"></i> Поставить угрозой</button>':""}
        ${k()?'<button type="button" class="vm-btn" data-enc-whisper><i class="fa-solid fa-user-secret"></i> Шёпотом ведущему</button>':""}
        <button type="button" class="vm-btn gold" data-enc-chat><i class="fa-solid fa-comments"></i> В общий чат</button>
      </div>
      <div class="vm-enc-gen-out" data-enc-gen-out style="display:none"></div>
    `,"renderBody"),e=a;N(`Дорожная встреча: ${a.title}`,t(e),(n,g)=>{let c=n.querySelector("[data-m-save]");c&&(c.style.display="none");let y=n.querySelector("[data-m-cancel]");y&&(y.textContent="Закрыть");let o=w(()=>{n.querySelector("[data-enc-reroll]")?.addEventListener("click",()=>{e=it(e.lng,e.lat,b),n.querySelector(".vm-modal-head h3").textContent=`Дорожная встреча: ${e.title}`,n.querySelector(".vm-modal-body").innerHTML=t(e),o()}),n.querySelector("[data-enc-ambush]")?.addEventListener("click",async()=>{let s=V(e);g(),await game.vedmak?.continent?.openBiomeAmbushScene?.({biomeKey:s,realmName:e.regionLabel||"",encounter:e,pullParty:!0,openBuilder:!0})&&v.closeCurtain?.()}),n.querySelector("[data-enc-builder]")?.addEventListener("click",()=>{let s=V(e);at(s,e)}),n.querySelector("[data-enc-generator]")?.addEventListener("click",async s=>{let r=s.currentTarget;if(!r.disabled){r.disabled=!0;try{let d=await lt(e);if(!d){ui.notifications?.warn?.("Компендиум таблиц «Генераторы» (vedmak.generators) недоступен.");return}let m=n.querySelector("[data-enc-gen-out]");if(m){let p=await nt(d.text||"");m.style.display="",m.innerHTML=`<b><i class="fa-solid fa-table-list"></i> ${i(d.table.name)}:</b> <span>${i(p||"Результат отправлен в чат")}</span>`}v.showToast?.(`Таблица «${d.table.name}» брошена в чат`,"fa-table-list")}catch(d){console.warn("vedmak-map | rollVedmakGeneratorForEncounter:",d)}finally{r.disabled=!1}}}),n.querySelector("[data-enc-hazard]")?.addEventListener("click",async()=>{await X({name:e.title,category:e.kind==="Чудовища"?"monster":e.kind==="Война"?"war":e.kind==="Патруль"?"garrison":"bandits",threat:e.threat,skulls:e.threat==="Опасная"?4:e.threat==="Высокая"?3:2,radiusKm:75,lng:e.lng,lat:e.lat,desc:e.desc,gmNotes:e.twist||"",gmOnly:!1},l),g(),v.showToast?.(`Очаг угрозы «${e.title}» добавлен на карту`,"fa-radiation")}),n.querySelector("[data-enc-whisper]")?.addEventListener("click",async()=>{await j(e,!0),v.showToast?.("Дорожная встреча отправлена шёпотом ведущему","fa-user-secret")}),n.querySelector("[data-enc-chat]")?.addEventListener("click",async()=>{await j(e,!1),v.showToast?.("Дорожная встреча отправлена в чат","fa-comments")})},"bindBtns");o()})}w(dt,"openEncounterModal"),Object.assign(I,{showRoad:O,showRiver:L,openCustomRiverModal:H,openCustomRoadModal:D,openEncounterModal:dt})}w(ft,"installRoutes");export{ft as installRoutes};
