---
title: "Homory.Security/Otp"
locale: zh-Hans-CN
namespace: Homory.Security.Otp
order: 100
summary: "`Otp` 是 Homory.Security 的一次性密码模块：实现 RFC 4226 HOTP 与 RFC 6238 TOTP，支持 HMAC-SHA1、SHA256、SHA384 与 SHA512，提供 Base32 种子、otpauth 配置 URI、时间窗口校验与重放保护，并通过 `CryptoContext` 完成种子的密封存储、投递与签名。种子在注册时随机生成，备份按账号作用域封存，密钥材料始终由 `CryptoContext` 管理。"
---
# Otp

`Otp` 是 Homory.Security 的一次性密码模块：实现 RFC 4226 HOTP 与 RFC 6238 TOTP，支持 HMAC-SHA1、SHA256、SHA384 与 SHA512，提供 Base32 种子、otpauth 配置 URI、时间窗口校验与重放保护，并通过 `CryptoContext` 完成种子的密封存储、投递与签名。种子在注册时随机生成，备份按账号作用域封存，密钥材料始终由 `CryptoContext` 管理。

---

## 1. 概要

- **命名空间**：`Homory.Security`
- **公开类型**：14 个（见 §4）
- **算法**：HMAC-SHA1、HMAC-SHA256、HMAC-SHA384、HMAC-SHA512
- **验证码位数**：6–8 位（默认 6 位）
- **时间步长**：默认 30 秒，允许范围 1–300 秒
- **种子长度**：16–128 字节（推荐 20 字节；按摘要推荐 20 / 32 / 48 / 64 字节）
- **TOTP 窗口**：默认 ±1 步（约 ±30 秒），最大 ±5 步
- **HOTP 窗口**：默认 0 步（仅当前计数器），最多向前 10 步
- **配置 URI**：`otpauth://totp/` 或 `otpauth://hotp/`，最长 1 024 字符
- **账号绑定**：种子备份绑定到 `CryptoScope.Otp(account)`，同时认证配置档位参数与可选关联数据

种子少于 16 字节或超过 128 字节都会被拒绝；负计数器与负时间步在生成或校验前抛出 `ArgumentOutOfRangeException`。

---

## 2. 配置档位与算法

### 2.1 OtpProfile

`OtpProfile` 是发行方与认证设备共享的参数记录，包含 `Algorithm`、`Digits`、`StepSeconds`。相等性只比较这三项；`Name` 仅用于诊断输出，不参与相等性、哈希或种子绑定。

- **`OtpProfile.Compatible`**
  - 算法：SHA1
  - 位数：6
  - 步长：30 秒
  - 说明：通用认证器的默认配置
- **`OtpProfile.Recommended`**
  - 算法：SHA256
  - 位数：8
  - 步长：30 秒
  - 说明：适用于支持 `algorithm` 参数的设备
- **`OtpProfile.EventBased`**
  - 算法：SHA1
  - 位数：6
  - 步长：0（计数器型）
  - 说明：RFC 4226 的默认配置
- **`OtpProfile.EventBasedRecommended`**
  - 算法：SHA256
  - 位数：8
  - 步长：0（计数器型）
  - 说明：位数更多的计数器型配置
- **`OtpProfile.Totp(algorithm = Sha1, digits = 6, stepSeconds = 30)`**
  - 算法：按参数指定
  - 位数：按参数指定
  - 步长：按参数指定
  - 说明：构造时间型档位
- **`OtpProfile.Hotp(algorithm = Sha1, digits = 6)`**
  - 算法：按参数指定
  - 位数：按参数指定
  - 步长：0
  - 说明：构造计数器型档位

- **`Name`**：诊断标签，默认 `Custom`，不参与相等性
- **`Kind`**：`StepSeconds > 0` 时为 `OtpKind.Totp`，否则为 `OtpKind.Hotp`
- **`SecretLength`**：按摘要推荐的种子字节数：SHA1 为 20，SHA256 为 32，SHA384 为 48，SHA512 为 64
- **`CodeSpace`**：`10^Digits`，即 1 000 000 / 10 000 000 / 100 000 000
- **`AlgorithmText`**：`SHA1`、`SHA256`、`SHA384`、`SHA512`
- **`IsUniversal`**：是否为通用认证器无需额外参数即可注册的配置，即 SHA1、6 位、步长 0 或 30
- **`MinDigits` = 6、`MaxDigits` = 8、`MinStepSeconds` = 1、`DefaultStepSeconds` = 30、`MaxStepSeconds` = 300**：参数边界；非法算法、位数或步长在构造时抛出 `ArgumentOutOfRangeException`；`Totp` 工厂还会额外拒绝小于 1 秒的步长
- **`ToString()`**：返回档位名、算法、位数以及步长（或计数器）

### 2.2 OtpAlgorithm 与 OtpExtension

- **`OtpAlgorithm.Sha1`**
  - 数值：0
  - URI 名称：`SHA1`
  - 摘要字节：20
  - 推荐种子字节：20
- **`OtpAlgorithm.Sha256`**
  - 数值：1
  - URI 名称：`SHA256`
  - 摘要字节：32
  - 推荐种子字节：32
- **`OtpAlgorithm.Sha384`**
  - 数值：2
  - URI 名称：`SHA384`
  - 摘要字节：48
  - 推荐种子字节：48
- **`OtpAlgorithm.Sha512`**
  - 数值：3
  - URI 名称：`SHA512`
  - 摘要字节：64
  - 推荐种子字节：64

`OtpExtension` 提供 `DisplayName()`、`HashName()`（返回 `HashAlgorithmName`）、`SecretBytes()`、`DigestBytes()` 与 `IsSupported()`。对于未定义的枚举值：`DisplayName()` 返回 `Unknown`，`HashName`、`SecretBytes` 与 `DigestBytes` 抛出 `OtpException(UnsupportedAlgorithm)`，`IsSupported()` 返回 `false`。

---

## 3. 失败分类

`OtpFailureReason` 让调用方按原因分支，而无需解析错误消息。

- **`None`**
  - 值：0
  - 触发条件：没有失败
- **`MalformedCode`**
  - 值：1
  - 触发条件：验证码不是档位要求的位数，或包含数字以外的字符
- **`MalformedSecret`**
  - 值：2
  - 触发条件：种子文本不是合法 Base32、包含字母表外字符，或在填充后仍有内容
- **`SecretTooShort`**
  - 值：3
  - 触发条件：解码后的种子少于 16 字节
- **`SecretTooLong`**
  - 值：4
  - 触发条件：解码后的种子多于 128 字节
- **`NoMatch`**
  - 值：5
  - 触发条件：窗口内没有任何候选验证码匹配
- **`Replay`**
  - 值：6
  - 触发条件：预留给重放拒绝；`OtpReplayGuard` 通过返回 `false` 表达拒绝，不会产生该原因
- **`UnsupportedDigits`**
  - 值：7
  - 触发条件：URI 中的 `digits` 不在 6–8 范围内
- **`MalformedUri`**
  - 值：8
  - 触发条件：URI 缺少必要部分、步长或计数器非法、标签或转义格式错误
- **`UnsupportedAlgorithm`**
  - 值：9
  - 触发条件：算法未定义，或 URI 的 `algorithm` 不是 SHA1、SHA256、SHA384、SHA512

`OtpException` 继承 `CryptographicException`，带有 `Reason` 属性，`ToString()` 返回 `{Reason}: {Message}`。它由 `Hotp.Compute` / `Totp.Compute` 的未知算法分支以及 `OtpUri.Parse` 抛出。不抛异常的入口包括 `Hotp.TryVerify`、`Totp.TryVerify`、`OtpSecret.TryFromBase32`、`OtpBase32.TryDecode`、`OtpUri.TryParse` 与 `OtpCrypto.TryOpenSeed`。

---

## 4. 公开 API

- **`OtpKind`**
  - 种类：枚举
  - 职责：区分时间型与计数器型
- **`OtpAlgorithm`**
  - 种类：枚举
  - 职责：HMAC 摘要选择（§2.2）
- **`OtpProfile`**
  - 种类：密封记录
  - 职责：算法、位数与步长（§2.1）
- **`OtpFailureReason`**
  - 种类：枚举
  - 职责：失败原因（§3）
- **`OtpException`**
  - 种类：类
  - 职责：携带原因的 `CryptographicException`
- **`OtpExtension`**
  - 种类：静态类
  - 职责：算法扩展与参数查询（§2.2）
- **`OtpSecret`**
  - 种类：密封类
  - 职责：种子材料，释放时擦除（§4.1）
- **`OtpBase32`**
  - 种类：静态类
  - 职责：RFC 4648 Base32 编解码（§4.2）
- **`OtpCode`**
  - 种类：只读结构
  - 职责：表示验证码并支持固定时间比较（§4.3）
- **`Hotp`**
  - 种类：静态类
  - 职责：RFC 4226 计数器型验证码（§4.4）
- **`Totp`**
  - 种类：静态类
  - 职责：RFC 6238 时间型验证码（§4.5）
- **`OtpReplayGuard`**
  - 种类：密封类
  - 职责：按身份记录的重放水位（§4.6）
- **`OtpUri`**
  - 种类：密封类
  - 职责：otpauth 配置 URI 的构建与解析（§4.7）
- **`OtpCrypto`**
  - 种类：静态类
  - 职责：基于 `CryptoContext` 的种子密封、投递与签名（§4.8）

### 4.1 OtpSecret

- **`MinLength` = 16、`MaxLength` = 128、`RecommendedLength` = 20、`ThumbprintLength` = 16**：常量
- **`Create(byte[] secret)`**：接管数组所有权，释放时清零该数组；长度越界抛出 `ArgumentException`
- **`Create(ReadOnlySpan<byte> secret)`**：复制传入字节；长度越界抛出 `ArgumentException`
- **`New(int length = RecommendedLength)`**：使用系统安全随机源生成指定长度的种子；长度不在 16–128 字节范围内时抛出 `ArgumentException`
- **`New(OtpProfile profile)`**：生成 `profile.SecretLength` 字节的种子
- **`FromBase32(string text)`**：读取 Base32 种子；格式非法或长度不正确时抛出 `FormatException`
- **`TryFromBase32(string? text, out OtpSecret? secret)`**：不抛异常的读取方式
- **`TryFromBase32(string? text, out OtpSecret? secret, out OtpFailureReason reason)`**：同上，并返回失败原因
- **`ToBase32(bool padded = false)`**：返回 Base32 文本，默认不带填充；释放后抛出 `ObjectDisposedException`
- **`Thumbprint()`**：返回 SHA-256 前 8 字节的小写十六进制指纹（16 个字符），不暴露种子，可安全写入日志或票据
- **`TryExport(Span<byte> destination, out int bytesWritten)`**：复制种子；目标缓冲区过小时返回 `false`
- **`ToByteArray()`**：返回副本，由调用方负责清零
- **`Length`、`IsDisposed`**：字节数；释放后分别为 0 与 `true`
- **`Dispose()`**：清零并丢弃种子，重复调用无副作用
- **`ToString()`**：只显示长度与指纹前缀，不输出种子；释放后返回 `otp secret (disposed)`

### 4.2 OtpBase32

- **`GetEncodedLength(int length)`**：带填充的字符数，始终是 8 的倍数
- **`GetUnpaddedLength(int length)`**：不带填充的字符数
- **`Encode(ReadOnlySpan<byte> source, bool padded = true)`**：使用标准 RFC 4648 字母表 `A–Z2–7` 编码
- **`Decode(string text)`**：解码；文本非法时抛出 `FormatException`
- **`TryDecode(string? text, out byte[] bytes)`**：接受大小写、空格、连字符、制表符与换行；允许末尾 `=` 填充；拒绝填充后的多余内容、空输入与非法字符

解码返回独立的字节数组；单次输入超过 212 个字符会直接失败。

### 4.3 OtpCode

- **`Value`、`Digits`**：截断后的整数值与位数
- **`Text`**：左侧补零到 `Digits` 位的文本
- **`Matches(string? code)`**：固定时间比较；忽略空格、连字符、制表符与不换行空格，位数必须完全一致
- **`Equals`、`GetHashCode`、`==`、`!=`**：按 `Value` 与 `Digits` 比较
- **`ToString()`**：等同 `Text`

### 4.4 Hotp

- **`MaxWindowSteps` = 10**：向前搜索上限
- **`Compute(secret, long counter, OtpProfile profile)`**：按计数器型档位计算；传入时间型档位时抛出 `ArgumentException`；负计数器抛出 `ArgumentOutOfRangeException`
- **`Compute(secret, long counter, int digits = 6, OtpAlgorithm algorithm = Sha1)`**：直接指定位数与算法
- **`Verify(secret, string? code, long counter, int window = 0, OtpProfile? profile = null)`**：返回布尔校验结果，默认档位为 `EventBased`
- **`TryVerify(secret, string? code, long counter, int window, out long matchedCounter, out OtpFailureReason reason, OtpProfile? profile = null)`**：从 `counter` 搜索到 `counter + window`（含两端），返回匹配的计数器；不搜索更早的计数器

窗口为负或大于 `MaxWindowSteps`、计数器为负时抛出 `ArgumentOutOfRangeException`；验证码位数或字符非法时报告 `MalformedCode`；没有匹配时报告 `NoMatch`；匹配成功时报告 `None`。

### 4.5 Totp

- **`DefaultWindowSteps` = 1、`MaxWindowSteps` = 5、`DefaultStepSeconds` = 30**：常量
- **`Counter(DateTimeOffset instant, int stepSeconds = 30)`**：根据给定时刻与步长计算 TOTP 步号；时间早于 Unix 纪元或步长非正时抛出 `ArgumentOutOfRangeException`
- **`SecondsRemaining(OtpProfile profile, DateTimeOffset? instant = null)`**：返回当前步剩余秒数，范围为 1 到步长；传入计数器型档位时抛出 `ArgumentException`
- **`Compute(secret, OtpProfile profile, DateTimeOffset? instant = null)`**：按档位在指定时刻（默认当前 UTC 时间）计算；档位类型不匹配时抛出 `ArgumentException`
- **`Compute(secret, long step, int digits = 6, OtpAlgorithm algorithm = Sha1)`**：直接按步号计算
- **`Verify(secret, string? code, OtpProfile? profile = null, DateTimeOffset? instant = null, int windowSteps = 1)`**：使用对称窗口校验，默认档位为 `Compatible`
- **`TryVerify(secret, string? code, out long matchedStep, out OtpFailureReason reason, OtpProfile? profile = null, DateTimeOffset? instant = null, int windowSteps = 1)`**：在当前步 ±`windowSteps` 范围内搜索并返回匹配的步号；负步号候选会被跳过

窗口为负或大于 `MaxWindowSteps` 时抛出 `ArgumentOutOfRangeException`；格式错误报告 `MalformedCode`；没有匹配报告 `NoMatch`；匹配成功报告 `None`。时间型档位传给 `Hotp.Compute` 会抛出 `ArgumentException`，计数器型档位传给 `Totp.Compute` 同理。

### 4.6 OtpReplayGuard

- **`MaxTrackedIdentities` = 4 096**：最多跟踪的身份数
- **`TrackedIdentities`**：当前正在跟踪的身份数量
- **`TryAccept(string identity, long step, out bool tracked)`**：当 `step` 大于该身份已记录的水位时，前移水位并返回 `true`；小于或等于时返回 `false`；`tracked` 表示该身份是否已被记录；`identity` 为空白时抛出 `ArgumentException`
- **`Forget(string identity)`**：移除一个身份的水位（例如重新注册时调用）；`identity` 为空白时抛出 `ArgumentException`
- **`Reset()`**：清空全部水位

每个身份只保存已接受的最大步号或计数器，因此被拒绝的旧验证码无法再次通过重放使用。记录达到 4 096 个身份后，新身份仍会被接受，但 `tracked = false`，不会新增记录；已有身份仍可正常前移。`OtpReplayGuard` 支持多线程并发调用。

### 4.7 OtpUri

- **`Scheme` = `"otpauth"`、`MaxTextLength` = 1 024**：常量
- **`Kind`、`Issuer`、`Account`、`Secret`、`Profile`、`Counter`、`Extras`、`Label`**：解析或构建后的只读视图
- **`Totp(account, secret, OtpProfile? profile = null, string? issuer = null)`**：构建时间型 URI，默认档位为 `Compatible`；账号为空白或传入计数器型档位时抛出 `ArgumentException`
- **`Hotp(account, secret, long counter = 0, OtpProfile? profile = null, string? issuer = null)`**：构建计数器型 URI，默认档位为 `EventBased`；账号为空白或传入时间型档位时抛出 `ArgumentException`，起始计数器为负时抛出 `ArgumentOutOfRangeException`
- **`ToString()`**：返回完整 URI（包含种子），应视为机密材料
- **`ToSafeText()`**：把 `secret=` 后的 Base32 种子替换为 `Thumbprint()…`，可安全展示或记录日志
- **`Parse(string text)`**：解析 URI，失败时抛出 `OtpException`
- **`TryParse(string? text, out OtpUri? uri)`**：不抛异常的解析
- **`TryParse(string? text, out OtpUri? uri, out OtpFailureReason reason)`**：同上，并返回失败原因
- **`Dispose()`**：仅释放由 `Parse` 自行解码得到的种子；使用调用方种子构建的 URI 不拥有该种子

构建形式为 `otpauth://totp/{label}?secret=...&issuer=...&algorithm=...&digits=...&period=...`，HOTP 使用 `counter=` 替代 `period=`；`Extras` 中的自定义参数原样追加在末尾。`secret` 使用无填充 Base32；`issuer` 与账号分别转义，标签中的发行方与账号以冒号连接；空字符串 `issuer` 按 `null` 处理。

解析规则：

- **方案与类型**：只接受 `otpauth://totp/` 与 `otpauth://hotp/`，不区分大小写
- **`secret`**：必需，交给 `OtpSecret.TryFromBase32`，失败时透传 `MalformedSecret` / `SecretTooShort` / `SecretTooLong`
- **`algorithm`**：默认 `SHA1`；支持 `SHA1`、`SHA256`、`SHA384`、`SHA512`，不区分大小写；其他值报告 `UnsupportedAlgorithm`
- **`digits`**：默认 6；范围为 6–8，否则报告 `UnsupportedDigits`
- **`period`**：仅 TOTP 使用；默认 30，范围为 1–300 秒，非法时报告 `MalformedUri`；HOTP URI 中的 `period` 会被忽略且不校验
- **`counter`**：仅 HOTP 使用；默认 0，必须是非负整数，非法时报告 `MalformedUri`；TOTP URI 中的 `counter` 会被忽略且不校验
- **标签**：在第一个原始冒号处拆分为 `issuer:account`；没有冒号时整体作为账号；两部分分别进行百分号解码
- **`issuer` 参数**：标签中没有发行方时使用查询参数中的 `issuer`
- **`account`**：解码后不能为空白，否则报告 `MalformedUri`
- **未知参数**：按原始大小写保存在 `Extras` 中，并随 `ToString()` 往返
- **查询项与转义**：空段跳过；缺少 `=` 的查询项或非法百分号转义报告 `MalformedUri`；文本超过 1 024 字符报告 `MalformedUri`

### 4.8 OtpCrypto

- **`Scope(string account)`**：返回 `CryptoScope.Otp(account)`，即账号对应的 OTP 作用域
- **`SealSeed(context, account, seed, profile, aad = null)`**：在账号作用域下通过 `CryptoContext.Seal` 封存种子，并绑定配置档位参数与可选关联数据；AAD 前缀为 `homory:otp:seed|{算法}|{位数}|{步长}|`，后接调用方 `aad`；临时种子副本用完后清零
- **`OpenSeed(context, account, envelope, profile, aad = null)`**：打开密封种子并返回新的 `OtpSecret`；失败时抛出 `CryptoException`；长度非法时抛出 `ArgumentException`
- **`TryOpenSeed(context, account, envelope, profile, out OtpSecret? seed, out CryptoFailureReason reason, aad = null)`**：不抛异常的打开方式；密码学失败原因原样返回；如果解密成功但种子长度不在 16–128 字节范围，返回 `false` 且原因为 `CryptoFailureReason.MalformedEnvelope`，同时清零明文
- **`Enroll(context, account, issuer = null, profile = null, aad = null)`**：生成随机种子（长度为 `profile.SecretLength`）、配置 URI 与密封备份三元组；账号必须非空白，默认档位为 `Compatible`，HOTP 起始计数器为 0；失败时释放种子
- **`Deliver(context, uri, recipient, aad = null)`**：通过 `CryptoContext.SealTo` 把 URI 的 UTF-8 文本封装给 `CryptoPublicKey` 接收方，生成交换封包
- **`Receive(envelope, recipient, aad = null)`**：由持有私钥的 `CryptoKeyPair` 通过 `CryptoContext.OpenWith` 打开投递封包并解析为 `OtpUri`；打开得到的文本用后清零
- **`Sign(context, uri)`**：使用上下文的签名者对 URI 的 UTF-8 文本签名，要求已通过 `WithSigner` 配置签名者
- **`Verify(context, uri, signature, out CryptoFailureReason reason)`**：通过 `CryptoContext.TryVerify` 验证 URI 文本上的签名，并返回加密失败原因

封存与打开都会绑定档位参数与调用方关联数据，因此同一账号下修改档位、修改 AAD 或改动密文都会导致认证失败。`OtpCrypto` 的 `SealSeed`、`OpenSeed`、`TryOpenSeed`、`Enroll`、`Deliver`、`Receive`、`Sign` 与 `Verify` 会对必填引用参数（如 `context`、`seed` / `envelope`、`profile`、`uri`、`recipient`、`signature`）做空值检查，缺失时抛出 `ArgumentNullException`。

---

## 5. 与 CryptoContext 的集成

### 5.1 作用域与绑定

密封种子使用 `CryptoScope.Otp(account)` 作为作用域；作用域不同意味着派生密钥不同。

- **账号相同、档位参数相同、AAD 相同**：成功打开
- **账号不同**：报告 `UnknownKey`
- **档位参数不同（算法、位数或步长不同）**：报告 `AuthenticationFailed`
- **调用方 AAD 不同**：报告 `AuthenticationFailed`
- **密文或封包被改动**：报告 `AuthenticationFailed`
- **解密得到的种子不在 16–128 字节范围内**：`OpenSeed` 抛出 `ArgumentException`；`TryOpenSeed` 返回 `false` 并报告 `MalformedEnvelope`
- **上下文主密钥不同或账号作用域密钥不匹配**：报告 `UnknownKey`

档位的 `Name` 不参与绑定，因此参数相同的两个 `OtpProfile` 实例（即使 `Name` 不同）可以互相打开对方的备份。

### 5.2 注册、备份与恢复

`Enroll` 一步生成随机种子、可扫描的配置 URI 与密封备份。返回的 `Seed` 由调用方持有并负责释放；`Backup` 是账号作用域下的对称封包，可以存入数据库或备份介质。`OpenSeed` / `TryOpenSeed` 使用相同的账号与档位参数恢复出新的 `OtpSecret`。种子由系统安全随机源独立生成，主密钥只负责保护存储的密文，不参与种子生成。

### 5.3 投递与接收

`Deliver` 把整个 `otpauth://` URI 作为明文交给 `CryptoContext.SealTo`，按照接收方公钥声明的算法生成交换封包；只有持有对应 `CryptoKeyPair` 的节点才能通过 `Receive` 打开并解析为新的 `OtpUri`。投递封包可以携带调用方 AAD，接收时必须提供相同的 AAD。`Receive` 解析得到的 `OtpUri` 拥有独立的种子副本，释放 `OtpUri` 时会清零该副本。

### 5.4 签名与验证

`Sign` 与 `Verify` 对 URI 的 UTF-8 文本（`uri.ToString()`）签名和验证；签名者来自 `CryptoContext.WithSigner` 配置的密钥，也可以由信任清单中的验证密钥验证。URI 的任何改动，包括发行方、账号、种子、算法、位数、周期、计数器或扩展参数，都会改变签名输入并导致 `SignatureMismatch`。

### 5.5 密钥轮换

密封种子遵循 `CryptoContext` 的版本规则：备份携带封装时的密钥版本；新上下文把旧版本加入 `retiredKeyVersions` 后仍能打开旧备份，同时新备份使用新的 `KeyVersion` 封装；未列入退役列表的旧版本会返回 `UnknownKey`。轮换不需要重新生成或重新分发种子。

---

## 6. 使用指南

### 6.1 注册与验证 TOTP

```csharp
using var context = new CryptoContext(masterKey, CryptoProfile.Classic);

var (seed, uri, backup) = OtpCrypto.Enroll(context, "<account>", "Homory", OtpProfile.Recommended);
using var ownedSeed = seed;

// 发行方让用户扫描 uri，随后用同一个种子生成验证码
OtpCode code = Totp.Compute(ownedSeed, OtpProfile.Recommended);
bool accepted = Totp.Verify(ownedSeed, code.Text, OtpProfile.Recommended);

// 收到用户输入时按窗口校验，并记录匹配步号
if (Totp.TryVerify(ownedSeed, "1234 5678", out long matchedStep, out var reason, OtpProfile.Recommended))
{
    // matchedStep 是设备时间对应的步号
}
```

### 6.2 备份与恢复

```csharp
byte[] backup = OtpCrypto.SealSeed(context, "<account>", ownedSeed, OtpProfile.Recommended);

using OtpSecret restored = OtpCrypto.OpenSeed(context, "<account>", backup, OtpProfile.Recommended);
if (!OtpCrypto.TryOpenSeed(context, "<account>", backup, OtpProfile.Recommended, out _, out CryptoFailureReason why))
{
    // why == AuthenticationFailed / UnknownKey / MalformedEnvelope ...
}
```

### 6.3 投递到设备

```csharp
using CryptoKeyPair device = CryptoKeyPair.Generate(CryptoExchangeAlgorithm.MlKem768);
byte[] delivered = OtpCrypto.Deliver(context, uri, device.PublicKey);

using OtpUri received = OtpCrypto.Receive(delivered, device);
OtpCode first = Totp.Compute(received.Secret, received.Profile);
```

### 6.4 签名与重放保护

```csharp
using var signingContext = new CryptoContext(masterKey, CryptoProfile.Classic)
    .WithSigner(CryptoSigningKey.Generate(CryptoSignatureAlgorithm.RsaPss3072));

CryptoSignature signature = OtpCrypto.Sign(signingContext, uri);
bool valid = OtpCrypto.Verify(signingContext, uri, signature, out CryptoFailureReason signatureReason);

var guard = new OtpReplayGuard();
if (Totp.TryVerify(ownedSeed, typedCode, out long step, out _, OtpProfile.Recommended)
    && guard.TryAccept("<account>", step, out _))
{
    // 首次接受该时间步
}
```

### 6.5 HOTP 与计数器持久化

```csharp
var hotpProfile = OtpProfile.EventBasedRecommended;
using OtpSecret hotpSeed = OtpSecret.New(hotpProfile);
OtpCode next = Hotp.Compute(hotpSeed, storedCounter, hotpProfile);

// 校验后把 matchedCounter + 1 持久化为下一次的 storedCounter
if (Hotp.TryVerify(hotpSeed, typedCode, storedCounter, window: 3, out long matchedCounter, out var reason, hotpProfile))
{
    storedCounter = matchedCounter + 1;
}
```

HOTP 只会向后搜索 `window` 步，因此每次成功校验后都必须把持久化计数器推进到匹配值之后；与 `Totp` 一样，验证码文本可以包含空格或连字符。

### 6.6 配置 URI 往返

```csharp
using OtpUri built = OtpUri.Totp("<account>", ownedSeed, OtpProfile.Recommended, "Homory");
string text = built.ToString();                  // 含种子，视为机密材料
string safe = built.ToSafeText();                // secret=指纹…，可记录日志

using OtpUri parsed = OtpUri.Parse(text);
Equal(built.Profile, parsed.Profile);            // 档位相等性只看算法、位数与步长
```

---

## 7. 并发与生命周期

- **计算与校验**：`Hotp`、`Totp` 与 `OtpCode` 不共享可变状态，可被任意数量的线程并发调用
- **重放水位**：`OtpReplayGuard` 线程安全，可以并发调用
- **种子所有权**：`OtpSecret.Create(byte[])` 接管数组；`Create(ReadOnlySpan<byte>)`、`FromBase32` 与 `OpenSeed` 生成独立副本；释放时会清零，后续使用抛出 `ObjectDisposedException`
- **URI 所有权**：`Parse` 生成的 `OtpUri` 拥有种子并在 `Dispose` 时清零；`Totp` / `Hotp` 工厂构建的 URI 借用调用方种子，释放 URI 不会影响种子
- **上下文**：`OtpCrypto` 的所有 `CryptoContext` 调用遵循其并发与 `Dispose` 规则；`Sign` 需要已配置签名者，否则报告 `NotConfigured`
- **重放检查顺序**：应先验证验证码，再用匹配步号调用 `OtpReplayGuard.TryAccept`；两步之间不是原子事务，并发请求需要调用方串行化，或依赖 `TryAccept` 只允许一个请求成功

---

## 8. 限制

- **验证码位数**：6–8 位（`OtpProfile.MinDigits` / `MaxDigits`）
- **时间步长**：1–300 秒；步长 0 表示计数器型
- **TOTP 窗口**：0–5 步（默认 1）
- **HOTP 窗口**：0–10 步（默认 0）
- **计数器与时间**：必须非负；TOTP 时间不能早于 Unix 纪元
- **种子**：16–128 字节；推荐长度 20，`New(profile)` 按摘要选择 20 / 32 / 48 / 64
- **Base32 文本**：最多 212 字符
- **配置 URI**：最多 1 024 字符，账号必须非空白
- **查询转义**：非法的百分号转义与缺少 `=` 的查询项会被拒绝
- **关联数据**：档位参数与调用方 AAD 合计不超过 4 096 字节，由 `CryptoContext` 校验
- **重放水位**：最多跟踪 4 096 个身份，超出后新身份仍被接受但不再记录
- **验证码比较**：固定时间比较，忽略空格、连字符、制表符与不换行空格
