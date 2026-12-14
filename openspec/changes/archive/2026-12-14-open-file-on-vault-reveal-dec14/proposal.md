# Proposal: 切换到外部文件所属 vault 并定位后打开该文件；成品 CSP 放行 blob: 图片

- Change ID: open-file-on-vault-reveal-dec14
- 日期: 2026-12-14
- 角色: Alex Lee（裁决），AI agent（起草与实现）
- 状态: Alex 2026-12-14 采纳「切换后打开该文件」；实现已落在本分支，待门禁与真机

## Why

用户经 ⌘P 以绝对路径打开另一个 vault 的文件，得到 vault 外只读标签；右键选「Switch to Its Vault and Reveal…」后，切换 vault 会复位标签集合，该只读标签随之消失，而现行 spec 规定定位 MUST NOT 打开文件。结果是用户正在看的文件从 content pane 里消失，只剩树里选中的一行。

## What Changes

- vault-workspace「外部文件所属 vault 的解析与切换」MODIFIED：跨 vault 切换成功并等会话恢复收尾后，经既有用户打开入口在新标签打开该文件并置前台；已开则激活既有标签。删去「定位 MUST NOT 打开文件、MUST NOT 激活目标标签」。新增一个场景。
- 代码：`src/main.ts` 的 `switchToVaultAndReveal`。
- attachment-display「图片单击放大查看（lightbox）」MODIFIED：引用的出厂 CSP 字符串改为含 `blob:`。依据：harness 缩略图与放大查看用 `URL.createObjectURL` 的 `blob:` 地址，成品 CSP 不放行时安装版缩略图塌成细线、放大空白（dev 模式不施加成品 CSP，验收未覆盖）。`src-tauri/tauri.conf.json` 同步加 `blob:`。
- 真机场景 898 增加两条断言：目标标签前台、正文上屏。

## Impact

- 无配置、无数据迁移；切换链路、dirty 门、归属解析不变。

## 节点 2：归档记录

| 状态 | 值 | 证据指针 |
|---|---|---|
| implemented | 是（分支 `dsh-a1631144-ce7c`） | `3f3f339c`、`81f25937`、`c33b9999` |
| released | 否：本批不打包 | 无 |
| machine PASS | 是 | quick `GATE RESULT: 15/15 PASS（SKIP 1，沿用 0）`，退出码 0（SKIP = tsc-visual 依赖未装） |
| native PASS | 是 | bundle flavour（成品 CSP）898 / 127 / 127g 3/3 PASS，`.local/acceptance/2026-12-14/` |
| 独立评审 | r1 changes-requested → r2 clean-with-nits | `.local/reviews/open-file-on-vault-reveal-dec14-r1.md`、`-r2.md` |
| archived | 是（合并 `1ec006b3`，归档提交 `e2375289`） | 包装器输出 `Specs updated successfully`（~2）、修链 0 处；`--archived` PASS（2 条 MODIFIED / 47 段 / 0 丢段） |
