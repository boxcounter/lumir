---
# change fix-harness-restart-marks-dec08：全应用重启后，中断标注（「已停止」D383 /「已按你的消息转向」D1131）
# 必须从 JSONL sidecar 投影回恢复面板的对应 assistant 行。
#
# 判据口径：
# - 重启清空内存会话与 transcript（场景 135/106 已钉过），恢复后的标注只可能来自留存 sidecar 的投影；
# - 同一会话里先制造两种现场：① steer 抢占（turn_steer_interrupted，半截回答标「已按你的消息转向」）；
#   ② 停止（turn_aborted，已产出内容标「已停止」）。重启后恢复该会话，两条标注都必须在场，
#   且各落自己的半截回答行（不是「整个 transcript 只有一条」）。
# - 恢复后仍须是「恢复视图」：会话名落回源会话首条用户消息（场景 106 的正观测），不是活着的前端状态。
# - **第二跳的 mock 游标规则**（评审 r1 P2-2）：恢复会新建 Session，mock 脚本游标从 0 起
#   （session.rs::new），因此第一次恢复后再发一轮弹的是 fixture 的 responses[0]（三片、
#   片间隔 10 秒），不是「下一轮专用」的响应。步骤按这个规则写，不改产品游标行为。
id: "910-harness-restart-marks"
item: 910
tier: core
title: 重启恢复中断标注：steer 抢占的「已按你的消息转向」与停止的「已停止」在恢复面板上按留存 sidecar 还原到对应 assistant 行
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-restart-marks-910.json"
seed:
  registry:
    - { id: acc-restart910, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-restart910:
      panes:
        - { tabs: [harness-note.md], active: harness-note.md }
      ratio: 0.5
      harnessPane: true
steps:
  - name: 等 harness pane 按存储装配
    do: waitFor
    waitFor:
      has: ["分隔条", "/AXButton \\(发送\\)/", "问点什么"]
    timeoutMs: 40000

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 输入第一问
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q910-ORIG" }
    text: "q910-ORIG"
  - name: 发送
    do: key
    key: enter

  - name: 等流式首个分片上屏（chunk_delay_ms=10000 的可中断节拍从这里开始）
    do: waitFor
    waitFor:
      has: ["STEER910-PARTIAL"]
    timeoutMs: 20000

  - name: 流式期间输入 steer 并 Enter（制造 turn_steer_interrupted 现场）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q910-STEER" }
    text: "q910-STEER"
  - name: 发送 steer
    do: key
    key: enter

  - name: 等抢占收口（live 面的标注基线）
    do: waitFor
    waitFor:
      has: ["已按你的消息转向"]
    timeoutMs: 30000
    expect:
      - label: live 面半截回答标「已按你的消息转向」（重启前的基线）
        ax: { has: "已按你的消息转向" }
      - label: JSONL 记下抢占 sidecar（重启恢复的唯一数据源）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_steer_interrupted"' }
      - label: 抢占轮 MUST NOT 产生停止 sidecar（两种现场在本场景里保持可区分）
        file: { path: "env:harness/sessions/*/*.jsonl", not: '"kind":"turn_aborted"' }

  - name: 等同轮继续完成（本轮收口，进入空闲）
    do: waitFor
    waitFor:
      has: ["STEER910-CONTINUE"]
    timeoutMs: 60000

  - name: 等回合收口（停止钮离场）
    do: waitFor
    waitFor:
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 15000

  - name: 输入第二问（制造停止现场）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q910-STOP" }
    text: "q910-STOP"
  - name: 发送第二问
    do: key
    key: enter

  - name: 等第二问首片上屏（第二片隔着 10 秒片间隔，点停止落在这个窗口里）
    do: waitFor
    waitFor:
      has: ["STOP910-PARTIAL"]
    timeoutMs: 30000
    expect:
      - label: 停止前的已产出正文基线
        ax: { has: "STOP910-PARTIAL" }
      - label: 末片尚未到达（确认真在片间隔里，不是在流结束后）
        ax: { not: "后面还有。" }

  - name: 片间隔内点停止
    do: click
    target: { role: AXButton, name: "^停止$" }

  - name: 等停止收口（live 面「已停止」基线）
    do: waitFor
    waitFor:
      has: ["已停止"]
      not: ["正在生成回复…"]
    timeoutMs: 5000
    expect:
      - label: live 面「已停止」在场（重启前的基线）
        ax: { has: "已停止" }
      - label: JSONL 记下停止 sidecar（重启恢复的唯一数据源）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_aborted"' }
      - label: 本场景两种 sidecar 同时在场（恢复必须分别投影，不得只认一种）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"turn_steer_interrupted"' }
      - shot: 01-重启前-live

  - name: 等 composer 收口回空闲
    do: waitFor
    waitFor:
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 15000

  - name: 重启 app（内存会话与 transcript 清空——恢复后的标注只可能来自留存 sidecar）
    do: restart

  - name: 等重启后 pane 重新装配（空态 = 不是内存里的旧 transcript）
    do: waitFor
    waitFor:
      has: ["分隔条", "/AXButton \\(发送\\)/", "展开或收起"]
    timeoutMs: 60000
    expect:
      - label: 重启后 transcript 是空态（重启清空内存会话的正观测）
        ax: { has: "展开或收起" }
      - label: 重启前的 live 标注不在这块新面板上（区分「内存遗留」与「恢复投影」）
        ax: { not: "已按你的消息转向" }
      - shot: 02-重启后-空态

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 打开会话浮层（会话名钮带 aria-haspopup → AXPopUpButton）
    do: click
    target: { role: AXPopUpButton, name: "新会话" }

  - name: 等历史会话行出现（清单现拉现建——harness_list_sessions 往返）
    do: waitFor
    waitFor:
      has: ["q910-ORIG"]
    timeoutMs: 15000

  - name: 点历史会话行恢复（读末条 llm_request 并折叠末尾响应）
    do: clickInNode
    target: { name: "q910-ORIG" }

  - name: 等恢复完成（会话名落回源会话首条用户消息）
    do: waitFor
    waitFor:
      has: ["/AXPopUpButton \\(q910-ORIG/", "已按你的消息转向"]
    timeoutMs: 30000
    expect:
      - label: 恢复后的会话名落回源会话首条用户消息（恢复链路闭环）
        ax: { has: "/AXPopUpButton \\(q910-ORIG/" }
      - label: 断言 ① 重启后 steer 标注仍在（change fix-harness-restart-marks-dec08 的主判据）
        ax: { has: "已按你的消息转向" }
      - label: 断言 ② 重启后「已停止」标注仍在（D383 的恢复面）
        ax: { has: "已停止" }
      - label: 两条标注各落自己的半截回答旁（steer 半截 → 转向标注，停止轮半截 → 已停止），不是整段只出一条
        ax: { has: '/STEER910-PARTIAL[\s\S]*已按你的消息转向[\s\S]*STEER910-CONTINUE[\s\S]*STOP910-PARTIAL(?:(?!q910-CHAIN)[\s\S])*已停止/' }
      - label: 两条未产出末片仍不在 transcript（恢复不伪造未产出内容）
        ax: { not: "后面还有。" }
      - shot: 03-重启恢复后-两条标注

  - name: 点 composer 建立输入焦点（恢复视图的点击把焦点移走）
    do: clickInNode
    target: { role: AXTextArea, name: "问点什么" }

  - name: 恢复后再发一轮（发布恢复派生文件：标注种子随首条真实请求落盘）
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|q910-CHAIN" }
    text: "q910-CHAIN"
  - name: 发送
    do: key
    key: enter

  # 恢复会新建 Session（session.rs::new 的 mock 游标从 0 起），因此这一轮弹的是 fixture 的
  # responses[0]（三片、片间隔 10 秒），不是「下一轮专用」的响应——步骤与断言按这个规则写，
  # 不改产品游标行为（场景 106 的单响应 fixture 不能当先例：wrap 与重置无法区分）。
  - name: 等这一轮按 responses[0] 分片全部到达（两段 10 秒片间隔，上界给 60 秒）
    do: waitFor
    waitFor:
      has: ["后面还有。"]
    timeoutMs: 60000
    expect:
      - label: 恢复派生文件已发布且带位置键控的标注种子（跨链持久化的落盘判据）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '"kind":"panel_marks_seed"' }
      - label: 派生文件首条请求含继承历史（q910-ORIG）与第二跳新消息（q910-CHAIN）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_request".*q910-ORIG.*q910-CHAIN/' }
      - label: 第二跳这一轮是 responses[0] 的收口（只有它才产出末片「后面还有。」）
        file: { path: "env:harness/sessions/*/*.jsonl", has: '/"kind":"llm_response".*后面还有。/' }

  - name: 等回合收口
    do: waitFor
    waitFor:
      not: ["/AXButton \\(停止\\)/"]
    timeoutMs: 15000

  - name: 二次重启（验证标注跨 2 跳恢复链存活）
    do: restart

  - name: 等重启后 pane 重新装配（空态 = 标注只可能来自留存）
    do: waitFor
    waitFor:
      has: ["分隔条", "/AXButton \\(发送\\)/", "展开或收起"]
    timeoutMs: 60000
    expect:
      - label: 二次重启后 transcript 仍是空态
        ax: { has: "展开或收起" }
      - label: 二次重启后标注不在新面板上（区分内存遗留与种子恢复）
        ax: { not: "已按你的消息转向" }

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 打开会话浮层
    do: click
    target: { role: AXPopUpButton, name: "新会话" }

  - name: 等历史会话行出现（原会话与恢复派生会话同名；派生会话活动更新、排在首位）
    do: waitFor
    waitFor:
      has: ["q910-ORIG"]
    timeoutMs: 15000

  - name: 点首行（最新 = 恢复派生会话）恢复——派生文件的标注种子在这里被消费
    do: clickInNode
    target: { name: "q910-ORIG" }

  - name: 等第二次恢复完成（派生会话里应有第二跳按 responses[0] 收口的那一轮）
    do: waitFor
    waitFor:
      has: ["/AXPopUpButton \\(q910-ORIG/", "后面还有。"]
    timeoutMs: 30000
    expect:
      - label: 命中的是恢复派生会话（只有它带第二跳按 responses[0] 收口的末片「后面还有。」）
        ax: { has: "后面还有。" }
      - label: 断言 ① 2 跳恢复链后 steer 标注仍在（种子 ∪ 本文件 sidecar 的合并结果）
        ax: { has: "已按你的消息转向" }
      - label: 断言 ② 2 跳恢复链后「已停止」标注仍在
        ax: { has: "已停止" }
      - label: 两条标注仍各落自己的半截回答旁（不是整段只出一条）
        ax: { has: '/STEER910-PARTIAL[\s\S]*已按你的消息转向[\s\S]*STEER910-CONTINUE[\s\S]*STOP910-PARTIAL(?:(?!q910-CHAIN)[\s\S])*已停止/' }
      - shot: 04-二次重启后-标注仍在
---

# 910-harness-restart-marks —— 中断标注的重启恢复（change fix-harness-restart-marks-dec08）

## 本场景在验什么

全应用重启后，面板（transcript）从 JSONL 重建（`harness_resume_session` 的恢复路径）。修前恢复出的
assistant 行 `status` 恒为空，「已停止」（D383）与「已按你的消息转向」（D1131）两种 meta 标注只在
同一次 app run 的内存面板里存在，重启即消失。本场景验修复后的行为：

1. **两种 sidecar 各投影一次**：`turn_aborted` → 「已停止」，`turn_steer_interrupted` →
   「已按你的消息转向」；两种现场在同一个会话里先后制造，恢复后必须同时在场。
2. **落位正确**：steer 标注挂在**被抢占的那条半截回答**上（不是整轮最后一条 assistant 行），
   停止标注挂在被停止轮已产出的半截回答上——多响应轮因此不会贴错行。
3. **可见性同 live**：steer 标注只在被抢占响应产出可见正文时出现；本场景的抢占轮有正文，
   因此恢复后标注与 live 一致。
4. **不伪造**：未产出的末片不在恢复面板里；重启后空态先成立（证明标注不是内存遗留）。
5. **跨 ≥2 跳恢复链**（Alex 2026-12-08 方案 A）：第一次恢复后再发一轮 → 二次重启 → 恢复**恢复派生
   文件**，两条标注仍在——派生文件发布时写入的位置键控标注种子在第二跳被消费。

## 断言口径

- **恢复只可能来自留存**：`do: restart` 之后先断言 transcript 空态 + live 标注缺席，再走会话浮层恢复
  （场景 135 / 106 的同一手法）；恢复后两条标注的在场只能是 sidecar 投影的结果。
- **sidecar 留存先于重启**：重启前的两步分别断言 `"kind":"turn_steer_interrupted"` 与
  `"kind":"turn_aborted"` 已落盘——否则恢复后标注缺席时无法区分「恢复没实现」与「现场没造出来」。
- **落位用有序正则**：`STEER910-PARTIAL → 已按你的消息转向 → STEER910-CONTINUE → STOP910-PARTIAL →
  已停止`。若实现把标注贴到整轮最后一条 assistant 行，或只投影两类 sidecar 中的一类，这条必红。
  四个标记串两两不互为子串，正则是「顺序 + 在场」的联合判据。
  **第二跳收紧（评审 r2 P3-3）**：第二跳 transcript 末尾多了一条 responses[0] 的完整回答，
  `已停止` 若被错贴到这条回答上，原正则仍会命中（它只在 STOP910-PARTIAL 之后）。现在用
  `STOP910-PARTIAL(?:(?!q910-CHAIN)[\s\S])*已停止` 约束「两串之间不得出现下一条消息的用户行
  `q910-CHAIN`」——错贴到末尾回答必然跨过 q910-CHAIN，判红；反向必红理由即此。
- **负向断言 `not 后面还有。`**：该串只存在于两条被抢占 / 被停止响应的未产出末片里——在场即证明
  恢复伪造了未产出内容（或停止 / 抢占没有真的收流）。
- **第二跳的判据是「派生文件被真正恢复」**：恢复后发一轮才会发布派生文件（惰性发布），因此第二跳
  前必须先发送并断言 `"kind":"panel_marks_seed"` 已落盘；二次重启后点会话浮层**首行**（同名两行里
  派生会话活动更新、排在首位），并用只有派生会话才有的末片「后面还有。」确认点对了行（该串只由
  第二跳那轮 responses[0] 的完整收口产出）。

## 已知边界（如实登记）

- **跳数上界**：本场景判 2 跳（重启 → 恢复 → 发一轮 → 重启 → 恢复派生文件）；3 跳及以上的
  逐跳断言由 Rust 单测 `interrupted_marks_survive_three_restore_hops` 钉住（真机多跑一跳成本高，
  机制相同）。
- **压缩边界**：压缩把历史并入摘要后，被压缩历史的标注丢弃（Alex 方案 A 已裁决），本场景不覆盖。
- **只有空白字符 / 只有思考的抢占轮不挂标注**：真机判据在场景 909（live 面）；恢复面的同口径由
  Rust 单测（`lazy_restore_tests.rs`）钉住，真机夹具暂不覆盖（需要同时造两类 sidecar + 空正文，
  mock 流式停止无法稳定落在「只有空白」形态）。
- **停止/抢占的时长读数不在本场景判**（场景 104 / 904 各自负责）。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；只发问、steer、停止与重启，
  不写 vault 文件。1420 全程不碰（实例走 `LUMIR_ACCEPTANCE_PORT=1430`）。
