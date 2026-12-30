---
title: "Homory/Identifier"
locale: en-US
namespace: Homory.Identifier
order: 100
summary: "`Identifier` is a 180-bit identifier type: 24 bytes in binary form, 36 characters in text form, ordered by creation time down to the individual value, with a per-value random salt that keeps consecutive values apart. This document is the technical and usage reference for the type."
---
# Identifier

`Identifier` is a 180-bit identifier type: 24 bytes in binary form, 36 characters in text form, ordered by creation time down to the individual value, with a per-value random salt that keeps consecutive values apart. This document is the technical and usage reference for the type.

---

## 1. Overview

- **Binary size**: 24 bytes (`ByteLength = 24`)
- **Text size**: 36 characters (`TextLength = 36`)
- **Bits**: 48 (time) + 16 (node tag) + 96 (tail) + 20 (salt) = 180
- **Entropy not derivable from time**: 132 bits
- **Time resolution**: 1 millisecond, UTC, recoverable from the value alone
- **Encodable time range**: 1970-01-01T00:00:00Z … 9999-12-31T23:59:59.999Z
- **Order**: byte order = numeric order = text order = generation order, down to the individual value
- **Adjacent values**: not a step apart: two values minted back to back sit one tail step plus the difference of two independent salts away, which averages a whole salt field (≈ 10⁶) and is never a mechanical `+1`
- **Allocation**: no heap object per identifier. CSPRNG material is pooled, so a value amortises the 12 tail bytes plus the 4-byte salt word it draws — 16 bytes of block per identifier, refilled every 340 values in the tail pool and every 4 096 in the salt stream. While the active block drains, its successor is drawn on the thread pool, so a swap rarely pays for a CSPRNG fill under the generator gate; the generator state is not initialised until the first value is minted, so parsing, formatting and comparison never touch it
- **Unsafe code**: none — spans, `BinaryPrimitives`, `Interlocked`, one lock
- **GUID form**: `ToGuid()` projects onto an RFC 9562 version 7 `Guid`; one-way and lossy

A real value, decomposed:

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9PNYKX
01 A1 F2 3A A6 11 | D9 1A | 44 D7 44 9C 05 7B 6F 46 C6 98 65 36 | 00 0A FA 7D
   time = 1795065292305 ms = 2026-11-19T05:14:52.305Z
   node = 0xD91A = 55578
   tail = 44D7449C057B6F46C6986536 (96 bits)
   salt = 0x0AFA7D = 719485         (20 bits, the low end of a 32-bit word)
```

The value generated immediately after it — same process, same millisecond. The tail steps by one, so it still sorts directly after the previous one; the salt does not, so the two texts are not neighbours and the numeric gap is 1 220 267 rather than 1:

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9P NYKX   tail … 6986536   salt 719485
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9Q V698   tail … 6986537   salt 891176
                                └ 31 of the 32 prefix characters agree
```

The next millisecond restarts on an unrelated base, and only the first 12 characters — time and node tag — still match:

```text
06GZ4EN62BCHM3CM4X1G9N66W3NXZ0R9 2MCJ   ms 1795065292306   tail 0D94274304D4C6E0EBDF8309
```

---

## 2. Binary layout

Big-endian: the most significant byte is the first byte stored, transmitted and compared.

- **179–132**
  - Bytes: 0–5
  - Field: Unix milliseconds (UTC), 48 bits
  - Source: `DateTimeOffset.UtcNow`, held at a floor that never moves back
  - Purpose: Sort key, and the whole of `Time`
- **131–116**
  - Bytes: 6–7
  - Field: Node tag, 16 bits
  - Source: CSPRNG, drawn once per process
  - Purpose: Separates processes that share a millisecond; tags provenance
- **115–20**
  - Bytes: 8–19
  - Field: Tail, 96 bits
  - Source: Random base per millisecond, +1 per value inside it
  - Purpose: Uniqueness, and order inside a millisecond
- **19–0**
  - Bytes: 20–23
  - Field: Salt, 20 bits
  - Source: One CSPRNG word per value, cut to 20 bits
  - Purpose: Breaks the step between two values minted back to back

The salt is the low end of a 32-bit word, so bytes 20–23 are `00` followed by the three bytes that hold it. The twelve bits above the salt are zero in every legal identifier, which is why a byte string carrying more than 20 bits there is refused as non-canonical (§9); the text form cannot express such a value at all, because 20 bits are exactly four symbols.

Storage mirrors the layout, word for word:

- **`header` (`ulong`)**
  - Holds: `time << 16 | node`
  - Read through: `UnixTimeMilliseconds => (long)(header >> 16)`, `Node => (ushort)header`
- **`randomHigh` (`ulong`)**
  - Holds: tail bytes 8–15
  - Read through: high half of `Randomness`
- **`randomLow` (`uint`)**
  - Holds: tail bytes 16–19
  - Read through: low half of `Randomness`
- **`salt` (`uint`)**
  - Holds: the salt word, bytes 20–23
  - Read through: `Salt => salt`

`CompareTo` compares `header`, then the tail as one 96-bit `UInt128`, then `salt`; `Equals` and `GetHashCode` work over the same three components. Unsigned word order is big-endian byte order, so in-process comparison, `BINARY(24)` comparison and `CHAR(36)` comparison are the same relation. Because the salt is the last field, adding it changed how far apart neighbours look without changing where any value lands in a sort.

The value is 24 bytes on the wire and the struct is 24 bytes in memory: 8 + 8 + 4 + 4, no padding.

---

## 3. Text form

- **Alphabet**
  - Choice: Crockford's alphabet, `0123456789ABCDEFGHJKMNPQRSTVWXYZ`, used as a base-32 digit set
  - Reason: Symbols are in ascending ASCII order, so an ordinal string sort equals a numeric sort. RFC 4648 base 32 would break that: its digits follow its letters
- **Crockford's rules not adopted**
  - Choice: No check character, no `I`/`L`/`O`/`U` folding, no `-` separators
  - Reason: Each of the three would give one value more than one spelling, and bijective canonicality is what makes a stored text trustworthy. `O` is refused, not read as `0`; a hyphen is refused, not skipped
- **Length**
  - Choice: 36 characters, fixed
  - Reason: 180 bits / 5 bits per symbol, no padding
- **Canonicality**
  - Choice: 180 is an exact multiple of 5, so the symbol map is a bijection
  - Reason: Every accepted string re-encodes to itself; no two strings decode to the same value
- **Case**
  - Choice: Output upper case; input accepts both
  - Reason: Lower-case input never produces a second encoding of the same value
- **`I`, `L`, `O`, `U`**
  - Choice: Absent, and rejected rather than folded into `1`, `1`, `0`, `0`
  - Reason: Folding would let two strings mean one identifier
- **Structure**
  - Choice: Characters 1–32 carry time, node tag and tail; characters 33–36 carry the salt
  - Reason: The prefix is encoded as four 5-byte → 8-symbol groups cut directly out of the stored words; the salt is its own 20-bit → 4-symbol step
- **Prefix**
  - Choice: The first 12 characters carry time and node tag
  - Reason: Same process, same millisecond ⇒ the first 12 characters are identical
- **Format variants**
  - Choice: None: one representation per value
  - Reason: There is nothing to canonicalise and no second form for a format specifier to select (§10)

---

## 4. Ordering

- **`byte[]`, `BINARY(24)`, `BLOB`, `bytea`**
  - Sorts by creation order?: Yes
  - Requirement: Byte-wise comparison
- **`char(36)` text**
  - Sorts by creation order?: Yes
  - Requirement: A collation whose weights rise with the code point — binary/ordinal is the one that guarantees it
- **`Identifier` in memory**
  - Sorts by creation order?: Yes
  - Requirement: `CompareTo`, `<` / `>`, LINQ `OrderBy`
- **Projected `Guid` as .NET text**
  - Sorts by creation order?: Yes, per process
  - Requirement: `Guid.ToString()` renders the fields in big-endian field order
- **Projected `Guid` as SQL Server `uniqueidentifier`**
  - Sorts by creation order?: **No**
  - Requirement: That type weighs the tail of the value before its head, so `ORDER BY` on a column of version 7 GUIDs returns neither creation order nor insertion order

Inside one process, ordering is generation order value by value, not merely millisecond by millisecond: each new value takes the next position in the current run, and the tail that carries that step sits above the salt, so the run still decides the comparison. Across processes, values in the same millisecond are unrelated runs and their relative order means nothing — the millisecond is all two processes agree on.

Spacing and order are separate properties, and the salt moves only the first one. Two consecutive values sit `2²⁰ + Δsalt` apart — around a million, and unpredictable — while still sorting exactly as they were created.

### 4.1 Why text order is free

The text form is fixed-width, pure ASCII, and written most-significant symbol first, so two values compare like their 180-bit numbers do — provided the collation compares symbols by weight. It does, because the Crockford alphabet is monotonic: `0`–`9` occupy `0x30`–`0x39`, then the letters run `A`–`Z` with `I`, `L`, `O` and `U` removed, and each of the 32 symbols spells exactly the five bits it stands for. A symbol later in the alphabet has a higher code point than every symbol before it, and there is no shorter spelling to fall off the front of. The case fold is monotonic over the alphabet as well, so a case-blind collation over canonical text also lands in creation order.

The one combination that fails is mixed-case text sorted by a binary collation. Canonical output is always upper case, so this only affects a column that was written by hand or lower-cased in transit. §12 lists the safe collation per engine.

---

## 5. Time recovery

```csharp
Identifier id = Identifier.New();
DateTimeOffset created = id.Time;            // UTC, Offset == TimeSpan.Zero
long milliseconds = id.UnixTimeMilliseconds; // the raw 48-bit field
```

- **Formula**: `DateTimeOffset.FromUnixTimeMilliseconds((long)(header >> 16))`
- **Precision**: 1 ms; sub-millisecond information is not stored
- **Lower bound**: 0 ms = 1970-01-01T00:00:00Z; earlier times are rejected because the field is unsigned
- **Upper bound**: `253_402_300_799_999` ms = `DateTimeOffset.MaxValue` truncated to milliseconds
- **Headroom**: The 48-bit field reaches 281 474 976 710 655 ms (year 10889). The 9.97 % above the bound is rejected rather than handed out, so `Time` never throws for a valid identifier
- **Input range**: No `DateTimeOffset` converts to more milliseconds than the field holds, so a supplied time can only fail the lower bound
- **Query bounds**: `MinValue` is the epoch with a zero tag, zero tail and zero salt; `MaxValue` is the largest value that still has a valid `Time`

---

## 6. Uniqueness

- **One process, one millisecond**: A repeat is impossible: the run moves by exactly one and only one thread holds the generator gate at a time
- **One process, different milliseconds**: The time field differs, so the values differ
- **Across processes**: A shared millisecond is still separated by the node tag; a shared node tag by the tail; equal tails by the salt

A duplicate therefore needs two processes that drew the same 16-bit node tag (1 in 65 536) to mint values in the same millisecond, and two runs that touch on all 116 random bits. With `M` distinct milliseconds issued and `k` values per millisecond, the union bound on a clash is about `M² · k / 2¹¹⁶`:

- **60 000 (1 minute)**
  - k (values per ms): 100
  - Upper bound on any duplicate: ≈ 5 × 10⁻²⁴
- **3 600 000 (1 hour)**
  - k (values per ms): 100
  - Upper bound on any duplicate: ≈ 2 × 10⁻²⁰
- **86 400 000 (1 day)**
  - k (values per ms): 1 000
  - Upper bound on any duplicate: ≈ 9 × 10⁻¹⁷

Keep a `UNIQUE` constraint on the column anyway: it costs nothing and closes the gap a probability argument leaves.

---

## 7. Unguessability

- **One observed identifier**: Its creation millisecond, the 16-bit node tag and its own salt — the millisecond is the price of a sortable column
- **Two observed identifiers**: The interval between their creation milliseconds, read straight off the first 12 characters of each
- **A stream of observed identifiers**: A creation rate: count values per hour or per day and the traffic of the system that minted them is visible
- **Observed identifiers, same millisecond**: The tail of the next value in that millisecond is `+1`, so the first 32 characters are predictable. The last 4 are not: 20 fresh bits, ≈ 1 in 1 048 576 to guess
- **Observed identifiers, next millisecond**: Nothing: a fresh 12-byte CSPRNG base, unrelated to the previous run, and a fresh salt
- **Blind guess of any value**: 2¹¹⁶ ≈ 8.3 × 10³⁴ candidates; without the node tag, 2¹³² ≈ 5.4 × 10³⁹
- **Guess inside one known millisecond**: 2²⁰ per neighbour once the run is already known, otherwise the full 2¹¹⁶

Sequential order and predictability inside a millisecond are the same fact seen twice, and the salt moves only one side of it:

- **Position of the next value in a run**
  - Prefix only: Derivable
  - Prefix plus salt: Still derivable from the first 32 characters
- **Whole value of the next value**
  - Prefix only: Derivable by adding one
  - Prefix plus salt: Not derivable — 20 unpredictable bits below the step
- **Enumerating a range by counting up**
  - Prefix only: Works: every value is visited
  - Prefix plus salt: Wasted: each wrong guess is 2²⁰ away from the next real value
- **Order of two values**
  - Prefix only: Kept
  - Prefix plus salt: Kept

The honest trade: sequencing buys "value order = generation order" and costs "the run position is readable". The salt removes the cheapest way to exploit that — copy a value, add one, get a plausible identifier — but it does not hide the existence of a neighbour or where it sorts. Where even that matters, treat the millisecond as the unit an attacker can reason about, or mint identifiers from separate processes, whose runs are unrelated.

The same trade covers the clock. The timestamp is stored plain because sorting and `Time` are both defined on it, so a value published in a URL is a public key with a public clock, and enough of them aggregate into a rate. `Identifier` deliberately offers no obfuscated variant: offsetting or encrypting the field would break the sort, the time recovery, or both. Where the creation rate is the thing worth protecting, keep the sortable column internal and hand out an unrelated opaque token per row instead.

---

## 8. GUID projection

`ToGuid()` writes the value into an RFC 9562 version 7 `Guid` for callers whose column, driver or service already speaks UUID.

- **`unix_ts_ms`**
  - Size: 48 bits
  - Filled from: The identifier's timestamp field, copied whole (`Data1` = ms >> 16, `Data2` = low 16 bits)
- **`ver`**
  - Size: 4 bits
  - Filled from: Constant `7`
- **`rand_a`**
  - Size: 12 bits
  - Filled from: Tail bits 95–84
- **`var`**
  - Size: 2 bits
  - Filled from: Constant `10`
- **`rand_b`**
  - Size: 62 bits
  - Filled from: Tail bits 61–0
- **Bits not represented or dropped**
  - Node tag (16 bits): **not represented**
  - Tail bits 83–62 (22 bits): **dropped**
  - Salt (20 bits): **dropped**

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9PNYKX  ->  01a1f23a-a611-744d-857b-6f46c6986536
```

- **Direction**: One-way. No member reads a `Guid` back into an `Identifier`
- **Loss**: 58 of the 132 non-time bits; distinct identifiers can share a projected GUID, so a GUID column cannot enforce the uniqueness the 180-bit value has
- **Version and variant**: The byte map matches `Guid.CreateVersion7()`
- **Endianness**: `Guid.ToByteArray()` is mixed-endian (`Data1`–`Data3` little-endian, `Data4` as-is); the version nibble is `bytes[7] >> 4`, the variant is `bytes[8] >> 6`
- **Order**: Per process the projected GUIDs also come out in generation order, because `rand_b` carries the run; as a `uniqueidentifier` column they do not sort by time (§4)
- **Bounds**: `MinValue` projects to `00000000-0000-7000-8000-000000000000`; `MaxValue` projects to the last version 7 GUID the format allows

---

## 9. Failure taxonomy

`Decode` is the diagnostic entry point. `Parse` turns a failure into a `FormatException`, `TryParse` into `false`.

- *(the value itself)*
  - Cause: Valid 36-symbol input
  - Message rendered by `Parse`: —
- **`IdentifierEmptyInput`**
  - Cause: Input held no characters
  - Message rendered by `Parse`: `The input contains no characters.`
- **`IdentifierInvalidLength(int Actual)`**
  - Cause: Length ≠ 36. The record carries `Unit`: `characters` on the text paths, `bytes` on the UTF-8 path, so a rejected byte count is not reported as characters
  - Message rendered by `Parse`: `Expected 36 characters but found 10 characters.` — or `Expected 36 characters but found 10 bytes.` from a UTF-8 input
- **`IdentifierInvalidCharacter(int Position, char Character)`**
  - Cause: Symbol outside the alphabet, including `I`, `L`, `O`, `U`, and any character above `U+007F`. A UTF-8 input is decoded before it is reported, so the record names `é` rather than the `Ã` its leading byte spells; a scalar above the basic plane has no single-`char` spelling and arrives as `U+FFFD`
  - Message rendered by `Parse`: `'I' at position 0 is not in the Crockford base-32 alphabet.`
- **`IdentifierInvalidTime(long Actual)`**
  - Cause: Well-formed value whose timestamp is beyond `DateTimeOffset.MaxValue`
  - Message rendered by `Parse`: `The encoded time 281474976710655 ms is later than the 253402300799999 ms that a DateTimeOffset can hold.`

`IdentifierParseResult` is a union of `Identifier` and `IdentifierParseFailure`, and `IdentifierParseFailure` is a closed hierarchy, so a switch over a decode result is exhaustiveness-checked and needs no default arm:

```csharp
string message = Identifier.Decode(input) switch
{
    Identifier value                          => $"parsed {value}",
    IdentifierEmptyInput                      => "nothing to parse",
    IdentifierInvalidLength(var actual)       => $"want 36 characters, got {actual}",
    IdentifierInvalidCharacter(var at, var c) => $"bad character '{c}' at {at}",
    IdentifierInvalidTime(var milliseconds)   => $"timestamp {milliseconds} is out of range",
};
```

The byte path carries two rules with no text-side equivalent. `FromBytes` reads bytes 20–23 as one big-endian word, and a word above `0x000FFFFF` would not survive a re-encode, so it is refused: `ArgumentOutOfRangeException` from `FromBytes`, `false` from `TryFromBytes`. And the span has to be *exactly* 24 bytes rather than at least 24: a buffer that arrives with data past the twenty-fourth byte — a framed packet, a column that grew — is a framing bug, and reading a value out of its first 24 bytes would report it as a successful decode of the wrong offset. So 24 bytes and 36 characters are the only accepted widths in either direction; nothing is padded, trimmed or negotiated. A wrong width is an `ArgumentException` from `FromBytes` (`Expected exactly 24 bytes, got 23.`) and `false` from `TryFromBytes`.

The JSON converter keeps one deliberate refusal and adds one guarantee. A `null` where an `Identifier` is expected is a shape problem, not a spelling problem, and the converter says so itself: `JsonException`, "Expected a string token to hold an identifier, got Null.", from `Deserialize<Identifier>("null")` and from a property of a non-nullable holder alike. A `null` against `Identifier?` never reaches the converter at all — the framework resolves it first, and the property comes back unset. Everything else that cannot decode — a wrong length, a symbol outside the alphabet, a timestamp past the bound — surfaces as `JsonException` carrying the `Parse` message with the original `FormatException` as its inner exception, so a `JsonSerializer` caller never sees a bare `FormatException` escape the pipeline and can branch on one type. Escaped JSON strings (`\u0030`, `\"`) are unescaped before decoding. A multi-segment token is copied as raw bytes only when it is exactly 36 bytes wide; a shorter or longer segmented value is decoded through its string form instead, because `TryCopyTo` reports success for any sequence that fits and decoding a short buffer would read bytes the token never carried. `HandleNull` stays at its default: an identifier has no null form, only `Empty`.

---

## 10. Public Api

### 10.1 Constants

- **`ByteLength`**
  - Type: `int`
  - Value: 24
  - Meaning: Bytes in the binary form
- **`TextLength`**
  - Type: `int`
  - Value: 36
  - Meaning: Characters in the text form
- **`RandomnessLength`**
  - Type: `int`
  - Value: 12
  - Meaning: Bytes of the tail inside the binary form
- **`SaltLength`**
  - Type: `int`
  - Value: 4
  - Meaning: Bytes of the salt word inside the binary form
- **`MinimumUnixMilliseconds`**
  - Type: `long`
  - Value: 0
  - Meaning: Earliest encodable timestamp
- **`MaximumUnixMilliseconds`**
  - Type: `long`
  - Value: 253_402_300_799_999
  - Meaning: Latest encodable timestamp

### 10.2 Range and unset values

- **`MinValue`**
  - Kind: `static readonly Identifier`
  - Meaning: Smallest legal value. The same bits as `Empty`: epoch, zero node tag, zero tail, zero salt
- **`MaxValue`**
  - Kind: `static readonly Identifier`
  - Meaning: Largest value whose `Time` is still valid — maximum timestamp, all-ones node tag, tail and salt
- **`Empty`**
  - Kind: `static readonly Identifier`
  - Meaning: `default(Identifier)`; what an unassigned field holds
- **`IsEmpty`**
  - Kind: instance property
  - Meaning: True exactly when the value is `Empty`; generation cannot produce it

### 10.3 Instance properties

- **`Time`**
  - Type: `DateTimeOffset`
  - Meaning: Creation time, always UTC (`Offset == TimeSpan.Zero`)
- **`UnixTimeMilliseconds`**
  - Type: `long`
  - Meaning: The raw 48-bit timestamp field
- **`Node`**
  - Type: `ushort`
  - Meaning: The 16-bit tag of the process that minted the value
- **`Randomness`**
  - Type: `UInt128`
  - Meaning: The 96-bit tail as one unsigned number
- **`Salt`**
  - Type: `uint`
  - Meaning: The 20-bit salt (values above `0x000FFFFF` never occur)

### 10.4 Generation

- **`New()`**
  - Behaviour: Current UTC millisecond, continues the run in progress, fresh salt
  - Throws: —
- **`New(DateTimeOffset time)`**
  - Behaviour: Supplied millisecond; continues the current run only when the millisecond matches, otherwise takes a base of its own and leaves the clock floor alone; fresh salt
  - Throws: `ArgumentOutOfRangeException` when the time is outside the encodable range
- **`New(DateTimeOffset time, ReadOnlySpan<byte> randomness)`**
  - Behaviour: Time and 12-byte big-endian tail used verbatim, fresh salt, generator untouched
  - Throws: `ArgumentException` when the tail is not exactly 12 bytes; `ArgumentOutOfRangeException` for the time
- **`New(DateTimeOffset time, ReadOnlySpan<byte> randomness, uint salt)`**
  - Behaviour: All three inputs verbatim, generator untouched; the same arguments always give the same value
  - Throws: `ArgumentException` for the tail length; `ArgumentOutOfRangeException` for the time or a salt above 20 bits

### 10.5 Binary conversion

- **`FromBytes(ReadOnlySpan<byte> source)`**
  - Behaviour: Exactly 24 big-endian bytes in; range-checks timestamp and salt word
  - Failure: `ArgumentException` for a wrong length, `ArgumentOutOfRangeException` for the timestamp or salt (parameter name `source`)
- **`TryFromBytes(ReadOnlySpan<byte> source, out Identifier value)`**
  - Behaviour: Same rules, reported as `false`
  - Failure: —
- **`ToByteArray()`**
  - Behaviour: New 24-byte array
  - Failure: —
- **`TryWriteBytes(Span<byte> destination, out int bytesWritten)`**
  - Behaviour: Writes 24 bytes; `false` with `bytesWritten = 0` when the destination is shorter
  - Failure: —

### 10.6 Parsing and diagnostics

- **`Parse(string text)`**
  - Behaviour: Canonical text in
  - Failure: `ArgumentNullException` for `null`; `FormatException` naming the reason for any decode failure
- **`Parse(ReadOnlySpan<char> text)`**
  - Behaviour: Character span in
  - Failure: `FormatException`
- **`Parse(ReadOnlySpan<byte> utf8Text)`**
  - Behaviour: ASCII/UTF-8 bytes in
  - Failure: `FormatException`
- **`TryParse(string? text, out Identifier value)`**
  - Behaviour: Same rules as `Parse`
  - Failure: `false`; a `null` string fails instead of throwing
- **`TryParse(ReadOnlySpan<char> text, out Identifier value)`**
  - Behaviour: Character span in
  - Failure: `false`
- **`TryParse(ReadOnlySpan<byte> utf8Text, out Identifier value)`**
  - Behaviour: UTF-8 bytes in
  - Failure: `false`
- **`Decode(string? text)`**
  - Behaviour: Rich result: the value or a typed failure (§9); `null` decodes as `IdentifierEmptyInput`
  - Failure: Never throws
- **`Decode(ReadOnlySpan<char> text)`**
  - Behaviour: Same
  - Failure: Never throws
- **`Decode(ReadOnlySpan<byte> utf8Text)`**
  - Behaviour: Same
  - Failure: Never throws

### 10.7 Formatting

- **`ToString()`**
  - Behaviour: The canonical 36-character text
  - Failure: —
- **`TryFormat(Span<char> destination, out int charsWritten)`**
  - Behaviour: Writes 36 characters without allocating
  - Failure: `false` with `charsWritten = 0` when the destination is shorter than 36
- **`TryFormat(Span<byte> destination, out int bytesWritten)`**
  - Behaviour: Writes 36 ASCII bytes without allocating
  - Failure: `false` with `bytesWritten = 0` when the destination is shorter than 36
- **`IFormattable.ToString(string? format, IFormatProvider? provider)`**
  - Behaviour: Canonical text for a null or empty format; the provider is ignored
  - Failure: `FormatException` for a non-empty format specifier
- **`ISpanFormattable.TryFormat(…, ReadOnlySpan<char> format, IFormatProvider? provider)`**
  - Behaviour: Same text through the span interface
  - Failure: `false` and no output for a non-empty specifier or a short destination
- **`IUtf8SpanFormattable.TryFormat(…, ReadOnlySpan<char> format, IFormatProvider? provider)`**
  - Behaviour: Same text as ASCII bytes
  - Failure: Same as above

### 10.8 Comparison and equality

- **`Equals(Identifier other)`, `Equals(object? other)`**: Byte-identical fields: `header`, `Randomness`, `salt`
- **`GetHashCode()`**: `HashCode.Combine(header, Randomness, salt)`
- **`CompareTo(Identifier other)`**: `header`, then `Randomness` as `UInt128`, then `salt`
- **`CompareTo(object? other)`**: Returns `1` for anything that is not an `Identifier`, including `null`
- **`==`, `!=`**: `Equals`
- **`<`, `<=`, `>`, `>=`**: `CompareTo`

### 10.9 Explicit conversions

- **`(string)identifier`**: `ToString()`
- **`(byte[])identifier`**: `ToByteArray()`
- **`(Guid)identifier`**: `ToGuid()`

### 10.10 Interfaces

- **`IEquatable<Identifier>`**
  - Implemented members: `Equals(Identifier)`
  - Behaviour: Field equality
- **`IComparable<Identifier>`, `IComparable`**
  - Implemented members: `CompareTo`
  - Behaviour: Ordering described in §4
- **`IParsable<Identifier>`**
  - Implemented members: `Parse(string, IFormatProvider?)`, `TryParse(string?, IFormatProvider?, out)`
  - Behaviour: Forwards to the members above; the provider is ignored
- **`ISpanParsable<Identifier>`**
  - Implemented members: `Parse(ReadOnlySpan<char>, IFormatProvider?)`, `TryParse(…)`
  - Behaviour: Same
- **`IUtf8SpanParsable<Identifier>`**
  - Implemented members: `Parse(ReadOnlySpan<byte>, IFormatProvider?)`, `TryParse(…)`
  - Behaviour: Same
- **`IFormattable`**
  - Implemented members: `ToString(string?, IFormatProvider?)`
  - Behaviour: Canonical text; non-empty specifier refused
- **`ISpanFormattable`**
  - Implemented members: `TryFormat(Span<char>, out int, ReadOnlySpan<char>, IFormatProvider?)`
  - Behaviour: Canonical text; non-empty specifier refused
- **`IUtf8SpanFormattable`**
  - Implemented members: `TryFormat(Span<byte>, out int, ReadOnlySpan<char>, IFormatProvider?)`
  - Behaviour: Canonical ASCII text; non-empty specifier refused
- **`IEqualityOperators<Identifier, Identifier, bool>`**
  - Implemented members: `==`, `!=` (static abstract)
  - Behaviour: Satisfied by the public operators
- **`IComparisonOperators<Identifier, Identifier, bool>`**
  - Implemented members: `<`, `<=`, `>`, `>=` plus equality operators
  - Behaviour: Satisfied by the public operators

All interface implementations are explicit: they never appear in a signature of the type itself, and they exist for generic callers (`T : IParsable<T>`, buffer writers over `T : ISpanFormattable`, generic math). No public member takes an `IFormatProvider` — a canonical identifier has exactly one culture, so the parameter would only ever be `null`. A non-empty format specifier is refused rather than ignored: there is no second form a specifier could select (§10.7).

The struct carries `[DebuggerDisplay("{ToString(),nq}")]`, so a debugger shows the canonical text.

### 10.11 Converters

- **`IdentifierJsonConverter`**: `System.Text.Json` binding: reads and writes the quoted 36-character text; failures are `JsonException` wrapping the parse reason (§9)
- **`IdentifierTypeConverter`**: `TypeConverter` binding between `Identifier` and `string` or `byte[]`, both directions; a parse failure surfaces as the underlying `FormatException`/`ArgumentException`

---

## 11. Usage guide

### 11.1 Constants and bounds

```csharp
Span<char> textBuffer = stackalloc char[Identifier.TextLength];        // 36
Span<byte> binaryBuffer = stackalloc byte[Identifier.ByteLength];      // 24
Span<byte> tailBuffer = stackalloc byte[Identifier.RandomnessLength];  // 12
// Identifier.SaltLength == 4: the salt word as stored in the binary form

long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
bool encodable = now >= Identifier.MinimumUnixMilliseconds && now <= Identifier.MaximumUnixMilliseconds;

Identifier floor = Identifier.MinValue;     // same bits as Empty
Identifier ceiling = Identifier.MaxValue;   // largest value whose Time is valid
```

### 11.2 Generation

```csharp
Identifier live = Identifier.New();                                           // current millisecond, fresh salt
Identifier backfilled = Identifier.New(DateTimeOffset.UtcNow.AddMinutes(-5)); // past millisecond, own tail, floor untouched

Span<byte> tail = stackalloc byte[Identifier.RandomnessLength];
RandomNumberGenerator.Fill(tail);

Identifier fixture = Identifier.New(DateTimeOffset.UtcNow, tail);             // fixed tail, fresh salt
Identifier repeatable = Identifier.New(DateTimeOffset.UtcNow, tail, 0x12345); // fully reproducible

// Identifier.New(DateTimeOffset.UnixEpoch.AddMilliseconds(-1));  // ArgumentOutOfRangeException
// Identifier.New(DateTimeOffset.UtcNow, stackalloc byte[11]);    // ArgumentException
// Identifier.New(DateTimeOffset.UtcNow, tail, 1u << 20);         // ArgumentOutOfRangeException: salt exceeds 20 bits
```

### 11.3 Field readers

```csharp
DateTimeOffset created = live.Time;            // UTC
long milliseconds = live.UnixTimeMilliseconds;
ushort node = live.Node;                       // 16-bit process tag
UInt128 tailValue = live.Randomness;           // 96-bit tail as one number
uint salt = live.Salt;                         // 20-bit salt

bool unset = Identifier.Empty.IsEmpty;         // true
bool minted = live.IsEmpty;                    // false
```

### 11.4 Text and binary round trips

```csharp
string text = live.ToString();                             // 36 characters, upper case

Identifier fromString = Identifier.Parse(text);
Identifier fromChars = Identifier.Parse(text.AsSpan());
Identifier fromUtf8 = Identifier.Parse(Encoding.ASCII.GetBytes(text));

bool parsedText = Identifier.TryParse(text, out Identifier viaTryParse);
bool parsedChars = Identifier.TryParse(text.AsSpan(), out _);
bool parsedUtf8 = Identifier.TryParse(Encoding.ASCII.GetBytes(text), out _);

Span<char> chars = stackalloc char[Identifier.TextLength];
bool formatted = live.TryFormat(chars, out int charsWritten);      // true, 36
Span<byte> ascii = stackalloc byte[Identifier.TextLength];
bool formattedUtf8 = live.TryFormat(ascii, out int bytesWritten);  // true, 36 ASCII bytes
bool tooShort = live.TryFormat(Span<char>.Empty, out _);           // false, nothing written

byte[] bytes = live.ToByteArray();                                 // 24
Identifier fromBytes = Identifier.FromBytes(bytes);
bool bytesParsed = Identifier.TryFromBytes(bytes, out Identifier viaTryBytes);
Span<byte> destination = stackalloc byte[Identifier.ByteLength];
bool written = live.TryWriteBytes(destination, out int bytesWritten2); // true, 24

// Identifier.FromBytes(bytes.AsSpan(0, 23)); // ArgumentException: expected exactly 24 bytes
```

### 11.5 Decode diagnostics

```csharp
IdentifierParseResult result = Identifier.Decode(input); // string?, ReadOnlySpan<char> or ReadOnlySpan<byte>

string message = result switch
{
    Identifier value                          => $"valid: {value}",
    IdentifierEmptyInput                      => "empty input",
    IdentifierInvalidLength(var actual)       => $"want 36 characters, got {actual}",
    IdentifierInvalidCharacter(var at, var c) => $"'{c}' at position {at} is not base-32",
    IdentifierInvalidTime(var milliseconds)   => $"timestamp {milliseconds} is out of range",
};
```

### 11.6 Comparison, equality and sorting

```csharp
bool equal = live == fromString;             // true: same value
bool different = live != repeatable;
bool earlier = backfilled < live;
bool laterOrEqual = live >= backfilled;
int order = live.CompareTo(backfilled);
int hash = live.GetHashCode();
bool boxedEqual = live.Equals((object)fromString);
int boxedOrder = ((IComparable)live).CompareTo("not an identifier"); // 1: other types sort after

Identifier[] sorted = [.. new[] { live, backfilled, floor }.Order()];
var unique = new HashSet<Identifier> { live, fromString, backfilled }; // 2 entries
```

### 11.7 Explicit conversions

```csharp
string asText = (string)live;
byte[] asBytes = (byte[])live;
Guid asGuid = (Guid)live;
```

### 11.8 Generic interfaces

```csharp
static T ParseGeneric<T>(string text) where T : IParsable<T> => T.Parse(text, provider: null);
static bool TryParseChars<T>(ReadOnlySpan<char> text, out T value) where T : ISpanParsable<T> => T.TryParse(text, provider: null, out value);
static bool TryParseUtf8<T>(ReadOnlySpan<byte> utf8Text, out T value) where T : IUtf8SpanParsable<T> => T.TryParse(utf8Text, provider: null, out value);
static bool FormatChars<T>(Span<char> destination, T value, out int written) where T : ISpanFormattable => value.TryFormat(destination, out written, format: default, provider: null);
static bool FormatUtf8<T>(Span<byte> destination, T value, out int written) where T : IUtf8SpanFormattable => value.TryFormat(destination, out written, format: default, provider: null);

Identifier fromGeneric = ParseGeneric<Identifier>(text);
IFormattable formattable = live;
string canonical = formattable.ToString(format: null, CultureInfo.InvariantCulture);
// formattable.ToString("N", null) throws FormatException

static T Max<T>(T left, T right) where T : IComparisonOperators<T, T, bool> => left > right ? left : right;
static bool Same<T>(T left, T right) where T : IEqualityOperators<T, T, bool> => left == right;

Identifier newest = Max(live, backfilled);
bool same = Same(live, fromString);
```

### 11.9 JSON serialization

```csharp
string json = JsonSerializer.Serialize(live);                          // "\"06GZ4EN6…\""
Identifier roundTrip = JsonSerializer.Deserialize<Identifier>(json)!;

try
{
    JsonSerializer.Deserialize<Identifier>("\"not-an-identifier\"");
}
catch (JsonException exception)
{
    // exception.Message carries the parse reason; exception.InnerException is the FormatException
}
```

### 11.10 TypeConverter

```csharp
TypeConverter converter = TypeDescriptor.GetConverter(typeof(Identifier));

string textForm = (string)converter.ConvertToInvariantString(live)!;
Identifier fromText = (Identifier)converter.ConvertFromInvariantString(textForm)!;

byte[] binaryForm = (byte[])converter.ConvertTo(live, typeof(byte[]))!;
Identifier fromBinary = (Identifier)converter.ConvertFrom(binaryForm)!;
```

### 11.11 GUID projection

```csharp
Guid key = live.ToGuid();     // RFC 9562 version 7
Guid same = (Guid)live;       // identical result
// There is no member that maps a Guid back to an Identifier.
```

---

## 12. Persistence

- **PostgreSQL**
  - Column: `bytea` (24 bytes) or `char(36)`
  - Note: `bytea` compares byte-wise; a text column needs `COLLATE "C"` (§4)
- **SQL Server**
  - Column: `BINARY(24)`
  - Note: Not `uniqueidentifier`: that type does not compare byte-wise — it weighs the tail before the head, which is why `NEWSEQUENTIALID()` exists — so a projected GUID column neither sorts by creation time nor appends at the end of the key range. The projection also loses 58 bits (§8)
- **MySQL / MariaDB**
  - Column: `BINARY(24)`, or `CHAR(36) CHARACTER SET ascii COLLATE ascii_bin`
  - Note: A non-binary collation breaks the sort (§4)
- **SQLite**
  - Column: `BLOB`
  - Note: BLOB comparison is byte-wise
- **Oracle**
  - Column: `RAW(24)`, or `VARCHAR2` with `COLLATE BINARY`
  - Note: Any `NLS_SORT` other than `BINARY` is a linguistic weight sequence
- **MongoDB**
  - Column: `BinData` `_id`, compared byte-wise by BSON
  - Note: A string `_id` under a non-`simple` collation does not keep the order
- **Cassandra / ScyllaDB**
  - Column: `blob` partition and clustering keys, compared as unsigned bytes
  - Note: A `text` key compares as UTF-8, which for this alphabet is also code-point order, but stores 36 bytes instead of 24

Per-engine ordering, for a column that has to be text:

- **PostgreSQL**
  - Sorts by creation order: `text COLLATE "C"`
  - Does not: The usual cluster default (`en_US.UTF-8`) — locale collation ignores and reweights characters
- **SQL Server**
  - Sorts by creation order: `CHAR(36)` under a `*_BIN` or `*_BIN2` collation
  - Does not: The default `*_CI_AS` Windows collations weigh case and accent; `SQL_*_CI_AS` legacy collations weigh dictionary-style
- **MySQL / MariaDB**
  - Sorts by creation order: `CHAR(36 CHARACTER SET ascii) COLLATE ascii_bin` (or `latin1_bin`, `utf8mb4_bin`)
  - Does not: The `*_ci` family and the `utf8mb4_0900_ai_ci` default fold case and accents
- **SQLite**
  - Sorts by creation order: `TEXT` (the default comparison is byte-wise)
  - Does not: `COLLATE NOCASE` is documented as an ASCII-only letter fold, not as an order guarantee
- **Oracle**
  - Sorts by creation order: `VARCHAR2 … COLLATE BINARY`
  - Does not: Any `NLS_SORT` other than `BINARY`

```csharp
// ORM property mapping example: keep the struct in code, persist the bytes.
configuration.Property(order => order.Id)
    .HasColumnType("bytea")
    .HasConversion(
        value => value.ToByteArray(),
        bytes => Identifier.FromBytes(bytes));
```

New values land at the end of the key range, so a B-tree index appends instead of scattering — the usual reason to prefer this over a random GUID for a clustered key. Both forms are fixed width, so neither needs a length prefix: 24 bytes, or 36 ASCII characters.

An upper persistence model that serializes an `Identifier` property as its 36-character text form can use it as the primary key of a `character varying(36)` column, or store the 24 bytes directly in a binary column; the database itself does not generate or validate the value.

### 12.1 What the parameter costs

The three spellings a driver can be handed are not the same size.

- **`id.ToByteArray()`**
  - Declared width: `Binary` / `VarBinary`, `Size = 24`; PostgreSQL `bytea`; MySQL `BINARY(24)`
  - Bytes on the wire: 24
  - Use when: The default. Matches the column, and `FromBytes` reads it straight back
- **`id.ToString()`**
  - Declared width: `NVarChar`, `Size = 36`
  - Bytes on the wire: 72 (UTF-16)
  - Use when: The column is `char(36)`, or the value crosses a boundary that cannot carry bytes
- **`Convert.ToHexString(id.ToByteArray())`**
  - Declared width: `VarChar` / `NVarChar`, `Size = 48`
  - Bytes on the wire: 48 or 96
  - Use when: Only when a text-only channel insists on hex — it is a third wider than the text form and needs a hex decode at the far end

`Size` matters more than the type. A SQL Server parameter sized below the value truncates silently rather than failing, so a `VarBinary` declared at 16 sends the first sixteen bytes of a 24-byte identifier and lands on the wrong row, and `NVarChar` at 36 truncates a 48-character hex string the same way. Fixed widths of exactly 24, 36 and 48 keep the driver and the column in agreement.

Width is the cost this key pays visibly. InnoDB repeats the primary key in every secondary index leaf, so 24 bytes where a version 7 GUID would be 16 adds 8 bytes per secondary entry per row; PostgreSQL's B-trees repeat the same key in each index that covers the column, so the multiplier is the number of indexes rather than the height of the tree. Where that arithmetic hurts, the 128-bit projection (§8) is the way back, and what it gives up is the node tag, 22 tail bits and the salt.

---

## 13. Limits

- **Granularity**: 1 ms. Values created in the same millisecond are ordered per process, but the millisecond is all different processes agree on
- **Text sorting**: Order comes out of a byte-wise or code-point-wise comparison and nothing else. A locale collation, a `*_ci` weight table, or a binary collation applied to text that was lower-cased on the way in all break it while still returning a plausible sequence — §12 lists the safe spelling per engine
- **Supplied times**: `New(time)` and `New(time, randomness)` write the millisecond the caller hands over, so a backfilled value sorts with the instant it claims, not with the moment it was minted. "Sorted text is creation order" holds only for values the generator made
- **Predictability**: The run position is readable from the first 32 characters; only the salt is not. See §7
- **Node tag**: 16 random bits per process. Two processes can share a tag, and a shared tag carries no meaning beyond provenance
- **Clock**: The floor protects one process only. A machine whose clock jumps forward by hours makes the identifiers minted in that window sort accordingly. A clock that reads past year 9999 is clamped to the last encodable millisecond, so those values stay readable but all carry the same stamp until the real clock catches up
- **Projection**: Lossy and one-way (§8); a GUID column cannot hold the full 180 bits
- **Range**: Years 1970 – 9999. The 48-bit field could reach year 10889, but those values are refused so that `Time` always works
- **Width**: Fixed at 24 bytes and 36 characters, with no reader for a shorter value and no reader for a longer span of bytes
- **Unassigned value**: `default(Identifier)` is a legal identifier — `Empty`, the epoch with a zero tail and salt — not a null. `IsEmpty` is the escape hatch; a column that can legitimately arrive unset wants a nullable `Identifier?` or a database `NOT NULL` with an application-side guard, because a hundred unset rows are a hundred attempts to insert the same primary key
- **Non-canonical bytes**: A binary form whose last word exceeds 20 bits is refused rather than masked, because accepting it would create a spelling that no identifier can produce
