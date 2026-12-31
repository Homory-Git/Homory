---
title: "Homory.Api"
locale: zh-Hans-CN
namespace: Homory.Api
order: 100
summary: "`Homory.Api` 是托管接口文档与静态资源的 ASP.NET Core 宿主项目，源码仅包含 `Program.cs` 与 `Global.cs`，负责 `wwwroot` 静态文件、转发头配置和 `CryptoContext` 单例接入，不包含其他业务模块。"
---
# Homory.Api

`Homory.Api` 是 `api.homory.com` 的 ASP.NET Core 宿主项目，负责托管接口文档静态资源，并为 `Homory` 与 `Homory.Security` 类库提供运行环境。项目源码只有 `Program.cs` 与 `Global.cs` 两个文件；`Homory.Api` 是项目与程序集名称，不是公开类库命名空间，项目内没有其他业务模块或 HTTP 路由。

---

## 1. 概要

- **项目源码**：仅 `Program.cs`（顶级语句入口）与 `Global.cs`（`internal static class Global`）
- **公开类型**：全部来自引用的 `Homory` 与 `Homory.Security` 类库（如 `Identifier`、`Crypto*`、`Otp*`），宿主项目本身不新增公开类型
- **目标框架**：`net11.0`、C# 15.0，启用 `Nullable`
- **编译配置**：`Debug` 与 `Release` 均将警告视为错误；默认定义 `ROOT` 条件编译常量
- **进程职责**：托管 `wwwroot` 文档静态文件、配置转发头，并按需提供应用级 `CryptoContext`
- **文档内容**：接口文档的 HTML、JS 与 CSS 由 `Homory` 仓库构建后部署到站点版本目录，不直接存放在本项目的 `wwwroot` 中
- **HTTP 入口**：当前没有 `MapGet`、`MapPost` 等业务路由，文档页仅由静态文件中间件提供
- **根密钥**：只有在 `ROOT` 构建且依赖注入容器实际解析 `CryptoContext` 时，才会读取、创建或装载主密钥文件

---

## 2. 启动与请求管线

`Program.cs` 创建最小 ASP.NET Core 应用，注册与中间件顺序如下：

- **服务注册**
  - `AddSingleton` 注册 `CryptoContext` 工厂，实际调用 `Global.Crypto(loggerFactory)`
  - `Configure<ForwardedHeadersOptions>` 启动时读取并校验转发头相关环境变量
- **中间件顺序**
  - `UseForwardedHeaders()`：应用可信代理与转发主机限制
  - 非开发环境 `UseHsts()`：仅在非 `Development` 环境启用 HSTS
  - `UseDefaultFiles()`、`UseStaticFiles()`：提供 `wwwroot` 默认文件与静态文件
  - `MapStaticAssets()`：映射 .NET 静态资源端点，支持指纹文件与压缩缓存
  - `UseRouting()`：启用路由中间件，为后续端点预留位置
- **启动行为**
  - 宿主启动时不会主动解析 `CryptoContext`，单例工厂采用惰性初始化
  - 当前没有中间件或端点请求 `CryptoContext`，因此直接运行宿主只会提供静态文档，不会读取或创建根密钥文件
  - 后续端点通过构造函数注入或从服务容器解析 `CryptoContext` 时，才会触发 `Global.Crypto` 并完成根密钥初始化

---

## 3. 根密钥存储

`Global.LoadCrypto` 管理 `ROOT` 构建下的主密钥文件与进程级上下文：

- **环境根目录 `HOMORY`**
  - 取值非空时作为环境根目录；相对路径按当前进程工作目录解析
  - 未设置时，Linux 默认 `/homory/Environment/_`，Windows 默认 `%LOCALAPPDATA%\Homory\Environment\_`
- **密钥文件路径**
  - `HOMORY_CRYPTO` 未设置时默认使用 `.Homory.Crypto`
  - 相对路径基于环境根目录解析；绝对路径直接使用
  - 父目录不存在时自动创建
- **首次创建**
  - 密钥文件不存在时以 `FileMode.CreateNew` 独占创建，写入 `CryptoSecret.MaxBytes`（65 536）个随机字节，并调用 `Flush(flushToDisk: true)` 刷盘
  - 非 Windows 平台创建时设置 `UnixCreateMode` 为仅属主可读写（`0600`），随后再次检查并校正为 `0600`
  - 并发创建遇到 `IOException` 且文件已存在时，视为其他进程已完成创建，继续读取现有文件
- **装载与配置**
  - 读取文件全部字节并暂存在数组中，再交给 `new CryptoContext(master, profile, keyVersion, retiredKeyVersions)` 构造
  - 构造成功后调用 `Crypto.Configure(crypto)`，将其设为进程环境上下文
  - `finally` 中清零临时主密钥数组，之后由 `CryptoContext` 负责主密钥生命周期
  - 文件内容不是合法的 16–65 536 字节主密钥时，构造会抛出 `CryptoException(InvalidKeyMaterial)` 等异常
- **非 ROOT 构建**
  - `Global.LoadCrypto` 直接抛出 `InvalidOperationException`，不提供本地主密钥存储
  - 由于单例采用惰性初始化，静态文件宿主仍可启动，只有解析 `CryptoContext` 时才会失败
- **日志**
  - 仅在日志级别允许 `Information` 时记录主密钥文件路径，不记录密钥内容
- **释放**
  - `CryptoContext` 实现 `IDisposable`，随依赖注入容器释放；`Crypto` 环境上下文在进程内持续有效
  - 实例本地的 `CryptoContext` 不应与 `Crypto.Reset()` 随意混用，以免提前释放正在使用的环境上下文

---

## 4. 环境变量

### 4.1 路径与密钥

- **`HOMORY`**
  - 含义：环境根目录
  - 默认：Linux 为 `/homory/Environment/_`；Windows 为 `%LOCALAPPDATA%\Homory\Environment\_`
  - 说明：仅在 `ROOT` 构建中读取，用于定位默认密钥文件
- **`HOMORY_CRYPTO`**
  - 含义：主密钥文件路径；相对路径基于 `HOMORY` 指定目录，绝对路径直接使用
  - 默认：`.Homory.Crypto`
  - 说明：首次运行会创建 65 536 字节随机文件，后续运行读取现有文件
- **`HOMORY_CRYPTO_PROFILE`**
  - 含义：能力档位覆盖，可取 `L1`、`L2` 或 `L3`，不区分大小写
  - 默认：未设置时由 `CryptoContext` 使用 `CryptoProfile.PostQuantum`（`L3`）
  - 非法值：首次解析 `CryptoContext` 时抛出 `InvalidOperationException`
- **`HOMORY_CRYPTO_KEY_VERSION`**
  - 含义：当前封装密钥版本，范围为整数 `1`–`255`
  - 默认：`1`
  - 非法值：抛出 `InvalidOperationException`；`0` 与大于 `255` 的值都会被拒绝
- **`HOMORY_CRYPTO_RETIRED_KEY_VERSIONS`**
  - 含义：已退役密钥版本列表，使用 `,` 或 `;` 分隔，每项必须为 `1`–`255`
  - 默认：空列表
  - 说明：解析时去重并按升序排列；不能包含当前 `HOMORY_CRYPTO_KEY_VERSION`，否则 `CryptoContext` 构造时抛出 `ArgumentException`；非法项抛出 `InvalidOperationException`

### 4.2 转发头与可信代理

- **`HOMORY_FORWARDED_LIMIT`**
  - 含义：转发头最大跳数，范围为整数 `1`–`8`
  - 默认：未设置时使用 ASP.NET Core 默认值
  - 非法值：启动时抛出 `InvalidOperationException`
- **`HOMORY_TRUSTED_PROXIES`**
  - 含义：可信代理列表，使用 `,` 或 `;` 分隔，每项为单个 IP 地址或 CIDR 网段
  - 处理：IP 地址加入 `KnownProxies`（已存在则跳过）；CIDR 网段加入 `KnownIPNetworks`
  - 非法项：启动时抛出 `InvalidOperationException`
- **`HOMORY_FORWARDED_HOSTS`**
  - 含义：允许转发的主机名列表，使用 `,` 或 `;` 分隔
  - 处理：拒绝包含 `/` 或空白字符的项；合法项转为小写后加入 `AllowedHosts`
  - 非法项：启动时抛出 `InvalidOperationException`
- **转发头类型**：启用 `X-Forwarded-For`、`X-Forwarded-Proto` 与 `X-Forwarded-Host`
- **部署要求**：在 Caddy 反向代理后运行时，应把代理地址配置为可信代理或可信网段，并确保外部请求无法伪造转发头

---

## 5. 安全与运维约定

- **密钥文件权限**：非 Windows 平台强制为 `0600`；生产环境应使用 root 运行并限制环境目录访问
- **主密钥备份与轮换**：文件首次创建后不会自动覆盖；轮换时通过 `HOMORY_CRYPTO_KEY_VERSION` 与 `HOMORY_CRYPTO_RETIRED_KEY_VERSIONS` 配置，并备份旧密钥文件
- **环境隔离**：非 `ROOT` 构建不提供本地主密钥，适合只读从属节点；`ROOT` 构建用于持有主密钥的根节点
- **静态文档**：`wwwroot` 由发布流程提供，文件路径与站点缓存规则由 `Caddyfile` 管理，项目本身不提供写入接口
- **HSTS 与 TLS**：`UseHsts()` 仅在非开发环境启用，TLS 终止与证书管理由 Caddy 完成
- **错误信息**：非法环境变量会在启动阶段或首次解析上下文时抛出 `InvalidOperationException`；日志不输出主密钥内容

---

## 6. 与安全类库的关系

- [Homory](/zh-Hans-CN/Homory/)：提供 `Identifier` 时间有序标识符
- [Homory.Security](/zh-Hans-CN/Homory.Security/)：命名空间索引
- [Crypto](/zh-Hans-CN/Homory.Security/Crypto/)：`CryptoContext`、主密钥、封包、签名、种子派生与保险库
- [Otp](/zh-Hans-CN/Homory.Security/Otp/)：基于 `CryptoContext` 的 TOTP/HOTP 与密封种子
- 宿主通过 `Global.Crypto` 创建并配置一个应用级 `CryptoContext`；当前没有端点使用它，后续业务端点应通过依赖注入获取该单例，避免重复读取主密钥文件

---

## 7. 已知限制

- **无额外 HTTP 路由**：当前代码只包含静态文档管线、依赖注入注册、转发头配置与根密钥装载逻辑，没有业务端点
- **惰性初始化**：未解析 `CryptoContext` 时不会创建主密钥文件；健康检查需要主动解析该服务，或访问使用它的功能，才能验证配置
- **环境变量校验时机**：转发头变量在启动时校验；加密相关变量在首次解析 `CryptoContext` 时校验
- **单进程密钥存储**：主密钥采用本地文件存储，不提供分布式密钥服务或多节点同步
- **静态资源目录**：仓库内 `wwwroot` 为空，正式文档需要由部署产物同步到 `wwwroot`
- **`Global` 内部类型**：`Global` 是内部实现细节，不属于公开类库 API，变更不保证兼容
