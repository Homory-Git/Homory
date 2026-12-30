import { readLabels } from "../base/labels.js";
import { fetchJson } from "../base/http.js";

const LABELS = readLabels();

const PAGE_SIZE = 24;
const SVG_NS = "http://www.w3.org/2000/svg";

const CATEGORY_ORDER = ["icon", "font", "style", "script", "image", "music", "other"];
const CATEGORY_RANK = new Map(CATEGORY_ORDER.map((id, index) => [id, index]));

const CATEGORY_META = {
  icon: { labelKey: "cat_icon", icon: "icon" },
  font: { labelKey: "cat_font", icon: "font" },
  style: { labelKey: "cat_style", icon: "style" },
  script: { labelKey: "cat_script", icon: "script" },
  image: { labelKey: "cat_image", icon: "image" },
  music: { labelKey: "cat_music", icon: "music" },
  other: { labelKey: "cat_other", icon: "other" },
};

const CATEGORY_ICONS = {
  all: '<path d="M3.604 7.197l7.138 -3.109a.96 .96 0 0 1 1.27 .527l4.924 11.902a1 1 0 0 1 -.514 1.304l-7.137 3.109a.96 .96 0 0 1 -1.271 -.527l-4.924 -11.903a1 1 0 0 1 .514 -1.304l0 .001"/><path d="M15 4h1a1 1 0 0 1 1 1v3.5"/><path d="M20 6c.264 .112 .52 .217 .768 .315a1 1 0 0 1 .53 1.311l-2.298 5.374"/>',
  icon: '<path d="M3 6.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0 -7 0"/><path d="M2.5 21h8l-4 -7l-4 7"/><path d="M14 3l7 7"/><path d="M14 10l7 -7"/><path d="M14 14h7v7h-7l0 -7"/>',
  font: '<path d="M4 20l3 0"/><path d="M14 20l7 0"/><path d="M6.9 15l6.9 0"/><path d="M10.2 6.3l5.8 13.7"/><path d="M5 20l6 -16l2 0l7 16"/>',
  style: '<path d="M3 21v-4a4 4 0 1 1 4 4h-4"/><path d="M21 3a16 16 0 0 0 -12.8 10.2"/><path d="M21 3a16 16 0 0 1 -10.2 12.8"/><path d="M10.6 9a9 9 0 0 0 4.4 4.4"/>',
  script: '<path d="M7 8l-4 4l4 4"/><path d="M17 8l4 4l-4 4"/><path d="M14 4l-4 16"/>',
  image: '<path d="M15 8h.01"/><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z"/><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5"/><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"/>',
  music: '<path d="M3 17a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"/><path d="M13 17a3 3 0 1 0 6 0a3 3 0 1 0 -6 0"/><path d="M9 17v-13h10v13"/><path d="M9 8h10"/>',
  other: '<path d="M14 3v4a1 1 0 0 0 1 1h4"/><path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2z"/><path d="M12 11v4"/><path d="M12 18h.01"/>',
};

const PREFIX_CATEGORY = {
  icon: "icon",
  font: "font",
  style: "style",
  styles: "style",
  script: "script",
  js: "script",
  image: "image",
  images: "image",
  img: "image",
  music: "music",
  audio: "music",
};

const SUFFIX_CATEGORY = {
  ".css": "style",
  ".scss": "style",
  ".less": "style",
  ".js": "script",
  ".mjs": "script",
  ".ts": "script",
  ".svg": "image",
  ".png": "image",
  ".jpg": "image",
  ".jpeg": "image",
  ".webp": "image",
  ".gif": "image",
  ".avif": "image",
  ".ico": "image",
  ".mp3": "music",
  ".wav": "music",
  ".ogg": "music",
  ".flac": "music",
  ".aac": "music",
  ".m4a": "music",
  ".woff2": "font",
  ".woff": "font",
  ".ttf": "font",
  ".otf": "font",
};

let urlTimer = null;

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

function createEl(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function createCategoryIcon(name) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ui-icon category-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = CATEGORY_ICONS[name] || CATEGORY_ICONS.other;
  return svg;
}

function suffixOf(name) {
  const clean = name.split("#")[0].split("?")[0];
  const slash = clean.lastIndexOf("/");
  const base = slash === -1 ? clean : clean.slice(slash + 1);
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot).toLowerCase() : "";
}

function categoryOf(name, suffix) {
  const trimmed = name.toLowerCase().replace(/^\/+/, "");
  const first = trimmed.split("/")[0];
  if (PREFIX_CATEGORY[first]) return PREFIX_CATEGORY[first];
  if (SUFFIX_CATEGORY[suffix]) return SUFFIX_CATEGORY[suffix];
  return "other";
}

function normalizeItem(name) {
  const suffix = suffixOf(name);
  return {
    name,
    lower: name.toLowerCase(),
    category: categoryOf(name, suffix),
  };
}

export function initListPage(kind) {
  let items = [];
  let loaded = false;
  let renderedCount = 0;
  let currentMatched = [];

  const state = {
    query: "",
    category: "all",
    limit: PAGE_SIZE,
  };

  const searchWrap = document.getElementById("search-wrap");
  const searchInput = document.getElementById("search-input");
  const searchClear = document.getElementById("search-clear");
  const categoryTabs = document.getElementById("category-tabs");
  const panel = document.getElementById("list-panel");
  const loadMoreWrap = document.getElementById("load-more-wrap");
  const loadMoreBtn = document.getElementById("load-more");

  function t(key) {
    return LABELS[key] ?? key;
  }

  function updateClear() {
    const has = searchInput.value.length > 0;
    searchWrap.classList.toggle("has-value", has);
    searchClear.hidden = !has;
  }

  function updateCategoryTabsPressed() {
    if (!categoryTabs) return;
    for (const button of categoryTabs.querySelectorAll(".category-tab")) {
      const active = button.dataset.category === state.category;
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
  }

  function renderCategoryTabs() {
    if (!categoryTabs) return;
    const counts = new Map();
    for (const item of items) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    const tabs = [{ id: "all", labelKey: "cat_all", icon: "all", count: items.length }];
    for (const category of CATEGORY_ORDER) {
      const count = counts.get(category);
      if (!count) continue;
      const meta = CATEGORY_META[category] || CATEGORY_META.other;
      tabs.push({ id: category, labelKey: meta.labelKey, icon: meta.icon, count });
    }
    if (!tabs.some((tab) => tab.id === state.category)) state.category = "all";

    const frag = document.createDocumentFragment();
    for (const tab of tabs) {
      const button = createEl("button", "category-tab");
      button.type = "button";
      button.dataset.category = tab.id;
      button.setAttribute("aria-pressed", tab.id === state.category ? "true" : "false");
      button.append(
        createCategoryIcon(tab.icon),
        createEl("span", "category-tab-label", t(tab.labelKey)),
        createEl("span", "category-tab-count", String(tab.count)),
      );
      frag.append(button);
    }
    categoryTabs.replaceChildren(frag);
    categoryTabs.hidden = items.length === 0;
  }

  function getMatched() {
    const tokens = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matched = [];
    for (const item of items) {
      if (state.category !== "all" && item.category !== state.category) continue;
      if (tokens.length && !tokens.every((token) => item.lower.includes(token))) continue;
      matched.push(item);
    }
    matched.sort(
      (a, b) =>
        (CATEGORY_RANK.get(a.category) ?? 99) - (CATEGORY_RANK.get(b.category) ?? 99) ||
        a.name.localeCompare(b.name),
    );
    return matched;
  }

  function appendCard(grid, item) {
    const card = createEl("article", "asset-card");
    card.dataset.category = item.category;
    card.title = item.name;
    const code = createEl(
      "code",
      item.name.includes("{name}") ? "asset-name asset-name-wildcard" : "asset-name",
    );
    const slash = item.name.lastIndexOf("/");
    if (slash > 0 && slash < item.name.length - 1) {
      code.append(
        createEl("span", "asset-dir", item.name.slice(0, slash + 1)),
        createEl("span", "asset-leaf", item.name.slice(slash + 1)),
      );
    } else {
      code.append(createEl("span", "asset-leaf", item.name));
    }
    card.append(code);
    grid.append(card);
  }

  function appendGroup(parent, category, groupItems) {
    const meta = CATEGORY_META[category] || CATEGORY_META.other;
    const section = createEl("section", "asset-group");
    section.dataset.category = category;
    const head = createEl("div", "asset-group-head");
    const title = createEl("h2", "asset-group-title");
    title.append(
      createCategoryIcon(meta.icon),
      createEl("span", "asset-group-label", t(meta.labelKey)),
    );
    head.append(title, createEl("span", "asset-group-count", String(groupItems.length)));
    const grid = createEl("div", "asset-grid");
    for (const item of groupItems) appendCard(grid, item);
    section.append(head, grid);
    parent.append(section);
  }

  function updateLoadMore() {
    if (!loadMoreWrap || !loadMoreBtn) return;
    const remaining = currentMatched.length - renderedCount;
    loadMoreWrap.hidden = remaining <= 0;
    if (remaining > 0) {
      loadMoreBtn.textContent = t("load_more").replace("{n}", String(remaining));
    }
  }

  function groupByCategory(list) {
    const groups = new Map();
    for (const item of list) {
      let group = groups.get(item.category);
      if (!group) {
        group = [];
        groups.set(item.category, group);
      }
      group.push(item);
    }
    return groups;
  }

  function render() {
    if (!panel) return;
    currentMatched = getMatched();
    if (currentMatched.length === 0) {
      panel.hidden = true;
      panel.replaceChildren();
      renderedCount = 0;
      if (loadMoreWrap) loadMoreWrap.hidden = true;
      return;
    }

    const visible = currentMatched.slice(0, state.limit);
    const groups = groupByCategory(visible);
    const frag = document.createDocumentFragment();
    for (const [category, groupItems] of groups) {
      appendGroup(frag, category, groupItems);
    }
    panel.replaceChildren(frag);
    panel.hidden = false;
    renderedCount = visible.length;
    updateLoadMore();
  }

  function appendMore() {
    if (!panel || renderedCount >= currentMatched.length) return;
    const from = renderedCount;
    const to = Math.min(from + PAGE_SIZE, currentMatched.length);
    state.limit = to;
    const groups = groupByCategory(currentMatched.slice(from, to));
    for (const [category, groupItems] of groups) {
      const existing = panel.querySelector(`.asset-group[data-category="${category}"]`);
      const grid = existing ? existing.querySelector(".asset-grid") : null;
      if (grid) {
        for (const item of groupItems) appendCard(grid, item);
        const count = existing.querySelector(".asset-group-count");
        if (count) count.textContent = String(grid.children.length);
      } else {
        appendGroup(panel, category, groupItems);
      }
    }
    renderedCount = to;
    updateLoadMore();
  }

  function syncControls() {
    renderCategoryTabs();
    render();
  }

  function writeUrl() {
    const params = new URLSearchParams();
    const q = state.query.trim();
    if (q) params.set("q", q);
    if (state.category !== "all") params.set("category", state.category);
    const search = params.toString();
    const url = location.pathname + (search ? `?${search}` : "");
    try {
      history.replaceState(null, "", url);
    } catch {
      /* ignore */
    }
  }

  function scheduleUrlWrite() {
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      urlTimer = null;
      writeUrl();
    }, 220);
  }

  function setQuery(value, syncUrl) {
    state.query = value;
    state.limit = PAGE_SIZE;
    if (searchInput.value !== value) searchInput.value = value;
    updateClear();
    render();
    if (syncUrl) scheduleUrlWrite();
  }

  function readUrlState() {
    const params = new URLSearchParams(location.search);
    state.query = params.get("q") || "";
    state.category = params.get("category") || "all";
    state.limit = PAGE_SIZE;
    if (searchInput.value !== state.query) searchInput.value = state.query;
    updateClear();
  }

  searchInput.addEventListener("input", () => {
    setQuery(searchInput.value, true);
  });

  searchInput.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (searchInput.value) {
        e.preventDefault();
        setQuery("", true);
      } else {
        searchInput.blur();
      }
    }
  });

  searchClear.addEventListener("click", () => {
    setQuery("", true);
    searchInput.focus();
  });

  if (categoryTabs) {
    categoryTabs.addEventListener("click", (event) => {
      const button = event.target.closest(".category-tab");
      if (!button || !categoryTabs.contains(button)) return;
      const next = button.dataset.category;
      if (!next || next === state.category) return;
      state.category = next;
      state.limit = PAGE_SIZE;
      updateCategoryTabsPressed();
      render();
      writeUrl();
    });
  }

  if (loadMoreBtn) {
    loadMoreBtn.addEventListener("click", () => {
      appendMore();
    });
  }

  document.addEventListener("keydown", (e) => {
    if (isTypingTarget(e.target)) return;
    if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  window.addEventListener("popstate", () => {
    readUrlState();
    if (loaded) syncControls();
  });

  readUrlState();

  fetchJson("{{cdn:json/asset-index.json}}")
    .then((data) => {
      const list = data && typeof data === "object" ? data[kind] : null;
      if (!Array.isArray(list)) throw new Error("Invalid asset list");
      items = list.filter((value) => typeof value === "string").map(normalizeItem);
      loaded = true;
      syncControls();
    })
    .catch(() => {
      items = [];
      loaded = true;
      syncControls();
    });
}
