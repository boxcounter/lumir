## MODIFIED Requirements

### Requirement: Harness composer、空态与运行提示排版

composer 输入 SHALL 以 `calc(var(--fs-body) * var(--lumir-hp-scale, 1))` 与 `var(--lh-chat)` 呈现，默认
计算值为 15px/1.58；min-height SHALL 为 48px，padding SHALL 为 10/12/4px。placeholder SHALL 取
`--text-2`，top / left 分别为 10/12px，与首行输入位置一致。既有 max-height、纵滚、控制行、焦点、CodeMirror
文本 / 选区 / IME 与发送行为 MUST NOT 改变。composer 与其外侧 MUST NOT 获得 720px 固定宽或阅读宽上限。

空态容器 SHALL 为 13px/1.58、`--text-2`、24px padding；现有居中方式与容器几何不变。空态内容 SHALL
是紧凑的动作 tips（至少 ⌘⇧A 展开 / 收起 Harness 面板与 Quote to chat 两条），MUST NOT 引入大卡片、
按钮、输入框或新的视觉层；tips 内部字号可小于容器字号，但 MUST 沿用既有 token。MUST NOT 重做空态
容器的几何与排版基线。运行阶段提示 `.lumir-hp-stage` SHALL 取 `--text-2`；其位置、既有不定态进度、
动画与交互不变，进度区移动明确不属于本 requirement。

有序承接 SHALL 固定为 `fix-harness-approval-visibility-nov23` → 本 change →
`move-harness-progress-to-output-tail-nov23`。前置审批可见性 change 未归档且 `--archived` 审计未 PASS 时，
本 change MUST NOT 施工；前置阶段色 `--text-3` 由本 change 改为 `--text-2`。本 change 未归档、审计未 PASS
且新 idle 基线未经 Alex 批准落盘时，后续尾行 change MUST NOT 施工。后续 change SHALL 继承本 change 的
阶段 `--text-2`、16px gap、`16px 16px 12px` transcript padding 与空态排版，不得恢复旧值。

后续尾行 change 若仍取 2px 净间距，SHALL 把旧 `calc(var(--sp-2) - var(--sp-4))` 重算为
`calc(var(--sp-2) - var(--sp-8))`；仅在后续 change 把空态改为绝对定位时，四边 SHALL 按新 transcript
padding 取 `top/right/left:var(--sp-8); bottom:var(--sp-6)`，并继承 13px/1.58、`--text-2`、24px padding。
其“idle 零漂移”SHALL 只相对本 change 后的新 idle 基线判定。

#### Scenario: composer 默认计算值与 placeholder 对齐

- **WHEN** composer 为空并随后输入首行文字
- **THEN** 输入计算字号 / 行高为 15px / 23.7px、min-height 为 48px、padding 为 10px 12px 4px；
  placeholder top/left 为 10px/12px、颜色为 `--text-2`，与首行行位一致；输入后 placeholder 退场，
  空态与首行输入态不出现异常高度跳变

#### Scenario: composer 不被 720px 封顶

- **WHEN** 分别在 1200×800、1800×900、2400×1000 视口打开 Harness
- **THEN** composer 外侧 padding 为 12px 16px 16px，composer 随 pane 可用宽伸缩；超宽组 composer 实际宽
  >720px，且输入、模型 chip、ctx 读数与发送钮均在 Harness 内，无横向控制行溢出或遮挡

#### Scenario: 空态与运行提示只改指定排版

- **WHEN** 分别查看空会话与工具循环进行中的 Harness
- **THEN** 空态容器为 13px/20.54px、`--text-2`、24px padding，现有居中方式不变；容器内是紧凑
  tips（无按钮 / 输入框），旧长提示文字不在场；阶段提示为 `--text-2`，不定态进度与阶段位置、
  动画和运行行为保持原样

#### Scenario: 后续尾行 change 按本 change 的新几何承接

- **WHEN** 前置审批可见性 change 和本 change 已依次归档且审计 PASS，本 change 的新 idle 基线已获 Alex
  批准并落盘，随后 `move-harness-progress-to-output-tail-nov23` 开始施工
- **THEN** 尾行阶段提示继承 `--text-2`，不恢复 `--text-3`；2px 净间距按 16px gap 使用
  `calc(var(--sp-2) - var(--sp-8))`；空态绝对定位四边使用 `sp-8/sp-8/sp-6/sp-8`，并继承本 change 的
  13px/1.58、`--text-2`、24px padding；其 idle 对拍使用本 change 后的新基线，不使用旧 8px gap、
  `8/8/4px` transcript padding 或旧空态配方

## ADDED Requirements

### Requirement: Harness 空态 tips 与显式新建会话焦点

Harness 面板在空 transcript 时 SHALL 显示紧凑的动作 tips，至少包含「⌘⇧A 展开 / 收起 Harness 面板」
与「Quote to chat」两条；键位字形 SHALL 从产品默认绑定表派生（tips 展示档可用修饰键间距），
MUST NOT 在面板源码硬编码字形。tips SHALL 复用既有 `.lumir-hp-empty` 容器、字号 / 颜色 token 与
空态几何，MUST NOT 引入大卡片、营销式空态、按钮或输入框；旧的长提示文案 MUST NOT 再上屏。
tips 文案 SHALL 随界面语言重取，MUST NOT 保留旧语言快照。

用户通过标题栏 harness 段显式新建会话时，在 `harness_new_session` 成功、发起时的 view 世代与
vault 仍匹配、且既有 `preserveComposerAcrossSessionSwitch` 执行后，系统 SHALL 把焦点交给 composer。
该焦点移交 MUST NOT 清空或重建 composer 的文字、引用 / 图片 / 消息摘录卡片、Skill 引用、光标或
撤销历史；下一次发送仍进入新会话。失败回包、迟到回包（view 世代已前进）、切 vault、恢复 / 切换
历史会话与面板销毁路径 MUST NOT 抢焦点。

#### Scenario: Harness 空态显示紧凑 tips

- **WHEN** 打开 Harness 面板且 transcript 为空
- **THEN** 空态容器内显示 ⌘⇧A 展开 / 收起 Harness 面板与 Quote to chat 两条紧凑 tips，键位字形由
  默认绑定表派生；旧长提示文字不在场；没有按钮、输入框或大卡片，容器几何与既有空态基线一致

#### Scenario: 显式新建成功后 composer 获得焦点

- **WHEN** composer 已有文字 / 卡片 / Skill 引用 / 撤销历史，用户点击「新会话」并等到成功回包
- **THEN** transcript 清空，composer 的内容与 history 原样保留，焦点落在 composer；下一次发送进入
  新会话

#### Scenario: 失败 / 迟到 / 历史恢复不抢焦点

- **WHEN** `harness_new_session` 失败，或回包到达前已切 vault / 恢复历史会话，或在历史会话浮层
  选择一项恢复
- **THEN** 焦点留在触发控件或当前视图，MUST NOT 被交回 composer；文档、composer 内容与草稿不变
