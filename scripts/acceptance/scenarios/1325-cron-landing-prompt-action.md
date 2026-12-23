---
id: "1325-cron-landing-prompt-action"
item: 1325
tier: bundle
title: 点击到点通知发起运行 → 终态提示 → 点「打开」后落地（notify-then-run；change add-cron-run-landing-dec22）
# 通知点击只能判在打包实例上：dev flavour 把通知归属写成 com.apple.Terminal，点击响应到不了本进程
# （README「实例 flavour」）。dev 下 runner 直接标 INVALID，不产出与产品缺陷无法区分的 FAIL。
requires: bundle
fixtures: [cron-landing-target.md]
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron-landing.json"
  cron:
    tasks:
      # 任务 id 就是系统通知标题：带 $runTag（本次运行唯一），上一轮留在通知中心里的同标题通知
      # 因此不会满足本次的新鲜度基线（README「占位符」的 $runTag 条）。
      - id: "acc-cron-landing-prompt-$runTag"
        name: "acc-cron-landing-prompt-$runTag"
        vault: "$vault"
        at: "$nextMinute"
        prompt: "CRON-PROBE-LANDING-PROMPT 点击到点通知后运行并用 run_report_landing 回报结果位置。"
        delivery: "notify-then-run"
        session: "new"
steps:
  - name: 记录落地目标文件的字节基线（落地零字节改动的判据）
    do: record
    as: 落地目标基线
    file: cron-landing-target.md

  - name: 点击前的负向控制：目标文件的正文还不在界面上（起点是空工作区）
    expect:
      # 标记取 fixture 里的正文串「昨天的内容。」，**不取标题「今天的标题」**：标题会随
      # run_report_landing 的工具调用参数出现在 harness 面板的 transcript 里，用它判「文件被打开」
      # 会被会话内容冒充（正向恒绿、负向恒红）。这个串只是「文档被打开了」的标记，与落地行号
      # （第 5 行）无关。
      - label: 界面上没有落地目标的正文（后面「点了动作才落地」这条因此有区分度）
        ax: { not: "昨天的内容。" }

  - name: 打开通知中心面板（条目成为列表项；横幅只停几秒，等待需要稳定目标）
    do: openNotificationCenter

  - name: 等「到点」通知出现（到点只投通知；未点击前不运行）
    do: waitForNotification
    title: "acc-cron-landing-prompt-$runTag"
    body: "到点"
    timeoutMs: 180000
    expect:
      - label: 未点击 ⇒ 没有任何运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }

  - name: 等到点投递事件落盘（cron_notified trigger）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_notified, kind: trigger }
    timeoutMs: 30000
    expect:
      - label: 到点通知已投递
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_notified, kind: trigger }
      - label: 到点通知的台账条目不带落地目标（投递时刻的快照，不回填）
        file:
          path: "env:cron-state.json"
          count: { pattern: '"landing"', exact: 0 }
      - label: 未点击 ⇒ 仍然没有任何运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 0 }

  # 第 1 次点击 = 模拟 tap（change add-acceptance-tap-probe-dec23）：探针把一条模拟响应按**与真实 tap
  # 完全相同的入队 / 归一化 / 处理链路**送进验收 bundle，不经 OS 通知中心——macOS 27.3 上套件点不到
  # 通知中心里的条目。request_id 由套件从 `cron-state.json` 台账取（任务 id + kind=trigger）。
  - name: 模拟点击「到点」通知（探针注入；链路与真实 tap 同一条）
    do: simulateNotificationTap
    task: "acc-cron-landing-prompt-$runTag"
    kind: trigger
    timeoutMs: 30000

  - name: 收起通知中心面板（幂等；终态提示要出现在 Lumir 窗口里）
    do: closeNotificationCenter

  - name: 等点击发起的运行到达终态（cron_run_finished）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_finished, ok: "true" }
    timeoutMs: 120000
    expect:
      - label: 点击链路被处理（cron_click ok=true、action=run、source=in-process）
        file:
          path: "env:logs/*.jsonl"
          # `simulated=true` 是探针注入的诊断标记（change add-acceptance-tap-probe-dec23）：证明这条点击
          # 走的是模拟注入而不是人点；判定与处置不看这个字段。
          jsonl: { event: cron_click, task: acc-cron-landing-prompt-$runTag, ok: "true", action: run, source: in-process, simulated: "true" }
      - label: 运行由点击发起（trigger=click，不是定时器）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_started, task: acc-cron-landing-prompt-$runTag, trigger: click }
      - label: 回报被接受（cron_landing_reported 只带 heading / line 的布尔，不记路径）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_landing_reported, task: acc-cron-landing-prompt-$runTag, has_heading: "true", has_line: "true" }

  # 终态提示是短暂 UI（带动作的 neutral 档寿命 8000ms，见 src/toast-stack.ts 的 LIFETIME_MS）：
  # 本步在它在场时把文案与动作读出来，并同时钉住「运行结束不自动落地」。动作文案 2026-12-23 由
  # 「打开并定位」改为「打开」（Alex 裁决；任务列表行的主动作不变），按钮按 AXButton 的可访问名判
  # （整树里「打开」是很多串的子串，裸串没有区分度）。
  - name: 等终态提示出现（文案「运行完成，结果在 {path}」+ 动作「打开」）
    do: waitFor
    waitFor:
      has: ["运行完成，结果在 cron-landing-target.md", "/AXButton \\(打开\\)/"]
    timeoutMs: 30000
    expect:
      - label: 提示文案在场（路径整段在同一个节点里，没有被折行拆开）
        ax: { has: "运行完成，结果在 cron-landing-target.md" }
      - label: 提示带动作按钮「打开」
        ax: { has: "/AXButton \\(打开\\)/" }
      - label: 运行结束不自动落地（目标文件仍未被打开；点了动作才落地）
        ax: { not: "昨天的内容。" }
      - label: 全程只发起过一次运行
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 1 }
      - shot: 终态提示在场

  # 第 2 次点击 = 机器点应用内控件（README「需要人点的步骤」第 1 条：应用内控件一律 `do: click`，
  # 包括只停留几秒的提示动作）。AXPress 与用户点按钮走同一条前端处理链路。
  # 提示寿命约 8s：本步紧跟「提示在场」那一步执行；找不到按钮即判 FAIL——那正是要抓的形态
  # （提示在场但动作钮不可点 / 文案被折行拆开读不到），不是环境项。
  - name: 机器点击提示上的「打开」
    do: click
    target: { role: AXButton, any: "打开" }

  - name: 等落地完成（目标文件的正文出现在界面上）
    do: waitFor
    waitFor:
      has: ["昨天的内容。"]
    timeoutMs: 60000

  - name: 等落地转场收尾（打开链路是「打开 → 转场窗口内落点 → 下一帧复核」）
    do: settle

  - name: 确保 Lumir 在前台（只抬窗、不点正文——真实单击会把光标移到首行、毁掉落点读数）
    do: focusWindow

  - name: 读光标行号：⌥G 打开「跳转到行」输入条（预填值 = 打开时的光标所在行）
    do: key
    key: "alt+g"
    expect:
      - label: 光标落在第 5 行（预填 = 光标所在行；只打开不定位会读出 1）
        ax: { has: '/AXTextField = "5"/' }
      - label: 焦点在输入框里（读数确实来自这次打开的输入条）
        ax: { focused: "AXTextField" }
      - shot: 落地后的光标行读数

  - name: Escape 收起输入条（不留浮层；取消路径不动光标与文档）
    do: key
    key: "escape"
    expect:
      - label: 输入条收起
        ax: { not: "AXTextField" }
      - label: 焦点交还编辑器
        ax: { focused: "AXTextArea" }

  - name: 缺席窗口后核对零字节改动与状态文件口径
    do: sleep
    ms: 1500
    expect:
      - label: 落地零字节改动（内容与 mtime 都没动）
        file: { path: cron-landing-target.md, unchangedSince: 落地目标基线, mtimeUnchangedSince: 落地目标基线 }
      - label: 状态文件里不出现任何绝对路径（落地目标只落 vault 相对路径）
        file:
          path: "env:cron-state.json"
          # cron-state.json 由 `cron::save_state` 用 `serde_json::to_string_pretty` 写出（键值之间有
          # 空格），因此判据写成容忍空白的正则，不写紧凑形态的子串（紧凑形态的负向判据恒真）。
          # 判据是「path 的值以 `/` 开头」= 绝对路径；只写 `"path":\s*"` 会把相对路径也数进去（假红）。
          count: { pattern: '/"path":\s*"[/]/', exact: 0 }
      - label: 落地目标在状态文件里（运行记录带相对路径）
        file: { path: "env:cron-state.json", has: '/"path":\s*"cron-landing-target\.md"/' }
      - label: 点动作不重跑（全程 cron_run_started 恰好一条）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 1 }
---

# 1325-cron-landing-prompt-action —— 点击发起 → 终态提示 → 点动作才落地（change add-cron-run-landing-dec22）

## 本场景在验什么

`notify-then-run` 任务到点只投「到点」通知；人点通知正文后运行开始，执行者用 `run_report_landing` 回报
落地位置。按 spec「落地入口与点击语义分叉」第 2 条：点击发起的那次运行到达终态时 MUST NOT 自动打开文件、
MUST NOT 移动光标、MUST NOT 抢焦点，SHALL 给一条带动作「打开」的提示（动作文案 2026-12-23 由
「打开并定位」改为「打开」），用户点了才落地。

三段判据：

1. 到点未点击 ⇒ 零运行；到点通知的台账条目不带落地目标（投递时刻的快照，不回填，spec D9）；
2. 点击发起运行 ⇒ `cron_click(action=run)` + `cron_run_started(trigger=click)` + 回报被接受；终态提示在场
   （文案「运行完成，结果在 {path}」+ 动作「打开」），且**此刻目标文件仍未被打开**；
3. 点了动作之后才落地：目标文件被打开、光标落在第 5 行、fixture 零字节改动、不再发起第二次运行。

「文件被打开 / 还没被打开」用的标记是 fixture 里的正文串「昨天的内容。」，不是标题「今天的标题」：
标题会随 `run_report_landing` 的工具调用参数出现在 harness 面板的 transcript 里，用它判会被会话内容
冒充（运行结束后 transcript 在场，负向判据恒红）。正文串只可能来自被打开的文档；这个串只是「文档被
打开了」的标记，与落地行号（第 5 行）无关。

## 「定位到第 5 行」用的判据与它的可靠性

与场景 1324 同一手法：AX 读不到光标与选区（README「已知边界」的「光标/选区不可断言」条），bundle flavour
也没有 dev-only 探针端点，因此判据取**被测功能自己产出的读数**——落地后再按一次 ⌥G，读「跳转到行」输入条
的预填值（= 打开那一刻光标所在的行号，`src/editor.ts` 的 `gotoLinePrompt.open(...)`）。只打开不定位会读出
`1`，按行号定位读出 `5`。

可靠性边界：只到行、不到列（证明不了「行首」与「居中滚动」）；读的是当前活动编辑器，因此它同时要求落地后
焦点确实交到了目标编辑器（若焦点仍在 harness composer，⌥G 打不开输入条、断言判红——这正是要抓的形态）；
预填值是单次 AX 读，前面用 `do: settle` 吸收了打开链路的转场窗口。

归因口径：这条判据**证到行、证不到列**。若真机跑出「⌥G 打不开输入条」（焦点没交到目标编辑器），先归因为
**产品问题**而不是判据问题，按 FAIL 处理并报给 lead。

## fixture 与回报的口径（line 5 就是那个标题）

`scripts/acceptance/fixtures/cron-landing-target.md` 的第 5 行是 `# 今天的标题`（标题原文「今天的标题」）；
mock fixture 回报的是 `path=cron-landing-target.md, heading=今天的标题, line=5`——行号与标题自洽，落地后
光标落在今天那一段的标题行上。落地按三档降级判定（`src/cron-landing.ts` 的 `landingPlan`）：回报后文件
没被改动 ⇒ 指纹一致且带 `line` ⇒ 走**第 1 档按行号 5 定位**，`heading` 在这一档不参与。本场景不改文件，
因此不会落到第 2 档（按标题重算——那一档同样落在第 5 行，该标题在文中唯一）。

## 两次点击与运行命令（都不需要人点）

```bash
node scripts/acceptance/build-bundle.mjs   # 先按当前源码重建带验收 bundle id + 探针 feature 的副本
LUMIR_ACCEPTANCE_BUNDLE="<build-bundle.mjs 结尾打印的 .app 内二进制路径>" \
LUMIR_CU_BIN="$PWD/scripts/acceptance/drivers/dsh/bin.mjs" \
  node scripts/acceptance/run.mjs 1325
```

- **第 1 次点击**（到点通知）：`do: simulateNotificationTap`——验收探针把一条模拟响应按**与真实 tap 完全相同的
  入队 / 归一化 / 处理链路**送进验收 bundle（change add-acceptance-tap-probe-dec23）。`request_id` 由套件从
  `env:cron-state.json` 台账取（任务 id + `kind: trigger`）。探针只编进 `--features acceptance-tap-probe` 的
  验收构建，正式产品构建里不存在。
- **第 2 次点击**（提示上的「打开」）：`do: click`（AXPress）——应用内控件一律机器点（README「需要人点的
  步骤」第 1 条）。找不到按钮即判 FAIL：那正是要抓的形态（提示在场但动作钮不可点 / 文案被折行拆开读不到），
  归因按**产品问题**报给 lead，不是环境项。

**仍需人工的一段**：OS 级的「用户在通知中心点这条通知 → usernoted 把响应投给本进程」——探针不覆盖它
（README「已知边界」）。本场景验的是那之后的链路。

## 已知边界

 - **提示寿命约 8s**（带动作的 neutral 档，`src/toast-stack.ts` 的 `LIFETIME_MS`）。第 2 次点击紧跟「提示在场」
   那一步执行；提示过期后动作钮消失，`do: click` 找不到节点即判 FAIL——先确认是不是**提示已过期**（步骤之间
   插了长等待），再按产品问题归因。
 - **252 的「短暂 UI 采样」在本场景不适用**：那条兜底（`manualTransientSampler` / `transientAxObserved`）只在
   人工点击**拉起了新进程**时采样（`pid !== previousPid` 才读），本场景是进程内点击、没有新 pid，采样器空转。
   因此提示的判据改成「在提示在场的那一步 live 读」（`do: waitFor` 命中后立刻断言），不等同于 252 的窗口采样。
- **首次通知授权 / DND**：与 170 / 171 / 252 同——新 bundle id 的通知权限为空时横幅不出现；专注模式抑制横幅
  时 `waitForNotification` 超时。先按环境项排查。
 - **探针缺席**：验收构建没带 `--features acceptance-tap-probe` 时，`simulateNotificationTap` 等不到回执、
   该场判 INVALID（环境项，不是产品缺陷）——用 `node scripts/acceptance/build-bundle.mjs` 重建即可。
