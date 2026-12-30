---
title: "Homory.Api"
locale: zh-Hans-CN
namespace: Homory.Api
order: 100
summary: "`Homory.Api` 是面向文档与静态资源的 ASP.NET Core 宿主项目，源码仅含 `Program.cs` 与 `Global.cs`：负责 `wwwroot` 静态文件、转发头校验和 `CryptoContext` 单例接入，不包含其他业务模块。"
---
# Homory.Api

`Homory.Api` 是 `api.homory.com` 的 ASP.NET Core 宿主项目，负责托管接口文档静态资源并承载 `Homory` / `Homory.Security` 类库的运行环境。项目源码只有 `Program.cs` 与 `Global.cs` 两个文件；`Homory.Api` 是项目/程序集名称，不是公开类库命名空间，项目内没有其他业务模块或 HTTP 路由。

---

## 1. 概要

- **项目源码**：仅 `Program.cs`（顶级语句入口）与 `Global.cs`（`internal static class Global`）
- **公开类型来源**：全部来自引用的 `Homory` 与 `Homory.Security` 类库（`Identifier`、`Crypto*`、`Otp*` 等），宿主项目本身不新增公开类型
- **目标框架**：`net11.0`、C# 15.0、`Nullable` 启用
- **编译配置**：`Debug` 与 `Release` 均启用警告视为错误；`ROOT` 条件编译常量默认定义
- **进程职责**：托管 `wwwroot` 文档静态文件、配置转发头、按需提供应用级 `CryptoContext`
- **文档内容**：接口文档 HTML/JS/CSS 由 `Homory` 仓库构建后部署到站点版本目录，不直接存放在本项目的 `wwwroot`
- **HTTP 入口**：当前没有 `MapGet` / `MapPost` 等业务路由；文档页仅由静态文件中间件提供
- **根密钥**：仅在 `ROOT` 构建且 DI 容器实际解析 `CryptoContext` 时读取、创建或装载主密钥文件

---

## 2. 启动与请求管线

`Program.cs` 创建最小 ASP.NET Core 应用，注册与执行顺序如下：

- **服务注册**
  - `AddSingleton` 注册 `CryptoContext` 工厂，工厂调用 `Global.Crypto(loggerFactory)`
  - `Configure<ForwardedHeadersOptions>` 在启动时读取转发头相关环境变量并校验
- **中间件顺序**
  - `UseForwardedHeaders()`：应用可信代理与转发主机限制
  - 非开发环境 `UseHsts()`：仅在非 `Development` 环境启用 HSTS
  - `UseDefaultFiles()`、`UseStaticFiles()`：提供 `wwwroot` 默认文件与静态文件
  - `MapStaticAssets()`：启用 .NET 静态资源端点映射（指纹静态文件与压缩缓存）
  - `UseRouting()`：为后续路由保留路由中间件
- **启动行为**
  - 宿主启动时不会主动解析 `CryptoContext`；单例工厂是惰性的
  - 当前没有中间件或端点请求 `CryptoContext`，因此直接运行宿主只提供静态文档，不会读取或创建根密钥文件
  - 后续端点通过构造函数注入 `CryptoContext` 或解析服务时，才会触发 `Global.Crypto` 并完成根密钥初始化

---

## 3. 根密钥存储

`Global.LoadCrypto` 管理 `ROOT` 构建下的主密钥文件与进程级上下文：

- **环境目录 `HOMORY`**
  - 取值非空时作为环境根目录，相对路径按当前进程工作目录解析
  - 未设置时 Linux 默认 `/homory/Environment/_`，Windows 默认 `%LOCALAPPDATA%\Homory\Environment\_`
- **密钥文件路径**
  - `HOMORY_CRYPTO` 未设置时默认为 `.Homory.Crypto`
  - 相对路径相对于环境目录解析；绝对路径直接使用
  - 目录不存在时会创建父目录
- **首次创建**
  - 密钥文件不存在时使用 `FileMode.CreateNew` 创建，写入 `CryptoSecret.MaxBytes`（65 536）个随机字节，并 `Flush(flushToDisk: true)`
  - 非 Windows 平台创建时设置 `UnixCreateMode` 为仅属主可读写（`0600`），随后再次校正为 `0600`
  - 并发创建遇到 `IOException` 且文件已存在时视为由其他进程完成，继续读取现有文件
- **装载与配置**
  - 读取文件全部字节并临时保存在数组中，交给 `new CryptoContext(master, profile, keyVersion, retiredKeyVersions)`
  - 构造成功后调用 `Crypto.Configure(crypto)` 将其设为进程环境上下文
  - `finally` 中清零临时主密钥数组；之后由 `CryptoContext` 负责主密钥生命周期
  - 若文件内容不是合法的 16 – 65 536 字节主密钥，构造会抛出 `CryptoException(InvalidKeyMaterial)` 等异常
- **非 ROOT 构建**
  - `Global.LoadCrypto` 直接抛出 `InvalidOperationException`，不提供本地主密钥存储
  - 由于单例惰性，静态文件宿主仍可启动；解析 `CryptoContext` 时才失败
- **日志**
  - 仅在日志级别允许 `Information` 时记录主密钥文件路径，不记录密钥内容
- **释放**
  - `CryptoContext` 实现 `IDisposable`，随 DI 容器释放；`Crypto` 环境上下文在进程内持续有效
  - 实例本地 `CryptoContext` 不应与 `Crypto.Reset()` 随意混用，避免提前释放正在使用的环境上下文

---

## 4. 环境变量

### 4.1 路径与密钥

- **`HOMORY`**
  - 含义：环境根目录
  - 默认：Linux `/homory/Environment/_`；Windows `%LOCALAPPDATA%\Homory\Environment\_`
  - 说明：仅 `ROOT` 构建读取，用于定位默认密钥文件
- **`HOMORY_CRYPTO`**
  - 含义：主密钥文件路径；相对路径基于 `HOMORY`，绝对路径直接使用
  - 默认：`.Homory.Crypto`
  - 说明：首次运行会创建 65 536 字节随机文件；后续运行读取现有文件
- **`HOMORY_CRYPTO_PROFILE`**
  - 含义：能力档位覆盖：`L1`、`L2` 或 `L3`（大小写不敏感）
  - 默认：未设置时由 `CryptoContext` 使用 `CryptoProfile.PostQuantum`（`L3`）
  - 非法值：首次解析 `CryptoContext` 时抛出 `InvalidOperationException`
- **`HOMORY_CRYPTO_KEY_VERSION`**
  - 含义：当前封装密钥版本，整数 `1` – `255`
  - 默认：`1`
  - 非法值：抛出 `InvalidOperationException`；`0` 与超过 `255` 均拒绝
- **`HOMORY_CRYPTO_RETIRED_KEY_VERSIONS`**
  - 含义：已退役密钥版本列表，以 `,` 或 `;` 分隔；每项必须是 `1` – `255`
  - 默认：空列表
  - 说明：解析时去重并升序排列；不能包含当前 `HOMORY_CRYPTO_KEY_VERSION`，否则 `CryptoContext` 构造抛出 `ArgumentException`；非法项抛出 `InvalidOperationException`

### 4.2 转发头与可信代理

- **`HOMORY_FORWARDED_LIMIT`**
  - 含义：转发头最大跳数，整数 `1` – `8`
  - 默认：未设置时使用 ASP.NET Core 默认值
  - 非法值：启动时抛出 `InvalidOperationException`
- **`HOMORY_TRUSTED_PROXIES`**
  - 含义：可信代理列表，以 `,` 或 `;` 分隔，项可以是单个 IP 地址或 CIDR 网段
  - 处理：IP 加入 `KnownProxies`（已存在则跳过）；CIDR 加入 `KnownIPNetworks`
  - 非法项：启动时抛出 `InvalidOperationException`
- **`HOMORY_FORWARDED_HOSTS`**
  - 含义：允许转发的主机名列表，以 `,` 或 `;` 分隔
  - 处理：拒绝包含 `/` 或空白字符的项；允许项转小写后加入 `AllowedHosts`
  - 非法项：启动时抛出 `InvalidOperationException`
- **转发头类型**：启用 `X-Forwarded-For`、`X-Forwarded-Proto` 与 `X-Forwarded-Host`
- **部署要求**：在 Caddy 反向代理后运行时，应将代理地址配置为可信代理或可信网段，并确保外部请求的转发头不能被客户端随意伪造

---

## 5. 安全与运维约定

- **密钥文件权限**：非 Windows 平台强制 `0600`；生产环境应使用 root 运行并限制环境目录访问
- **主密钥备份与轮换**：文件首次创建后不会自动覆盖；轮换通过 `HOMORY_CRYPTO_KEY_VERSION` 与 `HOMORY_CRYPTO_RETIRED_KEY_VERSIONS` 配置，并备份旧密钥文件
- **环境隔离**：非 `ROOT` 构建不提供本地主密钥，适合只读从属节点；`ROOT` 构建用于持有主密钥的根节点
- **静态文档**：`wwwroot` 由发布流程提供；文件路径与站点缓存规则由 `Caddyfile` 管理，项目本身不提供写入接口
- **HSTS 与 TLS**：`UseHsts()` 仅在非开发环境启用；TLS 终止与证书管理由 Caddy 完成
- **错误信息**：非法环境变量会以 `InvalidOperationException` 在启动阶段或首次解析上下文时暴露；日志不输出主密钥内容

---

## 6. 与安全类库的关系

- [Homory](/zh-Hans-CN/Homory/)：提供 `Identifier` 时间有序标识符
- [Homory.Security](/zh-Hans-CN/Homory.Security/)：命名空间索引
- [Crypto](/zh-Hans-CN/Homory.Security/Crypto/)：`CryptoContext`、主密钥、封包、签名、种子派生与保险库
- [Otp](/zh-Hans-CN/Homory.Security/Otp/)：基于 `CryptoContext` 的 TOTP/HOTP 与密封种子
- 宿主通过 `Global.Crypto` 创建并配置一个应用级 `CryptoContext`；当前没有端点使用它，但业务端点接入时应通过 DI 获取该单例，避免重复读取主密钥文件

---

## 7. 已知限制

- **无额外 HTTP 路由**：当前代码只包含静态文档管线、DI 注册、转发头配置与根密钥装载逻辑，没有业务端点
- **惰性初始化**：`CryptoContext` 未解析时不创建主密钥文件，健康检查需要主动解析或访问使用上下文的功能才能验证配置
- **环境变量校验时机**：转发头变量在启动时校验；加密相关变量在首次解析 `CryptoContext` 时校验
- **单进程密钥存储**：主密钥文件是本地文件系统存储，不提供分布式密钥服务或多节点同步
- **静态资源目录**：仓库内 `wwwroot` 为空，正式文档需由部署产物同步到 `wwwroot`
- **`Global` 内部类型**：`Global` 是实现细节，不属于公开类库 API，变更不保证兼容
