# Tasks: harness-path-shorthand-jan01

> 节点 1 已批准（见 0.1）；下列各项已实现并验证，证据指针见 `proposal.md` 节点 2 块。

## 0. 节点 1 与红线

- [x] 0.1 节点 1 已通过：Alex 2027-01-01「好，我们采纳中间那种，也就是允许但不推荐。现在没有别的异议了，我们可以开始实现。」（记录见 `proposal.md` 节点状态块）
- [x] 0.2 开工前过一遍 `REVIEW.md`，重点「同一语义两处真源」「断言等价于子串」
- [x] 0.3 后缀判据只复用 `lineSuffixAt`，MUST NOT 另写正则；工具卡片的显示与点击不动

## 1. 纯函数层（`src/harness-path-link.ts`）

- [x] 1.1 简写识别：行内代码整段 / 纯文本前一字符为空白或段首；`10:30`、`参数:3`、`:12x` 不认
- [x] 1.2 短名计算：文件名 + 后缀、目录最后一级 + 尾斜杠、重名逐级加父目录、同一路径多次不算重名
- [x] 1.3 单测覆盖 1.1 / 1.2 的正反例（`tests/unit/harness-path-link.test.ts`）

## 2. 面板接线（`src/harness-panel.ts`）

- [x] 2.1 每条消息一份「最近文件」游标，跨正文段连续、流式定稿块与尾块衔接、收尾全量重算
- [x] 2.2 简写链接走同一个 `ctx.openFile(path, line, lineEnd)` 出口（含瞬态行高亮）
- [x] 2.3 可见文本改短名；`title` / `aria-label` = 完整路径 + 后缀；重名按整条消息计算
- [x] 2.4 正文 `copy`：链接整个在选区内时写完整文本，否则走默认
- [x] 2.5 渲染单测（`tests/unit/harness-transcript-render.test.ts`）：简写可点、无对象保持纯文本、跨段绑定、不跨消息、
      目录不作对象、代码块不作对象、重名加父目录、悬停与读屏名

## 3. 提示词

- [x] 3.1 改 `src-tauri/src/harness/prompts/path-reference.md`（措辞见 design §5）
- [x] 3.2 改 `src-tauri/src/harness/context.rs` 的包含断言（新措辞在场、旧「每次引用都写独立的完整路径」不在场）

## 4. AI 入口

- [x] 4.1 AI 入口 = 路径引用纪律段本身（模型按它写简写）；归档时包装器重新生成 `lumir` skill

## 5. 验收场景与视觉

- [x] 5.1 核对并改准按名匹配路径链接的验收场景（161 / 161g / 221 等）：确认 `aria-label` 后 AX 名取值，按实测改——AX 名取 aria-label = 完整路径，既有判据无需改；真机 161 / 161g / 221 PASS
- [x] 5.2 新增验收场景：mock 回复含 `完整路径:12` + 行内代码 `:40` + 同名文件两处；断言短名、简写可点落行、悬停名
- [x] 5.3 新增 / 改 chromium 视觉场景：短名与简写链接的结构断言（可见文本、`title`、点击落行）；
      含长路径链接的整页基线按 design §6 核对
- [x] 5.4 `node scripts/acceptance/run.mjs` 跑 5.1 / 5.2 涉及场景（真机，用已批的测试版）

## 6. 验证

- [x] 6.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.2 `scripts/gate.sh all` 全绿（照抄 `GATE RESULT` 原文行 + 退出码）
- [x] 6.3 新增 / 修改的断言逐条做**反向必红**实测（例：把简写绑定改成取最早文件、把短名改回全路径），两次读数记进证据
- [ ] 6.4 真实 provider 抽样一轮：看模型是否按新纪律写简写（人工观察，不作机器判据）——放弃于本 change：规格明文「遵从度按抽样观察验收，MUST NOT 写成机器断言、不据此判实现失败」；改在合并后 Alex 日常使用中观察
- [x] 6.5 节点 2 记录按 `proposal.md` 五态表填写

## 人工步骤

- 无：真机只用已批的测试版 `com.lumir.app.acceptance`；开工时按 `preflight-human-steps.mjs` 读数复核本段
