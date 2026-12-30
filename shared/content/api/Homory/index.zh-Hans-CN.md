---
title: "Homory"
locale: zh-Hans-CN
namespace: Homory
order: 90
summary: "Homory 命名空间提供 180 位时间有序标识符 `Identifier`，覆盖二进制、规范文本、GUID 投影、解析诊断与序列化约定。"
---
# Homory

Homory 命名空间的核心公共类型是 `Identifier`，用于生成按创建时间排序、可预测性受控且可在文本与二进制之间往返的 180 位标识符。

- [Identifier](/zh-Hans-CN/Homory/Identifier/)：180 位标识符类型，二进制形式 24 字节，文本形式 36 个字符，按创建时间排序且精确到单个值，并以每值随机的盐使相邻值保持间隔。

## 公共类型

- `Identifier`：时间有序的 180 位值类型
- `IdentifierParseResult`：`Identifier` 与 `IdentifierParseFailure` 的联合返回类型
- `IdentifierParseFailure`：封闭的解析失败基类型，包含 `IdentifierEmptyInput`、`IdentifierInvalidLength`、`IdentifierInvalidCharacter`、`IdentifierInvalidTime`
- `IdentifierJsonConverter`、`IdentifierTypeConverter`：`System.Text.Json` 与 `TypeConverter` 适配器
