# keymap-commands 增量规格

> 起草注记（非规格正文）：新增命令 `table.toggle-fullscreen-wrap`，是表格全屏折行钮的键盘入口。形态照
> `table.toggle-fullscreen` 的既有 requirement（全局作用域、默认不绑键、命令级门）。

## ADDED Requirements

### Requirement: 表格全屏折行命令——table.toggle-fullscreen-wrap

系统 SHALL 提供命令 `table.toggle-fullscreen-wrap`，承担「切换表格全屏遮罩内的折行态」，命令 id SHALL 为
`table.toggle-fullscreen-wrap`，作用域 SHALL 为 `global`，**默认不绑键**并 SHALL 登记进默认不绑键清单
（`src/keys.ts` 的 `KEYLESS_COMMAND_IDS`）——「默认不占键位」是要签字的决定：折行是低频的阅读辅助，
用户按需经 `[keys]` 绑定。作用域取 `global` 的理由与 `table.toggle-fullscreen` 相同：遮罩打开时焦点在遮罩内
（不在编辑器内容区内），`editor` 作用域不会命中。实现 SHALL 落在装配层（`src/main.ts`），折行能力本体
SHALL 在表格全屏模块（`src/table-fullscreen.ts`）及其求解模块里。

命令 SHALL 带命中条件，由**命令级门**（`KeymapContext.commandGate`）承担：仅当表格全屏遮罩已打开
**且**折行钮当前存在（快照表格自然宽超过可用宽度）时命中并切换折行态；否则 SHALL NOT 消费事件
（不 `preventDefault`）。该命令 SHALL 进 `COMMAND_IDS` 与 `GLOBAL_COMMAND_IDS`，SHALL 在命令面板登记
（读屏名与别名取 `文案-Copy.md` 新词条），`[keys]` 配置 SHALL 能对它绑定 / 重绑 / 解绑，
`app.describe-bindings` 面板 SHALL 列出它：默认不绑键时显示「未绑定」并沿用既有说明口径，MUST NOT 让
命令从视野里消失。

#### Scenario: 表的不变量在新命令登记后仍成立

- **WHEN** 装配应用并对账 `COMMAND_IDS`、`KEY_BINDINGS` 与 `KEYLESS_COMMAND_IDS` 三者
- **THEN** 表内无重复绑定、每条命令恰好满足「有绑定」或「在默认不绑键清单里」之一、清单里没有
  `COMMAND_IDS` 之外的 id、清单与绑定表无交集，装配不抛错；新命令在默认不绑键清单里

#### Scenario: 默认不绑键时面板与配置都能看到它

- **WHEN** 不在任何 `[keys]` 覆盖下按 `⌘/` 打开键位面板；另一轮用 `[keys]` 给该命令绑一个组合后再按 `⌘/`
- **THEN** 第一轮面板里有该命令一行、键位列显示「未绑定」并注明「默认不占键位，可经 `[keys]` 绑定」；第二轮显示新绑定，且绑定后在遮罩打开且折行钮存在时生效

#### Scenario: 命中条件不满足时不消费事件

- **WHEN** 遮罩未打开时、或遮罩已打开但表格放得下（无折行钮）时，执行该命令对应的键位
- **THEN** 事件不被消费（原样留给原生路径），文档与选区不变，折行态不变
