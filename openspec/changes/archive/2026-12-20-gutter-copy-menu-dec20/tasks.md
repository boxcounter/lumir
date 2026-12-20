# Tasks: gutter-copy-menu-dec20

## 1. 取值层与文案

- [x] 1.1 `src/gutter-copy.ts`：端口改为「请求菜单」（携带锁定的行号与锚点坐标）；新增菜单项清单的纯函数（vault 内两项 / vault 外一项），绝对路径经注入的 `vaultAbsolutePath` 取值，不在本模块拼接
- [x] 1.2 `src/copy-data.ts` + `文案-Copy.md` 新增两条菜单项文案（复制相对路径 / 复制绝对路径），中英双语，取下一个空闲 D 号
- [x] 1.3 `tests/unit/gutter-copy.test.ts`：vault 内两项输出、vault 外一项、含空格与中文路径、首末行、无字面花括号

## 2. 菜单与接线

- [x] 2.1 菜单浮层：复用 `link-menu` / `tree-menu` 同族结构与 `src/popup-nav.ts` 统一键盘合同，登记 `src/popup-registry.ts`、Escape 层栈；不挂容器级 mousedown preventDefault（REVIEW.md 对应条）
- [x] 2.2 `src/editor.ts`：gutter `contextmenu` 改为请求菜单；mousedown 默认行为照旧消费，`"off"` 档临时 gutter 不因 focusout 卸除
- [x] 2.3 `src/main.ts`：装配菜单；选择项后走现有 `copyPathLine` 同一条剪贴板 + toast + 失败通道；关闭后焦点归还

## 3. 验收场景

- [x] 3.1 改写 `tests/visual/scenes/gutter-copy-path-line.spec.ts`：右键出菜单不写剪贴板、两项输出逐字、vault 外单项、键盘选择与 Esc、临时 gutter 持续在场、零副作用
- [x] 3.2 改写真机场景 `scripts/acceptance/scenarios/707-gutter-copy.md`：WKWebView 下右键出菜单、两项剪贴板逐字（合成 fixture）；重新生成覆盖表

## 4. AI 入口

- [x] 4.1 AI 入口：本 change 是行号 gutter 上的鼠标手势，不新增 / 修改 harness 工具、参数或模型可调用能力，模型没有产生右键的通道，按流程豁免；`keymap-commands` 已有 skill 索引，不改 `scripts/lumir-skill-capabilities.json` / `scripts/lumir-skill-exempt.json`；实现后跑 `node scripts/gen-lumir-skill.mjs --check`，有漂移则重新生成并提交

## 5. 验证

- [x] 5.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 5.2 `scripts/gate.sh quick` 与 `scripts/gate.sh visual` 通过（照抄 `GATE RESULT` 原文行 + 退出码）
- [x] 5.3 真机场景 707 PASS，证据落主仓 `.local/acceptance/`
- [x] 5.4 新增 / 修改的断言逐条做**反向必红**实测，红 / 绿两次读数记进证据
- [x] 5.5 改动面 grep 清扫仓库信息卫生（fixture 全为合成内容）
- [x] 5.6 节点 2 记录按 `proposal.md` 的五态表填写；失败项按四类归因
