import { describe, expect, it } from 'vitest';
import { CDN_ORIGIN } from '@config/site';
// @ts-expect-error 共享构建脚本为纯 ESM，不单独生成类型声明
import { buildSitemap } from '../../../../web/script/sitemap.mjs';
// @ts-expect-error 共享构建脚本为纯 ESM，不单独生成类型声明
import { buildServiceWorker } from '../../../../web/script/service-worker.mjs';

describe('构建产物回归', () => {
  it('sitemap 子页 x-default 指向默认语言路径而不是站点根', () => {
    const xml = buildSitemap('https://homory.com', [
      { path: '/', alternates: ['zh-Hans-CN', 'en-US'] },
      { path: '/legal/privacy/', alternates: ['zh-Hans-CN', 'en-US'] },
    ]);
    expect(xml).toContain('<loc>https://homory.com/zh-Hans-CN/legal/privacy/</loc>');
    expect(xml).toContain('<xhtml:link rel="alternate" hreflang="x-default" href="https://homory.com/zh-Hans-CN/legal/privacy/"/>');
    expect(xml).not.toContain('</loc><xhtml:link rel="alternate" hreflang="x-default" href="https://homory.com/"/>');
  });

  it('Service Worker 使用统一 CDN origin 与语言首页离线回退', () => {
    const sw = buildServiceWorker('www', 'test');
    expect(sw).toContain(`${CDN_ORIGIN}/favicon.svg`);
    expect(sw).toContain('localeShell');
    expect(sw).toContain('offlineNavigation');
    expect(sw).not.toContain("store.match(url.origin + '/')");
    expect(sw).toContain('503');
  });

  it('Service Worker 按站点跳过各自业务前缀', () => {
    expect(buildServiceWorker('api', 'test')).toContain('/^\\/api(?:\\/|$)/');
    expect(buildServiceWorker('app', 'test')).toContain('/^\\/app(?:\\/|$)/');
  });
});
