---
title: "Homory.Security"
locale: en-US
namespace: Homory.Security
order: 110
summary: "The Homory.Security namespace provides cryptographic primitives based on AES-256-GCM, HKDF-SHA256, RSA/ML-KEM and RSA/ML-DSA, plus OTP and sealed seed storage built on `CryptoContext`."
---
# Homory.Security

Homory.Security organizes symmetric encryption, key exchange, signatures, deterministic seeds and a private-key vault around `CryptoContext`, then builds TOTP/HOTP and sealed one-time-password storage on top of it.

- [Crypto](/en-US/Homory.Security/Crypto/): AES-256-GCM envelopes, HKDF-SHA256 derivation, RSA-OAEP-3072 or ML-KEM-768 key exchange, RSA-PSS-3072 or ML-DSA-65 signatures, deterministic seed derivation and a private-key vault, in three capability tiers.
- [Otp](/en-US/Homory.Security/Otp/): RFC 4226 HOTP and RFC 6238 TOTP (HMAC-SHA1, SHA256, SHA384 and SHA512), Base32 seeds, otpauth provisioning URIs, replay protection, and sealed seed storage, delivery and signing built on `CryptoContext`.

## Public types

- **Cryptographic core**: `Crypto`, `CryptoContext`, `CryptoProfile`, `CryptoAlgorithms`, `CryptoExtension`, `CryptoException`, `CryptoFailureReason`
- **Symmetric keys**: `CryptoKey`, `CryptoKeyId`, `CryptoSecret`, `CryptoScope`, `CryptoText`
- **Key exchange**: `CryptoExchangeAlgorithm`, `CryptoPublicKey`, `CryptoKeyPair`
- **Signatures**: `CryptoSignatureAlgorithm`, `CryptoSigningKey`, `CryptoVerificationKey`, `CryptoSignature`
- **Seeds and vault**: `CryptoSeed`, `CryptoVault`
- **OTP**: `Hotp`, `Totp`, `OtpProfile`, `OtpKind`, `OtpAlgorithm`, `OtpCode`, `OtpSecret`, `OtpBase32`, `OtpUri`, `OtpReplayGuard`, `OtpCrypto`, `OtpExtension`, `OtpException`, `OtpFailureReason`
