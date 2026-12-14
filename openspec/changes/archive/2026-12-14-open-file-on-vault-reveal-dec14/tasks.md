# Tasks

- [x] 1. spec delta：MODIFIED「外部文件所属 vault 的解析与切换」+ 新场景
- [x] 2. `src/main.ts` `switchToVaultAndReveal`：定位后 `openFromNavigation(rel, kind, "new")`
- [x] 3. 更新真机场景 898（目标标签前台 + 正文上屏）
- [x] 4. `scripts/gate.sh quick`：`GATE RESULT: 15/15 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP 为 tsc-visual：tests/visual 依赖未装）
- [x] 5. 真机（bundle flavour，带成品 CSP）898 PASS；同轮 127 / 127g PASS
- [x] 6. r1 返修：等会话恢复收尾再打开（P1-1）、同 vault 只定位并修 delta（P2-1）、打开失败单独提示（P3-1）；898 给 B 预置会话
- [x] 7. 返修后真机（bundle flavour）898 / 127 / 127g 3/3 PASS；quick `GATE RESULT: 15/15 PASS（SKIP 1，沿用 0）`
- [x] 8. 独立评审 r2 clean-with-nits（P3-2 已修于 c33b9999；P3-1 恢复失败被吞：恢复内部不抛错，保留）