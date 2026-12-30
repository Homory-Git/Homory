import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AppCatalog, CdnAssetCatalog, CdnHomeData, CdnManifest, NamespaceIndex, PortalCatalog,
} from './schema.ts';

/** 从当前文件位置或 cwd 向上寻找 workspace 根，兼容 Node 脚本与 Astro/Vite 打包上下文 */
export function findRepoRoot(): string {
  const candidates = [];
  try {
    candidates.push(dirname(fileURLToPath(import.meta.url)));
  } catch { /* ignore */ }
  candidates.push(process.cwd());
  for (const start of candidates) {
    let dir = start;
    for (let i = 0; i < 8; i++) {
      if (existsSync(join(dir, 'pnpm-workspace.yaml'))) return dir;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  throw new Error('无法定位仓库根目录（缺少 pnpm-workspace.yaml）');
}

function readJson(relativePath: string): unknown {
  const full = join(findRepoRoot(), relativePath);
  if (!existsSync(full) || !statSync(full).isFile()) {
    throw new Error(`缺少数据文件：${relativePath}`);
  }
  return JSON.parse(readFileSync(full, 'utf8'));
}

export function loadPortalCatalog(): PortalCatalog {
  return PortalCatalog.parse(readJson('shared/content/www/data.json'));
}
export function loadAppCatalog(): AppCatalog {
  return AppCatalog.parse(readJson('shared/content/app/data.json'));
}
export function loadNamespaceIndex(): NamespaceIndex {
  return NamespaceIndex.parse(readJson('shared/content/api/data.json'));
}
export function loadCdnHomeData(): CdnHomeData {
  return CdnHomeData.parse(readJson('shared/content/cdn/data.json'));
}
export function loadCdnManifest(): CdnManifest {
  return CdnManifest.parse(readJson('shared/asset/build/manifest.json'));
}
export function loadCdnAssetCatalog(): CdnAssetCatalog {
  return CdnAssetCatalog.parse(readJson('shared/asset/build/asset.json'));
}
