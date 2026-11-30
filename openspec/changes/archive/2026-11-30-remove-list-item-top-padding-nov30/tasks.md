# Tasks: remove-list-item-top-padding-nov30

## 1. 合同与实现

- [x] 1.1 在 OpenSpec delta、`docs/specs/lists.md` 与 `docs/specs/design-tokens-v1.md` 写入统一 0 纵向 padding
      和输入期纵向稳定 UX 规则；清理仍描述列表 2px 上距的现役注释。
- [x] 1.2 `src/preview/block-geometry.ts` 取消列表项首行 2px 上距，保留块类型识别、标题阶梯与其他块几何。
- [x] 1.3 更新块几何单测、块边界 / 逐键稳定性 / 空行稳定性 / typography 的既有断言；新增有序列表
      `1` → `1.` → `1. ` → 内容及反向删除序列，覆盖当前编辑行与后续行。
- [x] 1.4 回扫并更新真机场景 272 的说明与操作覆盖；真实 vault 只读，验收使用合成 vault。

## 2. 验证

- [x] 2.1 `npx --yes @fission-ai/openspec@1.12.0 validate --all --strict` 通过（39 passed / 0 failed）。
- [x] 2.2 相关单测与结构 / 计算属性浏览器场景通过；最终 quick `GATE RESULT: 13/13 PASS（SKIP 0）`、
      visual `GATE RESULT: 15/15 PASS（SKIP 0）`（2035 passed / 13 skipped），均退出码 0；
      6 张像素基线均经 Alex 分批过目后更新。
- [x] 2.3 新增 / 修改的断言做反向必红实测：临时恢复列表项 2px 上距，逐组运行受影响测试并取得 FAIL；
      恢复实现后逐组复绿。两次读数落入 `.local/reviews/remove-list-item-top-padding-nov30/`。
- [x] 2.4 真机场景 272 PASS（2026-11-30 批准窗口；状态与截图见
      `.local/acceptance/2026-11-30/272-block-boundary-geometry-nov21/`）；机器与真机结果分列。
- [x] 2.5 独立 reviewer 对 `300b8e8f` 给出 clean / merge，P1/P2/P3=0；6 张视觉候选均经 Alex
      过目批准后更新，正式基线与候选逐字节一致。
- [x] 2.6 节点 2 记录按 proposal 五态表填写 implemented / released / machine PASS / native PASS / archived；
      失败项按产品缺陷、测试 oracle 缺陷、环境 INVALID、需求或视觉迭代分类，不混算。
