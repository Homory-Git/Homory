---
title: "Homory.Security/Crypto"
locale: en-US
namespace: Homory.Security.Crypto
order: 100
summary: "`Crypto` is the encryption core of Homory.Security: it seals payloads in AES-256-GCM envelopes under keys isolated by scope and key version, exchanges one-time keys with RSA-OAEP-3072 or ML-KEM-768, signs with RSA-PSS-3072 or ML-DSA-65, and supports label-based deterministic seed derivation and private key document wrapping. The classic tier uses RSA-3072 and the post-quantum tier uses the .NET BCL ML-KEM / ML-DSA pair. This document describes the public Api and usage."
---
# Crypto

`Crypto` is the encryption core of Homory.Security: it seals payloads in AES-256-GCM envelopes under keys isolated by scope and key version, exchanges one-time keys with RSA-OAEP-3072 or ML-KEM-768, signs with RSA-PSS-3072 or ML-DSA-65, and supports label-based deterministic seed derivation and private key document wrapping. The classic tier uses RSA-3072 and the post-quantum tier uses the .NET BCL ML-KEM / ML-DSA pair. This document describes the public Api and usage.

---

## 1. Overview

- **Namespace**: `Homory.Security`
- **Public `Crypto*` types**: 21 (§4)
- **Payload cipher**: AES-256-GCM
- **Key derivation**: Deterministic per scope and key version; different scopes and versions are isolated
- **Key exchange**: ML-KEM-768 or RSA-OAEP-SHA256 over 3,072 bits
- **Signing**: ML-DSA-65 or RSA-PSS-SHA256 over 3,072 bits
- **Profiles**: L1 classic, L2 post-quantum KEM, L3 full post-quantum (default)
- **Envelope forms**: Symmetric envelopes and exchange envelopes; the envelope header self-describes algorithm, key version and key id
- **Failure taxonomy**: All failures report through `CryptoException.Reason`; `Try*` entry points never throw

---

## 2. Keys, Scopes and Seed Conventions

### 2.1 Symmetric Keys and Scopes

Each symmetric key is bound to a scope and key version: the same secret, scope and version always derive the same key, while different scopes or versions are isolated. `CryptoContext` caches derived symmetric key slots per `(scope, version)` and reuses AES-GCM instances until the context is disposed. Rotation therefore uses a higher `KeyVersion` plus the retired-version list; revoking a leaked key requires disposing the context and replacing the master key.

- **`CryptoScope.Global`**: Default scope for ambient `Seal()`
- **`CryptoScope.Session(id)`**: Session traffic for a single entity
- **`CryptoScope.Column(table, column)`**: Stored values in one column
- **`CryptoScope.Blind(table, column)`**: Deterministic index behind a column
- **`CryptoScope.Otp(account)`**: OTP credentials for a single account
- **`CryptoScope.Custom(name)`**: Uses not modeled by this library

Each scope factory segment rejects null/whitespace-only values, overlong values, colons, vertical bars and control characters; `Validate` rejects null/whitespace-only values, vertical bars, control characters and values above the limit for hand-assembled scopes; total scope length and individual factory segment length are bounded (§4.10, §8).

### 2.2 Exchange Keys

`CryptoKeyPair.Encapsulate` wraps a fresh 32-byte secret for a recipient. Raw protocol output is never used directly as a payload key; it goes through key derivation before symmetric sealing. Repeated agreements with the same peer are independent.

### 2.3 Seeds and Vault

`CryptoSeed` is a deterministic layer above identities: a label composed of branch, purpose, id and version together with a root key derives seeds or scoped keys, so server identities can be rebuilt from seeds without storing private keys. `CryptoVault` wraps private key documents with a key derived from the root while authenticating the label; a wrapped document moved to another identity, purpose or server fails authentication rather than opening.

### 2.4 Envelope and Blob Formats

- **Symmetric envelope (format 1)**: `format(1) | keyVersion(1) | keyId(8) | nonce(12) | ciphertext | tag(16)`; the symmetric key is 40 bytes of HKDF-SHA256 output with `{scope}|v{version}` as info, where the first 32 bytes are the AES-256 key and the last 8 bytes are the `CryptoKeyId`.
- **Exchange envelope (format 2)**: `format(2) | algorithm(1) | recipientKeyId(8) | keyLength(2) | keyMaterial | nonce(12) | ciphertext | tag(16)`; a fresh 32-byte secret is encapsulated to the recipient's algorithm first, then the payload key is derived by HKDF-SHA256 with `exchange|{two lowercase hex digits of the algorithm byte}|{recipientKeyId}` as info.
- **Authenticated scope**: the complete header of either format is concatenated with caller AAD and authenticated as AES-GCM associated data; flipping the format, version, key identifier, algorithm, ciphertext length or nonce fails authentication or structural validation rather than silently selecting another key.
- **Sizes and limits**: AAD is at most 4,096 bytes; an exchange envelope carries 384 bytes of RSA-OAEP ciphertext or 1,088 bytes of ML-KEM-768 ciphertext depending on the recipient key algorithm.
- **Portable blobs**: `CryptoPublicKey`, `CryptoVerificationKey` and `CryptoSignature` blobs all use an `algorithm(1) | length(2) | ...` header followed by algorithm material, and parsing strictly checks lengths and algorithms.
- **Master folding**: HKDF inputs longer than 2,048 bytes are first folded to 32 bytes through SHA-256, matching the Windows CNG input limit.

---

## 3. Failure Taxonomy

Every cryptographic failure is a `CryptoException` carrying `Reason`, so callers branch on reasons instead of parsing messages. `TryOpen`, `TryVerify` and `TryParse` are non-throwing entry points.

- **`None`**: Not a failure; reported by `Try*` members on success
- **`NotConfigured`**: Ambient call before `Crypto.Configure`, or signing requested without a configured signer
- **`Disposed`**: Context, signing key or exchange key used after disposal
- **`UnsupportedAlgorithm`**: The platform cannot run the algorithm, or an envelope declares an algorithm unimplemented by this version
- **`UnsupportedVersion`**: An envelope or vault document declares a format version unimplemented by this version
- **`AlgorithmMismatch`**: An envelope is opened through the wrong door (symmetric vs exchange), or a signature algorithm does not match the verification key
- **`UnknownKey`**: Envelope key version is neither current nor retired, the envelope or signature declares another key, or the signer is not in the trust list
- **`MalformedEnvelope`**: Envelope is structurally incomplete, shorter than the minimum, or ends before the authentication tag
- **`MalformedPublicKey`**: Public key blob is malformed or its bytes do not form a key for the declared algorithm
- **`MalformedCiphertext`**: Wrapped key material does not match the algorithm, RSA decryption fails, or the transported secret length is wrong
- **`MalformedSignature`**: Signature blob is unreadable, raw signature length is wrong, or the combined blob does not begin with a readable signature
- **`InvalidKeyMaterial`**: Wrong shape: master key/secret outside 16 – 65,536 bytes, wrong seed length, or RSA document not exactly 3,072 bits
- **`InvalidEncoding`**: Text passed to `Parse(string)` members is not base64url
- **`AuthenticationFailed`**: Authentication failed: bytes modified, wrong key, or different associated data
- **`SignatureMismatch`**: Signature has a valid shape but fails verification
- **`AssociatedDataTooLarge`**: Associated data exceeds the 4,096-byte limit

Failure information never contains plaintext.

---

## 4. Public Api

- **`Crypto`**
  - Kind: Static class
  - Responsibility: Ambient facade over a configured context (§4.6)
- **`CryptoAlgorithms`**
  - Kind: Static class
  - Responsibility: Algorithm names and size constants (§4.3)
- **`CryptoContext`**
  - Kind: Sealed class
  - Responsibility: Master key, its keys, signer, exchange key and trust list (§4.5)
- **`CryptoException`**
  - Kind: Sealed class
  - Responsibility: `CryptographicException` carrying `Reason` (§4.2)
- **`CryptoExchangeAlgorithm`**
  - Kind: Enum
  - Responsibility: ML-KEM-768 / RSA-OAEP-3072 (§4.12)
- **`CryptoExtension`**
  - Kind: Static class
  - Responsibility: Fluent extensions and capability queries (§4.21)
- **`CryptoFailureReason`**
  - Kind: Enum
  - Responsibility: Reason a call failed (§4.1)
- **`CryptoKey`**
  - Kind: Sealed class
  - Responsibility: Derived symmetric key bound to a scope and version (§4.9)
- **`CryptoKeyId`**
  - Kind: Read-only struct
  - Responsibility: Key identifier carried in envelope headers (§4.7)
- **`CryptoKeyPair`**
  - Kind: Sealed class
  - Responsibility: Private half of an exchange identity (§4.14)
- **`CryptoProfile`**
  - Kind: Sealed class
  - Responsibility: L1 / L2 / L3 tiers (§4.4)
- **`CryptoPublicKey`**
  - Kind: Sealed class
  - Responsibility: Publishable half of an exchange identity (§4.13)
- **`CryptoScope`**
  - Kind: Static class
  - Responsibility: Named domain a derived key belongs to (§4.10)
- **`CryptoSecret`**
  - Kind: Sealed class
  - Responsibility: In-transit key material, erased on dispose (§4.8)
- **`CryptoSeed`**
  - Kind: Static class
  - Responsibility: Deterministic labeled derivation above identities (§4.19)
- **`CryptoSignature`**
  - Kind: Sealed class
  - Responsibility: Signature in transit (§4.18)
- **`CryptoSignatureAlgorithm`**
  - Kind: Enum
  - Responsibility: ML-DSA-65 / RSA-PSS-3072 (§4.15)
- **`CryptoSigningKey`**
  - Kind: Sealed class
  - Responsibility: Private signing identity (§4.16)
- **`CryptoText`**
  - Kind: Static class
  - Responsibility: base64url and hex forms (§4.11)
- **`CryptoVault`**
  - Kind: Static class
  - Responsibility: Private key document wrapped under a root key (§4.20)
- **`CryptoVerificationKey`**
  - Kind: Sealed class
  - Responsibility: Public half responsible for verification (§4.17)

### 4.1 CryptoFailureReason

- **`None`**
  - Value: 0
  - Meaning: Call succeeded
- **`NotConfigured`**
  - Value: 1
  - Meaning: No ambient context, or no configured signer
- **`Disposed`**
  - Value: 2
  - Meaning: Context or key used after disposal
- **`UnsupportedAlgorithm`**
  - Value: 3
  - Meaning: Platform cannot run the algorithm
- **`UnsupportedVersion`**
  - Value: 4
  - Meaning: Unknown envelope or vault format version
- **`AlgorithmMismatch`**
  - Value: 5
  - Meaning: Wrong envelope entry point, or signature/key algorithm mismatch
- **`UnknownKey`**
  - Value: 6
  - Meaning: Version not allowed, or caller does not hold the key
- **`MalformedEnvelope`**
  - Value: 7
  - Meaning: Envelope structurally incomplete or shorter than the minimum
- **`MalformedPublicKey`**
  - Value: 8
  - Meaning: Blob does not form a key for the declared algorithm
- **`MalformedCiphertext`**
  - Value: 9
  - Meaning: Wrapped key material mismatched or unopenable
- **`MalformedSignature`**
  - Value: 10
  - Meaning: Signature blob or raw signature malformed
- **`InvalidKeyMaterial`**
  - Value: 11
  - Meaning: Seed, document or secret has the wrong shape
- **`InvalidEncoding`**
  - Value: 12
  - Meaning: Text is not base64url
- **`AuthenticationFailed`**
  - Value: 13
  - Meaning: Authentication failed
- **`SignatureMismatch`**
  - Value: 14
  - Meaning: Signature verification failed
- **`AssociatedDataTooLarge`**
  - Value: 15
  - Meaning: Associated data exceeds the limit

### 4.2 CryptoException

- **`CryptoException(CryptoFailureReason reason, string message)`**: Creates a failure with a reason
- **`CryptoException(CryptoFailureReason reason, string message, Exception innerException)`**: Preserves the underlying platform error
- **`Reason`**: Reason the call failed

### 4.3 CryptoAlgorithms

- **`Payload`**
  - Value: `"AES-256-GCM"`
  - Meaning: Payload cipher used by every envelope
- **`Derivation`**
  - Value: `"HKDF-SHA256"`
  - Meaning: Derivation used for derived keys and seeds
- **`SymmetricKeyBytes`**
  - Value: 32
  - Meaning: AES-256 key bytes
- **`NonceBytes`**
  - Value: 12
  - Meaning: GCM nonce bytes
- **`TagBytes`**
  - Value: 16
  - Meaning: GCM tag bytes
- **`MasterKeyBytes`**
  - Value: 32
  - Meaning: Server master key bytes (`CryptoSecret.NewMaster`)
- **`KeyIdBytes`**
  - Value: 8
  - Meaning: Key identifier bytes
- **`ExchangeSecretBytes`**
  - Value: 32
  - Meaning: One-time secret bytes carried by one exchange
- **`RsaKeyBits`**
  - Value: 3,072
  - Meaning: RSA exchange or signing key bits
- **`RsaSignatureBytes`**
  - Value: 384
  - Meaning: RSA-PSS-3072 signature bytes
- **`RsaCiphertextBytes`**
  - Value: 384
  - Meaning: RSA-OAEP-3072 ciphertext bytes
- **`MlKemCiphertextBytes`**
  - Value: 1,088
  - Meaning: ML-KEM-768 ciphertext bytes (from platform)
- **`MlKemEncapsulationKeyBytes`**
  - Value: 1,184
  - Meaning: ML-KEM-768 encapsulation key bytes
- **`MlKemSeedBytes`**
  - Value: 64
  - Meaning: ML-KEM private seed bytes
- **`MlDsaSignatureBytes`**
  - Value: 3,309
  - Meaning: ML-DSA-65 signature bytes
- **`MlDsaSeedBytes`**
  - Value: 32
  - Meaning: ML-DSA private seed bytes

### 4.4 CryptoProfile

- **`Classic`**: Tier `L1`: RSA-OAEP-3072 exchange + RSA-PSS-3072 signing; runs on all supported platforms
- **`PostQuantumKem`**: Tier `L2`: ML-KEM-768 exchange + RSA-PSS-3072 signing
- **`PostQuantum`**: Tier `L3`: ML-KEM-768 exchange + ML-DSA-65 signing; default for new contexts
- **`Name`**: `L1`, `L2` or `L3`
- **`Exchange` / `Signature`**: Algorithms used by the tier
- **`Detect(int maxSignatureBytes)`**: Returns the highest tier the platform can run that fits within the signature budget; the budget counts the complete signature blob including the `CryptoSignature.HeaderLength` (11-byte) header; throws `UnsupportedAlgorithm` if even L1 (384 + 11 bytes) does not fit
- **`ToString()`**: Returns diagnostic text such as `L1 (RSA-OAEP-3072 + RSA-PSS-3072)`

`Detect` only answers the physical budget question; the tier remains an operator choice.

### 4.5 CryptoContext

- **`CryptoContext(byte[] masterKey, CryptoProfile? profile = null, byte keyVersion = 1, IEnumerable<byte>? retiredKeyVersions = null)`**: Copies the master key (at least 16 bytes); default profile `PostQuantum`; validates platform support for the tier (`UnsupportedAlgorithm`)
- **`CryptoContext(CryptoSecret masterKey, …)`**: Takes ownership of the secret and erases it on dispose
- **`Profile`, `KeyVersion`**: Profile and envelope version of this context
- **`SignerId`, `ExchangeKeyId`**: `CryptoKeyId?` of the configured signer / exchange key
- **`IsDisposed`**: Whether the context is still usable
- **`WithSigner(CryptoSigningKey)`, `WithExchangeKey(CryptoKeyPair)`, `WithTrust(CryptoVerificationKey)`**: Configure identity and trust list; the first two take ownership (trust keys are not disposed); replaced signers or key pairs are disposed; a trust key with the same `CryptoKeyId` replaces the previous entry
- **`ExportMaster()`**: Returns an independent `CryptoSecret` copy of the master key owned and erased by the caller, for a root node to issue to an authenticated subsidiary node; a disposed context throws `CryptoException(Disposed)`
- **`Seal(byte[] plain, string scope = CryptoScope.Global, byte[]? aad = null)`**: Seals with a scope key derived at `KeyVersion`
- **`Open(byte[] envelope, string scope = CryptoScope.Global, byte[]? aad = null)`**: Opens using the envelope's declared version when it is current or retired
- **`TryOpen(byte[] envelope, out byte[]? plain, out CryptoFailureReason reason, …)`**: Same, reporting reasons without throwing
- **`SealTo(byte[] plain, CryptoPublicKey recipient, byte[]? aad = null)`**: Seals to the recipient's exchange key using the algorithm declared by that key
- **`static OpenWith(byte[] envelope, CryptoKeyPair recipient, byte[]? aad = null)`**: Opens an exchange envelope; the key pair, not a context, opens it
- **`Sign(byte[] payload)`**: Signs with the configured signer (`NotConfigured` when absent)
- **`Verify(ReadOnlySpan<byte> payload, CryptoSignature signature)`**: Checks the signer's cached verification key first, then the trust list
- **`TryVerify(ReadOnlySpan<byte> payload, CryptoSignature signature, out CryptoFailureReason reason)`**: Same, with a reason
- **`SealAndSign(byte[] plain, …)`**: Returns a combined result in the layout `signature blob | envelope`
- **`OpenAndVerify(byte[] combined, …)`**: Reads and verifies the leading signature in the combined result before decrypting the remaining envelope; verification reasons pass through
- **`EncryptColumn(byte[] / string plain, string table, string column)`**: Seals with a table and column scope only, without row identity; the `string` overload seals UTF-8 plaintext and returns base64url text, while the `byte[]` overload returns a binary envelope; use `Seal` with AAD for row binding
- **`DecryptColumn(…)`**: Corresponding open; the `string` overload accepts base64url and returns UTF-8 text
- **`BlindIndex(string / byte[] value, string table, string column)`**: Derives under the blind scope at the current `KeyVersion`, computes HMAC-SHA256 over the value and returns a 64-character lowercase hex index; stored indexes must be recomputed on version rotation
- **`Dispose()`**: Erases the master key, disposes owned signer and exchange key, clears the trust list and all cached symmetric key slots; idempotent

The context caches derived symmetric keys and AES-GCM instances per `(scope, version)` on first seal/open and reuses them until `Dispose()`; many distinct scopes increase memory held for the context lifetime.

### 4.6 Crypto

- **`IsConfigured`**: Whether an ambient context exists
- **`PayloadAlgorithm`**: `"AES-256-GCM"` (`CryptoAlgorithms.Payload`)
- **`DerivationAlgorithm`**: `"HKDF-SHA256"` (`CryptoAlgorithms.Derivation`)
- **`Context`**: Configured context; `NotConfigured` before the first `Configure`
- **`Configure(CryptoContext context, bool disposePrevious = true)`**: Makes the context ambient; when `disposePrevious` is `true` the replaced context is disposed, and when `false` the caller keeps ownership and disposes it after in-flight work drains; returns the context
- **`Configure(byte[] masterKey, CryptoProfile? profile = null, byte keyVersion = 1, IEnumerable<byte>? retiredKeyVersions = null)`**: Builds a context from the master key and makes it ambient
- **`Reset()`**: Clears and disposes the ambient context

### 4.7 CryptoKeyId

- **`Read(ReadOnlySpan<byte> source)`**: Reads the first 8 bytes as the key identifier; throws `ArgumentException` when fewer than 8 bytes are given
- **`Write(Span<byte> destination)`**: Writes the 8-byte key identifier; throws `ArgumentException` when the buffer has fewer than 8 bytes
- **`ToText()`**: Lowercase hex text, 16 characters
- **`ToString()`**: Same as `ToText()`
- **`Equals`, `==`, `!=`, `GetHashCode`**: Equality over key identifier bytes

The key identifier is a routing tag, not a security identifier: decryption and verification always run against the key held by the caller, and an id match only decides which key to try first.

### 4.8 CryptoSecret

- **`MinBytes` = 16, `MaxBytes` = 65,536**: Accepted lengths
- **`Create(ReadOnlySpan<byte> material)`**: Copies material; out of range gives `InvalidKeyMaterial`
- **`NewMaster()`**: Fresh 32-byte master key
- **`New(int length)`**: Fresh secret of the given length; out of range gives `ArgumentOutOfRangeException`
- **`ToKey(string scope, byte version = 1)`**: Turns the secret into a scope key (§2.1)
- **`ToByteArray()`**: Copy; caller is responsible for erasing it
- **`Length`, `IsDisposed`, `Dispose()`**: Disposal erases the buffer; use afterwards throws `ObjectDisposedException`

### 4.9 CryptoKey

- **`Derive(CryptoSecret secret, string scope, byte version = 1)`**: Deterministic derivation by scope and version; same input, same key
- **`Id`**: Identifier carried by envelopes sealed with this key
- **`Seal(ReadOnlySpan<byte> plain, ReadOnlySpan<byte> aad = default)`**: Seals a symmetric envelope
- **`Open(ReadOnlySpan<byte> envelope, ReadOnlySpan<byte> aad = default)`**: Corresponding open
- **`ToString()`**: Returns diagnostic text in the form `{key identifier} v{version}`
- **`Dispose()`**: Erases key material

Derivation uses HKDF-SHA256 with `{scope}|v{version}` as info, producing 40 bytes: the first 32 bytes are the AES-256 key and the last 8 bytes are the `CryptoKeyId`; input secrets longer than 2,048 bytes are first folded to 32 bytes through SHA-256. The version participates in both derivation and envelope; version 0 is rejected with `ArgumentOutOfRangeException`. `CryptoKey.Derive` itself does not cache; `CryptoContext` owns caching.

### 4.10 CryptoScope

- **`Global`**: Default ambient scope
- **`Session(string id)`**: Session scope
- **`Column(string table, string column)`**: Column scope
- **`Blind(string table, string column)`**: Blind index scope
- **`Otp(string account)`**: OTP account scope
- **`Custom(string name)`**: Custom scope
- **`Validate(string scope)`**: Rejects null/whitespace-only values, vertical bars, control characters and values longer than 512 characters
- **`MaxLength` = 512, `MaxSegmentLength` = 128**: Upper bounds

Factory segments reject null/whitespace-only values, overlong values, colons, vertical bars and control characters; `Validate` rejects null/whitespace-only values, vertical bars and control characters for hand-assembled scopes such as `Custom`, but does not reject colons. Two different scope strings derive different keys.

### 4.11 CryptoText

- **`TryDecode(string? text, Span<byte> destination, out int written)`**: base64url decode; returns `false` for any non-base64url input (including characters outside the alphabet), never throws
- **`TryDecode(string? text, int maxChars, out byte[] bytes)`**: Same, writing a new array bounded by `maxChars`
- **`FromBase64Url(string text)`**: Decodes; null, empty or whitespace-only input throws `ArgumentException`; invalid characters throw `FormatException` "The text is not base64url.", and more than 65,536 characters throw `FormatException`
- **`ToBase64Url(ReadOnlySpan<byte> bytes)`**: base64url text
- **`ToHex(ReadOnlySpan<byte> bytes)`**: Lowercase hex
- **`MaxFormTextChars` = 65,536**: Text limit for form field reads

### 4.12 CryptoExchangeAlgorithm

- **`MlKem768`** = 1: ML-KEM-768 alone; quantum-resistant where the host supports it
- **`RsaOaep3072`** = 2: RSA-OAEP-SHA256 over 3,072 bits; classic tier that runs on all platforms

### 4.13 CryptoPublicKey

- **`Algorithm`, `Id`**: Algorithm and identifier declared in envelopes; `Id` is the first 8 bytes of SHA-256(`algorithm byte || public key material`)
- **`MaxCiphertextBytes`**: Ciphertext size produced by the algorithm
- **`ToByteArray()`, `TryWriteBytes(Span<byte>, out int)`**: Raw key bytes (ML-KEM encapsulation key or RSA SubjectPublicKeyInfo); `TryWriteBytes` returns `false` when the destination is too small
- **`ToBlob()`, `TryWriteBlob(Span<byte>, out int)`, `BlobLength`, `HeaderLength` = 3**: Self-describing blob in the layout `algorithm(1) | keyLength(2) | keyMaterial`; returns `false` when the destination is too small
- **`ToText()`**: base64url form of the blob
- **`Parse(ReadOnlySpan<byte>)`**: Reads a blob; `UnsupportedAlgorithm` for a known algorithm this host cannot run, `MalformedPublicKey` for malformed input; exact length enforced
- **`TryParse(ReadOnlySpan<byte>, out CryptoPublicKey?)`**: Never throws; `false` for malformed or unsupported input
- **`Parse(string)` / `TryParse(string?, out …)`**: Text form; `InvalidEncoding` / `false` for non-base64url
- **`Encapsulate(out byte[] ciphertext)`**: Wraps a new secret for this key
- **`ToString()`**: `{Algorithm} {Id} ({bytes} bytes)`

### 4.14 CryptoKeyPair

- **`Generate(CryptoExchangeAlgorithm)`**: Generates a key pair; `UnsupportedAlgorithm` when the host does not support the algorithm
- **`Import(CryptoExchangeAlgorithm, ReadOnlySpan<byte> pkcs8)`**: Reads a PKCS#8 document; RSA documents must be exactly 3,072 bits (`InvalidKeyMaterial`)
- **`ImportSeed(ReadOnlySpan<byte> seed)`**: Rebuilds an ML-KEM-768 key pair from a 64-byte seed (other lengths give `InvalidKeyMaterial`; hosts without ML-KEM give `UnsupportedAlgorithm`)
- **`Algorithm`, `Id`, `PublicKey`**: Algorithm, identifier and publishable half; `Id` equals `PublicKey.Id`
- **`ExportPrivateKey()`**: PKCS#8 DER copy; caller is responsible for erasing it
- **`static Encapsulate(CryptoPublicKey recipient, out byte[] ciphertext)`**: Wraps a new secret returned as `CryptoSecret`; derive before use
- **`Decapsulate(ReadOnlySpan<byte> ciphertext)`**: Recovers the secret; invalid ciphertext length or shape gives `MalformedCiphertext`; corrupted ciphertext surfaces as `AuthenticationFailed` when opening the exchange envelope
- **`ToString()`**: Returns diagnostic text with the algorithm and key identifier
- **`Dispose()`**: Erases the PKCS#8 buffer; use afterwards throws `ObjectDisposedException`

### 4.15 CryptoSignatureAlgorithm

- **`MlDsa65`** = 1: ML-DSA-65: key can be rebuilt from a 32-byte seed
- **`RsaPss3072`** = 2: RSA-PSS-SHA256 over 3,072 bits

### 4.16 CryptoSigningKey

- **`Generate(CryptoSignatureAlgorithm)`, `Import(algorithm, pkcs8)`**: Creates or reads a key; `UnsupportedAlgorithm` / `InvalidKeyMaterial` as usual
- **`ImportSeed(ReadOnlySpan<byte> seed)`**: Rebuilds an ML-DSA-65 key from a 32-byte seed (other lengths give `InvalidKeyMaterial`; hosts without ML-DSA give `UnsupportedAlgorithm`)
- **`Algorithm`, `Id`**: Algorithm and identifier carried by signatures; `Id` is the first 8 bytes of SHA-256(`algorithm byte || SPKI`)
- **`ExportPrivateKey()`, `ExportSubjectPublicKeyInfo()`**: PKCS#8 and SPKI copies
- **`ToVerificationKey()`**: Public half for remote trust lists
- **`Sign(ReadOnlySpan<byte> payload)`**: Signs; concurrent signing on the same key is serialized, different keys can sign in parallel
- **`ToString()`**: Returns diagnostic text with the algorithm and key identifier
- **`Dispose()`**: Releases the native instance and erases the PKCS#8 buffer; later `Sign` throws `Disposed`

### 4.17 CryptoVerificationKey

- **`Import(CryptoSignatureAlgorithm, ReadOnlySpan<byte> spki)`**: Reads a public key; `UnsupportedAlgorithm` / `MalformedPublicKey`
- **`Algorithm`, `Id`**: Algorithm used for verification and identifier a signature must declare; `Id` is the first 8 bytes of SHA-256(`algorithm byte || SPKI`)
- **`ToBlob()`, `BlobLength`, `HeaderLength` = 3; `ToText()`**: Portable blob in the layout `algorithm(1) | spkiLength(2) | spki` and its text form; `TryWriteBlob` returns `false` when the destination is too small
- **`Parse(ReadOnlySpan<byte>)`**: Strict blob read; `UnsupportedAlgorithm` for a known algorithm this host cannot run; other malformed input gives `MalformedPublicKey`
- **`TryParse(ReadOnlySpan<byte> / string?, out …)`**: Never throws
- **`Parse(string)`**: `InvalidEncoding` for non-base64url
- **`Verify(ReadOnlySpan<byte> payload, CryptoSignature signature)`**: Returns `false` without throwing
- **`TryVerify(payload, signature, out CryptoFailureReason reason)`**: Reasons: `AlgorithmMismatch`, `UnknownKey`, `MalformedSignature`, `SignatureMismatch`
- **`TryVerify(payload, ReadOnlySpan<byte> signature, out reason)`**: Raw bytes entry point, same reasons
- **`ToString()`**: Returns diagnostic text with the algorithm and key identifier

Verification is safe for concurrent calls without external locking.

### 4.18 CryptoSignature

- **`Algorithm`, `KeyId`, `Bytes`**: Algorithm, key identifier and raw bytes that produced it
- **`HeaderLength` = 11, `Length`**: Header length (`algorithm(1) | length(2) | keyId(8)`) and total length
- **`ToBlob()`, `TryWriteBlob(Span<byte>, out int)`**: Blob in the layout `algorithm(1) | length(2) | keyId(8) | signature`; returns `false` when the destination is too small
- **`ToText()`**: base64url
- **`Parse(ReadOnlySpan<byte>)`**: Strict: the buffer must end exactly where the signature ends, otherwise `MalformedSignature`
- **`TryParse(ReadOnlySpan<byte>, out …)`**: Strict, never throws
- **`TryRead(ReadOnlySpan<byte>, out signature, out int bytesConsumed)`**: Cuts a signature from the front of a larger buffer
- **`Parse(string)` / `TryParse(string?, out …)`**: Text form; `InvalidEncoding` / `false`
- **`ToString()`**: Returns diagnostic text with the algorithm, key identifier and signature length

### 4.19 CryptoSeed

- **`Label(branch, purpose, id, version = 1)`**: Seed label composed of branch, purpose, id and version, in the format `homory:v1|{branch}|{purpose}|{id}|v{version}`; each part rejects null/whitespace-only values, values longer than 128 characters, vertical bars and control characters (internal spaces are allowed); `version` must be at least 1, otherwise `ArgumentException` / `ArgumentOutOfRangeException`
- **`Derive(ReadOnlySpan<byte> root, string label, int length)`**: Deterministically derives bytes of the given length from a label; root at least 16 bytes (`InvalidKeyMaterial`); length 16 – 8,160; the label is validated and used as UTF-8 HKDF-SHA256 info
- **`MlKemSeed(root, label)` / `MlDsaSeed(root, label)`**: 64-byte / 32-byte seeds for `ImportSeed`
- **`MlKemSeedBytes` = 64, `MlDsaSeedBytes` = 32**: Seed length constants
- **`DeriveKey(root, label, scope, version = 1)`**: Derives a 32-byte seed first, then returns a usable `CryptoKey` for the given scope and version; the temporary seed is zeroed
- **`Validate(string label)`**: Rejects null/whitespace-only values, control characters and labels longer than 512 characters; colons and vertical bars are allowed (use the `Label` factory when structural isolation is needed)
- **`MinBytes` = 16, `MaxBytes` = 8,160, `MaxLabelChars` = 512, `MaxPartChars` = 128**: Upper bounds

### 4.20 CryptoVault

- **`Wrap(root, label, document)`**: Wraps a private key document with an AES-256-GCM key derived by HKDF-SHA256 using `{label}|vault` as info; AAD is the UTF-8 encoded `label`; a root shorter than 16 bytes gives `InvalidKeyMaterial`, while an empty document or null/whitespace-only label gives `ArgumentException`
- **`Unwrap(root, label, blob)`**: Returns the document; structurally incomplete blob gives `MalformedEnvelope`, unknown format version `UnsupportedVersion`, wrong root or label `AuthenticationFailed`
- **Envelope layout**: `format(1) | nonce(12) | ciphertext | tag(16)`; the format byte is checked separately and the label is authenticated as AES-GCM AAD
- **`OverheadBytes` = 29, `HeaderBytes` = 13**: Envelope overhead and header length constants

The document returned by `Unwrap` is the caller's responsibility to erase after import.

### 4.21 CryptoExtension

- **`IsSupported(this CryptoExchangeAlgorithm / CryptoSignatureAlgorithm)`**: Queries whether the current platform supports the algorithm; undefined enum values return `false`
- **`MaxCiphertextBytes`, `MaxSignatureBytes`**: Algorithm sizes; undefined enum values throw `ArgumentOutOfRangeException`
- **`DisplayName()`**: `ML-KEM-768`, `RSA-OAEP-3072`, `ML-DSA-65`, `RSA-PSS-3072`; unknown values return `Unknown (0x..)`
- **`Seal(this byte[] / string plain, scope = Global, aad = null)`**: Ambient sealing; the string overload takes UTF-8 and returns base64url; a string `aad` is encoded as UTF-8
- **`Open(...)`**: Ambient opening; the string overload returns UTF-8 text
- **`SealAndSign` / `OpenAndVerify`**: Ambient signed form
- **`Sign(this byte[] / string)`, `Verify`, `TryVerify`**: Ambient signing form; `TryVerify` only has a `byte[]` overload, not a string overload
- **`SealTo(this byte[], CryptoPublicKey, aad = null)`, `OpenWith(this byte[], CryptoKeyPair, aad = null)`**: Ambient exchange form
- **`EncryptColumn`, `DecryptColumn`, `BlindIndex`**: Ambient column form
- **`ToBase64Url`, `FromBase64Url`**: Binary ↔ text; `ToBase64Url` provides both `byte[]` and `ReadOnlySpan<byte>` overloads
- **`Probe`**: Probes platform algorithm support and caches the result; a missing platform implementation is treated as unsupported

---

## 5. Usage Guide

### 5.1 Configuration

```csharp
byte[] masterKey = CryptoSecret.NewMaster().ToByteArray();   // 32 bytes, kept by the host

Crypto.Configure(masterKey, CryptoProfile.PostQuantum);      // ambient: L3
CryptoContext ambient = Crypto.Context;

using var explicitContext = new CryptoContext(masterKey, CryptoProfile.PostQuantumKem);

Crypto.Reset();                                              // clean shutdown
```

### 5.2 Seal and Open

```csharp
byte[] envelope = context.Seal(payload);                     // symmetric envelope
byte[] plain = context.Open(envelope);

byte[] aad = Encoding.UTF8.GetBytes("row:42");               // bind a row
byte[] bound = context.Seal(payload, CryptoScope.Session("order-42"), aad);
byte[] same = context.Open(bound, CryptoScope.Session("order-42"), aad);

if (!context.TryOpen(tampered, out _, out CryptoFailureReason reason))
{
    // reason == AuthenticationFailed
}
```

Under the ambient facade, string entry points read like what they do: `"hello".Seal()` returns base64url and `envelope.Open()` returns text.

### 5.3 Signing and Trust

```csharp
CryptoSigningKey signingKey = CryptoSigningKey.Generate(profile.Signature);
CryptoVerificationKey publicKey = signingKey.ToVerificationKey();

context.WithSigner(signingKey);                              // ownership moves to the context; do not dispose twice

CryptoSignature signature = context.Sign(payload);
bool valid = context.Verify(payload, signature);             // own signer, cached verification key

byte[] signed = context.SealAndSign(payload);                // sign and seal
byte[] verified = context.OpenAndVerify(signed);

remoteContext.WithTrust(publicKey);                          // verify another node's signatures
```

### 5.4 Key Exchange

```csharp
using CryptoKeyPair recipient = CryptoKeyPair.Generate(CryptoExchangeAlgorithm.MlKem768);

byte[] exchanged = sender.SealTo(payload, recipient.PublicKey);   // exchange envelope
byte[] opened = CryptoContext.OpenWith(exchanged, recipient);     // opened by the key pair
```

The sender only needs the recipient's published key; the algorithm travels with the envelope, so a recipient that can open ML-KEM never depends on the sender's profile.

### 5.5 Seeds and Vault

```csharp
byte[] root = CryptoSecret.NewMaster().ToByteArray();

string label = CryptoSeed.Label("server", "exchange", serverId);
byte[] kemSeed = CryptoSeed.MlKemSeed(root, label);               // 64 bytes
using CryptoKeyPair serverIdentity = CryptoKeyPair.ImportSeed(kemSeed);

string signLabel = CryptoSeed.Label("server", "signing", serverId);
using CryptoSigningKey serverSigner = CryptoSigningKey.ImportSeed(CryptoSeed.MlDsaSeed(root, signLabel));

byte[] wrapped = CryptoVault.Wrap(root, signLabel, serverSigner.ExportPrivateKey());
byte[] document = CryptoVault.Unwrap(root, signLabel, wrapped);   // same label, same root
```

Server identities can be rebuilt from seeds without storing any private key; a vault entry opens only under the label it was wrapped with.

### 5.6 Columns and Blind Index

```csharp
string stored = context.EncryptColumn("value", "users", "nickname");
string value = context.DecryptColumn(stored, "users", "nickname");

string index = context.BlindIndex("<email>", "users", "email");   // 64-character lowercase hex HMAC-SHA256
bool samePerson = index == context.BlindIndex("<email>", "users", "email");
```

A blind index is determined by table and column and serves equality lookups only; it is computed at `KeyVersion` and must be recomputed on version rotation.

### 5.7 Profiles

```csharp
int budget = 4_096;                                  // bytes the transport allows for a signature
CryptoProfile tier = CryptoProfile.Detect(budget);   // L3 when ML-KEM and ML-DSA are available, otherwise lower
```

---

## 6. Concurrency and Lifetime

- **Reading a context**: After configuration, `Seal`, `Open`, `SealTo`, `Sign`, `Verify`, `BlindIndex` and similar methods are thread-safe and callable from any number of threads
- **Reconfiguration**: Calls overlapping `WithSigner`, `WithExchangeKey`, `WithTrust` or `Dispose` are outside the contract and may observe a disposed context (`Disposed`)
- **Signing**: Concurrent `Sign` calls on the same signing key are serialized; different keys can sign in parallel
- **Verification and decapsulation**: One trusted verification key or exchange key pair safely serves concurrent traffic without external locking
- **Derivation cache**: `CryptoContext` derives and caches symmetric key slots plus AES-GCM instances on first use of each `(scope, version)`; concurrent calls in the same context share the cache, and a new scope or version creates a new slot
- **Ownership**: `WithSigner`, `WithExchangeKey` and the `CryptoContext(CryptoSecret)` constructor take ownership; replaced objects are disposed; `WithTrust` with the same id replaces the previous trust key. The copy returned by `ExportMaster()` is owned and disposed by the caller. `Crypto.Configure` disposes the replaced context by default; with `disposePrevious: false` the caller disposes it; `Reset` disposes the ambient context
- **Disposal**: A disposed context throws `CryptoException(Disposed)`; disposed `CryptoSecret`, `CryptoKey` or `CryptoKeyPair` throw `ObjectDisposedException`; all `Dispose` calls are idempotent

---

## 7. Key Rotation

A context seals at `KeyVersion`; an envelope carries the version it was sealed under.

- **Open an envelope whose version equals `KeyVersion`**: Accepted
- **Open an envelope whose version is in `retiredKeyVersions`**: Accepted; the context derives that version for the open
- **Open a version that is neither**: `UnknownKey`
- **Open a version 2 envelope with a version 1 context**: `UnknownKey` (even if version 2 is "newer")
- **Sealing always uses `KeyVersion`**: New data never lands on an old version

Constructor rules: versions start at 1 (0 gives `ArgumentOutOfRangeException`); retired versions cannot be 0 or equal the current version (`ArgumentException`). Rotation means raising `KeyVersion`, listing old versions as retired, and recomputing blind indexes; stored envelopes remain readable, while stored indexes do not survive rotation. Cached old-version key slots in an existing context do not invalidate automatically when configuration changes; dispose the old context and build a new one.

---

## 8. Limitations

- **Master key**: At least 16 bytes; `NewMaster` is 32; the context does not export master key bytes directly and only exposes a caller-owned, caller-erased copy through the controlled `ExportMaster()` for issuing to authenticated subsidiary nodes; a master key or HKDF input longer than 2,048 bytes is folded through SHA-256 first
- **Secrets**: 16 – 65,536 bytes (`CryptoSecret.MinBytes` / `MaxBytes`)
- **Scopes**: ≤ 512 characters; factory segments ≤ 128; factory segments reject null/whitespace-only values, colons, vertical bars and control characters; `Validate` rejects null/whitespace-only values, vertical bars and control characters
- **Derivation cache**: A context retains derived slots for distinct `(scope, version)` pairs until disposal; there is no hard scope-count limit, so avoid creating unbounded scopes from untrusted input
- **AAD**: ≤ 4,096 bytes (exceeding it throws `CryptoException(AssociatedDataTooLarge)`); the limit is checked before envelope construction
- **Form text**: ≤ 65,536 characters per decode
- **Seeds**: Root ≥ 16 bytes; derived output 16 – 8,160 bytes; ML-KEM seed exactly 64, ML-DSA seed exactly 32
- **Labels**: ≤ 512 characters, each part ≤ 128; control characters rejected; parts cannot contain vertical bars
- **RSA**: Exactly 3,072 bits on import
- **Algorithms and envelopes**: Algorithm sizes and names are in `CryptoAlgorithms`; envelope and blob parsing strictly validates structure, lengths and algorithm consistency
- **Vault document**: Non-empty
