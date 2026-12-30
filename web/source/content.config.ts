import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

/**
 * 集合 id 必须携带 locale：<namespace>/index.<locale> → id = "<namespace>/index.<locale>"
 * 若抹掉 locale 后缀，同一命名空间的双语条目会得到相同主键，getCollection 直接报重复 id。
 */
const apiDocument = defineCollection({
  loader: glob({
    base: '../shared/content/api',
    pattern: '**/index.{zh-Hans-CN,en-US}.md',
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  }),
  schema: z.object({
    title: z.string().min(1),
    locale: z.enum(['zh-Hans-CN', 'en-US']),
    namespace: z.string().regex(/^[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/).optional(),
    order: z.number().int().default(100),
    summary: z.string().optional(),
    since: z.string().optional(),
  }),
});

const legalDocument = defineCollection({
  loader: glob({
    base: '../shared/content/legal',
    pattern: '{privacy,terms,convention}.{zh-Hans-CN,en-US}.md',
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  }),
  schema: z.object({
    title: z.string().min(1),
    locale: z.enum(['zh-Hans-CN', 'en-US']),
    updated: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    summary: z.string().min(1).optional(),
  }),
});

export const collections = { apiDocument, legalDocument };
