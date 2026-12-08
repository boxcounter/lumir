# Proposal: 图片发送期按固定长边上限降采样

- Change ID: add-harness-image-send-downscale-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> **裁决留痕（2026-12-08）**：Alex 决定把图片降采样拆成**独立 change**——**原图继续留在盘上**，只在构造请求时降采样，
> 降到固定长边上限；**上限值本身是待 Alex 裁决点**（本 proposal 末尾 D1）。

## Why

harness 现在把原图按原始分辨率展开成 base64 data URL 发给模型：`src-tauri/src/harness/attachments.rs` 的 `write_image`
落盘时 png → 无损 WebP、jpeg / webp 原样，`expand_image_refs` 发送时把整份字节内联。retina 截图（例如 2880×1800）
因此每张要上传数 MB 的 base64，而三家后端都会在服务端先缩小：

- Claude：标准分辨率档（其余模型）长边上限 **1568 px**、视觉 token 上限 **1568**；高清档（Claude 4.7 and later）是 **2576 px** / **4784 tokens**，自动生效、无需 beta 头或客户端开关。视觉 token = ⌈w/28⌉×⌈h/28⌉，且**两条上限同时成立**——长边上限单独并不保证落进 token 预算：官方表里 2000×1500 在标准档被缩到 1269×952，3840×2160 在标准档缩到 1456×819（1,560 tokens）、高清档缩到 2576×1449（4,784 tokens）。一次请求超过 20 张图时还有更严的单图尺寸限制（官方建议任一边 ≤ 3000 px）。单图 base64 上限 10 MB
  （[Vision: Resolution and token cost](https://platform.claude.com/docs/en/build-with-claude/vision#resolution-and-token-cost)、
  [Vision: Request limits](https://platform.claude.com/docs/en/build-with-claude/vision#request-limits)）。
- DeepSeek：推理前自动缩放，使总像素约等于 **1300×1300**，每图 token 上限 **1024**；单图 32 MiB、请求体 48 MiB，
  请求含 15 张及以上图片时单边上限从 8192 降到 4096
  （[DeepSeek Vision: Token Usage / Limits](https://api-docs.deepseek.com/guides/vision/)）。
- Kimi / Moonshot：官方建议图片分辨率不超过 4K（4096×2160），更高分辨率只增加处理时间、不提升理解；请求体不超过 100M
  （[Kimi Vision: Keep image and video resolution within limits](https://platform.kimi.ai/docs/guide/use-kimi-vision-model)）。

也就是说，最终决定模型看到多少细节的是**所选模型的档位**：Alex 的目标模型 claude-opus-5-5 / claude-sonnet-5-5 属高清档，原生可吃 2576 长边；若发送前统一压到 1568，等于在客户端提前丢掉高清档能利用的细节。DeepSeek 无论收到多大都会在服务端缩到总像素约 1300×1300，Kimi 也只建议到 4K，因此一个 **2576** 的长边上限对三家都不浪费：高清档 Claude 不触发服务端缩边，标准档 / DeepSeek 仍按各自的预算（含 token 预算）缩小。把降采样放在发送期，原图与「引用 / 查看 / 缩略图」的既有语义都不变。

另一个必须满足的约束是 **prompt cache 稳定性**：同一张图重复发送必须产生逐字节相同的 data URL，否则每次请求的
图片前缀都不同，缓存前缀失效、成本与延迟都上去。因此派生图必须确定性生成并按内容寻址缓存（见 design）。

## What Changes

逐条对应 `specs/harness/spec.md` 的增量：

1. **长边上限与降采样规则**（ADDED「图片投递前的长边降采样」）：固定常量 **2576 px**（长边）；仅当长边 > 上限时缩放；
   短边按同一比例取整、至少 1 px；不放大、不裁切、不改纵横比。落盘原图与 mtime 不变。
2. **输出格式**：派生图用无损 WebP（与落盘 PNG→WebP 同一编码器与参数），不做有损重编码；小字截图的可读性优先。
3. **确定性与缓存**：同一源字节 + 同一上限 → 逐字节相同的派生图；派生图按内容寻址缓存到
   `<config_dir>/harness/attachments/<vault 稳定 id>/derived/<源名>-l2576.webp`，原图不动、缓存不进 vault / JSONL / wire。
4. **单一展开点**（MODIFIED「附件前置图片投递协议」「区外图片附件粘贴」）：降采样只发生在 `expand_image_refs`，
   Responses / Chat Completions / mock 收到同一份字节；引用形态、part 类型、`Image N` 标签不变。
5. **模型可见信息不变**：标签仍是 `Image N`，不追加尺寸文本；人侧卡片仍显示原图宽高（见裁决点 D3）。
6. **失败语义**：解码 / 缩放 / 编码失败以既有人话错误收口、零请求，不静默退回原图、不缺图。

## Non-goals

- 不改落盘编码 / 分辨率 / 内容寻址命名；不做迁移，不删原图，不在 vault 内写任何东西。
- 不按 provider / model 分别设上限，不做「智能」选边（固定上限是本 change 的简化前提；per-model 值只在裁决点 D1 里作为进一步备选）。
- 不做裁切、分块（tiling）、超分、放大、旋转、EXIF 方向重写或元数据清洗。
- 不新增发送前预览 / 尺寸提示 / 「已压缩」标识等 UI；不改卡片、缩略图、lightbox。
- 不改 `50MB` 上限、模型 vision 闸、发送 / 重试 / 取消语义。
- 不承诺派生图在跨机器上逐字节一致（编码库版本相同才一致；同一安装内确定，见 design §4）。

## Impact

- 影响的 specs：`harness`（2 条 MODIFIED + 1 条 ADDED）。
- 影响的代码 / 系统：`src-tauri/src/harness/attachments.rs`（展开前降采样）、`src-tauri/src/fs_io.rs`（复用转码原语或新增无损 WebP 编码入口）、
  `src-tauri/src/harness/llm.rs`（三条 wire 共用同一展开点，预期不改调用形状）、`src-tauri/src/harness/attachments.rs` 的单测与
  `src-tauri/tests/web_acceptance.rs`（如涉及 wire 断言）。
- 关联约束：ADR 0002 第 6 条性能合同（派生只发生在含图请求、不进文档打开路径）、ADR 0003 第 3 条（不改写源文件——原图与 vault 都不动）。
- 视觉门禁：无 UI 改动，预期不产生视觉基线变化；若实现期出现 DOM 变化，按常规重跑 visual 并交 Alex 过目基线。

## 节点 2：归档记录（实现完成后填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」；五要件与归档后强制完成步骤照 workflow 正文逐条填写。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 否 | 〔commit hash；已合并写 merge hash〕 |
| released | 否 | 〔本批不打包 / 版本号 + release index〕 |
| machine PASS | 否 | 〔GATE RESULT 原文行 + 退出码；或命令 + 计数 + 日志〕 |
| native PASS | 否 | 〔场景 id + .local/acceptance/... 的 status.txt；无真机项写原因〕 |
| archived | 否 | 否：待归档 |

未发生项写「否」/「不适用」+ 原因，不留空；失败项按四类归因，不混算。本表只覆盖五态；
workflow「归档记录要求」的两段仍须写进本节。

## 裁决点（按推荐优先）

1. **长边上限**：推荐 **2576 px**——它正好是 Alex 目标模型（claude-opus-5-5 / claude-sonnet-5-5）所属高清档的原生长边上限；
   选它时高清档 Claude 不再被服务端缩边，retina 截图的小字保留最多，而 DeepSeek 仍会在服务端缩到约 1300×1300、Kimi 也远在
   4K 建议范围内，因此不会浪费。代价是高清档每图最多 4,784 visual tokens（标准档约 1,568，约 3 倍）。备选 **1568 px**：
   与标准档 Claude 的原生长边一致、token 最省，但会让高清档模型提前丢掉 1568–2576 之间的细节；折中 **2048 px**：
   低于高清档上限、高于标准档，仍会被标准档 / DeepSeek 服务端缩小。**进一步备选：按当前模型声明解析度档的 per-model 配置值**
   （模型清单自 M381 起是 config-only，可在 `models[]` 里加一个档位 / 上限字段），代价是把 cap 从常量变成随模型变化的函数：
   需要模型元数据、跨档测试矩阵与「换模型后同一张图的派生缓存键不同」的清理语义，实现与验证成本明显高于固定值。
   **这是本 change 唯一必须 Alex 拍板的数值。**
2. **派生格式 / 质量**：推荐**无损 WebP**（不引入代际损失，小字截图可读性最好；体积换可读性）；备选是**有损 WebP q90**
   （照片更小，但文字截图有压缩伪影，Claude 官方也提示重压缩会损害文字可读性）。
3. **模型是否被告知尺寸**：推荐**不告知**、标签仍是 `Image N`（保持既有 wire 前缀合同与 prompt cache 稳定；尺寸对模型的行动
   没有价值）；备选是在降采样时追加一行 `3840×2160 → 2576×1449`（模型知道被缩过，但改变了标签合同与 wire 字节）。
4. **派生缓存位置**：推荐 `derived/` 同目录、按源名 + 上限命名（随原图同生命周期，删除无副作用）；备选是每次重算（实现最简单，
   但每次发送都要重新解码 / 缩放 / 编码，大图上是可感知延迟）或系统临时目录（跨 vault 清理语义不清楚）。
