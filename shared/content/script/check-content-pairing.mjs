import '../../../config/environment.mjs';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CONTENT = join(ROOT, 'shared', 'content');
const LOCALES = ['zh-Hans-CN', 'en-US'];
const problems = [];

function frontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const result = {};
  for (const line of match[1].split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z0-9_-]+):\s*(.+)$/);
    if (m) result[m[1]] = m[2].trim();
  }
  return result;
}

function unquote(value) {
  if (!value) return undefined;
  try { return JSON.parse(value); } catch { return value.replace(/^["']|["']$/g, ''); }
}

function walk(dir, rel = '') {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const r = rel ? `${rel}/${name}` : name;
    if (statSync(full).isDirectory()) out.push(...walk(full, r));
    else out.push(r);
  }
  return out;
}

/** 双语配对与 frontmatter 一致性 */
for (const base of ['api', 'legal']) {
  const dir = join(CONTENT, base);
  const files = walk(dir);
  for (const rel of files) {
    if (rel === 'data.json') continue;
    const m = rel.match(/^(.*)\.(zh-Hans-CN|en-US)\.md$/);
    if (!m) {
      problems.push(`Does not follow the index.{locale}.md naming convention: ${base}/${rel}`);
      continue;
    }
    const [, stem, locale] = m;
    const other = locale === 'zh-Hans-CN' ? 'en-US' : 'zh-Hans-CN';
    if (!files.includes(`${stem}.${other}.md`)) {
      problems.push(`Missing bilingual counterpart: ${base}/${stem}.${other}.md`);
    }
    const fm = frontmatter(readFileSync(join(dir, rel), 'utf8'));
    if (unquote(fm.locale) !== locale) problems.push(`frontmatter locale does not match the filename: ${base}/${rel}`);
    if (base === 'legal') {
      if (!unquote(fm.summary)) problems.push(`Legal document is missing summary: ${base}/${rel}`);
    }
    if (base === 'api') {
      const namespace = stem.replace(/(^|\/)index$/, '$1').replace(/\/+$/, '');
      const declared = unquote(fm.namespace);
      if (namespace === '') {
        problems.push(`API 根文档未被路由，请移除或接入页面：${base}/${rel}`);
      } else if (declared !== namespace.replace(/\//g, '.')) {
        problems.push(`frontmatter namespace does not match the directory chain: ${base}/${rel} (${declared} !== ${namespace.replace(/\//g, '.')})`);
      }
    }
  }
}

/** api/data.json 与文档目录树一一对应 */
const index = JSON.parse(readFileSync(join(CONTENT, 'api', 'data.json'), 'utf8'));
const apiDocs = walk(join(CONTENT, 'api')).filter((f) => f.endsWith('.zh-Hans-CN.md'));
const docPaths = new Set(apiDocs.map((f) => {
  const dir = f.replace(/(^|\/)index\.zh-Hans-CN\.md$/, '');
  return dir === '' ? '/' : '/' + dir + '/';
}));
for (const [ns, url] of Object.entries(index)) {
  if (!url.endsWith('/')) problems.push(`api/data.json path must end with /: ${ns} -> ${url}`);
  if (!docPaths.has(url)) problems.push(`Missing bilingual document for api/data.json entry: ${ns} -> ${url}`);
}
const supplementaryApiPages = new Set(['/Homory.Api/']);
for (const p of docPaths) {
  if (p === '/') continue;
  const registered = Object.values(index).includes(p)
    || Object.values(index).some((url) => p !== url && p.startsWith(url))
    || supplementaryApiPages.has(p);
  if (!registered) problems.push(`Document directory is not nested under any namespace in api/data.json: ${p}`);
}

/** www 架构图节点必须与 www.css 的 grid-template-areas 完全一致，避免数据与布局漂移 */
const wwwData = JSON.parse(readFileSync(join(CONTENT, 'www', 'data.json'), 'utf8'));
const flowNodeIds = new Set((wwwData.flow?.nodes ?? []).map((node) => node.id));
const wwwCss = readFileSync(join(ROOT, 'shared', 'asset', 'source', 'style', 'page', 'www.css'), 'utf8');
const cssNodeIds = new Set([...wwwCss.matchAll(/\.flow-node\[data-node="([^"]+)"\]\s*\{/g)].map((m) => m[1]));
for (const id of flowNodeIds) if (!cssNodeIds.has(id)) problems.push(`www 架构图节点缺少 CSS 网格区域: ${id}`);
for (const id of cssNodeIds) if (!flowNodeIds.has(id)) problems.push(`www.css 网格区域缺少架构图节点: ${id}`);

/** 四站 data.json 命名与位置一致 */
for (const site of ['www', 'api', 'app', 'cdn']) {
  if (!existsSync(join(CONTENT, site, 'data.json'))) problems.push(`Missing ${site}/data.json`);
}
if (!existsSync(join(CONTENT, 'cdn', 'asset.json'))) problems.push('Missing cdn/asset.json');

if (problems.length > 0) {
  console.error(`[content:check] failed with ${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`[content:check] ok api=${apiDocs.length} pairs`);
