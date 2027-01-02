# Design: add-harness-at-path-jan01

## 1. 分层

- `src/path-mention.ts`：纯函数层（token 识别、候选构造、插入文本、状态转移、导航键），单测直接驱动。
- `src/harness-panel.ts`：接线。keydown 捕获段里先于 Skill 候选处理导航与接受；文档 / 选区变化、IME 收尾时同步；失焦、重置、组合开始时关闭。
- `src/main.ts`：注入 `mentionSources`（文件 = `vaultFilePaths`；目录 = `tree.dirPaths()`，树未就绪时为空）。
- `src/tree.ts`：`dirPaths()` 与 `hasDir` 读同一份模型。

## 2. 插入形态（与路径链接口径对齐）

| 条目 | 插入文本 |
|---|---|
| 文件 `notes/plan.md` | `notes/plan.md ` |
| 目录 `notes` | `notes/ ` |
| 含空白 `my notes/plan a.md` | `` `my notes/plan a.md` `` + 空格 |

依据：路径链接识别纯文本与行内代码里的路径，目录单尾斜杠可识别（`harness`「输出中的 vault 路径可点击」）；路径引用纪律要求「引用目录时说清是目录」，尾斜杠承担这一点。含空白的路径在路径链接里本就不识别（既有边界，不改）；包进反引号只是让模型看清起止。路径本身含反引号时用双反引号加内侧空格定界。

## 3. 触发

从光标往回找 `@`，中间不得有空白或另一个 `@`。`@` 前一个字符用**放行集**判（评审 r1 P2-1）：行首、空白、中日韩文字与全角标点、开括号、引号才触发；邮箱、URL 路径（`medium.com/@alice`）、`:@`、`@@` 一律不触发。排除集写法漏过 `/` 与 `:`，URL 贴进来按 Enter 会被候选吞掉，所以改成放行集。查询为空也弹（全量候选）。零命中不显示浮层，此时 `Enter` 照常发送、`⌃N` / `⌃P` 归还 composer 的渲染行移动（候选类登记的例外）。

## 4. 浮层

DOM 用 wikilink 候选的类名（`lumir-link-suggest` / `-list` / `-item` / `-dirs` / `-name`），附加 `lumir-hp-path-menu` 作定位钩子；挂 `body`、`position: fixed`，不新增滚动容器档位或视觉 token。放置：水平按 caret 走 `placeOverlay` 的 list 档；垂直在面板内夹取，下方放得下先下方，否则取空间大的一侧，下方不越过控制行顶缘（与 Skill 候选同一约束）。游标揭示复用 `revealElementWithin`。

## 5. 不触发读取

接受只 dispatch 一次文本替换（`userEvent: input.path-mention`），不调用任何 IPC。视觉场景在接受前后对比 invoke 命令名，断言没有读取 / 打开 / 发送类命令。

## 6. 已知边界

- 含空白的路径在模型回复里不可点（路径链接既有边界）。
- 惰性目录下的文件不进候选（快速打开索引的既有口径）；惰性目录本身在候选里，其子目录在文件树取回那一层后才进候选。
- 视觉：浮层沿用 wikilink 候选的既有外观，无新视觉设计；无原型。

## 7. 性能（评审 r1 P2-2）

链路：`syncPathMentionState` 先判 token，没有 `@` 查询就返回，不碰候选来源；只取光标所在行，不在每键 `doc.toString()`。有查询时经 `createPathMentionIndexCache`：来源句柄的 `key` 是两个版本号（文件索引在装载时、以及增量批次让文件集合真的变化时递增；文件树模型在条目增删、改名、类型变化时递增；内容修改两边都不递增，免得自动保存与 agent 写文件反复重建索引），key 不变就复用已折叠、已排序的索引；加字查询在上一轮未满上限的结果里继续筛；扫到 100 条即停。索引重建由面板在 composer 持焦与文档变化时排空闲任务预热，不落在按键上。

读数：2027-01-01 14:21，Node v26.13.1，本机 load 3.5；合成 10 万文件 + 500 目录；每项预热一轮后量 20 轮取均值。脚本 `/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/jan01/at-path-perf.mjs`（git 外）。

| 情形 | 每键耗时 |
|---|---|
| 不打 @（普通句子逐字） | 0.0002 ms |
| 只打 @（空查询） | 0.0023 ms |
| @n → @note-05 逐字 | 0.0065 ms |
| @area-1 → @area-123/ 逐字 | 0.124 ms |
| @zzz 零命中后继续打字 | 0.081 ms |
| 索引重建（空闲预热，不在按键上） | 27.7 ms / 次 |

按键上的最坏读数 0.124 ms，目标 5 ms。读数只含纯函数链路，不含 CodeMirror 渲染与浮层 DOM 重建（浮层至多 100 行）。

边界：`@` 恰好在预热完成前打出时，首键同步补建一次索引（约 28 ms，只一次）。预热在 composer 获焦与每次文档变化时排队，正常输入节奏下先于 `@` 完成。
