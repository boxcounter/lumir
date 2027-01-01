---
id: "1349-external-change-marks"
item: 1349
tier: full
title: 外部改动标记——外部进程连改两次只标首尾差、下一处跳转、有标记时键入被拒并提示、看过了恢复可编辑、再改只标新处、后台标签出圈切过去消失、vault_patch 同样出标记（change add-external-change-marks-jan01）
fixtures: [ecm-note.md, ecm-side.md]
seed:
  registry:
    - { id: acc-ecm, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-ecm:
      panes:
        - { tabs: [ecm-note.md, ecm-side.md], active: ecm-note.md }
      ratio: 0.5
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-ecm-patch.json"
    web_access:
      enabled: false
steps:
  - name: 会话恢复，前台是 ecm-note.md（干净缓冲）
    do: waitFor
    waitFor:
      has: ["ECM-OLD 这一行会被外部改掉。"]
    timeoutMs: 30000
    expect:
      - label: 起点没有改动条
        node: { role: AXButton, name: "^看过了$", present: false }

  - name: 外部进程第一次改写（中间态）
    do: vaultWrite
    file: ecm-note.md
    content: "# ECM-BASE 改动标记场景\n\nECM-KEEP 这一行始终不动。\nECM-MID 中间态，不该出现在标记里。\nECM-GONE 这一行会被外部删掉。\n\nECM-TAIL 尾行。\n"
  - name: 留一拍让 watch 与自动重载落地
    do: sleep
    ms: 1500
  - name: 外部进程第二次改写（终态：改一行、删一行、加一行）
    do: vaultWrite
    file: ecm-note.md
    content: "# ECM-BASE 改动标记场景\n\nECM-KEEP 这一行始终不动。\nECM-NEW 这一行是外部改过的。\n\nECM-TAIL 尾行。\nECM-ADD 外部新加的一行。\n"
  - name: 等自动重载（比较基准是第一次改动前的版本）
    do: sleep
    ms: 2000
    expect:
      - shot: 01-两次外部改动后的标记
      - label: 编辑器内容是终态
        editor: { has: "ECM-ADD 外部新加的一行。" }
      - label: 改动条在位（看过了按钮）
        node: { role: AXButton, name: "^看过了$", present: true }
      - label: 改动条说明对比的是上次看到的那一版
        ax: { has: "对比的是你上次看到的那一版" }
      - label: 删除行按原文显示（基准里的旧行）
        ax: { has: "ECM-OLD 这一行会被外部改掉。" }
      - label: 中间态不出现（只比首尾两版）
        ax: { not: "ECM-MID" }
      - label: 改动条替代「已自动重载」提示
        ax: { not: "已自动重载" }
      - label: modeline 显示改动处数
        ax: { has: "/\\d+ 处改动/" }

  - name: 点「下一处」
    do: click
    target: { role: AXButton, name: "下一处" }
    expect:
      - shot: 02-下一处跳转与焦点框
      - label: 焦点回到编辑器（正文持焦）
        ax: { focused: { role: AXTextArea } }

  # 有标记时只读：键入注定不落地。`do: type` / `do: keys` 的落地自验会把「被拒」判成动作失败，
  # 所以用只读宿主的负向注入（`allowNoLanding`：只接受「目标未变」），由下面三条断言判「被拒」。
  # 2027-01-01 首轮真机：前两种写法都在这一步判了动作失败（测试 oracle 缺陷，非产品）。
  - name: 有标记时键入一个字
    do: typeInNode
    target: { role: AXTextArea, name: "ECM-BASE" }
    text: "z"
    allowNoLanding: true
    # type_text 对不落地的注入直接报错，负向注入走真实 Unicode 事件（同 885 的先例）。
    channel: cgevent
    # 只注入一次（2027-01-01 第二轮真机「出现只读提示」判红的归因）：typeInNode 判「未变」时会再注两次，
    # 每次约 1.5s（注后 800ms + 复读 700ms）。提示是瞬态 toast（neutral 无动作 3.5s 自动消失，
    # src/toast-stack.ts 的 LIFETIME_MS），且每段有标记期间只提示一次（去重正确，第 2、3 次注入不会再弹）——
    # 三次注完约 4.5s 才读 AX，提示早已消失。文档未变已由下面两条断言判定，重注不增加区分度。
    retries: 1
    expect:
      - label: 出现只读提示
        ax: { has: "有改动标记时只读" }
      - label: 键入被拒，文档不变（磁盘也没被写）
        editor: { not: "z这一行" }
      - label: 标签不变为未保存
        ax: { not: "未保存" }

  - name: 点「看过了」
    do: click
    target: { role: AXButton, name: "^看过了$" }
    expect:
      - label: 改动条消失
        node: { role: AXButton, name: "^看过了$", present: false }
      - label: 删除行消失
        ax: { not: "ECM-OLD 这一行会被外部改掉。" }

  - name: 看过了之后键入恢复可编辑
    do: type
    text: "y"
    expect:
      - label: 会话变为未保存
        ax: { has: "未保存" }
  - name: 撤销这次键入，回到干净缓冲
    do: key
    key: "cmd+z"
    expect:
      - label: 缓冲回到干净
        ax: { not: "未保存" }

  - name: 外部再改一次（只改尾行）
    do: vaultWrite
    file: ecm-note.md
    content: "# ECM-BASE 改动标记场景\n\nECM-KEEP 这一行始终不动。\nECM-NEW 这一行是外部改过的。\n\nECM-TAIL 尾行，第三次改。\nECM-ADD 外部新加的一行。\n"
  - name: 等自动重载
    do: sleep
    ms: 2000
    expect:
      - shot: 03-看过后只标新处
      - label: 只标新处：1 处改动
        ax: { has: "1 处改动" }
      - label: 旧的 v1→v3 改动不再出现（旧行不回来）
        ax: { not: "ECM-OLD 这一行会被外部改掉。" }
  - name: 点「看过了」清掉，准备后台标签段
    do: click
    target: { role: AXButton, name: "^看过了$" }

  # 先让 ecm-side.md 装载一次再切回（2027-01-01 第二轮真机「后台标签出圈 / 切过去有改动条」判红的归因）：
  # 场景从会话恢复起步，ecm-side.md 是从未成为前台的壳标签（createShellSession，loaded=false，也没有登记
  # 磁盘 revision）。外部改动到它时 save-controller 的 reloadDocument 因 saveBaseline 为空直接不重载，
  # 按 spec「未装载的标签没有内存内容，SHALL NOT 建立基准」本就不该出标记——旧写法是测试 oracle 缺陷。
  - name: 切到 ecm-side.md 让它装载
    do: click
    target: { role: AXRadioButton, name: "^ecm-side\\.md" }
    expect:
      - label: ecm-side.md 已装载（正文是磁盘内容）
        editor: { has: "ECM-SIDE-KEEP 正文。" }
  - name: 切回 ecm-note.md（ecm-side.md 成为已装载的后台标签）
    do: click
    target: { role: AXRadioButton, name: "^ecm-note\\.md" }
    expect:
      - label: 前台回到 ecm-note.md
        editor: { has: "ECM-BASE 改动标记场景" }

  - name: 外部改写后台标签 ecm-side.md
    do: vaultWrite
    file: ecm-side.md
    content: "# ECM-SIDE 后台标签\n\nECM-SIDE-KEEP 正文，外部改过。\n"
  - name: 等后台重载
    do: sleep
    ms: 2000
    expect:
      - shot: 04-后台标签出圈
      - label: 后台标签读屏名带「有未看的改动」
        ax: { has: "/AXRadioButton \\(ecm-side\\.md（有未看的改动）/" }
  - name: 切到 ecm-side.md
    do: click
    target: { role: AXRadioButton, name: "^ecm-side\\.md" }
    expect:
      - label: 圈消失（读屏名不再带后缀）
        ax: { not: "有未看的改动" }
      - label: 正文有改动条
        node: { role: AXButton, name: "^看过了$", present: true }
  - name: 看过了并切回 ecm-note.md
    do: click
    target: { role: AXButton, name: "^看过了$" }
  - name: 切回 ecm-note.md
    do: click
    target: { role: AXRadioButton, name: "^ecm-note\\.md" }

  - name: ⌘⇧A 打开 harness pane
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: pane 在位
        ax: { has: "/AXButton \\(发送\\)/" }
  - name: 抢前台
    do: focusWindow
    retries: 4
  # mock 的 old_string 取的是「外部再改一次」之后的尾行（2027-01-01 真机：旧 fixture 仍指向第一版尾行，patch 命中 0 次被拒）。
  - name: 让 mock 模型执行 vault_patch
    do: typeInNode
    target: { role: AXTextArea, name: "问点什么|ecmpatch" }
    text: "ecmpatch"
  - name: 发送
    do: key
    key: enter
  - name: 等循环收尾
    do: waitFor
    waitFor:
      has: ["改好了。"]
    timeoutMs: 40000
  - name: 等 watch → 自动重载
    do: sleep
    ms: 2000
    expect:
      - shot: 05-vault_patch 后的标记
      - label: 磁盘已被 patch
        file: { path: ecm-note.md, has: "ECM-TAIL 尾行，patch 改过。" }
      - label: vault_patch 同样出标记（改动条在位）
        node: { role: AXButton, name: "^看过了$", present: true }
      - label: 删除行是 patch 前的原文
        ax: { has: "ECM-TAIL 尾行，第三次改。" }
---

spec 判据（external-change-marks 全部 requirement 的真机面）：基准取第一次外部改动前的内容，连续改动只比首尾两版；
有标记时只读并只提示一次；看过了清除并以那一刻为新基准；后台标签的圈在成为前台时消失；`vault_patch` 与外部进程同一条
watch 通路。chromium 结构面（计算样式、几何、三主题、复制 / 搜索不含删除行）在
`tests/visual/scenes/external-change-marks.spec.ts`，本场景守真实 WKWebView 与真 watch 通路。

判据串不在 fixture 正文里：「看过了」「有未看的改动」「有改动标记时只读」「处改动」都只出现在界面控件或提示上；
改动条按钮的在场性用 `node` 断言。fixture 全部合成。
