---
title: "Homory.Api"
locale: en-US
namespace: Homory.Api
order: 100
summary: "`Homory.Api` is the ASP.NET Core host project for documentation and static assets: its source is only `Program.cs` and `Global.cs`, providing `wwwroot` static files, forwarded-header validation and a `CryptoContext` singleton, with no other business modules."
---
# Homory.Api

`Homory.Api` is the ASP.NET Core host project for `api.homory.com`. It serves the interface documentation static assets and hosts the runtime environment for the `Homory` and `Homory.Security` libraries. Its source consists of only two files, `Program.cs` and `Global.cs`; `Homory.Api` is the project/assembly name rather than a public library namespace, and the project contains no other business modules or HTTP routes.

---

## 1. Overview

- **Project source**: only `Program.cs` (top-level statements entry) and `Global.cs` (`internal static class Global`)
- **Public types**: all come from the referenced `Homory` and `Homory.Security` libraries (`Identifier`, `Crypto*`, `Otp*`, etc.); the host project adds no public types
- **Target framework**: `net11.0`, C# 15.0, `Nullable` enabled
- **Build settings**: warnings are errors in both `Debug` and `Release`; the `ROOT` conditional compilation constant is defined by default
- **Process responsibilities**: serve `wwwroot` documentation static files, configure forwarded headers, and provide the application `CryptoContext` on demand
- **Documentation payload**: HTML/JS/CSS for the API documentation is built by the `Homory` repository and deployed into the site version directory; it is not stored directly in this project's `wwwroot`
- **HTTP surface**: there are no `MapGet` / `MapPost` business routes in the current version; documentation pages are served only by the static-file middleware
- **Root key**: only in a `ROOT` build and only when the DI container actually resolves `CryptoContext` does the host read, create or load the master-key file

---

## 2. Startup and Request Pipeline

`Program.cs` creates a minimal ASP.NET Core application. Registration and middleware order:

- **Service registration**
  - `AddSingleton` registers a `CryptoContext` factory that calls `Global.Crypto(loggerFactory)`
  - `Configure<ForwardedHeadersOptions>` reads and validates forwarded-header environment variables at startup
- **Middleware order**
  - `UseForwardedHeaders()`: applies trusted proxy and forwarded-host restrictions
  - `UseHsts()` in non-development environments: HSTS is enabled only outside `Development`
  - `UseDefaultFiles()`, `UseStaticFiles()`: serve `wwwroot` default files and static files
  - `MapStaticAssets()`: maps .NET static asset endpoints (fingerprinted assets and compressed caching)
  - `UseRouting()`: keeps routing middleware in place for future endpoints
- **Startup behavior**
  - The host does not resolve `CryptoContext` eagerly; the singleton factory is lazy
  - No middleware or endpoint currently requests `CryptoContext`, so running the host directly only serves static documentation and does not read or create the root-key file
  - The first time an endpoint resolves `CryptoContext` (for example through constructor injection), `Global.Crypto` runs and initializes the root key

---

## 3. Root Key Storage

`Global.LoadCrypto` manages the master-key file and process-wide context in a `ROOT` build:

- **Environment directory `HOMORY`**
  - When non-empty, it is the environment root directory; relative paths are resolved against the current working directory
  - When unset, Linux defaults to `/homory/Environment/_` and Windows defaults to `%LOCALAPPDATA%\Homory\Environment\_`
- **Key file path**
  - `HOMORY_CRYPTO` defaults to `.Homory.Crypto`
  - Relative paths resolve against the environment directory; absolute paths are used as-is
  - Missing parent directories are created
- **First creation**
  - If the key file is missing, it is created with `FileMode.CreateNew`, filled with `CryptoSecret.MaxBytes` (65,536) random bytes, and flushed with `Flush(flushToDisk: true)`
  - On non-Windows platforms the create mode is owner read/write only (`0600`), and the mode is enforced again afterwards
  - If a concurrent creation raises `IOException` because the file now exists, the host treats the other process as the winner and reads the existing file
- **Loading and configuration**
  - All bytes of the file are read into a temporary array and passed to `new CryptoContext(master, profile, keyVersion, retiredKeyVersions)`
  - On success it calls `Crypto.Configure(crypto)` to install the context as the process ambient context
  - The temporary master array is zeroed in `finally`; `CryptoContext` owns the master key from that point on
  - If the file is not a valid 16 – 65,536-byte master key, construction throws `CryptoException(InvalidKeyMaterial)` or a related failure
- **Build without ROOT**
  - `Global.LoadCrypto` throws `InvalidOperationException` and provides no local master-key store
  - Because the singleton is lazy, the static host can still start; resolving `CryptoContext` is when it fails
- **Logging**
  - At `Information` level or higher, the log records the master-key file path, never the key bytes
- **Disposal**
  - `CryptoContext` implements `IDisposable` and is disposed by the DI container; the ambient `Crypto` context remains active for the process lifetime
  - Do not call `Crypto.Reset()` casually while a local `CryptoContext` is still in use, or the active ambient context may be disposed prematurely

---

## 4. Environment Variables

### 4.1 Paths and Keys

- **`HOMORY`**
  - Meaning: environment root directory
  - Default: Linux `/homory/Environment/_`; Windows `%LOCALAPPDATA%\Homory\Environment\_`
  - Notes: read only by a `ROOT` build, used to locate the default key file
- **`HOMORY_CRYPTO`**
  - Meaning: master-key file path; relative paths are based on `HOMORY`, absolute paths are used directly
  - Default: `.Homory.Crypto`
  - Notes: the first run creates a 65,536-byte random file; later runs read the existing file
- **`HOMORY_CRYPTO_PROFILE`**
  - Meaning: capability profile override: `L1`, `L2` or `L3` (case-insensitive)
  - Default: when unset, `CryptoContext` uses `CryptoProfile.PostQuantum` (`L3`)
  - Invalid values: an `InvalidOperationException` is thrown on first `CryptoContext` resolution
- **`HOMORY_CRYPTO_KEY_VERSION`**
  - Meaning: current envelope key version, integer `1` – `255`
  - Default: `1`
  - Invalid values: `InvalidOperationException`; `0` and values above `255` are rejected
- **`HOMORY_CRYPTO_RETIRED_KEY_VERSIONS`**
  - Meaning: retired key versions separated by `,` or `;`; each entry must be `1` – `255`
  - Default: empty list
  - Notes: duplicates are removed and entries are sorted ascending; the current `HOMORY_CRYPTO_KEY_VERSION` must not appear, or `new CryptoContext` throws `ArgumentException`; malformed entries throw `InvalidOperationException`

### 4.2 Forwarded Headers and Trusted Proxies

- **`HOMORY_FORWARDED_LIMIT`**
  - Meaning: maximum forwarded-header hop count, integer `1` – `8`
  - Default: ASP.NET Core default when unset
  - Invalid values: startup throws `InvalidOperationException`
- **`HOMORY_TRUSTED_PROXIES`**
  - Meaning: trusted proxy list separated by `,` or `;`; each entry is an IP address or CIDR network
  - Handling: IP addresses are added to `KnownProxies` (duplicates skipped); CIDR entries are added to `KnownIPNetworks`
  - Invalid entries: startup throws `InvalidOperationException`
- **`HOMORY_FORWARDED_HOSTS`**
  - Meaning: allowed forwarded host names separated by `,` or `;`
  - Handling: entries containing `/` or whitespace are rejected; accepted entries are lowercased and added to `AllowedHosts`
  - Invalid entries: startup throws `InvalidOperationException`
- **Forwarded header kinds**: enables `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Forwarded-Host`
- **Deployment requirement**: behind the Caddy reverse proxy, configure the proxy address as a trusted proxy or network, and ensure clients cannot forge forwarded headers from outside

---

## 5. Security and Operations

- **Key file permissions**: non-Windows platforms enforce `0600`; run as root in production and restrict access to the environment directory
- **Master-key backup and rotation**: once created, the file is never overwritten automatically; rotate with `HOMORY_CRYPTO_KEY_VERSION` and `HOMORY_CRYPTO_RETIRED_KEY_VERSIONS`, and back up the old key file
- **Environment separation**: a non-`ROOT` build has no local master key and suits read-only subordinate nodes; a `ROOT` build is for the root node that holds the master key
- **Static documentation**: `wwwroot` is supplied by the release pipeline; paths and caching rules are managed by `Caddyfile`, and the project exposes no write endpoint
- **HSTS and TLS**: `UseHsts()` is enabled only outside development; TLS termination and certificates are handled by Caddy
- **Error messages**: invalid environment variables surface as `InvalidOperationException` at startup or on first context resolution; logs never include master-key bytes

---

## 6. Relationship to the Security Libraries

- [Homory](/en-US/Homory/): time-ordered `Identifier`
- [Homory.Security](/en-US/Homory.Security/): namespace index
- [Crypto](/en-US/Homory.Security/Crypto/): `CryptoContext`, master keys, envelopes, signatures, seed derivation and the vault
- [Otp](/en-US/Homory.Security/Otp/): TOTP/HOTP and sealed seeds built on `CryptoContext`
- The host creates and configures one application-level `CryptoContext` through `Global.Crypto`; no endpoint uses it yet, but business endpoints should resolve that singleton through DI instead of reading the master-key file again

---

## 7. Known Limitations

- **No extra HTTP routes**: the current code contains only the static documentation pipeline, DI registration, forwarded-header configuration and root-key loading; there are no business endpoints
- **Lazy initialization**: the master-key file is not created until `CryptoContext` is resolved; a health check must resolve it or call a feature that uses the context to validate the configuration
- **Environment validation timing**: forwarded-header variables are validated at startup; crypto variables are validated on first `CryptoContext` resolution
- **Single-process key storage**: the master key lives in a local file store; there is no distributed key service or multi-node synchronization
- **Static asset directory**: `wwwroot` is empty in the repository; production documentation must be deployed into it by the release pipeline
- **Internal `Global` type**: `Global` is an implementation detail rather than public library API and may change without compatibility guarantees
