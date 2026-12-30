import '../../../config/environment.mjs';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ASSET_HISTORY_ROOT, ASSET_ROOT, HASH_RETENTION_VERSIONS } from '../../../config/deploy.ts';

const apply = process.argv.includes('--apply');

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

if (!existsSync(ASSET_ROOT) || !existsSync(ASSET_HISTORY_ROOT)) {
  console.log('[asset:prune] asset directory or history snapshot directory not found; skipping');
  process.exit(0);
}

const snapshots = readdirSync(ASSET_HISTORY_ROOT)
  .filter((name) => statSync(join(ASSET_HISTORY_ROOT, name)).isDirectory())
  .sort()
  .slice(-HASH_RETENTION_VERSIONS);

const protectedPaths = new Set();
const protectedAstro = new Set();

function protectManifest(file) {
  if (!existsSync(file)) return;
  const manifest = JSON.parse(readFileSync(file, 'utf8'));
  for (const entry of Object.values(manifest.entries ?? {})) {
    if (typeof entry.path === 'string') protectedPaths.add(entry.path.replace(/^\//, ''));
  }
}

protectManifest(join(ASSET_ROOT, 'manifest.json'));
for (const snap of snapshots) {
  const dir = join(ASSET_HISTORY_ROOT, snap);
  protectManifest(join(dir, 'manifest.json'));
  const astroDir = join(dir, 'astro');
  if (existsSync(astroDir)) {
    for (const name of readdirSync(astroDir)) {
      if (!name.endsWith('.json')) continue;
      const site = name.replace(/\.json$/, '');
      const files = JSON.parse(readFileSync(join(astroDir, name), 'utf8'));
      for (const file of files) protectedAstro.add(`_astro/${site}/${file}`);
    }
  }
}

const remove = [];
const HASHED = /\.[0-9a-f]{10}\.(?:css|js|woff2|png|svg|webp|json|ico)$/;
for (const rel of listFiles(ASSET_ROOT)) {
  if (rel.startsWith('_astro/')) {
    if (!protectedAstro.has(rel)) remove.push(rel);
  } else if (HASHED.test(rel) && !protectedPaths.has(rel)) {
    remove.push(rel);
  }
}

const expired = readdirSync(ASSET_HISTORY_ROOT)
  .filter((name) => statSync(join(ASSET_HISTORY_ROOT, name)).isDirectory() && !snapshots.includes(name));

console.log(`[asset:prune] ${apply ? 'apply' : 'dry-run'} ${remove.length} asset(s) to remove, ${expired.length} expired snapshot(s)`);
for (const item of remove) console.log(`  - ${item}`);
for (const item of expired) console.log(`  - history/${item}`);

function removeEmptyDirs(dir, root) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) removeEmptyDirs(full, root);
  }
  if (dir !== root && readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
}

function removeEmptyAncestors(dir) {
  let current = dir;
  while (current !== ASSET_ROOT && current.startsWith(ASSET_ROOT + '/') && existsSync(current)) {
    if (readdirSync(current).length > 0) break;
    rmSync(current, { recursive: true, force: true });
    current = dirname(current);
  }
}

if (apply) {
  const touchedDirs = new Set();
  for (const item of remove) {
    const full = join(ASSET_ROOT, item);
    touchedDirs.add(dirname(full));
    rmSync(full, { force: true });
  }
  for (const dir of touchedDirs) {
    if (existsSync(dir)) removeEmptyDirs(dir, ASSET_ROOT);
    removeEmptyAncestors(dirname(dir));
  }
  for (const item of expired) rmSync(join(ASSET_HISTORY_ROOT, item), { recursive: true, force: true });
  console.log('[asset:prune] done');
}
