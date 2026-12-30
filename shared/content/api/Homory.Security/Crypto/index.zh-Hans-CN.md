---
title: "Homory.Security/Crypto"
locale: zh-Hans-CN
namespace: Homory.Security.Crypto
order: 100
summary: "`Crypto` 是 Homory.Security 的加密核心：在按作用域与密钥版本隔离的密钥下使用 AES-256-GCM 封包载荷，通过 RSA-OAEP-3072 或 ML-KEM-768 交换一次性密钥，通过 RSA-PSS-3072 或 ML-DSA-65 签名，并支持基于标签的种子派生与私钥文档封装。经典档位使用 RSA-3072，后量子档位使用 .NET BCL 的 ML-KEM / ML-DSA 组合。本文档描述公开 Api 与使用方式。"
---
# Crypto

`Crypto` 是 Homory.Security 的加密核心：在按作用域与密钥版本隔离的密钥下使用 AES-256-GCM 封包载荷，通过 RSA-OAEP-3072 或 ML-KEM-768 交换一次性密钥，通过 RSA-PSS-3072 或 ML-DSA-65 签名，并支持基于标签的种子派生与私钥文档封装。经典档位使用 RSA-3072，后量子档位使用 .NET BCL 的 ML-KEM / ML-DSA 组合。本文档描述公开 Api 与使用方式。

---

## 1. 概要

- **命名空间**：`Homory.Security`
- **公开 `Crypto*` 类型**：21（§4）
- **载荷密码**：AES-256-GCM
- **密钥派生**：按作用域与密钥版本进行确定性派生，不同作用域与版本相互隔离
- **密钥交换**：ML-KEM-768 或 RSA-OAEP-SHA256 over 3 072 位
- **签名**：ML-DSA-65 或 RSA-PSS-SHA256 over 3 072 位
- **档位**：L1 经典、L2 后量子 KEM、L3 全后量子（默认）
- **封包形式**：对称封包与交换封包；封包头自描述算法、密钥版本与密钥标识
- **失败分类**：所有失败通过 `CryptoException.Reason` 报告，`Try*` 入口不抛异常

---

## 2. 密钥、作用域与种子约定

### 2.1 对称密钥与作用域

每个对称密钥绑定作用域与密钥版本：同一秘密、同一作用域与版本始终派生同一密钥，不同作用域或不同版本相互隔离。`CryptoContext` 会按 `(scope, version)` 缓存派生出的对称密钥槽并复用 AES-GCM 实例，缓存保留到上下文释放；因此轮换通过提升 `KeyVersion` 并把旧版本列入退役列表完成，撤销已泄露密钥则需要释放上下文并更换主密钥。

- **`CryptoScope.Global`**：环境级 `Seal()` 的默认作用域
- **`CryptoScope.Session(id)`**：单个实体的会话流量
- **`CryptoScope.Column(table, column)`**：某一列中的存储值
- **`CryptoScope.Blind(table, column)`**：列背后的确定性索引
- **`CryptoScope.Otp(account)`**：单个账号的 OTP 凭据
- **`CryptoScope.Custom(name)`**：本库未建模的用途

作用域工厂的各段会拒绝空值/纯空白值、超长值、冒号、竖线与控制字符；`Validate` 对调用方手工拼接的整个作用域拒绝空值/纯空白值、竖线、控制字符与超过上限的值，避免不同用途的作用域发生碰撞；作用域总长与单个工厂段长度都有上限（§4.10、§8）。

### 2.2 交换密钥

`CryptoKeyPair.Encapsulate` 把一份全新的 32 字节秘密包装给接收方，裸协议结果不会直接作为载荷密钥使用，而是经过密钥派生后才可用于对称封包。同一对端重复达成的协议结果各自独立。

### 2.3 种子与保险库

`CryptoSeed` 是身份之上的确定性层：由 branch、purpose、id、version 构成的标签配合根密钥派生种子或作用域密钥，因此 Server 身份可以从种子重建，无需存储私钥。`CryptoVault` 以根密钥派生的密钥封装私钥文档，标签参与认证；被移动到其他身份、用途或其他 Server 的封装文档会认证失败而不会被解开。

### 2.4 封包与 blob 格式

- **对称封包（format 1）**：`format(1) | keyVersion(1) | keyId(8) | nonce(12) | ciphertext | tag(16)`；对称密钥由 HKDF-SHA256 以 `{scope}|v{version}` 为 info 派生 40 字节，前 32 字节是 AES-256 密钥，后 8 字节是 `CryptoKeyId`。
- **交换封包（format 2）**：`format(2) | algorithm(1) | recipientKeyId(8) | keyLength(2) | keyMaterial | nonce(12) | ciphertext | tag(16)`；先以接收方公钥算法封装 32 字节随机秘密，再以 HKDF-SHA256 的 `exchange|{algorithm 字节的两位小写十六进制}|{recipientKeyId}` 为 info 派生载荷密钥。
- **认证范围**：两种封包的完整头部都与调用方 AAD 拼接后作为 AES-GCM 关联数据；翻转格式、版本、密钥标识、算法、密文长度或 nonce 都会导致认证失败或对应结构失败，而不是静默换钥。
- **长度与限制**：AAD 最多 4 096 字节；交换封包按接收方公钥算法携带 384 字节 RSA-OAEP 密文或 1 088 字节 ML-KEM-768 密文。
- **可移植 blob**：`CryptoPublicKey`、`CryptoVerificationKey` 与 `CryptoSignature` 的 blob 都以 `algorithm(1) | length(2) | ...` 头部加算法材料构成，解析时严格校验长度与算法。
- **主密钥折叠**：HKDF 输入超过 2 048 字节时，先做 SHA-256 折叠成 32 字节再派生，以兼容 Windows CNG 的输入上限。

---

## 3. 失败分类

每个加密失败都是携带 `Reason` 的 `CryptoException`，调用方按原因分支而不是解析消息。`TryOpen`、`TryVerify` 与 `TryParse` 是不抛异常的入口。

- **`None`**：不是失败；`Try*` 成员成功时报告
- **`NotConfigured`**：环境调用发生在 `Crypto.Configure` 之前，或上下文未配置签名者却要求签名
- **`Disposed`**：上下文、签名密钥或封装密钥在释放后被使用
- **`UnsupportedAlgorithm`**：平台无法运行该算法，或封包声明了本版本未实现的算法
- **`UnsupportedVersion`**：封包或保险库文档声明了本版本未实现的格式版本
- **`AlgorithmMismatch`**：封包从错误入口打开（对称与交换互串），或签名的算法与验证密钥不符
- **`UnknownKey`**：封包声明的密钥版本既非当前也未退役、封包或签名声明了别的密钥、签名者不在信任清单中
- **`MalformedEnvelope`**：封包结构不完整、短于最小结构或在认证标签之前结束
- **`MalformedPublicKey`**：公钥 blob 畸形，或其字节无法构成所声明算法的密钥
- **`MalformedCiphertext`**：包装的密钥素材不符合算法要求、RSA 解密失败、或传输的秘密长度不对
- **`MalformedSignature`**：签名 blob 不可读、裸签名长度不对、或组合 blob 开头不是可读签名
- **`InvalidKeyMaterial`**：形状错误：主密钥/秘密不在 16 – 65 536 字节范围内、种子长度不对、RSA 文档不足恰好 3 072 位
- **`InvalidEncoding`**：交给 `Parse(string)` 成员的文本不是 base64url
- **`AuthenticationFailed`**：认证失败：字节被改动、密钥不对、或关联数据不同
- **`SignatureMismatch`**：签名形状正确但验证不通过
- **`AssociatedDataTooLarge`**：关联数据超过 4 096 字节上限

失败信息从不包含明文。

---

## 4. 公开 Api

- **`Crypto`**
  - 种类：静态类
  - 职责：配置上下文之上的环境门面（§4.6）
- **`CryptoAlgorithms`**
  - 种类：静态类
  - 职责：算法名称与尺寸常量（§4.3）
- **`CryptoContext`**
  - 种类：密封类
  - 职责：主密钥、其密钥、签名者、交换密钥与信任清单（§4.5）
- **`CryptoException`**
  - 种类：密封类
  - 职责：携带 `Reason` 的 `CryptographicException`（§4.2）
- **`CryptoExchangeAlgorithm`**
  - 种类：枚举
  - 职责：ML-KEM-768 / RSA-OAEP-3072（§4.12）
- **`CryptoExtension`**
  - 种类：静态类
  - 职责：流畅扩展与能力查询（§4.21）
- **`CryptoFailureReason`**
  - 种类：枚举
  - 职责：调用失败的原因（§4.1）
- **`CryptoKey`**
  - 种类：密封类
  - 职责：绑定作用域与版本的派生对称密钥（§4.9）
- **`CryptoKeyId`**
  - 种类：只读结构
  - 职责：封包头部携带的密钥标识（§4.7）
- **`CryptoKeyPair`**
  - 种类：密封类
  - 职责：交换身份的私有半部（§4.14）
- **`CryptoProfile`**
  - 种类：密封类
  - 职责：L1 / L2 / L3 档位（§4.4）
- **`CryptoPublicKey`**
  - 种类：密封类
  - 职责：交换身份的可发布半部（§4.13）
- **`CryptoScope`**
  - 种类：静态类
  - 职责：派生密钥所属的命名域（§4.10）
- **`CryptoSecret`**
  - 种类：密封类
  - 职责：在途密钥素材，释放时擦除（§4.8）
- **`CryptoSeed`**
  - 种类：静态类
  - 职责：身份之上的确定性带标签派生（§4.19）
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
  - 职责：base64url 与十六进制形式（§4.11）
- **`CryptoVault`**
  - 种类：静态类
  - 职责：以根密钥封装的私钥文档（§4.20）
- **`CryptoVerificationKey`**
  - 种类：密封类
  - 职责：负责验证的公开半部（§4.17）

### 4.1 CryptoFailureReason

- **`None`**
  - 值：0
  - 含义：调用成功
- **`NotConfigured`**
  - 值：1
  - 含义：没有环境上下文，或未配置签名者
- **`Disposed`**
  - 值：2
  - 含义：上下文或密钥在释放后被使用
- **`UnsupportedAlgorithm`**
  - 值：3
  - 含义：平台无法运行该算法
- **`UnsupportedVersion`**
  - 值：4
  - 含义：未知的封包或保险库格式版本
- **`AlgorithmMismatch`**
  - 值：5
  - 含义：开错封包入口，或签名/密钥算法不符
- **`UnknownKey`**
  - 值：6
  - 含义：版本不允许，或调用方不持有该密钥
- **`MalformedEnvelope`**
  - 值：7
  - 含义：封包结构不完整或短于最小结构
- **`MalformedPublicKey`**
  - 值：8
  - 含义：blob 无法构成所声明算法的密钥
- **`MalformedCiphertext`**
  - 值：9
  - 含义：包装的密钥素材不符或打不开
- **`MalformedSignature`**
  - 值：10
  - 含义：签名 blob 或裸签名畸形
- **`InvalidKeyMaterial`**
  - 值：11
  - 含义：种子、文档或秘密形状错误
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

- **`CryptoException(CryptoFailureReason reason, string message)`**：按原因创建失败
- **`CryptoException(CryptoFailureReason reason, string message, Exception innerException)`**：保留引起它的平台错误
- **`Reason`**：调用失败的原因

### 4.3 CryptoAlgorithms

- **`Payload`**
  - 值：`"AES-256-GCM"`
  - 含义：每个封包使用的载荷密码
- **`Derivation`**
  - 值：`"HKDF-SHA256"`
  - 含义：每个派生密钥与种子经过的派生
- **`SymmetricKeyBytes`**
  - 值：32
  - 含义：AES-256 密钥字节数
- **`NonceBytes`**
  - 值：12
  - 含义：GCM nonce 字节数
- **`TagBytes`**
  - 值：16
  - 含义：GCM 标签字节数
- **`MasterKeyBytes`**
  - 值：32
  - 含义：Server 主密钥字节数（`CryptoSecret.NewMaster`）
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

- **`Classic`**：档位 `L1`——RSA-OAEP-3072 交换 + RSA-PSS-3072 签名；所有受支持平台都能运行
- **`PostQuantumKem`**：档位 `L2`——ML-KEM-768 交换 + RSA-PSS-3072 签名
- **`PostQuantum`**：档位 `L3`——ML-KEM-768 交换 + ML-DSA-65 签名；新上下文的默认
- **`Name`**：`L1`、`L2` 或 `L3`
- **`Exchange` / `Signature`**：该档位使用的算法
- **`Detect(int maxSignatureBytes)`**：返回平台能运行且签名预算足够的最高档位；预算按完整签名 blob 计算，包含 `CryptoSignature.HeaderLength`（11 字节）头部；连 L1（384 + 11 字节）都装不下时抛出 `UnsupportedAlgorithm`
- **`ToString()`**：返回如 `L1 (RSA-OAEP-3072 + RSA-PSS-3072)` 的诊断文本

`Detect` 只回答物理预算问题；档位本身仍是操作员的选择。

### 4.5 CryptoContext

- **`CryptoContext(byte[] masterKey, CryptoProfile? profile = null, byte keyVersion = 1, IEnumerable<byte>? retiredKeyVersions = null)`**：复制主密钥（至少 16 字节）；档位默认 `PostQuantum`；校验平台能运行该档位（`UnsupportedAlgorithm`）
- **`CryptoContext(CryptoSecret masterKey, …)`**：接管秘密的所有权，并在释放时擦除
- **`Profile`、`KeyVersion`**：该上下文的档位与封装版本
- **`SignerId`、`ExchangeKeyId`**：已配置签名者 / 交换密钥的 `CryptoKeyId?`
- **`IsDisposed`**：上下文是否仍可使用
- **`WithSigner(CryptoSigningKey)`、`WithExchangeKey(CryptoKeyPair)`、`WithTrust(CryptoVerificationKey)`**：配置身份与信任清单；前两者接管所有权（信任密钥不可释放）；被替换的签名者或密钥对被释放；同一 `CryptoKeyId` 的信任密钥会替换旧项
- **`ExportMaster()`**：返回主密钥的独立 `CryptoSecret` 副本，调用方拥有并负责释放擦除，用于根节点向已认证从属节点签发；已释放上下文抛出 `CryptoException(Disposed)`
- **`Seal(byte[] plain, string scope = CryptoScope.Global, byte[]? aad = null)`**：以 `KeyVersion` 派生的作用域密钥封装
- **`Open(byte[] envelope, string scope = CryptoScope.Global, byte[]? aad = null)`**：按封包声明的版本打开，前提是该版本为当前或已退役
- **`TryOpen(byte[] envelope, out byte[]? plain, out CryptoFailureReason reason, …)`**：同上，报告原因而不抛异常
- **`SealTo(byte[] plain, CryptoPublicKey recipient, byte[]? aad = null)`**：按对方密钥声明的算法封装到对方的交换密钥
- **`static OpenWith(byte[] envelope, CryptoKeyPair recipient, byte[]? aad = null)`**：打开交换封包；打开它的是密钥对，不是上下文
- **`Sign(byte[] payload)`**：以已配置的签名者签名（未配置时 `NotConfigured`）
- **`Verify(ReadOnlySpan<byte> payload, CryptoSignature signature)`**：先查签名者缓存的验证密钥，再查信任清单
- **`TryVerify(ReadOnlySpan<byte> payload, CryptoSignature signature, out CryptoFailureReason reason)`**：同上，并给出原因
- **`SealAndSign(byte[] plain, …)`**：返回组合了签名与封包的结果，布局为 `signature blob | envelope`
- **`OpenAndVerify(byte[] combined, …)`**：先读取并验证组合结果前端的签名，再解密剩余封包；验证原因原样传出
- **`EncryptColumn(byte[] / string plain, string table, string column)`**：仅按表与列的作用域封装，不绑定行标识；`string` 重载把 UTF-8 明文封装为 base64url 文本，`byte[]` 重载返回二进制封包；需要行绑定时使用带 AAD 的 `Seal`
- **`DecryptColumn(…)`**：对应的打开；`string` 重载接受 base64url 并返回 UTF-8 文本
- **`BlindIndex(string / byte[] value, string table, string column)`**：按盲作用域与当前 `KeyVersion` 派生密钥，对值做 HMAC-SHA256 并返回 64 字符小写十六进制索引；版本轮换时需重算已存储索引
- **`Dispose()`**：擦除主密钥、释放持有的签名者与交换密钥、清空信任清单与所有已缓存的对称密钥槽；重复调用无副作用

上下文按 `(scope, version)` 缓存已派生的对称密钥及 AES-GCM 实例，首次封装/打开时派生，之后复用；缓存只在 `Dispose()` 时清零，大量不同作用域会增加上下文存活期间的内存占用。

### 4.6 Crypto

- **`IsConfigured`**：是否存在环境上下文
- **`PayloadAlgorithm`**：`"AES-256-GCM"`（`CryptoAlgorithms.Payload`）
- **`DerivationAlgorithm`**：`"HKDF-SHA256"`（`CryptoAlgorithms.Derivation`）
- **`Context`**：已配置的上下文；首次 `Configure` 之前为 `NotConfigured`
- **`Configure(CryptoContext context, bool disposePrevious = true)`**：使上下文成为环境上下文；`disposePrevious` 为 `true` 时释放被替换的旧上下文，为 `false` 时保持旧上下文由调用方在在途请求排空后释放；返回该上下文
- **`Configure(byte[] masterKey, CryptoProfile? profile = null, byte keyVersion = 1, IEnumerable<byte>? retiredKeyVersions = null)`**：在主密钥上构建上下文并设为环境上下文
- **`Reset()`**：清空并释放环境上下文

### 4.7 CryptoKeyId

- **`Read(ReadOnlySpan<byte> source)`**：读取前 8 字节作为密钥标识；输入少于 8 字节时抛出 `ArgumentException`
- **`Write(Span<byte> destination)`**：写入 8 字节密钥标识；缓冲区少于 8 字节时抛出 `ArgumentException`
- **`ToText()`**：小写十六进制文本，16 字符
- **`ToString()`**：等同 `ToText()`
- **`Equals`、`==`、`!=`、`GetHashCode`**：按密钥标识字节比较相等性

密钥标识是路由标签而非安全标识：解密与验证永远针对调用方持有的密钥运行，标识匹配只决定先试哪把密钥。

### 4.8 CryptoSecret

- **`MinBytes` = 16、`MaxBytes` = 65 536**：接受的长度
- **`Create(ReadOnlySpan<byte> material)`**：复制素材；越界时 `InvalidKeyMaterial`
- **`NewMaster()`**：全新的 32 字节主密钥
- **`New(int length)`**：指定长度的全新秘密；越界时 `ArgumentOutOfRangeException`
- **`ToKey(string scope, byte version = 1)`**：把秘密变成作用域密钥（§2.1）
- **`ToByteArray()`**：副本；副本由调用方负责擦除
- **`Length`、`IsDisposed`、`Dispose()`**：释放会擦除缓冲；之后使用抛 `ObjectDisposedException`

### 4.9 CryptoKey

- **`Derive(CryptoSecret secret, string scope, byte version = 1)`**：按作用域与版本确定性派生；同样输入，同样密钥
- **`Id`**：此密钥封装的封包所携带的标识
- **`Seal(ReadOnlySpan<byte> plain, ReadOnlySpan<byte> aad = default)`**：封装对称封包
- **`Open(ReadOnlySpan<byte> envelope, ReadOnlySpan<byte> aad = default)`**：对应的打开
- **`ToString()`**：返回 `{密钥标识} v{版本}` 形式的诊断文本
- **`Dispose()`**：擦除密钥素材

派生使用 HKDF-SHA256：以 `{scope}|v{version}` 作为 info，输出 40 字节，前 32 字节为 AES-256 密钥、后 8 字节为 `CryptoKeyId`；输入秘密超过 2 048 字节时先以 SHA-256 折叠为 32 字节。版本同时进入派生与封包；版本 0 被 `ArgumentOutOfRangeException` 拒绝。`CryptoKey.Derive` 本身不缓存，缓存由 `CryptoContext` 负责。

### 4.10 CryptoScope

- **`Global`**：环境默认作用域
- **`Session(string id)`**：会话作用域
- **`Column(string table, string column)`**：列作用域
- **`Blind(string table, string column)`**：盲索引作用域
- **`Otp(string account)`**：OTP 账号作用域
- **`Custom(string name)`**：自定义作用域
- **`Validate(string scope)`**：拒绝空白、竖线、控制字符与超过 512 字符的值
- **`MaxLength` = 512、`MaxSegmentLength` = 128**：上界

工厂段拒绝空值/纯空白值、超长值、冒号、竖线与控制字符；`Validate` 对 `Custom` 等手工拼接的整个作用域拒绝空值/纯空白值、竖线与控制字符，但不拒绝冒号。两个不同的作用域字符串不会派生出同一把密钥。

### 4.11 CryptoText

- **`TryDecode(string? text, Span<byte> destination, out int written)`**：base64url 解码；对任何非 base64url 输入（包括字母表之外的字符）返回 `false`——绝不抛异常
- **`TryDecode(string? text, int maxChars, out byte[] bytes)`**：同上，写入新数组，受 `maxChars` 限制
- **`FromBase64Url(string text)`**：解码；输入为空、仅空白或 null 时抛 `ArgumentException`；非法字符抛 `FormatException`“The text is not base64url.”，超过 65 536 字符抛 `FormatException`
- **`ToBase64Url(ReadOnlySpan<byte> bytes)`**：base64url 文本
- **`ToHex(ReadOnlySpan<byte> bytes)`**：小写十六进制
- **`MaxFormTextChars` = 65 536**：表单字段读取的文本上限

### 4.12 CryptoExchangeAlgorithm

- **`MlKem768`** = 1：单独 ML-KEM-768；宿主支持时具备量子抗性
- **`RsaOaep3072`** = 2：RSA-OAEP-SHA256 over 3 072 位；所有平台都能运行的经典档位

### 4.13 CryptoPublicKey

- **`Algorithm`、`Id`**：算法与封包所声明的标识；`Id` 取 SHA-256(`算法字节 || 公钥材料`) 的前 8 字节
- **`MaxCiphertextBytes`**：该算法产生的密文大小
- **`ToByteArray()`、`TryWriteBytes(Span<byte>, out int)`**：裸密钥字节（ML-KEM 封装密钥或 RSA SubjectPublicKeyInfo）；目标缓冲不足时 `TryWriteBytes` 返回 `false`
- **`ToBlob()`、`TryWriteBlob(Span<byte>, out int)`、`BlobLength`、`HeaderLength` = 3**：自描述 blob，布局为 `algorithm(1) | keyLength(2) | keyMaterial`；缓冲不足时返回 `false`
- **`ToText()`**：blob 的 base64url 形式
- **`Parse(ReadOnlySpan<byte>)`**：读取 blob；已知算法但本宿主无法运行时 `UnsupportedAlgorithm`，畸形时 `MalformedPublicKey`；强制精确长度
- **`TryParse(ReadOnlySpan<byte>, out CryptoPublicKey?)`**：从不抛异常；畸形或不支持时 `false`
- **`Parse(string)` / `TryParse(string?, out …)`**：文本形式；非 base64url 时 `InvalidEncoding` / `false`
- **`Encapsulate(out byte[] ciphertext)`**：把一份新秘密包装给此密钥
- **`ToString()`**：`{Algorithm} {Id} ({bytes} bytes)`

### 4.14 CryptoKeyPair

- **`Generate(CryptoExchangeAlgorithm)`**：生成密钥对；宿主不支持该算法时 `UnsupportedAlgorithm`
- **`Import(CryptoExchangeAlgorithm, ReadOnlySpan<byte> pkcs8)`**：读取 PKCS#8 文档；RSA 文档必须恰好 3 072 位（`InvalidKeyMaterial`）
- **`ImportSeed(ReadOnlySpan<byte> seed)`**：从 64 字节种子重建 ML-KEM-768 密钥对（其他长度为 `InvalidKeyMaterial`，宿主不支持 ML-KEM 时为 `UnsupportedAlgorithm`）
- **`Algorithm`、`Id`、`PublicKey`**：算法、标识与可发布半部；`Id` 与 `PublicKey.Id` 相同
- **`ExportPrivateKey()`**：PKCS#8 DER 副本；副本由调用方负责擦除
- **`static Encapsulate(CryptoPublicKey recipient, out byte[] ciphertext)`**：包装一份新秘密并作为 `CryptoSecret` 返回——使用前先派生
- **`Decapsulate(ReadOnlySpan<byte> ciphertext)`**：恢复秘密；密文长度或形状非法时为 `MalformedCiphertext`；被损坏的密文会在打开交换封包时以 `AuthenticationFailed` 现形
- **`ToString()`**：返回算法与密钥标识的诊断文本
- **`Dispose()`**：擦除 PKCS#8 缓冲；之后使用抛 `ObjectDisposedException`

### 4.15 CryptoSignatureAlgorithm

- **`MlDsa65`** = 1：ML-DSA-65：可由 32 字节种子重建密钥
- **`RsaPss3072`** = 2：RSA-PSS-SHA256 over 3 072 位

### 4.16 CryptoSigningKey

- **`Generate(CryptoSignatureAlgorithm)`、`Import(algorithm, pkcs8)`**：创建或读取密钥；`UnsupportedAlgorithm` / `InvalidKeyMaterial` 照常
- **`ImportSeed(ReadOnlySpan<byte> seed)`**：从 32 字节种子重建 ML-DSA-65 密钥（其他长度为 `InvalidKeyMaterial`，宿主不支持 ML-DSA 时为 `UnsupportedAlgorithm`）
- **`Algorithm`、`Id`**：算法与签名携带的标识；`Id` 由 `算法字节 || SPKI` 的 SHA-256 前 8 字节计算
- **`ExportPrivateKey()`、`ExportSubjectPublicKeyInfo()`**：PKCS#8 与 SPKI 副本
- **`ToVerificationKey()`**：公开半部，用于远端信任清单
- **`Sign(ReadOnlySpan<byte> payload)`**：签名；同一密钥上的并发签名会串行，不同密钥可并行
- **`ToString()`**：返回算法与密钥标识的诊断文本
- **`Dispose()`**：释放原生实例并擦除 PKCS#8 缓冲；之后 `Sign` 抛 `Disposed`

### 4.17 CryptoVerificationKey

- **`Import(CryptoSignatureAlgorithm, ReadOnlySpan<byte> spki)`**：读取公钥；`UnsupportedAlgorithm` / `MalformedPublicKey`
- **`Algorithm`、`Id`**：验证所用算法，以及签名必须声明的标识；`Id` 由 `算法字节 || SPKI` 的 SHA-256 前 8 字节计算
- **`ToBlob()`、`BlobLength`、`HeaderLength` = 3；`ToText()`**：可移植 blob 及其文本形式，布局为 `algorithm(1) | spkiLength(2) | spki`；`TryWriteBlob` 缓冲不足时返回 `false`
- **`Parse(ReadOnlySpan<byte>)`**：严格 blob 读取；已知算法但本宿主无法运行时 `UnsupportedAlgorithm`；其余畸形为 `MalformedPublicKey`
- **`TryParse(ReadOnlySpan<byte> / string? , out …)`**：从不抛异常
- **`Parse(string)`**：非 base64url 时 `InvalidEncoding`
- **`Verify(ReadOnlySpan<byte> payload, CryptoSignature signature)`**：返回 `false` 而不抛异常
- **`TryVerify(payload, signature, out CryptoFailureReason reason)`**：原因：`AlgorithmMismatch`、`UnknownKey`、`MalformedSignature`、`SignatureMismatch`
- **`TryVerify(payload, ReadOnlySpan<byte> signature, out reason)`**：裸字节入口，原因相同
- **`ToString()`**：返回算法与密钥标识的诊断文本

验证可安全并发调用，无需外部加锁。

### 4.18 CryptoSignature

- **`Algorithm`、`KeyId`、`Bytes`**：产生它的算法、密钥标识与裸字节
- **`HeaderLength` = 11、`Length`**：头部长度（`algorithm(1) | length(2) | keyId(8)`）与总长度
- **`ToBlob()`、`TryWriteBlob(Span<byte>, out int)`**：blob，布局为 `algorithm(1) | length(2) | keyId(8) | signature`；缓冲不足时返回 `false`
- **`ToText()`**：base64url
- **`Parse(ReadOnlySpan<byte>)`**：严格：缓冲必须恰好终止在签名结束处，否则 `MalformedSignature`
- **`TryParse(ReadOnlySpan<byte>, out …)`**：严格、不抛异常
- **`TryRead(ReadOnlySpan<byte>, out signature, out int bytesConsumed)`**：从更大缓冲的前端切出签名
- **`Parse(string)` / `TryParse(string?, out …)`**：文本形式；`InvalidEncoding` / `false`
- **`ToString()`**：返回算法、密钥标识与签名长度的诊断文本

### 4.19 CryptoSeed

- **`Label(branch, purpose, id, version = 1)`**：由 branch、purpose、id、version 组成的种子标签，格式为 `homory:v1|{branch}|{purpose}|{id}|v{version}`；各部分拒绝空值/纯空白值、超过 128 字符、竖线与控制字符（内部空格允许）；`version` 必须 ≥ 1，否则 `ArgumentException` / `ArgumentOutOfRangeException`
- **`Derive(ReadOnlySpan<byte> root, string label, int length)`**：按标签确定性派生指定长度字节；根至少 16 字节（`InvalidKeyMaterial`）；长度 16 – 8 160；标签经 `Validate` 后以 UTF-8 作为 HKDF-SHA256 info 使用
- **`MlKemSeed(root, label)` / `MlDsaSeed(root, label)`**：供 `ImportSeed` 使用的 64 字节 / 32 字节种子
- **`MlKemSeedBytes` = 64、`MlDsaSeedBytes` = 32**：种子长度常量
- **`DeriveKey(root, label, scope, version = 1)`**：先派生 32 字节种子，再按给定作用域与版本返回可用的 `CryptoKey`；派生出的临时种子会清零
- **`Validate(string label)`**：拒绝空值/纯空白值、控制字符与超过 512 字符的标签；允许冒号与竖线（需要结构隔离时使用 `Label` 工厂）
- **`MinBytes` = 16、`MaxBytes` = 8 160、`MaxLabelChars` = 512、`MaxPartChars` = 128**：上界

### 4.20 CryptoVault

- **`Wrap(root, label, document)`**：封装私钥文档，以 HKDF-SHA256（info 为 `{label}|vault`）派生 AES-256-GCM 密钥；AAD 使用 UTF-8 编码的 `label`；根不足 16 字节为 `InvalidKeyMaterial`，空文档或空/纯空白标签时 `ArgumentException`
- **`Unwrap(root, label, blob)`**：返回文档；结构不完整为 `MalformedEnvelope`，未知格式版本为 `UnsupportedVersion`，根或标签不对为 `AuthenticationFailed`
- **封包布局**：`format(1) | nonce(12) | ciphertext | tag(16)`；格式字节单独检查，标签作为 AES-GCM AAD 参与认证
- **`OverheadBytes` = 29、`HeaderBytes` = 13**：封包开销与头部长度常量

`Unwrap` 返回的文档由调用方负责导入后擦除。

### 4.21 CryptoExtension

- **`IsSupported(this CryptoExchangeAlgorithm / CryptoSignatureAlgorithm)`**：查询当前平台是否支持该算法；未定义枚举值返回 `false`
- **`MaxCiphertextBytes`、`MaxSignatureBytes`**：算法尺寸；未定义的枚举值抛 `ArgumentOutOfRangeException`
- **`DisplayName()`**：`ML-KEM-768`、`RSA-OAEP-3072`、`ML-DSA-65`、`RSA-PSS-3072`；未知值返回 `Unknown (0x..)`
- **`Seal(this byte[] / string plain, scope = Global, aad = null)`**：环境级封装；字符串入口取 UTF-8 并返回 base64url；字符串 `aad` 按 UTF-8 编码
- **`Open(...)`**：环境级打开；字符串入口返回 UTF-8 文本
- **`SealAndSign` / `OpenAndVerify`**：环境级签名形式
- **`Sign(this byte[] / string)`、`Verify`、`TryVerify`**：环境级签名形式；`TryVerify` 只提供 `byte[]` 重载，没有字符串重载
- **`SealTo(this byte[], CryptoPublicKey, aad = null)`、`OpenWith(this byte[], CryptoKeyPair, aad = null)`**：环境级交换形式
- **`EncryptColumn`、`DecryptColumn`、`BlindIndex`**：环境级列形式
- **`ToBase64Url`、`FromBase64Url`**：二进制 ↔ 文本；`ToBase64Url` 同时提供 `byte[]` 与 `ReadOnlySpan<byte>` 重载
- **`Probe`**：探测当前平台算法能力并缓存结果；平台缺少实现时按不支持处理

---

## 5. 使用指南

### 5.1 配置

```csharp
byte[] masterKey = CryptoSecret.NewMaster().ToByteArray();   // 32 字节，由宿主保管

Crypto.Configure(masterKey, CryptoProfile.PostQuantum);      // 环境级：L3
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

在环境门面下，字符串入口读起来就是它做的事：`"hello".Seal()` 返回 base64url，`envelope.Open()` 返回文本。

### 5.3 签名与信任

```csharp
CryptoSigningKey signingKey = CryptoSigningKey.Generate(profile.Signature);
CryptoVerificationKey publicKey = signingKey.ToVerificationKey();

context.WithSigner(signingKey);                              // 所有权移交给上下文，不要重复释放

CryptoSignature signature = context.Sign(payload);
bool valid = context.Verify(payload, signature);             // 自己的签名者，缓存的验证密钥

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

发送方只需要接收方发布的密钥，算法随封包同行：能打开 ML-KEM 的接收方永远不依赖发送方的档位。

### 5.5 种子与保险库

```csharp
byte[] root = CryptoSecret.NewMaster().ToByteArray();

string label = CryptoSeed.Label("server", "exchange", serverId);
byte[] kemSeed = CryptoSeed.MlKemSeed(root, label);               // 64 字节
using CryptoKeyPair serverIdentity = CryptoKeyPair.ImportSeed(kemSeed);

string signLabel = CryptoSeed.Label("server", "signing", serverId);
using CryptoSigningKey serverSigner = CryptoSigningKey.ImportSeed(CryptoSeed.MlDsaSeed(root, signLabel));

byte[] wrapped = CryptoVault.Wrap(root, signLabel, serverSigner.ExportPrivateKey());
byte[] document = CryptoVault.Unwrap(root, signLabel, wrapped);   // 同一标签，同一根
```

Server 身份可以从种子重建，无需存储任何私钥；保险库列只有按其封装时的标签才能打开。

### 5.6 列与盲索引

```csharp
string stored = context.EncryptColumn("value", "users", "nickname");
string value = context.DecryptColumn(stored, "users", "nickname");

string index = context.BlindIndex("<email>", "users", "email");   // 64 字符小写十六进制 HMAC-SHA256
bool samePerson = index == context.BlindIndex("<email>", "users", "email");
```

盲索引按表与列确定，只服务于等值查找，不服务于其他；它按 `KeyVersion` 计算，版本轮换时必须重算。

### 5.7 档位

```csharp
int budget = 4_096;                                  // 传输允许用于签名的字节数
CryptoProfile tier = CryptoProfile.Detect(budget);   // 具备 ML-KEM 与 ML-DSA 的宿主为 L3，否则更低
```

---

## 6. 并发与生命周期

- **读取上下文**：上下文配置完成后，`Seal`、`Open`、`SealTo`、`Sign`、`Verify`、`BlindIndex` 等全部线程安全，可被任意数量的线程调用
- **重新配置**：与 `WithSigner`、`WithExchangeKey`、`WithTrust` 或 `Dispose` 重叠的调用不在契约之内，可能发现上下文已被释放（`Disposed`）
- **签名**：同一签名密钥上的并发 `Sign` 会串行；不同密钥可并行签名
- **验证与解封装**：一份受信任验证密钥或一个交换密钥对可安全用于并发流量，无需外部加锁
- **派生缓存**：`CryptoContext` 在首次使用某个 `(scope, version)` 时派生对称密钥并缓存密钥槽与 AES-GCM 实例；同一上下文内的并发调用共享缓存，修改作用域或版本会创建新槽
- **所有权**：`WithSigner`、`WithExchangeKey` 与 `CryptoContext(CryptoSecret)` 构造函数接管所有权；被替换的对象被释放；同 ID 的 `WithTrust` 会替换旧信任密钥。`ExportMaster()` 返回的副本归调用方所有并负责释放。`Crypto.Configure` 默认释放被替换的上下文，`disposePrevious: false` 时交由调用方释放；`Reset` 释放环境上下文
- **释放**：已释放的上下文抛 `CryptoException(Disposed)`；已释放的 `CryptoSecret`、`CryptoKey` 或 `CryptoKeyPair` 抛 `ObjectDisposedException`；所有 `Dispose` 都是幂等的

---

## 7. 密钥轮换

上下文以 `KeyVersion` 封装；封包携带它被封装时的版本。

- **打开版本等于 `KeyVersion` 的封包**：接受
- **打开版本在 `retiredKeyVersions` 中的封包**：接受——上下文为该次打开派生那个版本
- **打开两者都不是的版本**：`UnknownKey`
- **用版本 1 的上下文打开版本 2 的封包**：`UnknownKey`（即使版本 2 “更新”）
- **封装始终使用 `KeyVersion`**：新数据永远不会落在旧版本上

构造函数规则：版本从 1 开始（0 为 `ArgumentOutOfRangeException`）；退役版本不能为 0，也不能等于当前版本（`ArgumentException`）。轮换意味着：提高 `KeyVersion`，把旧版本列入退役，并重算盲索引——已存储的封包保持可读，已存储的索引本身不会随轮换存活。已有上下文已经缓存的旧版本密钥槽不会因为配置变化自动失效，需要释放旧上下文并重建。

---

## 8. 限制

- **主密钥**：至少 16 字节；`NewMaster` 为 32；上下文不直接导出主密钥字节，仅可通过受控的 `ExportMaster()` 取得由调用方负责擦除的副本，用于向已认证从属节点签发；超过 2 048 字节的主密钥或 HKDF 输入会先做 SHA-256 折叠
- **秘密**：16 – 65 536 字节（`CryptoSecret.MinBytes` / `MaxBytes`）
- **作用域**：≤ 512 字符；工厂段 ≤ 128；工厂段拒绝空值/纯空白值、冒号、竖线与控制字符，`Validate` 拒绝空值/纯空白值、竖线与控制字符
- **派生缓存**：上下文按不同的 `(scope, version)` 保留派生槽直到释放，作用域数量没有硬上限，需避免为不受信任输入创建无界作用域
- **AAD**：≤ 4 096 字节（超出抛出 `CryptoException(AssociatedDataTooLarge)`）；超过上限的错误在封包构造前检查
- **表单文本**：每次解码 ≤ 65 536 字符
- **种子**：根 ≥ 16 字节；派生输出 16 – 8 160 字节；ML-KEM 种子恰好 64，ML-DSA 种子恰好 32
- **标签**：≤ 512 字符，每部分 ≤ 128；拒绝控制字符；部分不能含竖线
- **RSA**：导入时恰好 3 072 位
- **算法与封包**：算法尺寸与名称见 `CryptoAlgorithms`；封包与 blob 解析严格校验结构、长度与算法一致性
- **保险库文档**：非空
