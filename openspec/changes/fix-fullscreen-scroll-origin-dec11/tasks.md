# Tasks: fix-fullscreen-scroll-origin-dec11

## 1. 修复实现（表格全屏）

- [ ] 1.1 `src/table-fullscreen.ts` 的 show()：在 `overlay.hidden = false` 之后同步执行 `panel.scrollTop = 0; panel.scrollLeft = 0;`，并把 load() 里的两条清零删掉（就地注释说明为何挪到 show）。
- [ ] 1.2 确认状态机顺序 load → show → focus（`src/overlay-state.ts:50-54`）不变，focus 语义与滚动清零无交互。

## 2. 修复实现（代码块全屏）

- [ ] 2.1 `src/code-block-fullscreen.ts` 的 show()：同 1.1，把清零挪到 `overlay.hidden = false` 之后。
- [ ] 2.2 确认代码块侧同款时序（load → show → focus）。

## 3. 属性测试 / 视觉场景

- [ ] 3.1 新增「宽表 → 宽表」滚动原点断言：打开宽表 A 滚到非原点、关闭、打开宽表 B，断言 panel.scrollLeft === 0 且 panel.scrollTop === 0。落 `tests/visual/scenes/m240-table-fullscreen.spec.ts`（或新增场景文件）。
- [ ] 3.2 代码块同款：代码块 A → 代码块 B（code_block_wrap=false，含超长行），断言 panel.scrollLeft === 0。落 `tests/visual/scenes/m277-code-block-fullscreen.spec.ts`。
- [ ] 3.3 保留「宽表 → 窄表」旧场景，并在注释里写明它为什么假绿（窄表无溢出、scrollLeft 被钳到 0），防后来者再把它当滚动原点判据。
- [ ] 3.4 反向必红：临时把清零挪回 load（或去掉 show 里的清零）重跑 3.1/3.2，断言判红；恢复后判绿。两次读数记进证据。

## 4. 真机验收场景

- [ ] 4.1 扩展 `scripts/acceptance/scenarios/40-table-fullscreen-view.md`（或新增场景）：打开宽表 A → 横向滚动 → 关闭 → 打开宽表 B → 断言初始滚动位置为原点。
- [ ] 4.2 扩展 `scripts/acceptance/scenarios/62-code-block-fullscreen.md` 同款。
- [ ] 4.3 给全屏内容器接滚动位置读数通道（AX 不暴露 scrollLeft/scrollTop，复用 scroll-probe 注入模式或验收 dev-server 探针）。
- [ ] 4.4 反向必红：对未修复构建跑 4.1/4.2，断言判红；修复后判绿。

## 5. 规格与验证

- [ ] 5.1 specs 增量（editor-live-preview 两个 MODIFIED requirement）与实现合同一致，含新增「每次打开初始滚动位置为原点」scenario。
- [ ] 5.2 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过。
- [ ] 5.3 `scripts/docs-check.sh` 通过（相对链接、backlog 归档跟踪队列、spec 对账门禁）。
- [ ] 5.4 新增/修改断言逐条反向必红（3.4、4.4），两次读数进证据。
- [ ] 5.5 节点 2 记录按 proposal.md「节点 2：归档记录」五态表填写（implemented / released / machine PASS / native PASS / archived），失败项按四类归因。
