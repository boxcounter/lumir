---
id: "55-ui-language-switch"
item: 55
tier: full
title: 界面语言运行期切换：⌘⇧L 切到 en、chrome 文案上屏英文、写回 config.json、设置页界面语言设置项同源切换、重启后首帧即配置语言
fixtures: [ui-language.md]
open: ui-language.md
marker: "界面语言场景"
# 起点把界面语言设成 zh（产品的出厂默认已裁为 en，切换动作必须有起点），
# 顺带验「zh 界面下的文案」这条面（M282 的迁移是纯搬运，zh 侧要逐字不变）。
config: { language: "zh" }
steps:
  - name: 起点：zh 界面（配置文件里 language = zh；modeline 已无语言指示钮）
    do: settle
    expect:
      - label: 隔离 config.json 里是 zh（切换前的起点，后面写回 en 才是「动作生效」）
        file: { path: "env:config.json", has: '"language": "zh"' }
      - label: 树头部入口的悬停提示是中文（长驻 chrome 的 zh 取值）
        ax: { has: "/vault：.+（点击查看全部 vault）/" }
      - label: modeline 右段不再有语言指示钮（slim-chrome-tips-modeline-dec19；旧「语言：zh（点击切换）」钮退场）
        ax: { not: "/AXButton \\(语言：zh（点击切换）\\)/" }
      - shot: 起点-zh

  - name: 建立编辑器焦点（键盘注入的前置；⌘⇧L 是 global 绑定，但注入要落在前台窗口里）
    do: clickEditor
    expect:
      - label: 文档已装载（编辑器里能读到正文）
        editor: { has: "切换语言后这一段必须仍是同一份内容。" }
  - name: 记下磁盘基线
    do: record
    as: 磁盘基线
    file: ui-language.md
    expect: []

  - name: 注入前确保窗口在前台（被遮挡时 KimiCU 自报 occluded，注入可能整批丢键）
    do: focusWindow

  - name: ⌘⇧L 切到 en（命令入口保留：view.language-cycle，D1/D3 裁决 + slim-chrome-tips-modeline-dec19）
    do: key
    key: "cmd+shift+l"
    expect:
      - label: 正向观测（paired positive，REVIEW.md 「读不到当成空」条）：树头部入口的提示已上屏英文
        ax: { has: "/Vaults: .+\\(click to see all vaults\\)/" }
      - label: 负向断言（en 下不残留中文）：树头部入口不再有中文提示
        ax: { not: "/点击查看全部 vault/" }
      - label: modeline 右段只显示总行数的英文列（语法 / 编码 / 语言钮已删）
        ax: { has: "/\\d+ lines/" }
      - label: 负向：modeline 不残留中文行数读数
        ax: { not: "/\\d+ 行/" }
      - shot: 切换-en

  - name: 写回延时（前端不等写回结果，写是异步的）
    do: sleep
    ms: 600
    expect:
      - label: config.json 的 [ui] language 已写回 en（切换即写回）
        file: { path: "env:config.json", has: '"language": "en"' }
      - label: 反向：zh 已被覆盖（不是追加了一份）
        file: { path: "env:config.json", not: '"language": "zh"' }

  - name: 预览装饰随切换换语言（键盘路径：切换后 chrome 与装饰同步）
    do: focusWindow
    expect:
      - label: 编辑器内容未被切换动过（不改写源文件，结尾两条 unchangedSince 的前置）
        editor: { has: "切换语言后这一段必须仍是同一份内容。" }
      - label: 附件未找到的装饰句已是英文（widget 文本在 toDOM 里生成，必须随切换重建）
        ax: { has: "/Attachment not found/" }
      - shot: 装饰-en

  - name: 第二入口：⌘, 打开设置面板（阅读节界面语言设置项）
    do: key
    key: "cmd+,"
  - name: 等设置面板读取完成并可读到界面语言设置项
    do: waitFor
    waitFor:
      has: ["Interface language", "Takes effect immediately and is saved to the config file.", "/AXPopUpButton \\(Interface language\\) Value: English/"]
    timeoutMs: 15000
    expect:
      - label: 设置项在场（当前 en 界面下标签为 Interface language）
        node: { role: AXPopUpButton, name: "Interface language", present: true }
      - label: 设置项当前值是 en（AX 的 Value 是 endonym 选项文本「English」，不是内部码 en）
        ax: { has: "/AXPopUpButton \\(Interface language\\) Value: English/" }
      - shot: 设置-en

  - name: 在设置项里选择另一档「中文」→ 立即切回 zh
    do: click
    target: { role: AXPopUpButton, name: "Interface language" }
  - name: 选择「中文」选项
    do: click
    target: { role: AXMenuItem, name: "中文" }
  - name: 等中文选择落地并完成面板重取（原生菜单 change 在下一拍；弹窗期间背景 inert 不进 AX）
    do: waitFor
    waitFor:
      has: ["界面语言", "Value: 中文"]
    timeoutMs: 15000
    expect:
      - label: 界面立即切回 zh（设置面板标题即时重取为「设置」）
        ax: { has: "/AXHeading \\(设置\\)/" }
      - label: 反向：英文设置面板标题退场
        ax: { not: "/AXHeading \\(Settings\\)/" }
      - label: 设置项当前值是 zh（AX Value 为 endonym「中文」）
        ax: { has: "/AXPopUpButton \\(界面语言\\) Value: 中文/" }
      - label: 面板文案即时重取为中文（设置项标签）
        ax: { has: "界面语言" }
      - label: 面板文案即时重取为中文（反向：英文标签退场）
        ax: { not: "Interface language" }
      - shot: 设置点选-zh

  - name: 写回延时
    do: sleep
    ms: 600
    expect:
      - label: 设置页入口同样写回 config.json
        file: { path: "env:config.json", has: '"language": "zh"' }
      - label: 反向：en 已被覆盖
        file: { path: "env:config.json", not: '"language": "en"' }

  - name: Escape 关闭设置（只切语言不入草稿：关闭不弹放弃确认）
    do: key
    key: escape
    expect:
      - label: 设置面板已关闭（面板专属的关闭钮 / 界面语言 select 都不在场；不能用「界面语言」整树子串——文档标题本身含「界面语言场景」）
        ax: { not: "/AXButton \\(关闭设置（Escape）\\)/" }
      - label: 反向：界面语言设置项也不在场
        ax: { not: "/AXPopUpButton \\(界面语言\\)/" }
      - label: 没有放弃未保存修改的确认框
        ax: { not: "放弃未保存的修改？" }
      - label: 关闭面板不回滚已切换的语言（仍是中文树头部）
        ax: { has: "/vault：.+（点击查看全部 vault）/" }

  - name: 再切一次到 en（给重启闭环留一个非默认的起点）
    do: key
    key: "cmd+shift+l"
    expect:
      - label: 切到 en（树头部英文提示上场）
        ax: { has: "/Vaults: .+\\(click to see all vaults\\)/" }
      - label: modeline 右段英文总行数在场
        ax: { has: "/\\d+ lines/" }

  - name: 收尾：重启实例，断言首帧就是配置语言（持久性闭环）
    do: restart
    expect:
      - label: 重启后首帧即为英文（配置真源 → 首帧语言）
        ax: { has: "/Vaults: .+\\(click to see all vaults\\)/" }
      - label: 反向：首帧不是 zh（不是「重启回落配置之前的档」）
        ax: { not: "/点击查看全部 vault/" }
      - label: modeline 仍无语言指示钮（重启后也不回来）
        ax: { not: "/AXButton \\(语言：zh（点击切换）\\)/" }
      - label: config.json 里仍是 en
        file: { path: "env:config.json", has: '"language": "en"' }
      - shot: 重启-首帧

  - name: 不改写源文件（内存与磁盘逐字节一致）
    do: settle
    expect:
      - label: 磁盘上的文件未变（基线在起点记录）——「不改写源文件」的判据就是它
        file: { path: ui-language.md, unchangedSince: 磁盘基线 }
      - label: 编辑器仍显示同一份内容（正文行在场）
        editor: { has: "切换语言后这一段必须仍是同一份内容。" }

  - name: 回到起点（给后续场景留一个 zh 界面的干净 config）
    do: configWrite
    language: zh
    expect:
      - label: 配置回到 zh
        file: { path: "env:config.json", has: '"language": "zh"' }
---

# 界面语言运行期切换（change ui-language-i18n / M282；入口调整：slim-chrome-tips-modeline-dec19）

## 这个场景验什么

`[ui] language` 从「只写不改」升级为**运行期可切换**（D1/D2/D3 裁决），入口有两个：
命令 `view.language-cycle`（默认 ⌘⇧L）与设置面板「阅读」节的**界面语言设置项**（原生 select，
`zh` / `en` 两档；modeline 的语言指示钮已随 slim-chrome-tips-modeline-dec19 删除，`.modeline-language`
不在 DOM）。两处走同一条切换路径。本场景在真机上走一遍：

1. **起点 zh**：产品默认语言已裁为 `en`，因此切换动作必须有起点——场景的 front-matter
   把 `ui.language` 设成 `zh`（走真实的配置消费点，不是桩）。这一半同时验「zh 侧逐字不变」
   （迁移是纯搬运）。
2. **切换即生效**：⌘⇧L 切到 `en` 后，树头部入口的 `title`/`aria-label`、modeline 的两段、以及
   **预览装饰**（附件未找到的 widget 文本）都要换成英文；同时用 `ax: { not: ... }` 断言 en 下
   **不残留中文**（负向断言配一条正观测，REVIEW.md 「读不到当成空」条）。
3. **切换即写回**：读隔离 `config.json` 断言 `[ui] language` 就是新档，且上一档已被覆盖。
4. **第二入口**：设置面板「阅读」节的界面语言设置项选择 `中文` 切回 `zh`，行为与命令逐项一致
   （同一条实现路径）；面板文案即时按新语言重取；只切语言不入设置草稿，关闭不弹放弃确认。
5. **持久性闭环**：重启实例，首帧（树头部提示 / modeline 英文读数）就是配置里的那一档。
6. **不改写源文件**：结尾一条 `unchangedSince`（磁盘上的文件逐字节不变）。**编辑器侧的
   `unchangedSince` 在本场景不适用**：本场景的文档带一个「附件未找到」的预览 widget，而
   `editor` 通道读的是 AX 文本——widget 的文本随语言合法地变化（实测拿到
   `附件未找到：…` → `Attachment not found: …`），用它判「内容没变」会把产品做对的事判成红。

## 判据为什么这样选（如实登记）

- **语言「生效」怎么判**：真机侧读不到 `documentElement.lang`（属性不进 AX），因此判据是
  **可见文案本身**——树头部入口的提示、modeline 右段的总行数读数、以及预览装饰的文本。
  modeline 的语言指示钮已删除；设置页设置项的标签 / 当前值也是可见文案判据。
- **负向断言必须配对**：`ax: { not: "/点击查看全部 vault/" }` 这类「不残留中文」的断言，
  在同一步里有正向观测（`Vaults: … (click to see all vaults)` 确实上屏）——否则一次
  「AX 读不到」会与「文案没换」表现相同（REVIEW.md 「读不到当成空」条）。
- **⌘⇧L 是含修饰的注入**，套件口径下不回读重试（见 README「已知边界」）：单次注入可能整批
  丢键（REVIEW.md 「键盘注入丢键」条）。**红了先按丢键复跑一次再判产品缺陷**——丢键的表现就是
  树头部提示没变，与本条的第一个断言直接对上。
- **装饰的判据走 AX 而不是编辑器文本**：附件未找到的提示是 CM widget（源码已被替换），
  `data-degraded` 一类属性上屏的路径在 chromium 侧由 `tests/visual/scenes/m282-ui-language.spec.ts`
  断言；真机侧只判「AX 里读到英文提示」。
- **设置页语言设置项的完整判据**（选项 endonym、即时生效、不入草稿、`settings_apply` 无 ui.language、
  写回失败 toast 等）归 `tests/visual/scenes/slim-chrome-tips-modeline-dec19.spec.ts` 的结构断言；
  本场景只走真实设置面板的第二入口并判可见文案与写回。
- **不新增像素基线**：`shot` 是给人看的证据（Alex 抽审），不做逐像素比较，与 44 场景同口径。
- **手感项不下沉**：modeline 右段与设置项控件观感归 Alex，本场景只留截图。

## 首次真机跑与修后状态（2026-12-19）

首次真机跑（lead 执行）6 FAIL，逐条归类：
- 测试 oracle 缺陷 4 条：AX select 的 Value 是 endonym「English」/「中文」（不是内部码 en/zh）；设置弹窗期间背景
  inert 不进 AX，不能断言树头部提示（改为断言面板标题 / 文案重取）；原生菜单 change 在下一拍落地，
  click 菜单项后需 waitFor 再断言；Escape 后 `not 界面语言` 被文档标题「界面语言场景」误匹配（改用面板专属断言）。
- **产品缺陷 1 条**：`not /\d+ 行/` 命中 doc-title 的 doc-meta 行数读数——`sameDocTitleData` 只比数据不比界面语言，
  `editor.refreshPreview()` 后旧语言 DOM 不重建（`src/preview/doc-title.ts`）。已修（把 lang 纳入数据相等判据 +
  m282 断言 + 变异 m24），属 ui-language「运行期语言切换与单一施加点」的预览装饰承载面。
- 剩余 1 条为同一产品缺陷的另一半（同上）。

修正后仅过了静态校验（`node scripts/acceptance/run.mjs --check`），真机复跑待 lead 排期。
