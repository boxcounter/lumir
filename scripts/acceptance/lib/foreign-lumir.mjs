// 起跑自检：同机已有 Lumir 实例在场即拒跑（从 run.mjs 原样搬出，供 run.mjs 与能力探针共用；逻辑零改动）。
import { listLumirInstances } from "./app.mjs";

/**
 * 起跑自检：同机已有 Lumir 实例在场即**拒跑**（M478）。
 *
 * 检出两类目标（都按「这个进程自己就是要跑的那个二进制」判定，不做宽松的子串匹配）：
 *   - **安装版实例**：命令行以 `<某个>.app/Contents/MacOS/lumir` 结尾（打包产物，通常来自
 *     /Applications）。它（以及任何别的副本）与套件实例共用同一份 AX / 前台归属，窗口还可能盖在
 *     套件实例上（键盘注入 `occluded` 的成因之一）——M622 起 bundle flavour 的 bundle id 已
 *     独立，但前台 / AX 归属仍是全机共享资源，这条判据因此不变；
 *   - **残留的开发实例**：命令行以 `target/debug/lumir` 结尾。上一次跑批没清干净、或**另一个
 *     worktree** 的实例——`reclaimPort` 只回收**本 worktree** 的残留，别的 worktree 的会与本次
 *     跑批争夺同一个前台归属。
 *
 * 为什么升成门禁而不是提醒：在场的第二个实例会**静默**改变「前台焦点归谁」这个所有键盘 / 鼠标
 * 动作的前提，导致假 FAIL。外来实例的处置见 scripts/acceptance/README.md「输入投递」下的「外来实例」。
 * 2026-10-13 的复跑整轮未取得前台焦点，场上的其他实例是当时的干扰源之一（M478）。
 *
 * 两条判据都是**路径行尾锚定**，且再叠一条「**可执行文件名必须是 `lumir`**」：命令行里「提到」
 * 这个路径的进程不算实例——按模式查进程的 watchdog shell 与 `pkill -f target/debug/lumir` 这类命令
 * 都会以该路径结尾（前者是 M478 现场的干扰源之一，后者正是下面明确禁止的清除方式）。
 *
 * 清除指引按**归属**分档（M689，Alex 2026-10-24 裁决）：自己的实例 ⌘Q 正常退出、退不掉才按自己的
 * 进程组 kill；确认不属于在途任务的 dev 实例可代为 ⌘Q 正常退出（禁止 SIGKILL）；`pkill -f` 这类
 * 模式匹配一律禁止——那条误伤过用户手头的实例（README「已知边界」的清理条，M164 实证）。
 *
 * 进程扫描的**单一实现**在 `lib/app.mjs` 的 `listLumirInstances()`（M619）：通知点击后的游离实例
 * 清退要用同一判据，两处各写一份就会漂（REVIEW.md 「同一语义两处真源」条）。
 */
export function assertNoForeignLumir() {
  const found = listLumirInstances();
  const installed = found.filter((p) => p.kind === "bundle");
  const dev = found.filter((p) => p.kind === "dev");
  if (installed.length === 0 && dev.length === 0) return;
  throw new Error(
    [
      "✗ 起跑自检不过：同机已有 Lumir 实例在场，拒绝启动（M478）",
      ...installed.map((p) => `  安装版实例：pid ${p.pid}（${p.cmd}）`),
      ...dev.map((p) => `  开发实例：pid ${p.pid}（${p.cmd}）`),
      "  为什么挡：第二份 Lumir 实例会与套件实例共用同一份 AX / 前台归属（bundle flavour 的 bundle id",
      "  自 M622 起已独立，但前台 / AX 归属仍是全机共享的）——在场的第二个实例会静默改变「前台焦点归谁」",
      "  这个所有键盘 / 鼠标动作的前提，可能导致丢键和假 FAIL。按 scripts/acceptance/README.md",
      "  「单机无人值守验收」先核对能否共存、是否确需独占，以及当前宿主能否安全暂停。",
      "  清除前先判归属——三样证据：它在哪个 worktree（lsof -a -p <pid> -d cwd）、起于何时（ps 的 etime）、",
      "  有没有人在用；拿不准就当归属不明，停手问 Alex（判据见 README「被挡住的非在途实例：可代为正常退出」）。",
      "  · 安装版实例：重跑时加 `--pause-installed`（先完成保存全部屏障，再按 pid 正常 ⌘Q；见 README「安装版显式暂停」），",
      "    不要请 Alex 手动退出；保存失败 / 身份不符 / 退出受阻时该通道自行停手并保留现场；",
      "  · 自己的开发实例（本 worktree / 本任务起的，含 `--keep-app` 留下的）：⌘Q 正常退出并核实进程退出，",
      "    退不掉再按自己的进程组 kill -- -<pgid>——kill 只用于自己起的进程组；",
      "  · 确认不属于在途任务的 dev 实例：可代为 ⌘Q 正常退出（Alex 2026-10-24 裁决），禁止 SIGKILL；",
      "    退出被未保存修改挡住 / 归属无法确认 / 正常退出失败，即停手问 Alex，不得选择丢弃更改。",
      '  MUST NOT 用 pkill -f "target/debug/lumir" 这类模式匹配——它会连别人手头的实例一起打掉',
      "  （README「已知边界」的清理条，M164 实证误伤过用户的实例）；MUST NOT 绕过本预检（改代码 / 环境变量）。",
      "  退出后核实进程真的消失、再重跑。`--keep-app` 留下的实例同样会被这条挡住：",
      "  留现场请自己在下次跑批前先退出它。",
    ].join("\n"),
  );
}

// ───────── 外来实例按跑道处置（change background-acceptance-lanes-dec20 §5b；Alex 2026-12-20「同意」）─────────

/**
 * 起跑自检的判据由计划的跑道推导：含前台跑道 ⇒ "refuse"（照旧 assertNoForeignLumir / --pause-installed）；
 * 只含后台跑道（含能力探针）⇒ "record"（放行，但记录外来实例并在跑前跑后核对）。
 * 外来实例 = 同机已在场、不是本次套件起的 Lumir 实例（安装版或别的 worktree 的 dev 实例）。
 */
export function foreignPolicyFor(runs) {
  return runs.some((r) => r.lane === "foreground") ? "refuse" : "record";
}

/** 外来实例快照：只留 pid / 二进制路径 / 类别。**不读它的界面**（可能是真实 vault，信息卫生）。 */
export function snapshotForeign(list = listLumirInstances()) {
  return list.map((p) => ({ pid: p.pid, cmd: p.cmd, kind: p.kind })).sort((a, b) => a.pid - b.pid);
}

/** 跑前 / 跑后核对：每个外来实例都还活着、pid 与路径不变。返回问题数组（空 = 一切如前）。 */
export function foreignDrift(before, after) {
  const problems = [];
  for (const b of before) {
    const a = after.find((x) => x.pid === b.pid);
    if (!a) problems.push(`外来实例 pid ${b.pid}（${b.cmd}）跑后已不在`);
    else if (a.cmd !== b.cmd) problems.push(`外来实例 pid ${b.pid} 的二进制路径变了：${b.cmd} → ${a.cmd}`);
  }
  return problems;
}

export function foreignLines(snapshot, phase) {
  if (snapshot.length === 0) return [`外来实例（${phase}）：无`];
  return snapshot.map(
    (p) => `外来实例（${phase}）：pid ${p.pid}，${p.kind === "bundle" ? "安装版 / .app" : "dev"}，${p.cmd}（只记 pid 与路径，不读其界面）`,
  );
}
