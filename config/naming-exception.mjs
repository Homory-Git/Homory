import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** 平台、Web 标准与外部真源强制名称 */
const STATIC_EXCEPTION = [
  'www', 'api', 'app', 'cdn',
  'astro.config.mjs', 'content.config.ts', 'i18n', '_astro',
  'build.assets', 'build.assetsPrefix', 'package.json', 'pnpm-workspace.yaml', 'pnpm-lock.yaml',
  'tsconfig.base.json', 'stylelint.config.mjs', 'Caddyfile', 'index.astro',
  'post-receive', 'homory-deploy@.service',
  'data.json', 'manifest.json', 'asset.json', 'sitemap.xml', 'robots.txt', 'app.webmanifest',
  'index-versioned', 'index-stable', 'favicon.ico', 'favicon.svg', 'og-image.png', 'filling.png',
  'service-worker.js', 'vitest.config.ts', 'LICENSE', 'LICENSE.en-US', 'css', 'config', 'snippet',
  'zh-Hans-CN.ts', 'en-US.ts', 'Homory', 'ARCHITECTURE.md', 'README.md', 'AGENTS.md',
  'csp-hash.caddy', 'locale.caddy', 'cache.caddy', 'security.caddy', 'error.caddy',
  // legal 条款页与内容文件：terms 为法律术语固定用语
  'terms.astro', 'terms.md',
  'legacy',
];

/** .NET 命名空间目录（外部真源，可包含点号与 PascalCase） */
function collectNamespaceNames() {
  const base = join(ROOT, 'shared', 'content', 'api');
  if (!existsSync(base)) return [];
  const names = new Set();
  const visit = (current) => {
    for (const name of readdirSync(current)) {
      const full = join(current, name);
      if (!statSync(full).isDirectory()) continue;
      if (/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z0-9_]+)*$/.test(name)) names.add(name);
      visit(full);
    }
  };
  visit(base);
  return [...names];
}

/** 第三方字体、图标、JSON 与旧站 CDN 交互脚本原始文件名（外部真源，保持原样） */
function collectThirdPartyNames() {
  const names = new Set();
  const roots = [
    join(ROOT, 'shared', 'asset', 'source'),
    join(ROOT, 'shared', 'asset', 'legacy'),
  ];
  for (const root of roots) for (const dir of ['font', 'icon', 'json', 'script']) {
    const base = join(root, dir);
    if (!existsSync(base)) continue;
    const visit = (current) => {
      for (const name of readdirSync(current)) {
        names.add(name);
        const full = join(current, name);
        if (statSync(full).isDirectory()) visit(full);
      }
    };
    visit(base);
  }
  return [...names];
}

export const NAMING_EXCEPTION = [
  ...new Set([...STATIC_EXCEPTION, ...collectThirdPartyNames(), ...collectNamespaceNames()]),
];
