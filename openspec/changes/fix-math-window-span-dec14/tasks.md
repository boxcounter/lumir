# Tasks: fix-math-window-span-dec14

## 1. 实现

- [x] 1.1 `mathSpansInWindow` 改读全文 span（`documentMathSpans`），`analyzeMathDocument` 移入 `math-lex.ts` 与 `mathBlockSet` 共用缓存
- [x] 1.2 合同条款 `docs/specs/editor-caret.md` C7 + ADDED requirement

## 2. 验证

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 2.2 属性测试 `tests/unit/math-window-spans.test.ts`（随机文档 × 随机窗口中心 × 随机窗宽；>4KB 块 × 真实窗宽；评审复现单例）
- [x] 2.3 反向必红：窗口版退回「只扫窗口文本」后 3 条测试全红，恢复后全绿
- [ ] 2.4 独立评审 clean / merge，绑定最终 tip
- [ ] 2.5 节点 2 记录按五态表填写
