import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROUTE_ROOT = fileURLToPath(new URL('../source/route/', import.meta.url));

/** 页面与端点的唯一识别规则；其余文件视为配置错误，禁止被当作路由注入 */
const PAGE_FILE = /\.astro$/;
const ENDPOINT_FILE = /\.(?:json|xml|js|txt|webmanifest)\.ts$/;

export function toRoutePattern(relPath) {
  if (ENDPOINT_FILE.test(relPath)) {
    return '/' + relPath.replace(/\.ts$/, '');
  }
  const withoutExt = relPath.replace(PAGE_FILE, '');
  const trimmed = withoutExt.replace(/(^|\/)index$/, '$1').replace(/\/+$/, '');
  return trimmed ? '/' + trimmed : '/';
}

function collect(dir, base) {
  const route = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      route.push(...collect(full, base));
      continue;
    }
    const relPath = relative(base, full).split(sep).join('/');
    if (!PAGE_FILE.test(name) && !ENDPOINT_FILE.test(name)) {
      throw new Error(`[site-router] Non-route files are not allowed in the route directory: ${relPath}`);
    }
    route.push({ pattern: toRoutePattern(relPath), entrypoint: full });
  }
  return route;
}

export function siteRouter(siteId) {
  return {
    name: 'homory-site-router',
    hooks: {
      'astro:config:setup': ({ injectRoute, logger }) => {
        const route = collect(join(ROUTE_ROOT, siteId), join(ROUTE_ROOT, siteId));
        route.forEach((item) => injectRoute(item));
        logger.info(`[site:${siteId}] injected ${route.length} routes`);
      },
    },
  };
}
