# Tasks: add-harness-image-send-downscale-dec08

## 1. 派生算法与缓存

- [ ] 1.1 在 `src-tauri/src/harness/attachments.rs`（或同层小模块）定义唯一常量 `ATTACHMENT_LONG_EDGE_CAP = 2576` 与纯函数
      `downscaled_dimensions(width, height) -> Option<(u32, u32)>`：长边 ≤ 上限返回 `None`；否则长边 = 上限、短边 = `round(短边 × 上限 / 长边)`
      且 ≥ 1；不放大、不裁切、不改纵横比。
- [ ] 1.2 派生图编码：解码源字节 → 按目标尺寸缩放（确定性算法，如 Lanczos3）→ 无损 WebP（复用 `fs_io::transcode_png_to_webp` 的编码口径，
      必要时抽共用函数）；不写时间戳 / EXIF / 随机元数据。
- [ ] 1.3 缓存落点：`<config_dir>/harness/attachments/<vault 稳定 id>/derived/<源名去扩展名>-l2576.webp`；原子写（tmp + rename），
      已存在且可解码即复用；损坏 / 缺失时重新生成；目录只在首次生成时创建。
- [ ] 1.4 失败路径：解码 / 缩放 / 编码失败返回既有人话 `CommandError`（`attachment_decode_failed` / `attachment_encode_failed` 一类），
      `expand_image_refs` 原样向上传播；MUST NOT 退回原图字节。
- [ ] 1.5 纯文本请求零副作用：无 `lumir-attachment://` 引用时不解析附件目录、不创建 `derived/`、不读任何文件。

## 2. 接入发送路径

- [ ] 2.1 `expand_image_refs_from` 在读取源字节后、base64 编码前调用降采样；派生命中直接读派生文件，未命中生成后读回。
- [ ] 2.2 三条 wire（`ResponsesClient::wire_body`、`ChatCompletionsClient::build_wire_body`、`MockClient::complete`）仍只经这一条展开路径，
      MUST NOT 在 client / 前端另写一份；mock 收到的 data URL 与真 client 相同。
- [ ] 2.3 `Image N` 标签行、part 类型、`lumir_label` 剥离、JSONL 引用形态全部保持不变（`expand_image_refs_expands_and_propagates_errors` 现有断言只改期望的字节）。
- [ ] 2.4 原图字节与 mtime 在发送前后不变；`harness_read_image` / 缩略图 / lightbox 仍读原图（本 change 不改这些路径）。

## 3. 单测与反向必红

- [ ] 3.1 尺寸矩阵：3840×2160 → 2576×1449、1440×3200 → 2576×1159、3000×3000 → 2576×2576、2000×1500 → 原字节、
      800×600 → 原字节、1×5000 → 1×2576、长宽相等 / 奇数边各一例；逐例断言输出尺寸与纵横比。
- [ ] 3.2 确定性：同一源字节连续编码两次、模拟缓存删除后重新生成，产物 SHA-256 相同；不同源字节产物不同。
- [ ] 3.3 缓存：第二次发送不重新编码（可用编码调用计数 / 文件 mtime 断言）；手工损坏缓存后重新生成；删除缓存只重算。
- [ ] 3.4 wire 一致性：同一张需要降采样的图分别经 Responses、Chat Completions 与 mock 展开，data URL 哈希相同。
- [ ] 3.5 失败：坏 PNG / 编码失败 → 发送以人话错误收口、零请求；断言没有「原图被发出」的兜底。
- [ ] 3.6 反向必红：把上限改成 `None`（不降采样）或把缩放改成放大 / 裁切，3.1 / 3.2 / 3.4 必须判红；恢复后判绿，两次读数进证据。

## 4. 验收与真机

- [ ] 4.1 新增真机验收场景 910（`scripts/acceptance/scenarios/910-harness-image-send-downscale.md`）：在合成 vault 粘贴 / 引用一张
      3840×2160 合成图，经 mock provider 发送；断言 mock 收到的 data URL 解码后长边 2576、原图文件字节与 mtime 不变、
      JSONL 只含引用、transcript 卡片宽高仍是 3840×2160。
- [ ] 4.2 场景 910 的反向必红：把上限改回不降采样或把 mock 记录改错时判红。
- [ ] 4.3 视觉：无 UI / CSS 改动，预期无基线变化；若 DOM / 样式意外变化，本地跑 `scripts/gate.sh visual`，需要新基线时停手交 Alex 过目。

## 5. 契约与文档

- [ ] 5.1 同步 `docs/specs/config-reference.md` 不涉及新配置键；若实现把上限落成配置，先停下（本 change 明确固定常量，不加配置键）。
- [ ] 5.2 在 `src-tauri/src/harness/attachments.rs` 模块头补一段派生与缓存说明（含「原图不动」「不进 vault」「删除只重算」）。
- [ ] 5.3 检查既有图片相关验收场景（112 / 113 / 116 / 127 / 129 / 148 / 168 / 222 等）是否有「发送即原图字节」的隐含期望，
      逐条改准或登记不适用。

## 6. 门禁与收口

- [ ] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 6.2 `bash scripts/docs-check.sh` 通过。
- [ ] 6.3 `scripts/gate.sh quick` 通过；报告时照抄 GATE RESULT 原文行 + 退出码。无视觉改动时 visual 档写「不适用 + 原因」。
- [ ] 6.4 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写；失败项按「失败与 finding 归类」四类归因。
