# Design: fix-dsh-driver-drag-fidelity-dec07 — 诊断记录

本 change 的前提是「39 的窗口拖拽在 DSH 驱动下不生效是 shim 的保真缺陷」。**该前提已被探针证伪**，因此本 change 收为诊断记录：
结论与证据在此，改法不在本 change 内（见「后续」）。

## 结论

验收场景 39 的「窗口位置随拖拽移动（Δ ≥ 8pt）」在本机恒为 Δ=(0,0)，其原因：

- **不是 DSH 驱动（shim）缺陷**：shim 的 8 个工具里没有 drag；拖拽走 `lib/execute.mjs` → `lib/drive.mjs` 的 `injectDrag` → `lib/cgevent-click.swift`，与驱动无关。
  「不连任何 DSH 驱动」的 Phase A 探针同样复现 Δ=(0,0)。
- **不是 DSH CUA 原生 helper 所致**：临时停掉 helper 后 Phase A 仍 Δ=(0,0)。
- **不是产品缺陷**：同一 CGEvent 通道对 **Safari 原生标题栏**也拖不动；产品拖拽相关代码 0.22.0 → 0.23.0 逐字节未变。
- **不是 `lib/**` 的判定语义问题**：语义没坏，坏的是合成鼠标拖拽在本环境的有效性——指针位移真实发生（`cursor_before` → `cursor_after`），但没有任何窗口响应。

即：**这台机器当前环境下，套件的合成鼠标拖拽不触发原生窗口拖拽**（全局现象）。根因未定。

## 四条候选假设的判定

| 假设 | 判定 | 证据 |
|---|---|---|
| H1 落点不在标题栏 drag region | 不成立 | AX hit-test：`(128,61)` 与 `(608,61)` 都命中 42pt 高的标题栏 `AXSectionHeader @8,40 1200×42`，无阻断元素 |
| H2 窗口非 key / main | 不成立 | 拖拽全程 150ms 采样：`focusedWindow=true main=true mainFrame=@8,40 1200×800 frontmost=lumir` |
| H3 shim 前序步骤留下的状态不同 | 不成立 | 39 拖拽前无任何 click / hover；`cgevent-click.swift` mode 5 按下前显式 `moveCursor` 到目标点、每个事件带显式 `mouseCursorPosition`；三次不同指针起点全部 Δ=(0,0) |
| H4 CGEvent 相位（shim 级） | 不成立 | A/B 探针 Phase A **不连任何 DSH 驱动**（纯 launchApp + injectDrag）照样 Δ=(0,0) |
| 追加：DSH CUA helper 拦截合成事件 | 不成立 | 停掉 helper（SIGTERM，pid 34270；40 小时仅 13 分钟 CPU、无客户端连接）后 Phase A 仍 Δ=(0,0) |

## 现场处置（如实登记）

- 停 helper 后，`open <app>` 与直接执行二进制（报 `Shared helper requires SHA-256 runtime key, absolute runtime directory and positive startup timeout`）都未能拉起；
  最终由**宿主按需拉起**恢复：本会话随后一次 CUA 调用触发（pid 40498，launchd 作业重新注册，`getCapabilities` 读数正常）。
- 探针只读 + 观察：未改产品代码、未改断言 / 场景 / fixture、未改 `lib/**`、未改 shim 行为；未引入 `useSystemInput`。

## 后续（不在本 change 内）

1. 在**窗口拖拽可用的环境**复跑 39，确认断言本身仍有效（KimiCU 2026-12-06 PASS）。
2. 查本机环境差异：注入进程的辅助功能 / 输入监控授权、Stage Manager、HID 卡键等。
3. **待 Alex 裁决**：DSH 下窗口拖拽类断言是否按「环境受限」记为 INVALID——这会改变「验收全绿」在 DSH 下的含义。
4. 159 的瞬时 `WINDOW_CHANGED`：shim 无有界重试（主批 67/99 中断，单跑 99/99 PASS）；建议与 AX 读 `-25201` 同档加有界重试 + 反向必红，未立项。

## 证据（git 外）

`.local/acceptance/2026-12-07-dsh-drag-probe/`：`README.md`、`ab-probe.{mjs,log}`、`drag-map.{mjs,log}`、`sampler.{swift,log}`、`hit-test.swift`、
`suite-run/39-titlebar-identity/`、`H1/`–`H4/` 子目录。
注：`ab-probe.mjs` 等脚本的 import 指向本 change 的 worktree 路径；worktree 合并清理后需把 import 改指主 checkout（`scripts/acceptance/lib` 与 master 逐字节相同）才能复跑。
