---
id: "1324-cron-landing-click-result"
item: 1324
tier: bundle
title: 点击结果通知直接落地：目标文件被打开、光标落在回报的第 5 行、零字节改动（change add-cron-run-landing-dec22）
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
      - id: "acc-cron-landing-result-$runTag"
        name: "acc-cron-landing-result-$runTag"
        vault: "$vault"
        at: "$nextMinute"
        prompt: "CRON-PROBE-LANDING-RESULT 后台运行并用 run_report_landing 回报结果位置。"
        delivery: "run-then-notify"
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
      - label: 点击前界面上没有落地目标的正文（后面「文件被打开」这条因此有区分度）
        ax: { not: "昨天的内容。" }

  - name: 打开通知中心面板（条目成为列表项；横幅只停几秒，等待需要稳定目标）
    do: openNotificationCenter

  - name: 等结果通知出现（run-then-notify 后台运行完成后的「已完成」；未点击前零点击）
    do: waitForNotification
    title: "acc-cron-landing-result-$runTag"
    body: "已完成"
    timeoutMs: 180000
    expect:
      - label: 未点击 ⇒ 没有任何点击事件
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_click"', exact: 0 }

  - name: 等运行终态落盘（cron_run_finished；等待条件就是随后要断言的那条记录）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_finished, ok: "true" }
    timeoutMs: 180000
    expect:
      - label: 运行由定时器发起（无用户点击）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_run_started, task: acc-cron-landing-result-$runTag, trigger: timer }
      - label: 回报被接受（cron_landing_reported 只带 heading / line 的布尔，不记路径）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_landing_reported, task: acc-cron-landing-result-$runTag, has_heading: "true", has_line: "true" }
      - label: 落地目标落进状态文件，path 是 vault 相对路径
        # cron-state.json 由 `cron::save_state` 用 `serde_json::to_string_pretty` 写出（键值之间有
        # 空格、嵌套对象换行），因此判据写成容忍空白的正则，不写紧凑形态的子串。
        file: { path: "env:cron-state.json", has: '/"path":\s*"cron-landing-target\.md"/' }
      - label: 落地目标带回报的行号（第 5 行）
        file: { path: "env:cron-state.json", has: '/"line":\s*5\b/' }

  - name: 等结果通知投递事件落盘（cron_notified result）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_notified, kind: result }
    timeoutMs: 60000
    expect:
      - label: 结果通知已投递
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_notified, kind: result }
      - label: 点击前仍然零点击
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_click"', exact: 0 }

  # 模拟 tap（change add-acceptance-tap-probe-dec23）：把一条模拟响应按**与真实 tap 完全相同的入队 /
  # 归一化 / 处理链路**送进验收 bundle（触发文件 → `notify::report_response` → 平台层缓冲 →
  # `drain_platform_responses` → `handle_click_request` → `accept_click` → `handle_click`），不经 OS 通知
  # 中心——macOS 27.3 上套件点不到通知中心里的条目。request_id 由套件从 `cron-state.json` 台账取
  # （任务 id + kind=result），不手写；判据不放宽，点完之后的 cron_click 与落地断言原样执行。
  - name: 模拟点击结果通知（探针注入；链路与真实 tap 同一条）
    do: simulateNotificationTap
    task: "acc-cron-landing-result-$runTag"
    kind: result
    timeoutMs: 30000

  - name: 收起通知中心面板（幂等；别让面板盖住 Lumir 窗口）
    do: closeNotificationCenter

  - name: 等落地完成（目标文件的正文出现在界面上）
    do: waitFor
    waitFor:
      has: ["昨天的内容。"]
    timeoutMs: 60000
    expect:
      - label: 点击链路被处理（cron_click ok=true、action=open-session、source=in-process）
        file:
          path: "env:logs/*.jsonl"
          # `simulated=true` 是探针注入的诊断标记（change add-acceptance-tap-probe-dec23）：证明这条点击
          # 走的是模拟注入而不是人点；判定与处置不看这个字段。
          jsonl: { event: cron_click, task: acc-cron-landing-result-$runTag, ok: "true", action: open-session, source: in-process, simulated: "true" }
      - label: 目标文件被打开（它的正文在界面上；点击前不在，见上面的负向控制）
        ax: { has: "昨天的内容。" }
      - label: 该次运行的会话被恢复（面板出现任务 prompt）
        ax: { has: "CRON-PROBE-LANDING-RESULT" }
      - label: 结果通知的点击不再要第二次点击（immediate 档不给带动作的提示）
        ax: { not: "运行完成，结果在" }
      - label: 点击不重跑（全程 cron_run_started 恰好一条）
        file:
          path: "env:logs/*.jsonl"
          count: { pattern: '"event":"cron_run_started"', exact: 1 }
      - shot: 点击结果通知后的落地现场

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
          # 判据是「path 的值以 `/` 开头」= 绝对路径；只写 `"path":\s*"` 会把相对路径也数进去（假红）。
          count: { pattern: '/"path":\s*"[/]/', exact: 0 }
      - label: 落地目标仍在状态文件里（相对路径）
        file: { path: "env:cron-state.json", has: '/"path":\s*"cron-landing-target\.md"/' }
---

# 1324-cron-landing-click-result —— 点击结果通知直接落地（change add-cron-run-landing-dec22）

## 本场景在验什么

`run-then-notify` 任务到点后台运行，执行者用 `run_report_landing` 回报落地位置；结果通知出现后由人点
通知正文。按 spec「落地入口与点击语义分叉」第 1 条：结果通知的点击本身就是用户动作，上下文带落地目标
时 SHALL 在恢复该次运行会话的同时打开目标文件并定位，MUST NOT 再加一条提示让用户点第二次。

本场景补的是 1322 没覆盖的那一段：**点击 → 打开文件并定位到那一行**。1322 只判回报被接受、诊断事件与
终态两处同源快照（运行记录 + 结果通知台账），不点击。

## 「定位到第 5 行」用的判据与它的可靠性

AX 读不到光标与选区（README「已知边界」的「光标/选区不可断言」条），`AXTextArea.value` 又只是 CodeMirror
的**渲染窗口**——本 fixture 只有 7 行正文，整篇都在窗口里，因此「正文里出现今天的标题」这类断言对
「有没有定位」没有区分度（只打开不定位时它照样成立）。bundle flavour 也没有 dev-only 探针端点
（`layoutProbe` / `editorWitness` 在打包实例上直接 `InfraError`）。

「文件被打开」这条判据用的标记是 fixture 里的正文串「昨天的内容。」，不是标题「今天的标题」：
标题会随 `run_report_landing` 的工具调用参数出现在 harness 面板的 transcript 里，用它判会被会话内容
冒充（点击恢复会话后 transcript 在场，正向恒绿、负向恒红）。正文串只可能来自被打开的文档。
这个串只是「文档被打开了」的标记，与落地行号（第 5 行）无关。

因此判据取**被测功能自己产出的读数**：`editor.goto-line`（⌥G）打开输入条时预填的是**打开那一刻光标所在
的行号**（`src/editor.ts` 的 `gotoLinePrompt.open(view.state.doc.lineAt(head).number, doc.lines)`）。
落地后再开一次输入条读预填值，就是「光标现在在第几行」的正函数：

- 落地只打开不定位 ⇒ 预填读出 `1`（文档首行）；落地按行号定位 ⇒ 预填读出 `5`；
- 读数来自产品自己的命令，不是套件造的旁路；场景 56 用同一手法判「跳到了第几行」，并已证明取消路径
  （Escape）不动光标与文档。

可靠性边界（如实登记）：

- **只到行、不到列**：预填值是行号，证明不了「落在行首」；也证明不了「该行滚入视口居中」（本 fixture 整篇
  在窗口内，滚动本来就不会发生）。这两条只能由单测与视觉场景守。
- **读的是当前活动编辑器**：输入条由活动视图的 `editor.goto-line` 命令打开。它成立的前提是落地后焦点确实
  交到了目标编辑器（spec D7）；若焦点仍在 harness composer，⌥G 不会打开输入条，`AXTextField` 断言直接判红
  ——这正是要抓的缺陷形态，不是误报。
- **`AXTextField` 的唯一性**：本场景不打开搜索面板 / 树内联重命名 / vault 筛选器，`AXTextField` 因此等价于
  「输入条开着」（场景 56 的同一口径）。WKWebView 不暴露这个输入框的 aria-label，所以不能按读屏名判在场。
- **一次读数**：预填值是单次 AX 读；套件对它不做稳定读。前一步的 `do: settle` 吸收了打开链路的转场窗口。
- **归因口径**：这条判据**证到行、证不到列**。若真机跑出「⌥G 打不开输入条」（焦点没交到目标编辑器），
  先归因为**产品问题**而不是判据问题，按 FAIL 处理并报给 lead。

## fixture 与回报的口径（line 5 就是那个标题）

`scripts/acceptance/fixtures/cron-landing-target.md` 的第 5 行是 `# 今天的标题`（标题原文「今天的标题」）；
mock fixture 回报的是 `path=cron-landing-target.md, heading=今天的标题, line=5`——行号与标题自洽，落地后
光标落在今天那一段的标题行上。落地按三档降级判定（`src/cron-landing.ts` 的 `landingPlan`）：回报后文件
没被改动 ⇒ 指纹一致且带 `line` ⇒ 走**第 1 档：按行号 5 定位**，`heading` 在这一档不参与。若文件在回报后
被改动（指纹不一致），才会走第 2 档按标题重算——那一档同样落在第 5 行（该标题在文中唯一）；本场景不改
文件，因此不会发生。

## 模拟点击与运行命令

本场景的点击段用验收专用探针（change add-acceptance-tap-probe-dec23）：`do: simulateNotificationTap` 把一条
模拟响应按**与真实 tap 完全相同的入队 / 归一化 / 处理链路**送进验收 bundle，全程无人工点击。探针只编进
`--features acceptance-tap-probe` 的验收构建（`build-bundle.mjs` 已打开），正式产品构建里不存在。

**不覆盖的一段**：OS 级的「用户在通知中心点这条通知 → usernoted 把响应投给本进程」。这一小段仍只能由
真实点击覆盖（README「已知边界」）；本场景验的是它之后的那条链路。

```bash
node scripts/acceptance/build-bundle.mjs   # 先按当前源码重建带验收 bundle id + 探针 feature 的副本
LUMIR_ACCEPTANCE_BUNDLE="<build-bundle.mjs 结尾打印的 .app 内二进制路径>" \
LUMIR_CU_BIN="$PWD/scripts/acceptance/drivers/dsh/bin.mjs" \
  node scripts/acceptance/run.mjs 1324
```

`request_id` 由套件从 `env:cron-state.json` 的通知台账取（任务 id + `kind: result`），不手写：台账条目在
投递成功的同一 tick 落盘，与产品跨进程通道读的是同一份真源（见 README 的探针小节）。上面的
`waitForNotification` 仍然保留——它证明**通知真的上了屏**（探针不覆盖投递，只覆盖点击之后的链路）。

## 已知边界

- **首次通知授权是人肉 checkpoint**：验收 bundle id 的通知权限为空时，横幅不出现、场景在
  `waitForNotification` 就红，形态与「点击链路坏掉」无法区分——先起一次验收副本确认授权。
- **DND**：专注模式抑制横幅时 `waitForNotification` 超时；先按环境项排查。
 - **通知中心面板**：等待依赖面板里的列表项（横幅只停几秒）；本场景的点击走探针、不读面板，
   读完由
  `closeNotificationCenter` 幂等收起，避免盖住 Lumir 窗口。
- **打包实例**：本场景在 bundle flavour 下跑；前端取编译期嵌入的 `dist`，改过 `src/` 必须先 `pnpm build`。
