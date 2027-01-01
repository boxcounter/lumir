# Design: tree-follow-jan01

## 1. 缺陷 A 的复现记录（未复现）

现场描述（事项表）：vault 外只读标签右键「Switch to Its Vault and Reveal…」后，左栏没定位到该文件。

编排方起初怀疑的根因：`src/main.ts` 的 `switchToVaultAndReveal` 在切 vault 后立即 `tree.revealPath`，随后等
`vaultRestoreDone` 再 `openFromNavigation`，恢复 / 打开的 `syncActiveDocument` 把定位冲掉，或树尚未装载。

代码核对：`applyVault` 在 `await` 链里同步调 `tree.setVault`，`switchToVault` 返回时树已装载；恢复与打开
只经 `syncActiveDocument` → `tree.setCurrentPath` 改当前行的 class，不重建树、不动展开态与滚动位置；目标
文件最后被打开成前台，当前行又落回目标。假设不成立。

chromium 视觉桩实测（`tests/visual/scenes/tree-follow-jan01.spec.ts` 第一节，修前即全绿）：

| 维度 | 取值 |
|---|---|
| 目标深度 | 0（根级）/ 2 |
| 目标位置 | 首屏内 / 首屏外（60 个根级目录 + 40 个根级文件之后） |
| 祖先 | 普通 / 惰性（子孙只经 `fs_scan_dir` 取回） |
| 目标 vault 会话 | 无 / 有（激活项装载延迟 300ms） |

12 格（深度 0 无祖先，惰性维度只对深度 2 取）全部满足：目标行在场、是唯一当前行、完整落在左栏可视区、前台
是目标文件。另测同 vault 分支（只定位不切换）：桩上快速打开把本 vault 的绝对路径当 vault 内路径打开，
不产生外部只读标签，该分支不可达。真机验收场景「外部标签切换并定位」2026-12-14 的证据为 PASS，但那里的
树只有两个根级文件，测不到展开与滚动。

Alex 2027-01-01 反馈已复现不了，推测当时文件在 `.local/` 这类被忽略的目录里。被忽略的目录在树里是惰性
目录，上表惰性祖先那 4 格在桩上同样成立；真机侧没有新证据。处置：A 按「未复现」收，矩阵作回归断言保留；
E 的跟随对惰性目录同样生效，真机推测现场由 E 覆盖。

被忽略的目录还有一档：不显示档（`.git`、`.DS_Store`、用户配成 `hidden` 的名字）。这一档的条目不在树模型里，
定位与跟随按合同都是静默空动作：不展开、不标当前行、不弹提示，现象与报告相同。若 Alex 当时的文件属于这一档，
那是合同行为，不是缺陷；不加「定位不到」的提示。Alex 2027-01-01 15:07 原话：「不用做，你也不用记下来，这件事情不用做」。矩阵补了这一格（`.git` 下的文件，
断言无半截展开、无当前行、无提示）。

反向必红：去掉 `switchToVaultAndReveal` 切换后的 `tree.revealPath`，12 格中 10 格判红（根级首屏内 2 格靠
打开后的当前行同步天然成立，其余都要展开或滚动）；恢复后 12 格全绿。日志在主仓
`.local/missions/jan01/tree-follow/a-revred.log` / `a-green.log`。这组读数取自 A 的回归提交（rebase 后为 `90fec446`，E 落地之前）。
E 落地后，切换并定位最后一步打开目标文件本身会触发跟随，去掉那一行 `revealPath` 矩阵仍会全绿：矩阵仍是有效的
结果级不变量，但在当前 tip 上不再对那一行敏感。

## 2. 自动跟随（E）

### 不变量

任意前台文档变化（打开、切标签、跨 pane 切换、关标签后的相邻激活、会话恢复的激活），其路径 p 在树模型里
可达时：p 的全部祖先展开；p 的行是唯一当前行；p 的行按 §3 的落点滚动（完整可见不动，否则居中）。祖先里有惰性
目录时按需逐层取回（与 `revealPath` 同一份 `reveal`）。p 不可达（vault 外只读、已删除、不显示档）时不展开、
不滚动，只按现状写当前行；「已跟随」只在落地后才记，p 之后经 `applyChanges` 进入模型且仍是前台时补一次跟随
（评审 r1 P2-1：新建后立即打开、另存为、拖拽移动到折叠目录时，watcher 回响晚于打开）。

同一前台路径的重复同步（pin / unpin、关后台标签都会经 `syncActiveDocument`；编辑正文不经它）MUST NOT 再展开
或滚动：用户手动折叠或滚走之后不被拽回。判据是「`followActive` 收到的前台路径变了没有」（不看 `currentPath`，
它会被菜单定位临时改写）；每次前台变化都重新跟随一次，换树（`setVault` / `showEmpty`）时复位。

### 实现

- `FileTree.followActive(path)`：先照旧写当前行（与 `setCurrentPath` 同一份 `syncCurrent`），路径变化时调
  `reveal(path, stillWanted)`。`stillWanted` 是跟随代际号 + 「当前行仍是它」的复核：惰性取数在途时前台又
  换走，旧的那次落地时不展开、不抢当前行。
- `syncActiveDocument` 的 `tree.setCurrentPath(session.path)` 改为 `tree.followActive(session.path)`；
  `syncActiveDocument` 仍是唯一同步点，不新增第二条通道。
- 「定位请求的显式例外」不变：`revealPath` 调 `reveal`，不经 `followActive`，不改跟随记录。菜单定位带自己的代次
  （`menuRevealSeq`），前台一变就作废在途的那次（评审 r1 P3-4）：惰性取数在途时用户切了标签，过期的菜单定位不再
  把当前行改到非前台文件。
- 跟随挪到首帧之后（`afterNextPaint`：rAF 里再套一个宏任务），读数见 §5。
- 菜单定位落地即接管本次前台的跟随（评审 r2 N-3）：作废在途的跟随，并把当前前台记为已跟随。否则之后前台文件
  或祖先的一条 watch 事件会经 `applyChanges` 补跟随，把当前行从菜单目标抢回。下一次前台变化照常跟随。
- 惰性取数带发起方（`LazyFetchOrigin`）：只有自动跟随的可达性确认报 `locate`；用户主动发起的取数——手点展开、
  新建落点的展开、菜单「在文件树中显示」、harness 目录链接——都报 `manual`（评审 r2 N-4、r3 R-2）。
  `src/main.ts` 只对 `locate` 的失败提示按路径去重（`lazyDirFailureToasted`，换 vault 清空；评审 r1 P3-5），
  用户动作失败照常每次提示，与 master 一致。

### 树点击发起的打开（评审 r2 N-1）

现场：左栏底部的行常被底边裁掉一截。单击它打开文件是一次前台变化，跟随按 §3 判「不完整可见」滚到居中，行从
指针下跑走；双击的第二下落到另一行，就地打开了另一个文件（评审探针：80 个根级文件，单击后 `scrollTop` 0→363，
双击后前台变成另一个文件）。master 上点击不滚动，这是本分支引入的缺陷。

修法（编排方定）：树的文件行点击时记下路径与时刻，`followActive` 收到同一路径、且在 2s 内
（`TREE_CLICK_FOLLOW_WINDOW_MS`，覆盖读盘装载）时，这一次跟随的落点改为 `nearest`：行完整可见不动，被裁一截时
只补齐那一截。点击记录用一次即清；前台换到别的文件时不借用。其余入口（快速打开、wikilink、标签切换、harness
路径链接、菜单定位、补跟随）照旧居中。落点仍只有 `scrollTreeRowIntoView` 一个出口，只是多了一个档位参数。

已知边界（评审 r3）：
- R-3：点的是已在前台的文件时，前台没变，`followActive` 提前返回。这条点击记录在该分支里顺手清掉，不会在 2s 内
  切走再切回时被误用；别的「点了但没换前台」的路径（打开失败）仍可能留一条，2s 后自然过期，影响可忽略。
- R-4：2s 窗口覆盖正常打开（1MB 打开的合同是 <100ms）。打开超过 2s（慢盘上的大文件）时，这一次退回居中落点，
  N-1 的现象会复现；不为这种情形另加机制。
- S-2（评审 r4）：同一惰性目录的取数在途时复用同一个 promise，发起方只由第一次调用带给装配层。自动跟随先发起、
  用户随后手点同一目录且取数失败时，这次失败按 `locate` 去重，同路径已提示过就不再弹。要同时满足「跟随在途 +
  手点同一目录 + 取数失败 + 同路径已提示过」，概率极低，记此一句，不另加机制。

测试：单测一条（树点击 ⇒ nearest；下一次非点击前台变化 ⇒ center；点了 A 但前台换到 B ⇒ center）；视觉一条（点半露
的行 ⇒ `scrollTop` 变化不超过被裁高度；150ms 内点两下 ⇒ 前台仍是该文件、标签数 1）。反向必红：把点击档位改回
center ⇒ 单测红 1 条（r2-n1-route-revred.log），视觉红（r2-n1-visual-revred.log：`scrollTop` 变化 363px，被裁 9px）。

### 属性测试

- 单测（`tests/unit/tree-reveal.test.ts`）：深度 0..3 × 惰性祖先位置（无 / 第 k 层）共 10 格，断言祖先展开、
  唯一当前行、只对目标滚一次（居中落点）、惰性层逐层恰取一次；另有重复同步不拽回、不可达不动、换 vault 复位、
  取数在途前台换走、回响进树后补跟随、回响的不是前台不展开、A → 外部 → A 重新跟随、菜单定位代次守卫各一条。
- 视觉（`tests/visual/scenes/tree-follow-jan01.spec.ts` 第二节）：首屏外折叠目录、切标签拉回、惰性目录、重复
  同步不拽回四条，用真实几何判「完整落在可视区」。

### 程序化展开的箭头

截图时发现：定位与自动跟随展开出来的目录仍显示折叠箭头。`expandNode` 只改展开态与子列表，箭头的 `is-open`
只在 `toggle` 里同步。修法是在 `expandNode` 内同步（新建落点的展开同样受益）。

## 3. 定位落点（Alex 2027-01-01「看不见就滚到正中间吧」）

不变量：目标行完整落在左栏可视区内 ⇒ 左栏滚动位置不变；否则 ⇒ 行中心落在左栏可视区中线附近（偏差 ≤ 1 行高），
滚动到头时落在可达的一端。唯一实现 `scrollTreeRowIntoView`（`src/tree.ts`）：判定用纯函数 `treeRowFullyVisible`
（行矩形 vs 滚动容器的可视区：上缘 + `clientTop`、高 `clientHeight`，不含滚动条；半像素容差），不满足时
`scrollIntoView({ block: "center" })`。菜单定位、自动跟随、目录
定位三处都只调它。

测试：单测扫行相对视口 0..600px 的位置判 `treeRowFullyVisible`；视觉三条（自动跟随居中、菜单定位居中、完整可见
不动）。fixture 在目标之下垫 40 行，保证居中可达，否则「贴底」与「居中」不可区分。

## 4. 长列表尾部空白（Alex 2027-01-01「一起做，底部留3行空白」）

`.filetree` 的底部内边距改为 `calc(3 * var(--layout-tree-row-h))`。这段空白在末行行带之下，右键与拖拽落根都由
既有 `rootDropBandHit`（「不在任何行带内」）判定，不新增几何。`.filetree` 是 border-box 且 `min-height: 100%`，
高度 = max(pane，头 + 行 + 底距)。列表**加上 3 行尾部空白**仍短于 pane 时不出现滚动；行比 pane 短、但差距不到
3 行时会新出现少量滚动（旧底距 12px 时这一段约 2.5 行不滚）——这正是「底部留 3 行空白」的结果，不改代码
（评审 r1 P2-2）。边界用例把行的总高放在 pane − 2 行处，断言可滚且滚到底尾部空白 ≥ 3 行高。

真机场景不扩：套件没有滚动通道（scripts/acceptance/README.md「没有滚动动作，也滚不动」），滚不到长列表底部；
右键非左键走坐标路径，也要求目标在可视区内。该条由 chromium 层三条断言承担：滚到底后末行下缘到左栏底 ≥ 3 行高、
该空白右键出根级菜单（点在末行下 2 行高处：旧 12px 底距时那一点已在左栏之外，断言对旧底距必红）、
短列表不出现滚动、差距不到 3 行时出现滚动。

## 5. 性能读数（评审 r1 P2-3，对照 `openspec/project.md` 性能合同「打开 1MB Markdown <100ms」）

场景：合成 vault，惰性目录 `lz/` 下 2000 个文件，经快速打开打开其中一个 1MB Markdown（`tests/perf/fixtures/markdown-1mb.md`）。
跟随要先按需取回 `lz` 一层、再挂 2000 行、再滚动。chromium 视觉桩（非真机），1280×800。测量脚本
`.local/missions/jan01/tree-follow/perf-probe.spec.ts` + `perf-run.sh`：从 Enter 起逐帧 rAF 检查，记录「带正文的第一帧」
与「目标行带当前行标记的那一帧」。对照组是 master（没有跟随）上的同一探针；A/B 交替三轮、每轮 9 次。

| 版本 | 打开 → 首帧 | 打开 → 跟随落地 |
|---|---|---|
| 修前（跟随同帧、逐个 `mountNode`） | 约 370ms（7 次 364–383） | 与首帧同帧 |
| 改批量挂行后（跟随仍同帧） | 约 90ms（7 次 76–124） | 与首帧同帧 |
| 现行（批量挂行 + 跟随挪到首帧之后） | median 36.6 / p95 51.2 / max 52.5 ms（n=27） | median 66.7 / p95 86.5 / max 91.2 ms（n=27） |
| master（无跟随） | median 36.1 / p95 56.4 / max 59.7 ms（n=27） | — |

结论：修前超预算，根因是整层挂载逐个 `mountNode`（每挂一行扫一遍兄弟，O(n²)）。两处改动：
`renderChildren` 改为按已排好的树序一次 `replaceChildren`（手动展开大目录同样受益）；跟随挪到首帧之后。
现行首帧与 master 相当，跟随在其后约 30ms 落地。读数文件 `perf-ab-summary.json`（汇总）与 `perf-ab-*.json`（逐次）。
真机 WKWebView 的读数没有做；合同的正式端点（`scripts/perf/open-file.mjs`）仍是「读盘 + 解码」的占位口径，不含本路径。
