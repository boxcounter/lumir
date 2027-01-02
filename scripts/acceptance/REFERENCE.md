# 真机验收边界参考

先读[运行手册](README.md)。以下均以宿主许可、固定测试身份和现场安全为前提；不能用独立工具、系统级输入或调整环境绕过拒绝。

[预检](#预检与暂停) · [环境](#环境与窗口) · [投递](#输入投递细则) · [通知](#打包与通知) · [配置](#配置与预置) · [路径](#写入路径闸门) · [动作](#动作边界) · [断言](#断言边界) · [证据](#证据与人工步骤) · [探针](#专项探针) · [本地桩](#本地桩与脚本任务)

## 预检与暂停

### 开工预检：哪些程序还没批（`preflight-human-steps.mjs`）

应用访问授权由当前 harness 记账，按什么算程序身份（包标识、路径或别的）见其附录（[docs/process/harness/](../../docs/process/harness/)）。按路径算身份时，worktree 里新构建的程序每次都是新身份。预检只读授权记录，列出本次要操作的每个程序的状态，不替人批，也不发起申请。

```bash
node scripts/acceptance/preflight-human-steps.mjs --tasks openspec/changes/<change>/tasks.md
node scripts/acceptance/preflight-human-steps.mjs --target .local/acceptance/test-build/Lumir.app --label 验收测试版
```

目标来自 `--target`，或 tasks.md「人工步骤」段里的 `程序：<路径>` 与任务行里的 `LUMIR_ACCEPTANCE_BUNDLE=<路径>`。每个目标一行状态：

| 状态 | 含义 | 下一步 |
|---|---|---|
| 总是允许 / 本会话允许 | 已批 | 无 |
| 仅某会话 | 只在某个会话批过；脚本分不清是不是当前会话 | 换会话即失效：当场重批，或改用已批身份 |
| 未批 | 没有任何批准记录 | 开工即申请（Alex 在场时） |
| 未知 | 当前 harness 没有适配，或授权记录读不懂 | 按需人工确认；绝不当成已批 |
| 已拒绝 | 被永久拒绝 | 不申请，报给 Alex |

末两行机器可读：`PREFLIGHT HUMAN …`（要人做的项）与 `PREFLIGHT RESULT 已批 a · 仅某会话 b · 未批 c · 未知 d`。退出码：0 全部已批且「人工步骤」段无未完成项；3 有需要人的项（不是失败）；2 参数或环境错误。

边界：只看 harness 的应用访问授权；系统级授权（通知权限、控制 Finder）看不到，写进「人工步骤」段。没声明的程序脚本不会知道。读授权记录是适配层的事（`drivers/<harness>/consent.mjs`，经 `drivers/index.mjs` 注册），主干只认 `lib/consent-port.mjs` 的形状；各 harness 读哪个文件、按什么规则算身份见 [docs/process/harness/](../../docs/process/harness/)。

### 独立场景拆批（仅已获准使用独立外部驱动的环境）

`node scripts/acceptance/run.mjs --split-independent --list …` 先预览所选场景的执行组，不建锁、不开应用。
`--split-independent` 是编排方对所选场景可独立执行的明确声明。执行时去掉 `--list`，只有确需独占且已获准的任务再由 agent 传 `--pause-installed`。
必须有可核实的驱动身份，只支持 `--lane all`，不保留实例；禁止在受限的会话宿主中用它替代应用授权。
已验证且可后台完成的组先执行，不向该组转交暂停请求；首次对照的两半在后一组走原计划。每一组均重新核验资格。
任一组产品失败保留退出码 1；基建失败或执行中断为 2，不继续投入同一桌面，列明剩余工作，已产生的证据不丢弃。
若无共同前提（如无有效驱动、权限或版本不一致），停止这条桌面链路，非桌面工作继续。

### 安装版显式暂停

只有已获准且具备能力的独立外部驱动能用；转接驱动不能操作日常版。先执行[无人值守选路](README.md#单机无人值守验收)，不得以任意现场手动代退代替守卫。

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

菜单使用按 pid 的 `lib/ax-menu.swift`，须有辅助功能许可；不能按应用名操作。

## 环境与窗口

### 跑批独占锁

默认合成 vault 下，所有真跑批共享 `/tmp/lumir-acceptance-rmachine.lock`。静态检查与列举不持锁。

| 情形 | 行为 |
|---|---|
| 建锁 | `mkdir /tmp/lumir-acceptance-rmachine.lock`（原子；`EEXIST` = 已被占），随后写入 `pid` / `startedAt` / `cwd` 三个文件 |
| 锁在、pid 存活 | **拒绝启动**：持有人信息（pid / 启动时间 / cwd）走 stderr，退出码 2（并入「运行失败」） |
| 锁在、pid 已死 | 视为崩溃残留：打印被回收的持有人后删掉重建，本次照常跑 |
| 锁在、读不到 pid | 拒绝启动并提示「确认无人在跑后 `rm -rf`」——不贸然接管（宁可挡住，也不冒双跑风险） |
| 释放 | 正常结束 / 断言失败 / 异常 / `SIGINT` / `SIGTERM` / `process.exit` 兜底，全覆盖；删锁幂等，且只在锁里记的还是自己 pid 时删 |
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

锁只守 runner 的执行窗口；中断或 `--keep-app` 后实例可能仍在。下次前台运行先按[归属判据](README.md#被挡住的非在途实例可代为正常退出)处理，不用信号补刀。

### 隔离与磁盘

每场开始前重置隔离配置下的 recovery、注册表（含旧目录）、会话和窗口状态。两处合成 vault 都会清空全部条目，包括非 Markdown 文件、隐藏文件和子目录，再铺 fixture。`assertVaultPathAllowed` 要求真实路径严格位于系统临时根或仓库 `.local/acceptance` **之下**，不能是根、相对路径或彼此相同；只用套件自有目录。所有 fixture 必须在启动前落盘，不能依赖上次残留。

每工作树同时至多一份 cargo target，不跨树共享。自定义 target 需证明本轮确实重编译；只清理确认属于本任务且不再需要的产物。验收 dev server 不与日常 1420 争用，改 watch 忽略规则后核实其他工作树与本地证据写入不会触发整页重载。

**磁盘水位绕过**：`LUMIR_ACCEPTANCE_ALLOW_LOW_DISK=1` 可越过 2G 阈值，**只在 target 已热、本次不会
触发 Rust 重编**（实际磁盘需求仅几 MB）时使用；绕过会写进 run.log 留痕，不静默。

### 焦点与几何

前台不等于 key window。仅前台跑道并获准时，按 pid 核对前台、主窗及编辑器焦点。`focusWindow click: true` 点击内容区，禁止点标题栏激活。`readKeyWindowState` 的 false、unknown 或缺 reader 都不能放行。焦点未取得要看步骤证据，不替换成绕过键位链路的文本注入。

窗口配置从 `tauri.conf.json` 展开，不能只写宽高丢失 overlay。就绪后复核 webview 铺满；预置标签先等恢复终态而非 vault-ready，再钉尺寸。首启尺寸 / 存档恢复本身是判据的场景不钉，新增 `NO_PIN_WINDOW_SCENARIOS` 豁免须给理由。AXSize 瞬时错误最多尝试 3 次，间隔 400ms。无有效回读记 INVALID；窗口管理器钳位则按实际尺寸判并留证，不能跳过 resize。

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

## 输入投递细则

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

`node scripts/acceptance/capability-probe.mjs` 默认只测后台；`--modes both` 还需前台独占许可。按驱动、投递方式、能力类跑一个最小实验，写出 `capabilities/<驱动>.json`：每格 `available` / `unavailable` 加一句实测依据，并记录驱动名、工具版本与探针时间。清单**只能由探针产出**，不手改。判据：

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

- 计划里含**前台跑道**：照旧拒跑，处置按[运行手册](README.md)的代退和暂停规则，口径不变。
- 计划里只含**后台跑道**（含能力探针）：放行。这不是绕过开关，是同一份判据的输入变了。
- 「不碰外来实例」靠结构保证而不是约定：驱动客户端（`lib/cu.mjs` 的 `restrictTo`）在后台跑道里只放行本次套件起的实例 pid，对别的 pid 拒发并判 INVALID；外来实例的 pid 与二进制路径写进 `run.log`（探针写 `capability-probe.log`），跑前跑后各核对一次它仍存活、pid 与路径不变；**不读取外来实例的界面内容**（它可能挂着真实 vault）。
### 双条件对照

后台跑道的场景，**首次**（工具版本或场景文件变了也算首次）须在后台与前台各跑一次：读数（终态 + 逐条断言成败）一致才记入台账 `capabilities/<驱动>.lane-ledger.json`，此后只跑后台；不一致说明清单对该场景用到的能力判断过宽，场景自动降回前台，报告点名差异。处理办法是补一个更细的探针实验，不在场景里打例外。对照里的后台那次证据目录带 `@bg` 后缀。

### 驱动接口

驱动只负责「按指定方式投递」与「如实报告是否生效」，不替调度层抢前台。套件对驱动的调用在后台跑道里带 `delivery: "background"`；驱动回执带 `delivery` 与 `verified`（驱动自己验过落地为 true，只能报「已发送」为 false）。前台投递由调度层负责：先 `tryForeground`，再调驱动。各驱动自己的翻译细节与已知边界见 `scripts/acceptance/drivers/<驱动>/README.md`。

- **驱动侧的能力边界（换驱动时会变，别当产品缺陷追）**：套件只认「一个 stdio JSON-RPC 的 MCP server，
  暴露 8 个工具」这个能力端口；具体 harness 的驱动实现各自有边界，**不在主干里逐条列**——每条写在
  那个驱动自己的 README 里（`scripts/acceptance/drivers/<harness>/README.md` 的「已知边界」节）。
  三条判读纪律对所有驱动成立：① 驱动没实现的形态一律**如实报错**，不回退成空树 / 空 diff / `ok:true`
  （REVIEW.md「读不到当成空」条同族）；② 驱动**不伪造稳定**——能力侧读数本身不稳定时 `settle`
  会如实不成立；③ 场景断言不因驱动边界放宽，边界归边界、断言归断言。
  本仓提供的驱动实现见 [scripts/acceptance/drivers/](../../scripts/acceptance/drivers/)。

## 打包与通知

只用[固定测试身份和主仓已批路径](README.md#实例-flavour)。构建后须 stage 并核指纹；不得直接运行工作树产物。通知按 bundle id 路由，开发版点击不能证明投递。

构建脚本做这几件事：`tauri build --debug --bundles app --features acceptance-bundle,acceptance-tap-probe --config '{"identifier":"com.lumir.app.acceptance"}'`
（`acceptance-tap-probe` 是「模拟 tap」探针，见下文「模拟点击探针」小节：生产构建不带它，漏了它只有用到
模拟 tap 的场景会判 INVALID，其余场景一字不变）
（构建期覆盖 identifier，`src-tauri/tauri.conf.json` 本体一字不动；`beforeBuildCommand` 会先跑
`pnpm build`；本次 id 同时以 `LUMIR_ACCEPTANCE_BUNDLE_ID` 传给 cargo，二进制只认这个 id）、整包 ad-hoc
签名（`codesign --force --sign - <…/Lumir.app>`）、`lsregister -f <…/Lumir.app>` 登记 LaunchServices、回读产物
Info.plist 校验 id，最后核产物形状（主程序是含隔离入口的 Mach-O、无 `lumir-bin`、`codesign -dv` 的
`Identifier` 等于本次 id 且 Info.plist 已绑定）。
**登记的副作用是持久的**：`lsregister -f` 把这份 `.app` 的路径写进本机 LaunchServices 数据库，进程退出、
跑批结束都不会撤销——之后按验收 id 发来的点击、`open -b com.lumir.app.acceptance` 都可能解析到这份产物
（产物还在磁盘上时会被拉起）；worktree 删掉后则留下一条指向不存在路径的死记录。套件收尾的
`lsregister -u` 只撤销**本次跑批启动过的那份路径**，构建了但没跑套件、或换了
`CARGO_TARGET_DIR` 的产物不在其内。手动清理：`lsregister -u <…/Lumir.app>` 按路径撤销一份（`lsregister` 的完整路径见
`build-bundle.mjs` 的 `LSREGISTER`）；核对残留用 `lsregister -dump | grep -B2 -A8 com.lumir.app.acceptance` 看还有哪些 `path:`。
删 worktree 前先对其中的验收 `.app` 跑一次 `-u`。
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
静态前置门（`lib/app.mjs` 的 `assertBundleIsolation`）在**任何一次拉起之前**跑：核
`CFBundleExecutable` 是含隔离入口标记（token 字面量）的 Mach-O、无残留 `lumir-bin`、token 等于本次 run 的 `envHome()`。不成立即
判 INVALID 且不发起拉起——拉起之后再断言目录只能发现污染，不能防污染。

配套的场景动作（`scripts/acceptance/scenarios/252-cron-click-after-exit.md` 用）：

| 动作 | 做什么 | 边界 |
|---|---|---|
| `do: quitApp` | **正常退出**（仅限套件自己的测试副本），等进程消失 | 只用于 bundle flavour；退出被 dirty 守卫挡住即 FAIL（套件不代为丢弃更改） |
| `do: attachRelaunched` | 点击通知后按验收 bundle id 等**新进程**出现，核二进制路径与本副本、bundle id 是验收 id，并把它登记为本次跑批的实例 | 只用于 bundle flavour；超时说明点击没有落到本副本 |
| `do: cronStateEdit` | 改 `cron-state.json` 的现场：`notice_date_yesterday`（跨天）/ `notice_drop`（台账外 id）/ `task_session`（任务最新会话 ≠ 通知快照，`sessionId: "$otherVaultSession"` 取磁盘上一场真实会话） | 必须在应用**退出时**做；只认这三个具名编辑，不做通用 patch |
| `do: cronTaskEdit` | 改 `config.json` 里的 cron 任务：`{ drop: <id> }` 删任务；`{ id, set: { 字段: 值 } }` 手改字段（**字段白名单**：`write_dirs` / `net_hosts` / `interpreter` / `script_args` / `timeout` / `at` / `delivery` / `paused`，其余一律拒绝，尤其不能碰脚本指纹 / 授权类字段）。`do: restart` 也接受同形的 `cronTaskEdit:`，在应用已退出、尚未拉起的窗口里改（dev 与 bundle 都可用，不依赖 `quitApp`） | 必须在应用退出时做（守护线程只在启动装载 / 工具触发的重载时读配置） |
| `do: realConfigStat` | 真实 `~/.config/lumir` 的只读 stat 基线 / 终态比较（inode / size / mtime） | 只作正向证据，不是防线；差异归环境项（INVALID） |

前端嵌入构建时 dist，源码变更先重建。bundle 由 LaunchServices 启动，不直接 exec。核对签名和系统授权；授权仅由本人完成，不能改日常版设置。旧登记或同 id 副本可能接走响应，逐一核实归属与实际二进制；不按通配符清退，不清日常版登记。

### 通知新鲜度

同名旧通知不算本次送达。默认先取多重集合基线；相邻投递提前 `snapshotNotification`，用 `baseline` 引用，不能同时给 `fresh: false`（仅冷启动）。通知 id 用 `$runTag` 等本次唯一标识。打开通知中心涉及系统应用，转接仅允许测试版时不得尝试。

### 模拟点击探针（`do: simulateNotificationTap`，change add-acceptance-tap-probe-dec23）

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

## 配置与预置

**探针声明（`probe: partial-tree`，change fix-block-math-partial-tree-dec05）**：场景在 front-matter
写 `probe: partial-tree` 时，runner 才让 Vite 注入部分语法树探针 driver / 端点；driver 在
head-prepend 先于 app boot 执行，记录首次 load 事务、树覆盖事务与选择事务，报告写
`<隔离配置>/lumir/acceptance/partial-tree/partial-tree.jsonl`。普通场景完全无感；写错值由
`--check` 挡住。当前消费者是 990 / 991。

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
`file.jsonl`**（见「断言边界」的 `file` 说明）：它按字段名逐项比较，与序列化顺序无关——顺序写死正是
场景 170/171 的 `cron_click` 断言长期空过的根因（serde 实际落盘是 `action` 在前，M612）。

**留存里有两种编码形态，断言按层选判据**（M777 现场 + M783 收口）：`session_open` 的 `system` /
`assembly` 与各行顶层字段是**普通 JSON 对象**（引号不转义），`file.has` 直接对字节判子串即可；
**工具结果**在 `llm_request.request.messages[]` 的 `function_call_output.output` 里，是**字符串化的
JSON**（`turn.rs` 把结果 `serde_json::to_string` 后放进该字段）——原文的 `"` 落到字节是 `\"`、原文的
`\n`（反斜杠 + n 两字符）是 `\\n`。工具结果类断言 MUST 用 `file.jsonlOutput`（逐行解析、再把
`output` 解析一层、按字段值判）；手写这层转义不会报错——正向恒假红、负向恒绿（M777 真机现场三条
断言全错：列表项形状与 `cat` 两条恒假红、`pwd` 负向恒绿）。两层语义与新旧判据的分工见「断言边界」的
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

### 语言面

默认 `zh`，英文在 front-matter 写 `config: { language: "en" }`，不要假设两种语言或出厂默认都有覆盖。

### 预置状态（`seed`）

`seed` 写在 front-matter 上，由 runner 在**起 app 之前**应用（`run.mjs` 的每场景重置里）。它表达
的是「这个目录此前已经是我的 vault」「这个 vault 此前开着这几个标签」这类**只能由磁盘上的配置
状态表达**的前置条件。

| 键 | 形状 | 落点 |
|---|---|---|
| `seed.registry[]` | `{ id, path, lastOpenedAt?, missingSince?, archivedAt? }` | `<隔离配置>/lumir/vault-registry/<id>.json`（一条一个文件，与 Rust 侧注册表同形） |
| `seed.legacyRegistry[]` | 同上 | `<隔离配置>/lumir/workspaces/<id>.json`（**旧名**目录，M248）：只服务迁移场景 48，用来构造「更名落地之前」的现场；app 启动时把它整个搬进 `vault-registry/` |
| `seed.sessions{}` | v1：`{ <id>: { tabs: [...], active } }`；v2（`panes` 给了）：`{ <id>: { panes: [{ tabs, active }], ratio?, harnessPane? } }` | `<隔离配置>/lumir/vault-sessions/<id>.json`。`harnessPane: true`（M349）预置「harness 面板在场」的 v2 会话（ADR 0008 Decision 6 的 `harness_pane` 位，恢复时重新装配面板、内容不持久化）——场景 91 与 96 是样例（91 判布局位、96 判面板内容的恢复渲染） |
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

## 写入路径闸门

**覆盖面**：本次闸门覆盖两类「场景可指定落点」的写通道——(a) `vaultWrite` / `vaultAppend` /
`vaultSparse` / `vaultRm` 四个动作（按场景参数写 / 删路径）；(b) front-matter `fixtures:` 的
拷贝目标。前者走 `app.mjs` 的 `resolveVaultActionPath`（静态 `--check` 与运行期共用同一函数、
同一组参数与同一份键表）；后者走 `resolveFixtureEntry`（内部调同一闸门，另加「源限
`fixturesDir()` 内」）。其余写盘动作的落点不是场景给的自由路径，各自的约束见本节末。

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
vault 重置之后、起 app 之前执行，fixtures 目录里没有链接，这是已知的低风险边界）。

## 动作边界

动作与字段以[执行器](lib/execute.mjs)的 `ACTIONS`、`EXPECT_KINDS` 和校验分支为准。系统级输入只用于获准的前台独占窗口；目标身份、可见性、焦点或键位状态不明即停。不能把调试通道当许可。

### 指针、焦点与键盘

- `click` 的 `target.name` 是裸正则，`help` / `any` 用匹配器。节点可能没有 bbox。`clickInNode` 的偏移是宽高比例，窗口点则是局部坐标，不能混用截图像素。目标在窗外先滚入视口、再解析，不能盲点。
- 双击、悬停、修饰键点击、拖拽和分段按压会动真实指针，要求窗口在前台且未遮挡。拖动起止点默认都在窗内；`allowOutOfBounds` 仅给故意移窗的终点。`selection` 用后续浮钮等正观测，耗尽仍无选区判 FAIL。合成拖拽可能提交输入法预编辑，不作原生组合证据。
- `scroll` 后核实际位移。显式增量的滚轮兜底仍受系统输入限制；正 dy 上滚。不要用标题栏换焦点。
- 验应用自己的组合键或原生粘贴，显式 `channel: cgevent`；需要辅助功能许可、Swift 与前台目标，失败记 INVALID，不降级。单数 `key` 只接组合键或 `NAMED_CONTROL_KEYS`，复数 `keys` 只有组合键改走该通道。`verify` 仅对能安全重试且可回读的副作用使用，不盲重放切换类命令。
- `typeInNode` 核注入前后同一目标，非空输入框的名字可能变成值，密码框不可按明文核。`allowNoLanding` 只为只读负测接受 unchanged，部分、重复、目标丢失仍失败。未得到授权绝不读取或覆盖用户剪贴板。

- `hover`：**鼠标悬停**（M443，change harness-cache-metrics）：只投 `mouseMoved`（不按鼠标键），驱动 hover 类 UI（当前消费者 = ctx 读数的含义气泡）。通道 = `cgevent-click.swift` 的 mode 0，坐标换算复用 `doubleClick` 的同一条函数，代价也一致（要 `/usr/bin/swift` + 辅助功能权限、**会移动真实光标**）。**前台是硬前提**：真鼠标事件落在该点最上层的那扇窗上，拿不到前台时动作抛 `InfraError`（整场标 INVALID、退出码 2——是环境项不是产品缺陷），复跑条件 = 把前台让给 Lumir。**`anchor` 形态**（M443）：以某个**有 bbox 的邻居节点**为基点，右缘中点 + `offsetX`/`offsetY` **像素**——给「在 AX 树里有节点但没有 bbox」的目标用（WKWebView 对 inline-flex 里的裸 span 不给框，ctx 读数即此例）。锚点选择子允许 **`{role, nth}`（role-only）**：当锚只是「某个有 bbox 的角色」时（如整棵树唯一的 `AXTable`）按角色定位比造一个文本条件更诚实；`--check` 只挡**空锚点**（2026-12-09，场景 223）。节点形态的 `dx`/`dy` 是 0..1 比例，与 `anchor` 的像素偏移不是一回事（同写由 `--check` 挡）。动作先 park 到窗口左上角再移到目标：`mouseenter` 只在 hover 目标**发生变化**时触发，光标恰好已在目标上时单次移动不产生事件
- `pointer`：**拆开的真实指针按压序列**（change native-drag-reveal-scenario-dec14，swift `cgevent-click.swift` mode 10 / 11 / 12）：`down` 在点上按下左键并**按住**；`move` 按住状态下插值 24 步 `leftMouseDragged` 到终点（不抬起）；`up` 在点上抬起。给「按压**中途**采样」用——`drag`（mode 5）一气呵成，中途读不到任何数。按键状态由 window server 持有，跨 swift 进程有效；三段之间场景可插 `layoutProbe`（`reveal` 读数）/ `editorWitness`。**应以 `up` 收尾**；中途动作失败时左键可能仍按住，所以 `down` 会在 `vars.__heldPointer` 记账，场景收尾 `finally` 若仍置位就补一次 `up` 并写一行证据（与 `modifier` 的 `__heldMetaSide` 兜底同口径；补抬失败记 INVALID）。需要前台、会移动真实光标。未取得前台时抛 `InfraError`，本场记 INVALID，与 `drag` 的 FAIL 不同。消费者：场景 53b。注意：`dx` / `dy` 按 fixture 与窗口尺寸标定（场景 53b 先 `resizeWindow` 到 1200×900），改 fixture 后用 `layoutProbe` 的 `reveal_anchor_x/y − reveal_content_left/top` 重取（`reveal_*` 是视口坐标，`.cm-content` 左上角即 `reveal_content_left/top`；**实测 AXTextArea bbox 左上角与 `.cm-content` 左上角重合，所以直接相减、不再扣额外偏移**——场景 53b 的 dx/dy 即按此公式取，另加半行高（12）落在行中线；若某天两者不重合，表现为按下落点漂移、中途「选区非空」或抬起后显露断言判红，不会假绿）
- `modifier`：**独立按住 / 松开左或右 Command**（change add-tab-dynamic-numbering-nov27），走 `cgevent-key.swift --modifier <54\|55> <down\|up>` 的真实 flagsChanged；用于在两次步骤之间截取「按住 ⌘」的瞬态 UI，不走 chord 的即时 down/up。HID tap 只投前台，执行前沿用 chord 的 frontmost 硬门；权限失败、构造失败、无回读行或修饰位与目标不符均 `InfraError`，不回落 press_key。`--check` 要求同侧 down/up 成对、顺序正确且场景末尾无未释放项；down 在调用前登记侧别，回执缺失或包装失败等「可能已投递」异常也进入复位；正常 up 与场景 `finally` 共用释放函数，动作/断言失败时 finally 仍尝试复位，只有确认 up 成功才清状态，复位失败判 INVALID。按住期间不要投另一修饰键或依赖用户手动松键；跑批窗口仍须独占机器

- **点击重试只认「动作未发送」族，坐标点击不重放**：套件的点击重试有两处，判据相同：坐标点击走 `clickWithRetry`，通知横幅的索引点击走
  `clickNotification`（每次重试落一条证据 note）。两处都只在
  错误文本同时给出「AX target index」与 `no action was sent` 两段（`isStaleIndexError`，即「动作未发送」族，
  只对索引点击成立）时才重读再点；`clickNotification` 另认系统 AX 的 `AXUIElementPerformAction(AXPress) returned -25202`
  （`kAXErrorInvalidUIElement`，元素已失效、动作未执行；`isInvalidElementError`，2026-12-20 macOS 27.3 场景 171 现场），其它 AX 码不重试，至多 3 次；其余错误（含瞬时观察错误、通用错误）原样上抛，绝不重放
  已投递的点击（重放一次就是双击，会伪装成产品缺陷）。三个坐标点击调用点（`click` 非左键、`clickEditor`
  非 real、`clickInNode`）没有 index、产不出这一族，因此**坐标点击从不重试**。

### 等待与写盘

`settle` 比较连续两次完整快照正文，忽略快照产物 id；不等同于异步完成。外部写盘后先留 ≥1s 或 settle 再读 AX。明确状态用 `waitFor`（至少一组非空条件）；兼有正负项要同时成立。

### 保存后的磁盘断言：先 `waitForFile` 再判（2026-12-09）
1. 保存动作之后的**正向** `file` 断言（`has` / `exact` / `changedSince`）MUST 先有一条
   `do: waitForFile` 等**同一个 path、同一个判据**成立，再落原断言；等待与判定同源，不用 `sleep`。
   保存类等待 MUST 显式写 `timeoutMs`（统一 `15000`；默认 120s 会让坏链路逐个耗满两分钟）。
2. 等待条件 MUST 有区分度：不许在**保存前已知字节**上已经成立。已知源 = fixture
   （`fixtures/` 下的 .md 与场景声明的 fixture）、场景内 `vaultWrite` / `vaultAppend`、上一条
   `exact`、上一次保存窗口建立的 `has` / `exact` 事实。`--check` 会静态重演这些字节并在条件
   已成立时报 problem——首选「动作前 `record` → `changedSince`」。
3. 负向判据（`unchangedSince` / `mtimeUnchangedSince`）是「没写」的缺席检查，走第 4 条；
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

### 启动就绪

严格门要求已装载。只有显式 `requireVault: false` 才可接受以下未打开和首启两态；仍由场景断言证明目标。

| 终态 | 判据（都在 `waitAppReady` 里） | 何时出现 |
|---|---|---|
| 已装载 vault + 有文件行 | 入口按钮在 + 至少一个 `.md` 行 + `AXTextArea` 可读 | 默认形态 |
| 已装载 vault + 空工作区 | 入口按钮在 + 共享 region 标题「使用小贴士 / Tips」在 AX 里 | 该 vault 还没有会话历史（**启动常态**，M163 起）：共享四条 Lumir 特有 tips 盖住正文，inert 编辑器从 AX 里消失——严格门不认它的话每个场景都会在这一步超时 |
| 未打开 vault 的空态 | 树 pane 的空态说明行（D5）+ 打开入口，且 `ax.textarea` 在位 | `last_vault` 失效 / 无 `last_vault`；**只有** `requireVault: false` 才认 |
| 首启模式（无 `last_vault`） | AX 里真实的 `AXButton`，读屏名精确是 `添加 vault` / `Add vault`（D1034）；不要求 `AXTextArea` | 真正首次启动：启动面盖住树与编辑器；**只有** `requireVault: false` 才认。`requireVault: true` 时落到这里说明 `last_vault` 意外丢失，必须报红 |

第二 / 第四行的判据都是**正**观测（引导文案 / 按钮必须真的在 AX 里），不是「编辑器读不到就当就绪」——REVIEW.md「读不到当成空」条禁的是后者。首启终态还要求节点 role 是 `AXButton`：同名文本只是 `AXStaticText`、或 AX 里没有该按钮（空 AX）都不算就绪。`editor.*` 类断言仍严格：`AXTextArea` 不可读一律 FAIL，不会在空转的 `""` 上下结论。

### cron 场景的等待口径：正向等事件、负向留窗口（M746）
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

诊断事件可能批量落盘。用同一 JSONL 事件先 `waitForFile` 再判，不以 UI 回执替代。

## 断言边界

### 节点、文件和窗口

- `node`：**节点在场性断言**（M669）：走 `findNode` 的**解析结果**（`role` 精确匹配 + `name` 对 title / label / value 任一命中；`name` 是**裸正则源**，与 `target.name` 同口径，不是 `/…/`），`present: true` 要求找到、`false` 要求找不到。**什么时候必须用它**：判据串（钮的可访问名、状态串）一旦也可能出现在**正文**里，`ax.has` / `ax.not` 就在整棵树的文本上匹配正文——负向断言恒红、正向断言恒绿（场景 224 的实证：fixture 正文自带「回到底部」）。正文里的字不是节点，`node` 因此有区分度。三条边界：① 退化快照（0 个节点）一律判 FAIL，不在不可观测的窗口里下结论（REVIEW.md「读不到当成空」条）；② `fanout_cap` 截断会让真节点不在快照里，负向判据的完整性见证取被截断方向的反面（见下文）；③ **编辑器内部文本不算节点**：`AXTextArea` 的后代 `AXStaticText`（CodeMirror 把正文拆成子节点，同一串文字既在正文里也在编辑器 value 里）不参与判定——否则 composer 里的原文会把 transcript 的负向断言打成恒红（真机 882 的现场：撤回后原文只应在 composer，`node: { role: AXStaticText, name: "q882-WITHDRAW", present: false }` 却命中了 `AXTextArea` 下的子节点）。编辑器内容一律经 `AXTextArea` 自己的 value 判（`role: AXTextArea` + `name`）。消费者：224（回到底部 / 有新内容浮钮）、163b（浮层行 AXMenuItem 与标题栏 AXPopUpButton 的 role 分流）、117 / 118 / 140 / 154 / 156（composer 的跨行判据：`name` 写 `'…\n+…'` 判「两串之间有没有换行」，`present: false` 是它的负向形态——匹配的是 `parseNodes` 还原后的文本，见下文）。**`bbox`（2026-12-10）**：可选，给「节点在场但其几何位置才是判据」的场合（唯一消费者 868 的候选列表揭示）——`bbox: { above \| below \| inside: { role?, name, nth? } }`，只收一个关系键，参照物是同一份 AX 读数里的另一个 UI 节点；`above` = 节点盒整体在参照盒上沿之上，`below` = 整体在下沿之下，`inside` = 整体落在参照盒内。只能在 `present: true` 上写；节点或参照物缺 bbox 一律 FAIL（读不到不当「在带外」）。坐标空间随快照（mode=ax 窗口局部点 / mode=full 截图像素），代码不做换算；`--check` 挡缺 name、多关系键、未知键与非法正则
- `metaLine`：**「角色 · 时间」行的结构化判据**（场景 152 的假 FAIL 收口）：真机 AX 把 who 行渲染成**两个相邻的 `AXStaticText`**（`你` / `· 3秒前` 各一个节点），连续文本正则跨不过节点边界——读数在场也判红。判法：找文本**恰等于** `role` 的节点，要求它**紧邻的下一个同级节点**是 `AXStaticText` 且文本命中 `time`。失败面全部判红：快照退化（0 节点）、角色节点缺失、后面没有同级节点、相邻节点不可读 / 不是文本 / 文本不匹配（错配）；**每一条**匹配角色的节点都要有读数（多消息里只有一条带读数同样是回归）。`role` 不做正则（逐字比较），`time` 走 `matcher()`，且 MUST 取**被测形态自己的**合法取值集合——live 与 restored 两档不同（`src/harness-panel.ts` 的 `whenTextOf`：restored 同日 `N秒/分钟/小时前`、跨天短日期，没有 live 档的「刚刚 / 昨天」）；消费者：152
- `editor`：在编辑器文档文本（AXTextArea.value）上匹配；`*Since` 引用 `recordEditor` 记的基线，做逐字节比较。M864 起 `*Since` 的比较侧也走**稳定读**：连续两次一致**且不含 U+FFFD** 才下结论；上限内仍不稳定 ⇒ **InfraError / 不可判定**（整场 INVALID），不落 PASS/FAIL——耗尽路径绝不拿最后一次读数比较（r1 P1-1）。`has` / `not` 仍单次读。**它是渲染窗口，不是整篇正文**（2026-11-27 场景 881 的 r1 / r4 实证）：`AXTextArea.value` 只含 **CM 已渲染的行**（短文档看起来像全文——49 行全渲染；长文档只有窗口——160 行只到第 53 行（解码后 215 字符；dump 转义态 267），r4 dump 01）。因此 `editor.has` / `ax.has` **可以**判「某行是否已渲染进窗口」（远距行有效：跳转前不在、跳转后在），但 MUST NOT 当作整篇内容或精确像素可见性；`*Since` 只覆盖窗口——**跨滚动 / 跳转后不可再用它判「正文不变」**（窗口内容会变），零写盘改用 `file` 的 sha256 + mtime。落点另用被测功能自己的读数（goto-line 再开一次读预填 = 光标行号，见场景 56 / 881）或 chromium 的实测几何（`m281-goto-line.spec.ts` 的 `lineCenterOffset`）
- `window`：窗口几何（M236；相对判据 M437）：`moved` 对比**动作前**的窗口矩形基线（步骤须有 `do`，位移 ≥8pt 才算动——标题栏拖拽移动窗口的判据）；`width` / `height` 各是**数值**（绝对，容差 `tol`，缺省 8pt，对窗口管理器钳制后的真实值）或 **`{ ofWork: <比例> }`**（工作区 × 比例——工作区由 `lib/ax-screen.swift` 现场读 `NSScreen.visibleFrame`，逻辑点，与 header 里的窗口矩形（`captured_bounds` / `window_bounds`）同一空间；M437 的首启 90% / 越界钳制两条相对判据走它，不把某台机器的像素写死进场景）。一维一条读数，两维同写并成一条记录。**`moved: true` 判红走控制拖拽分类（change `classify-window-drag-env-invalid-dec07`）**：套件在同一标题栏的 `control` 点上补一次同通道拖拽，控制点也没动（Δ<8pt）→ 环境不能做原生窗口拖拽，整场记 INVALID（`status.txt = INVALID`，`steps.md` 的 `[运行环境无效]` 必带目标 Δ / 控制 Δ / 控制点 / 控制拖拽自报，任一缺失即判红）；控制点动了而目标点没动 → 目标点被阻断 = 产品回归，记 FAIL；**控制点落在窗口外记 FAIL（场景 oracle 失效、非产品缺陷，label 已点名「按 FAIL 不按 INVALID」）**
- `geom`：**几何可见性断言**（M397，合同 `docs/specs/overlay-visibility.md` 的 O1/O2）：对浮层类节点取**几何包围盒**，断言它完整落在视口内、非退化，并以可选 `painted` 段在包围盒区域内扫描亮度跨度（`maxLumaSpread`），要求确有已绘制的字形。`target` 同 `click` 的节点口径（`{role,name\|any,nth}`，**裸正则源**）；`minWidth` / `minHeight` 是包围盒尺寸下限（缺省 1，防退化盒）；`painted.min` 是亮度跨度下限（**必填、无缺省**，绝对阈值），`painted.patch` 缺省 7（**窗口点**，与 `pixel.patch` 同一口径，按 `截图尺寸 ÷ 窗口矩形` 折成截图像素后进扫描；缺窗口矩形时如实判 FAIL，不偷偷换单位）。`record: <基线名>` 记录当前 `{x,y,w,h}`，`unchangedSince: <基线名>` 在后续步骤逐值比较（O7）；二者互斥，基线只在当前场景内有效，**缺基线、找不到节点或缺 bbox 一律 FAIL**，任何一值变化也 FAIL。坐标空间是 mode=full 的**截图像素**（bbox 与截图尺寸同源，不与窗口矩形换算）。**`allowOutside`**（布尔，缺省 false）：跳过「完整落在视口内」那一段——元素盒高于视口时用它（典型：编辑器 `AXTextArea` 的 bbox 高度 = **文档内容总高**，长文必然越界）。与 `painted` 互斥（越界盒没有完整采样面）。**`compare`**（`x`/`y`/`w`/`h` 的非空子集，缺省全比）：只比较给定维度——超视口元素的 `y` 随滚动变化，判「文档总高不夹带」这类不变量时写 `compare: ["w","h"]`，避免把滚动误判成几何变化。**已知边界**：END 标记的 `AXStaticText` 无 bbox（真机 2026-11-27 实测，证据 `.local/acceptance/2026-11-27-empty-line-height/`），不能作几何判据；内容总高改用编辑器 `AXTextArea`（role + fixture 文本限定，避免命中 composer）。**为什么几何之外必须有 `painted`**：WKWebView 的 AX 对**被祖先 `overflow` 裁掉**的内容照样暴露节点与未裁的包围盒，纯几何断言对着「几何上存在、实际没画出来」的现场判绿——`painted` 才是「被裁」的可判读数。

`ax` 匹配快照原文，`node` 匹配还原值。节点截断、菜单层缺失、只剩标题栏或多窗口选错时，不能据缺失判否定；对截断方向另一端设完整性见证。`editor` 读渲染后的 AX 文本，不等于源码。光标与原生选区若不可见，改验编辑后果并说明边界。

`file.path` 相对合成 vault，`env:` 指隔离配置。滚动日志用 glob 取最新 mtime，不硬写日期。文件缺失、不可读、拿目录判内容或摘要均不能当空值。整篇比较用 `exact`；证明没写要同时核 `unchangedSince` 和 `mtimeUnchangedSince`，防相同内容重写。多个键逐键记录。`count` 是全文次数；`jsonl` 要同一行同时满足各字段。`jsonlOutput` 再解析工具输出，以 `call_id` 关联工具名，按字段深比较，无输出不能使负断言通过。

### 像素与绘制

像素点为窗口局部点；`origin: editor` 改以同次快照编辑器左上角为原点，缺 bbox 不回退。`patch` 默认 7 窗口点，`same` 默认每通道容差 8，`differ` 默认最小差 16，`contrast` 逐点必填 `min`。截图、坐标不可读一律 FAIL。

只取目标窗口截图，以同次截图宽与窗口宽换算，不能硬编码缩放或用全屏图。采纯色带，量化后取主色，优先判相对同异色。主题色差小时重标阈值并实测反例；有损截图留噪声余量。只有 `contrast` 能判亮度跨度，换主题或字号需重标。`geom` 的完整 bbox 不能证明已绘制；`painted` 要求被裁掉时区域是纯底，背景有文字改用 `pixel.differ`。

### 匹配与占位符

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
`suiteOwnedRoots()` 里唯一的非 vault 放行根（见「写入路径闸门」节），入口护栏要求它必须是
真实目录、不能是符号链接。

匹配值：字符串按**子串**；`/.../` 包起来按正则。注意**正则一律带 `m` flag**（`lib/execute.mjs` 的 `matcher()`），
所以 `^`/`$` 是**行**边界而不是字符串边界：要断言「文档末尾」得写 `(?![\\s\\S])`（负向先行断言后面没有字符）。

裸串不解正则转义。`/…/flags` 只接受不重复的 `m i s u`，恒带 m；`target.name`、`marker`、`glob.pattern` 是裸正则源。`file.jsonlOutput` 里的字段值不是正则。

**新断言必须做反向必红实测（2026-11-27 治理项；逐条，不是整批）**：写完后先造一个**必须让它 FAIL**
的输入，实测判红；再恢复输入实测判绿。按断言类型选反例：节点在场性——正向断言把标记挪走，
负向断言把标记放进一个会被匹配到的普通节点（不要放进 `AXTextArea` 的内部文本，那里本就不参与
判定）；文本 / 文件——把目标串换成只差一字的值，或放到不该被匹配的位置；几何 / 绘制——把被测
元素改回被祖先裁切的形态；通道——断开 / 回退被测通道（如把
`channel: cgevent` 去掉）。两次读数（红 / 绿）进该 change 的证据；没做过反向实测的新断言不得在
报告里写成「已验」。总口径见 [openspec-workflow.md](../../docs/process/openspec-workflow.md)
「新断言反向必红」。

## 证据与人工步骤

```
<日期>/
├── summary.md            # 场景 → PASS / FAIL / INVALID 汇总表（跨 run 增量合并）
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

**每行只记该场景最近一次运行的断言结果**：`PASS / FAIL / INVALID` 描述该场景最近一次跑得怎样，不表示 change 的
implemented / released / machine PASS / native PASS / archived 收口状态——五态按
[openspec-workflow.md](../../docs/process/openspec-workflow.md)「状态分列与失败归类」另行记录，不得拿
`summary.md` 的一行 PASS 代替归档记录。`status.txt = FAIL` 也不等于产品缺陷：归因按同文
「状态分列与失败归类」四类（产品缺陷 / 测试 oracle 缺陷 / 环境 INVALID / 需求或视觉迭代）；
只有产品缺陷计入产品 FAIL 与回归轮数。**证据可复核性**：引用旧 PASS 前先 `ls` 指针；已被清理的按
同文「状态分列与失败归类」写成「归档记录报告 PASS（原证据已清理，当前不可复核）」，MUST NOT 称当前可复核
或把旧 PASS 当作现有证据。
- **隔离 env 里的 harness 会话 JSONL 只在本场景存续**：每场开始前 runner 的 `resetHarness()` 会清掉
  `env:harness/sessions/**`，同一 run 的下一场又在同一目录写自己的会话文件。因此「wire 留存」类断言
  只能在**本场运行期**读；场景结束后要复盘 wire，MUST 在下一场 reset 之前把该场
  `sessions/<vault>/*.jsonl` 复制到该场证据目录（或另起一次单场景复跑并当场抓取）。2026-12-10 的 83
  现场即此：失败 detail 只截了会话文件前 300 字节，后一场复用 env 后 83 的会话文件已不存在，wire
  只能靠一次单场景 native 复跑补抓。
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
- **人工窗口的开窗提示（opt-in）**：`LUMIR_ACCEPTANCE_ANNOUNCE=1` 时，名字以「人工窗口」开头的 `do: sleep` 开窗时向 stdout 打一行 `MANUAL-WINDOW start <ISO 时间> <步骤名>`，并用系统中文语音念出要做的操作；结束时打 `MANUAL-WINDOW end` 并念「时间到」。缺省不设，行为不变。人工窗口的步骤名就是给人的操作说明，写成一句可以直接照做的话。
- **开始前确认会挡住结果的环境开关**：macOS 专注 / 睡眠模式开着时通知不弹，套件会报「通知中心里找不到通知」——先查这一项再怀疑产品。
- **真机窗口合并**：几项功能合入后一次跑完，不逐项开窗；窗口申报按整条队列的总时长报（先做不占桌面部分，时长增长知会后继续，明确截止或接管时停下）。

  **人工模式不做通知新鲜度校验**：自动模式的 `clickNotification` 用基线多重集合确认点的是**本次投递**的那条
  通知（同标题的旧通知在 AX 里逐字相同，见 `notificationMatches` / 基线快照），人工模式完全不读 AX 树，标记文件只证明
  「有人说点过了」，证明不了点的是哪一条。同标题的旧通知还在通知中心时，人点到旧的那条照样会产生 `cron_click`，
  场景可能因此假绿。用人工模式前先由本人核清旧通知，agent 不代清日常通知，点之前核对横幅 / 条目的时间是本次投递。

手感、配色观感与翻屏节奏只留截图，不作自动美学结论。自动通道和合成 CompositionEvent 均不能证明原生候选窗，未到达记 `NATIVE_IME_UNREACHED`。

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

## 专项探针

### 壳层滚动边界探针

用于「内容 pane 越界滚动是否抬高 modeline」的根因定位与回归。判据分两层，互不替代。

#### 页面滚动链读数（dev-only，只读）

只在验收实例注入（`LUMIR_ACCEPTANCE_PORT` + `LUMIR_ACCEPTANCE_SCROLL_PROBE=1`），端点
`/__lumir-scroll-probe`；采集 root / `body` / `#app` / `.app-shell` / `.modeline` / pane 链 /
`.cm-scroller` 的 `scrollTop` / `scrollHeight` / `clientHeight` / rect 与 `overflow` /
`overscroll-behavior` 计算值。`dev-probe/scroll-probe-driver.mjs` 另记录最近 40 条**白名单结构** wheel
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

#### 判据边界（写清楚，别当成 PASS）

- **DOM / AX 对合成层位移是盲的**：回弹保持期 `getBoundingClientRect()`、AX bbox 与 `window.scrollY`
  可以逐值不变；891 场景在未修版本上也 PASS，页面滚动链探针也可能给出 `no-displacement`（它同样是
  DOM 读数）。不得用 `geom` / `unchangedSince` / DOM 读数 / `no-displacement` 归因宣称回弹已修；
  它们只守 AX 可见几何与内层滚动回归。
- **窗口尺寸不同不能当 PASS**：`rest` 与 `hold` 截图尺寸不一致时判据退出 2；两张图必须同窗口、
  同尺寸、同缩放。keep-app 期间窗口被 resize 后要重新取 `rest`。
- **零范围路径**：短文档下 `.cm-scroller` / `.pane` 的 `contain` 仍在 wheel 路径上，但可滚动范围为 0，
  事件仍到根；根 `html` / `body` 的 `overscroll-behavior: none` 是最后防线。只验内层 `contain`
  在场不能证明该路径被阻断。

### 只读编辑器布局探针（dev-only）

`layoutProbe` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_LAYOUT=1`；`quoteProbe` 同理设 `LUMIR_ACCEPTANCE_QUOTE_PROBE=1`，
`scripts/acceptance/vite-probes.ts` 在 `LUMIR_ACCEPTANCE_PORT` 同时在场时注入 `dev-probe/layout-probe-driver.mjs` 并把
`/__lumir-acceptance-layout/*` 挂到本机 dev server；生产构建不经过 `configureServer`，普通 1420 dev
不带 env、端点不存在。驱动只读**当次 WKWebView** 的 CM 几何：`moveToLineBoundary(..., includeWrap)`
取目标逻辑行的屏行行首序列，并用行元素高度 / 行高复核 `wrapped`；不 dispatch、不改选区、不改文档。
它证明「这一条逻辑行在当前窗口真的折成 N 屏」，不证明任何编辑行为——编辑行为仍由场景的按键与
文件断言判。`minRows` 不满足时动作抛 StepError（场景排版前提失败，**不是**产品缺陷）；bundle
实例没有该端点，动作抛 `InfraError`，本次读数记 INVALID、不用于判产品缺陷。

### 编辑器文档见证探针（dev-only，只读）

`editorWitness` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_EDITOR_WITNESS=1`，
`scripts/acceptance/vite-probes.ts` 在 `LUMIR_ACCEPTANCE_PORT` 同时在场时注入 `dev-probe/editor-witness-driver.mjs` 并把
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

`imeDrive` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_IME=1`，`scripts/acceptance/vite-probes.ts`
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

### 首启验收的 vault-open 桥（dev-only）

`vaultOpenPath` 只在含该动作的场景启动时由 `run.mjs` 设 `LUMIR_ACCEPTANCE_VAULT_OPEN=1`，
`scripts/acceptance/vite-probes.ts` 在 `LUMIR_ACCEPTANCE_PORT` 同时在场时注入 inline flag 与
`scripts/acceptance/dev-probe/vault-open-driver.mjs`，并把 `/__lumir-acceptance-vault-open/*` 挂到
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

## 本地桩与脚本任务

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
| 手改只收白名单 | `cronTaskEdit.set` / `restart.cronTaskEdit`（见「打包与通知」的白名单） |
| 注册走真批准卡 | 卡上没有「采纳」：fixture 里的 `cron_task_create` / `cron_task_confirm_script` 都要先真点击卡上的「查看并确认」，等原生模态预览（标题「确认脚本任务：{id}」）出现，再真点击**预览内**的「采纳」；卡内只断言紧凑摘要（可写目录数 / 网络档 / 须先查看提示）与「卡上无采纳钮」，完整能力清单、可读范围、agent 说明、批准对象在预览里断言；批准前与打开预览后都断言授权记录、脚本文件、配置项**都不存在**（重新确认则授权记录仍是旧指纹） |

**触发方式**：不依赖时钟的场景（手改配置 / 收窄 / 回环）用 `$pastMinute` 注册（注册日种子挡住当日触发）+ 面板「立即运行」（来源 `manual`，不读写 `last_fired`）；需要判「未发起类不写 `last_fired`」和「到点后台运行」的场景（1336–1339、1347）用 `$nextMinute` + `silent-run` / `run-then-notify`。

**本机回环桩**（`loopback: true`，`stubs/loopback-stub.mjs`）：runner 起一个只绑 `127.0.0.1`、端口由系统分配的 TCP 桩，fixture 里用 `$loopbackPort` 引用（与 `$nextMinute` 同一展开点）；桩日志 `env:loopback-stub.log.jsonl` 每次连接一行，按场景重置。用来证明网络两档（非空 `net_hosts` 可主动出站 / 空则关闭），**没有任何公网依赖**。真实网站外联、TLS、入站监听仍未实测。

**失败判据**读 `cron-state.json` 的 `runs.<任务>[].failure = { step, reason }`（`step` ∈ `start` 未发起 / `run` 脚本执行），诊断事件 `cron_run_finished.error` 复用同一原因码；`script` 子对象带 `exit_code` / `duration_ms` / `script_sha256` / `write_dirs` / `net` / `denied_path`（vault 相对路径或 `outside_vault`）。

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
