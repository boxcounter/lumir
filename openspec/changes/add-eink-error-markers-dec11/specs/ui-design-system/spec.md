# ui-design-system 增量规格

> 起草注记（非规格正文）：本 change 解决 eink 下错误呈现与正文不可区分的问题。方案选择（B）与标记范围（仅 eink）是待 Alex 裁决的默认值，裁决结果不同时本文件随之改写，见 proposal「裁决点」。

## ADDED Requirements

### Requirement: 错误态在 eink 下的单色表达

eink 主题下，界面错误呈现面 SHALL 以**非色彩手段**与普通文字区分，MUST NOT 引入彩色或新增灰度。错误呈现面包括：设置面板的字段错误句、行级错误句、错态输入框、顶部错误横幅与底栏错误状态；harness transcript 的错误行；错误 toast。具体口径：

- 错误句 SHALL 带前缀字形「✕」（对辅助技术隐藏，可见文本不依赖它）与 `--fw-semibold` 字重。
- 块级错误（字段错误句、行级错误句、harness 错误行）SHALL 带 3px 实心 `--text` 左条。
- 错态输入框的边线 SHALL 为 2px 实心，粗于同页普通输入框的 1px。
- 错误横幅 SHALL 带 5px 左条，其余边 1px；底栏错误状态 SHALL 带字形与半粗字重。
- 线宽 SHALL 取整数像素；MUST NOT 依赖 1.4px 与 1px 的差别表达错误。

toast SHALL 提供 `error` 档，与 `neutral`、`success` 并列：错误档 SHALL 带前缀字形与左条（左条取 toast 前景色），停留时长 SHALL 与带动作按钮的 toast 相同。失败出口（经 `errorText` 渲染的提示）SHALL 使用错误档。

light 与 dark 的错误呈现 SHALL 保持现有外观不变（颜色加既有结构），本 requirement 的标记只在 `data-theme="eink"` 下生效。

#### Scenario: eink 下字段错误句与提示句可区分

- **WHEN** 以 eink 主题打开设置面板，新增一条 provider 并把 id 填成含大写字母与空格的值，保存被后端拒绝
- **THEN** 字段错误句的计算样式带 3px 左条、字重 600、前缀「✕」；紧邻的提示句 `.lumir-set-hint` 不带任何一项；错态输入框边线为 2px、同页其他输入框为 1px

#### Scenario: light 与 dark 的错误呈现不变

- **WHEN** 以 light 或 dark 主题触发同一个字段错误
- **THEN** 字段错误句、输入框边线、底栏状态的计算样式与本 change 之前逐值相同，页面不出现「✕」前缀与左条

#### Scenario: eink 下错误 toast 与普通 toast 可区分

- **WHEN** eink 下依次出现一条普通提示与一条错误提示（如会话清单读取失败）
- **THEN** 错误 toast 带前缀字形与左条，普通 toast 不带；错误 toast 在 8 秒后消失，普通 toast 在 3.5 秒后消失

#### Scenario: 全屏无彩色像素

- **WHEN** eink 下渲染上述全部错误呈现面
- **THEN** 渲染结果中没有任何彩色像素，且除既有灰档外不出现新灰值
