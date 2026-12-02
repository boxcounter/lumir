# Tasks: fix-message-quote-fragment-dec02

## 1. 探针与合同

- [x] 1.1 用合成 fixture 在 Chromium 与真实 WKWebView 实测 `selection.toString()` / `Range.toString()`
      的分隔规则，读数与脚本落 `.local/probes/quote-fragment-dec02/`（README + results/*.json）
- [x] 1.2 起草 proposal / design / spec delta / tasks；design 记录 Alex 2026-12-02 裁决与旧 design §6
      非目标的替代关系

## 2. 红测先行

- [x] 2.1 `tests/unit/message-quote-fragment.test.ts`：渲染文本投影（段落 / `br` / 行内拆分 /
      列表 / 表格 / `pre` / 多 body）、精确匹配、去空白兜底、多命中歧义、Range 端点映射
- [x] 2.2 同文件：几何（片段适配可视区居中 / 超高起始行顶部对齐留上下文 / 上下界钳制 / 消息居中）
- [x] 2.3 `tests/unit/message-quote-gesture.test.ts` 改写：role + at 唯一定位、at null 直接 lost、
      0 条 / ≥2 条 lost、role 过滤、不再有全文搜索回退
- [x] 2.4 先跑测试确认全红（红态输出 `.local/probes/quote-fragment-dec02/red/r2.txt`：模块缺失 /
      导出缺失）

## 3. 实现

- [x] 3.1 新增 `src/message-quote-fragment.ts`：投影、匹配、Range 映射、几何纯函数
- [x] 3.2 `src/message-quote-gesture.ts`：`resolveMessageAnchor` 替换旧三层定位；移除全文搜索消息身份
- [x] 3.3 `src/harness-panel.ts`：收集全部 `.lumir-hp-body`；片段成功按 Range 只滚 transcript +
      整消息高亮；片段失败 / 歧义走消息级 + D1107；lost 只 toast
- [x] 3.4 `src/copy-data.ts` + `文案-Copy.md`：新增 D1106（无时间戳旧消息不支持）与
      D1107（未精确定位片段），copy 漂移门禁同步
- [x] 3.5 全量单测转绿：`pnpm test` 2256/2256 PASS（最终计数），日志
      `.local/probes/quote-fragment-dec02/green/unit-final-2256.txt`

## 4. 视觉

- [x] 4.1 `tests/visual/scenes/m423-message-excerpt.spec.ts` 新增：长消息首 / 中 / 尾片段跳回，
      断言引文 Range 在 transcript 可视带内
- [x] 4.2 重复摘录（片段多命中）→ 消息级滚动 + D1107 toast；不猜第一个
- [x] 4.3 空白 / Markdown 结构（跨段落、`br`、行内拆分、表格、`pre`）的片段跳回可达
- [x] 4.4 at null → 只提示不支持，transcript `scrollTop` 不变、无高亮
- [x] 4.5 同 role 同秒双消息（消息歧义）→ 失锚 toast，不滚动、无高亮
- [x] 4.6 消息含多个 `.lumir-hp-body`（流式分段形态）→ 第二段内的片段可定位
- [x] 4.7 超高 Range → 起始行顶部对齐并留上下文；引文底缘可在视口外
- [x] 4.8 跳回前后消息 `innerHTML` 逐字不变（揭示不改写 DOM）
- [x] 4.9 新增断言逐条反向必红实测：7 组（`<br>` / 只读首 body / 多命中取首 / 超高居中 /
      at null 回退 / 消息歧义取首 / DOM 改写）均先判红后恢复判绿；读数与索引见
      `.local/probes/quote-fragment-dec02/reverse-red/README.md`；视觉绿态
      `.local/probes/quote-fragment-dec02/green/visual-m423-r4.txt`（15 条 PASS）

## 5. 真机验收

- [x] 5.1 新增验收场景 `423a-harness-message-quote-fragment`：长多段消息里摘录末段 → 发送卡片 →
      点 transcript 卡片 → 真实 WKWebView 下引文可见；dev-only `quoteProbe` 读数
      `kind=unique` / `quote_top=334.34` / `quote_bottom=352` / `quote_fully_visible=true` /
      `flash=true`，场景 PASS（`.local/probes/quote-fragment-dec02/native/423a-status.txt`（真机证据副本，主仓 `.local`，不随 worktree 清理））。
      `drag` 是合成 CGEvent，报告与场景正文均如实登记，不声称原生 IME
- [x] 5.2 重复摘录 / 无时间戳旧消息的 **native** 分支未覆盖，原因：重复片段需重新标定第二处拖选
      坐标、at null 需预置无 ts 的会话留存，两者超出本场景主路径；分别由视觉 m423 的「同一片段
      出现两处」「at 为 null」用例与 `tests/unit/message-quote-*` 覆盖。本场景只承诺长多段消息 +
      真实 WKWebView Range 几何
- [x] 5.3 `node scripts/acceptance/run.mjs --check` 通过；121 + 423a 真机最终回归 2/2 PASS
      （`.local/probes/quote-fragment-dec02/native-final-r2.txt`）

## 6. 验证

- [x] 6.1 `pnpm test` 全绿
- [x] 6.2 `pnpm exec tsc --noEmit` 全绿
- [x] 6.3 `scripts/gate.sh quick`：`GATE RESULT: 13/13 PASS（SKIP 0）`，exit 0
      （`.local/probes/quote-fragment-dec02/green/gate-quick-r3.txt`）
- [x] 6.4 相关视觉场景本地跑绿（m423 15 条 PASS）；全量 visual 留主会话
- [x] 6.5 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过
- [x] 6.6 新增 / 修改的断言逐条做**反向必红**实测：构造必须让它 FAIL 的输入，实测判红；恢复输入
      后判绿。两次读数记进证据；无断言变化写「无新增断言」
- [ ] 6.7 节点 2 记录按 `proposal.md` 的「节点 2：归档记录」五态表填写（口径见
      `docs/process/openspec-workflow.md`「状态分列」）implemented / released / machine PASS /
      native PASS / archived；失败项按「失败与 finding 归类」四类归因，不混算。
      **本 mission 只提交、不 merge / push / 归档**：五态表已填（implemented `1bc0a4ea`、
      machine PASS、native PASS、archived=否），归档时的包装器输出与 `--archived` 读数由 tower
      在归档批次补齐；tasks 因此保留本项未勾，不冒充已归档
