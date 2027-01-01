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

从光标往回找 `@`，中间不得有空白或另一个 `@`；`@` 前一个字符是 ASCII 字母数字或 `_` `.` `-` 时不触发（`me@mail.com`）。查询为空也弹（全量候选）。零命中不显示浮层，此时 `Enter` 照常发送、`⌃N` / `⌃P` 归还 composer 的渲染行移动（候选类登记的例外）。

## 4. 浮层

DOM 用 wikilink 候选的类名（`lumir-link-suggest` / `-list` / `-item` / `-dirs` / `-name`），附加 `lumir-hp-path-menu` 作定位钩子；挂 `body`、`position: fixed`，不新增滚动容器档位或视觉 token。放置：水平按 caret 走 `placeOverlay` 的 list 档；垂直在面板内夹取，下方放得下先下方，否则取空间大的一侧，下方不越过控制行顶缘（与 Skill 候选同一约束）。游标揭示复用 `revealElementWithin`。

## 5. 不触发读取

接受只 dispatch 一次文本替换（`userEvent: input.path-mention`），不调用任何 IPC。视觉场景在接受前后对比 invoke 命令名，断言没有读取 / 打开 / 发送类命令。

## 6. 已知边界

- 含空白的路径在模型回复里不可点（路径链接既有边界）。
- 惰性目录之下本会话未取回的条目不在候选里；惰性文件本身也不在（快速打开索引的既有口径）。
- 视觉：浮层沿用 wikilink 候选的既有外观，无新视觉设计；无原型。
