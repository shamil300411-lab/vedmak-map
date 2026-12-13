/* vedmak-map Radmin VPN bundle (code-split) — built from module/main.mjs */
import{p as m,r as o}from"./chunk-7YKKMSQA.mjs";import{a as u}from"./chunk-PJL4UZ3E.mjs";var w=[["#e8c06c","Золото"],["#c8bca0","Пергамент"],["#d94b32","Алый"],["#a83a2c","Терракота"],["#4a8ad4","Лазурь"],["#38b6c4","Бирюза"],["#46a86c","Изумруд"],["#9b5de5","Аметист"],["#d64584","Пурпур"],["#e07a2c","Янтарь"],["#f4f1ea","Белый"],["#181a20","Обсидиан"]];function x(r,n="#c8bca0"){let e=String(r||"").trim();return/^#[0-9a-fA-F]{6}$/.test(e)?e.toLowerCase():/^#[0-9a-fA-F]{3}$/.test(e)?`#${e[1]}${e[1]}${e[2]}${e[2]}${e[3]}${e[3]}`.toLowerCase():n}u(x,"normHex");function h(r,n,e,i=!0){let t=x(e);return`
      <div class="vm-field" data-clr-wrap="${o(r)}">
        <label>${o(n)}</label>
        <div style="display:flex;gap:6px;align-items:center">
          <input type="color" data-clr-inp="${o(r)}" value="${o(t)}" style="width:42px;height:30px;padding:2px;flex:0 0 42px;cursor:pointer">
          <input type="text" data-clr-hex="${o(r)}" value="${o(t)}" maxlength="7" placeholder="#RRGGBB" style="font-family:monospace;font-size:12px">
        </div>
        ${i?`
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">
            ${w.map(([a,l])=>`
              <button type="button" data-clr-sw="${o(r)}" data-sw-val="${a}" title="${o(l)} (${a})"
                style="width:16px;height:16px;border-radius:3px;border:1px solid rgba(255,255,255,0.32);background:${a};padding:0;cursor:pointer"></button>
            `).join("")}
          </div>
        `:""}
      </div>
    `}u(h,"renderColorPickerHTML");function y(r,n=null){for(let e of r.querySelectorAll("[data-clr-wrap]")){let i=e.dataset.clrWrap,t=e.querySelector(`[data-clr-inp="${i}"]`),a=e.querySelector(`[data-clr-hex="${i}"]`);if(!(!t||!a)){t.addEventListener("input",()=>{a.value=t.value.toLowerCase(),n?.(i,t.value.toLowerCase())}),a.addEventListener("input",()=>{let l=a.value.trim();/^#[0-9a-fA-F]{6}$/.test(l)&&(t.value=l.toLowerCase(),n?.(i,l.toLowerCase()))}),a.addEventListener("blur",()=>{let l=x(a.value,t.value);t.value=l,a.value=l});for(let l of e.querySelectorAll(`[data-clr-sw="${i}"]`))l.onclick=()=>{let c=l.dataset.swVal.toLowerCase();t.value=c,a.value=c,n?.(i,c)}}}}u(y,"bindColorPickers");function S(r,n,e="#c8bca0"){let i=r.querySelector(`[data-clr-hex="${n}"]`)?.value,t=r.querySelector(`[data-clr-inp="${n}"]`)?.value;return x(i||t,e)}u(S,"getPickedColor");function L(r,n,e){let i=x(e),t=r.querySelector(`[data-clr-inp="${n}"]`),a=r.querySelector(`[data-clr-hex="${n}"]`);t&&(t.value=i),a&&(a.value=i)}u(L,"setPickedColor");var b=[[.7,"Тонкая"],[1.3,"Обычная"],[2.2,"Средняя"],[3.6,"Жирная"]];function d(r,n=1.4){let e=Number(r);return Number.isFinite(e)?Math.round(Math.max(.3,Math.min(8,e))*10)/10:n}u(d,"clampWidth");function q(r,n,e=1.4){let i=d(e,1.4);return`
      <div class="vm-field" data-wid-wrap="${o(r)}">
        <label>${o(n)}</label>
        <div style="display:flex;gap:8px;align-items:center">
          <input type="range" data-wid-rng="${o(r)}" min="0.3" max="8.0" step="0.1" value="${i}" style="flex:1 1 auto">
          <input type="number" data-wid-num="${o(r)}" min="0.3" max="8.0" step="0.1" value="${i}" style="width:66px;flex:0 0 66px;text-align:center">
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">
          ${b.map(([t,a])=>`
            <button type="button" class="vm-btn" data-wid-pre="${o(r)}" data-wid-val="${t}"
              style="padding:1px 7px;height:21px;font-size:10.5px">${o(a)} (${t})</button>
          `).join("")}
        </div>
      </div>
    `}u(q,"renderWidthPickerHTML");function A(r){for(let n of r.querySelectorAll("[data-wid-wrap]")){let e=n.dataset.widWrap,i=n.querySelector(`[data-wid-rng="${e}"]`),t=n.querySelector(`[data-wid-num="${e}"]`);if(!(!i||!t)){i.addEventListener("input",()=>{t.value=i.value}),t.addEventListener("input",()=>{let a=Number(t.value);Number.isFinite(a)&&a>=.3&&a<=8&&(i.value=String(Math.round(a*10)/10))}),t.addEventListener("blur",()=>{let a=d(t.value,Number(i.value)||1.4);t.value=String(a),i.value=String(a)});for(let a of n.querySelectorAll(`[data-wid-pre="${e}"]`))a.onclick=()=>{let l=d(a.dataset.widVal,1.4);i.value=String(l),t.value=String(l)}}}}u(A,"bindWidthPickers");function E(r,n,e=1.4){let i=r.querySelector(`[data-wid-num="${n}"]`)?.value,t=r.querySelector(`[data-wid-rng="${n}"]`)?.value;return d(i??t,e)}u(E,"getPickedWidth");function F(r,n){if(!Array.isArray(n)||!n.length)return r;if(!r||!Number.isFinite(r[0]))return n[Math.floor(n.length/2)];let e=n[0],i=1/0;for(let t=1;t<n.length;t++){let a=n[t-1],l=n[t],c=l[0]-a[0],s=l[1]-a[1],v=c*c+s*s,p=v>1e-12?((r[0]-a[0])*c+(r[1]-a[1])*s)/v:0;p=Math.max(0,Math.min(1,p));let f=[a[0]+p*c,a[1]+p*s],$=m(r,f);$<i&&(i=$,e=f)}return[Number(e[0].toFixed(4)),Number(e[1].toFixed(4))]}u(F,"nearestPointOnLine");export{w as a,x as b,h as c,y as d,S as e,L as f,d as g,q as h,A as i,E as j,F as k};
