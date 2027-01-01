// 保存链路（手动保存 / 冲突恢复 / 外部修改处置 / 崩溃备份）的唯一持有者。
// M127 从 main.ts 抽出：main.ts 收敛为装配层，本模块持有全部保存相关状态与决策。
//
// 状态边界（M149 多标签后按**路径**键控）：每个打开文档的 path / revision / 在途标记 /
// 备份定时器都在这里，键是 vault 相对路径。main.ts 不再自行维护副本，只经
// displayedPath()（前台标签的路径）、beginSwitch()、noteOpened()、noteVaultReset()、
// vaultSwitchBlock() / saveAllDirty()（切换 vault 的前置判据与「保存并切换」出口，M163
// 起提示与三动作由装配层在拦下它的地方给出）与本模块交互。
//
// 为什么从「当前展示文档」升级成「按路径」（M149）：多标签下「当前展示的文档」不再唯一，
// 定时器必须逐标签独立——旧实现只有一个 reconcileTimer，切标签会把待写的定时器带到新
// 文档上（把 A 的内容写进 B 的路径，静默数据损坏）。逐路径键控同时给出「后台标签被外部
// 修改也要如实处置」的能力（旧实现只查 displayedPath，多标签会漏报）。
//
// **写盘时机归作者**（M278，change remove-autosave 裁决移除自动保存）：本模块不再有任何
// 「编辑器 dirty 即自行落盘」的路径——`⌘S`（连同冲突处置的两个动作与另存为新文件）是唯一
// 写 vault 内文档的入口。dirty 内容改由两条机制覆盖：**退出 / 切文件 / 切 vault / 关标签的
// dirty 守卫**（主动离开）与**崩溃备份**（被动中断）。备份的触发也从「自动保存失败分支」
// 改成自有 debounce（RECOVERY_DEBOUNCE_MS），生命周期与 dirty 对齐（回到基线即清除）。

import type { FsChangeKind } from "./bindings/FsChangeKind";
import type { ReadSnapshot } from "./bindings/ReadSnapshot";
import { logEvent } from "./diagnostics";
import { backupRestore } from "./editor-annotations";
import type { EditorHandle } from "./editor";
import { isDocSession } from "./session-kind";
import {
  createFile,
  documentSave,
  errorMessage,
  fsReadSnapshot,
  isCommandError,
  recoveryBackup,
  recoveryDiscard,
  recoveryLoad,
  recoveryList,
  wikilinkCreate,
} from "./ipc";
import { errorText, t } from "./copy";
import type { ToastTone } from "./toast-stack";
import type { CopyKey } from "./copy-data";
import { extensionOf, fileClass } from "./preview/attachments";

/** dirty 守卫提示（无法切换 / 无法退出）的标识类：dirty 清除时整批撤下。 */
export const SAVE_GUARD_TOAST_CLASS = "toast-dirty-guard";

/** 崩溃备份 debounce：停止输入后 2s。**停止输入**是语义关键——每次文档变化重置，
 * 连续打字期间不写（避免半句内容触发一串写入）；2s 是「短暂停顿不打扰、长停顿已备份」
 * 的折中，与自动保存移除前的窗口值等价（那时也是「停止输入 2s 后内容才离开内存」，只是
 * 目的地从 vault 换成恢复目录）。M149 起每个标签各有一份该定时器，互不重置。 */
export const RECOVERY_DEBOUNCE_MS = 2000;

/** 备份元数据里没有 CAS 基准（老格式备份 / 元数据读取失败）时用的哨兵：它不等于
 *  任何磁盘 revision，随后的保存必定按 CAS 报冲突，用户必须显式处置——宁可多一次
 *  冲突提示，也不静默覆盖磁盘上可能较新的版本。 */
const UNKNOWN_BASE_REVISION = "recovery-unknown-base";

/** 打开文件的落点意图（M149 多标签）。装配层（main.ts 的 openFile）据此决定内容落到
 *  哪个标签上；本模块只在「另存为新文件」与「恢复崩溃备份」两条链路上指定它——那两条
 *  都是「当前这份文档换个落点」的语义，必须就地替换前台标签，不能另开一个。 */
export type OpenIntent =
  /** 就地替换当前标签的文档（跟随链接、另存为新文件、恢复备份）。 */
  | "current"
  /** 复用可复用标签（单击文件树的默认语义）；没有可复用的就新建一个临时标签。 */
  | "preview"
  /** 新建固定标签（⌘-点击 / 双击文件树）。 */
  | "pinned";

export interface ToastAction {
  label: string;
  run(): void;
}

export type ToastFn = (
  text: string,
  actions?: ToastAction[],
  sticky?: boolean,
  tone?: ToastTone,
) => HTMLElement;

/** 切换 vault 的 dirty 前置判据（M149 判据，M163 起只给判据、不给提示）。 */
export interface VaultSwitchBlock {
  /** 有未保存修改的标签数（判据：任一**有路径**的标签 dirty）。 */
  dirtyCount: number;
  /** 这些脏标签里是否有**不可保存**的（不可编辑文件类 / 未登记 CAS 基准）——有则「保存并
   *  切换」这条出口给不出来（走不通的建议不给，change task 4.2）。 */
  hasUnsaveable: boolean;
}

/** 重载结果：false = 没有重载；true = 已重载；"marked" = 外部改动自动重载且留下了改动标记
 *  （change add-external-change-marks-jan01：调用方据此让改动条替代「已自动重载」提示）。 */
type ReloadOutcome = boolean | "marked";

export interface SaveControllerDeps {
  editor: EditorHandle;
  /** toast 挂载点（守卫提示的整批撤下要按 DOM 查询）。 */
  container: HTMLElement;
  toast: ToastFn;
  /** 另存为新文件 / 恢复备份后切换打开（main 的 openFile：含模式裁决与树/标签同步）。
   *  intent 为 "current"：两条链路都是「当前文档换个落点」，必须就地替换前台标签。
   *
   *  **不带 kind**：这两条链路打开的落点由「已创建/已存在的 vault 相对路径」唯一确定，
   *  文件分类是扩展名注册表的事——由装配层用 `openKind(path)` 现取（同一真源，
   *  MUST NOT 让本模块按 md / 非 md 各判一次；M130 的 `"md"` 硬编码正是这类错配）。 */
  /** 返回是否真的打开了目标（被守卫拦下 / 读失败 / 被更新的打开请求取代都为 false）。
   *  恢复与另存链路据此决定是否继续写入，MUST NOT 只看 await 是否结束。 */
  openFile: (path: string, intent?: OpenIntent) => Promise<boolean>;
  /** wikilink 解析缓存整批失效（内容/来源已换）。 */
  invalidateResolve: () => void;
  /** 撤下「暂不支持预览」覆盖层（重载成功后）。 */
  showEditor: () => void;
  /** 覆盖层是否处于隐藏（普通编辑态）；覆盖层在场时不重载文档。 */
  isNoticeHidden: () => boolean;
  /** 前台文档**就地重载**之后按装载口径恢复阅读位置（M286）：重载把视口复位到篇首
   *  （`editor.reloadSession` 的既有复位），不补这一句读者就会从篇首重新开始——与
   *  `openFile` 走的 `readingPositions.restoreFor` 是同一条（M279 的 T6 实证）。
   *  实现方（装配层）MUST 用同一个 store，MUST NOT 自己读盘。 */
  restoreReadingPosition: (path: string) => void;
  /** 前台文档被**就地重载**：内容取自旧一份文档的浮层必须退出（M286）。表格 / 代码块全屏的
   *  快照是**打开那一刻**渲染态 DOM 的深克隆——文档换代之后继续挂着就是展示已不存在的内容；
   *  改前这里只有遮罩自己的 blur 兜底（注释声称它兜住「文档代际变化」），实测不触发。
   *  只在前台文档重载时调用（后台标签只换代它的 state，没有视口也没有浮层）。 */
  documentReplaced: () => void;
}

/** 崩溃备份的双子条件读数（change add-persistence-health-status-nov23 design §5.1）。
 *  **只读快照**：装配层按它渲染横幅与标签后缀，MUST NOT 另存一份失败集合。 */
export interface RecoveryFailures {
  /** 写失败子条件：这些路径的 dirty 内容当前没有得到备份（按最近失败时刻升序）。 */
  paths: string[];
  /** 枚举失败子条件：无法确认是否存在残留备份（`recovery_list` 失败）。与 `paths` 相互独立。 */
  listFailed: boolean;
}

export interface SaveController {
  /** 前台标签的 vault 相对路径；空工作区（没有打开文件）为 undefined。 */
  displayedPath(): string | undefined;
  /** 前台文档的 dirty 守卫；返回 false 时已给出人话提示。用于「就地替换前台标签」
   *  这一类会丢内容的动作；空工作区恒 clean，直接放行。 */
  guard(action: string): boolean;
  /** 切换 vault 的 dirty 前置判据（M149 判据原样，M163 起调用形态变了）：**任一**标签有
   *  未保存修改就拦下——切 vault 会把全部标签一起作废。返回被拦下的信息（脏标签数 +
   *  是否含不可保存的脏标签）；无脏标签返回 null。
   *
   *  本函数**不弹提示**：切 vault 是用户主动发起的整窗换上下文动作，提示与出口（保存并
   *  切换 / 放弃修改并切换 / 取消）必须摆在拦下它的地方，由调用方（装配层的切换流程）
   *  给出。这里只回答「能不能切」以及「规模有多大」。 */
  vaultSwitchBlock(): VaultSwitchBlock | null;
  /** 保存**全部**可保存的脏标签（切换的「保存并切换」出口用；手动 ⌘S 只存前台那一个）。
   *  返回「是否已无脏标签」：有任一条没闭环（冲突 / 写失败 / 无落盘基准）即 false，调用方
   *  据此**不**继续切换（change task 4.2）。每条失败的提示与出口由保存链路自己给出。 */
  saveAllDirty(): Promise<boolean>;
  /** 打开新文档前调用：世代自增、清空上一文档的暂停态与定时器。返回的世代号
   * 兼作 editor 装载的 requestId（原 fileRequest 与 documentGeneration
   * 恒同增同减，合并为一个计数器）。 */
  beginSwitch(): number;
  isCurrent(serial: number): boolean;
  /** 读快照成功后登记某个文档的磁盘 revision（CAS 基准）。不可编辑的文件类传 undefined——
   *  该文档不可保存，见 saveBaseline。 */
  noteOpened(path: string, revision: string | undefined): void;
  /** vault 装载 / 复位：清空全部文档的展示状态、世代自增、撤下暂停态、定时器与恢复提示。 */
  noteVaultReset(): void;
  /** 切 vault 提交前的最终段（change preserve-vault-handoff-dec25）：有保存在途即返回 false；
   *  否则抑制新的备份 / 保存 / 备份删除 / 恢复与外部变更动作，并排净已在途的备份写入与删除。
   *  返回 true 后旧 vault 不再产生新的写入，直到 noteVaultReset（已提交）或 abortVaultSwitch。 */
  prepareVaultSwitch(): Promise<boolean>;
  /** 切换未提交（取消 / 目标失败 / 期间有新编辑）：解除抑制，补做期间推迟的备份删除，并给
   *  仍 dirty 的路径立即补一份备份。幂等。 */
  abortVaultSwitch(): void;
  /** 手动保存（Cmd+S）：只存**前台**标签；当前文档不可保存而又有修改时必须给出可见
   *  反馈，MUST NOT 静默。 */
  save(): Promise<void>;
  /** watch 命中已打开文档的处置（M124 分流 + M149 按路径 + M278 自身写盘回声判据）。 */
  handleExternalChange(path: string, kind: FsChangeKind): void;
  /** 清除某路径的崩溃备份（「关标签时放弃修改」这类不经 dirty 跃迁的放弃动作的出口）。
   *  dirty 转 clean 的常规路径由本模块自己的订阅覆盖，无须调用方显式调用。 */
  forgetBackup(path: string): void;
  /** 是否还有文档保存在写盘（「放弃全部并退出」入口的前置判据；有在途保存时不得开始清理）。 */
  hasInFlightSave(): boolean;
  /** 「放弃全部并退出」前的备份静默化（change quit-discard-all-dec06）：取消这些路径的待写
   *  debounce、阻止退出阶段排入新备份、await 已在途的 `recovery_backup`。返回 false 表示
   *  此刻不能安全开始（已有保存在途），调用方 MUST NOT 继续删除备份或退出。
   *
   *  只做「不再有新写入」这一步；删除由后端显式 discard 命令一次完成（不在这里调用
   *  `forgetBackup`——它只推进请求序号并 fire-and-forget，无法证明没有迟到写入）。 */
  prepareDiscard(paths: string[]): Promise<boolean>;
  /** 清理失败 / 退出被拒时恢复备份保护：解除静默化，并给仍 dirty 的路径立即补一份备份。
   *  幂等；没有进入过静默化时是 no-op。 */
  restoreBackupProtection(paths: string[]): void;
  /** app 内改名后把按路径键控的状态迁到新键上（**备份生命周期的第五条路径**，r1 评审 P2-2）：
   *  旧路径的备份作废，磁盘 revision 基准迁到新键（改名不改字节，CAS 依旧有效），仍 dirty
   *  的会话按新路径立即补一份备份。目录改名由调用方对每个受影响的会话路径各调一次
   *  （`editor.remapSessionPaths` 返回的路径对逐条喂进来）。 */
  noteRenamed(from: string, to: string): void;
  /**
   * 推进某路径的磁盘 revision 基准（change add-semantic-image-naming，design §5.3 / task 6.6）：
   * 后台改写的规范化机制是「后端改了磁盘、但前端保留了 dirty 内存」——内存里的引用由装配层
   * 就地改写，磁盘那一份也已经被后端改过，因此基准必须换到新值，否则用户下一次 ⌘S 会撞上
   * 「磁盘比你新」的假 CAS 冲突。只对**已登记**的路径生效（未打开的路径没有登记，调用是 no-op）。
   */
  noteRevisionAdvanced(path: string, revision: string): void;
  /**
   * 一篇 clean 的打开文档被**本应用的其它能力**改写（图片语义改名改写引用）后的处置：
   * 盘上内容已是最终结果，按既有 reload 路径就地重载并推进 revision（用户无未保存内容可丢）。
   * 调用时若该路径已变 dirty（用户在窗口内开始输入），只推进基准、不重载——不丢用户输入。
   *
   * 返回 Promise：调用方（装配层的命名对账）要等基准真正推进之后再撤回声抑制——否则
   * 「抑制已撤、基准未推进」的窗口里到达的写盘事件会被误判成外部修改。
   */
  noteRewritten(path: string, revision: string): Promise<void>;
  /** dirty 清除时整批撤下守卫提示（保存成功 / 重载）。 */
  clearGuardToasts(): void;
  /** vault 装载后检查残留崩溃备份并给恢复入口。 */
  checkRecovery(): Promise<void>;
  /** 崩溃备份失败的只读快照（横幅 / 标签后缀的唯一数据源）。 */
  recoveryFailures(): RecoveryFailures;
  /** 订阅失败集合变化（写失败 / 成功 / 转 clean / 改名 / 枚举失败与恢复）；返回退订。 */
  onRecoveryFailureChange(listener: () => void): () => void;
  /** 某路径当前是否处于「备份写失败」子条件（标签读屏名 / 悬停提示后缀的判据）。 */
  isRecoveryFailure(path: string): boolean;
}

// 保存失败的界面反馈（M101 验收修复）：冲突 / 写入失败 / 结果未知都必须给出
// 可理解的提示并说明修改仍保留在内存，不得静默或只剩技术化 message。
//
// M282（change ui-language-i18n 的 D6 裁决）：文案改由**前端按 code 渲染**（`errorText`，
// 表条目 D187 / D188 / D41 / D174），本清单只剩**保存语境的差异**——同一个 `fs_not_found`
// 在通用的文件读路径上是「文件不存在：{rel}」（D174），而在保存路径上要额外交代「修改未丢失」
//（D47）。其余三个 code 的保存措辞与通用条目逐字相同，因此不再各写一份（REVIEW.md 「同一语义两处真源」条）。
const SAVE_ERROR_OVERRIDES: Partial<Record<string, CopyKey>> = {
  fs_not_found: "D47",
};

/** 「另存为新文件」的非 md 候选相对路径（editable-non-md-files §3.8）：目录不变，
 *  basename 变 `原名-恢复{suffix}`，**扩展名原样保留**（`config.yaml` → `config-恢复.yaml`；
 *  无扩展名的 `LICENSE` → `LICENSE-恢复`）。dotfile（`.gitignore`）按无扩展名处理——
 *  整体当原名，副本仍是点文件（`.gitignore-恢复`），不会变成 `-恢复.gitignore`。
 *
 *  纯函数、无依赖：单测在 tests/unit/save-controller.test.ts 逐形态断言（扩展名保留是
 *  spec fs-io「非 md 另存保留原扩展名」的直接判据）。 */
export function recoveryCopyPath(fromPath: string, suffix: string): string {
  const slash = fromPath.lastIndexOf("/");
  const dir = slash < 0 ? "" : fromPath.slice(0, slash + 1);
  const base = fromPath.slice(slash + 1);
  const dot = base.lastIndexOf(".");
  const stem = dot <= 0 ? base : base.slice(0, dot);
  const ext = dot <= 0 ? "" : base.slice(dot);
  return `${dir}${stem}-恢复${suffix}${ext}`; // i18n-exempt: data —— 派生文件名进磁盘，是数据不是文案（design §6.3）
}

/** md 另存用的 wikilink 目标名（去目录、去 `.md`/`.markdown` 扩展名 + 恢复序号）。
 *  md 链路经 `wikilink_create` → `create_target` 拼回 `.md`，因此这里**不带**扩展名——
 *  与 M124 起的既有行为逐字一致，本 change 不动这条链路。 */
function markdownRecoveryName(fromPath: string, suffix: string): string {
  const base = fromPath.slice(fromPath.lastIndexOf("/") + 1);
  return `${base.replace(/\.(md|markdown)$/i, "")}-恢复${suffix}`; // i18n-exempt: data —— 同上（wikilink 目标名）
}

/** 一次保存发起时的归属凭据：路径、装载世代与本次在途 token。应答落地时先核对它是否仍是
 *  该路径的当前持有者（见 owns）——vault 复位 / 重新打开同名路径 / app 内改名都会让旧凭据
 *  整体失效：旧 revision 不得写进新文档的 CAS 基准，失败提示也不得挂到新文档上（M847）。 */
interface SaveTicket {
  path: string;
  epoch: number;
  token: number;
}

export function createSaveController(deps: SaveControllerDeps): SaveController {
  const { editor, toast } = deps;

  /** 文件打开世代号：兼作装载事务的 requestId（main 的 openFile 用它丢弃迟到的快照）。
   *  保存链路**不用**它做失效判据——判据是**路径级装载世代**（`saveEpoch`），否则开一个新标签
   *  会把另一个标签在途的保存结果误丢（M847）。 */
  let serial = 0;
  /** path → 磁盘 revision（CAS 基准）。不可编辑的文件类（image/binary，不进编辑器）不登记。 */
  const revisions = new Map<string, string | undefined>();
  /** path → 装载世代：这条路径上的**文档换了一份**（vault 复位 / 重新打开 / app 内改名）就推进。
   *  保存开始时随路径捕获，应答落地时不一致即整体丢弃（见 SaveTicket 与 owns）。 */
  const saveEpoch = new Map<string, number>();
  let epochSeq = 0;
  /** path → 在途保存的租约（原先是路径集合）。旧保存的 finally 只撤自己的 token：同一路径的
   *  下一份保存已经开始时，迟到应答 MUST NOT 把它的在途标记一并删掉（M847）。 */
  const saving = new Map<string, SaveTicket>();
  let saveSeq = 0;
  /** 崩溃备份 debounce 定时器，按路径（M149：逐标签独立，切标签不互相重置）。
   *  它是 dirty 内容目前**唯一**的定时写入者，路径键控因此更要紧：错位的代价从
   *  「写错文件」变成「恢复时给出错路径的内容」。 */
  const timers = new Map<string, number>();
  /** 在途的崩溃备份写入，按路径（change quit-discard-all-dec06）：退出前的清理必须等完它们，
   *  否则删除之后迟到的写入会把刚丢弃的内容重新备份出来。
   *
   *  每条路径保存**全部**在途 promise，而不是只留最新一份：同一路径允许两份备份同时在途
   *  （用户在先一份写完前继续键入）；只等最新一份时，较旧的那份仍可能在删除之后落盘，
   *  把刚丢弃的内容重新备份出来。完成时按**对象身份**从集合里移除，不能误删同路径的新项。 */
  const backupInFlight = new Map<string, Set<Promise<void>>>();
  /** 退出清理阶段：不再排期 / 不再开始任何新备份，直到清理闭环或恢复保护。 */
  let backupsSuppressed = false;
  /** 崩溃备份恢复提示的浮条（换 vault 时整批撤下，避免提示指向旧 vault）。 */
  const recoveryPrompts = new Set<HTMLElement>();
  /** 装载代次（前端视角）：noteVaultReset 推进。跨等待的恢复 / 外部变更 / sticky 动作按它判
   *  「还是不是发起时那一次装载」——同库重开同样推进（同一路径是不同的装载）。 */
  let vaultSeq = 0;
  /** 切 vault 最终段：见 prepareVaultSwitch。 */
  let switching = false;
  /** 切换最终段内被推迟的备份删除（只清本代工作备份）：中止时补做，提交时由切换清理负责。 */
  const deferredForgets = new Set<string>();
  /** 在途的备份删除：切换最终段要等它们结束，旧删除不得穿过提交点。 */
  const discardInFlight = new Set<Promise<void>>();
  /** path → 已恢复进缓冲、尚未被接手的待恢复记录（token 精确指向那份记录）与装载世代。
   *  保存成功后按 token 丢弃；带 restored_token 的备份写成功即视为可靠接手（后端负责）。 */
  const restoredRecords = new Map<string, { token: string; epoch: number }>();
  /** path → 外部变更处理序号：同一路径的多次通知只让最新一次的读数生效（乱序 / 同名重开保护）。 */
  const externalReads = new Map<string, number>();
  let externalSeq = 0;
  /** 恢复提示按记录（path + token）去重：同一记录不重复弹。 */
  const promptedRecords = new Map<string, HTMLElement>();

  // ---------------------------------------------------------------------------
  // 按路径的会话访问（保存链路的全部「这是哪份文档」判定都经这里）
  // ---------------------------------------------------------------------------

  function sessionOf(path: string) {
    return editor.sessionForPath(path);
  }

  function contentOf(path: string): string | null {
    const session = sessionOf(path);
    return session === undefined ? null : session.state.doc.toString();
  }

  function isDirty(path: string): boolean {
    return sessionOf(path)?.dirty ?? false;
  }

  // ---------------------------------------------------------------------------
  // 保存应答的归属（M847）
  // ---------------------------------------------------------------------------

  /** 某路径当前的装载世代（从未登记过的路径按 0 算——能发起保存的路径一定由 noteOpened /
   *  noteRenamed 登记过世代）。 */
  function epochOf(path: string): number {
    return saveEpoch.get(path) ?? 0;
  }

  /** 让某路径上的旧保存应答整体失效：装载世代推进，并撤下该路径的在途租约，新文档因此可以
   *  立即开始自己的保存。旧应答的 finally 按 token 判归属，撤不下后来者（见 endSave）。 */
  function invalidateSaveResponses(path: string): void {
    saveEpoch.set(path, ++epochSeq);
    saving.delete(path);
  }

  /** 占住某路径的在途保存，返回本次保存的归属凭据。 */
  function beginSave(path: string): SaveTicket {
    const ticket: SaveTicket = { path, epoch: epochOf(path), token: ++saveSeq };
    saving.set(path, ticket);
    return ticket;
  }

  /** 应答是否仍归本次保存所有：装载世代未变，且该路径的在途租约仍是自己。任一不成立都
   *  MUST 整体丢弃——不写 revision、不清 dirty、不弹提示（M847 的 finding）。 */
  function owns(ticket: SaveTicket): boolean {
    return epochOf(ticket.path) === ticket.epoch && saving.get(ticket.path)?.token === ticket.token;
  }

  // 崩溃备份失败的**唯一事实源**（design §5.1）：写失败按路径键控（值 = 最近失败时刻，
  // 用于「最早失败路径」的稳定排序）；枚举失败是独立子条件。只在内存、不写配置、不跨重启。
  const failedBackups = new Map<string, number>();
  /** 路径 → 最近一次备份请求的序号。只有最新请求的应答能改失败集合——同一路径前一次备份
   *  仍在途时后一次可以开始，旧应答（成功或失败）都不能覆盖新状态。 */
  const backupRequests = new Map<string, number>();
  let backupSeq = 0;
  /** 枚举请求序号：启动检查与「重新检查」可以重叠，只接收最新一次结果。 */
  let recoveryCheckSeq = 0;
  let recoveryListFailed = false;
  const recoveryFailureListeners = new Set<() => void>();

  function notifyRecoveryFailures(): void {
    for (const listener of recoveryFailureListeners) listener();
  }

  function beginBackupRequest(path: string): number {
    const request = ++backupSeq;
    backupRequests.set(path, request);
    return request;
  }

  /** 该请求是否仍是这条路径上最新的一次备份（旧应答整体作废）。 */
  function isLatestBackupRequest(path: string, request: number): boolean {
    return backupRequests.get(path) === request;
  }

  function settleBackupRequest(path: string, request: number): void {
    if (backupRequests.get(path) === request) backupRequests.delete(path);
  }

  function markBackupFailed(path: string): void {
    failedBackups.set(path, Date.now());
    notifyRecoveryFailures();
  }

  /** 清除某路径的写失败子条件（幂等；无条目不通知——避免无界重绘）。 */
  function clearBackupFailed(path: string): void {
    if (failedBackups.delete(path)) notifyRecoveryFailures();
  }

  /** 收尾只撤自己的租约（幂等）：token 不匹配说明该路径已被新一代保存接管，MUST NOT 误删。 */
  function endSave(ticket: SaveTicket): void {
    if (saving.get(ticket.path)?.token === ticket.token) saving.delete(ticket.path);
  }

  function saveErrorMessage(e: unknown): string {
    if (isCommandError(e)) {
      const override = SAVE_ERROR_OVERRIDES[e.code];
      if (override !== undefined) return t(override);
      // 其余 code 统一套「保存失败：{原因}」的外壳，{原因} 由 errorText 按 code 渲染
      //（en 界面因此也是英文；`message` 只留给日志与未知 code）。
      return t("D229", { reason: errorText(e) });
    }
    return t("D229", { reason: errorMessage(e) });
  }

  /** 取消该路径待写的崩溃备份定时器（切文件 / 重新打开 / 内容再变时调用）。 */
  function cancelBackupTimer(path: string): void {
    const timer = timers.get(path);
    if (timer === undefined) return;
    window.clearTimeout(timer);
    timers.delete(path);
  }

  /** 开始一次崩溃备份并登记在途凭据。所有备份触发点都经这里（定时器与改名后的立即补写），
   *  退出清理的 `prepareDiscard` 才能确定「await 完这些 promise 就不会再有迟到写入」。 */
  function trackBackup(path: string): void {
    const task = backupDirty(path);
    let tasks = backupInFlight.get(path);
    if (tasks === undefined) {
      tasks = new Set();
      backupInFlight.set(path, tasks);
    }
    tasks.add(task);
    const settle = (): void => {
      const current = backupInFlight.get(path);
      if (current === undefined) return;
      // 按对象身份移除：同路径后起的备份不能被前一份的收尾误删。
      current.delete(task);
      if (current.size === 0) backupInFlight.delete(path);
    };
    void task.then(settle, settle);
  }

  /** 退出清理前的备份静默化：见接口注释。检查与抑制在同一个同步段内完成——JS 单线程下，
   *  此后不会有定时器回调或改名补写插入新的备份。 */
  async function prepareDiscard(paths: string[]): Promise<boolean> {
    if (backupsSuppressed || switching) return false;
    if (saving.size > 0) return false;
    for (const path of paths) cancelBackupTimer(path);
    backupsSuppressed = true;
    const pending: Array<Promise<void>> = [];
    for (const path of paths) {
      const tasks = backupInFlight.get(path);
      if (tasks !== undefined) pending.push(...tasks);
    }
    // backupDirty 自己吞掉写失败（失败只记入 recoveryFailures），这里等的是「写入尝试结束」，
    // 与成败无关：失败的写在删除之后不会再落盘，成功的写已经落盘、随后被后端删除。
    await Promise.all(pending);
    return true;
  }

  /** 退出取消失败后的备份保护：解除静默化，仍 dirty 且可备份的路径立即补写。 */
  function restoreBackupProtection(paths: string[]): void {
    if (!backupsSuppressed) return;
    backupsSuppressed = false;
    for (const path of paths) {
      if (isDirty(path) && saveBaseline(path) !== null) trackBackup(path);
    }
  }

  /** 清除某路径的崩溃备份：幂等、失败只作罢（备份的清理不得反过来打断编辑路径）。
   *  「恢复提示的丢弃动作」另有一条带 toast 的同族函数（discardBackup），别混。 */
  function forgetBackup(path: string): void {
    // 内容已被保存 / 放弃 / 改名：该路径不再有「dirty 内容未得到备份」的风险，
    // 写失败子条件随之清除（design §5.2）。同时推进备份请求序号——在途的旧备份应答
    // 不得在这之后把已 clean 的路径重新标成失败（与 P1-1 同一条请求世代纪律）。
    beginBackupRequest(path);
    clearBackupFailed(path);
    // 切换最终段：删除推迟（提交后由切换清理负责源库，中止时补做），不得穿过提交点。
    if (switching) {
      deferredForgets.add(path);
      return;
    }
    trackDiscard(recoveryDiscard(path));
  }

  /** 登记一次在途的备份删除（失败只作罢），切换最终段据此排净。 */
  function trackDiscard(request: Promise<void>): void {
    const task = request.catch(() => {});
    discardInFlight.add(task);
    void task.then(() => void discardInFlight.delete(task));
  }

  /** 恢复内容已被成功保存：那份待恢复记录按精确 token 退出（只在同一装载世代内成立）。 */
  function releaseRestored(path: string, epoch: number): void {
    const record = restoredRecords.get(path);
    if (record === undefined || record.epoch !== epoch) return;
    restoredRecords.delete(path);
    if (switching) return; // 宁留不删：最终段不发删除，记录留待下次检查处理
    trackDiscard(recoveryDiscard(path, record.token));
  }

  /** 切 vault 最终段（见接口注释）。检查与抑制同步完成，此后不再有新写入排入。 */
  async function prepareVaultSwitch(): Promise<boolean> {
    if (switching || backupsSuppressed) return false;
    if (saving.size > 0) return false;
    switching = true;
    for (const timer of timers.values()) window.clearTimeout(timer);
    timers.clear();
    const pending: Array<Promise<void>> = [...discardInFlight];
    for (const tasks of backupInFlight.values()) pending.push(...tasks);
    await Promise.all(pending);
    // 等待期间登记的删除（备份收尾不会再发起删除，这里只是保险的第二轮）。
    if (discardInFlight.size > 0) await Promise.all([...discardInFlight]);
    return switching;
  }

  function abortVaultSwitch(): void {
    if (!switching) return;
    switching = false;
    for (const path of deferredForgets) {
      // 中止期间该路径又变脏：工作备份仍需要，不补删除。
      if (!isDirty(path)) trackDiscard(recoveryDiscard(path));
    }
    deferredForgets.clear();
    for (const session of editor.sessions()) {
      const path = session.path;
      if (path !== undefined && session.dirty && saveBaseline(path) !== null) trackBackup(path);
    }
  }

  /** app 内改名（菜单改名，M244）后把按路径键控的状态迁到新键上——备份生命周期的**第五条**
   *  路径（r1 评审 P2-2）。前四条（保存成功 / 撤销回基线 / 关标签放弃 / 切 vault 放弃）清的都是
   *  **当前路径**的备份，而改名换的正是这个键：不迁的话，dirty 文档的那份备份会留在旧路径上成
   *  孤儿——随后在新路径上「保存成功」或「放弃修改」清的都是新路径，旧路径那份要到下次启动才
   *  以「发现未保存的崩溃备份」出现，而它指向的文件已经不存在（「恢复内容」打不开，只有
   *  「丢弃备份」能清）。M278 之前备份只在冲突待决时罕有落盘、这个洞极窄；备份改成「每次停顿
   *  满窗口就写一份」之后，每一次 app 内改名都会踩到它。
   *
   *  基准一并迁移：改名不改字节（M244 的口径），CAS 基准因此仍然有效，而它在按路径键控的表里
   *  ——不迁的话新路径会落进 `saveBaseline` 的 null 分支，文档此后不可保存（⌘S 只会给
   *  「尚未可保存（未登记磁盘版本）」），直到重新打开该文件。
   *
   *  目标路径已有备份时的取舍：先清旧路径、再按新路径写一份（`recovery_backup` 是覆盖式写入，
   *  同一 (vault, 相对路径) 只留最新一份）。**以新写为准**是这里唯一的保守口径——目标路径若真
   *  有残留备份，那也是一份指向不存在 / 已被改名的文件的陈旧内容，而被改名会话的内存缓冲是此刻
   *  最新的那一份。 */
  function noteRenamed(from: string, to: string): void {
    if (from === to) return;
    // 改名换的也是「这条路径上的文档」：旧保存的应答（成功 revision 与失败提示）对新键都不再
    // 成立，两个键的在途租约一并撤下——旧保存不得挡住新键上的下一次保存（M847）。
    invalidateSaveResponses(from);
    invalidateSaveResponses(to);
    if (revisions.has(from)) {
      revisions.set(to, revisions.get(from));
      revisions.delete(from);
    }
    cancelBackupTimer(from); // 旧键的待写定时器随键一起作废（否则它到期后又落回旧路径）
    // 待恢复记录挂在旧路径上：不随改名搬运、也不删（宁留不删，下次检查仍能处理）。
    restoredRecords.delete(from);
    restoredRecords.delete(to);
    forgetBackup(from);
    const session = sessionOf(to);
    if (session === undefined || !session.dirty) return;
    trackBackup(to); // 立即补一份：不留「旧备份已清、下次键入才有新备份」的空窗
  }

  /** 推进磁盘 revision 基准（change add-semantic-image-naming，design §5.3）：dirty 文档的
   *  引用被后端在盘上改过、前端又在内存里做了同样的改写——内存仍是用户的那一份，基准必须
   *  跟上盘上的新值，否则下一次 ⌘S 是假 CAS 冲突。只对**已登记**的路径生效：未打开的路径
   *  没有基准可推进（下次打开时按当时的磁盘内容登记）。 */
  function noteRevisionAdvanced(path: string, revision: string): void {
    if (!revisions.has(path)) return;
    revisions.set(path, revision);
  }

  /** clean 的打开文档被本应用其它能力改写后的就地重载（同上）：盘上内容已是最终结果，
   *  按既有 reload 路径换掉缓冲并推进基准（用户无未保存内容可丢）。
   *
   *  **dirty 复查**：判定 clean 与真正重载之间有窗口，用户在窗口里开始输入就只推进基准、
   *  不重载——MUST NOT 吞掉这一拍里敲进去的内容。 */
  async function noteRewritten(path: string, revision: string): Promise<void> {
    if (sessionOf(path) === undefined) {
      revisions.set(path, revision);
      return;
    }
    if (isDirty(path)) {
      revisions.set(path, revision);
      return;
    }
    await reloadDocument(path);
  }

  // ---------------------------------------------------------------------------
  // 文档切换与展示状态
  // ---------------------------------------------------------------------------

  /** 前台标签的 vault 相对路径（未打开文件为 undefined）。
   *
   *  M317 2.2：这里的「前台」= **活跃 pane 的前台标签**——`editor` 是装配层的**复合句柄**，
   *  `activeSession()` 解析到活跃 pane。因此保存落点、dirty 判定、revision CAS 与崩溃备份
   *  debounce 的**逐路径键控全部不变**，只是「前台」的定义从「全局唯一会话」变成「活跃 pane
   *  局部」。配套口径（同一复合句柄保证）：⌘S 只存活跃 pane 的前台标签；切 vault / 退出守卫
   *  与外部变更处置取**全部 pane** 会话的并集（`editor.sessions()` 是跨 pane 并集，见
   *  `vaultSwitchBlock` / `saveAllDirty` / `dispatchExternalChange`）。 */
  function displayedPath(): string | undefined {
    return editor.activeSession().path;
  }

  /** 前台文档的落盘基准（CAS 用 revision）；不可保存返回 null——判据是**会话的可编辑标志**
   *（editable-non-md-files：md 与注册表文本类均为真，image/binary 不进编辑器因而恒为假），
   *  无 revision 表示这个可编辑文档还没登记基准（尚未读到快照）。两处都为 null 时写回去
   *  要么被后端拒、要么无从校验。
   *
   *  与编辑器的视图层/派发层可编辑性**同一真源**（会话 editable 标志，来自注册表的
   *  isEditablePath）——MUST NOT 在这里再按模式或扩展名判一次（M130 的保存死态根因正是
   *  两处各持一份判据）。 */
  function saveBaseline(path: string): string | null {
    const session = sessionOf(path);
    if (session === undefined || !session.editable) return null;
    return revisions.get(path) ?? null;
  }

  /** 前台文档的 dirty 守卫（M130 语义不变）。用于「就地替换前台标签」这一类会丢内容的
   *  动作——有文件路径的前台标签之间是标签切换，不丢内容，因此不设守卫；无路径的前台是
   *  **空工作区**（change make-no-tab-empty-workspace-nov28），结构性只读、恒 clean，
   *  没有内容可丢，直接放行。
   *
   *  无落盘基准的 dirty（不可编辑文件类 / 未登记 revision）不能沿用
   *  「请先保存（Cmd+S）」——那是一条走不通的建议；改指撤销修改，给出真正的出口。 */
  function guard(action: string): boolean {
    const path = displayedPath();
    // 空工作区没有活动文档、没有 dirty：没有可拦的内容（打开文件就地复用占位会话）。
    if (path === undefined) return true;
    if (!isDirty(path)) return true;
    const blocked = saveBaseline(path) === null
      ? t("D230", { action })
      : t("D231", { action });
    toast(blocked).classList.add(SAVE_GUARD_TOAST_CLASS);
    return false;
  }

  /** 切换 vault 的守卫判据（M149 判据不变，M163 起**只给判据不弹提示**）：任一有路径的
   *  标签 dirty 即拦下。切 vault 会把全部标签一起作废，所以判据是全体——旧实现只有一个
   *  文档，两者等价。
   *
   *  旧实现（M149–M162）在这里自己弹一句点名单个脏标签的 sticky 提示；M163 把提示与出口
   *  移到拦下它的地方（切换流程的三动作，见装配层的 guardVaultSwitch），因为「哪些标签脏」
   *  已由标签栏逐标签的 dirty 点承担（D90），而这一句要回答的是「损失规模」——判据是全体
   *  标签，数量才是全体视角的信息。两条旧提示串随之退场，不再有消费者。 */
  function vaultSwitchBlock(): VaultSwitchBlock | null {
    const dirty = editor
      .sessions()
      .filter((session) => session.path !== undefined && session.dirty);
    if (dirty.length === 0) return null;
    return {
      dirtyCount: dirty.length,
      hasUnsaveable: dirty.some((session) => saveBaseline(session.path as string) === null),
    };
  }

  function beginSwitch(): number {
    return ++serial;
  }

  function noteOpened(path: string, revision: string | undefined): void {
    // 这条路径上的文档换了一份：旧保存在途的应答整体失效（同路径重开时，旧 vault / 旧快照
    // 的 revision 不得覆盖刚登记的 CAS 基准；见 M847 的 finding）。
    invalidateSaveResponses(path);
    revisions.set(path, revision);
    cancelBackupTimer(path);
    // 新的一份文档：此前恢复进旧文档的记录不再由它接手（记录本身保留）。
    restoredRecords.delete(path);
    // 这条路径上的文档换了一份：旧的备份失败描述的是上一代内容，随世代一起作废。
    // 备份请求序号一并推进（旧应答不再是最新请求）。
    beginBackupRequest(path);
    clearBackupFailed(path);
  }

  function noteVaultReset(): void {
    ++serial;
    ++vaultSeq;
    // 复位只清内存（change preserve-vault-handoff-dec25）：此刻后端可能已换到新库，按相对路径
    // 删除会删错同名备份。被明确放弃的源库记录由切换流程在提交时按源库清理（discard_paths）。
    switching = false;
    deferredForgets.clear();
    discardInFlight.clear();
    restoredRecords.clear();
    externalReads.clear();
    recoveryBusy.clear();
    revisions.clear();
    // vault 复位把每条路径上的文档都换掉了：旧应答的世代与在途租约一并清空。token 全局单调，
    // 清空后任何旧 finally 都不再匹配，撤不走新 vault 里新保存的标记（M847）。
    saveEpoch.clear();
    saving.clear();
    for (const timer of timers.values()) window.clearTimeout(timer);
    timers.clear();
    // 备份失败集合属于旧 vault 的路径键：vault 复位后一并清空（横幅 / 标签后缀不得跨 vault
    // 残留）。枚举失败子条件同样作废——新 vault 会重新 checkRecovery。
    const hadFailures = failedBackups.size > 0 || recoveryListFailed;
    failedBackups.clear();
    backupRequests.clear();
    // 退出清理的静默化属于旧 vault 的退出流程：复位后解除，避免新 vault 永久不写备份。
    backupsSuppressed = false;
    backupInFlight.clear();
    recoveryListFailed = false;
    if (hadFailures) notifyRecoveryFailures();
    removeRecoveryPrompts();
  }

  function clearGuardToasts(): void {
    deps.container.querySelectorAll(`.${SAVE_GUARD_TOAST_CLASS}`).forEach((el) => el.remove());
  }

  // ---------------------------------------------------------------------------
  // 保存：手动 / 自动共用同一条链路（dirty 清除语义与失败处置完全一致）
  // ---------------------------------------------------------------------------

  /** 手动 Cmd+S 不可达时的人话反馈（M130 兜底）：dirty 却无法保存时 MUST NOT 静默
   *  return——dirty 会锁死切换文件 / 切换 vault / 退出，静默失败把用户困在「提示让他
   *  按 Cmd+S，而 Cmd+S 无效」的死态。提示必须给出脱离 dirty 的动作（Cmd+Z 撤销）。
   *
   *  触发面（editable-non-md-files 收窄后）：已打开的可编辑文本类文件都登记了磁盘 revision，
   *  所以真正可达的只有「有路径但尚未读到快照 / 未登记基准」——文案说「尚未可保存」。
   *  无路径的空工作区不触发本函数（结构性只读、恒 clean，没有保存目标；change
   *  make-no-tab-empty-workspace-nov28）。旧的「Lumir 只保存 Markdown 文件」随非 md
   *  可保存而废止（它现在是一句假话）。备份路径不调用本函数（每 2s 一次会砸提示），
   *  其跳过口径见 backupDirty。 */
  function reportUnsaveable(): void {
    toast(t("D234")).classList.add(SAVE_GUARD_TOAST_CLASS);
  }

  /** toasts 里点名的文档：多标签下每条保存侧提示都必须说清「是哪一份」，
   *  否则用户看到「检测到外部修改」不知道说的是哪个标签（M149）。 */
  function nameOf(path: string): string {
    return t("D94", { path, message: "" });
  }

  /** 保存指定文档；返回「内存内容是否已完全落盘（dirty 已清除）」。唯一调用面是用户的
   *  显式动作（`⌘S` / 冲突处置的强制覆盖 / 切换 vault 的「保存并切换」）。 */
  async function saveDocument(path: string): Promise<boolean> {
    if (switching) return false; // 切换最终段：不开始新的写入
    const expectedRevision = saveBaseline(path);
    if (expectedRevision === null) {
      if (isDirty(path)) reportUnsaveable();
      return false;
    }
    if (saving.has(path) || !isDirty(path)) return false;
    const content = contentOf(path);
    if (content === null) return false;
    const ticket = beginSave(path);
    const restoredEpoch = ticket.epoch;
    try {
      const revision = await documentSave(path, expectedRevision, content);
      // 应答的归属（M847）：写入期间 vault 被切走、同路径被重新打开或被改名，这次应答都已
      // 不属于当前文档——整体丢弃（不写 revision、不清 dirty、不弹提示）。MUST NOT 用全局
      // 世代号判据：开一个新标签不该让别的标签的在途保存作废。
      if (!owns(ticket) || sessionOf(path) === undefined) return false;
      revisions.set(path, revision);
      if (contentOf(path) === content) {
        editor.markCleanOf(path, content);
        forgetBackup(path); // 保存成功即清除崩溃备份（幂等；dirty 转 clean 的订阅亦会清）
        releaseRestored(path, restoredEpoch);
        toast(t("D235"), [], false, "success");
        return true;
      }
      toast(t("D236"), [], false, "success");
      return false;
    } catch (e) {
      // 迟到的失败提示同样不得串到新文档上：归属已失效就只作废这次应答。
      if (!owns(ticket)) return false;
      if (isCommandError(e) && e.code === "document_conflict") {
        // CAS 失败：重试必败（revision 已变），纯文案会把用户修改锁死在内存——
        // dirtyGuard 与退出守卫又堵死切换/退出，必须给逃生口（M124）。
        showConflictPrompt(path);
      } else if (isCommandError(e) && e.code === "fs_not_found") {
        showNotFoundPrompt(path);
      } else {
        toast(saveErrorWithPath(e, path), [], false, "error");
      }
      return false;
    } finally {
      endSave(ticket);
    }
  }

  /** 保存失败的提示在多标签下必须点名文档：否则「保存失败」不知道是哪个标签。 */
  function saveErrorWithPath(e: unknown, path: string): string {
    return t("D94", { path, message: saveErrorMessage(e) });
  }

  /** 保存**全部**脏标签（切换 vault 的「保存并切换」出口用）。顺序保存、逐条独立：一条
   *  失败不打断其余标签的保存（用户希望的是「尽量都存下来」）；最后再判一次是否还有脏标签，
   *  只要有一条没闭环（冲突 / 写失败 / 无落盘基准）就返回 false——调用方据此不继续切换。
   *  失败提示与出口由 saveDocument 给出（冲突与「已被外部删除」都带动作），不在这里再造一套。 */
  async function saveAllDirty(): Promise<boolean> {
    for (const session of editor.sessions()) {
      const path = session.path;
      if (path === undefined || !session.dirty) continue;
      // 图片会话（M629）：不进保存链路。不写盘是**结构**保证（图片会话没有磁盘 revision，
      // `saveBaseline` 返回 null），但这里仍显式挡住——否则走进去只会拿到一条「尚未可保存」
      // 的人话提示（D234），那对图片是一句错话（spec：图片标签不产生写入、不出现保存提示）。
      if (!isDocSession(session)) continue;
      await saveDocument(path);
    }
    return !editor
      .sessions()
      .some((session) => session.path !== undefined && session.dirty && isDocSession(session));
  }

  /** 保存冲突的恢复提示：两个动作分别对应「放弃本地」与「覆盖磁盘」。sticky：
   *  冲突在用户处置前不得自动消隐。 */
  function showConflictPrompt(path: string): void {
    const owned = ownerCheck(path);
    toast(
      t("D94", { path, message: t("D41") }),
      [
        { label: t("D42"), run: () => void (owned() && discardAndReload(path)) },
        { label: t("D43"), run: () => void (owned() && showForceSaveConfirm(path)) },
      ],
      true,
    );
  }

  /** 迟到 sticky 动作的归属判据：发起时的装载代次与路径世代都未变。 */
  function ownerCheck(path: string): () => boolean {
    const vault = vaultSeq;
    const epoch = epochOf(path);
    return () => !switching && vault === vaultSeq && epoch === epochOf(path);
  }

  /** 强制覆盖的二次确认：文案必须明示将覆盖磁盘上较新的内容（M124 裁决）。 */
  function showForceSaveConfirm(path: string): void {
    const owned = ownerCheck(path);
    toast(
      t("D237", { path }),
      [
        { label: t("D238"), run: () => void (owned() && forceSaveCurrentFile(path)) },
        { label: t("D136"), run: () => {} },
      ],
      true,
    );
  }

  /** 强制覆盖保存：先拉取磁盘当前 revision 作为新的 CAS 基准再写入（经既有
   * fsReadSnapshot 封装，revision 与 fs_file_revision 同 sha256 原文口径）。
   * 拉取与写入之间再有外部修改则仍报冲突——同样升级为带动作的恢复提示
   *（M127：不再退化为自动消隐的纯文案 toast，用户可重试或放弃本地）。 */
  async function forceSaveCurrentFile(path: string): Promise<void> {
    if (switching || saving.has(path) || sessionOf(path) === undefined || saveBaseline(path) === null) return;
    const content = contentOf(path);
    if (content === null) return;
    const ticket = beginSave(path);
    try {
      const snapshot = await fsReadSnapshot(path);
      // 覆盖链有两次 await：读基准后与写入后都按归属凭据复查（M847），任一处失效即整体作废，
      // 旧文档的 revision 不得写进新文档的同名路径。
      if (!owns(ticket) || sessionOf(path) === undefined) return;
      const revision = await documentSave(path, snapshot.revision, content);
      if (!owns(ticket) || sessionOf(path) === undefined) return;
      revisions.set(path, revision);
      if (contentOf(path) === content) {
        editor.markCleanOf(path, content);
        forgetBackup(path);
        releaseRestored(path, ticket.epoch);
        toast(t("D45"), [], false, "success");
      } else {
        toast(t("D239"), [], false, "success");
      }
    } catch (e) {
      if (!owns(ticket)) return;
      if (isCommandError(e) && e.code === "document_conflict") {
        showConflictPrompt(path);
      } else if (isCommandError(e) && e.code === "fs_not_found") {
        // 冲突处置期间文件又被外部删除：同样走另存出口。
        showNotFoundPrompt(path);
      } else {
        toast(saveErrorWithPath(e, path), [], false, "error");
      }
    } finally {
      endSave(ticket);
    }
  }

  /** 保存目标已被外部删除：内存修改是最后副本，给出另存入口（M124）。 */
  function showNotFoundPrompt(path: string): void {
    const owned = ownerCheck(path);
    toast(t("D94", { path, message: t("D47") }), [
      { label: t("D48"), run: () => void (owned() && saveAsNewFile(path)) },
    ], true);
  }

  /** 另存为新文件：在同目录建恢复副本，把内存内容写入后切过去；撞名自动加序号
   *  重试（-2..-5，见 spec fs-io 的崩溃恢复 requirement）。
   *
   *  副本名保留**原扩展名**（editable-non-md-files §3.8）：`note.txt` → `note-恢复.txt`、
   *  无扩展名的 `LICENSE` → `LICENSE-恢复`。两条创建链路按文件类分派：
   *  - md 走既有 `wikilink_create`（`[[原名-恢复]]`，create_target 拼 `.md`）——语义与
   *    文案零改动；
   *  - 非 md 文本走通用 `create_file`（显式路径，不拼 `.md`）——否则 `config.yaml` 会被
   *    恢复成 `config-恢复.md`，错误的文件类型。
   *  两条链路的写纪律同源（O_EXCL 不覆盖既有文件、补齐中间目录、vault 内路径校验）。
   *
   *  M149：就地替换前台标签（intent "current"）——另存的对象就是当前这份文档，
   *  原路径已被外部删除，没有理由为它再留一个标签。 */
  async function saveAsNewFile(fromPath: string): Promise<void> {
    if (switching) return;
    const vault = vaultSeq;
    const content = contentOf(fromPath);
    if (content === null) return;
    const markdown = fileClass(extensionOf(fromPath)) === "md";
    for (const suffix of ["", "-2", "-3", "-4", "-5"]) {
      try {
        const created = markdown
          ? (await wikilinkCreate(fromPath, `[[${markdownRecoveryName(fromPath, suffix)}]]`)).created
          : await createFile(recoveryCopyPath(fromPath, suffix));
        const snapshot = await fsReadSnapshot(created); // 空文件 revision 作 CAS 基准
        if (vault !== vaultSeq) return; // 期间已换装载：不写进别的库
        await documentSave(created, snapshot.revision, content);
        if (vault !== vaultSeq) return;
        // 缓冲内容已落到新文件，本地 dirty 处置完毕——否则随后的就地替换会把
        // 新文件标成「已修改」或让旧标签停在已删除文件上。
        // 只有缓冲仍是写出的那一份才标 clean、清备份；否则新输入继续由备份保护。
        if (contentOf(fromPath) === content) {
          editor.markCleanOf(fromPath, content);
          // 旧路径的备份随内容迁走（旧文件已被外部删除，其备份不再可恢复）。
          forgetBackup(fromPath);
        }
        const opened = await deps.openFile(created, "current");
        if (!opened || vault !== vaultSeq) return;
        toast(t("D49", { path: created }), [], false, "success");
        return;
      } catch (e) {
        // 撞名重试：md 链路与通用创建链路各有一个「已存在」错误码（其余错误直接报）。
        if (isCommandError(e) && (e.code === "wikilink_target_exists" || e.code === "create_file_exists")) continue;
        toast(errorText(e), [], false, "error");
        return;
      }
    }
    toast(t("D240"));
  }

  // ---------------------------------------------------------------------------
  // 重新载入：冲突放弃与 watch 外部修改共用
  // ---------------------------------------------------------------------------

  /** 重载指定文档：读快照 → 写进该路径的标签 → 对齐 revision，不走 dirtyGuard——
   *  调用方自行承担处置语义（冲突放弃 / watch 外部修改）。
   *  onlyIfChanged：revision 未变即跳过（自身保存也触发 watch Modified，避免每次
   *  保存后重载闪烁、光标复位）；应用前发现用户已开始输入（dirty）也放弃。
   *  snapshot：调用方（watch 分流）已经为回声判据读过一次磁盘时直接复用，不重复读。
   *
   *  M149：目标可以是**后台标签**（多标签下外部修改会命中非前台文档）。后台标签的就地
   *  换代由 editor.reloadSession 完成，不抢前台、不重置用户正在看的那一份的滚动位置。 */
  async function reloadDocument(
    path: string,
    opts: { onlyIfChanged?: boolean; snapshot?: ReadSnapshot; external?: boolean } = {},
  ): Promise<ReloadOutcome> {
    const session = sessionOf(path);
    if (switching || session === undefined || saveBaseline(path) === null) return false;
    // 覆盖层（暂不支持预览 / 读取错误）在场时前台文档不在编辑态，重载会把它藏起来。
    // 只对前台标签适用：后台标签不受覆盖层影响。
    if (path === displayedPath() && !deps.isNoticeHidden()) return false;
    const owner = ownerCheck(path);
    const initial = session.state.doc;
    const baseline = revisions.get(path);
    // 手动重载、应用内改写、watch 的降级重试同样可能晚于后来的通知。
    const read = ++externalSeq;
    externalReads.set(path, read);
    const current = () => owner() && sessionOf(path) === session && externalReads.get(path) === read;
    const request = serial;
    try {
      const snapshot = opts.snapshot ?? (await fsReadSnapshot(path));
      if (!current() || baseline !== revisions.get(path) || saving.has(path)) return false;
      if (initial !== session.state.doc) {
        if (!opts.onlyIfChanged) toast(t("D1548"), [], false, "error");
        return false;
      }
      if (opts.onlyIfChanged && (snapshot.revision === revisions.get(path) || isDirty(path))) {
        return false;
      }
      if (saveBaseline(path) === null) return false;
      revisions.set(path, snapshot.revision);
      deps.invalidateResolve(); // from 未变，但内容已换，按 from 键控的缓存整批失效
      // 外部改动的自动重载（watch 分流的 clean 分支）在替换前留基准（change add-external-change-marks-jan01
      // design §1：重载前 session.state.doc 就是「用户上次看到的那一版」）。其余重载（放弃我的修改 /
      // 应用自己的改写）不经这一条，也不建基准。
      let marked = false;
      if (opts.external === true) marked = editor.reloadSessionExternally(session, snapshot.content, path, request);
      else editor.reloadSession(session, snapshot.content, path, request);
      if (path === displayedPath()) {
        // 装载后对齐（次序与 `openFile` 的 `loadSessionContent` 一致：先恢复阅读位置，再让
        // 表现层收口）。重载刚把视口复位到篇首，落盘位置在这里补施——M279 的 T6：外部改写
        // 当前文档后视口停在篇首（这一路此前不经 `openFile` 的 `restoreFor`）。
        deps.restoreReadingPosition(path);
        // 文档代际已换：内容取自旧一份文档的浮层退出（M279 的 T6：遮罩停在屏幕上、展示的是
        // 已不存在的内容；blur 兜底实测不触发）。
        deps.documentReplaced();
        deps.showEditor();
      }
      return marked ? "marked" : true;
    } catch (e) {
      if (!current()) return false;
      toast(errorText(e), [], false, "error");
      return false;
    } finally {
      if (externalReads.get(path) === read) externalReads.delete(path);
    }
  }

  /** 重新载入（放弃我的修改）：冲突处置与 watch 重载共用的入口，给出完成反馈。
   *  载入即「内存内容回到磁盘基准」——该路径的备份由 dirty 转 clean 的订阅清掉。 */
  async function discardAndReload(path: string): Promise<void> {
    if ((await reloadDocument(path)) !== false) {
      toast(t("D94", { path, message: t("D46") }), [], false, "success");
    }
  }

  // ---------------------------------------------------------------------------
  // watch 命中已打开文档
  // ---------------------------------------------------------------------------

  /** 分流（M124 + M149 + M278）：保存进行中的批次跳过（快速路径，但不再是唯一防线）；
   *  外部删除无法重载，只提示内容仍保留；**自身写盘回声**按 revision 判据丢弃；
   *  dirty 时把选择权交给用户（sticky 浮条而非 modal，不打断打字）；未 dirty 自动
   *  重载并提示。判据是「已打开文档」——editable-non-md-files 后 md 与非 md 文本一视同仁
   *（watch 事件本就不按扩展名过滤：只要它有会话可丢内容，就要处置）。
   *  M149：判据与提示一律带路径——多标签下同一个浮条区要能说清是哪一份文档，
   *  且**后台标签同样处置**（旧实现只查 displayedPath，后台标签的变更会漏报）。 */
  function handleExternalChange(path: string, kind: FsChangeKind): void {
    void dispatchExternalChange(path, kind);
  }

  /** 判据本体（异步：回声判定要读一次磁盘 revision）。
   *
   *  **自身写盘的回声**（M278，change remove-autosave 的 D2）：一次保存与它产生的
   *  FSEvents 事件之间有一二百毫秒的窗口（M266 实测记下相隔 177ms 的一对诊断日志），
   *  窗口内用户若已重新键入，缓冲区就是 dirty 的。旧判据「保存进行中」（saving.has）
   *  在保存结束那一刻即撤，而 clean 分支的 revision 比对（reloadDocument 的
   *  onlyIfChanged）又只作用于干净文档——dirty 分支不做任何比对，于是自己的写入被报成
   *  「检测到外部修改」，它给出的「重载（放弃我的修改）」会让用户丢掉刚敲进去的内容。
   *
   *  现行判据与 dirty 无关：读一次磁盘 revision 与会话已知基准比对，一致即回声，直接
   *  返回、不产生任何用户可见处置；只有不一致（磁盘确有第三方写入）才进入 dirty / clean
   *  分流。读取失败（无后端 / IO 错）按「不是回声」降级——宁可多提示一次，也不静默忽略
   *  一次真实的外部修改。
   *
   *  这一层的读取代替了 clean 分支原本那次读（见 reloadDocument 的 snapshot 参数），
   *  净增的 IO 只有「读失败」这一条降级路径。
   *
   *  **基准取在读取之后**（r1 评审 P2-1）：读在途期间用户完全可能再按一次 ⌘S——保存 #2
   *  完成会把基准推进到 R2，而它自己的回声（携带 R1 的那条事件）正是在读这条链上。若基准
   *  取在 await 之前，比对就成了「R2 === R1」不成立 ⇒ 判成外部修改 ⇒ dirty 分支弹 sticky
   *  「检测到外部修改」（带「重载（放弃我的修改）」这个破坏性动作），而磁盘上根本没有第三方
   *  写入——正是 D2 要消灭的那种误判。取最新基准才是正确口径，clean 分支的
   *  `onlyIfChanged` 复查用的也是最新基准（那里反证了这条）。
   *
   *  反向交错（读返回的是写入前的 R1、而基准已到 R2）也不能把 R1 写回。若既非原基准
   *  也非新基准则按最新通知复读，不能用旧快照回退刚保存的正文。 */
  async function dispatchExternalChange(path: string, kind: FsChangeKind): Promise<void> {
    if (switching || saving.has(path) || sessionOf(path) === undefined) return;
    // 发起时的归属：装载代次、路径装载世代、同路径的最新通知序号。
    const vault = vaultSeq;
    const epoch = epochOf(path);
    const seq = ++externalSeq;
    externalReads.set(path, seq);
    const stale = (): boolean =>
      switching || vault !== vaultSeq || epoch !== epochOf(path) || externalReads.get(path) !== seq;
    if (kind === "deleted") {
      logExternalChange(path, kind);
      // 外部删除：基准丢弃（design §1 表末行）。
      const deletedSession = sessionOf(path);
      if (deletedSession !== undefined) editor.clearChangeMarks(deletedSession);
      toast(t("D241", { name: nameOf(path) }), [], true);
      return;
    }
    const baseline = revisions.get(path);
    let snapshot: ReadSnapshot | null = null;
    try {
      snapshot = await fsReadSnapshot(path);
    } catch {
      snapshot = null;
    }
    // 读取期间文档可能被关掉 / vault 被切走：处置对象已不在，丢弃。
    // 同路径后来的通知 / 重开 / 换库都使这次读数失效（乱序时旧快照不得回写）。
    if (sessionOf(path) === undefined || stale()) return;
    externalReads.delete(path);
    // 基准与 snapshot 同一条时间线取（读在途期间的保存必须算进来，见上面两段）。
    const known = revisions.get(path);
    if (snapshot !== null && known !== undefined && snapshot.revision === known) {
      return; // 自身的写入回声：磁盘内容与已知基准一致，没有任何外部写入
    }
    if (baseline !== known) {
      if (snapshot?.revision !== baseline) void dispatchExternalChange(path, kind);
      return;
    }
    if (isDirty(path)) {
      logExternalChange(path, kind);
      const owned = ownerCheck(path); // 归属取在提示出现时，点击时复核
      toast(
        t("D242", { name: nameOf(path) }),
        [
          // 迟到的 sticky 动作：装载已换就不作用于新文档。
          { label: t("D52"), run: () => void (owned() && discardAndReload(path)) },
          { label: t("D53"), run: () => {} },
        ],
        true,
      );
    } else {
      void reloadDocument(path, {
        onlyIfChanged: true,
        external: true,
        ...(snapshot === null ? {} : { snapshot }),
      }).then((reloaded) => {
        if (reloaded === false) return; // 回声：revision 与本次保存的结果一致，磁盘没有变化
        logExternalChange(path, kind);
        // 有改动标记时改动条替代这一路的「已自动重载」提示（spec「改动条替代自动重载提示」）：两者
        // MUST NOT 同时出现。没有标记（超上限 / 改回去 / 差异为零）时照旧提示。
        if (reloaded === "marked") return;
        toast(t("D94", { path, message: t("D50") }));
      });
    }
  }

  /** 诊断埋点：外部修改命中**已打开的文档**。Rust 的 watch 流给的是全 vault 变更，
   *  「命中打开中的文档且不是自身保存」这个判定只有前端有（revision 链在前端），
   *  所以这一条由前端经 log_event 转发，而不是在 Rust 侧记全量文件变更
   *  （那会淹没真正的摩擦信号）。 */
  function logExternalChange(path: string, kind: FsChangeKind): void {
    logEvent("save_external_change", { path, change: kind });
  }

  // ---------------------------------------------------------------------------
  // 崩溃备份（自有 debounce）
  // ---------------------------------------------------------------------------

  /** 文档内容变化 → 排期一次崩溃备份。**停止输入**是语义关键：每次变化重置窗口，
   *  连续输入期间不写（本条承接被移除的「自动保存与暂停边界」里的同名不变量，约束对象
   *  由落盘改为备份写入）。 */
  function onDocChanged(path: string | undefined): void {
    if (path === undefined || !isDirty(path)) return; // 装载/复位导致的文档替换不排期
    // 退出清理阶段：不再为新的键入排期备份（此时后台已 inert，正常 UI 也进不来）。
    if (backupsSuppressed) return;
    cancelBackupTimer(path);
    timers.set(path, window.setTimeout(() => {
      timers.delete(path);
      trackBackup(path);
    }, RECOVERY_DEBOUNCE_MS));
  }

  /** 崩溃备份：写失败 / 无后端（纯浏览器预览桩）只作罢，不打断编辑。
   *  基准 revision 取编辑器已知的磁盘 revision（saveBaseline 保证非 null），它是
   *  恢复侧判定「备份之后磁盘是否被外部修改」的唯一依据。
   *
   *  M130 显式跳过无落盘基准的 dirty 内容（不可编辑文件类 / 未登记 revision）：备份的唯一
   *  用途是经恢复入口把内容写回磁盘，而写回必须走保存链路（CAS 基准）——为这类内容写备份
   *  只会留下一个无法闭环的恢复提示。这是显式裁决，不是「静默没有备份」：决策记录见
   *  openspec change non-md-readonly-open，触发面经 editable-non-md-files 收窄（已打开的非
   *  md 文本文件均登记磁盘 revision，天然进入备份路径，不再是本条款的触发面）。 */
  async function backupDirty(path: string): Promise<void> {
    if (backupsSuppressed || switching) return;
    const revision = saveBaseline(path);
    const content = contentOf(path);
    if (!isDirty(path) || revision === null || content === null) return;
    // 应答归属三层：vault 复位（vaultSeq）、路径装载世代（epoch）、**同路径备份请求序号**。
    // 最后一层是评审 P1-1：同一路径的旧备份应答（成功或失败）不得覆盖较新的备份状态。
    const generation = vaultSeq;
    const epoch = epochOf(path);
    const request = beginBackupRequest(path);
    // 缓冲里是恢复出来的内容：带上那份记录的 token，后端写成工作备份后由它接手旧记录。
    const restored = restoredRecords.get(path);
    const restoredToken = restored !== undefined && restored.epoch === epoch ? restored.token : undefined;
    try {
      await (restoredToken === undefined
        ? recoveryBackup(path, content, revision)
        : recoveryBackup(path, content, revision, restoredToken));
      if (generation !== vaultSeq || epoch !== epochOf(path)) return;
      // 可靠接手：后端已以新备份承接那份待恢复记录，前端不再持有它的 token。
      if (restoredToken !== undefined && restoredRecords.get(path)?.token === restoredToken) {
        restoredRecords.delete(path);
      }
      if (!isLatestBackupRequest(path, request)) return;
      settleBackupRequest(path, request);
      // 备份写成功：该路径的写失败子条件自动清除（不要求用户做任何操作，design §5.2）。
      clearBackupFailed(path);
    } catch {
      if (generation !== vaultSeq || epoch !== epochOf(path)) return;
      if (!isLatestBackupRequest(path, request)) return;
      settleBackupRequest(path, request);
      // 写失败不再被吞掉：记进失败集合，由装配层的 sticky 横幅 + 标签后缀表达。
      // 全量路径进诊断日志（横幅只展示首个路径 + 数量，design §5.3）。
      logEvent("recovery_write_failed", { path });
      markBackupFailed(path);
    }
  }

  // ---------------------------------------------------------------------------
  // 崩溃备份恢复入口（vault 装载后）
  // ---------------------------------------------------------------------------

  function removeRecoveryPrompts(): void {
    for (const el of recoveryPrompts) el.remove();
    recoveryPrompts.clear();
    promptedRecords.clear();
  }

  /** 一份待处理记录（后端 recovery_list 的元素）。 */
  interface PendingRecord {
    path: string;
    token: string;
  }

  /** 正在处理（恢复 / 丢弃在途）的路径：同路径两条提示同时动作时，后到的不并发执行，
   *  避免较旧的异步结果覆盖较新的处置。被挡下的动作重新挂回提示，不丢。 */
  const recoveryBusy = new Set<string>();

  const recordKey = (record: PendingRecord): string => `${record.path}\u0000${record.token}`;

  async function checkRecovery(): Promise<void> {
    removeRecoveryPrompts();
    // 应答归属：vault 复位之后旧 vault 的枚举结果不写进新 vault 的子条件；同一 vault 内
    // 启动检查与「重新检查」可以重叠，只接收最新一次枚举的结果（评审 P1-2）。
    const generation = vaultSeq;
    const request = ++recoveryCheckSeq;
    let pending: PendingRecord[];
    try {
      pending = await recoveryList();
      if (generation !== vaultSeq || request !== recoveryCheckSeq) return;
      if (recoveryListFailed) {
        recoveryListFailed = false;
        notifyRecoveryFailures();
      }
    } catch (e) {
      if (generation !== vaultSeq || request !== recoveryCheckSeq) return;
      logEvent("recovery_list_failed", {
        code: isCommandError(e) ? e.code : "recovery_list_failed",
      });
      if (!recoveryListFailed) {
        recoveryListFailed = true;
        notifyRecoveryFailures();
      }
      return;
    }
    // 同路径的记录按后端顺序（较早在前）编号：两份时文案分「较早 / 较新」，否则装配层按
    // 同文案去重会把两条合成一条；单份沿用原文案。
    const byPath = new Map<string, PendingRecord[]>();
    for (const record of pending) {
      const list = byPath.get(record.path) ?? [];
      if (!list.some((r) => r.token === record.token)) list.push(record);
      byPath.set(record.path, list);
    }
    const vault = vaultSeq;
    for (const list of byPath.values()) {
      list.forEach((record, index) => {
        const label: CopyKey = list.length < 2 ? "D57" : index === 0 ? "D1554" : "D1555";
        showRecoveryPrompt(record, label, vault);
      });
    }
  }

  /** 残留备份提示：sticky，绑定发起时的装载代次与那份具体记录（同一记录只挂一条）。
   *  装配层点击动作时会先撤下 DOM，所以动作没有闭环（失败 / 被挡 / 停止）时必须重新挂出，
   *  用户才能继续处理该记录。 */
  function showRecoveryPrompt(record: PendingRecord, label: CopyKey, vault: number): void {
    if (vault !== vaultSeq) return;
    const key = recordKey(record);
    const previous = promptedRecords.get(key);
    if (previous !== undefined) {
      previous.remove();
      recoveryPrompts.delete(previous);
    }
    const reshow = (): void => showRecoveryPrompt(record, label, vault);
    const el = toast(
      t(label, { path: record.path }),
      [
        { label: t("D58"), run: () => void runRecoveryAction(record, vault, el, reshow, restoreBackup) },
        { label: t("D59"), run: () => void runRecoveryAction(record, vault, el, reshow, discardBackup) },
      ],
      true,
    );
    recoveryPrompts.add(el);
    promptedRecords.set(key, el);
  }

  /** 动作的统一外壳：过期装载直接作废；同路径已有动作在途则不并发、挂回提示；动作返回
   *  false（未闭环）挂回提示，返回 true（已恢复 / 已丢弃 / 记录已不存在）撤下。 */
  async function runRecoveryAction(
    record: PendingRecord,
    vault: number,
    el: HTMLElement,
    reshow: () => void,
    action: (record: PendingRecord, vault: number) => Promise<boolean>,
  ): Promise<void> {
    if (vault !== vaultSeq) return dropPrompt(el);
    if (switching || recoveryBusy.has(record.path)) {
      reshow();
      return;
    }
    recoveryBusy.add(record.path);
    let settled = false;
    try {
      settled = await action(record, vault);
    } catch {
      settled = false;
    } finally {
      if (vault === vaultSeq) recoveryBusy.delete(record.path);
    }
    if (vault !== vaultSeq) return dropPrompt(el);
    if (settled) dropPrompt(el);
    else reshow();
  }

  function dropPrompt(el: HTMLElement): void {
    el.remove();
    recoveryPrompts.delete(el);
    for (const [key, value] of promptedRecords) if (value === el) promptedRecords.delete(key);
  }

  /** 恢复（change preserve-vault-handoff-dec25）：正文与基准来自同一次读取；缺基准按哨兵保持
   *  冲突。读取前、读取后、打开后三处复核装载、记录、目标文档与编辑状态——已有修改或期间
   *  发生新编辑都停止，不覆盖任何未保存内容。记录在恢复内容被保存或被带 token 的工作备份
   *  可靠接手前保留。返回是否闭环（false ⇒ 提示挂回，用户可继续处理该记录）。 */
  async function restoreBackup(record: PendingRecord, vault: number): Promise<boolean> {
    const { path, token } = record;
    if (isDirty(path)) {
      toast(t("D1548"), [], false, "error");
      return false;
    }
    const before = sessionOf(path);
    const beforeEpoch = epochOf(path);
    const beforeDoc = before?.state.doc;
    const unchanged = (): boolean =>
      sessionOf(path) === before &&
      epochOf(path) === beforeEpoch &&
      (before === undefined || (before.state.doc === beforeDoc && !before.dirty));
    let entry: { content: string; base_revision: string | null } | null;
    try {
      entry = await recoveryLoad(path, token);
    } catch (e) {
      if (vault === vaultSeq) toast(errorText(e), [], false, "error");
      return false;
    }
    if (vault !== vaultSeq || switching) return false;
    if (entry === null) {
      toast(t("D1549"));
      return true; // 记录已不在：这条提示没有可处理的对象了
    }
    if (!unchanged()) {
      toast(t("D1548"), [], false, "error");
      return false;
    }
    let session = before;
    if (before === undefined) {
      // 原来未打开：新开固定标签，不就地替换用户正看着的另一份文件。
      const opened = await deps.openFile(path, "pinned");
      if (!opened || vault !== vaultSeq || switching) return false;
      session = sessionOf(path);
      // 打开后复查：本次打开产生的必须是一份干净的新文档（打开前它不存在，不能与旧值比较）。
      if (session === undefined || session.dirty) {
        toast(t("D1548"), [], false, "error");
        return false;
      }
    } else if (!unchanged()) {
      toast(t("D1548"), [], false, "error");
      return false;
    }
    if (session === undefined || saveBaseline(path) === null) return false;
    // 有改动标记时只读（change add-external-change-marks-jan01 design §1「恢复备份 → 清除」）：恢复是用户的
    // 显式动作，先清掉基准（只读随之解除）再写入。不清则恢复事务被只读兜底拒掉，而下面照旧改 CAS 基准
    // 并报「已恢复」——文档没恢复、基准却被换成备份的旧值（评审 F4）。
    editor.clearChangeMarks(session);
    if (session !== editor.activeSession()) editor.activateSession(session);
    const target = editor.view.state;
    editor.view.dispatch({
      changes: { from: 0, to: target.doc.length, insert: entry.content },
      // 事务层兜底按 annotation 点名豁免（change propose-table-selection-shape-dec09 tasks 6.1d）。
      annotations: backupRestore.of(true),
    });
    // 写入没落地（任何一层只读兜底拒收）就不改基准、不报成功：成功提示只描述真实发生的事。
    if (editor.view.state.doc.toString() !== entry.content) {
      toast(t("D1548"), [], false, "error");
      return false;
    }
    revisions.set(path, entry.base_revision ?? UNKNOWN_BASE_REVISION);
    restoredRecords.set(path, { token, epoch: epochOf(path) });
    toast(t("D60"), [], false, "success");
    return true;
  }

  /** 丢弃：只清提示指向的那份精确记录，不碰同路径后来的工作备份。失败 ⇒ 提示挂回。 */
  async function discardBackup(record: PendingRecord, vault: number): Promise<boolean> {
    try {
      await recoveryDiscard(record.path, record.token);
    } catch (e) {
      if (vault === vaultSeq) toast(errorText(e), [], false, "error");
      return false;
    }
    if (vault !== vaultSeq) return false;
    toast(t("D61"), [], false, "success");
    return true;
  }

  // 文档内容变化 → 崩溃备份 debounce。M149 起由内核的 onDocChanged 回调提供（原先
  // save-controller 自己往 view 上 appendConfig 一个 updateListener，那条路径只作用于
  // 当时那一个 state——切标签后备份排期会静默失效，见 editor.ts 的 appendedExtensions）。
  // 回调不带参数，路径取前台标签：只有前台标签能被编辑（后台标签收到的是程序化重载，
  // 那条路径不排期备份——它本来就是「与磁盘同步」的动作）。
  //
  // 标签被关闭时不需要额外的清理钩子：noteOpened（重新打开同一路径时）会把该路径的
  // 定时器与 revision 一并重置，而失效的定时器到期后 backupDirty 会因为 saveBaseline
  // 返回 null 直接返回——不会写错文档。
  editor.onDocChanged(() => onDocChanged(editor.activeSession().path));

  // 备份的生命周期与 dirty 对齐（M278）：逐标签的 dirty 由 true 转 false ⇒ 该路径的备份
  // 作废——备份的语义是「有一份未落盘的内容」，为 false 时它没有意义。这一个落点覆盖
  // 撤销 / 重做回到基线、重新载入（放弃我的修改），与三条保存路径（保存成功 / 强制覆盖 /
  // 另存为新文件，它们另在动作处显式清除，重复清除是幂等的空操作）。
  // 不经这里的三条路径各自显式处理：关标签放弃（tabs.ts 经 forgetBackup）、
  // 切 vault 放弃（noteVaultReset 批量清），以及**改名迁移**（noteRenamed——它换的是键本身，
  // 不只是清一份备份）。
  editor.onSessionDirty((session, dirty) => {
    if (dirty) return;
    const path = session.path;
    if (path === undefined) return;
    forgetBackup(path);
  });

  return {
    displayedPath,
    guard,
    vaultSwitchBlock,
    saveAllDirty,
    beginSwitch,
    isCurrent: (s) => s === serial,
    noteOpened,
    noteVaultReset,
    prepareVaultSwitch,
    abortVaultSwitch,
    save: async () => {
      const session = editor.activeSession();
      // 图片会话（M629）：⌘S 没有任何落点（attachment-display spec 的「图片标签不产生写入」）。
      // 与 saveAllDirty 同一条理由：不写盘是结构保证，这里挡的是「尚未可保存」那条错误的
      // 人话提示（D234）——对一张图片说「尚未可保存」是假信息。
      if (!isDocSession(session)) return;
      const path = session.path;
      // 空工作区（无路径占位会话）没有活动文档、没有 dirty 与保存目标：⌘S 是空操作，
      // 不给「不可保存」提示（change make-no-tab-empty-workspace-nov28）。
      if (path === undefined) return;
      await saveDocument(path);
    },
    handleExternalChange,
    forgetBackup,
    hasInFlightSave: () => saving.size > 0,
    prepareDiscard,
    restoreBackupProtection,
    noteRenamed,
    noteRevisionAdvanced,
    noteRewritten,
    clearGuardToasts,
    checkRecovery,
    recoveryFailures: () => ({
      // 按失败时刻升序：横幅取最早失败的那条作路径示例（稳定、不随 Map 插入顺序）。
      paths: [...failedBackups.entries()].sort((a, b) => a[1] - b[1]).map(([path]) => path),
      listFailed: recoveryListFailed,
    }),
    onRecoveryFailureChange: (listener) => {
      recoveryFailureListeners.add(listener);
      return () => void recoveryFailureListeners.delete(listener);
    },
    isRecoveryFailure: (path) => failedBackups.has(path),
  };
}
