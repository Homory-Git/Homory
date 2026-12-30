import { describe, expect, it } from 'vitest';
import { negotiateLocale } from '@locale';

/** 与 caddy/snippet/locale.caddy 完全同构的协商语料 */
const CORPUS: readonly [string | undefined, 'zh-Hans-CN' | 'en-US'][] = [
  ['en-US,en;q=0.9', 'en-US'],
  ['EN-US,en;q=0.9', 'en-US'],
  ['en;q=0.9', 'en-US'],
  ['en', 'en-US'],
  ['en-GB,en;q=0.8', 'en-US'],
  ['zh-CN,zh;q=0.9', 'zh-Hans-CN'],
  ['zh;q=0.9, en;q=0.95', 'zh-Hans-CN'],
  ['zh-Hans-CN', 'zh-Hans-CN'],
  ['zh-TW,zh-Hant;q=0.9', 'zh-Hans-CN'],
  ['zh-HK', 'zh-Hans-CN'],
  ['en_US', 'zh-Hans-CN'],
  ['english', 'zh-Hans-CN'],
  ['', 'zh-Hans-CN'],
  [undefined, 'zh-Hans-CN'],
];

describe('negotiateLocale', () => {
  it.each(CORPUS)('Accept-Language=%s → %s', (input, expected) => {
    expect(negotiateLocale(input)).toBe(expected);
  });
});
