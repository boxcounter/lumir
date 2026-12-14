# Tasks: fix-reveal-press-snapshot-dec14

证据目录（git 外）：`/Users/boxcounter/Code/Boxcounter/lumir/.local/missions/fix-reveal-press-snapshot-dec14/`。

## 1. 合同

- [x] 1.1 `specs/editor-live-preview/spec.md`：MODIFIED「live preview 装饰层」——M259 段适用面改为引用登记表 `pressSnapshot` 栏与守卫测试；新增场景「拖选经过公式、mermaid 与分隔线时按压期间不显露」。其余字节照抄 living spec。
- [x] 1.2 `docs/specs/replace-widget-contracts.md` R3 补 `pressSnapshot` 栏口径；登记清单三行注明走 reveal-gate。

## 2. 实现

- [x] 2.1 `math.ts`：行内公式改读 `revealSelection`，块级公式改 `touchesSource`。
- [x] 2.2 `mermaid.ts` `isMermaidDiagram` 改 `touchesSource`。
- [x] 2.3 `reveal-gate.ts` 删 `shapeRevealSelection`。
- [x] 2.4 `livePreview.ts`：公式与 mermaid 的 StateField 监听 `pointerPressFrame`。

## 3. 机器防线与属性测试

- [x] 3.1 登记表 `pressSnapshot` 栏 + 字段校验 + 反向用例 + 转调入口核实。
- [x] 3.2 守卫 `tests/unit/reveal-press-snapshot-guard.test.ts`（preview 直读登记、reveal-gate 自身读点、反向用例）。
- [x] 3.3 属性测试 `tests/visual/scenes/fix-reveal-press-snapshot-dec14.spec.ts`；反向必红：src 回退修前，行内公式 / 块级公式 / mermaid 三条红、分隔线绿（`visual-reverse-red.log`）；单测侧回退修前 3 条红（`unit-reverse-red.txt`）。

## 4. 收尾

- [x] 4.1 核销 `docs/backlog.md` 的 `#check` math / mermaid 条。
- [x] 4.2 quick 门禁 + 受影响视觉 spec；整档 visual 在最终 tip 跑一次（读数见 proposal 节点 2）。
- [x] 4.3 （归档时；随归档提交勾选）独立评审 clean / merge 后归档，`--archived` 审计 PASS。
