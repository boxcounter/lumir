# Tasks: add-settings-modeline-content-width-nov28

## 1. 合同与失败先行

- [x] 1.1 阅读 AGENTS/REVIEW、当前实现、2026-11-27 研究与原型，并用 modern-web-guidance 核对原生 range、表单、Popover 与焦点。
- [x] 1.2 新建 change，记录 Alex 已批准范围、单源/提交例外、旧手柄切断与视觉保真；不提前改 living spec。
- [x] 1.3 先写纯逻辑、真实前端与设置结构断言，在旧实现上取得预期 FAIL；实现后逐类故障注入反向必红并恢复绿，证据落主仓 `.local/reviews/settings-modeline-content-width-nov28/`。

## 2. 实现

- [x] 2.1 共享 range 控制器只记录手势起点；`input` 实时广播预览且零写，`change` 且变化才经既有合并写一次，双入口同步。
- [x] 2.2 设置新增“阅读 / 内容区域宽度”原生 range；不进入 Draft/脏判定/页级还原/settings_apply，保存中禁用。
- [x] 2.3 modeline 新增宽窗文字、窄窗 24×24 的“↔ 栏宽”入口与原生 Popover；焦点进出、Escape、light dismiss 和设置互斥正确，其他控件不溢出。
- [x] 2.4 删除旧手柄 DOM/控制器/样式/装配调用及 `textareaEdge` 验收死面；code 满 pane、Markdown 可见宽度、代码块/宽表局部横滚不改。
- [x] 2.5 更新文案 deck、配置参考与注释，保持 `ui.content_width` 唯一配置居所，无新依赖。

## 3. 自动化与候选

- [x] 3.1 目标纯逻辑与真实前端场景覆盖双入口、预览/提交、交叉一致、重开/重载、文档不变、焦点、三节、窄窗和保存中禁用。
- [x] 3.2 场景 38 改为真实 range 双入口、合并写、文档零写、重启保持；同步 COVERAGE 与验收 README，`node scripts/acceptance/run.mjs --check` 通过，不跑 native。
- [x] 3.3 生成宽/窄、三主题、双 pane 与设置页候选到主仓 `.local/reviews/settings-modeline-content-width-nov28/`，实际查看；不更新正式基线。
- [x] 3.4 跑目标测试、`pnpm test`、`pnpm build`、验收静态与 `scripts/gate.sh quick`，记录命令原文、计数和退出码；不跑完整 visual/native。

## 4. 收口

- [x] 4.1 清扫旧手柄与旧表述，核对无兼容/双写/迁移残留，无真实 vault 内容，无新增依赖或基线 diff。
- [x] 4.2 在指定 mission 分支提交并返回 exact tip、验证、候选和未跑项；该阶段不 merge/push/archive，后续独立评审与归档由主会话承接。

## 5. 独立评审返修（P2-1 / P3-1）

- [x] 5.1 将 modeline range 的 visually-hidden label 实际挂载进 DOM；新增 `toHaveAccessibleName("内容区域宽度")` 断言，旧实现先行 FAIL，修复后 PASS。
- [x] 5.2 新增独立名称缺失反例 `negative-a11y-name-red.log`；补有效关闭焦点反例 `negative-focus-return-red.log`，不再把实际 PASS 的 `negative-focus-red.log` 计入反向证据。
- [x] 5.3 复跑目标 Chromium、相关单测、build、验收静态与 quick；该阶段不跑完整 visual/native、不更新基线，后续验收与归档由主会话承接。

## 6. 完整视觉失败分类与旧合同更新

- [x] 6.1 逐项读取 12 个失败：设置 10 项与 modeline 均为新增区块导致的旧像素基线差异，实际图未见真实横向溢出或 provider 布局回归；titlebar 为旧右段文本正则漏掉“↔栏宽”。
- [x] 6.2 共享 `openSettings` 新增阅读 range 的可见性、可访问名称（随语言）与上下限断言；provider CRUD、vision、dirty、焦点圈定等原判据全部保留。
- [x] 6.3 titlebar 补栏宽可见性与完整右段拼接，modeline 补栏宽可见性与文本；移除入口/阅读节的反向故障均真实 FAIL 后恢复，受影响 spec 52/52 PASS。
- [x] 6.4 12 张像素基线列候选到主仓 `baseline-candidates/` 并获 Alex「栏宽基线按候选」批准；正式更新与完整 visual 收口见 §8。

## 7. native 38 验收 oracle 修正

- [x] 7.1 按真实 WK AX 把 modeline 入口从 `AXButton` 改为 `AXPopUpButton`，完整读屏名和 AXSlider「内容区域宽度」持焦判据不变，不修改产品角色。
- [x] 7.2 修正快捷键与 `waitFor` 形状、模态期间编辑器读取时机和设置 range 调值通道：modeline 拖到约 840，设置真实拖到上限 1200；不在模态打开时读取 AXTextArea。
- [x] 7.3 串行 native 38 最终 1/1 PASS、29 条断言、0 失败；配置合并写、文档 sha/mtime 与逐字文本、重启保持全部通过。完整证据复制到主仓 `.local/reviews/settings-modeline-content-width-nov28/native-38-pass/`。
- [x] 7.4 完整 visual 与正式基线在 §8 收口；本 change 不 merge/push，归档见 §9。

## 8. Alex 批准后的正式基线更新

- [x] 8.1 Alex 明确批准「栏宽基线按候选」；当前 tip 的 12 张实际图与获批候选 SHA-256 全部 MATCH。
- [x] 8.2 仅更新 `baseline-candidates/README.md` 映射的 12 张正式基线，before/candidate/actual/after 哈希落主仓 `baseline-update-hashes.tsv`；无清单外变更。
- [x] 8.3 完整 `scripts/gate.sh visual` 最终 `GATE RESULT: 15/15 PASS（SKIP 0）`，退出码 0；日志落主仓 `gate-visual-final-retry.log`，首轮独立性能项原始 FAIL 保留在 `gate-visual-final.log`。不 merge/push。

## 9. 节点 2 与归档收口

- [x] 9.1 五态、五要件与批准记录写入 proposal；归档前对账、strict validate、docs/backlog 与 quick 复核后，经唯一包装器归档并提交，删除已核销的队列项；提交后运行 `--archived` 至 PASS 并回填真实读数，不 merge/push。
