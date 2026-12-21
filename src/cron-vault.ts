// cron 点击路径的「确保目标 vault 就绪」（场景 170 竞态修复，2026-12-20）。
//
// 点击发起运行 / 点击结果通知都要先落到目标 vault，随后打开 harness pane。`applyVault` 只发起
// 会话 / 布局恢复而不等待（恢复 Promise 另存为 `vaultRestoreDone`）；恢复晚到时会按目标 vault
// 的存储布局施加 pane 布局，存储布局没有 harness pane 就把刚打开的面板收起。所以这里在返回前
// MUST 等恢复收尾——与「切换并定位」等同一个 Promise，不另起第二个就绪信号。
//
// 同一 vault 不切换，但同样等当前那份恢复 Promise：已收尾时只多一个微任务（不引入可观察的
// 等待）；仍在途时（冷启动 relaunch 派发早于启动恢复收尾）同一竞态照样存在，必须等。
// 装配层的依赖经参数注入，这样单测能用假恢复 Promise 复现「恢复晚到」。

export interface CronVaultDeps {
  /** 当前已装载的 vault 根；`undefined` = 还没装载。 */
  loadedRoot: () => string | undefined;
  samePath: (a: string, b: string) => boolean;
  /** 有未保存修改时返回拦截文案（不切换），否则 `null`。 */
  blockedText: () => string | null;
  switchToVault: (root: string) => Promise<void>;
  /** 最近一次 `applyVault` 发起的会话 / 布局恢复；切换后 MUST 现取（`applyVault` 会替换它）。 */
  restoreDone: () => Promise<void>;
}

export async function ensureCronVaultWith(deps: CronVaultDeps, root: string): Promise<void> {
  const { samePath, switchToVault, restoreDone } = deps;
  const loadedRoot = deps.loadedRoot();
  if (loadedRoot !== undefined && samePath(loadedRoot, root)) return restoreDone();
  const blocked = deps.blockedText();
  if (blocked !== null) throw new Error(blocked);
  await switchToVault(root);
  // 切换后现取：`applyVault` 刚把它换成目标 vault 的恢复 Promise。
  await restoreDone();
}
