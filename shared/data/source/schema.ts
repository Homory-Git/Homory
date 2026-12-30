import { z } from 'zod';

/** 多语文本：两种受支持语言均必填，catchall 支持未来增量扩展 */
export const LocalizedText = z.object({
  'zh-Hans-CN': z.string().min(1),
  'en-US': z.string().min(1),
}).catchall(z.string().optional());
export type LocalizedText = z.infer<typeof LocalizedText>;

/** 站内绝对路径：禁止协议相对 //、反斜杠与 .. 片段 */
const InternalPath = z.string()
  .regex(/^\/(?![/\\])[a-z0-9\-._~%=&?/]*$/i)
  .refine((value) => !value.includes('..'), '站内路径不得包含 ..');

/** 外部地址：仅允许不含凭据的 HTTPS URL */
const ExternalHttpsUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}, '仅允许不含凭据的 HTTPS 外部地址');

export const SafeUrl = z.union([InternalPath, ExternalHttpsUrl]);
export type SafeUrl = z.infer<typeof SafeUrl>;

/** 门户卡片（www /data.json） */
export const PortalItem = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  url: SafeUrl,
  host: z.string().optional(),
  icon: z.string().min(1),
  name: LocalizedText,
  tags: z.array(LocalizedText).default([]),
  subtitle: LocalizedText,
});
const FlowSide = z.enum(['left', 'right', 'top', 'bottom']);
export const FlowNode = z.object({
  id: z.string().min(1),
  note: z.string().default(''),
});
export const FlowLink = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
  bidir: z.boolean().optional(),
  fs: z.tuple([FlowSide, z.number()]).optional(),
  ts: z.tuple([FlowSide, z.number()]).optional(),
  route: z.enum(['h', 'v']).optional(),
  lane: z.number().optional(),
  ldx: z.number().optional(),
  ldy: z.number().optional(),
  lt: z.number().optional(),
});
export const WwwFlow = z.object({
  kicker: LocalizedText.optional(),
  nodes: z.array(FlowNode).min(1),
  flows: z.array(FlowLink).min(1),
});
export const PortalCatalog = z.object({ portal: z.array(PortalItem).min(1), flow: WwwFlow.optional() });
export type PortalCatalog = z.infer<typeof PortalCatalog>;

/** 应用清单（app /data.json） */
export const ApplicationItem = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  url: z.union([
    InternalPath.refine((value) => /^\/app(?:\/|[?#]|$)/.test(value), '站内应用路径必须位于 /app/ 下'),
    ExternalHttpsUrl,
  ]),
  icon: z.string().min(1),
  name: LocalizedText,
  tags: z.array(LocalizedText).default([]),
  subtitle: LocalizedText,
  external: z.boolean().optional(),
});
export const AppCatalog = z.object({ application: z.array(ApplicationItem).min(1) });
export type AppCatalog = z.infer<typeof AppCatalog>;

/** 命名空间索引 */
export const NamespaceIndex = z.record(
  z.string().regex(/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/),
  z.string().regex(/^\/(?!.*\.\.)(?!\/)[\w./-]*\/$/),
);
export type NamespaceIndex = z.infer<typeof NamespaceIndex>;

/** Cdn 首页数据（资源分类入口） */
export const CdnResourceItem = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  url: InternalPath,
  icon: z.string().min(1),
  name: LocalizedText,
  summary: LocalizedText,
});
export const CdnHomeData = z.object({
  resource: z.array(CdnResourceItem).min(1),
});
export type CdnHomeData = z.infer<typeof CdnHomeData>;

/** CDN 版本化资源清单 */
export const CdnManifest = z.object({
  version: z.string().min(1),
  entries: z.record(
    z.string(),
    z.object({
      path: z.string().regex(/^\/(?!\/)(?!.*\.\.)(?!.*\\)[A-Za-z0-9._~%+\-/]+$/),
      size: z.number().int().nonnegative(),
      integrity: z.string().regex(/^sha384-[A-Za-z0-9+/]{64}$/),
    }),
  ),
});
export type CdnManifest = z.infer<typeof CdnManifest>;

/** Cdn 资源分类目录（输出为 /asset.json） */
export const CdnAssetCatalog = z.object({
  icon: z.array(z.string().min(1)),
  font: z.array(z.string().min(1)),
  style: z.array(z.string().min(1)),
  json: z.array(z.string().min(1)).default([]),
});
export type CdnAssetCatalog = z.infer<typeof CdnAssetCatalog>;
