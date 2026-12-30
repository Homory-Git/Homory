---
title: "Homory/Identifier"
locale: zh-Hans-CN
namespace: Homory.Identifier
order: 100
summary: "`Identifier` 是一个 180 位标识符类型：二进制形式 24 字节，文本形式 36 个字符，按创建时间排序且精确到单个值，并通过每值随机的盐使相邻值保持间隔。本文档是该类型的技术与使用参考。"
---
# Identifier

`Identifier` 是一个 180 位标识符类型：二进制形式 24 字节，文本形式 36 个字符，按创建时间排序且精确到单个值，并通过每值随机的盐使相邻值保持间隔。本文档是该类型的技术与使用参考。

---

## 1. 概要

- **二进制大小**：24 字节（`ByteLength = 24`）
- **文本大小**：36 个字符（`TextLength = 36`）
- **位分布**：48（时间）+ 16（节点标签）+ 96（尾部）+ 20（盐）= 180
- **无法从时间推导的熵**：132 位
- **时间分辨率**：1 毫秒，UTC，可仅从值本身还原
- **可编码时间范围**：1970-01-01T00:00:00Z … 9999-12-31T23:59:59.999Z
- **顺序**：字节序 = 数值序 = 文本序 = 生成序，精确到单个值
- **相邻值**：间隔不是一个步长：前后生成的两个值相距一个尾部步长外加两个独立盐之差，平均约一整个盐域（≈ 10⁶），永远不会是机械的 `+1`
- **分配**：每个标识符不产生堆对象。CSPRNG 素材按块池化，一个值摊销它取走的 12 个尾部字节加 4 字节盐字——每标识符 16 字节块，尾部池每 340 个值补充一次，盐流每 4 096 个值补充一次。活动块消耗期间，后继块在线程池上预先抽取，因此换块时很少需要在生成器门内耗费一次 CSPRNG 填充；生成器状态要到第一个值铸出时才初始化，解析、格式化与比较永不触碰
- **不安全代码**：无——span、`BinaryPrimitives`、`Interlocked`、单锁
- **GUID 形式**：`ToGuid()` 投影到 RFC 9562 版本 7 `Guid`；单向且有损

一个真实值，拆解如下：

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9PNYKX
01 A1 F2 3A A6 11 | D9 1A | 44 D7 44 9C 05 7B 6F 46 C6 98 65 36 | 00 0A FA 7D
   time = 1795065292305 ms = 2026-11-19T05:14:52.305Z
   node = 0xD91A = 55578
   tail = 44D7449C057B6F46C6986536（96 位）
   salt = 0x0AFA7D = 719485        （20 位，32 位字的低位端）
```

紧随其后生成的值——同一进程、同一毫秒。尾部增加 1，因此它仍紧跟前一个值排序；盐没有跟随，因此两段文本并非邻居，数值间隔是 1 220 267 而不是 1：

```text
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9P NYKX   tail … 6986536   salt 719485
06GZ4EN627CHMH6Q8JE0AYVF8V39GS9Q V698   tail … 6986537   salt 891176
                                └ 32 个前缀字符中有 31 个相同
```

下一毫秒从一个无关的基准重新开始，只有前 12 个字符——时间与节点标签——仍然一致：

```text
06GZ4EN62BCHM3CM4X1G9N66W3NXZ0R9 2MCJ   ms 1795065292306   tail 0D94274304D4C6E0EBDF8309
```

---

## 2. 二进制布局

大端：最高有效字节是最先存储、传输和比较的字节。

- **179–132**
  - 字节：0–5
  - 字段：Unix 毫秒（UTC），48 位
  - 来源：`DateTimeOffset.UtcNow`，保持在一个永不回退的下限上
  - 用途：排序键，也是 `Time` 的全部
- **131–116**
  - 字节：6–7
  - 字段：节点标签，16 位
  - 来源：CSPRNG，每进程抽取一次
  - 用途：区分共享同一毫秒的多个进程；标记来源
- **115–20**
  - 字节：8–19
  - 字段：尾部，96 位
  - 来源：每毫秒一个随机基准，内部每值 +1
  - 用途：唯一性，以及毫秒内的顺序
- **19–0**
  - 字节：20–23
  - 字段：盐，20 位
  - 来源：每值一个 CSPRNG 字，截取 20 位
  - 用途：打断前后生成的两个值之间的步进

盐取一个 32 位字的低位端，因此字节 20–23 是 `00` 加持有它的三个字节。盐之上的十二位在每一个合法标识符中都是零，这就是为什么在该位置携带超过 20 位的字节串会作为非规范形式被拒绝（§9）；文本形式根本无法表达这样的值，因为 20 位恰好是四个符号。

存储在内存中逐字镜像这一布局：

- **`header`（`ulong`）**
  - 持有：`time << 16 | node`
  - 读取方式：`UnixTimeMilliseconds => (long)(header >> 16)`，`Node => (ushort)header`
- **`randomHigh`（`ulong`）**
  - 持有：尾部的字节 8–15
  - 读取方式：`Randomness` 的高半部
- **`randomLow`（`uint`）**
  - 持有：尾部的字节 16–19
  - 读取方式：`Randomness` 的低半部
- **`salt`（`uint`）**
  - 持有：盐字，字节 20–23
  - 读取方式：`Salt => salt`

`CompareTo` 先比较 `header`，然后把尾部作为单个 96 位 `UInt128` 比较，最后比较 `salt`；`Equals` 与 `GetHashCode` 也在这同样三个组件上进行。无符号字序即大端字节序，因此进程内比较、`BINARY(24)` 比较与 `CHAR(36)` 比较是同一种关系。由于盐是最后一个字段，加入它改变的是邻居之间看起来相距多远，而不是任何值在排序中的落点。

值在线上是 24 字节，结构体在内存中也是 24 字节：8 + 8 + 4 + 4，无填充。

---

## 3. 文本形式

- **字母表**
  - 选择：Crockford 字母表，`0123456789ABCDEFGHJKMNPQRSTVWXYZ`，用作 base-32 数字集
  - 理由：符号按 ASCII 升序排列，因此序数文本排序等于数值排序。RFC 4648 base 32 会破坏这一点：它的数字排在它的字母之后
- **未采用 Crockford 的规则**
  - 选择：无校验字符，无 `I`/`L`/`O`/`U` 折叠，无 `-` 分隔符
  - 理由：三者中的任何一个都会给一个值多个拼写，而双射规范性正是存储文本可信的原因。`O` 被拒绝，而不是按 `0` 读取；连字符被拒绝，而不是跳过
- **长度**
  - 选择：36 个字符，固定
  - 理由：180 位 / 每符号 5 位，无填充
- **规范性**
  - 选择：180 是 5 的整倍数，因此符号映射是双射
  - 理由：每个被接受的字符串都重新编码为自身；不存在两个字符串解码为同一个值
- **大小写**
  - 选择：输出大写；输入两者皆收
  - 理由：小写输入永远不产生同一值的第二种编码
- **`I`、`L`、`O`、`U`**
  - 选择：不存在，且被拒绝而非折叠为 `1`、`1`、`0`、`0`
  - 理由：折叠会让两个字符串对应同一个标识符
- **结构**
  - 选择：字符 1–32 承载时间、节点标签与尾部；字符 33–36 承载盐
  - 理由：前缀编码为四个 5 字节 → 8 符号组，直接从存储字中切出；盐是独立的 20 位 → 4 符号步骤
- **前缀**
  - 选择：前 12 个字符承载时间与节点标签
  - 理由：同进程、同毫秒 ⇒ 前 12 个字符完全相同
- **格式变体**
  - 选择：无：每个值只有一种表示
  - 理由：无可规范化之物，格式说明符也没有第二种形式可选（§10）

---

## 4. 排序

- **`byte[]`、`BINARY(24)`、`BLOB`、`bytea`**
  - 按创建顺序排序？：是
  - 要求：逐字节比较
- **`char(36)` 文本**
  - 按创建顺序排序？：是
  - 要求：权值随码点上升的排序规则——二进制/序数是唯一能保证它的
- **内存中的 `Identifier`**
  - 按创建顺序排序？：是
  - 要求：`CompareTo`、`<` / `>`、LINQ `OrderBy`
- **投影为 .NET 文本的 `Guid`**
  - 按创建顺序排序？：是，按进程
  - 要求：`Guid.ToString()` 按大端字段序呈现各字段
- **投影为 SQL Server `uniqueidentifier` 的 `Guid`**
  - 按创建顺序排序？：**否**
  - 要求：该类型先比较值尾再比较值头，因此对版本 7 GUID 列的 `ORDER BY` 既不返回创建顺序也不返回插入顺序

在单个进程内，排序是逐个值的生成顺序，而不仅仅是逐毫秒：每个新值取当前运行中的下一个位置，而承载该步进的尾部位于盐之上，因此运行仍然决定比较结果。跨进程时，同一毫秒内的值属于互不相关的运行，它们的相对顺序没有意义——毫秒是两个进程唯一达成一致的东西。

间距与顺序是两种独立属性，盐只移动前者。连续两个值相距 `2²⁰ + Δsalt`——约一百万，且不可预测——同时仍精确按创建时间排序。

### 4.1 文本顺序为何成立

文本形式定宽、纯 ASCII、最高有效符号在前，因此两个值的比较方式与它们的 180 位数值一致——前提是排序规则按权值比较符号。它确实如此，因为 Crockford 字母表是单调的：`0`–`9` 占据 `0x30`–`0x39`，随后字母从 `A` 到 `Z` 排开且去掉 `I`、`L`、`O`、`U`，32 个符号中的每一个恰好拼写它所代表的五位。字母表中靠后的符号码点高于其前的所有符号，也不存在更短的拼写会从前面掉队。大小写折叠在字母表上同样单调，因此对规范文本使用大小写不敏感的排序规则也同样落入创建顺序。

唯一失败的组合是混合大小写文本配二进制排序规则。规范输出始终是大写，因此这只影响有人手写或在写入途中被转为小写的列。§12 列出每个引擎的安全排序规则。

---

## 5. 时间还原

```csharp
Identifier id = Identifier.New();
DateTimeOffset created = id.Time;            // UTC，Offset == TimeSpan.Zero
long milliseconds = id.UnixTimeMilliseconds; // 原始 48 位字段
```

- **公式**：`DateTimeOffset.FromUnixTimeMilliseconds((long)(header >> 16))`
- **精度**：1 毫秒；亚毫秒信息不存储
- **下界**：0 ms = 1970-01-01T00:00:00Z；更早的时间被拒绝，因为字段无符号
- **上界**：`253_402_300_799_999` ms = `DateTimeOffset.MaxValue` 截断到毫秒
- **余量**：48 位字段可达 281 474 976 710 655 ms（公元 10889 年）。超出上界的 9.97% 被拒绝而非发放，因此合法标识符上的 `Time` 永不抛异常
- **输入范围**：没有任何 `DateTimeOffset` 会转换为比字段容量更多的毫秒，因此供给时间只可能在下界失败
- **查询边界**：`MinValue` 是零标签、零尾部、零盐的纪元；`MaxValue` 是 `Time` 仍然合法的最大值

---

## 6. 唯一性

- **单进程单毫秒**：重复不可能：运行恰好移动一个步长，且同一时刻只有一个线程持有生成器门
- **单进程不同毫秒**：时间字段不同，因此值不同
- **跨进程**：共享毫秒仍由节点标签隔开；共享节点标签由尾部隔开；尾部相等由盐隔开

因此重复需要两个进程抽到同一 16 位节点标签（1/65 536），在同一毫秒内铸值，且两个运行在全部 116 个随机位上相撞。在发放 `M` 个不同毫秒、每毫秒 `k` 个值的情况下，一次撞击的联合界约为 `M² · k / 2¹¹⁶`：

- **60 000（1 分钟）**
  - k（每毫秒值数）：100
  - 任何重复的上界：≈ 5 × 10⁻²⁴
- **3 600 000（1 小时）**
  - k（每毫秒值数）：100
  - 任何重复的上界：≈ 2 × 10⁻²⁰
- **86 400 000（1 天）**
  - k（每毫秒值数）：1 000
  - 任何重复的上界：≈ 9 × 10⁻¹⁷

还是要在列上保留 `UNIQUE` 约束：它零成本，并补上概率论证留下的缝隙。

---

## 7. 不可猜测性

- **一个观测到的标识符**：其创建毫秒、16 位节点标签和它自己的盐——毫秒是可排序列的代价
- **两个观测到的标识符**：它们创建毫秒之间的间隔，直接可读自各自的前 12 个字符
- **一串观测到的标识符**：创建速率：数一数每小时或每天的值，铸出它们的系统的流量就暴露了
- **观测到的标识符，同一毫秒**：该毫秒内下一个值的尾部是 `+1`，因此前 32 个字符可预测。最后 4 个不行：20 个新鲜位，猜中概率 ≈ 1/1 048 576
- **观测到的标识符，下一毫秒**：什么都没有：全新的 12 字节 CSPRNG 基准，与前一运行无关，以及新鲜的盐
- **盲猜任意值**：2¹¹⁶ ≈ 8.3 × 10³⁴ 个候选；不含节点标签则 2¹³² ≈ 5.4 × 10³⁹
- **在一个已知毫秒内猜**：已知运行后每个邻居 2²⁰，否则完整 2¹¹⁶

毫秒内的顺序与可预测性是同一事实的两面，而盐只移动其中一面：

- **运行中下一个值的位置**
  - 仅前缀：可推导
  - 前缀加盐：仍可从前 32 个字符推导
- **下一个值的完整值**
  - 仅前缀：加一即可推导
  - 前缀加盐：不可推导——步进之下有 20 个不可预测位
- **靠数数枚举区间**
  - 仅前缀：可行：每个值都被访问
  - 前缀加盐：徒劳：每次错猜都距下一个真值 2²⁰
- **两个值的顺序**
  - 仅前缀：保持
  - 前缀加盐：保持

诚实的权衡：顺序性买到"值顺序 = 生成顺序"，付出"运行位置可读"。盐移除利用它的最廉价方式——复制一个值、加一、得到一个貌似合理的标识符——但它不隐藏邻居的存在或其排序位置。若连这也重要，就把毫秒当作攻击者可推理的单位，或从独立进程铸标识符，它们运行互不相关。

同样的权衡覆盖时钟。时间戳明文存储，因为排序与 `Time` 都定义在它上面，因此发布在 URL 里的值是一把带着公开时钟的公钥，足够多之后会聚合成速率。`Identifier` 刻意不提供混淆变体：偏移或加密该字段会破坏排序、时间还原，或两者皆然。若创建速率是值得保护的东西，就把可排序列留在内部，对外每行另发一个无关的不透明令牌。

---

## 8. GUID 投影

`ToGuid()` 把值写入一个 RFC 9562 版本 7 `Guid`，供列、驱动或服务已经使用 UUID 的调用者使用。

- **`unix_ts_ms`**
  - 大小：48 位
  - 填充自：标识符的时间戳字段，整段复制（`Data1` = 毫秒 >> 16，`Data2` = 低 16 位）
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

- **方向**：单向。没有任何成员把 `Guid` 读回 `Identifier`
- **损失**：132 个非时间位中的 58 位；不同标识符可能共享同一投影 GUID，因此 GUID 列无法强制 180 位值所具有的唯一性
- **版本与变体**：字节映射与 `Guid.CreateVersion7()` 一致
- **字节序**：`Guid.ToByteArray()` 是混合端序（`Data1`–`Data3` 小端，`Data4` 原样）；版本半字节是 `bytes[7] >> 4`，变体是 `bytes[8] >> 6`
- **顺序**：按进程，投影 GUID 也按生成顺序输出，因为 `rand_b` 承载运行；作为 `uniqueidentifier` 列时它们不按时间排序（§4）
- **边界**：`MinValue` 投影为 `00000000-0000-7000-8000-000000000000`；`MaxValue` 投影为该格式允许的最后一个版本 7 GUID

---

## 9. 失败分类

`Decode` 是诊断入口。`Parse` 把失败转为 `FormatException`，`TryParse` 转为 `false`。

- *（值本身）*
  - 原因：合法的 36 符号输入
  - `Parse` 呈现的消息：—
- **`IdentifierEmptyInput`**
  - 原因：输入不含任何字符
  - `Parse` 呈现的消息：`The input contains no characters.`
- **`IdentifierInvalidLength(int Actual)`**
  - 原因：长度 ≠ 36。记录携带 `Unit`：文本路径为 `characters`，UTF-8 路径为 `bytes`，因此被拒绝的字节数不会被报告为字符数
  - `Parse` 呈现的消息：`Expected 36 characters but found 10 characters.`——或来自 UTF-8 输入的 `Expected 36 characters but found 10 bytes.`
- **`IdentifierInvalidCharacter(int Position, char Character)`**
  - 原因：字母表之外的符号，包括 `I`、`L`、`O`、`U`，以及任何高于 `U+007F` 的字符。UTF-8 输入先被解码再报告，因此记录指明的是 `é` 而不是其首字节拼出的 `Ã`；基本平面以上的标量没有单字符 `char` 拼写，以 `U+FFFD` 抵达
  - `Parse` 呈现的消息：`'I' at position 0 is not in the Crockford base-32 alphabet.`
- **`IdentifierInvalidTime(long Actual)`**
  - 原因：形式完好但时间戳超出 `DateTimeOffset.MaxValue`
  - `Parse` 呈现的消息：`The encoded time 281474976710655 ms is later than the 253402300799999 ms that a DateTimeOffset can hold.`

`IdentifierParseResult` 是 `Identifier` 与 `IdentifierParseFailure` 的联合，而 `IdentifierParseFailure` 是封闭的继承体系，因此对解码结果的 switch 会做穷尽性检查，且不需要 default 分支：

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

字节路径带有两条文本侧没有的规则。`FromBytes` 把字节 20–23 读作一个大端字，高于 `0x000FFFFF` 的字无法在重编码后幸存，因此被拒绝：`FromBytes` 抛 `ArgumentOutOfRangeException`，`TryFromBytes` 返回 `false`。并且 span 必须*恰好* 24 字节，而不是至少 24：带着第二十四字节之后数据抵达的缓冲区——带帧的数据包、超长的列——属于帧结构错误，从其前 24 字节读值会把它报告为对错误偏移的成功解码。因此 24 字节与 36 字符是双向唯一接受的宽度；不填充、不修剪、不协商。错误的宽度在 `FromBytes` 是 `ArgumentException`（`Expected exactly 24 bytes, got 23.`），在 `TryFromBytes` 是 `false`。

JSON 转换器保留一处刻意的拒绝，并新增一条保证。在期望 `Identifier` 之处出现 `null` 是形状问题而非拼写问题，转换器自己这么说：`JsonException`，"Expected a string token to hold an identifier, got Null."，无论来自 `Deserialize<Identifier>("null")` 还是非空持有者的属性。对 `Identifier?` 的 `null` 根本不会抵达转换器——框架先解析它，属性回来时是未设置状态。其余一切无法解码的情况——长度错误、字母表之外的符号、超出界限的时间戳——都以 `JsonException` 呈现，携带 `Parse` 消息并以原始 `FormatException` 作为内部异常，因此 `JsonSerializer` 的调用者永远看不到裸的 `FormatException` 逃出管道，且可以按单一类型分支。转义的 JSON 字符串（`\u0030`、`\"`）先反转义再解码。多段 token 只有在恰好 36 字节宽时才按原始字节复制；过短或过长的分段值改由其字符串形式解码，因为 `TryCopyTo` 对任何装得下的序列都报告成功，而解码过短的缓冲区会读到 token 从未携带过的字节。`HandleNull` 保持默认：标识符没有 null 形式，只有 `Empty`。

---

## 10. 公开 Api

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
  - 含义：二进制形式中盐字的字节数
- **`MinimumUnixMilliseconds`**
  - 类型：`long`
  - 值：0
  - 含义：最早的可编码时间戳
- **`MaximumUnixMilliseconds`**
  - 类型：`long`
  - 值：253_402_300_799_999
  - 含义：最晚的可编码时间戳

### 10.2 范围与未设置值

- **`MinValue`**
  - 种类：`static readonly Identifier`
  - 含义：最小合法值。与 `Empty` 位模式相同：纪元、零节点标签、零尾部、零盐
- **`MaxValue`**
  - 种类：`static readonly Identifier`
  - 含义：`Time` 仍然合法的最大值——最大时间戳、全一节点标签、尾部与盐
- **`Empty`**
  - 种类：`static readonly Identifier`
  - 含义：`default(Identifier)`；未赋值字段所持有的值
- **`IsEmpty`**
  - 种类：实例属性
  - 含义：当且仅当值等于 `Empty` 时为真；生成不可能产生它

### 10.3 实例属性

- **`Time`**
  - 类型：`DateTimeOffset`
  - 含义：创建时间，始终为 UTC（`Offset == TimeSpan.Zero`）
- **`UnixTimeMilliseconds`**
  - 类型：`long`
  - 含义：原始 48 位时间戳字段
- **`Node`**
  - 类型：`ushort`
  - 含义：铸出该值的进程的 16 位标签
- **`Randomness`**
  - 类型：`UInt128`
  - 含义：96 位尾部作为单个无符号数
- **`Salt`**
  - 类型：`uint`
  - 含义：20 位盐（高于 `0x000FFFFF` 的值不会出现）

### 10.4 生成

- **`New()`**
  - 行为：当前 UTC 毫秒，续用进行中的运行，新鲜盐
  - 抛出：—
- **`New(DateTimeOffset time)`**
  - 行为：供给的毫秒；仅当毫秒与当前一致时续用现有运行，否则取自己的基准且不动时钟下限；新鲜盐
  - 抛出：时间超出可编码范围时 `ArgumentOutOfRangeException`
- **`New(DateTimeOffset time, ReadOnlySpan<byte> randomness)`**
  - 行为：时间与 12 字节大端尾部逐字采用，新鲜盐，生成器不动
  - 抛出：尾部不是恰好 12 字节时 `ArgumentException`；时间问题 `ArgumentOutOfRangeException`
- **`New(DateTimeOffset time, ReadOnlySpan<byte> randomness, uint salt)`**
  - 行为：三个输入全部逐字采用，生成器不动；相同参数永远给出相同值
  - 抛出：尾部长度 `ArgumentException`；时间或盐超过 20 位 `ArgumentOutOfRangeException`

### 10.5 二进制转换

- **`FromBytes(ReadOnlySpan<byte> source)`**
  - 行为：恰好 24 个大端字节输入；对时间戳与盐字做范围检查
  - 失败：长度错误为 `ArgumentException`，时间戳或盐越界为 `ArgumentOutOfRangeException`（参数名 `source`）
- **`TryFromBytes(ReadOnlySpan<byte> source, out Identifier value)`**
  - 行为：相同规则，以 `false` 报告
  - 失败：—
- **`ToByteArray()`**
  - 行为：新的 24 字节数组
  - 失败：—
- **`TryWriteBytes(Span<byte> destination, out int bytesWritten)`**
  - 行为：写入 24 字节；目标过短时 `false` 且 `bytesWritten = 0`
  - 失败：—

### 10.6 解析与诊断

- **`Parse(string text)`**
  - 行为：规范文本输入
  - 失败：`null` 为 `ArgumentNullException`；任何解码失败为指明原因的 `FormatException`
- **`Parse(ReadOnlySpan<char> text)`**
  - 行为：字符 span 输入
  - 失败：`FormatException`
- **`Parse(ReadOnlySpan<byte> utf8Text)`**
  - 行为：ASCII/UTF-8 字节输入
  - 失败：`FormatException`
- **`TryParse(string? text, out Identifier value)`**
  - 行为：规则同 `Parse`
  - 失败：`false`；`null` 字符串失败而不抛异常
- **`TryParse(ReadOnlySpan<char> text, out Identifier value)`**
  - 行为：字符 span 输入
  - 失败：`false`
- **`TryParse(ReadOnlySpan<byte> utf8Text, out Identifier value)`**
  - 行为：UTF-8 字节输入
  - 失败：`false`
- **`Decode(string? text)`**
  - 行为：富结果：值或类型化失败（§9）；`null` 解码为 `IdentifierEmptyInput`
  - 失败：永不抛出
- **`Decode(ReadOnlySpan<char> text)`**
  - 行为：同上
  - 失败：永不抛出
- **`Decode(ReadOnlySpan<byte> utf8Text)`**
  - 行为：同上
  - 失败：永不抛出

### 10.7 格式化

- **`ToString()`**
  - 行为：规范的 36 字符文本
  - 失败：—
- **`TryFormat(Span<char> destination, out int charsWritten)`**
  - 行为：不分配地写入 36 个字符
  - 失败：目标短于 36 时 `false` 且 `charsWritten = 0`
- **`TryFormat(Span<byte> destination, out int bytesWritten)`**
  - 行为：不分配地写入 36 个 ASCII 字节
  - 失败：目标短于 36 时 `false` 且 `bytesWritten = 0`
- **`IFormattable.ToString(string? format, IFormatProvider? provider)`**
  - 行为：null 或空格式给出规范文本；提供程序被忽略
  - 失败：非空格式说明符抛 `FormatException`
- **`ISpanFormattable.TryFormat(…, ReadOnlySpan<char> format, IFormatProvider? provider)`**
  - 行为：通过 span 接口输出相同文本
  - 失败：非空说明符或过短目标时 `false` 且无输出
- **`IUtf8SpanFormattable.TryFormat(…, ReadOnlySpan<char> format, IFormatProvider? provider)`**
  - 行为：相同文本输出为 ASCII 字节
  - 失败：同上

### 10.8 比较与相等

- **`Equals(Identifier other)`、`Equals(object? other)`**：字段逐位相同：`header`、`Randomness`、`salt`
- **`GetHashCode()`**：`HashCode.Combine(header, Randomness, salt)`
- **`CompareTo(Identifier other)`**：`header`，然后 `Randomness`（`UInt128`），然后 `salt`
- **`CompareTo(object? other)`**：对任何非 `Identifier`（包括 `null`）返回 `1`
- **`==`、`!=`**：`Equals`
- **`<`、`<=`、`>`、`>=`**：`CompareTo`

### 10.9 显式转换

- **`(string)identifier`**：`ToString()`
- **`(byte[])identifier`**：`ToByteArray()`
- **`(Guid)identifier`**：`ToGuid()`

### 10.10 接口

- **`IEquatable<Identifier>`**
  - 实现的成员：`Equals(Identifier)`
  - 行为：字段相等
- **`IComparable<Identifier>`、`IComparable`**
  - 实现的成员：`CompareTo`
  - 行为：排序见 §4
- **`IParsable<Identifier>`**
  - 实现的成员：`Parse(string, IFormatProvider?)`、`TryParse(string?, IFormatProvider?, out)`
  - 行为：转发到上述成员；提供程序被忽略
- **`ISpanParsable<Identifier>`**
  - 实现的成员：`Parse(ReadOnlySpan<char>, IFormatProvider?)`、`TryParse(…)`
  - 行为：同上
- **`IUtf8SpanParsable<Identifier>`**
  - 实现的成员：`Parse(ReadOnlySpan<byte>, IFormatProvider?)`、`TryParse(…)`
  - 行为：同上
- **`IFormattable`**
  - 实现的成员：`ToString(string?, IFormatProvider?)`
  - 行为：规范文本；非空说明符被拒绝
- **`ISpanFormattable`**
  - 实现的成员：`TryFormat(Span<char>, out int, ReadOnlySpan<char>, IFormatProvider?)`
  - 行为：规范文本；非空说明符被拒绝
- **`IUtf8SpanFormattable`**
  - 实现的成员：`TryFormat(Span<byte>, out int, ReadOnlySpan<char>, IFormatProvider?)`
  - 行为：规范 ASCII 文本；非空说明符被拒绝
- **`IEqualityOperators<Identifier, Identifier, bool>`**
  - 实现的成员：`==`、`!=`（静态抽象）
  - 行为：由公共运算符满足
- **`IComparisonOperators<Identifier, Identifier, bool>`**
  - 实现的成员：`<`、`<=`、`>`、`>=` 及相等运算符
  - 行为：由公共运算符满足

所有接口实现均为显式：它们从不出现在类型自身的签名中，只为泛型调用者存在（`T : IParsable<T>`、`T : ISpanFormattable` 的缓冲区写入者、泛型数学）。没有任何公共成员接受 `IFormatProvider`——规范标识符只有一种文化，该参数永远只能是 `null`。非空格式说明符被拒绝而非忽略：不存在说明符能选择的第二种形式（§10.7）。

结构体带有 `[DebuggerDisplay("{ToString(),nq}")]`，因此调试器显示规范文本。

### 10.11 转换器

- **`IdentifierJsonConverter`**：`System.Text.Json` 绑定：读写带引号的 36 字符文本；失败为包装解析原因的 `JsonException`（§9）
- **`IdentifierTypeConverter`**：`Identifier` 与 `string` 或 `byte[]` 之间的 `TypeConverter` 双向绑定；解析失败以底层 `FormatException`/`ArgumentException` 呈现

---

## 11. 使用指南

### 11.1 常量与边界

```csharp
Span<char> textBuffer = stackalloc char[Identifier.TextLength];        // 36
Span<byte> binaryBuffer = stackalloc byte[Identifier.ByteLength];      // 24
Span<byte> tailBuffer = stackalloc byte[Identifier.RandomnessLength];  // 12
// Identifier.SaltLength == 4：盐字在二进制形式中的字节数

long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
bool encodable = now >= Identifier.MinimumUnixMilliseconds && now <= Identifier.MaximumUnixMilliseconds;

Identifier floor = Identifier.MinValue;     // 与 Empty 位模式相同
Identifier ceiling = Identifier.MaxValue;   // Time 仍然合法的最大值
```

### 11.2 生成

```csharp
Identifier live = Identifier.New();                                           // 当前毫秒，新鲜盐
Identifier backfilled = Identifier.New(DateTimeOffset.UtcNow.AddMinutes(-5)); // 过去毫秒，自有尾部，下限不动

Span<byte> tail = stackalloc byte[Identifier.RandomnessLength];
RandomNumberGenerator.Fill(tail);

Identifier fixture = Identifier.New(DateTimeOffset.UtcNow, tail);             // 固定尾部，新鲜盐
Identifier repeatable = Identifier.New(DateTimeOffset.UtcNow, tail, 0x12345); // 完全可复现

// Identifier.New(DateTimeOffset.UnixEpoch.AddMilliseconds(-1));  // ArgumentOutOfRangeException
// Identifier.New(DateTimeOffset.UtcNow, stackalloc byte[11]);    // ArgumentException
// Identifier.New(DateTimeOffset.UtcNow, tail, 1u << 20);         // ArgumentOutOfRangeException：盐超过 20 位
```

### 11.3 字段读取

```csharp
DateTimeOffset created = live.Time;            // UTC
long milliseconds = live.UnixTimeMilliseconds;
ushort node = live.Node;                       // 16 位进程标签
UInt128 tailValue = live.Randomness;           // 96 位尾部作为单个数值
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
bool tooShort = live.TryFormat(Span<char>.Empty, out _);           // false，未写入任何内容

byte[] bytes = live.ToByteArray();                                 // 24
Identifier fromBytes = Identifier.FromBytes(bytes);
bool bytesParsed = Identifier.TryFromBytes(bytes, out Identifier viaTryBytes);
Span<byte> destination = stackalloc byte[Identifier.ByteLength];
bool written = live.TryWriteBytes(destination, out int bytesWritten2); // true，24

// Identifier.FromBytes(bytes.AsSpan(0, 23)); // ArgumentException：要求恰好 24 字节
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
bool equal = live == fromString;             // true：同一值
bool different = live != repeatable;
bool earlier = backfilled < live;
bool laterOrEqual = live >= backfilled;
int order = live.CompareTo(backfilled);
int hash = live.GetHashCode();
bool boxedEqual = live.Equals((object)fromString);
int boxedOrder = ((IComparable)live).CompareTo("not an identifier"); // 1：其他类型排在其后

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
// formattable.ToString("N", null) 抛 FormatException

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
    // exception.Message 携带解析原因；exception.InnerException 是 FormatException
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
// 没有任何成员把 Guid 映射回 Identifier。
```

---

## 12. 持久化

- **PostgreSQL**
  - 列：`bytea`（24 字节）或 `char(36)`
  - 备注：`bytea` 逐字节比较；文本列需要 `COLLATE "C"`（§4）
- **SQL Server**
  - 列：`BINARY(24)`
  - 备注：不是 `uniqueidentifier`：该类型不逐字节比较——它先比较值尾再比较值头，这正是 `NEWSEQUENTIALID()` 存在的原因——因此投影 GUID 列既不按创建时间排序也不在键范围末尾追加。投影还丢失 58 位（§8）
- **MySQL / MariaDB**
  - 列：`BINARY(24)`，或 `CHAR(36) CHARACTER SET ascii COLLATE ascii_bin`
  - 备注：非二进制排序规则破坏排序（§4）
- **SQLite**
  - 列：`BLOB`
  - 备注：BLOB 比较是逐字节的
- **Oracle**
  - 列：`RAW(24)`，或带 `COLLATE BINARY` 的 `VARCHAR2`
  - 备注：除 `BINARY` 外的任何 `NLS_SORT` 都是语言学权值序列
- **MongoDB**
  - 列：`BinData` `_id`，BSON 逐字节比较
  - 备注：非 `simple` 排序规则下的字符串 `_id` 不保持顺序
- **Cassandra / ScyllaDB**
  - 列：`blob` 分区键与聚簇键，按无符号字节比较
  - 备注：`text` 键按 UTF-8 比较，对此字母表来说也是码点序，但存 36 字节而非 24 字节

按引擎，针对必须是文本的列：

- **PostgreSQL**
  - 按创建顺序排序：`text COLLATE "C"`
  - 不排序：常用的集群默认（`en_US.UTF-8`）——区域排序规则忽略并重排字符
- **SQL Server**
  - 按创建顺序排序：`*_BIN` 或 `*_BIN2` 排序规则下的 `CHAR(36)`
  - 不排序：默认 `*_CI_AS` Windows 排序规则称大小写与重音；`SQL_*_CI_AS` 传统排序规则按字典风格称重
- **MySQL / MariaDB**
  - 按创建顺序排序：`CHAR(36 CHARACTER SET ascii) COLLATE ascii_bin`（或 `latin1_bin`、`utf8mb4_bin`）
  - 不排序：`*_ci` 家族与默认的 `utf8mb4_0900_ai_ci` 折叠大小写与重音
- **SQLite**
  - 按创建顺序排序：`TEXT`（默认比较是逐字节的）
  - 不排序：`COLLATE NOCASE` 按文档仅折叠 ASCII 字母，不是顺序保证
- **Oracle**
  - 按创建顺序排序：`VARCHAR2 … COLLATE BINARY`
  - 不排序：除 `BINARY` 外的任何 `NLS_SORT`

```csharp
// ORM 属性映射示例：代码中保留结构体，持久化字节。
configuration.Property(order => order.Id)
    .HasColumnType("bytea")
    .HasConversion(
        value => value.ToByteArray(),
        bytes => Identifier.FromBytes(bytes));
```

新值落在键范围末尾，因此 B 树索引是追加而非散开——这正是它相对随机 GUID 更适合聚簇键的常见理由。两种形式都定宽，因此都不需要长度前缀：24 字节，或 36 个 ASCII 字符。

上层持久化模型若把 `Identifier` 序列化为 36 字符文本，可作为 `character varying(36)` 列的主键；若使用二进制列则直接保存 24 字节，数据库本身不负责生成或校验该值。

### 12.1 参数的代价

驱动可以收到的三种拼写大小并不相同。

- **`id.ToByteArray()`**
  - 声明宽度：`Binary` / `VarBinary`，`Size = 24`；PostgreSQL `bytea`；MySQL `BINARY(24)`
  - 线上字节：24
  - 何时使用：默认。与列匹配，`FromBytes` 直接读回
- **`id.ToString()`**
  - 声明宽度：`NVarChar`，`Size = 36`
  - 线上字节：72（UTF-16）
  - 何时使用：列是 `char(36)`，或值跨越无法携带字节的边界
- **`Convert.ToHexString(id.ToByteArray())`**
  - 声明宽度：`VarChar` / `NVarChar`，`Size = 48`
  - 线上字节：48 或 96
  - 何时使用：仅当纯文本通道坚持十六进制——它比文本形式又宽出三分之一，且远端需要一次十六进制解码

`Size` 比类型更重要。SQL Server 参数尺寸小于值时会静默截断而不是失败，因此声明为 16 的 `VarBinary` 会发送 24 字节标识符的前十六个字节，落到错误的行上；36 的 `NVarChar` 以同样方式截断 48 字符的十六进制字符串。恰好 24、36、48 的固定宽度让驱动与列保持一致。

宽度是这个键可见地付出的代价。InnoDB 在每个二级索引叶子中重复主键，因此相比版本 7 GUID 的 16 字节，24 字节每个二级条目每行多 8 字节；PostgreSQL 的 B 树在覆盖该列的每个索引中重复相同的键，因此乘数是索引数量而不是树高。当这笔算术令人肉痛时，128 位投影（§8）是回程路，它放弃的是节点标签、22 个尾部位和盐。

---

## 13. 已知限制

- **粒度**：1 毫秒。同一毫秒内创建的值按进程有序，但毫秒是不同进程唯一一致的东西
- **文本排序**：顺序只出自逐字节或逐码点比较，别无其他。区域排序规则、`*_ci` 权值表、或在写入途中被转为小写的文本上使用二进制排序，都会在返回貌似合理序列的同时破坏它——§12 列出每个引擎的安全拼写
- **供给时间**：`New(time)` 与 `New(time, randomness)` 写入调用者交来的毫秒，因此回填值按其声称的时刻排序，而非铸出的时刻。"文本有序即创建有序"只对生成器铸出的值成立
- **可预测性**：运行位置从前 32 个字符可读；只有盐不可读。见 §7
- **节点标签**：每进程 16 个随机位。两个进程可能共享标签，而共享标签除标记来源外不携带任何含义
- **时钟**：下限只保护一个进程。时钟向前跳变数小时的机器，其窗口内铸出的标识符就按跳变后的时间排序。读到公元 9999 年之后的时钟被钳制到最后一个可编码毫秒，因此那些值仍可读，但在真实时钟追上之前它们都盖着同一个时间戳
- **投影**：有损且单向（§8）；GUID 列装不下完整的 180 位
- **范围**：公元 1970 – 9999 年。48 位字段可达公元 10889 年，但那些值被拒绝，以保证 `Time` 永远可用
- **宽度**：固定为 24 字节与 36 字符，没有更短值的读取器，也没有更长字节 span 的读取器
- **未赋值**：`default(Identifier)` 是合法标识符——`Empty`，零尾部零盐的纪元——不是 null。`IsEmpty` 是逃生舱；可能合法地以未设置状态抵达的列，需要可空 `Identifier?` 或数据库 `NOT NULL` 加应用侧守卫，因为一百行未设置就是一百次插入同一主键的尝试
- **非规范字节**：最后一个字超过 20 位的二进制形式被拒绝而不是掩码，因为接受它会创造出任何标识符都无法产生的拼写
