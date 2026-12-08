# Design: add-harness-image-send-downscale-dec08

## 1. 现状与插入点

发送路径（现状，逐字确认于 `src-tauri/src/harness/attachments.rs`）：

1. 粘贴时 `write_image` 落盘：png → 无损 WebP，jpeg / webp 原样，svg 栅格化；文件名 `pasted-<hash16>.<ext>`，**原始分辨率**。
2. 发送时 `expand_image_refs_from` 把 `lumir-attachment://<name>` 读回字节 → `base64_encode` → `data:image/<sub>;base64,…`，
   并在图片前插 `Image N` 文本 part。
3. 三条 wire（Responses / Chat Completions / mock）都只调这一个函数。

降采样的插入点因此是 **`expand_image_refs_from` 读回字节之后、base64 之前**；落盘、读回、缩略图、lightbox、JSONL 全不动。
这与"原图留盘、只改请求"的裁决一致。

## 2. 尺寸算法

~~~text
cap = 2576
long = max(w, h)
if long <= cap: 原字节发送（不产生派生）
else:
  scale = cap / long
  if w >= h: (cap, max(1, round(h * scale)))
  else:      (max(1, round(w * scale)), cap)
~~~

- 只缩放、不裁切 / 不补边 / 不旋转；宽高都用同一 `scale`，纵横比在取整误差内保持。
- `round` 用四舍五入（整数运算：`(side * cap + long / 2) / long`），避免浮点在不同平台上的末位差异。
- 长边 ≤ 上限的图**原字节发送**：不做无意义的重编码，避免 jpeg → WebP 的格式变化与额外字节。
- 上限是固定常量，不读配置、不按 provider / model 分支（裁决点 D1；若 Alex 改值，只改这一个常量与既有测试矩阵）。
- **长边上限不是 token 上限**：Claude 标准档还要求 ⌈w/28⌉×⌈h/28⌉ ≤ 1,568，即使两边都 ≤1,568 px 也可能超（官方例：1075×1520 成本 2,145 tokens，被缩到 924×1307；1920×1080 被缩到 1456×819）。固定长边 cap 只保证「不再因为长边超限而缩」，不保证标准档不缩；标准档 / DeepSeek 仍由服务端按各自预算二次缩放。

## 3. 编码与格式

- 派生图统一**无损 WebP**：复用 `image` crate 的 `WebPEncoder::new_lossless`（落盘 PNG→WebP 已用它），零 C 依赖。
- 不做有损重编码：Claude 官方明确提示重压缩（尤其多次）会损害文字可读性（
  [Vision: Image quality guidance](https://platform.claude.com/docs/en/build-with-claude/vision#image-quality-guidance)）；
  2576 长边下仍优先无损（体积换可读性），且无损编码结果确定。
- 不写时间戳 / EXIF / ICC 之外的派生元数据（复用现有编码器行为；本轮不引入 EXIF 方向重写——方向已由解码器按像素处理）。
- 格式兼容性：Claude 支持 JPEG / PNG / GIF / WebP（[Vision: Supported formats](https://platform.claude.com/docs/en/build-with-claude/vision#supported-formats)）；
  DeepSeek 支持 JPEG / PNG / GIF / WebP（[DeepSeek Vision: Sending Images](https://api-docs.deepseek.com/guides/vision/)）；
  Kimi 支持 image/jpeg / png / gif / webp / bmp / heic / heif（[Kimi Vision: Supported image and video formats](https://platform.kimi.ai/docs/guide/use-kimi-vision-model)）。
  WebP 在三条线都可用。

## 4. 确定性

要求：同一源字节 + 同一上限 → 逐字节相同的派生图。保证手段：

- 纯函数式尺寸计算（整数运算，不依赖平台浮点）；
- 固定缩放算法与固定编码器参数；不注入时间 / 随机数 / 文件名 / 路径；
- 缓存只复用已验证可解码的派生文件，不重新编码；
- 同一安装内跨重启、跨会话、跨 vault 一致（缓存键不含会话 / vault 名以外的可变因素）。

**边界（如实记录）**：跨机器 / 跨编码库版本不承诺逐字节一致——派生缓存不跨机器共享，因此不影响单机 prompt cache；
若将来做跨设备同步，需要重新评估（本 change 不做）。测试用「同一进程两次 + 删缓存重算」三条读数钉住确定性。

## 5. 缓存

- 键：源附件名（`pasted-<hash16>.<ext>`，本身是内容哈希）+ 上限常量。
- 路径：`<config_dir>/harness/attachments/<vault 稳定 id>/derived/<源名去扩展名>-l2576.webp`。
  若将来采用 per-model 上限（裁决点 D1 的进一步备选），文件名 / 键需追加档位或上限值，避免换模型后误命中；本 change 不做。
  源名已含 hash，故路径稳定、无需再哈希派生字节。
- 写：tmp 文件 + rename 原子写；并发两个请求同时生成同一派生时，后写者 rename 覆盖同内容文件（内容相同，无副作用）。
- 读：命中且**头部可解析、尺寸匹配**即用（见下条边界）；缺失 / 头部损坏 / 尺寸不符 → 重新生成。
- 生命周期：随原图同目录；删除缓存只导致重算；不进 vault、不进 JSONL / wire / 草稿 / 快照、不进 git。
- 为什么不用系统临时目录：临时目录的清理语义与「引用还在但派生没了」耦合不清；同目录跟随原图最直观（裁决点 D4）。
- **已知边界（2026-12-08 编排方裁决，接受）**：缓存校验只读 WebP **头部**，不整图解码——头部合法但**正文损坏**的派生文件不会被识别，会按缓存命中发送。缓解：派生文件只由本进程以原子替换写生成（`replace_attachment_atomic`，tmp + rename），不存在部分写入的中间态；正文损坏时 provider 会以图片解码失败收口（本轮人话错误、不静默换像素）。选择头部校验是为了守住 §7「缓存命中只做一次文件读取 + base64」的性能承诺。

## 6. 接入与 wire 一致性

- 修改只在 `expand_image_refs_from`：读出源字节 → 尺寸判定 → （命中缓存）读派生 /（未命中）生成并写 → base64。
- 三条 wire 与 mock 已共用该函数；**不新增第二处调用**。`wire_body_bytes`（发送量计量）也经同一构造，读数随之变小。
- `Image N` 标签行原样保留（不追加尺寸，裁决点 D3）；`lumir_label` 仍只活在留存 / 装配面并在此剥除。
- 纯文本请求：`expand_image_refs` 先做「有无引用」判定，无引用直接返回，不解析附件目录、不建 `derived/`（既有零副作用口径）。

## 7. 性能与内存

- 首次发送：解码 + 缩放 + 无损编码（2576 长边、16:9 约 3.7MP），量级为几十到百毫秒（实现期用 bench 记录；不进文档打开路径）。
- 缓存命中：一次文件读取 + base64（与现状相同量级，字节更小）。
- 峰值内存：逐张处理，编码完成即释放派生字节，只保留当前 data URL；不把全部图片的派生同时留在内存。
- 不改 `50MB` 附件上限；派生图只可能更小（长边 ≤ 源长边、无损 WebP），不会制造新的超限面。

## 8. 失败与边界

- 源字节解码失败 / 缩放失败 / 编码失败：返回既有人话 `CommandError`，`expand_image_refs` 向上传播，本轮发送以错误收口、零 provider 请求。
  **MUST NOT** 退回原图发送（否则同一请求在不同时刻发送不同像素，破坏可复现性与用户预期）。
- 原图缺失：沿用既有 `harness_image_read_failed`（人话错误），不因降采样改变。
- 派生缓存正文损坏（头部仍合法）：本 change 不检测（见 §5 已知边界），发送以 provider 的图片解码错误收口，不静默退回原图；原子替换写保证不会读到半截写入。
- 极端细长图（1×5000）：短边取 `max(1, …)`，长边 2576；不产生 0 边。
- 动图（GIF / WebP 动画）：落盘格式表当前只收 png / jpeg / webp / svg（`fs_io::ATTACHMENT_TARGETS`），WebP 动画不在本 change 的处理面；
  若未来支持，需单独裁决帧处理（本 change 不碰）。

## 9. 三家后端的图片限制（cap 的依据）

| 后端 / 档位 | 模型 | 长边 / 尺寸 | 每图 token / 体积 | 来源 |
|---|---|---|---|---|
| Claude 标准档 | 所有其他模型 | 1568 px 长边；视觉 token 1,568 | 单图 base64 ≤10 MB；>20 张时更严（建议 ≤3000 px） | [Vision](https://platform.claude.com/docs/en/build-with-claude/vision) |
| Claude 高清档 | Claude 4.7 and later（含 claude-opus-5-5 / claude-sonnet-5-5） | 2576 px 长边；视觉 token 4,784；自动生效、无需 beta 头或 opt-in | 同上 | 同上 |
| DeepSeek | 自动缩到总像素约 1300×1300；单边 8192（≥15 张时 4096） | 每图 ≤1024 tokens；单图 32 MiB；请求体 48 MiB | [DeepSeek Vision](https://api-docs.deepseek.com/guides/vision/) |
| Kimi | 建议 ≤4K（4096×2160） | 请求体 ≤100M；高清只增时间 | [Kimi Vision](https://platform.kimi.ai/docs/guide/use-kimi-vision-model) |

视觉 token 统一为 ⌈w/28⌉×⌈h/28⌉，且**长边与 token 两条上限同时成立**（官方表：3840×2160 → 标准档 1456×819 / 1,560 tokens，高清档 2576×1449 / 4,784 tokens；2000×1500 → 标准档 1269×952）。

结论：推荐 **2576**。它正好是 Alex 目标模型（claude-opus-5-5 / claude-sonnet-5-5，属高清档）的原生长边上限，选它时高清档 Claude
不再被服务端缩边；DeepSeek 无论如何都会在服务端缩到总像素约 1300×1300，Kimi 也远在 4K 建议范围内，所以不会浪费。
1568 是标准档的原生长边上限、token 最省，但会让高清档模型提前丢掉 1568–2576 的细节；2048 居中，仍高于标准档、低于高清档。

`add-harness-anthropic-messages-dec08`（在途）会新增 `anthropic` preset，因此本 change 不以「当前没有 Anthropic 直连」为依据；
cap 取高清档上限是因为 Alex 的目标模型都在高清档。标准档模型仍会按自己的视觉 token 预算二次缩放——长边 cap 对它们只是上界，
不是「保证不缩」的承诺。

## 10. 验证计划

- 单测：尺寸矩阵 / 确定性 / 缓存命中与损坏 / wire 一致性 / 失败不回退（tasks 3.1–3.6）。
- 新断言逐条反向必红：改上限为无、改缩放为放大、改裁切，对应断言必须判红。
- 真机场景 913：mock provider 下断言 wire 长边 2576，原图字节 / mtime 不变，JSONL 只存引用，卡片读数仍是原图尺寸。
- 门禁：`validate --all --strict`、`scripts/docs-check.sh`、`scripts/gate.sh quick`；无 UI 改动时 visual 记「不适用 + 原因」。
