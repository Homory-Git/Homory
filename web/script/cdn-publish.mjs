import '../../config/environment.mjs';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_HISTORY_ROOT, ASSET_ROOT } from '../../config/deploy.ts';
import { SITE_IDS } from '../../config/site.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BUILD = join(ROOT, 'shared', 'asset', 'build');
const SITE_BUILD = join(ROOT, 'build');

const siteArg = process.argv.find((a) => a.startsWith('--site='))?.slice('--site='.length);
const all = process.argv.includes('--all');
const sites = siteArg ? [siteArg] : (all || !process.env.SITE ? [...SITE_IDS] : [process.env.SITE]);
for (const site of sites) {
  if (!SITE_IDS.includes(site)) throw new Error(`Unknown site: ${site}`);
}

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

function copyFile(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to);
}

function atomicWrite(fromBuffer, target) {
  const tmp = target + '.new';
  writeFileSync(tmp, fromBuffer);
  renameSync(tmp, target);
}

const manifestBuffer = readFileSync(join(BUILD, 'manifest.json'));
const assetBuffer = readFileSync(join(BUILD, 'asset.json'));
const manifest = JSON.parse(manifestBuffer.toString('utf8'));

mkdirSync(ASSET_ROOT, { recursive: true });
mkdirSync(ASSET_HISTORY_ROOT, { recursive: true });

// 哈希文件先于 manifest 落盘
for (const rel of listFiles(BUILD)) {
  if (rel === 'manifest.json' || rel === 'asset.json') continue;
  copyFile(join(BUILD, rel), join(ASSET_ROOT, rel));
}

// 同步 _astro/<site>/
const astroSnapshot = {};
for (const site of sites) {
  const srcAstro = join(SITE_BUILD, site, '_astro');
  const files = listFiles(srcAstro);
  const siteFiles = [];
  for (const rel of files) {
    // Astro 已按 build.assets=_astro/<site> 输出，build/<site>/_astro 下自带站点前缀；
    // 发布路径与 HTML 中的 /_astro/<site>/... 保持一致，快照保存相对站点目录的路径供 prune 保护
    const assetRel = rel.startsWith(`${site}/`) ? rel.slice(site.length + 1) : rel;
    const destRel = `_astro/${site}/${assetRel}`;
    if (Object.values(manifest.entries).some((entry) => entry.path === '/' + destRel)) {
      throw new Error(`_astro conflicts with manifest path: /${destRel}`);
    }
    copyFile(join(srcAstro, rel), join(ASSET_ROOT, destRel));
    siteFiles.push(assetRel);
  }
  astroSnapshot[site] = siteFiles;
}

// 发布后回读校验 size / integrity
for (const [id, entry] of Object.entries(manifest.entries)) {
  const buffer = readFileSync(join(ASSET_ROOT, entry.path.replace(/^\//, '')));
  if (buffer.length !== entry.size) throw new Error(`Publish verification failed: size mismatch for ${id}`);
  const integrity = 'sha384-' + createHash('sha384').update(buffer).digest('base64');
  if (integrity !== entry.integrity) throw new Error(`Publish verification failed: integrity mismatch for ${id}`);
}

// 写历史快照再原子替换 manifest / asset.json
const releaseId = `${Date.now().toString(36)}-${manifest.version}`;
const snapshot = join(ASSET_HISTORY_ROOT, releaseId);
mkdirSync(join(snapshot, 'astro'), { recursive: true });
atomicWrite(manifestBuffer, join(snapshot, 'manifest.json'));
atomicWrite(assetBuffer, join(snapshot, 'asset.json'));
for (const [site, files] of Object.entries(astroSnapshot)) {
  writeFileSync(join(snapshot, 'astro', `${site}.json`), JSON.stringify(files, null, 2) + '\n');
}
atomicWrite(manifestBuffer, join(ASSET_ROOT, 'manifest.json'));
atomicWrite(assetBuffer, join(ASSET_ROOT, 'asset.json'));

console.log(`[cdn-publish] release=${releaseId} version=${manifest.version} sites=${sites.join(',')}`);
