# Tasks: add-harness-new-session-key-jan01

## 1. 实现

- [x] 1.1 `src/keys.ts`：新增 `harness.new-session`（NON_TAB_GLOBAL）与 `Cmd-Shift-N` 绑定（docKey D1600）；删去 `view.toggle-line-numbers` 的默认绑定并登记进 `KEYLESS_COMMAND_IDS`
- [x] 1.2 `src/command-meta.ts` 登记标签 D1601 与别名；`src/harness-panel.ts` 句柄暴露 `startNewSession`（与 ＋ 钮同一函数）；`src/main.ts` 路由（pane 未开 `openHarnessPane(false)` 再新建）
- [x] 1.3 文案：D1600 / D1601 放在 ⌘⇧H 的 D1306–D1309 之后（deck 与 `src/copy-data.ts`）；D973 零消费者退场，分配记录登记
- [x] 1.4 清扫 ⌘⇧N 切行号的旧口径（注释、`docs/specs/config-reference.md`、`src/bindings/UiConfig.ts` 与 `src-tauri/src/config.rs` 的同一段 doc 注释）

## 2. AI 入口

- [x] 2.1 重新生成 lumir skill（`node scripts/gen-lumir-skill.mjs`：`references/keys.md` 增 `harness.new-session` 行、行号开关改「无默认键位」，`references/config.md` 同步）与 skill-eval 题集（`node scripts/skill-eval/gen-questions.mjs`）；不新增 harness 工具

## 人工步骤

- 无：本分支不起真机实例；3.4 的真机跑批由编排方合并后统一执行，沿用已批的测试版身份。开工预检 `node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/add-harness-new-session-key-jan01/tasks.md` 读数：`PREFLIGHT RESULT 已批 0 · 仅某会话 0 · 未批 0 · 未知 0  退出码 0`

## 3. 验证

- [x] 3.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 3.2 单测：`tests/unit/keys.test.ts` 改写（⌘⇧N 归新命令、三来源、行号开关默认不绑键、[keys] 绑回 ⌘⇧N / 解绑）
- [x] 3.3 视觉场景：新增 `tests/visual/scenes/harness-new-session-key-jan01.spec.ts`（pane 未开先开 / composer 持焦保留 / 与 ＋ 钮同一路径 / 失败不抢焦点 / ⌘⇧N 不切行号、面板未绑定）；行号相关场景改经 `[keys]` 绑定测试键，键位面板全局组计数 43 → 44
- [x] 3.4 真机验收场景：新增 1370（⌘⇧N 新建会话，pane 未开先开、composer 焦点、默认不切行号）；722 改为经 `[keys]` 把 ⌘⇧N 绑回行号开关后沿用原步骤；`node scripts/acceptance/run.mjs --check` 通过。真机跑批由 lead 合并后统一执行
- [x] 3.5 新增 / 修改的断言做反向必红：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/new-session-key/mutation-{route,open-steals-focus,panel-glyph,keys-rebound}.log`（均绑 HEAD `9c6d988b`、exit 1、恢复后未恢复文件数 0）；评审补做 `/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-new-session-key/mutation-rv*.log`
- [x] 3.6 `scripts/gate.sh visual` 全绿：分支整档只在 r1 前的 `5e312bf3` 上跑过；最终证据取集成树 `94af53f3`（含本 change 合入 `7b486d63`）上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）` 退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`），读数全文见 `proposal.md` 节点 2
- [x] 3.7 节点 2 记录按五态表填写（归档时执行）
