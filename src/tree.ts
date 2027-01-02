// 全类型文件树（add-vault-workspace，file-tree capability）。
// 数据源是 fs-io 的枚举结果 + fs:entry_changed 增量事件，webview 不直接触文件系统
//（ADR 0002 §3）。模型与 DOM 分离：增量事件先打补丁到模型，再对受影响节点做
// 局部 DOM 增删，不全量重绘；展开/折叠状态独立保存在 expanded 集合里，刷新不丢。
//
// 条目级操作（M244，change file-tree-context-menu）：右键菜单由装配层持有
//（src/tree-menu.ts），本模块只负责「哪一行被右键」与**内联编辑**（重命名 / 新建共用
// 同一形态：行名就地换成输入框，Enter 提交、Esc / 失焦取消、非法行内标红）。菜单与
// 对话框是浮层，不进这棵树的 DOM；编辑是**行局部**的，不是模态——树的其余交互照常。
//
// 拖拽移动（M530）：文件/目录行可拖，落点是**目录行**（dragover 高亮 + drop 移入），
// 不支持排序、不支持落到文件行。M538 起 **vault 根**也是合法落点：树头部（vault 名行那一带）
// 与列表尾部之下的空白都表示「移动到 vault 根」，两处的高亮统一反馈到 vault 名行。动作本身
// 上抛装配层（onMoveEntry）——本模块不 import ipc；落点判定与目标路径是纯函数
// （canMoveEntry / moveTargetPath / rootDropBandHit），单测直接钉。移动成功后的树收敛与改名
// 同纪律：不自绘补丁，唯一通道是 watcher 回响（登记 pendingMove 只为在回响里认出「这次位置
// 变更是我自己发起的」，把目录展开态搬到新路径）。

import type { FsChange } from "./bindings/FsChange";
import type { FsEntry } from "./bindings/FsEntry";
import { keyToken } from "./keys";
import { bindImeLifecycle, imeEnterAdmission } from "./ime-keys";
import { fileClassOfPath } from "./preview/attachments";
import type { TreeMenuTarget } from "./tree-menu";

/** 显示分类（spec：至少区分目录 / Markdown / 图片等可预览附件 / 其他）。 */
export type DisplayKind = "dir" | "md" | "image" | "other";

/**
 * vault 根的绝对路径 + 树内相对路径（M244「复制完整路径」的**唯一一份**拼接，
 * design §3.3 点名：一处实现，MUST NOT 每个调用点各自拼）。裁决点 4：写进剪贴板的是
 * 绝对路径——相对路径离开 vault 上下文即失效，那不是「完整路径」的直觉语义。
 */
export function vaultAbsolutePath(root: string, rel: string): string {
  const base = root.endsWith("/") ? root.slice(0, -1) : root;
  return rel === "" ? base : `${base}/${rel}`;
}

/** 内联编辑的文案（编号见 src/copy-data.ts 的 D125 起）：新建时的输入框占位与三条读屏名。
 *  编辑框中「非法原因」的措辞与 `src-tauri/src/fs_io.rs` 的同名分支一致（见 validateEntryName）。 */
export const UNNAMED_TEXT = (): string => t("D139");
export const RENAME_INPUT_LABEL = (name: string): string => t("D140", { name });
export const NEW_FILE_INPUT_LABEL = (): string => t("D141");
export const NEW_DIR_INPUT_LABEL = (): string => t("D142");

/**
 * 内联编辑的末段名校验（导出是为了让校验矩阵直接单测，不必先造一棵树）：
 * 只做**形状**校验——非空、不含 `/`、不是 `.` / `..`，另加一条**前端特有**的撞名预检
 * （同缀既有条目）。返回 undefined = 可提交；否则是行内要显示的原因句。
 *
 * **忽略集判定不在这里**（change ignore-tiers-config 节点 1 裁决）：`hidden` / `lazy`
 * 两档的名字可由用户在 `config.json` 里改，前端再抄一份必然漂移（假拒或漏拒）。判定只由
 * 后端 `fs_io::IgnorePolicy::validate_new_name` 做，拒绝原因经 `tree.endInlineEdit(false,
 * errorMessage(e))` 回显在编辑行内。措辞因此只剩形状类（D143–D145）与撞名（D147）——
 * D146（忽略集名拒绝句）的前端触发点随本 change 退役，后端拒绝原因沿用既有句。
 *
 * 提交前会 trim（「   」这类只剩空白的名字按空处理），这是前端比后端更严的一处，
 * 方向正确：后端拒绝的东西前端不改，前端多挡的只是明显手误。
 */
export function validateEntryName(raw: string, siblings: ReadonlySet<string>): string | undefined {
  const name = raw.trim();
  if (name.length === 0) return t("D143");
  if (name.includes("/")) return t("D144", { name });
  if (name === "." || name === "..") return t("D145", { name });
  if (siblings.has(name)) return t("D147", { target: name });
  return undefined;
}

/**
 * 新建文件的**默认扩展名**（M851）：末段名不含 `.` 时按 Markdown 笔记处理，补 `.md`；
 * 用户显式写了扩展名（`notes.txt`、`archive.tar.gz`）一律原样保留——默认值不是白名单。
 * 只在 `create-file` 的预检与提交两处使用；改名 / 新建目录不走这条。
 *
 * 预检与提交共用本函数：撞名预检因此对着**最终落盘名**判（`note` + 既有 `note.md`
 * 在输入时就标红，而不是等后端 `fs_already_exists` 回来才报）。
 */
export function withDefaultFileExtension(raw: string): string {
  const name = raw.trim();
  if (name === "" || name.includes(".")) return name;
  return `${name}.md`;
}

/**
 * 新建文件的默认名候选（change add-default-note-name-nov24）：在 `base` 基础上按
 * `名字 2` / `名字 3`… 递增，直到**最终落盘名**（`withDefaultFileExtension` 之后）不与同级
 * 既有条目撞名。返回的是**主文件名**（不含 `.md`），补扩展名仍由提交路径的唯一一处做。
 *
 * 判据必须落在最终落盘名上：同级集合里是 `未命名笔记.md` 这类磁盘名，拿裸 `未命名笔记`
 * 去比会永远不撞（REVIEW.md『同一语义两处真源』条的同族——默认扩展名规则只有一份）。
 *
 * 只服务**自动预填**：用户自己输入的名称不走这里，撞名仍由既有预检 / 后端拒绝处理，
 * MUST NOT 静默改名。
 */
export function uniqueNewNoteName(base: string, siblings: ReadonlySet<string>): string {
  const trimmed = base.trim();
  if (trimmed === "") return trimmed;
  let candidate = trimmed;
  let seq = 1;
  while (siblings.has(withDefaultFileExtension(candidate))) {
    seq += 1;
    candidate = `${trimmed} ${seq}`;
  }
  return candidate;
}

/**
 * 改名后的路径 remap（纯函数，M244 的裁决点 5）：路径正好是 `from` 时换成 `to`；落在
 * `from/` 子树下时换成 `to` 下对应位置；其余返回 undefined（不受影响）。
 *
 * 文件改名 = 单路径替换，目录改名 = 子树前缀替换，两条形态共用这一份判定——MUST NOT 在
 * 调用点各写一套前缀逻辑（REVIEW.md 「同一语义两处真源」条）。**放在这里而不是 editor.ts**：editor.ts
 * 顶部会拉起 CodeMirror 与预览层，单测层导入不了它（类型剥离跑不动预览层的构造器参数
 * 属性），而这条判定必须能被直接单测（tests/unit/tree-paths.test.ts）。
 */
export function remapPathAfterRename(
  path: string,
  from: string,
  to: string,
): string | undefined {
  if (path === from) return to;
  if (path.startsWith(`${from}/`)) return to + path.slice(from.length);
  return undefined;
}
/**
 * 父目录相对路径 + 末段名 → 完整相对路径（根为 `""` 时就是末段名本身）。这是这条拼接的
 * **规范居所**（M258）：树用它把改名后的展开态搬到新路径，装配层用它登记改名回响抑制
 * （`src/main.ts` 的 submitInlineEdit 里有一份同形副本，两处必须同一条公式——
 * main.ts 不在本 mission 的 scope 内，未就地收口，已在 mission 报告里登记）。
 */
export function relativePathOf(parentRel: string, name: string): string {
  return parentRel === "" ? name : `${parentRel}/${name}`;
}

/**
 * 拖拽移动的目标路径（纯函数，M530）：源条目的末段名挂到目标目录下，即后端 `fs_move_entry`
 * to_rel 的同一公式（改名是移动的同目录特例，拼接只有这一份）。
 */
export function moveTargetPath(sourcePath: string, targetDirPath: string): string {
  return relativePathOf(targetDirPath, baseName(sourcePath));
}

/**
 * 拖拽落点判定（纯函数，M530）：源条目移入 `targetDirPath` 是否被允许。两条拒绝：
 *  - **目标 == 源**（拖回原位——含拖回自己的直接父目录且同名）：rename 对该形态是静默
 *    no-op，不拒绝就是一次「什么都没发生」的拖拽；
 *  - **目标落在源的子树内**（目录拖入自身/后代）：`moveTargetPath` 以源路径为前缀即命中。
 *
 * 调用方（dragover / drop）判 false 时不 preventDefault——浏览器据此给出「禁放」语义，
 * 光标与落点高亮一起答「这里不行」。判据 MUST NOT 只挡「目标 == 源」一字不差那一种：
 * 前缀检查同时盖住自身与全部后代（`a` → `a/b` 与 `a` → `a/b/c` 同一条）。
 *
 * `targetDirPath` 取 `""` = vault 根（M538 的根落点）：本函数是那一档**唯一**的守卫，
 * 「已经在根下」的条目（根级文件 / 目录）拖回根因此走的还是上面第一条拒绝，没有第二份判据。
 */
export function canMoveEntry(sourcePath: string, targetDirPath: string): boolean {
  const to = moveTargetPath(sourcePath, targetDirPath);
  if (to === sourcePath) return false;
  return !to.startsWith(`${sourcePath}/`);
}

/** 拖拽落点的在场标记（M530）：dragover 期间的目标行——目录落点落在**行的行元素**上，根落点
 *  （M538）落在 vault 名行（树头部的入口钮）上，两者同一份语义、同一个 class。装卸的唯一真源在
 *  tree.ts 的拖拽监听里（与 tree-menu.ts 的 MENU_TARGET_CLASS 同形态：语义在场期 = 类的在场期）。 */
export const DROP_TARGET_CLASS = "is-drop-target";

/**
 * 目录定位的短暂高亮（M553，change harness-dir-link）：行态在场期 = 一次定位后的约 1.2 秒。
 * 语义是「这一行刚刚被定位」，与 `is-current`（当前打开的文档）/ `is-menu-target`（菜单开着）/
 * `is-drop-target`（一次拖拽）各自独立——目录定位不写当前行，用它表达「到了」。装卸的唯一
 * 真源在 `createFileTree` 的目录定位实现里（与 DROP_TARGET_CLASS 同形态：语义在场期 = 类的
 * 在场期）；样式在 `src/style.css` 的 `.ft-row.is-revealed`（底色与另两种「被点中了」的行态
 * 同档，不引入新色值）。
 */
export const REVEALED_CLASS = "is-revealed";
/** 高亮时长：约 1.2s 后由树自己摘类（归 Alex 手感裁决，不进机器判据）。 */
export const REVEALED_MS = 1200;

/** 一行是否**完整**落在滚动容器的可视区内（纵向；半像素容差吸收亚像素取整）。纯函数，单测直接扫。 */
export function treeRowFullyVisible(
  row: { top: number; bottom: number },
  view: { top: number; bottom: number },
): boolean {
  return row.top >= view.top - 0.5 && row.bottom <= view.bottom + 0.5;
}

/** 在下一次绘制**之后**执行（rAF 回调在绘制前跑，再套一层宏任务才落到绘制之后）。无 rAF 的环境
 *  （单测的 DOM 替身）退化为一个宏任务。 */
function afterNextPaint(run: () => void): void {
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => setTimeout(run, 0));
  else setTimeout(run, 0);
}

/** 滚动容器的可视区（纵向）：上缘 = 边框盒上缘 + `clientTop`，下缘 = 上缘 + `clientHeight`。不用边框盒：
 *  经典滚动条占住的那一条不属于可视区，压在横向滚动条下的行 MUST NOT 被判成完整可见。 */
function scrollportOf(view: HTMLElement): { top: number; bottom: number } {
  const top = view.getBoundingClientRect().top + view.clientTop;
  return { top, bottom: top + view.clientHeight };
}

/** 行所在的纵向滚动容器（左栏是 `.tree-pane`，`overflow: auto`）。找不到时返回 null。 */
function scrollParentOf(el: HTMLElement): HTMLElement | null {
  let node = el.parentElement;
  while (node !== null && node !== undefined) {
    const overflow = getComputedStyle(node).overflowY;
    if (overflow === "auto" || overflow === "scroll") return node;
    node = node.parentElement;
  }
  return null;
}

/**
 * 树行「定位落点」的**唯一**滚动出口（change tree-follow-jan01）：菜单定位（`revealPath`）、前台变化时的
 * 自动跟随（`followActive`）与目录定位（`revealDir`）都经这里把目标行滚进左栏，MUST NOT 在调用点
 * 各写一次 `scrollIntoView`。改落点口径只改本函数。
 *
 * 口径（Alex 2027-01-01 裁决「看不见就滚到正中间吧」）：目标行已**完整**落在左栏可视区内时一个像素
 * 都不动；否则（整行或部分在可视区外）滚到左栏**垂直居中**。旧口径 `block: "nearest"` 会把行贴在
 * 左栏最底部，目录深时不容易看到。读不到几何（无滚动容器 / 非浏览器环境）时按「不在可视区」处理。
 */
export function scrollTreeRowIntoView(row: HTMLElement, landing: TreeRowLanding = "center"): void {
  const view = typeof row.getBoundingClientRect === "function" ? scrollParentOf(row) : null;
  if (view !== null && treeRowFullyVisible(row.getBoundingClientRect(), scrollportOf(view))) return;
  row.scrollIntoView({ block: landing });
}

/** 落点档位。`center` 是定位与跟随的口径；`nearest` 只给「由树点击发起的打开」（评审 r2 N-1）：那一行就在
 *  指针下，用户已经看见它，只把被裁掉的那一截补进来，不整行滚走——否则双击的第二下会落到别的行上。 */
export type TreeRowLanding = "center" | "nearest";

/** 惰性取数由谁发起（评审 r2 N-4、r3 R-2）：`locate` 只指**自动跟随**的可达性确认；用户主动发起的取数——手点
 *  展开、新建落点的展开、菜单「在文件树中显示」、harness 目录链接——一律 `manual`。装配层只对 `locate` 的失败
 *  提示去重，用户动作失败照常每次提示（与 master 一致）。 */
export type LazyFetchOrigin = "manual" | "locate";

/** 树点击记下的路径在多久内算「这一次打开来自树点击」（打开要读盘装载，跟随晚于点击到达）。 */
export const TREE_CLICK_FOLLOW_WINDOW_MS = 2000;

/** 拖拽源的数据类型（M530）：dragstart 写入 dataTransfer 的自定义类型。本应用内的 drop
 *  走 dragSource 闭包（dragover 阶段 dataTransfer 数据是保护模式、读不到），自定义类型
 *  只为「数据真的进了拖拽通道」这件事在场——MUST NOT 用它做跨应用拖拽的落点（树外 drop
 *  不在本能力的口径里）。 */
const DRAG_MIME = "application/x-lumir-tree-path";

/**
 * 附件索引的增量补丁（change vault-open-ignore-set §4.6 的**前端一半**）：一条 `fs:entry_changed`
 * 增量怎么改「vault 内可作为附件的文件路径」这份索引。**纯判定 + 就地追加**，返回更新后的数组
 * （追加是就地 `push`：大批量事件下 MUST NOT 每条都拷一遍十万级的数组）。
 *
 * 三条口径：
 *  - **deleted ⇒ 无条件移除**（含子孙前缀，与 `applyChanges` 的级联删除同口径）；该方向
 *    **不消费 `lazy`**——幂等（本来不在索引里就是空操作），也绕开「被删路径 stat 不到、
 *    目录限定模式判不准类型」的歧义。
 *  - **created / modified 且 `lazy` ⇒ 不进索引**（两者同路：既有分支本来就是一个 else 支，
 *    这是 r3 评审 P2-1 点出的漏词）。反例：`HANDOFF.md` 被 `.gitignore` 声明时，外部改写它
 *    会让 `[[HANDOFF]]` 本会话内可解析、重开后不可解析——索引是磁盘 + 规则的纯函数，
 *    不是事件历史的函数。
 *  - 其余文件条目 ⇒ 补进索引（幂等：已在里面就不动）。
 *
 * **为什么住在这个模块**：它与文件树共用同一条事件流与同一份路径语义（级联删除口径必须一致），
 * 而 `src/main.ts`（真正的消费者）无法被单测层导入——它顶层 import 了 `./style.css` 并且一上手
 * 就要挂载 app。抽成纯函数放这里，是为了让这三条口径能被直接单测（REVIEW.md 「断言等价于子串」条：判定落不到
 * 可复现的断言上就等于没有）。
 */
export function patchAttachmentPaths(paths: string[], change: FsChange): string[] {
  if (change.kind === "deleted") {
    return paths.filter((p) => p !== change.path && !p.startsWith(`${change.path}/`));
  }
  if (change.lazy) return paths;
  if ((change.entry_kind ?? "file") !== "file") return paths;
  if (paths.includes(change.path)) return paths;
  paths.push(change.path);
  return paths;
}

/**
 * 一批增量对文件索引的补丁 + 集合是否真的变了（change add-harness-at-path-jan01 评审 r2 P3-2）。
 * 判据是长度：`patchAttachmentPaths` 只会追加（created）或过滤（deleted），二者都改长度；
 * 内容修改（modified）与幂等重放不改长度。调用方据 `changed` 决定是否推进索引版本号。
 */
export function patchFileIndex(paths: string[], changes: readonly FsChange[]): { paths: string[]; changed: boolean } {
  let next = paths;
  let changed = false;
  for (const change of changes) {
    const before = next.length;
    next = patchAttachmentPaths(next, change);
    if (next.length !== before) changed = true;
  }
  return { paths: next, changed };
}

/** 路径 → 末段（basename）。**全前端唯一一份**（REVIEW.md 「同一语义两处真源」条）：文件树的行名与 *  vault 名（都落在这里的侧栏头，M211 起 vault 名没有第二个展示位）、标签可见文本
 *  （tabs.ts）、切换器列表行与守卫提示（vault-switcher.ts / main.ts）全部消费它。空末段
 *  （路径以 `/` 收尾）回落到整串，与「根目录 / 空串」这类退化输入下的既有口径一致。
 *
 *  注意：注册表里的 vault 显示名不走这里——vault_list 的 `name` 字段由 Rust 侧派生
 *  （契约规定显示名 = 目录名），前端只消费，不重复派生。 */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1) || path;
}

/** 点击打开的行为分类：md / code 进编辑器对应模式，text 只读原文，image 进图片查看面，
 *  binary 给提示。 */
export type OpenKind = "md" | "code" | "text" | "image" | "binary";

// 分类注册表（图片 / 二进制 / 代码 / Markdown，含 dotfile 的名字约定）的唯一事实源在
// preview/attachments.ts（M130 收敛、dotfile-jsonc-highlight 起含文件名表）；本文件只按分类
// 消费（`fileClassOfPath`），不再各自维护一套集合。

export function displayKind(entry: FsEntry): DisplayKind {
  if (entry.kind === "dir") return "dir";
  const cls = fileClassOfPath(entry.path);
  if (cls === "md") return "md";
  if (cls === "image") return "image";
  return "other";
}

/** 打开行为分类：image 单独一档（content pane 的图片查看面），binary 走「暂不支持预览」，
 *  其余按文本读（含无扩展名）。分类一律来自注册表 `fileClassOfPath`，本函数不持扩展名集合
 *  （REVIEW.md「同一语义两处真源」条）。 */
export function openKind(path: string): OpenKind {
  const cls = fileClassOfPath(path);
  if (cls === "md" || cls === "code" || cls === "text" || cls === "image") return cls;
  return "binary";
}

/** 可经**文本通道**打开的档（md / code / text）：编辑器会话、路径链接化、harness 路径链接
 *  的准入判据共用这一条。image / binary 都不是文本文档——图片有自己的查看面，但它在
 *  harness 输出里 MUST 保持纯文本（attachment-display spec），所以「可打开」不等于「可链接」：
 *  消费者按自己的语义二选一，MUST NOT 各自写一份 `!== "binary"` 这类否定式（加档时会静默
 *  把新档划进旧集合）。 */
export function isTextOpenKind(kind: OpenKind): boolean {
  return kind === "md" || kind === "code" || kind === "text";
}

/** 文件树点击的打开意图（change improve-file-open-harness-affordance-nov26，浏览器式语义）：
 *  - 普通点击（双击是两次普通点击）= `"current"`：当前标签就地打开目标文件；
 *  - ⌘-点击 = `"new"`：新开一个标签并激活，当前标签原样保留（内容 / 未保存状态 / 位置）。
 *
 *  只认 `metaKey`：Shift / Alt / Ctrl 不另立落点（与普通点击同义）。判定只此一处——行监听
 *  与单测共用它，装配层只按意图路由，MUST NOT 在监听或装配层再读一次鼠标事件
 *  （REVIEW.md「同一语义两处真源」条）。 */
export type TreeOpenIntent = "current" | "new";

export function treeOpenIntent(event: { metaKey: boolean }): TreeOpenIntent {
  return event.metaKey ? "new" : "current";
}

/** 会话恢复时一个条目的**建壳裁决**（M629，change add-image-file-preview §1.4）：
 *  - `"doc"`：文本类（md / code / text）⇒ 建文本壳（`createShellSession`）；
 *  - `"image"`：图片 ⇒ 建图片会话（`createImageSession`，不建文本壳）——放行图片是本 change
 *    的硬要求，否则重启后图片标签静默丢失；
 *  - `"skip"`：二进制 ⇒ 不成壳（与它此前必然装载失败同口径，交回 store 计入跳过数）。
 *
 *  写成纯判据而不是留在装配层，是为了让「图片不再被跳过」这条**可单测**：装配层的
 *  `createShell` 只是按本函数的三态各调一个构造点。 */
export type ShellPlan = "doc" | "image" | "skip";
export function shellPlanOf(path: string): ShellPlan {
  const kind = openKind(path);
  if (kind === "binary") return "skip";
  return kind === "image" ? "image" : "doc";
}

/** vault 文件索引 → harness 面板**可点路径集**（只含 md / code / text）。
 *
 *  判据取 `isTextOpenKind` 而不是 `openKind !== "binary"`：后者是**否定式**，加一个可打开的档
 *  （图片）就会静默把它划进「可点」——而 attachment-display spec 明确要求 harness 输出里的
 *  图片路径保持纯文本。这一条是那项要求的唯一防线，因此做成可单测的纯函数（tests/unit）。 */
export function linkableVaultPaths(paths: readonly string[]): string[] {
  return paths.filter((path) => isTextOpenKind(openKind(path)));
}

export interface FileTreeCallbacks {
  /** 打开文件：按 openKind 分类交给装配层处理。**带打开意图**（change
   *  improve-file-open-harness-affordance-nov26）：普通点击 = `"current"`（当前标签就地打开），
   *  ⌘-点击 = `"new"`（新开标签并保留当前标签）。手势 → 意图的判定只有 `treeOpenIntent`
   *  一处，装配层只按意图路由，不再自己读鼠标事件。 */
  onOpenFile(path: string, kind: OpenKind, intent: TreeOpenIntent): void;
  /** 未打开 vault 空态里的「打开 vault」按钮（文案 D6）：走目录选择器链路。 */
  onOpenVault(): void;
  /** 树头部 vault 切换器入口（形态 A，M163）的点击：打开列表浮层。
   *  入口只在**已装载 vault**时存在——空态（含启动恢复进行中）没有列表入口。 */
  onOpenVaultSwitcher(): void;
  /** 条目右键（M244）：树只报「哪一行、什么条目、锚点是谁、指针在哪」——菜单本体与
   *  动作归装配层（树不 import 菜单模块的 DOM 层，保持「谁建 DOM 谁收事件」的分工，
   *  与浮层入口 / 浮层本体的分工同形）。右键 MUST NOT 触发打开或改上下文，因此这里
   *  没有 intent 一类的参数。 */
  onContextMenu(target: TreeMenuTarget, at: { x: number; y: number }): void;
  /** 内联编辑提交（重命名 / 新建共用同一形态）：装配层去调后端命令，结果经
   *  `endInlineEdit` 回到树上——只有装配层知道后端与 tab 联动。 */
  onInlineEditSubmit(request: InlineEditRequest): void;
  /** 拖拽移动提交（M530）：`from` 被拖入 `to` 所在目录（`to` = `moveTargetPath(from, 目标目录)`；
   *  根落点（M538）的目标目录是 `""`，`to` 因此就是末段名本身）。
   *  装配层调后端命令并负责失败提示（toast）；**成功的收敛与改名同纪律**——唯一通道是
   *  watcher 回响（含目录移动时的展开态迁移，见 `endMoveEntry`），树 MUST NOT 自绘补丁。 */
  onMoveEntry(from: string, to: string): void;
  /**
   * 惰性目录展开取数（后端 `fs_scan_dir`，change vault-open-ignore-set §4.3）：返回该目录的
   * **一层**条目（分类口径与全量枚举同源）。被 vault 自己的忽略声明挡住的目录，其子孙不在
   * 装载时的枚举结果里——展开它时才按需拉一层。
   *
   * 失败时**必须 reject**（装配层已负责提示）：树只在成功时把该目录标记成「已取回」，
   * 失败留给下次展开重试；MUST NOT 吞成空数组，那会把一次失败渲染成「空目录」。
   */
  onExpandLazyDir(path: string, origin?: LazyFetchOrigin): Promise<FsEntry[]>;
}

/** 内联编辑的提交请求（树 → 装配层）。 */
import { onRelabel, t } from "./copy";

export interface InlineEditRequest {
  /** rename = 改既有条目；create-file / create-dir = 在目录下新建。 */
  mode: "rename" | "create-file" | "create-dir";
  /** rename 时 = 被改条目的 vault 相对路径；create 时 = 父目录路径（根为 `""`）。 */
  path: string;
  /** 父目录的 vault 相对路径（根为 `""`）；后端按它 + `name` 定位目标。 */
  parentRel: string;
  /** 已 trim 的末段名（create-file 已按默认扩展名规则补 `.md`，见 withDefaultFileExtension）。 */
  name: string;
}

export interface FileTree {
  /** 打开 vault 成功：全量装载条目。 */
  setVault(root: string, entries: FsEntry[]): void;
  setCurrentPath(path: string | undefined): void;
  /**
   * 前台文档同步（change tree-follow-jan01，装配层 `syncActiveDocument` 每拍调用）：先按
   * `setCurrentPath` 写当前行；**仅当前台路径与上一次跟随落地的不同时**再自动跟随——展开全部祖先、
   * 按 `scrollTreeRowIntoView` 的落点滚动（完整可见不动，否则居中），实现即 `revealPath` 的同一份
   * 定位（惰性祖先按需取数）。同一前台重复同步（pin / unpin、关后台标签）在跟随落地之后 MUST NOT 再
   * 滚动，用户手动折叠或滚走之后不被拽回。不在模型里的路径（vault 外只读、已删除、不显示档）只写
   * 当前行、不展开不滚动；「已跟随」只在落地后才记，该路径之后经 `applyChanges` 进入模型时补一次跟随。
   */
  followActive(path: string | undefined): void;
  /** 把一个 vault 相对路径在树里**显现出来**（M300，标签右键菜单的定位项）：展开它的全部祖先、
   *  把该行滚进视口、并标成当前行。路径不在模型里时是空动作（不展开、不改当前行、不滚动）；
   *  展开是异步的（惰性祖先要按需取回一层），因此本方法立即返回，落地由树自己收口。 */
  revealPath(path: string): void;
  /**
   * 把一个 vault 相对路径当作**目录**定位（M553，change harness-dir-link）：展开祖先链、把目录行
   * 滚进视口、并给一次短暂高亮。与 `revealPath` 的差别只有一条——**不写当前行标记**（那是
   * 「当前打开的文档」的语义，目录不是文档）。路径不是模型里的目录（含惰性祖先取数失败）时是
   * 空动作：不展开、不滚动、不高亮。展开是异步的，本方法立即返回。
   */
  revealDir(path: string): void;
  /** 模型里是否存在该**目录**条目（M553 的可点性判据）：只读、同步、不触发取数。上层用它决定
   *  目录引用是否可点——与 `revealDir` 使用同一份模型，可点与可定位因此不会漂。 */
  hasDir(path: string): boolean;
  /** 模型里全部**目录**条目的 vault 相对路径（根 `""` 除外；change add-harness-at-path-jan01 的 `@`
   *  路径候选）：只读、同步、不触发取数，与 `hasDir` 同一份模型——候选里出现的目录因此都可定位。
   *  惰性目录本身在列，其下本会话从未取回的子目录不在（模型里没有）。 */
  dirPaths(): string[];
  /** 模型版本号：条目集合变化（全量装载、增删、改名、类型变化、惰性取回新条目）时递增；内容修改不递增。只读、同步；消费者拿它判断
   *  `dirPaths()` 的结果是否可能变了，不必每次重新遍历（change add-harness-at-path-jan01 评审 r1 P2-2）。 */
  modelVersion(): number;
  /** 消费 fs:entry_changed 增量：局部更新，保持展开状态。 */
  applyChanges(changes: FsChange[]): void;
  /** 未打开 vault 空态；notice 为 last_vault 恢复失败等的人话提示。 */
  showEmpty(notice: string | null): void;
  /** 树头部的切换器入口元素（浮层的定位锚点）；未装载 vault 时为 undefined。 */
  vaultEntry(): HTMLElement | undefined;
  /** 切换器展开态同步（`aria-expanded`）——入口 DOM 由本模块建，展开态由浮层持有。 */
  setVaultEntryExpanded(expanded: boolean): void;
  /** 进入内联编辑：重命名该条目（§3.2）。条目不存在或已有编辑进行中时是空动作。 */
  beginRename(path: string): void;
  /** 进入内联编辑：在目录下新建（§3.5 / §3.6）。父不是目录或已有编辑进行中时空动作。 */
  beginCreate(parentRel: string, kind: "file" | "dir"): void;
  /** 取消进行中的行内编辑（M631，⌘B 收起的必要条件）：按取消处理——不提交半截输入、
   *  撤掉新建的临时行、磁盘与实际条目都不动。无编辑进行中时是空动作。 */
  cancelInlineEdit(): void;
  /** 编辑提交的结果回报：成功 = 退出编辑态；失败 = 留在编辑态并给原因（后端是权威）。 */
  endInlineEdit(ok: boolean, reason?: string): void;
  /** 移动提交的结果回报（M530，镜像 endInlineEdit 的登记撤销语义）：失败 = 撤销 drop 时
   *  登记的 from → to（磁盘上什么都没发生，留着会误吞后一批到达的真实删除）；成功 = 空
   *  动作——登记留给 applyChanges 在回响批次里消费（目录移动时迁移展开态）。 */
  endMoveEntry(ok: boolean): void;
  /** 正在编辑的条目路径 / 新建时的父目录；无编辑进行中为 undefined（断言口）。 */
  editingPath(): string | undefined;
}

interface Node {
  entry: FsEntry;
  /** 子节点按名称索引；文件为 null。 */
  children: Map<string, Node> | null;
  /** 惰性目录（`lazy` 档或用户规则命中）：子孙**不在**装载时的枚举结果里，展开时经 `onExpandLazyDir`
   *  取回一层。它是「空目录」与「惰性目录」在模型里的唯一区分点（`src/tree.ts` 的
   *  `expandNode` 靠它决定要不要发命令）。文件恒为 false。 */
  lazy: boolean;
  li?: HTMLLIElement;
  childrenUl?: HTMLUListElement;
}

/** 排序：目录在前、同缀按名称（spec 默认排序）。 */
function byTreeOrder(a: Node, b: Node): number {
  const aDir = a.entry.kind === "dir" ? 0 : 1;
  const bDir = b.entry.kind === "dir" ? 0 : 1;
  if (aDir !== bDir) return aDir - bDir;
  return baseName(a.entry.path).localeCompare(baseName(b.entry.path));
}

function parentOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i);
}

/** 切换器入口的悬停提示与读屏名（文案 D96）：入口是 vault 名称本身，纯文本看不出它可点，
 *  提示必须给出动作与收益（「点击查看全部 vault」）——同一句话两处复用，不写两份。 */
function vaultEntryLabel(vaultName: string): string {
  return t("D96", { name: vaultName });
}

/** 目录 caret（定稿 direction-c/index.html:211-214、:798-820）：9×9 细线 SVG chevron，
 *  展开 = 同一 chevron 旋转 90°（`.ft-caret.is-open` 的 transform + 0.12s 过渡在 CSS 侧），
 *  不再是折叠/展开两个字形（▸/▾）的跳切。stroke 取 currentColor，颜色仍由 .ft-caret 的
 *  --text-3 与 eink 的选中态前景（--sel-text）承担。 */
const DIR_CARET_SVG =
  '<svg width="9" height="9" viewBox="0 0 9 9" fill="none"><path d="M3 1.8L6.2 4.5L3 7.2" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** vault 名后的 caret（定稿 index.html:787-789）：10×10 细线向下 chevron，紧随名称（不旋转）。 */
const VAULT_CARET_SVG =
  '<svg width="10" height="10" viewBox="0 0 10 10" fill="none"><path d="M2.5 4L5 6.5L7.5 4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

/** 一条行带的盒子（视口坐标），只取判定用得到的四个量。 */
export interface RowBand {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * 行带命中的**唯一判定**（M251 的纯函数部分，DOM 接线在 createFileTree 里）：
 * 返回 `bands` 里命中的下标，未命中返回 `-1`。
 *
 * 判据（不变量「右键目标行 = 菜单作用行」的可证伪表述）：y 落在某行带的纵向区间之内
 * （含边界），且 x 不早于该行带的左缘——**右缘不设界**，因为行元素右缘到面板右缘之间那条带
 * （`.filetree` 的右内边距）在用户眼里仍属于这一行；`x` 不可能越过面板（事件只在树容器内触发）。
 * 行带在纵向上互不重叠（一行的行元素与它的子列表不重叠），因此至多一条命中。
 *
 * 拆成纯函数是为了让这条判据能在**零 DOM** 的单测层钉死（`tests/unit/tree-rows.test.ts`）：
 * 形状与边界（行带之间的缝、行左缘之外、空列表）都能扫，而那些正是只靠一条案例断言看不出的输入。
 */
export function rowBandHit(bands: readonly RowBand[], x: number, y: number): number {
  for (let i = 0; i < bands.length; i += 1) {
    const band = bands[i];
    if (y < band.top || y > band.bottom) continue;
    if (x < band.left) continue;
    return i;
  }
  return -1;
}

/**
 * vault 根落点的纵带判定（M538，纯函数）：指针**不在任何一行行带上**时，vault 根是落点。
 *
 * 界面上两处「列表之外」都属于根落点，一条判据同时盖住（两处的高亮与目标路径完全同构，
 * 不存在第二条分叉）：
 *  - **列表头部之上**：y 早于第一行行带的上缘——那一带就是树头部（vault 名行所在的那一行）；
 *  - **列表尾部之下**：y 晚于最后一行行带的下缘——列表下方那片空白。
 *
 * 行带**之内**（哪怕 x 落在缩进区、rowBandHit 不认）与行带**之间的缝**都不算：前者保守地
 * 维持 M530 的既有口径（缩进区不属于任何一行），后者在真实布局里不存在（行高固定、行带连续），
 * 出现缝隙时按「不在列表之外」处理是最保守的一侧。空列表恒为真——没有行可指时整个容器都是
 * 「列表之外」；但那种场景没有拖拽源，判定根本走不到落点上（空态也没有 vault 名行可高亮）。
 *
 * 横向不设界：两处区域的纵向区间之外没有任何行，而事件只可能在树的容器内触发（监听挂在
 * 容器上），x 因此不承担区分职责——与 rowBandHit 的「右缘不设界」同一条理由。
 */
export function rootDropBandHit(bands: readonly RowBand[], y: number): boolean {
  if (bands.length === 0) return true;
  return y < bands[0].top || y > bands[bands.length - 1].bottom;
}

export function createFileTree(mount: HTMLElement, cb: FileTreeCallbacks): FileTree {
  // 全量模型：path → Node；根路径为 ""。展开状态独立保存，刷新不丢（spec 3.3）。
  const nodes = new Map<string, Node>();
  const expanded = new Set<string>();
  /** 子孙已按需取回的惰性目录（`onExpandLazyDir` 成功过）；换 vault 时清空。 */
  const lazyFetched = new Set<string>();
  /** 取数在途的惰性目录 → 那一次取数的 promise（同一目录只发一次命令：重复展开 / 与事件并发
   *  时靠它去重）。**存 promise 而不是一个登记用的集合**（M300）：`revealPath` 的定位要等祖先
   *  取回一层才能继续往下走，而只回答「发过没有」的集合在那一刻只能让定位放弃。 */
  const lazyFetching = new Map<string, Promise<void>>();
  /** 树模型的世代：`setVault` / `showEmpty` 换掉整棵树时 +1。在途的惰性取数拿它做守卫——
   *  结果落地时若世代已变（用户切了 vault），那批条目属于旧 vault 的模型，MUST NOT 合并
   *  （`mergeEntry` 会往全局 `nodes` 里写，混进去就是旧条目出现在新树里，`hasDir` 也会看见
   *  孤儿目录）。与 `revealSeq` 同一手法，区别只在守卫的对象是整个模型而不是一次定位。 */
  let modelGeneration = 0;
  /** 条目增删的版本号（见 `FileTree.modelVersion`）：与 `modelGeneration` 不同，惰性取回与增量事件也推进它。 */
  let modelVersion = 0;
  let vaultName = "";
  /** 树头部的切换器入口（形态 A）：未装载 vault 时不存在（空态整块替换）。 */
  let entryEl: HTMLButtonElement | undefined;
  /** 空态当前显示的提示行（`undefined` = 不在空态）。语言切换后要能原样重建空态，
   *  否则「正在恢复上次打开的 vault……」这类长驻文本会停在切换前的语言上。 */
  let emptyNotice: string | null | undefined;

  const rootEl = document.createElement("div");
  rootEl.className = "filetree";

  /** 一行的链接带的判定（M251 的不变量：**右键目标行 = 菜单作用行**）。① 事件目标落在行元素
   *  内（caret / 名字 / 名字右侧被 `.ft-name` 的 `flex:1` 撑住的空白）→ 就是那一行；② 否则按几何
   *  找「纵向落在某行行带内、横向不早于该行左缘」的行——覆盖行元素右缘到面板边缘那一条带
   *  （`.filetree` 的右内边距 ~9px：`button.ft-row` 的盒子止于内边距之前，而行在用户眼里是
   *  「这一行」直到面板右缘）。几何那一半的判据是纯函数 `rowBandHit`（单测层钉死）。
   *
   *  编辑中的行（`.ft-row.is-editing`：重命名 / 新建）不参与——M244 §2.3 要求编辑期间该行的
   *  右键交互被抑制；编辑行是 div 版行元素，抑制在这里一次生效（不在调用点各写一遍）。
   *  缩进区（行左缘之外）同样不参与：那里不属于任何一行（与 M251 之前的命中面一致）。 */
  function rowLiAt(target: EventTarget | null, x: number, y: number): HTMLLIElement | null {
    if (target instanceof Element) {
      const inside = target.closest<HTMLElement>(".ft-row");
      if (inside !== null) {
        return inside.classList.contains("is-editing") ? null : inside.closest<HTMLLIElement>(".ft-item");
      }
    }
    const rows = hitRows();
    const hit = rowBandHit(bandsOf(rows), x, y);
    return hit < 0 ? null : rows[hit].closest<HTMLLIElement>(".ft-item");
  }

  /** 参与命中的行元素，DOM 序 = 纵向序（嵌套 ul 紧跟其父行）：右键命中与拖拽落点共用这一份
   *  读数，MUST NOT 各写一遍选择器（M538 起落点判定多了一档，选择器漂了就是两处不一致）。 */
  function hitRows(): HTMLElement[] {
    return [...rootEl.querySelectorAll<HTMLElement>(".ft-row:not(.is-editing)")];
  }

  /** 与 `hitRows()` 同序的行带。 */
  function bandsOf(rows: readonly HTMLElement[]): RowBand[] {
    return rows.map((row) => row.getBoundingClientRect());
  }

  // 右键监听挂在**容器**上（M251），不在每行的行元素上：行元素覆盖不到它右侧那条带。
  // M631（change add-sidebar-resize-hide-and-root-create，design §3.1）：解析不到行时不再直接
  // 放行 webview 默认菜单，而是按**与拖拽落点同源的判据**（`rootDropBandHit`：指针在首行
  // 之上 / 末行之下）请求 vault 根菜单——两处命中面（树头部 + 列表尾部空白）与 M538 定义的
  // 「vault 根」逐条相同，MUST NOT 另写一套几何。行带之内（含缩进区、行间缝）仍按既有口径：
  // 缩进区不属于任何一行，不产根菜单。未装载 vault 时 entryEl 为 undefined（空态的树容器已
  // 整块换掉），根菜单因此不出现。
  rootEl.addEventListener("contextmenu", (event) => {
    const li = rowLiAt(event.target, event.clientX, event.clientY);
    const node = li === null ? undefined : nodes.get(li.dataset.path ?? "");
    if (li === null || node === undefined) {
      if (entryEl === undefined) return;
      // 编辑期不换上下文（与输入框自己的 contextmenu 抑制同一条口径）：编辑行的行带不在
      // `hitRows()` 里，不挡的话它会落进「列表之外」而弹出根菜单。
      if (editing !== null) return;
      if (!rootDropBandHit(bandsOf(hitRows()), event.clientY)) return;
      event.preventDefault();
      cb.onContextMenu(
        {
          // 根 = 树模型里的空串路径（`beginCreate("")` 是既有能力，M631 不为根另写创建路径）。
          path: "",
          kind: "root",
          name: vaultName,
          // 根没有行元素：关闭菜单后焦点归还树头部的 vault 名入口（最近的等价锚点）。
          anchor: entryEl,
        },
        { x: event.clientX, y: event.clientY },
      );
      return;
    }
    event.preventDefault();
    cb.onContextMenu(
      {
        path: node.entry.path,
        kind: node.entry.kind === "dir" ? "dir" : "file",
        name: baseName(node.entry.path),
        // 焦点归还的锚点仍是行元素本身（菜单关闭后 focus 它）。
        anchor: li.querySelector<HTMLElement>(".ft-row") ?? li,
      },
      { x: event.clientX, y: event.clientY },
    );
  });

  // ---------------------------------------------------------------------------
  // 拖拽移动（M530）：HTML5 DnD。文件/目录行可拖，松手落在**目录行**上 = 移入该目录；
  // 不支持排序、不支持落到文件行（dragover 不 preventDefault，浏览器给出「禁放」语义）。
  // M538 起 **vault 根**也是落点：树头部（vault 名行那一带）与列表尾部之下的空白都表示
  // 「移动到 vault 根」，两处的高亮统一落在 vault 名行上（那两处没有行可以高亮）。
  //
  // 监听分工：dragstart / dragend 挂在每行（createRow）——它们只与「拖的是哪一条」有关；
  // dragover / drop / dragleave 挂在容器上，与右键同一条理由：行元素右缘到面板右缘那条带
  // 在用户眼里仍属于这一行，落点判定复用 rowLiAt 的几何命中（含编辑行排除）。
  // ---------------------------------------------------------------------------

  /** 正在拖的树内条目（dragstart 登记、drop / dragend 清）：dragover 阶段 dataTransfer 的
   *  数据是保护模式、读不到的，只有闭包变量答得出「现在拖的是哪一条」。 */
  let dragSource: { path: string } | undefined;
  /** 当前高亮的落点行（dragover 维护；在场期 ≤ 一次拖拽，最多一条）。 */
  let dropTargetRow: HTMLElement | null = null;

  function clearDropTarget(): void {
    dropTargetRow?.classList.remove(DROP_TARGET_CLASS);
    dropTargetRow = null;
  }

  function setDropTarget(row: HTMLElement): void {
    if (dropTargetRow === row) return;
    clearDropTarget();
    dropTargetRow = row;
    row.classList.add(DROP_TARGET_CLASS);
  }

  interface DropLanding {
    /** 高亮的落点行：目录落点 = 那一行，根落点 = vault 名行（树头部的入口钮）。 */
    row: HTMLElement;
    /** 目标目录的 vault 相对路径（根为 ""）。 */
    path: string;
  }

  /** 根落点（M538）：指针不在任何一行上、且落在「列表之外」（头部之上 / 尾部之下）时，
   *  vault 根是落点——高亮反馈到 vault 名行（那两处没有行可高亮，统一到这一行）。
   *
   *  守卫是**同一份** `canMoveEntry`（目标目录 = 根）：已经在根下的条目拖回根得到
   *  `moveTargetPath(source, "") === source`，照样禁放（不是一条「拖了等于没拖」的假成功）；
   *  撞名不在这里判——与目录行落点同一口径，交给后端 `fs_already_exists` + toast。 */
  function rootDropLanding(source: { path: string }, y: number): DropLanding | null {
    const row = entryEl;
    if (row === undefined) return null; // 未装载 vault：没有头部行可高亮，也没有根可落
    if (!rootDropBandHit(bandsOf(hitRows()), y)) return null;
    if (!canMoveEntry(source.path, "")) return null;
    return { row, path: "" };
  }

  /** dragover / drop 共用的落点解析：指针下的行是目录、或指针落在「列表之外」的根落点、
   *  且这次移动被 `canMoveEntry` 允许时返回落点，否则 null（null = 禁放/无高亮，两个监听
   *  各取所需）。 */
  function dropLandingAt(target: EventTarget | null, x: number, y: number): DropLanding | null {
    const source = dragSource;
    if (source === undefined) return null;
    const li = rowLiAt(target, x, y);
    // 指针下没有行：还剩「列表之外」这一档（头部 / 尾部）。行解析成功但那一行不是目录、
    // 或守卫拒绝时 MUST NOT 落到这里——文件行、拖回原位、拖入自身子树都是明确的「禁放」。
    if (li === null) return rootDropLanding(source, y);
    const node = nodes.get(li.dataset.path ?? "");
    if (node === undefined || node.entry.kind !== "dir") return null;
    if (!canMoveEntry(source.path, node.entry.path)) return null;
    const row = li.querySelector<HTMLElement>(".ft-row");
    if (row === null) return null;
    return { row, path: node.entry.path };
  }

  rootEl.addEventListener("dragover", (event) => {
    const landing = dropLandingAt(event.target, event.clientX, event.clientY);
    if (landing === null) {
      clearDropTarget();
      return; // 不 preventDefault：除目录行与 vault 根外的落点一律「禁放」
    }
    event.preventDefault();
    if (event.dataTransfer !== null) event.dataTransfer.dropEffect = "move";
    setDropTarget(landing.row);
  });

  rootEl.addEventListener("drop", (event) => {
    const source = dragSource;
    const landing = dropLandingAt(event.target, event.clientX, event.clientY);
    clearDropTarget();
    dragSource = undefined;
    if (source === undefined || landing === null) return;
    event.preventDefault();
    const to = moveTargetPath(source.path, landing.path);
    // 登记 from → to（与改名同一登记口 pendingMove）：目录被移动时展开态随它搬迁——回响批次里
    // deleted:from 出现即按前缀迁移。失败由装配层经 endMoveEntry(false) 撤销（磁盘上什么都没
    // 发生，留着会误吞后一批到达的真实删除）。
    pendingMove = { from: source.path, to };
    cb.onMoveEntry(source.path, to);
  });

  // dragleave 在行之间移动时也会从子元素冒泡上来，只有「真的离开树容器」才清高亮。
  rootEl.addEventListener("dragleave", (event) => {
    if (event.relatedTarget instanceof Node && rootEl.contains(event.relatedTarget)) return;
    clearDropTarget();
  });

  function sortedChildren(node: Node): Node[] {
    return [...(node.children?.values() ?? [])].sort(byTreeOrder);
  }

  /** 行元素（button）：重命名起就整行换成 div 版（见 beginRename），取消时用它还原。 */
  function createRow(node: Node): HTMLButtonElement {
    const row = document.createElement("button");
    row.type = "button";
    const kind = displayKind(node.entry);
    row.className = `ft-row ft-${kind}`;
    row.title = node.entry.path;
    row.dataset.depth = String(node.entry.path ? node.entry.path.split("/").length - 1 : 0);
    row.setAttribute("aria-label", node.entry.path);
    row.setAttribute("aria-current", currentPath === node.entry.path ? "true" : "false");

    const caret = document.createElement("span");
    caret.className = "ft-caret";
    if (node.entry.kind === "dir") caret.innerHTML = DIR_CARET_SVG;
    const name = document.createElement("span");
    name.className = "ft-name";
    name.textContent = baseName(node.entry.path);
    row.append(caret, name);
    row.classList.toggle("is-current", currentPath === node.entry.path);

    // 拖拽源（M530）：文件 / 目录行都可拖。dataTransfer 写入自定义类型只为「数据真的进了
    // 拖拽通道」在场；本应用内的落点判定走 dragSource 闭包（dragover 阶段 dataTransfer
    // 是保护模式、读不到值）。effectAllowed 声明 move 语义——树内移动，不是复制。
    row.draggable = true;
    row.addEventListener("dragstart", (event) => {
      if (event.dataTransfer === null) return;
      dragSource = { path: node.entry.path };
      event.dataTransfer.setData(DRAG_MIME, node.entry.path);
      event.dataTransfer.effectAllowed = "move";
    });
    // dragend 在 drop 之后必发（成功与否都发）：这里统一清拖拽态。高亮同清高亮（drop 已
    // 清过一次，拖出窗口、Esc 取消等路径靠这一次兜底）。
    row.addEventListener("dragend", () => {
      dragSource = undefined;
      clearDropTarget();
    });

    // 右键（M244）：拦下系统菜单并把「哪一行」交给装配层。**不改上下文**——这里不调
    // onOpenFile，也不动 currentPath / 标签（右键即改选中是 Finder 的语义，而本树的
    // 「选中」等于「打开」，代价不对称，保持保守）。
    //
    // **监听挂在容器上（M251）**，不在行元素上：见 rootEl 那处 `contextmenu` 的注释——
    // 行元素只覆盖自己的盒子，而「这一行」在用户眼里还包括它右侧到面板边缘的那几像素。

    if (node.entry.kind === "dir") {
      row.addEventListener("click", () => toggle(node));
    } else {
      // 单击 = 当前标签就地打开；⌘-点击 = 新开标签并保留当前标签（change
      // improve-file-open-harness-affordance-nov26 的浏览器式语义）。手势 → 意图只走
      // `treeOpenIntent` 一处（判定与单测同源，装配层只按意图路由）。
      //
      // 双击不另设监听：浏览器在 dblclick 之前会先派发两次 click，两次都按「当前标签」落点，
      // 第一次就地打开、第二次命中「同一个文件已经打开 → 切到既有标签」的短路，可观察结果
      // 仍是就地打开。Shift / Alt / Ctrl 同理不分支（与普通点击同义）。
      row.addEventListener("click", (event) => {
        // 记下「这一次打开来自树点击」（评审 r2 N-1）：随后的前台变化跟随只补齐被裁的那一截，不居中。
        treeClick = { path: node.entry.path, at: Date.now() };
        cb.onOpenFile(node.entry.path, openKind(node.entry.path), treeOpenIntent(event));
      });
    }
    return row;
  }

  function renderRow(node: Node): HTMLLIElement {
    const li = document.createElement("li");
    li.className = "ft-item";
    li.dataset.path = node.entry.path;

    const row = createRow(node);
    li.append(row);
    node.li = li;

    if (node.entry.kind === "dir") {
      const ul = document.createElement("ul");
      ul.className = "ft-children";
      ul.hidden = !expanded.has(node.entry.path);
      li.append(ul);
      node.childrenUl = ul;
      syncCaret(node);
      if (expanded.has(node.entry.path)) renderChildren(node);
    }
    return li;
  }

  function syncCaret(node: Node) {
    node.li?.querySelector(".ft-caret")?.classList.toggle("is-open", expanded.has(node.entry.path));
  }

  /**
   * 渲染一个目录节点的子行。`expandNode`、惰性目录取数回来的重渲染、以及「节点挂载时已处于
   * 展开态」这三种情况共用这一份，MUST NOT 各写一套挂载逻辑。
   *
   * 行内编辑的**临时行**要放回首位：惰性目录的取数是异步的，回来时用户可能正在这个目录下
   * 新建（`beginCreate` 在子列表首位插了输入框）——直接 `replaceChildren` 会把输入框连同
   * 已敲的内容一起抹掉。临时行没有 `dataset.path`，所以先摘下来、挂完子行再 `prepend` 回去。
   */
  function renderChildren(node: Node) {
    const ul = node.childrenUl;
    if (ul === undefined) return;
    const keep =
      editing !== null && editing.tempLi !== undefined && editing.parentRel === node.entry.path
        ? editing.tempLi
        : undefined;
    // 整层一次挂载（评审 r1 P2-3）：子项已按树序排好，直接按序 append 进一个片段再一次放回——
    // 不经 mountNode（它为增量插入逐个扫兄弟找插入点，整层挂载时是 O(n²)，2000 子项的惰性目录被
    // 自动跟随展开时曾把打开文件拖到 ~370ms）。
    ul.replaceChildren(...sortedChildren(node).map((child) => renderRow(child)));
    if (keep !== undefined) ul.prepend(keep);
  }

  /** 展开目录节点（渲染子节点、去掉 hidden）——toggle 的展开支与「新建时确保父目录可见」
   *  共用这一份。惰性目录在此发起按需取数（MUST NOT 阻塞界面，也不渲染成空目录）。 */
  function expandNode(node: Node) {
    if (node.childrenUl === undefined) return;
    expanded.add(node.entry.path);
    node.childrenUl.hidden = false;
    // 展开态的唯一可见标记（chevron 旋转）与展开同一处写：定位 / 自动跟随 / 新建落点都经这里展开，
    // 只在 toggle 里同步会让它们展开出来的目录仍显示折叠箭头（change tree-follow-jan01 截图现场）。
    syncCaret(node);
    if (node.lazy && !lazyFetched.has(node.entry.path)) {
      void fetchLazyChildren(node);
      return; // 取数在途：这一拍子列表本来就空（子孙不在枚举结果里，不是「空目录」）
    }
    renderChildren(node);
  }

  /**
   * 惰性目录按需取数（后端 `fs_scan_dir`，只一层）：结果按路径合并进模型，然后重渲染子行。
   * 失败不标记已取回——下次展开重试；提示归装配层（`onExpandLazyDir` 的 reject）。
   *
   * 重复展开 / 展开与取数并发时靠 `lazyFetching` 去重（同一目录只发一次命令）；取数回来的
   * 合并是**按路径 upsert**，不覆盖用户在同一拍里做的别的操作（模型与 DOM 都只动这一层）。
   *
   * **世代守卫**：取数是异步的，落地时树可能已经换了（`setVault` / `showEmpty`）——那批条目
   * 属于旧 vault 的模型，合并进去会让旧条目出现在新树里（`hasDir` 也会看见孤儿目录）。出发时
   * 记下 `modelGeneration`，落地时对不上就整段作废：不合并、不标记已取回、也**不动登记表**
   * （`setVault` 已把它清空，这次 delete 可能删掉新 vault 在途的同一路径取数）。
   *
   * 返回值 = **这一次取数的完成时刻**（同一目录的后续调用拿到同一个 promise）。M300 起
   * `revealPath` 靠它等祖先落地。promise **不 reject**（失败如实返回，由 `lazyFetched` 回答
   * 「取到没有」）：调用方之一是事件回调（`expandNode` 那条 `void`），未处理的 rejection 会
   * 冒成 unhandled。失败时的重试语义与返回值形态互不干扰——失败不入 `lazyFetched`，下次展开
   * 照旧重发。
   */
  function fetchLazyChildren(node: Node, origin: LazyFetchOrigin = "manual"): Promise<void> {
    const path = node.entry.path;
    const inFlight = lazyFetching.get(path);
    if (inFlight !== undefined) return inFlight;
    const generation = modelGeneration;
    let pending: Promise<FsEntry[]>;
    try {
      // 同步抛错的实现在这里就地收口：这一次取数当场结束、**不进登记表**（下次展开重试，
      // 与异步失败同一条口径）。放进 async 体里做不到——那儿的第一段是同步跑完的，catch
      // 会赶在下面的 `lazyFetching.set` 之前把表擦干净，留下一个「已结束」的登记。
      pending = Promise.resolve(cb.onExpandLazyDir(path, origin));
    } catch {
      return Promise.resolve();
    }
    const task = (async () => {
      let entries: FsEntry[];
      try {
        entries = await pending;
      } catch {
        // 换代后的失败同样不动登记表：那条登记早已随旧模型作废，删它只会误伤新 vault 的取数。
        if (generation !== modelGeneration) return;
        lazyFetching.delete(path);
        return;
      }
      if (generation !== modelGeneration) return; // 换过 vault：这批条目属于旧模型，丢弃
      lazyFetching.delete(path);
      lazyFetched.add(path);
      for (const entry of entries) mergeEntry(node, entry);
      if (expanded.has(path)) renderChildren(node);
      // 合并进来的子目录若自己也是惰性的，等它被展开时再走同一条通道（不在这里递归取数：
      // 「点开哪一层付哪一层」正是本能力的代价模型）。
    })();
    // 登记在开工之后是安全的：`await pending` 至少让出一拍，上面那两条 delete 都排在它后面。
    lazyFetching.set(path, task);
    return task;
  }

  /** 把一条条目合并进模型（惰性目录取数的落点）：路径已存在则更新条目、保留既有子节点。 */
  function mergeEntry(parent: Node, entry: FsEntry) {
    const existing = nodes.get(entry.path);
    if (existing !== undefined) {
      if (entry.kind !== existing.entry.kind) modelVersion += 1;
      existing.entry = entry;
      existing.lazy = entry.lazy === true;
      if (entry.kind === "dir" && existing.children === null) existing.children = new Map();
      return;
    }
    const node: Node = {
      entry,
      children: entry.kind === "dir" ? new Map() : null,
      lazy: entry.lazy === true,
    };
    nodes.set(entry.path, node);
    modelVersion += 1;
    parent.children?.set(baseName(entry.path), node);
  }

  function toggle(node: Node) {
    if (expanded.has(node.entry.path)) {
      expanded.delete(node.entry.path);
      if (node.childrenUl) node.childrenUl.hidden = true;
    } else {
      expandNode(node);
    }
    syncCaret(node);
  }

  /** 按排序位把节点挂进父 ul（局部插入，不重绘兄弟节点）。 */
  function mountNode(node: Node, parentUl: HTMLUListElement) {
    const li = renderRow(node);
    const siblings = [...parentUl.children] as HTMLLIElement[];
    const next = siblings.find((s) => {
      const sib = nodes.get(s.dataset.path ?? "");
      return sib !== undefined && byTreeOrder(node, sib) < 0;
    });
    parentUl.insertBefore(li, next ?? null);
  }

  function renderAll(entries: FsEntry[]) {
    nodes.clear();
    modelVersion += 1;
    const root: Node = {
      entry: { path: "", kind: "dir", size: 0, mtime_ms: null, lazy: false },
      children: new Map(),
      lazy: false,
    };
    nodes.set("", root);
    for (const entry of entries) {
      const node: Node = {
        entry,
        children: entry.kind === "dir" ? new Map() : null,
        lazy: entry.lazy === true,
      };
      nodes.set(entry.path, node);
      const parent = nodes.get(parentOf(entry.path));
      // 枚举结果是完整清单，父节点必已存在（按路径序父先于子）
      parent?.children?.set(baseName(entry.path), node);
    }

    rootEl.replaceChildren();
    emptyNotice = undefined;
    const header = document.createElement("div");
    header.className = "ft-header";
    // 常驻切换入口（形态 A，M163）：**vault 名称本身即入口** + caret 作可点提示，现状的
    // 「切换」文字按钮退场（D4 因此停用，不复用）。单 vault 时常驻出现——隐藏它会让「再加
    // 一个 vault」在界面上无处可去。列表语义（aria-haspopup / aria-expanded）在这里给出，
    // 展开态由浮层同步（setVaultEntryExpanded）。
    const entry = document.createElement("button");
    entry.type = "button";
    entry.className = "ft-vault";
    entry.setAttribute("aria-haspopup", "listbox");
    entry.setAttribute("aria-expanded", "false");
    entry.title = vaultEntryLabel(vaultName);
    entry.setAttribute("aria-label", vaultEntryLabel(vaultName));
    const name = document.createElement("span");
    name.className = "ft-vault-name";
    name.textContent = vaultName;
    const caret = document.createElement("span");
    caret.className = "ft-vault-caret";
    caret.setAttribute("aria-hidden", "true");
    caret.innerHTML = VAULT_CARET_SVG;
    entry.append(name, caret);
    entry.addEventListener("click", () => cb.onOpenVaultSwitcher());
    // mousedown 不夺焦点（与 .lumir-toc 的指示段同手法）：浮层开着时点入口是一次「关」，
    // 若这里夺走焦点，浮层会先经 blur 收起、随后的 click 又把它开回来（闪一下 + 假翻一次
    // aria-expanded）；不夺焦则 click 落在「已开 → toggle 收起」这条路上。
    entry.addEventListener("mousedown", (event) => event.preventDefault());
    entryEl = entry;
    header.append(entry);
    const ul = document.createElement("ul");
    ul.className = "ft-children ft-root-list";
    for (const child of sortedChildren(root)) mountNode(child, ul);
    rootEl.append(header, ul);
  }

  /** 展开状态随节点删除清理（含子孙）。 */
  function pruneExpanded(path: string) {
    for (const p of [...expanded]) {
      if (p === path || p.startsWith(path + "/")) expanded.delete(p);
    }
  }

  /** 路径被删时连同它的「已取回」登记一起清掉：同名新目录重建后必须重新按需取数
   *  （残留登记会让它展开时直接渲染成空目录——那正是「MUST NOT 渲染成空目录」要防的形态）。 */
  function pruneLazyFetched(path: string) {
    for (const p of [...lazyFetched]) {
      if (p === path || p.startsWith(path + "/")) lazyFetched.delete(p);
    }
  }

  // ---------------------------------------------------------------------------
  // 内联编辑（重命名 / 新建共用同一形态；M244 §2.3）
  //
  // 形态：编辑中的那一行整行换成 `<div class="ft-row is-editing">`（原先是 `<button>`），
  // 里面是 caret + `<input class="ft-edit">` + 一行错误文本。**换元素而不是在 button
  // 里塞 input**：交互内容不能嵌在 button 里（语义非法、且 button 的激活语义会跟输入抢
  // 回车），换成 div 后「编辑期间该行的打开 / 折叠 / 右键交互被抑制」是**结构性成立**的
  // ——新元素根本没有那些监听，也不需要一堆 if 开关。树的其余行不受影响（编辑是行局部
  // 的，不是模态）。
  //
  // 校验是**提示性预检**（后端权威）：非法即时标红 + 说明，MUST NOT 弹 toast 轰炸（§2.3）。
  // ---------------------------------------------------------------------------

  interface InlineEdit {
    mode: InlineEditRequest["mode"];
    path: string;
    parentRel: string;
    input: HTMLInputElement;
    error: HTMLElement;
    /** create 专用：临时行元素（提交成功后撤掉，真实节点由 watcher 回响收敛进来）。 */
    tempLi?: HTMLLIElement;
    /** rename 专用：还原原行（取消 / 成功后把 button 版换回去）。 */
    restore?: () => void;
    /** 提交中：提交与 blur 会互相触发，用它隔开（提交路径不接受 blur 的取消）。 */
    submitting: boolean;
    /** 即时校验（提交前再跑一次，避免只依赖最后一次 input 事件）。 */
    check: () => string | undefined;
    /** rename 的原名（同名提交视为取消，不必往返一次后端）。 */
    original: string;
  }

  let editing: InlineEdit | null = null;

  /** 树自己发起的**位置变更**（M258 改名；M530 起含拖拽移动——改名是同目录移动的特例，
   *  两者回响同形：deleted:from + created:to）：提交那一刻登记 `from → to`，用来把「这一批
   *  事件是那次位置变更的回响」认出来——位置变更后的目录的展开态随目录一起搬到新路径。
   *  失败即撤（改名经 `endInlineEdit(false)`，移动经 `endMoveEntry(false)`）。
   *
   *  只登记**自己发起**的那一次、不做「同一批次里删了 X 又新建 Y」的通用配对：那样「删 A 建 B」
   *  在同一 debounce 窗口内到达时会被误判成改名，把 A 的展开态搬到 B 上（`expanded` 里可能
   *  正好有 A 的整棵前缀）。外部发起的改名没有登记，收敛路径与既不登记时一致（后端补出的
   *  子孙条目照常把子树建全，只是展开态不迁移——见 tests/unit/tree-rename.test.ts 的边界条）。 */
  let pendingMove: { from: string; to: string } | undefined;

  /** 同缀既有条目名（撞名预检的数据源）；rename 时排除条目自己。 */
  function siblingNames(parentRel: string, exclude?: string): Set<string> {
    const names = new Set<string>();
    for (const name of nodes.get(parentRel)?.children?.keys() ?? []) {
      if (name !== exclude) names.add(name);
    }
    return names;
  }

  /**
   * 末段名校验（与 `src-tauri/src/fs_io.rs` 的 `validate_new_name` 逐条同源：非空 /
   * 不含 `/` / 不是 `.`/`..` / 不命中忽略集 / 不撞名）。措辞与后端同名分支一致，让
   * 「前端先说清」与「后端拒绝」两处说同一句话。
   */
  function validateName(raw: string, siblings: Set<string>): string | undefined {
    return validateEntryName(raw, siblings);
  }

  function editRow(kind: "file" | "dir", placeholder: string): {
    row: HTMLElement;
    input: HTMLInputElement;
    error: HTMLElement;
  } {
    const row = document.createElement("div");
    row.className = `ft-row ${kind === "dir" ? "ft-dir" : "ft-other"} is-editing`;
    const caret = document.createElement("span");
    caret.className = "ft-caret";
    if (kind === "dir") caret.innerHTML = DIR_CARET_SVG;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "ft-edit";
    input.placeholder = placeholder;
    input.autocomplete = "off";
    input.spellcheck = false;
    const error = document.createElement("span");
    error.className = "ft-edit-error";
    row.append(caret, input, error);
    return { row, input, error };
  }

  function wireEdit(state: InlineEdit, siblings: Set<string>): void {
    const { input, error } = state;
    // 新建文件按**最终落盘名**预检（默认补 .md 后再判撞名 / 形状）；改名与新建目录用原值。
    const effectiveName = (raw: string): string =>
      state.mode === "create-file" ? withDefaultFileExtension(raw) : raw;
    const refresh = (): string | undefined => {
      const reason = validateName(effectiveName(input.value), siblings);
      const invalid = reason !== undefined;
      input.classList.toggle("is-invalid", invalid);
      input.setAttribute("aria-invalid", invalid ? "true" : "false");
      error.textContent = reason ?? "";
      return reason;
    };
    state.check = refresh;
    input.addEventListener("input", () => {
      refresh();
    });
    // Enter 提交、Esc 取消。两个键在输入框内就地消费（preventDefault）：编辑器键位层
    // 的作用域按「事件目标是否在 contentDOM 内」判定，这里本来就不命中；显式消费是给
    // 「以后谁在 window 上加监听」留一道不依赖作用域的保险。
    //
    // IME 准入（change fix-input-face-ime-keys-dec02，合同 docs/specs/text-input-faces.md 的
    // T4）：组合期与 WebKit end-first 的确认拍 MUST NOT 提交 / 取消，也 MUST NOT preventDefault
    // ——那一拍归输入法。共享准入按 compositionstart / compositionend 自跟踪确认窗；
    // 本文件 MUST NOT 另写一份 isComposing 判断。
    const ime = imeEnterAdmission();
    bindImeLifecycle(input, ime);
    input.addEventListener("keydown", (event) => {
      if (ime.blocks(event)) return;
      // ⌘A **不在**这里接管（change fix-text-input-select-all-nov26）：内联编辑框是原生
      // `input`，统一键位层的 `editor.select-all` 带 `inputHosts` 附加面，按事件目标落到本框
      // 并调用其 `.select()`。MUST NOT 在此另写 `case "Cmd-A"`——各输入面各写一份就是本
      // change 收掉的缺陷形态（重命名漏写、⌘A 静默落空）。
      const token = keyToken(event);
      if (token === "Enter") {
        event.preventDefault();
        submitEdit();
        return;
      }
      if (token === "Escape") {
        event.preventDefault();
        cancelEdit();
      }
    });
    // 失焦即取消（与 Finder 一致）。提交路径把它挡掉——那一路是我们自己收走的。
    input.addEventListener("blur", () => {
      if (state.submitting) return;
      cancelEdit();
    });
    // 输入框自己的右键不弹树菜单（编辑期不换上下文）。
    input.addEventListener("contextmenu", (event) => event.preventDefault());
  }

  function beginRename(path: string): void {
    if (editing !== null) return;
    const node = nodes.get(path);
    const li = node?.li;
    if (node === undefined || li === undefined) return;
    const row = li.querySelector<HTMLElement>(".ft-row");
    if (row === null) return;
    const parentRel = parentOf(path);
    const original = baseName(path);
    const { row: edit, input, error } = editRow(
      node.entry.kind === "dir" ? "dir" : "file",
      original,
    );
    input.value = original;
    input.setAttribute("aria-label", RENAME_INPUT_LABEL(original));
    const state: InlineEdit = {
      mode: "rename",
      path,
      parentRel,
      input,
      error,
      submitting: false,
      check: () => undefined,
      original,
      restore: () => {
        if (edit.parentElement === li) li.replaceChild(row, edit);
      },
    };
    li.replaceChild(edit, row);
    editing = state;
    wireEdit(state, siblingNames(parentRel, original));
    input.focus();
  }

  function beginCreate(parentRel: string, kind: "file" | "dir"): void {
    if (editing !== null) return;
    const parent = nodes.get(parentRel);
    if (parent === undefined || parent.entry.kind !== "dir") return;
    // 目录折叠时先展开：输入框要落在可见位置上；这是「新建的落点可见」的必要条件，
    // 与「新建子目录不自动展开父目录」（§3.6）不是同一条——那条说的是**新建出来的
    // 目录**不展开自己，不是不展开父。
    expandNode(parent);
    const ul =
      parentRel === ""
        ? rootEl.querySelector<HTMLUListElement>(".ft-root-list")
        : parent.childrenUl;
    if (ul === undefined || ul === null) return;
    const { row, input, error } = editRow(kind, UNNAMED_TEXT());
    const li = document.createElement("li");
    li.className = "ft-item is-new";
    li.append(row);
    // 首位子节点：新建项是临时的，插在最前不打扰既有排序（排序由挂载时的比较决定，
    // 而它不参与那套比较）。
    ul.insertBefore(li, ul.firstChild);
    ul.hidden = false;
    const state: InlineEdit = {
      mode: kind === "dir" ? "create-dir" : "create-file",
      path: parentRel,
      parentRel,
      input,
      error,
      tempLi: li,
      submitting: false,
      check: () => undefined,
      original: "",
    };
    editing = state;
    const siblings = siblingNames(parentRel);
    wireEdit(state, siblings);
    input.setAttribute("aria-label", kind === "dir" ? NEW_DIR_INPUT_LABEL() : NEW_FILE_INPUT_LABEL());
    input.focus();
    // 新建文件的默认名（change add-default-note-name-nov24；Alex 2026-11-25 裁决改为始终启用，
    // 不设配置开关）：只作用于 file，目录不预填。输入框只含主文件名（不含 .md），因此全选 =
    // 「只选主文件名」；提交时仍由 withDefaultFileExtension 一处补扩展名。重名按最终落盘名递增。
    if (kind === "file") {
      input.value = uniqueNewNoteName(t("D988"), siblings);
      input.setSelectionRange(0, input.value.length);
    }
  }

  function cancelEdit(): void {
    const state = editing;
    if (state === null) return;
    editing = null;
    state.tempLi?.remove();
    state.restore?.();
  }

  function submitEdit(): void {
    const state = editing;
    if (state === null || state.submitting) return;
    const reason = state.check();
    if (reason !== undefined) return; // 非法：留在编辑态，行内已经标红
    // 新建文件：无扩展名输入补默认 `.md`（与预检同一个函数）；显式扩展名原样提交。
    const name =
      state.mode === "create-file"
        ? withDefaultFileExtension(state.input.value)
        : state.input.value.trim();
    // 同名提交 = 取消（后端会把它判成「目标已存在」，但那是我们自己的文件，不该报错）
    if (state.mode === "rename" && name === state.original) {
      cancelEdit();
      return;
    }
    state.submitting = true;
    // 改名提交即登记（M258；登记口 M530 起改名 pendingMove，与拖拽移动共用）：回响批次到达时
    // 要认出「这是我自己发起的那次位置变更」，才能把展开态搬到新路径。登记在提交时而不是
    // 成功返回后——回响与 invoke 的返回走两条通道，事件可能先到（失败路径由
    // endInlineEdit(false) 撤销登记）。
    if (state.mode === "rename") {
      pendingMove = { from: state.path, to: relativePathOf(state.parentRel, name) };
    }
    cb.onInlineEditSubmit({
      mode: state.mode,
      path: state.path,
      parentRel: state.parentRel,
      name,
    });
  }

  let currentPath: string | undefined;
  function syncCurrent() {
    rootEl.querySelectorAll<HTMLElement>(".ft-row").forEach((row) => {
      const active = row.closest<HTMLElement>(".ft-item")?.dataset.path === currentPath;
      row.classList.toggle("is-current", active);
      row.setAttribute("aria-current", active ? "true" : "false");
    });
  }

  /** 上一次自动跟随**落地**的前台路径（change tree-follow-jan01）：只在前台路径与它不同时跟随。
   *  定位真正落地（祖先展开、当前行、滚动）后才写——不可达时不记，之后该路径进入模型（watcher
   *  回响、按需取数）或再次同步时还会再试（评审 r1 P2-1）。换树（`setVault` / `showEmpty`）时复位。 */
  let followedPath: string | undefined;
  /** 正在途中的跟随目标（惰性取数可能要等）：同一路径在途时不重发。 */
  let followingPath: string | undefined;
  /** 上一次 `followActive` 收到的前台路径：判「前台变了没有」只看它（`currentPath` 会被菜单定位临时改写）。
   *  每次前台变化都清掉 `followedPath` 再跟随一次——A → 不可达的外部标签 → A 时，回到 A 照常跟随。 */
  let activePath: string | undefined;
  /** 菜单定位的代际号（评审 r1 P3-4）：前台路径一变即作废在途的菜单定位——惰性取数在途时用户切了
   *  标签，跟随先落地，过期的菜单定位 MUST NOT 随后把当前行改到非前台文件并滚过去。 */
  let menuRevealSeq = 0;
  /** 最近一次树点击打开的路径与时刻（N-1）：`followActive` 消费一次即清。 */
  let treeClick: { path: string; at: number } | undefined;

  /** 跟随代际号：惰性祖先要等按需取数，前台连换两次时只让最后一次落地（旧的那次在 await 之后
   *  发现过期即返回：不展开、不改当前行、不滚动）。 */
  let followSeq = 0;

  /** 目录定位的高亮行与计时器（M553）：同一时刻至多一行带高亮（与 is-menu-target /
   *  is-drop-target 的「至多一行」同形态），在场期由 `REVEALED_MS` 定义。 */
  let revealedRow: HTMLElement | null = null;
  let revealedTimer: ReturnType<typeof setTimeout> | null = null;
  /** 定位代际号（M553）：祖先链确认可能等待惰性取数，连续两次定位时只有最后一次落地——
   *  旧请求在 await 之后发现代际过期即返回（不展开、不滚动、不高亮）。 */
  let revealSeq = 0;

  function clearRevealed(): void {
    if (revealedTimer !== null) {
      clearTimeout(revealedTimer);
      revealedTimer = null;
    }
    revealedRow?.classList.remove(REVEALED_CLASS);
    revealedRow = null;
  }

  /** 给 `row` 一次短暂高亮；`row === null` 时只清旧高亮（不可达 / 编辑行两处共用这个出口）。 */
  function flashRevealed(row: HTMLElement | null): void {
    clearRevealed();
    if (row === null) return;
    revealedRow = row;
    row.classList.add(REVEALED_CLASS);
    revealedTimer = setTimeout(() => {
      revealedTimer = null;
      revealedRow?.classList.remove(REVEALED_CLASS);
      revealedRow = null;
    }, REVEALED_MS);
  }

  /**
   * 在树里定位一个路径（M300，change tab-reveal-in-tree）：消费者是标签右键菜单的定位项。
   *
   *  **两段做，顺序固定**：
   *  ① **确认可达**（`ancestorChain`）：沿路径逐段确认每一段都在模型里、且是目录。惰性祖先要
   *     按需取回一层才能回答「这一层有没有下一段」——会话恢复出来的深标签可能落在本会话**从没
   *     展开过**的惰性目录下，那时目标还不在模型里。取数**不等于**展开：`fetchLazyChildren` 只在
   *     目录已展开时才重渲染子行，因此确认这一段对用户完全不可见；
   *  ② **展开 + 落地**：把确认过的祖先由外到内逐级展开（复用 `expandNode`）→ 把目标行标成
   *     当前行（与 `setCurrentPath` 同一份 DOM 对齐，见 `syncCurrent`）→ 把该行滚进视口。
   *
   *  **为什么先确认再动手**：路径不可达（文件已被外部删除 / 换过 vault / 惰性取数失败）时必须是
   *  **空动作**——不展开任何祖先、不改当前行、不滚动。「边走边展开」的形态在走到一半发现下一段
   *  不存在时，留下的半截现场比什么都不做更糟：展开了一半的祖先列表是用户没要求的副作用，还会
   *  让「我在树里的哪儿」失去依据。取数失败并入不可达，理由与「取数失败 MUST NOT 渲染成空目录」
   *  是同一条（不知道就别假装知道）。
   *
   *  与当前行的关系：定位是用户点名「我要看这一行」，因此它把当前行改成目标行；装配层的
   *  `syncActiveDocument` 会在下一次前台文档变化时按当前标签把它重写（multi-tabs「文件树联动与
   *  空态」把这条例外写成了规格）。
   */
  function revealPath(path: string): void {
    const seq = (menuRevealSeq += 1);
    void reveal(path, () => seq === menuRevealSeq).then((landed) => {
      if (!landed || seq !== menuRevealSeq) return;
      // 菜单定位落地即接管本次前台的跟随（评审 r2 N-3）：作废在途的跟随，并把当前前台记为已跟随——
      // 否则之后前台文件或祖先的一条 watch 事件会经 applyChanges 补跟随，把当前行从菜单目标抢回。
      // 下一次前台变化照常跟随（followActive 会清掉这条记录）。
      followSeq += 1;
      followingPath = undefined;
      followedPath = activePath;
    });
  }

  /** 路径在树里可达时返回它的**祖先链**（由外到内，不含目标自己）；不可达返回 undefined。
   *  惰性祖先在这里按需取回一层（只进模型、不进 DOM，见 revealPath 的说明）。 */
  async function ancestorChain(path: string, origin: LazyFetchOrigin = "manual"): Promise<Node[] | undefined> {
    const segments = path.split("/");
    const chain: Node[] = [];
    for (let depth = 1; depth < segments.length; depth += 1) {
      const prefix = segments.slice(0, depth).join("/");
      const ancestor = nodes.get(prefix);
      // 模型里断了（祖先不在 / 不是目录）：不可达——不就地补一个半截的展开
      if (ancestor === undefined || ancestor.entry.kind !== "dir") return undefined;
      chain.push(ancestor);
      if (ancestor.lazy && !lazyFetched.has(prefix)) {
        await fetchLazyChildren(ancestor, origin);
        if (!lazyFetched.has(prefix)) return undefined; // 取数失败：不假装可达
      }
    }
    return nodes.has(path) ? chain : undefined;
  }

  /** 返回值 = 是否真正落地（可达且仍被需要）。自动跟随据此决定要不要记「已跟随」。 */
  async function reveal(
    path: string,
    stillWanted: () => boolean = () => true,
    landing: TreeRowLanding = "center",
    origin: LazyFetchOrigin = "manual",
  ): Promise<boolean> {
    const chain = await ancestorChain(path, origin);
    if (chain === undefined || !stillWanted()) return false;
    for (const ancestor of chain) {
      if (!expanded.has(ancestor.entry.path)) expandNode(ancestor);
    }
    currentPath = path;
    syncCurrent();
    // 落点见 scrollTreeRowIntoView：已完整可见时一个像素都不动（定位 MUST NOT 把用户手动滚出来的
    // 位置抹掉），否则滚到左栏垂直居中。
    const row = nodes.get(path)?.li?.querySelector<HTMLElement>(".ft-row");
    if (row !== null && row !== undefined) scrollTreeRowIntoView(row, landing);
    return true;
  }

  /** 自动跟随的发起点（`followActive` 与 `applyChanges` 的补跟随共用）。
   *
   *  **挪到首帧之后**（评审 r1 P2-3）：跟随要展开目录、挂行、读几何，放在打开文件的同一帧里会把
   *  「打开 → 首帧」拖长（惰性目录 2000 子项时实测 +40ms 以上，读数见 design §5）。打开的首帧先画
   *  正文，跟随在下一帧落地；过期判定（`seq` / 当前行）在真正动手前照常复核。 */
  function startFollow(path: string, landing: TreeRowLanding = "center"): void {
    if (path === followedPath || path === followingPath) return;
    followingPath = path;
    const seq = (followSeq += 1);
    afterNextPaint(() => {
      if (seq !== followSeq) return;
      void reveal(path, () => seq === followSeq && currentPath === path, landing, "locate").then((landed) => {
        if (seq !== followSeq) return; // 已被后一次跟随 / 换树接管：它的记账归后者
        followingPath = undefined;
        if (landed) followedPath = path;
      });
    });
  }

  /**
   * 目录定位（M553，change harness-dir-link）：展开祖先链 + 滚进视口 + 一次短暂高亮。
   *
   * 与 `reveal` 的差别**只有一条**：不写 `currentPath` / 不带当前行标记——目录不是文档，
   * 「当前行」表达的是「当前打开的文档」（multi-tabs「文件树联动与空态」），拿它标记一个目录会
   * 污染那个语义。落地段三件事的顺序与 `reveal` 一致（先确认可达、再展开、再滚动），目标目录
   * **自身**的展开状态不动（定位从不折叠，也不顺带展开目标）。
   *
   * 编辑中的行（行元素已被换成 `div.ft-row.is-editing`）只滚动、不闪：不在输入框上闪底色。
   * 不可达（不是模型里的目录 / 惰性祖先取数失败）时是空动作，且**清掉旧高亮**——用户刚点了
   * 另一个目录时，上一处的高亮不该继续留在屏幕上冒充「这次落点」。
   */
  function revealDir(path: string): void {
    void locateDir(path);
  }

  async function locateDir(path: string): Promise<void> {
    const seq = (revealSeq += 1);
    const chain = await ancestorChain(path);
    if (seq !== revealSeq) return; // 后一次定位已接管：旧请求不落地
    const node = nodes.get(path);
    if (chain === undefined || node === undefined || node.entry.kind !== "dir") {
      flashRevealed(null);
      return;
    }
    for (const ancestor of chain) {
      if (!expanded.has(ancestor.entry.path)) expandNode(ancestor);
    }
    const row = node.li?.querySelector<HTMLElement>(".ft-row");
    if (row === null || row === undefined) {
      flashRevealed(null);
      return;
    }
    scrollTreeRowIntoView(row);
    flashRevealed(row.classList.contains("is-editing") ? null : row);
  }

  const tree: FileTree = {
    setCurrentPath(path) {
      currentPath = path;
      syncCurrent();
    },

    followActive(path) {
      currentPath = path;
      syncCurrent();
      // 同一前台的重复同步：不再跟随（用户手动折叠 / 滚走之后不被拽回）。当时不可达的路径之后进入
      // 模型时由 applyChanges 补跟随，不靠这里重试。
      if (path === activePath) {
        // 点的是已在前台的文件：这条点击记录不会再被消费，清掉它——否则 2s 内切走再切回会误用补齐档（评审 r3 R-3）。
        if (treeClick?.path === path) treeClick = undefined;
        return;
      }
      activePath = path;
      // 前台换了：在途的菜单定位作废（P3-4），旧的在途跟随由 followSeq 作废；新前台跟随一次。
      menuRevealSeq += 1;
      followedPath = undefined;
      if (path === undefined) {
        followingPath = undefined;
        followSeq += 1;
        return;
      }
      // 跟随 = 同一份定位（`reveal`）：惰性祖先照常按需取回一层再展开（Alex 2027-01-01 裁决：
      // 「去掉例外，全部跟随」）。不在模型里的路径（vault 外只读、已删除、hidden 档）由 reveal
      // 判不可达，空动作、且不记「已跟随」。由树点击发起的这一次打开只补齐被裁的那一截（N-1）；
      // 点击记录用一次即清，其余入口（快速打开、链接、标签切换、菜单定位）照旧居中。
      const click = treeClick;
      treeClick = undefined;
      const fromTreeClick =
        click !== undefined && click.path === path && Date.now() - click.at <= TREE_CLICK_FOLLOW_WINDOW_MS;
      startFollow(path, fromTreeClick ? "nearest" : "center");
    },

    revealPath(path) {
      revealPath(path);
    },

    revealDir(path) {
      revealDir(path);
    },

    hasDir(path) {
      // 根 `""` 不是「可定位的目录行」；只认模型里 kind === dir 的条目（文件 / 缺席都不是）。
      if (path === "") return false;
      return nodes.get(path)?.entry.kind === "dir";
    },

    modelVersion() {
      return modelVersion;
    },

    dirPaths() {
      const out: string[] = [];
      for (const [path, node] of nodes) {
        if (path !== "" && node.entry.kind === "dir") out.push(path);
      }
      return out;
    },

    setVault(root, entries) {
      vaultName = baseName(root);
      // 换代：在途的惰性取数（见 `fetchLazyChildren` 的世代守卫）落地时一律作废——那批条目
      // 属于旧 vault 的模型。与下面三张表的清空是同一件事的两半：清表管「新 vault 从零登记」，
      // 换代管「旧 vault 的迟到结果不许写进新模型」。
      modelGeneration += 1;
      expanded.clear();
      lazyFetched.clear();
      lazyFetching.clear();
      // 整棵树换掉：编辑中的行随 DOM 一起消失，编辑态必须一起作废（否则 editing 会
      // 指着已脱离文档的输入框，后续 beginRename 全被它挡住）。待认领的登记与拖拽态同理
      // 作废：换 vault 后的批次与它们无关（M258 / M530）。
      editing = null;
      dragSource = undefined;
      clearDropTarget();
      pendingMove = undefined;
      // 目录定位同样作废（M553）：旧高亮随 DOM 一起消失，但在途的定位请求要让它过期——
      // 否则慢的惰性取数返回后会在新 vault 里闪一个同名目录。
      revealSeq += 1;
      clearRevealed();
      // 自动跟随同样换代：新树从零跟随，在途的跟随（等惰性取数的）作废。
      followedPath = undefined;
      followingPath = undefined;
      activePath = undefined;
      treeClick = undefined;
      followSeq += 1;
      menuRevealSeq += 1;
      renderAll(entries);
      mount.replaceChildren(rootEl);
    },

    vaultEntry() {
      return entryEl;
    },

    setVaultEntryExpanded(expanded) {
      entryEl?.setAttribute("aria-expanded", expanded ? "true" : "false");
    },

    beginRename(path) {
      beginRename(path);
    },

    beginCreate(parentRel, kind) {
      beginCreate(parentRel, kind);
    },

    cancelInlineEdit() {
      cancelEdit();
    },

    editingPath() {
      return editing?.path;
    },

    endInlineEdit(ok, reason) {
      const state = editing;
      if (state === null) return;
      if (ok) {
        // 成功即退出编辑态：重命名的**新名由 watcher 回响收敛**（§3.5/§3.2：唯一收敛
        // 通道仍是事件流，不自绘树补丁）；新建的临时行直接撤掉，真实节点同样等回响。
        editing = null;
        state.tempLi?.remove();
        state.restore?.();
        return;
      }
      // 失败：留在编辑态并把原因写在行内（后端是权威——前端预检没拦住的那几类都经这里）。
      // 这次改名在磁盘上没有发生，撤销待认领的登记（M258）——否则下一条真事件的 deleted 可能
      // 撞上同一个旧路径，把展开态搬到一个不存在的新路径上。
      pendingMove = undefined;
      state.submitting = false;
      if (reason !== undefined && reason !== "") {
        state.error.textContent = reason;
        state.input.classList.add("is-invalid");
        state.input.setAttribute("aria-invalid", "true");
      }
      state.input.focus();
    },

    endMoveEntry(ok) {
      // 失败 = 撤销 drop 时登记的 from → to：磁盘上什么都没发生，留着登记会让后一批到达的
      // 真实 deleted:from 把展开态误搬到不存在的新路径上（与 endInlineEdit(false) 同一条理由）。
      if (!ok) pendingMove = undefined;
    },

    applyChanges(changes) {
      // FSEvents 不保证同批内父先于子：按路径深度排序后再应用，
      // 避免子事件先于父事件到达时被"父缺失"丢弃（条目要等全量重扫才回来）。
      const sorted = [...changes].sort(
        (a, b) => a.path.split("/").length - b.path.split("/").length,
      );
      // 改名回响到达：把展开态从旧路径搬到新路径（M258；M530 起含拖拽移动——改名是移动的
      // 同目录特例，两者回响同形）。必须在处理 deleted 之前做——
      // 级联删除的 pruneExpanded(old) 会清掉旧前缀，而迁到新前缀的条目不受它影响；反过来
      // （先删后迁）展开态就随旧子树一起没了，重命名/移动后的目录在树里会掉一档成折叠态。
      //
      // 判据是「批次里有我登记过的那次位置变更的 deleted:from」：自己发起 → 磁盘上必定已经
      // 改完（登记只在提交后、失败即撤），搬展开态是**解释回响**而不是自绘树补丁（新行走的
      // 还是 created:to 那条收敛通道）。expanded 是路径键集合，文件变更的迁移是空动作（文件
      // 不在里面），目录变更连子孙前缀一起搬（remapPathAfterRename 的唯一一份前缀逻辑）。
      if (
        pendingMove !== undefined &&
        sorted.some((c) => c.kind === "deleted" && c.path === pendingMove?.from)
      ) {
        const { from, to } = pendingMove;
        pendingMove = undefined;
        for (const path of [...expanded]) {
          const next = remapPathAfterRename(path, from, to);
          if (next === undefined) continue;
          expanded.delete(path);
          expanded.add(next);
        }
      }
      for (const change of sorted) {
        const parentPath = parentOf(change.path);
        const parent = nodes.get(parentPath);
        if (!parent) continue; // 父目录已不在模型里（如整棵被删），跳过
        const name = baseName(change.path);
        const existing = nodes.get(change.path);

        if (change.kind === "deleted") {
          if (existing) {
            parent.children?.delete(name);
            existing.li?.remove();
            // 连同子孙一起从模型删除（子孙 DOM 随 li 一并移除）：否则子孙残留
            // 为孤儿，同路径重建时命中 existing 走 upsert 分支，永远不会被挂进
            // 新建目录的 children——条目在树里消失，直到重启全量重扫。
            for (const key of [...nodes.keys()]) {
              if (key === change.path || key.startsWith(change.path + "/")) {
                nodes.delete(key);
              }
            }
            modelVersion += 1;
            pruneExpanded(change.path);
            pruneLazyFetched(change.path);
          }
          // 正在编辑的那一条被外部删掉了：编辑态作废（那一行的输入框已随 DOM 消失，
          // 留着 editing 会把后续的 beginRename / beginCreate 全部挡掉）。
          if (
            editing !== null &&
            (editing.path === change.path || editing.path.startsWith(change.path + "/"))
          ) {
            editing = null;
          }
          continue;
        }

        // created / modified 统一按 upsert 处理：FSEvents 对两者区分是 best-effort
        //（见 fs_io.rs 的 kind 修正注释），前端对"已存在节点的 created"必须健壮。
        // `lazy` 由后端按同一份规则表算出（`lazy` 档或用户规则命中 ⇒ true），前端**只消费、不重算**
        //（design §4.6：下游重算会引出第二份规则实现）。它决定这一条展开时要不要走按需取数。
        if (existing) {
          const nextKind = change.entry_kind ?? existing.entry.kind;
          // 只有条目类型变了（文件 ↔ 目录）才算集合变化；内容修改（自动保存、agent 写文件）不推进版本，
          // 免得 `@` 路径候选的索引被反复重建（评审 r2 P3-2）。
          if (nextKind !== existing.entry.kind) modelVersion += 1;
          existing.entry = {
            ...existing.entry,
            kind: nextKind,
            lazy: change.lazy === true,
          };
          existing.lazy = change.lazy === true;
          continue; // 树不展示 size/mtime，modified 无视觉变化
        }
        const node: Node = {
          entry: {
            path: change.path,
            kind: change.entry_kind ?? "file",
            size: 0,
            mtime_ms: null,
            lazy: change.lazy === true,
          },
          children: change.entry_kind === "dir" ? new Map() : null,
          lazy: change.lazy === true,
        };
        nodes.set(change.path, node);
        modelVersion += 1;
        parent.children?.set(name, node);
        // 父目录已展开才插 DOM；折叠的等用户展开时从模型渲染
        if (parentPath === "" || expanded.has(parentPath)) {
          const ul =
            parentPath === ""
              ? rootEl.querySelector<HTMLUListElement>(".ft-root-list")
              : parent.childrenUl;
          if (ul && !ul.hidden) mountNode(node, ul);
        }
      }
      // 补跟随（评审 r1 P2-1）：前台路径打开时还不在模型里（新建后立即打开、另存为、拖拽移动到折叠
      // 目录，watcher 回响晚到），这一批把它（或它的祖先）加进了模型 ⇒ 现在补一次跟随。已落地过的
      // 不再重复（startFollow 自己判）。
      const target = activePath;
      if (target !== undefined && target !== followedPath && target !== followingPath && nodes.has(target)) {
        const added = sorted.some(
          (c) => c.kind !== "deleted" && (c.path === target || target.startsWith(c.path + "/")),
        );
        if (added) startFollow(target);
      }
    },

    showEmpty(notice) {
      // 空态整块替换掉整棵树，入口随之从 DOM 消失——「未装载 vault（含启动恢复进行中）
      // 时无列表入口」这条口径就落在这一句上（entryEl 一并置空，命令据此无操作）。
      // 换代（M555）：树上已经没有展示中的模型了，在途惰性取数的迟到结果不许再往模型里合并
      // ——与 `setVault` 同一道守卫，理由见 `fetchLazyChildren` 的世代守卫段。
      modelGeneration += 1;
      entryEl = undefined;
      emptyNotice = notice;
      editing = null;
      pendingMove = undefined;
      dragSource = undefined;
      clearDropTarget();
      revealSeq += 1;
      clearRevealed();
      followedPath = undefined;
      followingPath = undefined;
      activePath = undefined;
      treeClick = undefined;
      followSeq += 1;
      menuRevealSeq += 1;
      const empty = document.createElement("div");
      empty.className = "ft-empty";
      if (notice) {
        const p = document.createElement("p");
        p.className = "ft-notice";
        p.textContent = notice;
        empty.append(p);
      }
      const hint = document.createElement("p");
      hint.className = "ft-hint";
      hint.textContent = t("D5");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ft-open-btn";
      btn.textContent = t("D6");
      btn.addEventListener("click", () => cb.onOpenVault());
      empty.append(hint, btn);
      mount.replaceChildren(empty);
    },
  };

  // 语言切换后重写长驻文本（design §5.2 的不变量）：树头部入口的 title / aria-label 是
  // 装载时写死的，空态（含「正在恢复上次打开的 vault……」）也是整块建出来的——两条都要能
  // 在运行期重跑。`setVault` / `showEmpty` 分别在装载与切空态时覆盖这两个写入点。
  onRelabel(() => {
    if (entryEl !== undefined) {
      entryEl.title = vaultEntryLabel(vaultName);
      entryEl.setAttribute("aria-label", vaultEntryLabel(vaultName));
    }
    if (emptyNotice !== undefined) tree.showEmpty(emptyNotice);
  });

  return tree;
}
