---
id: "119s-toast-stack-two-sticky"
item: 119
tier: full
title: 同一 pane 的两条常驻提示纵向堆叠、互不遮盖（外部修改提示 + 保存冲突提示，按钮都可达）
fixtures: [plain.md]
open: plain.md
marker: "纯文本基线"
steps:
  - name: 制造脏缓冲（内存改动）
    do: type
    text: "TOASTSTACK"
    expect:
      - label: 内存改动已进入缓冲
        editor: { has: "TOASTSTACK" }
  - name: 外部改写磁盘文件（脏缓冲 + 外部修改 ⇒ watch 给常驻提示「检测到外部修改」）
    do: vaultWrite
    file: plain.md
    content: "# 纯文本基线\n\n磁盘被外部改写，用于提示条堆叠场景。\n"
    expect:
      - label: 磁盘已按外部内容改写
        file: { path: plain.md, has: "用于提示条堆叠场景" }
  - name: 等第一条常驻提示出现（外部修改，带「保留我的版本」「重载」两个动作）
    do: waitFor
    waitFor:
      has: ["检测到外部修改"]
    timeoutMs: 15000
    expect:
      - label: 第一条常驻提示上屏
        ax: { has: "检测到外部修改" }
  - name: 保存（CAS 冲突 ⇒ 第二条常驻提示「保存冲突」，带「重新载入」「强制覆盖保存」两个动作）
    do: key
    key: "cmd+s"
  - name: 等第二条常驻提示出现
    do: waitFor
    waitFor:
      has: ["保存冲突"]
    timeoutMs: 15000
    expect:
      - shot: 01-两条常驻提示堆叠
      - label: 两条提示都在场（提示条堆叠，不是后一条替换前一条）
        ax: { has: "检测到外部修改" }
      - label: 第二条在场
        ax: { has: "保存冲突" }
      - label: 先出现的那条的「保留我的版本」整体在后出现那条的「强制覆盖保存」之上（几何：互不遮盖；改前各自绝对定位到同一角落，两条的按钮盒会重叠，此判据判红）
        node:
          role: AXButton
          name: "^保留我的版本$"
          present: true
          bbox: { above: { role: AXButton, name: "^强制覆盖保存$" } }
      - label: 先出现那条的另一个按钮「重载」同样整体在「强制覆盖保存」之上
        node:
          role: AXButton
          name: "^重载"
          present: true
          bbox: { above: { role: AXButton, name: "^强制覆盖保存$" } }
---

# 119s-toast-stack-two-sticky —— 同一 pane 两条常驻提示纵向堆叠、互不遮盖（change propose-toast-stack-dec11）

## 本场景在验什么

Alex 2026-12-11 的现场：同时有多个提示条时它们互相盖住、看不全。改前所有提示条共用同一条
绝对定位规则（`bottom: 14; right: 16`），坐标完全相同，后创建的画在先创建的上面，先出现的常驻提示
（要用户做决定的那种）被藏在下面，按钮点不到。改后每个 pane 右下角有一个堆叠容器，提示条在容器里
纵向排列（新的在最下、旧的向上）。本场景在**真机 WKWebView** 里造出两条常驻提示，断言先出现那条
的两个按钮整体位于后出现那条的按钮之上。合同条款见 `docs/specs/overlay-visibility.md` 的 **O8**。

## 断言口径

- **触发面**：`open: plain.md` → `type` 写入（脏缓冲）→ `vaultWrite` 外部改写同一文件 → watch 命中打开中
  文件且缓冲 dirty ⇒ 常驻提示「检测到外部修改」（`src/save-controller.ts`，规格 `fs-io`）→ ⌘S ⇒ CAS 冲突
  ⇒ 常驻提示「保存冲突」。两条文案不同，不会触发常驻提示的按文案去重，必然同时在场。
- **几何判据用 `node.bbox` 相对关系，不用 `pixel`**：两条提示条的按钮都是带 bbox 的 `AXButton`
 （WKWebView 的 AX 里按钮节点有包围盒；提示条本体的 `AXStaticText` 没有 bbox，见 119 场景「已知
  边界」）。`above` 取整盒语义：节点盒下沿 ≤ 参照盒上沿。堆叠成立时先出现那条整体在上、后出现那条
  整体在下，关系成立；改前两条同角落重叠，按钮盒必有重叠，关系不成立。
- **反向性（写在这里，实跑时由执行方实测）**：把提示条改回各自绝对定位（缺陷形态），本场景的两条
  `bbox: above` 断言必须判红；恢复后判绿。本场景写于无真机时段（只写不跑），首次真机复验时补两次读数。
- **与 119 的关系**：119 判提示条落在发起 pane 的角落（`pixel` 相对取色）。本场景判同 pane 多条的相对
  位置。堆叠不改变单条提示条的位置，119 的采样点与判据不变；首次真机复验时两个场景一起跑。
- **常驻提示不自动消隐**：两条都是常驻型，不受 3.5 秒窗口限制，因此断言不必抢时间窗口。

## 已知边界（如实登记）

- **提示条容器的读屏语义无法在这里判**：容器 `role="status"` 在 WKWebView 的 AX 里是否产出节点未知
  （119 的历史实测：给提示条元素本身加 `role="status"` 没有产出容器节点）。本场景不断言容器节点，
  只断言按钮几何。
- **本场景写于无真机时段，未在真机执行**（只写不跑）。`AXButton` 的名字匹配（`^保留我的版本$`
  等）按 DOM 文案推得，首次真机复验若 AX 名字带额外后缀，按实测改正则。
- **只覆盖两条常驻提示**：合并 `×N`、瞬态上限、分栏各自堆叠由 chromium 场景
  `tests/visual/scenes/toast-stack-dec11.spec.ts` 与单测 `tests/unit/toast-stack.test.ts` 判。

## 环境与副作用

- 合成 vault `/tmp/lumir-m102-acceptance` + 隔离 `XDG_CONFIG_HOME`；外部改写落在验收 vault 的
  `plain.md`（非用户真实 vault）。1420 全程不碰（实例走 `LUMIR_ACCEPTANCE_PORT=1430`）。
