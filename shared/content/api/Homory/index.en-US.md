---
title: "Homory"
locale: en-US
namespace: Homory
order: 90
summary: "The Homory namespace provides the 180-bit time-ordered `Identifier`, including binary and canonical text forms, GUID projection, parse diagnostics and serialization conventions."
---
# Homory

The main public type in the Homory namespace is `Identifier`, a 180-bit identifier ordered by creation time with controlled unpredictability that round-trips between canonical text and binary forms.

- [Identifier](/en-US/Homory/Identifier/): a 180-bit identifier type — 24 bytes in binary form, 36 characters in text form, ordered by creation time down to the individual value, with a per-value random salt that keeps consecutive values apart.

## Public types

- `Identifier`: time-ordered 180-bit value type
- `IdentifierParseResult`: union return type of `Identifier` and `IdentifierParseFailure`
- `IdentifierParseFailure`: closed parse-failure base type, with `IdentifierEmptyInput`, `IdentifierInvalidLength`, `IdentifierInvalidCharacter` and `IdentifierInvalidTime`
- `IdentifierJsonConverter`, `IdentifierTypeConverter`: `System.Text.Json` and `TypeConverter` adapters
