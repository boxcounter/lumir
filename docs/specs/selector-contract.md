# 选择器合同（游标 / 武装 / 揭示 / ARIA）

> 适用面：所有「输入 → 候选列表 → 接受或发送」的浮层选择器。当前已接入的实现是 harness Skill
> 候选（[skill-menu.md](skill-menu.md)）与行内 `[[` 候选（`openspec/specs/wikilink-suggestion/spec.md`）；
> Quick Open / TOC / Vault 切换器按本合同的转移与不变量分阶段接入，接入前各自的 living spec 仍是
> 行为真源。
>
> **导航键、关闭与焦点**（↑↓ ≡ ⌃N/⌃P 的共用实现、Esc ≡ ⌃G、持焦与归还、组合期让路、浮层登记表）见
> `openspec/specs/keymap-commands/spec.md` 的「浮层的统一导航合同」，实现在 `src/popup-nav.ts`、登记表在
> `src/popup-registry.ts`；本文只管游标转移与不变量，两处不各说各的。
>
> 本文只固定**转移语义与不变量**，不固定各表面的初态策略、空态策略与视觉呈现——那些按任务不同，
> 登记在各表面自己的 spec 里。来源：Alex 2026-11-25 对 Skill / wikilink 两个选择器缺陷的裁决
> （「选择器按推荐」），以及 [渲染/交互缺陷合同先行规则](../process/rendering-defect-contract-first.md)。

## 术语

| 术语 | 定义 |
|---|---|
| `items` | 当前可激活项的有序列表；分隔线、空态行、删除钮等非可激活件不进列表 |
| 游标（`highlighted` / `cursor`） | 唯一的「当前行」。打开即有，`items` 非空时 MUST NOT 为无 |
| 武装（`armed`） | 接受键（Enter / Tab 等）是否作用在当前行上。`items` 非空时必须与游标同时成立，见 C4 |
| 标记（`marker`） | 当前 / 已提交项的身份（TOC 的当前段、Vault 的当前 vault 等），不是游标 |
| 真实 clip | `menuRect ∩ 祖先裁切矩形 ∩ 视口`。对 Skill 是 `menuRect ∩ panelRect ∩ viewport`；对 `position: fixed` 的 wikilink 是 `menuRect ∩ viewport` |
| 滚动口 | 真正持有 `overflow: auto` 的元素（Skill 菜单自身、wikilink 的 list）。揭示只写它的 `scrollTop` |

## 输入分布

判据不得只覆盖一个用例。相关输入维度为：

- **列表长度**：单项、恰好一屏、超出一屏；游标在首项、中间项、末项。
- **可见窗口**：滚动区在顶部、中部、底部；真实 clip 的上下缘都被祖先或视口收窄。
- **驱动方式**：方向键、⌃N / ⌃P、指针移动、二者交替、异步结果晚到、IME 组合。
- **主题与缩放**：light / dark / eink；共享字号缩放改变行高。

## 不变量

### C1 — 单一游标，ARIA 与它逐拍一致

`items` 非空时任意时刻 SHALL 恰好有一个游标：可见标记至多一个，`aria-selected="true"` 的 option
至多一个，焦点宿主的 `aria-activedescendant` SHALL 指向同一个 option 的 id（无游标时三处同时为空）。
`aria-current` 只表示**已提交 / 当前项**（标记），MUST NOT 拿来表示游标；两者在同一列表里并存时，
MUST 能同时读出「现在在哪」与「按 Enter 会做什么」。

### C2 — 盒必须先等于真实 clip

菜单盒 SHALL 完整落在真实 clip 内：盒的上下缘不得越过任何裁切祖先的矩形与视口。祖先高度不足时
SHALL 收缩菜单自己的 `max-height`，MUST NOT 让盒底伸到裁切区外面——被裁区里的行物理上无法靠
`scrollTop` 搬进屏幕，任何「揭示算法」在盒越界时都只是假绿。

Skill 候选允许向上覆盖 transcript；垂直夹取宿主 SHALL 是**面板**（`.lumir-harness`，`overflow: hidden`
的持有者），MUST NOT 是 composer 区。行高与高度估算 MUST 取实测值，MUST NOT 另留一份硬编码行高。
`max-height` 上限的唯一真源是 CSS；该上限 MUST 取实测的受约束高度，MUST NOT 把 `getComputedStyle`
的字符串按 px 解析（百分比等非 px 计算值会被静默误读）。真实 clip 变化（窗口缩放、祖先尺寸变化、同状态
回包）后 SHALL 按新 clip 重新夹取；这种重排 MUST NOT 重建 items、MUST NOT 改动游标，也 MUST NOT 顺手把
用户手动滚开的滚动口拉回游标项——揭示的时机按 C3（只有游标改变，或重排前完整可见的游标被新几何挤出带
时才揭示）。

### C3 — 最小揭示：带内不动，越界留一行上下文

游标改变后，游标 option SHALL 完整落在**真实 clip**（扣掉滚动容器的边框与 padding）内。
唯一的例外是**跨拍放置窗口里用户更晚的滚动**（见下）：它只让本次揭示让位，不改变本条对下一次游标
变化的约束。

- 已完整落在带内 ⇒ 滚动口的 `scrollTop` MUST NOT 改变。
- 越界 ⇒ 只滚动到带边缘，并在游标与带边缘之间保留**一行上下文**（一行 = 当前 option 的高度）。
  带高 ≥ 2 行时留满一行；带高不足 2 行时把剩余空间（带高 − 一行）全部留给上下文；带比一行还窄时
  余量取 0，目标比带还高时对齐上缘。
- 首尾 ⇒ 自然 clamp 到 `[0, scrollHeight − clientHeight]`，MUST NOT 补人造空白。
- 揭示 MUST NOT 滚动整页、transcript、编辑器或 composer；MUST NOT 移动 composer caret。
- 重排内部为测量清空 `max-height` 等动作造成的瞬时钳制 MUST NOT 泄漏到揭示判据：滚动口的 `scrollTop`
  SHALL 在定高后恢复，已完整可见目标 MUST NOT 因此改变位置。
- 揭示的**时机**同样受约束：只有游标改变、或重排前已完整可见的游标被新几何挤出带时 SHALL 揭示。
  同状态回包、窗口 / 祖先尺寸变化等没有游标变化的重排 MUST NOT 为「顺手对齐」把用户手动滚开的滚动口
  拉回游标项——用户滚开是在读别处，稳定阅读优先于「游标永远在视野里」；resize 也不例外，它只为
  「原本可见的游标被裁掉」补揭示，MUST NOT 借机回弹到高亮首项。
- 「重排前已完整可见」SHALL 按**上一次放置确立的几何**判定：上一次放置后游标完整在带内，且此后用户
  没有滚动过该滚动口（`scrollTop` 仍等于上次放置留下的值）。MUST NOT 按几何变化后的 clip 判定——resize /
  祖先收缩的事件到达时浏览器已把新尺寸应用到 clip 上，按变化后的 clip 判会把「原本可见、被新几何挤出」
  读成「原本就不可见」，正分支永远漏揭示、游标被留在带外。
- 放置跨拍（read / write 分拍）时滚动口 SHALL 全程保持可滚，窗口里的用户滚动 SHALL 生效；写拍 MUST NOT
  用分拍前的旧 `scrollTop` 覆盖窗口里滚到的新位置，MUST 按写拍此刻的真实位置恢复。首次放置完成前
  SHALL 先给滚动口一个可滚盒（上限取放置上限），MUST NOT 以自然高展开——不可滚时滚动会被浏览器钳成 0。
- **跨拍窗口里的用户滚动优先（唯一例外）**：游标改变到揭示写拍之间若跨帧，而用户在窗口里已经主动滚动
  该滚动口，本次揭示 SHALL 让位——写拍 MUST 采用用户此刻的真实 `scrollTop`，游标 option 允许停在带外，
  直到下一次游标变化或用户自己再滚。这是**用户动作更晚 + 稳定阅读优先**，MUST NOT 被解读为「游标
  可见性保证失效」：没有更晚的用户动作时本条照常成立，窗口结束后的下一次游标变化仍 SHALL 把新 option
  完整落回带内。放置在同一拍内完成、滚动无法插入写拍窗口的表面（当前 Skill 候选即是）不满足例外的
  成立条件，没有这个让位。

**场景——跨拍窗口里用户先滚**（`tests/visual/scenes/wikilink-suggestion.spec.ts` 的两条 T1 用例）：

- **WHEN** 长列表跨拍放置（首次打开，或游标刚改变后的一次重排）时，用户在写拍之前把列表滚到别处，
  活动行被滚出带外。
- **THEN** 写拍后 `scrollTop` 等于用户滚到的位置，活动行不被「补揭示」搬回；游标本身仍是同一个 option。
- **AND** 用户再按一次 `↓` / `↑` 改变游标 ⇒ 新游标完整落在真实 clip 内并保留一行上下文；让位只属于
  已经过去的那一拍。
- **对照** 窗口里没有用户滚动 ⇒ 写拍 MUST NOT 以「也许滚过」为由跳过游标揭示。

推导这条规则的两个反例：每次居中会让列表每按一键都动、并让静止指针下的行被换掉；只在滚动口边缘
贴边（零余量）则选中项永远贴边、下一项直接消失。

### C4 — 有效高亮即接受（`highlighted` ⇒ `armed`）

`items` 非空时游标与武装 MUST 同时成立：`armed` 不再是「用户是否显式承诺过」的独立状态，而是
「当前游标可否被接受键使用」的观测位；实现 MUST NOT 出现「有游标但未武装」的中间态（Alex
2026-11-26 对 Skill 候选的裁决，`fix-skill-enter-accept-nov26`）。

| 事件 | `highlighted` | `armed` |
|---|---|---|
| 候选打开 / query 变化 | 自动：全名项 > 按名字保留 > 首项 | 真（与游标同时成立） |
| 同一 token 的重复同步（前缀未变） | 保留 | 真 |
| 方向键 / ⌃N / ⌃P | 移动（到端停住、不环绕） | 真 |
| 指针真实移动（`mousemove`） | 跟随到指针下的行 | 真 |
| 异步结果晚到（catalog / 索引） | 按名字保留 > 全名项 > 首项 | 真；接受的仍是按名字保留的同一项 |
| 组合期 | 候选关闭 | 候选关闭 |

规则细化：

- 接受键作用于 `items[highlighted]`；`items` 非空时无修饰接受键 MUST 激活该 item，MUST NOT 以
  「未显式导航」「不是全名」「候选不唯一」为由改走发送或原生语义。
- `items` 为空或候选关闭时，接受键按各表面的默认语义处理（发送普通文本 / 原生 Tab / 关闭等），
  MUST NOT 激活任何 item。
- 异步回包 SHALL 按名字保留游标与接受目标，目标消失才回落（全名项 > 首项）。接受动作在按键时刻定格目标：晚到
  回包 MUST NOT 把已接受的目标换成另一项，MUST NOT 重开已关闭的候选或改写承载面的文本。
- 命名边界：`/tmp` 这类路径前缀不再享有「不武装」豁免——有候选时它按当前高亮接受（唯一候选
  `tmp-acc` 即被接受），无候选或用户先关闭候选时才是普通文本。判据 MUST NOT 再依赖「token 前缀
  是否逐字等于某项全名」。
- 例外登记：某表面若确实需要「高亮 ≠ 接受」（如需二次确认的破坏性操作），MUST 在自己的 spec 里
  显式登记并说明替代语义；未登记一律按本节「高亮即接受」。当前接入的 Skill 与 wikilink 均无此例外。

### C5 — IME：组合期冻结，结束后按最终文档重算一次

组合期 MUST NOT 触发候选、导航候选或接受候选；已打开的候选 SHALL 在 `compositionstart` 关闭。
`compositionend` 之后 SHALL 按**最终文档**重算一次（CM 的 pending MutationRecord 清空后），MUST NOT
在 `compositionend` 的同步路径里抢确认 `Enter`——确认拍归输入法，候选只看组合结束后的文档。

### C6 — 游标呈现：两种已登记变体，列表里只有一个游标标记

同一时刻至多一个游标标记。持焦列表类浮层的行没有行级 `:hover` 底色：指针真实移动接管游标，静止指针不夺游标（`keymap-commands`「浮层的统一导航合同」的指针接管条款）；候选类（Skill / wikilink）不在该强制范围，其悬停仍按各自规格。允许两种已登记呈现，按行形状选择，
MUST NOT 为了「统一」强行改成一种：

- **band**：单行行（Quick Open / TOC / wikilink）——`--sel` 底 + inset 1px `currentColor`；
- **bar**：两列密集行（Skill）——`--hover` 底 + 2px `--accent` 左条，eink 下另加 1px outline。

两种变体都必须满足「eink 靠线宽 / 明度而不是色相」「当前项（标记）与游标可区分」。仍保留悬停底色的候选类，
悬停底色与游标底色叠加时，游标标记的线宽 / 描边 MUST 保留。

### C7 — 键盘等价与消费口径

↑ / ↓ 与 ⌃N / ⌃P 在候选打开且非组合期时 SHALL 产生相同的下一项 / 上一项状态；到端停住、不环绕。
被消费的键 MUST `preventDefault`，且 MUST NOT 改变文档、caret 或产生撤销步；未消费的键 MUST NOT
被吞。修饰组合（Shift / Meta / Alt）与扩选语义按各表面 spec 保留。键位识别与游标移动的**唯一实现**是
`src/popup-nav.ts` 的 `popupNavIntent` / `moveCursor`（统一导航合同，登记表单测强制引用），本条只固定语义。

### C8 — 打开与关闭不改变阅读位置

候选的打开、揭示与关闭 MUST NOT 改变页面、transcript、编辑器与 composer 的滚动位置；关闭路径的
焦点口径（主动关闭交还、被动关闭不抢）按各表面 spec。

## 开放项（由接入方各自登记，不在本合同内）

- 初态策略（首项 / 标记项 / 无游标）与空态策略（`keep-open` / `close`）——Quick Open、TOC、Vault
  切换器的差异见各自的 living spec。
- 是否允许覆盖相邻内容（Skill 允许覆盖 transcript；wikilink 贴 caret 翻转）——由几何合同决定，但
  都必须满足 C2。
- 具体 token 与行距——见 [design-tokens-v1.md](design-tokens-v1.md) 与各表面 spec。

## 证伪方式

- **纯函数表驱动 + 属性矩阵**（`tests/unit/selector-reveal.test.ts`、`tests/unit/skill-menu.test.ts`）：
  揭示函数在 `scrollTop × 带内位置 × 行高 × 余量` 上断言 C3；状态机在 `事件 × 列表长度 × 前缀`
  上断言 C4。
- **浏览器几何矩阵**（`tests/visual/scenes/skill-hybrid.spec.ts`、
  `skill-visible-selection-nov25.spec.ts`、`wikilink-suggestion.spec.ts`）：oracle MUST 独立于实现
  计算真实可见带——`menuRect ∩ 全部裁切祖先 ∩ viewport`，再扣掉滚动口自身的边框与 padding；MUST NOT
  复用实现的裁剪辅助函数，MUST NOT 以候选自身的盒 / `clientHeight` 代餐（同源 oracle 只能证明实现
  与自己一致）。矩阵 SHALL 覆盖真实规模目录（超过一屏、含长描述）与两种键族、上下两个方向，**逐拍**
  同时断言（a）选中 option 完整在带内、（b）可见标记与 `aria-selected` 同项且标记可辨；只测
  `scrollTop` 变化或 AX 里存在某行 MUST NOT 作为可见判据。先证明列表真的溢出再测揭示；记录候选之外
  的滚动读数，全程不变。
- **跨拍窗口**：在 read / write 两拍之间下发滚动，断言写拍采用新位置、本次揭示让位，以及窗口之后的
  下一次游标变化仍完整揭示（`wikilink-suggestion.spec.ts` 的两条 T1 用例）。
- **状态可观测性**：候选根节点暴露 `data-armed="true"|"false"`，供机器断言「有效高亮 ⇒ 接受态」；
  Skill 候选打开且 `items` 非空时恒为 `"true"`，候选关闭时移除该属性。它不是视觉差异，MUST NOT
  被样式消费。
- 真 WKWebView 不用 AX 冒充几何断言（见各验收场景）。AX 暴露只给**必要不充分**的可见性判据：快照按
  离屏过滤暴露的行集**比像素可见区多一行**，因此「选中行文本不在快照里」⇒ 该行必然在真实可见带外
  （可判红），「在场」⇒ 只证明它进入曝光窗口、仍可能是被裁的下一行。整行 ⊆ 真实可见带、带内不动、
  留一行上下文这些**完整几何** SHALL 由浏览器几何矩阵判定，MUST NOT 用 AX 暴露冒充；截图 MUST NOT
  单独作为可见性判据（缺陷曾以「截图里没有选中标记、场景却判 PASS」的形态漏网）。
