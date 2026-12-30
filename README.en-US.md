[中文](README.md) | [English](README.en-US.md)

# Homory

Homory is the unified site and shared asset repository: pages, content data, shared assets, and build, verification and deployment scripts for the four static sites `www`, `api`, `app` and `cdn`.

## Environment and Dependencies

- Node.js 26 (`engines` constraint; `.npmrc` sets `engine-strict=true`)
- pnpm 12
- Optional: Caddy (needed only for `pnpm caddy:validate`) and .NET / Next.js business services (needed only for local `/api` and `/app` proxy integration)

```bash
pnpm install
pnpm asset:build
pnpm build:site
```

- For regular development and CI, run `pnpm run ci`; it runs naming, style, content and asset checks, builds, and verification in order.
- Local preview: `pnpm dev` starts the four local static servers (www 80, api 12345, app 6789, cdn 13579); `pnpm dev:www` and similar commands start the Astro development server for one site.

## Directories

- `config/`: site registry, environment loading, deployment constants and asset file list
- `shared/config/`: brand, locale and unified translation dictionaries
- `shared/content/`: data for the four sites, API documentation and legal documents
- `shared/data/`: data schemas and loaders
- `shared/asset/`: asset source files, legacy interactive scripts and asset build scripts
- `web/`: Astro pages, components, layouts and verification scripts
- `caddy/`, `deploy/`: Caddy edge configuration, Git hook, systemd deployment unit and logrotate configuration

## Scripts and Verification

| Command | Description |
| --- | --- |
| `pnpm run ci` | Full gate: naming, style, content pairing, asset build and check, typecheck/tests, site build, page verification and Caddy validation |
| `pnpm asset:build` | Bundles legacy CDN interactive scripts, then generates the asset manifest and stable files |
| `pnpm build:site` | Builds all four Astro sites into `build/<site>/` |
| `pnpm csp:sync` | Recomputes and writes inline-script CSP hashes before verifying; `pnpm ci` and deploy run it automatically |
| `pnpm verify:all` | Verifies build output, asset references, PWA/Service Worker, sitemap and CSP hashes |
| `pnpm caddy:format` | Formats `caddy/` and checks for differences |
| `pnpm dev` | Local static preview and business proxies |

Server deployment also requires installing `deploy/logrotate/homory-deploy` to `/etc/logrotate.d/homory-deploy` to rotate deployment logs.
