import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@locale': resolve(ROOT, 'shared/config/source/locale.ts'),
      '@localization': resolve(ROOT, 'shared/config/source/localization/index.ts'),
      '@config': resolve(ROOT, 'config'),
      '@data': resolve(ROOT, 'shared/data/source'),
    },
  },
  test: {
    include: ['source/test/**/*.test.ts'],
  },
});
