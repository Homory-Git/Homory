---
title: "Homory"
locale: zh-Hans-CN
namespace: Homory
order: 90
summary: "Homory 命名空间提供 180 位时间有序标识符 `Identifier`，涵盖二进制与规范文本格式、GUID 投影、解析诊断及序列化约定。"
---
# Homory

Homory 命名空间的核心公开类型是 `Identifier`。它表示一个 180 位的值，按创建时间排序，同时控制可预测性，并支持在规范文本和二进制格式之间无损往返。

- [Identifier](/zh-Hans-CN/Homory/Identifier/)：180 位标识符类型，二进制形式 24 字节，文本形式 36 个字符；排序精度到单个值，并通过每个值独立的随机盐把相邻值隔开。

## 公共类型

- `Identifier`：时间有序的 180 位值类型
- `IdentifierParseResult`：`Identifier` 与 `IdentifierParseFailure` 的联合返回类型
- `IdentifierParseFailure`：封闭的解析失败基类型，包含 `IdentifierEmptyInput`、`IdentifierInvalidLength`、`IdentifierInvalidCharacter`、`IdentifierInvalidTime`
- `IdentifierJsonConverter`、`IdentifierTypeConverter`：分别适配 `System.Text.Json` 与 `TypeConverter` 的转换器
