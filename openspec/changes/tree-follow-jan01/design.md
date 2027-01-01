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

反向必红：去掉 `switchToVaultAndReveal` 切换后的 `tree.revealPath`，12 格中 10 格判红（根级首屏内 2 格靠
打开后的当前行同步天然成立，其余都要展开或滚动）；恢复后 12 格全绿。日志在主仓
`.local/missions/jan01/tree-follow/a-revred.log` / `a-green.log`。

## 2. 自动跟随（E）

### 不变量

任意前台文档变化（打开、切标签、跨 pane 切换、关标签后的相邻激活、会话恢复的激活），其路径 p 在树模型里
可达时：p 的全部祖先展开；p 的行是唯一当前行；p 的行以 `block: "nearest"` 滚进左栏可视区。祖先里有惰性
目录时按需逐层取回（与 `revealPath` 同一份 `reveal`）。p 不可达（vault 外只读、已删除、不显示档）时不展开、
不滚动，只按现状写当前行。

同一前台路径的重复同步（pin / dirty / 关后台标签都会经 `syncActiveDocument`）MUST NOT 再展开或滚动：
用户手动折叠或滚走之后不被拽回。判据是「前台路径与上一次跟随过的不同」，换树（`setVault` / `showEmpty`）
时复位。

### 实现

- `FileTree.followActive(path)`：先照旧写当前行（与 `setCurrentPath` 同一份 `syncCurrent`），路径变化时调
  `reveal(path, stillWanted)`。`stillWanted` 是跟随代际号 + 「当前行仍是它」的复核：惰性取数在途时前台又
  换走，旧的那次落地时不展开、不抢当前行。
- `syncActiveDocument` 的 `tree.setCurrentPath(session.path)` 改为 `tree.followActive(session.path)`；
  `syncActiveDocument` 仍是唯一同步点，不新增第二条通道。
- 「定位请求的显式例外」不变：`revealPath` 直接调 `reveal`，不经 `followActive`，不改跟随记录。

### 属性测试

- 单测（`tests/unit/tree-reveal.test.ts`）：深度 0..3 × 惰性祖先位置（无 / 第 k 层）共 10 格，断言祖先展开、
  唯一当前行、只对目标滚一次 nearest、惰性层逐层恰取一次；另有重复同步不拽回、不可达不动、换 vault 复位、
  取数在途前台换走四条。
- 视觉（`tests/visual/scenes/tree-follow-jan01.spec.ts` 第二节）：首屏外折叠目录、切标签拉回、惰性目录、重复
  同步不拽回四条，用真实几何判「完整落在可视区」。

### 程序化展开的箭头

截图时发现：定位与自动跟随展开出来的目录仍显示折叠箭头。`expandNode` 只改展开态与子列表，箭头的 `is-open`
只在 `toggle` 里同步。修法是在 `expandNode` 内同步（新建落点的展开同样受益）。

## 3. 定位落点（Alex 2027-01-01「看不见就滚到正中间吧」）

不变量：目标行完整落在左栏可视区内 ⇒ 左栏滚动位置不变；否则 ⇒ 行中心落在左栏可视区中线附近（偏差 ≤ 1 行高），
滚动到头时落在可达的一端。唯一实现 `scrollTreeRowIntoView`（`src/tree.ts`）：判定用纯函数 `treeRowFullyVisible`
（行矩形 vs 滚动容器矩形，半像素容差），不满足时 `scrollIntoView({ block: "center" })`。菜单定位、自动跟随、目录
定位三处都只调它。

测试：单测扫行相对视口 0..600px 的位置判 `treeRowFullyVisible`；视觉三条（自动跟随居中、菜单定位居中、完整可见
不动）。fixture 在目标之下垫 40 行，保证居中可达，否则「贴底」与「居中」不可区分。

## 4. 长列表尾部空白（Alex 2027-01-01「一起做，底部留3行空白」）

`.filetree` 的底部内边距改为 `calc(3 * var(--layout-tree-row-h))`。这段空白在末行行带之下，右键与拖拽落根都由
既有 `rootDropBandHit`（「不在任何行带内」）判定，不新增几何。`.filetree` 是 border-box 且 `min-height: 100%`，
列表比 pane 短时高度仍等于 pane，不出现滚动。

真机场景不扩：套件没有滚动通道（scripts/acceptance/README.md「没有滚动动作，也滚不动」），滚不到长列表底部；
右键非左键走坐标路径，也要求目标在可视区内。该条由 chromium 层三条断言承担：滚到底后末行下缘到左栏底 ≥ 3 行高、
该空白右键出根级菜单、短列表不出现滚动。
