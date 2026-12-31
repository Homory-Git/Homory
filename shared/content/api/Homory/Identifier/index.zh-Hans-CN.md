---
title: "Homory/Identifier"
locale: zh-Hans-CN
namespace: Homory.Identifier
order: 100
summary: "`Identifier` 是 180 位标识符类型：二进制 24 字节，文本 36 个字符，按创建时间排序且精度到单个值，并通过每个值独立的随机盐拉开相邻值的间距。"
---
# Identifier

`Identifier` 是一个 180 位标识符类型：二进制形式占 24 字节，文本形式占 36 个字符，按创建时间排序且精度到单个值，并通过每个值独立的随机盐拉开相邻值的间距。本文档是该类型的技术与使用参考。

---

## 1. 概要

- **二进制大小**：24 字节（`ByteLength = 24`）
- **文本大小**：36 个字符（`TextLength = 36`）
- **位分布**：48 位时间 + 16 位节点标签 + 96 位尾部 + 20 位盐 = 180 位
- **非时间熵**：132 位
- **时间分辨率**：1 毫秒（UTC），仅凭值本身即可还原
- **可编码时间范围**：1970-01-01T00:00:00Z 至 9999-12-31T23:59:59.999Z
- **排序**：字节序、数值序、文本序与生成顺序一致，精度到单个值
- **相邻值**：两个相邻值之间不是简单的步长 1，而是相差一个尾部步长加两个独立盐之差，平均约为一整个盐空间（约 10⁶），因此不会呈现机械的 `+1` 规律
- **内存分配**：每个标识符不产生堆分配。CSPRNG 数据按块池化，每个值摊销 12 个尾部字节加 4 字节盐字，即每值 16 字节；尾部池每 340 个值补充一次，盐流每 4 096 个值补充一次。活动块使用期间会在线程池上预先填充下一块，因此换块时通常不必在生成器锁内等待 CSPRNG 填充；生成器状态在首次生成标识符时才初始化，解析、格式化与比较不会触发它
- **不安全代码**：无。实现使用 span、`BinaryPrimitives`、`Interlocked` 与一把锁
- **GUID 形式**：`ToGuid()` 投影到 RFC 9562 版本 7 的 `Guid`，投影是单向且有损的

一个真实值可以拆解如下：

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9PNYKX
01 A1 F2 3A A6 11 | D9 1A | 44 D7 44 9C 05 7B 6F 46 C6 98 65 36 | 00 0A FA 7D
   time = 1795065292305 ms = 2026-11-19T05:14:52.305Z
   node = 0xD91A = 55578
   tail = 44D7449C057B6F46C6986536（96 位）
   salt = 0x0AFA7D = 719485        （20 位，位于 32 位字的低位）
```

同一进程同一毫秒内紧接着生成的下一个值，尾部加 1，因此仍紧排在它之后；盐会重新随机，因此两段文本并不相邻，数值间隔为 1 220 267 而不是 1：

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9P NYKX   tail … 6986536   salt 719485
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9Q V698   tail … 6986537   salt 891176
                                └ 32 个前缀字符中有 31 个相同
```

进入下一毫秒后会从一个无关的基准重新开始，此时只有前 12 个字符（时间与节点标签）保持一致：

```text
06GZ4EN62BCHM3CM4X1G9N66W3NXZ0R9 2MCJ   ms 1795065292306   tail 0D94274304D4C6E0EBDF8309
```

---

## 2. 二进制布局

采用大端字节序：最高有效字节最先存储、传输和比较。

- **179–132 位**
  - 字节：0–5
  - 字段：Unix 毫秒时间戳（UTC），48 位
  - 来源：`DateTimeOffset.UtcNow`，并受永不回退的时钟下限保护
  - 用途：排序键，同时也是 `Time` 的全部依据
- **131–116 位**
  - 字节：6–7
  - 字段：节点标签，16 位
  - 来源：每个进程抽取一次 CSPRNG 随机值
  - 用途：区分共享同一毫秒的多个进程，并标记来源
- **115–20 位**
  - 字节：8–19
  - 字段：尾部，96 位
  - 来源：每毫秒一个随机基准，同一毫秒内每个值递增 1
  - 用途：唯一性与毫秒内的顺序
- **19–0 位**
  - 字节：20–23
  - 字段：盐，20 位
  - 来源：每个值取一个 CSPRNG 字的低 20 位
  - 用途：打散前后两个生成值之间的步进

盐使用 32 位字的低 20 位，因此字节 20–23 是高 12 位为 0 的 20 位值。任何人造字节串若在该位置携带超过 20 位，都会被当作非规范形式拒绝（见 §9）；文本形式也无法表达这种值，因为 20 位恰好对应四个 5 位符号。

内存布局与上述二进制布局一致：

- **`header`（`ulong`）**
  - 保存：`time << 16 | node`
  - 读取方式：`UnixTimeMilliseconds => (long)(header >> 16)`，`Node => (ushort)header`
- **`randomHigh`（`ulong`）**
  - 保存：尾部字节 8–15
  - 读取方式：`Randomness` 的高 64 位
- **`randomLow`（`uint`）**
  - 保存：尾部字节 16–19
  - 读取方式：`Randomness` 的低 32 位
- **`salt`（`uint`）**
  - 保存：盐值，对应字节 20–23
  - 读取方式：`Salt => salt`

`CompareTo` 先比较 `header`，再把尾部作为单个 96 位 `UInt128` 比较，最后比较 `salt`；`Equals` 与 `GetHashCode` 同样基于这三个组成部分。无符号字序与大端字节序一致，因此内存比较、`BINARY(24)` 比较和 `CHAR(36)` 比较得到相同的大小关系。盐位于最后一个字段，它只影响相邻值看起来隔了多远，不会改变任何值在排序中的位置。

值在传输时是 24 字节，结构体在内存中同样是 24 字节：8 + 8 + 4 + 4，无填充。

---

## 3. 文本形式

- **字母表**
  - 选择：Crockford Base32 字母表 `0123456789ABCDEFGHJKMNPQRSTVWXYZ`
  - 理由：符号按 ASCII 升序排列，因此按字符顺序比较文本等同于比较数值。RFC 4648 Base32 不满足这一点，因为它的数字排在字母之后
- **未采用的 Crockford 规则**
  - 选择：不设校验字符，不折叠 `I`/`L`/`O`/`U`，不使用 `-` 分隔符
  - 理由：任意一项都会让同一个值拥有多种拼写，破坏双射与规范文本的可信度。`O` 会被直接拒绝，不会当作 `0` 读取；连字符也会被拒绝，不会跳过
- **长度**
  - 选择：固定 36 个字符
  - 理由：180 位除以每符号 5 位，恰好没有余数
- **规范性**
  - 选择：180 是 5 的整数倍，因此符号映射构成双射
  - 理由：每个被接受的字符串重新编码后都等于自身，不存在两个不同字符串解码为同一个值的情况
- **大小写**
  - 选择：输出大写，输入不区分大小写
  - 理由：小写输入不会产生同一值的第二种编码
- **`I`、`L`、`O`、`U`**
  - 选择：不属于字母表，直接拒绝而不是折叠为 `1`、`1`、`0`、`0`
  - 理由：折叠会让两个不同字符串对应同一个标识符
- **结构**
  - 选择：第 1–32 个字符承载时间、节点标签与尾部，第 33–36 个字符承载盐
  - 理由：前缀按每 5 字节编成 8 个符号，可直接从存储字切分；盐是独立的 20 位，恰好编成 4 个符号
- **前缀**
  - 选择：前 12 个字符承载时间与节点标签
  - 理由：同进程、同毫秒生成的值，前 12 个字符完全相同
- **格式变体**
  - 选择：无，每个值只有一种表示
  - 理由：没有需要规范化的多种形式，格式说明符也没有第二种形式可选（见 §10.7）

---

## 4. 排序

- **`byte[]`、`BINARY(24)`、`BLOB`、`bytea`**
  - 是否按创建顺序排序：是
  - 要求：逐字节比较
- **`char(36)` 文本**
  - 是否按创建顺序排序：是
  - 要求：使用按码点比较的排序规则，二进制排序或序数排序是可靠的保证
- **内存中的 `Identifier`**
  - 是否按创建顺序排序：是
  - 要求：`CompareTo`、`<` / `>`、LINQ `OrderBy`
- **投影为 .NET 文本的 `Guid`**
  - 是否按创建顺序排序：是，按进程成立
  - 要求：`Guid.ToString()` 按大端字段顺序展示各字段
- **投影为 SQL Server `uniqueidentifier` 的 `Guid`**
  - 是否按创建顺序排序：**否**
  - 要求：该类型先比较值尾再比较值头，因此对版本 7 GUID 列执行 `ORDER BY` 既不会得到创建顺序，也不会得到插入顺序

在单个进程内，排序精度到单个值而不只是毫秒：每个新值占用当前运行中的下一个位置，而表示该位置的尾部位于盐之前，所以比较结果仍然由运行顺序决定。跨进程时，同一毫秒内的值属于互不相关的随机基准，它们的相对顺序没有意义，因为毫秒是不同进程唯一共享的信息。

值与值的间距和排序是两个独立属性，盐只改变前者。连续两个值相差 `2²⁰ + Δsalt`，大约一百万且不可预测，但排序仍然严格遵循创建时间。

### 4.1 文本顺序为何成立

文本形式定长、纯 ASCII，且最高有效符号在前，因此比较两个文本等同于比较它们的 180 位数值，前提是排序规则按符号比较。Crockford 字母表本身是单调的：`0`–`9` 占据 `0x30`–`0x39`，随后字母从 `A` 到 `Z` 递增并去掉 `I`、`L`、`O`、`U`，32 个符号按顺序恰好表示它们对应的 5 位值。排在前面的符号，其码点始终小于排在后面的符号。对规范文本做大小写不敏感比较也具有同样效果，因此可以保持创建顺序。

唯一会出问题的情况是文本中混入了小写字母，同时列又使用二进制排序规则。规范输出始终为大写，因此这只影响手工写入或在写入过程中被转成小写的列。§12 列出了各数据库引擎可用的安全排序规则。

---

## 5. 时间还原

```csharp
Identifier id = Identifier.New();
DateTimeOffset created = id.Time;            // UTC，Offset == TimeSpan.Zero
long milliseconds = id.UnixTimeMilliseconds; // 原始 48 位字段
```

- **公式**：`DateTimeOffset.FromUnixTimeMilliseconds((long)(header >> 16))`
- **精度**：1 毫秒，不保存亚毫秒信息
- **下界**：0 ms 对应 1970-01-01T00:00:00Z；更早的时间会被拒绝，因为时间字段是无符号数
- **上界**：`253_402_300_799_999` ms，即 `DateTimeOffset.MaxValue` 截断到毫秒
- **余量**：48 位字段理论上可表示到 281 474 976 710 655 ms（公元 10889 年），但超出上界约 9.97% 的值会被拒绝，从而保证合法标识符调用 `Time` 时不会抛异常
- **输入范围**：任何 `DateTimeOffset` 转换后的毫秒数都不会超出 48 位字段容量，因此传入时间只可能在下界处失败
- **查询边界**：`MinValue` 是零节点标签、零尾部、零盐的 Unix 纪元；`MaxValue` 是 `Time` 仍然合法的最大值

---

## 6. 唯一性

- **单进程、同一毫秒**：不可能重复；运行位置每次恰好前进一步，且同一时刻只有一个线程持有生成器锁
- **单进程、不同毫秒**：时间戳字段不同，值必然不同
- **跨进程**：同一毫秒内由节点标签区分；节点标签相同时由尾部区分；尾部相同时仍由盐区分

因此，出现重复需要两个进程抽到同一个 16 位节点标签（概率 1/65 536），在同一毫秒内生成值，并且两个随机运行在全部 116 个随机位上相撞。若在 `M` 个不同毫秒内共生成 `k` 个值，则一次碰撞的联合上界约为 `M² · k / 2¹¹⁶`：

- **60 000（1 分钟）**
  - k（每毫秒值数）：100
  - 任意重复的上界：约 5 × 10⁻²⁴
- **3 600 000（1 小时）**
  - k（每毫秒值数）：100
  - 任意重复的上界：约 2 × 10⁻²⁰
- **86 400 000（1 天）**
  - k（每毫秒值数）：1 000
  - 任意重复的上界：约 9 × 10⁻¹⁷

即便如此，仍建议在列上保留 `UNIQUE` 约束：它几乎没有成本，也能补上概率论证之外的保障。

---

## 7. 不可猜测性

- **观测到一个标识符**：可以得到它的创建毫秒、16 位节点标签与自身的盐；毫秒可排序本身就是信息代价
- **观测到两个标识符**：二者创建毫秒的间隔可直接从前 12 个字符读出
- **观测到一串标识符**：可以推断创建速率；统计每小时或每天生成的数量，就能暴露系统的流量规模
- **观测到标识符，且处于同一毫秒**：该毫秒内下一个值的尾部是 `+1`，因此前 32 个字符可预测；最后 4 个字符不可预测，因为其中有 20 个新鲜随机位，猜中概率约为 1/1 048 576
- **观测到标识符，进入下一毫秒**：无法推断，下一个值使用全新的 12 字节 CSPRNG 基准，与前一运行无关，同时还有新的盐
- **盲猜任意值**：共有 2¹¹⁶ ≈ 8.3 × 10³⁴ 种候选；如果不知道节点标签，则为 2¹³² ≈ 5.4 × 10³⁹
- **已知毫秒内猜测**：若知道当前运行位置，下一候选只有 2²⁰ 种可能，否则仍需面对完整的 2¹¹⁶ 空间

毫秒内的顺序与可预测性来自同一事实，而盐只影响可预测性中的一部分：

- **下一值在运行中的位置**
  - 仅前缀：可以推导
  - 前缀加盐：仍可从前 32 个字符推导
- **下一值的完整内容**
  - 仅前缀：加 1 即可推导
  - 前缀加盐：无法推导，因为 20 位不可预测的盐位于其后
- **通过计数枚举区间**
  - 仅前缀：可行，每个值都能依次枚举到
  - 前缀加盐：不可行，每次猜错都距离下一个真实值约 2²⁰
- **两个值的先后顺序**
  - 仅前缀：保持
  - 前缀加盐：保持

这是一个明确的权衡：可排序性换来了“值顺序等于生成顺序”，代价是“运行位置可读”。盐消除了最廉价的滥用方式——复制一个值、加一、得到一个看似合理的标识符——但它既不能隐藏相邻值的存在，也不能隐藏排序位置。如果这也属于敏感信息，应把毫秒视为攻击者可推断的单位，或者改由独立进程生成标识符，让各自的随机运行互不相关。

关于时钟也有同样的权衡。时间戳以明文保存，因为排序和 `Time` 都依赖它；发布在 URL 中的标识符因此相当于附带一个公开时钟，积累足够多后可以推算创建速率。`Identifier` 有意不提供混淆变体：偏移或加密时间字段都会破坏排序、时间还原或二者。如果创建速率确实需要保护，应把可排序列保留在内部，对外为每一行另外发放一个无关的不透明令牌。

---

## 8. GUID 投影

`ToGuid()` 把值写入一个 RFC 9562 版本 7 的 `Guid`，适用于列、驱动或服务已经使用 UUID 的场景。

- **`unix_ts_ms`**
  - 大小：48 位
  - 填充自：标识符的时间戳字段，整段复制（`Data1` 为毫秒高 32 位，`Data2` 为低 16 位）
- **`ver`**
  - 大小：4 位
  - 填充自：常量 `7`
- **`rand_a`**
  - 大小：12 位
  - 填充自：尾部第 95–84 位
- **`var`**
  - 大小：2 位
  - 填充自：常量 `10`
- **`rand_b`**
  - 大小：62 位
  - 填充自：尾部第 61–0 位
- **未表示或丢弃的位**
  - 节点标签（16 位）：**未表示**
  - 尾部第 83–62 位（22 位）：**丢弃**
  - 盐（20 位）：**丢弃**

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9PNYKX  ->  01a1f23a-a611-744d-857b-6f46c6986536
```

- **方向**：单向。没有任何成员能把 `Guid` 转换回 `Identifier`
- **损失**：132 个非时间位中丢失 58 位；不同标识符可能得到相同的投影 GUID，因此 GUID 列无法强制 180 位值原有的唯一性
- **版本与变体**：字节映射与 `Guid.CreateVersion7()` 一致
- **字节序**：`Guid.ToByteArray()` 使用混合字节序（`Data1`–`Data3` 为小端，`Data4` 原样）；版本半字节位于 `bytes[7] >> 4`，变体位于 `bytes[8] >> 6`
- **顺序**：在单个进程内，投影 GUID 也按生成顺序输出，因为 `rand_b` 承载了运行位置；但作为 SQL Server `uniqueidentifier` 列时，它们并不按时间排序（见 §4）
- **边界**：`MinValue` 投影为 `00000000-0000-7000-8000-000000000000`；`MaxValue` 投影为该格式允许的最后一个版本 7 GUID

---

## 9. 失败分类

`Decode` 是诊断入口；`Parse` 把失败转为 `FormatException`，`TryParse` 返回 `false`。

- **（合法值）**
  - 原因：合法的 36 字符输入
  - `Parse` 消息：无
- **`IdentifierEmptyInput`**
  - 原因：输入不包含任何字符
  - `Parse` 消息：`The input contains no characters.`
- **`IdentifierInvalidLength(int Actual)`**
  - 原因：长度不等于 36。记录中的 `Unit` 表示单位：文本路径为 `characters`，UTF-8 路径为 `bytes`，因此被拒绝的字节数不会被误报为字符数
  - `Parse` 消息：`Expected 36 characters but found 10 characters.`，UTF-8 输入时为 `Expected 36 characters but found 10 bytes.`
- **`IdentifierInvalidCharacter(int Position, char Character)`**
  - 原因：出现字母表之外的符号，包括 `I`、`L`、`O`、`U` 以及任何高于 `U+007F` 的字符。UTF-8 输入会先解码再报告，因此记录指向 `é` 而不是其首字节对应的 `Ã`；基本平面之外的标量无法用单个 `char` 表示，以 `U+FFFD` 报告
  - `Parse` 消息：`'I' at position 0 is not in the Crockford base-32 alphabet.`
- **`IdentifierInvalidTime(long Actual)`**
  - 原因：形式正确但时间戳超出 `DateTimeOffset.MaxValue`
  - `Parse` 消息：`The encoded time 281474976710655 ms is later than the 253402300799999 ms that a DateTimeOffset can hold.`

`IdentifierParseResult` 是 `Identifier` 与 `IdentifierParseFailure` 的联合类型，`IdentifierParseFailure` 是封闭的记录继承体系，因此对解码结果的 `switch` 会做穷尽性检查，不需要 `default` 分支：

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

字节路径还有两条文本路径没有的规则。首先，`FromBytes` 把字节 20–23 读作大端字，高于 `0x000FFFFF` 的值重新编码后无法保持一致，因此会被拒绝：`FromBytes` 抛出 `ArgumentOutOfRangeException`，`TryFromBytes` 返回 `false`。其次，span 必须**恰好**为 24 字节，不能是“至少 24 字节”：如果传入带有后续数据的缓冲区（例如带帧的数据包或超长的列），那属于帧结构错误，从前面 24 字节读取会把错误偏移的报告成一次成功解码。因此 24 字节和 36 字符是双向唯一接受的宽度，不填充、不修剪、不协商。长度错误在 `FromBytes` 中抛出 `ArgumentException`（`Expected exactly 24 bytes, got 23.`），在 `TryFromBytes` 中返回 `false`。

JSON 转换器保留一处有意设计的拒绝规则，并新增一项保证。期望 `Identifier` 的位置出现 `null` 属于类型形状错误而非格式错误，转换器会直接抛出 `JsonException`，消息为 `Expected a string token to hold an identifier, got Null.`，无论是 `Deserialize<Identifier>("null")` 还是非空对象的属性都会如此。对于 `Identifier?`，`null` 不会进入转换器，框架会先处理空值，属性最终保持未设置状态。其他无法解码的情况（长度错误、字母表外字符、时间越界）都会转换为 `JsonException`，其消息沿用 `Parse` 的说明，内部异常保存原始 `FormatException`，因此 `JsonSerializer` 的调用方不会看到未包装的 `FormatException`，只需捕获一种异常类型。带转义的 JSON 字符串（如 `\u0030`、`\"`）会先反转义再解码。多段 token 只有在总长度恰好为 36 字节时才按原始字节复制；过短或过长的分段值改走字符串解码路径，因为 `TryCopyTo` 对任何长度足够的序列都会报告成功，直接解码过短的缓冲区会读到 token 中并不存在的字节。`HandleNull` 保持默认值：标识符没有 null 形式，只有 `Empty`。

---

## 10. 公开 API

### 10.1 常量

- **`ByteLength`**
  - 类型：`int`
  - 值：24
  - 含义：二进制形式的字节数
- **`TextLength`**
  - 类型：`int`
  - 值：36
  - 含义：文本形式的字符数
- **`RandomnessLength`**
  - 类型：`int`
  - 值：12
  - 含义：二进制形式中尾部的字节数
- **`SaltLength`**
  - 类型：`int`
  - 值：4
  - 含义：二进制形式中盐字段的字节数
- **`MinimumUnixMilliseconds`**
  - 类型：`long`
  - 值：0
  - 含义：最早可编码的时间戳
- **`MaximumUnixMilliseconds`**
  - 类型：`long`
  - 值：253_402_300_799_999
  - 含义：最晚可编码的时间戳

### 10.2 范围与未设置值

- **`MinValue`**
  - 种类：`static readonly Identifier`
  - 含义：最小合法值，与 `Empty` 的位模式相同：Unix 纪元、零节点标签、零尾部、零盐
- **`MaxValue`**
  - 种类：`static readonly Identifier`
  - 含义：`Time` 仍然合法的最大值——最大时间戳、全 1 的节点标签、尾部与盐
- **`Empty`**
  - 种类：`static readonly Identifier`
  - 含义：`default(Identifier)`，即未赋值字段持有的值
- **`IsEmpty`**
  - 种类：实例属性
  - 含义：当且仅当值等于 `Empty` 时为 `true`；正常生成不会产生该值

### 10.3 实例属性

- **`Time`**
  - 类型：`DateTimeOffset`
  - 含义：创建时间，始终为 UTC（`Offset == TimeSpan.Zero`）
- **`UnixTimeMilliseconds`**
  - 类型：`long`
  - 含义：原始 48 位时间戳字段
- **`Node`**
  - 类型：`ushort`
  - 含义：生成该值的进程的 16 位标签
- **`Randomness`**
  - 类型：`UInt128`
  - 含义：96 位尾部，作为单个无符号数
- **`Salt`**
  - 类型：`uint`
  - 含义：20 位盐（不会出现高于 `0x000FFFFF` 的值）

### 10.4 生成

- **`New()`**
  - 行为：使用当前 UTC 毫秒，续接进行中的运行，并生成新的盐
  - 抛出：无
- **`New(DateTimeOffset time)`**
  - 行为：使用指定的毫秒；只有该毫秒与当前毫秒一致时才续接现有运行，否则使用独立基准且不改变时钟下限；盐始终是新的
  - 抛出：时间超出可编码范围时抛出 `ArgumentOutOfRangeException`
- **`New(DateTimeOffset time, ReadOnlySpan<byte> randomness)`**
  - 行为：原样采用时间与 12 字节大端尾部，生成新的盐，不影响生成器状态
  - 抛出：尾部不是恰好 12 字节时为 `ArgumentException`；时间非法时为 `ArgumentOutOfRangeException`
- **`New(DateTimeOffset time, ReadOnlySpan<byte> randomness, uint salt)`**
  - 行为：三个输入全部原样采用，不影响生成器状态；相同参数始终得到相同值
  - 抛出：尾部长度错误为 `ArgumentException`；时间或盐超出范围（包括盐超过 20 位）为 `ArgumentOutOfRangeException`

### 10.5 二进制转换

- **`FromBytes(ReadOnlySpan<byte> source)`**
  - 行为：读取恰好 24 个大端字节，并检查时间戳与盐字范围
  - 失败：长度错误为 `ArgumentException`；时间戳或盐越界为 `ArgumentOutOfRangeException`（参数名 `source`）
- **`TryFromBytes(ReadOnlySpan<byte> source, out Identifier value)`**
  - 行为：规则与 `FromBytes` 相同，以 `false` 报告失败
  - 失败：不抛出异常
- **`ToByteArray()`**
  - 行为：返回新的 24 字节数组
  - 失败：无
- **`TryWriteBytes(Span<byte> destination, out int bytesWritten)`**
  - 行为：写入 24 字节；目标过短时返回 `false` 且 `bytesWritten = 0`
  - 失败：不抛出异常

### 10.6 解析与诊断

- **`Parse(string text)`**
  - 行为：解析规范文本
  - 失败：`null` 抛出 `ArgumentNullException`；解码失败抛出携带原因的 `FormatException`
- **`Parse(ReadOnlySpan<char> text)`**
  - 行为：从字符 span 解析
  - 失败：`FormatException`
- **`Parse(ReadOnlySpan<byte> utf8Text)`**
  - 行为：从 ASCII/UTF-8 字节解析
  - 失败：`FormatException`
- **`TryParse(string? text, out Identifier value)`**
  - 行为：规则与 `Parse` 相同
  - 失败：返回 `false`；`null` 字符串不会抛异常
- **`TryParse(ReadOnlySpan<char> text, out Identifier value)`**
  - 行为：从字符 span 解析
  - 失败：返回 `false`
- **`TryParse(ReadOnlySpan<byte> utf8Text, out Identifier value)`**
  - 行为：从 UTF-8 字节解析
  - 失败：返回 `false`
- **`Decode(string? text)`**
  - 行为：返回富结果（值或类型化失败，见 §9）；`null` 解码为 `IdentifierEmptyInput`
  - 失败：永不抛出异常
- **`Decode(ReadOnlySpan<char> text)`**
  - 行为：同上
  - 失败：永不抛出异常
- **`Decode(ReadOnlySpan<byte> utf8Text)`**
  - 行为：同上
  - 失败：永不抛出异常

### 10.7 格式化

- **`ToString()`**
  - 行为：返回规范的 36 字符文本
  - 失败：无
- **`TryFormat(Span<char> destination, out int charsWritten)`**
  - 行为：无分配地写入 36 个字符
  - 失败：目标短于 36 个字符时返回 `false` 且 `charsWritten = 0`
- **`TryFormat(Span<byte> destination, out int bytesWritten)`**
  - 行为：无分配地写入 36 个 ASCII 字节
  - 失败：目标短于 36 字节时返回 `false` 且 `bytesWritten = 0`
- **`IFormattable.ToString(string? format, IFormatProvider? provider)`**
  - 行为：格式为 `null` 或空字符串时返回规范文本，忽略 `provider`
  - 失败：传入非空格式说明符时抛出 `FormatException`
- **`ISpanFormattable.TryFormat(…, ReadOnlySpan<char> format, IFormatProvider? provider)`**
  - 行为：通过 span 接口输出相同文本
  - 失败：格式说明符非空或目标过短时返回 `false` 且不写入内容
- **`IUtf8SpanFormattable.TryFormat(…, ReadOnlySpan<char> format, IFormatProvider? provider)`**
  - 行为：将相同文本输出为 ASCII 字节
  - 失败：同上

### 10.8 比较与相等

- **`Equals(Identifier other)`、`Equals(object? other)`**：逐字段比较 `header`、`Randomness`、`salt`
- **`GetHashCode()`**：`HashCode.Combine(header, Randomness, salt)`
- **`CompareTo(Identifier other)`**：依次比较 `header`、`Randomness`（`UInt128`）、`salt`
- **`CompareTo(object? other)`**：对任何非 `Identifier` 对象（包括 `null`）返回 `1`
- **`==`、`!=`**：等价于 `Equals`
- **`<`、`<=`、`>`、`>=`**：等价于 `CompareTo`

### 10.9 显式转换

- **`(string)identifier`**：调用 `ToString()`
- **`(byte[])identifier`**：调用 `ToByteArray()`
- **`(Guid)identifier`**：调用 `ToGuid()`

### 10.10 接口

- **`IEquatable<Identifier>`**
  - 实现成员：`Equals(Identifier)`
  - 行为：按字段比较相等
- **`IComparable<Identifier>`、`IComparable`**
  - 实现成员：`CompareTo`
  - 行为：排序规则见 §4
- **`IParsable<Identifier>`**
  - 实现成员：`Parse(string, IFormatProvider?)`、`TryParse(string?, IFormatProvider?, out)`
  - 行为：转发到上述成员，忽略 `provider`
- **`ISpanParsable<Identifier>`**
  - 实现成员：`Parse(ReadOnlySpan<char>, IFormatProvider?)`、`TryParse(…)`
  - 行为：同上
- **`IUtf8SpanParsable<Identifier>`**
  - 实现成员：`Parse(ReadOnlySpan<byte>, IFormatProvider?)`、`TryParse(…)`
  - 行为：同上
- **`IFormattable`**
  - 实现成员：`ToString(string?, IFormatProvider?)`
  - 行为：返回规范文本；拒绝非空格式说明符
- **`ISpanFormattable`**
  - 实现成员：`TryFormat(Span<char>, out int, ReadOnlySpan<char>, IFormatProvider?)`
  - 行为：返回规范文本；拒绝非空格式说明符
- **`IUtf8SpanFormattable`**
  - 实现成员：`TryFormat(Span<byte>, out int, ReadOnlySpan<char>, IFormatProvider?)`
  - 行为：返回规范 ASCII 文本；拒绝非空格式说明符
- **`IEqualityOperators<Identifier, Identifier, bool>`**
  - 实现成员：`==`、`!=`（静态抽象）
  - 行为：由公开运算符实现
- **`IComparisonOperators<Identifier, Identifier, bool>`**
  - 实现成员：`<`、`<=`、`>`、`>=` 及相等运算符
  - 行为：由公开运算符实现

所有接口成员均显式实现，不会出现在类型自身的公共签名中，只供泛型调用方使用（如 `T : IParsable<T>`、`T : ISpanFormattable` 的缓冲区写入者或泛型数学）。没有公共成员接收 `IFormatProvider`，因为规范标识符只有一种文化表示，该参数只可能是 `null`。非空格式说明符会被拒绝而不是忽略，因为不存在可供说明符选择的第二种格式（见 §10.7）。

结构体带有 `[DebuggerDisplay("{ToString(),nq}")]`，调试器会直接显示规范文本。

### 10.11 转换器

- **`IdentifierJsonConverter`**：`System.Text.Json` 适配器，读写带引号的 36 字符文本；失败时抛出包装了解析原因的 `JsonException`（见 §9）
- **`IdentifierTypeConverter`**：在 `Identifier` 与 `string` 或 `byte[]` 之间双向转换的 `TypeConverter`；解析失败以底层 `FormatException` 或 `ArgumentException` 呈现

---

## 11. 使用指南

### 11.1 常量与边界

```csharp
Span<char> textBuffer = stackalloc char[Identifier.TextLength];        // 36
Span<byte> binaryBuffer = stackalloc byte[Identifier.ByteLength];      // 24
Span<byte> tailBuffer = stackalloc byte[Identifier.RandomnessLength];  // 12

long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
bool encodable = now >= Identifier.MinimumUnixMilliseconds && now <= Identifier.MaximumUnixMilliseconds;

Identifier floor = Identifier.MinValue;     // 与 Empty 位模式相同
Identifier ceiling = Identifier.MaxValue;   // Time 仍然合法的最大值
```

### 11.2 生成

```csharp
Identifier live = Identifier.New();                                           // 当前毫秒，新的盐
Identifier backfilled = Identifier.New(DateTimeOffset.UtcNow.AddMinutes(-5)); // 过去的毫秒，使用独立尾部，不改变时钟下限

Span<byte> tail = stackalloc byte[Identifier.RandomnessLength];
RandomNumberGenerator.Fill(tail);

Identifier fixture = Identifier.New(DateTimeOffset.UtcNow, tail);             // 固定尾部，新的盐
Identifier repeatable = Identifier.New(DateTimeOffset.UtcNow, tail, 0x12345); // 完全相同，可复现

// Identifier.New(DateTimeOffset.UnixEpoch.AddMilliseconds(-1));  // ArgumentOutOfRangeException
// Identifier.New(DateTimeOffset.UtcNow, stackalloc byte[11]);    // ArgumentException
// Identifier.New(DateTimeOffset.UtcNow, tail, 1u << 20);         // ArgumentOutOfRangeException：盐超过 20 位
```

### 11.3 读取字段

```csharp
DateTimeOffset created = live.Time;            // UTC
long milliseconds = live.UnixTimeMilliseconds;
ushort node = live.Node;                       // 16 位进程标签
UInt128 tailValue = live.Randomness;           // 96 位尾部，作为单个数值
uint salt = live.Salt;                         // 20 位盐

bool unset = Identifier.Empty.IsEmpty;         // true
bool minted = live.IsEmpty;                    // false
```

### 11.4 文本与二进制往返

```csharp
string text = live.ToString();                             // 36 个字符，大写

Identifier fromString = Identifier.Parse(text);
Identifier fromChars = Identifier.Parse(text.AsSpan());
Identifier fromUtf8 = Identifier.Parse(Encoding.ASCII.GetBytes(text));

bool parsedText = Identifier.TryParse(text, out Identifier viaTryParse);
bool parsedChars = Identifier.TryParse(text.AsSpan(), out _);
bool parsedUtf8 = Identifier.TryParse(Encoding.ASCII.GetBytes(text), out _);

Span<char> chars = stackalloc char[Identifier.TextLength];
bool formatted = live.TryFormat(chars, out int charsWritten);      // true，36
Span<byte> ascii = stackalloc byte[Identifier.TextLength];
bool formattedUtf8 = live.TryFormat(ascii, out int bytesWritten);  // true，36 个 ASCII 字节
bool tooShort = live.TryFormat(Span<char>.Empty, out _);           // false，不写入内容

byte[] bytes = live.ToByteArray();                                 // 24
Identifier fromBytes = Identifier.FromBytes(bytes);
bool bytesParsed = Identifier.TryFromBytes(bytes, out Identifier viaTryBytes);
Span<byte> destination = stackalloc byte[Identifier.ByteLength];
bool written = live.TryWriteBytes(destination, out int bytesWritten2); // true，24

// Identifier.FromBytes(bytes.AsSpan(0, 23)); // ArgumentException：必须恰好 24 字节
```

### 11.5 解码诊断

```csharp
IdentifierParseResult result = Identifier.Decode(input); // string?、ReadOnlySpan<char> 或 ReadOnlySpan<byte>

string message = result switch
{
    Identifier value                          => $"valid: {value}",
    IdentifierEmptyInput                      => "empty input",
    IdentifierInvalidLength(var actual)       => $"want 36 characters, got {actual}",
    IdentifierInvalidCharacter(var at, var c) => $"'{c}' at position {at} is not base-32",
    IdentifierInvalidTime(var milliseconds)   => $"timestamp {milliseconds} is out of range",
};
```

### 11.6 比较、相等与排序

```csharp
bool equal = live == fromString;             // true：同一个值
bool different = live != repeatable;
bool earlier = backfilled < live;
bool laterOrEqual = live >= backfilled;
int order = live.CompareTo(backfilled);
int hash = live.GetHashCode();
bool boxedEqual = live.Equals((object)fromString);
int boxedOrder = ((IComparable)live).CompareTo("not an identifier"); // 1：其他类型排在后面

Identifier[] sorted = [.. new[] { live, backfilled, floor }.Order()];
var unique = new HashSet<Identifier> { live, fromString, backfilled }; // 2 个元素
```

### 11.7 显式转换

```csharp
string asText = (string)live;
byte[] asBytes = (byte[])live;
Guid asGuid = (Guid)live;
```

### 11.8 泛型接口

```csharp
static T ParseGeneric<T>(string text) where T : IParsable<T> => T.Parse(text, provider: null);
static bool TryParseChars<T>(ReadOnlySpan<char> text, out T value) where T : ISpanParsable<T> => T.TryParse(text, provider: null, out value);
static bool TryParseUtf8<T>(ReadOnlySpan<byte> utf8Text, out T value) where T : IUtf8SpanParsable<T> => T.TryParse(utf8Text, provider: null, out value);
static bool FormatChars<T>(Span<char> destination, T value, out int written) where T : ISpanFormattable => value.TryFormat(destination, out written, format: default, provider: null);
static bool FormatUtf8<T>(Span<byte> destination, T value, out int written) where T : IUtf8SpanFormattable => value.TryFormat(destination, out written, format: default, provider: null);

Identifier fromGeneric = ParseGeneric<Identifier>(text);
IFormattable formattable = live;
string canonical = formattable.ToString(format: null, CultureInfo.InvariantCulture);
// formattable.ToString("N", null) 抛出 FormatException

static T Max<T>(T left, T right) where T : IComparisonOperators<T, T, bool> => left > right ? left : right;
static bool Same<T>(T left, T right) where T : IEqualityOperators<T, T, bool> => left == right;

Identifier newest = Max(live, backfilled);
bool same = Same(live, fromString);
```

### 11.9 JSON 序列化

```csharp
string json = JsonSerializer.Serialize(live);                          // "\"06GZ4EN6…\""
Identifier roundTrip = JsonSerializer.Deserialize<Identifier>(json)!;

try
{
    JsonSerializer.Deserialize<Identifier>("\"not-an-identifier\"");
}
catch (JsonException exception)
{
    // exception.Message 包含解析原因；exception.InnerException 是 FormatException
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

### 11.11 GUID 投影

```csharp
Guid key = live.ToGuid();     // RFC 9562 版本 7
Guid same = (Guid)live;       // 结果相同
// 没有任何成员能把 Guid 转换回 Identifier。
```

---

## 12. 持久化

- **PostgreSQL**
  - 列：`bytea`（24 字节）或 `char(36)`
  - 备注：`bytea` 按字节比较；文本列需要 `COLLATE "C"`（见 §4）
- **SQL Server**
  - 列：`BINARY(24)`
  - 备注：不要使用 `uniqueidentifier`。该类型的比较顺序先值尾后值头，这正是 `NEWSEQUENTIALID()` 存在的原因，因此投影 GUID 列既不按创建时间排序，也不会追加到键范围末尾。投影还会丢失 58 位信息（见 §8）
- **MySQL / MariaDB**
  - 列：`BINARY(24)`，或 `CHAR(36) CHARACTER SET ascii COLLATE ascii_bin`
  - 备注：非二进制排序规则会破坏排序（见 §4）
- **SQLite**
  - 列：`BLOB`
  - 备注：BLOB 按字节比较
- **Oracle**
  - 列：`RAW(24)`，或带 `COLLATE BINARY` 的 `VARCHAR2`
  - 备注：除 `BINARY` 外的任何 `NLS_SORT` 都会按语言权重排序
- **MongoDB**
  - 列：`BinData` 类型的 `_id`，BSON 按字节比较
  - 备注：在非 `simple` 排序规则下使用字符串 `_id` 不能保持顺序
- **Cassandra / ScyllaDB**
  - 列：`blob` 分区键与聚簇键，按无符号字节比较
  - 备注：`text` 键按 UTF-8 比较；对该字母表而言同样等于码点序，但会占用 36 字节而不是 24 字节

如果列必须是文本类型，可参考各引擎的排序规则选择：

- **PostgreSQL**
  - 保持创建顺序：`text COLLATE "C"`
  - 不保持顺序：常见的集群默认值（如 `en_US.UTF-8`），区域排序规则会忽略权重并重排字符
- **SQL Server**
  - 保持创建顺序：使用 `*_BIN` 或 `*_BIN2` 排序规则的 `CHAR(36)`
  - 不保持顺序：默认的 `*_CI_AS` Windows 排序规则不区分大小写与重音；`SQL_*_CI_AS` 传统排序规则按字典顺序排序
- **MySQL / MariaDB**
  - 保持创建顺序：`CHAR(36 CHARACTER SET ascii) COLLATE ascii_bin`（或 `latin1_bin`、`utf8mb4_bin`）
  - 不保持顺序：`*_ci` 系列以及默认的 `utf8mb4_0900_ai_ci` 会折叠大小写与重音
- **SQLite**
  - 保持创建顺序：`TEXT`，默认比较是逐字节的
  - 不保持顺序：`COLLATE NOCASE` 仅按文档折叠 ASCII 字母，不能作为顺序保证
- **Oracle**
  - 保持创建顺序：`VARCHAR2 … COLLATE BINARY`
  - 不保持顺序：除 `BINARY` 外的任何 `NLS_SORT`

```csharp
// ORM 属性映射示例：代码中保留结构体，持久化 24 字节二进制。
configuration.Property(order => order.Id)
    .HasColumnType("bytea")
    .HasConversion(
        value => value.ToByteArray(),
        bytes => Identifier.FromBytes(bytes));
```

新值总是落在键范围的末尾，因此 B 树索引表现为顺序追加而不是随机分散，这也是它相对于随机 GUID 更适合作为聚簇键的原因。两种形式都是定宽，不需要长度前缀：24 字节或 36 个 ASCII 字符。

上层持久化模型若将 `Identifier` 序列化为 36 字符文本，可作为 `character varying(36)` 列的主键；若使用二进制列则直接保存 24 字节，数据库本身不负责生成或校验该值。

### 12.1 参数宽度与存储成本

不同传参形式在驱动中的宽度并不相同。

- **`id.ToByteArray()`**
  - 声明宽度：`Binary` / `VarBinary`，`Size = 24`；PostgreSQL 使用 `bytea`；MySQL 使用 `BINARY(24)`
  - 传输字节数：24
  - 适用场景：默认选择。与二进制列匹配，可直接用 `FromBytes` 读回
- **`id.ToString()`**
  - 声明宽度：`NVarChar`，`Size = 36`
  - 传输字节数：72（UTF-16）
  - 适用场景：列类型为 `char(36)`，或传输边界无法承载字节数组
- **`Convert.ToHexString(id.ToByteArray())`**
  - 声明宽度：`VarChar` / `NVarChar`，`Size = 48`
  - 传输字节数：48 或 96
  - 适用场景：仅当纯文本通道只接受十六进制字符串时使用；它比文本形式宽三分之一，远端还需要额外做一次十六进制解码

`Size` 比参数类型更重要。SQL Server 在参数尺寸小于值时不会报错，而是静默截断：声明为 `VarBinary(Size = 16)` 会只发送 24 字节标识符的前 16 字节，从而落到错误的行；`NVarChar` 声明为 36 时也会以同样方式截断 48 字符的十六进制字符串。固定使用 24、36、48 三个宽度，可以让驱动与列定义保持一致。

存储宽度是这个键需要付出的可见成本。InnoDB 会在每个二级索引叶子节点重复主键，因此相比 16 字节的版本 7 GUID，24 字节主键会让每个二级索引条目每行多占 8 字节；PostgreSQL 的 B 树同样会在覆盖该列的每个索引中重复保存键，放大倍数取决于索引数量而不是树高。如果这部分成本不可接受，可以退而使用 128 位投影 GUID（见 §8），代价是放弃节点标签、22 个尾部位与 20 位盐。

---

## 13. 已知限制

- **粒度**：1 毫秒。同一毫秒内生成的值只在单进程内有序，跨进程唯一共享的信息是毫秒
- **文本排序**：顺序只来自逐字节或逐码点比较。区域排序规则、`*_ci` 权重表，或者对写入途中被转成小写的文本使用二进制排序规则，都会在返回貌似合理顺序的同时破坏正确结果；§12 列出了各引擎的安全写法
- **传入时间**：`New(time)` 与 `New(time, randomness)` 写入调用方提供的毫秒，因此回填值按其声称的时间排序，而不是按实际生成时间排序。“文本有序即创建有序”只对生成器自行生成的值成立
- **可预测性**：运行位置可从前 32 个字符读出，只有盐不可读，详见 §7
- **节点标签**：每个进程只有 16 位随机标签。两个进程可能得到相同标签，标签除了标记来源外不表示其他含义
- **时钟**：时钟下限只保护单个进程。系统时间向前跳变数小时的机器，其窗口内生成的标识符也会按跳变后的时间排序。系统时间超过公元 9999 年时会被钳制到最后一个可编码毫秒，这些值仍可正常读取，但在真实时钟追上之前都会带有同一个时间戳
- **投影**：有损且单向（见 §8），GUID 列无法容纳完整的 180 位
- **时间范围**：1970–9999 年。48 位字段理论上可到公元 10889 年，但为了保证 `Time` 始终可用，超出范围的值会被拒绝
- **宽度**：固定为 24 字节与 36 字符，不支持读取更短的值，也不接受长度超过 24 字节的输入
- **未赋值**：`default(Identifier)` 是一个合法标识符——`Empty`，即零尾部、零盐的 Unix 纪元——不是 `null`。`IsEmpty` 可用于判断；可能以未设置状态进入存储的列，应使用可空 `Identifier?` 或数据库 `NOT NULL` 加应用侧校验，否则大量未设置行会尝试插入同一个主键
- **非规范字节**：最后一个字超过 20 位的二进制输入会被拒绝而不是被掩码，因为接受它会制造出任何标识符都无法生成的拼写
