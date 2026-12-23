---
id: "1322-cron-run-landing-report"
item: 1322
tier: full
title: 运行结果回报落地位置：run_report_landing 进终态两处同源快照（运行记录 + 结果通知台账）
# 点击到点通知 → 运行 → 提示 → 点动作 → 文件打开并定位的完整链路需要打包实例（通知点击），
# 归 bundle 批；本场景守机器可判的一半——回报被接受、诊断事件、终态两处同源快照只落 vault 相对路径。
fixtures: [cron-landing-target.md]
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-cron-landing.json"
  cron:
    tasks:
      - id: "acc-cron-landing"
        name: "acc-cron-landing"
        vault: "$vault"
        at: "$nextMinute"
        prompt: "CRON-PROBE-LANDING 后台运行并用 run_report_landing 回报结果位置。"
        delivery: "run-then-notify"
        session: "new"
steps:
  - name: 等运行终态（run-then-notify 后台运行完成）
    do: waitForFile
    waitForFile:
      path: "env:logs/*.jsonl"
      jsonl: { event: cron_run_finished, ok: "true" }
    timeoutMs: 180000
    expect:
      - label: 回报被接受，落一条 cron_landing_reported（带 heading 与 line 的布尔）
        file:
          path: "env:logs/*.jsonl"
          jsonl: { event: cron_landing_reported, task: acc-cron-landing, has_heading: "true", has_line: "true" }
      - label: 运行记录带落地目标，且 path 是 vault 相对路径（不含 vault 根）
        file:
          path: "env:cron-state.json"
          # cron-state.json 由 `cron::save_state` 用 `serde_json::to_string_pretty` 写出（键值之间有
          # 空格、嵌套对象换行）。紧凑形态的子串（`"landing":{"path":…`）在 pretty JSON 下恒不命中
          # （正向恒假红），紧凑形态的 `"path":"/` 负向判据则恒真（假绿）——判据一律写成容忍空白的正则。
          has: '/"path":\s*"cron-landing-target\.md"/'
      - label: 落地目标含回报时的 heading / line / revision（revision 是内容指纹，不含路径）
        file:
          path: "env:cron-state.json"
          has: '/"heading":\s*"今天的标题",\s*"line":\s*5,\s*"revision":\s*"/'
      - label: 结果通知台账条目带同一份落地目标（同源快照，供点击落地）
        file:
          path: "env:cron-state.json"
          # 锚在**台账条目自己的字段序列**上（`NoticeRecord` 的声明序：task → kind → date →
          # session_id? → landing?）：不锚的话，运行记录里那份同形对象就能满足它，等于没判「台账条目带」。
          # `session_id` 对结果通知在场（终态回执带会话），写成可选段以免它缺席时误判。
          has: '/"task":\s*"acc-cron-landing",\s*"kind":\s*"result",\s*"date":\s*"[^"]+",(?:\s*"session_id":\s*"[^"]+",)?\s*"landing":\s*\{\s*"path":\s*"cron-landing-target\.md"/'
      - label: 状态文件里不出现任何绝对路径（落地目标只落 vault 相对路径）
        file:
          path: "env:cron-state.json"
          # 判据是「path 的值以 `/` 开头」= 绝对路径；只写 `"path":\s*"` 会把相对路径也数进去（假红）。
          count: { pattern: '/"path":\s*"[/]/', exact: 0 }
---
