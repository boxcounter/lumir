# Tasks: mark-gutter-menu-line-jan01

## 1. 实现

- [x] 1.1 `src/gutter-menu-mark.ts`：标记 StateField + `gutterLineClass` 提供；`src/gutter-copy.ts` 端口 `open` 返回是否打开、请求带 `onClose`、class 常量
- [x] 1.2 `src/gutter-copy-menu.ts`：teardown（全部关闭路径的公共出口）调 `onClose`；`src/main.ts` 透传并返回是否打开
- [x] 1.3 `src/editor.ts`：菜单打开后标记、关闭清除（事务不进撤销栈、后台会话只换代 state）；baseTheme 作用行样式取 `--sel-band` / `--text`
- [x] 1.4 文案：本 change 不新增可见文案，文案表无改动
- [x] 1.5 菜单开着时菜单所属文档变化（键入、外部改盘重载、harness 写入）即关闭菜单、清除标记（评审 r1 P3-1，编排方裁定）：字段遇 `docChanged` 清空；编辑器在前台 updateListener、后台 `reloadSession` / `applySessionChanges` 三处关菜单

## 2. 测试与验收场景

- [x] 2.1 `tests/unit/gutter-menu-mark.test.ts`
- [x] 2.2 `tests/visual/scenes/gutter-menu-mark-jan01.spec.ts`，并登记进 `tests/visual/playwright.config.ts` 的 webkit-realua；补「文档变化（键入 / 外部改盘）关菜单清标记」「⌃Tab 切标签后关菜单无残留」两组用例（评审 r1 P3-1 / P3-2）；`gutter-copy-path-line.spec.ts` 的「锁定」用例按新合同改写（文档变化 ⇒ 菜单关闭、不写剪贴板）
- [x] 2.3 新增真机场景 `scripts/acceptance/scenarios/1375-gutter-menu-mark.md`（随 PR；真机跑批由编排方合并后统一做）；重新生成覆盖表，`run.mjs --check` 通过

## 3. AI 入口

- [x] 3.1 AI 入口：本 change 只给右键菜单加视觉提示，不新增 / 修改 harness 工具、参数或模型可调用能力，模型没有产生右键的通道，按流程豁免；`keymap-commands` 已有 skill 索引，不改 `scripts/lumir-skill-capabilities.json` / `scripts/lumir-skill-exempt.json`；实现后跑 `node scripts/gen-lumir-skill.mjs --check`

## 4. 验证

- [x] 4.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 4.2 `scripts/gate.sh visual` 通过（照抄 `GATE RESULT` 原文行 + 退出码）：分支期两次 18/19（唯一红为 100k 列表用例）；合并树读数见 `proposal.md` 节点 2 machine PASS 行（`94af53f3` 上 19/19 退出码 0；`5ac21f72` 上 18/19 退出码 1，唯一红 100k 按环境类放行）
- [x] 4.3 新增断言逐条做**反向必红**：去掉标记派发 / 去掉 onClose 清除 / 样式改回 `--hover` / 字段不清除，各自判红、恢复判绿；读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/gutter-mark-MUTATIONS.md`；r2 补 M5–M7（文档变化不关菜单 / 字段改回随改动映射 / 后台会话关闭不清标记），读数同文件（真机场景 1375 的反向必红随 4.6 合并后跑批做）
- [x] 4.4 改前 / 改后截图（light / dark / eink × md / code）落 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-gutter-mark/` 交 Alex 过目
- [x] 4.5 改动面 grep 清扫仓库信息卫生（fixture 全为合成内容）
- [x] 4.6 真机场景 1375 PASS（编排方合并后统一跑批）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/1375-gutter-menu-mark/status.txt` = PASS；1375 的真机反向必红读数未找到，照实记在 `proposal.md` 节点 2
- [x] 4.7 节点 2 记录按 `proposal.md` 的五态表填写；失败项按四类归因

## 人工步骤

- 无：真机场景 1375 由编排方合并后统一跑批，只用已批测试版；开工预检 `node scripts/acceptance/preflight-human-steps.mjs --tasks <本文件>` 读数「已批 0 · 仅某会话 0 · 未批 0 · 未知 0」，无需人现在点同意
