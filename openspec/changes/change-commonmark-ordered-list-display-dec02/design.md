# Design: 有序列表显示编号遵循 CommonMark

- Change ID: `change-commonmark-ordered-list-display-dec02`
- 日期: 2026-12-02
- 前序裁决：Alex 2026-12-02 路线 A（Lumir 的显示遵循 CommonMark，与其他编辑器一致）

## 1. 现状实现与问题

`src/preview/lists.ts` 的组扫描给每个有序项产出显示标签：

| 位置 | 现行行为 |
|---|---|
| `orderedItemLabel(prefix, index)` | `prefix === null` → `${index}.`；否则拼 `stem.index`（`1.1` / `1.5.1`） |
| `groupContext()` | 父列表是 ol 时取祖先组里父项的复合编号作 `prefix`；父是 ul 时 `null` |
| `groupItemShape()` | `orderedItemLabel(context.prefix, index)` |
| `advanceGroupScan()` | 序号 `index` 按**组内位置**递增（与源码数字无关） |

结果：源码 `9. / 10. / 100.` 的组显示 `1. / 2. / 3.`；`1.` 下的子组显示 `1.1 / 1.2`。
change `rework-list-tab-line-model-nov27`（2026-11-27）在其 design §3 ③ 把「显示编号按组序
计算、不读源码字面数字」登记为行模型的**接受差异**（源码缩进后与显示可能不一致）。

## 2. 决策：显示编号 = 组首项源码数字 + 组内位置

- `orderedItemLabel(start: number, index: number)` → `` `${start + index - 1}.` ``。
- `start` 由 `orderedStart(list, doc)` 从该组**首项**的 `ListMark` 源码取数字（唯一读源码
  数字的位置）；后续项的数字不参与。
- 删除 `GroupScan.prefix` / `GroupContext.prefix` 与祖先 labels 的读取：父前缀没有消费者，
  按「变更默认直接切断」删除，不留兼容分支，也没有需要迁移的存量制品。
- 组内位置 `index` 的递增语义不变（`advanceGroupScan` 只对有序项 +1）；`start + index − 1`
  因此等价于 CommonMark 的 `<ol start>` + 位置。
- `)` 分隔符仍归一到 `.`（既有显示归一，不在本 change 扩面）：`3) a / 9) b` 显示 `3. / 4.`。

### 为什么只读首项（而不是逐项读源码数字）

CommonMark 的有序列表语义里，列表项编号只决定 `start`（首项）；后续项的源码数字被渲染器忽略
（`1. / 1. / 1.` 渲染为 `1. / 2. / 3.`）。逐项读源码会把重复 `1.` 的组显示成 `1./1./1.`，
与所有 CommonMark 渲染器不一致，且删项 / 插项后编号会跳号。

### 与 2026-11-27 接受差异的关系（明示替代）

本轮裁决**取代**该接受差异的「不读源码字面数字」部分：显示编号现在读**组首项**的源码数字，
但源码编号仍一律不改写、TAB / SHIFT+TAB 仍不改编号、保存链路仍逐字节照写源码。原差异中
「缩进后源码编号与显示可能不一致」这一后果保留（源码是 `10.` 的第 2 项缩进成子组首项后，
显示仍是 `10.`——这正与 CommonMark 一致，例如 Obsidian 同形态）。

## 3. 陈旧组与重扫

编辑期不清空已发布的组：`update()` 把 `labels` 随 changes 映射、旧编号先顶着渲染，后台重扫
完成后 `labelsEqual` 参与 publish 判据。因此改首项数字后，编号在**一个重扫周期内**归位，
不会永久停在旧值，也不会因为「宽度没变」而不发布（`labelsEqual` 已在 publish 判据里）。
本 change 不改这套机制，只改标签的取值来源；视觉用例覆盖「首项数字变化 → 编号归位」。

## 4. 替代方案与被否原因

| 方案 | 否因 |
|---|---|
| 保留复合编号，只把首项映射到源码数字 | 仍与 CommonMark / 其他编辑器不一致；路线 A 裁决的就是「不拼父前缀」 |
| 逐项读源码数字 | 重复 `1.` 的组显示 `1./1./1.`，与 CommonMark 语义相反 |
| 用 CSS `counter-reset` / `::marker` 让浏览器算 | 标记是 replace widget（源码隐藏、宽度靠 canvas 测量做悬挂缩进）；CSS counter 不能给 `--lp-list-marker` 提供宽度，且 WKWebView 与 chromium 的 `::marker` 行为不一致 |
| 保存时重排源码编号 | 违反 ADR 0003 §3 与行模型「未触及行逐字节不动」；会把显示问题变成数据改写问题 |
| 给 `)` 分隔符保留原文 | 与编号口径无关；`3)` 的显示归一为 `3.` 是既有行为，混入本 change 会扩大视觉面 |

## 5. 测试矩阵（先红后绿）

单元（真 lezer 解析器，`tests/unit/`）：

| 用例 | 文档 | 期望显示 |
|---|---|---|
| start>1 | `5. a / 6. b / 7. c` | `5. / 6. / 7.` |
| 源码数字不连续 / 重复 1 | `5. a / 1. b / 1. c` | `5. / 6. / 7.` |
| 重复源码 1 | `1. a / 1. b / 1. c` | `1. / 2. / 3.` |
| 多层（父 1） | `1. p / 1. c / 2. c` | 父 `1.`；子 `1. / 2.` |
| 多层（父 5 子 3/9） | `5. p / 3. c / 9. c` | 父 `5.`；子 `3. / 4.` |
| 三层 | `2. / 4. / 7. / 1.` | `2.` / `4.` / `7. / 8.` |
| 混合 ul/ol | `- b` + 子 ol `7./1.`；`5.` + ul + 子 ol `1./1.` | `7. / 8.`；`5.` / `1. / 2.` |
| 首帧估算 | 单组 start>1 与嵌套 | 估算 `labels` 与扫描逐项相等 |

视觉（chromium，`tests/visual/scenes/`）：

| 用例 | 判据 |
|---|---|
| CommonMark 编号矩阵 | 渲染出的 marker 文本逐行等于上表；`98./99./100.` 组正文左缘一致（marker 宽度按组最大编号预分配）；文档逐字节不变 |
| 陈旧组重扫 | 首项插入 `7` → 源码 `71.`，显示 `71./72./73.` 自行归位；后续项改 `92.` 不改变显示；两次都不写文档 |
| 既有嵌套块边界 | `markdown-editing-stability.spec.ts` 的嵌套新组 markerText `1.1` → `1.` |
| 既有引用内列表 | `render-quote-list.spec.ts` 显示值不变（各组首项都是 1），只改口径注释 |

反向必红：把实现临时改回「组内序号 + 父前缀」/「逐项读源码数字」，上表对应断言必须判红；
恢复后判绿。两次读数进 `.local/probes/commonmark-list-display-dec02/`。

## 6. 视觉影响与基线裁决

本 change **无原型**，不适用「视觉保真」节。显示变化的可见面是有序 marker 的数字文本与
marker 列宽（组最大编号字符数变化时悬挂缩进随之变化）：

- 已登记的整页 / 元素基线中，含非 1 起号或嵌套 ol 的 fixture 只有 `tests/visual/fixtures/`
  下的 `lists/mixed.md`（无像素断言）与 `markdown-combo/combo.md`（整页截图目标是图片
  lightbox 遮罩，不含列表正文）。
- 候选 before/after 元素截图与 diff 由本 mission 产出到主仓
  `.local/reviews/commonmark-list-display-dec02/`（`before.png` / `after.png` / `diff.png` /
  `diff.json`）。**Alex 2026-12-03 核过候选审批图后明确「没有异议，这个审批图通过」**：批准
  范围是**路线 A 的实际显示效果**，不构成「任意额外基线变化」的授权。
- **实际未执行 `--update`：既有像素基线无需更新**。本 change 改变的显示只出现在非 1 起号或嵌套
  ol 的列表正文；全量清点 `tests/visual/fixtures/**`（含 `.md` / `.txt` / `.html`）与像素场景的
  内联 fixture 后，这类内容只落在上面两处（均不进列表正文的像素断言），`1.` 起号且无嵌套的
  列表显示与本 change 前逐像素相同。全量视觉由主会话在跑；若出现候选图之外的基线差异，按
  「批准范围仅限路线 A 显示效果」送回 Alex，不据本次批准自行更新。

## 7. 边界（如实登记）

- 非 1 起号的有序列表不能打断段落（`para` 后直接 `5. x` 仍是段落）——这是 CommonMark /
  lezer 的解析语义，不是显示编号问题；本 change 不改解析，测试 fixture 用空行构造嵌套组。
- 空闲时的显示编号只对**可见组**建立；超长组的后台扫描分片推进，编号在扫描覆盖前按源码
  字面数字回退（既有机制，`build()` 的 `group.labels.get(...) ?? label`）。
- 真机层（WKWebView）的 marker 文本不经 AX 暴露（`AXTextArea` 只有源码），编号判据的
  oracle 只能落在 chromium 的 DOM 读取；真机侧只作行为 / 落盘回归，不承担编号判定。
