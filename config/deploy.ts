import './environment.mjs';
import { ASSET_HISTORY_ROOT, ASSET_ROOT } from './site.ts';

export { ASSET_HISTORY_ROOT, ASSET_ROOT };

/** 含当前版本在内的资源历史版本保留个数，同时保护对应 manifest 快照与页面引用的 _astro 文件 */
export const HASH_RETENTION_VERSIONS = 3;
