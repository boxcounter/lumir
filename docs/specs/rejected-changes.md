# 已否决 / 已撤回提案索引

归档目录 `openspec/changes/archive/` 已通过仓库根 `.rgignore` 排除出默认检索，本索引留在默认检索面内，供起草新提案前核对已被撤回或否决的方案，避免重复提出。

## 已撤回的 OpenSpec changes（withdrawn-*）

- **补齐 M1 列表与基础 Markdown 表格阅读**｜原因：能力已由后续 mission 实现，未按本提案形态完成出口验收与节点 2，避免未经该验收的 requirement 并入 living spec｜`openspec/changes/archive/2026-09-17-withdrawn-complete-markdown-reading/`
- **建立 Foundation Markdown 核心质量合同**｜原因：只立合同未开工，能力已由后续各 mission 落地并由既有门禁覆盖，合同本体留档在 `docs/specs/foundation-markdown.md`｜`openspec/changes/archive/2026-09-17-withdrawn-foundation-markdown-quality/`
- **建立 Foundation Table Reading 质量合同**｜原因：只立合同、前置外部画像缺失且节点 1 未通过，表格阅读已由后续 mission 落地，合同本体留档在 `docs/specs/table-reading.md`｜`openspec/changes/archive/2026-09-17-withdrawn-foundation-table-reading/`
- **建立 document save 崩溃恢复与结果收敛合同**｜原因：节点 1 未通过且未实现，intent ledger 强一致路线不再推进，问题已由崩溃备份与冲突恢复机制承接｜`openspec/changes/archive/2026-09-17-withdrawn-foundation-vault-recovery/`
- **图片发送期按固定长边上限降采样**｜原因：Alex 裁决撤回；实测主场景截图转无损 WebP 反增约 13% 字节且服务端会自动缩放，客户端预缩净效果为负｜`openspec/changes/archive/2026-12-08-withdrawn-add-harness-image-send-downscale-dec08/`
- **Wiki 工作流（ingest / lint）**｜原因：Alex 明确取消不做，从未进入实现，通用原语各自独立演进｜`openspec/changes/archive/2026-12-08-withdrawn-add-wiki-ingest-lint-workflows/`
- **真机像素采样改为「文本 / 节点锚点 + 偏移」**｜原因：Alex 明确不做并撤销，真机验收沿用现有窗口坐标｜`openspec/changes/archive/2026-12-25-withdrawn-anchor-pixel-sampling-dec17/`
- **让隔离会话验收复用原生面板活动场景**｜原因：Alex 改采按操作类型统一允许的转接驱动，逐场景白名单的会话入口整体删除（由 `relay-session-cua-dec29` 承接）｜`openspec/changes/archive/2026-12-29-withdrawn-extend-session-activity-dec26/`
- **在原安全边界内复用单库验收能力**｜原因：同上，逐场景开放的会话入口整体删除，改由转接驱动按原执行器与原判据运行｜`openspec/changes/archive/2026-12-29-withdrawn-extend-session-reuse-dec28/`
- **让跨库活动验收只使用本轮合成资料库**｜原因：同上，会话入口整体删除后该目录解析问题不再存在，原执行器双库夹具照旧生效｜`openspec/changes/archive/2026-12-29-withdrawn-extend-session-vault-activity-dec26/`
- **独立验收驱动不覆盖已有配置**｜原因：Alex 采纳撤回；独立驱动自动放行授权未给出且转接驱动已覆盖全部场景，仅保留已合并的配置保护代码｜`openspec/changes/archive/2026-12-31-withdrawn-protect-driver-profile-dec26/`
- **错过应用访问提示后不强迫更换开发会话**｜原因：Alex 采纳撤回；实现已随会话入口删除，且实测确认「未回应超时不等于拒绝、无须换会话」由宿主本身成立｜`openspec/changes/archive/2026-12-31-withdrawn-repair-session-consent-dec28/`

## 归档提案中明确被否决的既有设计方向（未单独成 withdrawn 目录）

- **pin 式上下文块（含编辑器侧「已讨论」留痕）**｜原因：Alex 明确否决（「pin 是一个糟糕的设计，我不需要」），改由摘录引用卡片替代｜`openspec/changes/archive/2026-10-06-add-harness-quote-cards/`
- **预览标签（斜体单击浏览状态机）**｜原因：隐藏状态机造成理解负担高于便利性，整体移除，单击树文件直接开正式标签｜`openspec/changes/archive/2026-09-28-preview-tab-removal/`
- **无路径草稿工作区（无 Tab 仍可输入）**｜原因：Alex 裁决无 Tab 即空工作区、不能输入，取消无路径未保存内容及其退出/保存保护分支｜`openspec/changes/archive/2026-11-28-make-no-tab-empty-workspace-nov28/`
- **add-editorial-design-language（三主题 token / Thread 最小模型旧提案）**｜原因：核心裁决被 ADR 0006 推翻，提案从未归档并已随清理删除｜`openspec/changes/archive/2026-09-12-remove-threads-and-theme/`

注：其余单条技术暂缓与否决（如树 DOM 虚拟化、增量建图、共享 `CARGO_TARGET_DIR`）见 [standing-decisions.md](standing-decisions.md)。
