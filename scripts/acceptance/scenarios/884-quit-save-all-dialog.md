---
id: "884-quit-save-all-dialog"
item: 884
tier: full
title: 退出确认：放弃全部两阶段（两 dirty 标签、零写盘、重启无恢复提示）与保存全部正路径 / 失败留场
open: harness-note.md
marker: "HNL-ALPHA"
steps:
  - name: 基线：编辑器正文（取消 / Escape 都不该改它）
    do: recordEditor
    as: cleanBase
    expect:
      - label: 编辑器正文可读
        editor: { has: "HNL-ALPHA" }

  - name: 在第一份文档里键入制造 dirty
    do: type
    text: "QDLG-DIRTY"
    expect:
      - label: 输入落在编辑器里
        editor: { has: "QDLG-DIRTY" }
      - label: 标签进入未保存态
        ax: { has: "（未保存）" }
      - shot: 01-dirty文档

  - name: 造第二份 dirty 文档（放弃路径要验标签数，单标签测不出计数）
    do: vaultWrite
    file: quit-second.md
    content: "# 第二份退出确认\n\nQDLG-BETA 合成文档。\n"
    expect:
      - label: 磁盘上有了第二份文档
        file: { path: quit-second.md, exists: true }

  - name: 等 watcher 把新文件收敛进树
    do: sleep
    ms: 1500
    expect:
      - label: 树里有第二份文档
        ax: { has: "quit-second.md" }

  - name: 打开第二份文档（两个标签都未保存）
    do: open
    file: quit-second.md
    marker: "QDLG-BETA"
    expect:
      - label: 第二份已打开
        editor: { has: "QDLG-BETA" }

  - name: 键入第二个 dirty 标记
    do: type
    text: "QDLG-SECOND"
    expect:
      - label: 第二份进入未保存态
        editor: { has: "QDLG-SECOND" }
      - label: 标签上有未保存标记
        ax: { has: "（未保存）" }

  - name: 磁盘基线（两份 dirty 文档，第一阶段 / Escape 期间都不该改写）
    do: record
    file: harness-note.md
    as: docDirty
    expect:
      - label: 第一份磁盘基线已记下
        file: { path: harness-note.md, exists: true }
  - name: 第二份磁盘基线
    do: record
    file: quit-second.md
    as: secondDirty
    expect:
      - label: 第二份磁盘基线已记下
        file: { path: quit-second.md, exists: true }

  - name: 抢前台（后台注入键盘会丢键——REVIEW.md「键盘注入丢键」条）
    do: focusWindow
    retries: 4

  - name: dirty 时按 ⌘Q——后端守卫拦下并弹居中确认
    do: keys
    keys: ["cmd+q"]

  - name: 等退出确认弹框（三条动作：保存全部并退出 / 放弃全部并退出… / 取消）
    do: waitFor
    waitFor:
      has:
        [
          "有未保存的修改",
          "AXButton (保存全部并退出)",
          "AXButton (放弃全部并退出…)",
          "AXButton (取消)",
        ]
    timeoutMs: 15000
    expect:
      - label: 弹框标题在场
        ax: { has: "有未保存的修改" }
      - label: 主按钮「保存全部并退出」在场
        ax: { has: "AXButton (保存全部并退出)" }
      - label: 丢弃入口「放弃全部并退出…」在场（不在默认焦点）
        ax: { has: "/AXButton \\(放弃全部并退出…\\)/" }
      - label: 次按钮「取消」在场（按 AX 节点行匹配，不用行首行尾锚）
        ax: { has: "/AXButton \\(取消\\)/" }
      - label: 磁盘文件未被改写
        file: { path: harness-note.md, unchangedSince: docDirty, mtimeUnchangedSince: docDirty }
      - label: 第二份磁盘文件未被改写
        file: { path: quit-second.md, unchangedSince: secondDirty, mtimeUnchangedSince: secondDirty }
      - shot: 02-CmdQ弹出退出确认

  - name: 点「放弃全部并退出…」——只进入第二确认，零保存 / 零清理 / 零退出
    do: click
    target: { role: AXButton, name: "^放弃全部并退出…$" }

  - name: 等第二确认（同一个弹框：实时 dirty 数 + 最终确认 + 取消）
    do: waitFor
    waitFor:
      has: ["放弃全部未保存的修改？", "2 个标签", "AXButton (放弃并退出)", "AXButton (取消)"]
    timeoutMs: 15000
    expect:
      - label: 第二确认标题在场（同一个 card，不叠第二个遮罩）
        ax: { has: "放弃全部未保存的修改？" }
      - label: dirty 数是实时读取的两个标签
        ax: { has: "2 个标签" }
      - label: 最终确认按钮在场
        ax: { has: "AXButton (放弃并退出)" }
      - label: 第一份磁盘文件仍未被改写
        file: { path: harness-note.md, unchangedSince: docDirty, mtimeUnchangedSince: docDirty }
      - label: 第二份磁盘文件仍未被改写
        file: { path: quit-second.md, unchangedSince: secondDirty, mtimeUnchangedSince: secondDirty }
      - shot: 03-放弃全部第二确认

  - name: 在第二确认按 Escape——完整取消
    do: keys
    keys: ["escape"]

  - name: 等弹框关闭（取消路径：不保存、不丢弃、不退出）
    do: waitFor
    waitFor:
      not: ["AXButton (放弃并退出)", "AXButton (保存全部并退出)"]
    timeoutMs: 15000
    expect:
      - label: 弹框已关闭
        ax: { not: "AXButton (放弃并退出)" }
      - label: 应用仍在且 dirty 标记仍在
        ax: { has: "（未保存）" }
      - label: 第二份的正文仍在
        editor: { has: "QDLG-SECOND" }
      - label: 第一份磁盘文件未被改写
        file: { path: harness-note.md, unchangedSince: docDirty, mtimeUnchangedSince: docDirty }
      - label: 第二份磁盘文件未被改写
        file: { path: quit-second.md, unchangedSince: secondDirty, mtimeUnchangedSince: secondDirty }
      - shot: 04-Escape取消后仍在

  - name: 抢前台（Escape 关闭弹框后的焦点交接）
    do: focusWindow
    retries: 4

  - name: 再次 ⌘Q 打开退出确认，重新进入第二确认
    do: keys
    keys: ["cmd+q"]

  - name: 等按钮节点到位
    do: waitFor
    waitFor:
      has: ["AXButton (放弃全部并退出…)", "AXButton (保存全部并退出)"]
    timeoutMs: 15000
    expect:
      - label: 弹框在场
        ax: { has: "AXButton (放弃全部并退出…)" }

  - name: 点「放弃全部并退出…」
    do: click
    target: { role: AXButton, name: "^放弃全部并退出…$" }

  - name: 等第二确认
    do: waitFor
    waitFor:
      has: ["放弃全部未保存的修改？", "AXButton (放弃并退出)"]
    timeoutMs: 15000
    expect:
      - label: 第二确认在场且 dirty 数正确
        ax: { has: "2 个标签" }
      - label: 最终确认按钮在场
        ax: { has: "AXButton (放弃并退出)" }

  # 第一阶段点击到最终确认之间产品有 500ms 的 arm 间隔（防同位置双击直接确认）；
  # 等过它再点，避免把「间隔内被吞掉」误判成缺陷。
  - name: 留过 arm 间隔
    do: sleep
    ms: 700

  - name: 最终确认「放弃并退出」——先清备份，再清镜像并退出
    do: click
    target: { role: AXButton, name: "^放弃并退出$" }

  - name: 断言原 app 进程已退出（discard 的受控退出真的结束了进程）
    do: expectAppGone
    timeoutMs: 15000
    # 动作本身只读 runner 当前实例 pid：仍存活即超时 FAIL，证据行记 pid 与等待时长。
    # 必须在 restart 之前——restart 会先 stopApp，重启后的读数区分不了「命令退出」与「被收掉」。

  - name: 重启（上一步已断言原进程消失；这里只验重启后的磁盘与恢复提示）
    do: restart
    expect:
      - label: app 重新起来且编辑器在位
        ax: { has: "/AXTextArea/" }
      - label: 恢复的标签里仍有第一份文档
        ax: { has: "harness-note.md" }
      - label: 放弃的标记没有被写进第一份磁盘文件
        file: { path: harness-note.md, not: "QDLG-DIRTY" }
      - label: 放弃的标记没有被写进第二份磁盘文件
        file: { path: quit-second.md, not: "QDLG-SECOND" }
      - label: 原正文仍在（放弃没有截断 / 覆盖磁盘文件）
        file: { path: harness-note.md, has: "HNL-ALPHA" }
      - shot: 05-重启后磁盘未被改写

  - name: 留一拍让启动恢复 / 崩溃备份枚举落定（提示是 sticky，出现就不会自己消失）
    do: sleep
    ms: 2500
    expect:
      - label: 重启后不出现「发现未保存的崩溃备份」提示（对应备份已删除）
        ax: { not: "发现未保存的崩溃备份" }
      - label: 对照：同一 AX 读取是活的（编辑器可读）
        ax: { has: "/AXTextArea/" }

  # -------------------------------------------------------------------------
  # 保存全部正路径：dirty 内容必须真的落盘，不能因为新增了 discard 出口而误走放弃
  # -------------------------------------------------------------------------

  - name: 切回第一份文档并键入保存探针
    do: open
    file: harness-note.md
    marker: "HNL-ALPHA"
    expect:
      - label: 第一份文档在位
        editor: { has: "HNL-ALPHA" }

  - name: 键入保存探针
    do: type
    text: "QDLG-KEEP"
    expect:
      - label: 探针落在编辑器里
        editor: { has: "QDLG-KEEP" }
      - label: 标签进入未保存态
        ax: { has: "（未保存）" }

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: ⌘Q 打开退出确认并点「保存全部并退出」
    do: keys
    keys: ["cmd+q"]

  - name: 等按钮节点到位
    do: waitFor
    waitFor:
      has: ["AXButton (保存全部并退出)", "AXButton (取消)"]
    timeoutMs: 15000
    expect:
      - label: 弹框在场
        ax: { has: "AXButton (保存全部并退出)" }

  - name: 点「保存全部并退出」
    do: click
    target: { role: AXButton, name: "^保存全部并退出$" }

  - name: 留一拍让保存全部与受控退出走完
    do: sleep
    ms: 2500

  - name: 重启后验证保存闭环
    do: restart
    expect:
      - label: app 重新起来且编辑器在位
        ax: { has: "/AXTextArea/" }
      - label: 保存的内容在盘上
        file: { path: harness-note.md, has: "QDLG-KEEP" }
      - label: 早先被放弃的标记仍然不在盘上（discard 没有被误改成保存）
        file: { path: harness-note.md, not: "QDLG-DIRTY" }
      - label: 原正文仍在
        file: { path: harness-note.md, has: "HNL-ALPHA" }
      - shot: 06-保存全部正路径重启后

  # -------------------------------------------------------------------------
  # 保存全部失败留场：失败点钉在会话 flush（文档已落盘、会话 store 不可写）
  # -------------------------------------------------------------------------

  - name: 收紧标签会话目录（造保存全部的真实失败点）
    do: envChmod
    file: "vault-sessions"
    mode: 0o500
    expect:
      - label: 权限已收紧
        shot: 权限收紧

  - name: 重新制造 dirty
    do: type
    text: "QDLG-FAIL"
    expect:
      - label: 失败探针落在编辑器里
        editor: { has: "QDLG-FAIL" }
      - label: 标签进入未保存态
        ax: { has: "（未保存）" }

  - name: 记录失败前磁盘基线
    do: record
    file: harness-note.md
    as: docBeforeFail
    expect:
      - label: 失败前基线已记下
        file: { path: harness-note.md, exists: true }

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: ⌘Q 打开退出确认
    do: keys
    keys: ["cmd+q"]

  - name: 等按钮节点到位
    do: waitFor
    waitFor:
      has: ["AXButton (保存全部并退出)", "AXButton (取消)"]
    timeoutMs: 15000
    expect:
      - label: 弹框在场
        ax: { has: "AXButton (保存全部并退出)" }

  - name: 点「保存全部并退出」——保存屏障在会话 flush 处真实失败
    do: click
    target: { role: AXButton, name: "^保存全部并退出$" }

  - name: 等失败状态（模态打开期间只判弹框内可见的错误）
    do: waitFor
    waitFor:
      has: ["未能保存全部更改，退出已取消"]
    timeoutMs: 15000
  - name: 等失败状态（模态打开期间只判弹框内可见的错误）（落盘后）
    do: waitForFile
    waitForFile: { path: "harness-note.md", changedSince: "docBeforeFail" }
    timeoutMs: 15000
    expect:
      - label: 错误在弹框内可见（不是 toast，也不是静默）
        ax: { has: "未能保存全部更改，退出已取消" }
      - label: 弹框仍在（失败不关闭、不退出）
        ax: { has: "AXButton (保存全部并退出)" }
      - label: 文档本身已保存（失败点在会话 flush，不是 saveAllDirty）
        file: { path: harness-note.md, changedSince: docBeforeFail, has: "QDLG-FAIL" }
      - shot: 07-保存失败弹框留场

  - name: 失败后点「取消」关闭弹框（保留现场；不自动重试）
    do: click
    target: { role: AXButton, name: "^取消$" }

  - name: 等弹框关闭后读保存全部日志（模态关闭后背景 AX 恢复）
    do: waitFor
    waitFor:
      not: ["AXButton (保存全部并退出)"]
    timeoutMs: 15000
    expect:
      - label: 弹框已关闭
        ax: { not: "AXButton (保存全部并退出)" }
      - label: 本次代次是 running → failed（没有 ok）
        node: { role: AXStaticText, name: "^save-all-log s0:g0:idle s1:g1:running s2:g1:failed$", present: true }
      - label: 本次代次 MUST NOT 出现 ok
        node: { role: AXStaticText, name: "^save-all-log .*g1:ok", present: false }
      - label: 文档仍是上一次失败的落盘结果（未被再次改写）
        file: { path: harness-note.md, has: "QDLG-FAIL" }

  - name: 恢复标签会话目录权限
    do: envChmod
    file: "vault-sessions"
    mode: 0o700
    expect:
      - label: 权限已恢复
        shot: 权限恢复

  - name: 重新制造 dirty（第一次失败时文档已落盘，取消后为 clean）
    do: type
    text: "QDLG-RETRY"
    expect:
      - label: 重试标记落在编辑器里
        editor: { has: "QDLG-RETRY" }
      - label: 标签重新进入未保存态
        ax: { has: "（未保存）" }

  - name: 抢前台
    do: focusWindow
    retries: 4

  - name: 再次 ⌘Q 并手动重试「保存全部并退出」
    do: keys
    keys: ["cmd+q"]

  - name: 等弹框按钮节点到位
    do: waitFor
    waitFor:
      has: ["AXButton (保存全部并退出)", "AXButton (取消)"]
    timeoutMs: 15000
    expect:
      - label: 弹框在场
        ax: { has: "AXButton (保存全部并退出)" }

  - name: 点「保存全部并退出」重试
    do: click
    target: { role: AXButton, name: "^保存全部并退出$" }

  - name: 留一拍让保存与受控退出走完
    do: sleep
    ms: 2500

  - name: 重启恢复现场
    do: restart
    expect:
      - label: app 重新起来且编辑器在位
        ax: { has: "/AXTextArea/" }
      - label: 保存的内容在盘上（含失败探针与重试标记）
        file: { path: harness-note.md, has: "QDLG-FAIL" }
      - label: 重试时新输入的内容也在盘上
        file: { path: harness-note.md, has: "QDLG-RETRY" }
      - label: 原正文仍在（保存没有截断 / 覆盖错文件）
        file: { path: harness-note.md, has: "HNL-ALPHA" }
      - shot: 08-重试保存后内容仍在
---

# 884-quit-save-all-dialog —— 退出确认的三轮真实路径

change `add-quit-save-all-dialog-nov27` 建立了居中模态（保存全部并退出 / 取消）；
change `quit-discard-all-dec06` 增加第三条**两阶段确认**的出口「放弃全部并退出…」。本场景在一个
进程里依次验三轮真实路径，重点是新增出口不削弱既有守卫、不误保存、不留下可恢复的备份。

| 段 | 用户路径 | 期望 | 本条判据 |
|---|---|---|---|
| ① | 两个 dirty 标签按 `⌘Q` | 应用不退出，弹居中确认，三条动作；点「放弃全部并退出…」只进第二确认 | 三条按钮都在 AX；第二确认显示「2 个标签」；两份磁盘逐字节不变（sha256 + mtime） |
| ② | 第二确认按 Escape；重走后点「放弃并退出」 | Escape 完整取消；最终确认清备份、清镜像、退出；**restart 前原 pid 必须已消失**；重启后磁盘不含被放弃内容、无恢复提示 | 取消后 dirty 与正文仍在、磁盘不变；`do: expectAppGone` 以 runner 当前 pid 轮询到 `kill(pid,0)` 失败；重启后两份磁盘都不含 sentinel、不出现「发现未保存的崩溃备份」 |
| ③ | 重新制造 dirty 后点「保存全部并退出」 | 保存全部仍然生效；discard 没有把保存路径带偏 | 重启后磁盘含 `QDLG-KEEP`、不含早先被放弃的 `QDLG-DIRTY` |
| ④ | 会话 flush 失败后点主按钮；恢复权限后重试 | 失败留场、错误可见、不自动重试；重试成功后内容落盘 | 可见错误 + `s2:g1:failed` 且无 `g1:ok`；重启后 `QDLG-FAIL` 与 `QDLG-RETRY` 都在盘上 |

## 断言口径与已知边界

- **弹框打开期间 AX 只暴露弹框本身**：`#app` 被置 `inert`（模态合同），编辑器 `AXTextArea` 与
  modeline / 标签上的 dirty 标记都会从 AX 树消失——这不是「文档变成了空」，也不是产品丢内容。
  因此模态打开期间**只断言磁盘与弹框自身**；编辑器的 dirty 标记 / 正文留到弹框关闭后再读。
- **保存全部日志在模态打开期间不可读**：log 标记在 `#app` 外，但 `aria-modal` 的 AX 树只暴露弹框
  自身；失败现场必须先读可见错误，**点取消关闭弹框后**再读 `s2:g1:failed` / 无 `g1:ok`。
- **按钮要用 AX 节点行匹配**：KimiCU 的 AX 文本一行形如 `AXButton (取消) @…`，`/^取消$/` 会
  永远匹配不到；统一写 `AXButton (取消)` / 正则 `/AXButton \(取消\)/`，点击的 `target.name`
  仍用节点名 `^取消$`。丢弃入口的省略号是 U+2026「…」，正则里原样写。
- **arm 间隔**：产品对「第一阶段点击 → 最终确认」之间有 500ms 的防双击间隔；场景在最终确认前
  显式 `sleep 700`，否则一次快速点击会被产品正确吞掉、被误读成缺陷。
- **Escape 的修饰键 / 焦点交接不属于本条的主判据**：239 已独立覆盖 Escape 的 key-window 前提；
  本场景只用它验「第二确认 Escape = 完整取消」。
- **原 pid 消失**：由 `do: expectAppGone` 机器判定（change quit-discard-all-dec06）。动作只读
  **runner 当前实例**的 pid（`ctx.pid`，来自 `launchApp`），用 `kill(pid, 0)` 轮询到进程消失；
  仍存活即超时 FAIL 并把 pid / 等待时长写进证据。场景 YAML 不能传 pid / shell / command
  （`--check` 拒绝这些键），也不存在「手工口头报告」或「用一个新 pid 代替」的路径。它必须在
  `do: restart` 之前——restart 会先 `stopApp` 再起，重启后的读数区分不了「受控命令真的退出」
  与「命令没退出、随后被 stopApp 收掉」。
- **恢复提示的判断靠 sticky 语义**：`发现未保存的崩溃备份` 提示是 sticky（用户处置前不消隐）；
  重启后留 2500ms 让启动恢复 / 枚举落定，再看它是否出现。若枚举本身失败，会有独立的「备份枚举
  失败」横幅，不会被本条当成「没有恢复提示」的假绿。
- **失败点选择会话 flush 而不是文档写**：`envChmod` 只能作用于隔离配置目录（`vault-sessions`），
  与 880b 的现场同源；文档写失败 / 冲突 / 同步后新 dirty 的现场由 `tests/unit/quit-flow.test.ts`
  与 `save-all.test.ts` 覆盖（界面上无法从外部合成）。
- **干净 ⌘Q 不弹框** 由 239 的 ③ 段与 Rust `quit_allowed` / 菜单分支共同覆盖；本场景不重复。
- **合成内容**：`QDLG-DIRTY` / `QDLG-SECOND` / `QDLG-KEEP` / `QDLG-FAIL` / `QDLG-RETRY` /
  `QDLG-BETA` / `HNL-ALPHA` 只是判据串，不涉及任何真实 vault 内容。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；本场景**会写**验收 vault 里的
  `harness-note.md`（保存步骤）与新建 `quit-second.md`，场景结束后由下一场景的 resetVault 复原。
- `envChmod vault-sessions` 在场景内恢复为 0700；异常中断时由套件的 `restoreEnvChmods` 收尾。
- 真实 vault 与 `~/.config/lumir` 全程不读写；1420 端口不碰。
