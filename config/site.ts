import './environment.mjs';
import type { LocalizationKey } from '../shared/config/source/localization/zh-Hans-CN.ts';

export type SiteId = 'cdn' | 'www' | 'app' | 'api';

export interface SiteDefinition {
  id: SiteId;
  origin: string;
  host: string;
  brandKey: LocalizationKey;
  titleKey: LocalizationKey;
  descriptionKey: LocalizationKey;
  devPort: number;
}

const trimPath = (value: string | undefined, fallback: string): string => {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\/+$/, '') : fallback;
};

export const ASSET_ROOT = trimPath(process.env.ASSET_ROOT, '/homory/Application/Homory.Asset');
export const ASSET_HISTORY_ROOT = trimPath(process.env.ASSET_HISTORY_ROOT, '/homory/Environment/_/.Homory.Asset');

export const SITE_REGISTRY: Record<SiteId, SiteDefinition> = {
  cdn: {
    id: 'cdn', origin: 'https://cdn.homory.com', host: 'cdn.homory.com',
    brandKey: 'brand_cdn', titleKey: 'title_cdn', descriptionKey: 'desc_cdn',
    devPort: 13579,
  },
  www: {
    id: 'www', origin: 'https://homory.com', host: 'homory.com',
    brandKey: 'brand_www', titleKey: 'title_www', descriptionKey: 'desc_www',
    devPort: 80,
  },
  app: {
    id: 'app', origin: 'https://app.homory.com', host: 'app.homory.com',
    brandKey: 'brand_app', titleKey: 'title_app', descriptionKey: 'desc_app',
    devPort: 6789,
  },
  api: {
    id: 'api', origin: 'https://api.homory.com', host: 'api.homory.com',
    brandKey: 'brand_api', titleKey: 'title_api', descriptionKey: 'desc_api',
    devPort: 12345,
  },
};

/** 全仓唯一的 CDN origin 来源；允许环境变量覆盖以支持本地联调 */
export const CDN_ORIGIN = trimPath(process.env.CDN_ORIGIN, SITE_REGISTRY.cdn.origin);

export const SITE_IDS = Object.keys(SITE_REGISTRY) as SiteId[];

export function resolveSiteId(raw?: string): SiteId {
  const id = raw ?? process.env.SITE;
  if (!id) throw new Error('SITE 未设置：站点构建与开发必须显式指定 SITE=cdn|www|app|api');
  if (!Object.prototype.hasOwnProperty.call(SITE_REGISTRY, id)) {
    throw new Error(`Unknown SITE "${id}". Expected: ${SITE_IDS.join(', ')}`);
  }
  return id as SiteId;
}
