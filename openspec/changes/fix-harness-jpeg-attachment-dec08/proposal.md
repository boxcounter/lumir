# Proposal: harness JPEG 附件按格式表原样入库（image crate 补 jpeg feature）

- Change ID: fix-harness-jpeg-attachment-dec08
- 日期: 2026-12-08
- 角色: Alex Lee（评审/裁决），AI agent（起草）

> 评审记录：
> 节点 1（提案评审）：**Alex 2026-12-08 `/delegate` 授权下由编排方裁定的规格一致性缺陷修复**
> （lead 决策：修既有规格与实现的偏差，不新增行为）。裁决范围恰为本 proposal 的 What Changes。
> 节点 2（归档评审）：见文末「节点 2：归档记录」（由编排方在归档前填写）。

## Why

**规格已是「JPEG 可入库」，实现却不认 JPEG。** living spec `openspec/specs/harness/spec.md`
（「图片摘录到对话」的「格式与失败」段）把 `jpeg` 列为可引用格式表的表内子类型并按「原样」
入库；`src-tauri/src/fs_io.rs` 的 `ATTACHMENT_TARGETS` 也确有 `image/jpeg` → `Passthrough` /
`jpg`。但 `src-tauri/Cargo.toml` 的 `image` 依赖只开了 `["png", "webp"]` feature，
harness 写路径 `src-tauri/src/harness/attachments.rs` 的 `image_dimensions`
（`image::load_from_memory`）对 JPEG 报 `The image format Jpeg is not supported`，整个
`harness_write_image` 在落盘前以 `attachment_decode_failed` 收口——粘贴 / 引用一张 JPEG 在
composer 里失败，与规格承诺相反。

vault 附件写路径 `fs_io::write_attachment` 不解码像素尺寸，同一张 JPEG 走它反而成功。缺陷只在
harness 侧这一个解码点，不是格式表本身不一致；修复也只需把 `image` 的 JPEG 解码能力补上，
不改任何转码 / 命名 / 投递逻辑。

来源：reviewer r-downscale 的源码 + 探针定位（相邻的图像降采样 mission），本轮以 Rust 测试首次
端到端复现（红 / 绿读数见 `.local/missions/fix-harness-jpeg-attachment-dec08/`）。

## What Changes

逐条对应实现与 `specs/harness/spec.md`（MODIFIED ×1）：

1. **依赖**：`image` 的 feature 从 `["png", "webp"]` 加一项 `jpeg`（版本与其它依赖不动）。
   `Cargo.lock` 的实际 diff 只有 `image` 依赖表新增 `zune-core` / `zune-jpeg` 两行——两个
   crate 均已在依赖树内（`zune-jpeg` 由 `resvg` 的 `raster-images` 引入），不新增包、不改版本。
2. **先红后绿的测试**：`src-tauri/src/harness/attachments.rs` 新增
   `write_image_accepts_jpeg_and_reports_dimensions` —— 用提交的合成 JPEG（7×3）走
   `write_image_to`：要求成功、`.jpg` 内容寻址名、宽高 7×3、落盘字节与输入逐字节相同（原样，
   不二次编码）、读回侧 MIME 推回 `image/jpeg`。修复前该测试预计红在
   `attachment_decode_failed`。
3. **vault 路径同族覆盖**：`src-tauri/src/fs_io.rs` 补 JPEG passthrough 测试（`.jpg` 命名 +
   字节原样）。该路径本来就能过，用它把「写入口不因未来改动而静默改口径」钉住。
4. **验收场景 920**（真机待跑）：引用一张 JPEG 进 composer → 卡片显示 `pasted-<hash16>.jpg ·
   W×H`、harness 侧出现原样 JPEG 字节 → 发送后留存是 `lumir-attachment://…jpg` 引用且无
   base64。粘贴入口与本场景共用同一个写原语，由第 2 条 Rust 测试覆盖。
5. **spec**：只给「图片摘录到对话」补一条 JPEG 成功 Scenario（该 requirement 的正文已写明
   `jpeg` 原样入库，缺的是可直接对账的场景）；**不新增 SHALL**，不改既有条款文字。

## Non-goals

- **不扩格式表**：gif / heic / avif / bmp / ico 仍拒绝（写入口的格式表不动）。
- **不改 JPEG 的转换口径**：仍原样入库，MUST NOT 转 WebP 或做有损再编码。
- **不给 `fs_io::write_attachment` 新增尺寸解码**：它不需要尺寸；行为一字不动。
- **不改粘贴入口的剪贴板通道**：验收套件的 `clipboardImage` 仍只合成 PNG（新开 JPEG 剪贴板
  通道是套件能力扩展，超出本缺陷修复范围）；920 走引用入口，粘贴入口共用同一写原语。
- **不做 EXIF 方向 / 色彩管理 / 无损 JPEG 重编码**：只补解码能力。

## Impact

- **影响的 specs**：`harness`（MODIFIED ×1：图片摘录到对话，新增 1 条 Scenario）。
- **影响的代码 / 制品**：`src-tauri/Cargo.toml`、`src-tauri/Cargo.lock`、
  `src-tauri/src/harness/attachments.rs`（测试 + `src-tauri/src/harness/testdata/tiny-synthetic.jpg`
  合成 fixture）、`src-tauri/src/fs_io.rs`（测试）、
  `scripts/acceptance/scenarios/920-image-quote-jpeg.md` 与两个合成 fixture、
  `scripts/acceptance/COVERAGE.md`、`docs/backlog.md` 归档跟踪条目。
- **不影响的既有行为**：格式表、转换口径、内容寻址命名、投递 / 留存形态、vault 写路径。
- **关联约束**：REVIEW.md「假绿：断言看着有覆盖，实际不判任何东西」（新断言做反向必红）、
  「同一语义两处真源」；openspec-workflow 的 MODIFIED 整块替换与反向必红；AGENTS.md 真机验收
  套件维护权与仓库信息卫生（fixture 一律合成）。

## 节点 2：归档记录（实现完成后由编排方填写）

口径见 `docs/process/openspec-workflow.md`「状态分列」与「失败与 finding 归类」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 分支 `fix-harness-jpeg-attachment-dec08`：实现 `41d56ceb`（基线 master `d588b4ba`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（r1 日志 `.local/missions/fix-harness-jpeg-attachment-dec08/gate-quick-r1.log`；最终 tip 复跑 `gate-quick-final.log`）；红 / 绿读数 `rust-red-jpeg.log` / `rust-green-jpeg.log` / `rust-red-vault-jpeg-mutation.log` / `rust-green-jpeg-restored.log` |
| native PASS | 否：待真机 | 场景 920 已随本 change 新增；本 worker 不跑真机套件，待编排方排批 |
| archived | 否：待归档 | — |

**五要件现状（归档前读数，本 worker 只到实现 + 本机门禁）**：

1. 方案已批准：节点 1 见文件头（lead 在 Alex `/delegate` 授权下裁定）。
2. 独立 reviewer：未派（待编排方）。
3. tasks：实现与门禁项已勾；真机项未勾并就地写明原因。
4. 门禁与真机：quick 待本文件同批填写；native 未跑（场景已加）。
5. 规格对账：delta 为 MODIFIED 整条复制 + 新增 Scenario，待 `validate --all --strict` 与
   `openspec-archive-check.mjs` 门禁读数。
