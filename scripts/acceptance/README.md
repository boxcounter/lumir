# 真机验收套件（scripts/acceptance）

把 backlog「待真机验收」里的**行为判定**下沉成 agent 可执行、可复现的制品。设计依据与裁决点见
[docs/process/real-machine-acceptance.md](../../docs/process/real-machine-acceptance.md)。

## 一条命令跑完

```bash
node scripts/acceptance/run.mjs              # 全部场景（= --batch full）
node scripts/acceptance/run.mjs --batch core # 核心批：每批合并后、Alex 验收前跑这一档
node scripts/acceptance/run.mjs 01 08        # 按筛选词跑：精确 id → item 项号 → id 前缀（见下）
node scripts/acceptance/run.mjs --list       # 列出场景（配合 --batch 与筛选词看会跑哪几条）
node scripts/acceptance/run.mjs --check      # 静态校验场景（不真机，秒级；挡 key 拼错/断言形态错）
node scripts/acceptance/run.mjs --keep-app   # 跑完保留 app，人工接手看现场
node scripts/acceptance/run.mjs --pause-installed …  # 先按请求暂停安装版（opt-in，见下节）
```

### 壳层滚动边界探针（change fix-editor-overscroll-shell-nov30）

用于「内容 pane 越界滚动是否抬高 modeline」的根因定位与回归。判据分两层，互不替代。

#### 页面滚动链读数（dev-only，只读）

只在验收实例注入（`LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_SCROLL_PROBE=1`），端点
`/__lumir-scroll-probe`；采集 root / `body` / `#app` / `.app-shell` / `.modeline` / pane 链 /
`.cm-scroller` 的 `scrollTop` / `scrollHeight` / `clientHeight` / rect 与 `overflow` /
`overscroll-behavior` 计算值。`driver/scroll-probe-driver.mjs` 另记录最近 40 条**白名单结构** wheel
事件：target 与 `composedPath()` 上每一级只保留 tag / role / 白名单结构 class token / 滚动量 /
overflow / overscroll / position；**不含 DOM id、文本、原始 SVG id 或任意 class**。`className` 只
保留结构 class（如 `cm-scroller` / `lumir-qo-list` / `lumir-hp-transcript`），不是通用 class 快照。
`lib/scroll-probe.mjs` 的快照带 `wheelEvents`。它用来回答「事件到了
哪一层、哪一层的可滚动范围是 0」，不能替代像素判据。用法与退出码以
`node scripts/acceptance/probe-scroll-boundary.mjs --help` 为准；归因只给提示（root-overflow /
shell-displacement / viewport-rubber-band / drift-unclassified / no-displacement），
WKWebView 回弹是否成立仍以手势保持期像素为准，Chromium / DOM 结果不能替代。

#### 合成层回弹像素判据（真实 WKWebView）

```bash
node scripts/acceptance/probe-shell-rubber-band.mjs \
  --window-id <CGWindowID> --x <screen-x> --y <screen-y> \
  --base-url http://127.0.0.1:1420 \
  --expect-target cm-scroller --expect-boundary zero
```

- **必填参数**：`--window-id` / `--x` / `--y` 定位窗口与手势落点；`--base-url` 是验收 dev server；
  `--expect-target <class>` 是单个白名单结构 class token；`--expect-boundary <zero|top|bottom|within>`
  指定期望的滚动边界。缺任一项直接退出 2；`--expect-target` 只在白名单结构 class 里匹配，
  不接受 DOM id 或任意 class。
- **场景前置断言**：取**最后一个本次手势时间窗内的 wheel 事件**（`ts >= gestureStartedAt`），在它的
  `composedPath()` 上找含 `--expect-target` 的结构元素，再按 `--expect-boundary` 判：
  `zero` = `scrollHeight - clientHeight === 0`；`top` = 范围 > 0 且 `scrollTop <= 0`；
  `bottom` = 范围 > 0 且 `scrollTop >= range - 1`；`within` = 范围 > 0 且 `0 < scrollTop < range`。
  目标不在路径上或边界不符 ⇒ 退出 2，不得当 PASS。前置成立后写 `run.json`，记录
  `gestureStartedAt` / `holdingTs` / `holdCaptureStartedAt` / `holdCaptureCompletedAt` / `endedTs` /
  `expectTarget` / `expectBoundary` / `observedScrollTop` / `observedRange` / `wheelEventCount` /
  `devicePixelRatio`，供复核前置是否真成立。
- **手势必须是 mode 9，且按相位驱动**：`lib/cgevent-click.swift` 的连续手势（began → changed ×N →
  holding → ended，单位像素；正数 = 上滚，负数 = 下滚），另以无缓冲
  `phase=began|holding|ended ts_ms=<epoch ms>` 写 stdout。Node 侧等到 `holding` 后才截 `hold.png`，
  并校验截图开始不早于 `holding`、完成不晚于 `ended`；不满足即退出 2。离散滚轮 mode 8 没有手势
  相位，**不触发**该回弹；用 mode 8 跑不出位移不等于已修。
- **三态截图与清理**：探针在 `rest` / `hold` / `after` 各截一次窗口（`screencapture -l<window-id>`），
  证据默认落 `.local/probes/shell-rubber-band/`（`--out-dir` 可改）。每次起跑先删除同 label 的旧
  `analysis.json` / `run.json`；成功路径的截图与日志按同名覆盖，失败运行不得遗留陈旧判据绿灯。
  `--dy` 默认 -900（向下越界），`--steps` 可调；`--hold-ms` 默认 4000、**最小 3000**。
- **判据**：`lib/modeline-pixel-drift.swift` 比较 `rest` 与 `hold`。静止图**只搜索窗底 320 设备像素**，
  在该范围内用相距约 50 设备像素（25 CSS px、2x 截图）的 modeline 上下边界**共同标定**；这样既避开
  light 主题下窗口外框的强横线，也避免把 Quick Open 等浮层的列表行当成 modeline。保持图不重新选
  「最强横线」，而是对静止图的上边界做**模板匹配**，命中处还须有可辨边缘强度。命令行探针只接受
  页面采样 `devicePixelRatio === 2`，其他缩放退出 2；模板次优匹配差距尚未纳入判据，不外推到未验证缩放。
  `deltaPx` 绝对值 > 2 设备像素退出 1。
- **退出码**：`0` = 场景前置成立且 modeline 稳定；`1` = 检到位移；`2` = 通道 / 场景前置 / 图片 /
  参数无效。**退出码 2 不是 PASS**：常见原因是 `--window-id` 给错、截图尺寸不一致、modeline 边界
  不可读、手势时前台不是 Lumir、`hold.png` 未完整落在 holding 相位内，或最后一个本次 wheel 事件
  不含 `--expect-target` / 边界不符；必须修前置后重跑，不得把「没算出来」或「目标/边界没对上」
  写成「没位移」。
- **`--window-id` 是 CGWindowID，不是 AX window id**：`screencapture -l` 只认
  `CGWindowListCopyWindowInfo` 返回的窗口编号；套件 `geom` / `focusWindow` 用的 AX 窗口标识与它
  不是同一个值。给错时截图可能失败（退出码 2），也可能截到另一扇窗后照常比较——后者的绿不可信。
  采判据前先看 `rest.png` 确实是目标窗口（标题栏 / 尺寸 / 内容对得上），不是就重新取 id。
- **`--base-url`（必填）**：同一次 hold 内跑 `probe-scroll-boundary.mjs --label <label>-hold`，把
  wheel 路径与 DOM 快照写进同一证据目录，用于解释「内层 `contain` 在路径上但范围为 0」。命令行探针
  只认时间不早于本次手势启动的新 wheel 事件；旧环形缓冲里的历史事件不能充当正观测，没有目标/边界
  成立的新事件时不得产出机器 PASS。仍可用独立 Swift 分析器比较截图作诊断，但诊断不是机器 PASS。

#### 合同自验（2026-11-30，light 零范围）

证据在 `.local/probes/overscroll-root/`：

- **绿**：`review-zero-short-down`——1200×800 双 doc 左 pane foo 短文，`--expect-target cm-scroller
  --expect-boundary zero`；`run.json` observedRange=0 / scrollTop=0、40 条本次 wheel，holding 后
  6ms 开始截图、98ms 完成、ended 约 4000ms 后；`deltaPx=0` / exit0。
- **红**：`review-zero-unfixed`——同路径根 `auto`，`deltaPx=-126` / exit1。
- **负向守卫**：`review-zero-wrong-boundary`——在 light 零范围场景上要求 `bottom`，触发前置守卫，
  exit2，目录无 `analysis.json` / `run.json`；该用例不是场景证据，只证明期望不符时不会产出判据产物。
- 同一 label 的首次错误落点在长文范围 2277 被 zero 断言判 2，后被正确左 pane 证据覆盖；该错误落点
  不单列证据。
- **隐私**：本次 440 个 event path 元素无 id、无生成 class；`className` 仅白名单结构 token。

#### 判据边界（写清楚，别当成 PASS）

- **DOM / AX 对合成层位移是盲的**：回弹保持期 `getBoundingClientRect()`、AX bbox 与 `window.scrollY`
  可以逐值不变；891 场景在未修版本上也 PASS，页面滚动链探针也可能给出 `no-displacement`（它同样是
  DOM 读数）。不得用 `geom` / `unchangedSince` / DOM 读数 / `no-displacement` 归因宣称回弹已修；
  它们只守 AX 可见几何与内层滚动回归。
- **三主题反向红态：light 已复核，eink / dark 待重跑**：light 零范围由 `review-zero-short-down`
  （exit0 / delta0）、`review-zero-unfixed`（exit1 / -126）与 `review-zero-wrong-boundary`（exit2，
  无分析产物）复核（见上节）；eink / dark 零范围与窗口档仍待按 `--expect-target` +
  `--expect-boundary zero` 重跑。`final-guard-short-down` 仍作废（实际落在长文范围 2277）。**红态不是
  「凡能滚必红」**：有可滚动列表的路径（如 Quick Open，范围 1776）在根 `auto` 下也 `deltaPx=0`——
  该路径未出现同类回弹，不得伪报红态，也不得拿它当修复有效的证据。
- **窗口尺寸不同不能当 PASS**：`rest` 与 `hold` 截图尺寸不一致时判据退出 2；两张图必须同窗口、
  同尺寸、同缩放。keep-app 期间窗口被 resize 后要重新取 `rest`。
- **零范围路径**：短文档下 `.cm-scroller` / `.pane` 的 `contain` 仍在 wheel 路径上，但可滚动范围为 0，
  事件仍到根；根 `html` / `body` 的 `overscroll-behavior: none` 是最后防线。只验内层 `contain`
  在场不能证明该路径被阻断。
- 证据目录（git 外）：`.local/probes/overscroll-root/`（根层 A/B、三主题、窗口宽度、harness 各组），
  `.local/probes/editor-overscroll-shell-nov30/`（旧内层实验与 reverse-red），
  `.local/acceptance/2026-11-30/891-shell-overscroll-boundary-nov30-{unfixed,fixed}/`（891 AX 几何）。

### 批次（tier）：core / full / bundle / evidence

批次是 **runner 的能力**，不是第二份手维护的场景清单：每个场景在 front-matter 里声明 `tier:`
（闭集合 `core` / `full` / `bundle` / `evidence`），`--batch <档>` 按这份声明筛。唯一真源因此仍是
`scenarios/*.md`，`--check` 与覆盖表（`COVERAGE.md` 的 tier 列）都读同一份声明（实现
`lib/batches.mjs`，自测 `lib/batches.test.mjs`）。

| 档 | 含义 | 何时跑 |
|---|---|---|
| `core` | 判据本体只能在真机观测、且频次高 / 丢数据风险高（22 条）；另含 7 条「真栈接线 smoke」——判据主体已下沉到 visual / Rust，留真机只为证真栈仍把链路接起来 | 每批合并后、Alex 验收前 |
| `full` | 其余全部场景（含待下沉 / 待拆分各档）；**`--batch full` 是语义上的全量** | 发布前、每周、或动过对应子系统后 |
| `bundle` | `requires: bundle` 的通知点击链路 | `LUMIR_ACCEPTANCE_BUNDLE` 指向打包实例时（见下节） |
| `evidence` | 只产出截图 / 读数供人抽审的场景 | 随发布批，不单独跑 |

三条硬口径：

- **`full` 不得被静默收窄**：`--batch full` 与不带 `--batch` 跑的是同一批场景（全部场景），
  各档都包含在内。不加 `--batch` 就是全量，这条由 `lib/batches.test.mjs` 的对账用例钉住。
- **`bundle` 与 `requires: bundle` 一一对应**：两种错配都由 `--check` 判红。只写 `tier: bundle`
  漏写 `requires: bundle` —— 场景失去 dev flavour 下的 INVALID 保护（runner 按 `requires` 判环境，
  缺它就会照常跑，产出一串与产品缺陷无法区分的 FAIL）；只写 `requires: bundle` 漏标 `tier: bundle`
  —— 会被 `--batch bundle` 静默漏掉。
- **位置参数在批内再收窄**：`--batch core 07` = 核心批里筛选词 `07` 命中的那条；
  `--batch core 47a` 空集（47a 属 full）⇒ 退出码 2 并点名「命中的都不在批内」（`--list` 看该批有哪些）。
  批次取值不会被当成筛选词（`--batch core` 里的 `core` 不是筛选键，有专门用例钉住）。

### 位置参数（筛选词）：精确 id → item 项号 → id 前缀

`run.mjs` 之后的位置参数是筛选词，逐词按三级取**第一个有命中的级**（不是并集）：

| 级 | 例子 | 选中 |
|---|---|---|
| ① 精确场景 id | `13-toc` | 只有 13-toc |
| ② item 项号精确相等 | `13` | 只有 item 13 的 13-toc——**不再连跑 13x 组（131–139）** |
| ③ id 前缀 | `47a` / `230` | 47a 单条 / 230a–c 全组 |

为什么不是并集（M754 现场）：旧实现是 `id.startsWith(词) || item === 词` 的并集，`13` 同时命中
item 13 与所有 13x 前缀场景——按「跑第 13 项」的读法把整个 13x 组多跑一遍，多跑的场景一起进证据
与退出码，只能人工中止。拆分组照旧便利：`47` 命中 item 级的 47a–47d，`230` 没有 item 命中
（230a–c 的 item 是 655）而落到前缀级、同样选全组。要取回被高级别挡掉的同前缀场景（如 `231`
只选 item 231 的两条，`231-quick-open-long-path-width` 的 item 是 702），把它当显式筛选词再给
一次：`run.mjs 231 231-quick-open-long-path-width`。

**筛选词的解析域是全部场景，再与批次池取交集**：`--batch` 不改变一个词的含义。故
`--batch core 13` 是空集（13-toc 属 full）并报「命中的都不在批内」，而不是「核心批里以 13 开头的
场景」——后者会让同一行命令因批次不同而换义，正是要终结的静默换义形态。

**三级全空即退出码 2**（`13x` / `999` / 空串）：不静默跑 0 条，也不退回前缀级放大范围。

**开跑前打印选中清单**：`--list` 与真跑批都先逐词打印命中级（如
`筛选 13 → item 项号 13：1 个（13-toc）`）再打印最终 id 清单；`--check` 带筛选词时打印同一份
解析。三处走同一个纯函数（`lib/batches.mjs` 的 `selectScenarios`），不存在「显示一套、执行一套」。

`--check` 与 `coverage.mjs --check` 都会打印各档条数（以命令输出为准），
写新场景后先用它确认档位没写错。分档的数量真源是场景声明本身，这里不抄第二份清单。

**分档只决定「跑哪些」，不改判定与退出码**：`evidence` 档的场景今天仍照常判 PASS/FAIL、失败照样让
退出码变 1。审计建议的「证据档不卡门禁（跑完归档即可）」是目标态，落地要改退出码与 summary 的判据
（FAIL 计数要不要排除证据档），属独立裁决，未随本次分层实现——需要它时按裁决另立 mission。

退出码（三档，M379 起）：**0 = 全 PASS，1 = 有场景判红（断言面；归因见「失败与 finding 归类」，不都是产品缺陷），2 = 运行失败 / 运行环境无效**。
第 2 档的含义是「**本次运行的读数不算数**」，不是产品缺陷：基建错误（app 起不来、前端未就绪、
窗口形态自检不过、computer use 能力服务退化、被跑批锁挡住、动作内部的重启起不来）一律把该场景标成
`INVALID`（`status.txt` 同步写 INVALID）并让整轮退出码升到 2，同时按数量在结尾打印一行提醒复跑。
此前两者都表达成「0/1 PASS + 退出码 1」，复盘时只能靠人读失败项的形态区分（M281 实证连续 4 次
运行里 3 次属无效运行；finding `.tower/comms/findings/20260928-worker-impl-goto-line-c-improve-0-1-pass-1.md`）。
批次参数写错（取值不在闭集合 / `--batch` 缺值 / 一次给两个批次）同样走退出码 2，且**在碰任何机器
资源之前**退出——它挡的是「以为跑了核心批、实际一条没跑或跑成全量」。

**真跑批串行**：`--check` / `--list` 不碰机器、也不建锁；起实例的真跑批先在
`/tmp/lumir-acceptance-rmachine.lock` 抢锁，同机已有跑批时**拒绝启动**（见下文「跑批独占锁」）。

前提：本机已装**当前 harness 的 computer use 能力**对应的 GUI 通道，并授予辅助功能 + 屏幕录制
（各 harness 的安装路径与重注册方式见 [docs/process/harness/](../../docs/process/harness/)）。套件自身零新增
依赖——只用 Node 内置模块 + 仓库已有的 `js-yaml`；GUI 通道经**驱动**（driver）接入：驱动把 harness 侧的
computer use 能力翻译成套件的 8 个工具（`list_apps` / `get_app_state` / `press_key` / `click` /
`type_text` / `set_value` / `scroll` / `perform_secondary_action`）。

**驱动由 `LUMIR_CU_BIN=<命令>` 指定**（2026-12-06 起；旧环境变量名直接切断，不留别名）：缺省**无默认外部
驱动**，`<命令>` 会被以 `<命令> mcp` 拉起，充当 stdio JSON-RPC 的 MCP server。发现顺序显式：
显式参数 > `LUMIR_CU_BIN` > 已知外部驱动（当前注册表为空）> 显式 agent 模式（`LUMIR_CU_AGENT=1`，
仅限会话内执行）；任何一步都没有就退出码 2，**不静默降级**。本仓提供的驱动实现见
[scripts/acceptance/drivers/](../../scripts/acceptance/drivers/)（每个 harness 一个适配实现），各 harness 的
驱动入口与环境变量见 [docs/process/harness/](../../docs/process/harness/)。

## 单机无人值守验收

验收依赖的是某些操作条件，不是 Alex 按时完成一张清单。接手就做以下选择；不能把它们留到编译、长批或夜间最后一刻。

既定安全边界内，开发 agent 直接在工作会话使用专用测试版并按需扩展同类场景。使用、重建、换批不逐次征询，不另开验收会话让用户传递结果。批准的技术范围不替代宿主对目标应用的许可，也不意味着可以占用用户正在使用的桌面。只在确需协调独占时按整个队列申报，见[机器窗口申报口径](../../AGENTS.md#操作流程机器--工具--协作通道的使用)。

1. **先分离不用桌面的工作**。源码、编译、自测、静态验收、独立评审按自身依赖执行。宿主锁屏或无权限，停止界面操作而非整个任务。不得代答授权、改系统设置、绕过拒绝或盲等。
2. **尽早区分三层就绪**。检查桌面、磁盘和构建；再检查具体驱动及目标授权；最后是场景真实运行。系统可访问性和录屏许可不能证明已获得具体应用许可。使用会话入口时先调用 `inspectSessionAcceptance`，它不唤起应用。`NEEDS_LIVE_CHECK` 不算运行成功。已获准且具备条件时立即用最短的实际受审场景验证通道，不以另起一个不同身份的试点替代。授权不明及时报告具体目标；超时、拒绝或撤销不能自动重试。
3. **先共存、最后才独占**。仅对彼此独立的场景分批。已对照后台场景优先执行；首次双条件对照的两半仍属同一组。未经当前驱动、版本及场景指纹验证的能力不得继承。受限宿主不能通过改用 CLI 绕过限制。
4. **确需暂停时由 agent 选择**。已获准的外部驱动使用 `--pause-installed`。只有能提供受保护操作和身份证据的会话宿主才可以通过 `pauseInstalled: true` 请求相同的保存屏障。非授权宿主遇安装版在场仍停止，并具体报告能力缺口。未请求时不触碰安装版。暂停前核授权、驱动、场景、构建、磁盘和锁；有其他阻碍时不先关应用。
5. **分开报告**。分列已经完成、仍需现场和因权限无法执行的工作；记录阻塞阶段、可恢复条件和未跑项。没有接手者不能宣称会自动续跑。下一次使用同类入口时，以能否无须 Alex 补做例行操作为验效标准。

### 独立场景拆批（仅已获准使用独立外部驱动的环境）

`node scripts/acceptance/run.mjs --split-independent --list …` 先预览所选场景的执行组，不建锁、不开应用。
`--split-independent` 是编排方对所选场景可独立执行的明确声明。执行时去掉 `--list`，只有确需独占且已获准的任务再由 agent 传 `--pause-installed`。
必须有可核实的驱动身份，只支持 `--lane all`，不保留实例；禁止在受限的会话宿主中用它替代应用授权。
已验证且可后台完成的组先执行，不向该组转交暂停请求；首次对照的两半在后一组走原计划。每一组均重新核验资格。
任一组产品失败保留退出码 1；基建失败或执行中断为 2，不继续投入同一桌面，列明剩余工作，已产生的证据不丢弃。
若无共同前提（如无有效驱动、权限或版本不一致），停止这条桌面链路，非桌面工作继续。

### 会话内执行：受审场景与现场资格

`LUMIR_CU_AGENT=1 node scripts/acceptance/run.mjs --list` 列出可运行候选，不启动应用。
列表及只读预检的历史提示仅按同一场景文件指纹查已有前后台对照，标明来源和实测版本。结果一致不代表通过，也不能证明安装版当时在场。它不参与执行计划、不授予当前驱动资格。
候选和实测分开。用上面的 `--list` 读当前清单，加入清单不等于已经通过或已获应用许可。外部重载、快捷键重绑、单库活动、跨库活动和对话工具读取文件五项有更早的独占监督记录，不能代替当前版本的新结果、共存或后台资格。

受限会话使用原场景、步骤顺序和全部断言。提问时只使用合成笔记和固定模拟回复，文字取自已核对的原件，不能从输入文字推导权限。停止、切库和续问分别限定，不通过系统通道补发。

| 保护原件的候选（均不得暂停安装版） | 允许范围 |
|---|---|
| `render-table-degrade` | 只打开一次合成表格，核对显示、源文件与退出；不激活编辑器、不输入。 |
| `render-markdown` | 先观察合成原件。只在原创建步骤以不覆盖方式生成本轮唯一的第二份围栏文档，再按序打开。两份身份与内容均核对。不改原件，不把文字和截图当作颜色断言。 |
| `20-image-fallback` | 只打开固定图片引用文档。五份输入（含空位图）一起核对，缺失引用不能被补入。无有效几何读数不能凭名称判尺寸正确。 |
| `01-mermaid-click` | 仅允许在唯一编辑区按下帮助内容与原件相符的图表一次。没有默认动作或出现第二目标时不猜坐标。 |
| `23-image-first-open-width` | 固定首文档、切换目标及三张矢量图。只按原路线打开、切走、切回，分别核对首开和切回尺寸。 |
| `48-vault-registry-migration` | 仅用本次私有库的唯一旧注册项。应用自行迁移；核对原目录身份、注册路径和日志后，只打开固定文档与当前库列表，不切换。两条收尾检查也计入总数。 |
| `13b-toc-ctrl-g-dec11` | 限状态栏大纲入口的一次默认动作，须确认同文档和大纲提示后才允许一次定向关闭。 |
| `709-persistence-health-healthy` | 只打开指定合成文档和展开一次空面板。无提问、发送、聚焦或编辑能力，仍须核实两份合成原件及退出时的空闲状态。 |
| `26-svg-scroll-stability` | 只为原合成编辑区取得一次焦点；逐次确认文档及唯一焦点后才可按原顺序翻页，不定位坐标、不补发、不输入文字、不保存。 |
| `95-harness-thinking-effort` | 固定空面板与单一模拟服务。只允许一次打开档位入口、选择 Max、新建空会话的序列；禁止发送、产生对话留存或改写配置。 |
| `86-harness-pane-toggle` | 一次打开固定文档，三次按原顺序切换面板。只在唯一焦点属于空输入区时关闭面板，保留布局文件与比例判据，不关闭文档。 |
| `91-harness-pane-restore` | 仅在两个本轮合成库之间从 A 到空 B 再返回 A。按原件打开列表，再定位唯一当前项和目标项；不向面板发送消息，副库不得增加文件。 |
| `34-restyle-theme-skeleton` | 仅在独立合成子库使用原主题，观察骨架并检查配置、文档内容和修改时间。 |
| `18-vault-session-restore`、`80-pane-session-restore` | 只按本次私有资料库的注册及两个合成文件恢复标签或分栏；不提供点击、编辑、按键或切库操作。 |
| `71-harness-tool-loop-read`、`103-harness-tool-order`、`105-harness-wire-retention`、`1306-harness-round-single-block-dec17` | 一次提问，模拟工具只读本次唯一笔记。分别保留完整回送、显示次序、留存和单块判据，不互相替代。 |
| `104-harness-stop-immediacy` | 第一轮停止一次，在原中断记录得到确认后允许第二个问题；不得在第二轮停止。被取消轮不得回送，第二轮按原件核对完整回送。 |
| `94-harness-thinking-absent`、`875-harness-markdown-bold`、`879-harness-stream-boundary-newline` | 仅一次提问，模拟回复无工具。保留中间帧、终态及原时间限制。 |
| `88-harness-turn-abort`、`97-harness-stream-visible` | 仅一次提问、第一轮停止一次，不再续问。 |
| `914-harness-anthropic-reasoning-roundtrip` | 仅固定模拟响应，第一轮正常结束后才可续问一次，不允许停止。 |
| `1304-harness-message-action-row-dec16` | 前两轮确认正常完成；第三轮只允许停止一次，不点击复制或撤回。 |
| `166-harness-auto-title-off` | 仅隔离配置关闭自动命名，一次提问，禁止迟到的标题记录。 |
| `167-harness-auto-title-provider-fallback` | 只配置本地 mock。不可识别的命名引用回退到该 mock，不增加真实服务。要求界面及冻结前的标题记录均符合原判据。 |
| `104-harness-thinking-tool-order` | 一次模拟只读提问后按原序展开、收起两个折叠头。控件数量、身份和索引重新核查，不点击工具行，正文先后次序仍由原判据核对。 |
| `993-harness-plan-progress-dec16` | 单次提问，固定模拟回复只更新当前测试会话的内存计划。不运行命令、不修改笔记。 |

只读面板的专用配置显式关闭 Web。首次提问前已有会话、出现额外文件或同名替换时停止。文件断言前固定本轮记录；续问前核实所有前序轮次，每次发送都保留已核对的前缀，原件不得重写。
纯界面场景也要核对来源；若末帧先于写盘，仅允许已发请求补齐一条匹配固定脚本且无工具的最终响应，空闲退出前必须收齐。未禁用命名的固定脚本可在冻结后追加一次已知的模拟命名附记。


跨库场景的两个原名子库建在同一私有随机目录下，隔离变量就位后重新加载原始场景。只允许受审库名和注册路径，未完成切换回读不得键入；正文计数除原命中行数外，还要核对同一快照中标记的实际出现次数。
[会话入口](session.mjs) 直接调用原来的 `loadScenario`、`runScenario`、`Evidence` 和 `writeSummary`，
不回放旧屏幕记录。只在终端设置会话环境变量、没有注入授权对象时返回 2，不启动任何驱动，也不暂停安装版。
若同时指定外部驱动，仍按上面的发现顺序处理；调用会话入口前必须去掉外部驱动选择。

1. 在独立空构建目录使用 `node scripts/acceptance/build-bundle.mjs --session`；需显式给定 `CARGO_TARGET_DIR` 和
   唯一的 `LUMIR_ACCEPTANCE_BUNDLE_ID=com.lumir.app.acceptance.session-<6 至 32 位小写字母数字>`。沿用仓库构建锁；不安装、不登记或自动启动。
2. 在授权会话中按宿主驱动说明向 `runSessionAcceptance` 注入驱动、场景 id、专用副本绝对路径和身份、规范的 `.local/acceptance` 证据根。
   每次只跑一个场景。测试资料和配置为本次新建，不能复用已有应用实例或真实笔记。
3. 每个场景的 `results` 下单列会话身份、工具版本、文件指纹、动作记录与断言。读取返回的 `exitCode`：
   0 通过、1 断言失败、2 环境无效。前置参数错误直接拒绝；运行期收尾失败也不能产生通过终态。
   如果宿主中断且没有收到正式返回，不凭局部 PASS、汇总文件或后来一次成功反推中断批次已完成。

**会话中断保护**：专用包核验通过后，只读预检再报告 `isolation`。正式运行在原全机锁内重查，
在共享隔离标记旁排他创建 `.session-pending` 后缀的私有目录。目录在即表示尚未确认还原；
其中 `next` 绑定本轮标记；原先有标记时 `token` 保留旧原件，`prior` 单独留存标记原值以便核对，
不能用其覆盖现有文件。只在本轮文件身份和内容一致、
旧原件已还原（原来没有则确认不存在）后才解除记录。合法的旧标记可以正常接管与还原。
发现未解除的记录、旧版 `.lumir-isolation-backup-` 加六位随机字符的备份或不明硬链接时，
拒绝接管和启动。**核实还原前不得删除、移动或改写记录目录**，其中可能有唯一的原件。
保留原批次证据，核对运行归属、原文件身份、内容和还原结果；不能确认就继续停手并报告，不因进程已退出而清理。
本保护不授予人工解除权限。不要让独立打包验收同时写这个标记，即使它使用单独的验收库。

只在已审查的重绑场景中用可访问性默认动作建立编辑焦点，并核对焦点和实际编辑结果。
这不是坐标命中测试。该场景还在按键前后分别核对工作备份、源文件与清理。
会话默认按独占处理。无暂停能力的宿主遇到其他实例仍拒跑，不读取外来实例的界面。
只读预检中，能拆分检查的宿主分别报告 `desktop`（桌面能力）与 `instances`（实例互斥）。前者通过不代表获准共存。锁屏时不继续查看应用列表，构建与磁盘仍独立核验。
受保护暂停仅供明确支持的宿主：`driver.installed` 必须提供只读实例枚举（含可靠启动时间）、允许操作与无用户干扰复核、定向激活、读保存状态、原生保存全部菜单和定向按键。宿主须确认能操作安装版及本轮副本，任一缺失不得虚构；`assertReady` 必须在每次动作前重新核实，而不是固定返回成功。
不支持重启或系统输入。场景文件指纹变化即拒绝执行，须重新审查其动作和断言。
会话结果不授予独立驱动能力，不证明后台未抢焦，也不进入前后台对照台账。

### 生产反向断言（Web 验收装配）

Web 的测试 provider / transport / resolver 注入面只在显式 `--features acceptance-web` 的构建里
编译；普通 `dev` / `release` / 单测构建不读取 `LUMIR_ACCEPTANCE_WEB_ENDPOINTS`，生产装配仍只用
`DeepSeekWebProvider::official`。机器判据：

```bash
bash scripts/acceptance/web-production-check.sh
```

它编译不带 feature 的 lib，核源码与 rlib 均不含该环境变量，并确认生产 Web 装配点仍是 official
constructor。Web 合成 HTTP 全链路的开发侧测试入口：
`cargo test --features acceptance-web --test web_acceptance`。

front-matter `loopback: true`（只接受 `true`）见下文「脚本任务场景」。

### 合成 Web 桩（`web: synthetic`，change add-acceptance-web-build-dec09）

Search / Fetch 的**成功**链路（真实 WKWebView 里各成功一次、把 `config.web_access.backend` 在
Tavily 与 DeepSeek 之间切后请求改走所选后端）此前只由 Rust `web_acceptance` 的本地 socket 装配
覆盖。本 change 让 runner 按场景 opt-in：front-matter 写 `web: synthetic` 的场景，runner 只用
`--features acceptance-web` 起 dev 实例，并把 `LUMIR_ACCEPTANCE_WEB_ENDPOINTS` 注入为指向套件内
合成桩（`scripts/acceptance/stubs/web-stub.mjs`）的 JSON。**缺省 dev 构建逐字节不变**：其余全部
场景不传 feature、不设变量，普通 dev 仍走 production official 装配（`web-production-check.sh` 的
反向断言继续守这一层）。

桩按 method + path 分派 DeepSeek `/v1/tools/search` / `/v1/tools/fetch`、Tavily `/search` /
`/extract` 与 fetch 预检目标站（HEAD 无正文、GET 回 `text/html`），不需要任何真实 Key。请求日志是
逐行 JSONL（`<隔离配置>/lumir/web-stub.log.jsonl`，场景断言写 `env:web-stub.log.jsonl`），每行带
稳定路由判别字段 `kind`（`deepseek-search` / `deepseek-fetch` / `tavily-search` / `tavily-extract` /
`target`）——Tavily 的 `/search` 与 DeepSeek 的 `/v1/tools/search` 都含子串 `/search`，计数 MUST 按
`kind`（如 `count: { pattern: '"kind":"tavily-search"', exact: 1 }`）而非 path 子串。

「切 DeepSeek 后零新增 Tavily」的机器判据：桩日志在场景开始前重置一次、场景内部的 `configWrite`
重启不重置，故第二阶段结束后 `tavily-search` / `tavily-extract` 的 count 仍精确 =1——任何一次误回落
或误路由会让计数变 2 而判红。切后端用 `configWrite` 的 `harness` 整表透传（与 front-matter
`config.harness` 同形状），见场景 913。

**合成 Key 是必需的**（验收 executor 只在 `resolve_web_provider` 通过后才被用）：Tavily 阶段 config
给非空 `web_access.tavily.api_key`，DeepSeek 阶段给一条 `preset=deepseek` + 非空 `api_key` + official
`base_url` 的 `rawProviders` 条目，否则在触达合成桩之前就 `web_provider_unconfigured`。`approval`
缺省 `allow_all`，不产 Ask 卡。`web: synthetic` 场景的 feature 与合成端点会在 `run.log` 落一条
`WEB-ACCEPTANCE features=acceptance-web endpoint=…`，供「feature 是否真生效」复盘；场景 913 另在
第一阶段末尾断言桩日志已含 `tavily-search` 作正观测（漏传 feature 时桩日志为空、该断言判红）。

### 脚本任务场景（change add-cron-script-executor-dec22 tasks 7.1–7.3，场景 1336–1348）

脚本任务（`executor = script`）的验收按「**授权只来自批准卡真点击**」组织，套件侧有四道闸，场景无法绕过：

| 闸 | 做法 |
|---|---|
| 授权记录不可写 | `cron-script-approvals.json` 的基名被 `envRelPath` 拒绝，`envWrite` / `mockFill` / `seed.envFiles` / `envChmod` 共用这一个判定点（`lib/util.mjs`）；场景只能用 `file:` 断言**读**它 |
| 每场景清空 | `resetCronScriptApprovals`（`lib/app.mjs`，`run.mjs` 每场景前调用）删授权记录及原子落盘的 `.tmp` 路径——否则下一场景同 id 任务会继承上一场景的批准 |
| 手改只收白名单 | `cronTaskEdit.set` / `restart.cronTaskEdit`（见上表） |
| 注册走真批准卡 | 卡上没有「采纳」：fixture 里的 `cron_task_create` / `cron_task_confirm_script` 都要先真点击卡上的「查看并确认」，等原生模态预览（标题「确认脚本任务：{id}」）出现，再真点击**预览内**的「采纳」；卡内只断言紧凑摘要（可写目录数 / 网络档 / 须先查看提示）与「卡上无采纳钮」，完整能力清单、可读范围、agent 说明、批准对象在预览里断言；批准前与打开预览后都断言授权记录、脚本文件、配置项**都不存在**（重新确认则授权记录仍是旧指纹） |

**触发方式**：不依赖时钟的场景（手改配置 / 收窄 / 回环）用 `$pastMinute` 注册（注册日种子挡住当日触发）+ 面板「立即运行」（来源 `manual`，不读写 `last_fired`）；需要判「未发起类不写 `last_fired`」和「到点后台运行」的场景（1336–1339、1347）用 `$nextMinute` + `silent-run` / `run-then-notify`。

**本机回环桩**（`loopback: true`，`stubs/loopback-stub.mjs`）：runner 起一个只绑 `127.0.0.1`、端口由系统分配的 TCP 桩，fixture 里用 `$loopbackPort` 引用（与 `$nextMinute` 同一展开点）；桩日志 `env:loopback-stub.log.jsonl` 每次连接一行，按场景重置。用来证明网络两档（非空 `net_hosts` 可主动出站 / 空则关闭），**没有任何公网依赖**。真实网站外联、TLS、入站监听仍未实测。

**失败判据**读 `cron-state.json` 的 `runs.<任务>[].failure = { step, reason }`（`step` ∈ `start` 未发起 / `run` 脚本执行），诊断事件 `cron_run_finished.error` 复用同一原因码；`script` 子对象带 `exit_code` / `duration_ms` / `script_sha256` / `write_dirs` / `net` / `denied_path`（vault 相对路径或 `outside_vault`）。

**既有场景回扫（tasks 7.2 / 7.3，2026-12-24 结论）**：本 change 只让**脚本执行者**绕过档位分路，模型发起的 `cli_run` 不变，所以 `933` / `934` / `935` / `943` / `930` / `937` / `110` / `111` / `151` 里「命中必审规则的命令在 ask / review 档进闸或被拒」的期望逐条核对后**不需要改**（它们没有任何 cron 脚本任务，断言对象都是模型工具调用）；`175` 断言的是 agent 任务的无人值守拒绝，口径不变；`1321` / `1331` / `1322` 等 cron 场景对通知标题、`usage` 与落地目标形状的断言只涉及 agent 任务，脚本记录是新增的 `script` 子对象与 `failure`，不改变这些形状；既有场景里没有断言 `policy_file_protected` 或 `.lumir/` 下除 `permissions.json` 外的写入结果，新写保护不会让它们假红，新保护由 `1348` 补正向判据。

### 实例 flavour：dev（缺省）/ bundle（通知点击链路）

缺省起 `pnpm tauri dev`（dev flavour）。**通知点击回调在 dev flavour 下验不到**：dev 档按
`tauri::is_dev()` 走 legacy 投递（`deliver_notification_dev`），并把通知归属写成
`com.apple.Terminal`（裸二进制没有自己的 bundle 身份），横幅能投递也能点，但 usernoted 把点击
响应路由给 Terminal 的 bundle 身份，本进程的点击等待永远收不到（2026-10-19 实证：
`Received response … app:"com.apple.Terminal" …`，Lumir 日志零 `cron_click`）。这是 dev 通道
边界，不是产品缺陷。

要验通知点击（场景 170 / 171 的后半段）与冷启动投递（213），先构建**带独立 bundle id 的验收
副本**，再用 `LUMIR_ACCEPTANCE_BUNDLE` 指向 `.app` 内的二进制跑同一批场景：

```bash
node scripts/acceptance/build-bundle.mjs
LUMIR_ACCEPTANCE_BUNDLE="$PWD/src-tauri/target/debug/bundle/macos/Lumir.app/Contents/MacOS/lumir" \
  node scripts/acceptance/run.mjs 170 171 213
```

产物路径随 `CARGO_TARGET_DIR` 走。各工作树请用独立目录，不要指向其他工作树的构建缓存。
构建脚本结尾会打印本机的绝对路径与现成的 `LUMIR_ACCEPTANCE_BUNDLE=…` 命令行，直接用它即可；
上面的 `$PWD/src-tauri/target/...` 是缺省 target dir 的形态。

构建脚本做这几件事：`tauri build --debug --bundles app --features acceptance-bundle,acceptance-tap-probe --config '{"identifier":"com.lumir.app.acceptance"}'`
（`acceptance-tap-probe` 是「模拟 tap」探针，见下文「模拟点击探针」小节：生产构建不带它，漏了它只有用到
模拟 tap 的场景会判 INVALID，其余场景一字不变）
（构建期覆盖 identifier，`src-tauri/tauri.conf.json` 本体一字不动；`beforeBuildCommand` 会先跑
`pnpm build`；本次 id 同时以 `LUMIR_ACCEPTANCE_BUNDLE_ID` 传给 cargo，二进制只认这个 id）、整包 ad-hoc
签名（`codesign --force --sign - <…/Lumir.app>`）、`lsregister -f <…/Lumir.app>` 登记 LaunchServices、回读产物
Info.plist 校验 id，最后核产物形状（主程序是含隔离入口的 Mach-O、无 `lumir-bin`、`codesign -dv` 的
`Identifier` 等于本次 id 且 Info.plist 已绑定）。
**登记这一步不能省**：app 退出后点通知，usernoted 要按 bundle id 找能拉起的 app，tauri 产物不会自动登记——
2026-12-20 真机现场 usernoted 报 `Failed to find appropriate application to launch for com.lumir.app.acceptance`，
`lsregister -dump` 里该 id 0 条记录，点击零 `cron_click`、无新进程（场景 252 的跨进程点击因此不可能成立）。
**登记的副作用是持久的**：`lsregister -f` 把这份 `.app` 的路径写进本机 LaunchServices 数据库，进程退出、
跑批结束都不会撤销——之后按验收 id 发来的点击、`open -b com.lumir.app.acceptance` 都可能解析到这份产物
（产物还在磁盘上时会被拉起）；worktree 删掉后则留下一条指向不存在路径的死记录。套件收尾的
`lsregister -u` 只撤销**本次跑批启动过的那份路径**（见下文 `stopApp` 收尾的 `lsregister -u` 段），构建了但没跑套件、或换了
`CARGO_TARGET_DIR` 的产物不在其内。手动清理：`lsregister -u <…/Lumir.app>` 按路径撤销一份（`lsregister` 的完整路径见
`build-bundle.mjs` 的 `LSREGISTER`）；核对残留用 `lsregister -dump | grep -B2 -A8 com.lumir.app.acceptance` 看还有哪些 `path:`。
删 worktree 前先对其中的验收 `.app` 跑一次 `-u`。
签名这一步不能省（M608 的已知约束，M612 实测复现）：tauri 的 debug bundle 只有 linker-signed，
UN 通知授权会直接返回 denied（启动日志 `通知权限被拒绝`）——横幅根本不出现，场景在
`waitForNotification` 就红，形态与「点击回调坏掉」无法区分。

**同一台机器上可能同时存在多份同 id 副本时（M752）**：`build-bundle.mjs` 支持 opt-in 的
`LUMIR_ACCEPTANCE_BUNDLE_ID=<独立 id>`。默认不设，产物仍是 `com.lumir.app.acceptance`（套件行为
一字不变）；设了就用该 id 构建——用于「手工验证 / 人肉点击」这类场合，避免点击被另一份同 id 副本
接走（M619/M622 的路由问题）。该 id 是**通知授权身份**，必须固定不要每次变（换 id 等于换身份，系统
要重新授权一次，需人工允许）；并且**同一份 `.app` 产物会被覆盖**，跑套件前请用默认 id 重建。

**验收隔离由验收构建自己在启动最早期建立，不是事后探测**（change fix-acceptance-bundle-main-binary-dec20）：
`build-bundle.mjs` 带 `--features acceptance-bundle` 构建，验收二进制的 `main()` 在 `run()` 之前（单线程、任何
Lumir 代码运行之前）从固定路径的 token（`/tmp/lumir-acceptance-isolate`，套件每次拉起前写入本次 run 的
`env/`）读隔离根，设好 `XDG_CONFIG_HOME` **与** `HOME`（缺 `XDG` 时 `config.rs` 会回落 `$HOME/.config`，两个都要）。
判据在 `src-tauri/src/acceptance_isolation.rs`（纯函数 `decide`，单测覆盖每个拒绝分支）：本进程 bundle id
（读 `Contents/Info.plist`）必须等于构建期写定的验收 id 且不是产品 id；token 必须存在、非空、是绝对路径，
词法规范化（消掉 `.` / `..`）后落在 `…/acceptance/env` 或 `…/acceptance/<run>/env`。任一不成立即**拒绝启动**
（退出码 78，原因一行写 stderr），绝不回落真实 `~/.config`。生产构建不含这段代码：不带 feature 的
release 产物里检索不到 token 字面量，release 带上 feature 直接 `compile_error!`
（产物级读数：`bash scripts/acceptance/check-bundle-feature.sh`，分钟级重构建，不进 quick）。
该 feature **只用于打包产物**：裸跑 `target/debug/lumir` 或 `pnpm tauri dev` 时若带上它，进程不在验收 `.app` 里、
读不到验收 bundle id，会以退出码 78 拒绝启动（fail-closed 的预期行为，不是故障）；dev flavour 不要带它。

为什么隔离要在进程内、而不是 shell 包装：**被 LaunchServices 重新拉起的进程不继承套件的环境变量**——
用户点通知时系统拉起的新进程只看得到 launchd 的默认环境，`open --env XDG_CONFIG_HOME=…` 覆盖不到它，
所以隔离根只能从固定路径读。早先的做法是把真二进制改名为 `lumir-bin`、在 `CFBundleExecutable` 放一份
`#!/bin/sh` 包装去读 token；但那样「申请通知权限的进程」（`lumir-bin`）不是 bundle 主程序，app 退出后点
通知 usernoted 报 `Failed to find appropriate application to launch`，补登记 LaunchServices 后依旧拉不起
（2026-12-20 真机现场）。包装与 `lumir-bin` 因此整体删除，主程序就是真二进制；旧产物不迁移，重跑
`build-bundle.mjs` 覆盖即可（静态前置门会拒跑旧产物）。已知局限不变：只改进程环境变量，不改
`NSHomeDirectory()`，WebKit 数据目录等按账户解析的路径不受隔离。

`LUMIR_ACCEPTANCE_BUNDLE` 的两种写法（`.app` 根 / `.app` 内 `Contents/MacOS/lumir`）都受支持：
套件在**唯一归一点** `bundleEntryPath`（`lib/app.mjs`）把它们折算成入口路径，再由 `binaryPaths`
按 `BUNDLE_EXEC_NAMES`（只有 `lumir`）匹配本副本——初次 launch 的 pid 等待、收尸、
退出与重新附着因此共用同一输入口径，不会出现「传 `.app` 根就找不到进程」。

静态前置门（`lib/app.mjs` 的 `assertBundleIsolation`）在**任何一次拉起之前**跑：核
`CFBundleExecutable` 是含隔离入口标记（token 字面量）的 Mach-O、无残留 `lumir-bin`、token 等于本次 run 的 `envHome()`。不成立即
判 INVALID 且不发起拉起——拉起之后再断言目录只能发现污染，不能防污染。

配套的场景动作（`scripts/acceptance/scenarios/252-cron-click-after-exit.md` 用）：

| 动作 | 做什么 | 边界 |
|---|---|---|
| `do: quitApp` | **正常退出**（AppleEvent quit，等价用户 ⌘Q），等进程消失 | 只用于 bundle flavour；退出被 dirty 守卫挡住即 FAIL（套件不代为丢弃更改） |
| `do: attachRelaunched` | 点击通知后按验收 bundle id 等**新进程**出现，核二进制路径与本副本、bundle id 是验收 id，并把它登记为本次跑批的实例 | 只用于 bundle flavour；超时说明点击没有落到本副本 |
| `do: cronStateEdit` | 改 `cron-state.json` 的现场：`notice_date_yesterday`（跨天）/ `notice_drop`（台账外 id）/ `task_session`（任务最新会话 ≠ 通知快照，`sessionId: "$otherVaultSession"` 取磁盘上一场真实会话） | 必须在应用**退出时**做；只认这三个具名编辑，不做通用 patch |
| `do: cronTaskEdit` | 改 `config.json` 里的 cron 任务：`{ drop: <id> }` 删任务；`{ id, set: { 字段: 值 } }` 手改字段（**字段白名单**：`write_dirs` / `net_hosts` / `interpreter` / `script_args` / `timeout` / `at` / `delivery` / `paused`，其余一律拒绝，尤其不能碰脚本指纹 / 授权类字段）。`do: restart` 也接受同形的 `cronTaskEdit:`，在应用已退出、尚未拉起的窗口里改（dev 与 bundle 都可用，不依赖 `quitApp`） | 必须在应用退出时做（守护线程只在启动装载 / 工具触发的重载时读配置） |
| `do: realConfigStat` | 真实 `~/.config/lumir` 的只读 stat 基线 / 终态比较（inode / size / mtime） | 只作正向证据，不是防线；差异归环境项（INVALID） |

**独立 bundle id 是通知点击落点的根治（M622）**：usernoted / LaunchServices 按 **bundle id**
解析点击目标。验收副本若与产品同 id（`com.lumir.app`），点击会被解析到安装版的注册 URL，
2026-10-21 11:44 / 11:46 的 170/171 真机复跑里点击仍拉起 `/Applications/Lumir.app`（M619）——
那次拉起会让安装版用**真实配置**跑起来约 1s（读 last_vault / 窗口尺寸等），且在途的点击等待
收不到。构建期换成独立 id 后，点击按验收 id 回到本副本。

套件**不硬编码身份**：`lib/app.mjs` 从构建产物的 `Contents/Info.plist` 读 `CFBundleIdentifier`
（`acceptanceBundleId()`），并要求它等于期望值 `ACCEPTANCE_BUNDLE_ID`
（`com.lumir.app.acceptance`）。起跑预检与每次 `launchApp` 都核一遍（`assertAcceptanceBundleIdentity`）：
漏了 `--config`（产物仍是产品 id）或换了别的 id，整轮直接判红（退出码 2），不产出一串「点击
落到安装版」的假绿。`run.log` 会写本轮的 `FLAVOUR bundle id=… binary=…`。

**首次通知授权是人肉 checkpoint（M622）**：新 bundle id 在系统里的通知权限是空的，第一次启动
请求授权时必须有人（Alex）在系统设置 > 通知里给验收副本打开权限；未授权时横幅不出、场景在
`waitForNotification` 必红，形态与通道坏掉无法区分（与上面 M608 的签名问题同型）。授权按
bundle id 记账：同一 id 重建副本通常沿用授权；若启动日志再次出现 `通知权限被拒绝`，去系统
设置重新打开。跑批期间系统设置里可能同时存在安装版与验收副本两个「Lumir」条目——验收副本那条
只在启动验收 app 之后才出现。**因此含通知的场景（170 / 171 / 213）MUST NOT 在未授权的新 id
上直接放行**：先起一次验收副本、确认授权，再跑场景。

bundle 模式的**前端取编译期嵌入的 `dist`**——改了 `src/` 必须先 `pnpm build` 再 bundle；
窗口位置退回 `tauri.conf.json` 的构建值（dev 模式的 `--config` 位置覆写不生效），尺寸仍由套件钉。
`run.log` / 报告里会写明本次 flavour。打包实例在场时同样会被起跑自检按「安装版实例」挡住——
跑完即停，别用 `--keep-app` 留现场后直接重跑。

**bundle 模式经 LaunchServices 启动（M619）**：套件用
`open -n -W --stdout <文件> --stderr <文件> --env XDG_CONFIG_HOME=<隔离配置> <…/Lumir.app>`
启动打包实例，**不是**直接 exec `.app/Contents/MacOS/lumir`。直接 exec 的 GUI app 也会向 LS
check in，但不是 LS 的 launch 实例（没有 launch time / coalition，`parentASN` 指向终端）；
`open -n` 启动后才带 launch time / coalition（2026-10-21 探针；170/171 真机窗口里
`lsappinfo` 确认）。`--stdout/--stderr` 让 `LUMIR_READY` 就绪门与 `app.log` 的口径不变。
`LUMIR_ACCEPTANCE_BUNDLE` 仍可写上面的 `.app` 内二进制（套件会截出 `.app`），写不出 `.app`
直接报错，**不回落直接 exec**。

**游离实例的识别与清退（M619 引入；M622 起是纵深防御）**：独立 id 下点击应激活正在跑的验收
副本、不再拉起安装版；套件仍保留 `clickNotification` 在 AXPress 之后 3s 内扫描同机
`.app/Contents/MacOS/lumir` 实例。归属判据自 M622 起按**本次跑批的 pid** 认：同一个 `.app`
路径下若被拉起第二份副本，路径分不出它与被测实例，pid 可以；pid 未知时退回「按本副本二进制
路径排除」（宁可不杀）。命中的实例才清退（SIGTERM，1s 后仍在则 SIGKILL），pid / 路径 / 启动
时刻写进该场景证据（M619 真机复跑：170 清掉 pid 7786、171 清掉 pid 9890）。跑批收尾再扫一次
并把 `STRAY-SCAN none（无 …）` / `STRAY-SCAN found …` 写进 `run.log`；收尾扫描**只报告不 kill**
（可能是用户在跑批期间自己打开的 Lumir）。`stopApp` 对 bundle 实例按本次跑批自己的二进制路径
精确定位后收掉，不按 `.app` 通配 kill——安装版路径不同，结构上碰不到用户实例；收掉后再用
`lsregister -u <本 .app>` 撤销本次启动写进 LaunchServices 的记录（只按路径撤销：实测两副本同
bundle id 时，撤销其中一份后另一份的记录仍在），避免 worktree 副本以验收 id 的身份长期留在
LS 数据库里指向一个已删除的路径。

**已知边界**：只有构建产物确实带验收 id 时点击才路由到本副本；套件已在起跑预检挡住「漏
`--config`」的构建。若系统里残留旧的同路径 LS 记录，`lsregister -u` 只撤销本副本路径、不影响
安装版的记录。

## 它做了什么

1. **起真实 app**：`pnpm tauri dev`（WKWebView，非 chromium 近似）。
2. **驱动**：经 `LUMIR_CU_BIN` 指定的驱动（stdio JSON-RPC 的 MCP server）读 AX 树 / 截图 / 注入键盘与点击；驱动实现见 [scripts/acceptance/drivers/](../../scripts/acceptance/drivers/)。
3. **断言**：AX 文本、编辑器文档文本、磁盘文件（sha256 / mtime / 内容 / glob）。
4. **落证**：`.local/acceptance/<日期>/<场景>/`（git 外）。

### 起实例前的环境纪律（tower 定，2026-09-16）

runner 在启动前做预检，不满足直接退出且不产生半截证据：

| 检查 | 规则 | 为什么 |
|---|---|---|
| 驱动可用（GUI 通道） | 未配 `LUMIR_CU_BIN`、或它指向的驱动不存在 / 起不来，即报错并给出下一步（退出码 2；判据与文案见 `lib/cu.mjs` 的 `resolveDriverBin` / `missingDriverMessage`） | 驱动通道缺失时跑也是白跑；文案 MUST 中性（不含任何 harness 专有名词或安装脚本） |
| 磁盘水位 | `< 2G` 拒绝启动（可选显式绕过，见下） | 真机实例触发 cargo/vite 时 ENOSPC 硬失败（批次四实证） |
| 同机已有 Lumir 实例（**前台跑道**；后台跑道与能力探针不拒跑，见「输入投递」节「外来实例」一段） | 检出**安装版**（`*.app/Contents/MacOS/lumir`）或**残留的开发实例**（`target/debug/lumir`）即拒绝启动，消息给出 pid 和分情况处置指引（退出码 2）。安装版按[单机无人值守验收](#单机无人值守验收)核对暂停资格；开发实例按「被挡住的非在途实例：可代为正常退出」判归属 | 在场的第二个实例会与套件实例共用同一份 AX / 前台归属（bundle flavour 的 bundle id 自 M622 起已独立，但前台 / AX 归属仍是全机共享资源），**静默**改变「前台焦点归谁」这个所有键盘 / 鼠标动作的前提，产出一串与产品缺陷无法区分的假 FAIL（见「输入投递」下的「外来实例」；2026-10-13 的复跑就是在这样的现场上跑的） |
| 打包实例身份 | bundle flavour 下从产物 `Contents/Info.plist` 读 `CFBundleIdentifier`，必须等于 `com.lumir.app.acceptance`（≠ 产品 id `com.lumir.app`），否则拒绝启动（退出码 2） | 同 bundle id 的验收副本点通知会被 LaunchServices 解析到安装版（M619 的根因）；漏了构建期 `--config` 的产物在这里就红，不留假绿（见「实例 flavour」） |
| 副屏放置变量 | `LUMIR_ACCEPTANCE_DISPLAY` 只接受未设 / 空串 / `primary` / `secondary`；其它值退出码 2。`secondary` 在少于 2 块屏时**启动前**退出码 2 | opt-in 的写动作：变量拼错或单屏静默落回主屏，会让人以为副屏生效了（判据见「副屏放置」） |
| 1420 端口 | 只报告占用情况 | 全机同一时刻只能有一个 `pnpm tauri dev`（vite strictPort 1420）；本套件走独立端口，但仍先看一眼同机负载 |
| 跑批独占锁 | 需持锁的真跑批先 `mkdir` 抢 `/tmp/lumir-acceptance-rmachine.lock`；已被别人持有时拒绝启动（退出码 2） | 合成 vault 与 dev 端口都是**全机共享**的，光靠人工约定会漏——两条跑批错开启动就能互相 `resetVault`（见下节） |
| 桌面锁定 | 外部驱动启动前核 `IOConsoleLocked`，缺失、矛盾或已锁一律拒跑（退出码 2）。会话以授权宿主的锁屏信号为准 | 不解锁、不改安全策略；只停止界面工作。屏幕可用不代表已取得应用授权。 |
| 显示器睡眠探针 | 先判断是否可能触发锁屏。不得要求用户降低唤醒密码或锁屏保护，也不代改系统设置。优先选能等价验证且不触发锁屏的路径 | 若目标就是睡眠唤醒且现场不支持，只将该项记为未验证并保留原因，其他工作继续 |
| computer use 服务龄期 / CPU | 按当前 harness 的服务口径查龄期与 CPU：龄期 >1 天或 CPU 十几小时先重注册（命令与路径见 [docs/process/harness/](../../docs/process/harness/)） | 老化服务会污染注入的修饰键状态（press_key 字母全大写而系统级修饰键读数干净），也能让 AX 树整体退化；重启服务即恢复 |
| 场景的本机 rawProvider 端点 | 场景 front-matter 的 `config.harness.rawProviders.<id>.base_url` 指向 loopback（`127.0.0.1` / `localhost` / `::1`）而该端口没有在监听时，该场拒跑（整场 INVALID、整轮退出码 2），提示带端点并指向「本地桩端点」节 | 套件**不托管**本地桩：缺了只会在场景的 40s `waitFor` 上超时，读起来像产品缺陷（2026-12-09 sweep 的 915）。提示只给端点、不写死某个桩的启动命令（换一个 loopback provider 时那条命令就是错的）。**前瞻边界**：将来若有场景**故意**指向一个不监听的本机端口（验「连接被拒」），要给这条前置留 opt-out 键——本仓暂无此用法，loopback 的 rawProvider 只有 915 一处 |

**键盘场景的前台纪律**（tower 定，M134 实证；M478 补第二条通道）：KimiCU 对 WKWebView 内 CodeMirror
的键盘注入在窗口**被遮挡时不落地**（返回 `occluded:true`），activate 后也未必恢复。因此 runner 在每个
场景就绪后、以及每次 `restart` 之后都会 `tryForeground`，它按代价递增试两条通道：

| 通道 | 做什么 | 代价 / 边界 |
|---|---|---|
| 1. `AXRaise`（M134 起） | 抬高自己那扇窗，**不改前台归属** | 对后台 app **无效**（M135 r2 实测：前台 pid 仍是别人的进程） |
| 2. System Events `set frontmost`（按 unix id，M478 加） | **真的把 app 提到前台** | 会打断用户当前操作；套件跑批期间本就会把 Lumir 提到前台（见下「副作用」） |

**前台 ≠ key window**（M667 现场，M678 收口）：`tryForeground` 只保证 **app 在前台**，「启动即在前台」时
它直接早退、窗口未必是 **key window**——而真鼠标手势（`doubleClick` / `drag` / `hover` / `click.modifiers` /
CGEvent 滚轮）落在 key window 上，第一次 mousedown 还可能被激活过程吃掉（M667：第一次 KimiCU 点击后
红绿灯转灰）。这类步骤前要先 `focusWindow click: true`：它发一次**真实正文单击**并校验「webview/编辑器
真的拿到了焦点、窗口是 key（app 的 `AXFocusedWindow`）」，见下文动作表——**不要**改回点标题栏
（M670 的根因，见「已知边界」）。

第 2 条是必需的，不是锦上添花：历史上「取得前台」靠的是 **app 启动时 macOS 自动置前**这个外部条件，
而 `1184a17` 把窗口改成 `visible: false` 创建、在 `apply_startup_size` 里延迟 `show()`
（`src-tauri/src/lib.rs`）之后 `show()` 不再激活 app，dev 实例又是 cargo 直接 exec（不走
LaunchServices、没有启动激活）⇒ **启动零激活**：无人在场的跑批整轮前台都留在别的 app 手里
（2026-10-13 复跑实证：207 条记录、0 条「已取得」）。

**结果一律写进证据**（M478）：每个场景的 `steps.md` 都有一行「前台焦点」——成功写
`前台焦点：已取得（手段：System Events set frontmost；此前 2 次尝试未生效）`，失败写
`前台焦点：未取得（当前前台 pid=85818（Safari））——AXRaise 失败（…）；System Events set frontmost
失败（osascript 退出码 1：…）`。

**这一行怎么读**：`未取得` 本身只说明套件没抢到前台（键位类断言 FAIL 时先排除 frontmost-required
因素），**不是**产品缺陷；真正指向「激活链路坏了」的是括号里那段——哪条通道、失败文本是什么。这条
线此前只有「已取得 / 未取得」两个词，2026-10-13 的复跑因此无法归因（外挂看门狗的 osascript stderr
被 `>/dev/null` 吞了）。**拿不到前台不静默跳过，也不改用 `set_value` 伪造键盘语义**（`set_value`
不经键位分发链路，验不到 `keys.ts`）；注入是否真的落地由场景自己的行为断言证明。副作用：跑套件
期间 Lumir 窗口会到前台。

**启动实例的窗口形态自检**（M236，修「套件覆写窗口配置丢掉 overlay 标题栏」缺口——窗口配置只有一份真源，见 REVIEW.md 「同一语义两处真源」条）：`waitAppReady` 每次就绪（含 `restart` 后重启）
都反查一遍「webview 铺满整窗」——`AXScrollArea` 的顶边与高度对 `AXWindow` 的差 ≤4px。不是 overlay
就报 FAIL 并点名成因。

为什么要有这条：套件用 `pnpm tauri dev --config '<json>'` 覆写窗口位置，而 tauri 的 `--config` 是
深合并、**数组按下标整体替换**——`app.windows[0]` 会被传进去的对象整根替掉。早先这里手抄
`title/width/height`，`titleBarStyle: "Overlay"` 与 `hiddenTitle: true` 因此被**静默**丢掉：套件实例
长出原生标题栏（窗口多一行、webview 让出 32pt、屏幕上还出现窗口标题「Lumir」），**全程零报错**，
于是「真机验证窗口级配置」这一类断言在套件里永远验不到（M213 实测对照见
`.local/missions/m213/titlebar/readings.md` §4；M236 的修前/修后对照见
`.local/missions/m236/baseline-review/backlog366-before-after/`）。

配置侧的纪律：`lib/app.mjs` 的 `launchApp` **从 `src-tauri/tauri.conf.json` 读 `app.windows[0]` 原件
再 spread**（窗口配置只有一份真源，REVIEW.md 「同一语义两处真源」条），只叠 `x/y/focus`。读不到窗口对象就抛错，
不回落手抄一份——回到手抄就是回到这个坑。**新增窗口级配置键时不需要改本套件**。

**窗口几何的确定性：启动后钉尺寸**（M491，根因记录）：M434 起产品侧 `apply_startup_size`
（`src-tauri/src/lib.rs:242-322`）把**首启尺寸设为工作区 90%**、其后按 `window-state.json` 存档
恢复——`tauri.conf.json` 的 `1200×800` 被降级为占位尺寸，`launchApp` 经 `--config` 传的尺寸意图被
静默盖过。而一批场景（53、122 等）按 1200×800 标定了硬编码窗口局部坐标，工作区随机器/显示器状态
变（2026-10-13 轮实测同一 run 内跳变于 1361×855 与 1152×864 之间），坐标/像素断言随之命中错误
落点（finding `.tower/comms/findings/20261013-agent-m484-bug-m434.md`）。

套件的口径：**每个场景启动（含 `restart` 重启）过就绪门后，立刻把窗口经 AXSize 直写钉回
`tauri.conf.json` 的占位尺寸**（`run.mjs` 首启与 `restartApp` 两条路径；目标值从 conf 现读，不手抄
字面量）。通道是 M236 已验证的 `resizeWindowAX`（`lib/ax-window.swift`），不新增第二条 resize 通道；
钉尺寸的结果（回读生效宽高 + webview 重排 settle 耗时）并入 steps.md 的「前台焦点」证据行。两个
如实登记的边界：① 屏幕放不下该尺寸时窗口管理器会钳制，生效值 ≠ 请求值会在证据行标 ⚠（坐标场景
按生效值漂，那是环境信号；写通道的瞬时 -25200 的重试与归类见下段）；② 写入后 webview 有 ≤2s
重排过渡，`pinWindowSize` 轮询「铺满 ≤4px」最多 6s，等不到也只在证据行标 ⚠、不判死。**豁免**：
`126-window-geometry` 不钉——它的判据本体就是
启动尺寸行为本身（首启 90% / 存档恢复 / 越界钳制 / 损坏回落），钉了它每一步几何断言必红；豁免是
`run.mjs` 的显式清单 `NO_PIN_WINDOW_SCENARIOS`（tower 已批此口径；新增豁免必须附同等理由）。

**AXSize 写通道的瞬时 -25200：有界重试与归类**（M764）：`AXUIElementSetAttributeValue(AXSize)` 会
**间歇性**报 `AXError -25200`（`kAXErrorFailure`）。2026-10-28 的 117 连跑 4 次全部倒在第 1 步
`resizeWindow`，而同一 run 的预检 `pinWindowSize`（同脚本、同 pid）却成功，run 结束后在同一实例上
手工调用 8/8 成功——失败状态只存在于调用时刻，**不是产品缺陷**；2026-10-27 的 117 / 39 / 126 同族
（finding `.tower/comms/findings/20261028-worker-rmachine-multiline-ax-v-bug-resizewindow-axsize-25200-117-39-126-m763.md`）。
套件的口径（`lib/drive.mjs` 的 `writeWindowSize`，`resizeWindowAX` 与 `pinWindowSize` 共用）：

- **重试**：至多 3 次尝试、间隔 400ms（≥300ms 是合同下限，`lib/drive.test.mjs` 钉住）。不加长
  固定 sleep（每次 resize 都付代价，且不解决调用时刻的瞬时性），也不做无限重试。
- **成功判据只有一条**：回读 `size=<w>x<h>` 等于请求值。重试过的把逐次 err 与回读写进步骤证据
  （`#1 失败（…）回读 无；#2 已写入（回读 1200×800）`）；首次即成功时返回行与旧格式一字不差
  （证据不膨胀）。
- **归类**：3 次都**没写进去**（swift 非零退出 / 输出没有 `size=` 回读行）⇒ `InfraError` → 整场
  INVALID（退出码 2）——环境 / 通道项，**不是**场景断言 FAIL，复跑即可，不计产品失败。写入被接受
  但回读始终 ≠ 请求值 ⇒ 就是上面「窗口几何的确定性」①的钳制边界：返回行明确标 ⚠ 并写出请求值与
  生效值，几何断言对生效值判，**不**升级成错误（升级会让屏幕放不下 1200×800 的机器整轮 INVALID，
  而它今天只是一条 ⚠ 证据）。
- **不许用「删掉 / 跳过 resize 步」绕这个 flake**：117 一类场景的像素判据以前置几何为前提。耗尽
  的证据在 steps.md 的步骤结果与错误文本里（逐次 `#N` 的 err 与回读），归因不必回真机加探针。

**副屏放置（opt-in，`LUMIR_ACCEPTANCE_DISPLAY=secondary`）**：多显示器时把验收窗口放到
**当前焦点窗口所在屏之外**的那块屏，让 Alex 在另一块屏继续阅读文档。默认关闭——不设变量时
一行都不执行，套件行为与之前逐字一致。

```bash
# 副屏实测 / 边读文档边跑批
LUMIR_ACCEPTANCE_DISPLAY=secondary node scripts/acceptance/run.mjs 271
LUMIR_ACCEPTANCE_DISPLAY=secondary node scripts/acceptance/run.mjs --batch core
```

- **取值是闭集合**：未设 / 空串 / `primary` = 关闭；`secondary` = 启用；其它值在**碰任何机器
  资源之前**退出码 2（拼错一个字母不能悄悄落回主屏）。
- **只动本跑批的验收窗口**：pid 来自 `launchApp`，窗口由 `ax-window.swift` 按
  `AXSubrole == AXStandardWindow` 选主窗；不遍历、不移动任何其它 app 的窗口。检测读数是
  `lib/ax-display.swift`（NSScreen + 系统焦点窗口的 AX 读数，Cocoa → Quartz 坐标在 Swift 侧
  折算好），选屏 / 钳位 / 回读判据在 `lib/display.mjs`（纯函数，`lib/display.test.mjs` 钉住）。
- **时机**：每次 `launchApp`（首启与 `do: restart`）过就绪门、钉完尺寸之后，抢前台之前。保留
  刚钉好的**生效尺寸**；落点是目标屏 `visibleFrame` 的左上角，尺寸超出可见区时逐维钳到可见区。
- **目标屏在本次跑批内固定**：第一次放置后沿用 `targetKey`，后续重启即使焦点已变成验收 app
  自己，也不会把窗口搬回用户屏；拔屏 / 换布局导致目标屏消失时才按当前焦点重选。**固定目标屏
  不绕过单屏检查**：跑批中拔屏退化成单屏时，即使固定的目标屏仍在清单里，下一场也直接
  `InfraError`（见下条）。
- **证据**：每一步的「前台焦点」行会多一段 `副屏放置：目标 #1 "…" …；焦点屏 #0 "…"（app pid，
  窗口 …）；窗口 x=… → x=…；写入 N 次；校验：回读在目标屏可见区内`；`run.log` 另逐次记
  `DISPLAY pid=… target=…#… before=… after=… already=…`。启动时先打印屏幕清单与启动焦点屏。
- **失败不静默**：单屏（`secondary` 需要 ≥2 块屏，**包括跑批中拔屏退化成单屏、即使已固定的
  目标屏仍在线**）/ 写通道耗尽 / 回读不在目标屏可见区内 / 写入后复核换了屏 ⇒ `InfraError`，
  该场 INVALID、整轮退出码 2，错误里带屏幕清单、焦点屏、前后 `window_bounds` 与逐次写入读数。
  启动前的单屏在**拉起之前**就退出，不浪费一次启动。
- **边界**：
  - **不等于不抢焦点**：`tryForeground` 照旧在每个场景就绪后把 Lumir 提到前台（`AXRaise` →
    System Events `set frontmost`）；`doubleClick` / `drag` / `click.modifiers` / CGEvent 滚轮等
    真实指针通道仍要求窗口在前台 / 是 key window。副屏只决定窗口落在哪块屏，不改变这条纪律。
  - **126-window-geometry 不移动**：它的判据本体是「启动几何 + 主屏工作区比例」，窗口被挪到
    别的工作区会让 oracle 失效；该场景在副屏模式下会打一行「跳过」并保持启动位置（与
    `NO_PIN_WINDOW_SCENARIOS` 同一豁免理由）。`screenWorkArea()` 也仍读**主屏** `visibleFrame`
    （M437 的口径），几何比例类判据不要与副屏模式混用。
  - 窗口落在副屏后，`window_bounds` / 像素坐标断言仍按 AX 读数判；**不要**把主屏工作区的绝对值
    写进场景。目标屏可见区放不下套件钉的 1200×800 时窗口会按目标屏钳小（与主屏放不下的既有 ⚠
    边界同档），坐标 / 像素类场景按生效值判——要跑这类场景请用能放下 1200×800 的副屏。
  - 若两块屏 backing scale 不同，移动后 webview 会重新排版一拍，由后续 `settle` 吸收；本机两块屏
    均为 scale 2，混合 scale 现场未单独验证。

**钉尺寸不许落在启动恢复窗口里**（M516）：钉窗口是**写**——它触发 relayout，而产品的启动
恢复段就在就绪门之后跑：`applyVault`（`src/main.ts:2769-2840`）先
`emitReadiness("vault-ready")`（`:2792`）与 `tree.setVault`（`:2813`）**再**起
`void switcher.onVaultLoaded(...)`（`:2836`）的会话恢复段（批量存在探测 `fs_paths_exist` +
建壳都在这一段里）。因此**门必须落在恢复段自己的终态上，不能落在 `vault-ready` / vault 入口
节点上**——那两个信号都在恢复段之前出现，按它们放行等于没等。套件口径：seed 里带会话标签的
场景（`seedHasRestoredTabs`），首启与 `restart` 两条路径都在就绪门之后先过 `drive.mjs` 的
`waitStartupRestore`（等标签条建壳出现标签且读数不变），再过 `pinWindowSize`；无标签可恢复的
场景不付这个等待。门的读数是正观测（「> 0 且不变」= 恢复计划已落定），超时只落一条 ⚠ note、
不判死——恢复为空还是产品真丢标签，判定权在场景自己的断言。等待耗时写进 steps.md 的证据行。

**场景 fixture 必须在起 app 之前落进 vault**（M516，场景 49「3 个非 md 标签丢失」的真因）：
`fixtures:` 是场景的**初始状态**声明——`.md` 由 `resetVault` 铺，非 `.md`（`x.jsonc` /
`var-highlight.js` / `.gitignore` / `notes.txt` …）由 `run.mjs` 在起 app **之前**逐条
`copyFixture` 重拷。产品在**打开 vault 时**做首次枚举与会话恢复，晚于它的拷贝会让「以初始
状态为判据」的场景拿到缺文件的 vault：场景 49 的 46 标签会话种子里那 3 个非 md 文件当时还
不存在，恢复段的「在不在 vault 内」探测如实判它们不在场并丢弃 ⇒ runner 启动恒出 43/46。
这句此前在 `execute.mjs` 的 `runScenario` 开头（**起 app 之后**），与 `app.mjs` 的
`resetVault` 注释里写着的「copyFixture 在本函数之后重拷」漂了位置（REVIEW.md 「同一语义两处真源」条同族）。
**排查口径留给后来者**：M513 曾把 43/46 归因于 M491 的钉窗与启动恢复窗口重叠，M516 用
「启动后 10s 内零 AX 活动」的对照实验否掉了这个归因（同一 vault、同一 seed，照旧 43/46）；
判「套件某一步是否扰动产品」时，先做一次把该步整体拿掉的对照，别拿时间线吻合当证据。

**磁盘水位绕过**：`LUMIR_ACCEPTANCE_ALLOW_LOW_DISK=1` 可越过 2G 阈值，**只在 target 已热、本次不会
触发 Rust 重编**（实际磁盘需求仅几 MB）时使用；绕过会写进 run.log 留痕，不静默。

### 跑批独占锁（`/tmp/lumir-acceptance-rmachine.lock`，M357）

**真跑批（非 `--check` / `--list`）启动时套件自己持锁**，全机同一时刻只允许一个 runner：

| 情形 | 行为 |
|---|---|
| 建锁 | `mkdir /tmp/lumir-acceptance-rmachine.lock`（原子；`EEXIST` = 已被占），随后写入 `pid` / `startedAt` / `cwd` 三个文件 |
| 锁在、pid 存活 | **拒绝启动**：持有人信息（pid / 启动时间 / cwd）走 stderr，退出码 2（并入「运行失败」） |
| 锁在、pid 已死 | 视为崩溃残留：打印被回收的持有人后删掉重建，本次照常跑 |
| 锁在、读不到 pid | 拒绝启动并提示「确认无人在跑后 `rm -rf`」——不贸然接管（宁可挡住，也不冒双跑风险） |
| 释放 | 正常结束 / 断言失败 / 异常 / `SIGINT` / `SIGTERM` / `process.exit` 兜底，全覆盖；删锁幂等，且只在锁里记的还是自己 pid 时删 |

**为什么这是门禁而不是又一条纪律**：套件的隔离只到「配置目录 + vault + 端口」这一层，而合成 vault 与
dev 端口是**全机共享**的，`reclaimPort()` 只在两个 app 实例同时活着时拦得住——两条跑批只要先后错开启动
就都能过预检，随后互相 `resetVault()`，产出一串与真实产品缺陷无法区分的假 FAIL（2026-10-07 实证：约 25
条假 FAIL 作废，finding `.tower/comms/findings/20261007-worker-ftr1-bug-worktree-vault-1430-fail.md`）。

**claim / 释放纪律（本次更新）**：跑批串行**已由 runner 强制**。跨 agent 的「我要跑真机」广播与
`/tmp/lumir-acceptance-rmachine.lock` 的**手工 claim 只剩一种用途**——长时间独占机器但不经 runner 的活儿
（典型是 `cargo build` / `cargo test` 打满 CPU），那类仍按老纪律手工 claim、跑完释放并广播
`resource-release`。**跑批本身不要再手工 claim**：runner 会拿锁，而你先占着锁会让它认出一个「活着的
持有人」并拒绝启动。要手工 claim 就用与 runner 同形的写法（`mkdir` + `echo $$ > …/pid`），这样两边读懂
同一份锁。

**并行怎么放行**：`LUMIR_ACCEPTANCE_VAULT` 显式覆写成**别的** vault（不等于 `lib/util.mjs` 的缺省值）时
跳过锁——跑批声明了自己那套 vault。把 `LUMIR_ACCEPTANCE_VAULT` 设成缺省值本身不算覆写（仍旧持锁）。

**活动 runner 登记与暂停锁（change add-acceptance-installed-app-pause）**：每条真跑批启动时在
`/tmp/lumir-acceptance-runners/<pid>.json` 登记（mode / vault / startedAt / cwd），退出时只删**自己
pid** 的那一份；pid 已死的残留不删、也不再当成「有人在跑」。`--pause-installed` 的暂停段另持
`/tmp/lumir-acceptance-installed-pause.lock`（`mkdir` 原子）——暂停必须全机独占：有任何别的活动
runner、或读不出 pid 的登记，暂停拒绝；普通跑批启动时若暂停锁的持有人活着也拒绝（暂停窗口内）。
两条普通跑批之间不受影响（自定义 vault 并行照旧）。
端口是第二份共享资源：要真并行还必须**同时**覆写 `LUMIR_ACCEPTANCE_PORT`，否则 `reclaimPort()` 会按
「端口被非本 worktree 的进程占用」报错（报错不静默，但那次跑批起不来）。

**已知边界**：`SIGINT` / `SIGTERM` 只释放锁，**不回收**已起的 app 实例。`--keep-app` 同理：锁守的是
**runner 的执行窗口**，不是 app 的生命周期，进程退出即释放锁。留下的实例此后怎么处理，M478 起分两段：
下一次跑批的**起跑自检**先挡（同机任何 Lumir 实例在场都拒跑并给出 pid，见上表「同机已有 Lumir
实例」行）；清掉之后 `reclaimPort` 仍按老口径回收**本 worktree** 的残留、对别的 worktree 的按错因
报错（不静默）。⇒ `--keep-app` 之后想再跑批，得先自己退出那个实例。

### 被挡住的非在途实例：可代为正常退出（M689，Alex 2026-10-24 裁决；仅前台跑道）

> 本节只适用于**前台跑道**。计划里只含后台跑道（含能力探针）时起跑自检不拒跑，也就没有「被挡住」这回事，口径见「输入投递」节「外来实例」一段。

起跑自检（`assertNoForeignLumir`）会把同机任何 Lumir 实例都挡住（见上表「同机已有 Lumir 实例」行）。
挡住之后按**实例归属**分三档处理，不要一律 `kill`：

| 情形 | 做法 |
|---|---|
| **自己的实例**（本 worktree / 本任务起的，含 `--keep-app` 留下的） | 自己退出：⌘Q（或应用「退出」菜单），核实进程退出；退不掉再按自己的进程组 `kill -- -<pgid>`（口径见「已知边界」的清理条） |
| **非在途任务的 dev 实例**（别的 worktree 的 `target/debug/lumir`、别的批漏清的实例） | **可代为正常退出**（Alex 2026-10-24 裁决）：⌘Q / 应用「退出」菜单，**禁止 SIGKILL**；随后核实进程退出，并在完工报告 / 消息里登记（pid、二进制路径、起于何时、归属判据） |
| **归属无法确认 / 可能有人正在用 / 可能属于在途任务** | 停止操作该实例，先只读核查下面三类证据，不自行退出。只在缺少本人才能补充的信息时询问。 |

**「非在途」怎么判**：三样证据一起看，缺一样或互相矛盾就归入「归属无法确认」——

1. **它在哪个 worktree**：dev 实例的命令行只有 `target/debug/lumir` 这一段，不含 worktree（Tauri CLI
   以相对路径起，裸二进制同理；见「运行环境是隔离的」节末段）——用 `lsof -a -p <pid> -d cwd` 读它的
   cwd，落在哪个 worktree 的目录树里（根或 `src-tauri/`）就是哪个起的；再确认那个 worktree 没有
   在途任务（不确定就问编排方；`mtime` 只能当线索、不能当依据）。
2. **起于何时**：`ps -axo pid=,etime=,command=` 的 `etime`——几分钟前刚起的更可能是别人正在跑的批。
3. **有没有人在用它**：前台是不是它、有没有近期键鼠输入（有人正在 dogfood / 演示时，退出会打断人）；
   本机是否正有别的验收批（`/tmp/lumir-acceptance-rmachine.lock` 里的 `pid` / `cwd`）。

**怎么正常退出**：判据只看结果——app 走**自己的退出路径**退出、进程真的消失；通道自选：KimiCU 按
pid 发 `cmd+q`，或先按 pid 取前台（`System Events` 的
`set frontmost of first process whose unix id is <pid> to true`）再发 ⌘Q。**MUST NOT** 用
`osascript -e 'tell application "Lumir" to quit'` 这类**按名字**的 Apple Event：dev 实例没有自己的
bundle 身份，按名字解析会落到安装版（激活一律用按 pid 的
`set frontmost of first process whose unix id is <pid> to true`），而且 Apple Event 直连 `terminate:`、**不经过 ⌘Q 那条菜单守卫**——dirty 时它照样退出，正好是
「丢数据」的那条路（`src-tauri/src/lib.rs` 的退出守卫注释：`applicationWillTerminate` 不产生
`ExitRequested`）。

**核实退出**（别只看窗口消失）：`ps -p <pid> -o pid=,command=` 空输出，且同一条扫描里该二进制路径
不再在场（与起跑自检同一判据 `lib/app.mjs` 的 `listLumirInstances()`，不另写一套）；顺带看一眼有没有
残留的 `pnpm tauri dev` 祖先进程——正常情况它随 app 退出一起结束，仍在场就按「正常退出未完成」停手，
不要顺手收它。重跑套件时 `assertNoForeignLumir` 会再核一遍：预检过了是最硬的核实。

**异常边界（任一命中即停下该实例的操作并保留现场）**：

- **退出被未保存修改挡住**：dirty 时 ⌘Q 会被产品的退出守卫拦下并显示**居中的退出确认弹框**
  （change add-quit-save-all-dialog-nov27：标题「有未保存的修改」，只有「保存全部并退出 / 取消」
  两条动作，不提供「丢弃修改」）；关标签 / 切 vault 还会出现「保存并关闭 / 放弃修改并关闭 / 取消」
  与「保存并切换 / 放弃修改并切换 / 取消」三出口卡片（D92/D93 与 D109/D110）。**不得选择丢弃更改**
  ——不点任何「放弃修改」出口；也不要代点「保存全部并退出」（真实 vault 仍只读，不能替人写盘）。
  保留现场，不为继续测试而要求用户处理真实文稿；
- **归属无法确认**（上面三样证据拿不齐或互相矛盾）；
- **正常退出失败**（无窗口可 ⌘Q、应用无响应、发了 ⌘Q 进程仍在）：不要用 SIGTERM / SIGKILL 补刀。

先在许可范围内只读查证归属、失败原因和进程是否仍在，告知真实阻塞，继续无关工作。仅需要 Alex 独有的信息、决定或操作时才问，例如必须由本人处置的未保存内容。核查不授予退出、重试或写盘权限；真实 vault 仍**只读**。

**安装版不适用通用代退**。空闲、非前台、看不到脏标记都不能证明数据已保存。不得用 Apple Event、进程信号或点击放弃代替下节受保护的流程。

### 安装版显式暂停（`--pause-installed`，change add-acceptance-installed-app-pause；仅前台跑道需要）

```bash
node scripts/acceptance/run.mjs --pause-installed --batch core
```

**目的**：独占批次仅剩常驻的 `/Applications/Lumir.app` 阻挡时，agent 主动选择此通道。先把
安装版**按请求**暂停（保存全部 → 正常退出），再照常跑隔离验收。Alex 2026-11-26 的决定：
**退出后不需要恢复**（「如果我需要用安装版我会自己启动」），因此本通道没有恢复 / 重开 /
LaunchServices 复原 / `--recover-installed` 之类出口；崩溃 / 断电同样没有恢复入口，也**不得**
因此伪造成功。

| 合同 | 机器判据 |
|---|---|
| 默认行为不变 | 没有显式请求不暂停；`--check` / `--list` 不碰安装版。仅后台批次即使带请求也不退出安装版 |
| 只认唯一、canonical 的 `/Applications/Lumir.app` | `discoverInstalledApp`：dev 实例 / 验收 bundle / 别的 `.app` 副本 / 多实例 / pid 或 startedAt 读不到 / bundle id ≠ 产品 id ⇒ **退出码 2、零副作用**（不激活、不点菜单、不 ⌘Q） |
| 保存前与 ⌘Q 前复核身份 | `verifyInstalledTarget`：pid + startedAt（±2s，抗 pid 复用）+ app 根 + bundle id；任一变化即停手 |
| 保存屏障 | 经原生 **File → Save All**（按 pid 走 Swift Accessibility helper `lib/ax-menu.swift`，与场景 880/880b 的 `clickMenuItem` 同一实现）触发产品侧 `document.save-all`。产品维护**追加式**状态日志 `save-all-log s<seq>:g<代次>:<状态> …`（视觉隐藏、AX 可达）。触发前读基线（最后一条的 seq / 代次）；触发后**第一条新记录必须是 running**，锁定它的代次 G，随后只接受 **G 的 ok**。直接出现更高代 ok、同一代次旧 ok、`busy`（并发被单飞拒绝，即使之后有别代 ok）、`failed`、缺日志 / 空树 / 读失败 / 超时 ⇒ 不 ⌘Q、不跑批。屏障本身含 saveAllDirty → 标签会话真实 flush → 阅读位置真实 flush → 后端 dirty 镜像同步；两个 flush 的 `false` 来自后端的**真实磁盘写结果**（不是「resolved 即成功」） |
| 只用按 pid 激活 + 正常 ⌘Q | System Events 按 `unix id` 置前（MUST NOT 按名字）；`press_key` 发真实 `cmd+q`（走菜单守卫）；等**原 pid** 消失。**禁止** Apple Event quit / SIGTERM / SIGKILL / pkill，禁止绕过 dirty 守卫 |
| 保存或退出受阻 | 退出码 2、**现场原样保留**（不代点「放弃修改」、不补刀）；安装版仍开着，由用户处置 |
| 暂停后仍是原样的 preflight | 暂停结束（安装版退出）后 `preflight()` / `assertNoForeignLumir` **原样执行**；验收仍隔离 XDG / 合成 vault / 独立端口 |
| 绝不恢复 | 成功 / FAIL / INVALID / SIGINT / 异常都不重开安装版，保留原退出码；收尾与 `run.log` 明确写「安装版已按请求保持关闭，需时由用户自行启动」 |
| 全机独占 | 独立暂停锁 `/tmp/lumir-acceptance-installed-pause.lock`（`mkdir` 原子）+ 活动 runner 登记 `/tmp/lumir-acceptance-runners/<pid>.json`：第二次暂停、暂停与普通跑批并发都拒绝；自定义 vault 的普通并行保留（两条普通跑批互不阻塞，只在暂停窗口内被挡） |
| 锁只释放自己的 session | 暂停锁 / runner 登记都核对 pid：不是自己的不删；崩溃残留（pid 已死）由下一次判据回收 |
| 证据口径 | `INSTALLED-PAUSE phase=…` 行只写 pid / app path / bundle id / 阶段 / 计数 / 错误；**不写**真实 vault 名、标签标题或正文；安装版阶段默认不截图（AX 一律 `mode: "ax"`） |

**边界（如实登记）**

- 安装版必须是**含 `document.save-all` 的构建**（本 change 起）。旧构建没有 File → Save All，
  暂停会在 helper 找不到菜单项处退出码 2（不碰文档、不 ⌘Q）——重新安装当前构建后再用。
- 完成信号是**归属日志**（`save-all-log … g<代次>:ok`），不是 toast 文案：安装版可能来自另一个
  文案版本，文本判据会失效或误判；日志由产品 `src/save-all.ts` 追加维护，旧信号 / 跨代信号 /
  busy 被别代 ok 覆盖在结构上无法冒充。安装版必须包含该日志的构建（本 change 起）；旧构建会在
  「找不到状态日志」处退出码 2（零副作用）。
- 菜单可达性走**按 pid 的 Swift Accessibility helper**（`lib/ax-menu.swift`，与场景 880/880b 的
  `clickMenuItem` 同一实现）：KimiCU 的 AX 文本把整条菜单栏折叠成一个 `AXMenuBar` 节点，
  `AXMenuBarItem` / `AXMenuItem` 不是可点节点，按节点轮询永远等不到。helper 找不到菜单 / 菜单项
  即退出码 2（错误带现有标题），**不退回快捷键**（该命令按设计没有默认键位）。需要辅助功能权限
  （与 `resizeWindow` 同一前提）。
- **真实安装版整链路已于 2026-11-27 用 0.20.0 验过**：隔离 XDG + 合成 vault 中，脏文档经
  File → Save All 落盘，状态日志完成同代 `running → ok`，原 pid 正常退出，随后 47b PASS 且安装版保持关闭；
  证据 `.local/acceptance/2026-11-27-installed-pause-positive/`。另把隔离 `vault-sessions/` 收紧到 0500，
  真实会话写入失败使 `g1 failed`、runner 退出码 2、原 pid 保持运行且不跑场景；恢复权限后用应用自身
  Quit 菜单正常退出，证据 `.local/acceptance/2026-11-27-installed-pause-flush-failure/`。0.19.0 缺状态日志的
  零退出反例在 `.local/acceptance/2026-11-27-installed-pause-legacy/`。
- 与旧口径的分工：ad-hoc 的「代为退出安装版」仍按上一节的授权边界执行；本通道只服务
  `--pause-installed` 的跑批前置。

### 运行环境是隔离的（这些事一起保证可复现）

| 隔离项 | 做法 | 为什么 |
|---|---|---|
| 配置目录 | app 进程带 `XDG_CONFIG_HOME=<结果目录>/../env` 启动，套件自带 `config.json`；**每场景清空其中的 `recovery/`、`vault-registry/`（含更名前的旧目录 `workspaces/`）、`vault-sessions/`、`window-state.json`** | `src-tauri/src/config.rs` 优先读 `XDG_CONFIG_HOME`；用户的 `~/.config/lumir` 全程不读不写。三个子目录都必须清：崩溃备份在配置目录下而非 vault 里（不清会让上一场景的备份串场——实证：08c 恢复出了 keys.md 的内容）；`vault-registry/` 决定列表浮层有几行、按路径命中哪个 id；`vault-sessions/` 决定装载后恢复哪些标签。后两者是 M164 补的（多 vault 场景会预置它们，残留会让下一场景看到上一场景的 vault 列表与标签）。旧名目录一并清是 M248 补的：迁移场景 48 把注册项预置在 `workspaces/` 里等 app 搬走，只清新名会让它残留到下一场景。`window-state.json`（M437）是主窗口尺寸的存档：M434 起启动尺寸「有档按档、无档按工作区 90%」，残留会让下一场景的首启读到上一场景的窗口尺寸 |
| 验收 vault（两个） | `/tmp/lumir-m102-acceptance` 与 `/tmp/lumir-m102-acceptance-b`，每次运行把 vault **根下全部条目（含子目录递归）清空**，再重铺 `fixtures/` 与 `fixtures/second-vault/` 的 `.md` 副本 | 合成 vault；用户真实 vault（真实路径按信息卫生纪律不落库）永不写入。两个 vault 的入口（`resetVault` / `resetSecondVault`）共用同一道白名单护栏 `assertVaultPathAllowed`：`realpath` 后必须严格位于 OS 临时根（`os.tmpdir()` / `/private/tmp`）或 `repoRoot()/.local/acceptance` 之下**至少一层**（`/tmp`、`/Users`、`/Volumes` 根本身与相对路径一律拒绝），且第二个 vault 不得与第一个同路径。第二个 vault 是多 vault 场景的切换目标，文件名与第一个刻意不重叠。**第一个 vault 自 M489、第二个 vault 自 2026-12-10 起连非 `.md` 产物一起清**（此前根下残留的 `.gitignore` / `x.jsonc` / `huge.log` / `pasted-*.webp` / 空目录会跨场景污染断言）；非 md fixture 由 `fixtures:` 在起 app 前重拷，新场景 MUST NOT 依赖残留（`resetVault` / `resetSecondVault` 的注释是这条口径的 canonical 居所） |
| 孤儿进程 | 批次收尾巡检 `ps -o pid,ppid,etime,command \| grep -E 'playwright\|chromium\|vite preview'`，回收 ppid=1 且 elapsed >1 天的孤儿；别碰 Alex 的 dogfood 实例（1420 端口的 vite / `target/debug/lumir`） | 残留的浏览器 / dev server 会占内存与端口，且让下一次跑批的前台归属不可判 |
| target 纪律 | 每个 worktree 同一时刻至多一份 cargo target；最后一次 cargo 门禁跑完立即删 target 并广播释放；进真机验收前 `df -h`，<3G 不起构建。不跨工作树共享 target。显式指定 `CARGO_TARGET_DIR` 或 `CARGO_BUILD_TARGET_DIR` 时，`scripts/gate.sh` 跑前刷新本包 `build.rs` 触发重编；门禁外单独跑 Cargo 不含这步保护，仍须核对测试二进制 mtime 晚于本轮最早源码改动，或跑前 `touch` 目标源码触发重编。会话专用包仍用独立空目录 | 拿不出「本轮确实重编译」的证据就不算跑过——cargo 会拿 target 里既有产物的 fingerprint 判本轮已最新（M372 假绿现场） |
| 端口 | dev server 走 `LUMIR_ACCEPTANCE_PORT`（默认 1430），经 `--config` 覆写 | 绝不与 Alex 手头的 `pnpm tauri dev` 抢 1420 |
| 跑批串行 | 真跑批持 `/tmp/lumir-acceptance-rmachine.lock`（缺省 vault 下强制；显式覆写 `LUMIR_ACCEPTANCE_VAULT` 则跳过，见「跑批独占锁」） | 上面三项都到位也只保证「一条跑批内部」不串扰——两条跑批之间共享 vault 与端口，靠人工约定会漏，故由 runner 强制 |
| dev server watch | 验收实例的 vite 忽略 `**/.tower/**`、`**/.local/**`、`**/dist/**`、`**/playwright-report/**`（`vite.config.ts` 按 `LUMIR_ACCEPTANCE_PORT` 在场判定，只有验收实例装得上；`app.log` 里有一行 `[vite] 验收模式 watch-ignore 生效` 作正向见证） | 同机别的 agent 在自己的 worktree 里 checkout / 构建时写下 `.html` / `tsconfig.json`，会让验收实例的前端整页重载、把正在跑的场景打断，产出与产品缺陷无法区分的级联假 FAIL（2026-10-07 实证：一次跑批的 18 条 reload 全部来自 `.tower/worktrees/` 下） |

**dev server watch 的隔离（M359，finding 已闭环）**：runner 以仓库根起 vite，`.tower/worktrees/**`
原本就在 watch 面内——同机别的 agent 连跑批都不用跑，只要在自己 worktree 里 checkout / 构建，写下的
`.html` / `tsconfig.json` 就会让验收实例整页重载。重载 = 前端在**同一个 Rust 进程**里重新启动，
菜单、行内输入框、焦点这些瞬时界面状态全灭，而 vault 与会话是持久的、画面看起来与重载前一模一样，
于是失败的形态是「一步开菜单、下一步点不到」这类与产品缺陷无法区分的级联（finding
`.tower/comms/findings/20261007-worker-rfn1-bug-dev-server-watch-tower-worktrees-agent-html-tsconfig-reload.md`，
2026-10-07 现场场景 47 的 17 条 FAIL 即此）。

防线落在 `vite.config.ts` 的 `server.watch.ignored`，只在 `LUMIR_ACCEPTANCE_PORT` 在场时生效
（该变量由 `run.mjs` 在真跑批开机时落进 env，随 `pnpm tauri dev` 传给 vite；Alex 手头的
`pnpm tauri dev` 不经过 runner、不带这个变量，`server` 段因此逐字节不变）。

判据形态（**这次加固的验收口径**）：跑批期间向 `.tower/worktrees/` 下自建的探针目录**同法**写
`.html` / `tsconfig.json`——加固后 `app.log` 一次 `page reload` / `forcing full-reload` 都没有，
未加固的对照跑里同一次注入必然出现（对照证据 `.local/acceptance/m359-run-control/`、
加固证据 `.local/acceptance/m359-run-fixed/`，均在本地、git 外）。「一次都没有」这条负向判据
因此有区分度，而不是「探针根本没生效」（REVIEW.md 「断言等价于子串 / 读不到当成空」条）。

边界：忽略面只覆盖同机写者的**产物目录**。跑批期间改写**被测 checkout 的非忽略路径**（`src/`、
`index.html` 这类真正被服务的源码）仍会重载——那是合法 HMR，不该被忽略。第二道防线（场景中段探测到
重载就显式判一条「环境重载、非产品缺陷」的 FAIL）**未实现**：本 mission 修的是成因，见下文「已知边界」。

app 进程的定位用**进程组**（`pnpm tauri dev` 以 detached 起，自成一组）：Tauri CLI 以相对路径
`target/debug/lumir` 起子进程，命令行里没有 worktree 路径，按路径区分会误抓 Alex 手头那份实例。

## 输入投递（跑道、能力类、能力清单）

本节是真机输入投递的上位口径（change background-acceptance-lanes-dec20）。它把三件事分开，工具升级时只动第 2 件：

| 层 | 回答什么 | 随工具变吗 | 居所 |
|---|---|---|---|
| 需求 | 场景需要什么输入 | 不变 | `lib/delivery.mjs` 的动作 → 能力类映射 |
| 能力 | 当前工具实际能做什么 | 变，由探针实测 | `capabilities/<驱动>.json` |
| 调度 | 哪些场景能与人并行 | 不变，由前两层推导 | `run.mjs --lane` |

### 原则

- **打扰最少**：能后台投递就不前台；能用无障碍动作就不用指针。
- **后台不变量是机器可判定的**：后台跑道里被测实例不得成为前台；套件自己的系统级输入（CGEvent、抢前台）在后台跑道里直接抛错（`lib/delivery.mjs` 的 `assertSystemInputAllowed`，注入函数与 `tryForeground` 都过这个闸口）。守卫每步读前台，变成被测实例即该场景 INVALID（环境项，不是产品 FAIL），证据写明是哪一步。
- **只认实测，不认自报**：工具回「已发送」不算数；探针判据是界面状态真的变了，加上前台是否变化。

### 能力类（小闭集）

`keyboard`（键盘输入到已聚焦控件）、`press`（按下控件，无障碍默认动作）、`set-value`（写控件值）、`text-locate`（文字定位：光标 / 选区落到指定文本）、`pointer-click`（指针点按，含双击 / 右键 / 修饰键 / 悬停）、`pointer-drag`（指针拖拽）、`scroll`（滚动）、`ime`（原生输入法输入；目前没有动作映射到它）。拆类须在报告里说明理由，遇到清单判断过宽的个案先加探针实验。

场景**不手写声明**：`do:` 步骤按 `lib/delivery.mjs` 的 `stepCapabilities` 推导能力类。映射描述「动作是什么」，与工具无关。两条安全缺省：

- **`type` 按驱动实际投递路径推导**：套件的 `type` 对编辑器节点带 index 注入，目标未聚焦时驱动要点击才能聚焦（指针点击，后台不生效）。因此编辑器没被前面的 `type` 聚焦（场景起点、或之间有 press / 指针 / 重启 / 打开 / 改配置）时记「键盘 + 指针点击」，连续 `type` 才是纯键盘。
- **未知动作 = 需要前台**。新增动作没进映射表，`lib/delivery.test.mjs` 里的「每个已登记动作都已归类」判红。
- 套件自带的系统级通道（`doubleClick` / `hover` / `drag` / `pointer` / `modifier` / `focusWindow` / 通知中心 / `channel: cgevent` 等）与工具无关，一律需要前台，即使清单里对应能力类后台可用。

`node scripts/acceptance/run.mjs --list` 每行列出场景推导出的能力类集合与跑道。
普通查询保留筛选结果；若驱动版本与清单不符或清单损坏，明确标为「跑道未确认」。查询成功只说明列举完成，不是运行资格。独立分批预览和正式执行仍须通过原漂移检查。

### 能力清单（探针实测）

`node scripts/acceptance/capability-probe.mjs` 对每个驱动、每个投递方式（后台 / 前台）、每个能力类跑一个最小实验，写出 `capabilities/<驱动>.json`：每格 `available` / `unavailable` 加一句实测依据，并记录驱动名、工具版本与探针时间。清单**只能由探针产出**，不手改。判据：

- 后台格：界面状态真的变了，**且**前台没有变成被测实例；
- 前台格：界面状态真的变了（前台已由探针先交给被测实例）。

探针自测用模拟驱动钉住「自报已发送但状态未变 ⇒ 不可用」（`lib/capability-probe.test.mjs`，反向必红）。没有清单的驱动视为「全部仅前台」，行为与引入本机制前一致。

**漂移门禁**：起跑时驱动报告的名字与工具版本必须等于清单记录，否则拒跑（退出码 2），提示重跑探针。不静默沿用旧清单。驱动需要支持 `<命令> info`，输出一行 JSON：`{"driver":"<名>","toolVersion":"<版本>"}`；不支持的驱动视为无清单。
注意：探针的 `--dry-run` 仅不写能力清单，仍会准备合成数据、启动应用并执行原生动作。只查版本与资格不能使用它。

### 跑道推导与 `--lane`

场景所需能力类在清单里全部「后台可用」、且不含系统级通道 ⇒ 后台跑道，否则前台跑道。没有手标字段。纯读盘 / 等待类场景（无任何输入需求）也属后台。

```bash
node scripts/acceptance/run.mjs --lane background   # 只跑后台跑道场景；可与人用电脑并行
node scripts/acceptance/run.mjs --lane foreground   # 只跑前台跑道场景（沿用机器窗口申报与锁）
node scripts/acceptance/run.mjs --lane all          # 缺省：先后台、再前台
```

后台跑道的实例以验收后台启动标记（`LUMIR_ACCEPTANCE_NO_STARTUP_FOCUS=1`，只由套件设置；Alex 2026-12-20 裁决，产品侧仅此一处跳过启动 `set_focus`）启动，并跳过 `tryForeground`。每个场景证据里单列「启动抢焦点：是 / 否」。

### 外来实例（安装版或别的 worktree 的实例在场）

起跑自检的判据由计划的跑道推导（Alex 2026-12-20 裁决，change background-acceptance-lanes-dec20）：

- 计划里含**前台跑道**：照旧拒跑，处置按下文「被挡住的非在途实例」与「安装版显式暂停」，口径不变。
- 计划里只含**后台跑道**（含能力探针）：放行。这不是绕过开关，是同一份判据的输入变了。
- 「不碰外来实例」靠结构保证而不是约定：驱动客户端（`lib/cu.mjs` 的 `restrictTo`）在后台跑道里只放行本次套件起的实例 pid，对别的 pid 拒发并判 INVALID；外来实例的 pid 与二进制路径写进 `run.log`（探针写 `capability-probe.log`），跑前跑后各核对一次它仍存活、pid 与路径不变；**不读取外来实例的界面内容**（它可能挂着真实 vault）。

外来实例在场是否影响后台读数，仍由实测判（tasks 6.5），结论决定是否放宽前台跑道的规则。

### 双条件对照

后台跑道的场景，**首次**（工具版本或场景文件变了也算首次）须在后台与前台各跑一次：读数（终态 + 逐条断言成败）一致才记入台账 `capabilities/<驱动>.lane-ledger.json`，此后只跑后台；不一致说明清单对该场景用到的能力判断过宽，场景自动降回前台，报告点名差异。处理办法是补一个更细的探针实验，不在场景里打例外。对照里的后台那次证据目录带 `@bg` 后缀。

### 驱动接口

驱动只负责「按指定方式投递」与「如实报告是否生效」，不替调度层抢前台。套件对驱动的调用在后台跑道里带 `delivery: "background"`；驱动回执带 `delivery` 与 `verified`（驱动自己验过落地为 true，只能报「已发送」为 false）。前台投递由调度层负责：先 `tryForeground`，再调驱动。各驱动自己的翻译细节与已知边界见 `scripts/acceptance/drivers/<驱动>/README.md`。

### 模拟点击探针（`do: simulateNotificationTap`，change add-acceptance-tap-probe-dec23）

macOS 27.3 上套件点不到通知中心里的条目（见「已知边界」的 M752 条），「点系统通知」这一步此前只能人点。
探针把这一步机器化：**把一条模拟响应送进与真实 tap 完全相同的入队 / 归一化 / 处理链路**，因此
「点击 → 应用内后果」整条链路可以由机器驱动；人工只留给 OS 级那一小段。

**链路（一步都不绕过）**：套件原子写触发文件 `<隔离配置>/lumir/acceptance-tap-probe.json` → Rust 侧
`acceptance_tap_probe` 线程读到 → `cron::normalize_action(系统默认动作标识)` →
`notify::report_response(request_id, action)`（**与 macOS delegate 同一个入队函数**）→ 平台层缓冲与唤醒 →
`drain_platform_responses` → `handle_click_request` → `accept_click` → `handle_click`。探针源码里不出现
`handle_click`（`build-bundle.test.mjs` 的源码级判据钉住这一点）。

**隔离**：只在 `--features acceptance-tap-probe` 的验收构建里编译（唯一打开点是 `build-bundle.mjs`），
且与非 debug 构建同时出现即 `compile_error!`。不带该 feature 时：模块不存在、触发文件无人读、
`notify::report_response` 的调用点仍只有 macOS delegate 与非 macOS 的逐条等待线程两处、`cron_click`
既不写 `simulated` 字段、白名单里也没有它。产物级读数：`bash scripts/acceptance/check-tap-probe-feature.sh`
（分钟级重构建，不进 quick）。

**诊断**：`cron_click` 多一个 `simulated=true` 字段，标明这条响应是模拟注入的。它只进诊断，判定与处置
一律不看它——场景据此区分「模拟点击」与「真实点击」，不会把探针读数冒充成用户点击。

**request_id 的来源**：`env:cron-state.json` 的通知台账（`notices` 段）。可靠的理由：条目在投递成功的同一
tick 随 `mark_fired` / `persist_state` 原子落盘（结果 / 失败通知同理），也就是「系统确认送达之后、任何点击
可能发生之前」磁盘上就有；它同时是产品跨进程通道自己读的那份真源（`resolve_context` 的
`state.notice(request_id)`），套件读的是同一个文件，不是另造一份映射。台账里等不到目标条目判 FAIL
（那说明通知没投递成功）；需要绝对确定时用 `requestId` 显式给。

**跨进程段落**（应用已退出）：套件自己重新拉起应用，再向**新进程**注入模拟 tap。新进程的进程内上下文表
是空的，`accept_click` 因此走台账、来源由链路自己判成 `relaunch`；`source` 键只把期望值写进回执与证据，
探针**不伪造来源**。

**不覆盖的一段**：OS 级的「用户在通知中心点这条通知 → usernoted 把响应投给本进程 / 按 bundle id 拉起
进程」。这一小段仍只能由真实点击覆盖。

**跑道**：`simulateNotificationTap` 归「需要前台」——它不经系统输入，但注入的响应会走产品自己的点击处置
（含 `focus_main_window`），后台跑道「被测实例不得成为前台」的不变量不成立。

**探针缺席的判据**：等不到回执 ⇒ `InfraError`（该场 INVALID、整轮退出码 2），不是产品 FAIL；重建验收副本
（`node scripts/acceptance/build-bundle.mjs`）即可。

**已用它替换人工点击的场景**：1324 / 1325 的落地通知点击、1336 的脚本结果通知点击；1332 是它的最小验证场景（到点通知 → 模拟 tap →
`cron_click(ok=true, action=run, simulated=true)` + `cron_run_started(trigger=click)`，全自动）。
252（应用退出后点击）尚未迁移：见该场景文件与本小节的「跨进程段落」。

## 场景格式

一个验收项一个 markdown，YAML front-matter 声明机器可执行部分，正文写人读说明。

```markdown
---
id: "01-mermaid-click"
item: 1                      # 验收项号（也是 run.mjs 的筛选键：三级里第二级的「item 项号精确相等」；多场景可共用一项）
title: Mermaid 图表点击进源码编辑
fixtures: [mermaid.md]       # 场景开始前覆盖进验收 vault 的 fixture
open: mermaid.md             # 用左栏点击打开的文件
marker: "Mermaid 场景"       # 等编辑器出现该内容才算打开成功
config: { keys: {...} }      # 可选：覆盖隔离 config.json（**起 app 之前**写，不触发重跑 app）
seed:                        # 可选：预置隔离配置里的注册表 / 会话（**起 app 之前**写）
  registry:
    - { id: acc-a, path: $vault, lastOpenedAt: 1757000002000 }
  sessions:
    acc-a: { tabs: [tabs-a.md, tabs-b.md], active: tabs-b.md }
steps:
  - name: 渲染态              # 人读的步骤名，步骤下所有断言都挂在它下面
    expect:
      - label: 图表 widget 存在
        ax: { has: 'help="```mermaid' }
      - label: 源码未显露
        editor: { not: "A[入口] --> B[出口]" }
      - shot: 渲染态           # 截图证据（同时存 AX dump）
  - name: 点击图表
    do: click
    target: { role: AXGroup, help: "/```mermaid/" }
    expect:
      - label: 点击后源码显露
        editor: { has: "A[入口] --> B[出口]" }
---
```

**失败后的推进口径**：`do` 动作抛错时记录一条 `[动作]` FAIL 并跳过本场景后续 steps，避免失去前提的
步骤继续等待并制造级联失败；`expect` 断言失败仍继续收集，teardown 始终执行。`InfraError` 不走这条
分支，仍按「本次运行无效」抛回 runner 标 INVALID。

**实例 flavour 声明（`requires: bundle`，M605）**：通知点击类场景（170 / 171）在 dev flavour 下
物理上验不到——点击响应按 `com.apple.Terminal` 路由，本进程的点击等待收不到（见上「实例
flavour」）。这类场景在 front-matter 写 `requires: bundle`：dev 下 runner 直接把该场景标
`INVALID`（退出码 2，附复跑指引），不跑出一串与产品缺陷无法区分的 FAIL。`--check` 只接受
`bundle` 这一个取值（写错即报）。

**探针声明（`probe: partial-tree`，change fix-block-math-partial-tree-dec05）**：场景在 front-matter
写 `probe: partial-tree` 时，runner 才让 Vite 注入部分语法树探针 driver / 端点；driver 在
head-prepend 先于 app boot 执行，记录首次 load 事务、树覆盖事务与选择事务，报告写
`<隔离配置>/lumir/acceptance/partial-tree/partial-tree.jsonl`。普通场景完全无感；写错值由
`--check` 挡住。当前消费者是 990 / 991。

**步骤表必须写在 front-matter 内**（M543）：`loadScenario` 只解析**第一段** front-matter（首个闭合
`---` 之前），写到闭合 `---` 之后的 `steps:` 整表会被丢进正文、**完全不生效**——旧实现下这种场景
零断言判 PASS（158 的实证，M535 才补上场景本体）。三道防线现在都在：`--check` 挡「缺少 steps
（步骤表必须写在 front-matter 内）」，并在正文里出现顶层 `steps:` / `teardown:` 行时直接点出
「整表写在闭合 `---` 之外了」这一形态（比只说缺 steps 好排查）；真机跑批里同样的形态还会落一条
「场景零断言」FAIL（`runScenario` 的运行期兜底，与 `do: waitFor` 双空清单同一惯例），不再静默假绿。

### front-matter 的 `config:`（起 app 之前写）

`config` 里的键**在 `launchApp()` 之前**折进隔离 `config.json`（M284 起；早先它由场景执行期的
第二次写 + 一次 `restart` 生效，每个声明 config 的场景都多付一次重启）。语义因此更强：**app 的
首帧就是场景声明的起点**。允许的键是 `lib/app.mjs` 的 `SCENARIO_CONFIG_KEYS`（与 `writeConfig()`
的同名参数一一对应，`--check` 用同一份挡拼错），缺省不写 = 走应用出厂口径。

`harness`（M304，change add-harness-probe §11）是唯一的**嵌套**键：

`rawProviders`（change add-model-automation-settings-oct24 tasks §7.8）是 `config.harness` 下的一个**原样透传**入口：`{ <id>: { ...条目 } }` 直接并入 `providers` 表、放在具名键（`kimiModel` / `kimiModels` / `fixture`）之后，因此可以写**旧格式条目**（不带 `preset`）来验一次性迁移——具名键会先替条目补好 `preset`，构造不出迁移现场。**只验迁移时才省 `preset`**：新场景写条目一律显式声明 `preset`（`kimi` / `deepseek` / `generic` / `mock`），缺键会被装载期按 `generic` 处理并给 warning（条目仍在，但行为已不是你以为的那个预设）。
`{ provider, fixture, review: { provider, model }, loopMax, warnCtxPct, autoCompact, kimiModel, kimiModels, rawProviders }` → `[harness]` 节
（另有 `subagents` / `attachment_naming` / `web_access` 三个整表键，见下文各条；camelCase 键名映射到配置文件的 snake_case）。
**审批档位 / 沙箱级别 / deny / 命令规则不再是全局配置**（change replace-permission-modes-with-review-tiers-dec12 起，旧的
`permission_mode` / `permissions` 键随旧三档退役，`--check` 对它们出现即报错并点名新位置）：它们是**各 vault 的策略文件**
`<vault>/.lumir/permissions.json`，场景用**顶层** `policy:` 声明——`policy: { tier: review|ask|full, sandbox: strict|permissive|off,
deny: [...], grants: [...], commands: [{ pattern, decision: forbid|review|allow }], review_guidance: {...} }` 整表原样（JSON）写进策略文件，
**起 app 之前**（与 `fixtures` 同一时点，`resetVault` 整目录清空因此不串场景）。缺省不写 = 出厂口径（审查代批 + 严格沙箱）。
场景中途要换档（三档对照）就用 `do: vaultWrite` 写 `.lumir/permissions.json`（下一次判定即生效），与 chip 控件写同一份文件。
**怎么让一张人的批准卡出现**：vault 写工具（patch / create / move）属免审层、任何档位都直接执行；越界动作是命中必审规则的 `cli_run`
（`git push`、`curl -X POST` …，或 vault `commands` 里的 `review` 规则）与 `vault_delete`——`ask` 档直接进卡，`review` 档先交审查模型
（mock 的判定来自 fixture 顶层的 `reviews` 队列，元素形如 `{ "text": "{\"decision\":\"allow\",\"rationale\":\"…\"}" }`，与会话 `responses` 互不错位）。
**用 `sh` / `bash` 当桩命令名会被判「无法切段」**（非 `-c` 形态的包装器整条按必审处理）：本地桩请用 `python3 tools/x.py …` 这类非包装器命令。
`fixture` 写 `$fixtures/...` 只读引用套件 fixtures
目录（见下文「占位符」），mock provider 场景（70–77、87–98）是样例。**fixture 里的时刻记号**
（M616）：mock 脚本的字符串里可写 `$nextMinute` / `$nowMinute` / `$pastMinute`——与 `[cron]` 表
同名记号**同一份换算、同一个写入时刻**（`app.mjs` 的 `cronAtTokens`），写入配置前把记号换成
`HH:MM` 并落一份副本到隔离配置目录，`providers.mock.fixture` 指向副本。需要它的场景形态：
「对话式注册」的 `at` 在**模型的工具参数**里（fixture 是仓库里的静态 JSON），而「注册时未到点 /
今日已过点」必须按运行时刻算（场景 207–211）。无记号的 fixture 原样引用，既有场景逐字节不变。
`kimiModel`（M372，场景 99）
写了就构造 `providers.kimi` 节（model + 占位 api_key）——自定义模型 id（如 Kimi Code 订阅端的
`k3-256k`）的能力判定（effort 置灰判据）按 config 现算，不发消息就验得到；发消息的场景不会配
这个键。`kimiModels`（M373，场景 102；M381 起 config-only）把逐项 `{ id, effort, window }`
清单写进 `providers.kimi.models`——schema 的 model 维度：浮层模型段按声明清单列项，
effort 能力 / 上下文窗口按声明现算。**M381 起内置 preset 表彻底删除**：不写 `kimiModels`
= 空清单（+ 加载 warning + 浮层 D402 提示态）——场景 99 / 101 的配置链必须连带声明
`kimiModels`，能力判定才有输入。**只写 `kimiModels` 也会补上同一个占位 `api_key`**
（change add-model-automation-settings-oct24 起）：`configured` 要求 kimi 的 Key 非空，
没有 Key 的条目不会出现在模型 chip 的 provider 列表里（场景 90 正是「声明清单 → 切到
kimi」的形态）；显式写下的 Key 不被覆盖。mock provider 跑一轮会把**会话 wire 留存**写入隔离配置目录的
`harness/sessions/<vault 稳定 id>/<session_id>.jsonl`（首行 `session_open` 装配记录，其后逐对 `llm_request` /
`llm_response`，决策类落 sidecar）——留存断言写 `env:harness/sessions/*/*.jsonl`（`*` 是 per-vault 的
`<vault 稳定 id>` 目录层；schema 见 change
`reshape-harness-session-recording` 的 design §2；`resetHarness` 每场景清整个 `harness/`）。
**键序是字母序**（`serde_json` 的 Map 默认 BTreeMap）：同一个对象里写多个字段的**正则 / 子串**
断言必须按 `cache_write_tokens` → `cached_tokens` → `input_tokens` → `output_tokens` 这样的字母序写
（M443 实测：把 `cache_write_tokens` 写在 `input_tokens` 之后的断言恒不命中）。**多字段判据优先用
`file.jsonl`**（见「断言」表的 `file` 行）：它按字段名逐项比较，与序列化顺序无关——顺序写死正是
场景 170/171 的 `cron_click` 断言长期空过的根因（serde 实际落盘是 `action` 在前，M612）。

**留存里有两种编码形态，断言按层选判据**（M777 现场 + M783 收口）：`session_open` 的 `system` /
`assembly` 与各行顶层字段是**普通 JSON 对象**（引号不转义），`file.has` 直接对字节判子串即可；
**工具结果**在 `llm_request.request.messages[]` 的 `function_call_output.output` 里，是**字符串化的
JSON**（`turn.rs` 把结果 `serde_json::to_string` 后放进该字段）——原文的 `"` 落到字节是 `\"`、原文的
`\n`（反斜杠 + n 两字符）是 `\\n`。工具结果类断言 MUST 用 `file.jsonlOutput`（逐行解析、再把
`output` 解析一层、按字段值判）；手写这层转义不会报错——正向恒假红、负向恒绿（M777 真机现场三条
断言全错：列表项形状与 `cat` 两条恒假红、`pwd` 负向恒绿）。两层语义与新旧判据的分工见「断言」表的
`file` 行。**载荷本身也是字符串化的 JSON**（`Redirect::message()` 把结构化载荷拼进 `message`
文本里）时用 `jsonlOutput` 的 `message#json` 键做窄域二次解析（边界见 `file` 行同条）。

`file.jsonlOutput.singleRead` 仅用于固定短笔记的一次完整 `vault_read`。它附在
`tool: vault_read` 和 `has: { ok: true, path: harness-note.md, truncated: false }` 旁，指定
`{ callId, afterAbort, answer }`。按顺序检查请求、工具响应、带配对结果的下一请求、最终回答；
`afterAbort: true` 前面还应有一次已中断的问答，不能借用那一轮的结果。按仓内合成原件核对路径、
范围、行号和全部正文，不读运行库倒推期望。该检查证明留存中的请求，不证明外部模型收到请求。
不指定 `singleRead` 时仍沿用普通工具结果的历史去重和字段匹配，不对多工具场景套用单次限制。

`sessionNaming`（change add-session-auto-naming 的 5.2b，2026-10-18 配置面重塑后的形态）是**顶层**
键：`{ enabled, provider, model }` 整表直落配置文件的 `[harness].session_naming`，三键都可省
（缺省 = 自动命名开、命名 provider 跟随会话、模型跟随该 provider 的生效模型）。旧的三处顶层键
`autoTitle` / `titleProvider` / `titleModel` 已废除——`--check` 对它们出现即报错并点名新键位；
配置文件原生的 `config.harness.session_naming` 写法同样会被拒绝（`harness` 表只认白名单子键，
写在那里会被静默丢弃）。

`editor`（M379，早期「`config` 通道只透传 `keys`」缺口）是**整表透传**的 `[editor]` 表：`config: { editor: { line_wrap: false,
future_key: 42 } }` 原样写进 `editor` 表（snake_case 键，非表即由 `--check` 挡住）。给「新增的
editor 配置项」构造**启动口径**用——不必每加一个键就回来改套件；同名字段仍由具名键（`lineWrap`
/ `codeBlockWrap` / `autoIndent` / 排版三项 / `mode`）优先。`configWrite` 动作的 `editor:` 是同一
张表的运行期形态。

> **provider 选项表与 model 选项表的口径（change add-model-automation-settings-oct24 起）**：
> provider 段是**动态列表**——`harness.providers` 映射里 `configured = true` 的条目 + 当前项，
> 按预设顺序（`kimi` → `deepseek` → `anthropic` → `generic`）再按 id 字典序；mock 按 Alex 裁决「界面上隐藏」
> 在可选列表层过滤（条目仍在 config 里）。**不再恒列三档**：配置里没声明 / 没配置的 id 不出现，
> 因此「deepseek 恒在场」这类旧断言会红——写「未声明的 id 不在列表」的负向断言才有区分度。
> 没有任何可用条目时浮层给空态（一行说明 + 「去设置」动作，D861/D862），不是空列表。
> `configured` 判据：kimi / deepseek / anthropic = Key 非空 且 清单非空；generic = 清单非空 且 Base URL
> 非空；mock = fixture 非空（派生读数，MUST NOT 写进 config.json）。
> model 段**就是声明清单**（M381 config-only）：`kimiModels` 写什么列什么，不写 = 空清单
> 提示态（D402）——内置 preset 已彻底删除，场景 102 的负向断言钉「不伪造条目」语义。

### 语言面（M284）

界面语言（`[ui] language`）**由套件钉住**，不跟随产品的出厂默认：

| | 取值 | 为什么 |
|---|---|---|
| 套件默认 | **`zh`**（`run.mjs` 的 `SUITE_LANGUAGE`） | 存量场景的 chrome 断言（`关闭 {name}` / `保存并切换` / `vault：{name}（点击查看全部 vault）` / `（未保存）` / `Markdown 表格 {n}` / 右键菜单 7 项 …）全部取文案表的 **zh 列**，M282 之前已逐条评审过；改断言到 en 面是 403 条 matcher 的机械改写（去重口径逐场景求和，见 M284），风险与收益不成比例 |
| 覆盖方式 | front-matter 的 `config: { language: "en" }` | 场景要验 en 面就在自己身上钉（场景 60 是例子）；写错值由 `--check` 挡 |

**为什么必须有这一条**：chrome 文案只可能是**某一档**语言的取值，而产品的出厂默认会变——M282
（change `ui-language-i18n`）把它从 `zh` 裁成 `en` 之后，跟随默认值的 **54 个场景**在默认面下整批
静默变红，失败形态与真实产品缺陷一模一样（finding
`.tower/comms/findings/20260928-worker-impl-vault-perf-bug-m282-en-27-chrome.md`）。钉住之后，
产品的默认值再改也不会动到套件。

**两侧的覆盖边界（如实登记）**：

- `zh` 面：本套件全量 + 视觉套件（`tests/visual/scenes/tauri-stub.ts` 的桩同样钉 `zh`，同一取向）；
- `en` 面：本套件场景 **55**（⌘⇧L 切换、切换前后两档都断言）与 **60**（front-matter 钉 `en`，
  走完切换守卫三出口 + 空 vault 引导 + dirty 标记）；视觉 `tests/visual/scenes/m282-ui-language.spec.ts`
  （直接用 `src/copy-data.ts` 的 `COPY` 取值）；文案表本身的漂移/占位门禁在 `tests/unit/copy.test.ts`。
- 因此**产品出厂默认面（en）在真机上的整场景覆盖只有 55 / 60 两块**——这是本条选择的已知代价，
  与视觉层同一条（M282 遗留项已登记视觉侧的同款代价）。

### 预置状态（`seed`）

`seed` 写在 front-matter 上，由 runner 在**起 app 之前**应用（`run.mjs` 的每场景重置里）。它表达
的是「这个目录此前已经是我的 vault」「这个 vault 此前开着这几个标签」这类**只能由磁盘上的配置
状态表达**的前置条件。

| 键 | 形状 | 落点 |
|---|---|---|
| `seed.registry[]` | `{ id, path, lastOpenedAt?, missingSince?, archivedAt? }` | `<隔离配置>/lumir/vault-registry/<id>.json`（一条一个文件，与 Rust 侧注册表同形） |
| `seed.legacyRegistry[]` | 同上 | `<隔离配置>/lumir/workspaces/<id>.json`（**旧名**目录，M248）：只服务迁移场景 48，用来构造「更名落地之前」的现场；app 启动时把它整个搬进 `vault-registry/` |
| `seed.sessions{}` | v1：`{ <id>: { tabs: [...], active } }`；v2（`panes` 给了）：`{ <id>: { panes: [{ tabs, active }], ratio?, harnessPane? } }` | `<隔离配置>/lumir/vault-sessions/<id>.json`。`harnessPane: true`（M349）预置「harness 面板在场」的 v2 会话（ADR 0008 Decision 6 的 `harness_pane` 位，恢复时重新装配面板、内容不持久化）——场景 91 与 96 是样例（91 判布局位、96 判面板内容的恢复渲染） |
| `seed.harnessFlatSessions[]` | `{ name, vaultRoot? , raw? }`（`name` 须 `*.jsonl`；`vaultRoot` 给 `$vault` / `$vault2` 记号或绝对路径，`raw` 给了就原样落盘） | `<隔离配置>/lumir/harness/sessions/<name>.jsonl`（**旧布局**的平铺留存，场景 125 的现场）：这些文件是「升级前遗留」，产品运行时只按新布局读写（`sessions/<vault 稳定 id>/`），根下平铺的 `*.jsonl` 不参与列举 / 恢复 / 删除；归位由场景动作 `migrateHarnessSessions` 跑一次仓内脚本完成。`vaultRoot` **刻意不做 realpath**（`/tmp/...` vs 注册表里的 `/private/tmp/...`）——脚本的规范化一步因此是承重的（M433） |
| `seed.harnessSessions[]` | `{ vaultId, name, vaultRoot?, firstUserText?, raw? }`（`vaultId` 须与 `seed.registry` 的某个 `id` 同名；`name` 须 `*.jsonl`；`raw` 给了就原样落盘） | `<隔离配置>/lumir/harness/sessions/<vaultId>/<name>.jsonl`（**新布局**的会话留存）：预置「本 change 之前的旧会话文件」这类只能由磁盘状态表达的现场（场景 165 的旧文件回落）。缺省合成 `session_open` + 一条问答（**没有** `session_title` 记录）；`vault_root` 走 `resolveSeedPath` 且不做 realpath（归属判据是逐字比较）。`raw` 里的 `$vault` / `$vault2` 记号同样替换（精确控制每条信封 ts / `restored_from` / sidecar 的场景用，如场景 724） |
| `seed.envFiles[]` | `{ path, from }`：`path` 相对 `<隔离配置>/lumir`（与 `envWrite` / `mockFill` 同一判定点 `envRelPath`，拒绝绝对路径与 `..`）；`from` 是仓库 fixture（场景里通常写 `$fixtures/...`） | 把 `from` 的内容**预置**到 `<隔离配置>/lumir/<path>`（M745）。给「`config.harness.fixture` 指向运行期才会被改写的副本」这类场景用：`config` 在 `launchApp()` 之前就要读一遍 fixture，模板晚到（由运行期第一个 `envWrite` 写）在干净 `env/` 下会 ENOENT、整场 INVALID——189/190/191/206 的现场。预置之后 `mockFill` 照旧就地替换副本里的 `${run_id}`，仓库 fixture 原文不动。`from` 读不到即抛（不静默跳过）；`--check` 也挡「`from` 指向的文件不存在」 |
| `seed.generatedFixtures[]` | `{ name, path, options? }`：`name` 是 `scripts/acceptance/lib/generated-fixtures.mjs` 的生成器名（当前 `partial-tree-math`），`path` 相对验收 vault，`options.fillerLines` 控制大文档规模，`options.positionPath`（可选）把生成器算出的阅读位置种子写进隔离配置目录 | 在起 app 前把**生成式** vault fixture 写进验收 vault（change fix-block-math-partial-tree-dec05）。给 1MB 级正文 / 配套阅读位置这类不能塞进 YAML 的现场；生成器与路径闸门在 `app.mjs` 的 `writeGeneratedFixture`，静态校验在 `execute.mjs` |
| `seed.bulkVault` | `true` 或 `{ markdown?, files?, dirs?, mdBytes?, maxMdBytes?, ignoredMd?, ignoredDirs?, lazyDirs? }` | **生成**到验收 vault（`$vault`）里（M283）：复刻真实 vault 的 scan-visible 形状——默认 `2142` 文件 / `426` 目录 / `1341` 个 md / ≈`7MB`、行长正常（约 78 字符/行，含标题与 wikilink）、根下带一个 `node_modules`（验证默认 `lazy` 档出惰性行）。前六个参数与 Rust 侧读数 harness（`src-tauri/tests/vault_open_readings.rs`）同形状，**改形状时两边一起改** |
| ↑ 的两类忽略探针（M296，change `vault-open-ignore-set`） | `ignoredDirs: { <根下目录名>: <md 条数> }`（默认 `lazy` 档的构建产物族）；`lazyDirs: { gitignore: [...], gitignoreNegations: [...], exclude: [...] }`（用户规则：写根 `.gitignore` / 根 `.git/info/exclude`，各目录带一个 `tutorial.md`，正文含 marker「本地教程正文」） | 只服务**可见性判据**（场景 67），不参与任何读数口径，因此**只在 JS 侧**——Rust 读数 harness 不生成它们。探针一律落在 vault **根**下：树的默认态才断得到「这一行在不在」（`ignoredDirs` 命中默认 `lazy` 档 ⇒ 出惰性行；`lazyDirs` 命中用户规则 ⇒ **行在树里**、展开才枚举）。默认不生成，既有调用方（如场景 60 的 `bulkVault: {}`）逐字节不变 |

- `path` 支持两个记号：`$vault` / `$vault2` 指套件的两个合成 vault（不写死 `/tmp` 路径，
  `LUMIR_ACCEPTANCE_VAULT` 覆写时场景跟着走）；其余按绝对路径原样用。
- **必须写在起 app 之前**：app 打开一个未注册目录时会立刻给它分配一个自动 id 并落盘，事后再预置
  同路径的注册项会让列表里出现两行指向同一目录（一行自动 id、一行预置 id），按路径查找命中哪一行
  还不确定。`prepareSeed()` 因此接在 `resetRegistry()` 之后、`launchApp()` 之前。
- `path` 会先 `realpath`：注册表存的是 canonicalize 后的路径（`reconcile_vault`），而 macOS 的
  `/tmp` 是 `/private/tmp` 的软链接——不归一的话 app 打开同一目录时 `find_by_path` 落空、另生成
  一个 id，预置的会话（按 id 存放）就对不上了。
- `id` 只允许字母数字与 `-_`（与 Rust 的 `vault_registry::valid_id` 同源：id 同时是文件名，这是路径
  逃逸防护）；写错在动作处即报错，不会落一个读不回的盘。

### 动作（`do`）

| 动作 | 参数 | 说明 |
|---|---|---|
| （省略） | — | 只做断言 |
| `envChmod` | `file`、`mode` | 修改 `<隔离配置>/lumir/<file>` 的真实 OS mode，用于制造目录权限故障。`file` 与 `envWrite` 共用 `envRelPath` 闸门：只接受相对路径，拒绝绝对路径与 `..`；`mode` 须在 `0..0o777` 内。每个目标首次修改前的 mode 由注册表保存，场景成功 / 失败 / 异常的 `finally` 与进程 `exit`（含 runner 的 SIGINT / SIGTERM 退出）都会恢复；恢复失败判 `INVALID`，不静默继续 |
| `settle` | — | **真 settle**（M249）：连续两次 AX **快照正文逐字节一致**才返回（快照产物 id 行除外，见下节），用于纯断言步骤前的稳定。编辑器在位时直接复用 `lib/drive.mjs` 的 `settle()`；「还没打开文件」的两类引导态走同口径的无编辑器门版本。15s 未收敛则退回单次读取并在证据里落一条 note，**不**因此判 FAIL。语义与「外部写入后先留一拍」的口径见下节。**它判的是「界面此刻静止」，不是「异步的活儿干完了」**——要等装载 / 等按键生效请用 `waitFor`（见下条与「已知边界」） |
| `waitFor` | `waitFor: { has: [...], not: [...] }`（至少一项，非空字符串数组）、`timeoutMs`（缺省 60000） | **轮询一个可观测终态直到成立**（M296）：每轮读一次 AX，全部 `has` 命中且全部 `not` 不命中即返回（成立时把「第几次读取成立 / 耗时」记进证据）；超时**抛错判 FAIL**（不静默放过）。判据形态与 `ax` 断言同源（`matcher()`）。**为什么必须有它**：change `vault-open-ignore-set` 把打开段移出 IPC 主线程之后，装载期间界面保持响应、AX 快照逐字节不变 ⇒ `settle` 会在装载**途中**返回（M296 首跑实测：返回时 AX 里还是旧 vault 的标签栏 + 装载指示在场，于是后面所有断言都对着旧状态判红）。场景里凡是「等某件事发生」的地方都用它，**不要**用 `sleep` 猜时长、也不要用 `settle` 冒充 |
| `waitForFile` | `waitForFile: { path, has?, jsonl?, count?, exact?, changedSince? }`（至少一项判据）、`timeoutMs`（缺省 120000） | **轮询磁盘事实直到成立**（M616）：路径口径与 `file` 断言同源（`env:` / vault 相对 / 绝对 / `*` 取 mtime 最新一份），`has` / `exact` / `changedSince` / `jsonl` / `count` 写多个时**同时成立**才返回（`exact` 是整篇逐字、`changedSince` 引用 `record` 基线比 sha256，语义与 `file` 断言同源）；文件不存在 = 未成立（继续轮询，每 500ms 一次）。超时**抛错判 FAIL**，成立时把「第几次读取成立 / 耗时」记进证据。**为什么需要它**：等日志事件（`cron_notified` 这类投递成功后才写的事件）此前只能靠 `sleep` 猜时长，或借 `waitForNotification`——而那时的通知等待还没有新鲜度判据，横幅会被**更早一次 run 的同标题通知**满足（2026-10-20 M616 实测：到点前 56s 就命中了上一批的横幅），拿它当「本次事件已发生」的等待条件会让随后的日志断言抢跑（场景 207/210 的假红现场）。M617 已给通知等待补上新鲜度基线（见 `waitForNotification` 条），但**等日志事件仍应直接读那份日志**：等待与判定同源，判据就是最终要断言的文件内容。**保存后的正向 `file` 断言也必须先用它等同一个事实**（`⌘S` / save-all 的写盘是异步的，直接读盘会抢跑；口径见「保存后的磁盘断言」节）；**保存类等待 MUST 显式写 `timeoutMs`（统一 15000）**，等待条件还必须在保存前字节上有区分度（`--check` 强制）；保存窗口里的 no-op 判据（`unchangedSince` / `mtimeUnchangedSince`）另需 ≥1500ms 缺席窗口或有区分度的正向等待屏障（见「保存后的磁盘断言」第 4 条，`--check` 强制） |
| `expectAppGone` | `timeoutMs`（缺省 15000） | **断言 runner 当前实例的 app 进程已退出**（change quit-discard-all-dec06）：pid 只取 `ctx.pid`（`launchApp` 的当前实例，`restart` 成功后更新），场景 YAML **不能**传 pid / shell / command（`--check` 拒绝这些键）；动作用 `kill(pid, 0)` 每 100ms 轮询，进程消失即返回并把 pid / 等待时长写进证据，仍存活则超时抛错判 FAIL。**为什么需要它**：`do: restart` 会先 `stopApp`，重启后的读数区分不了「受控命令真的退出」与「命令没退出、随后被 stopApp 收掉」；本动作必须在 `restart` 之前调用。只发信号 0（探测），不杀任何进程 |
| `imeDrive` | `ime: { case, line?, selector?, sequence?, timeoutMs? }`（编辑器 case ∈ `compose` / `delete-empty` / `commit`，line 正整数；原生 case = `native-input`，需 `selector` + `sequence` ∈ `composing-229` / `resolved-229` / `end-first` / `plain-enter` / `composing-escape` / `plain-escape`） | **WKWebView 合成 IME 序列**（change `fix-ime-list-composition-nov20` 收尾）：只在验收实例的 Vite dev server 注入 `scripts/acceptance/driver/ime-driver.mjs` 并开 `/__lumir-ime/*`（`LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_IME=1`，`apply:"serve"`）；驱动按真实 WKWebView 日志的 `deleteCompositionText` → `insertFromComposition` → compositionend 序列派发 `isTrusted:false` 的 CompositionEvent/InputEvent，DOM 默认动作用 Range/文本节点执行，报告写 `<envHome>/lumir/acceptance/ime/<case>.jsonl`。**是合成事件，不是原生 IME**：不证明 TSM / 候选窗 / marked text；原生终判仍归 156 / 262。bundle 实例直接 `InfraError`。报告判据（`doc_final` / `marker_*` / `prev_*` / `settle_timeout`）全部来自驱动。`native-input`（change `fix-input-face-ime-keys-dec02`）按选择器在原生 input / textarea 上派发同一组合成序列，报告读 DOM 事实（`element_present_after` / `value_after` / `focused_after` / `search_count` / `status_text` / `editor_head`），落 `native-input-<sequence>.jsonl`，消费者 = 场景 892 |
| `layoutProbe` | `layout: { line, minRows?, indent?, container?, reveal? }`（line 正整数；minRows 正整数，缺省 1；indent = `{ markerLine, k, bodyUnits }`，均由场景按 fixture 给出；**`reveal`（change native-drag-reveal-scenario-dec14）= `{ anchor, widgets?, save?, against? }`**：只读「按压期间布局不动」读数——`anchor` 是目标行里的参照文字（首次出现处首字符），报其视口坐标 `reveal_anchor_x/y`（`coordsAtPos`，≤1px 截断）与 `.cm-content` 左上角 `reveal_content_left/top`；`widgets` 是 CSS 选择器清单，报在场个数 `reveal_widgets` 与总数 `reveal_widget_total`；`save` 把本次坐标按名存进驱动内存，`against` 报与已存坐标的差 `reveal_dx/dy` 与 `reveal_still`（|Δ| ≤ 1px）；另报 `reveal_sel_empty` / `reveal_head`。消费者：场景 53b）；**`wsMarks: true`（change blank-line-whitespace-markers-dec19）**：读目标行与全内容区的 `.cm-ws-mark` 只读读数 `ws_count` / `ws_in_line` / `ws_space` / `ws_tab` / `ws_sequence`（逐字符 data-ws）/ `ws_glyphs`（::before 字形）/ `ws_color`（归一成 `#rrggbb`）/ `ws_rects`（元素矩形；不 dispatch、不改选区、不改文档），消费者：场景 1308 | **只读编辑器屏行几何探针**（change fix-logical-line-selection-nov30）：只在验收实例的 Vite dev server 注入 `scripts/acceptance/driver/layout-probe-driver.mjs` 并开 `/__lumir-acceptance-layout/*`（`LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_LAYOUT=1`，`apply:"serve"`）；驱动只读 `EditorView.moveToLineBoundary(includeWrap)` 与行元素高度，报告 `row_starts` / `row_count` / `wrapped` / `line_height` / `line_element_height`，以及目标行的列表 marker widget 数 `marker_count` 与组合态 `composing_now`（change retire-bare-marker-editing-state，转换时刻探针），写 `<envHome>/lumir/acceptance/layout/<id>.jsonl`。**不改选区 / 不 dispatch / 不改文档**；`minRows` 不满足即 StepError（场景排版前提失败，不是产品缺陷）。bundle 实例直接 `InfraError`。源文件里的长文本 / 无硬换行 MUST NOT 被当成折行证据。**`indent`（change show-list-leading-whitespace-dec12，`docs/specs/lists.md` L1）**：目标行是项内段落行时，驱动取行首空白字符两侧的间隙 widget `.cm-lp-ws-gap`（前半左缘 = 起始列边界、后半右缘 = 终止列边界，`data-col` 为列号）与所属项 marker 盒（第 `markerLine` 行）的**元素矩形**，按 X(j) = j·B/k（j ≤ k）、B + (j − k)·B/bodyUnits（j > k）算每个列边界的偏差；报告增 `indent_cols` / `indent_b` / `indent_end` / `indent_x_end` / `indent_gaps` / `indent_max_dev` / `indent_ok`（每个行首空白字符两侧各一个间隙、列号连续、偏差 ≤ 0.5px；c = 0 时无间隙）、`head_text` / `head_left` / `head_width` / `head_natural` / `head_natural_ok`（正文头 3 个字符——组合期即候选——的宽度与同字体自然宽相差 ≤ 1.05px）/ `head_at_xc`（正文头从 X(c) 起，≤ 1.05px）/ `composing`，以及 `caret_col`（光标在行首空白或正文起点时的列，否则 null）/ `caret_dev` / `caret_ok`（绘制光标 `.cm-cursor-primary` 元素矩形中线与 X(caret_col) 相差 ≤ 1.1px，WKWebView 整数截断上限；CM 光标 margin-left −0.6px，左缘恒偏 0.6px，所以取中线）。只用元素矩形、不用 `coordsAtPos`（WKWebView 会截成整数）；场景用 `file.jsonl` 断言这些布尔 / 整数字段 |
| `quoteProbe` | `quote: { cardIndex?, kind?, fullyVisible? }`（cardIndex 非负整数，缺省取 transcript 最后一张、无则 composer 最后一张；kind ∈ unique / ambiguous / missing；fullyVisible 布尔） | **只读消息摘录片段几何探针**（change fix-message-quote-fragment-dec02）：只在验收实例的 Vite dev server 注入 `scripts/acceptance/driver/quote-probe-driver.mjs` 并开 `/__lumir-acceptance-quote/*`（`LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_QUOTE_PROBE=1`，`apply:"serve"`）；驱动在页面里独立投影 **transcript 中最后一张** msgquote 卡（发送后的跳回入口；composer 草稿卡仅作回退）的摘录文本（`data-excerpt`，transcript 卡退回 `textContent`），建 Range，读引文相对 `.lumir-hp-transcript` 客户盒的 `quote_top` / `quote_bottom` / `quote_fully_visible` / `quote_visible` / `scroll_top`，写 `<envHome>/lumir/acceptance/quote/<id>.jsonl`。**不改 DOM / 选区 / 滚动**；场景期望不满足即 StepError。bundle 实例直接 `InfraError` |
| `editorWitness` | `witness: { tag, declaredRoute }`（tag 非空字符串 = 报告文件名 `<tag>.jsonl`，须匹配安全字符集、场景内唯一；declaredRoute ∈ cgevent / press_key / type_text，是**场景作者声明的**输入通道标签、未经运行期对账） | **只读编辑器文档见证探针**（dev-only）：只在验收实例的 Vite dev server 注入 `scripts/acceptance/driver/editor-witness-driver.mjs` 并开 `/__lumir-acceptance-editor-witness/*`（`LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_EDITOR_WITNESS=1`，`apply:"serve"`）；驱动只读 `EditorView.state.doc` 全文（⌘S 保存链读的同一份 source of truth）+ 主选区 + FNV-1a 哈希 + declaredRoute，写 `<envHome>/lumir/acceptance/editor-witness/<tag>.jsonl`。**不 dispatch / 不改选区 / 不改文档 / 不改焦点**。给「视图 / 源码发散」缺陷（AX 显示新文本、⌘S 写旧内容、dirty 标记缺席）的三类根因判别用。bundle 实例直接 `InfraError` |
| `vaultOpenPath` | `vault?: "main" \| "second"`（缺省 main）、`timeoutMs?` | **首启验收专用**：把「用户在原生选择器里选中了一个已有 vault」的终态交给页面侧桥，桥内部调用 `main.ts` 的 `switchToVault` 完整链路（`loadUserVault → vaultOpenPath → applyVault`），不重启、不 reload，保留本次启动的 `firstRunPending`。桥只在验收实例的 Vite dev server 注入（`LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_VAULT_OPEN=1`，`apply:"serve"`）；普通 1420 dev 无端点 / 无全局桥，bundle 实例直接 `InfraError`。原生 `NSOpenPanel` 仍不驱动 |
| `waitForNotification` | `title`（必填，通知标题 = cron 任务 id）、`body`（可选，通知正文）、`timeoutMs`（缺省 20000）、`fresh`（缺省 true；false = 接受动作开始前已在场的匹配条目，**只给冷启动投递用**）、`baseline`（可选，引用此前 `snapshotNotification` 的 `as`；与 `fresh: false` 互斥） | **等系统通知横幅出现**（change add-cron-runtime-daemon §7.7 的可点击化）：横幅由 `NotificationCenter.app` 渲染，不在 Lumir 的 AX 树 / 窗口截图里，因此本动作按进程名取通知中心的 pid，轮询它自己的 AX 树，命中「`AXGroup` 的 label 同时含 title 与 body」即返回（读取次数与条目原文落证据）。**横幅只在屏上停留数秒**——「先 sleep 再点」必然点空，等待必须由本动作完成。**新鲜度判据（M617）**：动作开始时先快照当前匹配 title/body 的条目作**基线**（条数与原文记入证据），等待期间**只认基线之外新出现的条目**——更早一次 run 投递的同标题条目在通知列表里存活数分钟（M616 实测约 6 分钟后仍被命中，等待因此提前约 56s 返回、随后的日志断言抢跑判红），基线把它挡在外面。同一条任务的新旧通知在 AX 里**逐字相同**（label 只有 `(Lumir, <task>, <body>)`，没有时间戳 / 投递 id），因此判据落在多重集合上：同签名条目比基线**多出来的那条**才算新投递；旧条目恰在同一刻被系统清掉、新条目又同文时这条会等不到——方向安全（超时判 FAIL，不把旧条目当新投递放行）。**M617 真机探针实测过这个保守角落**（2026-10-21 07:38–07:40：基线 1 条旧条目 → 旧条目在等待中过期 → 新投递到达时同签名，等待超时判 FAIL；旧条目全程没有让等待提前返回）；同文替换场景一律改用 `waitForFile` 判 `cron_notified` 落盘。**等日志事件请用 `waitForFile`**（判据就是最终要断言的产物）。超时抛错判 FAIL，错误里附带基线读数与最后一份通知中心 AX 树（DND 抑制时只有菜单栏，可据此区分环境问题）。**`fresh: false`（M620，场景 213）**：冷启动投递发生在套件开始轮询**之前**，条目已经躺在通知中心里——默认基线会把唯一那条当旧条目挡掉、等待必然超时。这一档显式接受已在场的匹配条目，代价是不再区分新旧：用它的场景 MUST 另配一条**本轮才可能成立**的判据（日志按场景重置，如 `cron_notified(trigger=startup)`）来排除上一轮残留条目的假绿；`clickNotification` 不接受该键（点击仍按基线挑新条目）。**`baseline:`（2026-12-20 场景 252）**：不在动作开始时取基线，改用先前 `snapshotNotification` 预取的那份——给「多条通知同一 tick 投递、后一个等待开始时目标已经到达」的场景用（252 的「到点」与「已完成」相隔约 0.25s，第一个等待耗时约 90s，第二个等待开始时才取基线会把本次投递当旧条目）。判据不放宽：预取时已在场的同签名条目仍是旧条目；`--check` 校验引用存在、在前且 title/body 一致 |
| `snapshotNotification` | `title`（必填）、`body`（可选）、`as`（必填，基线名） | **预取通知新鲜度基线**：读一次通知中心 AX 树，把当前匹配 title/body 的条目多重集合记为 `as`（条数与原文落证据），不等待。须放在任务触发之前（`$nextMinute` 场景放在步骤表开头），供后续 `waitForNotification` 的 `baseline:` 引用 |
| `clickNotification` | `title`（必填）、`body`（可选）、`timeoutMs`（缺省 20000） | **点通知横幅本体**：同一套定位口径找到条目后，对它发 `AXPress`——与用户点横幅是同一条系统默认动作（会激活通知所属 app）。给「点击通知 → 应用内可断言后果」的链路用（场景 170 的 `cron_click(action=run)`、171 的 `action=open-session`）。**点到哪一条**：紧跟同一 title/body 的 `waitForNotification` 时，沿用它的新鲜度基线，**只点那之后新出现的条目**（点旧通知会被系统路由到已退出的实例，`cron_click` 日志不出现 ⇒ 归因会误指向「点击链路坏掉」）；前面没有对应的等待时按当前在场的匹配条目点（新旧不可辨——同签名条目在 AX 里逐字相同，证据里会记明本次用的是哪种口径）。同一任务的 trigger / result 两档通知标题相同，用 `body`（到点 / 已完成 / 运行失败）区分 |
| `openNotificationCenter` / `closeNotificationCenter` | 无参数（`expect` 可用） | **切换通知中心面板**（M620）：点菜单栏时钟 `AXMenuBarItem (Clock)`（宿主按序试 `MenuBarAgent` → `ControlCenter`：macOS 27.3 起菜单栏 extras 挂在 MenuBarAgent 上，ControlCenter 的 AX 树只剩 `AXApplication`，2026-12-20 只读探查；找不到判 INVALID 并列出已试宿主），幂等——**先只读判定**目标态是否已成立，成立就不点；点完 5s 内用同一只读判定核实，等不到判 INVALID（环境项）。**开合判据（2026-12-20 改）**：`lib/ax-nc-panel.swift` 只读读 NC 窗口，以 `widgets-overlay-view` 的尺寸为准（非零 = 打开，0×0 = 关闭）；不再用「有没有 `AXWindow`」——macOS 27.3 面板收起后 NC 仍常驻一扇全屏 `AXWindow "Notification Center"`，里面还可能挂着在屏的提醒条目（2026-12-20 关闭态只读探查），旧判据把收起态当成「仍打开」，场景 170 人工模式点完横幅后的收起步骤因此点两次时钟判 INVALID。macOS 27.3 点横幅不会打开面板，人工模式下 `clickNotification` 之后的 `closeNotificationCenter` 通常只读判定为已关闭、不点时钟。打开态 overlay 铺开是推断（只探查过关闭态），首次真机跑 `openNotificationCenter` 时核对证据里的「只读判定」读数；没有 overlay 元素的旧系统形态沿用 `AXWindow` 判据，swift 读不到时也退回它。**开关态竞态（M622）**：面板的开态可能在「读状态」与「点击」之间被别的动作改掉（前一场景的 `clickNotification` 会把面板留在打开态，随后前台切换又可能把它收掉），那一次点击恰好在相反方向上生效——因此最多点两次（每次后 5s 验证、重读状态），收起方向再以 **Escape** 兜底（面板的默认收起键，2026-10-21 实测有效）；两条兜底都写进证据。**为什么需要它**：`NotificationCenter.app` 的 AX 树只在面板打开时才有条目（面板关着只剩菜单栏）。冷启动投递的条目早就在通知中心里、但场景开始时读不到，必须先打开面板再 `waitForNotification`；读完收起，避免遮住后续场景的前台 / 横幅判定 |
| `simulateNotificationTap` | `task`（cron 任务 id；与 `requestId` 至少给一项）、`kind`（`trigger` / `result` / `failure`，缺省 `trigger`）、`requestId`（显式给 request id，跳过台账查询）、`source`（期望的 `cron_click.source`，只进回执与证据，**不参与判定**）、`timeoutMs`（缺省 20000） | **模拟点击系统通知**（change add-acceptance-tap-probe-dec23）：不经 OS 通知中心，把一条模拟响应按**与真实 tap 完全相同的入队 / 归一化 / 处理链路**送进验收 bundle（触发文件 → `cron::normalize_action` → `notify::report_response` → 平台层缓冲 → `drain_platform_responses` → `handle_click_request` → `accept_click` → `handle_click`）。`request_id` 默认从 `env:cron-state.json` 的通知台账取（任务 id + `kind`；同任务同种类多条时取尾部毫秒最大的一条），也可显式给 `requestId`。等不到探针回执（验收构建没带 `--features acceptance-tap-probe`）或回执 `ok=false` 一律判 **INVALID**（环境项）；台账里等不到目标条目判 FAIL。只适用于 bundle flavour。详见「模拟点击探针」小节 |
| `open` | `file`、`marker` | 点左栏文件名打开，等编辑器出现 marker |
| `click` | `target: {role,name\|help\|any,nth,count,modifiers}` 或 `{x,y,count}`，两者都可带 `button`（`left`（默认）/`right`/`middle`）与 `dx`/`dy` | 节点按 AX 索引点（走 AXPress）；`{x,y}` 走真实鼠标坐标，坐标是**窗口局部点**（与 `drag` / `doubleClick` / `clickEditor` 的 dx/dy 同一空间，**不是**截图像素）。无修饰键的 `{x,y}` 由 runner 自己取一份 mode=full 快照，按 `截图尺寸 ÷ 窗口矩形` 折成驱动要的截图像素（`pointToShotPx` 一处换算，与 `scroll` / `clickEditor` 共用）——**不要求前一步先有 shot**；快照读不到窗口矩形 / 截图尺寸时运行期抛 `InfraError` 报出明确错因，不退回未换算坐标。`count` 原样透传给 KimiCU，那四条通道**产生不出 DOM 的 `dblclick`**（判据与修正见「已知边界」）——要双击类交互请用 `doubleClick`。**`button` 给非左键时改走坐标路径**（M244）：AX 索引路径发的是 AXPress（「按下这个元素」），产不出鼠标右键，而 DOM 的 `contextmenu` 靠真实指针事件；此时套件取该节点 bbox 的中心（`dx`/`dy` 按宽高比例偏移，默认 0.5）注入真实鼠标事件（**cursor-safe，不移动用户指针**）。因此**目标行必须落在窗口可视区内**——树/列表里靠下的条目 AX 报的是内容坐标（实测 40 个 fixture 时 y≈1300 而窗口高 800），出视口时套件按错因报错（「右键目标不在可视区内…请先用 open / 滚动把它带进视口」），不静默；另外该路径要求快照带截图，取不到时同样报错不静默。**`modifiers`（M379）**：给 `["meta"]`（或 `cmd`/`control`/`ctrl`/`shift`/`alt`/`option`）时改走 swift + CGEvent 通道投递**带修饰键 flags 的鼠标点击**（DOM 侧 `metaKey` 等为真，⌘-Click 跟随链接这类路径因此可在真机验）——KimiCU 的 click 没有修饰键参数。该路径与 `doubleClick` 同代价：**会移动真实光标、要求目标窗口在前台**，坐标用 `target` 的**窗口局部点**（`{x,y}` 也按这个空间给），并支持 `settleMs`（缺省 600）。**节点在窗口外时先自动滚入视口**（节点形态；最多 6 次 CGEvent 滚轮，见「已知边界」的「滚入视口」条）。**该通道恒为左键**（swift 侧的点击事件写死 `.left`）：`modifiers` 与 `button` **不能同写**，`--check` 会挡；要右键就单独写 `button: right` |
| `clickMenuItem` | `menu`、`item`、`settleMs` | **原生菜单点击**（880 / 880b）：KimiCU 的 AX 文本把整条菜单栏折叠成一个 `AXMenuBar` 节点（子项只以 `[6] File` 这类内联索引出现），`AXMenuBarItem` 不是可点节点——按 role/name 点菜单项结构性做不到。本动作按 **pid** 走 Swift Accessibility helper（`lib/ax-menu.swift`）读真实菜单层级、打开 `menu` 并按下 `item`；找不到菜单 / 项即非零退出，把现有标题带进 FAIL。需要辅助功能权限（与 `resizeWindow` 同一前提）。菜单项在场与否由**动作成功**证明，MUST NOT 用一个结构性读不到的 AX 节点断言代替。安装版暂停的保存屏障（`triggerSaveAllMenuItem`，File → Save All）复用同一 helper，两处不各写一套。 |
| `clickNodeText` | `text` | 点 value/title **逐字等于** `text` 的节点（比 `name` 的正则更死板） |
| `clickInNode` | `target`、`dx`、`dy`、`count` | 点「某个有 bbox 的节点内部」的相对位置（如 `AXTable`）；`count` 同上，未观察到 `dblclick`（判据限制见「已知边界」） |
| `clickEditor` | `dx`（默认 40）、`dy`（默认 6）、`real`、`retries`、`settleMs` | 点编辑器顶部建立渲染层焦点（编辑器内元素无 AX bbox，只能按坐标）。`dx` / `dy` 都是**窗口局部点**偏移（M762 起；与 `drag {x,y}` / mode=ax 的 bbox 同一空间，**不是**截图像素）：落点 = AXTextArea bbox 左上角（先折成窗口点）+ `dx`/`dy`。**单位是点是为了密度无关**——截图像素随上游截图长边变（KimiCU 0.6.8：1152 → 2048），同一份标定会换落点（M761 现场：53 的 `dx=110` 从 114.6pt 缩到 64.4pt，落点左移 50.2pt）；两条通道（KimiCU 坐标点击 / `real: true` 的 swift+CGEvent）都在同一处折算。默认 `(40,6)` 只落在编辑器顶部留白（光标归到正文首行），**要落在某个渲染块上必须按现场标定两个轴**——场景 228 的属性盒是 `(dx=120, dy=60)`、大标题是 `(dx=120, dy=170)`（M669 真机探针，当时按 0.96 密度写成，换算到点后物理落点不变或右移 ≤4%）。`dx=40` 尤其容易踩：它落在 CM 块 widget 的**外层留白**里（`replace` widget 的 outer 不是渲染面本体），mousedown 会走「合成面」分支、看起来像「点了但没反应」。坐标随行高 / 间距 / 栏宽 / 字号漂（**不再**随窗口缩放与截图密度漂），改 fixture 后按截图重取、再折成点。**`real: true`（M669）**改走 swift + CGEvent 真实左键单击（与 `doubleClick` / `drag` 同一通道，要前台、会移动真实光标）；M678 起它与 `focusWindow click: true` **共用同一份落点换算与注入实现**（`realContentClick`），但**不做焦点校验**——它承载的是「点到某个渲染块」的语义（落点可能正是会撤下渲染态的块）。要「key window + webview/编辑器焦点」用 `focusWindow click: true` |
| `doubleClick` | `target`（`{role,name\|any,nth}` 或 `{x,y}`）、`dx`/`dy`、`mode`、`retries`、`settleMs` | **双击**（M209 起套件唯一的双击通道）：swift + `CGEvent` 显式设 `kCGMouseEventClickState`（详见「已知边界」）。`target` 取节点 bbox 中心、`dx`/`dy` 按其宽高比例偏移（默认 0.5）；`{x,y}` 给窗口局部坐标（遮罩这类没有 AX 节点的全屏层用）。动作内部先拿前台（**未取得前台时不投递双击，本动作记 FAIL**），再把窗口局部点换算成 Quartz 屏幕坐标。**会移动真实光标**；目标窗口被遮挡或 KimiCU 的 AX 快照退化时按错因报错，不静默 |
| `hover` | `target`（`{role,name\|any,nth}` / `{x,y}` / `{anchor:{role,any\|name,nth?}, offsetX, offsetY}`）、`retries`、`settleMs` | **鼠标悬停**（M443，change harness-cache-metrics）：只投 `mouseMoved`（不按鼠标键），驱动 hover 类 UI（当前消费者 = ctx 读数的含义气泡）。通道 = `cgevent-click.swift` 的 mode 0，坐标换算复用 `doubleClick` 的同一条函数，代价也一致（要 `/usr/bin/swift` + 辅助功能权限、**会移动真实光标**）。**前台是硬前提**：真鼠标事件落在该点最上层的那扇窗上，拿不到前台时动作抛 `InfraError`（整场标 INVALID、退出码 2——是环境项不是产品缺陷），复跑条件 = 把前台让给 Lumir（探针结论与两条被否决的替代路径见「已知边界」的 hover 条）。**`anchor` 形态**（M443）：以某个**有 bbox 的邻居节点**为基点，右缘中点 + `offsetX`/`offsetY` **像素**——给「在 AX 树里有节点但没有 bbox」的目标用（WKWebView 对 inline-flex 里的裸 span 不给框，ctx 读数即此例）。锚点选择子允许 **`{role, nth}`（role-only）**：当锚只是「某个有 bbox 的角色」时（如整棵树唯一的 `AXTable`）按角色定位比造一个文本条件更诚实；`--check` 只挡**空锚点**（2026-12-09，场景 223）。节点形态的 `dx`/`dy` 是 0..1 比例，与 `anchor` 的像素偏移不是一回事（同写由 `--check` 挡）。动作先 park 到窗口左上角再移到目标：`mouseenter` 只在 hover 目标**发生变化**时触发，光标恰好已在目标上时单次移动不产生事件 |
| `drag` | `target`（`{role,name\|any,nth}` 节点须有 bbox、`{x,y}` 窗口局部坐标（M236 起，标题栏展示元素这类不一定有 AX bbox 的目标用））、`dx`/`dy`（窗口局部点，UI 位移是**确定值**）、`allowOutOfBounds`、`retries`、`settleMs`、`selection`（M501，选区正观测，可选） | **拖拽**（真实 CGEvent 通道）：swift + `CGEvent` 显式投 `leftMouseDown → 插值 dragged ×24 → leftMouseUp`（与 `doubleClick` 同一通道——KimiCU 的 `drag` 工具在 WKWebView 里连文本选择都造不出来，M228 实测，见「已知边界」）。坐标换算与 `doubleClick` 同口径：先拿前台（**未取得前台时不投递拖拽，本动作记 FAIL**；不要据此断定产品有缺陷，也不要套用 `hover` 的 INVALID），窗口局部点 + 窗口矩形（`captured_bounds` / `window_bounds`，屏幕点）原点 → Quartz 屏幕坐标。**会移动真实光标**。起止点默认都必须在窗口内（防坐标空间错乱）；拖标题栏移动窗口时终点**故意**出窗，显式写 `allowOutOfBounds: true` 跳过终点检查。**只读静态文本的选区也走这一条**（M423 实证）：transcript 消息体这类文本在 AX 里是无 bbox 的 `AXStaticText`（节点定位报「找不到带 bbox 的节点」），而 `{x,y}` 真实拖拽会在它上面造出真实选区并触发 DOM `selectionchange`——KimiCU 的 `select_text` 看似更对口，但它只作用于 AX 选区层、**不产生 `selectionchange`**，驱动不了任何「选区驱动」的 UI（M423 用编辑器手势做过对照复验），故套件不引入该动词。**`selection`（M501，选区类步骤的正观测 + 有界重试）**：真实拖选偶发造不出选区（121 当日 4 跑 1 PASS 的独立 flake），选区本身 AX 读不到，可观测下游产物由本参数给出（与 `ax.has` 同一 matcher 口径：子串或 `/正则/`，如选区驱动的浮动钮 `/AXButton \(摘录到对话\)/`）。给了才启用：拖完即验，未命中重试拖选 ≤2 次（每次重选重新解析坐标）；重试耗尽仍无选区**如实判 FAIL**（不得把未建立选区当成已建立），重试次数落证据。不给的步骤（53 等）行为一字不变 |
| `pointer` | `phase`（`down` / `move` / `up`）、`dx` / `dy`（相对编辑器 AXTextArea 左上角的窗口局部点，与 `clickEditor` 同一份 `contentClickGeometry` 换算）、`move` 另需 `toDx` / `toDy`（终点）、`settleMs`（缺省 150） | **拆开的真实指针按压序列**（change native-drag-reveal-scenario-dec14，swift `cgevent-click.swift` mode 10 / 11 / 12）：`down` 在点上按下左键并**按住**；`move` 按住状态下插值 24 步 `leftMouseDragged` 到终点（不抬起）；`up` 在点上抬起。给「按压**中途**采样」用——`drag`（mode 5）一气呵成，中途读不到任何数。按键状态由 window server 持有，跨 swift 进程有效；三段之间场景可插 `layoutProbe`（`reveal` 读数）/ `editorWitness`。**应以 `up` 收尾**；中途动作失败时左键可能仍按住，所以 `down` 会在 `vars.__heldPointer` 记账，场景收尾 `finally` 若仍置位就补一次 `up` 并写一行证据（与 `modifier` 的 `__heldMetaSide` 兜底同口径；补抬失败记 INVALID）。需要前台、会移动真实光标。未取得前台时抛 `InfraError`，本场记 INVALID，与 `drag` 的 FAIL 不同。消费者：场景 53b。注意：`dx` / `dy` 按 fixture 与窗口尺寸标定（场景 53b 先 `resizeWindow` 到 1200×900），改 fixture 后用 `layoutProbe` 的 `reveal_anchor_x/y − reveal_content_left/top` 重取（`reveal_*` 是视口坐标，`.cm-content` 左上角即 `reveal_content_left/top`；**实测 AXTextArea bbox 左上角与 `.cm-content` 左上角重合，所以直接相减、不再扣额外偏移**——场景 53b 的 dx/dy 即按此公式取，另加半行高（12）落在行中线；若某天两者不重合，表现为按下落点漂移、中途「选区非空」或抬起后显露断言判红，不会假绿） |
| `scroll` | `target`（`{role,name\|any,nth}` 滚动区节点，或 `{x,y}` 窗口局部点），或 step 上的 `page`（整页，正上负下）/ `dx` / `dy`（行式增量）/ `index`（快照节点序号） | **滚动**（M379 接入；「缺 `scroll` 动作」是早期验收套件表达力缺口的一项——此前只有 `lib/cu.mjs` 的 MCP 封装，场景 DSL 里没有这个动作，「先滚动再把某行带进视口」类场景写不出来）。参数与 KimiCU 的 `scroll` 同形，**只透传写了的字段**（不补缺省值：KimiCU 侧「没给就是没给」）。定位方式：`target` 节点 → 取它的 index 滚那个滚动区；`target: {x,y}` → 在该**窗口点**滚（M762 起；KimiCU 的 scroll 只吃截图像素，换算在 `pointToShotPx` 一处做，**滚轮兜底与 KimiCU 通道共用这一份**——旧口径按截图像素算，KimiCU 0.6.8 把截图长边 1152 → 2048 之后同一组数落到别处：224 的 `{900,350}` 从窗口 (938,365)（pane 里）变成 (527,205)（左侧编辑器），滚的是编辑器）；`page`/`dx`/`dy` 直接透传。**`ok:false`（没检测到位移 / 已到末尾）一律报错**，不当成功静默放过——后面的「某行在视口内」类断言会对着没滚动的现场判红/假绿（REVIEW.md 「读不到当成空」条同族）。**读不到 scrollTop**：套件没有滚动位置读数（AX 不暴露），因此本动作只能证明「滚动调用生效链路通」，「滚到哪儿了」要靠视口内的可见元素间接判（见「已知边界」的滚动条）。**M644 起**：显式给 `dy` / `dx` 时，KimiCU 自报无位移会退到 swift + CGEvent 的滚轮注入（`lib/cgevent-click.swift` mode 8），证据里留一行自报；`page` 形态不换算成行数（见「已知边界」的滚动条）。**`wheel: true`（M669）**：跳过 KimiCU、**直接**投 CGEvent 滚轮——KimiCU 有一次自报成功却滚错了元素（转写面 scrollTop 没变、兜底因此没触发），要「真实滚轮」的场景（224）显式声明通道；需要 `dy`/`dx` + 可算落点，`page` 形态不适用。**兜底算不出来时不再静默跳过（M761）**：缺几何 / 缺落点 / 给了 `page` 时 `lib/execute.mjs` 的 `planWheelFallback` 返回 `{ reason }`（不是 `null`），KimiCU 通道失败时先落一条「滚轮兜底不可用——<原因>」证据、再把原因附进最终错误——否则「KimiCU 说没位移」与「兜底压根没跑」在证据里同形。**dy 的符号与 KimiCU 一致：正数 = 上滚**（M669 真机标定，见「已知边界」的滚动条） |
| `resizeWindow` | `width`（数值，必填）、`height`（缺省保持当前）、`settleMs` | **AX 直写窗口尺寸**（M236，窄窗退让这类「精确几何」验证）：`lib/ax-window.swift` 经 Accessibility API 设 AXSize，确定值通道（不拖窗口边缘——命中区与落点都不稳）。**写哪扇窗按 subrole 选主窗**（M762）：`AXSubrole == AXStandardWindow`，多扇标准窗时按 `AXMain` 消歧，选不出来就报错并带窗口清单——不再写 `AXWindows[0]`（多一扇辅助 `AXDialog` 时会写到它身上：triage §3.4 的 `-25200` 族，117/126/39）。写失败时 stderr 带「被写窗口的 role/subrole/标题/frame + 场上窗口清单」，失败归因不用回来加探针。前提是调用进程有辅助功能权限（与 CGEvent 注入同）；窗口管理器的钳制会如实反映在回读值里，断言用 `window.width` 对生效值。**有界重试（M764）**：这条通道的 AX 写会间歇性报 `-25200`，因此至多 3 次尝试、间隔 400ms，成功只认「回读 == 请求值」；3 次都没写进去抛 `InfraError`（整场 INVALID），钳制仍返回生效值并标 ⚠、逐次 err/回读进步骤证据——口径见「AXSize 写通道的瞬时 -25200」节 |
| `focusWindow` | `retries`、`click`（布尔，缺省 false）、`settleMs` | 确保目标窗口在前台（键盘场景的前台纪律，见上）。**`click: true`（M669 引入；M678 换落点并加自校验）= key window + webview 焦点前置**：`tryForeground` 只保证 **app 在前台**，「启动即在前台」时它直接早退、窗口未必是 **key window**，而真鼠标点击（`doubleClick` / `drag` / `hover` / `click.modifiers`）与 CGEvent 滚轮落在 key window 上——第一次 mousedown 可能被激活过程吃掉（M667 现场：第一次 KimiCU 点击后红绿灯转灰、后续手势对着空转现场）。给了 `click` 就在拿前台之后发一次**真实正文单击**（落在 AXTextArea 顶部留白 = `clickEditor` 的缺省落点 `dx=40/dy=6`；**不是标题栏**——标题栏整条是拖拽区，真实单击会让 webview 失去焦点，M670 的根因，见「已知边界」），随后**校验两条**：① AX 里恰有一个 focused 节点、且它就是编辑器的 `AXTextArea`（按节点身份区分编辑器与 harness composer——两者都是 `AXTextArea`，只看 role 会把「焦点还在 composer」判成通过）；② app 的 `AXFocusedWindow` 就是本套件的主窗口**且读数严格为 `true`**（= 窗口是 key；读数走 `lib/ax-key-window.swift`：**聚焦窗 == 主窗**才算 true，主窗按 `AXSubrole == AXStandardWindow` 选（M762；多扇标准窗时按 `AXMain` 消歧，选不出来报 `unknown` 并带窗口清单——不按索引猜，也不把「选不出主窗」退化成 false）。`false`（确定读到了**另一个**窗口）、`unknown`（属性读取失败 / 主窗不可判定）、读数缺失**一律判未建立**，重试耗尽后 InfraError——不得把不可读当通过，否则 key-window 通道失效时动作静默退化成单判据，REVIEW.md「读不到当成空」条；M678 r1 评审 P1-1。**别改用窗口自己的 `AXFocused`**：该属性在本 app 上恒 false，M678 首轮因此把 224/228 误判成 INVALID，见「已知边界」）。未建立就**再点一次**（第一次可能被激活吃掉），上限 `retries`；耗尽抛 `InfraError`（整场 INVALID——焦点没建立时后续 hover / 键盘都不可信，读数是假红 / 假绿）。**合同**：窗口 key、webview/编辑器有焦点、单击**不写文档**；**副作用**：光标移到单击点（顶部留白 = 正文首行），可能撤下编辑器里的瞬时态（渲染块源码态、选区浮钮）——依赖这类状态的步骤在它之后建立；没有打开的文档（AX 里无 `AXTextArea`）时按普通 Error 报错（本动作点的是正文，不退化点标题栏）。消费者：场景 224（滚轮前）、228（两次坐标点击前）；同一条通道的直接使用者是 163b / 222（它们要「光标落在指定点」，故写 `clickEditor real: true`） |
| `key` / `keys` | `key` / `keys: [...]`、`gapMs`、`retries`、`verify`（chord 副作用回读重试，M507）、`channel`（真键盘事件通道，M767；M768 起 `do: key` 单数同样可写） | 键盘注入（`ctrl+n`、`cmd+s`、`cmd+/` …）。`keys` 对**整串都是可打印单字符**的序列额外做回读 + 有限重试（≤3）；chord / 混合序列 / 无可读目标一律保持盲发不重试（判定边界见「已知边界」）。**`channel: cgevent`（M767，真键盘事件）**：`ctrl+a` / `cmd+a` 这类「应用自己的键位」在 KimiCU 0.6.8 上会走 AX「全选」兼容路径（零键盘事件），验它们必须显式写 `channel: cgevent` 改走 `lib/cgevent-key.swift --key <keycode> <flags>`；**作用于 chord 键（规格含 `+`）与 `do: key` 单数形态的**非打印控制键白名单**（`escape` / `tab` / `return` / 方向 / 删除等，独立白名单见 `lib/drive.mjs` 的 `NAMED_CONTROL_KEYS`；`space` 与命名标点 `minus` / `comma` / `period` 等**不在内**——它们是普通字符的另一种拼写）**；`do: keys` 列表里的命名控制键与普通可打印字符仍走 KimiCU（不引入物理键码的布局依赖；既有 100 等场景的逐键分工不变）。命名键放行的实证：M885 的 Esc 步两轮 `press_key("escape")` 零事件，同键的 CGEvent 注入一次即关闭浮层。不写该参数的行为一字不变。**`do: key` 单数（M768）**：同一个参数同样可写，但该步唯一的键必须是 chord 或命名键——单数步没有「其余按键仍走 KimiCU」的余地，两者都不是时通道无事可做，`--check` 与运行期都判红（判据共用 `execute.mjs` 的 `channelSpecProblem`）。**M864 起「粘贴」也走这条通道**：`do: key { key: "cmd+v", channel: cgevent }` 投递真实 WebKit paste 事件（M859 真机实测；这是当前唯一粘贴通道，见「已知边界」的「原生剪贴板命令」条）。失败（无「辅助功能」投递权限 / swift 不可用 / 无回读行 / 修饰位未复位）一律 `InfraError`，**不回落 `press_key`**；要求 Lumir 在前台（HID tap 投给前台 app）。判据与证据见「已知边界」的「cgevent chord 通道」条。**composer 目标的可打印序列默认不走这条**（M498 起迁 `typeInNode`）：press_key 逐键注入对 composer 丢键（字母 'e' 本机确定性丢失 + 随机连续丢键段，M497 归因定论），回读重试修不了确定性丢失。**例外：AXPress 插卡语境的素材注入，素材串不含 'e' 时可留在本动作**（M502 回退——该语境 `typeInNode` 的无 index / 带 index 两形态均不可靠，见 `typeInNode` 条「何时不迁」；82/83/85 的三个素材步即此）。**例外二（M518）：软断行之后的 composer 素材注入**（117/118/154 的 ⇧Enter 后文本）——`typeInNode` 的 AX 注入在软断行块上落点错位，故留回本动作，键串均不含 'e'（见 `typeInNode` 条的 M518 段）。**连字符写 `-` 即可**（M379；早期「`press_key` 键名 DSL 没有 `-` 的拼法」缺口）：KimiCU 的 DSL 把 `-` 当修饰键分隔符（与 `+` 同义），字面量原本没有拼法（`press_key("-")` 报 `error: empty key DSL`），套件在 `lib/cu.mjs` 侧把整串 `-` 与 `+` 分隔出的 `-` 段译为键名表里的 `minus`——因此 `keys: ["-"]` 仍走**可回读通道**，不降级成盲发。**空格写 `" "`**（M455）：空格同样没有字面量拼法（`press_key(" ")` 报 `error: empty key DSL`），`lib/cu.mjs` 把整串 `" "` 译为键名表里的 `space`，`lib/execute.mjs` 的可打印判定含空格 ⇒ `keys: [" ", …]` 也走可回读通道。**`verify`（M507，chord 的「副作用回读」重试，opt-in）**：给 `{ pattern, delta?, target? }` 时改走重试通道——注入前记 `pattern` 在回读值里的出现 N 次，落地要求恰为 N+delta（delta 缺省 1）、目标字节完全未变才重注（≤3 次）、partial/duplicated 直接判败（判据与 `type` / `keys` / `typeInNode` 同源，M143），重试与判败都落证据 note。回读目标 = `verify.target`（与 `clickInNode` 同解析、取 `node.value`），缺省走 `keysTarget`（focused 节点优先）。**只给「副作用在 AX 里可读」的 chord 挂**——⌘V 贴字这类「值里多出文本」的可以（场景 150 即此）；**段末 ⇧Enter（AX 只在块之间插 `\n`、末尾空段落不产字符、几何又被 composer min-height 下限压住，1 块与 2 块 bbox 同值）、纯导航键（⌃B/⌃A/⌃P）、浮层内被列表消费的 ⌃N（overlay 游标不进 AX）都不能挂**：它们命中时目标字节不变，会被判「未落地」重注到上限后**假 FAIL**。判据与来历见 `lib/execute.mjs` 的 `runChordVerify` 注释（M507 的 dump 核查）。**不给 `verify` 的步行为一字不变**（仍按上面的判定边界盲发 / 回读）。**空的原生输入框（有 aria-label / placeholder）不要用本动作注入**：回读身份取 `keysTargetName` 的 label（与值相等时跳过），值一出现 label 就消失，动作会报「回读目标在注入过程中消失」——即使值已落地（2026-11-27 场景 881 r4 现场：dump 02 已有 `AXTextField = "140"`，身份 `name="跳转到行"` 却不在）。这类步骤改用 `typeInNode`（target.name 并联空态读屏名与注入后的值，如 `跳转到行|140`），或先把框恢复成非空预填状态（场景 56 的键入路径） |
| `modifier` | `side: left\|right`、`phase: down\|up` | **独立按住 / 松开左或右 Command**（change add-tab-dynamic-numbering-nov27），走 `cgevent-key.swift --modifier <54\|55> <down\|up>` 的真实 flagsChanged；用于在两次步骤之间截取「按住 ⌘」的瞬态 UI，不走 chord 的即时 down/up。HID tap 只投前台，执行前沿用 chord 的 frontmost 硬门；权限失败、构造失败、无回读行或修饰位与目标不符均 `InfraError`，不回落 press_key。`--check` 要求同侧 down/up 成对、顺序正确且场景末尾无未释放项；down 在调用前登记侧别，回执缺失或包装失败等「可能已投递」异常也进入复位；正常 up 与场景 `finally` 共用释放函数，动作/断言失败时 finally 仍尝试复位，只有确认 up 成功才清状态，复位失败判 INVALID。按住期间不要投另一修饰键或依赖用户手动松键；跑批窗口仍须独占机器 |
| `typeInNode` | `target: {role, name\|any, nth}`（与 `clickInNode` 同一解析）、`text`（非空字符串）、`retries`、`replace`、`allowNoLanding`（布尔，缺省 false；只读宿主的负向注入用：`unchanged` 接受，partial / duplicated / target-lost 仍判败）、`channel: cgevent`（显式真实 Unicode 注入；静态 region 也可用，缺省保持既有 type_text 路径） | **素材注入：composer（M498）/ 原生输入框（M507）**：composer 用 KimiCU `type_text` 不带 index（当前焦点注入）整串**追加到目标末尾**；`AXTextField` / `AXComboBox` 用 `lib/cgevent-key.swift` 的真实 Unicode keyDown/keyUp，避免 `type_text` 触发失焦取消。回读重试保持 M143 口径（目标串出现 N→N+1；目标字节完全未变才重试 ≤3 次；partial/duplicated 直接判败给诊断，不在残段后重注）。**原生输入框适用面（M507）**：target 解析与回读（`node.value`）对 AXTextField（搜索框 / 树内联重命名框 / 新建文件·子目录名框）、AXComboBox（两处列表筛选框）、AXTextArea（拒绝原因等多行 textarea）一视同仁——M504 归因的「逐字符 `press_key` 对输入框丢键」（'e' 本机确定性丢失）在这些目标上改走本动作（场景 31/32/47/52/73）。`target.name` 要写**注入前与注入后两个状态都能命中**的交替正则（空框 = 读屏名如 `查找` / `新建文件的名称`，**非空 = 只剩 `= "值"`**，见「真机 AX 读不到非空值输入框的读屏名」条），如 `查找\|limit`。**通道是 M498 探针 1–7 毙掉其余三条后的唯一幸存者**：press_key 逐键对 composer 丢键（'e' 确定性丢失，M497）、press_key `cmd+v` 本机 8/9 不落地、`type_text` 带 index 点节点 bbox 中心不保留 caret（长单行落正文中段）；不带 index 的 `type_text` 4/4 落地、无点击。**语义 = 追加到末尾，不是在 caret 处键入**：caret 由键盘导航定位、落点即判据的步骤（140/154 的 ⌃B/⌃F 后落字）不适用、留在 `do: keys`（该形态现无可靠通道，finding 已报）；其余注入时 caret 本就在末尾的场景（空 composer 首问、发送后复问）与旧 `do: keys` 逐字等价。**软断行之后的注入不适用（M518 真机实测，2026-10-14）**：`text` 里含软断行块（`composerObserver` 从 DOM 回灌的模型与 DOM 已分叉）时，type_text 的 AX 注入落点错位、文本被折进上一块（117/118/154 十行折成五块、第二行与第一行同行拼接），三场景已改走 `do: keys`——「追加到末尾」只在目标内容**没有**软断行块时才与逐键键入等价。**何时不迁——AXPress 插卡语境（M502 回退）**：卡片钮是 AXPress，插卡后 `type_text` 无 index 的真实投递与 AX `(focused)` 标记可背离（标记在 composer、盲注却落进编辑器，82/83/85 三场景实证），而带 index 的注入又不进 composer 模型（后续读模型状态的步骤穿帮）；该语境的素材注入若**素材串无 'e'**（press_key 确定性丢 'e'，M497）即可保留 `do: keys`（82/83/85 的三个素材步即此，各自附 `editor.unchangedSince` 守卫）。前置：注入时 composer 须持 DOM 焦点（各自的 clickInNode / 发送后焦点 retained 建立），焦点在别处会漏进焦点元素——回读判未落地 + 场景侧 `editor.unchangedSince` 守卫。**驱动差异（2026-12-10，评审 P3-4）**：`type_text` 带 index 时是否点击目标由驱动决定——KimiCU 一律点 bbox 中心；DSH 驱动在目标已 AX `(focused)` 时**只 activate、不点**，未聚焦才点「元素 × 窗口可见交集」中心（`drivers/dsh/README.md`「已知边界」16/17）。因此带 index 的重试在 DSH 下不再保证「重试前点一下」；AX focused 与实际投递背离时注入会落进实际焦点所在元素，回读仍判未落地，不会假绿。**attempt-1 焦点守卫（M501，M500 归因的落地）**：注入前解析目标节点，无 `(focused)` 标记时先点目标（AX 索引点击）再注——AXPress 插卡等动作后 AX 的 focused 标记与 type_text 无 index 走的「当前焦点」投递可能背离。焦点已在目标时零开销零行为变化（只读标记，不多点一下）；守卫动作与重试均落证据。**该守卫的适用边界（M502 改口）**：它只在本就迁到 `typeInNode` 的步骤里兜底，防不住 AXPress 插卡语境这一族（真机复跑实证仍漏注入编辑器——故 82/83/85 已回退 `do: keys`，见上「何时不迁」）；该语境的终防线是场景侧 `editor.unchangedSince` 守卫，不是这条焦点校验。**AX 注入改 DOM 但 composer 模型不可见**：composer 模型的内容输入走 keydown 路径，type_text 的 AX 注入不进模型——后续读**模型状态**的步骤（`@` 钮插入、按模型组装的留存）会穿帮（M498 三跑实证：模型把段落当空、引用插到段落首成「Image 1note-」）。**post-menu（原生菜单交互后）且后续读模型状态的步骤没有可靠套件通道**（M498 在 148 note- 步三通道全试：键盘注入 post-menu 死亡（M456）、type_text 模型不可见、剪贴板+原生菜单 Paste 文本在产品 paste 管线本可插入（模型一致）但两张卡片时 composer 达 max-height 滚动、右键 dy 落点命中卡片元信息行链接区开出 Look Up/Copy Link 菜单）——此类步骤留在 `do: keys` 并在场景内注释登记。**M864 把粘贴场景迁到 cgevent ⌘V 后，套件里没有在役的 post-menu 消费者**；将来若有场景必须走原生菜单，这条边界仍然成立。**`target.name` MUST 并联本轮注入文本**（硬规则，M779）：动作注入后要按同一 target 复读，而 composer 有内容时 AX 里只剩值（`AXTextArea = "fail"`，`aria-label` 的占位句读不到）——名字串里没有本轮文本就解析不到目标，回读判「目标消失」。因此正则写成两个分支（空态占位名或本轮注入的文本），如 `问点什么\|fail`。失败形态就是 `typeInNode 回读目标在注入过程中从 AX 里消失`：多半是这条口径不命中（文本其实已落进 composer），不是产品缺陷。解析在每次回读时重做（AX index 是快照域的）。**注意 name 是裸正则源码、不带 `/…/` 包裹**（与 `clickInNode` 的 `target.name` 同口径；`/…/` 是 `ax.has` 断言的 matcher 约定，两套别混）。`gapMs` / `keys` 与本动作互斥（迁移残留，`--check` 挡）。**`replace: true`（Quick Open 874）**：缺省 `false` 的追加语义不变；改查询时先在焦点守卫之后发真实 `cmd+a`，再注入文本，成功判据是整个 `node.value` 精确等于 `text`，不是追加口径的 N→N+1。全选必须发生在焦点守卫之后，否则候选行持有 AX focused 时全选可能不落进输入框，后续点击又会折叠选区。`replace` 只接受布尔值，写错由 `--check` 报 problem |
| `type` | `text`（非空字符串）、`clear`、`retries` | 输入到编辑器（内部先真实点击聚焦，避免落陈旧选区）；回读 + 有限重试与 `keys` **同一口径**：只在编辑器字节完全未变时重试（≤3），partial landing 直接报错不重试（判定边界见「已知边界」）。`text` 漏写在 `--check` 阶段即报（M379；此前会注入 `undefined`、连报 3 次未落地才暴露） |
| `clipboardRead` | — | 读**系统剪贴板**（M244）：固定 `osascript -e 'the clipboard'`，不接受命令与参数——套件刻意不引入通用 shell 通道（套件刻意不引入通用 shell 通道），只开这一个可断言的读数出口。返回命令 stdout 并做**行尾归一**（`\r\n` / `\r` → `\n`，再去掉一个尾换行）——AppleScript 把粘贴板文本按经典 Mac 行尾（CR）返回，不归一的话多行内容的 `exact` 断言必然假红（app 侧写的是 LF；M277 实测）；命令失败即**报错**（不把「读不到」当空）。日常断言用 `clipboard` 断言形态，本动作用于把读数写进证据 |
| `sleep` | `ms` | 等待。只用于三类口径：①外部写入后留一拍（≥1s，见「`do: settle` 的真实语义」节）；②负向判据的**有界观察窗**（定时任务类场景见「cron 场景的等待口径」节）；③no-op 保存的**缺席窗口**（≥1500ms，见「保存后的磁盘断言」第 4 条，`--check` 强制）。不要拿它猜异步事件的时长 |
| `record` | `as`、`file` | 记下文件 sha256/mtime，供 `changedSince`/`unchangedSince`/`mtimeNewerThan` 比较。`file` **支持 glob**（与 file 断言同源：取匹配文件里 mtime 最新那一份——诊断日志这类「文件名由 app 决定」的产物要用它）；**目标不存在即报错**，不把基线记成 null（null 基线在 `mtimeNewerThan` 那边会退化成「0 基线」的假绿，M272 补） |
| `recordEditor` | `as` | 记下编辑器文本，供 `editor.unchangedSince` 做**逐字节**比较。M864 起读数走**稳定读**：连续两次逐字节一致**且不含 U+FFFD** 才记基线；重读上限（默认 6 次 × 200ms）内仍不稳定 ⇒ **InfraError、整场 INVALID，拒记基线**（fail-closed，不拿最后一次残读/抖动值当基线）。KimiCU 的 AX 长值偶发在 UTF-8 边界截断（148 真机 run3/run6 现场） |
| `vaultWrite` / `vaultAppend` | `file`、`content`；两者都接受 `vault: "second"`（缺省 = 验收 vault） | 从外部改写验收 vault（模拟外部修改）；`second` 只写第二合成 vault，供 Quick Open 外部目录场景使用，不得写真实目录。**路径闸门见下节「vault 类动作的路径闸门」** |
| `vaultRm` | `file` 或 `files`、`recursive`（布尔，缺省 false） | 从外部**真删除**（不存在即报错）——触发 `fs_not_found` 与「保存冲突」是两条不同分支。`recursive: true` 只用于清场景自己造的目录；**递归与非递归共用同一道路径闸门**（见下节）。最后一段是符号链接时**删链接本身、不删目标**（只校验链接所在位置） |
| `vaultSparse` | `file`、`size`（正整数，字节）、`vault?` | `ftruncate` 出一个「大小 = size、内容为零、几乎不占磁盘」的稀疏文件（路径闸门与 `vaultWrite` 同一道）。用途：把 app 的**按大小拒绝**分支（50MB 上限）变成可达，或给**瞬时状态**（装载指示这类）撑开观察窗（场景 49 / 60）。`vault: "second"` 指定写入第二个合成 vault——**撑窗口的放大器必须落在切换目标那一侧**（场景 60：切换目标是 B，窗口就在 B 的装载段）；缺省是验收 vault |
| `configWrite` | `lastVault`、`keys`、`restart`、`requireVault`、`theme`、`contentWidth`、排版三项、`autoIndent`、`editor` | 改写隔离 config.json（默认重启 app）。`lastVault` **缺省沿用当前值**（显式给才覆盖）——启动恢复的失效路径靠它把 `last_vault` 指向一个不存在的目录；`requireVault: false` 只放宽本步重启的就绪门（见下条）。`theme` / `contentWidth` / 排版三项 / `autoIndent`（M272，`editor.auto_indent`）同样**缺省沿用当前值**（M228 起含 `ui.content_width`）：一次 configWrite MUST NOT 把前面设过的键连表抹掉。**`editor`（M379，早期「`config` 通道只透传 `keys`」缺口）**：给一张 `[editor]` 表（snake_case 键）**整表透传**——当前表整份带过来、这张表覆盖，具名参数仍优先。用于构造「M180 这类新增 editor 配置项」的启动口径，新键不必回来改套件；同一张表也可直接写在 front-matter 的 `config: { editor: … }` 里（起 app 之前生效） |
| `clipboardImage` | `synth: { width, height, seed }`（三个正整数，全可选） | **合成一张 png 并置入系统剪贴板**（M416，change paste-clipboard-image）：`scripts/acceptance/lib/png.mjs` 手写 PNG 编码器（`node:zlib`，零新增依赖）+ 确定性「类截图」生成器（同 `seed` ⇒ 逐字节相同的图，S2 的跨笔记去重据此可复现）；落盘到临时目录后经 `osascript` 的 `«class PNGf»` 置剪贴板（pasteboard 上同时出现 `public.png` + `public.tiff`，即系统截图的形态）。**二进制 fixture 不落 git**——分辨率是场景参数，能生成的东西不落二进制。动作把合成图的分辨率与**字节数**写进证据（`note`），S5 的体积实证取它做「剪贴板侧」读数 |
| `clipboardText` | `text`（字符串） | 把纯文本置入系统剪贴板（M416 场景 114：文本粘贴回归的输入面）。与 `clipboardRead` / `clipboardImage` 同一条固定命令纪律，不开通用 shell 通道 |
| `note` | `text`（可选）、`file`（可选，支持 glob） | **证据型读数**（M416）：把一句文本写进证据目录；`file` 给了就附上命中文件（glob 取 mtime 最新一份）的 `size`。给**不卡 PASS/FAIL 的实证场景**用（S5 的转码体积）——它不是断言形态，判不判红由场景自己另写断言 |
| `migrateHarnessSessions` | — | **跑一次性归位脚本**（M433，change `harness-sessions-per-vault`）：以**隔离配置目录**为入参执行 `scripts/migrate-harness-sessions.mjs`（`node <script> <envHome>/lumir`，cwd = 仓库根），等价于「用户手跑一遍」（脚本不进产品运行时，也不进任何门禁）。把脚本 stdout 与退出码落证据，并断言**退出码 0**（有文件搬不动时脚本自报并返回 1，重跑收敛）——归位正确性 / 孤儿桶 / 幂等的判据由场景自己的 `file` / `glob` 断言给（场景 125）。它是套件里**唯一**会执行仓内脚本的通道，刻意收窄成这一个固定命令（与 `clipboardRead` 同一条「不引入通用 shell 通道」纪律） |
| `restart` | `requireVault`、`windowState` | 重启 app（崩溃恢复类场景）。**`windowState`（M437）**：构造「启动时的窗口尺寸存档」现场——`{clear:true}` / `{width,height}`（逻辑点，套件补 `version`）/ `{raw:"…"}`（原样落盘，造截断 JSON 这类损坏档）三取一。写在 **stop 与 launch 之间的空窗**里（app 退出时会 flush 存档，活着时预置会被覆盖）——所以只能挂在 `restart` 上，别的动作上静默无效（`--check` 挡）。消费者是场景 126 |

### vault 类动作的路径闸门（finding-727）

**覆盖面**：本次闸门覆盖两类「场景可指定落点」的写通道——(a) `vaultWrite` / `vaultAppend` /
`vaultSparse` / `vaultRm` 四个动作（按场景参数写 / 删路径）；(b) front-matter `fixtures:` 的
拷贝目标。前者走 `app.mjs` 的 `resolveVaultActionPath`（静态 `--check` 与运行期共用同一函数、
同一组参数与同一份键表）；后者走 `resolveFixtureEntry`（内部调同一闸门，另加「源限
`fixturesDir()` 内」）。其余写盘动作的落点不是场景给的自由路径，各自的约束见本节末表。

- **相对路径**：相对本步的合成 vault（`vault: second` 用第二个），规范化后必须严格落在该
  vault 内；`../../x` 这类 `..` 逃逸拒绝。
- **绝对路径**：只允许两个合成 vault 与 `suiteOwnedRoots()` 里的套件自有根（当前唯一一项
  是 `$outside` = `<envHome>/../outside`，935 / 937 在 vault 之外造的沙箱目录）之下，根目录
  本身一律拒绝。场景 263 的 `$vault-b/beta.md`、935 的 `$outside/tier-out-*/...` 因此照常
  可用；用户 HOME / `/etc` / 别的仓目录 / 隔离配置目录一律拒绝。`suiteOwnedRoots()` 是新增
  放行根的**唯一扩展点**；隔离配置目录的写入口径只由 `util.mjs::envRelPath` 定义，不在这里
  开第二条通道。
- **符号链接**：写盘类先按真实路径规范化（含悬空链接的目标展开、链父目录先 realpath 再解析
  相对目标）再判，绝对路径写盘的**最后一段**同样跟随——链接指向 root 之外即拒，链接目标不会被
  改写；`vault/<链接>/<文件>` 与 `vault/<悬空链接>` 两种形态都覆盖。`vaultRm` 不跟随最后一段：
  删链接本身，链接目标不受影响。
- **`$outside` 入口护栏（fail-closed，`InfraError` ⇒ 整场 INVALID）**：`suiteOwnedRoots()` 的根 MUST 是真实目录——根本身
  是符号链接、不是目录、或真实路径不是「envHome 父目录真实路径 + outside」（缺省即
  `<repo>/.local/acceptance/outside`）时拒绝；它跨运行持久、宽松沙箱下被测产品会往里写，
  不能只靠路径前缀。
- **递归删除不放松落点**：`vaultRm` 的 `recursive` 只改 `rm` 的 flag，递归与非递归共用
  同一道闸门。
- **未知键 fail-loud**：四个动作只接受各自键表（如 `vaultRm` 不接受 `vault`），写错键名在
  `--check` 与运行期都报错，不静默落回主 vault。
- **`fixtures:` 拷贝**：条目 MUST 是相对验收 vault、不含 `..` 的路径（绝对路径同样拒绝）；目标
  经同一条 `resolveVaultActionPath`（相对验收 vault、符号链接逃逸同拒），源经真实路径规范化后
  MUST 位于 `fixturesDir()` 内。静态 `--check` 与运行期 `copyFixture` 共用 `resolveFixtureEntry`。

闸门自己的用例见 `lib/execute.test.mjs`：允许面 PASS + 逃逸面 FAIL 且**盘面无副作用**的双向
判据，四个动作各有独立逃逸用例（反向必红可逐个动作回退验证）。

其余写盘动作的落点约束（现状，不归本闸门管）：`envWrite` / `mockFill` / `seed.envFiles` /
`envChmod` 只收相对 `<envHome>/lumir` 的路径（`envRelPath`，拒绝对路径与 `..`）；`configWrite` /
`cronStateEdit` / `cronTaskEdit` / `restart.windowState` 的落点都是隔离配置目录下的固定文件；
顶层 `policy:`（change `replace-permission-modes-with-review-tiers-dec12` 的 `writeVaultPolicy`）落点是固定文件 `<vault>/.lumir/permissions.json`，
先过 `assertVaultPathAllowed`，不是场景给的自由路径；
`seed.generatedFixtures` 走 `vaultRelPath`（字面拒绝绝对路径与 `..`，不做符号链接规范化——它在
vault 重置之后、起 app 之前执行，fixtures 目录里没有链接，这是已知的低风险边界）；
`migrateHarnessSessions` 只以隔离配置目录为入参跑仓内一次性脚本。

### `do: settle` 的真实语义与「外部写入后先留一拍」（M249）

`do: settle` = **真 settle**：连续两次 AX **快照正文**逐字节一致才返回（编辑器在位时直接复用
`lib/drive.mjs` 的 `settle()`；「已装载 vault 但一个标签都没有」与「未打开空态」这两类合法终态
里 `AXTextArea` 本就不存在，走同口径的无编辑器门版本）。15s 仍未收敛时退回最后一次读取、在证据
里落一条 note，**不**把这一步升级成 FAIL——settle 只是断言前的稳定等待，界面是否真的收敛由场景
自己的断言证明。改口径前的旧实现是**单次** `readAx`（名实不符），来历与现场见 finding
`20260927-worker-watch-mkdir-improve-vaultwrite-ax-do-settle-60`。

**「正文」= 原始快照剥掉快照产物 id 行，其余逐字节比较（M759）**：KimiCU 的 `get_app_state`
首行带 `AX snapshot_id=<UUID>`（mode=full 另有末行 `Screenshot: … screenshot_id=…`），而 M751 起
套件每次请求都带 `disable_diff: true`（取全树，见「已知边界」的 M751 条），KimiCU 因此**每次
调用都新建快照**、这两个 id 每次读都换。逐字节比整份原文会让「连续两次一致」永远不成立——
post-M751 观察到的 25 次 settle 执行**全部** 15s 超时（全仓 129 个 settle 步骤，最坏白等约 32
分钟；连 47b 的静态启动屏都超时，证明不是界面还在变），调查报告
`.local/reports/settle-stability-oct27/README.md`。两处实现（`lib/drive.mjs` 的 `settle()` 与
`lib/execute.mjs` 的 `settleEditorless()`）因此共用 `lib/drive.mjs` 的 `snapshotBody()`：**只剥
行首这两行产物 id**，节点行、`[N]` 索引、bbox、`(focused)`、`element_count`、`truncated`、
窗口矩形（`captured_bounds` / `window_bounds`）仍逐字节参与比较——断言没有放宽，只是不再把「换了个句柄」当成界面变化。返回给
场景与证据 dump 的仍是**原始**快照（`ax.has` 断言看原文）。回归测试 `lib/drive.test.mjs`（id 变化
⇒ 快速稳定；节点 / `element_count` / `truncated` 变化 ⇒ 仍判未稳定；无 `AXTextArea` ⇒ 编辑器门
不放宽）与 `lib/execute.test.mjs` 的 settleEditorless 用例把它钉成机器判据。

**外部写入后先留一拍（≥1s）再读 AX**：`vaultWrite` / `vaultAppend` / `vaultRm` / `vaultSparse`
之后紧跟的**第一次** AX 读取会与那次 DOM 刷新抢——M245 五轮真机探针实测：写盘后立刻读会漏掉新增
的树行（`AXButton (restyle-dir)` 整行不在 dump 里），先等一拍（200ms 足矣，口径取 ≥1s 留裕量）再
读则必过；而这个漏读会**级联**成假缺陷（目录行读不到 → 下一步点不到它 → 再下一步等它折叠着的子行
→ 60s 超时，看起来就是「几十秒不刷新」，M245 据此翻转了一次根因）。写这类场景时不要拿「写入后
立刻读」当判据：先 `do: sleep {ms: 1000}`（或 `do: settle`——真 settle 本身就要求连续两次一致，
两次之间的采样间隔 `SETTLE_SAMPLE_MS`（`lib/drive.mjs` 导出，当前 700ms）就是那一拍）再读 AX。
既存场景里手写的 `sleep 1000` / `sleep 1200` / `sleep 1500` 是同一口径。

### `settle` 不是「等异步活儿干完」——要等状态就用 `do: waitFor`（M296）

`settle` 的判据是「连续两次 AX **快照正文**逐字节一致（产物 id 行除外，见上节）」，因此它只回答「界面**此刻**静止」。在
change `vault-open-ignore-set` 之前，`vault_open_path` 是**同步 command**：装载期间主线程被占住，
`get_app_state` 只回 `element_count: 1`（没有 `AXTextArea`）⇒ `drive.mjs` 的 `settle()` 的编辑器门
不成立，于是它**顺带**变成了「等装载跑完」。`#[command(async)]` 落地后界面在装载期间保持响应，
那个副作用消失——正文逐字节一致（旧 vault 的树 + 装载指示在场）⇒ `settle` 在装载**途中**
就返回。

**现场（M296 首跑，2026-09-29，`.local/acceptance/2026-09-29/`）**：场景 60 与 67 在切换
后紧跟 `do: settle`，`settle` 返回时 AX 里仍是切换**前**的 vault（60：A 的 40 个标签 + 指示；
67：`Vaults:…-b` + 指示），后续断言因此全对着旧状态判红（60 的「B 装载完成」三条 + 后面的
「按需装载」两步连带超时；67 的「A 装载完成」四条）。**这不是产品缺陷**：同一批里 67 的
「打开段内可响应」三条（指示 + 界面节点 + 「此刻仍是 B」的时间见证）**全部 PASS**，说明装载
正在异步正常推进；60 的 AX dump 也证明 B 最终装载成功（树里是 `beta.md` + 20 个 `big-*.md`）。

**口径**：等装载 / 等按键生效 / 等覆盖层收起这类「等一件事发生」的地方，一律
`do: waitFor` + 一个可观测终态（例：`{ has: ["Vaults: <目标 vault> (click to see all vaults)"],
not: ["AXProgressIndicator"] }`）；`settle` 只在「判据明确不依赖任何在途异步工作」时用于稳定，
`sleep` 只用于「已知固定窗口的留一拍」（外部写入那一类），**不要**拿它们猜装载时长；
保存（`⌘S` / save-all）后的磁盘断言不用 `sleep`，用 `waitForFile` 等同一个事实（见下节）。

### 保存后的磁盘断言：先 `waitForFile` 再判（2026-12-09）

`⌘S` / File → Save All / 「保存并…」的写盘是异步链路：真机 266p（2026-12-09 20:58，load 5–8）
实测编辑后文档与 dirty 都对，`⌘S` 后约 400ms 读盘仍是**旧字节**，下一条基线才看到写入落地；
261 / 265 / 266 / 272 的间歇性「编辑可见但没保存」FAIL 即此，是判据时序而不是数据丢失
（证据 `.local/acceptance/2026-12-09/266p-editor-witness-divergence/steps.md`）。

口径（r1 评审后收紧）：

1. 保存动作之后的**正向** `file` 断言（`has` / `exact` / `changedSince`）MUST 先有一条
   `do: waitForFile` 等**同一个 path、同一个判据**成立，再落原断言；等待与判定同源，不用 `sleep`。
   保存类等待 MUST 显式写 `timeoutMs`（统一 `15000`；默认 120s 会让坏链路逐个耗满两分钟）。
2. 等待条件 MUST 有区分度：不许在**保存前已知字节**上已经成立。已知源 = fixture
   （`fixtures/` 下的 .md 与场景声明的 fixture）、场景内 `vaultWrite` / `vaultAppend`、上一条
   `exact`、上一次保存窗口建立的 `has` / `exact` 事实。`--check` 会静态重演这些字节并在条件
   已成立时报 problem——首选「动作前 `record` → `changedSince`」。
3. 负向判据（`not` / `unchangedSince` / `mtimeUnchangedSince`）是「没写」的缺席检查，走第 4 条；
   `not` 本身不证明「没写」（它只判某个子串不在场），不在此列。
4. **no-op 保存 / 「没写」判据**没有可等待的正向事实：等待一个本来成立的条件等于没等。口径是
   显式**缺席窗口** `do: sleep {ms: 1500}`（覆盖 266p 实测 ~400ms 写盘 + IPC 裕量，不短于旧写法
   的 1200ms），随后用 `unchangedSince` + `mtimeUnchangedSince` 成对判。**等价屏障**：同一保存
   窗口里已经有一条**有区分度**的正向 `do: waitForFile`（条件不是在保存前字节上已经成立）时，
   它证明这次保存的写入已落地，其后的「没写」判据不必再等窗口。`--check` 对保存窗口内的
   `unchangedSince` / `mtimeUnchangedSince` 强制这两条之一；走缺席窗口且没有正向屏障时两半必须
   成对写（写了同一份内容时 sha256 相同而 mtime 会推进）。整条 `file` 断言同时带这两个键时
   `--check` 豁免正向要求（字节等于基线已蕴含 has / exact）。
5. 保存窗口到下一个**改变文档 / 磁盘 / 打开上下文**的动作才关闭；`sleep` / `settle` /
   `waitFor` / `waitForFile` / 键盘（含 Escape 取消）/ `record` / `focusWindow` / `hover` /
   `scroll` 不关闭（`⌘S → Escape → file.has` 因此仍会被检查）。

**触发器**（`saveStepKind`）：`⌘S` 的 `cmd` / `command` / `meta` / `super` 别名、File → Save All、
中文 `保存全部 / 全部保存 / 保存并… / 覆盖保存 / 另存为`、英文 `Save All` / `Save and …`，以及
设置面板的 `保存` / `Save`。**设置面保存是异步可见的**：Rust `settings_apply` 是同步 command，
`apply_at` 返回前已完成原子写（`src-tauri/src/commands.rs:132`）；但前端 click handler 以
`void save(false)` 触发（`src/settings-panel.ts:3718`），DOM 事件不等待 IPC 往返，场景同一步读
`env:config.json` 仍会抢跑——250 / 258 / 264 均用「保存前 `record` → `waitForFile changedSince`」。
09b 把保存重绑到 `⌃S`，目前没有 file 断言，未纳入自动识别。
自动保存已在 M278 移除，不在范围内。

`07 / 41` 的「冲突后磁盘仍是外部版本」与 `50 / 59` 的「对照文件没被本次保存改写」是**缺席检查**：
不再用伪等待，改成保存前 `record` + `unchangedSince` + `mtimeUnchangedSince`。`07 / 41` 的冲突
屏障是 AX 里的「保存冲突」——它不在 lint 可识别的屏障集合里，所以另补了 1500ms 缺席窗口；
`50 / 59` 的屏障是同一保存窗口里另一条**有区分度**的 `waitForFile`（`50` 等 tabs-long 落盘、
`59` 等被编辑文件 `changedSince`），走等价屏障路径；`250` 的设置面拒绝路径同样补了 1500ms 窗口。

**`--check` 的已知边界**：保存窗口的静态重演有四处结构性盲区——① 上一次保存窗口只建立了
`has` 事实（没有 `exact`）时，只有字面相同的 `has` 会被认成「保存前已成立」，语义上被蕴含但
字面不同的正则会漏过；② 保存窗口里某个文件被写了却没有任何断言时，磁盘模型仍是 fixture 字节；
③ 保存窗口里的 `record` 基线记成 null（没有可信的保存后字节）时，对应的 `changedSince` 不做
区分度检查；④ `$vault-b/`、`env:`、绝对路径一律按未知处理（`--check` 不读隔离配置与第二合成
vault）。①③④只会**少报**；②与「上一窗口建立的 `has` / `exact` 事实在后续一次没有断言的保存
之后过期」会**多报**——陈旧 fixture 字节恰好满足等待条件而真实保存前字节不满足时，一条合法等待
会被误判成「保存前已成立」。多报的后果只是 `--check` 显式报红，不会在运行时假绿；改用「动作前
`record` → `changedSince`」即可避开。

**屏障语义（窗口级，不按 path 配对）**：正向 `waitForFile` 屏障在整个保存窗口内全局生效，不要求
与被判「没写」的文件同 path。`50` 用 tabs-long 的写盘落地推断 tabs-b 没被写、`59` 用 off.js 落地
推断 enter-indent.js 没被写，依赖「同一次保存的其他写入不会更晚落地」这个假设。判定为未知（null）
的等待也算有区分度、因而算作屏障（如 `env:` 路径，或基线记在窗口内而成 null 的 `changedSince`）；
这一类只会让 lint 少报。

**就绪门与 `requireVault`**（M159 起）：每次起/重启实例后套件等「左栏文件树 + 编辑器节点就位」
（`lib/drive.mjs` 的 `waitAppReady`）。严格门的判据是「树头部的 vault 入口按钮（形态 A，
读屏名 `vault：{名称}（点击查看全部 vault）`，见 deck D96）+ 至少一个
`.md` 行」——`last_vault` 失效 / 无 `last_vault` 时前端**合法地**停在未打开空态（树 pane 里
没有文件行），严格门必不成立。因此 `configWrite` / `restart` 支持 `requireVault: false`：
本步的就绪门放宽为「树 pane 呈现任一种形态（文件行、空态说明行+打开入口，或首启模式的唯一
按钮）+ 编辑器在位（首启模式以该按钮为正观测）」。**默认仍是严格门**；放宽是逐步、显式的，
终态由该场景自己的断言证明，不是「放宽即放行」。

严格门认**三种**合法终态；`requireVault: false` 另认第四种（M164 补第三种；change
add-first-run-onboarding-nov25 补第四种）：

| 终态 | 判据（都在 `waitAppReady` 里） | 何时出现 |
|---|---|---|
| 已装载 vault + 有文件行 | 入口按钮在 + 至少一个 `.md` 行 + `AXTextArea` 可读 | 默认形态 |
| 已装载 vault + 空工作区 | 入口按钮在 + 共享 region 标题「使用小贴士 / Tips」在 AX 里 | 该 vault 还没有会话历史（**启动常态**，M163 起）：共享四条 Lumir 特有 tips 盖住正文，inert 编辑器从 AX 里消失——严格门不认它的话每个场景都会在这一步超时 |
| 未打开 vault 的空态 | 树 pane 的空态说明行（D5）+ 打开入口，且 `ax.textarea` 在位 | `last_vault` 失效 / 无 `last_vault`；**只有** `requireVault: false` 才认 |
| 首启模式（无 `last_vault`） | AX 里真实的 `AXButton`，读屏名精确是 `添加 vault` / `Add vault`（D1034）；不要求 `AXTextArea` | 真正首次启动：启动面盖住树与编辑器；**只有** `requireVault: false` 才认。`requireVault: true` 时落到这里说明 `last_vault` 意外丢失，必须报红 |

第二 / 第四行的判据都是**正**观测（引导文案 / 按钮必须真的在 AX 里），不是「编辑器读不到就当就绪」——REVIEW.md「读不到当成空」条禁的是后者。首启终态还要求节点 role 是 `AXButton`：同名文本只是 `AXStaticText`、或 AX 里没有该按钮（空 AX）都不算就绪。`editor.*` 类断言仍严格：`AXTextArea` 不可读一律 FAIL，不会在空转的 `""` 上下结论。

### cron 场景的等待口径：正向等事件、负向留窗口（M746）

定时任务类场景（169 / 174 / 207 / 210 / 213 …）的等待二分，不再按「`$nextMinute` 至少 +60s +
30s tick + 投递」估一个固定时长去 `sleep`：

- **正向（等某个事件发生）**：等 `cron_notified` 这类「投递成功后才写」的日志事件，用
  `do: waitForFile` + `jsonl: { event, task, kind }`——判据与随后的 `file` 断言同源（见动作表
  `waitForFile` 条）。`timeoutMs` 要覆盖最坏时序：`$nextMinute` 最远 = 写入时刻 +120s（恰好写在
  分钟边界之后），加 30s tick 与投递，到点类等待写 `180000`。
- **负向（证明某事没有发生）**：没有可等的锚点——「没发生」正是期望态，`waitForFile` 的
  `count: 0` 会在第一次读取就成立（等于没等）。负向判据保留一段**有界观察窗**：`do: sleep` +
  显式毫秒数 + 一行「这个窗口覆盖哪条路径」的注释，窗口结束再断言。窗口按要覆盖的路径定，
  不按事件总时长估。
- **窗口大小的口径**：同一次评估内的回归（本该只投通知却发起运行：handoff 与投递在同一个 tick
  的同一轮 `evaluate` 里，`cron_run_started` 秒级落盘）给 5s；单个触发源的去重（焦点触发：
  合并 200ms + 投递 + 日志批量落盘 200ms）给 3s；要跨定时器 tick 的（重启后补触发 / 定时器
  是否补投）给 ≥30s（174 用 40s）。

**174 重启后那一段为什么不能事件化（M746 核实的机制）**：当日去重命中时 `cron::plan` 返回
`Plan::Idle`，`dispatch` 不为它落任何事件（`src-tauri/src/lib.rs`）——「正确地什么都没做」在
磁盘上没有正向见证，只能留窗口。207 / 210 的**到点**等待在 M616 起就已用 `waitForFile`（等
`cron_notified` 落盘）。

**诊断事件的断言也要等它落盘（M746 真机实测，2026-10-27）**：`cron_task_registered` /
`cron_task_removed` 这类由工具调用产出的事件同样是**批量落盘**（`logging.rs` 的 200ms 静默期）。
UI 回执（「定时任务已注册。」/「任务已删除。」）出现时，那一行可能还在缓冲区里——207 / 210 原来
在这条回执后**立即**断言日志，真机上两场都因此判红（当日现场：断言时日志 8 / 9 行，目标行在下一批）。
口径：凡「等下一条日志证据」的地方一律先 `do: waitForFile` 再断言（等待条件就是最终要断言的
那条 JSONL 记录，`timeoutMs` 20s 足够），不要用 `sleep` 补拍。

**别反向优化**：`sleep` → `waitForFile` 的方向是「等真正要断言的那件事」，不是「把时长改短省
时间」——169 的旧 `sleep 125000` 最坏可到 ~150s（`$nextMinute` 最远 +120s，再加 30s tick），
短于最坏时序，本身就是一条随写入时刻漂移的假 FAIL。

### 断言（每个 `expect` 条目一条记录）

| 形态 | 字段 | 说明 |
|---|---|---|
| `ax` | `has` / `not` / `count:{pattern,exact,min,max}` / `focused` | `has`/`not`/`count` 在 AX 树**文本**上匹配；`focused: "AXTextArea"` 走**解析结果**——要求 AX 里恰有一个 focused 节点且其 role 命中（键盘落点类断言用这个，别用跨节点的正则，见「已知边界」）。**跨行判据不要写在这里**：KimiCU 0.6.8 起 dump 原文里的换行是**字面 `\n`**（`ax.text` 上没有真换行），`[\r\n]+` 在原文上正向恒不命中、负向恒真——用 `node`，见「已知边界」的「多行 UI 文本的换行编码」条 |
| `node` | `role`、`name`（裸正则源）、`present`（布尔，必填）、`nth` | **节点在场性断言**（M669）：走 `findNode` 的**解析结果**（`role` 精确匹配 + `name` 对 title / label / value 任一命中；`name` 是**裸正则源**，与 `target.name` 同口径，不是 `/…/`），`present: true` 要求找到、`false` 要求找不到。**什么时候必须用它**：判据串（钮的可访问名、状态串）一旦也可能出现在**正文**里，`ax.has` / `ax.not` 就在整棵树的文本上匹配正文——负向断言恒红、正向断言恒绿（场景 224 的实证：fixture 正文自带「回到底部」）。正文里的字不是节点，`node` 因此有区分度。三条边界：① 退化快照（0 个节点）一律判 FAIL，不在不可观测的窗口里下结论（REVIEW.md「读不到当成空」条）；② `fanout_cap` 截断会让真节点不在快照里，负向判据的完整性见证取被截断方向的反面（见「已知边界」的 AX 截断条）；③ **编辑器内部文本不算节点**：`AXTextArea` 的后代 `AXStaticText`（CodeMirror 把正文拆成子节点，同一串文字既在正文里也在编辑器 value 里）不参与判定——否则 composer 里的原文会把 transcript 的负向断言打成恒红（真机 882 的现场：撤回后原文只应在 composer，`node: { role: AXStaticText, name: "q882-WITHDRAW", present: false }` 却命中了 `AXTextArea` 下的子节点）。编辑器内容一律经 `AXTextArea` 自己的 value 判（`role: AXTextArea` + `name`）。消费者：224（回到底部 / 有新内容浮钮）、163b（浮层行 AXMenuItem 与标题栏 AXPopUpButton 的 role 分流）、117 / 118 / 140 / 154 / 156（composer 的跨行判据：`name` 写 `'…\n+…'` 判「两串之间有没有换行」，`present: false` 是它的负向形态——匹配的是 `parseNodes` 还原后的文本，见「已知边界」的「多行 UI 文本的换行编码」条）。**`bbox`（2026-12-10）**：可选，给「节点在场但其几何位置才是判据」的场合（唯一消费者 868 的候选列表揭示）——`bbox: { above \| below \| inside: { role?, name, nth? } }`，只收一个关系键，参照物是同一份 AX 读数里的另一个 UI 节点；`above` = 节点盒整体在参照盒上沿之上，`below` = 整体在下沿之下，`inside` = 整体落在参照盒内。只能在 `present: true` 上写；节点或参照物缺 bbox 一律 FAIL（读不到不当「在带外」）。坐标空间随快照（mode=ax 窗口局部点 / mode=full 截图像素），代码不做换算；`--check` 挡缺 name、多关系键、未知键与非法正则 |
| `metaLine` | `role`（角色节点完整文本，逐字）、`time`（子串或 `/…/`） | **「角色 · 时间」行的结构化判据**（场景 152 的假 FAIL 收口）：真机 AX 把 who 行渲染成**两个相邻的 `AXStaticText`**（`你` / `· 3秒前` 各一个节点），连续文本正则跨不过节点边界——读数在场也判红。判法：找文本**恰等于** `role` 的节点，要求它**紧邻的下一个同级节点**是 `AXStaticText` 且文本命中 `time`。失败面全部判红：快照退化（0 节点）、角色节点缺失、后面没有同级节点、相邻节点不可读 / 不是文本 / 文本不匹配（错配）；**每一条**匹配角色的节点都要有读数（多消息里只有一条带读数同样是回归）。`role` 不做正则（逐字比较），`time` 走 `matcher()`，且 MUST 取**被测形态自己的**合法取值集合——live 与 restored 两档不同（`src/harness-panel.ts` 的 `whenTextOf`：restored 同日 `N秒/分钟/小时前`、跨天短日期，没有 live 档的「刚刚 / 昨天」）；消费者：152 |
| `editor` | `has` / `not` / `unchangedSince` / `changedSince` | 在编辑器文档文本（AXTextArea.value）上匹配；`*Since` 引用 `recordEditor` 记的基线，做逐字节比较。M864 起 `*Since` 的比较侧也走**稳定读**：连续两次一致**且不含 U+FFFD** 才下结论；上限内仍不稳定 ⇒ **InfraError / 不可判定**（整场 INVALID），不落 PASS/FAIL——耗尽路径绝不拿最后一次读数比较（r1 P1-1）。`has` / `not` 仍单次读。**它是渲染窗口，不是整篇正文**（2026-11-27 场景 881 的 r1 / r4 实证）：`AXTextArea.value` 只含 **CM 已渲染的行**（短文档看起来像全文——49 行全渲染；长文档只有窗口——160 行只到第 53 行（解码后 215 字符；dump 转义态 267），r4 dump 01）。因此 `editor.has` / `ax.has` **可以**判「某行是否已渲染进窗口」（远距行有效：跳转前不在、跳转后在），但 MUST NOT 当作整篇内容或精确像素可见性；`*Since` 只覆盖窗口——**跨滚动 / 跳转后不可再用它判「正文不变」**（窗口内容会变），零写盘改用 `file` 的 sha256 + mtime。落点另用被测功能自己的读数（goto-line 再开一次读预填 = 光标行号，见场景 56 / 881）或 chromium 的实测几何（`m281-goto-line.spec.ts` 的 `lineCenterOffset`） |
| `file` | `path`、`exists`、`has`、`not`、`exact`、`count`、`jsonl`、`jsonlOutput`、`changedSince`、`unchangedSince`、`mtimeUnchangedSince`、`mtimeNewerThan` | `path` 相对验收 vault；`env:` 前缀指隔离配置目录；`xxxSince` 引用 `record` 记下的基线。`unchangedSince` 只比 sha256，`mtimeUnchangedSince` 比 mtime 精确相等——「不落盘」这类判据两个一起用（写了同一份内容时 sha256 相同而 mtime 会推进）。`exact`（M832）是**整篇逐字**判据：文件的 UTF-8 全文与期望字符串逐字节相等，缺失 / 目录 / 读失败一律 FAIL；给「保存后盘上内容 = 编辑模型终态」这类判据用——`has` 是子串，对多余字符与顺序错误没有区分度，能写 `exact` 时优先它。**一条断言里写多个判据键时逐键判、逐键落一条记录**（M543 起；此前是一条 `if` 链按优先级只判第一个命中的键、其余静默失效——照上面这句成对写 `unchangedSince` + `mtimeUnchangedSince` 时，mtime 那半从未执行。多键时每条记录的 label 冠 `［键名］`，steps.md 里一条判据一行）。`jsonl`（M612）是**字段序无关**的 JSONL 判据：`jsonl: { event: cron_click, ok: "true", action: run }`——逐行 `JSON.parse`，要求**存在一行**同时满足全部字段；值按日志的字符串化口径比较（`logging.rs` 的 `field_text` 把布尔 / 数值都写成字符串，故 `ok: true` 与 `"true"` 等价）。多字段日志断言用它，别按序列化顺序拼正则。`path` 含 `*` 时按 glob 在父目录里取**匹配文件里 mtime 最新的那一份**再断言（诊断日志按 UTC 日期命名、`env/` 目录跨天复用，写死日期的断言会在之后每天读到上次 run 的旧文件而永久空过——这条是给那类「按日期滚动、目录不重置」的产物用的）。**目录**（M324）：`exists` 对目录成立（只有它读得到目录——`fileInfo` 走 `stat` 的目录旁路，只回 mtime/size、**不读 sha256**）；目录上的 `has` / `not` 与 sha256 类判据（`changedSince` / `unchangedSince`）**一律判 FAIL**，那几项对目录没有可观测量（改动前它们分别抛 EISDIR 与在 `undefined === undefined` 上恒真）。`jsonlOutput`（M783）是**工具结果**的解析后判据：`jsonlOutput: { tool: vault_list, has: { kind: directory, path: vault/x } }`——逐行 `JSON.parse`，只取 `payload.kind == "llm_request"` 的行的 `request.messages[]` 里 `type: "function_call_output"` 的项，再把它的 `output`（**字符串化 JSON**，见「harness 配置」节的两种编码形态）解析一层，按字段值判。`tool` 可省（不限定工具名）；写了就按 `call_id` 与同文件的 `function_call.name` 配对——输出项自身不带工具名，**工具名限定是区分度的来源**（同一场景里两次 `vault_list`、`pwd` 与 `cat` 都是 `cli_run`，不限定就只能判「某个结果里出现过」）。`has` = 存在一条结果的**任意层级**有个对象同时满足这些字段（子集语义：不要求对象只有这些字段；数组也下探，`entries[]` 里的条目因此能直接判）；`not` = 一条都没有。字段值**逐字相等**（字符串 / 数值 / 布尔 / 数组 / 对象深度比较），**不是 `matcher()`**、不写正则、也不需要任何转义。`has` / `not` 本身 MUST 是非空对象——YAML 里写成空值（`has:`）解析为 `null`，静态校验与运行期都判 FAIL、不进判定（`null` 与「没写过这个键」是两种事实，判定按方向取实际值，不做合并）。**解析不出东西一律显式 FAIL**：坏 JSON 行、缺 `output`、`output` 不是字符串 / 内层不是 JSON 对象、按 `tool` 限定时有结果配不上 `function_call`，以及**一条工具结果都没有**（负向断言在空输入上恒绿，必须判红——REVIEW.md「读不到当成空」条）。同一会话里 `llm_request` 的历史是累积的，同一结果会在后续多行重复出现，判据按 `call_id` + 原文去重后再判。**`message#json`（M784）是内层字符串的二次解析**：`has: { code: cli_redirected_to_vault_tool, "message#json": { suggested_tool: vault_move } }`——字段名**精确等于** `message#json` 时，**单趟**扫候选对象的 `message`（字符串）——字符串 / 转义状态 + 未闭合起点栈，把花括号平衡的区块切出来，只对**最外层**区块做一次 `JSON.parse`，再把解析出的对象连同它的嵌套对象（数组下探）一起当候选（整段就是 JSON 也覆盖），任一个候选按期望的字段子集 / 深度相等命中即成立。**成本是线性的**：每个字符只看一次、解析量 ≤ 文本长度——连续未闭合 `{` 不触发任何 `JSON.parse`（单测用 `scanEmbeddedJson` 返回的 `parsed` 计数钉住）。边界（写错即静默的那几格都在这里）：①只认这一个精确键名，`<其他字段>#json` / `message#JSON` 都是普通字段名，正向恒不命中；②对象**没有** `message` 字段 ⇒ 非候选（子集语义），但**一条结果都没带 `message`** 时 `has` 与 `not` 一律判红（负向不许在空输入上恒绿）；③`message` 不是字符串、或里面取不出一段可解析成对象的 JSON（不合法 / 花括号不平衡）⇒ 显式 FAIL，`has` 与 `not` 都红；④期望值必须是非空对象（`null` / 数组 / 标量在静态校验就报 problem）；⑤只判一层——解析出的对象上按**字面字段**比，不再解释嵌套的 `message#json`；⑥扫描边界：无配对的 `}` 忽略并继续扫；某个区块不是合法 JSON 时**跳过它、后面的区块照旧解析**；但**外层区块畸形时不再向内找**（该区域整体不可信，按「取不出 JSON 对象」显式 FAIL）——这是单趟扫描刻意的语义收窄，旧实现会试内层起点，代价是 O(n²)。普通 `message` 的**逐字相等**语义完全不变（`has: { message: … }` 仍是整段字符串比）。三层分工：`session_open` 的 `system` / `assembly` 与行顶层字段用 `has` / `count` / `jsonl`，工具结果用 `jsonlOutput`，两者不要互抄（工具结果在字节层是转义形态，手写即假红 / 假绿）。**保存动作后的正向断言（`has` / `exact` / `changedSince`）必须先 `do: waitForFile` 等同一个磁盘事实**（见「保存后的磁盘断言」节）；直接读盘会与 `⌘S` 的写盘抢跑 |
| `glob` | `dir`、`pattern`、`min`/`exact` | 文件名由 app 决定的产物（崩溃备份、另存副本）用 glob 断言。`pattern` 用 `new RegExp(pattern)` 在**全路径**上匹配——**别写 `^` 锚**（它锚的是绝对路径的开头，永远不命中；要锚开头写成 `"/pasted-…"` 这类不含 `^` 的片段） |
| `bytes` | `path`（支持 glob）、`magic`（十六进制前缀）、`nameHash`（布尔） | **二进制文件的字节级断言**（M416，change paste-clipboard-image）：`file` 的 `has`/`not` 读的是 UTF-8 文本，对 WebP 这类二进制没有可观测量。`magic` 判文件首字节的十六进制前缀（WebP 容器取 `52494646` = `RIFF`）；`nameHash` 判**内容寻址命名一致性**——文件名 `pasted-<hex16>.<ext>` 里的 `<hex16>` 必须等于落盘字节 SHA-256 的前 16 位 |
| `window` | `moved: true/false`、`width` / `height`（数值或 `{ ofWork: 比例 }`）、`tol`、`control`（`moved: true` 时必填的 `{x,y,dx,dy}` 控制拖拽点与向量） | 窗口几何（M236；相对判据 M437）：`moved` 对比**动作前**的窗口矩形基线（步骤须有 `do`，位移 ≥8pt 才算动——标题栏拖拽移动窗口的判据）；`width` / `height` 各是**数值**（绝对，容差 `tol`，缺省 8pt，对窗口管理器钳制后的真实值）或 **`{ ofWork: <比例> }`**（工作区 × 比例——工作区由 `lib/ax-screen.swift` 现场读 `NSScreen.visibleFrame`，逻辑点，与 header 里的窗口矩形（`captured_bounds` / `window_bounds`）同一空间；M437 的首启 90% / 越界钳制两条相对判据走它，不把某台机器的像素写死进场景）。一维一条读数，两维同写并成一条记录。**`moved: true` 判红走控制拖拽分类（change `classify-window-drag-env-invalid-dec07`）**：套件在同一标题栏的 `control` 点上补一次同通道拖拽，控制点也没动（Δ<8pt）→ 环境不能做原生窗口拖拽，整场记 INVALID（`status.txt = INVALID`，`steps.md` 的 `[运行环境无效]` 必带目标 Δ / 控制 Δ / 控制点 / 控制拖拽自报，任一缺失即判红）；控制点动了而目标点没动 → 目标点被阻断 = 产品回归，记 FAIL；**控制点落在窗口外记 FAIL（场景 oracle 失效、非产品缺陷，label 已点名「按 FAIL 不按 INVALID」）** |
| `clipboard` | `has` / `not` / `exact` | 在**系统剪贴板文本**上匹配（M244）：与 `clipboardRead` 共用同一条固定 `osascript` 命令（含上面那条行尾归一，因此多行内容可以直接写 `exact`）；`has`/`not` 按子串或 `/…/` 正则，`exact` 逐字等于。**读不到一律 FAIL**——不许在不可观测的窗口里下结论（REVIEW.md 「读不到当成空」条：「读不到」被当成「为空」时 `not` 类断言会退化成恒真） |
| `shot` | 名称 | 截图 + AX dump 留档 |
| `pixel` | `same` / `differ` / `contrast`、`patch`、`tol`、`min` | 在**窗口截图**上按采样点取底色 / 对比度再比较（M285）。三种判据形态：`same` / `differ` 各是一组「采样点对」（每组至少两个点，逐对比较**主色**：`same` 要求每对都在 `tol` 内，`differ` 要求每对都超过 `min`）；`contrast` 是一组单点（要求该点采样方块内的**亮度跨度** ≥ 该点的 `min`，判「这一块里真的有字形」——主色读数看不出字色，见下节）。点写**窗口局部坐标**（与 `click` / `drag` 的 `{x,y}` 同一空间）、可带 `as` 作为证据里的名字。`patch`（缺省 7，**窗口点**；M762 起与采样点同一空间，按 `截图尺寸 ÷ 窗口矩形` 折成截图像素）是采样方块的物理边长——单位取点是为了密度无关：截图像素随上游截图长边变（1152 → 2048），同一个 7px 的物理面积会从 7.3pt 缩到 4.1pt，采样方块因此掉进字间空隙（M761 的 64 现场：eink 字形跨度从 178 塌到 10）、`tol`（缺省 8）是判「同色」的每通道容差。**`min` 一键两义**：在 `same` / `differ` 里是判「异色」的最小通道差（缺省 16）；在 `contrast` 里是亮度跨度的下限（**必填、无缺省**——它是绝对阈值，给缺省会让写错的键静默变成另一条断言，静态校验挡这一条）。每条断言把每个采样点的读数（主色 `#rrggbb` / `亮度 min..max（跨度 N）`）写进 `steps.md`。取不到截图 / 取不到坐标口径一律 FAIL |
| `geom` | `target`、`minWidth` / `minHeight`、`painted: { min, patch? }`、`record` / `unchangedSince`、`allowOutside`、`compare` | **几何可见性断言**（M397，合同 `docs/specs/overlay-visibility.md` 的 O1/O2）：对浮层类节点取**几何包围盒**，断言它完整落在视口内、非退化，并以可选 `painted` 段在包围盒区域内扫描亮度跨度（`maxLumaSpread`），要求确有已绘制的字形。`target` 同 `click` 的节点口径（`{role,name\|any,nth}`，**裸正则源**）；`minWidth` / `minHeight` 是包围盒尺寸下限（缺省 1，防退化盒）；`painted.min` 是亮度跨度下限（**必填、无缺省**，绝对阈值），`painted.patch` 缺省 7（**窗口点**，与 `pixel.patch` 同一口径，按 `截图尺寸 ÷ 窗口矩形` 折成截图像素后进扫描；缺窗口矩形时如实判 FAIL，不偷偷换单位）。`record: <基线名>` 记录当前 `{x,y,w,h}`，`unchangedSince: <基线名>` 在后续步骤逐值比较（O7）；二者互斥，基线只在当前场景内有效，**缺基线、找不到节点或缺 bbox 一律 FAIL**，任何一值变化也 FAIL。坐标空间是 mode=full 的**截图像素**（bbox 与截图尺寸同源，不与窗口矩形换算）。**`allowOutside`**（布尔，缺省 false）：跳过「完整落在视口内」那一段——元素盒高于视口时用它（典型：编辑器 `AXTextArea` 的 bbox 高度 = **文档内容总高**，长文必然越界）。与 `painted` 互斥（越界盒没有完整采样面）。**`compare`**（`x`/`y`/`w`/`h` 的非空子集，缺省全比）：只比较给定维度——超视口元素的 `y` 随滚动变化，判「文档总高不夹带」这类不变量时写 `compare: ["w","h"]`，避免把滚动误判成几何变化。**已知边界**：END 标记的 `AXStaticText` 无 bbox（真机 2026-11-27 实测，证据 `.local/acceptance/2026-11-27-empty-line-height/`），不能作几何判据；内容总高改用编辑器 `AXTextArea`（role + fixture 文本限定，避免命中 composer）。**为什么几何之外必须有 `painted`**：WKWebView 的 AX 对**被祖先 `overflow` 裁掉**的内容照样暴露节点与未裁的包围盒，纯几何断言对着「几何上存在、实际没画出来」的现场判绿——`painted` 才是「被裁」的可判读数（M397 现场与反向验证见下节） |

**`pixel` 为什么存在、边界在哪（M285）**：渲染类缺陷在真机的既有通道里**全不可见**——AX 读不到
选区（见「已知边界」的「光标/选区不可断言」条），文件与剪贴板只看文档内容。M273 的 survey 因此把
「选中底色有没有盖住某一段文字」的判据落到**像素层**（逐字符底色），而真机此前只有截图、没有取色通道
——那样一条真机缺陷（WKWebView 在装饰重建那一拍丢掉选中层绘制，chromium 层假绿）只在这一层看得见。
这条断言补的就是它。

- 通道：复用 KimiCU `mode=full` 快照自带的窗口截图（base64 JPEG），经 macOS 自带的 `sips` 转成
  BMP 后逐像素读（`lib/pixel.mjs`）。**不引入 `screencapture`**：那条要屏幕录制权限、拍到的是整屏
  （含别的窗口）而不是被测窗口，坐标还要另算一套。
- 坐标：采样点是窗口局部点，换算比例**算出来**（截图宽 ÷ 窗口矩形宽——两个读数都来自同一份
  AX 快照的 header；窗口矩形 key 在 mode=full 是 `captured_bounds`、在 mode=ax 是 `window_bounds`），
  不硬编码缩放常数（0.6.8 起截图长边上限是 2048，写死旧的 1152/0.96 会算错）。
- 读数：采样方块里**主色**（每通道量化到 8 级、取像素最多的那一档，再对这一档取中位数）——文字笔画是
  少数派、底色是多数派，因此这条读数给的是底色，而不是「某像素恰好落在笔画上」的偶然值。
- 判据以**同色 / 异色**两种相对关系为主，不给绝对色值：色值的真源是 token 层（`--sel` 等），场景里
  再写一份副本就是第二份真源（REVIEW.md 「同一语义两处真源」条）。要判「某处是选中底色」就写「它与选区内某处的
  底色同色、与选区外某处的底色异色」。
- **`contrast` 是唯一的绝对阈值判据**（补记于 M285 评审 r1 的 finding）：主色读数只反映**底色**、
  **看不出字色**——选中态里若字色与底色撞上（黑底黑字、白字压浅底都算），底色读数照旧是底色，只有采样
  方块里的**亮度跨度**会塌到 0。所以这一条判的是「这一块里真有可辨的字形」，阈值取实测值（场景 64 实测
  跨度 ≈ 243 量级，阈值取 60；M291 起 eink 是明度带 + 黑字，读数降到 ≈185 量级，阈值不变）。代价说清：
  绝对阈值换主题 / 字号要重标，因此**只在相对关系判不了的地方**用它（当前消费者是 eink 的字形可读性），
  别拿它替代「同色 / 异色」。
- 已知边界：① 采样点要落在**纯色带**上（主色读数要求底色占多数），别把点打在字上；② 两档颜色差
  小于 `differ` 的 `min` 时要显式调低它（dark 档的 `--sel` 与正文底色只差约 17），调完要在证据里留
  一次「修前红」的对照；③ 截图是 JPEG（有损），平坦区的读数抖动在个位数，`tol` 不宜小于 4。

**`geom` 为什么存在、边界在哪（M397）**：浮层类弹出物（popover / 菜单 / 选择器）「打开后是否真的
画出来了」在既有通道里看不见——AX 文本断言只能证浮层的**节点**在树里。M397 的现场戳破了这一层
的薄弱：会话浮层被祖先 `overflow: hidden`（harness 段）整段裁掉、一个像素都没画，而 WKWebView 的
AX 照样暴露浮层项、报的还是**未裁的完整包围盒**（证据 `.local/acceptance/2026-10-08/
106-harness-session-restore/ax/01-01-选择器.txt`）——场景 106「AX 含 `zqxalpha`」因此判绿，纯几何
断言（「包围盒完整且在视口内」）同样判绿。所以 `geom` 是**两段**：几何段钉合同 O2（完整、非退化、
在视口内），绘制段钉 O1（在包围盒区域内扫描亮度跨度，要求 `painted.min` 之上）——绘制段是「真被
绘制 / 被祖先裁掉」的唯一可判读数。**反向验证**：把浮层成因改回被裁形态，绘制段必红（M397 已实测）。
边界（如实登记）：绘制段前提是该区域在被裁时是**纯底色**；浮层落点若压着别处的正文文字，被裁时
也会读到字形而假过——那时判据要换成浮层壳底色的同/异色对（`pixel.differ`）。

**占位符**（M236 起）：expect 字符串里可写 `$appName` / `$appVersion`（加载时从本 checkout 的
`src-tauri/tauri.conf.json` 读真值代入）、`$vault`（M244：合成验收 vault 的绝对路径，随
`LUMIR_ACCEPTANCE_VAULT` 走——剪贴板类断言要比对绝对路径时用它，场景 MUST NOT 硬编码 `/tmp`）与
`$vault2`（第二合成 vault，随 `LUMIR_ACCEPTANCE_VAULT2` 走）。两个 vault token 都对整个 front-matter
递归解析，步骤的 `text` / `target` / `ax` / `record` / `file` 与 seed 共用同一真源（worktree 跑就取 worktree 的 conf，与被测构建同源）——
场景 MUST NOT 硬编码版本号副本（真源唯一，REVIEW.md 「同一语义两处真源」条），版本 bump 后场景跟着真源走。
占位符对整个 front-matter 生效（不止 expect）：`config:` 块里同样可写。M304 新增 `$fixtures`
（套件 fixtures 目录的绝对路径）——**只读引用** fixture 原文（如 harness mock 脚本）用它，
不要为引用而 `fixtures:` 拷进 vault：拷进去的非 `.md` 文件 resetVault 不清（M296 已知缺口），
会串红别的场景的「vault 里无 json/tmp 产物」类断言（场景 28/65 实证）。**M752 新增 `$runTag`**
（每次运行唯一的短记号，进程内恒定、无空白）：给「同一场景反复跑时不能与上一次重名」的场合用
——典型是 cron 任务的 `id`，而它同时就是**系统通知标题**；写死 `id` 时，上一次运行留在通知中心
里的同标题通知会满足 `waitForNotification` 的新鲜度基线，被当成这次投递的横幅（场景 170 的现场）。
**`$env`（M590，2026-10-19）/ `$outside`（change `replace-permission-modes-with-review-tiers-dec12`）**：`$env` = 隔离配置目录下的场景工作区（`<envHome>/lumir`），
给起 app 之前预置 / 运行期改写的 mock fixture 副本用（模板由 `seed.envFiles` 预置、`mockFill` 就地
替换；`envWrite` / `envChmod` 仍只收相对 `<envHome>/lumir` 的路径）；`$outside` = vault / 临时目录 /
Lumir 配置目录之外的合成目录（`<envHome>/../outside`），给「沙箱外」预置与导出目标用——它是路径闸门
`suiteOwnedRoots()` 里唯一的非 vault 放行根（见「vault 类动作的路径闸门」节），入口护栏要求它必须是
真实目录、不能是符号链接。

匹配值：字符串按**子串**；`/.../` 包起来按正则。注意**正则一律带 `m` flag**（`lib/execute.mjs` 的 `matcher()`），
所以 `^`/`$` 是**行**边界而不是字符串边界：要断言「文档末尾」得写 `(?![\\s\\S])`（负向先行断言后面没有字符）。
M140 r1 评审实证：`/PAUSE-PROBE[\\s\\S]*$/` 在 `m` 下恒真（`[\s\S]*` 能吞到末尾、`$` 恰好也成立），
探测串在文档中部照样 PASS——这类「看着更强、其实等价于子串」的断言是本套件最该盯的假绿形态。

反过来说，`^`/`$` 也是**跨行保护**：JSONL 一行一事件，要断言「同一个事件里两个字段同时出现」就写
`/^.*"category":"asset".*"outcome":"opened".*$/`——不加锚点的 `.*` 会被文件里别的事件满足，断言退化成
「两串都在文件里出现过」（M145 的 `12-links` 用这个形态断言 `link_open` 的类别与结果）。

第三处边界：`m` 下的 `^` **只认行首、不跳过前导空白**，所以「按项名锚定一行」在 AX dump 上写不出来——
节点行形如 `- [366] AXMenuItem (Close) @290,25 157×26`，前面是缩进与 `[索引]`，`/^AXMenuItem \(Close\)$/m`
恒不匹配（M266 实测对照：同一次 dump 里 `Close Other Tabs` / `Close Tabs to the Right` 两条子串断言
PASS，只有锚定那条 FAIL）。要锚定这类行，把 `- [\d+] ` 前缀写进模式，或索性只锚在**带括号的项名**上
（`/AXMenuItem \(Close\)/`——另两项的项名里都不含 `(Close)` 这个子串）。

**`/…/flags` 写法**：`matcher()` 认 `/源码/` 与 `/源码/flags`，flags 只收 `m i s u`（不可重复），恒带 `m`（`^` / `$` 按行锚）。末尾是 flag 字母却写了 `g` / `y` / `d` / `v`、重复 flag，或源码非法，`--check` 报 problem、运行期抛错，**不静默降级成子串**（旧实现只认首尾都是 `/` 的串，`editor: { not: "/^> /m" }` 被当字面子串，`not` 恒绿）。末尾不是纯 flag 字母的串（`/usr/local`）仍按子串。带 flag 后缀、且源码里含**未转义的 `/`**（类 `[…]` 内除外）的串也按子串（真正的正则字面量不可能含它），所以 `/usr/local/sim` 仍是路径；无 flag 后缀的 `/notes/a\.md/`（源码含 `/`）仍按正则。**剩下两段路径边界**：① `/home/sim` 这类「两段、末段恰由不重复的 m/i/s/u 字母组成」的路径无法与「正则 `home` + flags `sim`」区分，会被当正则；② 末段含 `d g v y` 或重复字母的两段路径（`/x/dim`）报错（响亮失败）。路径判据请避开这两种形态，或写成 `/\/home\/sim/` 正则。**`--check` 覆盖的字段**（经 `pushBare`）：`ax.has/not/focused(role,name)/notInValue/count.pattern`、`editor|file|clipboard.has/not`、`file.count.pattern`、`metaLine.time`、`waitFor.has/not`、`waitForFile.has/count.pattern`、`drag.selection`、`verify.pattern/target.any`、步骤级 `target.any/help/anchor.any`、`geom.target.any`；其余走 `matcher()` 的位置写错只在运行期抛错。`node.name` 是裸正则源（不经 `matcher()`），由它自己的「编译不过」检查覆盖。解析单一真源是 `lib/execute.mjs` 的 `parsePatternString`。

**裸串里写正则转义 = 永远命中 0 次**（M556）：`\(` / `\.` / `\d` 这类序列只在 `/…/` 里解成正则；
不带 `/…/` 时 `matcher()` 按子串搜「反斜杠 + 字符」两字符序列，而被匹配的文本里只有字符本身，
于是正向断言恒假红、负向断言恒绿（M553 的场景 161/162 首跑即此：AX 证明元素都在、断言假红）。
`--check` 对这个形态判 problem，覆盖**全部走 `matcher()` 的判据**：`ax` 的 `has` / `not` /
`count.pattern` / `focused`、`editor` / `file` / `clipboard` 的 `has` / `not`、`waitFor` 清单、
chord `verify.pattern`、`drag.selection`，以及节点定位里走 `matcher()` 的 `any` / `help`
（含两处**嵌套**定位：chord 的 `verify.target.any` 与几何断言的 `geom.target.any`）。
**不在此判的两类**：`/…/` 形态本身（转义正是要写的），与**裸正则源**字段——`target.name` /
`marker` / `glob.pattern` 直接把字符串交给 `new RegExp`，`\.` 在那里是对的（口径分野见「已知边界」
的「`click` / `clickInNode` 的 `target` 与断言里的匹配器不是同一套口径」条）；`\int` / `\\` /
JSONL 里的 `\n` 这类**字面反斜杠**同样不判。`file.jsonlOutput` 的 `has` / `not` 值也**不走
`matcher()`**：那里是深度相等，`"…/…/"` 与 `\.` 都是字面量（工具结果的字段值按解析后的真值比，
别把正则思维带进去）。

**数组形态只属于 `waitFor.has` / `waitFor.not`**（逐项判、全部命中才成立）：`ax.has` / `file.has`
写数组会被 `matcher()` 按 `String(array)` 拼成 `a,b,c` 一个字面串——判据看着在、实际恒不命中
（2026-10-25 场景 250/251 首次真跑即此形态：三条断言同时假红，看着像产品缺陷）。多项判据请拆成
多条 `expect`；`--check` 对这种写法直接判 problem。

**新断言必须做反向必红实测（2026-11-27 治理项；逐条，不是整批）**：写完后先造一个**必须让它 FAIL**
的输入，实测判红；再恢复输入实测判绿。按断言类型选反例：节点在场性——正向断言把标记挪走，
负向断言把标记放进一个会被匹配到的普通节点（不要放进 `AXTextArea` 的内部文本，那里本就不参与
判定）；文本 / 文件——把目标串换成只差一字的值，或放到不该被匹配的位置；几何 / 绘制——把被测
元素改回被祖先裁切的形态；通道——断开 / 回退被测通道（如把
`channel: cgevent` 去掉）。两次读数（红 / 绿）进该 change 的证据；没做过反向实测的新断言不得在
报告里写成「已验」。总口径见 [openspec-workflow.md](../../docs/process/openspec-workflow.md)
「新断言的反向必红」。

## 证据布局（`.local/acceptance/<日期>/`，git 外）

```
<日期>/
├── summary.md            # 场景 → PASS/FAIL 汇总表（跨 run 增量合并，见表下的说明）
├── results.json          # 机器读（同上，合并后的索引）
├── run.log               # 追加日志，每次 run 以 `===== run <时间> … =====` 开头
├── app.log               # pnpm tauri dev 的完整输出（追加）
└── <场景 id>/
    ├── status.txt        # PASS / FAIL / INVALID
    ├── meta.json         # 场景元信息 + 开始时间
    ├── steps.md          # 逐步骤逐断言结果；失败项单列一节
    ├── shots/NN-*.jpeg   # 截图证据，实际为 WebP 的会话截图保留 .webp
    └── ax/NN-*.txt       # 断言失败时的 AX dump（复盘用）
```

**一次 run 的目录只含本次 run 的产物**（M379，早期表达力缺口的「场景证据目录跨 run 不清空」项）：`startScenario` 会把
`<场景 id>/` **整个目录重建**后再落盘。此前只 `mkdirp`，同一天重复跑同一场景（迭代调试的常态）
时序号重新计、旧文件被覆盖一半留下一半——实测同一目录里同时存在两轮的 `01-首开.txt`，复盘时
会把上一轮的 dump 当本轮结论。核对时以本次场景目录为准，别只看汇总里的场景名。

**索引是跨 run 增量合并的**（M379，M254 / M256）：`summary.md` / `results.json` 按场景
id 并入——同一场景取最近一次 run 的行（表里的 `跑于` 列即那次 run 的时间），其余场景保留原行。
同一天跑多次单场景、或多 mission 共用同一日期目录时，索引因此不再只反映最后一次 run
（M256 的全量批曾把同一天早先三个 mission 的场景目录换掉、索引一并只剩本批）。

Alex 抽审路径：先看 `summary.md`，再进 FAIL 场景看 `steps.md` + `shots/`。手感项只看截图。
`status.txt` 写 `INVALID` 的场景是**本次运行无效**（基建错误，见「退出码」），它的红不代表产品问题。
头部那一行的计数按 **PASS / FAIL / INVALID 三态分列**（M745），与 `results.json` 逐条计数一致：
此前用 `status !== "PASS"` 把 INVALID 并进 FAIL（M743 全量跑的头部写「FAIL 31」而 JSON 实为
FAIL 24 / INVALID 7，finding `20261025-worker-archive-model-settings-improve-summary-md-invalid-fail-results-json-readme.md`）；
INVALID 为 0 时该项省略。台账判据在 `lib/evidence.test.mjs`。

**每行只记该场景最近一次运行的断言结果**：`PASS / FAIL / INVALID` 描述该场景最近一次跑得怎样，不表示 change 的
implemented / released / machine PASS / native PASS / archived 收口状态——五态按
[openspec-workflow.md](../../docs/process/openspec-workflow.md)「状态分列」另行记录，不得拿
`summary.md` 的一行 PASS 代替归档记录。`status.txt = FAIL` 也不等于产品缺陷：归因按同文
「失败与 finding 归类」四类（产品缺陷 / 测试 oracle 缺陷 / 环境 INVALID / 需求或视觉迭代）；
只有产品缺陷计入产品 FAIL 与回归轮数。**证据可复核性**：引用旧 PASS 前先 `ls` 指针；已被清理的按
同文「证据可复核性」写成「归档记录报告 PASS（原证据已清理，当前不可复核）」，MUST NOT 称当前可复核
或把旧 PASS 当作现有证据。

`results.json` 的每个场景行另带 `phases`（毫秒）：`reset`（复位）/ `stop`（退出旧实例）/
`launch`（进程启动）/ `ready`（就绪、恢复、钉窗与前台激活）/ `scenario`（场景动作，含场景内
restart 与显式等待）。旧结果没有该字段时仍可合并；`summary.md` 表格不变。每场景与整轮合计也写进
`run.log`，用于判断优化收益落在哪一段。启动后直接走既有就绪门，不再固定等 1.2s；退出按 50ms
侦测进程消失，原 2s / 0.5s 上界与 SIGKILL 兜底不变。

### 只读编辑器布局探针（dev-only）

`layoutProbe` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_LAYOUT=1`；`quoteProbe` 同理设 `LUMIR_ACCEPTANCE_QUOTE_PROBE=1`，
`vite.config.ts` 在 `LUMIR_ACCEPTANCE_PORT` 同时在场时注入 `driver/layout-probe-driver.mjs` 并把
`/__lumir-acceptance-layout/*` 挂到本机 dev server；生产构建不经过 `configureServer`，普通 1420 dev
不带 env、端点不存在。驱动只读**当次 WKWebView** 的 CM 几何：`moveToLineBoundary(..., includeWrap)`
取目标逻辑行的屏行行首序列，并用行元素高度 / 行高复核 `wrapped`；不 dispatch、不改选区、不改文档。
它证明「这一条逻辑行在当前窗口真的折成 N 屏」，不证明任何编辑行为——编辑行为仍由场景的按键与
文件断言判。`minRows` 不满足时动作抛 StepError（场景排版前提失败，**不是**产品缺陷）；bundle
实例没有该端点，动作抛 `InfraError`，本次读数记 INVALID、不用于判产品缺陷。

### 编辑器文档见证探针（dev-only，只读）

`editorWitness` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_EDITOR_WITNESS=1`，
`vite.config.ts` 在 `LUMIR_ACCEPTANCE_PORT` 同时在场时注入 `driver/editor-witness-driver.mjs` 并把
`/__lumir-acceptance-editor-witness/*` 挂到本机 dev server；生产构建不经过 `configureServer`，
`apply:"serve"` 保证 `dist/` 零驱动标识（与 layout / quote 探针同一注入纪律；机器反向断言见
`lib/layout-probe.test.mjs` 的「生产反向断言」条）。驱动**严格只读** `EditorView.state.doc` 全文
（⌘S 保存链读的同一份 source of truth）+ 主选区 + FNV-1a 哈希 + declaredRoute（**场景声明的**输入
通道标签，未经运行期与上一步 channel 对账）；不 dispatch、不改选区、不改文档、不改焦点。给「视图 /
源码发散」缺陷（AX 显示新文本、⌘S 写旧内容、dirty 标记缺席）的三类根因判别用：每步编辑后分别断
AX 值 / CM doc / dirty 标记 / ⌘S 磁盘，FAIL 形态自分类——`[AX]` 红 = 输入未投递；`[AX]` 绿 +
`[CM doc]` 红 = DOM-only 变更；`[AX][CM doc]` 绿 + `[dirty]` 红 = CM 已变但未标 dirty；
`[磁盘]` 判据**先 `waitForFile` 用保存前 `record` 的基线等 changedSince（写入真的离开旧版），
等到之后才逐字 + `exact` 比较**；`[dirty]` 收窄是单次 AX 读，已移进同一个等待步的 expect（磁盘断言
之后），避免它在高负载下抢在写入前判出假红。因此 `[AX][CM doc][dirty]` 绿 + `[磁盘]` 红（waitForFile
超时或等到了却不匹配）= 真「保存写旧内容」，「写入只是晚于读盘」不再被误判为 (b2)。
bundle 实例没有该端点，动作抛 `InfraError`，本次读数记 INVALID、不用于判产品缺陷。消费者 = 场景 266p。

### WKWebView IME 序列驱动（dev-only）

`imeDrive` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_IME=1`，`vite.config.ts`
在 `LUMIR_ACCEPTANCE_PORT` 同时在场时注入驱动并把 `/__lumir-ime/*` 挂到本机 dev server；生产
`pnpm build` 不经过 `configureServer`，`apply:"serve"` 保证 `dist/` 零驱动标识，普通 1420 dev
不带 env、端点不存在。

驱动边界：**合成事件 ≠ 原生 IME**。它按真实 WKWebView 日志的删除/提交序列复刻事件，DOM
默认动作由驱动执行；证明产品 JS 路径在真实 WKWebView 里按该序列工作，不证明原生 TSM、候选窗、
marked text 下划线或原生按键时序。原生终判仍是 156 / 262 人工矩阵。场景 271 的 PASS 只是机器
回归门；任务 4.5 已移除临时 `editor_ime` 诊断，本场景判据全部来自驱动 JSONL。**覆盖收窄**：271 判别 deleteCompositionText
接管与 compositionend 恢复链（M3 变异判红）；组合期冻结分支不在此场景判别（M1 去冻结后仍
PASS——合成序列里 state 语法树在组合期未跟上 list），冻结承诺归 156 / 262 人工矩阵。
271 另有 `delete-uncancelable` case：派发 `cancelable:false` 的 pending delete 并模拟浏览器
默认删除，证明 setext 候选的 `- ` 由非可编辑原子 shield 隔离（原生 WebKit 的该事件不可取消，
`preventDefault` 无效）。`commit-inserttext` case 覆盖候选以 `insertText` 提交且无
`compositionend` 的原生路径：产品在 `input insertText` 上补 end，恢复正式 marker。

## 已知边界（写清楚，别当成 bug 去追）

- **驱动侧的能力边界（换驱动时会变，别当产品缺陷追）**：套件只认「一个 stdio JSON-RPC 的 MCP server，
  暴露 8 个工具」这个能力端口；具体 harness 的驱动实现各自有边界，**不在主干里逐条列**——每条写在
  那个驱动自己的 README 里（`scripts/acceptance/drivers/<harness>/README.md` 的「已知边界」节）。
  三条判读纪律对所有驱动成立：① 驱动没实现的形态一律**如实报错**，不回退成空树 / 空 diff / `ok:true`
  （REVIEW.md「读不到当成空」条同族）；② 驱动**不伪造稳定**——能力侧读数本身不稳定时 `settle`
  会如实不成立；③ 场景断言不因驱动边界放宽，边界归边界、断言归断言。
  本仓提供的驱动实现见 [scripts/acceptance/drivers/](../../scripts/acceptance/drivers/)。

- **隔离 env 里的 harness 会话 JSONL 只在本场景存续**：每场开始前 runner 的 `resetHarness()` 会清掉
  `env:harness/sessions/**`，同一 run 的下一场又在同一目录写自己的会话文件。因此「wire 留存」类断言
  只能在**本场运行期**读；场景结束后要复盘 wire，MUST 在下一场 reset 之前把该场
  `sessions/<vault>/*.jsonl` 复制到该场证据目录（或另起一次单场景复跑并当场抓取）。2026-12-10 的 83
  现场即此：失败 detail 只截了会话文件前 300 字节，后一场复用 env 后 83 的会话文件已不存在，wire
  只能靠一次单场景 native 复跑补抓。

- **点击重试只认「动作未发送」族，坐标点击不重放**：套件的点击重试有两处，判据相同：坐标点击走 `clickWithRetry`，通知横幅的索引点击走
  `clickNotification`（每次重试落一条证据 note）。两处都只在
  错误文本同时给出「AX target index」与 `no action was sent` 两段（`isStaleIndexError`，即「动作未发送」族，
  只对索引点击成立）时才重读再点；`clickNotification` 另认系统 AX 的 `AXUIElementPerformAction(AXPress) returned -25202`
  （`kAXErrorInvalidUIElement`，元素已失效、动作未执行；`isInvalidElementError`，2026-12-20 macOS 27.3 场景 171 现场），其它 AX 码不重试，至多 3 次；其余错误（含瞬时观察错误、通用错误）原样上抛，绝不重放
  已投递的点击（重放一次就是双击，会伪装成产品缺陷）。三个坐标点击调用点（`click` 非左键、`clickEditor`
  非 real、`clickInNode`）没有 index、产不出这一族，因此**坐标点击从不重试**。

- **暂停等人点击模式（`LUMIR_ACCEPTANCE_MANUAL_CLICK=1`）**：自动 AXPress 不可用时，让人在屏幕前点通知、套件照旧判后果。
  该模式下 `clickNotification` 不发 AXPress，在终端打印要点的标题 / 正文与一条 `touch <标记文件>` 命令，等标记文件出现后继续
  （每次进入等待时以「当下减 3s」为界：mtime 更早的旧标记——含前一次超时后迟到的 touch——先删、不算数；
  提示打印前 3s 内就 touch 的标记照样认，不会被吞；用掉即删）；超时判 INVALID（人没到场是环境项）。判据**不放宽**：点击之后的 `cron_click` / 运行 /
  `attachRelaunched` 断言原样执行，人点了但没有 `cron_click` 照样 FAIL。

  **短暂 UI（toast）兜底**：toast 只停约 3.5s，人点完、`touch` 标记、`attachRelaunched` 之后它早就消失——
  其后才读 AX 的 `ax.has` 断言会假 FAIL（252 判据 6 现场）。因此等待标记期间后台采样被拉起的新实例 AX、把「首次命中」
  缓存给后续 `ax.has` 断言兜底（`transientAxObserved` / `manualTransientSampler`）：只放宽「曾在等待窗口真实出现」这一种
  情形，从没采到命中的文本时照旧 FAIL；自动模式不采样，行为不变。

  ```bash
  LUMIR_ACCEPTANCE_MANUAL_CLICK=1 LUMIR_CU_BIN=… LUMIR_ACCEPTANCE_BUNDLE=… node scripts/acceptance/run.mjs 252
  # 终端出现「>>> 人工点击：…」时去点那条通知，点完在另一个终端执行它打印的 touch 命令
  ```

  可选：`LUMIR_ACCEPTANCE_MANUAL_CLICK_MARKER`（标记文件，缺省 `/tmp/lumir-acceptance-manual-click-<runner pid>.done`，
  带 pid 是为了让并行或残留的另一条跑批的标记认不成本次；实际路径以终端提示为准。**显式设了该变量后 pid 隔离即失效**：
  两条并行跑批若指向同一路径，一边的 touch 会被另一边认成确认——并行时各给一个不同路径，或干脆不设）、
  `LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS`（缺省 180000）。`touch` 可以由陪同的 agent 代为执行（人口头确认已点之后）。

### 需要人点的步骤：提示写法与操作纪律（2026-12-23，Alex 裁决）

- **先找机器能点的路径**：应用内控件一律 `do: click`（按 role / name 点），包括只停留几秒的提示动作；系统通知优先用模拟点击探针；人工只留给机器做不到的那一步（OS 级「点通知 → 拉起应用并投递 tap」）。新增场景前先问这一条，别默认写成人点。
- **给人点的提示一次只写一个动作**：通知的标题与正文、点正文不要点清除、不点旧通知。不要在同一条提示里要人做两件事，也不要索要截图（证据由套件落盘到 `.local/acceptance/<日期>/<场景>/`）。
- **等待上限 5 分钟**：`LUMIR_ACCEPTANCE_MANUAL_CLICK_TIMEOUT_MS` 不要设超过 300000；人没到场就让它按环境项结束，下一轮再跑，不要把等待拉长到十几分钟。
- **开始前确认会挡住结果的环境开关**：macOS 专注 / 睡眠模式开着时通知不弹，套件会报「通知中心里找不到通知」——先查这一项再怀疑产品。
- **真机窗口合并**：几项功能合入后一次跑完，不逐项开窗；窗口申报按整条队列的总时长报（见 AGENTS.md「机器窗口申报口径」）。


  **人工模式不做通知新鲜度校验**：自动模式的 `clickNotification` 用基线多重集合确认点的是**本次投递**的那条
  通知（同标题的旧通知在 AX 里逐字相同，见 `notificationMatches` / 基线快照），人工模式完全不读 AX 树，标记文件只证明
  「有人说点过了」，证明不了点的是哪一条。同标题的旧通知还在通知中心时，人点到旧的那条照样会产生 `cron_click`，
  场景可能因此假绿。用人工模式前先清空通知中心里 Lumir 的旧通知，点之前核对横幅 / 条目的时间是本次投递。

- **cron 通知点击在当前 macOS 构建上不可自动驱动（M752，macOS 26.6.2 / 25G83，2026-10-28 实测）**：
  *2026-12-20 macOS 27.3 复测*：notify-then-run 条目在 app 退出后 85s 仍驻留通知中心列表、带 `AXPress`（面板开着时测；
  推测与通知样式 Persistent / Temporary 有关，未核实）；AXPress 在 171 上报 -25202、未送达，送达后是否等价「打开」仍未验证。
  下文 26.6.2 的结论保留作历史现场：
  `notify-then-run` 的通知是**瞬时**的——usernoted 有 `Delivering` + `Presenting` 记录，但它
  **不驻留在通知中心列表里**（面板开着时列表始终没有该条目，`scroll` 报 `already at end`；
  面板收起时它会以右上角横幅/气泡出现，几秒后消失）；条目在 AX 里**没有几何**（`ax` 与 `full`
  快照都 `bbox: null`，只有窗口级 `window_bounds`），而 KimiCU 对条目发 `AXPress` 只等价于
  **Dismiss**（错误文本写明「未发送动作」，条目随即消失、usernoted 无用户响应、app 侧无
  `cron_click`）。三条任一条都足以让场景 170 / 171 的 `clickNotification` 判红，且与产品行为无关。
  **因此**：这两条场景的**点击段**按人工验证处理（发布前由人在屏幕前、一次投递当场点，窗口只有
  几秒，**经第三方中转不可行**）；机器段（投递发生、标题 = 本次唯一任务 id、`cron_notified` 落盘、
  「未点击前零运行」、点击前 app 停在非目标 vault）仍由套件自动判定。判据不得为此放宽——把
  「点不到」写成 PASS 等于放弃「click = intent」这条唯一判据。要恢复自动化，先确认系统侧能给出
  「条目常驻 + 可点坐标」或「AXPress = 打开」，再改 `clickNotification` 的实现，而不是改断言。
  **2026-12-23 起（change add-acceptance-tap-probe-dec23）**：点击段不再靠 `clickNotification` 的 AXPress——
  `do: simulateNotificationTap` 把一条模拟响应送进**与真实 tap 同一条链路**，1324 / 1325 / 1332 / 1336 已改用它；
  OS 级的「点通知 → usernoted 投递响应 / 拉起进程」那一小段仍只能人工（见「模拟点击探针」小节）。

- **跑批环境会在场景中段整页重载（M359 已闭环）**：同机别的 agent 在自己的 worktree 里 checkout /
  构建时写 `.html` / `tsconfig.json`，验收实例的前端会在**同一个 Rust 进程**里整页重启，把正在跑的
  场景打断（菜单消失、行内输入框 DOM 被换掉、按键批次跨重载），产出与产品缺陷无法区分的级联假
  FAIL——2026-10-07 现场场景 47 的 17 条 FAIL 即此，形态是「偶发、换个时间跑就好了」。**成因防线已落**：
  验收实例的 vite 按 `LUMIR_ACCEPTANCE_PORT` 装上 watch-ignore（机制、判定路径、对照证据见上文
  「运行环境是隔离的」表的 dev server watch 行）。**未落**：场景中段探测到重载就自动判一条
  「环境重载、非产品缺陷」FAIL 的第二道防线（finding 的可选项）没有实现——它标症状，本 mission
  修成因；残留的触发面只剩「跑批期间改写**被测 checkout 的非忽略路径**（`src/` 等真正被服务的
  源码）」（合法 HMR，见上节末段的边界）。
- **不做手感/审美判定**：表头双击选中手感、表格宽度观感、WKWebView 下的翻屏节奏等归 Alex；
  套件只留截图证据（与 `tests/visual/README.md` 同一原则）。
- **启动态在场的那一小段不在套件的可断言范围内（M645，change app-splash-screen）**：启动态
  从窗口上屏活到当前 vault 的树装载完成，而就绪门（`waitAppReady`）恰在「树里出现第一行 /
  空态成立」那一刻才放行——两者挂在同一个收口（`tree.setVault`）上，步骤开跑时启动态必然
  已撤下。因此「启动态长什么样、其间能不能拖窗、经它的入口打开另一个 vault」**不在真机层判**：
  视觉场景 `tests/visual/scenes/m645-startup-surface.spec.ts`（冻结恢复态、三主题首帧、几何 /
  零动画 / 拖拽区结构断言）与 `startup-restore.spec.ts`（启动态入口的让位链路）承担；真机层
  只判两端——诊断读数证明它出现过（`startup_surface` 的 `first_frame`）、撤下读数 + 阶段行
  不在 AX 树里证明它撤下了（场景 225）。**安全阀（10s 超时）路径同样无法在跑批环境合成**
  （合成 vault 的恢复总有界），由单测 `tests/unit/startup-gate.test.ts` 钉住。要改这条边界，
  先给套件一个「就绪门之前执行步骤」的通道，而不是在场景里加大 vault 的规模去碰运气。
- **`aria-haspopup` 的钮在 AX 里不是 `AXButton`（M351 批次实证，2026-10-07）**：WKWebView 把带
  `aria-haspopup="menu"` 的 `<button>` 映射成 `AXPopUpButton`（vault 切换钮、harness 会话名钮、
  模型 chip 都在此列），`role="menuitemradio"` 的项也不一定映射 `AXButton`。`click` 的 target
  对这类控件**不要锁 `role: AXButton`**——只给裸正则源 `name`（`findNode` 对 title/label/value
  逐一匹配）；同名钮消歧优先用 role 分流（如场景 92：会话名钮是 AXPopUpButton、新建钮是
  AXButton），其次才用 `nth`（DOM 序与 dump 序同源但脆）。**动作面不锁 role、语义面单独钉**
  （M745，场景 220 的收口形态）：需要证明「这个控件是什么」时写一条 `ax.has
  '/AXPopUpButton \(vault：…（点击查看全部 vault）\)/'`，动作的 `target` 仍只给 `any`——
  锁死 popup role 会把同一批动作绑在映射细节上，下一次映射变化就整批红。
- **工具行的参数路径是可点按钮，整树断言不得假设连续文本（M745，change
  `add-path-line-range-links` 的验收面）**：工具参数里的文件路径渲染成 `AXButton (…)` 节点，
  与工具徽章（`AXStaticText` 里的 `vault_read` / `vault_create` / `vault_move` 字样）**分属两个
  节点**，dump 里中间夹着节点标记（`- [193] `）——因此 `/vault_read\s*harness-note\.md/` 这类
  「同一段静态文本里相邻」的正则恒不命中（M743 全量跑的 96/103/104/111 恒红，
  finding `20261025-worker-provider-docs-checks-oc-bug-103-104-111-path-link.md`）。判据写成
  跨节点窗口：`/vault_read[\s\S]{0,200}?AXButton \(harness-note\.md\)/`——上界只容 2–3 个节点行
  （实测间距 22–94 字符），既吸收 bbox / 索引位数变化，又不会跨到无关区域。**同一场景里 live 与
  恢复两条渲染路径的形态可能不同**（96 的实证：live 时路径仍与徽章同段，恢复后才是按钮），
  两条断言各按各的形态写，不要合成一条「两种都接受」的宽松正则——那会让退化形态静默通过。
- **`aria-expanded` / `aria-checked` 不进 AX 文本（M364 实证，2026-10-07）**：KimiCU 的 AX
  dump 只给 role + 可访问名（+ `Value:`/`help`/`actions`），**不暴露展开态与选中态**——带
  `aria-expanded` 的钮（模型 chip、思考 chip、浮层项）与 `aria-checked` 的 `menuitemradio`
  在全仓现有 dump 里零命中（对照：这两类控件节点本身都在树里）。因此**不要拿它们做真机断言**：
  直接断言「AX 含 `aria-expanded=false`」会把「读不到」当「false」，正是 REVIEW.md 「读不到当成空」条禁的
  假绿形态。判据改落在**可观测后果**上——折叠态判「内容不显」、展开态判「内容上屏」（场景 93 的
  思考块三态即此），当前档勾选归前端单测 / 视觉层。
- **`do: scroll` 已接进 DSL，但 KimiCU 的 scroll 在本 app 上是否产得出位移仍待复验（M379 接入，
  M252 三轮探针的结论在此）**：动作**在**了（`lib/cu.mjs` 的 MCP 封装接进动作表，早期表达力缺口的「缺 `scroll` 动作」项），参数与 KimiCU 同形、并按 M252 的 ① 在调用前先取一次 `mode=full` 快照（那次探针里点路径
  不带图时报 `no cached geometry — call get_app_state first`，补图后该错误消失）。但 M252 的四种
  组合（树行 bbox 中心 × `page` 正/负、左栏 padding 点、legacy `dy`）当时**全部**返回
  `no scroll movement / already at end`——即 KimiCU 在该点上找不到可滚动的元素。**M379 在 299 行长
  文档上按编辑器中心的截图像素点 + `dy` 复验，仍是同一句**，因此至今**没有任何一次实测产出过位移**；
  动作的失败信息里已带上这条归因（`scroll 失败：… KimiCU 的 scroll 在本 app 上产不出位移 …`），
  免得场景作者读成「文档到头了」。该通道自报 `ok:false` 时套件**一律报错不静默**（否则后面
  「某行在视口内」类断言会对着没滚动的现场判红/假绿），所以真机上一旦复现同一个 `ok:false`，
  场景会如实红，**那是通道边界不是产品缺陷**。
  **因此「先滚动容器再断言」类场景在复验通过前仍按不可写对待**：受影响的是「左栏滚到中部后 ⌘O
  浮层被裁」这类定位缺陷（判据只能退到代码级复算 + 端到端链路）。
  **M644 补了 wheel 兜底**：显式给 `dy` / `dx` 的步骤，在 KimiCU 自报无位移时退到
  `lib/cgevent-click.swift` 的 mode 8（swift + CGEvent 的 `scrollWheel`，与 `doubleClick` /
  `drag` / `hover` 同一条已验证的注入通道）；证据里会留一行自报（`scroll：KimiCU 通道自报…退到
  swift + CGEvent 滚轮注入`），通道通不通与产品对不对因此分得开。限制：`page` 形态不换算成
  行数（套件不猜视口高度），要兜底就写 `dy`。
  **dy 符号已真机标定（M669，场景 224 复跑）**：mode 8 的 `wheel1` **正数 = 上滚**，与 KimiCU
  legacy `dy` 的约定同向——场景里写 `dy: 20` 让视口离开底部、浮钮浮现；`dy: -20` 在本 app 上
  不产生任何位移（M667 同点位 A/B：两张截图 sha256 相同）。上滚类场景 MUST 先 `focusWindow
  click: true` 把窗口做成 key window、让 webview 拿到焦点（真实**正文**单击，动作自带焦点校验与
  有限重试，见动作表），否则滚轮事件可能整批不落地。**MUST NOT 改回点标题栏**：标题栏是拖拽区，
  那一下**建立不了** webview 焦点（窗口尚未激活时它就是被消耗掉的那次激活单击，M670，见下条）。
  另：**套件没有 scrollTop 读数**（AX 不暴露），本动作只能证明「滚动调用这条链路通」，
  「滚到哪儿了」只能靠视口内的可见元素间接判。
- **「点标题栏买 key window」打死的是 hover 与键盘注入（M670 实测，M678 收口）**：M669 版的
  `focusWindow click: true` 点的是标题栏空白带（窗口局部 `w/2,13`）。标题栏整条带
  `data-tauri-drag-region="deep"`（`src/shell.ts:104`）：**窗口刚启动、webview 还没有焦点时**，
  这一次单击被窗口激活消耗在拖拽区上，AX 快照里的 `AXWebArea (focused)` / 编辑器 `(focused)` 标记
  随之消失，此后整页 `mouseMoved` 不再投递（DOM 探针的 `move` 计数冻结）、`:hover` 停在上一次
  状态、键盘注入也整批不可靠——而点击本身"成功"、无报错、窗口看起来仍在前台（**静默失效**）。
  场景 222 的长期红就是它：同批 87（无标题栏单击）hover PASS 作对照，去掉该单击改正文真实单击后
  222 转绿（读数与 A/B 见 `.local/probes/m670-hover-probe.md`）。
  **M678 起落点改为编辑器正文**（`execute.mjs` 的 `CONTENT_FOCUS_DX/DY`），并自校验
  「编辑器拿到焦点 + 窗口是 key」；套件里不再有任何「点标题栏」的路径。写场景 / 改动作时 MUST NOT
  把落点改回标题栏——这条缺陷只在真机层可见（chromium 视觉门禁与 CI 全绿），判据是 hover / 键盘类
  场景本身。**两条实测边界（M678 探针，别按错误的方向理解）**：
  ① **标题栏单击不是「任何状态下都会打散焦点」**：窗口已经激活、编辑器已有焦点时，同一发真实
  标题栏单击之后 `(focused)` 仍在（`.local/probes/m678-focus-probe/out/probe.md` 的 B 段）——
  它的问题是**建立不了**焦点（激活单击被拖拽区吃掉），不是会摧毁已有焦点；
  ② **窗口自己的 `AXFocused` 不能当 key 判据**：该属性在本 app 上恒 `false`——编辑器有焦点、
  滚轮与键盘都可用时仍报 `focused=false main=true`（同一次探针 A/C 段），M678 首轮拿它当判据把
  224/228 误判成 INVALID。key window 的 AX 读数是 **app 级的 `AXFocusedWindow`**
  （`lib/ax-key-window.swift`：聚焦窗就是**主窗**时为 true。主窗按 `AXSubrole ==
  AXStandardWindow` 选（M762 起；与 `lib/ax.mjs` 的 `mainWindowPlan` 同一口径），**不再**用
  `AXWindows[0]` 这个索引假设——多出一扇辅助窗（112 族 `AXDialog "Window"`）之后索引会反过来，
  把「焦点本来就在主窗」读成 false、整场 INVALID，2026-10-28 的 224 两轮就卡在这里）。
  **读数的三态必须分开**（M678 r1）：`focusedWindow=true` 才通过；`false` = AX 读到了聚焦窗口但
  不是主窗口（确定不是 key）；`unknown` = 属性读取失败 / 空值（环境问题，**不得**归一成 false）。
  动作对后两者（以及根本没给读数通道）一律判未建立、重试耗尽抛 InfraError——不可读当通过就是
  「读不到当成空」的假绿。`readKeyWindowState` 返回 `true / false / null(unknown)`，`null` 不是 false。
- **不进 CI（v0）**：macos runner 跑真机 Tauri 成本高、失败模式多，稳定后再评。
- **键盘注入通道的两类不可达（M249 固化；判据按类落通道）**：KimiCU 的 `press_key` 有两类键在
  WKWebView 上产不出期望的事件，用它们当判据的场景会得到假 FAIL（反过来，「按了也没变」这类**负向**
  断言在键没落地时恒真）。两类都有独立归因实测，别当成产品缺陷去追：

  1. **`Tab` / `Shift-Tab`**（M240 实测，finding `20260926-worker-impl-table-fs-bug-tab-shift-tab-wkwebview-m239-43-master.md`）：
     注入报 `ok`，但 Tab 的 keydown 从未到达 DOM（三路归因：单独复跑仍红 → 不是丢键抖动；`git checkout`
     回到实现前的 `src/` 仍红 → 不是后续 change 引入；chromium 探针里 Tab / Shift+Tab 的列表缩进行为
     正常 → 不是产品缺陷）。**判据落 chromium**：`tests/visual/scenes/m239-list-tab-indent.spec.ts`
     （真 CM + 真键位层，断言按键 → 缩进写回）。真机侧（场景 43）只验**命令链路**——经 `[keys]` 把
     `editor.list-indent` / `editor.list-outdent` 绑到通道可达的 `Cmd-j` / `Cmd-Shift-j` 再验源码写回；
     **TAB 默认绑定那条「按键 → 命令」的链路在真机上未验**（chromium 覆盖）。
  2. **Shift 隐含符号的 token 形态**（M242 实测；2026-11-27 change fix-tab-cycle-shift-symbols-nov27
     收口，不再是「不可达」）：注入 `cmd+shift+rightbracket` 落地的是 `key="]" + shiftKey`（Shift 标志在、
     字符没被替换），旧口径归一成 `Cmd-Shift-]`、与表内 `Cmd-}` 不命中；字面量形态 `cmd+}` 仍被 KimiCU
     的键名表直接拒（`unknown key`；键名表用 `rightbracket` / `leftbracket`，不是 xdotool 的 `bracketright`）。
     **现状**：`normalizeKey` 把「Shift + 未 Shift 字符」与 Shift 后的字符归一到同一 token
     （`src/keys.ts` 的 `SHIFTED_SYMBOLS`），注入形态因此命中表内的 `Cmd-}` / `Cmd-{` / `Cmd-<` / `Cmd->` /
     `Cmd-+` 等绑定——场景 45 已用 `cmd+shift+rightbracket` / `cmd+shift+leftbracket` 验按键链路。
     形态证据（独立 WKWebView 探针 + WebKit `keyForKeyEvent` 源码）见场景 45 的专节；探针工程与原始
     日志在 `.local/probes/tab-navigation-keys-nov27/`（git 外）。注入形态仍**不等于**物理键盘形态
     （TSM 翻译层可能不同），但两种形态现在同 token，行为判据不受影响；物理键手感归 Alex dogfood。

  **两类共通的纪律**：键盘类场景的**负向断言**必须配一条同通道可达的**正观测**（同一场景里先有一次
  成功的注入证明通道通着，再判「没变」）；疑似间歇丢键时，先复跑一次场景再归因。单步能否重发，见下文「`press_key` 的逐键注入会整批丢键」和「chord 的副作用回读重试」。
- **面板内的局部键只在焦点留在该面板内时命中——「面板内 Escape 收 harness pane」因此不是确定性通道（M523 定案，2026-10-15）**：harness 面板的 Escape 收起处理器挂在 `panel` 元素上（`src/harness-panel.ts:6835-6853`），靠 keydown 从**面板内的焦点**冒泡上来；焦点移到面板外（点编辑器）那拍 Escape 不再经过 panel，收起**整体失效**——M523 真机探针实测「`clickEditor` 移焦后再 Escape」→ pane 照旧开着（`.local/acceptance/2026-10-15-m523-probe/148-harness-image-mention/`：`等 pane 收起` 15s 超时、存档位停在 `"harness_pane": true`）。**套件口径**：断言「pane 已收起」用 `⌘⇧A`（`harness.toggle`，`src/keys.ts:700`，全局绑定、与焦点无关；「pane 开着 + 焦点在 composer」这一同款现场由场景 86 守）；场景 148 的收起步因此从 Escape 换成 `⌘⇧A`，**「Escape 收 pane」这一覆盖随之从 148 撤出**（仍由场景 127 守——它的前置是「焦点留在 composer」，焦点一移出面板它就红，别当确定性通道复用）。**顺带更正一条归因（未实测坐实，只作候选登记）**：M498 记的「Escape 被 composer 消费」站不住——composer 的 keydown 没有 Escape 分支（`src/harness-panel.ts:6364-6460`），keydown 从 composer 冒泡到 panel 照常命中收起；当时那两跑的红更可能来自面板的两段式收敛（`selPop` / `permPop` / `ctxPop` 任一在场时第一拍 Escape 只收浮层，`src/harness-panel.ts:6838-6851`）。
- **原生剪贴板命令（⌘C / ⌘V）按注入通道分档，别把「通道没投递」当产品缺陷（M345 → M456 → M650 → M767/M859）**：`⌘C` / `⌘V` 是 WKWebView 的原生命令（`src/keys.ts` 里没有它们，不走 DOM 的 keydown 链路），能不能验取决于**注入通道**：
  - **KimiCU `press_key`（缺省通道）：不要用来写粘贴判据**。M345 真机探针（现场
    `.local/acceptance/2026-10-06/86-quote-card-paste-sanitize/steps.md`）在已聚焦的 composer 上发 ⌘V，
    composer 停在占位文案、**paste 事件从未到达 DOM**；同批 ⌘Z / ⌘J 照常落地 ⇒ 不落地的是原生剪贴板这一类。
    M456 探针里 `press_key("cmd+v")` 确实把图片贴进过 composer（现场
    `.local/acceptance/2026-10-11/134-harness-composer-intercard-caret/`），但经套件 `do: key` 的同一通道
    不落地（紧跟 `clipboardImage`、加 800ms 均实测不落）；M650 把口径收窄为「依赖窗口为 key」——
    那条读数只作探针，未写进任何场景断言。任何依赖 ⌘C 读回选区文本的真机判据同理不可靠
    （场景 64 只把它当**记录**、不写断言）。
  - **cgevent 真键盘事件（`do: key { key: "cmd+v", channel: cgevent }`）：当前粘贴通道（M864 起）**。
    M859 真机实测：code 模式编辑器上 ⌘V **投递了真实 paste 事件**（修复前选中区被删、修复后逐字不变），
    场景 267 真机 PASS（证据 `.local/missions/M859/267-green-machine.log`）。硬前提三条：**Lumir 在前台**
    （HID tap 投给前台 app，不按 pid 寻址；`noteIfFocusLost` 会在键盘动作前尽力抢回，失败即 InfraError）、
    **窗口是 key window**、**焦点在目标编辑区**——编辑器用 `clickEditor real: true`（KimiCU 坐标点击会让
    窗口丢 key），composer 用 `clickInNode`（真实 mousedown 建 DOM 焦点）。**后果断言 MUST 落在 paste 的
    可观测结果上**（文档 / 落盘 / 卡片 / JSONL），不能只判「本步没报错」；异步落盘类结果用后续 `waitFor` 判，
    不在 ⌘V 步上挂即时 AX 断言（会与写盘竞速）。HTML-only 这类造不出的剪贴板形态仍归 chromium
    （`tests/visual/scenes/m345-quote-card.spec.ts` 直接派发带 `text/html` + `text/plain` 的 `paste` 事件），
    真机侧由场景 267 用「code 模式 + 仅图片剪贴板 + 非空选区」取同一退化类。
  - **WebKit 原生上下文菜单 Paste（M415/M416 起的旧通道）：不可靠，不再用于新场景**。M859 真机实测
    AXPress 到 AXMenuItem **静默 no-op**：菜单不收起、paste 不触发；同一 run 里另有成功的一次 ⇒
    **间歇失效而非全局失效**（finding `20261120-worker-html-only-paste-improve-cgevent-v-paste-axpress.md`）。
    **本套件现已没有使用这条通道的场景**（M864 把 112/113/114/116/127/128/129/135/138/148/150/168
    全部迁到 cgevent）。将来若重新引入，判据 MUST 同时有 ① paste 的可观测后果
    ② `ax: not "/AXMenuItem[^\n]*(Paste|粘贴)/"` 断言菜单已收起——只判「菜单出现」会把 no-op 洗成绿或假 FAIL。
    菜单项按名字正则定位、不锁索引；走 `any:` 而不是 `name:`（`findNode` 的 `name` 把字符串裸传给
    `new RegExp()`，不认 `/…/` 定界符；`any` 才过 `matcher()`）。剪贴板置图仍走 `osascript` 的 `«class PNGf»`。
  - **M456 的 post-menu 注入死亡只属于菜单通道**：菜单 Paste 交互之后，CGEvent 逐键注入
    （`press_key` / `do: keys` / `do: key`）对 composer 确定性死亡（3/3 不落地、工具自报 ok，同期
    `ax: { focused: "AXTextArea" }` PASS），`type_text` 在套件 spawn 的 MCP 会话里同样不落
    （`delivery_unverified`；同 index、同二进制，插件侧直调立刻落地）。布局面修好后菜单 Paste 本身能通
    （`commit ad372fa` 给 composer 末尾留了可见、可点入的空行）。**M864 把在役粘贴场景迁到 cgevent 后，
    这条边界没有在役消费者**（134/141 已随 composer 迁 CodeMirror 删除，现役对应物 140/150）；
    将来若有场景必须走原生菜单，这条仍然成立。
- **嵌在 `<button>` 里的浮层不进 AX 树（M349 实测；M351 已修复，2026-10-07）**：WKWebView 的
  AX 树把嵌在 button 内的 button 当**叶子**——浮层项一个都不暴露。M349 首跑现场：场景 90
  截图里 provider 浮层清楚可见，同一时刻 AX dump 里 chip 节点零子节点、`deepseek` 全树零命中
  （对照：ctx ⓘ 气泡嵌在 span 里就照常暴露 ⇒ 归因是「嵌在 button 内」）。**M351 修复**
  （finding `20261006-worker-hp4`）：chip/会话名钮与浮层改挂 wrapper 兄弟结构
  （`.lumir-hp-modelwrap` / `.lumir-hp-sessionwrap`），浮层项带 `role="menu"` /
  `menuitemradio` / `menuitem` 语义——AX 树正常暴露，场景 90 的「点浮层项 → 写回」判据已
  从视觉层升回真机行为层（同批次 PASS 实证）。教训留档：新浮层一律**不要**嵌进 `<button>`。
  注意 `has "收起"` 会**假过**（空态 tips「展开或收起」也含该串），别拿它判浮层在场。
- **清理实例只认「自己起的那个进程组」，禁止用模式匹配 `pkill`**（2026-09-18 M164 的教训，实测代价：
  误伤了用户手头那份 dogfood 实例）：`pkill -f "target/debug/lumir"` 这类按**二进制路径**匹配的模式会连带
  命中用户的实例——同一个二进制路径，只有进程组不同（M164 实测：Alex 的 1420 会话连同它的 vite dev server
  一起退出）。套件自身就是这么隔离的：`findAppPid(pgid)` 只认 `launchApp` 起的那个进程组、`stopApp` 只对
  `-pgid` 发信号；手工清场照抄这个口径——先 `ps -o pid,pgid,command | grep target/debug/lumir` 找到自己的
  pgid，再 `kill -- -<pgid>`（或按 pid 逐个 kill），不确定归属的就别动。**被起跑自检挡住、又确认不属于
  在途任务的 dev 实例走「被挡住的非在途实例：可代为正常退出」那一节（⌘Q，不用 kill）**：`kill` 只用于
  自己起的进程组。
- **无人值守批次要防休眠**（2026-09-18 M164 实测）：机器/显示休眠会让 app 窗口漂到屏幕外（实测
  `window_bounds y≈1076`，屏高只有 ~982pt），KimiCU 随即报
  「target WebArea did not acquire stable keyboard focus」，键盘注入整批不落地、场景里出现一串与产品无关的
  FAIL。跑真机批次时把命令包在 `caffeinate -dimsu <cmd>` 里；套件的 `launchApp` 也已把窗口位置经 `--config`
  钉在主屏（见 `lib/app.mjs` 的说明），两条一起用。
- **dirty 拦截门的可测窗口**（M164 实测，**M278 起窗口约束消失**）：切换 vault 的 dirty 前置判据是
  「任一**有路径**的标签 dirty」（`src/save-controller.ts` 的 `vaultSwitchBlock`）。M278 之前自动保存的
  防抖是**停止输入后 2s**（`AUTOSAVE_DEBOUNCE_MS`）——落盘后 dirty 收回 false，于是「改完就走」这条
  真实窗口只有 2s，而本套件的键盘注入每键约 250ms + 一次 MCP 往返（`keys` 的 `gapMs` 默认 250），
  跨步或多键串都抢不到（两种抢法都实测不成立）。**自动保存已整条移除（change `remove-autosave`）：
  写盘只由用户的显式动作触发，dirty 由构造就持久**，这层窗口顾虑不复存在。`19-vault-switch-guard`
  仍用**外部改写成冲突**，但它现在的作用是把「保存并切换」停在**保存未闭环**态（该场景验的就是
  「保存未闭环则不切走 + 沿用既有出口」），不再是让 dirty 变持久的手段；`50-tab-context-menu` 同批
  保留的一次外部改写则用来把磁盘钉在已知版本上（末步断言「放弃修改 ≠ 写盘」）；
  - **未覆盖**：保存并切换在**保存能闭环**时「保存成功 → 继续切换」那条顺路。M278 之前它卡在
    「2s 窗口抢不到」，现在改完立刻切即可复现，但**19 仍未覆盖它**（要不要补是另一个决定）。
    当前该路径由 chromium 视觉通道覆盖：`tests/visual/scenes/mv-vault-switch-guard.spec.ts`（四条用例：
    拦下文案与三出口 / 取消 / 保存并切换 / 放弃修改并切换，含 `document_save` 写动作级判据）。
    **不要把 19 的 PASS 读成「三条出口的每条顺路都在真机验过」**；
  - 同族未覆盖：不可保存的脏标签（无落盘基准）不给「保存并切换」这条分支，在
    `tests/unit/vault-switcher.test.ts` 的状态机口径里。

  这类 `NSOpenPanel` 是 app 自己的模态 sheet，本套件没有驱动它的动作（也不打算加：AX 时序不稳、
  控件随系统语言变）。受影响的是 `multi-vault-workspaces` 的「新增 vault…」这条入口路径，顶法是：
  - 入口 → 选择器 → 装载新 vault 的**链路语义**由 chromium 视觉通道覆盖
    （`tests/visual/scenes/app-main.spec.ts`：`vault_open` 桩 + remap 两出口）；
  - 真机侧把「这两个目录此前都已作为 vault 打开过」用 `seed.registry` 预置（见「预置状态」），
    因此 `17/19` 验的是**切换**，不是**首次加入**：真机上「第一次把某个目录加进列表」这一段
    **没有被验证过**——这是本条缺口的准确边界，不要读成「新增路径已验证」。
  - 原生**保存**面板同样不驱动；但「另存为新文件」的落盘路径由 app 自己决定文件名
    （首级产物 `plain-恢复.md`，判据已下沉到 `tests/visual/scenes/save-recovery.spec.ts` 的另存用例；
    原真机场景 `07b-recovery-saveas` 于 M750 退役），不经对话框。
- **合成鼠标拖拽会提交输入法的预编辑文本（M285 实测，三轮探针）**：本机跑着中文输入法时，`drag`
  （swift + CGEvent 的 down → 24 步 dragged → up）之后文档里可能出现**任何场景文本里都没有的拼音串**
  ——M285 探针里先（v1）把文档截断成 `…**粗体段wo`、后（v3）在文末追加 `hao`（两次都是拼音）。
  归因：合成鼠标事件落进 contenteditable 时，输入法的预编辑（marked text）被提交到光标处（预编辑
  还会**顶掉当前选区**，这就是 v1「截断」的形态）；真手拖拽不经过这条通道（Alex 日常拖选文本正常）。
  **处置**：① 需要「拖拽选中」的场景优先改用**键盘扩选**（场景 64 的做法：点正文 + `⌃⇧N` 逐行扩选）
  ——判据是「选区可见范围 = 编辑器选区范围」，与手势无关；② 用拖拽的场景不要把「文档逐字节不变」
  当成一定会过的断言（这条边界一直存在，只是此前没撞上）；③ 跑批前确认系统不在中文预编辑态。
- **光标/选区不可断言**：KimiCU 的 AX 输出不暴露 `AXSelectedTextRange`，因此「逐 cell 行移动」
  「kill 到 cell 尾不跨管道符」这类**光标位置**口径无法在真机断言；套件只验「序列按键后文档不被
  破坏、源码不泄漏」，精确语义由 chromium 侧视觉场景覆盖。
  **派生证据**（2026-09-17，M148 的 `13-toc` 起；该场景本批**保留**——M754 为它新增了长文中段
  跳转的选区 + 视口真机回归，视觉层的同义判据在 `tests/visual/scenes/toc-outline.spec.ts`）：
  确实必须判「跳转后光标落在哪」时，用被测功能
  自己产出的、只可能由该位置生成的字符串当判据——`13-toc` 用两条联合断言：(1) masthead 的标题链
  （口径是「光标在可见范围内取光标」，跳转后光标必在可见范围内，链条因此是光标的函数）；(2) 在
  标题行尾按 ⌃K 会把下一行并进该行（`src/editor.ts` 的 Emacs 口径），断言「带父级的链条 + 合并后的
  标题文本」联合串——该串只可能由指示段产生，文档正文里没有分隔符。写这类断言前先确认「别的位置
  会不会也产生同一个串」，并在场景正文里写清判据为什么只对目标成立。
- **控件内的键盘游标可以顺手验**（同批实证）：WKWebView 会把 `aria-activedescendant` 指向的元素
  带上 `(focused)` 标记（`13-toc` 的浮层条目即如此），于是「↓ 之后游标移到下一条」可以写成
  「同一行同时出现该条 label 与 `(focused)`」——比「面板还开着」这种恒真断言强得多。
- **`click` / `clickInNode` 的 `target` 与断言里的匹配器不是同一套口径**（M148 实证，踩了一整轮）：
  `lib/ax.mjs` 的 `findNode` 把 `name` 直接当**裸正则源**（`new RegExp(name)`），只有 `help` 走
  `findByHelp` 的 `matcher()`（`/.../` 才解成正则）。写 `target: { role: AXButton, name: "/第一部分/" }`
  会让它去找字面量「/第一部分/」，永远找不到。两处口径统一之前，`target.name` 一律写裸正则源，
  需要精确匹配就 `^…$` 锚定——锚定顺带解决另一个陷阱：`AXTextArea.value` 含编辑器渲染窗口内的全部正文，不加锚点
  的模式会把它也命中，`nth: 0` 取到的可能不是目标控件。
- **`clickInNode` 的 `dx`/`dy` 是节点宽高的比例（0–1），不是像素**（`lib/execute.mjs` 的 `x + w*dx`）。
  要点「容器里的第 n 个孩子」得自己算比例，或改用 `{x, y}` 绝对坐标（窗口局部点，与 `drag` 等同一空间）。
- **编辑器内容是 AXTextArea.value**：它等于**渲染后**的文档文本（被 widget 替换掉的源码在里面
  看不见）——这正是「渲染态 vs 源码显露」断言的判据。它是 **CM 的渲染窗口**（口径见断言表 `editor` 行，2026-11-27 场景 881 r1 / r4）：
  渲染窗口比视口大，短文档（M281 实测 49 行）因此整篇都在 value 里（连视口外的行也读得到，故「某行在不在视口里」
  这类断言在真机没有区分度）；长文档只给窗口（881 r4：160 行只到第 53 行）；1MB 级文档的 value 还会被**截断**成文档中段的一个窗口（实测
  1.39MB 文档只给出从第 9966 行起的窗口、快照 `truncated: true`，节点级断言也会因此假过/假红）。
  ⇒ 两端的写法：**别用「行在不在 AX 里」当视口判据**（改用被测功能自己产出的读数，如场景 13 的
  标题链条、场景 56 的输入条预填值）；**别把 1MB 级文档交给 AX 断言**（那一段只能靠截图与真机观感）。
  **还有一条形态依赖（M769 真机实测，2026-10-28）**：value 随渲染 widget 的**可见态**变。块级钮
  （表格的「复制表格 / 放大查看表格」、代码块动作钮……共用 `.lumir-block-trigger` 一族）静止态是
  `visibility: hidden`——`src/style.css` 的注释写明「隐去（而非仅透明）是刻意的：静止态不进读屏
  树」——只在各类 slot 的 hover 规则（`.cm-lp-table-slot` / `.cm-lp-codeblock-slot` /
  `.cm-lp-image-box` / `.lumir-hp-block-slot`，四条一次列全）与 `.lumir-block-trigger:focus-visible`
  下可见。可见后它作为一行参与文本聚合：同一份**未改动**的文档，表头块钮未浮现时 value 95 字符、
  浮现后 96 字符（这一对读数在表格表头实测，其余块族按同一机制推定、未逐族复测）。注意按钮**文案
  不一定**进 value（实测 value 里查不到「复制表格」），变化可能落在换行 / 结构上——「grep 不到钮的
  文案 ⇒ value 没变」是错的口径。⇒ 写「编辑器内容未变」这类逐字节断言时，基线与比较时刻 MUST 处于
  **同一形态**（同 hover / 同焦点），或用 `do: waitFor` 等形态到位再采样；跨形态比较会把 widget 形态
  变化记成文档变化（场景 227 的现场：磁盘 sha256 与标签干净度都证明文档没变，红的是比较跨了
  `clickInNode` 那次真实点击造成的 hover 翻转；修法 = 基线记在「表头块钮已浮现」之后 + 终点加一条
  「采样形态与基线同形」断言，见 `scenarios/227-fullscreen-select-esc.md` 的「断言口径」）。
- **AX 解析：`= "…"` 的 value 走结构判据，不看「引号奇偶」**（M379 修掉；原缺口见 M180 finding
  `.tower/comms/findings/20260918-worker-wrap-impl-bug-acceptance-ax-value-editor-not.md`）：
  `AXTextArea` 的文档文本跨行展开，解析器要判「值到哪一行结束」。旧实现按**引号奇偶**吞续行、再用
  非贪婪正则 `/=\s*"([\s\S]*?)"/` 取值——**文档正文含半角 `"` 时两处同时判错**：`editor.has` 假红、
  `editor.not` 假绿（负断言在截断的文本上找不到目标串，于是「通过」）。现在闭合引号按结构判
  （引号后面接 `@x,y w×h` / `actions=[` / `help="` / `(focused)` / `(disabled)` / 行尾），
  取不到闭合引号一律 `value = null`（不可读），不把半截文本当值。**回归证据**：仓内 6631 份历史
  AX dump 上新旧解析器逐节点比对——471 个节点的 value 由截断变完整、0 个节点丢值，bbox /
  focused / actions / help 全无差异（M379 的探针，现场 `/tmp/m379-probe/ax-classify.mjs`）。
  仍未覆盖：`title` 字段对**非** `= "…"` 形态的节点仍是「第一段引号文本」（今天的行为，未动）；
  文档正文含 `(focused)` 字样时该节点会被误标（同上，README 该条已有）。
- **多行 UI 文本的换行编码：`ax.*` 匹配原文、`node` 匹配还原值**（M763 / M765）：KimiCU 0.6.8 起
  把一份 dump 渲染成**一行一个元素**，UI 文本里的换行写成**两个字符** `\` + `n`（规则出自
  `get_app_state` 的工具说明，不是从样本上反推的）——**`ax.text` 上因此没有真换行**。
  `lib/ax.mjs` 的 `parseNodes` 在**取出的文本字段**（`value` / `title` / `label` / `help`）上做一次
  还原，只把 `\` + `n` 换成真换行：`\t` / `\"` / `\\` / LaTeX 正文一律原样保留（上游没有这些转义
  层，解掉会吃掉 `\textbf{}`、`\times` 这类正文反斜杠）；结构字段（bbox / actions / `(focused)` /
  `raw`）仍取自原文；0.6.8 之前的多行续行格式（真换行、续行展开）照旧解析，两类 dump 同时可读。
  ⇒ **「两串之间有没有换行」这类跨行判据一律写 `node`**：正向
  `node: { role: AXTextArea, name: 'hnl-brk-aa\n+hnl-brk-cd', present: true }`（单引号里的 `\n`
  由 `new RegExp` 解成换行、`+` 是「一个或多个」），负向用同一条串 + `present: false`。
  **别写回 `ax.has` / `ax.not` 的 `[\r\n]+`**：原文上是字面 `\n`，正向**恒红**（M762 真机里 117
  的假红，产品与像素全绿）、负向**恒真**（154 的两条缺陷签名，M765 一并迁走）——上游下次再改
  换行表示法时，`node` 形态也不受影响。必红防线在 `lib/execute.test.mjs` 的
  「AX 转义还原（M763）」节（真实 0.6.8 dump fixture + 同行拼接缺陷形态各自翻面）。
- **`target.name` 匹配的是 title / label / value 三个字段的「任一命中」**，其中 label 允许**一层
  嵌套括号**（M379 修，M184 finding：图片节点的 AX label 是整条 Markdown 引用原文 `![alt](path)`，
  旧正则截在第一个 `)` 上，`target.name` 照原文写永远匹配不上）。要精确匹配仍请用 `^…$` 锚定
  ——`AXTextArea.value` 含编辑器渲染窗口内的全部正文，不加锚点的模式会把它也命中。
- **真机 AX 读不到非空值输入框的读屏名；密码框连值都是遮罩**（2026-10-25 场景 250 实测）：WKWebView
  把 `<input>` 的读屏名从 label / aria-label 切到**值**之后，节点上只剩 `= "值"` 可命中，因此
  `typeInNode` 的 `target.name` 必须写「注入前后都能命中」的交替正则（`provider id|kimi-work`、
  `第 1 行模型 id|k3-256k`）。harness composer 同源（`AXTextArea` 有内容时只剩 `= "值"`，`aria-label`
  的占位句读不到）：名字串里没有本轮注入文本时，动作自带的回读会报「目标消失」，写法与失败形态
  见动作表 `typeInNode` 条（M779）。更硬的边界是 `type=password`：注入后 AX 值只有圆点遮罩（`= "••••"`），
  `typeInNode` 的「目标串出现 N→N+1」回读判据**永远对不上**——实测注入本身落地了、回读却报
  target-lost。密码类字段不要走 `typeInNode`：写盘真值用 `file` 断言判，patch 形状归单测
  （设置面板的 API Key 即此，见场景 250 的「已知边界」）。
- **AX 的 `(focused)` 标记**：KimiCU 在 AX 文本里给当前聚焦节点标 `(focused)`（旧格式下多行 value 的
  标记在**末行**；0.6.8 起 value 压成一行、标记落在同一行末——两种情况都在 `lib/ax.mjs` 合并后的
  整段里找），解析成 `node.focused`——`keys` 动作的落点判定与
  `ax: { focused: "AXTextArea" }` 断言都读它。**不要用 AX 原始文本上的正则做落点断言**：正则没有节点
  边界，`AXTextArea[\s\S]*?\(focused\)` 在 `(focused)` 落在后面的节点（冲突 toast 的按钮等）上照样
  匹配（r1 评审实证）；`focused` 形态要求**恰一个** focused 节点且 role 命中，堵死这条假阳性路径。
  局限：如果**文档正文本身含 `(focused)` 字样**，该节点会被误标（当前 fixtures 不含）；另外输入法/多窗口
  切换瞬间 AX 的 focused 标记可能滞后于 DOM 焦点，此时回读会盯在旧目标上——按「按键未落地/部分落地」
  报错，不会静默放过。
- **文本注入偶发不落地**：KimiCU 的 `type_text` 对 WKWebView 偶发返回 `ok` 但编辑器没变（M134 实证，
  M135 r2 也撞到一次：07b 首轮因输入没落地而 FAIL，重跑即过）。`do: type` 因此做「注入 → 回读校验 →
  没落地才重试」，**重试口径与 `keys` 统一（M143 对齐）**：
  - **只在目标字节完全未变时才重试**（回读 `AXTextArea.value`，最多 3 次）。值变了却没凑齐目标串
    （partial landing）**直接报错不重试**——再注入整串会原地拼到已经落地的残段后面。回读目标在注入
    过程中变得不可读（无 `AXTextArea`，如 modal 打开）也直接报错，不在不可观测的窗口里下结论。
  - **判据是出现次数**：注入前记目标串出现 N 次，落地要求恰为 N+1。N+2 记「重复落地」；次数不够
    且字节未变记「未落地」（可重试）；次数不够但字节已变记「部分落地」（报错）。重试次数写进证据
    （`type 注入第 N 次才落地`）。
  - **历史教训（别再回到旧口径）**：加固前是「次数 ≠ N+1 就重试」，且注释声称次数校验能挡住前缀型
    partial landing——两处都错。真机例（M140 r1 评审独立复验）：搜索框先有 `n`，注入 `eedle` 只落地
    `dl` 得 `ndl`，按次数口径重试拼成 `ndleedle`，`eedle` 恰现 1 次 = N+1 即放行，而输入框已坏；
    旧注释举的 `MEM-` + `MEM-EDIT-2` → `MEM-MEM-EDIT-2` 记 2 次也算错，后者在该串里只出现 1 次
    （split 计数）。仅靠 `editor.has(want)` 子串匹配挡不住这类路径，必须字节判据 + 次数一起用。
- **`press_key` 的逐键注入会整批丢键（原生 input 与编辑器 contenteditable 都有）**：M139 往搜索
  panel 的原生 `<input>` 逐字符注入 `needle` 只落地 `ndl`（三个 `e` 全丢）、`a..z` 只落地
  `abcdghijkl`（丢 e、f 与 m..z），且 app 侧 keydown 探针证明被丢的键**从未到达 DOM**（收到的
  keydown 序列就是 `N,D,L`，输入框依次 `[n][nd][ndl]`）；M138 在 08b 里对编辑器盲发 `m,o,r,e`
  **2/2 稳定全丢**（两次文本逐字相同），`git stash push -- src/preview src/style.css` 对照后仍复现
  （排除产品代码因果）——因此那条「contenteditable 稳定落地」的旁证被证伪，编辑器路径同样会整批丢。
  `do: keys` 的对策是回读 + 有限重试（≤3），判定边界（M140 定死，别扩大适用面）：
  - **只对「整串都是单个可打印字符」的 keys 做回读/重试**。chord（`cmd+s`/`ctrl+n`/`escape`）没有
    文本语义，重试还会重复触发副作用（⌘S 再存一次盘、⌃N 再挪一次光标），默认不重发；显式 `verify` 的适用条件见下一条。
  - **回读目标按 AX 的 `(focused)` 标记选**：标记在谁身上键盘就往谁落。`AXTextArea` → 读 `.value`
    （编辑器路径）；`AXTextField`/`AXSearchField` → 读 `.value`（原生 input 路径）；焦点落在按钮这类
    非文本节点上时回读它自己的可读字段，如实判成「焦点不在文本目标上」。没有 focused 标记时才退到
    「编辑器优先、其次第一个可读输入框」。目标取不到 → 保持盲发并留一条 note。
  - **判据仍是出现次数**（注入前 N、注入后须恰为 N+1），且**只在目标字节完全没变时才重试**：整批丢键
    正是本重试要修的；值变了却没凑齐目标串（partial landing）**直接报错不重试**——再注入整串会原地拼接
    出脏文本（M140 真机复现：`needle` 被丢成 `ndl`，按次数口径重试会拼成 `ndlneedle` 并通过 N+1 校验，
    而子串断言照样绿，正是本口径要挡的假绿）。重试次数写进证据（`keys「more」第 N 次注入才落地`）。
  - **无效的缓解**（M140 实测过，别再试）：加长 `gapMs`（250→700）、注入前 settle 2.5s、坐标点回
    编辑器（连跑 5 次全 FAIL）、补一个 `⌘→` 归位。丢的是注入链路本身，不是节奏或光标位置。
- **chord 的副作用回读重试（`do: key` / `do: keys` 的 `verify`，M507）与它的适用面**：上一条的对策
  只覆盖「整串可打印」的 `keys`，chord 此前一律盲发。`verify: { pattern, delta?, target? }` 给 chord
  也开一条「按副作用回读」的重试——注入前记 `pattern` 在回读值里出现 N 次，恰 +delta（缺省 1）才落地、
  **目标字节完全未变才重注 ≤3 次**、partial/duplicated 直接判败（判据与上一条同源，M143）；重试与判败
  都落证据 note；回读目标 = `verify.target`（与 `clickInNode` 同解析）或 `keysTarget`（focused 优先）。
  **适用面必须先确认「直接副作用在 AX 里可读」，否则命中时目标字节不变 ⇒ 会被判「未落地」重注到上限后
  假 FAIL**（比不挂更糟）：
  - **可挂**：⌘V 贴字（composer 值里多出被贴的文本；场景 150 即此）等「直接副作用 = 目标文本变化」
    的 chord。
  - **不可挂（M507 的 dump 核查坐实，别试）**：① **段末 ⇧Enter**——WKWebView 的 AX 只在**块之间**插
    `\n`、末尾空段落不产字符（`.local/acceptance/2026-10-12/154-…/ax/01-…`：落完末尾空行后
    composer 值 = `"hnl-brk-aa\nhnl-brk-cd"`、**无尾随换行**），几何又受 composer min-height 下限压住
    （空框 444×42 / 1 段落 444×46 / 3 块 444×66 ⇒ 1 块与 2 块 bbox 同值；118 的 composer 越过 ~7 块后
    达 max-height 封顶，更分不出来）；② **纯导航键**（⌃B/⌃A/⌃P，只动 caret 不改文本）；③ **浮层内被
    列表消费的 ⌃N**（overlay 游标不进 AX，mine 位置指示在浮层开着时恒 = 文档游标）。这三族 2026-10-14
    （M507）的丢键**没有可靠的「未变才重注」判据**，场景保持盲发（红了先复跑）——**给它们挂 `verify`
    会把命中判成「未落地」重注后假 FAIL，且 ⇧Enter 那族还有「重注一次可能多落一个不可见空段落」的
    静默二次应用风险**（末尾空段落不序列化 ⇒ 多落的那个查不出来），因此 117/118/140/154 的 ⇧Enter 与
    13 的 ⌃N **五步一律不挂**（M507 裁决）。**⇧Enter 族的根治方向**：套件自有的 CGEvent 键盘注入通道
    ——M767 已落地 chord 形态（`channel: cgevent` → `lib/cgevent-key.swift --key`，见「已知边界」的
    cgevent chord 通道条），但 **⇧Enter 步本批未迁移**：迁移要连带设计「末尾空段落不可观测」的判据，
    在判据落地前仍按本段「不挂 verify、保持盲发」处理。
- **冲突待决态下 `press_key` 丢键而 `type_text` 仍可用**（M140 实证，08b 的现场）：`⌘S` 提出保存冲突后，
  同一编辑器上 `press_key` 的可打印序列连续 6 次「未落地」（工具自报 `ok/occluded=false`），而
  `do: type`（type_text）在同一现场稳定落地。08b 的「冲突期间继续输入」因此走 `do: type`，并把落点
  设计成对「光标保留」与「光标被重置到文档末尾」两种 app 行为都成立：探测串先追加到文档末尾，再断言
  紧跟其后的追加——落点跑到别处就 FAIL，不是恒真断言。
- **编辑器不可读 ≠ 文档为空**：modal（⌘/ 键位面板、对话框）打开期间 AX 快照里**没有 AXTextArea**，
  此时 `editor.*` 一律记 FAIL，`recordEditor` 直接报错——否则负向断言与逐字节比较会在 `"" === ""`
  上空转假绿（r2 评审实证）。断言需要读文档时，基线要在 modal 打开前记录、关闭后比较。
- **`get_app_state` 的缺省是增量 diff，套件必须显式取全树（M751）**：KimiCU 新版把 `get_app_state`
  的缺省行为改成「返回与上一次快照的增量 diff」，对应开关是 `disable_diff`（工具 schema 原文
  "Return the full tree instead of the default session diff"）。只给 pid/mode 时**第二次读取拿到
  的是一份空 diff**，而空 diff 与「这个 app 真的没有节点」在 markdown 文本上无法区分：`settle`
  （连续两次**快照正文**逐字节一致，见上节）会在第二次就判「一致」、`waitFor` 轮询与
  `ax.has` / `ax.not` 断言则对着空树判红/假绿——REVIEW.md「读不到当成空」条的同族形态，且更隐蔽
  （不是读不到，是读到了「没变化」）。因此 `lib/cu.mjs` 的 `CuClient.state` **每次**请求都带
  `disable_diff: true`，无条件取全树、不做「第二次才补」；`get_app_state` 也只有这一个发出点。
  回归测试 `lib/cu.test.mjs` 断言的是实际写到 MCP stdio 上的 `tools/call` 帧：删掉该字段、或改动
  pid / mode / `window_id` / `ax_filter` 的既有形态都会判红。手工排查真机读数时同样带
  `disable_diff: true` 重观察（KimiCU 自己的建议也是「diff 基线失效后这样重观察」）。
  **副作用（M759）**：`disable_diff: true` 让 KimiCU **每次调用都新建快照**——首行
  `AX snapshot_id=<UUID>`（mode=full 另有末行 `Screenshot: … screenshot_id=…`）**每次读都换**。
  任何逐字节比较（`settle` / `settleEditorless`）因此必须先剥这两行产物 id（`lib/drive.mjs` 的
  `snapshotBody()`），否则「连续两次一致」永远不成立：post-M751 观察到的 25 次 settle 执行全部
  15s 超时（见上节与 `.local/reports/settle-stability-oct27/README.md`）。
- **快照 header 的现行形态与坐标口径（M761，KimiCU 0.6.8 起）**：窗口矩形**两种键名同时存在于当前
  构建里**——`mode=full` 写 `- captured_bounds: x=… y=… w=… h=… (screen points)`，`mode=ax` 仍写
  `- window_bounds: …`（语义相同，都是屏幕点上的窗口矩形）。`lib/ax.mjs` 的 `windowBounds` 两个都认：
  只认一种会让 pixel 断言 / geom / 正文单击 / `drag` / `doubleClick` / `focusWindow click` 一起
  「算不出换算」——2026-10-27 core 批的 53/64/159/224/233 五项就是这个（`lib/execute.mjs` 当时还
  在小写字面量上判口径）。**坐标口径**写在独立的 `- coords: …` 行：`mode=full` 是
  `… are screenshot pixels …`，`mode=ax` 是 `… are WINDOW-LOCAL POINTS …`（**全大写**，且同一行里
  还会顺带出现 `NOT screenshot pixels` / `those still resolve as screenshot pixels`）。判据走
  `ax.mjs` 的 `coordsSpace()`——按 `are <口径>` 那一段判、大小写不敏感、两种口径互斥，**不要写回
  小写字面量 `/window-local/`**：那条判据在 0.6.8 上会把合格的 ax 快照拒成「口径不是它」（53/159）。
  截图长边上限也从 1152 提到 2048，缩放比例一律现算（`截图尺寸 ÷ 窗口矩形`），不写死常数。
  回归测试见 `lib/execute.test.mjs` 的「窗口矩形」「坐标口径」「正文单击落点」「滚轮兜底」四条。
- **多窗口：树只覆盖 primary，套件钉 `AXStandardWindow` 主窗（M761，112 的现场）**：屏幕上多出第二
  扇窗时 header 会多一段 `- windows: N (tree scoped to primary; others via window_id)` 与
  `[primary]` / `[main]` 两条目录行，而 KimiCU 的树**只覆盖 primary 那一扇**。112 的实证：一扇
  66×20 的 `AXDialog "Window"`（窗口共享会话控件）抢走 primary，整棵树被截在它身上（18 个节点、
  没有主窗的按钮行），场景的节点断言因此判红，而产品当时完全正常（同场景的截图可证左栏与正文都在）。
  `lib/drive.mjs` 的 `readAx` 因此：① 有 `windows:` 目录时只认 `AXStandardWindow`（多扇时用
  `[main]` 消歧），用它的 `window_id` 重读一次（`mode` 一并保留）；② 重读后 `[primary]` 仍是别的
  窗、或 `window_title` 与目录里那扇窗的标题不符 ⇒ `InfraError`（钉窗没生效，读到的主窗树不可信）；
  ③ 没有唯一 `AXStandardWindow` ⇒ `InfraError`（主窗不可判定，**不**退回 primary、**不**把辅助窗口
  的树当成「界面就是这些」）。成本：单窗（没有 `windows:` 目录）或树已作用在主窗上时**不多读一次**。
  回归测试见 `lib/execute.test.mjs` 的多窗口两条。
- **AX 快照可能退化**：`get_app_state` 偶尔只返回菜单栏（`truncated: [..., cycle]`）。这通常是
  KimiCU 后台服务进了坏状态，表现为**全局**退化（Finder、别的 app 一起坏）。此时全套会一起报
  「前端未就绪」，处理办法是**重注册 KimiCU 服务**（`/Applications/KimiCU.app/Contents/MacOS/kimi-cu install`），不是改场景；服务龄期 >1 天或 CPU 时间十几小时时先看一眼（`ps -Ao pid,etime,time,command | grep -i kimi-cu`），老化服务也会污染注入的修饰键状态（press_key 字母全大写而系统级修饰键读数干净）。退化的树**没有窗口矩形**（`captured_bounds` / `window_bounds` 都不在），
  依赖坐标的动作（`doubleClick`）因此会按这条错因报错、不会拿菜单栏的坐标去点（M209 实测：
  一次真机运行里 4 次 `get_app_state` 拿到只剩菜单栏的树，隔几拍又自己恢复）。**锁屏 / 息屏是另一族**：`ioreg -n Root -d1 | grep IOConsoleLocked` 为 `Yes` 时整机 AX 树只剩菜单栏、截图空、System Events 报 0 窗口，重注册服务也无效——只能等唤醒（M508/M511），跑批预检见「起实例前的环境纪律」。
- **KimiCU 注入通道的已知丢弃与硬边界（M497/M509/M536）**：`press_key` 对字母 `e`、`cmd+v`、`cmd+a`（5/5）有确定性丢弃族，与服务健康相关、重注册可恢复；同场自带 CGEvent 注入器零丢可作对照，别先判产品缺陷。**粘贴类判据不要依赖 `press_key` 的 `cmd+v`**——改走 `channel: cgevent`（M864 起的唯一粘贴通道，见「原生剪贴板命令」条）。四条写场景硬知识：① 空 composer 的 ⇧Enter 确定性 no-op；② composer 滚动后其 `AXTextArea` 读数退化成滑窗（前缀漂移 + 内容重复），逐字节 / endsWith / 行数差判据不可信；③ composer 焦点必须真实 mousedown（AXPress 不建 DOM 焦点），CGEvent mousedown 可以；④ KimiCU `listApps` 不列新起的 lumir 实例，按 pid 直寻址。编辑器选区通道见下文「CGEvent 拖选」（可靠形态 = `doubleClick` 连续无分隔符长行）；非 composer 可打印 keys（73 等）仍走 `do: keys`，复发再迁。**探针发键会泄漏到真实前台 app**：IME 组合态不可合成，探针执行期间先确认前台焦点归属，别把输入打进 Alex 正在用的 app。（`cmd+a` 的成因已由 M766 定位为 AX 全选兼容路径，与 `ctrl+a` 同族——见下条「cgevent chord 通道」。）
- **cgevent chord 通道（M767）：验「应用自己的 ⌃A / ⌘A」必须走真键盘事件**：KimiCU 0.6.8 的 `press_key` 在 macOS 文本控件上把 `ctrl+a` 特判成 AX「全选」兼容路径（运行期返回 `used_backend: "ax_select_all_compat"`；`cmd+a` 是 `"ax_select_all"`）、**一条键盘事件都不投递**——app 进程侧事件流零条、WKWebView DOM 侧零 `keydown`。应用键位层（composer 的 `Ctrl-a → editor.line-start`）因此永远命中不到，场景看到的只是 AX 全选造成的「全选 + 覆写」。同一条命令换真 CGEvent（HID tap 或 postToPid）即恢复行首插入，物理键盘不受影响（M766 行为矩阵：A1/A2 失败、B1/B2 正确、C1 的 ⌃B 对照成立；证据 `.local/reports/ctrl-a-channel-oct28/README.md`）。写场景的口径：① **`do: keys` 的步骤级参数 `channel: cgevent`**——chord 键（规格含 `+`）改走 `lib/cgevent-key.swift --key <keycode> <flags>`，键名→keycode、修饰键→flags 的翻译只在 `lib/drive.mjs` 的 `parseChordSpec` 一处（swift 只吃数值，不维护第二张键表）；**通道只作用于 chord 键**，同行普通字符仍走 KimiCU（A1 里 `y` 正常落地；keycode 按物理布局映射，把任意可打印字符搬过来只会引入布局依赖）。② **失败一律 `InfraError`（整场 INVALID），不回落 `press_key`**——没有「辅助功能」投递权限（swift 侧 `CGPreflightPostEventAccess` 预检，退出码 3）、swift 不可用 / CGEvent 构造失败、**进程退出 0 却没有回读行**都算通道失败；回落会把「通道没投递」洗成产品假红或断言假绿（REVIEW.md「假绿」族）。③ **Lumir 必须在前台**——HID tap 的键盘事件投给前台 app、不是 pid 寻址；前台不是 Lumir（或读不到前台归属）时动作抛 `InfraError` 拒绝投递，真键位事件落进用户正在用的 app 是不可逆副作用。④ **通道按「这一步要什么」选，不按键名一刀切（M768 审计，15 个场景逐条过）**——判据是这一步要的是**应用自己的键位层**，还是**只要文本被选中**：㈠ 要应用命令的（Emacs `Ctrl-a → editor.line-start`：100/117/145/150/66/68/84/search-01，140 在 M767 已切）一律写 `channel: cgevent`；同一步里其它 chord 若不是本步的被测行为，**拆成独立步**保持原通道（145 的 ⌃N 两拍、66/68 的 ⌃⇧N 扩选、84 的 ⌃N 两拍、search-01 的 `cmd+up` 即此——通道只覆盖被测的那一半，未审计的键零变化）；㈡ 只要「文本被选中」的 `cmd+a`（47b/47d/52 的重命名原生 `<input>`、32 的筛选 `<input>`、227 的遮罩负向不变量）**保留 AX 全选**：目标不在应用键位层的作用域里（`Cmd-a → editor.select-all` 属 `text` 面，分发只认编辑器 / composer 两个事件源），AX 全选在同一个原生控件上给出同一语义，替成真键盘事件不增加区分度。**双向都没有放宽任何断言**：㈠ 方向的场景在 AX 全选下的「全选 + Return / 落字覆写」是假红来源，㈡ 方向的判据本来就只要求选区存在。**若将来有场景要在编辑器 / composer 里验 `⌘A`**（M627 起 `editor.select-all` 是应用命令，composer 的全选只有应用实现能给），必须走 `channel: cgevent`——215 目前把这条链路交给 chromium 层（`tests/visual/scenes/m627-composer-select-all.spec.ts`），真机不验按键链路。**反向验证（M768，区分度实证）**：把 100 的 `channel: cgevent` 临时去掉复跑，`原内容行逐字节还在` 立刻判红（读到文档只剩 `"\n"` = 全选 + Return 覆写全文），恢复通道后同一条断言转绿——通道切换是承重的，不是装饰；证据 `.local/acceptance/2026-10-28-m768-channel-audit/100-ax-control/`（git 外）。⑤ **修饰位必须显式抬起（M767 真机实测，别当场景问题）**：只给字母事件的 down/up 带 `flags` 时，事件源的修饰位会**停在 flags 上**——投完一次 ⌃A 后 `CGEventSource.flagsState(.combinedSessionState)` 仍是 `0x…40000 [control]`，此后所有普通按键被当成 ⌃ 组合（composer 里的 `z` 变 ⌃z 撤销、整段文本消失，140 的 ⌃B 步因此假红；system-wide 残留还会污染别的 app 的输入）。`lib/cgevent-key.swift` 因此对每个 chord 用到的修饰键补 keyUp（flags=[]），并回读修饰位自检：仍有 shift/control/option/command 残留就退出码 5 → `InfraError`（通道没把状态交还干净，不按「已投递」返回）。
- **真机不可判 / 未定性的观测面**：transcript 静态文本在 AX 无 bbox（`drag` 可造选区但 AX 读不到选区本身）；消息摘录的跳回落点（类名 + 滚动位置）与快照恢复 round-trip 无预置通道；表格 cell 逐 cell 落点、KaTeX span 的渲染态「点击进编辑」、callout 行「光标进该行后源码显露」均不进 AX；面板滚动位置 AX 不反映；无头 / 后台启动首屏白屏三个现场未定性（`pnpm tauri dev` / 套件 `launchApp` / 场景 106）。这些都是观测边界，不得当产品缺陷。
- **已知 flake（复发 ≥2 次再加显式等待）**：`m149-tabs` 的 `.ft-row[title="long.md"]` 30s 超时（高负载）、`markdown-parser` 的 `large-mixed`、`paragraph.spec.ts`「普通段首对齐 640」、`fs_io::tests::watch_dir_rename_delivers_full_subtree`。单次红先复跑，别改判据。
- **AX 快照会按 fanout 上限截断子行列表（M296 实测，截断源写作 `fanout_cap`）**：树行多的页面上
  （实测：vault 根下 26 个目录 + 94 个文件行），根节点的子行列表会被从**末尾**截掉——现场
  `truncated: true [closed_menu, fanout_cap]`、`element_count: 299`，目录组 26 行全在、文件组列到
  字母表的 `t`（`table.md`）就断了（`var-highlight.md` 不在里面）。**截断量与根下条目数
  相关**：同一场景里加了 20 个 `big-*.md` 之后，切断点从字母表靠后前移到 `table.md`。写「某行不在 AX 里」
  这类负向断言时，完整性见证要取**被截断方向的反面**（这里是目录组：树是「目录组在前、文件组在后」，
  取文件组**首行**即证明目录组整组在快照里），不要取字母表靠后的行；正向断言若依赖靠后的行，
  要么换更靠前的目标，要么改判据形态。
- **`dblclick`：KimiCU 的四条通道造不出来，`swift + CGEvent` 那条能（M184 实测，M209 修订
  2026-09-25）**：KimiCU 现有通道实测失败的有四条：`click` 的 `count: 2`（坐标路径）、`click` 的
  `count: 2`（AX 索引路径，即 AXPress ×2）、两次独立的 `click`（两次 MCP 往返的间隔超出系统双击
  间隔）、`drag_paths` 的两条单点路径（`path_gap_ms` 取 10ms 与 0ms 两种）。现场
  `.local/missions/m184/13`～`/17`（本机，git 外）。
  **M209 修订两处**（探针脚本 `.local/probes/m209-probe/cgevent-click.swift` + harness
  `probe.mjs`，现场与 AX dump 落 `.local/acceptance/<日期>/m209-probe/`；探针脚本随后移进
  套件成为 `lib/cgevent-click.swift`，`doubleClick` 动作的驱动）：
  ① **M184 用的那条判据不成立**，不能拿它当「双击没到前端」的证据：`openFile` 对**已打开的同路径**
  会短路（`src/main.ts:380-386`——`existing !== undefined` 时只把这个标签从预览固定住、**不新建
  标签**），而单击文件树行本身就是 `open("preview")` ⇒「双击树行 → 标签数 1→2」在任何可达现场
  **恒不成立**（真双击也只把它固定住）。可用的间接判据是**固定效果**：双击之后再做一次确定的
  「预览意图打开另一文件」——被固定则新开标签（2 个），仍是预览则就地替换（1 个）。
  ② **第五条通道可用、且已接进套件**：`/usr/bin/swift` + `CGEvent` 显式设
  `kCGMouseEventClickState = 1 / 2`（两次 down/up、间隔 60ms，投到 `.cghidEventTap`）**能**造出真实
  DOM `dblclick`：同一点位的正对照（单击树行 → 标签切到该文件）与负对照（单击图片 → 遮罩不开）
  同时成立，两条独立判据都亮——树行被固定（判据①）、图片 lightbox 遮罩打开（AX 树被 `aria-modal`
  接管、放大图 `AXImage` 几何读数 1120×374、`Esc` 关得掉）。套件动作 `doubleClick`（实现
  `lib/{execute,drive}.mjs` + `lib/cgevent-click.swift`）走的就是这条；首个消费者是场景 33
  （三种引用形态各双击一次 + 三条关闭路径 + 两条 `unchangedSince`，PASS 现场
  `.local/acceptance/<日期>/33-image-lightbox/`）。**该场景于 M750 退役**——它的判据已全部下沉到
  `tests/visual/scenes/markdown-combo.spec.ts` 的 M184 组（双击打开、三条关闭路径、焦点归还的行为
  判据），真机侧保留 `doubleClick` 通道给当前使用者（`grep -l doubleClick scenarios/*.md`）。
  **用它的三条纪律**：
  - **目标窗口必须在前台且未被遮挡**：真鼠标点击落在该点最上层的那扇窗上，KimiCU 的键盘注入可以
    后台走、这条不行。`doubleClick` 拿到前台失败会**报错**（不是静默点到别处）。跑双击类场景时
    别抢前台、别让别的窗口盖住 Lumir。
  - **判据要用有区分度的形态**：「遮罩打开」这类直接判据最好用，且注意 modal 打开时 AX 树只剩模态
    子树（标签栏消失、「数图像节点 1→2」在模态作用域下恒为 1、内联那张的节点会从树里消失）。
    判据①（固定效果）是没有直接判据时的替代。
  - **「`count: 2` 出不了 dblclick」这句在 M184 的判据下测得，尚未按判据①重跑**，别当成已证结论；
    新增双击类交互请直接用 `doubleClick`。
- **`doubleClick` 的两处环境依赖**：① 它要 `/usr/bin/swift`（Xcode Command Line Tools）与辅助功能
  权限，缺了会在动作处报错；② 它读的是 mode=ax 的**窗口局部**坐标口径（KimiCU 的 mode=full 给的是
  **截图像素**，实测 1152×768 对 1200 点，两种空间混用会让点击落到别处）——口径对不上或 AX 快照
  退化成只剩菜单栏时，动作按错因分别报错，不猜。**`click` 的 `modifiers` 走同一条通道、同一套
  环境依赖与坐标口径**（M379 起共用 `windowLocalTarget` 这一份换算）。
- **修饰键点击：KimiCU 的 `click` 没有修饰键参数，套件自建一条（M379；早期表达力缺口的「`click` 动作不支持修饰键」项）**：KimiCU 的
  `click` 工具 schema 实测只有 `button` / `mouse_button` / `count` / `hold_ms`，没有 modifiers——
  因此「⌘-Click 跟随链接」这类路径在真机上原本无法触发（M144 只能把判据退到 chromium 层，
  `tests/visual/scenes/render-link.spec.ts`）。套件动作 `click` 的 `target.modifiers` 因此走
  `swift + CGEvent`（cgevent-click.swift 的 mode 6）：鼠标 down/up 两次事件带**修饰键 flags**投递，
  WebKit 的 `MouseEvent.metaKey` / `ctrlKey` / … 取自该事件的 `NSEvent.modifierFlags`，所以不必真的
  按下修饰键（刻意不投 keyDown/keyUp：脚本中途失败会留下**卡住的修饰键**）。代价与 `doubleClick`
  完全一致（见上条）：要 swift + 辅助功能权限、**会移动真实光标**、要求目标窗口在前台无遮挡，
  坐标是 `target` 的**窗口局部点**。修饰键别名：`meta`/`cmd`/`command`/`super`、`control`/`ctrl`、
  `shift`、`alt`/`option`；写错由 `--check` 挡（不认的键会退化成「无修饰键的普通点击」而场景断言
  假红）。**这条通道的效果以真机复验为准**：`shift` 系与 `cmd` 系的 DOM 语义不同（Shift 隐含符号
  那条另见上文「键盘注入通道的两类不可达」），别把 `modifiers: ["shift"]` 当作「打出大写/符号」用。
- **节点在窗口外：真实指针通道先自动滚入视口（2026-11-27，14-tabs 现场）**：修饰键点击 / `doubleClick` / `hover` / `drag` 的**节点形态**需要窗口内坐标；树 / 列表里滚出视口的行 AX 仍给节点与 bbox，但 bbox 的窗口局部 y 为负（内容坐标）——直接注入会落在窗口外（真机 14-tabs 的 `callout.md`：y=-1186.3，算出的屏幕点 y=-1134.5，窗口在 (8,40) 1200×800）。`windowLocalTarget` 现在先按 `planNodeIntoView` 用 **CGEvent 滚轮**把目标滚进视口，再按重读后的 bbox 算点：最多 6 次、每次按剩余距离重算方向与行数（单次 ≤20 行，dy 正 = 上滚），滚轮点取目标横向中心 + 窗口上/下部可滚区；每次滚动落一条证据 note。判据是**点击点（bbox 中心）落在安全带内**，不是「bbox 在窗口矩形内」：标题栏（42pt）与 modeline（25pt）会盖住窗口上下缘，bbox 在窗口内但中心被 chrome 压住时点击打不到目标（2026-11-27 r4 现场：`callout.md` 中心 0.5 落在标题栏、`plain.md` 中心 786 落在 modeline，标签都没开出来）。安全带 = `[44, 高-27]`，只对本 app 的固定 chrome 高度成立，改布局时同步这两个缺省值。用滚轮而不是 KimiCU scroll 的原因见上文「滚动条」条（本 app 的树滚动区与 CM `.cm-scroller` 都不是它的可滚对象）。6 次仍出不来按步报错，错误带 bbox 与窗口矩形——不静默、不无限重试。`{x,y}` / 锚点形态不滚（点由场景作者负责）。
- **拖拽：KimiCU 的 `drag` 工具在 WKWebView 里造不出 DOM 拖拽（M228 实测）**：正文拖选与
  `dblclick` 属同一类注入边界。套件动作 `drag` 因此走 doubleClick 同一条 `swift + CGEvent` 通道
  （mode 5：down → 24 步插值 dragged → up），前台纪律与坐标口径与 `doubleClick` 完全相同
  （会移动真实光标、目标窗口必须前台未被遮挡）。原生 range 直接按带 bbox 的 AXSlider 节点拖拽。
  **通道选型的边界（M536 定案）**：这条 CGEvent 拖拽序列（`lib/cgevent-click.swift` 的 mode 5）
  只对**原生滑块 / 文件树拖放 / 1px 抖动点击**这类 DOM 控件目标成立，**在 CM 编辑器正文上造不出
  任何文本选区**（裸拖 / 前置 hover / 段内短拖三变体 3/3 全败；带修饰 flag 的点击——mode 6——
  也不延拓选区）。编辑器侧需要选区只用**双击族**（`do: doubleClick`）或键盘 chord（`⌘A` 在本机
  不可行，见上文「键盘注入通道的两类不可达」）。**构造完选区 MUST 配一条正观测断言**：选中的内容
  要在 `AXTextArea.value` 里显露为源码（如 `editor: { has: '/A{30,}/' }`，场景 160 现用此形态）——
  只断言「选区后果不在场」这类负向判据在空选区上恒真，手势落空照样绿。通道限制见本节上文
  「KimiCU 注入通道的已知丢弃与硬边界」。**只读静态文本的选区**（transcript
  消息体）仍走 `drag` 的 `{x,y}` 形态——M423 的对照证明它在**非编辑器**的文本上造得出真实选区
  并触发 DOM `selectionchange`（上文动作表的 `drag` 条），与这里否掉的是两回事。
- **harness transcript 的恢复渲染有一条判据盲区（M368 登记）**：`harness-panel.ts` 恢复路径对
  「正文为空的 assistant 记录」的跳过（旧快照防御）在真机上**造不出被验的形状**——core 侧 M367
  起不再落这类面板消息，套件 fixtures 里也没有「纯工具轮」（每条带工具调用的响应都带正文）。
  场景 96 判的是它的后果面（消息数 = assistant 记录数 + 用户消息、正文与工具行都在场；产不出
  形状时那几条断言只能守回归）；「该不该渲染这条记录」的判据本体在
  `tests/unit/harness-restore.test.ts` 的 `restoredAssistantText`。**MUST NOT** 把 96 的 PASS
  读成「旧快照防御已在真机验过」。
- **同一 vault 的两种路径拼写 = 两个 harness 会话（M312/M164 现场，M368 复核）**：harness 会话
  以 vault 根路径**字符串**为键，而启动恢复用配置里的 `last_vault`（套件的 `writeConfig` 原样写
  `$vault`，即 `/tmp/...`）、注册表里存的是 `realpath` 后的路径（`/private/tmp/...`，
  `app.mjs` 的 `writeRegistryEntry` 与 Rust 的 `reconcile_vault` 都会 canonicalize）。因此
  「切走再切回后看到自己的对话」这一类判据（场景 96）必须让两次打开**同源**：都走 ⌘O 的注册表行；
  混用启动恢复与注册表路径会得到一个**新的空会话**（如实，不是渲染缺陷）。
- **harness 上下文 chip 的「即时刷新」在真机有看守节拍（M370 登记）**：chip 随文档打开/标签
  切换的刷新走面板内的**会话身份看守**（attach 期间每 400ms 比一次活跃会话引用，变了才重取）——
  断言这类判据前先 `settle`（连续两次 AX 快照一致），刷新拍会落进 settle 的等待窗；直接连读
  容易抢到刷新前半截状态。场景 98 是首个消费者（正反双判 + 反向一步）。
- **真机套件的 hover 动词（M443 补齐）**：此前套件没有 hover 动作，hover 类交互在真机层只能判负向
  （「文案默认不在 AX 树里」），显隐正观测整个落在 chromium 视觉层。M443 补了 `do: hover`
  （通道 = 已验证的 `cgevent-click.swift` mode 0 只投 `mouseMoved`；落点支持 `anchor` 锚点形态，
  给「在 AX 树里有节点但没有 bbox」的目标用），场景 87 的警示浮层正观测与 131/132/133 的气泡断言
  因此回到真机层。**边界如实登记**：
  - **前台是硬前提，拿不到按「环境项」报 INVALID**（不产出一条像产品缺陷的 FAIL）：真鼠标事件落在
    该点最上层的那扇窗上。AXRaise **无法**把后台 app 抢到前台（M135 r2 实测，且 tower 纪律明令
    不抢焦点），因此**用户正用别的 app 时 hover 类步骤跑不了**——动作此时抛 `InfraError`，整场标
    INVALID、退出码 2（本次读数不算数，把前台让给 Lumir 后复跑）。
    **两次探针实测**（M443，本机前台被 Google Chrome 占着）：① `mouseMoved` 经 `CGEventPostToPid`
    只投目标进程（不移动光标、不碰前台）→ 气泡不翻出，判据不成立；② HID 路径（真鼠标移动）→ 事件
    被前台窗口吃掉，同样不翻出。⇒ 除「让目标窗口在前台」外没有别的可靠投递路径，`postToPid` 变体
    已随探针结论删除（不留没有消费者的通道）。
  - **先 park 再移**：`mouseenter` 只在 hover 目标变化时触发，光标恰好已在目标上时单次移动不产生
    事件——动作固定先 park 到窗口左上角内侧再移到目标。
  - **折行会让 AX dump 多出一个空白**：气泡这类必然折行的长文案断言要写成 `\s*` 容忍的正则（写死
    逐字串会随折行位置随机假红），见场景 131 的「断言口径」。
  - 会移动真实光标（park + 目标两点）；目标窗口被遮挡时按上一类报错，不静默。
- **停止即时性的真机断言是「时长上界」，不是绝对时延（M374 登记）**：场景 104 用
  `chunk_delay_ms: 8000` 把停止动作钉在片间隔里，`waitFor has 已停止 + not 正在生成回复…,
  timeoutMs: 3000` 作上界——新实现（chunk_gap 25ms 小步轮询 + SSE 读循环 100ms 超时轮询）
  亚秒级成立，旧实现必超上界（区分度自证）。上界给真机调度抖动留裕量，实测时延以 waitFor
  日志的「用时 Nms」为准。真 provider 侧静默窗口（思考期零事件）的同族修复不在真机层的
  可造窗口内（mock 的 `delay_ms` 是「响应尚未开始」窗口、不可中断是合同本身），由单测
  `sse_abort_during_silence_returns_promptly` 钉住。
- **HTML5 DnD 的产品侧根因与判读症状（M537 定案，2026-10-16）**：Tauri v2 默认开启的 OS 级文件
  拖放处理器会吞掉页内 HTML5 拖的全部落点事件（wry 0.55.1 的 `WryWebView` 覆写
  `NSDraggingDestination`，handler 恒真时返回 `NSDragOperation::Copy` 且不调 super）——症状 =
  **拖影照常 + 光标旁绿色加号 + 落点行无任何状态 + 松手不落盘**；`dragstart` 不受影响，所以
  「拖得起来但落了没反应」这个签名是产品缺陷，不是套件通道问题。修复 =
  `src-tauri/tauri.conf.json` 窗口配置（`app.windows[0]`）的 `dragDropEnabled: false`（M537
  裁决；产品当前无任何 OS 文件拖入消费者）。修复后本套件 `drag`（swift + CGEvent mode 5）
  即可完整驱动 HTML5 拖——场景 159 修复后复跑全 PASS（五条拖拽全落盘，现场
  `.local/acceptance/2026-10-16/159-filetree-drag-move/`）。**将来若重开该开关**（如
  Finder 拖文件入 vault），先解决同一 wry 上游洞，否则「拖了没落盘」的失败都是它，不是产品回归。
  另注：纯 Playwright/CDP 鼠标在 Chromium 里起不了 HTML5 拖（M537 探针
  `.local/probes/m537-probe/`）——那是 chromium 侧测试的边界，与本套件的真鼠标通道无关。
- **场景维护权归实现者**：新功能 mission 的 tasks 必须带「新增/更新验收场景」一项（裁决点 3）。

## 覆盖表 COVERAGE.md

`scripts/acceptance/COVERAGE.md` 是全部场景的清单与 `item` 编号映射（一项一行，行内列出该项下所有
场景 id、标题与 `tier`）。它是**生成物**，唯一真源是 `scenarios/*.md` 的 front-matter（`id` / `item` /
`title` / `tier`）——不要手改，也 **MUST NOT** 另建手维护的场景注册表：

```bash
node scripts/acceptance/coverage.mjs           # 生成 / 更新 COVERAGE.md
node scripts/acceptance/coverage.mjs --check   # 只校验（生成一致性 + 结构不变量）
```

判据（任一命中即 FAIL，反向测试见 `coverage.test.mjs` 与 `lib/batches.test.mjs`）：场景缺 `id` / `item` /
`title` / `tier`；`id` 重复或不是文件名字符面；`item` 不是正整数或 `8.12` 形态；`tier` 不在闭集合
`core` / `full` / `bundle` / `evidence`，或与 `requires: bundle` 不一致；覆盖表里同一 `item` 出现两行；
漏场景 / 多出场景目录里不存在的 id；覆盖表的 tier 列缺失 / 与场景数不齐 / 取值越出闭集合；
`COVERAGE.md` 与场景 front-matter 不一致（新增、改名、删场景后忘了重新生成）。
`--check` 挂在 `scripts/docs-check.sh`（本地 `gate.sh quick` + CI 的 docs-check.yml）与
`node scripts/acceptance/run.mjs --check` 上，两处调同一份实现；两条命令都会打印各档条数，档位声明
写错时先看那一行。

`item` 是**分组键**，不是场景级唯一键：同一验收项拆成多个场景（如 item 7 = 三条恢复路径）合法，
`run.mjs 7` 靠它选中该项下全部场景；「一项一行」只约束表本身。`tier` 是**批次键**（见上文「批次」节），
同一 item 下的场景可以分属不同档，故 tier 列按场景逐个对齐（顺序与 id 列一致）。覆盖表是场景清单、
不是验收结论——真实 PASS 证据在 `.local/acceptance/<批次>/`（git 外），未收口的行为限制与待 dogfood 项在
`docs/backlog.md`「待真机验收」节。

### 首启验收的 vault-open 桥（dev-only）

`vaultOpenPath` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_VAULT_OPEN=1`，
`vite.config.ts` 在 `LUMIR_ACCEPTANCE_PORT` 同时在场时注入 inline flag 与
`scripts/acceptance/driver/vault-open-driver.mjs`，并把 `/__lumir-acceptance-vault-open/*` 挂到
本机 dev server。页面侧桥只在 `import.meta.env.DEV` **且** inline flag 同时成立时安装；普通
1420 dev 不带 env、端点不存在，`pnpm build` 不经过 `configureServer`、`apply:"serve"` 保证
`dist/` 零桥接标识。桥内部是 `switchToVault`（`loadUserVault → vaultOpenPath → applyVault`），
不是只调 `vault_open_path` IPC；不重启 / 不 reload，因此保留首启判定。

### 编辑参照模型 witness（M832，场景 260）

场景 `260-editing-oracle-nov18` 只跑两条**固定 seed 固化的最短 witness**（marker 导航原子步；连续空列表
Enter + ⌘S 保存），期望值来自 `tests/unit/editing-oracle-model.ts` 的独立模型——MUST NOT 从生产
`listHiddenRangeAt` / 编辑命令反推。落盘终态用上面新增的 `file.exact` 整篇比较；`editor.*` 只做行为锚点，
因为 **AX 里的编辑器文本是渲染后文本，不是 raw doc oracle**（marker widget 显示为 `1.` / `–`）。

- 随机序列只在 Node / 浏览器层跑；真机不跑随机键序列（marker widget 接管后 `do:type` 不能可靠重定位）。
- **native WKWebView IME 不可达**：既有通道探针（M461 / M529）已逐条证明 KimiCU / System Events /
  CGEvent / TISSelectInputSource 都直落 `insertText`，进不了 TSM。报告里该边界单列
  `NATIVE_IME_UNREACHED`，**不并入 PASS**；也不拿合成 CompositionEvent 替代真机判定。按变更面
  选组的人工探索矩阵见下节场景 262。
- 浏览器层（`tests/visual/scenes/editing-oracle.spec.ts`）的 CDP IME 只证明 Chromium 引擎序；
  WebKit project 跳过该用例，WKWebView 原生候选窗仍归人肉 dogfood。

### 原生 IME 人工探索矩阵（M846，场景 262）

`262-native-ime-exploration`（`tier: evidence`）覆盖 0.13.0 CM composer 的原生 IME 人工探索面。
它的自动段只建「两行探针 + composer 可聚焦」的现场并做正观测，因此：

- **`run.mjs 262` 的 PASS 只表示前置现场成立，不是 native IME 判定**，不得写进「IME 已验」。
  原生 TSM / 候选窗 / marked text 仍受上一条通道边界约束，报告里单列 `NATIVE_IME_UNREACHED`。
- 人工矩阵按变更面选组（G1 候选窗与数字 / 空格 / 鼠标选择、G2 组合删除与 Esc / Enter、G3 行首尾 /
  软折行 / 空行 / 附件附近、G4 组合中切焦点、G5 撤销 / 重做、G6 组合中粘贴；G0 是共享前置）。
  **不要求每次全跑**：选组表与每组的前置正观测 / 操作 / 预期 / FAIL 签名以场景正文为唯一真源，
  这里不复刻。
- 人工结论只落 `.local/acceptance/<日期>-ime-matrix/ledger.md`（git 外），四态
  `NATIVE_IME_PASS` / `NATIVE_IME_FAIL` / `NATIVE_IME_BLOCKED` / `NATIVE_IME_NOT_RUN`；未选中的
  组记 `NOT_RUN`，自动段 PASS 不得转写为其中任何一态。
- 前置不成立（候选窗不出现、输入法未切换、焦点不在 composer、inline widget 附件未建立）记 `BLOCKED`，
  不记产品 FAIL；看到 FAIL 签名后不得再降级成 `BLOCKED`。失败保留现场（不重跑、不退出 app、
  不切走输入法）的口径见场景正文「失败保留现场」节。

### 本地桩端点：Anthropic Messages（change add-harness-anthropic-messages-dec08，场景 915）

`scripts/acceptance/stubs/anthropic-stub.mjs` 是合成的 Anthropic Messages 兼容桩（不需要 Key、只监听 127.0.0.1）：按官方文档规则
**校验请求**（tool_result 在前、思考块逐字节回带、末条为 user、无本地字段泄漏、必带 `x-api-key` 与 `anthropic-version`），
违规回 400，所以场景里「终答出现」就是客户端发送体合法的正观测。套件**不托管**它——跑场景 915 前先起：
`node scripts/acceptance/stubs/anthropic-stub.mjs`（缺省端口 4631，避开 `LUMIR_ACCEPTANCE_PORT`；`--port` / 环境变量 `LUMIR_ANTHROPIC_STUB_PORT` 可改，但场景 915 的 `base_url` 写死端口、改端口须同步改场景；可加 `--log <jsonl>` 记录收到的请求体、`--no-key`）。
**前置不成立会被 runner 挡住**：`config.harness.rawProviders.<id>.base_url` 指向 loopback 而端口未监听时，该场在起 app 之前判 INVALID（退出码 2，不落到 40s 超时的假 FAIL），提示给端点并指向本节；runner 的提示不写死任何桩的启动命令（换 provider 时那句话就会错）。
**跨场景状态由 runner 复位（2026-12-10）**：桩进程被场景 / 跑批复用，它的进程级状态（缓存写读数、
STUB-OVERLOAD 计数）会串到下一场——915 的「缓存写读数非零」曾因此读到上一场留下的前缀。runner 在
场景起 app 之前先 `GET /__stub` 确认身份（回 `{ "stub": "anthropic-stub" }`）再 `POST /__reset` 复位；
不是桩的端口不做任何写入；身份必须与桩导出的 `STUB_ID`（`anthropic-stub`）逐字相等，不是任意自报 `stub` 字段都放行。两次请求**各带一个** 500ms 超时（不是合计 500ms）。失败 / 跳过不判红，但 runner 会把一行 `STUB-RESET 跳过：… / 失败：…` 写进 run.log（证据可当场区分「复位没跑」与产品回归）。手动重启仍然可以，但不再是判据前提。
思考块签名按**块身份**取固定值（STUB-THINK-A → `SIG-STUB-A==`），不随桩进程服务过几次 run 漂移，
场景因此可以逐字断言它。桩自身的规则由
`node --test scripts/acceptance/stubs/anthropic-stub.test.mjs` 钉死（挂在 `check-suite.sh` 里，每条违规 ⇒ 400 即反向必红）。
桩只证明「客户端按文档规则发请求」，**不证明**真实端点接受——那归真实端点冒烟（需要 Alex 提供 Key，见该 change 的 tasks §8）。

## 加一个场景

1. 需要新文档就加 `fixtures/<名>.md`（短文档，标题行当 `marker`）。
2. 在 `scenarios/` 建 `<项号>-<短名>.md`，front-matter 里写清 `item` / `tier` / `fixtures` / `open`。
   `tier` 必填且取值在闭集合内——新场景默认 `full`（进全量批）；只有「判据本体只能在真机观测且
   频次高 / 丢数据风险高」才标 `core`，`requires: bundle` 的通知点击链路标 `bundle`（两者必须同时写），
   只产出截图 / 读数供抽审的标 `evidence`。拿不准就写 `full`：分层宁可保守，默认全量不能被静默收窄。
3. 断言优先选**稳定子串**（文案单一来源是 `文案-Copy.md`）与**磁盘事实**（sha256/mtime），少依赖
   toast 停留时长。
4. **判据串不得出现在 fixture 正文里**（M669，场景 224 的教训）：`ax.has` / `ax.not` 在 AX 树
   **文本**上匹配，而渲染出来的正文（`AXStaticText` / 编辑器 value）与控件节点同在一棵树里。
   fixture 正文里写「回到底部钮此时已经浮现」这种人话，会让 `ax: { not: "回到底部" }` **恒红**、
   让 `ax: { has: "回到底部" }` **恒绿**（产品行为完全正确也照旧判错）。两条防线一起用：
   正文里不写判据串（措辞换成「浮钮」这类非判据词），且**界面控件的在场性一律用 `node` 断言**
   （`findNode` 口径：正文里的字不是节点）。正文的**内容标记**（如场景 224 的 `SLK-07`）不在此
   列——它们正是「内容到了」的判据，本来就该在正文里。
5. `node scripts/acceptance/coverage.mjs` 重新生成覆盖表，再 `node scripts/acceptance/run.mjs --check`
   过静态校验（含「步骤表写在 front-matter 内」与覆盖表一致性两条结构校验），最后
   `node scripts/acceptance/run.mjs <id>` 跑通（FAIL 为零，失败项如实记录不硬凑）。

## 改套件实现时的自测

动过 `lib/` 的 loader / 静态校验 / 断言判定，或 `build-bundle.mjs` 的构建 / 签名 / 产物判据之后，跑统一契约
检查（quick 与 docs CI 也调同一入口）：

```bash
bash scripts/acceptance/check-suite.sh
```

它依次覆盖 JS 语法、全部场景静态校验、覆盖表一致性，以及清单内的 `node:test` 自测：
`lib/execute.test.mjs`、`lib/app.test.mjs`、`lib/cu.test.mjs`、`lib/drive.test.mjs`、
`lib/evidence.test.mjs`、`lib/batches.test.mjs`、`build-bundle.test.mjs`、`coverage.test.mjs`
（清单的真源是 `check-suite.sh` 本身，这里不抄组数——抄一次漂一次）。需要单文件迭代时仍可直接
`node --test <文件>`。

纯 `node:test`、零新增依赖、不起真机（file 类断言与零断言兜底都不读 app / computer use 能力，ctx 桩化即可）。
`execute.test.mjs` 钉的是这一层最容易重犯的**静默**缺陷——「步骤表写在闭合 `---` 之外 ⇒ 整表
被丢弃、零断言判绿」「一条 `file` 断言只判优先级最高的键 ⇒ 多写的键静默失效（README 要求的
`unchangedSince` + `mtimeUnchangedSince` 成对写法正好命中）」「裸串里写正则转义 ⇒ 按子串永远
命中 0 次」（M556，逐字段覆盖 `matcher()` 的判据面，另有一条反向用例钉住 `/…/` 形态与
`target.name` 这类裸正则源字段不误伤），M669 的 `node` 断言（用「正文里有判据串、节点
不在场」与「节点在场」两份 AX dump 证明正反两向都翻面——判据对「节点在不在」有区分度，而不是
恒红 / 恒绿），以及 M678 的焦点手势（焦点读数按**节点身份**区分编辑器与 composer：「焦点留在
composer」「只剩 AXWebArea 焦点」两份坏态必须判失败；「编辑器有焦点但没有 key window」也必须判
失败，`focusedWindow` 为 `false` / `unknown` / **缺失 reader** 三种形态都不得通过；落点换算的
截图像素→Quartz 两段与「无编辑器 / 快照退化」两条边界；重试循环在坏态下耗尽后抛 InfraError、
修好的第二次单击才结束；`parseKeyWindowState` 的 true / false / unknown 三态分开、unknown 不归一
成 false）。
`app.test.mjs`（M619 / M622）钉
游离实例的三条归属（本次 pid / 同路径第二份副本 / pid 未知时的路径回退）与 bundle 身份门（产物 =
产品 id、产物 = 别的 id 都必须红）。`evidence.test.mjs`（M745）钉证据索引头部的三态计数：
INVALID（本次运行无效）不得并进 FAIL——拿一份「2 PASS / 1 FAIL / 1 INVALID」的输入，头部必须写
`FAIL 1`（旧口径 `status !== "PASS"` 在这份输入上写 `FAIL 2`），跨 run 合并后的累计行同样三态；
INVALID 为 0 时整项省略（既有小样本头部逐字不变）。`cu.test.mjs`（M751）钉 `get_app_state` 的取树
口径：KimiCU 新版缺省回增量 diff，`CuClient.state` 每次请求都必须带 `disable_diff: true`——用例
读的是实际写到 MCP stdio 上的 `tools/call` 帧（假 server 把 `name` / `arguments` 原样回显），
最小调用、`window_id` / `ax_filter` 的条件写入、「连续三次读取每次都是全树」三面逐字段
`deepEqual`（漏字段、多写、改名都红；第二、三次只回空 diff 正是要拦的形态），另有一条源码扫描
钉住 `get_app_state` 只有 `CuClient.state` 一个发出点——新开调用点会绕过这条口径。
`lib/batches.test.mjs`（M749 / M758）钉批次与筛选词这两层的静默失效。批次侧（M749）：
`--batch` 的取值被当成 id 前缀（批次实际只跑 0 条或跑成全量）、`tier` 拼错 / 漏写让场景悄悄退出
所属批次——用 5 条合成场景逐档筛一遍（`full` 必须一条不少），再用真实场景全集对账「每个场景
恰好一个档、四档都非空、bundle 批与 `requires: bundle` 逐条相同」。筛选词侧（M758）：三级优先级
`MATCH_KINDS` 的顺序本身有断言；逐条构造旧口径（并集）会判红的输入——`13` 必须只选 13-toc（真仓
对账里 13x 组一条都不得被选中）、`47` / `230` 拆分组必须照旧选全组、精确 id 压过 item 与前缀、
无命中（含空串 / 纯空白）不得放大成前缀或全量、混合词取并集且按场景顺序去重、`--batch` 只做交集
不改解析级（`--batch core 13` 必须是空的 + `outOfBatch`，不能退回前缀在批内凑数）。
`lib/drive.test.mjs`（M759）钉 `settle()` 的比较口径：正文相同、`AX snapshot_id` /
`screenshot_id` 每次读都变 ⇒ 必须快速稳定（改前必红：整份原文比较永不成立、15s 超时）；任一
节点行、`element_count`、`truncated` 变化 ⇒ 仍判未稳定（证明剥的是快照产物 id，不是正文）；
正文恒定但没有 `AXTextArea` ⇒ 编辑器门不放宽；返回的仍是原始快照（证据 dump / `ax.has` 看
原文）。`settleEditorless` 的同类正反用例与动作级接线在 `execute.test.mjs`。
`build-bundle.test.mjs` 钉构建命令带 `--features acceptance-bundle`、整包 ad-hoc 签名、`lsregister -f` 登记，
产物形状判据（K4）对「shell 包装 / 无隔离入口 / 残留 `lumir-bin` / Identifier 不符 / Info.plist 未绑定」各自必红，
另做 K1 / K2 的源码级检查（token 字面量只在 feature 专属的 `enter()` 里、release 带开关即 `compile_error!`）。
判据本体 `assertBundleExecutable` 在 `lib/app.mjs`，构建装后自检与拉起前置门共用一份（REVIEW.md「同一语义两处真源」条）。
隔离入口本身的 fail-closed 分支由 `cargo test` 的 `acceptance_isolation::tests` 覆盖。
上述自测经 `check-suite.sh` 进入 quick 与 docs CI；
`scripts/migrate-harness-sessions.test.mjs` 仍是单独手跑的迁移脚本测试，不在本入口内。
