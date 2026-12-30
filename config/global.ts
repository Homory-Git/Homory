import './environment.mjs';

// 备案信息只存纯数字编号，前缀（苏ICP备 / 苏公网安备）与「号」后缀由字典按语言提供
const DEFAULTS = {
  icpCode: '20038609',
  psfCode: '32020602001039',
  organization: 'Homory',
  copyrightSince: 2027,
} as const;

const fromEnv = (name: string): string | undefined => {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
};

/** 版权信息始终渲染：站点页脚的基本署名不随备案开关变化 */
export const GLOBAL_INFO = {
  organization: fromEnv('GLOBAL_ORGANIZATION') ?? DEFAULTS.organization,
  copyrightSince: Number(fromEnv('GLOBAL_COPYRIGHT_SINCE') ?? DEFAULTS.copyrightSince),
} as const;

/** 备案信息可整体关闭：预览站、临时环境用，避免把主体备案号带到非主域名 */
export const LEGAL_INFO =
  process.env.GLOBAL_LEGAL_ENABLED === '0'
    ? null
    : {
      icpCode: fromEnv('GLOBAL_ICP_CODE') ?? DEFAULTS.icpCode,
      psfCode: fromEnv('GLOBAL_PSF_CODE') ?? DEFAULTS.psfCode,
    };

if (!Number.isInteger(GLOBAL_INFO.copyrightSince)) {
  throw new Error('GLOBAL_COPYRIGHT_SINCE 必须是整数年份');
}
if (LEGAL_INFO) {
  if (!/^\d{8,10}$/.test(LEGAL_INFO.icpCode)) {
    throw new Error(`GLOBAL_ICP_CODE 必须是 8–10 位数字：${LEGAL_INFO.icpCode}`);
  }
  if (!/^\d{14}$/.test(LEGAL_INFO.psfCode)) {
    throw new Error(`GLOBAL_PSF_CODE 必须是 14 位数字：${LEGAL_INFO.psfCode}`);
  }
}
