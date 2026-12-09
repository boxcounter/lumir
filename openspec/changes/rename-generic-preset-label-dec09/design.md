# Design: rename-generic-preset-label-dec09

本 change 只有一个设计决策：预设标签在两个展示面上用两条串。其余是文案 / 规格修正，无架构影响。

## D1 预设标签的两个展示面（Alex 2026-12-09 裁决原话「1」）

### 背景

`generic` 预设同时支持 OpenAI 系（`chat_completions` / `responses`）与 Anthropic Messages（`anthropic_messages`）
两类 wire，旧标签「OpenAI 兼容」/「OpenAI-compatible」只覆盖一半能力（详见 [proposal.md](proposal.md) Why）。
改名后的完整标签「兼容端点（OpenAI / Anthropic）」/「Compatible endpoint (OpenAI / Anthropic)」在设置面板的
provider 列表行放不下：`.lumir-set-rail` 固定 `width: 176px`，列表行同时要显示 provider id（主身份）与预设标签。

### 实测（chromium，`m734-settings-panel` 的 `settingsSnapshot()`，`local-lab` 行，zh 档）

| 标签 | id `.lumir-set-pname` client / scroll | 标签 `.lumir-set-ppreset` client / scroll | 结果 |
|---|---|---|---|
| 旧：「OpenAI 兼容」 | 70 / 70 | 63 / 63 | 两者完整 |
| 新完整标签（单串） | 45 / 70 | 96 / 150 | 两者都被截断；列表读作 `loca…` + `· 兼容端点（Open…` |

添加表单 / 编辑表单头 / 只读预设字段的可用宽度足够：完整标签在添加表单按钮里折 3 行，可读，按钮行高由
desc 决定、四枚按钮同为 112px，布局不破。

### 裁决

Alex 2026-12-09 对「列表行是否改用短标签」的选项 1 原话：「1」。

| 展示面 | 取值 | copy 条目 |
|---|---|---|
| provider 列表行的可见标签 `.lumir-set-ppreset` | 短标签「兼容端点」/「Compatible」 | D1155（新增，接 D1154 末位） |
| 列表行的 `aria-label`（读屏名拼 id / 预设 / 状态） | 完整标签 | D725 |
| 添加表单预设按钮 `.lumir-set-preset-name` | 完整标签 | D725 |
| 编辑表单头 `.lumir-set-provider-sub` | 完整标签 | D725 |
| 只读预设字段的值 `id (预设)` | 完整标签 | D725 |

D725 仍是预设标签的唯一真源；D1155 只表达列表行的类别词，不描述 wire 能力（能力由行的 aria-label 与添加 /
编辑面承担）。两者在 `src/settings-panel.ts` 由 `presetLabel()` / `presetListLabel()` 两个取值函数分开消费，
避免第二处真源。

### 机器判据

- `tests/unit/copy.test.ts`：D725 完整标签与 D1155 短标签各自钉值；D696 / D907 / D937 不得再含已退役的
  「OpenAI 兼容」/「OpenAI-compatible」。
- `tests/visual/scenes/m734-settings-panel.spec.ts`：在最窄视口（900×700）下，`local-lab` 行的 id
  `scrollWidth <= clientWidth`（典型 id 不被截断）、列表可见标签是 `· 兼容端点`、`aria-label` 是完整标签；
  添加表单里的 generic 预设名是完整标签。

## D2 取号

新增 copy 条目接 deck 当前末位（D1154）取 D1155；同步更新 deck 的「当前末位」段与分配记录。编号只追加、
不复用。

## 边界

- 不改 `.lumir-set-rail` 的 176px 栏宽、不改列表行的 ellipsis 策略：截断是既有设计，本 change 只让可见标签在
  该宽度内可读。
- 不把短标签用到添加表单 / 编辑面：那些面有空间，且能力信息必须在选择预设时可见。
- 不改预设 id `generic` 与任何配置语义。