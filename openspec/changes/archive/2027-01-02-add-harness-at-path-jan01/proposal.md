# Proposal: harness 对话输入区支持 `@` 提及 vault 内的文件与目录（只插入路径）

- Change ID: add-harness-at-path-jan01
- 日期: 2027-01-01
- 角色: Alex Lee（评审/裁决），AI agent（起草）

## 节点 1：批准依据

Alex 2027-01-01 对齐会话逐条确认批次裁决表后说：「开工，全部都可以安排了」。本 change 是表中「harness composer 支持 @ 文件」一项，裁决原文：只插入路径（不附文件内容）；文件与目录都能 @；vault 外文件先不做。动机（Alex）：有时只是提到一个路径，比如告诉 AI 某路径禁止读取，不是要它读文件。

插入文本形态由编排方 2027-01-01 补定（本 change 实施期提问，编排方按现行路径链接口径答复）：文件插纯路径、目录带单个尾斜杠、都不加反引号；路径含空白时整段包进反引号；接受后补一个空格；候选来源与触发规则按本文 What Changes。

## Why

harness 输入区现在没有「提到一个 vault 路径」的快捷入口：用户要么手敲完整相对路径（易拼错、带中文时更慢），要么去文件树复制。现有的 `@` 只出现在图片卡片上，用来插入 `Image N`（`openspec/specs/harness/spec.md`「区外图片附件编号与引用」），与文本路径无关。

模型回复里的 vault 路径已经能被识别成可点链接（`harness`「输出中的 vault 路径可点击」）；让用户输入的路径用同一形态写出，模型照抄时就能被同一规则识别。

## What Changes

- **`@` 路径候选**（harness，新增 requirement「composer 的 @ 路径提及」）：在 composer 文本里键入 `@` 加查询串，弹出 vault 内文件与目录的候选；`↑↓` / `⌃N` `⌃P` 移动游标，无修饰 `Enter` / `Tab` 或点击接受，`Esc` / `⌃G` 关闭。
- **候选来源复用既有数据**：文件用快速打开的同一份文件索引（非惰性文件，含图片等非文本文件）；目录用文件树模型里的目录（与目录路径链接同一份）。匹配用既有浮层筛选的大小写折叠子串规则，按显示文本排序，至多 100 条。
- **触发规则**：`@` 在行首，或前一个字符是空白、中日韩文字或全角标点、开括号、引号；其余一律不触发（邮箱 `a@b`、URL 里的 `medium.com/@alice`、连写 `@@a` 都不弹）。查询串到空白为止。
- **插入形态**：文件插纯 vault 相对路径，目录插路径加单个尾斜杠；路径含空白时整段包进反引号（行内代码）；随后补一个空格。不附文件内容，不触发任何读取。
- **浮层**：复用 wikilink 候选的既有建议浮层样式（同一组类名与 CSS），登记进浮层统一导航合同的候选类。
- **AI 入口**：重新生成内置 `lumir` skill 正文，在 harness 能力索引里写明 `@` 只插入路径文本、模型收到的是路径字符串。

## Non-goals

- 不附文件内容、不预读、不把路径变成附件卡片。
- 不支持 vault 外的文件与目录。
- 不改图片卡片上 `@` 钮（插入 `Image N`）的行为。
- 不改路径链接的识别规则：含空白的路径即使包了反引号，在模型回复里仍不可点（既有边界）。
- 惰性目录下的文件不进候选（与快速打开的索引一致）；惰性目录本身在候选里，它的子目录要等文件树取回那一层后才进候选。

## Impact

- 影响的 specs：harness（新增「composer 的 @ 路径提及」）、keymap-commands（候选类成员加一项）。
- 影响的代码：新模块 `src/path-mention.ts`；`src/harness-panel.ts` 接线；`src/tree.ts` 增只读目录清单查询；`src/main.ts` 注入候选来源；`src/popup-registry.ts` 登记；文案 D1580。
- 关联约束：浮层统一导航合同（`keymap-commands`）；仓库信息卫生（测试 fixture 全部合成）。

## 节点 2：归档记录

口径见 `docs/process/openspec-workflow.md`「状态分列」「失败与 finding 归类」「证据可复核性」。

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是 | 合并提交 `79eecc3a`（分支 `feat/harness-at-path-jan01` @ `3fa71878`，第二批）；附带修复：场景 1360 定位 `fb071b13`（合并 `e37d27bd`）、D1580 读屏名随语言重取 `cfa65ab1`（随 `fix/harness-menu-relabel-jan01` 合并 `d5b0f293`） |
| released | 否：本批不打包 | — |
| machine PASS | 是（含一项环境类放行） | 合并树整档 `scripts/gate.sh visual`：集成树 `94af53f3`（含本 change 合入）上 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`，退出码 0（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/visual-r2.log`）；最终合并树 `5ac21f72` 上 `GATE RESULT: 18/19 PASS（SKIP 0，沿用 0）`，退出码 1，唯一红项是 `tests/visual/scenes/lists.spec.ts`「100k密集项完整回调预算与最终标记」30.0s 超时（不属本 change 改动面），负载降到 1 分钟 < 4 后单跑 3 次全过，编排方按**环境 INVALID（负载敏感）**放行（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/integrate/SUMMARY.md`、`visual-r3.log`、`100k-reruns.log`）。该用例已按 Alex 2027-01-01 22:35「挪到性能档」另行处理。作者分支读数见 tasks 4.2（整档一次 18/19，红项 unit-tests 为 userEvent 归类漏登记，`7220f6c2` 补上；`3fa71878` 上 quick 17/17）。读屏名修复所在分支 tip `f87deacf` 上整档 `GATE RESULT: 19/19 PASS（SKIP 0，沿用 0）`（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-relabel-jan01/r3-07-gate-visual-lead.log`，日志头 `HEAD=f87deacf…`） |
| native PASS | 是 | 场景 1360 在打包测试版 `com.lumir.app.acceptance` 上 PASS：测试版按 master `d5b0f293` 构建（`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/test-build/Lumir.app.fingerprint.json` 的 `commit` 字段），`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-02-jan01/1360-harness-at-path-jan01/status.txt` = PASS（2027-01-02 本地 08:30），AX 转储含读屏名「选择要提及的路径」。此前两次首跑 FAIL：(1) 2027-01-01 21:41 在 `8d01e289` 构建上 FAIL，`/Users/boxcounter/Code/Boxcounter/lumir/.local/acceptance/2027-01-01-jan01/1360-harness-at-path-jan01/steps.md` 记「路径候选出现（D1580 读屏名）」断言失败，归类**产品缺陷**：候选 listbox 的读屏名在构造期写一次、不随界面语言重取，由 `cfa65ab1` 修复并随 `d5b0f293` 合入；(2) 首跑（run.log `00:18` UTC = 本地 08:18）FAIL、复跑（`00:30` UTC = 本地 08:30）PASS，归类**环境 INVALID：前台被占**。依据（编排方会话里读到的首跑 steps.md 原文，首跑现场文件已被复跑覆盖）：1360 首跑 steps.md 第 5 行「前台焦点：未取得（当前前台 pid=71312（Screen Sharing））——AXRaise 已投递但前台未改变……System Events set frontmost 已投递但前台未改变」，之后四条 FAIL 都在键入链路上（候选没出、composer 值没变、找不到目标节点），第 83 行套件自标「前台焦点未取得（或被中途抢走）」；1380 首跑开头取得了前台（System Events），但第 11 行「输入外部文件的绝对路径」typeInNode 三次注入 0 次落地、目标内容前后逐字节一致，第 13 行套件同样自标「前台焦点未取得（或被中途抢走）」。旁证：同一时段编排方会话读到前台是 Screen Sharing（pid 71312，01-01 12:34 起常驻），宿主也报告有人或程序操作了窗口；08:21 前台是 PodComma，HID 空闲 90–134s。处置：编排方停手问 Alex 是否用机，Alex 08:30 回「好，你现在跑吧」；同一构建（测试版按 `d5b0f293` 构建，指纹未变）08:30 复跑，两项都 PASS，前台都取得。不计产品 FAIL |
| archived | 是 | 见下「归档后」 |

**归档前（五要件）**

1. 方案已批准：Alex 2027-01-01 对齐会话裁决表 C 项，原话「开工，全部都可以安排了」（见上文节点 1；`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/brief.md`）；插入文本形态由编排方按现行路径链接口径补定（见节点 1 第二段）。截图 Alex 13:00「两组截图都可以」（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-at-path/README.md`「Alex 裁决」段）。未扩范围。
2. 独立评审：r1（tip `7220f6c2`）changes-requested / hold（两条 P2）；r2（tip `4e8cdcff`）nits / merge，两条 P2 关闭；r3 增量复审 `4e8cdcff..3fa71878`，附带过目 `fb071b13` 与 `cfa65ab1`（两者都 clean），verdict **nits**、可以归档，**评审 tip `3fa71878`** = 合并的分支 tip（`/Users/boxcounter/Code/Boxcounter/lumir/.local/reviews/jan01-at-path/review-r1.md` / `review-r2.md` / `review-r3.md`）。r3 唯一 P3-1（树侧「空目录新建 / 删除递增版本」缺防回退单测）不挡归档，编排方另派人补。
3. tasks：全部勾选。
4. 门禁与真机：见上表。反向必红：读数 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-reverse-red.md`。**原始读数**：实现期三轮（`6e8d8f47`、`08e7110f` + `4e8cdcff`、`3fa71878`）由作者 2027-01-02 09:10 从当时会话照原文誊写；单测读数当时没落盘，只有会话原文，视觉读数有 4 份日志落盘（`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-reverse-red/original-session/`），所以原始单测读数只算「作者誊写」，不算可复核证据。**重做读数**：2027-01-02 在 master `d5b0f293`（detached worktree，起跑前干净）上经 `scripts/visual/mutation-check.sh` 逐条重做 32 条，29 条判红（退出码 1），3 条没抓到（退出码 0），没有读数无效或变异未生效；批日志 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-reverse-red/batch.log`（首行 HEAD），逐条输出 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-reverse-red/run-<label>.txt`。**没抓到的三条照实写**：u19 / u20（增量新建 / 删除不推进树版本）即评审 r3 P3-1 的缺口，补测在**未合并**分支 `test/at-path-empty-dir-jan02` @ `f8f9f371`（该分支上两处变异各自判红，quick `GATE RESULT: 16/16 PASS（SKIP 1，沿用 0）`，`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-emptydir-quick.log`），本次归档不含它；v05（点击候选时不先把游标挪到被点的行）是视觉场景只点第一行造成的断言覆盖缺口，产品行为正确（实现里点击先调 `hoverPathMention` 再接受），补测由编排方派在同一分支 `test/at-path-empty-dir-jan02` 上做。两者都是已知缺口，承接去向如上，不挡归档。u09 附带的一条 link-suggest 性能单测红判为负载抖动，不计入读数。远端 CI（2027-01-02 用 `gh run list --branch master` 现读）：`d5b0f293` 的 docs-check / visual / perf 均 `completed success`（[docs-check](https://github.com/boxcounter/lumir/actions/runs/53221732408)、[visual](https://github.com/boxcounter/lumir/actions/runs/53221732388)、[perf](https://github.com/boxcounter/lumir/actions/runs/53221732498)）；`0db3d881..d5b0f293` 未改 rust.yml 的触发路径，rust 不适用，最近一次 rust 为 `0db3d881` `success`。
5. 规格对账：归档前（分支 `chore/archive-quote-jan02`）`node scripts/openspec-archive-check.mjs` 门禁模式 PASS；`npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` PASS；`docs/backlog.md` 归档跟踪队列恰一条本 change 条目。harness 只 ADDED「composer 的 @ 路径提及」；keymap-commands「浮层的统一导航合同」只有本 change 改，无有序链依赖。

**归档后**

- 包装器：`Totals: + 1, ~ 1, - 0, → 0`；`归档后修链 0 处（扫过 5 篇 Markdown / 0 条相对链接）`；`openspec-links: PASS（校验 845 条相对链接，全部可达）`；`openspec-archive: lumir skill 无变化`。
- 归档提交 `0edeec8f`；`--archived` 审计：`openspec-archive-check: PASS（openspec/changes/archive/2027-01-02-add-harness-at-path-jan01：1 条 MODIFIED，对比 54 段；人工恢复 0 段，声明认领 0 段）`（2027-01-02）。

机器 + 独立评审放行（节点 2 五要件齐，未命中送裁例外）。
