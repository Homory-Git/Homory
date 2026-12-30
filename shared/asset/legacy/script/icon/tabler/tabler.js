import { readLabels, readLocale } from "../../base/labels.js";
import { fetchJson } from "../../base/http.js";
import { buildSvgString, generateCode, reactName } from "./svg.js";
import { buildLexicon, buildQueryTerms, scoreIcon, sortEntries } from "./query.js";

const PAGE_SIZE = 96;
const OTHER_CAT = "__other";
const PREFS_KEY = "homory-icon-prefs";
const FAVS_KEY = "homory-icon-favs";

const COLORS = [
  { value: "currentColor", labelKey: "color_current" },
  { value: "#e06c75", labelKey: "color_red" },
  { value: "#e08e5a", labelKey: "color_orange" },
  { value: "#cc9f3c", labelKey: "color_yellow" },
  { value: "#62b07b", labelKey: "color_green" },
  { value: "#4fa8b8", labelKey: "color_cyan" },
  { value: "#6a94de", labelKey: "color_blue" },
  { value: "#a589db", labelKey: "color_purple" }
];

const PICKER_PRESETS = COLORS.slice(1).concat([
  { value: "#7d8590", labelKey: "color_gray" }
]);

const SORTS = ["name-asc", "name-desc"];

const FORMATS = [
  { id: "svg", label: "SVG" },
  { id: "jsx", label: "JSX" },
  { id: "css", label: "CSS" },
  { id: "datauri", label: "Data URI" }
];

const STAR_SVG =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873l-6.158 -3.245" /></svg>';

const LABELS = readLabels();
const TABLER_DATA = (() => {
  const node = document.getElementById("tabler-data");
  try {
    const parsed = node ? JSON.parse(node.textContent || "{}") : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
})();
const CAT_ZH = TABLER_DATA.categories || {};
const lexicon = buildLexicon(TABLER_DATA.search || {});
const currentLang = readLocale();

const searchWrap = document.getElementById("search-wrap");
const searchInput = document.getElementById("search-input");
const searchClear = document.getElementById("search-clear");
const sortSelect = document.getElementById("sort-select");
const categorySelect = document.getElementById("category-select");
const styleSeg = document.getElementById("style-seg");
const gridSizeSlider = document.getElementById("grid-size");
const gridSizeOut = document.getElementById("grid-size-out");
const strokeSlider = document.getElementById("stroke-slider");
const strokeOut = document.getElementById("stroke-out");
const favToggle = document.getElementById("fav-toggle");
const favToggleText = document.getElementById("fav-toggle-text");
const swatchesToolbar = document.getElementById("swatches");
const resetFiltersBtn = document.getElementById("reset-filters");

const resultsCount = document.getElementById("results-count");
const resultsSet = document.getElementById("results-set");
const iconGrid = document.getElementById("icon-grid");
const emptyState = document.getElementById("empty-state");
const emptyTitle = document.getElementById("empty-title");
const emptyDesc = document.getElementById("empty-desc");
const emptyClear = document.getElementById("empty-clear");
const loadMoreWrap = document.getElementById("load-more-wrap");
const loadMoreBtn = document.getElementById("load-more");

const dialogEl = document.getElementById("icon-dialog");
const dialogBody = document.getElementById("dialog-body");
const dialogTitle = document.getElementById("dialog-title");
const dialogStyleTag = document.getElementById("dialog-style-tag");
const dialogFav = document.getElementById("dialog-fav");
const dialogClose = document.getElementById("dialog-close");
const previewGlyph = document.getElementById("preview-glyph");
const dialogStyleSeg = document.getElementById("dialog-style-seg");
const dlgSize = document.getElementById("dialog-size");
const dlgSizeOut = document.getElementById("dialog-size-out");
const dlgStroke = document.getElementById("dialog-stroke");
const dlgStrokeOut = document.getElementById("dialog-stroke-out");
const dlgSwatches = document.getElementById("dialog-swatches");
const downloadSvgBtn = document.getElementById("download-svg");
const downloadPngBtn = document.getElementById("download-png");
const quickCopies = document.getElementById("quick-copies");
const metaList = document.getElementById("meta-list");
const codeTabbar = document.getElementById("code-tabbar");
const codePanel = document.getElementById("dialog-code-panel");
const codeEl = document.getElementById("dialog-code");
const copyCodeBtn = document.getElementById("copy-code");
const relatedBlock = document.getElementById("related-block");
const relatedRow = document.getElementById("related-row");
const dialogPrev = document.getElementById("dialog-prev");
const dialogPos = document.getElementById("dialog-pos");
const dialogNext = document.getElementById("dialog-next");
const toastEl = document.getElementById("toast");
const pickerEl = document.getElementById("color-picker");
const pickerPresets = document.getElementById("color-picker-presets");
const pickerArea = document.getElementById("color-picker-area");
const pickerThumb = document.getElementById("color-picker-thumb");
const pickerHue = document.getElementById("color-picker-hue");
const pickerPreview = document.getElementById("color-picker-preview");
const pickerHex = document.getElementById("color-picker-hex");
const pickerClose = document.getElementById("color-picker-close");

const state = {
  q: "",
  style: "all",
  category: "all",
  sort: "name-asc",
  gridSize: 28,
  stroke: 2,
  color: "currentColor",
  fav: false,
  limit: PAGE_SIZE,
  modal: null,
  modalSize: 96,
  format: "svg"
};

const picker = {
  open: false,
  trigger: null,
  h: 0,
  s: 0,
  v: 0,
  hex: "#0070f3",
  dragging: false
};

const SET_META = { id: "tabler" };

let loaded = false;
let loadFailed = false;
let CATEGORIES = [];
let CATEGORY_COUNTS = {};
let ICONS = [];
let ICON_MAP = {};
let ICONS_BY_CAT = {};
let PAYLOAD = { outline: {}, filled: {} };
let LIST = [];
let LIST_INDEX = new Map();
let renderedCount = 0;
let glyphFrame = 0;
let favs = [];
let urlTimer = null;
let toastTimer = null;

function loadStoredPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    if (!raw) return;
    if (typeof raw.gridSize === "number" && raw.gridSize >= 16 && raw.gridSize <= 48) {
      state.gridSize = Math.round(raw.gridSize / 2) * 2;
    }
    if (typeof raw.stroke === "number" && raw.stroke >= 0.5 && raw.stroke <= 3) {
      state.stroke = Math.round(raw.stroke * 2) / 2;
    }
    if (
      typeof raw.color === "string" &&
      (raw.color === "currentColor" || /^#[0-9a-f]{6}$/i.test(raw.color))
    ) {
      state.color = raw.color === "currentColor" ? "currentColor" : raw.color.toLowerCase();
    }
  } catch (e) {
    /* ignore */
  }
}

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        gridSize: state.gridSize,
        stroke: state.stroke,
        color: state.color
      })
    );
  } catch (e) {
    /* ignore */
  }
}

function loadFavs() {
  try {
    const arr = JSON.parse(localStorage.getItem(FAVS_KEY) || "[]");
    if (Array.isArray(arr)) {
      return arr.filter((k) => typeof k === "string" && k.indexOf(":") > 0);
    }
  } catch (e) {
    /* ignore */
  }
  return [];
}

function saveFavs() {
  try {
    localStorage.setItem(FAVS_KEY, JSON.stringify(favs));
  } catch (e) {
    /* ignore */
  }
}

function favKey(style, name) {
  return style + ":" + name;
}

function isFav(style, name) {
  return favs.indexOf(favKey(style, name)) !== -1;
}

function t(key) {
  const val = LABELS[key];
  return val === undefined ? key : val;
}

function fmtT(key, params) {
  return t(key).replace(/\{(\w+)\}/g, (m, k) => (params[k] !== undefined ? params[k] : m));
}

function catLabel(c) {
  if (c === OTHER_CAT) return t("cat_uncategorized");
  if (currentLang === "zh") return CAT_ZH[c] || c;
  return c;
}

function catOf(icon) {
  return icon.c || OTHER_CAT;
}

function parseNum(v) {
  const n = parseFloat(v);
  return isNaN(n) ? 0 : n;
}

function hasStyle(name, style) {
  return Object.prototype.hasOwnProperty.call(PAYLOAD[style] || {}, name);
}

function loadData() {
  loadFailed = false;
  loaded = false;
  resultsCount.textContent = t("loading");
  emptyState.hidden = true;

  Promise.all([
    fetchJson("{{cdn:json/core/icon/tabler/catalog.json}}"),
    fetchJson("{{cdn:json/core/icon/tabler/outline.json}}"),
    fetchJson("{{cdn:json/core/icon/tabler/filled.json}}")
  ])
    .then(([catalog, outline, filled]) => {
      initData(catalog, outline, filled);
    })
    .catch(() => {
      showLoadError();
    });
}

function showLoadError() {
  loaded = false;
  loadFailed = true;
  resultsCount.textContent = t("load_error");
  iconGrid.hidden = true;
  iconGrid.innerHTML = "";
  loadMoreWrap.hidden = true;
  emptyState.hidden = false;
  emptyTitle.textContent = t("load_error");
  emptyDesc.textContent = t("load_error_desc");
  emptyClear.textContent = t("retry");
}

function initData(catalog, outline, filled) {
  PAYLOAD = { outline: outline || {}, filled: filled || {} };
  CATEGORIES = Array.isArray(catalog.categories) ? catalog.categories.slice() : [];

  ICONS = [];
  ICON_MAP = {};
  ICONS_BY_CAT = {};
  CATEGORY_COUNTS = {};

  const rows = catalog.icons || [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const name = row[0];
    const cat = row[1] || "";
    const tagsStr = row[2] || "";
    const tags = tagsStr ? tagsStr.split("\n") : [];
    const icon = {
      n: name,
      c: cat,
      tags,
      search: (name + "\n" + tagsStr + "\n" + cat).toLowerCase()
    };
    ICONS.push(icon);
    ICON_MAP[name] = icon;
    CATEGORY_COUNTS[cat] = (CATEGORY_COUNTS[cat] || 0) + 1;
    if (!ICONS_BY_CAT[cat]) ICONS_BY_CAT[cat] = [];
    ICONS_BY_CAT[cat].push(icon);
  }

  loaded = true;
  resultsSet.textContent = t("set_name");
  buildCategoryOptions();
  applyUrlState();
}

function zhCategoryText(icon) {
  const c = catOf(icon);
  if (c === OTHER_CAT) return CAT_ZH[OTHER_CAT] || "";
  return CAT_ZH[c] || c || "";
}

function refreshList() {
  const q = state.q.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/) : [];
  const relevance = tokens.length > 0;
  const terms = relevance ? buildQueryTerms(tokens, lexicon) : [];
  const res = [];

  if (state.fav) {
    for (let fi = favs.length - 1; fi >= 0; fi--) {
      const key = favs[fi];
      const sep = key.indexOf(":");
      const style = key.slice(0, sep);
      const name = key.slice(sep + 1);
      const icon = ICON_MAP[name];
      if (!icon || !hasStyle(name, style)) continue;
      if (state.style !== "all" && style !== state.style) continue;
      if (state.category !== "all" && catOf(icon) !== state.category) continue;
      let sc = 0;
      if (relevance) {
        sc = scoreIcon(icon, terms, zhCategoryText);
        if (sc < 0) continue;
      }
      res.push({ i: icon, s: style, score: sc });
    }
  } else {
    const fillOnly = state.style === "filled";
    for (let idx = 0; idx < ICONS.length; idx++) {
      const ic = ICONS[idx];
      if (fillOnly && !hasStyle(ic.n, "filled")) continue;
      if (!fillOnly && !hasStyle(ic.n, "outline")) continue;
      if (state.category !== "all" && catOf(ic) !== state.category) continue;
      let score = 0;
      if (relevance) {
        score = scoreIcon(ic, terms, zhCategoryText);
        if (score < 0) continue;
      }
      res.push({ i: ic, s: fillOnly ? "filled" : "outline", score });
    }
  }

  sortEntries(res, state.sort, relevance);
  LIST = res;
  LIST_INDEX = new Map();
  for (let i = 0; i < res.length; i++) {
    const name = res[i].i.n;
    if (!LIST_INDEX.has(name)) LIST_INDEX.set(name, i);
  }
}

function createCell(entry) {
  const icon = entry.i;
  const style = entry.s;
  const fav = isFav(style, icon.n);

  const cell = document.createElement("div");
  cell.className = "icon-cell" + (fav ? " is-fav" : "");
  cell.setAttribute("data-name", icon.n);
  cell.setAttribute("data-style", style);

  const card = document.createElement("button");
  card.type = "button";
  card.className = "icon-card";
  card.title = icon.n + (icon.tags.length ? " — " + icon.tags.join(", ") : "");
  card.setAttribute("aria-label", icon.n);

  const glyph = document.createElement("span");
  glyph.className = "icon-glyph";
  glyph.innerHTML = buildSvgString(PAYLOAD, icon.n, style, state.gridSize, state.stroke, "currentColor");
  if (state.color !== "currentColor") glyph.style.color = state.color;

  const nm = document.createElement("span");
  nm.className = "icon-name";
  nm.textContent = icon.n;

  card.appendChild(glyph);
  card.appendChild(nm);

  const favBtn = document.createElement("button");
  favBtn.type = "button";
  favBtn.className = "icon-fav";
  favBtn.setAttribute("aria-pressed", fav ? "true" : "false");
  favBtn.setAttribute("aria-label", t(fav ? "fav_remove" : "fav_add"));
  favBtn.title = t(fav ? "fav_remove" : "fav_add");
  favBtn.innerHTML = STAR_SVG;

  cell.appendChild(card);
  cell.appendChild(favBtn);
  return cell;
}

function updateEmptyState() {
  const noFavsAtAll = state.fav && favs.length === 0;
  emptyTitle.textContent = t(noFavsAtAll ? "empty_fav_title" : "empty_title");
  emptyDesc.textContent = t(noFavsAtAll ? "empty_fav_desc" : "empty_desc");
  emptyClear.textContent = t("empty_clear");
}

function updateGridMeta(end) {
  const total = LIST.length;
  if (end >= total) {
    resultsCount.textContent = fmtT("results_all", { total: String(total) });
    loadMoreWrap.hidden = true;
  } else {
    resultsCount.textContent = fmtT("results_showing", {
      from: "1",
      to: String(end),
      total: String(total)
    });
    loadMoreWrap.hidden = false;
    loadMoreBtn.textContent = fmtT("load_more", { n: String(total - end) });
  }
}

function appendGridRange(from, to) {
  if (to <= from) return;
  const frag = document.createDocumentFragment();
  for (let i = from; i < to; i++) frag.appendChild(createCell(LIST[i]));
  iconGrid.appendChild(frag);
}

function renderGrid() {
  if (!loaded) return;
  const total = LIST.length;

  if (total === 0) {
    iconGrid.innerHTML = "";
    renderedCount = 0;
    iconGrid.hidden = true;
    emptyState.hidden = false;
    updateEmptyState();
    loadMoreWrap.hidden = true;
    resultsCount.textContent = t("results_zero");
    return;
  }

  const end = Math.min(state.limit, total);
  iconGrid.innerHTML = "";
  renderedCount = 0;
  appendGridRange(0, end);
  renderedCount = end;
  iconGrid.hidden = false;
  emptyState.hidden = true;
  updateGridMeta(end);
}

function loadMoreGrid() {
  if (!loaded) return;
  const total = LIST.length;
  const from = renderedCount;
  state.limit = Math.min(state.limit + PAGE_SIZE, total);
  const to = Math.min(state.limit, total);
  if (to <= from) return;
  appendGridRange(from, to);
  renderedCount = to;
  updateGridMeta(to);
}

function updateGridGlyphs() {
  const cells = iconGrid.children;
  for (let i = 0; i < cells.length; i++) {
    const glyph = cells[i].querySelector(".icon-glyph");
    if (!glyph) continue;
    const svg = glyph.firstElementChild;
    if (svg) {
      svg.setAttribute("width", String(state.gridSize));
      svg.setAttribute("height", String(state.gridSize));
      if (svg.hasAttribute("stroke-width")) svg.setAttribute("stroke-width", String(state.stroke));
    }
    glyph.style.color = state.color === "currentColor" ? "" : state.color;
  }
}

function scheduleGridGlyphUpdate() {
  if (glyphFrame) return;
  glyphFrame = requestAnimationFrame(() => {
    glyphFrame = 0;
    if (loaded) updateGridGlyphs();
  });
}

function renderSwatches(container) {
  if (!container) return;
  container.innerHTML = "";
  COLORS.forEach((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch" + (c.value === "currentColor" ? " swatch-current" : "");
    if (c.value !== "currentColor") b.style.background = c.value;
    b.setAttribute("data-color", c.value);
    b.setAttribute("aria-pressed", state.color === c.value ? "true" : "false");
    b.title = t(c.labelKey);
    b.setAttribute("aria-label", t(c.labelKey));
    container.appendChild(b);
  });

  const custom = document.createElement("button");
  custom.type = "button";
  custom.className = "swatch swatch-input";
  if (!COLORS.some((c) => c.value === state.color)) custom.classList.add("is-active");
  custom.title = t("color_custom");
  custom.setAttribute("aria-label", t("color_custom"));
  custom.setAttribute("aria-haspopup", "dialog");
  custom.setAttribute("aria-expanded", "false");
  container.appendChild(custom);
}

function updateSwatches(container) {
  if (!container) return;
  container.querySelectorAll("button[data-color]").forEach((b) => {
    b.setAttribute("aria-pressed", state.color === b.getAttribute("data-color") ? "true" : "false");
  });
  const custom = container.querySelector(".swatch-input");
  if (custom) custom.classList.toggle("is-active", !COLORS.some((c) => c.value === state.color));
}

function bindSwatches(container) {
  if (!container) return;
  container.addEventListener("click", (e) => {
    const custom = e.target.closest("button.swatch-input");
    if (custom) {
      toggleColorPicker(custom);
      return;
    }
    const b = e.target.closest("button[data-color]");
    if (b) setColor(b.getAttribute("data-color"));
  });
}

function normalizeHex(raw) {
  let s = String(raw).trim();
  if (s.charAt(0) !== "#") s = "#" + s;
  if (/^#[0-9a-f]{3}$/i.test(s)) {
    s = "#" + s[1] + s[1] + s[2] + s[2] + s[3] + s[3];
  }
  return /^#[0-9a-f]{6}$/i.test(s) ? s.toLowerCase() : null;
}

function hexToHsv(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

function hsvToHex(h, s, v) {
  h = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = v - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) {
    r = c;
    g = x;
  } else if (h < 120) {
    r = x;
    g = c;
  } else if (h < 180) {
    g = c;
    b = x;
  } else if (h < 240) {
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const to = (n) => Math.round((n + m) * 255).toString(16).padStart(2, "0");
  return "#" + to(r) + to(g) + to(b);
}

function renderPickerPresets() {
  if (!pickerPresets) return;
  pickerPresets.innerHTML = "";
  PICKER_PRESETS.forEach((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch color-picker-swatch";
    b.style.background = c.value;
    b.setAttribute("data-color", c.value);
    b.title = t(c.labelKey);
    b.setAttribute("aria-label", t(c.labelKey));
    b.setAttribute("aria-pressed", "false");
    pickerPresets.appendChild(b);
  });
}

function syncPickerUI() {
  if (!pickerEl) return;
  const presetButtons = pickerPresets.querySelectorAll("button[data-color]");
  for (let i = 0; i < presetButtons.length; i++) {
    presetButtons[i].setAttribute(
      "aria-pressed",
      picker.hex === presetButtons[i].getAttribute("data-color") ? "true" : "false"
    );
  }
  const hue = Math.round(picker.h);
  pickerHue.value = String(hue);
  pickerArea.style.background =
    "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, hsl(" +
    hue +
    " 100% 50%))";
  pickerThumb.style.left = (picker.s * 100).toFixed(1) + "%";
  pickerThumb.style.top = ((1 - picker.v) * 100).toFixed(1) + "%";
  pickerThumb.style.background = picker.hex;
  pickerPreview.style.background = picker.hex;
  if (document.activeElement !== pickerHex) pickerHex.value = picker.hex;
}

function setPickerFromHex(hex) {
  const hsv = hexToHsv(hex);
  picker.h = hsv.h;
  picker.s = hsv.s;
  picker.v = hsv.v;
  picker.hex = hex;
}

function applyPickerColor() {
  picker.hex = hsvToHex(picker.h, picker.s, picker.v);
  syncPickerUI();
  setColor(picker.hex);
}

function positionPicker() {
  if (!picker.open || !pickerEl || !picker.trigger) return;
  if (window.matchMedia("(max-width: 640px)").matches) {
    pickerEl.style.left = "";
    pickerEl.style.top = "";
    return;
  }
  const r = picker.trigger.getBoundingClientRect();
  const w = pickerEl.offsetWidth;
  const h = pickerEl.offsetHeight;
  const gap = 8;
  let left = r.left + r.width / 2 - w / 2;
  left = Math.min(Math.max(gap, left), Math.max(gap, window.innerWidth - w - gap));
  let top = r.bottom + gap;
  if (top + h > window.innerHeight - gap) top = Math.max(gap, r.top - h - gap);
  pickerEl.style.left = Math.round(left) + "px";
  pickerEl.style.top = Math.round(top) + "px";
}

function closeColorPicker() {
  if (!pickerEl || !picker.open) return;
  picker.open = false;
  picker.dragging = false;
  if (picker.trigger && picker.trigger.isConnected) {
    picker.trigger.setAttribute("aria-expanded", "false");
  }
  picker.trigger = null;
  if (typeof pickerEl.hidePopover === "function" && pickerEl.matches(":popover-open")) {
    pickerEl.hidePopover();
  }
  pickerEl.classList.remove("is-open");
  if (pickerEl.parentNode !== document.body) document.body.appendChild(pickerEl);
}

function openColorPicker(trigger) {
  if (!pickerEl) return;
  if (picker.open) closeColorPicker();
  const current = /^#[0-9a-f]{6}$/i.test(state.color)
    ? state.color.toLowerCase()
    : picker.hex;
  setPickerFromHex(current);
  picker.trigger = trigger;
  picker.open = true;
  const host = trigger.closest("dialog");
  if (host) host.appendChild(pickerEl);
  else if (pickerEl.parentNode !== document.body) document.body.appendChild(pickerEl);
  renderPickerPresets();
  pickerHex.value = picker.hex;
  trigger.setAttribute("aria-expanded", "true");
  syncPickerUI();
  if (typeof pickerEl.showPopover === "function") {
    if (!pickerEl.matches(":popover-open")) pickerEl.showPopover();
  } else {
    pickerEl.classList.add("is-open");
  }
  positionPicker();
}

function toggleColorPicker(trigger) {
  if (picker.open && picker.trigger === trigger) closeColorPicker();
  else openColorPicker(trigger);
}

function bindColorPicker() {
  if (!pickerEl) return;
  pickerClose.addEventListener("click", () => {
    const trigger = picker.trigger;
    closeColorPicker();
    if (trigger && trigger.isConnected) trigger.focus();
  });
  pickerPresets.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-color]");
    if (!b) return;
    setColor(b.getAttribute("data-color"));
    closeColorPicker();
  });
  pickerHue.addEventListener("input", () => {
    picker.h = parseFloat(pickerHue.value) || 0;
    applyPickerColor();
  });
  pickerHex.addEventListener("input", () => {
    const hex = normalizeHex(pickerHex.value);
    if (!hex) return;
    setPickerFromHex(hex);
    syncPickerUI();
    setColor(hex);
  });
  pickerHex.addEventListener("change", () => {
    const hex = normalizeHex(pickerHex.value) || picker.hex;
    setPickerFromHex(hex);
    pickerHex.value = hex;
    syncPickerUI();
    setColor(hex);
  });
  pickerHex.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      pickerHex.blur();
    }
  });

  const areaPick = (e) => {
    const r = pickerArea.getBoundingClientRect();
    picker.s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    picker.v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    applyPickerColor();
  };
  pickerArea.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    picker.dragging = true;
    pickerArea.setPointerCapture(e.pointerId);
    areaPick(e);
  });
  pickerArea.addEventListener("pointermove", (e) => {
    if (picker.dragging) areaPick(e);
  });
  const endPick = (e) => {
    picker.dragging = false;
    if (pickerArea.hasPointerCapture(e.pointerId)) pickerArea.releasePointerCapture(e.pointerId);
  };
  pickerArea.addEventListener("pointerup", endPick);
  pickerArea.addEventListener("pointercancel", endPick);

  document.addEventListener(
    "pointerdown",
    (e) => {
      if (!picker.open) return;
      if (pickerEl.contains(e.target)) return;
      if (picker.trigger && picker.trigger.contains(e.target)) return;
      closeColorPicker();
    },
    true
  );
  document.addEventListener(
    "keydown",
    (e) => {
      if (!picker.open || e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      const trigger = picker.trigger;
      closeColorPicker();
      if (trigger && trigger.isConnected) trigger.focus();
    },
    true
  );
  window.addEventListener("resize", positionPicker);
  window.addEventListener("scroll", positionPicker, true);
}

function updateSearchClear() {
  const has = searchInput.value.length > 0;
  searchWrap.classList.toggle("has-value", has);
  searchClear.hidden = !has;
}

function updateStyleSeg() {
  const btns = styleSeg.querySelectorAll("button[data-style]");
  for (let i = 0; i < btns.length; i++) {
    btns[i].setAttribute(
      "aria-pressed",
      btns[i].getAttribute("data-style") === state.style ? "true" : "false"
    );
  }
}

function updateFavToggleText() {
  favToggleText.textContent = t("fav_filter") + " (" + String(favs.length) + ")";
  favToggle.setAttribute("aria-pressed", state.fav ? "true" : "false");
}

function syncPrefsControls() {
  gridSizeSlider.value = String(state.gridSize);
  gridSizeOut.textContent = state.gridSize + "px";
  strokeSlider.value = String(state.stroke);
  strokeOut.textContent = String(parseNum(state.stroke));
  dlgStroke.value = String(state.stroke);
  dlgStrokeOut.textContent = String(parseNum(state.stroke));
  renderSwatches(swatchesToolbar);
  renderSwatches(dlgSwatches);
}

function buildCategoryOptions() {
  const prev = state.category;
  categorySelect.innerHTML = "";
  const allOpt = document.createElement("option");
  allOpt.value = "all";
  allOpt.textContent = t("cat_all") + " (" + String(ICONS.length) + ")";
  categorySelect.appendChild(allOpt);

  CATEGORIES.forEach((c) => {
    const o = document.createElement("option");
    o.value = c;
    o.textContent = catLabel(c) + " (" + String(CATEGORY_COUNTS[c] || 0) + ")";
    categorySelect.appendChild(o);
  });

  const otherCount = CATEGORY_COUNTS[""] || 0;
  if (otherCount > 0) {
    const o2 = document.createElement("option");
    o2.value = OTHER_CAT;
    o2.textContent = catLabel(OTHER_CAT) + " (" + String(otherCount) + ")";
    categorySelect.appendChild(o2);
  }

  const hasPrev =
    prev === "all" || CATEGORIES.indexOf(prev) !== -1 || (prev === OTHER_CAT && otherCount > 0);
  categorySelect.value = hasPrev ? prev : "all";
}

function syncControls() {
  searchInput.value = state.q;
  updateSearchClear();
  updateStyleSeg();
  buildCategoryOptions();
  sortSelect.value = state.sort;
  updateFavToggleText();
  syncPrefsControls();
}

function readUrlParams() {
  const sp = new URLSearchParams(location.search);
  const p = {};
  const q = sp.get("q");
  if (q) p.q = q;
  const style = sp.get("style");
  if (style === "outline" || style === "filled" || style === "all") p.style = style;
  const cat = sp.get("category");
  if (cat) p.category = cat;
  const sort = sp.get("sort");
  if (SORTS.indexOf(sort) !== -1) p.sort = sort;
  if (sp.get("fav") === "1") p.fav = true;
  const icon = sp.get("icon");
  if (icon) {
    if (icon.indexOf("filled:") === 0) {
      p.modal = { name: icon.slice(7), style: "filled" };
    } else {
      p.modal = { name: icon, style: "outline" };
    }
  }
  return p;
}

function buildQueryString() {
  const sp = new URLSearchParams();
  if (state.q) sp.set("q", state.q);
  if (state.style !== "all") sp.set("style", state.style);
  if (state.category !== "all") sp.set("category", state.category);
  if (state.sort !== "name-asc") sp.set("sort", state.sort);
  if (state.fav) sp.set("fav", "1");
  if (state.modal) {
    sp.set("icon", (state.modal.style === "filled" ? "filled:" : "") + state.modal.name);
  }
  const s = sp.toString().replace(/%3A/g, ":");
  return location.pathname + (s ? "?" + s : "");
}

function writeUrl(push, stateObj) {
  clearTimeout(urlTimer);
  urlTimer = null;
  const url = buildQueryString();
  try {
    if (push) {
      history.pushState(stateObj || null, "", url);
    } else {
      history.replaceState(state.modal ? history.state : null, "", url);
    }
  } catch (e) {
    /* ignore */
  }
}

function scheduleUrlWrite() {
  clearTimeout(urlTimer);
  urlTimer = setTimeout(() => {
    writeUrl(false);
  }, 220);
}

function applyUrlState() {
  clearTimeout(urlTimer);
  urlTimer = null;
  const p = readUrlParams();
  state.q = p.q || "";
  state.style = p.style || "all";
  state.category = p.category || "all";
  if (
    state.category !== "all" &&
    state.category !== OTHER_CAT &&
    CATEGORIES.indexOf(state.category) === -1
  ) {
    state.category = "all";
  }
  state.sort = p.sort || "name-asc";
  state.fav = !!p.fav;
  state.limit = PAGE_SIZE;
  state.modal = null;

  if (p.modal) {
    const icon = ICON_MAP[p.modal.name];
    if (icon) {
      const st = hasStyle(icon.n, p.modal.style)
        ? p.modal.style
        : hasStyle(icon.n, "outline")
          ? "outline"
          : "filled";
      state.modal = { name: icon.n, style: st };
    }
  }

  syncControls();
  refreshList();
  renderGrid();
  updateEmptyState();

  if (state.modal) {
    if (!dialogEl.open) {
      dialogEl.showModal();
    }
    document.documentElement.style.overflow = "hidden";
    renderDialog();
  } else {
    document.documentElement.style.overflow = "";
    if (toastEl.parentNode === dialogEl) document.body.appendChild(toastEl);
    if (dialogEl.open) dialogEl.close();
  }
  writeUrl(false);
}

function currentDialogEntry() {
  if (!state.modal) return null;
  const icon = ICON_MAP[state.modal.name];
  if (!icon) return null;
  let style = state.modal.style;
  if (!hasStyle(icon.n, style)) style = hasStyle(icon.n, "outline") ? "outline" : "filled";
  return { i: icon, s: style };
}

function refreshDialogLive() {
  const entry = currentDialogEntry();
  if (!entry) return;
  const icon = entry.i;
  const style = entry.s;
  previewGlyph.innerHTML = buildSvgString(
    PAYLOAD,
    icon.n,
    style,
    state.modalSize,
    state.stroke,
    "currentColor"
  );
  previewGlyph.style.color = state.color === "currentColor" ? "" : state.color;
  dlgSizeOut.textContent = state.modalSize + "px";
  dlgStrokeOut.textContent = String(parseNum(state.stroke));
  codeEl.textContent = generateCode(
    PAYLOAD,
    state.format,
    icon.n,
    style,
    state.modalSize,
    state.stroke,
    state.color
  );
  downloadSvgBtn.textContent = t("dlg_download_svg");
  downloadPngBtn.textContent = t("dlg_download_png") + " · " + state.modalSize + "px";
}

function relatedIcons(icon) {
  const result = [];
  const seen = {};
  seen[icon.n] = 1;
  if (icon.tags.length) {
    const tagSet = {};
    icon.tags.forEach((tg) => {
      tagSet[tg] = 1;
    });
    const cands = [];
    for (let i = 0; i < ICONS.length; i++) {
      const other = ICONS[i];
      if (seen[other.n]) continue;
      let shared = 0;
      for (let j = 0; j < other.tags.length; j++) {
        if (tagSet[other.tags[j]]) shared++;
      }
      if (shared > 0) cands.push({ i: other, w: shared });
    }
    cands.sort((a, b) => b.w - a.w || (a.i.n < b.i.n ? -1 : a.i.n > b.i.n ? 1 : 0));
    for (let k = 0; k < cands.length && result.length < 8; k++) {
      result.push(cands[k].i);
      seen[cands[k].i.n] = 1;
    }
  }
  if (result.length < 8 && icon.c) {
    const pool = ICONS_BY_CAT[icon.c] || [];
    for (let m = 0; m < pool.length && result.length < 8; m++) {
      if (!seen[pool[m].n]) {
        result.push(pool[m]);
        seen[pool[m].n] = 1;
      }
    }
  }
  return result;
}

function makeCopyChip(text, title) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "copy-chip";
  b.textContent = text;
  b.title = title;
  b.setAttribute("aria-label", title + ": " + text);
  b.addEventListener("click", () => {
    copyText(text, (ok) => {
      showToast(ok ? t("toast_copied") + " · " + text : t("toast_failed"));
    });
  });
  return b;
}

function makeTagChip(text, onClick) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "tag-chip";
  b.textContent = text;
  b.addEventListener("click", onClick);
  return b;
}

function addMetaRow(label, child) {
  const l = document.createElement("span");
  l.className = "meta-label";
  l.textContent = label;
  const v = document.createElement("span");
  v.className = "meta-value";
  v.appendChild(child);
  metaList.appendChild(l);
  metaList.appendChild(v);
}

function refreshDialogFav() {
  const entry = currentDialogEntry();
  if (!entry) return;
  const fav = isFav(entry.s, entry.i.n);
  dialogFav.setAttribute("aria-pressed", fav ? "true" : "false");
  dialogFav.setAttribute("aria-label", t(fav ? "fav_remove" : "fav_add"));
  dialogFav.title = t(fav ? "fav_remove" : "fav_add");
}

function renderDialog() {
  const entry = currentDialogEntry();
  if (!entry) return;
  const icon = entry.i;
  const name = icon.n;
  const style = entry.s;
  state.modal.style = style;

  dialogTitle.textContent = name;
  dialogStyleTag.textContent = t(style === "filled" ? "style_filled" : "style_outline");

  const segBtns = dialogStyleSeg.querySelectorAll("button[data-style]");
  for (let i = 0; i < segBtns.length; i++) {
    const sb = segBtns[i];
    const st = sb.getAttribute("data-style");
    sb.setAttribute("aria-pressed", st === style ? "true" : "false");
    sb.disabled = !hasStyle(name, st);
  }

  refreshDialogFav();

  dlgSize.value = String(state.modalSize);
  dlgStroke.value = String(state.stroke);
  dlgStroke.disabled = style === "filled";

  quickCopies.innerHTML = "";
  quickCopies.appendChild(makeCopyChip(name, t("dlg_copy_name")));
  quickCopies.appendChild(makeCopyChip(reactName(name, style), t("dlg_copy_react")));

  metaList.innerHTML = "";
  const cat = catOf(icon);
  addMetaRow(
    t("dlg_category"),
    makeTagChip(catLabel(cat), () => {
      goCategory(cat);
    })
  );
  const avail = [];
  if (hasStyle(name, "outline")) avail.push(t("style_outline"));
  if (hasStyle(name, "filled")) avail.push(t("style_filled"));
  addMetaRow(t("dlg_styles"), document.createTextNode(avail.join(" / ")));

  const tagsWrap = document.createElement("span");
  tagsWrap.className = "tag-chips";
  if (icon.tags.length) {
    icon.tags.forEach((tg) => {
      tagsWrap.appendChild(
        makeTagChip(tg, () => {
          goSearch(tg);
        })
      );
    });
  } else {
    tagsWrap.textContent = "—";
  }
  addMetaRow(t("dlg_tags"), tagsWrap);

  const tabs = codeTabbar.querySelectorAll("button[data-format]");
  for (let k = 0; k < tabs.length; k++) {
    const active = tabs[k].getAttribute("data-format") === state.format;
    tabs[k].classList.toggle("is-active", active);
    tabs[k].setAttribute("aria-selected", active ? "true" : "false");
    tabs[k].setAttribute("tabindex", active ? "0" : "-1");
    if (active && codePanel) codePanel.setAttribute("aria-labelledby", tabs[k].id);
  }

  relatedRow.innerHTML = "";
  const rel = relatedIcons(icon);
  if (!rel.length) {
    relatedBlock.hidden = true;
  } else {
    relatedBlock.hidden = false;
    rel.forEach((ri) => {
      const rs = hasStyle(ri.n, style) ? style : "outline";
      const rb = document.createElement("button");
      rb.type = "button";
      rb.className = "related-item";
      rb.title = ri.n;
      const rsvg = document.createElement("span");
      rsvg.innerHTML = buildSvgString(PAYLOAD, ri.n, rs, 22, state.stroke, "currentColor");
      const rlabel = document.createElement("span");
      rlabel.textContent = ri.n;
      rb.appendChild(rsvg);
      rb.appendChild(rlabel);
      rb.addEventListener("click", () => {
        openIcon(ri.n, rs, { push: false });
      });
      relatedRow.appendChild(rb);
    });
  }

  updateDialogPosition();
  refreshDialogLive();
}

function findListIndex(name) {
  const idx = LIST_INDEX.get(name);
  return idx === undefined ? -1 : idx;
}

function updateDialogPosition() {
  if (!state.modal) return;
  const idx = findListIndex(state.modal.name);
  if (idx === -1) {
    dialogPos.textContent = "—";
    dialogPrev.disabled = true;
    dialogNext.disabled = true;
  } else {
    dialogPos.textContent = String(idx + 1) + " / " + String(LIST.length);
    dialogPrev.disabled = idx <= 0;
    dialogNext.disabled = idx >= LIST.length - 1;
  }
}

function openIcon(name, style, opts) {
  const icon = ICON_MAP[name];
  if (!icon) return;
  closeColorPicker();
  if (!hasStyle(name, style)) {
    style = hasStyle(name, "outline") ? "outline" : "filled";
  }
  state.modal = { name, style };
  if (!dialogEl.open) {
    dialogEl.showModal();
  }
  document.documentElement.style.overflow = "hidden";
  renderDialog();
  dialogBody.scrollTop = 0;
  if (!opts || opts.push !== false) {
    writeUrl(true, { iconModal: true });
  } else {
    writeUrl(false);
  }
}

function navigateList(delta) {
  if (!state.modal) return;
  const idx = findListIndex(state.modal.name);
  if (idx === -1) return;
  const next = LIST[idx + delta];
  if (!next) return;
  state.modal = { name: next.i.n, style: next.s };
  writeUrl(false);
  renderDialog();
}

function internalClose() {
  state.modal = null;
  document.documentElement.style.overflow = "";
  if (toastEl.parentNode === dialogEl) document.body.appendChild(toastEl);
  if (dialogEl.open) dialogEl.close();
}

function closeDialog() {
  if (!state.modal && !dialogEl.open) return;
  if (history.state && history.state.iconModal) {
    history.back();
    return;
  }
  internalClose();
  writeUrl(false);
}

dialogEl.addEventListener("close", () => {
  closeColorPicker();
  document.documentElement.style.overflow = "";
  if (toastEl.parentNode === dialogEl) document.body.appendChild(toastEl);
  if (state.modal) {
    if (history.state && history.state.iconModal) {
      history.back();
    } else {
      state.modal = null;
      writeUrl(false);
    }
  }
});

dialogEl.addEventListener("click", (e) => {
  if (e.target === dialogEl) closeDialog();
});

dialogClose.addEventListener("click", closeDialog);
dialogPrev.addEventListener("click", () => {
  navigateList(-1);
});
dialogNext.addEventListener("click", () => {
  navigateList(1);
});

dialogFav.addEventListener("click", () => {
  if (!state.modal) return;
  toggleFav(state.modal.style, state.modal.name);
});

dialogStyleSeg.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-style]");
  if (!b || b.disabled || !state.modal) return;
  const st = b.getAttribute("data-style");
  if (!hasStyle(state.modal.name, st) || st === state.modal.style) return;
  state.modal.style = st;
  writeUrl(false);
  renderDialog();
});

dlgSize.addEventListener("input", () => {
  state.modalSize = parseInt(dlgSize.value, 10) || 96;
  refreshDialogLive();
});

dlgStroke.addEventListener("input", () => {
  state.stroke = parseNum(dlgStroke.value);
  savePrefs();
  strokeSlider.value = String(state.stroke);
  strokeOut.textContent = String(parseNum(state.stroke));
  scheduleGridGlyphUpdate();
  refreshDialogLive();
});

downloadSvgBtn.addEventListener("click", downloadSvg);
downloadPngBtn.addEventListener("click", downloadPng);

copyCodeBtn.addEventListener("click", () => {
  copyText(codeEl.textContent, (ok) => {
    showToast(ok ? t("toast_code_copied") : t("toast_failed"));
  });
});

function activateFormat(format) {
  if (!FORMATS.some((f) => f.id === format)) return;
  state.format = format;
  if (state.modal) renderDialog();
}

codeTabbar.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-format]");
  if (!b) return;
  activateFormat(b.getAttribute("data-format"));
});

codeTabbar.addEventListener("keydown", (e) => {
  const tabs = Array.from(codeTabbar.querySelectorAll("button[data-format]"));
  if (!tabs.length) return;
  const current = tabs.indexOf(document.activeElement);
  if (current === -1) return;
  let next = -1;
  if (e.key === "ArrowRight") next = (current + 1) % tabs.length;
  else if (e.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
  else if (e.key === "Home") next = 0;
  else if (e.key === "End") next = tabs.length - 1;
  else return;
  e.preventDefault();
  e.stopPropagation();
  const target = tabs[next];
  activateFormat(target.getAttribute("data-format"));
  target.focus();
});

function setStyle(style) {
  state.style = style;
  state.limit = PAGE_SIZE;
  updateStyleSeg();
  refreshList();
  renderGrid();
  updateEmptyState();
  writeUrl(false);
}

function setCategory(category) {
  state.category = category;
  state.limit = PAGE_SIZE;
  categorySelect.value = category;
  refreshList();
  renderGrid();
  updateEmptyState();
  writeUrl(false);
}

function setSort(sort) {
  state.sort = sort;
  state.limit = PAGE_SIZE;
  refreshList();
  renderGrid();
  writeUrl(false);
}

function setFavOnly(on) {
  state.fav = on;
  state.limit = PAGE_SIZE;
  favToggle.setAttribute("aria-pressed", on ? "true" : "false");
  refreshList();
  renderGrid();
  updateEmptyState();
  writeUrl(false);
}

function setQuery(q) {
  state.q = q;
  state.limit = PAGE_SIZE;
  updateSearchClear();
  refreshList();
  renderGrid();
  updateEmptyState();
  scheduleUrlWrite();
}

function setColor(value) {
  state.color = value === "currentColor" ? "currentColor" : String(value).toLowerCase();
  savePrefs();
  updateSwatches(swatchesToolbar);
  updateSwatches(dlgSwatches);
  if (loaded) updateGridGlyphs();
  if (state.modal && dialogEl.open) refreshDialogLive();
}

function toggleFav(style, name) {
  const key = favKey(style, name);
  const idx = favs.indexOf(key);
  if (idx === -1) favs.push(key);
  else favs.splice(idx, 1);
  saveFavs();
  updateFavToggleText();

  if (state.fav) {
    state.limit = PAGE_SIZE;
    refreshList();
    renderGrid();
    updateEmptyState();
    writeUrl(false);
  } else {
    const cells = iconGrid.querySelectorAll(".icon-cell");
    for (let i = 0; i < cells.length; i++) {
      if (
        cells[i].getAttribute("data-name") === name &&
        cells[i].getAttribute("data-style") === style
      ) {
        const on = idx === -1;
        cells[i].classList.toggle("is-fav", on);
        const fb = cells[i].querySelector(".icon-fav");
        if (fb) {
          fb.setAttribute("aria-pressed", on ? "true" : "false");
          fb.setAttribute("aria-label", t(on ? "fav_remove" : "fav_add"));
          fb.title = t(on ? "fav_remove" : "fav_add");
        }
      }
    }
  }
  if (state.modal && state.modal.name === name && dialogEl.open) {
    refreshDialogFav();
  }
}

function scrollToIcons() {
  const sec = document.getElementById("icon");
  if (sec) sec.scrollIntoView({ behavior: "smooth", block: "start" });
}

function goCategory(cat) {
  internalClose();
  state.fav = false;
  state.q = "";
  state.category = cat;
  state.limit = PAGE_SIZE;
  syncControls();
  refreshList();
  renderGrid();
  updateEmptyState();
  writeUrl(false);
  scrollToIcons();
}

function goSearch(term) {
  internalClose();
  state.fav = false;
  state.category = "all";
  state.q = term;
  state.limit = PAGE_SIZE;
  syncControls();
  refreshList();
  renderGrid();
  updateEmptyState();
  writeUrl(false);
  scrollToIcons();
}

function resetFilters() {
  if (loadFailed) {
    loadData();
    return;
  }
  if (dialogEl.open) internalClose();
  state.q = "";
  state.style = "all";
  state.category = "all";
  state.sort = "name-asc";
  state.gridSize = 28;
  state.stroke = 2;
  state.color = "currentColor";
  state.fav = false;
  state.limit = PAGE_SIZE;
  savePrefs();
  if (loaded) {
    syncControls();
    refreshList();
    renderGrid();
    updateEmptyState();
  } else {
    syncPrefsControls();
  }
  writeUrl(false);
}

function fallbackCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "0";
  ta.style.left = "0";
  ta.style.opacity = "0";
  const host = dialogEl.open ? dialogEl : document.body;
  host.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch (e) {
    ok = false;
  }
  host.removeChild(ta);
  return ok;
}

function copyText(text, cb) {
  const done = (ok) => {
    if (cb) cb(ok);
  };
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(
      () => {
        done(true);
      },
      () => {
        done(fallbackCopy(text));
      }
    );
  } else {
    done(fallbackCopy(text));
  }
}

function showToast(msg) {
  const host = dialogEl.open ? dialogEl : document.body;
  if (toastEl.parentNode !== host) host.appendChild(toastEl);
  toastEl.textContent = msg;
  toastEl.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("is-visible");
  }, 1600);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

function downloadSvg() {
  const entry = currentDialogEntry();
  if (!entry) return;
  const name = entry.i.n;
  const style = entry.s;
  const svg = buildSvgString(PAYLOAD, name, style, state.modalSize, state.stroke, state.color, {
    pretty: true
  });
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  downloadBlob(blob, name + (style === "filled" ? "-filled" : "") + ".svg");
  showToast(t("toast_downloaded"));
}

function downloadPng() {
  const entry = currentDialogEntry();
  if (!entry) return;
  const name = entry.i.n;
  const style = entry.s;
  const size = state.modalSize;
  let color = state.color;
  if (color === "currentColor") {
    color = getComputedStyle(previewGlyph).color || "#000000";
  }
  const svg = buildSvgString(PAYLOAD, name, style, size, state.stroke, color);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, size, size);
    if (canvas.toBlob) {
      canvas.toBlob((blob) => {
        if (!blob) {
          showToast(t("toast_failed"));
          return;
        }
        downloadBlob(blob, name + (style === "filled" ? "-filled" : "") + ".png");
        showToast(t("toast_downloaded"));
      }, "image/png");
    } else {
      showToast(t("toast_failed"));
    }
  };
  img.onerror = () => {
    showToast(t("toast_failed"));
  };
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

searchInput.addEventListener("input", () => {
  setQuery(searchInput.value);
});

searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (searchInput.value) {
      e.preventDefault();
      searchInput.value = "";
      setQuery("");
    } else {
      searchInput.blur();
    }
  }
});

searchClear.addEventListener("click", () => {
  searchInput.value = "";
  setQuery("");
  searchInput.focus();
});

sortSelect.addEventListener("change", () => {
  setSort(sortSelect.value);
});

categorySelect.addEventListener("change", () => {
  setCategory(categorySelect.value);
});

styleSeg.addEventListener("click", (e) => {
  const b = e.target.closest("button[data-style]");
  if (!b) return;
  setStyle(b.getAttribute("data-style"));
});

gridSizeSlider.addEventListener("input", () => {
  state.gridSize = parseInt(gridSizeSlider.value, 10) || 28;
  gridSizeOut.textContent = state.gridSize + "px";
  savePrefs();
  if (loaded) scheduleGridGlyphUpdate();
});

strokeSlider.addEventListener("input", () => {
  state.stroke = parseNum(strokeSlider.value);
  strokeOut.textContent = String(parseNum(state.stroke));
  dlgStroke.value = String(state.stroke);
  dlgStrokeOut.textContent = String(parseNum(state.stroke));
  savePrefs();
  if (loaded) scheduleGridGlyphUpdate();
  if (state.modal && dialogEl.open) refreshDialogLive();
});

favToggle.addEventListener("click", () => {
  setFavOnly(!state.fav);
});

resetFiltersBtn.addEventListener("click", resetFilters);
emptyClear.addEventListener("click", resetFilters);

loadMoreBtn.addEventListener("click", () => {
  loadMoreGrid();
});

iconGrid.addEventListener("click", (e) => {
  const favBtn = e.target.closest(".icon-fav");
  if (favBtn) {
    const cell1 = favBtn.closest(".icon-cell");
    if (cell1) toggleFav(cell1.getAttribute("data-style"), cell1.getAttribute("data-name"));
    return;
  }
  const card = e.target.closest(".icon-card");
  if (card) {
    const cell2 = card.closest(".icon-cell");
    if (cell2) openIcon(cell2.getAttribute("data-name"), cell2.getAttribute("data-style"));
  }
});

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

document.addEventListener("keydown", (e) => {
  if (dialogEl.open) {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (isTypingTarget(e.target)) return;
      if (e.target && e.target.closest && e.target.closest("#code-tabbar")) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      navigateList(e.key === "ArrowLeft" ? -1 : 1);
    }
    return;
  }
  if (e.key === "/" && !isTypingTarget(e.target) && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  } else if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
});

window.addEventListener("popstate", applyUrlState);

function initFormatTabs() {
  FORMATS.forEach((f) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "code-tab";
    b.id = "code-tab-" + f.id;
    b.setAttribute("role", "tab");
    b.setAttribute("data-format", f.id);
    b.setAttribute("aria-controls", "dialog-code-panel");
    b.setAttribute("aria-selected", "false");
    b.setAttribute("tabindex", f.id === state.format ? "0" : "-1");
    b.textContent = f.label;
    codeTabbar.appendChild(b);
  });
}

favs = loadFavs();
loadStoredPrefs();
initFormatTabs();
bindSwatches(swatchesToolbar);
bindSwatches(dlgSwatches);
renderSwatches(swatchesToolbar);
renderSwatches(dlgSwatches);
updateFavToggleText();
bindColorPicker();
syncPrefsControls();
loadData();
