import type { Locale } from '../locale.ts';
import { zhHansCN, type LocalizationKey } from './zh-Hans-CN.ts';
import { enUS } from './en-US.ts';

export type { LocalizationKey };

export function dictionary(locale: Locale): Record<LocalizationKey, string> {
  return locale === 'en-US' ? enUS : zhHansCN;
}

export function t(key: LocalizationKey, locale: Locale): string {
  const text = dictionary(locale)[key];
  // 空串合法（英文备案号无「号」后缀），只有缺键才抛错
  if (text === undefined) throw new Error(`字典缺键：${key}（${locale}）`);
  return text;
}
