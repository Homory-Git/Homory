import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAMING_EXCEPTION } from '../config/naming-exception.mjs';

const ALLOWED = new Set(NAMING_EXCEPTION);
const ABBREVIATIONS = new Set(['src', 'dist', 'i18n', 'sw', 'doc', 'toc', 'gen', 'init', 'cfg', 'util']);
/** 以 s 结尾但确为单数的合法词，避免误杀 */
const SINGULAR_ENDING_IN_S = new Set(['status', 'class', 'process', 'analysis', 'canvas', 'address', 'alias', 'document-table-of-contents']);
const SKIP_DIRECTORY = new Set(['node_modules', '.git', 'build', '.astro', 'dist']);

export function checkName(name) {
  if (ALLOWED.has(name)) return true;
  // 隐藏文件与 Astro 动态路由 [locale] / [...namespace]
  if (name.startsWith('.') || name.startsWith('[')) return true;
  // 双语内容文件名：index.zh-Hans-CN.md → index.md 参与词形校验
  const normalized = name.replace(/\.(zh-Hans-CN|en-US)(?=\.(md|ts)$)/, '');
  if (ALLOWED.has(normalized)) return true;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+)*$/.test(normalized)) return false;
  const stem = normalized.split('.')[0];
  if (stem.length > 2 && stem.endsWith('s') && !SINGULAR_ENDING_IN_S.has(stem)) return false;
  return !ABBREVIATIONS.has(stem);
}

/** 遍历项目自有目录，返回不合规路径；调用方负责退出码 */
export function collectViolation(root) {
  const violation = [];
  const visit = (dir) => {
    for (const name of readdirSync(dir)) {
      if (SKIP_DIRECTORY.has(name)) continue;
      const full = join(dir, name);
      if (!checkName(name)) violation.push(full);
      if (statSync(full).isDirectory()) visit(full);
    }
  };
  visit(root);
  return violation;
}

const entry = process.argv[1] ? fileURLToPath(import.meta.url) === process.argv[1] : false;
if (entry) {
  const violation = collectViolation(fileURLToPath(new URL('..', import.meta.url)));
  if (violation.length > 0) {
    console.error(`Naming check failed with ${violation.length} violation(s):\n${violation.join('\n')}`);
    process.exit(1);
  }
}
