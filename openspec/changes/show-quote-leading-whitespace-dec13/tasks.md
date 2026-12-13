# Tasks: show-quote-leading-whitespace-dec13

证据目录（git 外）：`.local/missions/show-quote-leading-whitespace-dec13/`。起草期探针在 `.local/probes/quote-ws-dec13/`。

## 0. 前置

- [x] 0.1 节点 1 通过后，把 Alex 的裁决原话写进 `proposal.md`「节点 1」（2026-12-13「看懂了。同意。」，design §7 取舍一并认可）。
- [ ] 0.2 等 `retire-bare-marker-editing-state` 合并进 master 并归档后，本分支 rebase / merge 到 master。核对两条 MODIFIED 的底稿与归档后的 living 逐字一致（只差本 change 的改动），再跑 `node scripts/openspec-archive-check.mjs` 与 `validate --all --strict`。

## 1. 探针先行（输入法）

- [ ] 1.1 真机 + 系统拼音（及 Alex 日常输入法），在实现首版上带 `editorWitness` 事务序记录：形态 7（`> - a` / `>   b` 正文起点）、形态 9（`- a` / `  > q` 缩进第 1 列）、形态 5（`> a` / `  q` 正文起点）各做「首字 → 删空 → 起点再退格 → 提交 → 一次撤销」。把记录到的顺序写进 design §2.7，标明哪些是记录到的、哪些是推断（REVIEW.md「输入法（IME）相关设计从合成事件出发」条）。若发现组合删空吞掉起点前空白而守卫没挡住，先停下回写 design。

## 2. 合同

- [ ] 2.1 `docs/specs/lists.md` 按 design §6 改：适用范围、L5、证伪方式、已知边界；文件头状态行补本 change。
- [ ] 2.2 `docs/specs/editor-caret.md` C6 与输入分布表；`docs/specs/replace-widget-contracts.md` 的 `list-continuation-indent` / `quote-indent` 两行。
- [ ] 2.3 `rg` 清扫旧表述（「容器内的列表续行」「容器前缀与缩进」「缩进随光标显露」），按 design §6 末条逐处改准（REVIEW.md「设定类现状断言只读了一句话」条）。

## 3. 实现

- [ ] 3.1 `src/preview/containers.ts`：新增纯函数 `containerLineSegments`（design §3 第 1 条），注释写明与 `containerPrefixLength` 的分工。
- [ ] 3.2 `src/preview/lists.ts`：引用里的项内段落行返回「容器前缀语法段」隐藏区间 + 内容带 `indent`；`listContentStartAt` 只认项首行内容起点；`build()` 按 X_T 产出间隙与行级悬挂（原点 = 最内层内容左缘）。
- [ ] 3.3 `src/preview/livePreview.ts`：删 `hideQuoteIndent` / `quotePrefixIndent` 的隐藏用途；含列表项带的引用行与 lazy 行改为可见项缩进 + 间隙 + 背景层竖线 + 悬挂（design §3 第 3、4 条）；单层顶层引用装饰逐字节不变；代码块首行前缀改走 `hideCodeLinePrefix`。
- [ ] 3.4 `src/preview/theme.ts`：新增行样式；竖线宽 / 内距 / 色值仍只引用既有变量。
- [ ] 3.5 不改 `src/enter-indent.ts`、`src/keys.ts`、`src/editor.ts` 命令层、`src/composition-prefix-guard.ts`。

## 4. 测试与反向必红

- [ ] 4.1 单测 `tests/unit/quote-leading-whitespace-dec13.test.ts`：design §5 第 1 条的分布与五类断言；独立模型算期望。
- [ ] 4.2 改 `tests/unit/reveal-only-guard.test.ts`、`list-lazy-continuation.test.ts`、`list-content-start.test.ts`、`replace-widget-registry.test.ts` 里「引用内续行隐藏容器前缀与缩进」的期望。
- [ ] 4.3 新 chromium + webkit-realua 属性测试 `tests/visual/scenes/quote-leading-whitespace-dec13.spec.ts`（design §5 第 2 条），并加入 `playwright.config.ts` 的 webkit testMatch。
- [ ] 4.4 `tests/visual/scenes/composition-prefix-guard.spec.ts` 补形态 7、9、10 的组合删空用例。
- [ ] 4.5 `quote-list-geometry.spec.ts`、`render-quote-list.spec.ts`、`callout.spec.ts`、`list-semantics-dec05.spec.ts` 原样绿；「列表项内引用的缩进随光标显露」对应用例按新 Scenario 改写。
- [ ] 4.6 反向必红：design §5 第 3 条逐条，变异走 `scripts/visual/mutation-check.sh`，两次读数进证据。

## 5. 真机

- [ ] 5.1 新增真机场景（编号实现期核对不撞号）+ 合成 fixture（形态 5–11、软折行长行、中文正文），读 `layoutProbe` 元素矩形、⌃F / ⌃B 逐格、⌃D 后落盘字节、⌘Z 复原。
- [ ] 5.2 回扫既有场景：`120-list-lazy-continuation-indent`、12-12 的 `120w`、`271-ime-list-composition-wkwebview`、`261-native-widget-deletion`，以及所有 `editor: has/not` 断言覆盖引用行 AX 文本的场景，按「AX 文本含行首空白」改准。

## 6. 验证

- [ ] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过；`bash scripts/docs-check.sh` 通过。
- [ ] 6.2 `scripts/gate.sh quick` 与 `scripts/gate.sh visual`（动了 `src/preview/**`）全绿，照抄 `GATE RESULT` 行与退出码。
- [ ] 6.3 含引用的 PNG 基线 spec 逐个跑 `scripts/visual/run.sh --stale-check`；任何差异不 `--update`，截图交 Alex 过目。
- [ ] 6.4 新增 / 修改的断言逐条做反向必红实测，两次读数记进证据。
- [ ] 6.5 节点 2 记录按 `proposal.md` 五态表填写；失败项按四类归因。
- [ ] 6.6 实现 PR 在 `docs/backlog.md` 归档跟踪队列落一条本 change 的条目。
