---
id: "07-recovery-paths"
item: 7
tier: core
title: M124 三条恢复路径（冲突双动作 / 另存为 / 外部修改重载）
fixtures: [plain.md]
open: plain.md
marker: "纯文本基线"
steps:
  - name: 启动不被拦（remap 修复后正常装载 vault）
    expect:
      - label: 左栏文件树正常装载（未卡在 remap 拦停）
        ax: { has: "plain.md" }
      - label: 未出现 remap 确认提示
        ax: { not: "发现可能已移动的 vault" }
  - name: 制造 CAS 冲突（内存改动 vs 磁盘被外部改写）
    do: type
    text: "MEM-EDIT"
    expect:
      - label: 内存改动已进入缓冲
        editor: { has: "MEM-EDIT" }
  - name: 外部改写磁盘
    do: vaultWrite
    file: plain.md
    content: "# 纯文本基线\n\n磁盘被外部改写。\n"
    expect:
      - label: 磁盘已按外部内容改写
        file: { path: plain.md, has: "磁盘被外部改写" }
  - name: 记下外部版本基线（冲突路径「没被静默覆盖」= 与这份基线逐字节相同）
    do: record
    as: 外部版本基线
    file: plain.md
  - name: 保存（应触发冲突双动作）
    do: key
    key: "cmd+s"
    expect:
      - shot: 保存冲突提示
      - label: 冲突提示出现
        ax: { has: "保存冲突" }
      - label: 冲突提示给出两个动作（重载 / 强制覆盖）
        ax: { has: "重新载入" }
      - label: 冲突提示给出强制覆盖动作
        ax: { has: "强制覆盖" }
      - label: 内存改动未丢失
        editor: { has: "MEM-EDIT" }
  # 冲突提示已在上一步 AX 里出现（屏上拒绝即不再写盘），仍留 1500ms 缺席窗口兜住迟到的错误写盘
  # ——这是「没写」的缺席检查，不是保存等待（与 README「保存后的磁盘断言」第 4 条同一口径）。
  - name: 磁盘仍是外部版本（1500ms 缺席窗口；冲突屏障 = 上一步 AX 里出现「保存冲突」）
    do: sleep
    ms: 1500
    expect:
      - label: 冲突期间磁盘仍是外部内容（未被自动覆盖；sha256 + mtime 与外部版本基线逐值相同）
        file:
          { path: plain.md, has: "磁盘被外部改写", unchangedSince: 外部版本基线, mtimeUnchangedSince: 外部版本基线 }
---

说明：toast 文案取自 `src/copy-data.ts`/openspec fs-io spec 的单一来源，断言用其中的稳定子串
（「保存冲突」「重新载入」「强制覆盖」），避免整句标点差异导致假红。`另存为`（文件被外部删除
路径）与「外部修改自动重载」两条在场景 07b。
