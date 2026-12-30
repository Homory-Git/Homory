import '../../config/environment.mjs';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_LOCALE, LOCALES, LOCALE_META, getLocalizedPath } from '../../shared/config/source/locale.ts';
import { dictionary } from '../../shared/config/source/localization/index.ts';
import { SITE_IDS, SITE_REGISTRY, CDN_ORIGIN } from '../../config/site.ts';
import { FAVICON_FILES, HTML_FAVICON_FILES, STABLE_ROOT_FILES } from '../../config/asset.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BUILD = join(ROOT, 'build');
const ASSET_BUILD = join(ROOT, 'shared', 'asset', 'build');
const CSP_FILE = join(ROOT, 'caddy', 'snippet', 'csp-hash.caddy');
const JSON_OUT = process.argv.includes('--json');
const WRITE_CSP = process.argv.includes('--write-csp');
const siteArg = process.argv.find((a) => a.startsWith('--site='))?.slice('--site='.length);
const sites = process.argv.includes('--all') ? [...SITE_IDS] : [siteArg ?? process.env.SITE ?? 'www'];

const problems = [];
const report = (site, file, expected, actual) => {
  problems.push(`${site} | ${file} | ${expected} | ${actual}`);
};

function listFiles(dir, prefix = '') {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = prefix ? `${prefix}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...listFiles(full, rel));
    else out.push(rel);
  }
  return out;
}

function parseJson(text, siteId, file) {
  try {
    return JSON.parse(text);
  } catch (error) {
    report(siteId, file, 'valid JSON', String(error));
    return null;
  }
}

function inlineScriptHashes(html) {
  const hashes = [];
  for (const match of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/type\s*=\s*["']application\/json["']/i.test(match[1])) continue;
    if (/\bsrc\s*=/i.test(match[1])) continue;
    // CSP 对脚本正文做原始字节哈希，不能 trim 首尾空白；保留原始内容才能与浏览器一致
    const code = match[2];
    if (code.trim()) hashes.push(createHash('sha256').update(code).digest('base64'));
  }
  return hashes;
}

let manifest;
try {
  manifest = JSON.parse(readFileSync(join(ASSET_BUILD, 'manifest.json'), 'utf8'));
} catch (error) {
  console.error(`[verify] 无法读取资源 manifest，请先运行 pnpm asset:build：${error}`);
  process.exit(1);
}
const manifestByPath = new Map(Object.values(manifest.entries).map((entry) => [entry.path, entry]));
const cdnOrigin = CDN_ORIGIN.replace(/\/$/, '');
const cdnPattern = cdnOrigin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
for (const name of STABLE_ROOT_FILES) {
  if (!existsSync(join(ASSET_BUILD, name))) report('cdn', name, 'stable root file exists in asset build', 'missing');
}

for (const siteId of sites) {
  const site = SITE_REGISTRY[siteId];
  const dir = join(BUILD, siteId);
  const htmlFiles = listFiles(dir).filter((f) => f.endsWith('.html'));

  const mustExist = [
    'index.html', 'data.json', 'service-worker.js', 'app.webmanifest', 'robots.txt', 'sitemap.xml',
    ...LOCALES.flatMap((locale) => [`${locale}/index.html`, `${locale}/404/index.html`, `${locale}/500/index.html`]),
  ];
  const extra = {
    www: LOCALES.flatMap((l) => [`${l}/legal/privacy/index.html`, `${l}/legal/terms/index.html`]),
    api: [],
    app: [],
    cdn: LOCALES.flatMap((l) => [
      `${l}/font/index.html`, `${l}/font/inter/index.html`, `${l}/font/jetbrains-mono/index.html`,
      `${l}/font/oppo-sans/index.html`, `${l}/icon/index.html`, `${l}/icon/tabler/index.html`,
      `${l}/index-versioned/index.html`, `${l}/index-stable/index.html`,
    ]),
  }[siteId];
  for (const rel of [...mustExist, ...extra]) {
    if (!existsSync(join(dir, rel))) report(siteId, rel, 'file exists', 'missing');
  }

  const dataText = existsSync(join(dir, 'data.json')) ? readFileSync(join(dir, 'data.json'), 'utf8') : '{}';
  parseJson(dataText, siteId, 'data.json');
  const manifestText = existsSync(join(dir, 'app.webmanifest')) ? readFileSync(join(dir, 'app.webmanifest'), 'utf8') : '';
  if (manifestText.includes('\n')) report(siteId, 'app.webmanifest', 'single compact line', 'multiple lines');
  const pwa = manifestText ? parseJson(manifestText, siteId, 'app.webmanifest') : {};
  const expectedDesc = dictionary('zh-Hans-CN')[site.descriptionKey];
  if (pwa && pwa.description !== expectedDesc) {
    report(siteId, 'app.webmanifest', `description=${expectedDesc}`, String(pwa.description));
  }
  const icons = pwa?.icons ?? [];
  for (const name of ['favicon-192.png', 'favicon-512.png', 'favicon-192-maskable.png', 'favicon-512-maskable.png']) {
    if (!icons.some((icon) => icon.src === `${cdnOrigin}/${name}`)) {
      report(siteId, 'app.webmanifest', `${cdnOrigin}/${name}`, 'missing');
    }
  }
  const sw = existsSync(join(dir, 'service-worker.js')) ? readFileSync(join(dir, 'service-worker.js'), 'utf8') : '';
  for (const name of FAVICON_FILES) {
    if (!sw.includes(`${cdnOrigin}/${name}`)) report(siteId, 'service-worker.js', `precache ${name}`, 'missing');
  }
  for (const token of ['offlineNavigation', '503', 'Offline', 'no-store', 'localeCounterpart', 'localeShell', '/zh-Hans-CN/']) {
    if (!sw.includes(token)) report(siteId, 'service-worker.js', `contains ${token}`, 'missing');
  }
  if (sw.includes("url.origin + '/'")) report(siteId, 'service-worker.js', 'no root fallback key', 'found');
  if (siteId === 'api' && !sw.includes('/api')) report(siteId, 'service-worker.js', 'excludes /api', 'missing');
  if (siteId === 'app' && !sw.includes('/app')) report(siteId, 'service-worker.js', 'excludes /app', 'missing');

  const publicDir = join(ROOT, 'web', 'public', siteId);
  for (const rel of listFiles(publicDir)) {
    if (/^(font|icon|style|json|script)\//.test(rel) || /\.[0-9a-f]{10}\./.test(rel)) {
      report(siteId, `public/${siteId}/${rel}`, 'stable files only', 'asset copy found');
    }
  }

  const htmlByRel = new Map(htmlFiles.map((f) => [f, readFileSync(join(dir, f), 'utf8')]));
  for (const [rel, html] of htmlByRel) {
    const locale = LOCALES.find((l) => rel.startsWith(`${l}/`));
    const isError = /\/(404|500)\/index\.html$/.test(rel);
    const isDevFallback = rel === 'index.html';

    if (locale) {
      if (!html.includes(`<html lang="${locale}"`)) report(siteId, rel, `lang=${locale}`, 'mismatch');
      if (!html.includes(`dir="${LOCALE_META[locale].dir}"`)) report(siteId, rel, `dir=${LOCALE_META[locale].dir}`, 'mismatch');
      if (!html.includes(`data-site="${siteId}"`)) report(siteId, rel, `data-site=${siteId}`, 'mismatch');
    }
    if (!isError && !isDevFallback) {
      const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
      if (!canonical) report(siteId, rel, 'canonical', 'missing');
      if (!html.includes('<link rel="alternate" hreflang="x-default"')) report(siteId, rel, 'x-default', 'missing');
      if (!html.includes('<meta name="format-detection" content="telephone=no"')) report(siteId, rel, 'format-detection', 'missing');
      if ((html.match(/<meta name="theme-color"/g) ?? []).length !== 1) report(siteId, rel, 'single theme-color', 'mismatch');
      for (const name of HTML_FAVICON_FILES) {
        if (!html.includes(`${cdnOrigin}/${name}`)) report(siteId, rel, `favicon ${name}`, 'missing');
      }
      if (!html.includes('<link rel="apple-touch-icon"')) report(siteId, rel, 'apple-touch-icon', 'missing');
      if (!html.includes('<link rel="manifest" href="/app.webmanifest"')) report(siteId, rel, 'manifest link', 'missing');
      for (const prop of ['og:title', 'og:description', 'og:image', 'twitter:card', 'twitter:title', 'twitter:description']) {
        if (!html.includes(`"${prop}"`)) report(siteId, rel, prop, 'missing');
      }
      if (!html.includes('<link rel="expect" href="#site-header" blocking="render"')) {
        report(siteId, rel, 'render-blocking #site-header expectation', 'missing');
      }
      if (!html.includes('id="site-header"')) report(siteId, rel, '#site-header anchor', 'missing');
      // 首屏字体预加载：只要求至少一个来自 manifest 的真实字体条目，避免全局预加载大体积 CJK 字体
      const preloadTags = [...html.matchAll(/<link\b[^>]*rel="preload"[^>]*>/g)].map((m) => m[0]);
      if (preloadTags.length < 1) report(siteId, rel, 'critical font preload', 'missing');
      for (const tag of preloadTags) {
        const href = tag.match(/href="([^"]+)"/)?.[1] ?? '';
        if (!href.startsWith(`${cdnOrigin}/font/`)) {
          report(siteId, rel, `font preload from ${cdnOrigin}/font/`, href);
          continue;
        }
        if (!manifestByPath.has(href.slice(cdnOrigin.length))) {
          report(siteId, rel, `manifest entry ${href.slice(cdnOrigin.length)}`, 'missing');
        }
        if (!tag.includes('as="font"') || !tag.includes('type="font/woff2"') || !tag.includes('crossorigin')) {
          report(siteId, rel, 'font preload as/type/crossorigin', 'missing');
        }
      }
    } else if (isError) {
      if (!html.includes('noindex')) report(siteId, rel, 'noindex', 'missing');
      if (html.includes('rel="canonical"')) report(siteId, rel, 'no canonical', 'present');
    }

    for (const match of html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)) {
      const tag = match[0];
      const href = tag.match(/href="([^"]+)"/)?.[1] ?? '';
      const integrity = tag.match(/integrity="([^"]+)"/)?.[1];
      if (!href.startsWith(cdnOrigin + '/')) {
        report(siteId, rel, `CDN stylesheet from ${cdnOrigin}/...`, href);
        continue;
      }
      const path = href.slice(cdnOrigin.length);
      const entry = manifestByPath.get(path);
      if (!entry) report(siteId, rel, `manifest entry ${path}`, 'missing');
      else if (integrity !== entry.integrity) report(siteId, rel, `integrity ${entry.integrity}`, String(integrity));
      if (!tag.includes('crossorigin="anonymous"')) report(siteId, rel, 'crossorigin="anonymous"', 'missing');
    }
    for (const match of html.matchAll(new RegExp(`${cdnPattern}/(style|font|icon|json|script|_astro)/[^"\\s<>]+`, 'g'))) {
      const url = match[0];
      const path = url.slice(cdnOrigin.length);
      if (path.startsWith(`/_astro/${siteId}/`)) {
        const astroRel = path.replace(/^\//, '');
        if (!existsSync(join(ASSET_BUILD, astroRel)) && !existsSync(join(dir, astroRel))) {
          report(siteId, rel, `_astro asset exists ${astroRel}`, 'missing');
        }
      } else if (!manifestByPath.has(path)) {
        report(siteId, rel, `manifest asset ${path}`, 'missing');
      }
    }
    if (html.includes('/_astro/') && !new RegExp(`${cdnPattern}/_astro/${siteId}/`).test(html)) {
      report(siteId, rel, `assetsPrefix points to /_astro/${siteId}/`, 'mismatch');
    }

    for (const match of html.matchAll(/\bhref="(\/[^"]*)"/g)) {
      const href = match[1];
      if (/^\/(?:api|app)(?:\/|$)|^\/set-locale/.test(href)) continue;
      const [pathPart, anchor] = href.split('#');
      let decoded;
      try {
        decoded = decodeURIComponent(pathPart || '/');
      } catch {
        report(siteId, rel, `valid URL ${href}`, 'invalid encoding');
        continue;
      }
      let targetRel = decoded.replace(/^\/+/, '');
      if (!targetRel || targetRel.endsWith('/')) targetRel += 'index.html';
      const target = htmlByRel.get(targetRel);
      if (!target) {
        if (targetRel === 'data.json' || targetRel === 'service-worker.js' || targetRel === 'app.webmanifest'
          || targetRel === 'robots.txt' || targetRel === 'sitemap.xml') continue;
        report(siteId, rel, `internal link resolves ${href}`, 'target not found');
      } else if (anchor && !target.includes(`id="${anchor}"`)) {
        report(siteId, rel, `anchor resolves ${href}`, 'anchor not found');
      }
    }
  }

  const sitemap = existsSync(join(dir, 'sitemap.xml')) ? readFileSync(join(dir, 'sitemap.xml'), 'utf8') : '';
  for (const locale of LOCALES) {
    if (!sitemap.includes(`${site.origin}/${locale}/`)) report(siteId, 'sitemap.xml', `${site.origin}/${locale}/`, 'missing');
  }
  if (/\/(?:404|500)\//.test(sitemap)) report(siteId, 'sitemap.xml', 'no 404/500 entries', 'found');
  for (const match of sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const chunk = match[1];
    const loc = chunk.match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (!loc) continue;
    const expectedDefault = new URL(getLocalizedPath(DEFAULT_LOCALE, loc.replace(site.origin, '').replace(/^\/(?:zh-Hans-CN|en-US)/, '')), site.origin).href;
    const actualDefault = chunk.match(/hreflang="x-default" href="([^"]+)"/)?.[1];
    if (actualDefault !== expectedDefault) {
      report(siteId, 'sitemap.xml', `x-default=${expectedDefault}`, String(actualDefault));
    }
  }
  for (const rel of htmlFiles) {
    if (!/\/(404|500)\/index\.html$/.test(rel) && !rel.startsWith('index.html')) {
      const m = rel.match(/^(zh-Hans-CN|en-US)\/(.*)\/index\.html$/);
      if (m && !sitemap.includes(`${site.origin}/${m[1]}/${m[2]}/`)) {
        report(siteId, 'sitemap.xml', `${m[1]}/${m[2]}/`, 'missing');
      }
      if (rel === 'zh-Hans-CN/index.html' && !sitemap.includes(`${site.origin}/zh-Hans-CN/`)) {
        report(siteId, 'sitemap.xml', `${site.origin}/zh-Hans-CN/`, 'missing');
      }
    }
  }
}

// CSP 哈希以全部已构建站点为准，避免 --site 单站写入覆盖其他站点所需哈希
const allInlineHashes = new Set();
for (const siteId of SITE_IDS) {
  const dir = join(BUILD, siteId);
  for (const rel of listFiles(dir).filter((f) => f.endsWith('.html'))) {
    for (const hash of inlineScriptHashes(readFileSync(join(dir, rel), 'utf8'))) allInlineHashes.add(hash);
  }
}
const hashList = [...allInlineHashes].sort().map((h) => `'sha256-${h}'`).join(' ');
const cspContent = `(csp-hash) {
\t# 主题初始化等内联脚本以 is:inline 注入，必须用哈希放行，禁止退化为 'unsafe-inline'
\tvars csp_hash "${hashList}"
}
`;
if (WRITE_CSP) {
  writeFileSync(CSP_FILE, cspContent);
} else if (existsSync(CSP_FILE)) {
  const current = readFileSync(CSP_FILE, 'utf8');
  const currentHashes = new Set([...current.matchAll(/sha256-([A-Za-z0-9+/=]+)/g)].map((m) => m[1]));
  for (const h of allInlineHashes) {
    if (!currentHashes.has(h)) report('caddy', 'csp-hash.caddy', `sha256-${h}`, 'missing (run pnpm csp:sync)');
  }
  for (const h of currentHashes) {
    if (!allInlineHashes.has(h)) report('caddy', 'csp-hash.caddy', `remove stale sha256-${h}`, 'stale (run pnpm csp:sync)');
  }
}

if (problems.length > 0) {
  if (JSON_OUT) console.log(JSON.stringify({ ok: false, problems }, null, 2));
  console.error(`[verify] failed with ${problems.length} problem(s):\nProblem | Location | Expected | Actual\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`[verify] ok sites=${sites.join(',')} inlineHashes=${allInlineHashes.size}`);
