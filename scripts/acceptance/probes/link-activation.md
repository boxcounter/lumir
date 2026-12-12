# 链接激活的真机探针（change align-link-activation-dec11）

**状态：待真机时段，均未执行。** 这几项只有真实 WKWebView 看得见（chromium 视觉门禁与 AX 树读不到光标形状、
按压期重绘与 Tab 顺序的系统设置），change 的 tasks 0.1 / 0.2 / 5.2 因此标「待真机时段」。结论出来后写回
change 的 design.md §1 / §3，并在 tasks 里勾选；没有跑过的项不得勾。

## P1 按住 ⌘ 时光标变箭头的成因（tasks 0.1）

- 脚本：`node scripts/acceptance/probe-link-cursor.mjs --x <x> --y <y>`（见脚本头部）。把光标放在编辑器外链
  的显示文本上，截「不按 / 按 ⌘ / 松开」三态的含光标截图。
- 判读：三张图里光标形状。若按 ⌘ 变箭头、松开恢复手形 → 是 WebKit 原生在修饰键变化时重置光标
  （候选修法：keydown / keyup 里对链接元素做一次无副作用的 `cursor` 重写以触发重新选择；也可能无法从页面侧修）。
  若按 ⌘ 时手形不变 → Alex 当时的观察另有成因（如点击后选区进入源码、链接失去装饰），回到 dogfood 现场复现。
- 判定归属：光标形状不进 AX，归 Alex 手感复核；本脚本的哈希只说明「按 ⌘ 前后含光标图是否不同」。
- 修法落点：`src/modifier-state.ts`（目前只镜像 ⌃；若需要 ⌘ 的属性或重写动作，由本探针的结论决定，
  **没有结论前不加没有消费者的状态**）与 `src/preview/theme.ts` 的链接规则。

## P2 vault 外只读文档内部链接无手形（tasks 5.2）

- 做法：⌘P 用绝对路径打开 vault 外的合成 md（含 `[[某笔记]]` / `[本地](note.md)` / `[站点](https://example.invalid/a)`），
  对三者各移一次光标并截含光标图（同 P1 的 `--x/--y` 换坐标，三张图分别 `--label`）。
- 判据：前两者是 I 形文本光标（不是手形），第三者是手形；链接色与尾标三者都在。
- 机器侧已钉：chromium 计算 `cursor`（activatable-link-menu-dec11 场景「vault 外只读文档」）；本项只补 WKWebView 的真实显示。

## P3 普通点击外链时 WKWebView 是否零闪烁（tasks 0.2）

- 背景：普通点击外链走「mousedown 放光标（显露判据取按压快照）→ mouseup 恢复按下前选区并弹菜单」。
  chromium 里同一任务内完成、没有中间帧；WKWebView 的合成时机未验证。
- 做法：用套件的 `editorWitness` 探针（README「编辑器文档见证探针」）记事务序，场景里 `click` 外链（`{x,y}` 窗口局部坐标，
  落在渲染态链接中心），同时录屏逐帧（`screencapture -v`）。判据：事务序里出现
  `select.pointer`（按下）→ 选区恢复（抬起）两拍；录屏逐帧里**没有任何一帧**出现链接源码 `](https://`。
- 若有闪烁：备选是 mousedown 在 `↗︎` 链接上 `preventDefault` 并自行判拖拽（代价：从链接上开始的原生拖选要自己实现），
  两案的拖选回归面记入 design.md §1。

## P4 harness 外链的 Tab 可达（tasks 2.1 / 5.2）

- 机器侧已钉：外链锚 `tabindex="0"`（视觉场景 harness 一条）；真机补的是「系统 Tab 到链接」设置关闭时，
  焦点 `Tab` 真的能落到锚上。做法：真机打开 harness、让回复含外链，焦点在 composer 里连按 `Tab`（AX 的 focused 读数
  `ax: { focused: ... }`），Enter 弹菜单、Esc 回到该链接，composer 草稿不变。
- 这一项可以写成套件场景（`152m`，在 152 的 mock 回答之上加 Tab/Enter/Esc 序列）；真机时段到了再补，
  本批不写没有跑过的真机场景断言。
