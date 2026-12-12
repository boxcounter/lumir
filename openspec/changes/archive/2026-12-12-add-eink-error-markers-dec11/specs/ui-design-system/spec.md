# ui-design-system 增量规格

> 起草注记（非规格正文）：本 change 解决「错误在 eink 下与正文不可区分」，并按 Alex 2026-12-11 的裁决把标记扩到三个主题（方案 B；light 与 dark 保留红色）。提示条的堆叠、同文本合并、瞬态上限与容器读屏语义由 `propose-toast-stack-dec11` 规定，本文件不重复；两者 requirement 名称不同，全部 ADDED。

## ADDED Requirements

### Requirement: 错误态的非色彩标记

三个主题（light / dark / eink）下，界面错误呈现面 SHALL 以**颜色之外的手段**与普通文字区分，MUST NOT 只靠颜色。错误呈现面包括：设置面板的字段错误句、行级错误句、错态输入框、顶部错误横幅与底栏错误状态；harness transcript 的错误行；文件树重命名的行内错误；崩溃备份失败横幅；错误提示条。具体口径：

- 错误句 SHALL 带前缀字形「✕」（对辅助技术隐藏，可见文本不依赖它）与 `--fw-semibold` 字重。
- 块级错误（字段错误句、行级错误句、harness 错误行）SHALL 带 3px 实心 `--danger` 左条。
- 错态输入框的边线 SHALL 为 2px 实心 `--danger`，粗于同页普通输入框的 1px。
- 错误横幅 SHALL 带 5px `--danger` 左条，其余边 1px；底栏错误状态 SHALL 带字形与半粗字重。
- 线宽 SHALL 取整数像素；MUST NOT 依赖 1.4px 与 1px 的差别表达错误。

标记 SHALL 在三个主题里同构出现。light 与 dark SHALL 保留各自的红色（`--danger`、`--danger-tint`）作为增强；eink 的 `--danger` 为 `#000000`、`--danger-tint` 为 `transparent`，标记承担全部区分作用。本 requirement MUST NOT 引入新的色值或灰度。

#### Scenario: 三主题下字段错误句与提示句可区分

- **WHEN** 分别以 light、dark、eink 主题打开设置面板，新增一条 provider 并把 id 填成含大写字母与空格的值，保存被后端拒绝
- **THEN** 三个主题下字段错误句的计算样式都带 3px 左条、字重 600、前缀「✕」；紧邻的提示句 `.lumir-set-hint` 不带任何一项；错态输入框边线为 2px、同页其他输入框为 1px；light 与 dark 下错误句文字色仍是各自的 `--danger`

#### Scenario: eink 下错误呈现不依赖色相

- **WHEN** eink 下渲染上述全部错误呈现面
- **THEN** 渲染结果中没有任何彩色像素，且除既有灰档外不出现新灰值；错误仍可由字形、字重、左条与边线宽度辨认

#### Scenario: 横幅标记不破坏既有对比度

- **WHEN** 三个主题下渲染崩溃备份失败横幅
- **THEN** 横幅前景与背景的对比度仍满足既有断言（light 横幅前景例外 `#b33d32` 保持），左条与字形不改变文字区的前景 / 背景取值

### Requirement: 错误提示条的语气与停留

提示条 SHALL 提供 `error` 语气，与 `neutral`、`success` 并列。error 提示条 SHALL 带前缀字形「✕」与提示条内的竖条（竖条 MUST 画在提示条内部，MUST NOT 用外缘 `border`，也 MUST NOT 用 `box-shadow`），并 SHALL 带关闭钮，关闭钮 SHALL 带读屏名（取自文案表）。error 提示条 SHALL 停留 8 秒后自动消失（与带动作按钮的提示条同档）；用户 MAY 通过关闭钮，或焦点在提示条内时按 Escape，提前关闭；提前关闭 MUST 取消该条的自动消失计时。

后端失败的提示条（后端命令拒绝、返回错误信封或后端事件携带的失败码，无论文案经 `errorText` 取文案表还是套模板）SHALL 使用 error 语气。前端本地判定的轻提示（含浏览器剪贴板失败）SHALL 保持原语气与原停留（无动作按钮 3.5 秒、带动作按钮 8 秒）。

#### Scenario: error 提示条停留 8 秒并可提前关闭

- **WHEN** 触发一次失败出口（如会话清单读取失败）
- **THEN** 出现带「✕」与竖条的 error 提示条，7 秒时仍在场、8 秒后移除；在移除前点击关闭钮，该条立即移除且之后不再触发计时回调

#### Scenario: 普通提示条的停留不变

- **WHEN** 触发一条无动作按钮的普通提示与一条带动作按钮的提示
- **THEN** 前者 3.5 秒后消失，后者 8 秒后消失；二者都不带「✕」与竖条

#### Scenario: error 提示条在三主题下同构

- **WHEN** 分别在 light、dark、eink 下触发同一条 error 提示
- **THEN** 三个主题下都有前缀字形、提示条内竖条与关闭钮；竖条取该主题提示条的前景色，在提示条内部可见
