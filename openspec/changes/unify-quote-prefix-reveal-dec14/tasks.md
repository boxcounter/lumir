# Tasks: unify-quote-prefix-reveal-dec14

## 0. 裁决

- [ ] 0.1 Alex 裁决 ⚠ 裁决点 1（A / B / C）与 ⚠ 裁决点 2（2a / 2b），按所选选项改写 spec 增量

## 1. 合同

- [ ] 1.1 按裁决改写本 change 的 spec 增量；选 A / B 时把「引用与 callout 容器链里的行首空白可见与列带几何」的显露口径句按 MODIFIED 整块改写
- [ ] 1.2 同步 `docs/specs/replace-widget-contracts.md`（quote-mark / quote-indent / list-quote-prefix）与 `docs/specs/editor-caret.md` 原子步条款
- [ ] 1.3 选 B 时补「内容起点 Backspace」的行为条款与场景（新行为点）

## 2. 实现

- [ ] 2.1 裁决点 2a：实现前跑 WKWebView 真机探针，确认 M119 原缺陷不复发
- [ ] 2.2 按裁决改 `livePreview.ts` / `lists.ts` / `inline-render-state.ts`
- [ ] 2.3 属性测试：显露口径不变量在「容器种类 × 嵌套层数 × 光标位置」分布上恒成立；新增 / 更新验收场景

## 3. 验证

- [ ] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 3.2 受影响视觉 spec 本地跑；基线 `--update` 前截图交 Alex 过目
- [ ] 3.3 新增 / 修改的断言逐条做反向必红实测，两次读数记进证据
- [ ] 3.4 节点 2 记录按 `proposal.md` 的五态表填写
