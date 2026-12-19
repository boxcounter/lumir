# Tasks: add-gfm-footnotes-dec19

> 节点 1 已由 Alex 2026-12-19 通过（见 proposal「节点 1：提案评审」）。实现顺序：断言先行并做反向必红，再改实现。证据落 `.local/missions/add-gfm-footnotes-dec19/`。

## 0. 裁决落地

- [x] 0.1 节点 1 裁决原话与 D1–D3 结果已写进 proposal 顶部，spec delta 已按 D2 新方案调整

## 1. 机器断言先行

- [ ] 1.1 解析单测：design §6「解析」「匹配」两行的合成 fixture 逐例比对
- [ ] 1.2 视觉场景（chromium + webkit-realua）：渲染、显露、手形三态、跳转落点、无 `link_open`、文档与历史不变
- [ ] 1.3a 引用列表：单引用直跳、多引用弹列表、⌘ 系直达、出发项预选与失效、文档改动作废、键盘合同
- [ ] 1.3 约 1MB 合成长文档：定义在文末时最终出现链接样式，点击跳到正确定义
- [ ] 1.4 结构断言：脚注节点名只出现在解析扩展与适配函数两个文件
- [ ] 1.5 回扫并跑通既有断言：方括号文本、引用式链接、链接定义行、标准链接、`render-link.spec.ts`、`12-links.md`
- [ ] 1.6 新增断言逐条反向必红，红 / 绿读数落证据目录

## 2. 实现

- [ ] 2.1 `src/preview/footnote-syntax.ts`：lezer `MarkdownConfig`，接入 `src/editor.ts` 与 `src/preview/attachments.ts` 的解析配置
- [ ] 2.2 `src/preview/footnotes.ts`：适配函数与定义索引（D3 的裁决方案）
- [ ] 2.3 装饰层接入；跟随链路 `src/link-follow.ts` 接入脚注分支；指针手势与落点修正接入新元素
- [ ] 2.4 引用列表：复用链接菜单浮层；出发位置内存记录与失效
- [ ] 2.5 `tests/unit/activatable-registry.ts` 登记编辑器正文与 vault 外只读文档两类元素

## 3. 文案

- [ ] 3.1 引用列表读屏名与行号格式：从 `文案-Copy.md` 当前末位之后连续取号，`src/copy-data.ts` 与 `文案-Copy.md` 逐字一致

## 4. 真机验收场景

- [ ] 4.1 新增验收场景（合成 vault、合成标签）：点击引用跳到定义、点击定义标签跳回、无定义引用无动作
- [ ] 4.2 `node scripts/acceptance/coverage.mjs` 与 `node scripts/acceptance/run.mjs --check` 通过

## 5. 视觉基线（须 Alex 过目）

- [ ] 5.1 三主题截图交 Alex 过目后再 `--update` 新 spec 基线；既有基线回扫

## 6. AI 入口

- [ ] 6.1 豁免：脚注是 Markdown 语法渲染与文档内跳转，不新增 harness 工具 / 命令 / 参数；模型经既有读文件工具读到的原文已含脚注；`editor-live-preview` 已在能力索引中，`node scripts/gen-lumir-skill.mjs --check` 保持绿

## 7. 验证与节点 2

- [ ] 7.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [ ] 7.2 `scripts/gate.sh visual` 照抄 `GATE RESULT` 与退出码；性能项照 ADR 0002 读数（resident-memory 超阈为 master 既有问题，Alex 2026-12-19 裁决不处理）
- [ ] 7.3 信息卫生：fixture、截图、文档只用合成标签与正文，提交前 text 级 grep 清扫
- [ ] 7.4 节点 2 五态表与归档记录