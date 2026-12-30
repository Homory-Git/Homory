import '../../../config/environment.mjs';
import { STABLE_ROOT_FILES } from '../../../config/asset.mjs';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const SOURCE = join(ROOT, 'shared', 'asset', 'source');
const BUILD = join(ROOT, 'shared', 'asset', 'build');
const STAGING = `${BUILD}.staging`;
const CONTENT_ASSET = join(ROOT, 'shared', 'content', 'cdn', 'asset.json');

const sha256Hex = (buffer) => createHash('sha256').update(buffer).digest('hex');
const sha384Integrity = (buffer) => 'sha384-' + createHash('sha384').update(buffer).digest('base64');

function walk(dir) {
  const files = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

/** 在 basename 与扩展名之间插入 .<10位hex> */
function hashedPath(logicalId, hash) {
  const dot = logicalId.lastIndexOf('.');
  const base = dot === -1 ? logicalId : logicalId.slice(0, dot);
  const ext = dot === -1 ? '' : logicalId.slice(dot);
  return '/' + base + '.' + hash + ext;
}

rmSync(STAGING, { recursive: true, force: true });
mkdirSync(STAGING, { recursive: true });

const entries = {};
const logicalToPath = new Map();

function publish(logicalId, content) {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
  const hash = sha256Hex(buffer).slice(0, 10);
  const path = hashedPath(logicalId, hash);
  const target = join(STAGING, path.replace(/^\//, '').split('/').join(sep));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, buffer);
  entries[logicalId] = { path, size: buffer.length, integrity: sha384Integrity(buffer) };
  logicalToPath.set(logicalId, path);
}

const catalog = JSON.parse(readFileSync(CONTENT_ASSET, 'utf8'));
for (const key of ['icon', 'font', 'style', 'json']) {
  if (!Array.isArray(catalog[key])) throw new Error(`asset.json is missing category: ${key}`);
}

// 先哈希非 CSS、非 JSON 资源（woff2 / svg / 基础 js）；stable 目录是稳态固定文件，不进入版本化 manifest
for (const full of walk(SOURCE)) {
  const logicalId = relative(SOURCE, full).split(sep).join('/');
  if (logicalId.startsWith('script/cdn/') || logicalId.startsWith('stable/')) continue;
  if (!/\.(woff2|svg|js)$/.test(logicalId)) continue;
  publish(logicalId, readFileSync(full));
}

// 再哈希 JSON，并把旧站 {{cdn:<logicalId>}} 占位符解析为已发布的哈希路径
const pendingJson = walk(SOURCE)
  .filter((full) => full.endsWith('.json') && !relative(SOURCE, full).split(sep).join('/').startsWith('stable/'))
  .map((full) => ({ full, logicalId: relative(SOURCE, full).split(sep).join('/') }));
while (pendingJson.length > 0) {
  let progressed = false;
  for (let i = pendingJson.length - 1; i >= 0; i -= 1) {
    const { full, logicalId } = pendingJson[i];
    let unresolved = false;
    const content = readFileSync(full, 'utf8').replace(/\{\{cdn:([^}]+)\}\}/g, (_, id) => {
      const hashed = logicalToPath.get(id);
      if (!hashed) {
        unresolved = true;
        return `{{cdn:${id}}}`;
      }
      return hashed;
    });
    if (unresolved) continue;
    publish(logicalId, content);
    pendingJson.splice(i, 1);
    progressed = true;
  }
  if (!progressed) {
    const ids = pendingJson.map((item) => item.logicalId).join(', ');
    throw new Error(`Unresolved {{cdn:...}} placeholder in JSON assets: ${ids}`);
  }
}

// 清单页展示规则：排除 core 与脚本、字体仅保留 CSS、图标按图标集折叠为通配符
function createPublicAssetList(ids) {
  const list = [];
  const iconDirs = new Set();
  const iconVariants = new Map();
  for (const id of ids) {
    if (id === 'json/asset-index.json' || id.startsWith('script/') || id.split('/').includes('core')) continue;
    if (id.startsWith('icon/')) {
      const parts = id.split('/');
      const ext = posix.extname(id);
      if (parts.length === 4 && ext) {
        const collection = `${parts[0]}/${parts[1]}`;
        const key = `${collection}/${ext.toLowerCase()}`;
        let group = iconVariants.get(key);
        if (!group) {
          group = { collection, ext, variants: new Set() };
          iconVariants.set(key, group);
        }
        group.variants.add(parts[2]);
      } else {
        const slash = id.lastIndexOf('/');
        if (slash !== -1) iconDirs.add(`${id.slice(0, slash)}/${ext ? `{name}${ext}` : '*'}`);
      }
      continue;
    }
    if (id.startsWith('font/') && !id.endsWith('.css')) continue;
    list.push(id);
  }
  for (const group of iconVariants.values()) {
    const variants = [...group.variants].sort((a, b) => a.localeCompare(b));
    if (variants.length > 1) {
      iconDirs.add(`${group.collection}/{${variants.join(',')}}/{name}${group.ext}`);
    } else {
      iconDirs.add(`${group.collection}/${variants[0]}/{name}${group.ext}`);
    }
  }
  list.push(...iconDirs);
  return [...new Set(list)].sort((a, b) => a.localeCompare(b));
}

// 生成旧站清单页所需的 stable / versioned 逻辑名索引
publish('json/asset-index.json', JSON.stringify({
  stable: STABLE_ROOT_FILES.map((name) => `/${name}`).sort((a, b) => a.localeCompare(b)),
  versioned: createPublicAssetList([
    ...catalog.icon, ...catalog.font, ...catalog.style, ...catalog.json,
  ]),
}));

// 发布旧站 CDN 交互脚本，把 JSON 逻辑路径重写为已发布的哈希路径
for (const full of walk(SOURCE)) {
  const logicalId = relative(SOURCE, full).split(sep).join('/');
  if (!logicalId.startsWith('script/cdn/') || !logicalId.endsWith('.js')) continue;
  const content = readFileSync(full, 'utf8').replace(/"\/json\/([^"]+)"/g, (match, id) => {
    if (id === 'asset.json') return '"/asset.json"';
    const hashed = logicalToPath.get(`json/${id}`);
    if (!hashed) throw new Error(`Script ${logicalId} references an unhashed JSON asset: ${id}`);
    return `"${hashed}"`;
  });
  publish(logicalId, content);
}

// 重写 font/*.css 的 url() 为相对已发布 CSS 的哈希路径，然后哈希全部 CSS
for (const full of walk(SOURCE)) {
  const logicalId = relative(SOURCE, full).split(sep).join('/');
  if (!logicalId.endsWith('.css')) continue;
  let content = readFileSync(full, 'utf8');
  if (/^font\/[^/]+\.css$/.test(logicalId)) {
    const fontDir = posix.dirname(logicalId);
    content = content.replace(/url\(\s*["']?\.\/([^"')]+)["']?\s*\)/g, (match, ref) => {
      const id = posix.normalize(posix.join(fontDir, ref)).replace(/^\.\//, '');
      const hashed = logicalToPath.get(id);
      if (!hashed) throw new Error(`Font CSS ${logicalId} references an unhashed asset: ${ref}`);
      return `url("./${posix.relative('/' + fontDir, hashed)}")`;
    });
  }
  publish(logicalId, content);
}

// 校验 asset.json 引用全部存在于 manifest
for (const key of ['icon', 'font', 'style', 'json']) {
  for (const id of catalog[key]) {
    if (typeof id !== 'string' || !Object.hasOwn(entries, id)) {
      throw new Error(`asset.json category ${key} references a logical ID missing from manifest: ${id}`);
    }
  }
}

// 稳定文件原样拷贝（不入 manifest）
for (const name of STABLE_ROOT_FILES) {
  const src = join(SOURCE, 'stable', name);
  if (!existsSync(src)) throw new Error(`Missing stable asset: ${name}`);
  cpSync(src, join(STAGING, name));
}

// 汇总 manifest 版本（全部条目哈希的聚合摘要）
const version = createHash('sha256')
  .update(Object.entries(entries).map(([id, item]) => `${id}:${item.path}:${item.integrity}`).sort().join('\n'))
  .digest('hex').slice(0, 12);
writeFileSync(join(STAGING, 'manifest.json'), JSON.stringify({ version, entries }) + '\n');
writeFileSync(join(STAGING, 'asset.json'), JSON.stringify(catalog, null, 2) + '\n');

// 仅清理过期产物，避免每次全量删除已哈希文件
const desired = new Set([
  ...Object.values(entries).map(({ path }) => path.replace(/^\//, '')),
  ...STABLE_ROOT_FILES,
  'manifest.json',
  'asset.json',
]);
for (const full of walk(STAGING)) {
  const rel = relative(STAGING, full).split(sep).join('/');
  if (!desired.has(rel)) unlinkSync(full);
}

rmSync(BUILD, { recursive: true, force: true });
renameSync(STAGING, BUILD);

console.log(`[asset:build] version=${version} entries=${Object.keys(entries).length} stable=${STABLE_ROOT_FILES.length}`);
