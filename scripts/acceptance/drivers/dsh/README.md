# DSH 驱动（套件侧适配实现）

把套件的 8 个工具翻译成 DeepSeek Harness 的 computer use 能力（`dsh --profile cua-mcp` 暴露的
`cua_run_code`），并把能力侧的 AX 文本重排成套件能解析的快照格式。**判定层、场景文件、断言零改动**。

DSH 专有的入口与环境变量口径以 [docs/process/harness/dsh.md](../../../../docs/process/harness/dsh.md)
为 canonical；本文件只讲这个驱动自己怎么用、怎么翻译、边界在哪。

## 用法

```bash
LUMIR_CU_BIN="$PWD/scripts/acceptance/drivers/dsh/bin.mjs" \
  node scripts/acceptance/run.mjs --batch core
```

`<命令>` 会被套件以 `<命令> mcp` 拉起，充当 stdio JSON-RPC 的 MCP server（`initialize` /
`notifications/initialized` / `tools/list` / `tools/call`）。

| 环境变量 | 缺省 | 含义 |
|---|---|---|
| `LUMIR_DSH_BIN` | PATH 上的 `dsh`，其次 app 包内路径 | dsh 可执行文件 |
| `LUMIR_DSH_HOME` | 临时目录 | Harness home。**MUST NOT 写 `~/.dsh`**：驱动自己建临时 home 并写 profile manifest |
| `LUMIR_DSH_WORKSPACE` | 临时目录 | 程序工作目录（能力侧 `workspace-write` 的可写根） |
| `LUMIR_DSH_PERMISSION_MODE` | `danger-full-access` | 服务端沙箱档位。缺省取这一档是因为无人值守不能被 approval 卡住 |

驱动**不装插件、不改 DSH profile**：profile manifest 是驱动自己在临时 home 里写的那一份
（`profiles/cua-mcp/package.json`，只选 `@deepseek-ai/dsh-cua-mcp` 一个 bundle）。

## 8 个工具怎么翻译

| 套件工具 | 能力侧 | 备注 |
|---|---|---|
| `list_apps` | `cua.listApps()` | `bundle_id` 取能力侧的 `id`（bundle id；无 bundle id 的进程是 pid 串） |
| `get_app_state` | `app.getWindows()` + `win.getAccessibilityTree({details:true})`（+ `win.getScreenshot()`） | 主窗只认 `AXStandardWindow`；多扇 / 一扇都没有都如实报错（不按面积猜） |
| `press_key` | `app.pressKey(key, modifiers)` | 键名映射见 `keys.mjs`；认不出的名字如实报错 |
| `click` | `win.invoke(id)`（左键单次）/ `win.click(id 或 [px,py], {mouseButton, clickCount})` | `count` 只支持 1–2；坐标先折成全局点再按新截图折回像素 |
| `type_text` | `win.click(id)`（建立焦点）+ `app.typeText(text)` | `clear` 合成 ⌘A + Backspace；`submit` 合成 Return |
| `set_value` | `win.setValue(id, value)` | |
| `scroll` | `win.scroll({x, y, deltaLinesX, deltaLinesY})` | `page` 形态**未实现**（要猜视口高度）；位移由驱动自验 |
| `perform_secondary_action` | `win.listActions(id)` + `win.performAction(id, action)` | 动作名先与元素实际广告的动作对一遍 |

## 快照重排（`ax-render.mjs`）

- **header 合成**：能力侧只给 `AX scope=window offsets=UTF-16 bounds=global-points` 一行；套件要的
  `app` / `pid` / `window_title` / `element_count` / 窗口矩形 / `coords` / `screenshot` 由驱动合成。
- **坐标口径**：能力侧 bounds 是**全局点**（浮点）。`mode=ax` 折成窗口局部点，`mode=full` 折成截图像素
  （按 `截图尺寸 ÷ 窗口矩形` 现算，不写死常数）。
- **合成 index**：能力侧**只有可寻址节点**才有 `[N]`（`AXTreeProjection.swift`：
  `node.index = node.addressable ? indexed.count : nil`）；无 index 的行驱动编合成 index
  （从 `1_000_000` 起），**MUST NOT 当 elementId 用**——对合成 index 发动作一律报错。
- **字段形态**：可访问名走括号 `(label)`（无 title 时用 description）；文本控件（`AXTextField` /
  `AXTextArea` / `AXStaticText`）用 `= "…"`，其余有值的控件用 `Value: …`（`AXRadioButton` 的
  `1` / `0` 翻成 `true` / `false`，套件断言按这个写）；`focused` / `disabled` 渲染成 `(focused)` /
  `(disabled)`；actions 去引号；Swift 字面量转义解掉（套件只解 `\n`）。
- **不搬的字段**：`subrole` / `expanded` / `selected` / `valueWritable` / `selectionWritable` /
  `id` / `selection` / `selectedText` / `placeholder`——上游 dump 没有对应形态，搬过来会改变既有断言的
  解析结果。能力侧的提示行（菜单折叠 / 截断 / 未读子节点）不进节点表，菜单折叠与截断落到 header 的
  `truncated:` 上。

## 已知边界（fidelity 缺口）

1. **不可寻址节点点不了**：合成 index 的节点在能力侧既没有 elementId、**也没有 bounds**（`details:true`
   下 bounds 只随 index 一起给），所以既不能按 id 点也不能按坐标点。实测 Lumir（WKWebView）整棵树
   **517/517 全部可寻址**（每个节点都带 `AXShowMenu` / `AXScrollToVisible`），缺口在本 app 上不触发；
   别的 app（如 Finder 的 `AXStaticText`）会触发。
2. **不合成多窗口目录**：套件 header 的 `- windows: N` 一节驱动不写，因此 `mainWindowPlan` 恒为
   `{pin:null}`；主窗选择改由驱动负责（只认唯一的 `AXStandardWindow`）。套件的钉窗路径因此不触发。
3. **`scroll` 的 `page` 形态未实现**：能力侧只有行式增量，换算成行数要猜视口高度。给 `page` 的步骤
   如实报错（套件的滚轮兜底同样只接 `dy` / `dx`）。
4. **`scroll` 会重读 AX 树**（自验位移需要），因此滚动后套件手头的 index 失效——先重读再动作。
5. **`mode: "image"` 与 `ax_filter` 未实现**：套件当前无调用点，驱动如实报错，不回退成空树。
6. **截图以 PNG 字节返回**（能力侧给 webp，驱动用 `sips` 转 PNG，避免再叠一层有损压缩影响像素断言）；
   套件证据文件名仍沿用 `.jpeg` 后缀，内容是 PNG。
7. **AX 读偶发失败**：实测 `NATIVE_ERROR: Accessibility read node attributes failed with error -25201`
   （同一窗口连续读，失败后重试即成功）。驱动读树一律重试 4 次、间隔 400ms，仍失败则如实报错。
8. **`click` 索引路径的语义**：左键单次走能力侧的**默认动作**（`invoke`，对应套件既有的 AXPress 语义）；
   元素没有默认动作时退到指针点击，并在结果里报 `path: "pointer-fallback"`。`count: 2` 与非左键直接走
   指针点击。
9. **能力侧的树文本不保证逐字节稳定**（实测 Finder 同一窗口连续三次长度 461935 / 461869 / 461936），
   因此 `settle` 的「连续两次正文一致」在某些 app 上会一直不成立——这是能力侧读数的性质，驱动不伪造稳定。

## 自测

```bash
node --test scripts/acceptance/drivers/dsh/dsh.test.mjs
```

（已接入 `scripts/acceptance/check-suite.sh`，本地 `scripts/gate.sh quick` 与 docs CI 共用。）
全部用假 `runProgram`，不起 dsh、不碰真机、不碰 `~/.dsh`。
