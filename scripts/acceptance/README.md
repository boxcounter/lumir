# 真机验收：运行与编写场景

真实 WKWebView 的行为由 agent 验证，手感与审美交 Alex。真机不进 CI。新功能的任务清单必须含新增或更新验收场景，随实现同 PR 提交。[设计留档](../../docs/process/real-machine-acceptance.md) · [边界参考](REFERENCE.md) · [覆盖表](#覆盖表)

## 一条命令跑完

```bash
node scripts/acceptance/run.mjs --check           # 静态校验，不起应用
node scripts/acceptance/run.mjs --list --batch core # 查看选中项
bash scripts/acceptance/check-suite.sh             # 语法、静态合同与单测，不用桌面
# 以下均须先满足下方授权、隔离与现场条件
node scripts/acceptance/run.mjs --batch core      # 每批合并后、Alex 验收前
node scripts/acceptance/run.mjs 01-mermaid-click  # 按场景筛选
node scripts/acceptance/run.mjs                   # 全量，并非所有场景都能用同种实例跑
```

位置参数逐词取首次命中级：精确 id → item 项号 → id 前缀。先在全部场景解析，再取并集、去重并与批次相交。无命中或交集为空退出 2，不扩大范围。`--batch full` 包含全部档；`core` 守高频或高风险的真机行为，`bundle` 守通知点击，`evidence` 供抽审也照常判定。

`0` 全 PASS；`1` 有断言或动作失败；`2` 参数、环境或基建无效，优先于 1。FAIL 不直接等于产品缺陷；INVALID 不并入 FAIL 或 PASS。先看[证据布局](#证据布局)。

## 单机无人值守验收

验收依赖的是某些操作条件，不是 Alex 按时完成一张清单。接手就做以下选择；不能把它们留到编译、长批或夜间最后一刻。

既定安全边界内，开发 agent 直接在工作会话使用专用测试版并按需扩展同类场景。使用、重建、换批不逐次征询，不另开验收会话让用户传递结果。批准的技术范围不替代宿主对目标应用的许可，也不意味着可以占用用户正在使用的桌面。只在确需协调独占时按整个队列申报（先做不占桌面的工作；一次申报整条队列与总时长；预计时长增长知会后继续，明确截止或用户接管时停下；申报含构建与核验，收回即停，预计时长不是用机许可）。

1. **先分离不用桌面的工作**。源码、编译、自测、静态验收、独立评审按自身依赖执行。宿主锁屏或无权限，停止界面操作而非整个任务。不得代答授权、改系统设置、绕过拒绝或盲等。
2. **尽早区分三层就绪**。开工先跑 `node scripts/acceptance/preflight-human-steps.mjs --tasks <本 change 的 tasks.md>`（或 `--target <程序路径>`），输出里「未批 / 仅某会话 / 未知」各项在 Alex 在场时核实并按需申请，也可使用已批测试身份；已拒绝不重试、不改道（见下文「测试版固定身份」）；读数抄进 tasks.md「人工步骤」段（写法见 [openspec-workflow.md](../../docs/process/openspec-workflow.md)「人工步骤」节）。再检查桌面、磁盘和构建；再检查具体驱动及目标授权；最后是场景真实运行。系统可访问性和录屏许可不能证明已获得具体应用许可。`NEEDS_LIVE_CHECK` 不算运行成功。已获准且具备条件时立即用最短的实际受审场景验证通道，不以另起一个不同身份的试点替代。授权不明及时报告具体目标；超时、拒绝或撤销不能自动重试。
3. **先共存、最后才独占**。仅对彼此独立的场景分批。已对照后台场景优先执行；首次双条件对照的两半仍属同一组。未经当前驱动、版本及场景指纹验证的能力不得继承。受限宿主不能通过改用 CLI 绕过限制。
4. **确需暂停时由 agent 选择**。已获准的外部驱动使用 `--pause-installed`。非授权宿主遇安装版在场仍停止，并具体报告能力缺口。未请求时不触碰安装版。暂停前核授权、驱动、场景、构建、磁盘和锁；有其他阻碍时不先关应用。当前驱动不提供暂停能力时（经会话转接的驱动只放行测试版，Alex 2026-12-31 裁决不在其上补暂停），先跑完可共存部分，再把需独占的队列一次申报，请 Alex 自行关闭日常版；不放宽闸口、不改道操作日常版。
5. **分开报告**。分列已经完成、仍需现场和因权限无法执行的工作；记录阻塞阶段、可恢复条件和未跑项。没有接手者不能宣称会自动续跑。下一次使用同类入口时，以能否无须 Alex 补做例行操作为验效标准。

专注模式 / 免打扰没有已授权的公开读数时，预检单列「缺证」，不把应用许可当成通知会送达。依赖横幅的批次先确认投递条件；不读私有配置，不自动切换系统状态。

新入口同时证明常驻时合法完成、危险时拒绝。锁屏、用户操作、权限或保护失败立即停止相关动作，保留现场；只向 Alex 报他才能解决的事项。[预检、独立拆批与暂停保护](REFERENCE.md#预检与暂停)。

### 实例 flavour

默认 dev 验普通行为。通知点击与冷启动要 bundle；`tier: bundle` 和 `requires: bundle` 必须同时声明。dev 跑此类记 INVALID。dev 专用探针不能拿 bundle 代跑。

**测试版固定身份**：真机验收的打包测试版只用包标识 `com.lumir.app.acceptance`，开发版只从主仓已批路径起；不用随机后缀标识（`LUMIR_ACCEPTANCE_BUNDLE_ID` 的随机后缀形态），不从 worktree 路径直接起。每次仍核实隔离、目标身份、现场与宿主许可；授权只覆盖专用测试版。
打包测试版由 worktree 照常构建，启动前拷到主仓的固定位置：

```bash
node scripts/acceptance/build-bundle.mjs                    # 末尾在 Lumir.app 旁写 Lumir.app.fingerprint.json
node scripts/acceptance/stage-test-build.mjs --from "$PWD"   # .app 档；裸二进制用 --kind dev
LUMIR_ACCEPTANCE_BUNDLE="<主仓>/.local/acceptance/test-build/Lumir.app" node scripts/acceptance/run.mjs 170 171 213
```

`stage-test-build.mjs` 依次核：产物包标识是验收标识且不是产品标识；构建指纹与 `build-bundle.mjs` 写下的记录一致；把产物拷进固定位置下的临时目录（`ditto`）并重算指纹。全部通过后才动固定位置：`lsregister -u` 撤销旧位置的登记，替换 `Lumir.app`（先校验、后替换，失败回滚），`lsregister -f` 登记新位置，写 `Lumir.app.fingerprint.json`（来源、提交、指纹、拷入时间）。任一步不合格退出码 2，固定位置里原有的副本、记录与系统登记原样不动。`--kind dev` 同样先校验后替换，写 `lumir.fingerprint.json`；两份记录互不覆盖。产物不在缺省 target dir 时用 `--app <…/Lumir.app>` / `--bin <…/lumir>` 直接指定。
指纹 = sha256(主程序) + sha256(`Contents/` 逐项清单：Info.plist、MacOS 下全部文件、Frameworks（含软链指向）、Resources；只排除 `_CodeSignature`)，不用签名（ad-hoc 签名每次都变）。
套件从固定位置起 `.app` 时，`launchApp` 在身份门之后再算一次指纹，与 `Lumir.app.fingerprint.json` 比对，不一致拒绝启动（`InfraError`，退出码 2）；固定位置以外的 `.app` 不受此闸管辖。
风险：授权若按包标识记（当前 harness 的方式见其附录），同标识的任何副本都算已批——所以该标识只给测试版用；指纹只防「拷错了 / 之后被替换」，不防恶意构建。dev 档的二进制不能带 `acceptance-bundle` feature（在 `.app` 外会以退出码 78 拒绝启动）。
撤销：在当前 harness 的授权设置里撤掉该身份的「总是允许」，下次又会问。

测试版在进程最早期切换隔离 HOME / XDG；打包版启动前校验隔离入口和构建指纹，失败不回落。首次通知授权只能本人操作；仅在目标明确且获准时跑。[打包及通知边界](REFERENCE.md#打包与通知)。

### 起实例前的环境纪律

按[当前宿主附录](../../docs/process/harness/)配置 `LUMIR_CU_BIN` 指向[已获准的驱动](drivers/)，无默认外部驱动。转接只通过持有授权的会话。系统授权不代替应用授权，不抢占输入，不绕过限制。

- 测试只用隔离 `XDG_CONFIG_HOME` 与合成 vault `/tmp/lumir-m102-acceptance`、`/tmp/lumir-m102-acceptance-b`。两目录会递归清空，绝不指向真实资料。真实 vault 和 `~/.config/lumir` 只读，绝不拿来做测试。dev 端口 `LUMIR_ACCEPTANCE_PORT` 默认 1430，不占日常 1420。
- 先 `df -h`，不足 3G 不构建；默认 vault 真跑批由 runner 持 `/tmp/lumir-acceptance-rmachine.lock`，不手抢、不删别人的锁。显式自定义隔离目录也须隔离端口、第二 vault 和证据；暂停始终全机互斥。
- 白屏陷阱：`cargo test` 会重编不带 `custom-protocol` 的 `target/debug/lumir`，裸起会加载 `http://127.0.0.1:1420`。先 `cargo build --features custom-protocol` 或用 `pnpm tauri dev`。
- 不降锁屏保护、不代改设置；睡眠探针可能锁屏时先选等价安全路径，无安全路径记未验证。副屏不是后台。详见[锁、环境与窗口](REFERENCE.md#环境与窗口)。

### 被挡住的非在途实例：可代为正常退出

仅前台跑道被 `assertNoForeignLumir` 挡住时适用。用 `lsof -a -p <pid> -d cwd` 核所在工作树及任务状态、`ps -axo pid=,etime=,command=` 核二进制与启动时间，再查前台、近期输入与其他批次锁。三类证据齐全且一致，确认属于非在途 dev 实例，宿主允许且无人使用，才可按 pid 核准后走 ⌘Q / 应用退出菜单。核实原进程与同路径实例消失、启动器退出，再过预检。报告登记 pid、二进制路径、启动时间、归属判据。

归属不明、有人使用、未保存或正常退出失败即停手保留现场，只读查证。禁止代存或丢弃、按名字退出、进程信号、SIGKILL、`pkill -f`、改代码或环境绕过预检。`--keep-app` 留下的实例也要确认归属、正常退出。安装版不适用通用代退。

手动清场只清本次自己启动的验收进程组。对照启动记录复核组长、启动时间、工作树、进程组号与全部成员，确认没有混入其他任务。应用先按上面的正常退出守卫处理；未保存、归属不明或包含日常版即停，不按端口或名字批量清理。

### 安装版显式暂停

仅按[单机无人值守验收](#单机无人值守验收)的授权和前置条件选用。持全机锁，保存前和退出前复核唯一目标与启动时间；保存全部必须拿到本次同代 running → ok，走正常退出守卫，确认原 pid 消失后再跑原预检，不自动重开。任一步不明即停，不碰真实内容。先查[完整保护条件](REFERENCE.md#预检与暂停)。

## 输入投递

`--lane all` 默认先后台后前台；`background` / `foreground` 分跑。能力按当前驱动与版本实测，首次双条件对照及变更后复验不可拆。后台禁系统输入、抢前台；成为前台即 INVALID。仅后台或能力探针允许外来实例在场，只向本次 pid 投递，不读外来界面，前后核其 pid、路径和存活。前台仍拒跑。[跑道与双条件对照](REFERENCE.md#输入投递细则)。

### 外来实例

前台受阻按[代退边界](#被挡住的非在途实例可代为正常退出)判归属；后台按[外来实例规则](REFERENCE.md#输入投递细则)核验。

## 场景格式

在 `scenarios/` 新建与 id 同名的 Markdown。只解析首段 YAML，`steps` 与 `teardown` 都放闭合线之前。示例节选自[图表场景](scenarios/01-mermaid-click.md)：

```markdown
---
id: "01-mermaid-click"
item: 1                      # 验收项号（也是 run.mjs 的筛选键：三级里第二级的「item 项号精确相等」；多场景可共用一项）
tier: full
title: Mermaid 图表点击进源码编辑
fixtures: [mermaid.md]       # 场景开始前覆盖进验收 vault 的 fixture
open: mermaid.md             # 用左栏点击打开的文件
marker: "Mermaid 场景"       # 等编辑器出现该内容才算打开成功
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

`fixtures/` 只放合成素材，启动前铺好。用 `config` 改隔离配置，`seed` 预置注册表与会话。界面默认 zh。路径写 `$vault`、`$vault2`，不用真实路径；配置副本用 `$env`。见[配置与预置](REFERENCE.md#配置与预置)、[写入路径闸门](REFERENCE.md#写入路径闸门)。

**失败后的推进口径**：`do` 动作抛错时记录一条 `[动作]` FAIL 并跳过本场景后续 steps，避免失去前提的
步骤继续等待并制造级联失败；`expect` 断言失败仍继续收集，teardown 始终执行。`InfraError` 不走这条
分支，仍按「本次运行无效」抛回 runner 标 INVALID。

## 动作

参数为速查，互斥、默认值和失败边界见[动作边界](REFERENCE.md#动作边界)。涉及鼠标、键盘、剪贴板或其他应用必须先确认现场与宿主授权。

| 动作 | 参数 | 说明 |
|---|---|---|
| （省略） | — | 只做断言 |
| `envChmod` | `file`、`mode` | 仅改隔离配置中文件的模式 |
| `settle` | — | 等两次无障碍树（AX）快照正文一致，不保证业务完成 |
| `waitFor` | `waitFor: { has: [...], not: [...] }`（至少一项，非空字符串数组）、`timeoutMs`（缺省 60000） | 等待 AX 条件全部满足 |
| `waitForFile` | `waitForFile: { path, has?, jsonl?, count?, exact?, changedSince? }`（至少一项判据）、`timeoutMs`（缺省 120000） | 轮询正向磁盘事实 |
| `expectAppGone` | `timeoutMs`（缺省 15000） | 等本次实例进程消失 |
| `imeDrive` | `ime: {case, line?, selector?, sequence?, timeoutMs?}` | 在 dev 注入合成输入法序列，不代表原生候选窗 |
| `layoutProbe` | `layout: {line, minRows?, indent?, container?, reveal?, wsMarks?}` | 读取折行、缩进、按压布局或空白标记 |
| `quoteProbe` | `quote: {cardIndex?, kind?, fullyVisible?}` | 读取摘录与视口的相对位置 |
| `editorWitness` | `witness: {tag, declaredRoute}` | 读取文档源码和选区，通道标签由作者声明 |
| `vaultOpenPath` | `vault?: "main" \| "second"`（缺省 main）、`timeoutMs?` | 在 dev 打开指定合成 vault |
| `waitForNotification` | `title, body?, timeoutMs?, fresh?, baseline?` | 等新通知，冷启动才可接受旧条目 |
| `snapshotNotification` | `title`（必填）、`body`（可选）、`as`（必填，基线名） | 预存通知集合供同批比对 |
| `clickNotification` | `title`（必填）、`body`（可选）、`timeoutMs`（缺省 20000） | 点击本次匹配的通知 |
| `openNotificationCenter` / `closeNotificationCenter` | 无参数（`expect` 可用） | 操作通知中心，须有该目标的授权 |
| `simulateNotificationTap` | `task` 或 `requestId`，`kind, source, timeoutMs` | 模拟送入产品响应链，不覆盖系统投递 |
| `open` | `file`、`marker` | 点击文件名并等编辑器标记 |
| `click` | `target: {role,name\|help\|any,nth,count,modifiers}` 或 `{x,y,count}`，两者都可带 `button`（`left`（默认）/`right`/`middle`）与 `dx`/`dy` | 按节点或窗口局部点点击 |
| `clickMenuItem` | `menu`、`item`、`settleMs` | 按实例 pid 点击原生菜单 |
| `clickNodeText` | `text` | 点值或标题逐字相等的节点 |
| `clickInNode` | `target`、`dx`、`dy`、`count` | 在节点内按宽高比例点选 |
| `clickEditor` | `dx`（默认 40）、`dy`（默认 6）、`real`、`retries`、`settleMs` | 聚焦编辑区 |
| `doubleClick` | `target`（`{role,name\|any,nth}` 或 `{x,y}`）、`dx`/`dy`、`mode`、`retries`、`settleMs` | 在目标处双击 |
| `hover` | `target`（`{role,name\|any,nth}` / `{x,y}` / `{anchor:{role,any\|name,nth?}, offsetX, offsetY}`）、`retries`、`settleMs` | 移动指针到目标 |
| `drag` | `target, dx, dy, allowOutOfBounds, retries, settleMs, selection` | `selection` 用下游产物正向验证拖选，耗尽仍不成立判 FAIL |
| `pointer` | `phase, dx, dy, toDx, toDy, settleMs` | 拆分编辑器按压、移动与释放 |
| `scroll` | `target`（`{role,name\|any,nth}` 滚动区节点，或 `{x,y}` 窗口局部点），或 step 上的 `page`（整页，正上负下）/ `dx` / `dy`（行式增量）/ `index`（快照节点序号） | 滚动后需验证实际位移 |
| `resizeWindow` | `width`（数值，必填）、`height`（缺省保持当前）、`settleMs` | 调整窗口并回读 |
| `focusWindow` | `retries`、`click`（布尔，缺省 false）、`settleMs` | 取得焦点，勿用标题栏激活 |
| `key` / `keys` | `key` 或 `keys: [...]`、`gapMs, retries, verify, channel` | 注入单键或序列，组合键可验副作用 |
| `modifier` | `side: left\|right`、`phase: down\|up` | 按下或释放指定侧修饰键 |
| `typeInNode` | `target, text, retries, replace, allowNoLanding, channel` | 向指定节点注入并核落地 |
| `type` | `text`（非空字符串）、`clear`、`retries` | 聚焦并输入编辑器 |
| `clipboardRead` | — | 只读系统剪贴板文本 |
| `sleep` | `ms` | 仅限外部写入缓冲、否定窗口或人工定时等无状态信号处 |
| `record` | `as`、`file` | 记录文件摘要与时间戳 |
| `recordEditor` | `as` | 稳定读取编辑器文本为比较基准 |
| `vaultWrite` / `vaultAppend` | `file`、`content`；两者都接受 `vault: "second"`（缺省 = 验收 vault） | 在合成路径覆盖或追加 |
| `vaultRm` | `file` 或 `files`、`recursive`（布尔，缺省 false） | 删除合成路径，递归也不得越界 |
| `vaultSparse` | `file`、`size`（正整数，字节）、`vault?` | 创建指定字节数的稀疏文件 |
| `configWrite` | `lastVault`、`keys`、`restart`、`requireVault`、`theme`、`contentWidth`、排版三项、`autoIndent`、`editor` | 改隔离配置，不覆盖用户配置 |
| `clipboardImage` | `synth: { width, height, seed }`（三个正整数，全可选） | 将合成图写入剪贴板 |
| `clipboardText` | `text`（字符串） | 将合成文本写入剪贴板 |
| `note` | `text`（可选）、`file`（可选，支持 glob） | 只记证据，不算断言 |
| `restart` | `requireVault`、`windowState` | 重启测试实例并等就绪 |
| `frontmost` | `—` | 记录前台读数 |
| `envWrite` | `file, content` | 写隔离配置的相对路径 |
| `mockFill` | `file` | 向隔离副本填入子运行标识 |
| `styleProbe` | `style` | 核对 dev 焦点样式 |
| `scrollProbe` | `point, link, as, driftFrom, maxDrift, settleMs` | 记录或比较 dev 滚动位置 |
| `fsScrollOrigin` | `surface, moved?` | 核对 dev 全屏滚动原点或移动 |
| `quitApp` | `—` | 仅正常退出本次测试 bundle |
| `attachRelaunched` | `—` | 核身份后附着到重启的测试 bundle |
| `cronStateEdit` | `cronStateEdit` | 应用退出后按白名单改隔离台账 |
| `cronTaskEdit` | `cronTaskEdit` | 应用退出后按白名单改隔离任务 |
| `realConfigStat` | `realConfigStat: baseline / compare` | 仅获准的隔离核验用只读元数据，不是访问真实资料的授权 |
| `invalidate` | `reason` | 标记环境无法判定 |

## 断言

| 形态 | 字段 | 说明 |
|---|---|---|
| `ax` | `has` / `not` / `count:{pattern,exact,min,max}` / `focused` | 匹配快照文本或聚焦项 |
| `node` | `role`、`name`（裸正则源）、`present`（布尔，必填）、`nth`、`bbox` | 按节点查在场性或几何 |
| `metaLine` | `role`（角色节点完整文本，逐字）、`time`（子串或 `/…/`） | 核角色及紧邻时间 |
| `editor` | `has` / `not` / `unchangedSince` / `changedSince` | 判渲染文本，不是源码 |
| `file` | `path`、`exists`、`has`、`not`、`exact`、`count`、`jsonl`、`jsonlOutput`、`changedSince`、`unchangedSince`、`mtimeUnchangedSince`、`mtimeNewerThan`、`cronNoticeSession` | 判磁盘事实，缺文件不当空 |
| `glob` | `dir`、`pattern`、`min`/`exact` | 按文件名正则计数 |
| `bytes` | `path`（支持 glob）、`magic`（十六进制前缀）、`nameHash`（布尔） | 查魔数或命名摘要 |
| `window` | `moved, width, height, tol, control: {x,y,dx,dy}` | 判尺寸或位移，拖动失败做控制对照 |
| `clipboard` | `has` / `not` / `exact` | 核剪贴板文本 |
| `shot` | 名称 | 保留截图与 AX，不替代判据 |
| `pixel` | `same` / `differ` / `contrast`、`patch`、`tol`、`min`、`origin` | 采样颜色或亮度跨度 |
| `geom` | `target`、`minWidth` / `minHeight`、`painted: { min, patch? }`、`record` / `unchangedSince`、`allowOutside`、`compare` | 核几何与实际绘制 |

控件用 `node`，不要让 fixture 正文含控件判据串。字符串默认子串，`/…/` 恒带多行标志，`$` 不是文档末尾；节点名为裸正则源。`has` / `not` 的数组只用于 `waitFor`。读不到不等于空。保存后先 `waitForFile` 再判磁盘。逐条构造反例实测必红，恢复后判绿，两份证据都保留。见[断言边界](REFERENCE.md#断言边界)。

## 加一个场景

新增、改名、删除后执行 `node scripts/acceptance/run.mjs --check`，再按许可跑 `node scripts/acceptance/run.mjs <id>`。改套件还要跑 `bash scripts/acceptance/check-suite.sh`。

## 覆盖表

需要查验收项与场景的对应关系时，运行 `node scripts/acceptance/coverage.mjs`，打开 `.local/acceptance/COVERAGE.md`。表是当次快照，不入库，不代表已验。场景头部是唯一来源；`--check` 在内存里生成并回读校验，不依赖本地快照。

复查失败先按运行日志区分正常构建、反向验证、环境无效和前后台对照，不按文件修改时间推断先后。需人工输入的场景不参与退役。只有连续两次正常运行均已证实仅因套件自身失败，才列为修复或退役候选；不自动删除。

## 已知边界

- 光标/选区、长列表条数、控件几何与非空输入框的读屏名未必在 AX 中可见。用下游行为与完整性见证，不把未读到当不存在。[断言边界](REFERENCE.md#断言边界)。
- 键盘注入、Tab / Shift-Tab、滚动与拖选须核实际效果，旧驱动的不可达结论不跨版本继承。[动作边界](REFERENCE.md#动作边界)。
- 运行环境隔离、[壳层滚动与输入法探针](REFERENCE.md#专项探针)、[原生输入法人工矩阵](REFERENCE.md#证据与人工步骤)各有前提，合成事件不能证明原生行为。

### 本地桩端点

`rawProviders` 指向本机时先确认合成桩与监听端口。Anthropic Messages 场景先执行 `node scripts/acceptance/stubs/anthropic-stub.mjs`（默认 4631），不使用真实 Key。其他桩和授权闸门见[本地桩与脚本任务](REFERENCE.md#本地桩与脚本任务)。

## 证据布局

`.local/acceptance/<日期>/` 不入 git。`summary.md` / `results.json` 按场景保留最近一轮；同日重跑重建该场景目录，先另存需保留的证据。核对运行时间、`run.log`、`<id>/status.txt`、`steps.md`、`shots/` 与 `ax/`。场景 PASS 不代替原生结论或归档；证据清理后标明不可复核。[证据与人工步骤](REFERENCE.md#证据与人工步骤)。
