---
title: "Homory.Security/Otp"
locale: en-US
namespace: Homory.Security.Otp
order: 100
summary: "`Otp` is the one-time password module of Homory.Security: it implements RFC 4226 HOTP and RFC 6238 TOTP with HMAC-SHA1, SHA256, SHA384 and SHA512, Base32 seeds, otpauth provisioning URIs, time-window verification and replay protection, and uses `CryptoContext` for sealed seed storage, delivery and signing. Seeds are generated randomly at enrollment, backups are sealed under the account scope, and private key material always stays with `CryptoContext`."
---
# Otp

`Otp` is the one-time password module of Homory.Security: it implements RFC 4226 HOTP and RFC 6238 TOTP with HMAC-SHA1, SHA256, SHA384 and SHA512, Base32 seeds, otpauth provisioning URIs, time-window verification and replay protection, and uses `CryptoContext` for sealed seed storage, delivery and signing. Seeds are generated randomly at enrollment, backups are sealed under the account scope, and private key material always stays with `CryptoContext`.

---

## 1. Overview

- **Namespace**: `Homory.Security`
- **Public types**: 14 (§4)
- **Algorithms**: HMAC-SHA1, HMAC-SHA256, HMAC-SHA384, HMAC-SHA512
- **Code digits**: 6 – 8 (default 6)
- **Time step**: Default 30 seconds, range 1 – 300 seconds
- **Seed length**: 16 – 128 bytes (recommended default 20 bytes; per digest 20 / 32 / 48 / 64)
- **TOTP window**: Default ±1 step (about ±30 seconds), max ±5 steps
- **HOTP window**: Default 0 steps (current counter only), max 10 steps ahead
- **Provisioning URI**: `otpauth://totp/` or `otpauth://hotp/`, up to 1,024 characters
- **Account binding**: Seed backups bind to `CryptoScope.Otp(account)` and also authenticate profile parameters and optional associated data

Seeds shorter than 16 bytes or longer than 128 bytes are rejected; negative counters and negative time steps throw `ArgumentOutOfRangeException` before computing or verifying.

---

## 2. Profiles and Algorithms

### 2.1 OtpProfile

`OtpProfile` is the parameter record shared by issuer and authenticator device: `Algorithm`, `Digits` and `StepSeconds`. Equality compares only these three, while `Name` is diagnostic and is not part of equality, hashing or seed binding.

- **`OtpProfile.Compatible`**
  - Algorithm: SHA1
  - Digits: 6
  - Step: 30 s
  - Description: Default shape for universal authenticators
- **`OtpProfile.Recommended`**
  - Algorithm: SHA256
  - Digits: 8
  - Step: 30 s
  - Description: Devices supporting the `algorithm` parameter
- **`OtpProfile.EventBased`**
  - Algorithm: SHA1
  - Digits: 6
  - Step: 0 (counter)
  - Description: RFC 4226 default shape
- **`OtpProfile.EventBasedRecommended`**
  - Algorithm: SHA256
  - Digits: 8
  - Step: 0 (counter)
  - Description: Wider counter shape
- **`OtpProfile.Totp(algorithm = Sha1, digits = 6, stepSeconds = 30)`**
  - Algorithm: given
  - Digits: given
  - Step: given
  - Description: Constructs a time-based profile
- **`OtpProfile.Hotp(algorithm = Sha1, digits = 6)`**
  - Algorithm: given
  - Digits: given
  - Step: 0
  - Description: Constructs a counter-based profile

- **`Name`**: Diagnostic label, default `Custom`, not part of equality
- **`Kind`**: `OtpKind.Totp` when `StepSeconds > 0`, otherwise `OtpKind.Hotp`
- **`SecretLength`**: Recommended seed bytes by digest: SHA1 20, SHA256 32, SHA384 48, SHA512 64
- **`CodeSpace`**: `10^Digits`: 1,000,000 / 10,000,000 / 100,000,000
- **`AlgorithmText`**: `SHA1`, `SHA256`, `SHA384`, `SHA512`
- **`IsUniversal`**: Universal authenticator shape needing no parameters: SHA1, 6 digits, step 0 or 30
- **`MinDigits` = 6, `MaxDigits` = 8, `MinStepSeconds` = 1, `DefaultStepSeconds` = 30, `MaxStepSeconds` = 300**: Bounds; invalid algorithm, digits or step throw `ArgumentOutOfRangeException` on construction; the `Totp` factory additionally rejects steps under 1 second
- **`ToString()`**: Profile name, algorithm, digits and step (or counter)

### 2.2 OtpAlgorithm and OtpExtension

- **`OtpAlgorithm.Sha1`**
  - Value: 0
  - URI name: `SHA1`
  - Digest bytes: 20
  - Recommended seed bytes: 20
- **`OtpAlgorithm.Sha256`**
  - Value: 1
  - URI name: `SHA256`
  - Digest bytes: 32
  - Recommended seed bytes: 32
- **`OtpAlgorithm.Sha384`**
  - Value: 2
  - URI name: `SHA384`
  - Digest bytes: 48
  - Recommended seed bytes: 48
- **`OtpAlgorithm.Sha512`**
  - Value: 3
  - URI name: `SHA512`
  - Digest bytes: 64
  - Recommended seed bytes: 64

`OtpExtension` provides `DisplayName()`, `HashName()` (`HashAlgorithmName`), `SecretBytes()`, `DigestBytes()` and `IsSupported()`. For undefined enum values: `DisplayName()` returns `Unknown`, `HashName` / `SecretBytes` / `DigestBytes` throw `OtpException(UnsupportedAlgorithm)`, and `IsSupported()` returns `false`.

---

## 3. Failure Taxonomy

`OtpFailureReason` lets callers branch on reasons instead of parsing messages.

- **`None`**
  - Value: 0
  - Trigger: No failure
- **`MalformedCode`**
  - Value: 1
  - Trigger: Code does not have the profile's digit count or contains non-digit characters
- **`MalformedSecret`**
  - Value: 2
  - Trigger: Seed text is not Base32, contains characters outside the alphabet, or has content after padding
- **`SecretTooShort`**
  - Value: 3
  - Trigger: Decoded seed is shorter than 16 bytes
- **`SecretTooLong`**
  - Value: 4
  - Trigger: Decoded seed is longer than 128 bytes
- **`NoMatch`**
  - Value: 5
  - Trigger: No candidate code in the window matched
- **`Replay`**
  - Value: 6
  - Trigger: Reserved for replay rejection; `OtpReplayGuard` returns `false` instead of producing this reason
- **`UnsupportedDigits`**
  - Value: 7
  - Trigger: URI `digits` is not 6 – 8
- **`MalformedUri`**
  - Value: 8
  - Trigger: URI missing required parts, invalid step or counter, malformed label or escaping
- **`UnsupportedAlgorithm`**
  - Value: 9
  - Trigger: Undefined algorithm or URI `algorithm` not SHA1 / SHA256 / SHA384 / SHA512

`OtpException` derives from `CryptographicException` and carries `Reason`; `ToString()` returns `{Reason}: {Message}`. It is thrown by the unknown-algorithm branch of `Hotp.Compute` / `Totp.Compute` and by `OtpUri.Parse`. Non-throwing entry points include `Hotp.TryVerify`, `Totp.TryVerify`, `OtpSecret.TryFromBase32`, `OtpBase32.TryDecode`, `OtpUri.TryParse` and `OtpCrypto.TryOpenSeed`.

---

## 4. Public Api

- **`OtpKind`**
  - Kind: Enum
  - Responsibility: Time-based or counter-based
- **`OtpAlgorithm`**
  - Kind: Enum
  - Responsibility: HMAC digest selection (§2.2)
- **`OtpProfile`**
  - Kind: Sealed record
  - Responsibility: Algorithm, digits and step (§2.1)
- **`OtpFailureReason`**
  - Kind: Enum
  - Responsibility: Failure reason (§3)
- **`OtpException`**
  - Kind: Class
  - Responsibility: `CryptographicException` carrying a reason
- **`OtpExtension`**
  - Kind: Static class
  - Responsibility: Algorithm extension helpers (§2.2)
- **`OtpSecret`**
  - Kind: Sealed class
  - Responsibility: Seed material, erased on dispose (§4.1)
- **`OtpBase32`**
  - Kind: Static class
  - Responsibility: RFC 4648 Base32 encoding/decoding (§4.2)
- **`OtpCode`**
  - Kind: Read-only struct
  - Responsibility: One code and its fixed-time comparison (§4.3)
- **`Hotp`**
  - Kind: Static class
  - Responsibility: RFC 4226 counter-based codes (§4.4)
- **`Totp`**
  - Kind: Static class
  - Responsibility: RFC 6238 time-based codes (§4.5)
- **`OtpReplayGuard`**
  - Kind: Sealed class
  - Responsibility: Per-identity replay watermark (§4.6)
- **`OtpUri`**
  - Kind: Sealed class
  - Responsibility: Builds and parses otpauth provisioning URIs (§4.7)
- **`OtpCrypto`**
  - Kind: Static class
  - Responsibility: Seed sealing, delivery and signing over `CryptoContext` (§4.8)

### 4.1 OtpSecret

- **`MinLength` = 16, `MaxLength` = 128, `RecommendedLength` = 20, `ThumbprintLength` = 16**: Constants
- **`MaxCharacters` = 212**: Base32 text length limit
- **`Create(byte[] secret)`**: Takes ownership of the array and clears it on dispose; out-of-range length throws `ArgumentException`
- **`Create(ReadOnlySpan<byte> secret)`**: Copies supplied bytes; out-of-range length throws `ArgumentException`
- **`New(int length = RecommendedLength)`**: Generates a seed of the given length from the system secure random source; a length outside 16 – 128 bytes throws `ArgumentException`
- **`New(OtpProfile profile)`**: Generates `profile.SecretLength` seed bytes
- **`FromBase32(string text)`**: Reads a Base32 seed; invalid or wrong length throws `FormatException`
- **`TryFromBase32(string? text, out OtpSecret? secret)`**: Non-throwing read
- **`TryFromBase32(string? text, out OtpSecret? secret, out OtpFailureReason reason)`**: Same, reporting a failure reason
- **`ToBase32(bool padded = false)`**: Base32 text, unpadded by default; throws `ObjectDisposedException` after dispose
- **`Thumbprint()`**: Returns the first 8 bytes of SHA-256 as 16 lowercase hex characters, safe for logs or tickets without exposing the seed
- **`TryExport(Span<byte> destination, out int bytesWritten)`**: Copies the seed; returns `false` when destination is too small
- **`ToByteArray()`**: Returns a copy; the caller is responsible for clearing it
- **`Length`, `IsDisposed`**: Byte count; 0 / `true` after dispose
- **`Dispose()`**: Clears and discards the seed; repeated calls have no effect
- **`ToString()`**: Shows only length and fingerprint prefix, never the seed; after dispose it returns `otp secret (disposed)`

### 4.2 OtpBase32

- **`GetEncodedLength(int length)`**: Padded character count, always a multiple of 8
- **`GetUnpaddedLength(int length)`**: Unpadded character count
- **`Encode(ReadOnlySpan<byte> source, bool padded = true)`**: Standard RFC 4648 alphabet `A–Z2–7` encoding
- **`Decode(string text)`**: Decodes; invalid text throws `FormatException`
- **`TryDecode(string? text, out byte[] bytes)`**: Accepts upper/lower case, spaces, hyphens, tabs and newlines; allows trailing `=` padding; rejects content after padding, empty input and invalid characters

Decoding returns an independent byte array; input longer than `OtpSecret.MaxCharacters` (212 characters) fails immediately.

### 4.3 OtpCode

- **`Value`, `Digits`**: Truncated integer value and digit count
- **`Text`**: Text left-padded with zeros to `Digits`
- **`Matches(string? code)`**: Fixed-time comparison; ignores spaces, hyphens, tabs and non-breaking spaces; digit count must match exactly
- **`Equals`, `GetHashCode`, `==`, `!=`**: Compares `Value` and `Digits`
- **`ToString()`**: Same as `Text`

### 4.4 Hotp

- **`MaxWindowSteps` = 10**: Forward search limit
- **`Compute(secret, long counter, OtpProfile profile)`**: Computes with a counter profile; throws `ArgumentException` for a time profile; throws `ArgumentOutOfRangeException` for negative counters
- **`Compute(secret, long counter, int digits = 6, OtpAlgorithm algorithm = Sha1)`**: Specifies digits and algorithm directly
- **`Verify(secret, string? code, long counter, int window = 0, OtpProfile? profile = null)`**: Boolean verification result; default profile `EventBased`
- **`TryVerify(secret, string? code, long counter, int window, out long matchedCounter, out OtpFailureReason reason, OtpProfile? profile = null)`**: Searches from `counter` to `counter + window` (inclusive) and reports the matched counter; does not search earlier counters

Negative windows, windows above `MaxWindowSteps` and negative counters throw `ArgumentOutOfRangeException`; invalid digit count or characters report `MalformedCode`; no match reports `NoMatch`; success reports `None`.

### 4.5 Totp

- **`DefaultWindowSteps` = 1, `MaxWindowSteps` = 5, `DefaultStepSeconds` = 30**: Constants
- **`Counter(DateTimeOffset instant, int stepSeconds = 30)`**: Computes the TOTP step for the given instant and step; negative time or non-positive step throws `ArgumentOutOfRangeException`
- **`SecondsRemaining(OtpProfile profile, DateTimeOffset? instant = null)`**: Seconds remaining in the current step, 1 – step; throws `ArgumentException` for counter profiles
- **`Compute(secret, OtpProfile profile, DateTimeOffset? instant = null)`**: Computes for the profile at the given instant (default current UTC time); throws `ArgumentException` for mismatched kind
- **`Compute(secret, long step, int digits = 6, OtpAlgorithm algorithm = Sha1)`**: Computes directly from a step number
- **`Verify(secret, string? code, OtpProfile? profile = null, DateTimeOffset? instant = null, int windowSteps = 1)`**: Symmetric window verification; default profile `Compatible`
- **`TryVerify(secret, string? code, out long matchedStep, out OtpFailureReason reason, OtpProfile? profile = null, DateTimeOffset? instant = null, int windowSteps = 1)`**: Searches within `±windowSteps` of the current step and reports the matched step; negative-step candidates are skipped

Negative windows or windows above `MaxWindowSteps` throw `ArgumentOutOfRangeException`; malformed input reports `MalformedCode`; no match reports `NoMatch`; success reports `None`. Passing a time profile to `Hotp.Compute` throws `ArgumentException`, and passing a counter profile to `Totp.Compute` does the same.

### 4.6 OtpReplayGuard

- **`MaxTrackedIdentities` = 4,096**: Maximum tracked identities
- **`TrackedIdentities`**: Current tracked identity count
- **`TryAccept(string identity, long step, out bool tracked)`**: Advances and returns `true` when `step` is greater than the identity's recorded watermark; returns `false` for equal or smaller values; `tracked` says whether the identity was actually recorded; a blank `identity` throws `ArgumentException`
- **`Forget(string identity)`**: Removes one identity's watermark (used on re-enrollment); a blank `identity` throws `ArgumentException`
- **`Reset()`**: Clears all watermarks

Each identity stores only the largest accepted step or counter, so rejected older codes cannot be reused by replay. Once 4,096 identities are tracked, new identities are accepted with `tracked = false` without adding records, while existing identities keep advancing. `OtpReplayGuard` can be called concurrently from multiple threads.

### 4.7 OtpUri

- **`Scheme` = `"otpauth"`, `MaxTextLength` = 1,024**: Constants
- **`Kind`, `Issuer`, `Account`, `Secret`, `Profile`, `Counter`, `Extras`, `Label`**: Read-only view after parsing or building
- **`Totp(account, secret, OtpProfile? profile = null, string? issuer = null)`**: Builds a time-based URI; default profile `Compatible`; a blank account or a counter-based profile throws `ArgumentException`
- **`Hotp(account, secret, long counter = 0, OtpProfile? profile = null, string? issuer = null)`**: Builds a counter-based URI; default profile `EventBased`; a blank account or a time-based profile throws `ArgumentException`, and a negative starting counter throws `ArgumentOutOfRangeException`
- **`ToString()`**: Full URI (including seed), treat as confidential material
- **`ToSafeText()`**: Replaces the Base32 seed after `secret=` with `Thumbprint()…`, safe to display or log
- **`Parse(string text)`**: Parses a URI; failures throw `OtpException`
- **`TryParse(string? text, out OtpUri? uri)`**: Non-throwing parse
- **`TryParse(string? text, out OtpUri? uri, out OtpFailureReason reason)`**: Same, reporting a failure reason
- **`Dispose()`**: Disposes only seeds decoded by `Parse` itself; URIs built from caller seeds do not own them

The built form is `otpauth://totp/{label}?secret=...&issuer=...&algorithm=...&digits=...&period=...`, with HOTP using `counter=` instead of `period=`; custom parameters in `Extras` are appended as-is at the end. `secret` uses unpadded Base32; `issuer` and account are escaped separately, and label joins issuer and account with a colon; an empty `issuer` string is treated as `null`.

Parsing rules:

- **Scheme and type**: Only `otpauth://totp/` and `otpauth://hotp/`, case-insensitive
- **`secret`**: Required, passed to `OtpSecret.TryFromBase32`; failures propagate `MalformedSecret` / `SecretTooShort` / `SecretTooLong`
- **`algorithm`**: Defaults to `SHA1`; supports `SHA1`, `SHA256`, `SHA384`, `SHA512`, case-insensitive; other values report `UnsupportedAlgorithm`
- **`digits`**: Defaults to 6; range 6 – 8, otherwise `UnsupportedDigits`
- **`period`**: Used by TOTP only; default 30, range 1 – 300 seconds, invalid reports `MalformedUri`; a `period` in a HOTP URI is ignored and not validated
- **`counter`**: Used by HOTP only; default 0, must be a non-negative integer, invalid reports `MalformedUri`; a `counter` in a TOTP URI is ignored and not validated
- **Label**: Split into `issuer:account` at the first raw colon; without a colon the whole label is the account; both parts are percent-decoded
- **`issuer` parameter**: Used when the label has no issuer
- **`account`**: Must not be blank after decoding, otherwise `MalformedUri`
- **Unknown parameters**: Preserved with original casing in `Extras` and round-trip through `ToString()`
- **Query items and escaping**: Empty segments skipped; query items missing `=` or invalid percent escapes report `MalformedUri`; text longer than 1,024 characters reports `MalformedUri`

### 4.8 OtpCrypto

- **`Scope(string account)`**: Returns `CryptoScope.Otp(account)`, the OTP scope for the account
- **`SealSeed(context, account, seed, profile, aad = null)`**: Seals the seed with `CryptoContext.Seal` under the account scope, binding profile parameters and optional caller associated data; AAD is the `homory:otp:seed|{algorithm}|{digits}|{step}|` prefix followed by caller `aad`; temporary seed copies are cleared after use
- **`OpenSeed(context, account, envelope, profile, aad = null)`**: Opens a sealed seed and returns a new `OtpSecret`; failures throw `CryptoException`; invalid length throws `ArgumentException`
- **`TryOpenSeed(context, account, envelope, profile, out OtpSecret? seed, out CryptoFailureReason reason, aad = null)`**: Non-throwing open; cryptographic reasons pass through; if decryption succeeds but the seed length is outside 16 – 128 bytes, returns `false` with `CryptoFailureReason.MalformedEnvelope` and clears plaintext
- **`Enroll(context, account, issuer = null, profile = null, aad = null)`**: Generates a random seed (`profile.SecretLength`), provisioning URI and sealed backup triple; the account must not be blank; default profile `Compatible`; HOTP starting counter 0; disposes the seed on failure
- **`Deliver(context, uri, recipient, aad = null)`**: Wraps the URI's UTF-8 text for the recipient `CryptoPublicKey` through `CryptoContext.SealTo` (exchange envelope)
- **`Receive(envelope, recipient, aad = null)`**: Opens a delivered envelope with the `CryptoKeyPair` holding the private key via `CryptoContext.OpenWith` and parses it into an `OtpUri`; opened text is cleared after use
- **`Sign(context, uri)`**: Signs the URI's UTF-8 text with the context signer; requires `WithSigner` configured
- **`Verify(context, uri, signature, out CryptoFailureReason reason)`**: Verifies a signature over the URI text through `CryptoContext.TryVerify` and reports the cryptographic failure reason

Sealing and opening bind profile parameters and caller associated data, so changing profiles, AAD or ciphertext under the same account fails authentication. `OtpCrypto` methods validate required reference arguments such as `context`, `seed` / `envelope`, `profile`, `uri`, `recipient` and `signature`, throwing `ArgumentNullException` when absent.

---

## 5. Integration with CryptoContext

### 5.1 Scope and Binding

Sealed seeds use `CryptoScope.Otp(account)` as their scope; different scopes mean different keys.

- **Same account, same profile parameters, same AAD**: Opens successfully
- **Different account**: `UnknownKey`
- **Different profile parameters (algorithm, digits or step)**: `AuthenticationFailed`
- **Different caller AAD**: `AuthenticationFailed`
- **Ciphertext or envelope modified**: `AuthenticationFailed`
- **Decrypted seed outside 16 – 128 bytes**: `OpenSeed` throws `ArgumentException`; `TryOpenSeed` returns `false` with `MalformedEnvelope`
- **Different context master key or mismatched account scope key**: `UnknownKey`

Profile `Name` is not part of binding, so two `OtpProfile` instances with equal parameters (even with different `Name`) can open each other's backups.

### 5.2 Enrollment, Backup and Recovery

`Enroll` generates a random seed, a scannable provisioning URI and a sealed backup in one step. The returned `Seed` is owned and disposed by the caller; `Backup` is a symmetric envelope under the account scope that can be stored in a database or backup medium. `OpenSeed` / `TryOpenSeed` recover a new `OtpSecret` with the same account and profile parameters. Seeds are generated independently from the system secure random source; the master key only protects stored ciphertext and does not participate in seed generation.

### 5.3 Delivery and Reception

`Deliver` hands the entire `otpauth://` URI plaintext to `CryptoContext.SealTo`, producing an exchange envelope for the recipient's declared algorithm; only a node holding the matching `CryptoKeyPair` can open it via `Receive` and parse a new `OtpUri`. Delivery envelopes can also carry caller AAD, which must be provided identically on receive. The `OtpUri` returned by `Receive` owns its seed copy, which is cleared when the URI is disposed.

### 5.4 Signing and Verification

`Sign` and `Verify` sign and verify the URI's UTF-8 text (`uri.ToString()`). The signer comes from the key configured via `CryptoContext.WithSigner`, and signatures can also be verified by keys in the trust list. Any change to the URI — issuer, account, seed, algorithm, digits, period, counter or extra parameters — changes the signed input and results in `SignatureMismatch`.

### 5.5 Key Rotation

Sealed seeds follow `CryptoContext` versioning: a backup carries the key version used when it was sealed, and a new context can still open old backups after listing old versions in `retiredKeyVersions` while new backups seal under the new `KeyVersion`; versions not listed as retired return `UnknownKey`. Rotation does not require regenerating or redistributing seeds.

---

## 6. Usage Guide

### 6.1 Enroll and Verify TOTP

```csharp
using var context = new CryptoContext(masterKey, CryptoProfile.Classic);

var (seed, uri, backup) = OtpCrypto.Enroll(context, "<account>", "Homory", OtpProfile.Recommended);
using var ownedSeed = seed;

// The issuer lets the user scan uri, then computes codes from the same seed
OtpCode code = Totp.Compute(ownedSeed, OtpProfile.Recommended);
bool accepted = Totp.Verify(ownedSeed, code.Text, OtpProfile.Recommended);

// Verify user input within a window and record the matched step
if (Totp.TryVerify(ownedSeed, "1234 5678", out long matchedStep, out var reason, OtpProfile.Recommended))
{
    // matchedStep is the step corresponding to the device time
}
```

### 6.2 Backup and Recovery

```csharp
byte[] backup = OtpCrypto.SealSeed(context, "<account>", ownedSeed, OtpProfile.Recommended);

using OtpSecret restored = OtpCrypto.OpenSeed(context, "<account>", backup, OtpProfile.Recommended);
if (!OtpCrypto.TryOpenSeed(context, "<account>", backup, OtpProfile.Recommended, out _, out CryptoFailureReason why))
{
    // why == AuthenticationFailed / UnknownKey / MalformedEnvelope ...
}
```

### 6.3 Deliver to a Device

```csharp
using CryptoKeyPair device = CryptoKeyPair.Generate(CryptoExchangeAlgorithm.MlKem768);
byte[] delivered = OtpCrypto.Deliver(context, uri, device.PublicKey);

using OtpUri received = OtpCrypto.Receive(delivered, device);
OtpCode first = Totp.Compute(received.Secret, received.Profile);
```

### 6.4 Signing and Replay Protection

```csharp
using var signingContext = new CryptoContext(masterKey, CryptoProfile.Classic)
    .WithSigner(CryptoSigningKey.Generate(CryptoSignatureAlgorithm.RsaPss3072));

CryptoSignature signature = OtpCrypto.Sign(signingContext, uri);
bool valid = OtpCrypto.Verify(signingContext, uri, signature, out CryptoFailureReason signatureReason);

var guard = new OtpReplayGuard();
if (Totp.TryVerify(ownedSeed, typedCode, out long step, out _, OtpProfile.Recommended)
    && guard.TryAccept("<account>", step, out _))
{
    // First acceptance of this time step
}
```

### 6.5 HOTP and Counter Persistence

```csharp
var hotpProfile = OtpProfile.EventBasedRecommended;
using OtpSecret hotpSeed = OtpSecret.New(hotpProfile);
OtpCode next = Hotp.Compute(hotpSeed, storedCounter, hotpProfile);

// After verification, persist matchedCounter + 1 as the next storedCounter
if (Hotp.TryVerify(hotpSeed, typedCode, storedCounter, window: 3, out long matchedCounter, out var reason, hotpProfile))
{
    storedCounter = matchedCounter + 1;
}
```

HOTP only searches `window` steps forward, so the persisted counter must advance past the matched value after each successful verification; as with `Totp`, code text may contain spaces or hyphens.

### 6.6 Provisioning URI Round Trip

```csharp
using OtpUri built = OtpUri.Totp("<account>", ownedSeed, OtpProfile.Recommended, "Homory");
string text = built.ToString();                  // contains the seed, treat as confidential
string safe = built.ToSafeText();                // secret=fingerprint…, safe to log

using OtpUri parsed = OtpUri.Parse(text);
Equal(built.Profile, parsed.Profile);            // profile equality only compares algorithm, digits and step
```

---

## 7. Concurrency and Lifetime

- **Computation and verification**: `Hotp`, `Totp` and `OtpCode` share no mutable state and can be called concurrently from any number of threads
- **Replay watermark**: `OtpReplayGuard` is thread-safe and supports concurrent calls
- **Seed ownership**: `OtpSecret.Create(byte[])` takes ownership of the array; `Create(ReadOnlySpan<byte>)`, `FromBase32` and `OpenSeed` produce independent copies; disposal clears them and rejects later use with `ObjectDisposedException`
- **URI ownership**: An `OtpUri` produced by `Parse` owns its seed and clears it on `Dispose`; URIs built by `Totp` / `Hotp` factories borrow the caller's seed and disposing the URI does not affect it
- **Context**: All `CryptoContext` calls in `OtpCrypto` follow its concurrency and `Dispose` rules; `Sign` requires a configured signer, otherwise `NotConfigured`
- **Replay check order**: Verify the code first, then call `OtpReplayGuard.TryAccept` with the matched step; the two steps are not an atomic transaction, so concurrent requests should be serialized by the caller or rely on the single `TryAccept` winner

---

## 8. Limitations

- **Code digits**: 6 – 8 (`OtpProfile.MinDigits` / `MaxDigits`)
- **Time step**: 1 – 300 seconds; step 0 means counter-based
- **TOTP window**: 0 – 5 steps (default 1)
- **HOTP window**: 0 – 10 steps (default 0)
- **Counter and time**: Non-negative; TOTP time must not be earlier than the Unix epoch
- **Seed**: 16 – 128 bytes; recommended length 20, `New(profile)` picks 20 / 32 / 48 / 64 by digest
- **Base32 text**: Up to 212 characters
- **Provisioning URI**: Up to 1,024 characters; account non-blank
- **Query escaping**: Invalid percent escapes and query items missing `=` are rejected
- **Associated data**: Profile parameters plus caller AAD must not exceed 4,096 bytes in total; enforced by `CryptoContext`
- **Replay watermark**: Tracks up to 4,096 identities; new identities beyond that are accepted without recording
- **Code comparison**: Fixed-time; ignores spaces, hyphens, tabs and non-breaking spaces
