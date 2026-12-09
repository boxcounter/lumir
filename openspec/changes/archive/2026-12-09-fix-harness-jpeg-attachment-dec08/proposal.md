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
   不二次编码）、读回侧 MIME 推回 `image/jpeg`。修复前实测红在 `attachment_decode_failed`
   （`The image format Jpeg is not supported`，EXIT=101；日志
   `.local/missions/fix-harness-jpeg-attachment-dec08/rust-red-jpeg.log`）。
3. **vault 路径同族覆盖**：`src-tauri/src/fs_io.rs` 补 JPEG passthrough 测试（`.jpg` 命名 +
   字节原样）。该路径本来就能过，用它把「写入口不因未来改动而静默改口径」钉住。
4. **验收场景 920**（真机待跑）：引用一张 JPEG 进 composer → 卡片显示
   `pasted-efc56c60dab4e0af.jpg · W×H`（fixture 输入字节的 sha256 前 16 位写死，二次编码必然
   不匹配）、harness 侧出现原样 JPEG 字节 → 发送后留存是 `lumir-attachment://…jpg` 引用且无
   base64。粘贴入口与本场景共用同一个写原语，由第 2 条 Rust 测试覆盖。
5. **spec**：只给「图片摘录到对话」补一条 JPEG 成功 Scenario（该 requirement 的正文已写明
   `jpeg` 原样入库，缺的是可直接对账的场景）；**不新增 SHALL**，不改既有条款文字。
6. **评审 r1 追加（P3-3）**：表驱动守卫
   `every_attachment_target_decodes_through_the_write_path` 遍历 `fs_io::ATTACHMENT_TARGETS`
   全表——每个表项都必须有一份合成样例，并经生产写路径（`convert_attachment` +
   `image_dimensions`）成功出图；表里新增格式而没有样例、或解码 feature 缺失时该测试判红。
   反向必红：去掉 `jpeg` feature 该测试红（日志
   `.local/missions/fix-harness-jpeg-attachment-dec08/rust-red-format-table-no-jpeg-feature.log`），
   恢复后判绿。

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
| implemented | 是 | 分支 `fix-harness-jpeg-attachment-dec08`：实现 `41d56ceb` + 评审 r1 处置 `e3a6d3f5`（基线 master `d588b4ba`） |
| released | 否：本批不打包 | — |
| machine PASS | 是 | 评审 r1 处置后复跑 quick `GATE RESULT: 13/13 PASS（SKIP 0）` exit 0（`gate-quick-r2b.log`）；r2 一次 12/13 是 `link-suggest` 单测在高系统负载下的既有偶发（同 tip 单跑 `node tests/unit/run.mjs` = 2453 passed / 0 failed；现场 `gate-quick-r2.log`）。红 / 绿读数 `rust-red-jpeg.log` / `rust-green-jpeg.log` / `rust-red-vault-jpeg-mutation.log` / `rust-green-jpeg-restored.log` / `rust-red-format-table-no-jpeg-feature.log` / `rust-green-format-table-restored.log` |
| native PASS | 是 | 场景 920 真机 PASS（lead 2026-12-09 11:40，DSH driver，dev flavour；`.local/acceptance/2026-12-09/920-image-quote-jpeg/status.txt` = PASS，19 断言、0 FAIL；日志 `.local/missions/batch-dec08/native-run-1.log`） |
| archived | 是 | 归档提交 `96de83c1`；`--archived` PASS（1 条 MODIFIED / 18 段 / 人工恢复 0 / 声明认领 0）；归档后 `validate --all --strict` `Totals: 36 passed, 0 failed (36 items)` |

**归档前（五要件）** — 2026-12-09：

1. **方案已批准**：节点 1 见文件头（lead 在 Alex `/delegate` 授权下裁定为规格一致性缺陷修复）；实现期未扩 scope。
2. **独立 reviewer**：r1 clean / merge（`f27f2003`，P3 ×3）→ r2 clean / merge 绑 tip `b8d11c9c`（`.local/reviews/fix-harness-jpeg-attachment-dec08/review-r{1,2}.md`）；合并 `29b284f8`。r2 的 N1（场景说明文字过时）/ N2（本五要件第 2 条旧口径）/ N3（backlog 旧口径）已随本记录一并改准。
3. **tasks**：全部勾选（3.3 真机本批勾选）。
4. **门禁与真机证据**：machine PASS 见上表；native 920 真机 PASS（指针见上表 native PASS 行）。
5. **规格对账**：harness 1 条 MODIFIED；`validate --all --strict` PASS；`openspec-archive-check` 门禁模式 PASS；归档队列条目唯一。

**归档后** — 2026-12-09：

- 归档提交：`96de83c1`。
- 包装器输出：`node scripts/openspec-archive.mjs fix-harness-jpeg-attachment-dec08` → `Task status: ✓ Complete`；`harness: update`，`~ 1 modified`（`Totals: + 0, ~ 1, - 0, → 0`）；`Change 'fix-harness-jpeg-attachment-dec08' archived as '2026-12-09-fix-harness-jpeg-attachment-dec08'`。
- 修链读数：`归档后修链 0 处（扫过 3 篇 Markdown / 1 条相对链接）`；`openspec-links: PASS（校验 743 条相对链接，全部可达）`。
- `--archived`：`node scripts/openspec-archive-check.mjs --archived fix-harness-jpeg-attachment-dec08` → `PASS（1 条 MODIFIED，对比 18 段；人工恢复 0 段，声明认领 0 段）`。
- 归档后 `validate --all --strict` → `Totals: 36 passed, 0 failed (36 items)`。

**评审 r1 处置（2026-12-08）**：独立评审 r1（clean / merge @ `f27f2003`，
`.local/reviews/fix-harness-jpeg-attachment-dec08/review-r1.md`）的三条 P3 全部处置，处置提交
`e3a6d3f5`（代码与场景）+ 本 docs 提交（口径）：

- **P3-1**：场景 920 的「原样、不二次编码」判据改为写死 fixture 输入字节的 sha256 前 16 位
  （`pasted-efc56c60dab4e0af.jpg`；glob / 卡片 AX / 附件字节路径 / JSONL 引用同钉），并删掉
  「二次编码会改哈希」的错误说法——`nameHash` 只校验文件名与落盘字节自洽，写死输入哈希才有
  区分度。真机层反向必红（把期望哈希改掉一位）待真机批跑。
- **P3-2**：tasks / proposal 的 lock diff、vault 测试口径、红读数与五要件读数改成实测口径；
  spec delta 在 requirement 标题后与新增 Scenario 前补齐空行（与 living 排版一致）。
- **P3-3**：新增表驱动守卫 `every_attachment_target_decodes_through_the_write_path`——遍历
  `fs_io::ATTACHMENT_TARGETS` 全项，每个表项用合成样例走生产写路径（`convert_attachment` +
  `image_dimensions`）。反向必红：去掉 `jpeg` feature 该测试判红（
  `rust-red-format-table-no-jpeg-feature.log`，EXIT=101），恢复后判绿
  （`rust-green-format-table-restored.log`，EXIT=0）。
