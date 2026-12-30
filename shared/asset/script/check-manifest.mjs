import '../../../config/environment.mjs';
import { STABLE_ROOT_FILES } from '../../../config/asset.mjs';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const BUILD = join(ROOT, 'shared', 'asset', 'build');

const problems = [];
const manifest = JSON.parse(readFileSync(join(BUILD, 'manifest.json'), 'utf8'));
const asset = JSON.parse(readFileSync(join(BUILD, 'asset.json'), 'utf8'));

if (typeof manifest.version !== 'string' || !manifest.version) problems.push('manifest.version is missing');
if (!manifest.entries || typeof manifest.entries !== 'object') problems.push('manifest.entries is missing');
else {
  const seen = new Set();
  for (const [id, entry] of Object.entries(manifest.entries)) {
    if (typeof entry.path !== 'string' || !entry.path.startsWith('/') || entry.path.startsWith('//') || entry.path.includes('..') || entry.path.includes('\\')) {
      problems.push(`Invalid path: ${id} -> ${entry.path}`);
      continue;
    }
    if (seen.has(entry.path)) problems.push(`Duplicate path: ${entry.path}`);
    seen.add(entry.path);
    const file = join(BUILD, entry.path.replace(/^\//, ''));
    if (!existsSync(file)) {
      problems.push(`File not found: ${id} -> ${entry.path}`);
      continue;
    }
    const buffer = readFileSync(file);
    if (buffer.length !== entry.size) problems.push(`size mismatch: ${id} (expected ${entry.size}, got ${buffer.length})`);
    const integrity = 'sha384-' + createHash('sha384').update(buffer).digest('base64');
    if (integrity !== entry.integrity) problems.push(`integrity mismatch: ${id}`);
  }
  for (const key of ['icon', 'font', 'style', 'json']) {
    if (!Array.isArray(asset[key])) {
      problems.push(`asset.json is missing category: ${key}`);
      continue;
    }
    for (const id of asset[key]) {
      if (!Object.hasOwn(manifest.entries, id)) problems.push(`asset.json references a logical ID missing from manifest: ${id}`);
    }
  }
}

for (const name of STABLE_ROOT_FILES) {
  if (!existsSync(join(BUILD, name))) problems.push(`Missing stable asset: ${name}`);
}

if (problems.length > 0) {
  console.error(`[asset:check] failed with ${problems.length} problem(s):\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`[asset:check] ok entries=${Object.keys(manifest.entries).length} version=${manifest.version}`);
