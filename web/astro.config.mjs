import '../config/environment.mjs';
import { defineConfig } from 'astro/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CDN_ORIGIN, resolveSiteId, SITE_REGISTRY } from '../config/site.ts';
import { DEFAULT_LOCALE, LOCALES } from '../shared/config/source/locale.ts';
import { siteRouter } from './script/site-router.mjs';
import { unified } from '@astrojs/markdown-remark';
import remarkGfm from 'remark-gfm';
import rehypeSlug from 'rehype-slug';
import rehypeAutolinkHeadings from 'rehype-autolink-headings';

const siteId = resolveSiteId(process.env.SITE);
const site = SITE_REGISTRY[siteId];
const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  site: site.origin,
  srcDir: './source',
  output: 'static',
  trailingSlash: 'always',
  outDir: resolve(root, '../build', siteId),
  build: {
    format: 'directory',
    assets: `_astro/${siteId}`,
    assetsPrefix: CDN_ORIGIN,
    inlineStylesheets: 'never',
  },
  publicDir: resolve(root, 'public', siteId),
  i18n: {
    locales: [...LOCALES],
    defaultLocale: DEFAULT_LOCALE,
  },
  integrations: [
    siteRouter(siteId),
  ],
  markdown: {
    syntaxHighlight: false,
    processor: unified({
      remarkPlugins: [remarkGfm],
      rehypePlugins: [rehypeSlug, rehypeAutolinkHeadings],
    }),
  },
  vite: {
    resolve: { tsconfigPaths: true },
  },
});
