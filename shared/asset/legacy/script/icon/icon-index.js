import { readLabels, readLocale } from "../base/labels.js";
import { fetchJson } from "../base/http.js";
import { escapeHtml } from "../base/escape.js";

const LABELS = readLabels();
const currentLang = readLocale();

const ICON_LINK = '<svg class="ui-icon ui-link" aria-hidden="true"><use href="#i-link"></use></svg>';
const ICON_SET = '<span class="set-card-icon" aria-hidden="true"><svg class="ui-icon"><use href="#i-icons"></use></svg></span>';

let CARDS = [];
let loadState = "loading";

function setDesc(entry, name, lang) {
  const value = entry.description;
  if (typeof value === "string" && value) return value;
  if (value && value[lang]) return value[lang];
  return (LABELS.set_fallback_desc ?? "{name}").replace("{name}", name);
}

function setTags(entry, lang) {
  if (!Array.isArray(entry.tags)) return [];
  return entry.tags
    .map((tag) => {
      if (typeof tag === "string") return tag;
      if (!tag) return "";
      return tag[lang] || tag.en || tag.zh || "";
    })
    .filter(Boolean);
}

function buildCards(data) {
  return Object.keys(data).map((id) => {
    const entry = data[id] || {};
    const name = entry.name || id;
    return {
      id,
      name,
      href: entry.href || id + "/",
      en: { desc: setDesc(entry, name, "en"), tags: setTags(entry, "en") },
      zh: { desc: setDesc(entry, name, "zh"), tags: setTags(entry, "zh") }
    };
  });
}

function renderCards() {
  const grid = document.getElementById("set-grid");
  grid.innerHTML = "";

  if (loadState === "loading") {
    grid.innerHTML = '<p class="set-grid-note">' + escapeHtml(LABELS.icon_load_loading ?? "Loading…") + "</p>";
    return;
  }

  if (loadState === "error") {
    grid.innerHTML = '<p class="set-grid-note">' + escapeHtml(LABELS.icon_load_error ?? "Failed to load the icon set list.") + "</p>";
    return;
  }

  if (CARDS.length === 0) {
    grid.innerHTML = '<p class="set-grid-note">' + escapeHtml(LABELS.icon_empty_note ?? "No icon sets are listed yet.") + "</p>";
    return;
  }

  CARDS.forEach((item) => {
    const card = document.createElement("article");
    card.className = "set-card";

    const tags = item[currentLang].tags;
    const tagsHtml = tags.length
      ? '<div class="set-card-tags">' +
      tags.map((tag) => '<span class="tag">' + escapeHtml(tag) + "</span>").join("") +
      "</div>"
      : "";

    card.innerHTML =
      '<div class="set-card-header">' +
      ICON_SET +
      '<div class="set-card-title"><h3 class="set-card-name">' +
      escapeHtml(item.name) +
      '</h3><p class="set-card-id">' +
      escapeHtml(item.id) +
      "</p></div></div>" +
      tagsHtml +
      '<p class="set-card-desc">' +
      escapeHtml(item[currentLang].desc) +
      '</p><div class="set-card-footer"><a class="btn btn-secondary btn-sm" href="' +
      escapeHtml(item.href) +
      '"><span class="btn-label">' +
      escapeHtml(LABELS.visit_btn ?? "Visit") +
      "</span>" +
      ICON_LINK +
      "</a></div>";

    grid.appendChild(card);
  });
}

function loadCards() {
  loadState = "loading";
  renderCards();

  fetchJson("{{cdn:json/core/icon/index.json}}", { cache: "no-cache" })
    .then((data) => {
      CARDS = data && typeof data === "object" && !Array.isArray(data) ? buildCards(data) : [];
      loadState = "loaded";
      renderCards();
    })
    .catch(() => {
      CARDS = [];
      loadState = "error";
      renderCards();
    });
}

renderCards();
loadCards();
