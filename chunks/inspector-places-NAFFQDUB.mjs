/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{y as Pt}from"./chunk-QXRKZOHE.mjs";import{i as Nt}from"./chunk-KUQCZ2HK.mjs";import{i as ct,o as mt}from"./chunk-5NBVYLUX.mjs";import{F as dt,G as St,d as ot,e as Y,m as lt,n as rt,o as ht,p as $t,r as kt,s as it,x as G}from"./chunk-B7J66KJY.mjs";import"./chunk-XB56LJEX.mjs";import{a as st,c as pt,e as yt,h as gt}from"./chunk-UBU3BYEG.mjs";import{O as wt,ca as Lt}from"./chunk-WJ7FIIFJ.mjs";import"./chunk-CPS4YQVY.mjs";import{l as k,p as vt,r as n,s as ft,t as bt}from"./chunk-7YKKMSQA.mjs";import{a as h}from"./chunk-PJL4UZ3E.mjs";var et=null,Ct=!1;function xt(){if(!Ct){Ct=!0;let o=h(()=>{et=null},"inv");Hooks.on("createActor",o),Hooks.on("updateActor",(p,y)=>{(p?.type==="loot"||y?.name!==void 0||y?.flags?.vedmak||y?.system?.shopProfile!==void 0||y?.system?.kind!==void 0)&&o()}),Hooks.on("deleteActor",o)}if(et)return et;let d=[],s=[];for(let o of game.actors??[]){let p=o.flags?.vedmak?.npcMeta?.location;p?d.push({actor:o,locLower:String(p).toLowerCase(),role:o.flags.vedmak.npcMeta.role||"",status:o.flags.vedmak.npcMeta.status||"alive"}):o.type==="loot"&&s.push({actor:o,flagPlace:String(o.flags?.vedmak?.mapPlace??"").trim().toLowerCase(),flagPlaceNameLower:String(o.flags?.vedmak?.mapPlaceName??"").toLowerCase(),nameLower:String(o.name??"").toLowerCase(),profile:String(o.system?.shopProfile??""),kind:String(o.system?.kind??"loot")})}return et={npcs:d,shops:s},et}h(xt,"getActorDossierCache");var Ot=/новиград|вызим|оксенфурт|третогор|боклер|махакам|цинтр|лан\s+эксетер|понт?\s+ванис|город\s+золотых\s+башен|горс\s+велен|нильфгаард/i,Et=[31,28,31,30,31,30,31,31,30,31,30,31],At=["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"],It=[{id:"imbaelk",name:"Имбаэлк",month:2,day:1,glyph:"fa-solid fa-seedling",text:"Праздник пробуждения: зима отступает, у очагов зажигают свечи."},{id:"birke",name:"Бирке",month:3,day:21,glyph:"fa-solid fa-scale-balanced",text:"Весеннее равноденствие: в деревнях украшают берёзы."},{id:"belleteyn",name:"Беллетейн",month:5,day:1,glyph:"fa-solid fa-fire",text:"Майская ночь костров, весенние ярмарки и гулянья до рассвета."},{id:"midaete",name:"Мидаэте",month:6,day:21,glyph:"fa-solid fa-sun",text:"Летнее солнцестояние: собирают травы — их сила сегодня в зените."},{id:"lammas",name:"Ламмас",month:8,day:1,glyph:"fa-solid fa-wheat-awn",text:"Праздник первого хлеба: на ярмарках — торг, свежее зерно и песни."},{id:"velen",name:"Велен",month:9,day:21,glyph:"fa-solid fa-scale-balanced",text:"Осеннее равноденствие: дожинки, ярмарки и расчёты по долгам до зимы."},{id:"saovine",name:"Саовине",month:10,day:31,glyph:"fa-solid fa-ghost",text:"Ночь, когда граница миров истончается: спрос на обереги и зелья."},{id:"midinvaerne",name:"Мидинваэрне",month:12,day:21,glyph:"fa-solid fa-snowflake",text:"Зимнее солнцестояние — Йуле: жгут полено и пируют до рассвета."}],Ft=[{key:"merchant",label:"Купец",icon:"fa-scale-balanced"},{key:"blacksmith",label:"Кузнец",icon:"fa-hammer"},{key:"armorer",label:"Бронник",icon:"fa-shield-halved"},{key:"alchemist",label:"Алхимик",icon:"fa-flask"},{key:"innkeeper",label:"Корчмарь",icon:"fa-beer-mug-empty"}],Tt={tome:{icon:"fa-book-open",label:"Фолиант"},scroll:{icon:"fa-scroll",label:"Свиток"},tablet:{icon:"fa-monument",label:"Табличка"},diary:{icon:"fa-book-journal-whills",label:"Дневник"}};function Mt(d,s){let o=0,p=Math.max(1,Math.min(12,Number(d)||1));for(let y=0;y<p-1;y++)o+=Et[y];return o+Math.max(1,Math.min(Et[p-1],Number(s)||1))-1}h(Mt,"doyFromMonthDay");function jt(){let d=game.vedmak?.calendar,s=null;try{s=d?.dateOf?.()}catch{}if(!s||!Number.isFinite(Number(s.month))||!Number.isFinite(Number(s.day))){let l=bt();s={year:l.year||1272,month:l.month||5,day:l.day||1,dateLabel:l.dateLabel||""}}let o=Number.isFinite(Number(s.doy))?Number(s.doy):Mt(s.month,s.day),p=[];try{typeof d?.holidaysOn=="function"&&(p=d.holidaysOn(s.year,s.month,s.day)||[])}catch{}let y=[];try{if(typeof d?.holidaysOfYear=="function")y=(d.holidaysOfYear(s.year)||[]).filter(l=>!l.hidden);else if(Array.isArray(d?.FESTIVALS)){let l=typeof d?.customHolidays=="function"?d.customHolidays()||[]:[];y=[...d.FESTIVALS,...l.filter(b=>!b.year||b.year===s.year)]}}catch{}y.length||(y=It.slice()),p.length||(p=y.filter(l=>Number(l.month)===Number(s.month)&&Number(l.day)===Number(s.day)));let v=null;if(!p.length){let l=999;for(let b of y){if(b.hidden)continue;let t=Mt(b.month,b.day)-o;if(t<=0&&(t+=365),t<=35&&t<l){l=t;let m=Math.max(0,Math.min(11,(Number(b.month)||1)-1));v={holiday:b,daysUntil:t,dateStr:`${Number(b.day)||1} ${At[m]}`}}}}return{now:s,today:p,upcoming:v,canOpenCalendar:typeof d?.open=="function"}}h(jt,"resolveCalendarFestivalInfo");function Ht({place:d,realmId:s,settlementActor:o,festivalInfo:p,mapId:y}){let v=[],l=0,b=0;if(o?.type==="settlement"){let u=o.system??{},L=u.summary??{},P=u.forecast?.shortages??[],N=(u.siege?.units?.length??0)>0,C=P.some(w=>/еда|food|провиз|зерн/i.test(String(w.resource??""))),c=(Number(L.revolt)||0)>=20;N?(l+=25,b+=10,v.push({label:`Осада (${o.name})`,pct:25,tone:"danger"})):C?(l+=30,v.push({label:"Дефицит провианта",pct:30,tone:"warn"})):c?(l+=15,v.push({label:"Нестабильность",pct:15,tone:"warn"})):((Number(u.approval)||0)>=7||(Number(L.trade)||0)>=5)&&(l-=10,b+=5,v.push({label:"Процветание",pct:-10,tone:"ok"}))}let S=Nt({lng:Number(d.lng),lat:Number(d.lat),realmId:s||"",placeName:d.ru||"",mapId:y});if(S?.active&&S.priceDeltaPct)l+=S.priceDeltaPct,b+=S.buybackDeltaPct||0,v.push({label:S.label||"Зона боевых действий",pct:S.priceDeltaPct,tone:S.priceDeltaPct>=20?"danger":"warn"});else{let u=String(s||"").toLowerCase();u==="mahakam"?(l-=10,v.push({label:"Махакам (сталь и латы)",pct:-10,tone:"ok"})):u==="toussaint"?(l-=10,v.push({label:"Туссент (вина и алхимия)",pct:-10,tone:"ok"})):u==="skellige"?(l+=10,v.push({label:"Скеллиге (морской ввоз)",pct:10,tone:"warn"})):u==="dol_blathanna"||u==="dolblathanna"?(l-=10,v.push({label:"Дол Блатанна (травы)",pct:-10,tone:"ok"})):u==="nilfgaard"&&(l-=5,v.push({label:"Имперские тракты",pct:-5,tone:"ok"}))}let t=p?.today?.[0]??null;if(t){let u=String(t.id||"").toLowerCase();u==="saovine"?(l+=10,v.push({label:"Саовине (спрос на алхимию)",pct:10,tone:"warn"})):(["lammas","belleteyn","velen","midinvaerne","midaete"].includes(u)||t.custom)&&(l-=5,v.push({label:`Ярмарка: ${t.name}`,pct:-5,tone:"ok"}))}v.length||v.push({label:"Рынок спокоен",pct:0,tone:"muted"});let m=Math.max(50,Math.min(250,100+l)),$=Math.max(20,Math.min(90,50+b));return{chips:v,markupDelta:l,buybackDelta:b,buyMult:Number((m/100).toFixed(2)),sellMult:Number(($/100).toFixed(2)),buyPct:m,sellPct:$,warState:S,festival:t}}h(Ht,"buildFallbackMarketPreview");function Ut(d){return(d||[]).map(s=>{let o=["danger","warn","ok","muted"].includes(s.tone)?s.tone:"muted",p=Number(s.pct)||0,y=p!==0?` <b>${p>0?`+${p}%`:`${p}%`}</b>`:"";return`<span class="vm-mkt-chip t-${o}">${n(s.label)}${y}</span>`}).join("")}h(Ut,"renderMarketChipsHtml");function ut(d){return!d||d.documentName!=="JournalEntry"?!1:!!(d.flags?.vedmak?.tome||d.flags?.core?.sheetClass==="vedmak.TomeJournalSheet")}h(ut,"isTomeDoc");function qt(d){let s=d?.flags?.vedmak?.tome?.format||"";return Tt[s]??{icon:"fa-book",label:"Журнал"}}h(qt,"tomeFormatMeta");function Rt(){if(typeof game.vedmak?.continent?.openMapHuntDialog!="function")return!1;try{return!!game.settings?.get?.("vedmak","huntersPath")}catch{return!1}}h(Rt,"canOpenMapHunt");function Bt(d){if(!d)return"";let s=!1;try{s=!!game.settings?.get?.("vedmak","wantedHeat")}catch{return""}if(!s)return"";let o=game.vedmak?.continent?.wantedRegionForRealm?.(d)??"";if(!o)return"";let p=game.vedmak?.continent?.wantedRegionLabel?.(o)||o,y=k(),v=[];for(let l of game.actors??[]){if(l.type!=="character"||!l.hasPlayerOwner||!y&&!l.isOwner)continue;let b=Number(l.system?.wanted?.[o]?.heat??0),S=Math.max(0,Math.min(5,Math.round(b*2)/2));S>=.5&&v.push({id:l.id,name:l.name,heat:S,level:Math.floor(S)})}return v.length?(v.sort((l,b)=>b.heat-l.heat||l.name.localeCompare(b.name,"ru")),`
    <div class="vm-section">
      <div class="vm-section-title">
        <span>Розыск в юрисдикции (${n(p)})</span>
        <button type="button" class="vm-btn vm-btn-xs gold" data-act-wanted-region="${n(o)}" title="Открыть окно «Розыск» по этому региону"><i class="fa-solid fa-fire"></i> Розыск</button>
      </div>
      <div class="vm-rep-pills">
        ${v.map(l=>`<span class="vm-rep-pill ${l.level>=3?"t-bad":l.level>=1?"t-warn":"t-neu"}">${n(l.name)}: <b>Ур. ${l.level} (${l.heat})</b></span>`).join("")}
      </div>
    </div>
  `):""}h(Bt,"collectRegionalWantedHtml");function Dt(d){if(!d||d.personal||d.partyPin||d.naval||Y.has(d.stamp)||typeof game.vedmak?.bank?.open!="function")return!1;let s=!1;try{s=!!game.settings?.get?.("vedmak","continentalBank")}catch{s=!1}if(!s)return!1;let o=Number(d.tier);return Number.isFinite(o)&&o>0&&o<=2?!0:Ot.test(String(d.ru||""))}h(Dt,"canOpenBankForPlace");function Jt(d){let{inspectorEl:s,ctx:o,closeInspector:p,openModal:y}=d;function v(t,m="",{deferPending:$=!1}={}){let u=lt(t,m);return u?`<span class="vm-stamp-sprite" style="${rt(u)}" aria-hidden="true"></span>`:$&&!m&&ht()?`<span class="vm-stamp-sprite is-pending" data-pending-stamp="${n(t)}" aria-hidden="true"></span>`:`<img src="${n(it(t,m))}" loading="lazy" decoding="async" alt="">`}h(v,"renderStampVisual");function l(t){let m=[...t.querySelectorAll("[data-pending-stamp]")];m.length&&$t({needHd:!0}).then(()=>{if(t.isConnected)for(let $ of m){let u=$.dataset.pendingStamp,L=lt(u);if(L)$.removeAttribute("data-pending-stamp"),$.classList.remove("is-pending"),$.setAttribute("style",rt(L));else{let P=document.createElement("img");P.src=it(u),P.loading="lazy",P.decoding="async",P.alt="",$.replaceWith(P)}}}).catch(()=>{if(t.isConnected)for(let $ of m){let u=$.dataset.pendingStamp,L=document.createElement("img");L.src=it(u),L.loading="lazy",L.decoding="async",L.alt="",$.replaceWith(L)}})}h(l,"hydratePendingStampSprites");function b(t){if(!t)return p();d.current={type:"place",id:t.id};let m=o.mapId(),u=ct().find(e=>e.properties.id===t.realm)?.properties?.ru||t.realm||(t.partyPin?`Общая метка партии${t.authorName?` · ${t.authorName}`:""}`:t.personal?t.foreignPersonal&&t.ownerName?`Личная метка · ${t.ownerName}`:"Личная метка игрока":"Дикие земли"),L=t.partyPin?"Метка партии":t.personal?t.foreignPersonal&&t.ownerName?`Личная метка (${t.ownerName})`:"Личная метка":ot[t.tier]||"Поселение",P=G(m).filter(e=>e.id!==t.id&&!e.personal).map(e=>({p:e,km:Math.round(vt([t.lng,t.lat],[e.lng,e.lat]))})).sort((e,a)=>e.km-a.km).slice(0,4),N=String(t.ru??"").replace(/\s*\([^)]*\)\s*/g,"").trim().toLowerCase(),C=h(e=>e&&(k()||e.testUserPermission?.(game.user,"OBSERVER")!==!1)?e:null,"seen"),c=C(t.actorUuid?fromUuidSync(t.actorUuid):null)??(t.personal?null:game.actors?.find?.(e=>e.type==="settlement"&&e.name.trim().toLowerCase()===N&&(k()||e.testUserPermission?.(game.user,"OBSERVER")))),w=C(t.sceneUuid?fromUuidSync(t.sceneUuid):null),M=w&&t.sceneLevelId?w.levels?.get?.(t.sceneLevelId)??null:null,I=C(t.journalUuid?fromUuidSync(t.journalUuid):null),U=String(t.ru??"").trim().toLowerCase(),q=h(e=>U.length>=3&&String(e??"").toLowerCase().includes(U),"matchPlaceText"),x=k(),R=!t.personal&&!t.partyPin&&!t.naval&&!Y.has(t.stamp),K=[],F=[],Q=new Set;if(U.length>=2){let{npcs:e,shops:a}=xt();for(let r of e)!x&&r.actor.testUserPermission?.(game.user,"OBSERVER")===!1||U.length>=3&&r.locLower.includes(U)&&K.push({uuid:r.actor.uuid,name:r.actor.name,role:r.role,status:r.status});for(let r of a){if(!x&&r.actor.testUserPermission?.(game.user,"OBSERVER")===!1)continue;(N&&r.flagPlace===N||U.length>=3&&(r.flagPlaceNameLower.includes(U)||r.nameLower.includes(U)))&&!Q.has(r.actor.uuid)&&(Q.add(r.actor.uuid),F.push({uuid:r.actor.uuid,name:r.actor.name,profile:r.profile,kind:r.kind}))}}let j=[];try{let e=game.settings.get("vedmak","contracts")?.list??[];for(let a of e)a.status==="done"||a.status==="failed"||!x&&a.visible===!1||(q(a.location)||q(a.title)||q(a.summary))&&j.push({id:a.id,title:a.title||"Заказ",reward:a.reward||""})}catch{}let B=[];try{let e=game.settings.get("vedmak","mysteries")?.list??[];for(let a of e)a.solved||!x&&!a.visible||(q(a.goal)||x&&q(a.notes))&&B.push({id:a.id,goal:a.goal||"Тайна"})}catch{}let O=R?jt():null,A=(()=>{if(!R||!O)return"";let e=O.today||[],a=O.upcoming;if(!e.length&&!a&&!O.canOpenCalendar)return"";let r=e.length?e.map(f=>`
            <div class="vm-fest-row is-today">
              <div class="vm-fest-ico"><i class="${n(f.glyph||"fa-solid fa-star")}"></i></div>
              <div class="vm-fest-meta">
                <div class="vm-fest-head"><b>${n(f.name)}</b><span class="vm-fest-tag">Сегодня</span></div>
                ${f.text?`<p>${n(f.text)}</p>`:""}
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
          `:`<div class="vm-fest-empty">В ближайшие 35 дней крупных праздников нет (${n(O.now?.dateLabel||"")}).</div>`;return`
        <div class="vm-section vm-fest-card">
          <div class="vm-section-title">
            <span><i class="fa-solid fa-wheat-awn"></i> Праздники и ярмарки</span>
            ${O.canOpenCalendar?'<button type="button" class="vm-btn vm-btn-xs" data-act-calendar title="Открыть календарь Континента"><i class="fa-solid fa-calendar-days"></i> Календарь</button>':""}
          </div>
          ${r}
        </div>
      `})(),H=null,X=null;if(R){let e={placeName:t.ru,realmId:t.realm||"",tier:t.tier,settlementActor:c,lng:Number(t.lng),lat:Number(t.lat)};try{let a=game.vedmak?.shop?.previewPlaceMarket?.(e);a&&typeof a.then=="function"?X=a:a&&Array.isArray(a.chips)&&(H=a)}catch{}H||(H=Ht({place:t,realmId:t.realm||"",settlementActor:c,festivalInfo:O,mapId:m}))}let i=R?(()=>{let e=Math.round((H?.buyMult??1)*100),a=Math.round((H?.sellMult??.5)*100),r=typeof game.vedmak?.shop?.openForPlace=="function";return`
        <div class="vm-section vm-mkt-card" data-mkt-card>
          <div class="vm-section-title">
            <span><i class="fa-solid fa-coins"></i> Рынок и торговля</span>
            <span class="vm-mkt-summary" data-mkt-summary title="Ориентир цен в умных лавках поселения">Цены <b>${e}%</b> · Выкуп <b>${a}%</b></span>
          </div>
          <div class="vm-mkt-chips" data-mkt-chips>${Ut(H?.chips)}</div>
          ${t.marketNotes?`<p class="vm-mkt-notes">${n(t.marketNotes)}</p>`:""}
          ${F.length?`
            <div class="vm-mkt-sub">Лавки в городе (${F.length})</div>
            <div class="vm-link-row">
              ${F.slice(0,6).map(f=>`<button type="button" class="vm-btn" data-dos-actor="${n(f.uuid)}" title="Открыть лавку / склад"><i class="fa-solid fa-store"></i> ${n(f.name)}</button>`).join("")}
            </div>
          `:""}
          ${r&&x?`
            <div class="vm-mkt-sub">Быстро открыть лавку</div>
            <div class="vm-mkt-profiles">
              ${Ft.map(f=>`<button type="button" class="vm-btn vm-btn-xs" data-mkt-prof="${f.key}" title="Открыть или создать лавку «${f.label}: ${n(t.ru)}»"><i class="fa-solid ${f.icon}"></i> ${f.label}</button>`).join("")}
            </div>
          `:""}
        </div>
      `})():"",g=st(t.tomeUuids),E=[];for(let e of g){let a=C(fromUuidSync(e));if(!a||a.documentName!=="JournalEntry")continue;let r=qt(a);E.push({uuid:a.uuid,doc:a,name:a.name,icon:r.icon,formatLabel:r.label,subtitle:String(a.flags?.vedmak?.tome?.subtitle??""),isTome:ut(a)})}let Z=x&&typeof(game.vedmak?.tomes?.openCreate??game.vedmak?.tomes?.create)=="function",at=E.length||Z?`
      <div class="vm-section vm-tomes-card">
        <div class="vm-section-title">
          <span><i class="fa-solid fa-book-open"></i> Фолианты, свитки и таблички${E.length?` (${E.length})`:""}</span>
          ${Z?'<button type="button" class="vm-btn vm-btn-xs gold" data-tome-create title="Создать новый ведьмачий фолиант / свиток и привязать к этой точке"><i class="fa-solid fa-plus"></i> Новый</button>':""}
        </div>
        ${E.length?`
          <div class="vm-tome-list">
            ${E.map(e=>`
              <div class="vm-tome-row">
                <button type="button" class="vm-tome-main" data-tome-open="${n(e.uuid)}" title="Открыть «${n(e.name)}»">
                  <i class="fa-solid ${n(e.icon)}"></i>
                  <span class="vm-tome-txt">
                    <b>${n(e.name)}</b>
                    <small>${n(e.formatLabel)}${e.subtitle?` · ${n(e.subtitle)}`:""}</small>
                  </span>
                </button>
                ${x&&e.isTome?`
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
    `:"",D=R?[]:F,W=K.length||D.length||j.length||B.length?`
      <div class="vm-section">
        <div class="vm-section-title">Досье места (${K.length+D.length+j.length+B.length})</div>
        <div class="vm-link-row">
          ${K.slice(0,8).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${n(e.uuid)}" title="НИП · ${n(e.role||"персонаж")}"><i class="fa-solid fa-user"></i> ${n(e.name)}${e.status==="dead"?" ☠":""}</button>`).join("")}
          ${D.slice(0,5).map(e=>`<button type="button" class="vm-btn" data-dos-actor="${n(e.uuid)}" title="Лавка / склад"><i class="fa-solid fa-store"></i> ${n(e.name)}</button>`).join("")}
          ${j.slice(0,5).map(e=>`<button type="button" class="vm-btn gold" data-dos-contract="${n(e.id)}" title="${n(e.reward)}"><i class="fa-solid fa-scroll"></i> ${n(e.title)}</button>`).join("")}
          ${B.slice(0,4).map(e=>`<button type="button" class="vm-btn gold" data-dos-mystery="${n(e.id)}"><i class="fa-solid fa-magnifying-glass"></i> ${n(e.goal)}</button>`).join("")}
        </div>
      </div>
    `:"",z="";if(c?.type==="settlement"){let e=c.system,a=e.siege?.units?.length??0;z=`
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
      `}else c&&(z=`
        <div class="vm-section">
          <div class="vm-section-title">Связанный актёр</div>
          <button type="button" class="vm-btn" data-act-open-actor><i class="fa-solid fa-user"></i> ${n(c.name)}</button>
        </div>
      `);let _=k()||t.personal||t.partyPin&&(!t.authorId||t.authorId===game.user?.id),J=t.personal?null:t.realm||mt(Number(t.lng),Number(t.lat),m),tt=J?Bt(J):"";s.innerHTML=`
      <div class="vm-ins-head">
        <div class="vm-ins-thumb">${v(t.stamp,t.customImg)}</div>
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
        ${i}
        ${A}
        ${at}
        ${W}
        ${w||I?`
          <div class="vm-section">
            <div class="vm-section-title">Сцены и хроники</div>
            <div class="vm-link-row">
              ${w?`<button type="button" class="vm-btn" data-act-view-scene><i class="fa-solid fa-map"></i> Открыть «${n(w.name)}»${M?` · ${n(M.name)}`:""}</button>`:""}
              ${w&&k()?`<button type="button" class="vm-btn gold" data-act-activate-scene><i class="fa-solid fa-people-arrows"></i> Перенести отряд${M?` (${n(M.name)})`:""}</button>`:""}
              ${I?`<button type="button" class="vm-btn" data-act-open-journal><i class="fa-solid fa-book-open"></i> ${n(I.name)}</button>`:""}
            </div>
          </div>
        `:""}
        ${P.length?`
          <div class="vm-section">
            <div class="vm-section-title">Ближайшие пункты</div>
            <div class="vm-nearby-list">
              ${P.map(({p:e,km:a})=>`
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
          <div style="font-size:11px;color:var(--vm-dim)">${ft(t.lng,t.lat,3)}</div>
          <div class="vm-link-row">
            <button type="button" class="vm-btn" data-act-ping title="Поставить пинг на это место (Shift — перенести камеры игроков)"><i class="fa-solid fa-bullseye"></i> Пинг</button>
            ${!t.personal&&!t.naval&&game.vedmak?.shop?.openForPlace?'<button type="button" class="vm-btn gold" data-act-shop title="Открыть или создать умную лавку этого поселения в системе «Ведьмак»"><i class="fa-solid fa-store"></i> Лавка</button>':""}
            ${!t.personal&&!t.naval&&!Y.has(t.stamp)&&(game.vedmak?.inn?.openForPlace||game.vedmak?.inn?.open||game.vedmak?.tavern?.open)?'<button type="button" class="vm-btn gold" data-act-inn title="Открыть корчму и генератор заведений («Покидая Дорогу») для этого поселения"><i class="fa-solid fa-beer-mug-empty"></i> Корчма</button>':""}
            ${!t.personal&&!t.naval&&!Y.has(t.stamp)&&game.vedmak?.contracts?.open?'<button type="button" class="vm-btn gold" data-act-contracts title="Открыть Доску заказов поселения и королевства"><i class="fa-solid fa-scroll"></i> Заказы</button>':""}
            ${k()&&!t.personal&&!t.naval&&game.vedmak?.npcForge?.open?'<button type="button" class="vm-btn gold" data-act-forge-npc title="Создать живого НИП в Кузнице с привязкой к этому городу"><i class="fa-solid fa-user-plus"></i> Выковать НИП</button>':""}
            ${Dt(t)?'<button type="button" class="vm-btn gold" data-act-bank title="Открыть отделение «Континентального банка»"><i class="fa-solid fa-landmark"></i> Континентальный банк</button>':""}
            ${game.vedmak?.continent?.openMapForageDialog?'<button type="button" class="vm-btn gold" data-act-forage title="Поиск алхимических трав и минералов по биому окрестностей"><i class="fa-solid fa-leaf"></i> Искать травы</button>':""}
            ${Rt()?'<button type="button" class="vm-btn gold" data-act-hunt title="Охота и рыбалка («Путь охотника») в окрестностях"><i class="fa-solid fa-paw"></i> Охота / Рыбалка</button>':""}
            ${_?'<button type="button" class="vm-btn gold" data-act-edit><i class="fa-solid fa-pen"></i> Редактировать</button>':""}
            ${k()?'<button type="button" class="vm-btn gold" data-act-snapshot title="Сделать состаренный снимок карты региона в свиток или раздатку"><i class="fa-solid fa-camera-retro"></i> Снимок карты</button>':""}
            ${k()&&!t.personal&&!t.naval&&!Y.has(t.stamp)?'<button type="button" class="vm-btn" data-act-connect-road title="Автоматически проложить плавную дорогу до ближайшего сухопутного тракта"><i class="fa-solid fa-road"></i> Дорога к тракту</button>':""}
            ${k()&&!t.personal?`<button type="button" class="vm-btn" data-act-toggle-gm><i class="fa-solid ${t.gmOnly?"fa-eye":"fa-eye-slash"}"></i> ${t.gmOnly?"Показать игрокам":"Скрыть от игроков"}</button>`:""}
            ${k()&&t.canonical&&t.hasOverride?'<button type="button" class="vm-btn" data-act-reset><i class="fa-solid fa-rotate-left"></i> Канон</button>':""}
            ${_?'<button type="button" class="vm-btn danger" data-act-delete><i class="fa-solid fa-trash"></i> Удалить</button>':""}
          </div>
        </div>
      </div>
    `,s.classList.add("show"),X&&X.then(e=>{if(!e||!s.isConnected||d.current?.type!=="place"||d.current?.id!==t.id)return;let a=s.querySelector("[data-mkt-chips]");a&&Array.isArray(e.chips)&&(a.innerHTML=Ut(e.chips));let r=s.querySelector("[data-mkt-summary]");if(r&&Number.isFinite(Number(e.buyMult))){let f=Math.round(Number(e.buyMult)*100),T=Math.round((Number(e.sellMult)||.5)*100);r.innerHTML=`Цены <b>${f}%</b> · Выкуп <b>${T}%</b>`}}).catch(()=>{}),s.querySelector("[data-ins-close]").onclick=p,s.querySelector("[data-act-calendar]")?.addEventListener("click",()=>{game.vedmak?.calendar?.open?.(),o.closeCurtain?.()});for(let e of s.querySelectorAll("[data-mkt-prof]"))e.addEventListener("click",async()=>{let a=e.dataset.mktProf,r=F.find(T=>T.profile===a);if(r){let T=await fromUuid(r.uuid);if(T){T.sheet?.render({force:!0}),o.closeCurtain?.();return}}await game.vedmak?.shop?.openForPlace?.({name:t.ru,tier:t.tier||3,realmId:t.realm||"",profile:a})&&o.closeCurtain?.()});s.querySelector("[data-tome-create]")?.addEventListener("click",async()=>{let e=game.vedmak?.tomes?.openCreate??game.vedmak?.tomes?.create;if(typeof e!="function")return;let a=await e({name:`Записи: ${t.ru}`,subtitle:t.ru});if(a?.uuid){let r=await St(t,a.uuid,m),f=G(m).find(T=>T.id===t.id)??r??t;b(f)}});for(let e of s.querySelectorAll("[data-tome-open]"))e.addEventListener("click",async()=>{let a=await fromUuid(e.dataset.tomeOpen);a&&(!k()&&!a.testUserPermission?.(game.user,"OBSERVER")||a.sheet?.render({force:!0}))});for(let e of s.querySelectorAll("[data-tome-show]"))e.addEventListener("click",async()=>{let a=await fromUuid(e.dataset.tomeShow);a&&await game.vedmak?.tomes?.show?.(a)});for(let e of s.querySelectorAll("[data-tome-item]"))e.addEventListener("click",async()=>{let a=await fromUuid(e.dataset.tomeItem);a&&await game.vedmak?.tomes?.giveAsItem?.(a)});s.querySelector("[data-act-snapshot]")?.addEventListener("click",()=>{o.captureSnapshot?.({title:t.ru,subtitle:u,place:t})}),s.querySelector("[data-act-wanted-region]")?.addEventListener("click",e=>{let a=e.currentTarget.dataset.actWantedRegion;game.vedmak?.contracts?.open?.({tab:"wanted",region:a}),o.closeCurtain?.()}),s.querySelector("[data-act-open-actor]")?.addEventListener("click",()=>c?.sheet?.render({force:!0})),s.querySelector("[data-act-council]")?.addEventListener("click",()=>game.vedmak?.council?.open?.()),s.querySelector("[data-act-week]")?.addEventListener("click",async()=>{c&&(await game.vedmak?.settlement?.askWeek?.(c),b(t))}),s.querySelector("[data-act-ping]")?.addEventListener("click",e=>{Lt({lng:Number(t.lng),lat:Number(t.lat),mapId:m,pull:k()&&e.shiftKey})}),s.querySelector("[data-act-shop]")?.addEventListener("click",async()=>{await game.vedmak?.shop?.openForPlace?.({name:t.ru,tier:t.tier||"town",realmId:t.realm||""})&&o.closeCurtain?.()}),s.querySelector("[data-act-inn]")?.addEventListener("click",async()=>{let e=Number(t.tier)||3,a=e<=1?"large":e>=4?"small":"medium",r=e<=2,f={placeId:t.id,placeName:t.ru,size:a,bigCity:r,realmId:t.realm||""};if(game.vedmak?.inn?.openForPlace)await game.vedmak.inn.openForPlace(f),o.closeCurtain?.();else if(game.vedmak?.inn?.open)await game.vedmak.inn.open(f),o.closeCurtain?.();else if(game.vedmak?.tavern?.open){let V=await game.vedmak.tavern.open(f)??foundry.applications?.instances?.get?.("vedmak-tavern");V&&!V.locked&&(V.game="inn",V.innOpts&&(V.innOpts.sizeKey=a,V.innOpts.bigCity=r),V.render?.()),o.closeCurtain?.()}}),s.querySelector("[data-act-contracts]")?.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({realmId:t.realm||"",placeName:t.ru})&&o.closeCurtain?.()}),s.querySelector("[data-act-forge-npc]")?.addEventListener("click",()=>{game.vedmak?.npcForge?.open?.({location:t.ru||""}),o.closeCurtain?.()});for(let e of s.querySelectorAll("[data-dos-actor]"))e.addEventListener("click",async()=>{(await fromUuid(e.dataset.dosActor))?.sheet?.render({force:!0})});for(let e of s.querySelectorAll("[data-dos-contract]"))e.addEventListener("click",()=>{game.vedmak?.contracts?.open?.({contractId:e.dataset.dosContract}),o.closeCurtain?.()});for(let e of s.querySelectorAll("[data-dos-mystery]"))e.addEventListener("click",()=>{game.vedmak?.investigation?.open?.({mysteryId:e.dataset.dosMystery}),o.closeCurtain?.()});s.querySelector("[data-act-bank]")?.addEventListener("click",()=>{game.vedmak?.bank?.open?.({placeName:t.ru,realmId:t.realm||""}),o.closeCurtain?.()}),s.querySelector("[data-act-forage]")?.addEventListener("click",()=>{game.vedmak?.continent?.openMapForageDialog?.({lng:Number(t.lng),lat:Number(t.lat),realmId:t.realm||"",realmName:u}),o.closeCurtain?.()}),s.querySelector("[data-act-hunt]")?.addEventListener("click",()=>{let e=t.realm||"",a=game.vedmak?.continent?.detectContinentBiome?.(Number(t.lng),Number(t.lat),e)||"";game.vedmak?.continent?.openMapHuntDialog?.({lng:Number(t.lng),lat:Number(t.lat),biomeKey:a,biome:a,realmId:e,realmName:u,placeName:t.ru||""}),o.closeCurtain?.()}),s.querySelector("[data-act-view-scene]")?.addEventListener("click",async()=>{await w?.view(M?{level:M.id}:{}),o.closeCurtain?.()}),s.querySelector("[data-act-activate-scene]")?.addEventListener("click",async()=>{w&&game.vedmak?.continent?.travelPartyToScene?await game.vedmak.continent.travelPartyToScene(w,{levelId:M?.id??null}):w&&(await w.activate(),M&&await w.view({level:M.id})),o.closeCurtain?.()}),s.querySelector("[data-act-open-journal]")?.addEventListener("click",()=>I?.sheet?.render({force:!0}));for(let e of s.querySelectorAll("[data-route-to]"))e.addEventListener("click",()=>o.ruler?.routeBetween(t.id,e.dataset.routeTo));s.querySelector("[data-act-edit]")?.addEventListener("click",()=>{S({place:t,lng:t.lng,lat:t.lat,personal:t.personal,partyPin:t.partyPin})}),s.querySelector("[data-act-connect-road]")?.addEventListener("click",async()=>{let e=await Pt(t,m,350);if(e){if(e.alreadyConnected){ui.notifications?.info?.(`Поселение «${t.ru}» уже стоит прямо на тракте.`);return}if(e.error){ui.notifications?.warn?.(`В радиусе 350 км от «${t.ru}» не найдено сухопутных трактов.`);return}ui.notifications?.info?.(`Проложена «${e.road.ru}» (${e.distKm} км до тракта «${e.roadName}»).`)}}),s.querySelector("[data-act-toggle-gm]")?.addEventListener("click",async()=>{await dt(t,{...t,gmOnly:!t.gmOnly},m);let e=G(m).find(a=>a.id===t.id);b(e)}),s.querySelector("[data-act-reset]")?.addEventListener("click",async()=>{await pt(t.id,m);let e=G(m).find(a=>a.id===t.id);b(e)}),s.querySelector("[data-act-delete]")?.addEventListener("click",async()=>{t.partyPin?await wt(t.id,m):t.personal?await gt(t.id,m,t.ownerId):await yt(t.id,t.custom,m),p(),ui.notifications?.info?.(`Метка «${t.ru}» удалена с карты (без следов на растре).`)})}h(b,"showPlace");function S({place:t=null,lng:m=0,lat:$=0,personal:u=!1,partyPin:L=!1}={}){let P=o.mapId(),N=L||!!t?.partyPin,C=!N&&(u||!!t?.personal),c=C||N,w=!t?.realm&&!c?mt(m,$):null,M=kt(),I=c?M.filter(i=>i.group==="medallion"||String(i.id||"").startsWith("med_")):M,U=t?.stamp||(c?"med_camp":"town_fortified"),q=I.some(i=>i.id===U)?U:I[0]?.id||(c?"med_camp":"town_fortified"),x=ct().map(i=>i.properties).sort((i,g)=>i.ru.localeCompare(g.ru,"ru")),R=[...game.actors??[]].sort((i,g)=>i.name.localeCompare(g.name,"ru")),K=[...game.scenes??[]].sort((i,g)=>i.name.localeCompare(g.name,"ru")),F=[...game.journal??[]].sort((i,g)=>i.name.localeCompare(g.name,"ru")),Q=k(),j=F.filter(i=>Q||i.testUserPermission?.(game.user,"OBSERVER")),B=j.filter(i=>ut(i)),O=j.filter(i=>!ut(i)),A=st(t?.tomeUuids).filter(i=>{if(Q)return!0;let g=fromUuidSync(i);return!!(g&&g.testUserPermission?.(game.user,"OBSERVER"))}),H=(()=>{let i=[];return B.length&&i.push(`<optgroup label="Ведьмачьи фолианты, свитки и таблички">${B.map(g=>`<option value="${n(g.uuid)}">${n(g.name)}</option>`).join("")}</optgroup>`),O.length&&i.push(`<optgroup label="Прочие журналы">${O.map(g=>`<option value="${n(g.uuid)}">${n(g.name)}</option>`).join("")}</optgroup>`),i.join("")})(),X=`
      <div class="vm-row2">
        <div class="vm-field">
          <label>Название</label>
          <input type="text" name="ru" value="${n(t?.ru||"")}" placeholder="${N?"Например: Наш лагерь / зацепка":C?"Например: Тайник у брода":"Например: Башня Ворона"}">
        </div>
        ${c?`
          <div class="vm-field">
            <label>Видимость</label>
            <input type="text" value="${N?"Всем игрокам и ведущему (метка партии)":"Только вам (личная метка)"}" disabled>
          </div>
        `:`
          <div class="vm-field">
            <label>Ранг поселения</label>
            <select name="tier">
              ${Object.entries(ot).map(([i,g])=>`<option value="${i}" ${Number(t?.tier||3)===Number(i)?"selected":""}>${n(g)}</option>`).join("")}
            </select>
          </div>
        `}
      </div>

      <div class="vm-field">
        <label>${c?"Значок метки (гравёрный медальон)":"3/4-миниатюра постройки или медальон"}</label>
        <div class="vm-stamp-preview-bar">
          <div class="vm-stamp-preview-ico" data-stamp-prev-ico>${v(q,"",{deferPending:!0})}</div>
          <div class="vm-stamp-preview-meta">
            <small>Выбранный значок</small>
            <b data-stamp-prev-lbl>${n(I.find(i=>i.id===q)?.label||q)}</b>
          </div>
          ${c?"":'<input type="text" class="vm-stamp-filter" data-stamp-filter placeholder="Фильтр иконок…" autocomplete="off">'}
        </div>
        <div class="vm-stamp-grid" data-stamp-grid>
          ${I.map(i=>`
            <button type="button" class="vm-stamp-opt ${i.id===q?"selected":""}" data-stamp-id="${n(i.id)}" data-stamp-label="${n(i.label)}" title="${n(i.label)}">
              <span class="vm-stamp-thumb">${v(i.id,"",{deferPending:!0})}</span>
              <span class="vm-stamp-name">${n(i.label)}</span>
            </button>
          `).join("")}
        </div>
        <input type="hidden" name="stamp" value="${n(q)}">
      </div>

      ${c?"":`
        <div class="vm-row3">
          <div class="vm-field">
            <label>Королевство / край</label>
            <select name="realm">
              <option value="">— Дикие земли —</option>
              ${x.map(i=>`<option value="${n(i.id)}" ${(t?.realm??w?.id??"")===i.id?"selected":""}>${n(i.ru)}</option>`).join("")}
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
              ${R.map(i=>`<option value="${n(i.uuid)}" ${t?.actorUuid===i.uuid?"selected":""}>[${n(i.type)}] ${n(i.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Сцена</label>
            <select name="sceneUuid">
              <option value="">— нет —</option>
              ${K.map(i=>`<option value="${n(i.uuid)}" ${t?.sceneUuid===i.uuid?"selected":""}>${n(i.name)}</option>`).join("")}
            </select>
          </div>
          <div class="vm-field">
            <label>Этаж прибытия (v14)</label>
            <select name="sceneLevelId">
              <option value="">— стартовый этаж —</option>
              ${(()=>{let i=t?.sceneUuid?fromUuidSync(t.sceneUuid):null;return(i?.levels?.sorted?[...i.levels.sorted]:[]).map(E=>`<option value="${n(E.id)}" ${t?.sceneLevelId===E.id?"selected":""}>${n(E.name)}</option>`).join("")})()}
            </select>
          </div>
          <div class="vm-field">
            <label>Журнал</label>
            <select name="journalUuid">
              <option value="">— нет —</option>
              ${F.map(i=>`<option value="${n(i.uuid)}" ${t?.journalUuid===i.uuid?"selected":""}>${n(i.name)}</option>`).join("")}
            </select>
          </div>
        </div>
      `}

      <div class="vm-field">
        <label>Описание ${C?"(только для вас)":"(видно всей партии)"}</label>
        <textarea name="desc" rows="2">${n(t?.desc||"")}</textarea>
      </div>

      ${c?"":`
        <div class="vm-field">
          <label>Заметки о рынке и торговле (видно игрокам)</label>
          <textarea name="marketNotes" rows="2" placeholder="Специализация ярмарки, ремесленные гильдии, пошлины…">${n(t?.marketNotes||"")}</textarea>
        </div>
      `}

      <div class="vm-field">
        <label>Привязанные фолианты, свитки и таблички</label>
        <div class="vm-tome-chips" data-tome-chips></div>
        ${j.length?`
          <div class="vm-tome-pick-row">
            <select data-tome-pick>
              <option value="">— Выбрать фолиант или журнал —</option>
              ${H}
            </select>
            <button type="button" class="vm-btn" data-tome-add><i class="fa-solid fa-plus"></i> Привязать</button>
          </div>
        `:'<div class="vm-tome-empty">Нет доступных фолиантов или журналов для привязки.</div>'}
      </div>

      ${c?"":`
        <div class="vm-field">
          <label>Тайные заметки ведущего</label>
          <textarea name="gmNotes" rows="2">${n(t?.gmNotes||"")}</textarea>
        </div>
        <label class="vm-check"><input type="checkbox" name="gmOnly" ${t?.gmOnly?"checked":""}> Скрыть метку от игроков (только ведущему)</label>
      `}
    `;y(t?`Редактировать: ${t.ru}`:N?"Новая метка партии":C?"Новая личная метка":"Новое поселение / метка",X,(i,g)=>{l(i);let E=i.querySelector('input[name="stamp"]'),Z=i.querySelector("[data-stamp-prev-ico]"),at=i.querySelector("[data-stamp-prev-lbl]"),D=i.querySelector("[data-stamp-filter]"),nt=[...i.querySelectorAll("[data-stamp-id]")];for(let e of nt)e.onclick=()=>{nt.forEach(a=>a.classList.remove("selected")),e.classList.add("selected"),E.value=e.dataset.stampId,Z&&(Z.innerHTML=v(e.dataset.stampId)),at&&(at.textContent=e.dataset.stampLabel||e.dataset.stampId)};D&&(D.oninput=()=>{let e=D.value.trim().toLowerCase();for(let a of nt){let r=(a.dataset.stampLabel||a.dataset.stampId||"").toLowerCase();a.style.display=!e||r.includes(e)?"":"none"}});let W=i.querySelector('select[name="sceneUuid"]'),z=i.querySelector('select[name="sceneLevelId"]');W&&z&&W.addEventListener("change",()=>{let e=W.value?fromUuidSync(W.value):null,a=e?.levels?.sorted?[...e.levels.sorted]:[];z.innerHTML='<option value="">— стартовый этаж —</option>'+a.map(r=>`<option value="${n(r.id)}">${n(r.name)}</option>`).join("")});let _=i.querySelector("[data-tome-chips]"),J=i.querySelector("[data-tome-pick]"),tt=h(()=>{if(_){if(!A.length){_.innerHTML='<span class="vm-tome-none">Пока ничего не привязано</span>';return}_.innerHTML=A.map(e=>{let a=fromUuidSync(e),r=qt(a),f=a?.name||e;return`
            <span class="vm-tome-chip">
              <i class="fa-solid ${n(r.icon)}"></i>
              <span>${n(f)}</span>
              <button type="button" data-tome-rm="${n(e)}" title="Отвязать">&times;</button>
            </span>
          `}).join("");for(let e of _.querySelectorAll("[data-tome-rm]"))e.onclick=()=>{A=A.filter(a=>a!==e.dataset.tomeRm),tt()}}},"renderTomeChips");tt(),i.querySelector("[data-tome-add]")?.addEventListener("click",()=>{let e=String(J?.value||"").trim();e&&(A.includes(e)||(A=st([...A,e]),tt()),J&&(J.value=""))}),i.querySelector("[data-m-save]").onclick=async()=>{let e=h(f=>i.querySelector(`[name="${f}"]`)?.value??"","val"),a={ru:e("ru").trim()||(N?"Метка партии":C?"Моя метка":"Новое поселение"),tier:c?4:Number(e("tier")||3),stamp:E.value,realm:c?"":e("realm"),scale:c?1:Number(e("scale")||1),customImg:c?"":e("customImg").trim(),actorUuid:c?"":e("actorUuid"),sceneUuid:c?"":e("sceneUuid"),sceneLevelId:c?"":e("sceneLevelId"),journalUuid:c?"":e("journalUuid"),tomeUuids:A,marketNotes:c?"":e("marketNotes").trim(),desc:e("desc").trim(),gmNotes:c?"":e("gmNotes").trim(),gmOnly:c?N?!!t?.gmOnly:!1:!!i.querySelector('[name="gmOnly"]')?.checked,lng:Number(t?.lng??m),lat:Number(t?.lat??$),personal:C,partyPin:N},r=await dt(t,a,P);g(),r&&b(G(P).find(f=>f.id===r.id)??r)}})}h(S,"openPlaceModal"),Object.assign(d,{showPlace:b,openPlaceModal:S})}h(Jt,"installPlaces");export{Jt as installPlaces};
