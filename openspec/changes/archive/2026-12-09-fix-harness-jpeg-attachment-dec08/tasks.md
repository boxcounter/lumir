# Tasks: fix-harness-jpeg-attachment-dec08

## 1. 复现、修复与测试

- [x] 1.1 提交合成 JPEG fixture `src-tauri/src/harness/testdata/tiny-synthetic.jpg`（7×3 确定性渐变，
      Pillow quality=85；纯合成内容，无真实 vault 素材）
- [x] 1.2 先在 harness 写路径加失败测试 `write_image_accepts_jpeg_and_reports_dimensions`，实测红
      （`attachment_decode_failed` / `The image format Jpeg is not supported`；日志
      `.local/missions/fix-harness-jpeg-attachment-dec08/rust-red-jpeg.log`）
- [x] 1.3 `src-tauri/Cargo.toml` 的 `image` feature 加 `jpeg`；核对 `Cargo.lock` diff 只含 `image`
      依赖表新增 `zune-core` / `zune-jpeg` 两行（两个 crate 均已在依赖树内；不新增包、不改版本）
- [x] 1.4 复跑测试转绿：`.jpg` 内容寻址名、宽高 7×3、落盘字节逐字节等于输入（原样）、SOI magic、
      读回 MIME = `image/jpeg`
- [x] 1.5 vault 写路径同族测试：`fs_io::write_attachment` 收 JPEG → `.jpg` + 落盘字节逐字节等于输入
      （只比字节、不解码像素；字节相等已蕴含像素相等）；该测试做反向必红（把期望字节改掉必须判红）
- [x] 1.6 全仓 `load_from_memory` 调用点盘点并登记结论：生产路径只有
      `harness::attachments::image_dimensions` 一处解「任意格式」；`fs_io::transcode_png_to_webp` 用
      `load_from_memory_with_format(Png)`；其余调用点（含 `svg_raster` 测试）只在测试里

## 2. 规格

- [x] 2.1 `specs/harness/spec.md` 写 MODIFIED delta：整条复制 living 的「图片摘录到对话」
      requirement，仅补一条 JPEG 成功 Scenario（`.jpg` 原样入库 + 真实宽高 + 留存引用），不新增 SHALL
- [x] 2.2 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 2.3 `node scripts/openspec-archive-check.mjs`（门禁模式，随 docs-check）确认 delta 无静默删段

## 3. 真机验收场景（本 worker 不跑真机）

- [x] 3.1 新增场景 `920-image-quote-jpeg` + 合成 fixture `jpeg-quote-note.md` /
      `image-quote-photo.jpg`（96×64）：引用 JPEG → 卡片 `.jpg · 96×64` → 发送后留存是
      `lumir-attachment://…jpg` 引用、无 base64；harness 附件字节是 JPEG（SOI magic + nameHash）
- [x] 3.2 `node scripts/acceptance/coverage.mjs` 重生成 `COVERAGE.md`，`coverage.mjs --check` 与
      `node scripts/acceptance/run.mjs --check` 通过
- [x] 3.3 场景 920 真机 PASS（lead 2026-12-09 11:40，DSH driver，dev flavour；安装版未运行、无需暂停）：
      证据 `.local/acceptance/2026-12-09/920-image-quote-jpeg/status.txt` = PASS（19 断言，0 FAIL；
      日志 `.local/missions/batch-dec08/native-run-1.log`）

## 4. 门禁与记账

- [x] 4.1 `scripts/gate.sh quick` 通过（结果与退出码写进报告，不在勾选里复述）
- [x] 4.2 新增 / 修改的断言逐条反向必红实测：主测试 = 去掉 `jpeg` feature（1.2 的红读数就是
      同一条判据的变异体）；vault 测试 = 改错期望字节；表驱动守卫 = 去掉 `jpeg` feature
      （`rust-red-format-table-no-jpeg-feature.log`）；每次变异后恢复输入再判绿，读数落
      `.local/missions/fix-harness-jpeg-attachment-dec08/`
- [x] 4.3 `docs/backlog.md` 归档跟踪队列落一条记录（native 待补，五要件未齐）
- [x] 4.4 节点 2 五态表在 `proposal.md` 填本 worker 能取得的读数（implemented / machine / native /
      archived），未发生项写明原因

## 5. 评审 r1 处置（2026-12-08，P3 ×3）

- [x] 5.1 P3-1：场景 920 的「原样、不二次编码」判据写死 fixture 字节 sha256 前 16 位
      `pasted-efc56c60dab4e0af.jpg`（glob / 卡片 AX / 附件字节路径 / JSONL 引用同钉）；删掉
      「二次编码会改哈希」的错误说法，改为「写死名来自输入字节，二次编码必然不匹配」。真机层
      反向必红（把期望哈希改掉一位）待真机批跑
- [x] 5.2 P3-2：tasks / proposal 的 lock diff、vault 测试口径、红读数与五要件读数改成实测口径；
      spec delta 在 requirement 标题后与新增 Scenario 前补齐空行（与 living 排版一致）
- [x] 5.3 P3-3：新增表驱动守卫 `every_attachment_target_decodes_through_the_write_path`——遍历
      `fs_io::ATTACHMENT_TARGETS`，每个表项用合成样例走生产写路径（`convert_attachment` +
      `image_dimensions`）；表里新增格式而无样例即判红。反向必红：去掉 `jpeg` feature 后该测试
      判红（`rust-red-format-table-no-jpeg-feature.log`），恢复后判绿
- [x] 5.4 复跑 `scripts/gate.sh quick`、`node scripts/acceptance/run.mjs --check`、
      `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict`（读数写进报告）
