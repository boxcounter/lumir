## MODIFIED Requirements

### Requirement: 文件树联动与空态

文件树的高亮 SHALL 跟随**活跃 pane 的前台**标签的文件；没有打开任何文件（包括关掉最后一个
标签）时 SHALL 清空高亮，modeline MUST NOT 显示文件名或「无当前文件」之类的占位字样（change `slim-modeline-path-jan01`）。活跃 pane 切换或
活跃 pane 内切换标签时，高亮 SHALL 在同一帧内移到新目标的行上，原行不再高亮。
`syncActiveDocument` 是「活跃 pane 的前台标签 ⇄ chrome」的唯一同步点，MUST NOT 存在第二个
同步通道。

**前台变化时左栏自动跟随**（Alex 2027-01-01 裁决，默认开、不设开关）：前台文档**变化**时（打开、切标签、
活跃 pane 切换、关标签后的相邻激活、会话恢复的激活），文件树 SHALL 对新前台的路径执行一次
`file-tree`「在树中定位路径」的同一份定位：展开它的全部祖先、按该 requirement 的滚动落点（完整可见不动，
否则滚到左栏垂直居中）把该行滚进左栏、标成当前行。祖先里有惰性目录（fs-io 惰性档 / vault 的 VCS 忽略声明）时 SHALL 同样跟随，经按需取数逐层
展开（Alex 2027-01-01 原话：「去掉例外，全部跟随」）。路径不在树模型里（vault 外只读、已删除、不显示档）
时 SHALL 只按上段写当前行，MUST NOT 展开或滚动；该路径之后出现在树模型里（watcher 回响、按需取数）且仍是
前台时 SHALL 补一次跟随——「已跟随」只在定位真正落地后才记。同一前台路径的重复同步（pin / unpin、关后台标签等）
MUST NOT 再次展开或滚动——用户手动折叠或滚走之后不被拽回；换 vault 后新树的第一个前台文档照常跟随。
惰性取数在途时前台又换走，较早的跟随 MUST NOT 落地（不展开、不改当前行、不滚动）。跟随的驱动点
SHALL 就是 `syncActiveDocument`，MUST NOT 另建同步通道。

**定位请求是这条规则的一个显式例外**（Alex 2026-10-01 裁决维持）：收到「在树中定位路径」
（`file-tree` 的同名 requirement；入口是标签菜单的 Reveal in File Tree）时，高亮 SHALL 改为跟随
**被定位的那一行**——用户此刻点名要看的是那个文件，留着他刚才的标签高亮会让「滚到哪儿去了」失去
落点。这条例外 SHALL 在下一次前台文档变化时结束：`syncActiveDocument` 那一拍把
当前行按活跃 pane 的前台标签重写（其实现见 `src/main.ts`，本 capability 只要求那条重写存在且生效）。

#### Scenario: 切换标签时树高亮跟随

- **WHEN** 活跃 pane 里有标签 A 与 B 分别指向不同文件，从 A 切到 B
- **THEN** 文件树的高亮移到 B 对应的那一行，A 的行不再高亮

#### Scenario: 活跃 pane 切换时高亮同帧换源

- **WHEN** 双 pane（A 前台 `a.md`、B 前台 `b.md`），焦点从 A 的 contentDOM 移到 B 的 contentDOM
- **THEN** 文件树高亮同帧从 `a.md` 的行移到 `b.md` 的行，modeline 右段读数同帧换成 `b.md` 的

#### Scenario: 定位到非前台标签的文件时高亮跟随被定位的那一行

- **WHEN** 前台是标签 A，对指向另一个文件的标签 B 执行定位
- **THEN** 树的高亮落在 B 的那一行（A 的行不再高亮）；此后切换前台标签时高亮按活跃 pane 的前台标签重写

#### Scenario: 关掉最后一个标签回空态

- **WHEN** 依次关闭活跃 pane 的所有标签
- **THEN** 标签区隐藏（单 pane）、modeline 右段读数清空、文件树无高亮；此后单击树里的
  文件开一个标签（开在活跃 pane）

#### Scenario: 打开折叠目录里、首屏外的文件时左栏跟随

- **WHEN** 树里 `zz/sub/deep.md` 的祖先都折叠且该行在左栏首屏之外，用户打开它
- **THEN** `zz`、`zz/sub` 展开，`deep.md` 行滚到左栏垂直居中、完整可见并是唯一当前行

#### Scenario: 惰性目录下的文件同样跟随

- **WHEN** `lz` 是惰性目录（其子孙不在装载枚举里），用户打开 `lz/inner/hidden.md`
- **THEN** 树逐层按需取回 `lz`、`lz/inner` 并展开，`hidden.md` 行进视口并成为当前行

#### Scenario: 同一前台的重复同步不把手动折叠拽回

- **WHEN** 前台是 `zz/sub/deep.md`（左栏已跟随），用户把 `zz` 折起，随后 pin / unpin 该标签
- **THEN** `zz` 保持折叠、左栏不滚动；之后切到别的标签再切回时照常跟随

#### Scenario: 打开时还不在树里的文件在出现后补一次跟随

- **WHEN** 前台文档 `a/b/new.md` 打开时树模型里还没有它（新建后立即打开，watcher 回响未到），随后回响把它加进树
- **THEN** 回响落地后 `a`、`b` 展开，`new.md` 行滚进左栏并成为当前行；此前不展开、不滚动
