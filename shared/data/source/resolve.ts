import type { CdnManifest } from './schema.ts';
import { loadCdnManifest } from './loader.ts';
import { CDN_ORIGIN } from '@config/site';

export interface ResolvedAsset {
  href: string;
  integrity: string;
  size: number;
}

/** 资源解析：manifest 缺条目或路径非法立即抛错，让构建在最早处失败 */
export function resolveAsset(manifest: CdnManifest, logicalId: string, cdnOrigin: string): ResolvedAsset {
  const entry = Object.hasOwn(manifest.entries, logicalId) ? manifest.entries[logicalId] : undefined;
  if (!entry) throw new Error(`manifest 缺少逻辑 ID "${logicalId}"，请先执行 pnpm asset:build`);
  if (!entry.path.startsWith('/') || entry.path.startsWith('//') || entry.path.includes('..') || entry.path.includes('\\')) {
    throw new Error(`manifest 路径非法：${logicalId} → ${entry.path}`);
  }
  return { href: cdnOrigin.replace(/\/$/, '') + entry.path, integrity: entry.integrity, size: entry.size };
}

/** 从当前已构建 manifest 解析逻辑 ID，供 Astro 组件直接使用 */
export function resolveCdnAsset(logicalId: string): ResolvedAsset {
  return resolveAsset(loadCdnManifest(), logicalId, CDN_ORIGIN);
}
