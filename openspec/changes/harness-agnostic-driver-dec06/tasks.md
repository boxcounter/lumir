# Tasks: harness-agnostic-driver-dec06

## 1. 中性化（commit 1）

- [x] 1.1 `LUMIR_CU_BIN` 取代 `KIMICU_BIN`（不留别名）；默认 bin 去掉 KimiCU 路径，缺省为「无默认外部驱动」。
- [x] 1.2 缺驱动报错改中性可执行文案（怎么配、怎么显式选 agent 模式），MUST NOT 含 KimiCU 字样或安装脚本；
      发现顺序显式化，MUST NOT 静默降级。
- [x] 1.3 单测：报错文案不含 KimiCU 字样且给出下一步；**反向必红**：把 KimiCU 字样放回去必须判红。
- [x] 1.4 `scripts/acceptance/README.md` 的依赖与用法段同步（历史现场记录逐字保留）。

## 2. DSH 驱动 shim（commit 2）

- [x] 2.1 shim 骨架：可执行入口（`<bin> mcp`），充当 stdio JSON-RPC server（`initialize` /
      `notifications/initialized` / `tools/call`）；内部起 `dsh --profile cua-mcp`，用临时 `DSH_HOME`、
      `DSH_CUA_CONSENT=allow`、`DSH_CUA_WORKSPACE`；MUST NOT 写 `~/.dsh`。
- [x] 2.2 8 工具翻译 + 快照格式重排：header 合成、字段名对齐、坐标口径换算、合成 index、数字 `window_id`、
      `bundle_id` 补齐、键名映射表、`click` count 与 `type_text` 的 `clear` / `submit` 合成、`scroll` 位移自验。
- [x] 2.3 单测：每个工具一条对账用例，含反向必红。
- [x] 2.4 fidelity 缺口里未能补齐的，写进 `scripts/acceptance/README.md` 的已知边界（中性口径）
      与驱动自己的 `scripts/acceptance/drivers/dsh/README.md`（逐条）。

## 3. 双驱动对照

- [x] 3.1 `--batch core` 在 DSH 驱动下跑通，证据落 `.local/acceptance/`。
- [x] 3.2 差异逐条归类并处置：shim 缺陷修掉 / DSH 能力边界写进 README /
      场景断言过严按 oracle 缺陷处理（本 change 只登记归因，**未改任何断言**）。
- [ ] 3.3 KimiCU 一侧在有 KimiCU 的机器补跑——**放弃理由**：本机没有 `kimi-cu`（DSH 工具链），无法跑；
      已在 `proposal.md` 的 Non-goals 与节点 2 五态表的 native PASS 行如实登记为已知验证缺口。
      双驱动对照只完成了 DSH 一侧；`docs/process/harness/kimi-code.md` 记着 KimiCU 的安装与 `LUMIR_CU_BIN` 用法。

### 验收基线（Alex 2026-12-06 裁 (a)；2026-12-07 返修按独立评审改成最终整批读数）

**DSH 驱动下 core 批 = 25 PASS + 8 FAIL（0 INVALID）**——读数取**最终整批**
`<worktree>/.local/acceptance/2026-12-06-r8-final-batch/`（tip `690a00f8`，2026-12-06 15:47Z 起跑）。
**不用 `<worktree>/.local/acceptance/2026-12-06/` 的累积索引**：该目录每个场景只保留最近一次，
112 的最近一次是 15:54 的单场景复跑（PASS），晚于 15:52 的整批——用它会把整批里的 FAIL 换成事后单跑的 PASS。

逐条归因与证据指针（FAIL 8 条）：

| 场景 | 判红断言 | 归因 | 证据指针 |
|---|---|---|---|
| 34-restyle-theme-skeleton | 2 条 `ax.has` 要求 modeline 左右两段落在**同一个** `AXStaticText` 里 | oracle 陈旧：两侧驱动都不合并相邻静态文本 | DSH：`…/2026-12-06-r8-final-batch/34-restyle-theme-skeleton/ax/01-eink-首屏.txt`（`AXStaticText = "keys.md"` 与 `AXStaticText = "Markdown · 12 行 · UTF-8"` 两个节点）；KimiCU：`<main>/.local/acceptance/2026-12-06/34-restyle-theme-skeleton/ax/01-eink-首屏.txt:252-253`（同为两个节点；全 `.local/acceptance/` 里 `AXStaticText = "Lumir…0.2x"` 零命中） |
| 39-titlebar-identity（A） | 3 条 `ax.has` 要求标题栏「Lumir」+ 版本号、modeline 右段含版本号同节点 | oracle 陈旧：同上 | DSH：`…/2026-12-06-r8-final-batch/39-titlebar-identity/ax/*.txt`；KimiCU：`<main>/.local/acceptance/2026-12-06/39-titlebar-identity/`（`AXStaticText = "Lumir"` 与 `AXStaticText = "0.22.0"` 两个节点） |
| 39-titlebar-identity（B） | 1 条「窗口位置随拖拽移动（Δ ≥ 8pt）」实测 `moved=false`，`(8,40) → (8,40)`，Δ=(0,0) | **间歇、未归因**：KimiCU 同日同场景该条 **PASS**（`(8,40) → (120,80)`），DSH r6 也是 3 条失败（拖拽通过），只有 r8 出现 Δ=(0,0)。**不是** REVIEW.md「第 16 条」的已知真机形态（该条判据只在真机层、且 r6 通过）。本 change 不改断言、不改代码 | `…/2026-12-06-r8-final-batch/39-titlebar-identity/steps.md`；对照 `…/2026-12-06-r6-22pass/39-titlebar-identity/steps.md` |
| 96-harness-transcript-restore | 1 条 `ax.has` 要求 who 行「Agent · 刚刚」同节点 | oracle 陈旧：套件自己的 `metaLineReading` 文档已写明「真机 AX 把 who 行渲染成**两个相邻的** `AXStaticText`」并为此改判结构，这条文本正则与该结论矛盾 | `scripts/acceptance/lib/execute.mjs` 的 `metaLineReading` 注释；DSH：`…/2026-12-06-r8-final-batch/96-harness-transcript-restore/ax/*.txt` |
| 117-harness-composer-soft-break | 2 条像素断言（y≈723 无字形） | 与驱动无关：**文本确实落地**（composer 值 `"hnl-brk-aa\nhnl-brk-cd"`），失败的是探针坐标标定 | DSH：`…/2026-12-06-r8-final-batch/117-harness-composer-soft-break/ax/03-*.txt`（composer 值 + bbox `@1277,1150 722×84` 截图像素 ≈ 窗口点 674–721，探针写死 723） |
| 64-bold-selection-drawselection | 4 条像素断言（选区带未画出） | 失败面在套件自己的 `channel: cgevent` ⌃⇧N chord + 坐标点击 + 像素探针；**无 KimiCU 对照**，按裁决归入 oracle 侧 | `…/2026-12-06-r8-final-batch/64-bold-selection-drawselection/steps.md` |
| 224-harness-scroll-lock | 1 条像素断言（transcript 底部无字形） | 失败面在套件自己的 CGEvent 滚轮 + 像素探针；**无 KimiCU 对照**，按裁决归入 oracle 侧。r6 曾多出一条「未读提示 AXButton 不在场」，**r8 未复现** ⇒ 不作独立归因 | `…/2026-12-06-r8-final-batch/224-harness-scroll-lock/steps.md` |
| 726-harness-skill-hybrid-invocation | 4 条形状正则 | oracle 陈旧：可由 Rust 源码证明**必然不匹配**；计数断言 r8 PASS | `src-tauri/src/harness/turn.rs:661-679`（`ExplicitSkillTrace` 字段序 `name` → `raw_name` → `status`，`raw_name` 恒在中间）；`src-tauri/src/harness/attachments.rs:820-832`（留存消息键序 `role` → `content` → `lumir_skill_trace` → `lumir_user_origin`，而正则要求 `content` 在 `role` 之前、`text` 在 `type` 之前） |
| 112-paste-image-to-vault | `do=waitFor` 40s / 47 次读取超时，仍缺 `/AXImage[^\n]*pasted-[0-9a-f]{16}\.webp/` | **flake**：整批 FAIL、单场景复跑两次均 PASS。两份 AX dump 里既没有 `AXImage` 行也没有 `pasted-` ⇒ 图片 widget 没渲染，不是渲染 / 字段口径问题（驱动不丢 `AXImage`）。粘贴走套件自己的 `do: key { key: "cmd+v", channel: cgevent }` | `…/2026-12-06-r8-final-batch/112-paste-image-to-vault/steps.md` + `ax/*.txt` |

#### 注入 / 粘贴 flake 族（07 / 08c / 114 / 112）

r6 与 r8 之间是**干净对翻**：r6 = 07 / 08c / 114 FAIL、112 PASS；r8 = 07 / 08c / 114 PASS、112 FAIL。
07 / 08c 的失败签名是 `type_text` 的 `dispatched: true` 假绿（目标串出现 0 次、编辑器内容前后逐字节一致，
工具却回 `ok: true`）——即独立评审 P1-1，已在驱动里修（三条分支统一 activate + 落地自验）。
**07 / 08c 各复跑 3 次确认 flake 消失这一步，因 Alex 2026-12-07 冻结真机验收而未做，登记为待验项。**

证据根：`<worktree>/.local/acceptance/`（`-r8-final-batch/` 最终整批、`-r7-pre-final/` 复跑前快照、
`-r6-22pass/` r6 整批）。

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（全绿，exit 0）。
- [x] 4.2 `scripts/gate.sh quick` 绿（编排方跑）：`GATE RESULT: 12/12 PASS（SKIP 1）`，退出码 0（tip `a48fbc71`；
      SKIP 为 `tsc-visual`——该 worktree 未装 `tests/visual` 依赖，本 change 不碰视觉代码）。
- [x] 4.3 反向必红读数逐条记进证据（见报告）。
- [x] 4.4 节点 2 记录按 `proposal.md` 五态表填写；KimiCU 侧的验证缺口如实写。