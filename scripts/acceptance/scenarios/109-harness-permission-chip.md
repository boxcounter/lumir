---
id: "109-harness-permission-chip"
item: 109
tier: full
title: 档位与沙箱 chip：读数 / 两组浮层（全名 + 一行释义）/ 选择写回 vault 策略文件 / 切到完全放开与关闭沙箱先过确认框（change replace-permission-modes-with-review-tiers-dec12 取代 M414 的权限 chip）
open: harness-note.md
marker: "HNL-ALPHA"
config:
  harness:
    provider: mock
    fixture: "$fixtures/harness-mock-basic.json"
steps:
  - name: ⌘⇧A 打开 harness pane（旁侧分栏）
    do: keys
    keys: ["cmd+shift+a"]
    expect:
      - label: harness 以旁侧 pane 出现（D368 分隔条在位）
        ax: { has: "分隔条" }
      - label: pane 里的面板在位
        ax: { has: "/AXButton \\(发送\\)/" }
      - label: 档位 chip 在场——读屏名 = D1261 + D1262（出厂档：审查代批 + 严格沙箱）
        ax: { has: "审批档位：审查代批（点击切换）· 越界动作由审查模型判断，必要时问你 · 沙箱：严格" }
      - label: 策略文件还不存在（只读控件展示出厂缺省，没有凭空落盘）
        file: { path: ".lumir/permissions.json", exists: false }
      - shot: 01-档位chip-出厂档

  - name: 点档位 chip 展开浮层（chip 带 aria-haspopup → WKWebView 映射 AXPopUpButton，target 不锁 role）
    do: click
    target: { name: "^审批档位：" }
    expect:
      - label: 「审批」组三档全名在场（D1266–D1268）
        ax: { has: "审查代批" }
      - label: 逐个问我在场
        ax: { has: "逐个问我" }
      - label: 完全放开在场
        ax: { has: "完全放开" }
      - label: 「沙箱」组三级全名在场（D1258–D1260）——严格 / 宽松 / 关闭
        ax: { has: "/AXMenuItem[^\\n]*宽松/" }
      - label: 逐个问我的释义在场（D1270）
        ax: { has: "越界动作都先问你" }
      - label: 完全放开的释义在场（D1271）
        ax: { has: "越界动作直接执行，不审不问" }
      - label: 沙箱严格档释义在场（D1272）
        ax: { has: "写到别处要提权" }
      - label: 沙箱宽松档释义在场（D1273）
        ax: { has: "写盘不限" }
      - label: 沙箱关闭档释义在场（D1274）
        ax: { has: "隐私不保证" }
      - label: 展开浮层不改 chip 的读数
        ax: { has: "审批档位：审查代批（点击切换）" }
      - shot: 02-两组浮层-全名与释义

  - name: 点「逐个问我」（浮层项 role=menuitemradio，target 只给裸正则源 name）
    do: click
    target: { role: AXMenuItem, name: "^逐个问我" }

  - name: 等 chip 读数翻成「逐个问我」档（选择先行，写回随后）
    do: waitFor
    waitFor:
      has: ["审批档位：逐个问我（点击切换）"]
    timeoutMs: 15000
    expect:
      - label: 读屏名随档翻转（chip 面短名「问我」的判据在 DOM 层，见断言口径）
        ax: { has: "审批档位：逐个问我（点击切换）· 越界动作都先问你 · 沙箱：严格" }
      - label: 浮层不自动关（M373 口径：关闭只走 chip 再点 / 浮层外点击 / Esc）
        ax: { has: "写盘不限" }
      - label: 没有弹确认框（逐个问我不是危险切换）
        ax: { not: "确定吗？" }
      - label: 写回落盘——vault 策略文件的 tier 已是 ask（Lumir 直接写，不出批准卡；文件原先不存在，由控件新建）
        file: { path: ".lumir/permissions.json", has: "/\"tier\":\\s*\"ask\"/" }
      - shot: 03-选后-逐个问我

  - name: 点「宽松」（沙箱级别与档位相互独立：只改 sandbox，档位保持）
    do: click
    target: { role: AXMenuItem, name: "^宽松" }

  - name: 等读屏名带上沙箱级别
    do: waitFor
    waitFor:
      has: ["· 沙箱：宽松"]
    timeoutMs: 15000
    expect:
      - label: 档位没被沙箱切换带走
        ax: { has: "审批档位：逐个问我（点击切换）" }
      - label: 策略文件同时有 tier=ask 与 sandbox=permissive（两个独立设置，写入互不覆盖）
        file: { path: ".lumir/permissions.json", has: "/\"sandbox\":\\s*\"permissive\"/" }
      - label: 档位仍是 ask
        file: { path: ".lumir/permissions.json", has: "/\"tier\":\\s*\"ask\"/" }
      - shot: 04-宽松沙箱

  - name: 点「关闭」沙箱——先弹确认框（默认焦点在「取消」）
    do: click
    target: { role: AXMenuItem, name: "^关闭" }
    expect:
      - label: 确认框写明后果（design §2 原文）
        ax: { has: "关闭沙箱后，命令能读到 deny 路径和其他 vault，隐私不保证。确定吗？" }
      - label: 确认之前策略文件的 sandbox 仍是 permissive（没有写 off）
        file: { path: ".lumir/permissions.json", not: "/\"sandbox\":\\s*\"off\"/" }
      - shot: 05-关闭沙箱确认框

  - name: 点「取消」
    do: click
    target: { role: AXButton, name: "^取消$" }
    expect:
      - label: 取消后读屏名不变（沙箱仍是宽松）
        ax: { has: "· 沙箱：宽松" }
      - label: 策略文件仍无 off
        file: { path: ".lumir/permissions.json", not: "/\"sandbox\":\\s*\"off\"/" }
      - label: 浮层仍开（确认框期间浮层不被焦点转移收起）
        ax: { has: "写盘不限" }

  - name: 再点「关闭」并确认
    do: click
    target: { role: AXMenuItem, name: "^关闭" }
  - name: 点确认钮「关闭沙箱」
    do: click
    target: { role: AXButton, name: "^关闭沙箱$" }

  - name: 等读屏名翻成沙箱关闭
    do: waitFor
    waitFor:
      has: ["· 沙箱：关闭"]
    timeoutMs: 15000
    expect:
      - label: 策略文件的 sandbox 已是 off（只有人在控件上确认才会写 off）
        file: { path: ".lumir/permissions.json", has: "/\"sandbox\":\\s*\"off\"/" }
      - label: 沙箱关闭常驻提示出现（D1247，随状态重取）
        ax: { has: "沙箱已关闭：命令能读到 deny 路径，隐私不保证" }
      - shot: 06-沙箱关闭

  - name: 点「完全放开」——先弹确认框，取消
    do: click
    target: { role: AXMenuItem, name: "^完全放开" }
    expect:
      - label: 确认框写明后果（design §2 原文）
        ax: { has: "完全放开后，必审命令、提权写入与删除都将直接执行，不经审查也不问你。确定吗？" }
      - label: 确认之前档位仍是 ask
        file: { path: ".lumir/permissions.json", not: "/\"tier\":\\s*\"full\"/" }
  - name: 点「取消」
    do: click
    target: { role: AXButton, name: "^取消$" }
    expect:
      - label: 取消后档位不变
        ax: { has: "审批档位：逐个问我（点击切换）" }
      - label: 策略文件仍无 full
        file: { path: ".lumir/permissions.json", not: "/\"tier\":\\s*\"full\"/" }

  - name: 再点档位 chip 收起浮层（关闭路径之一：chip 再点）
    do: click
    target: { name: "^审批档位：" }

  - name: 等浮层收起（沙箱「宽松」释义句离场 = 浮层不再暴露）
    do: waitFor
    waitFor:
      not: ["写盘不限"]
    timeoutMs: 15000
    expect:
      - label: 浮层收起后 chip 读数不变（收起不改档位与级别）
        ax: { has: "审批档位：逐个问我（点击切换）" }
      - shot: 07-浮层收起
---

# 109-harness-permission-chip —— 档位与沙箱 chip 的读数、两组浮层与策略文件写回

## 本场景在验什么

change `replace-permission-modes-with-review-tiers-dec12`（design §2）的控件：composer 控制行第三位的
chip（`src/harness-panel.ts` 的 `.lumir-hp-perm`，类名沿用 M414 的权限 chip）取代旧三档权限 chip：

1. **chip 面 = 档位短名**（D1255–D1257：审查 / 问我 / 放开）+ 沙箱不是严格时的级别标记（「· 宽松」；
   「· 无沙箱」醒目色）。可访问名取 D1261 + D1262：档位全名 + 该档释义 + 沙箱级别全名。
2. **浮层分「审批」「沙箱」两组**，每项全名 + 一行释义（D1266–D1274）。
3. **选择写回 vault 策略文件**（`<vault>/.lumir/permissions.json`，Lumir 进程直接写，用户本人的动作，
   不出批准卡；文件不存在时新建）。档位与沙箱级别相互独立：先改档位再改沙箱，两个字段都在文件里。
4. **切到完全放开、切到沙箱关闭先弹确认框**，默认焦点「取消」；取消不写文件。

## 断言口径

- **chip 与浮层项的 AX role 都不锁定**：chip 带 `aria-haspopup="menu"`，WKWebView 把它映射成
  `AXPopUpButton`，点击 target 只给裸正则源 `name`。
- **「chip 面是短名 / 标记」不在本场景判**：chip 的 AX 名取 `aria-label`，可见的短名与「· 宽松」标记
  落在子文本上——AX 面区分不了。DOM 层判据在 `tests/visual/scenes/m347-harness-composer.spec.ts`
  （`.lumir-hp-perm-name` / `.lumir-hp-perm-mark` 的文本与计算色）。
- **策略文件的判据用正则**：写回的 JSON 排版由后端决定，`has` 写 `/"tier":\s*"ask"/` 与排版无关。
  带 `not` 的判据（确认前 / 取消后没有 `off` / `full`）在写回前先有「文件存在」的正向屏障（上一步的
  `has`），避免在「文件不存在」上空过。
- **确认钮点名**：确认框的确认钮文字是 D1279「关闭沙箱」/ D1268「完全放开」，取消钮是 D136「取消」。

## 环境与副作用

- 写 `/tmp/lumir-m102-acceptance/.lumir/permissions.json`（合成验收 vault，`resetVault` 下一场景清空）；
  不发消息、零 mock 往返、零 cli 执行；真实 vault 与 `~/.config/lumir` 全程不读写；1420 不碰。
