# Tasks: background-acceptance-lanes-dec20

## 1. 归类

- [ ] 1.1 写动作表 → 跑道的纯函数（`lib/lanes.mjs`）与单测：每个 `do:` 动作归「后台可投递 / 必须前台」，未知动作一律前台（反向必红：新增未归类动作时单测判红）。
- [ ] 1.2 生成每个场景的 `lane` 声明并写入场景文件；`node scripts/acceptance/run.mjs --check` 校验声明与动作表推导一致。

## 2. 后台跑道实现

- [ ] 2.1 `launchApp` 支持后台启动（窗口 `focus: false`、不抢前台），`background` 场景跳过 `tryForeground`。
- [ ] 2.2 DSH 驱动声明后台能力位；后台分支不调 `app.activate()`，聚焦走无障碍按下。KimiCU 等不声明的驱动照旧前台。
- [ ] 2.3 每步记录前台 app；后台跑道中前台变成 Lumir 即判 INVALID 并写明步骤（单测：模拟前台变化必须判 INVALID）。
- [ ] 2.4 `run.mjs --lane background|foreground|all`，缺省 `all` 先后台后前台；README 写用法。

## 3. 验证

- [ ] 3.1 全部 `background` 场景在「Lumir 前台」「Lumir 后台」两种条件下各跑一次，逐场景读数一致；不一致的退回 `foreground` 并记录原因。
- [ ] 3.2 core 批复跑，与 master 基线相比不新增 FAIL / INVALID。
- [ ] 3.3 轻量校验：`node --test scripts/acceptance/**/*.test.mjs`、`bash scripts/acceptance/check-suite.sh`、`run.mjs --check`、`openspec validate --all --strict`、`docs-check.sh`。

## 4. 文档与规则

- [ ] 4.1 `docs/process/harness/dsh.md` 的 computer use 节更新到 0.3.0-rc.4 实测口径（后台生效 / 不生效的动作表，引用探针证据）。
- [ ] 4.2 实测后台跑道运行时安装版在场是否影响读数；据此提议是否放宽「后台跑道也须暂停安装版」，送 Alex 裁决。
- [ ] 4.3 节点 2 记录按 workflow 五态表填写。