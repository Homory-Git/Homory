---
title: "Homory.Security/Crypto"
locale: zh-Hans-CN
namespace: Homory.Security.Crypto
order: 100
summary: "`Crypto` 是 Homory.Security 的加密核心：按作用域与密钥版本隔离派生密钥，使用 AES-256-GCM 封装载荷，通过 RSA-OAEP-3072 或 ML-KEM-768 交换一次性密钥，通过 RSA-PSS-3072 或 ML-DSA-65 签名，并提供基于标签的种子派生与私钥保险库。经典档位使用 RSA-3072，后量子档位使用 .NET BCL 的 ML-KEM / ML-DSA 组合。"
---
# Crypto

`Crypto` 是 Homory.Security 的加密核心：它在按作用域与密钥版本隔离的密钥下使用 AES-256-GCM 封装载荷，通过 RSA-OAEP-3072 或 ML-KEM-768 交换一次性密钥，通过 RSA-PSS-3072 或 ML-DSA-65 签名，并支持基于标签的种子派生与私钥文档封装。经典档位使用 RSA-3072，后量子档位使用 .NET BCL 的 ML-KEM / ML-DSA 组合。本文档介绍公开 API 与使用方式。

---

## 1. 概要

- **命名空间**：`Homory.Security`
- **公开 `Crypto*` 类型**：21 个（见 §4）
- **载荷密码**：AES-256-GCM
- **密钥派生**：按作用域与密钥版本进行确定性派生，不同作用域和版本彼此隔离
- **密钥交换**：ML-KEM-768 或 3072 位 RSA-OAEP-SHA256
- **签名**：ML-DSA-65 或 3072 位 RSA-PSS-SHA256
- **档位**：L1 经典、L2 后量子 KEM、L3 全后量子（默认）
- **封包形式**：对称封包与交换封包；封包头自描述算法、密钥版本与密钥标识
- **失败分类**：所有失败都通过 `CryptoException.Reason` 报告，`Try*` 入口不抛异常

---

## 2. 密钥、作用域与种子约定

### 2.1 对称密钥与作用域

每个对称密钥都绑定作用域与密钥版本：相同的秘密、作用域和版本始终派生出同一把密钥，不同作用域或版本之间相互隔离。`CryptoContext` 会按 `(scope, version)` 缓存派生出的对称密钥槽并复用 AES-GCM 实例，缓存一直保留到上下文释放。轮换时提升 `KeyVersion` 并把旧版本加入退役列表；如果需要撤销已泄露的密钥，则应释放上下文并更换主密钥。

- **`CryptoScope.Global`**：环境级 `Seal()` 的默认作用域
- **`CryptoScope.Session(id)`**：单个实体的会话流量
- **`CryptoScope.Column(table, column)`**：某一列中的存储值
- **`CryptoScope.Blind(table, column)`**：列背后的确定性索引
- **`CryptoScope.Otp(account)`**：单个账号的 OTP 凭据
- **`CryptoScope.Custom(name)`**：本库未建模的自定义用途

作用域工厂的每个部分都会拒绝空值或纯空白、超长值、冒号、竖线与控制字符；`Validate` 对调用方手工拼接的整个作用域拒绝空值或纯空白、竖线、控制字符以及超长值，避免不同用途的作用域发生碰撞。作用域总长与单个工厂段长度都有上限（见 §4.10、§8）。

### 2.2 交换密钥

`CryptoKeyPair.Encapsulate` 会把一份全新的 32 字节秘密封装给接收方。裸协议结果不会直接作为载荷密钥使用，而是先经过密钥派生，才能用于对称封包。同一对接收方重复执行封装时，每次得到的秘密彼此独立。

### 2.3 种子与保险库

`CryptoSeed` 提供了身份之上的确定性派生层：由 `branch`、`purpose`、`id`、`version` 组成的标签配合根密钥派生种子或作用域密钥，因此 Server 身份可以从种子重建，无需保存私钥。`CryptoVault` 使用根密钥派生的密钥封装私钥文档，并将标签纳入认证；被移动到其他身份、用途或其他 Server 的封装文档会认证失败，无法解开。

### 2.4 封包与 blob 格式

- **对称封包（format 1）**：`format(1) | keyVersion(1) | keyId(8) | nonce(12) | ciphertext | tag(16)`。对称密钥由 HKDF-SHA256 以 `{scope}|v{version}` 为 info 派生 40 字节，前 32 字节作为 AES-256 密钥，后 8 字节作为 `CryptoKeyId`。
- **交换封包（format 2）**：`format(2) | algorithm(1) | recipientKeyId(8) | keyLength(2) | keyMaterial | nonce(12) | ciphertext | tag(16)`。先使用接收方公钥算法封装 32 字节随机秘密，再以 HKDF-SHA256、info 为 `exchange|{算法字节的两位小写十六进制}|{recipientKeyId}` 派生载荷密钥。
- **认证范围**：两种封包的完整头部都会与调用方 AAD 拼接后作为 AES-GCM 关联数据；改动格式、版本、密钥标识、算法、密文长度或 nonce，都会导致认证失败或对应的结构校验失败，而不会静默切换密钥。
- **长度与限制**：AAD 最多 4 096 字节；交换封包根据接收方公钥算法携带 384 字节 RSA-OAEP 密文或 1 088 字节 ML-KEM-768 密文。
- **可移植 blob**：`CryptoPublicKey`、`CryptoVerificationKey` 与 `CryptoSignature` 的 blob 都采用 `algorithm(1) | length(2) | …` 头部加算法材料，解析时严格校验长度与算法。
- **主密钥折叠**：当 HKDF 输入超过 2 048 字节时，先做 SHA-256 折叠为 32 字节再派生，以兼容 Windows CNG 的输入上限。

---

## 3. 失败分类

每个加密失败都会抛出带有 `Reason` 的 `CryptoException`，调用方应按原因分支，而不是解析错误消息。`TryOpen`、`TryVerify` 与 `TryParse` 是不抛异常的入口。

- **`None`**：不是失败，`Try*` 成员成功时报告
- **`NotConfigured`**：在调用 `Crypto.Configure` 之前使用环境入口，或上下文未配置签名者却要求签名
- **`Disposed`**：上下文、签名密钥或封装密钥释放后仍被使用
- **`UnsupportedAlgorithm`**：平台无法运行该算法，或封包声明的算法在本版本中未实现
- **`UnsupportedVersion`**：封包或保险库文档声明的格式版本在本版本中未实现
- **`AlgorithmMismatch`**：从错误的入口打开封包（对称与交换混用），或签名算法与验证密钥不匹配
- **`UnknownKey`**：封包声明的密钥版本既不是当前版本也未列入退役列表，封包或签名声明了其他密钥，或签名者不在信任清单中
- **`MalformedEnvelope`**：封包结构不完整、短于最小结构，或在认证标签之前结束
- **`MalformedPublicKey`**：公钥 blob 格式错误，或字节无法构成所声明算法的密钥
- **`MalformedCiphertext`**：封装的密钥材料不符合算法要求、RSA 解密失败，或传输的秘密长度不正确
- **`MalformedSignature`**：签名 blob 不可读、裸签名长度错误，或组合 blob 开头不是可读的签名
- **`InvalidKeyMaterial`**：密钥材料形状错误，例如主密钥或秘密不在 16–65 536 字节范围内、种子长度错误，或 RSA 文档不是恰好 3 072 位
- **`InvalidEncoding`**：传给 `Parse(string)` 的文本不是 base64url
- **`AuthenticationFailed`**：认证失败，例如字节被改动、密钥错误或关联数据不一致
- **`SignatureMismatch`**：签名格式正确，但验证不通过
- **`AssociatedDataTooLarge`**：关联数据超过 4 096 字节上限

失败信息从不包含明文。

---

## 4. 公开 API

- **`Crypto`**
  - 种类：静态类
  - 职责：基于已配置上下文的环境门面（§4.6）
- **`CryptoAlgorithms`**
  - 种类：静态类
  - 职责：算法名称与尺寸常量（§4.3）
- **`CryptoContext`**
  - 种类：密封类
  - 职责：管理主密钥、派生密钥、签名者、交换密钥与信任清单（§4.5）
- **`CryptoException`**
  - 种类：密封类
  - 职责：带 `Reason` 属性的 `CryptographicException`（§4.2）
- **`CryptoExchangeAlgorithm`**
  - 种类：枚举
  - 职责：ML-KEM-768 / RSA-OAEP-3072（§4.12）
- **`CryptoExtension`**
  - 种类：静态类
  - 职责：流畅扩展与能力查询（§4.21）
- **`CryptoFailureReason`**
  - 种类：枚举
  - 职责：调用失败原因（§4.1）
- **`CryptoKey`**
  - 种类：密封类
  - 职责：绑定作用域与版本的派生对称密钥（§4.9）
- **`CryptoKeyId`**
  - 种类：只读结构
  - 职责：封包头部携带的密钥标识（§4.7）
- **`CryptoKeyPair`**
  - 种类：密封类
  - 职责：交换身份的私有部分（§4.14）
- **`CryptoProfile`**
  - 种类：密封类
  - 职责：L1 / L2 / L3 档位（§4.4）
- **`CryptoPublicKey`**
  - 种类：密封类
  - 职责：交换身份可公开的部分（§4.13）
- **`CryptoScope`**
  - 种类：静态类
  - 职责：派生密钥所属的命名域（§4.10）
- **`CryptoSecret`**
  - 种类：密封类
  - 职责：在途密钥材料，释放时擦除（§4.8）
- **`CryptoSeed`**
  - 种类：静态类
  - 职责：身份之上的基于标签的确定性派生（§4.19）
- **`CryptoSignature`**
  - 种类：密封类
  - 职责：传输中的签名（§4.18）
- **`CryptoSignatureAlgorithm`**
  - 种类：枚举
  - 职责：ML-DSA-65 / RSA-PSS-3072（§4.15）
- **`CryptoSigningKey`**
  - 种类：密封类
  - 职责：私有签名身份（§4.16）
- **`CryptoText`**
  - 种类：静态类
  - 职责：base64url 与十六进制文本辅助（§4.11）
- **`CryptoVault`**
  - 种类：静态类
  - 职责：以根密钥封装的私钥文档（§4.20）
- **`CryptoVerificationKey`**
  - 种类：密封类
  - 职责：用于验证的公开部分（§4.17）

### 4.1 CryptoFailureReason

- **`None`**
  - 值：0
  - 含义：调用成功
- **`NotConfigured`**
  - 值：1
  - 含义：没有环境上下文，或未配置签名者
- **`Disposed`**
  - 值：2
  - 含义：上下文或密钥释放后仍被使用
- **`UnsupportedAlgorithm`**
  - 值：3
  - 含义：平台无法运行该算法
- **`UnsupportedVersion`**
  - 值：4
  - 含义：未知的封包或保险库格式版本
- **`AlgorithmMismatch`**
  - 值：5
  - 含义：使用了错误的封包入口，或签名与密钥算法不一致
- **`UnknownKey`**
  - 值：6
  - 含义：版本不允许，或调用方不持有对应密钥
- **`MalformedEnvelope`**
  - 值：7
  - 含义：封包结构不完整或短于最小结构
- **`MalformedPublicKey`**
  - 值：8
  - 含义：blob 无法构成所声明算法的密钥
- **`MalformedCiphertext`**
  - 值：9
  - 含义：封装的密钥材料不符合算法要求或无法打开
- **`MalformedSignature`**
  - 值：10
  - 含义：签名 blob 或裸签名格式错误
- **`InvalidKeyMaterial`**
  - 值：11
  - 含义：种子、文档或秘密的形状错误
- **`InvalidEncoding`**
  - 值：12
  - 含义：文本不是 base64url
- **`AuthenticationFailed`**
  - 值：13
  - 含义：认证失败
- **`SignatureMismatch`**
  - 值：14
  - 含义：签名验证不通过
- **`AssociatedDataTooLarge`**
  - 值：15
  - 含义：关联数据超过上限

### 4.2 CryptoException

- **`CryptoException(CryptoFailureReason reason, string message)`**：按原因和消息创建异常
- **`CryptoException(CryptoFailureReason reason, string message, Exception innerException)`**：保留引发异常的平台错误
- **`Reason`**：调用失败的原因

### 4.3 CryptoAlgorithms

- **`Payload`**
  - 值：`"AES-256-GCM"`
  - 含义：每个封包使用的载荷密码
- **`Derivation`**
  - 值：`"HKDF-SHA256"`
  - 含义：派生密钥与种子使用的密钥派生算法
- **`SymmetricKeyBytes`**
  - 值：32
  - 含义：AES-256 密钥字节数
- **`NonceBytes`**
  - 值：12
  - 含义：GCM nonce 字节数
- **`TagBytes`**
  - 值：16
  - 含义：GCM 认证标签字节数
- **`MasterKeyBytes`**
  - 值：32
  - 含义：Server 主密钥字节数（`CryptoSecret.NewMaster` 生成）
- **`KeyIdBytes`**
  - 值：8
  - 含义：密钥标识字节数
- **`ExchangeSecretBytes`**
  - 值：32
  - 含义：一次交换携带的一次性秘密字节数
- **`RsaKeyBits`**
  - 值：3 072
  - 含义：RSA 交换或签名密钥的位数
- **`RsaSignatureBytes`**
  - 值：384
  - 含义：RSA-PSS-3072 签名字节数
- **`RsaCiphertextBytes`**
  - 值：384
  - 含义：RSA-OAEP-3072 密文字节数
- **`MlKemCiphertextBytes`**
  - 值：1 088
  - 含义：ML-KEM-768 密文字节数（取自平台）
- **`MlKemEncapsulationKeyBytes`**
  - 值：1 184
  - 含义：ML-KEM-768 封装密钥字节数
- **`MlKemSeedBytes`**
  - 值：64
  - 含义：ML-KEM 私有种子字节数
- **`MlDsaSignatureBytes`**
  - 值：3 309
  - 含义：ML-DSA-65 签名字节数
- **`MlDsaSeedBytes`**
  - 值：32
  - 含义：ML-DSA 私有种子字节数

### 4.4 CryptoProfile

- **`Classic`**：档位 `L1`，RSA-OAEP-3072 交换加 RSA-PSS-3072 签名，所有受支持平台都能运行
- **`PostQuantumKem`**：档位 `L2`，ML-KEM-768 交换加 RSA-PSS-3072 签名
- **`PostQuantum`**：档位 `L3`，ML-KEM-768 交换加 ML-DSA-65 签名，是新上下文的默认档位
- **`Name`**：`L1`、`L2` 或 `L3`
- **`Exchange` / `Signature`**：该档位使用的交换与签名算法
- **`Detect(int maxSignatureBytes)`**：返回平台能够运行且签名预算足够的最高档位；预算按完整签名 blob 计算，包含 `CryptoSignature.HeaderLength`（11 字节）头部；连 L1（384 + 11 字节）都放不下时抛出 `UnsupportedAlgorithm`
- **`ToString()`**：返回类似 `L1 (RSA-OAEP-3072 + RSA-PSS-3072)` 的诊断文本

`Detect` 只判断平台与物理预算能否承载某档位，具体档位仍由运维人员选择。

### 4.5 CryptoContext

- **`CryptoContext(byte[] masterKey, CryptoProfile? profile = null, byte keyVersion = 1, IEnumerable<byte>? retiredKeyVersions = null)`**：复制主密钥（至少 16 字节）；档位默认 `PostQuantum`；校验平台能否运行该档位（`UnsupportedAlgorithm`）
- **`CryptoContext(CryptoSecret masterKey, …)`**：接管秘密所有权，并在释放时擦除
- **`Profile`、`KeyVersion`**：上下文的档位与封装版本
- **`SignerId`、`ExchangeKeyId`**：已配置签名者与交换密钥的 `CryptoKeyId?`
- **`IsDisposed`**：上下文是否仍可使用
- **`WithSigner(CryptoSigningKey)`、`WithExchangeKey(CryptoKeyPair)`、`WithTrust(CryptoVerificationKey)`**：配置身份与信任清单；前两者接管所有权，信任密钥不转移所有权；被替换的签名者或密钥对会被释放；相同 `CryptoKeyId` 的信任密钥会替换旧项
- **`ExportMaster()`**：返回主密钥的独立 `CryptoSecret` 副本，调用方拥有并负责释放擦除，用于根节点向已认证从属节点签发；已释放的上下文抛出 `CryptoException(Disposed)`
- **`Seal(byte[] plain, string scope = CryptoScope.Global, byte[]? aad = null)`**：使用 `KeyVersion` 派生的作用域密钥封装数据
- **`Open(byte[] envelope, string scope = CryptoScope.Global, byte[]? aad = null)`**：按封包声明的版本打开，前提是该版本为当前版本或已退役版本
- **`TryOpen(byte[] envelope, out byte[]? plain, out CryptoFailureReason reason, …)`**：与 `Open` 相同，但通过返回值报告结果，不抛异常
- **`SealTo(byte[] plain, CryptoPublicKey recipient, byte[]? aad = null)`**：使用接收方密钥声明的算法封装到对方的交换密钥
- **`static OpenWith(byte[] envelope, CryptoKeyPair recipient, byte[]? aad = null)`**：打开交换封包；由持有私钥的密钥对打开，而不是由上下文打开
- **`Sign(byte[] payload)`**：使用已配置的签名者签名，未配置时报告 `NotConfigured`
- **`Verify(ReadOnlySpan<byte> payload, CryptoSignature signature)`**：先查签名者缓存的验证密钥，再查信任清单
- **`TryVerify(ReadOnlySpan<byte> payload, CryptoSignature signature, out CryptoFailureReason reason)`**：与 `Verify` 相同，并返回失败原因
- **`SealAndSign(byte[] plain, …)`**：返回签名与封包的组合结果，布局为 `signature blob | envelope`
- **`OpenAndVerify(byte[] combined, …)`**：先读取并验证组合结果前端的签名，再解密剩余封包；验证原因原样传出
- **`EncryptColumn(byte[] / string plain, string table, string column)`**：只按表与列的作用域封装，不绑定行标识；`string` 重载把 UTF-8 明文封装为 base64url 文本，`byte[]` 重载返回二进制封包；需要行绑定时应使用带 AAD 的 `Seal`
- **`DecryptColumn(…)`**：对应的打开操作；`string` 重载接收 base64url 并返回 UTF-8 文本
- **`BlindIndex(string / byte[] value, string table, string column)`**：按盲索引作用域与当前 `KeyVersion` 派生密钥，对值计算 HMAC-SHA256，返回 64 字符小写十六进制索引；版本轮换时需要重新计算已存储的索引
- **`Dispose()`**：擦除主密钥，释放持有的签名者与交换密钥，清空信任清单与所有缓存的对称密钥槽；重复调用无副作用

上下文按 `(scope, version)` 缓存已派生的对称密钥及 AES-GCM 实例，首次封装或打开时派生，之后复用。缓存只在 `Dispose()` 时清零；使用大量不同作用域会增加上下文存活期间的内存占用。

### 4.6 Crypto

- **`IsConfigured`**：是否存在环境上下文
- **`PayloadAlgorithm`**：`"AES-256-GCM"`（`CryptoAlgorithms.Payload`）
- **`DerivationAlgorithm`**：`"HKDF-SHA256"`（`CryptoAlgorithms.Derivation`）
- **`Context`**：已配置的上下文；首次 `Configure` 之前报告 `NotConfigured`
- **`Configure(CryptoContext context, bool disposePrevious = true)`**：将上下文设为环境上下文；`disposePrevious` 为 `true` 时释放被替换的旧上下文，为 `false` 时由调用方在在途请求处理完后释放；返回传入的上下文
- **`Configure(byte[] masterKey, CryptoProfile? profile = null, byte keyVersion = 1, IEnumerable<byte>? retiredKeyVersions = null)`**：在主密钥上构建上下文并设为环境上下文
- **`Reset()`**：清空并释放环境上下文

### 4.7 CryptoKeyId

- **`Read(ReadOnlySpan<byte> source)`**：读取前 8 字节作为密钥标识；输入少于 8 字节时抛出 `ArgumentException`
- **`Write(Span<byte> destination)`**：写入 8 字节密钥标识；缓冲区少于 8 字节时抛出 `ArgumentException`
- **`ToText()`**：16 字符小写十六进制文本
- **`ToString()`**：等同 `ToText()`
- **`Equals`、`==`、`!=`、`GetHashCode`**：按密钥标识字节比较相等性

密钥标识是路由标签而不是安全标识：解密与验证始终针对调用方持有的密钥运行，标识匹配只决定先尝试哪把密钥。

### 4.8 CryptoSecret

- **`MinBytes` = 16、`MaxBytes` = 65 536**：可接受的长度范围
- **`Create(ReadOnlySpan<byte> material)`**：复制传入材料；越界时报告 `InvalidKeyMaterial`
- **`NewMaster()`**：生成新的 32 字节主密钥
- **`New(int length)`**：生成指定长度的秘密；越界时抛出 `ArgumentOutOfRangeException`
- **`ToKey(string scope, byte version = 1)`**：把秘密转换为作用域密钥（§2.1）
- **`ToByteArray()`**：返回副本，由调用方负责擦除
- **`Length`、`IsDisposed`、`Dispose()`**：释放会擦除缓冲区；释放后使用会抛出 `ObjectDisposedException`

### 4.9 CryptoKey

- **`Derive(CryptoSecret secret, string scope, byte version = 1)`**：按作用域与版本进行确定性派生，同样输入始终得到同一密钥
- **`Id`**：此密钥生成的封包所携带的标识
- **`Seal(ReadOnlySpan<byte> plain, ReadOnlySpan<byte> aad = default)`**：生成对称封包
- **`Open(ReadOnlySpan<byte> envelope, ReadOnlySpan<byte> aad = default)`**：打开对应的对称封包
- **`ToString()`**：返回 `{密钥标识} v{版本}` 形式的诊断文本
- **`Dispose()`**：擦除密钥材料

派生使用 HKDF-SHA256：以 `{scope}|v{version}` 作为 info，输出 40 字节，前 32 字节为 AES-256 密钥，后 8 字节为 `CryptoKeyId`；输入秘密超过 2 048 字节时先经 SHA-256 折叠为 32 字节。版本同时参与派生与封包；版本 0 会被 `ArgumentOutOfRangeException` 拒绝。`CryptoKey.Derive` 本身不缓存，缓存由 `CryptoContext` 负责。

### 4.10 CryptoScope

- **`Global`**：环境默认作用域
- **`Session(string id)`**：会话作用域
- **`Column(string table, string column)`**：列作用域
- **`Blind(string table, string column)`**：盲索引作用域
- **`Otp(string account)`**：OTP 账号作用域
- **`Custom(string name)`**：自定义作用域
- **`Validate(string scope)`**：拒绝空值或纯空白、竖线、控制字符以及超过 512 字符的值
- **`MaxLength` = 512、`MaxSegmentLength` = 128**：长度上限

工厂段会拒绝空值或纯空白、超长值、冒号、竖线与控制字符；`Validate` 对 `Custom` 等手工拼接的整个作用域拒绝空值或纯空白、竖线与控制字符，但不拒绝冒号。两个不同的作用域字符串不会派生出同一把密钥。

### 4.11 CryptoText

- **`TryDecode(string? text, Span<byte> destination, out int written)`**：base64url 解码；任何非 base64url 输入（包括字母表外字符）都返回 `false`，绝不抛异常
- **`TryDecode(string? text, int maxChars, out byte[] bytes)`**：同上，写入新数组，并受 `maxChars` 限制
- **`FromBase64Url(string text)`**：解码；输入为空、纯空白或 `null` 时抛出 `ArgumentException`；非法字符抛出 `FormatException`（消息 `The text is not base64url.`）；超过 65 536 字符时抛出 `FormatException`
- **`ToBase64Url(ReadOnlySpan<byte> bytes)`**：转换为 base64url 文本
- **`ToHex(ReadOnlySpan<byte> bytes)`**：转换为小写十六进制
- **`MaxFormTextChars` = 65 536**：表单字段读取的文本上限

### 4.12 CryptoExchangeAlgorithm

- **`MlKem768`** = 1：单独使用 ML-KEM-768；宿主支持时具备后量子安全性
- **`RsaOaep3072`** = 2：3 072 位 RSA-OAEP-SHA256，所有平台都能运行的经典算法

### 4.13 CryptoPublicKey

- **`Algorithm`、`Id`**：算法与封包声明的标识；`Id` 取 SHA-256(`算法字节 || 公钥材料`) 的前 8 字节
- **`MaxCiphertextBytes`**：该算法产生的密文大小
- **`ToByteArray()`、`TryWriteBytes(Span<byte>, out int)`**：裸密钥字节（ML-KEM 封装密钥或 RSA SubjectPublicKeyInfo）；目标缓冲区不足时 `TryWriteBytes` 返回 `false`
- **`ToBlob()`、`TryWriteBlob(Span<byte>, out int)`、`BlobLength`、`HeaderLength` = 3**：自描述 blob，布局为 `algorithm(1) | keyLength(2) | keyMaterial`；缓冲区不足时返回 `false`
- **`ToText()`**：blob 的 base64url 形式
- **`Parse(ReadOnlySpan<byte>)`**：读取 blob；算法已知但本宿主无法运行时报告 `UnsupportedAlgorithm`，格式错误时报告 `MalformedPublicKey`；要求长度精确匹配
- **`TryParse(ReadOnlySpan<byte>, out CryptoPublicKey?)`**：从不抛异常；格式错误或不支持时返回 `false`
- **`Parse(string)` / `TryParse(string?, out …)`**：文本形式；非 base64url 时分别报告 `InvalidEncoding` 或返回 `false`
- **`Encapsulate(out byte[] ciphertext)`**：把一份新秘密封装给此公钥
- **`ToString()`**：返回 `{Algorithm} {Id} ({bytes} bytes)`

### 4.14 CryptoKeyPair

- **`Generate(CryptoExchangeAlgorithm)`**：生成密钥对；宿主不支持该算法时报告 `UnsupportedAlgorithm`
- **`Import(CryptoExchangeAlgorithm, ReadOnlySpan<byte> pkcs8)`**：读取 PKCS#8 文档；RSA 文档必须恰好为 3 072 位（否则 `InvalidKeyMaterial`）
- **`ImportSeed(ReadOnlySpan<byte> seed)`**：从 64 字节种子重建 ML-KEM-768 密钥对（其他长度报告 `InvalidKeyMaterial`，宿主不支持 ML-KEM 时报告 `UnsupportedAlgorithm`）
- **`Algorithm`、`Id`、`PublicKey`**：算法、标识与可公开部分；`Id` 与 `PublicKey.Id` 相同
- **`ExportPrivateKey()`**：返回 PKCS#8 DER 副本，由调用方负责擦除
- **`static Encapsulate(CryptoPublicKey recipient, out byte[] ciphertext)`**：封装一份新秘密并以 `CryptoSecret` 返回，使用前需要派生
- **`Decapsulate(ReadOnlySpan<byte> ciphertext)`**：恢复秘密；密文长度或形状非法时报告 `MalformedCiphertext`；被损坏的密文会在打开交换封包时以 `AuthenticationFailed` 暴露
- **`ToString()`**：返回算法与密钥标识的诊断文本
- **`Dispose()`**：擦除 PKCS#8 缓冲区；释放后使用会抛出 `ObjectDisposedException`

### 4.15 CryptoSignatureAlgorithm

- **`MlDsa65`** = 1：ML-DSA-65，可由 32 字节种子重建密钥
- **`RsaPss3072`** = 2：3072 位 RSA-PSS-SHA256

### 4.16 CryptoSigningKey

- **`Generate(CryptoSignatureAlgorithm)`、`Import(algorithm, pkcs8)`**：创建或读取密钥；分别可能报告 `UnsupportedAlgorithm` 或 `InvalidKeyMaterial`
- **`ImportSeed(ReadOnlySpan<byte> seed)`**：从 32 字节种子重建 ML-DSA-65 密钥（其他长度报告 `InvalidKeyMaterial`，宿主不支持 ML-DSA 时报告 `UnsupportedAlgorithm`）
- **`Algorithm`、`Id`**：算法与签名携带的标识；`Id` 取 SHA-256(`算法字节 || SPKI`) 的前 8 字节
- **`ExportPrivateKey()`、`ExportSubjectPublicKeyInfo()`**：返回 PKCS#8 与 SPKI 副本
- **`ToVerificationKey()`**：返回公开部分，用于远端信任清单
- **`Sign(ReadOnlySpan<byte> payload)`**：生成签名；同一密钥上的并发签名会串行化，不同密钥可以并行
- **`ToString()`**：返回算法与密钥标识的诊断文本
- **`Dispose()`**：释放原生实例并擦除 PKCS#8 缓冲区；释放后 `Sign` 报告 `Disposed`

### 4.17 CryptoVerificationKey

- **`Import(CryptoSignatureAlgorithm, ReadOnlySpan<byte> spki)`**：读取公钥；可能报告 `UnsupportedAlgorithm` 或 `MalformedPublicKey`
- **`Algorithm`、`Id`**：验证算法，以及签名必须声明的标识；`Id` 取 SHA-256(`算法字节 || SPKI`) 的前 8 字节
- **`ToBlob()`、`BlobLength`、`HeaderLength` = 3、`ToText()`**：可移植 blob 及其文本形式，布局为 `algorithm(1) | spkiLength(2) | spki`；`TryWriteBlob` 在缓冲区不足时返回 `false`
- **`Parse(ReadOnlySpan<byte>)`**：严格读取 blob；算法已知但本宿主无法运行时报告 `UnsupportedAlgorithm`，其他格式错误报告 `MalformedPublicKey`
- **`TryParse(ReadOnlySpan<byte> / string?, out …)`**：从不抛异常
- **`Parse(string)`**：非 base64url 时报告 `InvalidEncoding`
- **`Verify(ReadOnlySpan<byte> payload, CryptoSignature signature)`**：验证失败返回 `false`，不抛异常
- **`TryVerify(payload, signature, out CryptoFailureReason reason)`**：可能的原因包括 `AlgorithmMismatch`、`UnknownKey`、`MalformedSignature`、`SignatureMismatch`
- **`TryVerify(payload, ReadOnlySpan<byte> signature, out reason)`**：裸字节入口，原因相同
- **`ToString()`**：返回算法与密钥标识的诊断文本

验证操作可以安全并发调用，无需外部加锁。

### 4.18 CryptoSignature

- **`Algorithm`、`KeyId`、`Bytes`**：生成签名的算法、密钥标识与裸字节
- **`HeaderLength` = 11、`Length`**：头部长度（`algorithm(1) | length(2) | keyId(8)`）与总长度
- **`ToBlob()`、`TryWriteBlob(Span<byte>, out int)`**：输出 blob，布局为 `algorithm(1) | length(2) | keyId(8) | signature`；缓冲区不足时返回 `false`
- **`ToText()`**：base64url 文本
- **`Parse(ReadOnlySpan<byte>)`**：严格解析，缓冲区必须恰好结束在签名末尾，否则报告 `MalformedSignature`
- **`TryParse(ReadOnlySpan<byte>, out …)`**：严格解析且不抛异常
- **`TryRead(ReadOnlySpan<byte>, out signature, out int bytesConsumed)`**：从更大缓冲区的前端切出一个签名
- **`Parse(string)` / `TryParse(string?, out …)`**：文本形式；分别报告 `InvalidEncoding` 或返回 `false`
- **`ToString()`**：返回算法、密钥标识与签名长度的诊断文本

### 4.19 CryptoSeed

- **`Label(branch, purpose, id, version = 1)`**：构造由 `branch`、`purpose`、`id`、`version` 组成的种子标签，格式为 `homory:v1|{branch}|{purpose}|{id}|v{version}`；各部分拒绝空值或纯空白、超过 128 字符、竖线与控制字符（内部空格允许）；`version` 必须大于等于 1，否则抛出 `ArgumentException` 或 `ArgumentOutOfRangeException`
- **`Derive(ReadOnlySpan<byte> root, string label, int length)`**：按标签确定性派生指定长度的字节；根至少 16 字节（否则 `InvalidKeyMaterial`）；输出长度 16–8 160 字节；标签经 `Validate` 后按 UTF-8 作为 HKDF-SHA256 的 info
- **`MlKemSeed(root, label)` / `MlDsaSeed(root, label)`**：分别返回供 `ImportSeed` 使用的 64 字节与 32 字节种子
- **`MlKemSeedBytes` = 64、`MlDsaSeedBytes` = 32**：种子长度常量
- **`DeriveKey(root, label, scope, version = 1)`**：先派生 32 字节种子，再按指定作用域与版本返回可用的 `CryptoKey`；临时种子会被清零
- **`Validate(string label)`**：拒绝空值或纯空白、控制字符及超过 512 字符的标签；允许冒号与竖线（需要结构化隔离时应使用 `Label` 工厂）
- **`MinBytes` = 16、`MaxBytes` = 8 160、`MaxLabelChars` = 512、`MaxPartChars` = 128**：边界常量

### 4.20 CryptoVault

- **`Wrap(root, label, document)`**：封装私钥文档，使用 HKDF-SHA256（info 为 `{label}|vault`）派生 AES-256-GCM 密钥；AAD 为 UTF-8 编码的 `label`；根不足 16 字节时报告 `InvalidKeyMaterial`，文档为空或标签为空/纯空白时抛出 `ArgumentException`
- **`Unwrap(root, label, blob)`**：返回文档；结构不完整报告 `MalformedEnvelope`，格式版本未知报告 `UnsupportedVersion`，根或标签不正确报告 `AuthenticationFailed`
- **封包布局**：`format(1) | nonce(12) | ciphertext | tag(16)`；格式字节单独检查，标签作为 AES-GCM 的 AAD 参与认证
- **`OverheadBytes` = 29、`HeaderBytes` = 13**：封包开销与头部长度常量

`Unwrap` 返回的文档由调用方负责在使用后擦除。

### 4.21 CryptoExtension

- **`IsSupported(this CryptoExchangeAlgorithm / CryptoSignatureAlgorithm)`**：查询当前平台是否支持该算法；未定义的枚举值返回 `false`
- **`MaxCiphertextBytes`、`MaxSignatureBytes`**：返回算法尺寸；未定义的枚举值抛出 `ArgumentOutOfRangeException`
- **`DisplayName()`**：返回 `ML-KEM-768`、`RSA-OAEP-3072`、`ML-DSA-65`、`RSA-PSS-3072`；未知值返回 `Unknown (0x..)`
- **`Seal(this byte[] / string plain, scope = Global, aad = null)`**：环境级封装；字符串入口按 UTF-8 编码并返回 base64url，字符串 `aad` 也按 UTF-8 编码
- **`Open(...)`**：环境级打开；字符串入口返回 UTF-8 文本
- **`SealAndSign` / `OpenAndVerify`**：环境级的签名与封装组合形式
- **`Sign(this byte[] / string)`、`Verify`、`TryVerify`**：环境级签名形式；`TryVerify` 只提供 `byte[]` 重载，没有字符串重载
- **`SealTo(this byte[], CryptoPublicKey, aad = null)`、`OpenWith(this byte[], CryptoKeyPair, aad = null)`**：环境级交换形式
- **`EncryptColumn`、`DecryptColumn`、`BlindIndex`**：环境级列加密与盲索引形式
- **`ToBase64Url`、`FromBase64Url`**：二进制与文本互转；`ToBase64Url` 同时提供 `byte[]` 与 `ReadOnlySpan<byte>` 重载
- **`Probe`**：探测当前平台的算法能力并缓存结果；平台缺少实现时按不支持处理

---

## 5. 使用指南

### 5.1 配置

```csharp
byte[] masterKey = CryptoSecret.NewMaster().ToByteArray();   // 32 字节，由宿主保管

Crypto.Configure(masterKey, CryptoProfile.PostQuantum);      // 环境级，L3
CryptoContext ambient = Crypto.Context;

using var explicitContext = new CryptoContext(masterKey, CryptoProfile.PostQuantumKem);

Crypto.Reset();                                              // 干净关闭
```

### 5.2 封装与打开

```csharp
byte[] envelope = context.Seal(payload);                     // 对称封包
byte[] plain = context.Open(envelope);

byte[] aad = Encoding.UTF8.GetBytes("row:42");               // 绑定行
byte[] bound = context.Seal(payload, CryptoScope.Session("order-42"), aad);
byte[] same = context.Open(bound, CryptoScope.Session("order-42"), aad);

if (!context.TryOpen(tampered, out _, out CryptoFailureReason reason))
{
    // reason == AuthenticationFailed
}
```

使用环境门面时，字符串入口会直接返回它自然对应的形式：`"hello".Seal()` 返回 base64url，`envelope.Open()` 返回文本。

### 5.3 签名与信任

```csharp
CryptoSigningKey signingKey = CryptoSigningKey.Generate(profile.Signature);
CryptoVerificationKey publicKey = signingKey.ToVerificationKey();

context.WithSigner(signingKey);                              // 所有权移交给上下文，不要重复释放

CryptoSignature signature = context.Sign(payload);
bool valid = context.Verify(payload, signature);             // 使用自己的签名者与缓存的验证密钥

byte[] signed = context.SealAndSign(payload);                // 签名并封装
byte[] verified = context.OpenAndVerify(signed);

remoteContext.WithTrust(publicKey);                          // 验证其他节点的签名
```

### 5.4 密钥交换

```csharp
using CryptoKeyPair recipient = CryptoKeyPair.Generate(CryptoExchangeAlgorithm.MlKem768);

byte[] exchanged = sender.SealTo(payload, recipient.PublicKey);   // 交换封包
byte[] opened = CryptoContext.OpenWith(exchanged, recipient);     // 由密钥对打开
```

发送方只需要接收方公布的公钥，算法随封包一同传递，因此能使用 ML-KEM 的接收方不需要依赖发送方的档位。

### 5.5 种子与保险库

```csharp
byte[] root = CryptoSecret.NewMaster().ToByteArray();

string label = CryptoSeed.Label("server", "exchange", serverId);
byte[] kemSeed = CryptoSeed.MlKemSeed(root, label);               // 64 字节
using CryptoKeyPair serverIdentity = CryptoKeyPair.ImportSeed(kemSeed);

string signLabel = CryptoSeed.Label("server", "signing", serverId);
using CryptoSigningKey serverSigner = CryptoSigningKey.ImportSeed(CryptoSeed.MlDsaSeed(root, signLabel));

byte[] wrapped = CryptoVault.Wrap(root, signLabel, serverSigner.ExportPrivateKey());
byte[] document = CryptoVault.Unwrap(root, signLabel, wrapped);   // 同一标签、同一根密钥
```

Server 身份可以从种子重建，无需保存私钥；保险库中的文档只有在标签与根密钥都匹配时才能打开。

### 5.6 列与盲索引

```csharp
string stored = context.EncryptColumn("value", "users", "nickname");
string value = context.DecryptColumn(stored, "users", "nickname");

string index = context.BlindIndex("<email>", "users", "email");   // 64 字符小写十六进制 HMAC-SHA256
bool samePerson = index == context.BlindIndex("<email>", "users", "email");
```

盲索引由表与列决定，只适用于等值查找；它按 `KeyVersion` 计算，版本轮换时必须重新计算。

### 5.7 档位

```csharp
int budget = 4_096;                                  // 传输允许用于签名的字节数
CryptoProfile tier = CryptoProfile.Detect(budget);   // 具备 ML-KEM 与 ML-DSA 的宿主为 L3，否则更低
```

---

## 6. 并发与生命周期

- **读取上下文**：上下文配置完成后，`Seal`、`Open`、`SealTo`、`Sign`、`Verify`、`BlindIndex` 等操作都是线程安全的，可被任意数量的线程调用
- **重新配置**：与 `WithSigner`、`WithExchangeKey`、`WithTrust` 或 `Dispose` 并发重叠的调用不在约定范围内，可能遇到上下文已被释放（`Disposed`）
- **签名**：同一签名密钥上的并发 `Sign` 会串行化；不同密钥可以并行签名
- **验证与解封装**：一个受信任的验证密钥或交换密钥对可以安全用于并发流量，无需外部加锁
- **派生缓存**：`CryptoContext` 在首次使用某个 `(scope, version)` 时派生对称密钥并缓存密钥槽与 AES-GCM 实例；同一上下文中的并发调用共享缓存，改变作用域或版本会创建新槽
- **所有权**：`WithSigner`、`WithExchangeKey` 与 `CryptoContext(CryptoSecret)` 构造函数接管所有权，被替换的对象会被释放；相同 ID 的 `WithTrust` 会替换旧信任密钥。`ExportMaster()` 返回的副本归调用方所有并负责释放。`Crypto.Configure` 默认释放被替换的旧上下文，`disposePrevious: false` 时交由调用方释放；`Reset` 释放环境上下文
- **释放**：已释放的上下文报告 `CryptoException(Disposed)`；已释放的 `CryptoSecret`、`CryptoKey` 或 `CryptoKeyPair` 抛出 `ObjectDisposedException`；所有 `Dispose` 都是幂等的

---

## 7. 密钥轮换

上下文使用 `KeyVersion` 封装，封包会携带封装时的版本。

- **打开版本等于 `KeyVersion` 的封包**：允许
- **打开版本在 `retiredKeyVersions` 中的封包**：允许，上下文会为这次打开派生对应版本
- **打开两者都不是的版本**：报告 `UnknownKey`
- **用版本 1 的上下文打开版本 2 的封包**：报告 `UnknownKey`，即使版本 2 在数值上“更新”
- **封装始终使用 `KeyVersion`**：新数据永远不会落在旧版本上

构造函数规则：版本从 1 开始（0 抛出 `ArgumentOutOfRangeException`）；退役版本不能为 0，也不能等于当前版本（`ArgumentException`）。轮换时应提高 `KeyVersion`，把旧版本加入退役列表，并重新计算盲索引；已存储的封包仍可读取，但已存储的盲索引本身不会随轮换继续有效。已有上下文已经缓存的旧版本密钥槽不会因配置变化自动失效，需要释放旧上下文并重建。

---

## 8. 限制

- **主密钥**：至少 16 字节，`NewMaster` 为 32 字节；上下文不直接导出主密钥，只能通过受控的 `ExportMaster()` 取得需由调用方擦除的副本，用于向已认证从属节点签发；超过 2 048 字节的主密钥或 HKDF 输入会先做 SHA-256 折叠
- **秘密**：16–65 536 字节（`CryptoSecret.MinBytes` / `MaxBytes`）
- **作用域**：不超过 512 字符；工厂段不超过 128 字符；工厂段拒绝空值或纯空白、冒号、竖线与控制字符，`Validate` 拒绝空值或纯空白、竖线与控制字符
- **派生缓存**：上下文会按不同的 `(scope, version)` 保留派生槽直到释放，作用域数量没有硬上限，应避免为不受信任的输入创建无界作用域
- **AAD**：不超过 4 096 字节，超出时抛出 `CryptoException(AssociatedDataTooLarge)`；检查发生在构造封包之前
- **表单文本**：每次解码不超过 65 536 字符
- **种子**：根至少 16 字节；派生输出 16–8 160 字节；ML-KEM 种子恰好 64 字节，ML-DSA 种子恰好 32 字节
- **标签**：不超过 512 字符，每个部分不超过 128 字符；拒绝控制字符；各段不能包含竖线
- **RSA**：导入时必须恰好为 3 072 位
- **算法与封包**：算法尺寸与名称见 `CryptoAlgorithms`；封包与 blob 解析严格校验结构、长度与算法一致性
- **保险库文档**：不能为空
