import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const LEGACY = join(ROOT, 'shared', 'asset', 'legacy', 'script');
const OUT = join(ROOT, 'shared', 'asset', 'source', 'script', 'cdn');

const ENTRIES = {
  'font-index.js': 'font/font-index.js',
  'icon-index.js': 'icon/icon-index.js',
  'icon-tabler.js': 'icon/tabler/tabler.js',
  'list-stable.js': 'list/stable.js',
  'list-versioned.js': 'list/versioned.js',
};

/** 将旧站 CDN 模板占位符改为运行时读取 <html data-cdn-origin> */
const cdnPlaceholderPlugin = {
  name: 'cdn-placeholder',
  setup(plugin) {
    plugin.onLoad({ filter: /\.js$/ }, (args) => {
      const origin = '(document.documentElement.dataset.cdnOrigin || "https://cdn.homory.com")';
      const content = readFileSync(args.path, 'utf8')
        .replace(/(["'])\{\{cdn:([^}]+)\}\}\1/g, (_, __, id) => `${origin} + "/${id}"`)
        .replace(/\{\{cdn:([^}]+)\}\}/g, (_, id) => `${origin} + "/${id}"`);
      return { contents: content, loader: 'js' };
    });
  },
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

for (const [outName, src] of Object.entries(ENTRIES)) {
  await build({
    entryPoints: [join(LEGACY, src)],
    outfile: join(OUT, outName),
    bundle: true,
    format: 'esm',
    target: 'es2020',
    minify: true,
    logLevel: 'warning',
    plugins: [cdnPlaceholderPlugin],
  });
}

console.log(`[legacy:scripts] bundled=${Object.keys(ENTRIES).length}`);
