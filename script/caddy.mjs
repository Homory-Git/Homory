import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BIN = process.env.CADDY_BIN || 'caddy';
const FILES = [
  join(ROOT, 'caddy', 'Caddyfile'),
  ...readdirSync(join(ROOT, 'caddy', 'snippet')).map((name) => join(ROOT, 'caddy', 'snippet', name)),
];

function run(args) {
  const result = spawnSync(BIN, args, { cwd: ROOT, stdio: 'inherit' });
  if (result.error) {
    console.error(`Failed to execute Caddy (${BIN}): ${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const command = process.argv[2];
if (!['fmt', 'adapt', 'validate'].includes(command)) {
  console.error('Usage: node script/caddy.mjs <fmt|adapt|validate>');
  process.exit(1);
}

if (command === 'fmt') {
  run(['fmt', '--overwrite', ...FILES]);
} else if (command === 'adapt') {
  run(['adapt', '--config', join(ROOT, 'caddy', 'Caddyfile')]);
} else {
  for (const file of FILES) {
    const diff = spawnSync(BIN, ['fmt', '--diff', file], { cwd: ROOT, encoding: 'utf8' });
    if (diff.error) {
      console.error(`Failed to execute Caddy (${BIN}): ${diff.error.message}`);
      process.exit(1);
    }
    const hasChanges = (diff.stdout ?? '').split(/\r?\n/).some(
      (line) => /^[+-]/.test(line) && !/^(?:---|\+\+\+)/.test(line),
    );
    if (hasChanges) {
      console.error(`Caddyfile formatting required; run caddy fmt --overwrite: ${file}\n${diff.stdout}`);
      process.exit(1);
    }
    if (diff.status !== 0) process.exit(diff.status ?? 1);
  }
  if (!existsSync(join(ROOT, 'caddy', 'Caddyfile'))) process.exit(1);
  run(['validate', '--config', join(ROOT, 'caddy', 'Caddyfile')]);
}
