/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{y as Nt}from"./chunk-Q3CL42FG.mjs";import{i as Lt}from"./chunk-7MA5NAKX.mjs";import{i as dt,o as ct}from"./chunk-JYUNUQQC.mjs";import{F as rt,G as kt,d as it,e as Y,m as ot,n as lt,o as gt,p as ht,r as $t,s as st,x as G}from"./chunk-3MYWI6L5.mjs";import"./chunk-ONZA3EIO.mjs";import{a as nt,c as bt,e as pt,h as yt}from"./chunk-YQTYWJQ6.mjs";import{M as St,aa as wt}from"./chunk-TDE4ZZEA.mjs";import"./chunk-43KXJVVN.mjs";import{l as k,p as ut,r as n,s as vt,t as ft}from"./chunk-7YKKMSQA.mjs";import{a as g}from"./chunk-PJL4UZ3E.mjs";var Ut=/новиград|вызим|оксенфурт|третогор|боклер|махакам|цинтр|лан\s+эксетер|понт?\s+ванис|город\s+золотых\s+башен|горс\s+велен|нильфгаард/i,Pt=[31,28,31,30,31,30,31,31,30,31,30,31],qt=["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"],xt=[{id:"imbaelk",name:"Имбаэлк",month:2,day:1,glyph:"fa-solid fa-seedling",text:"Праздник пробуждения: зима отступает, у очагов зажигают свечи."},{id:"birke",name:"Бирке",month:3,day:21,glyph:"fa-solid fa-scale-balanced",text:"Весеннее равноденствие: в деревнях украшают берёзы."},{id:"belleteyn",name:"Беллетейн",month:5,day:1,glyph:"fa-solid fa-fire",text:"Майская ночь костров, весенние ярмарки и гулянья до рассвета."},{id:"midaete",name:"Мидаэте",month:6,day:21,glyph:"fa-solid fa-sun",text:"Летнее солнцестояние: собирают травы — их сила сегодня в зените."},{id:"lammas",name:"Ламмас",month:8,day:1,glyph:"fa-solid fa-wheat-awn",text:"Праздник первого хлеба: на ярмарках — торг, свежее зерно и песни."},{id:"velen",name:"Велен",month:9,day:21,glyph:"fa-solid fa-scale-balanced",text:"Осеннее равноденствие: дожинки, ярмарки и расчёты по долгам до зимы."},{id:"saovine",name:"Саовине",month:10,day:31,glyph:"fa-solid fa-ghost",text:"Ночь, когда граница миров истончается: спрос на обереги и зелья."},{id:"midinvaerne",name:"Мидинваэрне",month:12,day:21,glyph:"fa-solid fa-snowflake",text:"Зимнее солнцестояние — Йуле: жгут полено и пируют до рассвета."}],It=[{key:"merchant",label:"Купец",icon:"fa-scale-balanced"},{key:"blacksmith",label:"Кузнец",icon:"fa-hammer"},{key:"armorer",label:"Бронник",icon:"fa-shield-halved"},{key:"alchemist",label:"Алхимик",icon:"fa-flask"},{key:"innkeeper",label:"Корчмарь",icon:"fa-beer-mug-empty"}],Ot={tome:{icon:"fa-book-open",label:"Фолиант"},scroll:{icon:"fa-scroll",label:"Свиток"},tablet:{icon:"fa-monument",label:"Табличка"},diary:{icon:"fa-book-journal-whills",label:"Дневник"}};function Ct(l,i){let r=0,y=Math.max(1,Math.min(12,Number(l)||1));for(let h=0;h<y-1;h++)r+=Pt[h];return r+Math.max(1,Math.min(Pt[y-1],Number(i)||1))-1}g(Ct,"doyFromMonthDay");function At(){let l=game.vedmak?.calendar,i=null;try{i=l?.dateOf?.()}catch{}if(!i||!Number.isFinite(Number(i.month))||!Number.isFinite(Number(i.day))){let o=ft();i={year:o.year||1272,month:o.month||5,day:o.day||1,dateLabel:o.dateLabel||""}}let r=Number.isFinite(Number(i.doy))?Number(i.doy):Ct(i.month,i.day),y=[];try{typeof l?.holidaysOn=="function"&&(y=l.holidaysOn(i.year,i.month,i.day)||[])}catch{}let h=[];try{if(typeof l?.holidaysOfYear=="function")h=(l.holidaysOfYear(i.year)||[]).filter(o=>!o.hidden);else if(Array.isArray(l?.FESTIVALS)){let o=typeof l?.customHolidays=="function"?l.customHolidays()||[]:[];h=[...l.FESTIVALS,...o.filter(b=>!b.year||b.year===i.year)]}}catch{}h.length||(h=xt.slice()),y.length||(y=h.filter(o=>Number(o.month)===Number(i.month)&&Number(o.day)===Number(i.day)));let f=null;if(!y.length){let o=999;for(let b of h){if(b.hidden)continue;let t=Ct(b.month,b.day)-r;if(t<=0&&(t+=365),t<=35&&t<o){o=t;let c=Math.max(0,Math.min(11,(Number(b.month)||1)-1));f={holiday:b,daysUntil:t,dateStr:`${Number(b.day)||1} ${qt[c]}`}}}}return{now:i,today:y,upcoming:f,canOpenCalendar:typeof l?.open=="function"}}g(At,"resolveCalendarFestivalInfo");function Ft({place:l,realmId:i,settlementActor:r,festivalInfo:y,mapId:h}){let f=[],o=0,b=0;if(r?.type==="settlement"){let u=r.system??{},L=u.summary??{},C=u.forecast?.shortages??[],N=(u.siege?.units?.length??0)>0,E=C.some(w=>/еда|food|провиз|зерн/i.test(String(w.resource??""))),d=(Number(L.revolt)||0)>=20;N?(o+=25,b+=10,f.push({label:`Осада (${r.name})`,pct:25,tone:"danger"})):E?(o+=30,f.push({label:"Дефицит провианта",pct:30,tone:"warn"})):d?(o+=15,f.push({label:"Нестабильность",pct:15,tone:"warn"})):((Number(u.approval)||0)>=7||(Number(L.trade)||0)>=5)&&(o-=10,b+=5,f.push({label:"Процветание",pct:-10,tone:"ok"}))}let S=Lt({lng:Number(l.lng),lat:Number(l.lat),realmId:i||"",placeName:l.ru||"",mapId:h});if(S?.active&&S.priceDeltaPct)o+=S.priceDeltaPct,b+=S.buybackDeltaPct||0,f.push({label:S.label||"Зона боевых действий",pct:S.priceDeltaPct,tone:S.priceDeltaPct>=20?"danger":"warn"});else{let u=String(i||"").toLowerCase();u==="mahakam"?(o-=10,f.push({label:"Махакам (сталь и латы)",pct:-10,tone:"ok"})):u==="toussaint"?(o-=10,f.push({label:"Туссент (вина и алхимия)",pct:-10,tone:"ok"})):u==="skellige"?(o+=10,f.push({label:"Скеллиге (морской ввоз)",pct:10,tone:"warn"})):u==="dol_blathanna"||u==="dolblathanna"?(o-=10,f.push({label:"Дол Блатанна (травы)",pct:-10,tone:"ok"})):u==="nilfgaard"&&(o-=5,f.push({label:"Имперские тракты",pct:-5,tone:"ok"}))}let t=y?.today?.[0]??null;if(t){let u=String(t.id||"").toLowerCase();u==="saovine"?(o+=10,f.push({label:"Саовине (спрос на алхимию)",pct:10,tone:"warn"})):(["lammas","belleteyn","velen","midinvaerne","midaete"].includes(u)||t.custom)&&(o-=5,f.push({label:`Ярмарка: ${t.name}`,pct:-5,tone:"ok"}))}f.length||f.push({label:"Рынок спокоен",pct:0,tone:"muted"});let c=Math.max(50,Math.min(250,100+o)),$=Math.max(20,Math.min(90,50+b));return{chips:f,markupDelta:o,buybackDelta:b,buyMult:Number((c/100).toFixed(2)),sellMult:Number(($/100).toFixed(2)),buyPct:c,sellPct:$,warState:S,festival:t}}g(Ft,"buildFallbackMarketPreview");function Et(l){return(l||[]).map(i=>{let r=["danger","warn","ok","muted"].includes(i.tone)?i.tone:"muted",y=Number(i.pct)||0,h=y!==0?` <b>${y>0?`+${y}%`:`${y}%`}</b>`:"";return`<span class="vm-mkt-chip t-${r}">${n(i.label)}${h}</span>`}).join("")}g(Et,"renderMarketChipsHtml");function mt(l){return!l||l.documentName!=="JournalEntry"?!1:!!(l.flags?.vedmak?.tome||l.flags?.core?.sheetClass==="vedmak.TomeJournalSheet")}g(mt,"isTomeDoc");function Mt(l){let i=l?.flags?.vedmak?.tome?.format||"";return Ot[i]??{icon:"fa-book",label:"Журнал"}}g(Mt,"tomeFormatMeta");function Tt(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}g(Tt,"canOpenMapHunt");function jt(l){if(!l)return"";let i=!1;try{i=!!game.settings?.get?.("vedmak","wantedHeat")}catch{return""}if(!i)return"";let r=game.vedmak?.continent?.wantedRegionForRealm?.(l)??"";if(!r)return"";let y=game.vedmak?.continent?.wantedRegionLabel?.(r)||r,h=k(),f=[];for(let o of game.actors??[]){if(o.type!=="character"||!o.hasPlayerOwner||!h&&!o.isOwner)continue;let b=Number(o.system?.wanted?.[r]?.heat??0),S=Math.max(0,Math.min(5,Math.round(b*2)/2));S>=.5&&f.push({id:o.id,name:o.name,heat:S,level:Math.floor(S)})}return f.length?(f.sort((o,b)=>b.heat-o.heat||o.name.localeCompare(b.name,"ru")),`
    <div class="vm-section">
      <div class="vm-section-title">
        <span>Розыск в юрисдикции (${n(y)})</span>
        <button type="button" class="vm-btn vm-btn-xs gold" data-act-wanted-region="${n(r)}" title="Открыть окно «Розыск» по этому региону"><i class="fa-solid fa-fire"></i> Розыск</button>
      </div>
      <div class="vm-rep-pills">
        ${f.map(o=>`<span class="vm-rep-pill ${o.level>=3?"t-bad":o.level>=1?"t-warn":"t-neu"}">${n(o.name)}: <b>Ур. ${o.level} (${o.heat})</b></span>`).join("")}
      </div>
    </div>
  `):""}g(jt,"collectRegionalWantedHtml");function Rt(l){if(!l||l.personal||l.partyPin||l.naval||Y.has(l.stamp)||typeof game.vedmak?.bank?.open!="function")return!1;let i=!1;try{i=!!game.settings?.get?.("vedmak","continentalBank")}catch{i=!1}if(!i)return!1;let r=Number(l.tier);return Number.isFinite(r)&&r>0&&r<=2?!0:Ut.test(String(l.ru||""))}g(Rt,"canOpenBankForPlace");function Kt(l){let{inspectorEl:i,ctx:r,closeInspector:y,openModal:h}=l;function f(t,c="",{deferPending:$=!1}={}){let u=ot(t,c);return u?`<span class="vm-stamp-sprite" style="${lt(u)}" aria-hidden="true"></span>`:$&&!c&&gt()?`<span class="vm-stamp-sprite is-pending" data-pending-stamp="${n(t)}" aria-hidden="true"></span>`:`<img src="${n(st(t,c))}" loading="lazy" decoding="async" alt="">`}g(f,"renderStampVisual");function o(t){let c=[...t.querySelectorAll("[data-pending-stamp]")];c.length&&ht({needHd:!0}).then(()=>{if(t.isConnected)for(let $ of c){let u=$.dataset.pendingStamp,L=ot(u);if(L)$.removeAttribute("data-pending-stamp"),$.classList.remove("is-pending"),$.setAttribute("style",lt(L));else{let C=document.createElement("img");C.src=st(u),C.loading="lazy",C.decoding="async",C.alt="",$.replaceWith(C)}}}).catch(()=>{if(t.isConnected)for(let $ of c){let u=$.dataset.pendingStamp,L=document.createElement("img");L.src=st(u),L.loading="lazy",L.decoding="async",L.alt="",$.replaceWith(L)}})}g(o,"hydratePendingStampSprites");function b(t){if(!t)return y();l.current={type:"place",id:t.id};let c=r.mapId(),u=dt().find(e=>e.properties.id===t.realm)?.properties?.ru||t.realm||(t.partyPin?`Общая метка партии${t.authorName?` · ${t.authorName}`:""}`:t.personal?t.foreignPersonal&&t.ownerName?`Личная метка · ${t.ownerName}`:"Личная метка игрока":"Дикие земли"),L=t.partyPin?"Метка партии":t.personal?t.foreignPersonal&&t.ownerName?`Личная метка (${t.ownerName})`:"Личная метка":it[t.tier]||"Поселение",C=G(c).filter(e=>e.id!==t.id&&!e.personal).map(e=>({p:e,km:Math.round(ut([t.lng,t.lat],[e.lng,e.lat]))})).sort((e,a)=>e.km-a.km).slice(0,4),N=String(t.ru??"").replace(/\s*\([^)]*\)\s*/g,"").trim().toLowerCase(),E=g(e=>e&&(k()||e.testUserPermission?.(game.user,"OBSERVER")!==!1)?e:null,"seen"),d=E(t.actorUuid?fromUuidSync(t.actorUuid):null)??(t.personal?null:game.actors?.find?.(e=>e.type==="settlement"&&e.name.trim().toLowerCase()===N&&(k()||e.testUserPermission?.(game.user,"OBSERVER")))),w=E(t.sceneUuid?fromUuidSync(t.sceneUuid):null),U=w&&t.sceneLevelId?w.levels?.get?.(t.sceneLevelId)??null:null,O=E(t.journalUuid?fromUuidSync(t.journalUuid):null),V=String(t.ru??"").trim().toLowerCase(),P=g(e=>V.length>=3&&String(e??"").toLowerCase().includes(V),"matchPlaceText"),A=k(),R=!t.personal&&!t.partyPin&&!t.naval&&!Y.has(t.stamp),K=[],F=[],Q=new Set;if(V.length>=2)for(let e of game.actors??[]){if(!A&&e.testUserPermission?.(game.user,"OBSERVER")===!1)continue;let a=e.flags?.vedmak?.npcMeta;if(a&&P(a.location))K.push({uuid:e.uuid,name:e.name,role:a.role||"",status:a.status||"alive"});else if(e.type==="loot"){let m=String(e.flags?.vedmak?.mapPlace??"").trim().toLowerCase(),v=String(e.flags?.vedmak?.mapPlaceName??"");(N&&m===N||P(v)||P(e.name))&&!Q.has(e.uuid)&&(Q.add(e.uuid),F.push({uuid:e.uuid,name:e.name,profile:String(e.system?.shopProfile??""),kind:String(e.system?.kind??"loot")}))}}let T=[];try{let e=game.settings.get("vedmak","contracts")?.list??[];for(let a of e)a.status==="done"||a.status==="failed"||!A&&a.visible===!1||(P(a.location)||P(a.title)||P(a.summary))&&T.push({id:a.id,title:a.title||"Заказ",reward:a.reward||""})}catch{}let H=[];try{let e=game.settings.get("vedmak","mysteries")?.list??[];for(let a of e)a.solved||!A&&!a.visible||(P(a.goal)||A&&P(a.notes))&&H.push({id:a.id,goal:a.goal||"Тайна"})}catch{}let q=R?At():null,x=(()=>{if(!R||!q)return"";let e=q.today||[],a=q.upcoming;if(!e.length&&!a&&!q.canOpenCalendar)return"";let m=e.length?e.map(v=>`
            <div class="vm-fest-row is-today">
              <div class="vm-fest-ico"><i class="${n(v.glyph||"fa-solid fa-star")}"></i></div>
              <div class="vm-fest-meta">
                <div class="vm-fest-head"><b>${n(v.name)}</b><span class="vm-fest-tag">Сегодня</span></div>
                ${v.text?`<p>${n(v.text)}</p>`:""}
              </div>
            </div>
          `).join(""):a?`
            <div class="vm-fest-row">
              <div class="vm-fest-ico"><i class="${n(a.holiday.glyph||"fa-solid fa-star")}"></i></div>
              <div class="vm-fest-meta">
                <div class="vm-fest-head"><b>${n(a.holiday.name)}</b><span class="vm-fest-tag is-soon">Через ${a.daysUntil} дн. · ${n(a.dateStr)}</span></div>
                ${a.holiday.text?`<p>${n(a.holiday.text)}</p>`:""}
              </div>
            </div>
          `:`<div class="vm-fest-empty">В ближайшие 35 дней крупных праздников нет (${n(q.now?.dateLabel||"")}).</div>`;return`
        <div class="vm-section vm-fest-card">
          <div class="vm-section-title">
            <span><i class="fa-solid fa-wheat-awn"></i> Праздники и ярмарки</span>
            ${q.canOpenCalendar?'<button type="button" class="vm-btn vm-btn-xs" data-act-calendar title="Открыть календарь Континента"><i class="fa-solid fa-calendar-days"></i> Календарь</button>':""}
          </div>
          ${m}
        </div>
      `})(),j=null,X=null;if(R){let e={placeName:t.ru,realmId:t.realm||"",tier:t.tier,settlementActor:d,lng:Number(t.lng),lat:Number(t.lat)};try{let a=game.vedmak?.shop?.previewPlaceMarket?.(e);a&&typeof a.then=="function"?X=a:a&&Array.isArray(a.chips)&&(j=a)}catch{}j||(j=Ft({place:t,realmId:t.realm||"",settlementActor:d,festivalInfo:q,mapId:c}))}let s=R?(()=>{let e=Math.round((j?.buyMult??1)*100),a=Math.round((j?.sellMult??.5)*100),m=typeof game.vedmak?.shop?.openForPlace=="function";return`
        <div class="vm-section vm-mkt-card" data-mkt-card>
          <div class="vm-section-title">
            <span><i class="fa-solid fa-coins"></i> Рынок и торговля</span>
            <span class="vm-mkt-summary" data-mkt-summary title="Ориентир цен в умных лавках поселения">Цены <b>${e}%</b> · Выкуп <b>${a}%</b></span>
          </div>
          <div class="vm-mkt-chips" data-mkt-chips>${Et(j?.chips)}</div>
          ${t.marketNotes?`<p class="vm-mkt-notes">${n(t.marketNotes)}</p>`:""}
          ${F.length?`
            <div class="vm-mkt-sub">Лавки в городе (${F.length})</div>
            <div class="vm-link-row">
              ${F.slice(0,6).map(v=>`<button type="button" class="vm-btn" data-dos-actor="${n(v.uuid)}" title="Открыть лавку / склад"><i class="fa-solid fa-store"></i> ${n(v.name)}</button>`).join("")}
            </div>
          `:""}
          ${m&&A?`
            <div class="vm-mkt-sub">Быстро открыть лавку</div>
            <div class="vm-mkt-profiles">
              ${It.map(v=>`<button type="button" class="vm-btn vm-btn-xs" data-mkt-prof="${v.key}" title="Открыть или создать лавку «${v.label}: ${n(t.ru)}»"><i class="fa-solid ${v.icon}"></i> ${v.label}</button>`).join("")}
            </div>
          `:""}
        </div>
      `})():"",p=nt(t.tomeUuids),M=[];for(let e of p){let a=E(fromUuidSync(e));if(!a||a.documentName!=="JournalEntry")continue;let m=Mt(a);M.push({uuid:a.uuid,doc:a,name:a.name,icon:m.icon,formatLabel:m.label,subtitle:String(a.flags?.vedmak?.tome?.subtitle??""),isTome:mt(a)})}let Z=A&&typeof(game.vedmak?.tomes?.openCreate??game.vedmak?.tomes?.create)=="function",et=M.length||Z?`
      <div class="vm-section vm-tomes-card">
        <div class="vm-section-title">
          <span><i class="fa-solid fa-book-open"></i> Фолианты, свитки и таблички${M.length?` (${M.length})`:""}</span>
          ${Z?'<button type="button" class="vm-btn vm-btn-xs gold" data-tome-create title="Создать новый ведьмачий фолиант / свиток и привязать к этой точке"><i class="fa-solid fa-plus"></i> Новый</button>':""}
        </div>
        ${M.length?`
          <div class="vm-tome-list">
            ${M.map(e=>`
              <div class="vm-tome-row">
                <button type="button" class="vm-tome-main" data-tome-open="${n(e.uuid)}" title="Открыть «${n(e.name)}»">
                  <i class="fa-solid ${n(e.icon)}"></i>
                  <span class="vm-tome-txt">
                    <b>${n(e.name)}</b>
                    <small>${n(e.formatLabel)}${e.subtitle?` · ${n(e.subtitle)}`:""}</small>
                  </span>
                </button>
                ${A&&e.isTome?`
                  <div class="vm-tome-acts">
                    ${typeof game.vedmak?.tomes?.show=="function"?`<button type="button" class="vm-btn vm-btn-xs gold" data-tome-show="${n(e.uuid)}" title="Положить фолиант на стол игрокам"><i class="fa-solid fa-paper-plane"></i> На стол</button>`:""}
                    ${typeof game.vedmak?.tomes?.giveAsItem=="function"?`<button type="button" class="vm-btn vm-btn-xs" data-tome-item="${n(e.uuid)}" title="Выдать фолиант физическим предметом"><i class="fa-solid fa-suitcase"></i> Предметом</button>`:""}
                  </div>
                `:""}
              </div>
            `).join("")}
          </div>
        `:'<div class="vm-tome-empty">К этой точке пока не привязаны фолианты. Нажмите «+ Новый» или добавьте через «Редактировать».</div>'}
      </div>
    `:"",B=R?[]:F,W=K.length||B.length||T.length||H.length?`
      <div class="vm-section">
        <div class="vm-section-title">Досье места (${K.length+B.length+T.length+H.length})</div>
        <div class="vm-link-row">
          ${K.slice(0,8).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${n(e.uuid)}" title="НИП · ${n(e.role||"персонаж")}"><i class="fa-solid fa-user"></i> ${n(e.name)}${e.status==="dead"?" ☠":""}</button>`).join("")}
          ${B.slice(0,5).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${n(e.uuid)}" title="Лавка / склад"><i class="fa-solid fa-store"></i> ${n(e.name)}</button>`).join("")}
          ${T.slice(0,5).map(e=>`<button type="button" class="vm-btn gold" data-dos-contract="${n(e.id)}" title="${n(e.reward)}"><i class="fa-solid fa-scroll"></i> ${n(e.title)}</button>`).join("")}
          ${H.slice(0,4).map(e=>`<button type="button" class="vm-btn gold" data-dos-mystery="${n(e.id)}"><i class="fa-solid fa-magnifying-glass"></i> ${n(e.goal)}</button>`).join("")}
        </div>
      </div>
    `:"",z="";if(d?.type==="settlement"){let e=d.system,a=e.siege?.units?.length??0;z=`
        <div class="vm-section">
          <div class="vm-section-title">Поселение в системе «Ведьмак»</div>
          <div class="vm-settlement-grid">
            <div class="vm-settlement-cell"><small>Семьи</small><b>${e.families??0}</b></div>
            <div class="vm-settlement-cell"><small>Одобрение</small><b>${e.approval??0} / 10</b></div>
            <div class="vm-settlement-cell"><small>Казна (Богатство)</small><b>${e.wealth??0}</b></div>
            <div class="vm-settlement-cell"><small>Контроль / Ополчение</small><b>${e.control??0} / ${e.militia??0}</b></div>
          </div>
          ${a?`<div class="vm-warn-pill"><i class="fa-solid fa-fire"></i> В осаде (отрядов под стенами: ${a})</div>`:""}
          <div class="vm-link-row">
            <button type="button" class="vm-btn gold" data-act-open-actor><i class="fa-solid fa-chess-rook"></i> Лист поселения</button>
            ${game.vedmak?.council?.open?'<button type="button" class="vm-btn" data-act-council><i class="fa-solid fa-crown"></i> Совет правителя</button>':""}
            ${k()&&game.vedmak?.settlement?.askWeek?'<button type="button" class="vm-btn" data-act-week><i class="fa-solid fa-calendar-check"></i> Неделя прошла</button>':""}
          </div>
        </div>
      `}else d&&(z=`
        <div class="vm-section">
          <div class="vm-section-title">Связанный актёр</div>
          <button type="button" class="vm-btn" data-act-open-actor><i class="fa-solid fa-user"></i> ${n(d.name)}</button>
        </div>
      `);let D=k()||t.personal||t.partyPin&&(!t.authorId||t.authorId===game.user?.id),J=t.personal?null:t.realm||ct(Number(t.lng),Number(t.lat),c),tt=J?jt(J):"";i.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb">${f(t.stamp,t.customImg)}</div>
        <div class="vm-ins-title">
          <h3>${n(t.ru)}</h3>
          <div class="vm-ins-meta">
            <span class="vm-badge">${n(L)}</span>
            <span class="vm-badge">${n(u)}</span>
            ${t.gmOnly?'<span class="vm-badge gm"><i class="fa-solid fa-eye-slash"></i> Только ведущему</span>':""}
          </div>
        </div>
        <button type="button" class="vm-btn icon-only" data-ins-close><i class="fa-solid fa-xmark"></i></button>
      </div>
      <div class="vm-ins-body">
        ${t.desc?`<div class="vm-ins-parch"><div class="vm-ins-parch-cap">Описание</div><p class="vm-ins-parch-txt">${n(t.desc)}</p></div>`:""}
        ${tt}
        ${k()&&t.gmNotes?`<div class="vm-section"><div class="vm-section-title">Секреты ведущего</div><div class="vm-gm-secret">${n(t.gmNotes)}</div></div>`:""}
        ${z}
        ${s}
        ${x}
        ${et}
        ${W}
        ${w||O?`
          <div class="vm-section">
            <div class="vm-section-title">Сцены и хроники</div>
            <div class="vm-link-row">
              ${w?`<button type="button" class="vm-btn" data-act-view-scene><i class="fa-solid fa-map"></i> Открыть «${n(w.name)}»${U?` · ${n(U.name)}`:""}</button>`:""}
              ${w&&k()?`<button type="button" class="vm-btn gold" data-act-activate-scene><i class="fa-solid fa-people-arrows"></i> Перенести отряд${U?` (${n(U.name)})`:""}</button>`:""}
              ${O?`<button type="button" class="vm-btn" data-act-open-journal><i class="fa-solid fa-book-open"></i> ${n(O.name)}</button>`:""}
            </div>
          </div>
        `:""}
        ${C.length?`
          <div class="vm-section">
            <div class="vm-section-title">Ближайшие пункты</div>
            <div class="vm-nearby-list">
              ${C.map(({p:e,km:a})=>`
                <div class="vm-nearby-item">
                  <span>${n(e.ru)} <small style="color:var(--vm-dim)">(${a} км)</small></span>
                  <button type="button" class="vm-btn" data-route-to="${n(e.id)}" title="Проложить маршрут"><i class="fa-solid fa-route"></i> Путь</button>
                </div>
              `).join("")}
            </div>
          </div>
        `:""}
        <div class="vm-section">
          <div class="vm-section-title">Координаты и действия</div>
          <div style="font-size:11px;color:var(--vm-dim)">${vt(t.lng,t.lat,3)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-act-ping title="Поставить пинг на это место (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${!t.personal&&!t.naval&&game.vedmak?.shop?.openForPlace?'<button type="button" class="vm-btn gold" data-act-shop title="Открыть или создать умную лавку этого поселения в системе «Ведьмак»"><i class="fa-solid fa-store"></i> Лавка</button>':""}
            ${!t.personal&&!t.naval&&!Y.has(t.stamp)&&(game.vedmak?.inn?.openForPlace||game.vedmak?.inn?.open||game.vedmak?.tavern?.open)?'<button type="button" class="vm-btn gold" data-act-inn title="Открыть корчму и генератор заведений («Покидая Дорогу») для этого поселения"><i class="fa-solid fa-beer-mug-empty"></i> Корчма</button>':""}
            ${!t.personal&&!t.naval&&!Y.has(t.stamp)&&game.vedmak?.contracts?.open?'<button type="button" class="vm-btn gold" data-act-contracts title="Открыть Доску заказов поселения и королевства"><i class="fa-solid fa-scroll"></i> Заказы</button>':""}
            ${k()&&!t.personal&&!t.naval&&game.vedmak?.npcForge?.open?'<button type="button" class="vm-btn gold" data-act-forge-npc title="Создать живого НИП в Кузнице с привязкой к этому городу"><i class="fa-solid fa-user-plus"></i> Выковать НИП</button>':""}
            ${Rt(t)?'<button type="button" class="vm-btn gold" data-act-bank title="Открыть отделение «Континентального банка»"><i class="fa-solid fa-landmark"></i> Континентальный банк</button>':""}
            ${game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-act-forage title="Поиск алхимических трав и минералов по биому окрестностей"><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
            ${Tt()?'<button type="button" class="vm-btn gold" data-act-hunt title="Охота и рыбалка («Путь охотника») в окрестностях"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
            ${D?'<button type="button" class="vm-btn gold" data-act-edit><i class="fa-solid fa-pen"></i> Редактировать</button>':""}
            ${k()?'<button type="button" class="vm-btn gold" data-act-snapshot title="Сделать состаренный снимок карты региона в свиток или раздатку"><i class="fa-solid fa-camera-retro"></i> Снимок карты</button>':""}
            ${k()&&!t.personal&&!t.naval&&!Y.has(t.stamp)?'<button type="button" class="vm-btn" data-act-connect-road title="Автоматически проложить плавную дорогу до ближайшего сухопутного тракта"><i class="fa-solid fa-road"></i> Дорога к тракту</button>':""}
            ${k()&&!t.personal?`<button type="button" class="vm-btn" data-act-toggle-gm><i class="fa-solid ${t.gmOnly?"fa-eye":"fa-eye-slash"}"></i> ${t.gmOnly?"Показать игрокам":"Скрыть от игроков"}</button>`:""}
            ${k()&&t.canonical&&t.hasOverride?'<button type="button" class="vm-btn" data-act-reset><i class="fa-solid fa-rotate-left"></i> Канон</button>':""}
            ${D?'<button type="button" class="vm-btn danger" data-act-delete><i class="fa-solid fa-trash"></i> Удалить</button>':""}
          </div>
        </div>
      </div>
    `,i.classList.add("show"),X&&X.then(e=>{if(!e||!i.isConnected||l.current?.type!=="place"||l.current?.id!==t.id)return;let a=i.querySelector("[data-mkt-chips]");a&&Array.isArray(e.chips)&&(a.innerHTML=Et(e.chips));let m=i.querySelector("[data-mkt-summary]");if(m&&Number.isFinite(Number(e.buyMult))){let v=Math.round(Number(e.buyMult)*100),I=Math.round((Number(e.sellMult)||.5)*100);m.innerHTML=`Цены <b>${v}%</b> · Выкуп <b>${I}%</b>`}}).catch(()=>{}),i.querySelector("[data-ins-close]").onclick=y,i.querySelector("[data-act-calendar]")?.addEventListener("click",()=>{game.vedmak?.calendar?.open?.(),r.closeCurtain?.()});for(let e of i.querySelectorAll("[data-mkt-prof]"))e.addEventListener("click",async()=>{let a=e.dataset.mktProf,m=F.find(I=>I.profile===a);if(m){let I=await fromUuid(m.uuid);if(I){I.sheet?.render({force:!0}),r.closeCurtain?.();return}}await game.vedmak?.shop?.openForPlace?.({name:t.ru,tier:t.tier||3,realmId:t.realm||"",profile:a})&&r.closeCurtain?.()});i.querySelector("[data-tome-create]")?.addEventListener("click",async()=>{let e=game.vedmak?.tomes?.openCreate??game.vedmak?.tomes?.create;if(typeof e!="function")return;let a=await e({name:`Записи: ${t.ru}`,subtitle:t.ru});if(a?.uuid){let m=await kt(t,a.uuid,c),v=G(c).find(I=>I.id===t.id)??m??t;b(v)}});for(let e of i.querySelectorAll("[data-tome-open]"))e.addEventListener("click",async()=>{let a=await fromUuid(e.dataset.tomeOpen);a&&(!k()&&!a.testUserPermission?.(game.user,"OBSERVER")||a.sheet?.render({force:!0}))});for(let e of i.querySelectorAll("[data-tome-show]"))e.addEventListener("click",async()=>{let a=await fromUuid(e.dataset.tomeShow);a&&await game.vedmak?.tomes?.show?.(a)});for(let e of i.querySelectorAll("[data-tome-item]"))e.addEventListener("click",async()=>{let a=await fromUuid(e.dataset.tomeItem);a&&await game.vedmak?.tomes?.giveAsItem?.(a)});i.querySelector("[data-act-snapshot]")?.addEventListener("click",()=>{r.captureSnapshot?.({title:t.ru,subtitle:u,place:t})}),i.querySelector("[data-act-wanted-region]")?.addEventListener("click",e=>{let a=e.currentTarget.dataset.actWantedRegion;game.vedmak?.contracts?.open?.({tab:"wanted",region:a}),r.closeCurtain?.()}),i.querySelector("[data-act-open-actor]")?.addEventListener("click",()=>d?.sheet?.render({force:!0})),i.querySelector("[data-act-council]")?.addEventListener("click",()=>game.vedmak?.council?.open?.()),i.querySelector("[data-act-week]")?.addEventListener("click",async()=>{d&&(await game.vedmak?.settlement?.askWeek?.(d),b(t))}),i.querySelector("[data-act-ping]")?.addEventListener("click",e=>{wt({lng:Number(t.lng),lat:Number(t.lat),mapId:c,pull:k()&&e.shiftKey})}),i.querySelector("[data-act-shop]")?.addEventListener("click",async()=>{await game.vedmak?.shop?.openForPlace?.({name:t.ru,tier:t.tier||"town",realmId:t.realm||""})&&r.closeCurtain?.()}),i.querySelector("[data-act-inn]")?.addEventListener("click",async()=>{let e=Number(t.tier)||3,a=e<=1?"large":e>=4?"small":"medium",m=e<=2,v={placeId:t.id,placeName:t.ru,size:a,bigCity:m,realmId:t.realm||""};if(game.vedmak?.inn?.openForPlace)await game.vedmak.inn.openForPlace(v),r.closeCurtain?.();else if(game.vedmak?.inn?.open)await game.vedmak.inn.open(v),r.closeCurtain?.();else if(game.vedmak?.tavern?.open){let _=await game.vedmak.tavern.open(v)??foundry.applications?.instances?.get?.("vedmak-tavern");_&&!_.locked&&(_.game="inn",_.innOpts&&(_.innOpts.sizeKey=a,_.innOpts.bigCity=m),_.render?.()),r.closeCurtain?.()}}),i.querySelector("[data-act-contracts]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({realmId:t.realm||"",placeName:t.ru})&&r.closeCurtain?.()}),i.querySelector("[data-act-forge-npc]")?.addEventListener("click",()=>{game.vedmak?.npcForge?.open?.({location:t.ru||""}),r.closeCurtain?.()});for(let e of i.querySelectorAll("[data-dos-actor]"))e.addEventListener("click",async()=>{(await fromUuid(e.dataset.dosActor))?.sheet?.render({force:!0})});for(let e of i.querySelectorAll("[data-dos-contract]"))e.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:e.dataset.dosContract}),r.closeCurtain?.()});for(let e of i.querySelectorAll("[data-dos-mystery]"))e.addEventListener("click",()=>{game.vedmak?.investigation?.open?.({mysteryId:e.dataset.dosMystery}),r.closeCurtain?.()});i.querySelector("[data-act-bank]")?.addEventListener("click",()=>{game.vedmak?.bank?.open?.({placeName:t.ru,realmId:t.realm||""}),r.closeCurtain?.()}),i.querySelector("[data-act-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:Number(t.lng),lat:Number(t.lat),realmId:t.realm||"",realmName:u}),r.closeCurtain?.()}),i.querySelector("[data-act-hunt]")?.addEventListener("click",()=>{let e=t.realm||"",a=game.vedmak?.continent?.detectContinentBiome?.(Number(t.lng),Number(t.lat),e)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(t.lng),lat:Number(t.lat),biomeKey:a,biome:a,realmId:e,realmName:u,placeName:t.ru||""}),r.closeCurtain?.()}),i.querySelector("[data-act-view-scene]")?.addEventListener("click",async()=>{await w?.view(U?{level:U.id}:{}),r.closeCurtain?.()}),i.querySelector("[data-act-activate-scene]")?.addEventListener("click",async()=>{w&&game.vedmak?.continent?.travelPartyToScene?await game.vedmak.continent.travelPartyToScene(w,{levelId:U?.id??null}):w&&(await w.activate(),U&&await w.view({level:U.id})),r.closeCurtain?.()}),i.querySelector("[data-act-open-journal]")?.addEventListener("click",()=>O?.sheet?.render({force:!0}));for(let e of i.querySelectorAll("[data-route-to]"))e.addEventListener("click",()=>r.ruler?.routeBetween(t.id,e.dataset.routeTo));i.querySelector("[data-act-edit]")?.addEventListener("click",()=>{S({place:t,lng:t.lng,lat:t.lat,personal:t.personal,partyPin:t.partyPin})}),i.querySelector("[data-act-connect-road]")?.addEventListener("click",async()=>{let e=await Nt(t,c,350);if(e){if(e.alreadyConnected){ui.notifications?.info?.(`Поселение «${t.ru}» уже стоит прямо на тракте.`);return}if(e.error){ui.notifications?.warn?.(`В радиусе 350 км от «${t.ru}» не найдено сухопутных трактов.`);return}ui.notifications?.info?.(`Проложена «${e.road.ru}» (${e.distKm} км до тракта «${e.roadName}»).`)}}),i.querySelector("[data-act-toggle-gm]")?.addEventListener("click",async()=>{await rt(t,{...t,gmOnly:!t.gmOnly},c);let e=G(c).find(a=>a.id===t.id);b(e)}),i.querySelector("[data-act-reset]")?.addEventListener("click",async()=>{await bt(t.id,c);let e=G(c).find(a=>a.id===t.id);b(e)}),i.querySelector("[data-act-delete]")?.addEventListener("click",async()=>{t.partyPin?await St(t.id,c):t.personal?await yt(t.id,c,t.ownerId):await pt(t.id,t.custom,c),y(),ui.notifications?.info?.(`Метка «${t.ru}» удалена с карты (без следов на растре).`)})}g(b,"showPlace");function S({place:t=null,lng:c=0,lat:$=0,personal:u=!1,partyPin:L=!1}={}){let C=r.mapId(),N=L||!!t?.partyPin,E=!N&&(u||!!t?.personal),d=E||N,w=!t?.realm&&!d?ct(c,$):null,U=$t(),O=d?U.filter(s=>s.group==="medallion"||String(s.id||"").startsWith("med_")):U,V=t?.stamp||(d?"med_camp":"town_fortified"),P=O.some(s=>s.id===V)?V:O[0]?.id||(d?"med_camp":"town_fortified"),A=dt().map(s=>s.properties).sort((s,p)=>s.ru.localeCompare(p.ru,"ru")),R=[...game.actors??[]].sort((s,p)=>s.name.localeCompare(p.name,"ru")),K=[...game.scenes??[]].sort((s,p)=>s.name.localeCompare(p.name,"ru")),F=[...game.journal??[]].sort((s,p)=>s.name.localeCompare(p.name,"ru")),Q=k(),T=F.filter(s=>Q||s.testUserPermission?.(game.user,"OBSERVER")),H=T.filter(s=>mt(s)),q=T.filter(s=>!mt(s)),x=nt(t?.tomeUuids).filter(s=>{if(Q)return!0;let p=fromUuidSync(s);return!!(p&&p.testUserPermission?.(game.user,"OBSERVER"))}),j=(()=>{let s=[];return H.length&&s.push(`<optgroup label="Ведьмачьи фолианты, свитки и таблички">${H.map(p=>`<option value="${n(p.uuid)}">${n(p.name)}</option>`).join("")}</optgroup>`),q.length&&s.push(`<optgroup label="Прочие журналы">${q.map(p=>`<option value="${n(p.uuid)}">${n(p.name)}</option>`).join("")}</optgroup>`),s.join("")})(),X=`
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название</label>
          <input type="text" name="ru" value="${n(t?.ru||"")}" placeholder="${N?"Например: Наш лагерь / зацепка":E?"Например: Тайник у брода":"Например: Башня Ворона"}">
        </div>
        ${d?`
          <div class="vm-field">
            <label>Видимость</label>
            <input type="text" value="${N?"Всем игрокам и ведущему (метка партии)":"Только вам (личная метка)"}" disabled>
          </div>
        `:`
          <div class="vm-field">
            <label>Ранг поселения</label>
            <select name="tier">
              ${Object.entries(it).map(([s,p])=>`<option value="${s}" ${Number(t?.tier||3)===Number(s)?"selected":""}>${n(p)}</option>`).join("")}
            </select>
          </div>
        `}
      </div>

      <div class="vm-field">
        <label>${d?"Значок метки (гравёрный медальон)":"3/4-миниатюра постройки или медальон"}</label>
        <div class="vm-stamp-preview-bar">
          <div class="vm-stamp-preview-ico" data-stamp-prev-ico>${f(P,"",{deferPending:!0})}</div>
          <div class="vm-stamp-preview-meta">
            <small>Выбранный значок</small>
            <b data-stamp-prev-lbl>${n(O.find(s=>s.id===P)?.label||P)}</b>
          </div>
          ${d?"":'<input type="text" class="vm-stamp-filter" data-stamp-filter placeholder="Фильтр иконок…" autocomplete="off">'}
        </div>
        <div class="vm-stamp-grid" data-stamp-grid>
          ${O.map(s=>`
            <button type="button" class="vm-stamp-opt ${s.id===P?"selected":""}" data-stamp-id="${n(s.id)}" data-stamp-label="${n(s.label)}" title="${n(s.label)}">
              <span class="vm-stamp-thumb">${f(s.id,"",{deferPending:!0})}</span>
              <span class="vm-stamp-name">${n(s.label)}</span>
            </button>
          `).join("")}
        </div>
        <input type="hidden" name="stamp" value="${n(P)}">
      </div>

      ${d?"":`
        <div class="vm-row3">
          <div class="vm-field">
            <label>Королевство / край</label>
            <select name="realm">
              <option value="">— Дикие земли —</option>
              ${A.map(s=>`<option value="${n(s.id)}" ${(t?.realm??w?.id??"")===s.id?"selected":""}>${n(s.ru)}</option>`).join("")}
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
              ${R.map(s=>`<option value="${n(s.uuid)}" ${t?.actorUuid===s.uuid?"selected":""}>[${n(s.type)}] ${n(s.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Сцена</label>
            <select name="sceneUuid">
              <option value="">— нет —</option>
              ${K.map(s=>`<option value="${n(s.uuid)}" ${t?.sceneUuid===s.uuid?"selected":""}>${n(s.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Этаж прибытия (v14)</label>
            <select name="sceneLevelId">
              <option value="">— стартовый этаж —</option>
              ${(()=>{let s=t?.sceneUuid?fromUuidSync(t.sceneUuid):null;return(s?.levels?.sorted?[...s.levels.sorted]:[]).map(M=>`<option value="${n(M.id)}" ${t?.sceneLevelId===M.id?"selected":""}>${n(M.name)}</option>`).join("")})()}
            </select>
          </div>
          <div class="vm-field">
            <label>Журнал</label>
            <select name="journalUuid">
              <option value="">— нет —</option>
              ${F.map(s=>`<option value="${n(s.uuid)}" ${t?.journalUuid===s.uuid?"selected":""}>${n(s.name)}</option>`).join("")}
            </select>
          </div>
        </div>
      `}

      <div class="vm-field">
        <label>Описание ${E?"(только для вас)":"(видно всей партии)"}</label>
        <textarea name="desc" rows="2">${n(t?.desc||"")}</textarea>
      </div>

      ${d?"":`
        <div class="vm-field">
          <label>Заметки о рынке и торговле (видно игрокам)</label>
          <textarea name="marketNotes" rows="2" placeholder="Специализация ярмарки, ремесленные гильдии, пошлины…">${n(t?.marketNotes||"")}</textarea>
        </div>
      `}

      <div class="vm-field">
        <label>Привязанные фолианты, свитки и таблички</label>
        <div class="vm-tome-chips" data-tome-chips></div>
        ${T.length?`
          <div class="vm-tome-pick-row">
            <select data-tome-pick>
              <option value="">— Выбрать фолиант или журнал —</option>
              ${j}
            </select>
            <button type="button" class="vm-btn" data-tome-add><i class="fa-solid fa-plus"></i> Привязать</button>
          </div>
        `:'<div class="vm-tome-empty">Нет доступных фолиантов или журналов для привязки.</div>'}
      </div>

      ${d?"":`
        <div class="vm-field">
          <label>Тайные заметки ведущего</label>
          <textarea name="gmNotes" rows="2">${n(t?.gmNotes||"")}</textarea>
        </div>
        <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть метку от игроков (только ведущему)</label>
      `}
    `;h(t?`Редактировать: ${t.ru}`:N?"Новая метка партии":E?"Новая личная метка":"Новое поселение / метка",X,(s,p)=>{o(s);let M=s.querySelector('input[name="stamp"]'),Z=s.querySelector("[data-stamp-prev-ico]"),et=s.querySelector("[data-stamp-prev-lbl]"),B=s.querySelector("[data-stamp-filter]"),at=[...s.querySelectorAll("[data-stamp-id]")];for(let e of at)e.onclick=()=>{at.forEach(a=>a.classList.remove("selected")),e.classList.add("selected"),M.value=e.dataset.stampId,Z&&(Z.innerHTML=f(e.dataset.stampId)),et&&(et.textContent=e.dataset.stampLabel||e.dataset.stampId)};B&&(B.oninput=()=>{let e=B.value.trim().toLowerCase();for(let a of at){let m=(a.dataset.stampLabel||a.dataset.stampId||"").toLowerCase();a.style.display=!e||m.includes(e)?"":"none"}});let W=s.querySelector('select[name="sceneUuid"]'),z=s.querySelector('select[name="sceneLevelId"]');W&&z&&W.addEventListener("change",()=>{let e=W.value?fromUuidSync(W.value):null,a=e?.levels?.sorted?[...e.levels.sorted]:[];z.innerHTML='<option value="">— стартовый этаж —</option>'+a.map(m=>`<option value="${n(m.id)}">${n(m.name)}</option>`).join("")});let D=s.querySelector("[data-tome-chips]"),J=s.querySelector("[data-tome-pick]"),tt=g(()=>{if(D){if(!x.length){D.innerHTML='<span class="vm-tome-none">Пока ничего не привязано</span>';return}D.innerHTML=x.map(e=>{let a=fromUuidSync(e),m=Mt(a),v=a?.name||e;return`
            <span class="vm-tome-chip">
              <i class="fa-solid ${n(m.icon)}"></i>
              <span>${n(v)}</span>
              <button type="button" data-tome-rm="${n(e)}" title="Отвязать">&times;</button>
            </span>
          `}).join("");for(let e of D.querySelectorAll("[data-tome-rm]"))e.onclick=()=>{x=x.filter(a=>a!==e.dataset.tomeRm),tt()}}},"renderTomeChips");tt(),s.querySelector("[data-tome-add]")?.addEventListener("click",()=>{let e=String(J?.value||"").trim();e&&(x.includes(e)||(x=nt([...x,e]),tt()),J&&(J.value=""))}),s.querySelector("[data-m-save]").onclick=async()=>{let e=g(v=>s.querySelector(`[name="${v}"]`)?.value??"","val"),a={ru:e("ru").trim()||(N?"Метка партии":E?"Моя метка":"Новое поселение"),tier:d?4:Number(e("tier")||3),stamp:M.value,realm:d?"":e("realm"),scale:d?1:Number(e("scale")||1),customImg:d?"":e("customImg").trim(),actorUuid:d?"":e("actorUuid"),sceneUuid:d?"":e("sceneUuid"),sceneLevelId:d?"":e("sceneLevelId"),journalUuid:d?"":e("journalUuid"),tomeUuids:x,marketNotes:d?"":e("marketNotes").trim(),desc:e("desc").trim(),gmNotes:d?"":e("gmNotes").trim(),gmOnly:d?N?!!t?.gmOnly:!1:!!s.querySelector('[name="gmOnly"]')?.checked,lng:Number(t?.lng??c),lat:Number(t?.lat??$),personal:E,partyPin:N},m=await rt(t,a,C);p(),m&&b(G(C).find(v=>v.id===m.id)??m)}})}g(S,"openPlaceModal"),Object.assign(l,{showPlace:b,openPlaceModal:S})}g(Kt,"installPlaces");export{Kt as installPlaces};
