import { readLabels } from "../base/labels.js";
import { fetchJson } from "../base/http.js";
import { escapeCssString, escapeHtml } from "../base/escape.js";

const LABELS = readLabels();

const EN_SAMPLE_DEFAULT = "The quick brown fox jumps over the lazy dog.";
const ZH_SAMPLE_DEFAULT = "点画之间，自有乾坤；\n撇捺之处，尽显风骨。";
const EN_SAMPLE_CHARACTERS = "0123456789 — ! ? @ & % # * ( ) [ ] { }";

const DISPLAY_NAMES = {
  JetBrainsMono: "JetBrains Mono",
  JetBrainsMonoVariable: "JetBrains Mono"
};

const ICON_LINK = '<svg class="ui-icon ui-link" aria-hidden="true"><use href="#i-link"></use></svg>';
const ICON_FONT = '<span class="font-card-icon" aria-hidden="true"><svg class="ui-icon"><use href="#i-typography"></use></svg></span>';

const initialSize = window.innerWidth <= 640 ? 20 : window.innerWidth <= 900 ? 32 : 48;
const specimenState = { latinFamily: "InterVariable", cjkFamily: "OPPOSansVariable", weight: 400, size: initialSize };
const ALL_FONTS = {};

const specimenEn = document.getElementById("specimen-en");
const specimenZh = document.getElementById("specimen-zh");
const specimenCh = document.getElementById("specimen-ch");
const latinSelect = document.getElementById("latin-select");
const cjkSelect = document.getElementById("cjk-select");
const readout = document.getElementById("specimen-readout");
const metaRight = document.getElementById("specimen-meta-right");
const weightSlider = document.getElementById("weight-slider");
const weightOut = document.getElementById("weight-out");
const sizeSlider = document.getElementById("size-slider");
const sizeOut = document.getElementById("size-out");

sizeSlider.value = String(specimenState.size);
sizeOut.textContent = specimenState.size + "px";

function fontDisplayName(family) {
  if (DISPLAY_NAMES[family]) return DISPLAY_NAMES[family];
  return String(family)
    .replace(/Variable$/, "")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .trim();
}

function clampWeight(weight, meta) {
  return Math.min(meta.max, Math.max(meta.min, weight));
}

function weightRange(json) {
  if (json.isVariable && json.variableWeightRange) {
    return { min: json.variableWeightRange.min, max: json.variableWeightRange.max };
  }
  if (json.staticWeights && json.staticWeights.length > 0) {
    return {
      min: json.staticWeights[0],
      max: json.staticWeights[json.staticWeights.length - 1]
    };
  }
  return { min: 100, max: 900 };
}

function deriveTags(json) {
  const tags = [];
  let range = "";
  if (json.isVariable && json.variableWeightRange) {
    range = json.variableWeightRange.min + "–" + json.variableWeightRange.max;
    tags.push({ key: "tag_variable" });
  } else if (json.staticWeights && json.staticWeights.length > 0) {
    range = json.staticWeights[0] + "–" + json.staticWeights[json.staticWeights.length - 1];
  }
  if (range) tags.push({ text: range });
  tags.push({ key: json.type === "cjk" ? "tag_cjk" : "tag_latin" });
  return tags;
}

function tagHtml(tag) {
  if (tag.key) {
    return '<span class="tag">' + escapeHtml(LABELS[tag.key] ?? tag.key) + "</span>";
  }
  return '<span class="tag">' + escapeHtml(tag.text) + "</span>";
}

function registerFont(family, type, json, order) {
  const range = weightRange(json);
  ALL_FONTS[family] = {
    name: fontDisplayName(family),
    min: range.min,
    max: range.max,
    type,
    order
  };
}

function cssFontFamily(family) {
  return '"' + String(family).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
}

function renderFontCard(card, slug, family, type, json) {
  const tags = deriveTags(json);
  const displayName = fontDisplayName(family);
  const sample = type === "cjk" ? ZH_SAMPLE_DEFAULT : EN_SAMPLE_DEFAULT;
  const styleValue = "font-family:'" + escapeCssString(family) + "', sans-serif";

  card.innerHTML =
    '<div class="font-card-header">' +
    ICON_FONT +
    '<div class="font-card-title"><h3 class="font-card-name">' +
    escapeHtml(displayName) +
    '</h3><p class="font-card-slug">' +
    escapeHtml(slug) +
    "</p></div></div>" +
    '<div class="font-tags">' +
    tags.map(tagHtml).join("") +
    '</div><p class="font-specimen-text" style="' +
    escapeHtml(styleValue) +
    '">' +
    escapeHtml(sample) +
    '</p><div class="font-card-footer"><a class="btn btn-secondary btn-sm" href="' +
    escapeHtml(slug) +
    '/"><span class="btn-label">' +
    escapeHtml(LABELS.visit_btn ?? "Visit") +
    "</span>" +
    ICON_LINK +
    "</a></div>";
}

function renderGridNote(text) {
  const grid = document.getElementById("font-grid");
  grid.innerHTML = '<p class="font-grid-note">' + escapeHtml(text) + "</p>";
  rebuildSelects();
  applySpecimen();
}

function buildFontGrid(fontDict) {
  const grid = document.getElementById("font-grid");
  grid.innerHTML = "";

  const slugs = Object.keys(fontDict);
  if (slugs.length === 0) {
    renderGridNote(LABELS.font_empty_note ?? "No fonts are listed yet.");
    return;
  }

  let pending = slugs.length;
  const settle = () => {
    pending -= 1;
    if (pending === 0) {
      rebuildSelects();
      applySpecimen();
    }
  };

  slugs.forEach((slug, index) => {
    const entry = fontDict[slug];
    const family = entry && typeof entry.family === "string" ? entry.family : "";
    const metaUrl = entry && typeof entry.meta === "string" ? entry.meta : "";
    const displayName = family ? fontDisplayName(family) : slug;
    const card = document.createElement("article");
    card.className = "font-card";
    grid.appendChild(card);

    if (!family || !metaUrl) {
      card.innerHTML =
        '<div class="font-card-header">' +
        ICON_FONT +
        '<div class="font-card-title"><h3 class="font-card-name">' +
        escapeHtml(displayName) +
        '</h3><p class="font-card-slug">' +
        escapeHtml(slug) +
        '</p></div></div><p class="font-card-cjk">' +
        escapeHtml(LABELS.load_meta_error ?? "Failed to load metadata") +
        "</p>";
      settle();
      return;
    }

    fetchJson(metaUrl)
      .then((json) => {
        if (!json || typeof json !== "object") throw new Error("Invalid font metadata");
        const type = json.type === "cjk" ? "cjk" : "latin";
        registerFont(family, type, json, index);
        renderFontCard(card, slug, family, type, json);
      })
      .catch(() => {
        card.innerHTML =
          '<div class="font-card-header">' +
          ICON_FONT +
          '<div class="font-card-title"><h3 class="font-card-name">' +
          escapeHtml(displayName) +
          '</h3><p class="font-card-slug">' +
          escapeHtml(slug) +
          '</p></div></div><p class="font-card-cjk">' +
          escapeHtml(LABELS.load_meta_error ?? "Failed to load metadata") +
          "</p>";
      })
      .finally(settle);
  });
}

function sortedFamilies() {
  return Object.keys(ALL_FONTS).sort((a, b) => ALL_FONTS[a].order - ALL_FONTS[b].order);
}

function firstFontOfType(type) {
  const families = sortedFamilies();
  return families.find((family) => ALL_FONTS[family].type === type) || families[0];
}

function rebuildSelects() {
  let currentLatin = specimenState.latinFamily;
  let currentCjk = specimenState.cjkFamily;
  latinSelect.innerHTML = "";
  cjkSelect.innerHTML = "";

  sortedFamilies().forEach((family) => {
    const meta = ALL_FONTS[family];
    const option = document.createElement("option");
    option.value = family;
    option.textContent = meta.name;
    latinSelect.appendChild(option);
    if (meta.type === "cjk") {
      const cjkOption = document.createElement("option");
      cjkOption.value = family;
      cjkOption.textContent = meta.name;
      cjkSelect.appendChild(cjkOption);
    }
  });

  if (!ALL_FONTS[currentLatin]) currentLatin = firstFontOfType("latin");
  if (!ALL_FONTS[currentCjk] || ALL_FONTS[currentCjk].type !== "cjk") currentCjk = firstFontOfType("cjk");

  if (ALL_FONTS[currentLatin]) {
    specimenState.latinFamily = currentLatin;
    latinSelect.value = currentLatin;
  }
  if (ALL_FONTS[currentCjk] && ALL_FONTS[currentCjk].type === "cjk") {
    specimenState.cjkFamily = currentCjk;
    cjkSelect.value = currentCjk;
  }
}

function applySpecimen() {
  const latinMeta = ALL_FONTS[specimenState.latinFamily];
  const cjkMeta = ALL_FONTS[specimenState.cjkFamily];

  metaRight.textContent =
    (LABELS.meta_weight ?? "Weight") +
    ": " +
    specimenState.weight +
    " · " +
    (LABELS.meta_size ?? "Size") +
    ": " +
    specimenState.size +
    "px";

  if (!latinMeta || !cjkMeta) {
    readout.textContent = "—";
    weightOut.textContent = String(specimenState.weight);
    sizeSlider.value = String(specimenState.size);
    sizeOut.textContent = specimenState.size + "px";
    return;
  }

  const sliderMin = Math.min(latinMeta.min, cjkMeta.min);
  const sliderMax = Math.max(latinMeta.max, cjkMeta.max);
  specimenState.weight = Math.min(sliderMax, Math.max(sliderMin, specimenState.weight));
  const latinWeight = clampWeight(specimenState.weight, latinMeta);
  const cjkWeight = clampWeight(specimenState.weight, cjkMeta);

  const latinStack =
    cssFontFamily(specimenState.latinFamily) +
    ', "OPPOSansVariable", "OPPOSansAVariable", "OPPOSansBVariable", "OPPOSansCVariable", "JetBrainsMonoVariable", sans-serif';
  const cjkStack =
    cssFontFamily(specimenState.cjkFamily) +
    ', "OPPOSansAVariable", "OPPOSansBVariable", "OPPOSansCVariable", sans-serif';

  specimenEn.textContent = EN_SAMPLE_DEFAULT;
  specimenZh.textContent = ZH_SAMPLE_DEFAULT;
  specimenCh.textContent = EN_SAMPLE_CHARACTERS;
  [specimenEn, specimenCh].forEach((el) => {
    el.style.fontFamily = latinStack;
    el.style.setProperty("--spec-size", specimenState.size + "px");
    el.style.setProperty("--spec-weight", String(latinWeight));
  });
  specimenZh.style.fontFamily = cjkStack;
  specimenZh.style.setProperty("--spec-size", specimenState.size + "px");
  specimenZh.style.setProperty("--spec-weight", String(cjkWeight));

  weightSlider.min = String(sliderMin);
  weightSlider.max = String(sliderMax);
  weightSlider.value = String(specimenState.weight);
  weightOut.textContent = String(specimenState.weight);
  sizeSlider.value = String(specimenState.size);
  sizeOut.textContent = specimenState.size + "px";
  readout.textContent = latinMeta.name + " + " + cjkMeta.name;
}

latinSelect.addEventListener("change", () => {
  specimenState.latinFamily = latinSelect.value;
  applySpecimen();
});
cjkSelect.addEventListener("change", () => {
  specimenState.cjkFamily = cjkSelect.value;
  applySpecimen();
});
weightSlider.addEventListener("input", () => {
  specimenState.weight = Number(weightSlider.value);
  applySpecimen();
});
sizeSlider.addEventListener("input", () => {
  specimenState.size = Number(sizeSlider.value);
  applySpecimen();
});

rebuildSelects();
applySpecimen();

fetchJson("{{cdn:json/core/font/index.json}}", { cache: "no-cache" })
  .then((data) => {
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      renderGridNote(LABELS.font_index_error ?? "Failed to load the font index.");
      return;
    }
    buildFontGrid(data);
  })
  .catch(() => {
    renderGridNote(LABELS.font_index_error ?? "Failed to load the font index.");
  });

applySpecimen();
