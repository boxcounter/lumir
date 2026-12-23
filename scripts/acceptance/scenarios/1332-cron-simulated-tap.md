---
id: "1332-cron-simulated-tap"
item: 1332
tier: bundle
title: 到点通知 → 模拟 tap → 点击链路落地（探针注入；全自动、无人工点击；change add-acceptance-tap-probe-dec23）
# 通知点击只能判在打包实例上：dev flavour 把通知归属写成 com.apple.Terminal，点击响应到不了本进程
# （README「实例 flavour」）。dev 下 runner 直接标 INVALID，不产出与产品缺陷无法区分的 FAIL。
requires: bundle
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron.json"
  cron:
    tasks:
      # 任务 id 就是系统通知标题：带 $runTag（本次运行唯一），上一轮留在通知中心里的同标题通知
      # 因此不会与本次混淆。
      - id: "acc-cron-sim-tap-$runTag"
        name: "acc-cron-sim-tap-$runTag"
        vault: "$vault"
        at: "$nextMinute"
        prompt: "CRON-PROBE-SIM-TAP 模拟点击到点通知后应当运行这一条。"
        delivery: "notify-then-run"
        session: "new"
steps:
  # 正向等待（M746 口径）：等 `cron_notified` 落盘——它是投递成功（系统确认送达）之后才写的事件。
  # 本场景刻意不读通知中心 AX 树：探针不覆盖投递，投递的机器判据就是这条日志 + 随后的台账条目。
  - name: 等到点通知投递落盘（未点击前不运行）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_notified, task: acc-cron-sim-tap-$runTag, kind: trigger }
    timeoutMs: 180000
    expect:
      - label: 未点击 ⇒ 没有任何点击事件
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_click"', exact: 0 }
      - label: 未点击 ⇒ 没有任何运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }
      - label: 台账里已有这条通知的条目（探针按它取 request_id）
        file: { path: "env:cron-state.json", has: '"notices"' }

  # 模拟 tap：探针把一条模拟响应按**与真实 tap 完全相同的入队 / 归一化 / 处理链路**送进验收 bundle
  # （触发文件 → `cron::normalize_action` → `notify::report_response` → 平台层缓冲 →
  # `drain_platform_responses` → `handle_click_request` → `accept_click` → `handle_click`）。
  # request_id 由套件从 `env:cron-state.json` 台账取（任务 id + kind=trigger），不手写。
  - name: 模拟点击「到点」通知（探针注入；链路与真实 tap 同一条）
    do: simulateNotificationTap
    task: "acc-cron-sim-tap-$runTag"
    kind: trigger
    timeoutMs: 30000

  # 等待条件就是随后要断言的那条记录（README「等日志事件请用 waitForFile」）。
  - name: 等点击链路处理完成（cron_click 落盘）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_click, task: acc-cron-sim-tap-$runTag, ok: "true", action: run, simulated: "true" }
    timeoutMs: 60000
    expect:
      - label: 点击链路被处理且标了模拟（cron_click ok=true、action=run、simulated=true）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_click, task: acc-cron-sim-tap-$runTag, ok: "true", action: run, simulated: "true" }
      - label: 来源是进程内通道（通知由本进程投递，上下文来自进程内上下文表）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_click, task: acc-cron-sim-tap-$runTag, source: in-process }
      - label: 运行由点击发起（trigger=click，不是定时器）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_started, task: acc-cron-sim-tap-$runTag, trigger: click }
      - label: 全程只发起过一次运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 1 }
---

# 1332-cron-simulated-tap —— 探针的最小验证场景

## 本场景在验什么

一条**全自动、无人工点击**的最小链路：到点通知投递 → 模拟 tap 注入 → 点击链路落地。

| 判据 | 落点 |
|---|---|
| 到点只投通知、未点击不运行 | 第 1 步的两条 `count: 0` 负向断言 |
| 点击被接受并处置（`cron_click ok=true, action=run, simulated=true`） | 第 3 步的 `waitForFile` + 断言 |
| 运行由点击发起（`cron_run_started trigger=click`） | 同上 |
| 来源是进程内通道（`source=in-process`） | 同上；跨进程来源由 252 那类场景判 |

`simulated=true` 是探针注入的**诊断标记**：它只说明「这条响应是模拟注入的」，判定与处置一律不看它
（见 `src-tauri/src/acceptance_tap_probe.rs` 的模块头）。生产构建里这个字段既不写也不在日志白名单内。

## 探针覆盖到哪、覆盖不到哪

- **覆盖**：平台层入队与唤醒 → `drain_platform_responses` → `handle_click_request` → `accept_click` →
  `handle_click`（含置前窗口、运行交接、去重与台账）。模拟响应与真实响应进的是**同一个**
  `notify::report_response`，归一化也走 `cron::normalize_action(系统默认动作标识)`。
- **不覆盖**：OS 级的「用户在通知中心点这条通知 → usernoted 把响应投给本进程 / 按 bundle id 拉起进程」。
  这一小段仍只能由真实点击覆盖（macOS 27.3 上套件点不到通知中心里的条目，见 README「已知边界」）。

## 运行命令

```bash
node scripts/acceptance/build-bundle.mjs   # 重建带验收 bundle id + 探针 feature 的副本
LUMIR_ACCEPTANCE_BUNDLE="<build-bundle.mjs 结尾打印的 .app 内二进制路径>" \
LUMIR_CU_BIN="$PWD/scripts/acceptance/drivers/dsh/bin.mjs" \
  node scripts/acceptance/run.mjs 1332
```

## 已知边界

- **首次通知授权是人肉 checkpoint**：验收 bundle id 的通知权限为空时投递失败，第 1 步的 `waitForFile` 超时
  （形态与「点击链路坏掉」不同：这里连 `cron_notified` 都没有）。先按 README「实例 flavour」确认授权。
- **探针缺席**：验收构建没带 `--features acceptance-tap-probe` 时第 2 步等不到回执，该场判 INVALID（环境项）
  ——用 `node scripts/acceptance/build-bundle.mjs` 重建即可。
- **DND**：专注模式抑制横幅时投递后自查可能失败（`cron_notified` 不落盘），第 1 步超时；先按环境项排查。
