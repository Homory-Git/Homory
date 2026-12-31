---
title: "Homory.Security"
locale: zh-Hans-CN
namespace: Homory.Security
order: 110
summary: "Homory.Security 命名空间提供基于 AES-256-GCM、HKDF-SHA256、RSA/ML-KEM 与 RSA/ML-DSA 的密码学原语，以及基于 `CryptoContext` 的 OTP 与种子密封存储。"
---
# Homory.Security

Homory.Security 围绕 `CryptoContext` 组织对称加密、密钥交换、签名、确定性种子派生和私钥保险库，并在其上提供 TOTP/HOTP 以及一次性密码种子的密封存储。

- [Crypto](/zh-Hans-CN/Homory.Security/Crypto/)：提供 AES-256-GCM 封包、HKDF-SHA256 派生、RSA-OAEP-3072 或 ML-KEM-768 密钥交换、RSA-PSS-3072 或 ML-DSA-65 签名、确定性种子派生与私钥保险库，共三个能力档位。
- [Otp](/zh-Hans-CN/Homory.Security/Otp/)：提供 RFC 4226 HOTP 与 RFC 6238 TOTP（HMAC-SHA1、SHA256、SHA384、SHA512）、Base32 种子、otpauth 配置 URI、重放保护，以及基于 `CryptoContext` 的种子密封、投递与签名。

## 公共类型

- **加密核心**：`Crypto`、`CryptoContext`、`CryptoProfile`、`CryptoAlgorithms`、`CryptoExtension`、`CryptoException`、`CryptoFailureReason`
- **对称与密钥**：`CryptoKey`、`CryptoKeyId`、`CryptoSecret`、`CryptoScope`、`CryptoText`
- **密钥交换**：`CryptoExchangeAlgorithm`、`CryptoPublicKey`、`CryptoKeyPair`
- **签名**：`CryptoSignatureAlgorithm`、`CryptoSigningKey`、`CryptoVerificationKey`、`CryptoSignature`
- **种子与保险库**：`CryptoSeed`、`CryptoVault`
- **OTP**：`Hotp`、`Totp`、`OtpProfile`、`OtpKind`、`OtpAlgorithm`、`OtpCode`、`OtpSecret`、`OtpBase32`、`OtpUri`、`OtpReplayGuard`、`OtpCrypto`、`OtpExtension`、`OtpException`、`OtpFailureReason`
