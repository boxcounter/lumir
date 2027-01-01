## MODIFIED Requirements

### Requirement: 标签栏的显示与形态

系统 SHALL 按 **pane** 各自承载标签条：每个文档 pane 拥有自己的标签条（显示该 pane 的标签
子列表），标签子列表的并集等于该 vault 打开的全部标签。**单 pane 常态下标签条 SHALL 维持
pane 化之前的呈现位置与几何逐像素不变**（位于标题栏内）；双 pane 时标题栏的标签区 SHALL
左右分区为两槽——左槽承载左 pane 的标签条、右槽承载右 pane 的标签条，两槽分界 SHALL
跟随分隔条（右槽左缘对齐分隔条 hairline，口径见 `ui-design-system` 的「应用骨架布局」），顶部恒为一条横带（MUST NOT 出现第二条横带）。
双 pane 时标题栏右簇 SHALL 同步退让（harness 开关钮隐藏；产品标识块在 traffic 区，不退让；定义见
`ui-design-system` 的「应用骨架布局」），单 pane 全量在场。标签 MUST NOT 出现在其所属 pane
之外的标签条上。

显示判据 SHALL 为「该 pane 至少有一个文件已打开」：单 pane 且一个标签时也 SHALL 显示
（它承载 dirty 点与位置上下文）；某 pane 没有任何带路径的会话时该 pane 的标签条区域
SHALL 呈该 pane 的空态（见 `pane-layout` 的空 pane 口径）；全部 pane 都没有会话时标签区
SHALL 隐藏，标题栏只剩 traffic 灯区与动作钮。

每个标签 SHALL 显示：文件名（vault 相对路径的 basename，读屏名带上该标签自己的未保存状态）、
激活态高亮（per pane：各 pane 恰有一个激活标签）、逐标签的 dirty 点、逐标签的关闭按钮。
标签标题的字形 SHALL 只由「在所属 pane 内是不是前台」决定——MUST NOT 存在表示「预览 /
临时」的第二种标题形态（pin 只通过图标与读屏名表达，不构成第二种标题字形）。标签的悬停提示 SHALL 给出完整的 vault 相对路径。标签形态 SHALL 取
design tokens：高 29px、max-width 230px、圆角 7px；激活标签 SHALL 是全界面唯一带投影的元素
（`--shadow-pop`，per pane 各一个），eink 主题下投影退场、改 1.4px 实心黑描边（eink 降级
规则 ⑦⑧）。
**pin 标签不引入第二种标题形态或更窄的槽位**：它 SHALL 与普通标签同样显示文件名与同样的
max-width、内边距、字号与圆角，只在文件名之前、只读锁图标之前多一枚 pin 图标（与只读锁图标
同一细线工艺：10×10、`currentColor`、1.3px 描边、带 `aria-hidden`，颜色取既有 `--text-2`，
不新增 token）。pin 图标 MUST NOT 替代文件名，也 MUST NOT 用文字后缀表达 pin 状态；读屏名
SHALL 另外表明该标签已 pin（不得只靠图标传达）。vault 外只读标签不能 pin，MUST NOT 出现 pin
图标。标签显示顺序 SHALL 按「pin 标签在最左（按 pin 顺序）、其余标签按打开顺序」排列（见「pin
标签的固定位置与生命周期」）。

标签溢出时 SHALL 用横向滚动承载；本版 MUST NOT 做拖拽排序（pin 顺序不经拖拽改变），MUST NOT
做标签预览浮层；split view 已由既有 change 提供（per-pane 标签条是 split view 的承载形态）。

#### Scenario: 单标签也显示

- **WHEN** vault 已装载且只打开了一个文件（单 pane）
- **THEN** 标签区可见于标题栏内（位置与几何与 pane 化之前逐像素一致），该标签为激活态
  （带投影或 eink 描边）

#### Scenario: 空态隐藏且不占行高

- **WHEN** 没有任何文件被打开（单 pane、空标签列表）
- **THEN** 标签区隐藏，标题栏只剩 traffic 灯区与动作钮；编辑器正文区的高度不因标签有无而变化
  （标签位于标题栏内，标题栏高度恒定）

#### Scenario: dirty 与预览态在标签上可见

- **WHEN** 某标签有未保存修改
- **THEN** 该标签显示 dirty 点，其读屏名包含「（未保存）」；同一时刻标签栏上 MUST NOT 出现
  第二种标题字形（「预览态」形态已随预览机制退场，本 scenario 名保留自 M149，断言收敛成上面
  这条否定式）

#### Scenario: 双 pane 时标题栏标签区左右分区

- **WHEN** 双 pane，A 开着 `a.md`、`b.md`（前台 a），B 开着 `c.md`
- **THEN** 标题栏标签区呈左右两槽：左槽显示 a、b 两条（a 激活），右槽显示 c 一条（c 激活）；
  两槽分界跟随分隔条（右槽左缘对齐分隔条 hairline），顶部恒为一条横带；`c.md` MUST NOT 出现在左槽；收起 pane 后
  标签区回到单 pane 形态（位置与几何与常态逐像素一致）

#### Scenario: pin 标签沿用普通标签的宽度规则且仍显示文件名

- **WHEN** 把一个普通标签 pin（单 pane、空间充足）
- **THEN** 该标签仍显示文件名（不是仅图标 / 首字），沿用同一套 max-width 230px、flex 收缩与
  内边距规则（只为多出的 pin 图标让出 10px + 5px gap），标题字形与普通标签相同；只多一枚
  `aria-hidden` 的 pin 图标，读屏名加上已 pin 的状态

#### Scenario: pin 标签排在本 pane 最左并按 pin 顺序

- **WHEN** 某 pane 按打开顺序有 A、B、C 三个标签，依次 pin C、pin B
- **THEN** 标签栏显示顺序为 C、B、A（已 pin 的两个在最左，先 pin 的 C 在前，未 pin 的 A 在后）；
  标签总数不变
