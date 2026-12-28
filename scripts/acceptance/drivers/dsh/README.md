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
| `LUMIR_DSH_HOME` | 临时目录 | 仅接受专用空目录，不得写入个人 `~/.dsh` |
| `LUMIR_DSH_WORKSPACE` | 临时目录 | 程序工作目录（能力侧 `workspace-write` 的可写根） |
| `LUMIR_DSH_PERMISSION_MODE` | `danger-full-access` | 服务端沙箱档位。缺省取这一档是因为无人值守不能被 approval 卡住 |

驱动不装插件、不写 profile 清单。首次配置交给 DSH 随附的 `cua-mcp` 模板。显式指定的 home 必须位于个人配置之外，
使用规范绝对路径、父目录须存在；目标目录可不存在或为空，不能复用已有配置。调用方提供的目录不由驱动删除。

## 会话内驱动（与独立驱动分开）

[会话适配器](session.mjs) 只接受当前宿主授权的 `cua` 对象，不由命令行生成或转发它。
先遵守宿主电脑操作规范，按[套件说明](../../README.md#会话内执行受审场景与现场资格)构建专用副本。
在仓库根的持久会话中，`toolVersion` 取本次宿主版本（不能从旧能力清单抄）；`appPath` 是刚构建的 `.app` 规范路径，
`bundleId` 为其独立标识，`evidenceRoot` 为已存在的主仓 `.local/acceptance` 规范路径。

```js
const { inspectSessionAcceptance, runSessionAcceptance } = await import("./scripts/acceptance/session.mjs");
const { sessionDriver } = await import("./scripts/acceptance/drivers/dsh/session.mjs");
const driver = sessionDriver({ cua, toolVersion, ToolCallError }); // 宿主当前作用域的实际异常类型，不自行构造
const input = { driver, appPath, bundleId, evidenceRoot, id: "07c-external-reload" };
inspect(await inspectSessionAcceptance(input)); // 只读，不启动应用，不等于已获应用授权
// 只有宿主及现场允许且本次没有拒绝、超时或锁屏时，才设置 LUMIR_CU_AGENT=1 并实跑。
// 不指定 LUMIR_CU_BIN。下行是正式执行，保留返回对象；不尝试用旧日志恢复授权。
// const result = await runSessionAcceptance(input);
```

按本次受审场景选择 `id`，见[会话候选及逐项权限](../../README.md#会话内执行受审场景与现场资格)。只观察文档的场景仅暴露状态读取、原件指定次序的文档入口默认动作及核实后的正常退出。启动后恢复标签的场景连打开动作也不暴露。
额外操作互不继承：大纲场景限状态栏按钮及有明确提示时关闭一次；健康检查仅允许展开面板一次。两者没有输入文字、发送或编辑能力。受限的模拟问答仅有一项允许依序操作两个思考折叠头，不得借此点击同名文件、工具行或其他按钮。
图表只按正文中唯一且与受审围栏相符的分组。图片宽度场景只能在两份指定原件间按序往返。注册迁移场景只可展开一次当前库列表，不可选择、移除或增加资料库。动作与退出互斥，不能并发发出两次退出。
长文滚动仅用编辑器默认动作取得焦点，逐键确认状态栏、唯一文档与焦点。首行移出视口后仍须读到合成原件中的完整段落。一次打开的空模拟面板只操作会话内读数，不向真实模型发消息，不更换服务商。
另有两类没有提问的布局检查：开合时只在唯一的空输入区持焦时关闭面板；跨库恢复时只能在一对固定私有目录间往返。后者按定向快捷键展开列表，必须重新确认加载完成和目标行身份。均不开放正文编辑、发送、设置改写或再次申请访问。
提问面板操作限定在本轮合成笔记，按已审顺序向已聚焦的输入区定向键入，精确核对后发出。只有具备停止许可的场景能在指定轮次按一次停止；涉及提问的场景中仅跨库活动可切库，另有上文不提问的布局往返。
只读提问面板只打开一次原文件、展开一次面板，每轮最多在未聚焦时执行一次输入区默认动作。工具行中出现的同名路径按钮不是文件入口。每次键入和发送前重新核对原始正文与状态栏，续问另需核实已冻结的前序记录。正常退出前重核正文、菜单索引和授权，不点击工具行，不代退安装版。
输入前在原始树中核对输入区、可写能力、零选区和同组独立占位。名称常驻，不能据此把纯空白或只有卡片的草稿当空。原值仅接受空串或单个换行；发送前只接受与本轮文本逐字相同的回读，不裁空白、不补发。
跨库场景在唯一的 `vault` 列表下核对当前库与目标库两行。名称后有当前标记、标签数或未打开摘要；按完整库名和行结构识别，不按名称前缀、正文或移除按钮定位。选择器和目标行须能调用默认动作。缺少动作或索引、方向或身份不符时停下，不模拟坐标。候选不代表可共存或已通过。

面板场景正常退出前也要确认面板空闲、输入区没有草稿或卡片。若首次键入前仅缺独立占位，原值为空串或单个换行，且只有主窗，可在收尾时复核一次。前一帧和收尾时都须有独立占位、唯一焦点与相同原值，三次合成正文与行数必须一致；仅在状态栏的文档行数能证明时，核对原始合成笔记才可扣除一个额外的末尾换行。重新确认原件、文件身份与变更时间、授权、窗口、进程、隔离标记和退出菜单后，才请求正常退出并确认进程消失。原结果仍为 `INVALID`，不重试输入。

不另造不同身份副本来证明权限。
同一会话继续使用身份、签名和构建输入仍相符的专用测试包；每个场景的合成库和配置仍须新建。
常规开发中，已授权使用的专用测试版不再逐次请用户同意。每次取得应用对象并不等于每次弹卡：`getCapabilities` 只反映系统能力，`getApp` 仍由宿主核验该应用的有效许可，未获许可时以宿主实际决定为准。使用申请与使用电脑的时间冲突分开处理。

应用选择未成功，一律先停止。不在失败处理、循环、定时任务或另一个场景里自行重新申请，不重新实例化桥、换标识或换驱动。先做独立工作。拒绝、撤销、原因不明、旧记录、外层执行超时或只有一段错误文字，均不能进入重申。

仅限以下情形：原会话、原驱动保留了本次未回应的内存回执，且用户在超时之后，针对这次请求明确表示要重新申请。编排方核实这条新用户指令；程序不能读取对话，普通开发委托和旧授权不等同于这条指令。**不用换会话，也不另加一张项目确认卡。** 此时只用原受审应用和原场景，从正式入口重新检查并申请一次；不得在原失败调用中续跑。

```js
// 仅在上述人工指令到达后另行执行。result 是上次 runSessionAcceptance(input) 实际返回并保留的对象。
const ticket = result.events.find(e => e.operation === "app-access")?.unanswered;
// 仅当 ticket 存在且仍属本次请求。旧文件反序列化的对象、跨适配器传递和伪造字段均无效。
const next = await driver.afterUserRequest(ticket, input, () => runSessionAcceptance(input));
```

回执只关联原请求，不批准访问。新一轮重新核验身份、隔离、互斥与桌面状态，使用新证据目录，不续用旧窗口或重放旧输入。宿主是否弹出授权提示由已有许可决定；再次超时也不自动继续。当前只识别经核对版本的原生工具异常类型、绑定名和精确未回应消息的组合；其他版本或身份不确定时停手核查。

当前宿主不提供可核实的启动时刻，也不能据此假定有操作用户原窗口的许可；本适配器不提供 `installed`，
不能靠传布尔值、命令行暂停或环境变量补足这些条件。若已有用户应用，报告真实缺口而不是要求手动退出。
应用身份、进程和用户可见主窗必须唯一。仅对目标窗口读取与截图，按应用定向键入，
不请求系统输入、主动激活或强制结束应用。遇到意外前台变化、异常弹窗或未保存内容，停止不安全动作，
保留现场并报告。`foregroundChanged: null` 表示无法采样，不能声称后台跑道通过。

会话专用身份是 `dsh-session`，不写入 `dsh` 能力清单。会话行动作的证据不能替代独立驱动版本更新后的能力探针。

## 投递方式与身份

- 动作类工具接受可选 `delivery`（`background` / `foreground`，缺省 `foreground`），回执带 `delivery` 与 `verified`（`type_text` 落地自验与 `scroll` 位移自验为 `true`，其余只能报「已发送」为 `false`）。
- `bin.mjs info` 输出 `{"driver":"dsh","toolVersion":"<dsh --version>"}`：套件据此选能力清单并做漂移门禁。

## 8 个工具怎么翻译

| 套件工具 | 能力侧 | 备注 |
|---|---|---|
| `list_apps` | `cua.listApps()` | `bundle_id` 取能力侧的 `id`（bundle id；无 bundle id 的进程是 pid 串） |
| `get_app_state` | `app.getWindows()` + `win.getAccessibilityTree({details:true})`（+ `win.getScreenshot()`） | 主窗只认 `AXStandardWindow`；多扇 / 一扇都没有都如实报错（不按面积猜） |
| `press_key` | `app.pressKey(key, modifiers)` | 键名映射见 `keys.mjs`；认不出的名字如实报错 |
| `click` | `win.invoke(id)`（左键单次）/ `win.click(id 或 [px,py], {mouseButton, clickCount})` | `count` 只支持 1–2；坐标先折成全局点再按新截图折回像素 |
| `type_text` | 目标已 `(focused)` ⇒ **不点**；未聚焦 ⇒ 点元素 bbox × 窗口可见交集中心（无 bbox 才退回 `win.click(id)`）+ `app.typeText(text)` | `clear` 合成 ⌘A + Backspace；`submit` 合成 Return。不点已聚焦目标是保 `⌘A` 选区、也避免长文整框中心越窗（见「已知边界」13 / 14） |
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
- **动作表过滤**：能力侧给 WKWebView 的**每个**节点都加 `AXShowMenu` / `AXScrollToVisible`，而上游
  dump 里从不出现它们（实测 6773 行：AXButton 只带 `[AXPress]`、AXTextArea 只带 `[AXPress]` 或
  `[AXPress, AXShowWritingTools]`、AXMenuBar 带 `[AXCancel, AXPress, AXPick]`）。驱动丢掉
  `AXShowMenu` / `AXScrollToVisible` / `AXShowDefaultUI` / `AXShowAlternateUI`，其余原样。
- **bbox 口径**：有可见动作的节点给 bbox；`AXScrollArea` / `AXTable` / `AXList` / `AXWindow` 即使
  没有动作也给；`AXMenuBar` / `AXMenu` 只给动作不给 bbox；其余（静态文本 / group / row / cell /
  heading / tab group / web area / application）一律不给——与上游 dump 的实测分布一致。
  仅观察图片回退的会话还保留 `AXImage` 节点实际提供的几何，不合成缺失尺寸，也不赋予点击能力。独立入口不变。
- **焦点只标叶子**：能力侧把整条焦点链（祖先 + 叶子）都标 `focused`，而套件的 `focusedRoleReading`
  要求**恰有一个** focused 节点（上游 dump 也只标叶子）。驱动只保留「没有 focused 后代」的那个。
- **文本字段裁首尾空白**：上游 6773 行 dump 里 value / label / help 没有一处带首尾空白，能力侧原样
  保留（例如工具行徽章的 `"vault_read "` 会让钉行尾的判据恒红）。
- **文本控件有值时不带可访问名**：上游 dump 里空 composer 是 `AXTextArea (问点什么…) @…`、有值时是
  `AXTextArea = "…" @…`，两者从不同时出现（实测 0 行同时带括号名与 `= "…"`）。照搬能力侧的
  「名 + 值」会让钉 `AXTextArea = "…"` 形态的判据恒红（core 批 726 即此）。
- **同值 help 补回**：能力侧对**同值字段去重**（`AXTextFormatter.field` 的 `deduplicate`），于是
  `AXButton` / `AXPopUpButton` / `AXRadioButton` / `AXCheckBox` 上「与可访问名同值」的 help 被吞掉。
  上游 dump 是两者都给（实测 AXButton 4680 行里 4568 行带 help，取值与括号里的可访问名逐字相同），
  套件的就绪门 `hasFiles` 又正是靠 `n.title`（`lib/ax.mjs` 的宽松口径会吃到 `help="…"`）判
  「树里有 .md 行」——不补回就整批卡在「前端未就绪」（2026-12-06 core 批 8 个 INVALID 即此）。
  驱动按**同值**补回，不是凭空造数据；不在名单里的角色（AXGroup / AXStaticText / AXTextArea 等）不补。
- **菜单栏子项不进 dump**：`AXMenuBarItem` 在上游被折叠进 `AXMenuBar` 行，套件因此用 Swift helper
  点菜单；驱动不把它作为独立节点吐出来（也不给它 index）。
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
6. **截图以 JPEG 字节返回**（能力侧给 webp，驱动用 `sips -s format jpeg -s formatOptions 95` 转）。
   为什么不是 PNG：套件 `lib/pixel.mjs` 把截图交给 `sips -s format bmp` 再逐字节解析，而 `sips` 对
   **PNG 源**产出的 BMP 头是 124 字节的 BITMAPV5HEADER（32bpp），`parseBmp` 只认 40 字节的
   BITMAPINFOHEADER ⇒ 像素 / 几何断言会一律抛「BMP 头不是 BITMAPINFOHEADER」（2026-12-06 真机
   跑批实测的 shim 缺陷，已修）。JPEG 源产出 40 字节 / 24bpp。
7. **相邻静态文本不合并（保真所必需，不是缺口）**：驱动**不做**相邻 `AXStaticText` 的合并。
   实测两侧都不合并——2026-12-06 的 DSH 读数里 modeline 左右两段、标题栏「Lumir」与版本号各占一个
   节点；KimiCU 侧同样不合并，证据在**主 checkout** 的
   `<main>/.local/acceptance/2026-12-06/{34-restyle-theme-skeleton,39-titlebar-identity}/`
   （KimiCU 驱动跑的 33 场景；34 的 `ax/01-eink-首屏.txt:252-253` 是两个节点，39 的 dump 也是
   `AXStaticText = "Lumir"` 与 `AXStaticText = "0.22.0"` 两个节点；全 `.local/acceptance/` 里
   `AXStaticText = "Lumir…0.2x"` 零命中）。
   **是场景断言要求合并**（core 批 34 的 modeline、39 的标题栏、96 的 who 行），因此这三条属
   **oracle 陈旧、与驱动无关**（Alex 2026-12-06 裁 (a)）。驱动若为它们合并，会打断
   `metaLineReading` 那类「角色节点 + 紧邻同级时间节点」的结构判据——所以不合并是保真，不是取舍。
8. **AX 读偶发失败**：实测 `NATIVE_ERROR: Accessibility read node attributes failed with error -25201`
   （同一窗口连续读，失败后重试即成功）。驱动读树一律重试 4 次、间隔 400ms，仍失败则如实报错。
   `WINDOW_CHANGED` 是另一档（同次数 / 间隔，但只重试观察步骤），见下节「WINDOW_CHANGED 有界重试」。
9. **驱动不再 `app.activate()`；前台投递由调度层负责**（change background-acceptance-lanes-dec20，取代 2026-12-06 的绕法）：
   此前坐标点击与 `type_text` 的各分支在投递前显式 `app.activate()`，是为绕开「进程定向点击自报 `dispatched: true` 而 DOM 焦点没落地」
   （场景 42 连续 4 次判红）。这是针对某一版本的补丁，工具升级后无从发现它是否还需要。现在的分工：驱动只按 `delivery` 指定方式投递并如实报告
   （回执带 `delivery` 与 `verified`），能力是否可用由探针实测写进 `scripts/acceptance/capabilities/dsh.json`；
   需要指针点击的场景推导进前台跑道，runner 先取得前台再调驱动。2026-12-20 的手工读数（`.local/probes/2026-12-20-cua-background/`）：
   去掉 activate 后 7 个场景（含 42）在被测实例处于前台时全 PASS。**系统指针这条路仍然走不通**（能力侧报
   `FOREGROUND_REQUIRED`），MUST NOT 引入 `useSystemInput`。**后台投递**：`type_text` 需要指针点击才能聚焦（目标未聚焦或给了坐标）时驱动如实拒发。
10. **`click` 索引路径的语义**：左键单次走能力侧的**默认动作**（`invoke`，对应套件既有的 AXPress 语义）；
   元素没有默认动作时退到指针点击，并在结果里报 `path: "pointer-fallback"`。`count: 2` 与非左键直接走
   指针点击。
11. **能力侧的树文本不保证逐字节稳定**（实测 Finder 同一窗口连续三次长度 461935 / 461869 / 461936），
   因此 `settle` 的「连续两次正文一致」在某些 app 上会一直不成立——这是能力侧读数的性质，驱动不伪造稳定。
12. **726 的「恢复后只有一条请求」计数断言与驱动无关（oracle 侧）**：2026-12-06 复跑 726 并补三条正观测——
    「composer 值含 `resume`」与「transcript 出现用户回声 `resume`」当时**两条都 PASS**，但**这批读数已被后续
    同场景跑批覆盖、未留存**（四个证据目录的 `726-*/ax/` 现在都只有 `01-03-恢复会话清单.txt`，
    `grep -c resume` 在所有 726 `steps.md` 里都是 0）⇒ **不再拿它当「shim 无缺陷」的依据**（评审 P2-1）。
    同一断言在**单独跑**时 PASS（`"kind":"llm_request"` 命中 1 行），
    在**整批跑**时 FAIL（命中 7 行）：它的 glob 是 `env:harness/sessions/acc-hybrid/*.jsonl`，
    整批里同目录还有别的场景写下的会话文件，计数被一起算进去。判据要的是「恢复产生的新会话里只有
    一条请求」，写法却数了整个目录——按套件自己的口径应取 mtime 最新一份（README 的 `record` /
    `file` 条）。**本 change 只登记归因，不改断言**（修断言是另一个 change，Alex 2026-12-06 已同意立项）。
    证据：`.local/acceptance/2026-12-06-r8-final-batch/726-harness-skill-hybrid-invocation/steps.md`（r8 整批读数）。
    **探针那批读数已不可核**（见上），不要引用 `ax/02-探针-*` / `ax/03-探针-*`——它们已被覆盖。
13. **`type_text` 三条分支统一 activate + 落地自验**（2026-12-07 返修，独立评审 P1-1）：原先只有坐标分支
    激活，`elementId` 分支只点不激活，而**最常用的「无 index / 无坐标」形态既不点击也不激活**，`ok` 直接取
    能力侧的 `dispatched !== false`——焦点没落到目标时就是**假绿**（`2026-12-06-r6-22pass` 的 07 / 08c：
    目标串出现 0 次、编辑器内容前后逐字节一致，工具却回 `ok: true`）。（当时的做法：三条分支一律先 `app.activate()`；该调用现已移除，落地自验保留），
    并按纪律 ③ 加**落地自验**：注入前后各读一次树，比对目标控件的 value（给了 index 就比那个元素，否则比
    当前 focused 节点；都定位不到时退回整树 `role|value` 指纹），纹丝不动回 `ok: false`。
    **index 分支的聚焦点击按快照的 focused / bbox 分流**（2026-12-10，扫掠 50 / 100 / 866）：目标在
    最近一次快照里已 `(focused)` ⇒ **完全不点**（当时还会 activate，现已移除）（点一下会清掉 `⌘A` 选区，866 的
    查询重置因此变成追加；长文 50 / 100 也免掉越窗中心）；未聚焦 ⇒ 点「元素 bbox × 窗口可见交集」
    中心，落点由驱动按快照的 `globalBounds` + 窗口矩形夹算（纯函数 `landing.mjs:clampPointToWindow`）
    后交给坐标分支，**不再点元素整框中心**——长文 AXTextArea 的框高 = 文档内容总高，整框中心可落到
    窗口外（场景 50 中心 y≈1362、场景 100 顶边 -1503 中心 y≈-158），能力侧报
    `Point is outside the selected window`。没有 bbox 时才退回 `win.click(elementId)`（旧行为）。
    结果行带 `focus` 字段（`already-focused` / `clamped-point` / `element-center` / `point` /
    `current-focus`）供证据复盘。取 `before` 的时机
    在点击与 `clear` 之后、`typeText` 之前（否则 `clear` 会把「没注入」伪装成「有变化」）；`after` 在
    `typeText` 之后、**`submit` 的 Return 之前**（否则「提交即清空」的目标上 before/after 都是空串 ⇒ 假红）。
    判据本体在 `landing.mjs`（纯函数），程序用 `toString()` 嵌同一份源码；**focused 链取叶子**（能力侧把
    祖先也标 focused，取文档序第一个会拿到最外层祖先 ⇒ 恒判未落地）；目标行没有 value 形态时回 `null`
    落到**目标子树**指纹，不拿整行余串。**整树指纹只是 best-effort 兜底**（只在目标行根本定位不到时用），
    **不当作「落地」的证明**——别的节点 value 变了它也会算落地。
    **副作用**：与 `scroll` 一样，`type_text` 现在会重读 AX 树 ⇒ 调用后套件手头的 index 失效；紧接着的
    `click {index}` / `set_value` / `perform_secondary_action` 会撞 `elementId is absent from the selected
    snapshot` → 驱动映射成套件 `isStaleIndexError` 认的措辞 → 套件**重读重试**（上限 3），即退化成重试而非静默失败。
14. **`type_text {index}` / `count: 2` / 非左键的指针路径与坐标路径共享同一进程定向投递机制**（评审 INFO-2）：
    core 批对 `count: 2` 与非左键**零覆盖**，这两条路径的焦点落地行为没有真机证据；`type_text {index}`
    已随 P1-1 统一 activate，并自 2026-12-10 起按 focused 跳过点击、否则点可见交集（见上条），但
    `count: 2` / 非左键的 element-id 指针路径**没有**加 activate（改了会动到既有 PASS 场景的语义），
    登记为已知边界。
15. **`press_key` 按 US 物理键码投递（含 `$` = shift+4），运行时输入源须为 ABC / US 且不在中文输入态**：
    能力侧键码表（`KeyboardInput.keyCode`）只有 US 布局物理键的字面量，没有 `$` 这类需要 Shift 的字符；
    驱动在 `keys.mjs` 把 `$` 映射成 `key: "4", modifiers: ["shift"]`（场景文件保持 `$`，不写 `shift+4`）。
    布局不符时 shift+4 可能产出别的字符（中文输入法处于中文态时字母键本就进预编辑，这条只是多了一个
    依赖布局的字符）。兜底：`do: keys` 的可打印字面做回读（布局不符如实判红）；`do: key` 单发没有回读，
    靠后续行为断言兜（261 的「盲键 `$`」由紧随的 widget 断言兜住，真机 PASS）。

16. **index 语义 = 信任 AX focused 叶子：已聚焦目标不再点击**（2026-12-10，评审 P3-4）：`type_text {index}`
    在最近一次快照里目标带 `(focused)` 时**不点**；未聚焦时才点「元素 bbox ×
    窗口可见交集」中心。与 KimiCU（一律点 bbox 中心）的语义差异：AX `(focused)` 与实际键盘投递
    可能背离（M500 的 82/83/85；13-toc 里 focused 跟 `aria-activedescendant` 走），背离时重试注入会
    落进实际焦点所在的元素——落地自验 / 场景回读仍会判红，不会假绿；但原先靠「重试带 index 再点
    一次」救 post-menu 窗口级焦点丢失（M456）的兜底退化成不点。当前没有在役 post-menu
    消费者（README 的 `typeInNode` 条），影响面暂时为零；将来若有，需要驱动层显式重试点击或另开
    通道。
17. **「可见交集」按窗口矩形算，不是编辑器滚动视口**（2026-12-10，评审 P2-1 / P3-4）：`clampPointToWindow`
    取元素 bbox 与窗口矩形的交集中心；元素部分可见且交集的中心理论上可能落在标题栏 / 标签栏 /
    modeline 那一条（本 app 的 chrome 约上 42pt / 下 25pt）。需要精确落点时仍用 `clickEditor`
    的 `dx/dy` 标定，不要把这条当成「一定点进编辑器」。**完全无交集时回 null**：驱动退回
    `win.click(elementId)`，由能力侧如实报 `Point is outside the selected window`、不投递任何
    输入，**不盲点窗口边缘**。

## WINDOW_CHANGED 有界重试（2026-12-07）

`WINDOW_CHANGED`（`Window moved or resized during capture; observe again`）表示这一次观察作废、要求重新观察。
驱动对它加一档有界重试，**与 AX 读 `-25201` 同档：外层 4 次 × 400ms**（第 4 次失败即原样抛出，不包装）。
判据本体是 `retry.mjs` 的 `retryWindowChanged`（纯函数；程序里用 `toString()` 嵌同一份源码，单测直接跑行为，
不另写文本形状的判据）。来历：2026-12-07 core 批场景 159 在 67/99 处被 `get_app_state` 截图阶段的瞬时
`WINDOW_CHANGED` 打断，单跑复验 99/99 PASS（`.local/acceptance/2026-12-07-stale-oracles/report.md` §4.2）。

**重试上限要说准（不是字面上的 4 次读树）**：`RETRY_READ` 读树自身还有内层 4 次 × 400ms（任何错误都重试），
而 `get_app_state` / `type_text` / `scroll` 又把读树包在外层重试的观察单元里。当 **AX 读阶段**抛
`WINDOW_CHANGED` 时，最坏是外层 4 × 内层 4 = **16 次读树、19 次 400ms 等待（约 7.6s）**；截图 / 窗口解析
阶段的 `WINDOW_CHANGED` 只走外层 4 次。两者都远低于程序超时（`driver.mjs:43`：state / type_text 50s、
其余 25s），因此上限有界、可接受；本 fix 不重构读树的既有重试档（那会把 `-25201` 的现有防线一起动到）。

**只重试「投递前」的观察步骤，绝不重放输入**。逐项：

| 工具 | 重试的操作（观察） | 不重试的操作（输入） | 为什么 |
|---|---|---|---|
| `get_app_state` | 整个观察单元：`getApp` / `getWindows` / `getAccessibilityTree` / `getScreenshot` | —（无输入） | 整单元重试保证窗口矩形 / 树 / 截图来自同一次观察，不拿旧 bounds 配新截图 |
| `click`（坐标） | 窗口重新解析 + 新截图 + 像素换算 | `win.click([px,py])` | 截图在投递前；重试点击等于点两次 |
| `click`（索引） | 窗口重新解析 | `win.invoke` / `win.click(elementId)` | 同上；索引路径不需要截图 |
| `type_text`（坐标） | 窗口重新解析 + 新截图 + 像素换算 | `app.activate` / 聚焦点击 / `pressKey` / `typeText` | 同上 |
| `type_text`（索引 / 无 index） | 窗口重新解析 | 聚焦点击 / `pressKey` / `typeText` | 同上；无 index 形态不需要截图 |
| `scroll` | before 指纹读树 + 窗口重新解析 + 新截图 | `win.scroll(...)` | 投递前的观察；滚两次不是滚一次 |
| `set_value` | 窗口重新解析 | `win.setValue` | 输入不重试 |
| `perform_secondary_action` | 窗口重新解析 + `win.listActions` | `win.performAction` | 前者是观察，后者是输入 |
| `press_key` / `list_apps` | 不涉及窗口观察 | 全部 | 键盘在应用级；没有可重试的观察步骤 |

补充口径：

- **驱动层：输入调用抛 `WINDOW_CHANGED` 时原样上抛**，不映射成套件可重试的「no action was sent」族：
  cua 文档说该错误在输入前返回，但驱动侧没法证明「一次都没发出去」；误判会把重试变成两次点击。
  宁可让场景判 FAIL，驱动自己绝不重放。
- **端到端不重放成立**：trunk 套件 `scripts/acceptance/lib/execute.mjs` 的 `clickWithRetry` 已收窄为只对
  harness-agnostic 的「动作未发送」族（`isStaleIndexError`：`AX target index` + `no action was sent`）重读再点，
  其余错误（含 `WINDOW_CHANGED`、通用错误）原样上抛；而 `clickWithRetry` 只服务坐标点击，坐标点击从不产出
  「no action was sent」族，因此驱动按本口径拒发的坐标点击 `WINDOW_CHANGED` 会原样判 FAIL，不会被重放成
  第 2 / 第 3 次点击。
- `type_text` 落地自验 / `scroll` 位移自验在输入**之后**读树，沿用读树那档 4 次重试——只读，不重放输入。
- 重试次数与间隔写死在 `retry.mjs`；改口径时同步改本节与 `dsh.test.mjs` 的「WINDOW_CHANGED 有界重试」用例组
  （含逐输入点的「输入不重放」行为用例与匹配宽度用例）。

## 自测

```bash
node --test scripts/acceptance/drivers/dsh/dsh.test.mjs
```

（已接入 `scripts/acceptance/check-suite.sh`，本地 `scripts/gate.sh quick` 与 docs CI 共用。）
全部用假 `runProgram`，不起 dsh、不碰真机、不碰 `~/.dsh`。
