# harness 增量规格（change add-harness-image-send-downscale-dec08）

> 起草注记（非规格正文）：MODIFIED 块按当前 living spec 整块复制再改，避免归档时整块替换造成
> 静默丢段（口径见 docs/process/openspec-workflow.md）。provider 图片限制的事实来自本轮抓取的官方文档，
> 链接见「图片投递前的长边降采样」条。

## MODIFIED Requirements

### Requirement: 区外图片附件粘贴

harness composer SHALL 支持粘贴剪贴板图片：含 `image/*` 时拦截粘贴，把图片落到 `<config_dir>/harness/attachments/<vault 稳定 id>/` 的内容寻址文件，并按「CM 对话输入区与区外附件」的落位规则插入图片卡片。vault 稳定 id、MIME / 50MB / 落盘转码 / 落盘不降级分辨率（发送期按「图片投递前的长边降采样」降采样）、图优先、多图取第一项和不写 vault 的既有约束不变。图片落盘成功 SHALL 按 caret 落位：caret 在行首时锚在该行行首，在行中时拆行，在行尾且其后还有行时锚到下一行行首（不额外插空行），在文末时补行；caret 停在卡片下方行首，MUST NOT 删除或改写问题文字。失败后给人话 toast、不插卡片、不留半截临时文件。

图片卡片 SHALL 呈现可见缩略图与移除钮；字节经读回命令按需取，MUST NOT 把 base64 落进卡片数据、草稿或留存。发送后 transcript 按块序投影呈现，历史快照仍能从引用还原任意交错图片卡。

#### Scenario: 贴图只追加附件

- **WHEN** caret 在文末，用户粘贴一张 png 截图
- **THEN** 图片写 harness 附件目录，文末补一个 `\n`、图片卡片追加在全部文字之后；原文本逐字节保留、caret 在新行行首、焦点在文本区；vault 零写入，可直接继续输入

#### Scenario: 图文同板与失败回归

- **WHEN** 剪贴板同时含文字和多张图片，或图片格式不支持 / 超限 / 落盘失败
- **THEN** 前者只取第一张图且不写夹带文字；后者给对应 toast、无新卡片、无半截文件，原文本保持

#### Scenario: 行中贴图拆行

- **WHEN** 问题文字中间有 caret，用户粘贴一张 png 截图
- **THEN** 该行在 caret 处拆行，图片卡片落在前后半句之间；原文本逐字节保留、caret 在卡片下方行首；拆行与卡片插入是同一条 transaction


#### Scenario: 落盘保原分辨率、发送期才降采样

- **WHEN** 用户粘贴一张 3840×2160 的 png 截图并发送
- **THEN** harness 附件目录里的 `pasted-<hash16>.webp` 仍是 3840×2160 的无损 WebP（字节与 mtime 在发送前后不变）；provider wire 收到的是长边 2576 的派生图，JSONL 仍只存引用

### Requirement: 附件前置图片投递协议

发送新消息时，系统 SHALL 把卡片按**块序**投影为 Responses API content parts：图片 part 落在它的块位置，文本 part 是相邻文字行的连续段；块序是唯一顺序，MUST NOT 以「全部附件前置」为固定投影（全部卡片恰在文字之前只是块序的一个特例）。文本与图片由既有 `projectDelivery` 同源产出，文本 part MUST NOT 包含引用 / 消息摘录卡片编号；图片按同一编号源携带 `Image N` 结构化标签。

会话 input 项与 JSONL MUST NOT 内联图片字节；图片以 `lumir-attachment://<内容寻址名>` 引用留存，provider wire 在发送前展开为 data URL。展开失败不得静默缺图；引用按当前 vault id 解析，历史恢复继续从 wire 引用还原图片卡片及其历史交错位置。块序投影 MUST NOT 改变 wire 的 part 类型、标签格式或留存形态。展开 SHALL 在 data URL 编码前应用「图片投递前的长边降采样」：引用形态、part 类型、`Image N` 标签与留存形态都不变，只有 data URL 内的像素与字节可能来自派生图。

#### Scenario: content parts 附件前置

- **WHEN** 全部卡片都锚在完整问题之前（例如先插图片 A、引用卡、图片 B，再在下方输入多行问题），用户发送
- **THEN** 图片 A / B 的 parts 与引用上下文都在完整问题之前，图片相对顺序和标签为 Image 1 / Image 2；这是块序的特例，问题换行完整保留

#### Scenario: content parts 按块序交错

- **WHEN** 块序为「文字 A / 图片 X / 文字 B / 引用卡 / 文字 C」，用户发送
- **THEN** parts 依次是 text(A)、image(X, Image 1)、text(B + 引用上下文 + C)；图片标签与卡片徽标一致，问题换行完整保留

#### Scenario: 引用进留存、展开进 wire

- **WHEN** 携带图片卡片的交错消息发出并落盘
- **THEN** JSONL 中只有 harness 附件引用且无 base64，provider 请求同位置是展开后的 data URL；展开失败则本轮人话收口、不缺图发送

#### Scenario: 历史交错消息不改写

- **WHEN** 恢复一条历史交错消息，其中图片卡在文字之间
- **THEN** 恢复路径按留存原文还原图片卡片及其交错位置，JSONL 逐字节不变；编号按该消息自己的图序重建


## ADDED Requirements

### Requirement: 图片投递前的长边降采样

原图 SHALL 保持现状落盘（内容寻址、原始分辨率、既有转码口径），降采样只发生在**构造 provider 请求**时：`attachments::expand_image_refs` 把 `lumir-attachment://` 引用展开为 data URL 之前 SHALL 先按本条的长边上限处理。上限 SHALL 为固定常量 `2576` px（长边；本 change 的起草值，见 proposal 裁决点 D1），不随 provider / model / wire 变化；`2576` 是 Claude 高清档（Claude 4.7 and later models，含 Alex 目标模型 claude-opus-5-5 / claude-sonnet-5-5）的原生长边上限，高清档自动生效、无需 beta 头或客户端 opt-in；标准档（其余模型）长边 1568 px、视觉 token 1,568，视觉 token = ⌈w/28⌉×⌈h/28⌉，且**长边上限单独不保证标准档不缩**——即使长边 ≤2576，标准档仍会按自己的 token 预算在服务端二次缩小（官方例：2000×1500 → 1269×952）（[Vision: Resolution and token cost](https://platform.claude.com/docs/en/build-with-claude/vision#resolution-and-token-cost)）。Kimi 官方建议图片分辨率不超过 4K（4096×2160）（[Kimi Vision](https://platform.kimi.ai/docs/guide/use-kimi-vision-model)），DeepSeek 会把图片自动缩到总像素约 1300×1300、每图消耗上限 1024 tokens（[DeepSeek Vision](https://api-docs.deepseek.com/guides/vision/)）。因此 2576 不浪费高清档 Claude 能利用的细节；DeepSeek / Kimi 虽仍会在服务端按各自预算进一步缩小，但本地保留更多像素不会降低它们的结果，只是把输入上界对齐到高清档 Claude。

降采样规则 SHALL 为：仅当长边 > 上限时缩放；长边 = 上限，短边 = `round(原短边 × 上限 / 原长边)` 且至少 1 px；MUST NOT 放大（长边 ≤ 上限的图原字节发送）；MUST NOT 改变纵横比、裁切、旋转或补边。派生图 SHALL 为无损 WebP（与落盘 PNG→WebP 同一编码器与参数），MUST NOT 有损重编码——小字截图的可读性优先于体积，Claude 官方也提示重压缩会损害文字可读性（[Image quality guidance](https://platform.claude.com/docs/en/build-with-claude/vision#image-quality-guidance)）。

同一份源字节 + 同一上限 SHALL 产出逐字节相同的派生图（同一解码器、同一缩放算法、同一编码参数、不写时间戳 / EXIF / 随机元数据）；重复发送同一张图 MUST NOT 产生不同的 data URL 字节，以便 provider 的 prompt cache 前缀稳定。派生图 SHALL 以内容寻址缓存：键 = 源附件名（已是内容哈希）+ 上限，落 `<config_dir>/harness/attachments/<vault 稳定 id>/derived/<源名去扩展名>-l2576.webp`，原子写、已存在即复用；缓存损坏 / 缺失时 SHALL 重新生成。缓存 MUST NOT 进 vault、MUST NOT 进 JSONL / wire / 草稿 / 快照；删除缓存只导致重算，MUST NOT 影响原图。

降采样 SHALL 只发生在 `expand_image_refs` 这一条展开路径上：真 client（Responses / Chat Completions）与 mock SHALL 收到同一份降采样字节，MUST NOT 在 provider 适配器、前端或 mock 各写一份。

模型侧标签 SHALL 仍为 `Image N`，MUST NOT 追加原图 / 派生图尺寸文本：`Image N` 是模型指代单张图的唯一把手，尺寸不进入既有 wire 前缀合同（见「附件前置图片投递协议」）。模型只看到实际投递的像素；系统 MUST NOT 声称模型看到了原图分辨率，人侧卡片元信息仍显示原图宽高。

解码 / 缩放 / 编码失败 SHALL 以既有人话错误收口并终止本轮发送，MUST NOT 静默退回原图发送、MUST NOT 静默缺图。派生只发生在含图片引用的请求上；纯文本请求 MUST NOT 读取附件目录或创建缓存目录。派生图生成 MUST NOT 进入文档打开路径（ADR 0002 §6 性能合同）；缓存命中时发送路径只做一次文件读取与 base64 编码。

#### Scenario: 大图按长边降到 2576

- **WHEN** 发送一张 3840×2160 的图片附件
- **THEN** wire 上的 data URL 解码后长边为 2576、短边为 1449（保持纵横比），格式为无损 WebP；原图文件字节与 mtime 不变

#### Scenario: 小图不放大、原字节发送

- **WHEN** 发送一张 800×600 的图片附件
- **THEN** wire 上的 data URL 逐字节等于原附件字节的 base64；不产生派生文件，不创建 `derived/` 目录

#### Scenario: 确定性可复算

- **WHEN** 同一张 3840×2160 图片在同一 vault 连续发送两次（中间重启应用），再在另一会话发送一次
- **THEN** 三次 wire 的 data URL 逐字节相同；第二次起命中缓存，不重新编码

#### Scenario: 纵横比与取整

- **WHEN** 发送一张 1440×3200 的竖屏截图
- **THEN** 长边为 3200→2576，短边为 1159（round(1440×2576/3200)），宽高比与取整公式一致；不裁切、不补边

#### Scenario: 所有 wire 收到同一份派生字节

- **WHEN** 同一张需要降采样的图片分别经 Responses、Chat Completions 与 mock 发送
- **THEN** 三条路径展开出的 data URL 哈希相同；mock 记录的就是同一份派生字节

#### Scenario: 失败不静默退回原图

- **WHEN** 附件字节在解码 / 缩放 / 编码阶段失败
- **THEN** 本轮以既有人话错误收口、零 provider 请求；MUST NOT 把原图直接发出，MUST NOT 缺图继续

#### Scenario: 长边上限不等于 token 上限

- **WHEN** 发送一张 2000×1500 的图片附件，当前模型属 Claude 标准档
- **THEN** Lumir 不降采样（长边 2000 ≤2576，原字节发送）；provider 端仍会按标准档视觉 token 预算缩到约 1269×952；系统 MUST NOT 声称模型看到了 2000×1500

#### Scenario: 模型标签与卡内读数不变

- **WHEN** 发送一张需要降采样的图片
- **THEN** wire 的标签行仍只有 `Image N`，没有尺寸文本；composer / transcript 卡片的宽高读数仍是原图尺寸
