/**
 * inspector-ui.mjs — общие элементы окон инспектора карты: палитра цвета и толщины линии (быстрые образцы,
 * ручной ввод), разбор цвета и ближайшая точка линии. Без состояния — их берут все части инспектора.
 */

import { escHtml, haversineKm } from "./store.mjs";

export const QUICK_BORDER_SWATCHES = [
  ["#e8c06c", "Золото"],
  ["#c8bca0", "Пергамент"],
  ["#d94b32", "Алый"],
  ["#a83a2c", "Терракота"],
  ["#4a8ad4", "Лазурь"],
  ["#38b6c4", "Бирюза"],
  ["#46a86c", "Изумруд"],
  ["#9b5de5", "Аметист"],
  ["#d64584", "Пурпур"],
  ["#e07a2c", "Янтарь"],
  ["#f4f1ea", "Белый"],
  ["#181a20", "Обсидиан"]
];

export function normHex(v, fallback = "#c8bca0") {
  const s = String(v || "").trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
  }
  return fallback;
}

export function renderColorPickerHTML(idKey, label, initColor, withSwatches = true) {
  const hex = normHex(initColor);
  return `
      <div class="vm-field" data-clr-wrap="${escHtml(idKey)}">
        <label>${escHtml(label)}</label>
        <div style="display:flex;gap:6px;align-items:center">
          <input type="color" data-clr-inp="${escHtml(idKey)}" value="${escHtml(hex)}" style="width:42px;height:30px;padding:2px;flex:0 0 42px;cursor:pointer">
          <input type="text" data-clr-hex="${escHtml(idKey)}" value="${escHtml(hex)}" maxlength="7" placeholder="#RRGGBB" style="font-family:monospace;font-size:12px">
        </div>
        ${withSwatches ? `
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">
            ${QUICK_BORDER_SWATCHES.map(([ sw, title ]) => `
              <button type="button" data-clr-sw="${escHtml(idKey)}" data-sw-val="${sw}" title="${escHtml(title)} (${sw})"
                style="width:16px;height:16px;border-radius:3px;border:1px solid rgba(255,255,255,0.32);background:${sw};padding:0;cursor:pointer"></button>
            `).join("")}
          </div>
        ` : ""}
      </div>
    `;
}

export function bindColorPickers(root, onManualChange = null) {
  for (const wrap of root.querySelectorAll("[data-clr-wrap]")) {
    const key = wrap.dataset.clrWrap;
    const inp = wrap.querySelector(`[data-clr-inp="${key}"]`);
    const hex = wrap.querySelector(`[data-clr-hex="${key}"]`);
    if (!inp || !hex) continue;
    inp.addEventListener("input", () => {
      hex.value = inp.value.toLowerCase();
      onManualChange?.(key, inp.value.toLowerCase());
    });
    hex.addEventListener("input", () => {
      const v = hex.value.trim();
      if (/^#[0-9a-fA-F]{6}$/.test(v)) {
        inp.value = v.toLowerCase();
        onManualChange?.(key, v.toLowerCase());
      }
    });
    hex.addEventListener("blur", () => {
      const n = normHex(hex.value, inp.value);
      inp.value = n;
      hex.value = n;
    });
    for (const sw of wrap.querySelectorAll(`[data-clr-sw="${key}"]`)) {
      sw.onclick = () => {
        const c = sw.dataset.swVal.toLowerCase();
        inp.value = c;
        hex.value = c;
        onManualChange?.(key, c);
      };
    }
  }
}

export function getPickedColor(root, key, fallback = "#c8bca0") {
  const hex = root.querySelector(`[data-clr-hex="${key}"]`)?.value;
  const inp = root.querySelector(`[data-clr-inp="${key}"]`)?.value;
  return normHex(hex || inp, fallback);
}

export function setPickedColor(root, key, val) {
  const n = normHex(val);
  const inp = root.querySelector(`[data-clr-inp="${key}"]`);
  const hex = root.querySelector(`[data-clr-hex="${key}"]`);
  if (inp) inp.value = n;
  if (hex) hex.value = n;
}

export const QUICK_BORDER_WIDTHS = [
  [0.7, "Тонкая"],
  [1.3, "Обычная"],
  [2.2, "Средняя"],
  [3.6, "Жирная"]
];

export function clampWidth(v, fallback = 1.4) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.max(0.3, Math.min(8.0, n)) * 10) / 10;
}

export function renderWidthPickerHTML(idKey, label, initWidth = 1.4) {
  const w = clampWidth(initWidth, 1.4);
  return `
      <div class="vm-field" data-wid-wrap="${escHtml(idKey)}">
        <label>${escHtml(label)}</label>
        <div style="display:flex;gap:8px;align-items:center">
          <input type="range" data-wid-rng="${escHtml(idKey)}" min="0.3" max="8.0" step="0.1" value="${w}" style="flex:1 1 auto">
          <input type="number" data-wid-num="${escHtml(idKey)}" min="0.3" max="8.0" step="0.1" value="${w}" style="width:66px;flex:0 0 66px;text-align:center">
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">
          ${QUICK_BORDER_WIDTHS.map(([ val, title ]) => `
            <button type="button" class="vm-btn" data-wid-pre="${escHtml(idKey)}" data-wid-val="${val}"
              style="padding:1px 7px;height:21px;font-size:10.5px">${escHtml(title)} (${val})</button>
          `).join("")}
        </div>
      </div>
    `;
}

export function bindWidthPickers(root) {
  for (const wrap of root.querySelectorAll("[data-wid-wrap]")) {
    const key = wrap.dataset.widWrap;
    const rng = wrap.querySelector(`[data-wid-rng="${key}"]`);
    const num = wrap.querySelector(`[data-wid-num="${key}"]`);
    if (!rng || !num) continue;
    rng.addEventListener("input", () => {
      num.value = rng.value;
    });
    num.addEventListener("input", () => {
      const n = Number(num.value);
      if (Number.isFinite(n) && n >= 0.3 && n <= 8.0) {
        rng.value = String(Math.round(n * 10) / 10);
      }
    });
    num.addEventListener("blur", () => {
      const w = clampWidth(num.value, Number(rng.value) || 1.4);
      num.value = String(w);
      rng.value = String(w);
    });
    for (const btn of wrap.querySelectorAll(`[data-wid-pre="${key}"]`)) {
      btn.onclick = () => {
        const w = clampWidth(btn.dataset.widVal, 1.4);
        rng.value = String(w);
        num.value = String(w);
      };
    }
  }
}

export function getPickedWidth(root, key, fallback = 1.4) {
  const num = root.querySelector(`[data-wid-num="${key}"]`)?.value;
  const rng = root.querySelector(`[data-wid-rng="${key}"]`)?.value;
  return clampWidth(num ?? rng, fallback);
}

export function nearestPointOnLine(clickCoord, coords) {
  if (!Array.isArray(coords) || !coords.length) return clickCoord;
  if (!clickCoord || !Number.isFinite(clickCoord[0])) return coords[Math.floor(coords.length / 2)];
  let best = coords[0], bestD = Infinity;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    let t = l2 > 1e-12 ? ((clickCoord[0] - a[0]) * dx + (clickCoord[1] - a[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const q = [a[0] + t * dx, a[1] + t * dy];
    const d = haversineKm(clickCoord, q);
    if (d < bestD) { bestD = d; best = q; }
  }
  return [Number(best[0].toFixed(4)), Number(best[1].toFixed(4))];
}
