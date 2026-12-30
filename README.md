[中文](README.md) | [English](README.en-US.md)

# Homory

Homory 统一站点与共享资源仓库：`www`、`api`、`app`、`cdn` 四个静态站点的页面、内容数据、共享资源与构建、校验、部署脚本。

## 环境与依赖

- Node.js 26（`engines` 约束，`.npmrc` 开启 `engine-strict=true`）
- pnpm 12
- 可选：Caddy（仅 `pnpm caddy:validate` 需要）、.NET / Next.js 业务服务（仅本地联调 `/api`、`/app` 代理需要）

```bash
pnpm install
pnpm asset:build
pnpm build:site
```

- 常规开发与 CI 请直接运行 `pnpm run ci`，它会依次执行命名、样式、内容和资源校验、构建及验证。
- 本地预览：`pnpm dev` 启动四个本地静态服务器（www 80、api 12345、app 6789、cdn 13579）；`pnpm dev:www` 等按站点启动 Astro 开发服务器。

## 目录

- `config/`：站点注册表、环境变量读取、部署常量与资源文件名清单
- `shared/config/`：品牌、语言与统一翻译字典
- `shared/content/`：四站数据、API 文档与法务文档
- `shared/data/`：数据 schema 与加载器
- `shared/asset/`：资源源文件、旧站交互脚本与资源构建脚本
- `web/`：Astro 页面、组件、布局与验证脚本
- `caddy/`、`deploy/`：Caddy 边缘配置、Git 钩子、systemd 部署单元与 logrotate 配置

## 脚本与校验

| 命令 | 说明 |
| --- | --- |
| `pnpm run ci` | 全量门禁：命名、样式、内容配对、资源构建与校验、类型检查/测试、站点构建、页面验证、Caddy 校验 |
| `pnpm asset:build` | 先打包旧站 CDN 交互脚本，再生成资源 manifest 与稳态文件 |
| `pnpm build:site` | 四站 Astro 构建到 `build/<site>/` |
| `pnpm csp:sync` | 重新计算并写入内联脚本 CSP 哈希后再校验；`pnpm ci` 与部署流程会自动执行 |
| `pnpm verify:all` | 校验构建产物、资源引用、PWA/Service Worker、sitemap 与 CSP 哈希 |
| `pnpm caddy:format` | 格式化 `caddy/` 并检查差异 |
| `pnpm dev` | 本地静态预览与业务代理 |

服务器部署时还需将 `deploy/logrotate/homory-deploy` 安装到 `/etc/logrotate.d/homory-deploy` 以轮转部署日志。
