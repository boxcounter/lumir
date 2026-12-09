---
id: "250-settings-panel-provider-crud"
item: 250
tier: core
title: 设置面板：⌘, 打开、增删 provider、重复 id 被拒且文件不变、删除保护与空清单
open: harness-note.md
marker: "HNL-ALPHA"
config:
  # 只有 mock 条目：面板列表因此是空的（mock 是保留 id、不呈现），用来验空态 → 首次添加。
  # 附带一条真实存在的现场：`provider: mock` 是**显式写下的当前使用项**，新增第一个 provider
  # 时它必须被顶掉（§4.4「否则添加成功但还不能用」），而撤销那次新增又要把它还回去。
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: ⌘,（与菜单「设置…」走同一条命令实现）
    do: keys
    keys: ["cmd+,"]
  # 面板打开是异步的（⌘, 还会经过原生菜单项的菜单跟踪，期间 AX 只读得到菜单栏）：先等可观测
  # 终态再判，否则第一次读取会拿菜单树去判面板（251 首跑即此形态）。
  - name: 等面板落到可观测终态
    do: waitFor
    waitFor:
      has: ["阅读、模型接入与自动化 · 配置文件", "还没有 provider"]
    timeoutMs: 20000
    expect:
      # 判据形态：`ax.has` / `file.has` 只收**单个**字符串或 /…/ 正则（数组只有 `waitFor.has`
      # 支持，写数组会被 matcher 拼成「a,b,c」一个字面串而恒不命中）。
      - label: 面板打开在配置文件上（副标题写明路径来源）
        ax: { has: "阅读、模型接入与自动化 · 配置文件" }
      - label: 第一节「模型接入」在位
        ax: { has: "AXHeading (模型接入)" }
      - label: 第二节「自动化」同屏在位——单页两节，没有 TAB
        ax: { has: "AXHeading (自动化)" }
      - label: 面板里没有 TAB 组（单页两节，不挂选项卡）
        ax: { not: "AXTabGroup" }
      - label: 模型清单来源写明（只来自 config.json，不内置模型表）
        ax: { has: "模型清单只来自" }
      - label: 只有 mock 条目时列表为空——显式空态，不渲染空表单骨架
        ax: { has: "还没有 provider" }
      - label: 空态主按钮在位
        ax: { has: "添加第一个 provider" }
      - shot: 01-设置面板-空态

  - name: 添加第一个 provider（id + Kimi 预设，Kimi 是默认预设）
    do: click
    target: { name: "^\\+ 添加 provider$" }
    expect:
      - label: 添加表单就地展开（不弹二级 modal）
        ax: { has: "AXTextField (provider id)" }
      - label: 预设组在位（Kimi / DeepSeek / Anthropic / 兼容端点四档）
        ax: { has: "provider 预设" }

  - name: 填 id
    do: typeInNode
    # 非空输入框在 WKWebView 的 AX 里只剩 `= "值"`、读不到 label（README「真机 AX 读不到非空值
    # 输入框的读屏名」条）：目标名必须写「注入前与注入后都能命中」的交替正则。
    target: { role: "AXTextField", name: "provider id|kimi-work" }
    text: "kimi-work"

  - name: 确认添加（草稿动作）
    do: click
    target: { name: "^添加$" }
    expect:
      - label: 右列进入编辑表单（API Key / 模型清单在位）
        ax: { has: "API Key" }
      - label: 列表出现该行
        ax: { has: "kimi-work，Kimi" }
      # 精确到节点形态：右列说明文字里也有「设为当前使用」五个字（D857 的列表说明），
      # 只判子串会恒红。
      - label: 该行同一笔成为当前使用（表单头给「当前」徽标、不再给「设为当前使用」按钮）
        ax: { not: "AXButton (设为当前使用)" }

  - name: 添加一个合法模型并填 id
    do: click
    target: { name: "^\\+ 添加模型$" }
    expect:
      - label: 模型行出现（id / effort / vision / window 四列）
        ax: { has: "AXTextField (第 1 行模型 id)" }
      - label: 添加模型后状态行提示有未保存修改
        ax: { has: "有未保存的修改" }

  - name: 填模型 id
    do: typeInNode
    target: { role: "AXTextField", name: "第 1 行模型 id|k3-256k" }
    text: "k3-256k"

  - name: 记下保存前的 config.json 基线（设置面保存走异步 IPC，同一步读盘会抢跑）
    do: record
    as: 保存前配置基线
    file: "env:config.json"
  - name: 保存
    do: click
    target: { name: "^保存$" }
  - name: 保存落盘后核对（changedSince 屏障）
    do: waitForFile
    waitForFile: { path: "env:config.json", changedSince: 保存前配置基线 }
    timeoutMs: 15000
    expect:
      - label: 保存成功（状态行给出「已保存」；MUST NOT 声称已生效）
        ax: { has: /已保存/ }
      - label: 文件落盘：条目带 preset（动态 provider 契约）
        file: { path: "env:config.json", has: '"preset": "kimi"' }
      - label: 文件落盘：条目 id 在
        file: { path: "env:config.json", has: '"kimi-work"' }
      - label: 文件落盘：模型清单在（模型 id 落进了文件）
        file: { path: "env:config.json", has: '"k3-256k"' }
      - label: 第一个 provider 同一笔被写为当前使用（顶掉原来的 mock）
        file: { path: "env:config.json", has: '"provider": "kimi-work"' }
      - shot: 02-已添加并保存

  - name: 重复 id 被拒（后端在锁内核对，前端只回填错误）
    do: record
    as: after-save
    file: "env:config.json"
  - name: 打开添加表单并填一个已存在的 id
    do: click
    target: { name: "^\\+ 添加 provider$" }
  - name: 填重复 id
    do: typeInNode
    target: { role: "AXTextField", name: "provider id|kimi-work" }
    text: "kimi-work"
  - name: 确认添加后保存
    do: click
    target: { name: "^添加$" }
  - name: 保存被拒
    do: click
    target: { name: "^保存$" }
    expect:
      - label: 错误回填到被拒那条新增自己的 id 输入（id 已存在）
        ax: { has: "已存在" }
      - label: 状态行显示需要修正
        ax: { has: /需要修正/ }
  # 设置面保存以 `void save(false)` 触发，DOM 事件不等待 IPC 往返；拒绝路径也没有可等待的正向
  # 落盘事实，给 1500ms 缺席窗口再判盘，兜住迟到的错误写盘（README「保存后的磁盘断言」第 4 条）。
  - name: 拒绝后核对磁盘（1500ms 缺席窗口）
    do: sleep
    ms: 1500
    expect:
      - label: config.json 字节与 mtime 均不变（拒绝发生在写盘之前；sha256 + mtime 双判）
        file: { path: "env:config.json", unchangedSince: after-save, mtimeUnchangedSince: after-save }
      - shot: 03-重复-id-被拒

  - name: 收拾被拒的那条草稿新增（它还留在列表里，危险区可以删）
    do: click
    target: { name: "^删除…$" }
    expect:
      - label: 删除确认就地展开（同一屏，不是二级 modal）
        ax: { has: "删除 provider「kimi-work」？" }
      - label: 删除确认说明它是草稿动作
        ax: { has: "删除是草稿动作" }
  - name: 确认删除这条被拒的草稿新增（= 撤销这次添加）
    do: click
    target: { name: "^删除$" }
    expect:
      # P1-1 r2 的现场：同 id 两条草稿里，删除计划按**草稿下标**选靶子。若误删了已保存那条，
      # 草稿会变脏（列表少一行、状态行变「有未保存的修改」），这几条判据都会红。
      - label: 撤销后草稿回到干净态（没有未保存的修改 → 保存钮不可点，不会写出误删）
        ax: { has: "没有未保存的修改" }
      - label: 已保存的 kimi-work 仍在列表里（没被误删）
        ax: { has: "kimi-work，Kimi" }
      - label: 撤销从未落盘的新增项不写盘
        file: { path: "env:config.json", unchangedSince: after-save }

  - name: 删除当前使用项且它是最后一个 provider——保护文案在位
    do: click
    target: { name: "^删除…$" }
    expect:
      - label: 删除确认就地展开（同一屏，不是二级 modal）
        ax: { has: "删除 provider「kimi-work」？" }
      - label: 说明它是最后一个 provider
        ax: { has: "这是最后一个 provider" }
      - label: 写出后果：删后没有 provider、发送被挡下
        ax: { has: "删除后将没有 provider，发送消息会被挡下" }
      - shot: 04-删除保护-最后一个

  - name: 取消删除（草稿不变）
    do: click
    target: { name: "^取消$" }
    expect:
      - label: 回到编辑表单
        ax: { has: "API Key" }

  - name: 确认删除并保存
    do: click
    target: { name: "^删除…$" }
  - name: 点删除实底钮
    do: click
    target: { name: "^删除$" }
  - name: 保存删除
    do: click
    target: { name: "^保存$" }
  - name: 保存删除后核对（changedSince 屏障 = 上一笔成功保存的基线）
    do: waitForFile
    waitForFile: { path: "env:config.json", changedSince: after-save }
    timeoutMs: 15000
    expect:
      - label: 删到零后回到空态（不渲染空表单骨架）
        ax: { has: "还没有 provider" }
      - label: 空态主按钮在位
        ax: { has: "添加第一个 provider" }
      - label: 用户条目被清空（不留下被删的 id）
        file: { path: "env:config.json", not: '"kimi-work"' }
      - label: 当前使用键被删除（不留悬空 id）
        file: { path: "env:config.json", not: '"provider":' }
      - label: 保留的 mock 条目不被设置面删除（它不是用户条目）
        file: { path: "env:config.json", has: '"preset": "mock"' }
      - shot: 05-删到空清单
---

# 250-settings-panel-provider-crud —— 设置面板的 provider 增删改与删除保护（单场景）

## 本场景在验什么

change `add-model-automation-settings-oct24` tasks §7.8 的验收面（真机 WKWebView）：

1. **⌘, 打开同一面板**：面板单页两节（模型接入 / 自动化），没有 TAB；空配置（只有保留的
   `mock` 条目）时列表给显式空态，不渲染空表单骨架。
2. **添加 provider 是草稿动作**：id + 预设 → 右列编辑态；点「保存」才写盘，且第一个 provider
   同一笔成为 `harness.provider`（配置里原本显式写着 `provider: "mock"`，mock 不在设置面的
   列表里，因此它算「当前使用项不可用」）。
3. **重复 id 由后端拒绝**：错误按 `path` 回填到那条被拒新增自己的 id 输入
   （`settings_provider_id_duplicate`），文件**逐字节不变**（`unchangedSince` 证明写盘发生在
   校验之后）。
4. **被拒新增可以按草稿身份撤销**：同 id 两条草稿（已保存 + 新增）里点「删除…」，删的必须是
   新增那条 = 撤销这次添加——草稿回到干净态、已保存条目不动、文件不变。这条是 r2 P1-1 的
   真机主链。
5. **删除保护**：最后一个 provider 被删时先给后果（删后没有 provider、发送被挡下），确认后
   才进草稿；保存后用户条目清空、`harness.provider` 键被删除、面板回到空态。

## 入口口径（为什么只验 ⌘,）

菜单「设置…」与 ⌘, 在前端是**同一条命令**（`app.settings-open` 的 toggle）：Rust 菜单点击只
发 `app:menu_command` 的 `settings` 载荷，装配层把它接到同一个 toggle（`src/main.ts` 的
MENU_COMMANDS）。套件没有菜单栏点击动作（README 的动作表里刻意不收），菜单侧的“结构假设
失败降级”由 `src-tauri/src/lib.rs` 的 `add_settings_item` 注释与 stderr 告警承担；真机上手点
菜单属于手感项，归 Alex。

## 已知边界

- 保存中的控件禁用、焦点圈定、ARIA 回填的细粒度形态由视觉场景
  `tests/visual/scenes/m734-settings-panel.spec.ts` 守（chromium 结构层）；本场景只验真机上的
  「打开 / 增 / 拒 / 按草稿身份撤销 / 删保护 / 空态」这条主链。
- 会话命名 / 图片命名的内联目标与视觉资格不在这里验（需要 harness pane 与命名目标引用），
  归视觉场景与设置面单测。
- **判据形态**：`ax.has` / `file.has` 只收单个字符串或 `/…/` 正则；数组形态只有 `waitFor.has`
  支持（它逐项判）。写数组会被 `matcher()` 拼成 `a,b,c` 一个字面串——恒不命中、看着像产品
  缺陷。
- **typeInNode 的目标名**：WKWebView 对**非空**输入框只暴露 `= "值"`、读不到 label，目标名要写
  「注入前（label / 占位）与注入后（值）都能命中」的交替正则。
- **API Key 输入框不进本场景**：它是 `type=password`，注入后 AX 值只剩圆点遮罩（`= "••••"`），
  `typeInNode` 的回读判据永远对不上（2026-10-25 实测：注入本身落地了，回读却报 target-lost）。
  Key 的 patch 形状（`api_key = replace`）归设置面单测，落盘与校验归 Rust 单测；这里只验
  模型清单这条可读通道。
