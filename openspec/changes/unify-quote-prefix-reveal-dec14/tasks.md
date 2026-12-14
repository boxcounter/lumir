# Tasks: unify-quote-prefix-reveal-dec14

## 0. 裁决

- [x] 0.1 Alex 裁决 ⚠ 裁决点 1 = B、⚠ 裁决点 2 = 2a（2026-12-14「采纳。」），spec 增量按所选选项改写

## 1. 合同

- [x] 1.1 spec 增量：ADDED「引用前缀 `>` 与 callout 内容行的显露口径」；MODIFIED「引用与 callout 容器链里的行首空白可见与列带几何」（显露口径句）、「强调系祖先内的行内构造渲染不变量」「图片引用的原文与图片并显」（去掉 callout 行级口径）；「live preview 装饰层」换场景名走 RENAMED → REMOVED → ADDED
- [x] 1.2 同步 `docs/specs/replace-widget-contracts.md`（quote-mark / quote-indent / code-line-container-prefix / emphasis-marks）与 `docs/specs/editor-caret.md` C6 原子步条款；replace-widget 登记表单测同步
- [x] 1.3 内容起点 Backspace：交给上游 `deleteMarkupBackward`，写成场景，不自造分派

## 2. 实现

- [x] 2.1 裁决点 2a：M119 真机探针 06c——d628aa6e 上 PASS；origin/master 构建上反向必红（7 条断言 FAIL）
- [x] 2.2 `livePreview.ts`（QuoteMark / 容器块行前缀恒隐藏）、`containers.ts`（`containerPrefixHiddenRanges`）、`lists.ts`（`lineHiddenPrefixRanges` 原子步）、`inline-render-state.ts`（删 callout 行级显露）
- [x] 2.3 属性测试 `tests/unit/quote-prefix-reveal-dec14.test.ts` + 视觉 spec `tests/visual/scenes/quote-prefix-reveal-dec14.spec.ts`；旧口径用例改判（m119-callout-source、m110-interaction、quote-list-geometry、emphasis-nested-inline-dec12、hidden-tail-caret）

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 受影响视觉 spec 本地跑；整档 visual 在 d628aa6e：GATE RESULT: 18/18 PASS（SKIP 0，沿用 0），无基线差异
- [x] 3.3 新增 / 修改的断言反向必红（scripts/visual/mutation-check.sh 三次变异全红、恢复后哈希回到变异前）
- [ ] 3.4 节点 2 记录按 `proposal.md` 的五态表填写
