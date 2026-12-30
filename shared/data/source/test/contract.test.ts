import { describe, expect, it } from 'vitest';
import {
  loadAppCatalog, loadCdnHomeData, loadNamespaceIndex, loadPortalCatalog,
} from '../loader.ts';
import { resolveAsset } from '../resolve.ts';
import { pickLocalized } from '../locale.ts';
import { CdnAssetCatalog, CdnManifest } from '../schema.ts';

describe('数据契约', () => {
  it('四站 data.json 与资源清单通过 Zod 校验', () => {
    expect(loadPortalCatalog().portal.length).toBeGreaterThan(0);
    expect(Object.keys(loadNamespaceIndex()).length).toBeGreaterThan(0);
    expect(loadAppCatalog().application.length).toBeGreaterThan(0);
    expect(loadCdnHomeData().resource.length).toBeGreaterThan(0);
    const manifest = CdnManifest.parse({
      version: 'test',
      entries: {
        'style/core/token.css': {
          path: '/style/core/token.0123456789.css',
          size: 12,
          integrity: 'sha384-' + 'A'.repeat(64),
        },
      },
    });
    expect(manifest.version).toBe('test');
    const catalog = CdnAssetCatalog.parse({ icon: ['x'], font: [], style: ['style/core/token.css'], json: [] });
    expect(catalog.style).toContain('style/core/token.css');
  });

  it('resolveAsset 解析合法条目并拒绝缺失与非法路径', () => {
    const manifest: CdnManifest = {
      version: 'test',
      entries: {
        'style/core/token.css': {
          path: '/style/core/token.0123456789.css',
          size: 12,
          integrity: 'sha384-' + 'A'.repeat(64),
        },
        bad: { path: '//cdn.example.com/bad.css', size: 1, integrity: 'sha384-' + 'A'.repeat(64) },
      },
    };
    expect(resolveAsset(manifest, 'style/core/token.css', 'https://cdn.homory.com')).toEqual({
      href: 'https://cdn.homory.com/style/core/token.0123456789.css',
      integrity: 'sha384-' + 'A'.repeat(64),
      size: 12,
    });
    expect(() => resolveAsset(manifest, 'constructor', 'https://cdn.homory.com')).toThrow();
    expect(() => resolveAsset(manifest, 'bad', 'https://cdn.homory.com')).toThrow();
  });

  it('pickLocalized 按当前语言、默认语言、其余语言顺序回退，全部缺失时抛错', () => {
    expect(pickLocalized({ 'en-US': 'Hello' }, 'en-US', 'key')).toBe('Hello');
    expect(pickLocalized({ 'en-US': 'Hello' }, 'zh-Hans-CN', 'key')).toBe('Hello');
    expect(() => pickLocalized({}, 'zh-Hans-CN', 'key')).toThrow(/缺少多语文本/);
  });
});
