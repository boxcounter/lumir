## ADDED Requirements

### Requirement: 嵌套列表悬挂缩进的内容列递推

md 模式下，解析树归属为列表项（`ListItem`）的任意行（项首行与真续行；裸 marker 行的文本模式
特判走自己的前缀列 + marker 宽口径，不在本条）的内容列（`--lp-list-body`，正文起点）SHALL 按
单位数递推：顶层项的内容列 = 本组 marker 宽；嵌套项的内容列 = **父项所属组的内容列 + 1 个
marker 宽度单位 + 本组 marker 宽**。marker 宽度单位 SHALL 是当前层标记字号下数字 `0` 的宽度
（组模型与 canvas 测量见 `src/preview/lists.ts`）。该嵌套增量 SHALL 恒为 1 个单位——MUST NOT
随嵌套深度、列表类型（ul / ol / task）、显示 marker 的位数（`-` / `9.` / `10.` / `100.`）、
字号或主题改变，MUST NOT 由新增配置项调整。

同一列表组的内容列 SHALL 按组内最大显示 marker 预分配（组内各项内容列一致）；marker 盒的
右缘 SHALL 与同一行的内容列对齐，正文文本左缘 SHALL 落在内容列（悬挂）。本 requirement
MUST NOT 改写文档字节（源码缩进、marker 字符与空白逐字节不变，ADR 0003 §3 铁律），MUST NOT
改变解析树中的嵌套深度，也 MUST NOT 改变 TAB / SHIFT+TAB、Enter 续行等源码缩进规则。

#### Scenario: 四层嵌套逐层一个单位

- **WHEN** 打开四层嵌套的无序列表（`- L1` / 2 空格 `- L2` / 4 空格 `- L3` / 6 空格 `- L4`）
- **THEN** 每层内容列 = 父层内容列 + 1 个 marker 宽度单位 + 本层 marker 宽；四层的嵌套深度
  保持 1 / 2 / 3 / 4，源码与渲染前逐字节相同

#### Scenario: 多位 marker 与任务项不改变系数

- **WHEN** 打开 `100.` → `10.` → `9.` → `- [x]` 的四层嵌套，或同一组内 `9.` / `10.` / `100.`
  混排
- **THEN** 每一层仍只增加 1 个 marker 宽度单位（组内混排时该组内容列按组内最大**显示** marker
  宽预分配，后续项的源码数字不参与，组内各项一致）；marker 右缘与正文左缘落在同一内容列，
  文档逐字节不变

#### Scenario: 主题与字号只缩放单位、不改系数

- **WHEN** 在 light / dark / eink 三个主题下，以及把编辑器字号提高一档后，打开同一份嵌套列表
- **THEN** 内容列递推仍成立：单位像素随字号变化，但「父内容列 + 1 个单位 + 本层 marker 宽」
  的系数恒为 1；主题切换不改变任何横向几何
