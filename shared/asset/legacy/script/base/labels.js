let cached = null;

/** 读取由页面服务端渲染的统一翻译字典（当前语言） */
export function readLabels() {
  if (cached) return cached;
  const node = document.getElementById("cdn-labels");
  try {
    cached = node ? JSON.parse(node.textContent || "{}") : {};
  } catch {
    cached = {};
  }
  return cached;
}

export function readLocale() {
  const lang = document.documentElement.lang || "";
  return lang.toLowerCase().startsWith("en") ? "en" : "zh";
}
