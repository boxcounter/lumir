// wikilink 与 Markdown 链接：解析缓存、跟随、一键创建（语义全部经 invoke 取 Rust link_graph 结果）。
//
// M151 从 main.ts 抽出（M127 的拆分判据「main.ts 收敛为装配层」的续作）。模块边界：
//   - 解析缓存的四个状态（resolveCache / pendingResolve / failedResolve / resolveEpoch）是本模块
//     私有状态，装配侧不持有副本，只能经 invalidate()（from 变了 / watch 增量 / 创建后）与
//     resetForVault()（换 vault）让它整批失效；
//   - 链接判定与五条跟随链路（wikilink / 外链 / 相对路径 md / vault 内资产 / 纯锚点）都在这里，
//     键盘路径（followAt）与鼠标路径（普通点击 / ⌘-点击，构造时就地挂监听）共用同一份判定与跟随；
//   - 装配侧只注入三样它才知道的事实：编辑器句柄（活读前台会话 + 重建装饰）、打开文档的落点
//     （main 的 openFile：含模式裁决、保存链路登记与标签意图）、人话提示出口。

import { Transaction } from "@codemirror/state";
import type { EditorSelection, Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { logEvent } from "./diagnostics";
import { errorText, t } from "./copy";
import type { ToastTone } from "./toast-stack";
import type { EditorHandle } from "./editor";
import {
  errorMessage,
  isCommandError,
  linkGraphResolve,
  linkOpenPath,
  linkResolveNote,
  openExternalUrl,
  wikilinkCreate,
} from "./ipc";
import { imageRefAt, literalLinkAt, standardLinkAt } from "./preview/links";
import { openImageAt } from "./preview/image-activation";
import { pointerClickOutcome } from "./pointer-gesture";
import { focusPreservingReadingPosition } from "./scroll-position-view";
import type { LinkMenuHandle, LinkMenuRect, LinkOpenKind } from "./link-menu";
import { findWikilinkSpans } from "./preview/wikilinks";
import { completeFootnoteIndex, footnoteRefSnippet, footnoteSiteAt, footnoteTargets } from "./preview/footnotes";
import type { FootnoteSite } from "./preview/footnotes";
import type { WikilinkResolver } from "./preview/livePreview";
import { openKind } from "./tree";
import type { OpenKind } from "./tree";
import type { LinkResolveResult } from "./bindings/LinkResolveResult";

export interface LinkFollowDeps {
  editor: EditorHandle;
  /** 打开文档（main 的 openFile：模式裁决、保存链路登记与标签落点都在那边）。
   *  `intent` 由手势决定（change unify-document-navigation-dec06）：普通主键点击 = "current"
   *  （当前标签换文档，dirty 时由装配层退回新标签）；⌘-点击 / ⌘⏎ = "new"。 */
  openFile: (path: string, kind: OpenKind, intent: "current" | "new") => Promise<void>;
  /** 人话提示出口（装配层注入）。 */
  toast: (
    text: string,
    actions?: Array<{ label: string; run(): void }>,
    sticky?: boolean,
    tone?: ToastTone,
  ) => void;
  /** 把链接跟随的指针监听挂到**每个 pane** 的视图上（M317 tasks 2.3）：双 pane 下左右两栏
   *  各自可跟随链接——构造期只挂单例视图的写法会让非 root pane 的点击完全失效。装配层保证
   *  现存与将来新建的 pane 都挂上（缺省时退回挂当期视图，等价单 pane 旧行为）。 */
  eachView?(attach: (view: EditorView) => void): void;
  /** 点击落在某 pane 时先把它置为**活跃 pane**（M317 tasks 2.3）：鼠标事件早于 focusin，
   *  不先翻活跃指针，`resolveBase()` 解析到的会是别的 pane 的前台文档（Emacs 里点选窗口
   *  即选中该窗口）。缺省时无操作。 */
  activateView?(view: EditorView): void;
  /** 链接菜单（change align-link-activation-dec11；装配层创建，harness 面板共用同一个实例）。 */
  linkMenu: LinkMenuHandle;
}

export interface LinkFollowHandle {
  /** editor.setWikilinkResolver 要的那份解析器（vault 打开后由装配侧注入）。 */
  resolver: WikilinkResolver;
  /** 解析状态整批失效（from 变更 / watch 增量 / 一键创建后共用）。 */
  invalidate(): void;
  /** vault 换代：世代号自增（在途 resolve 回调据此丢弃旧 vault 的迟到响应）+ 整批失效。 */
  resetForVault(): void;
  /** 跟随给定位置（光标 / 选区 head / 点击坐标换算的位置）上的链接；不在链接上无操作。 */
  followAt(pos: number): void;
  /** 命令 link.actions 的命中判定：位置上是外链 / vault 内资产（↗︎ 类）吗？不是则命令不消费事件。 */
  hasMenuAt(pos: number): boolean;
  /** 命令 link.actions：对位置上的 ↗︎ 类链接弹出链接菜单；返回是否弹出。 */
  menuAt(pos: number): boolean;
  /** 快照遮罩（表格全屏，只读面）里的链接激活（change align-snapshot-link-activation-dec11，ADR 0010）：
   *  位置是克隆时由 `view.posAtDOM` 记下的源文档位置，判定与跟随复用本模块的同一份 `linkTargetAt` /
   *  `followLink`，快照侧不再分类。返回该位置上是否有可激活的链接。 */
  activateSnapshotLink(request: SnapshotLinkRequest): boolean;
}

export interface SnapshotLinkRequest {
  /** 快照所属的源视图（遮罩下方那个标签的编辑器）。 */
  view: EditorView;
  /** 克隆时记下的源文档位置。 */
  pos: number;
  /** primary = 普通点击 / Enter；direct = ⌘-点击 / ⌘⏎；alt = ⌥⏎（链接菜单命令：只有 ↗︎ 类弹菜单，其余类别不消费）。 */
  gesture: "primary" | "direct" | "alt";
  /** 被激活的克隆元素：链接菜单的锚点与焦点归还处。 */
  anchorEl: HTMLElement;
  /** 遮罩的可视区（视口坐标）：菜单钳制在其内。 */
  bounds(): LinkMenuRect;
  /** 应用内笔记跟随前先收起遮罩（遮罩既有的同一个关闭实现）。 */
  closeOverlay(): void;
}

export function createLinkFollow(deps: LinkFollowDeps): LinkFollowHandle {
  const { editor, openFile, toast } = deps;

  /**
   * wikilink resolve 的 from 基准：**活读前台会话**，不另存一份副本。
   *
   * 为什么不是模块级变量（M149 排查出的一处真 bug）：那份副本与会话里的路径是同语义的
   * 两处真源，装载时序上只要晚半步就会整批出错——装饰层在**装载事务的 dispatch 里**就问
   * resolver，此时 `from` 若还是 undefined，`resolve()` 连在途解析都不发起（见下面 resolve
   * 的第一个分支），这一批 wikilink 会全部停在 pending 且永不自动重来（视觉场景
   * `wikilink.spec.ts` 的 `.cm-lp-wikilink-resolved` 找不到就是这个原因）。
   * 会话的 path 在装载之前就已就位（reloadSession 的第一件事），活读它没有这个时间窗。
   */
  function resolveBase(): string | undefined {
    const session = editor.activeSession();
    // vault 外只读会话不提供解析基准（change quick-open-file-oct23 的 spec：外部文档里的
    // 链接 MUST NOT 被解析）：`from` 是 vault 相对路径，绝对路径送进后端只会得到一个
    // 「不在 vault 内」的失败，白白多一次 IPC。
    if (session.external === true) return undefined;
    return session.mode === "md" ? session.path : undefined;
  }
  /** 解析结果缓存：键 = `${from}\n${raw}`。watch 增量 / 切文件 / 创建后整批失效。 */
  const resolveCache = new Map<string, LinkResolveResult>();
  const pendingResolve = new Set<string>();
  /** 业务错误降级集合：resolve 失败的键（与 resolveCache 同生命周期，随其整批失效）。 */
  const failedResolve = new Set<string>();
  /** vault 世代号：resetForVault 自增，在途 resolve 回调据此丢弃旧 vault 的迟到响应。 */
  let resolveEpoch = 0;

  /** 解析失败分类：仅命令缺失 / 无后端（非 CommandError 信封）才整体降级。 */
  function handleResolveFailure(key: string, epoch: number, e: unknown): void {
    if (epoch !== resolveEpoch) return; // 旧 vault 的迟到响应，直接丢弃
    if (isCommandError(e)) {
      // 业务错误（路径逃逸 / 目标不存在 / vault_not_open 等）：只降级该链接——
      // 保持中性 pending 视觉，不拖垮其余链接的语义渲染；显式点击走
      // followWikilink 的 catch 弹人话提示，此处被动渲染不打扰。
      failedResolve.add(key);
      editor.refreshPreview();
    } else {
      // invoke 层失败（命令未注册 / 无 Tauri 后端，如纯浏览器预览桩）：整体降级
      editor.setWikilinkResolver(null);
    }
  }

  const wikilinkResolver: WikilinkResolver = {
    resolve(raw: string): LinkResolveResult | undefined {
      const from = resolveBase();
      if (from === undefined) return undefined;
      const key = `${from}\n${raw}`;
      const hit = resolveCache.get(key);
      if (hit) return hit;
      if (failedResolve.has(key)) return undefined; // 该链接已知失败，保持中性渲染
      if (!pendingResolve.has(key)) {
        pendingResolve.add(key);
        const epoch = resolveEpoch;
        linkGraphResolve(from, raw).then(
          (r) => {
            if (epoch !== resolveEpoch) return;
            resolveCache.set(key, r);
            editor.refreshPreview();
          },
          (e) => handleResolveFailure(key, epoch, e),
        ).finally(() => pendingResolve.delete(key));
      }
      return undefined;
    },
  };

  /** 解析状态整批失效（from 变更 / watch 增量 / 一键创建后共用）。 */
  function invalidate(): void {
    resolveCache.clear();
    failedResolve.clear();
    // 在途标记一并清：被 epoch 丢弃的迟到响应不会重触发解析，不清会让同 key
    // 链接卡在中性渲染；在途 promise 的 finally delete 对已清集合是 no-op。
    pendingResolve.clear();
  }

  /** vault 换代（原 main 里成对的两句 `resolveEpoch += 1; invalidateResolve()`）：
   *  世代号与整批失效必须同时发生——只清缓存不换世代，旧 vault 的迟到响应会把结果写进
   *  新 vault 的缓存（世代号就是为这条丢的）。 */
  function resetForVault(): void {
    resolveEpoch += 1;
    invalidate();
  }

  /** 激活 wikilink：普通点击 = 当前标签，⌘-点击 / ⌘⏎ = 新标签（intent 由手势决定）。 */
  async function followWikilink(raw: string, intent: "current" | "new"): Promise<void> {
    const from = resolveBase();
    if (from === undefined) return;
    let result = resolveCache.get(`${from}\n${raw}`);
    if (!result) {
      try {
        result = await linkGraphResolve(from, raw);
        resolveCache.set(`${from}\n${raw}`, result);
      } catch (e) {
        toast(errorText(e), [], false, "error");
        return;
      }
    }
    switch (result.status) {
      case "resolved":
      case "ambiguous": {
        const path = result.path;
        if (path === null) return;
        await openFile(path, openKind(path), intent);
        // spec §4.2：锚点找到定位标题行；缺失时打开文件并提示，不静默停在顶部
        if (result.anchor.status === "found" && result.anchor.line !== null) {
          editor.revealLine(result.anchor.line);
        } else if (result.anchor.status === "missing") {
          toast(t("D20", { heading: result.anchor.heading ?? "" }));
        }
        break;
      }
      case "unresolved":
        // spec §4.3：unresolved 不是错误；§4.4：提供一键创建入口
        toast(t("D21", { raw }), [{
          label: t("D39"),
          run: () => void createForWikilink(from, raw, intent),
        }]);
        break;
      case "unsupported":
        toast(t("D35", { raw }));
        break;
    }
  }

  async function createForWikilink(
    from: string,
    raw: string,
    intent: "current" | "new",
  ): Promise<void> {
    try {
      const { created } = await wikilinkCreate(from, raw);
      invalidate();
      editor.refreshPreview(); // 创建成功后链接转为正常态（spec §4.4）
      await openFile(created, "md", intent);
      toast(t("D22", { path: created }), [], false, "success");
    } catch (e) {
      // 目标已存在 = 索引过期（spec §4.4）：清缓存重解析而非覆盖
      invalidate();
      editor.refreshPreview();
      toast(errorText(e), [], false, "error");
    }
  }

  /** 光标/点击处的非 embed wikilink span（span 定位是前端唯一持有的词法逻辑）。
   *  `view` 由调用方给：鼠标路径给**被点那个 pane** 的视图（事件早于活跃指针翻转），
   *  键盘路径给活跃 pane 的视图。 */
  function wikilinkAt(pos: number, view: EditorView): string | null {
    const text = view.state.doc.toString();
    for (const span of findWikilinkSpans(text)) {
      if (!span.embed && pos >= span.from && pos < span.to) {
        return text.slice(span.from, span.to);
      }
    }
    return null;
  }

  /**
   * 光标/点击处的链接（M144 起外链，M145 扩到全形态，M272 扩到字面 URL）：wikilink、
   * 标准 Markdown 链接，或裸 URL / 链接定义行的 URL / 角括号自动链接。
   *
   * wikilink 优先且路径逐字未动：`[[x]]` 的内层在语法树里也是一个没有 `(target)` 的 `Link`
   * 节点，标准链接判定天然不命中它，两者不会互相抢；顺序写死仍是有意的——wikilink 的
   * 语义只有 Rust link_graph 一份，先问它。第三段（字面 URL）与标准链接互斥：
   * `literalLinkAt` 只认祖先链里没有标准链接（`]` 后紧跟 `(target)` 的 `Link`）/ `Image` 的 `URL` 节点——无
   * `(target)` 的方括号文本也是 `Link`，里面的裸 URL 与角括号自动链接照常入选（change fix-emphasis-nested-inline-dec12
   * 放开角括号、fix-bracket-bare-url-link-dec12 放开裸 URL；wikilink 区间内的除外）。
   *
   * 判定次序：wikilink → 标准链接 → 字面 URL（前一条命中即返回，三条互不重叠）。
   *
   * vault 上下文（打开中的 md 文件）是 vault 内跳转类链接的前提：`[x](note.md)` 与
   * `[x](./doc.pdf)` 的解析基准就是当前文件，没有它就不算可激活的链接。外链与纯锚点
   * 不受此限（前者不需要 vault，后者就在这份文档里）。
   *
   * 键盘路径（选区 head）与鼠标路径（点击坐标）共用本判定，跟随逻辑只有一份。
   */
  /** ↗︎ 类（外链 / 资产）带上菜单要用的源码位置：显示文本区间决定锚点，editAt 是「编辑链接」
   *  落光标的位置（目标源码区间内）。位置由 links.ts 的同一次判定给出，不在这里另算一遍。 */
  interface MenuSource {
    labelFrom: number;
    labelTo: number;
    editAt: number;
  }
  type LinkTarget =
    | { kind: "wikilink"; raw: string }
    | { kind: "external"; url: string; menu: MenuSource }
    | { kind: "note"; target: string }
    | { kind: "asset"; target: string; menu: MenuSource }
    | { kind: "anchor" }
    | FootnoteTarget;

  /** 脚注（change add-gfm-footnotes-dec19，keymap-commands「链接跟随的脚注分支」）：判定只经适配模块（./preview/footnotes），
   *  这里不认节点名、不另写识别。`targets` 是跳转去处——引用点 = 它的定义，定义标签 = 全部匹配引用（文档序）；为空即无操作。
   *  文档内跳转不需要解析基准，vault 外只读文档同样可用。 */
  interface FootnoteTarget {
    kind: "footnote";
    view: EditorView;
    site: FootnoteSite;
    targets: readonly FootnoteSite[];
  }

  function footnoteTargetAt(pos: number, view: EditorView): FootnoteTarget | null {
    const site = footnoteSiteAt(view.state, pos);
    if (site === null) return null;
    // 只有落在脚注上才补齐全文索引（一次性用户动作，长文档视口外的定义也能命中）。
    const targets = footnoteTargets(completeFootnoteIndex(view.state), site);
    return targets.length === 0 ? null : { kind: "footnote", view, site, targets };
  }

  /** 多引用定义标签的普通点击（与只读面焦点所在时的 Enter）弹引用列表；其余手势与引用点直达。 */
  function footnoteListsRefs(target: LinkTarget): target is FootnoteTarget {
    return target.kind === "footnote" && target.site.kind === "def" && target.targets.length >= 2;
  }

  /** 最近一次「引用 → 定义」跳转的出发位置（只在内存；文档改动、换会话、选区离开落点即失效）。 */
  let lastFootnoteJump: { view: EditorView; doc: Text; session: object; def: number; landing: number; origin: number } | null = null;

  /** 一次只改选区的事务：不改文档、不进撤销栈、不写文档访问历史、不落 link_open（跳转不是「打开」）。 */
  function jumpFootnote(view: EditorView, from: FootnoteSite, dest: FootnoteSite): void {
    const at = Math.min(dest.landing, view.state.doc.length);
    view.dispatch({
      selection: { anchor: at },
      effects: EditorView.scrollIntoView(at, { y: "center" }),
      annotations: Transaction.addToHistory.of(false),
      userEvent: "select.footnote",
    });
    lastFootnoteJump =
      from.kind === "ref"
        ? { view, doc: view.state.doc, session: editor.activeSession(), def: dest.from, landing: at, origin: from.from }
        : null;
  }

  /** 引用列表的初始焦点：刚从某处引用跳到这条定义（同一视图、文档未改、未换标签、按下前选区仍在落点）时是出发项，否则第一项。 */
  function footnoteListInitial(view: EditorView, target: FootnoteTarget, before: EditorSelection): number {
    const last = lastFootnoteJump;
    if (last === null || last.view !== view || last.doc !== view.state.doc || last.session !== editor.activeSession()) return 0;
    if (last.def !== target.site.from || !before.main.empty || before.main.head !== last.landing) return 0;
    const i = target.targets.findIndex((ref) => ref.from === last.origin);
    return i < 0 ? 0 : i;
  }

  function openFootnoteList(view: EditorView, target: FootnoteTarget, before: EditorSelection): void {
    const doc = view.state.doc;
    const box = view.coordsAtPos(target.site.from, 1);
    const host = view.dom.getBoundingClientRect();
    const anchor = box === null ? { left: host.left, top: host.top, bottom: host.top } : { left: box.left, top: box.top, bottom: box.bottom };
    const win = view.dom.ownerDocument.defaultView;
    deps.linkMenu.open({
      key: menuKeyOf(view, target),
      list: {
        items: target.targets.map((ref) => ({
          label: footnoteRefSnippet(doc, ref),
          hint: t("D1371", { line: String(doc.lineAt(ref.from).number) }),
          // 菜单开着期间文档被改动：位置已过期，MUST NOT 跳（与链接菜单「同一个」判据同一份文档身份），只按阅读位置交还焦点。
          // 跳转时先放下新选区再聚焦：编辑器此刻失焦，CM 不写 DOM 选区，聚焦后写进去的就是目标处的选区，
          // WebKit 不会为揭示旧光标拽动视口（REVIEW.md「浮层 / 菜单关闭后交还焦点」条）。
          run: () => {
            if (view.state.doc !== doc) {
              focusPreservingReadingPosition(view);
              return;
            }
            jumpFootnote(view, target.site, ref);
            view.focus();
          },
        })),
        initial: footnoteListInitial(view, target, before),
      },
      target: "",
      openKind: "browser",
      anchor,
      currentAnchor: () => {
        const now = view.coordsAtPos(target.site.from, 1);
        return now === null ? null : { left: now.left, top: now.top, bottom: now.bottom };
      },
      bounds: () => {
        const r = view.scrollDOM.getBoundingClientRect();
        return {
          left: Math.max(r.left, 0),
          top: Math.max(r.top, 0),
          right: Math.min(r.right, win?.innerWidth ?? r.right),
          bottom: Math.min(r.bottom, win?.innerHeight ?? r.bottom),
        };
      },
      open: () => {},
      restoreFocus: () => focusPreservingReadingPosition(view),
    });
  }

  function linkTargetAt(pos: number, view: EditorView = editor.view): LinkTarget | null {
    const raw = wikilinkAt(pos, view);
    if (raw !== null) {
      return resolveBase() === undefined ? null : { kind: "wikilink", raw };
    }
    // 脚注先于标准链接判（脚注扩展已先于标准链接认领 `[^label]`，两者区间不重叠；顺序只为读起来与解析一致）。
    const footnote = footnoteTargetAt(pos, view);
    if (footnote !== null) return footnote;
    const link = standardLinkAt(view.state, pos);
    if (link === null) {
      // 第三段查询（M272）：字面 URL（裸 URL / 链接定义行的 URL / 角括号自动链接）。
      // 这一类只产出外链——白名单外的 scheme 与无 scheme 的字面（`www.` / 裸邮箱）在
      // links.ts 的查询阶段就返回 null，与渲染层的「保持原文」自洽。键盘路径（⌘⏎）与
      // 鼠标路径（⌘-Click）共用本次判定，两条路径因此同时覆盖新形态。
      const literal = literalLinkAt(view.state, pos);
      return literal === null
        ? null
        : {
            kind: "external",
            url: literal.form.url,
            menu: { labelFrom: literal.from, labelTo: literal.to, editAt: literal.to },
          };
    }
    // 空显示文本的链接（`[](url)`）没有可见文字：锚点退到整条链接的起点。
    const menu: MenuSource = {
      labelFrom: link.labelFrom < link.labelTo ? link.labelFrom : link.from,
      labelTo: link.labelFrom < link.labelTo ? link.labelTo : link.from,
      editAt: link.urlTo,
    };
    switch (link.form.kind) {
      case "external":
        return { kind: "external", url: link.form.url, menu };
      case "internal":
        return resolveBase() === undefined ? null : { kind: "note", target: link.form.target };
      case "asset":
        return resolveBase() === undefined ? null : { kind: "asset", target: link.form.target, menu };
      case "anchor":
        return { kind: "anchor" };
      case "blocked":
        // 白名单外 scheme 不装饰也不激活（渲染层同样保持原文）。这里显式记一条诊断：
        // 「按了 ⌘⏎ 没反应」是 dogfood 里最难归因的一类反馈，日志要能回答它是被拒的。
        logEvent("link_open", { category: "blocked-scheme", outcome: "rejected" });
        return null;
    }
  }

  /** 鼠标点击的目标判定：posAtCoords 在渲染态链接的右缘可能返回 span 末尾（落在链接外），
   *  而事件目标本身仍在 `.cm-lp-link` / `.cm-lp-wikilink` / 尾标里。此时向左退一位再判一次，
   *  避免「点链接最右侧不生效」；事件目标不在链接装饰里时（点链接右侧的普通文本）不退化。 */
  function clickTargetAt(
    pos: number | null,
    view: EditorView,
    target: EventTarget | null,
  ): LinkTarget | null {
    if (pos === null) return null;
    const direct = linkTargetAt(pos, view);
    if (direct !== null) return direct;
    if (pos <= 0) return null;
    const node = target instanceof Node ? target : null;
    const el = node instanceof Element ? node : node?.parentElement ?? null;
    if (el?.closest(".cm-lp-wikilink, .cm-lp-link, .cm-lp-link-mark") == null) return null;
    return linkTargetAt(pos - 1, view);
  }

  /** 跟随链接：应用内跳转（wikilink / 相对路径 md）与交系统默认应用（外链 / vault 内资产）
   *  各走各的链路，纯锚点只给提示（M145：不做文档内滚动跳转）。`intent` 只影响应用内笔记：
   *  普通点击 "current"、⌘-点击 / ⌘⏎ "new"；外链 / 资产 / 锚点忽略它。 */
  function followLink(target: LinkTarget, intent: "current" | "new"): void {
    switch (target.kind) {
      case "wikilink":
        void followWikilink(target.raw, intent);
        break;
      case "external":
        void openExternalLink(target.url);
        break;
      case "note":
        void followNoteLink(target.target, intent);
        break;
      case "asset":
        void openVaultAsset(target.target);
        break;
      case "anchor":
        logEvent("link_open", { category: "anchor", outcome: "unsupported" });
        toast(t("D82"));
        break;
      case "footnote":
        // 直达：引用点 → 定义；定义标签 → 第一处引用（多引用时的普通点击在 bindClick 里改走引用列表）。
        jumpFootnote(target.view, target.site, target.targets[0]);
        break;
    }
  }

  /** 外链交给系统默认应用打开（Rust 侧校验 scheme）；失败给人话提示。 */
  async function openExternalLink(url: string): Promise<void> {
    try {
      await openExternalUrl(url);
    } catch (e) {
      toast(errorText(e), [], false, "error");
    }
  }

  /**
   * 跟随相对路径 md 链接 `[x](note.md)`（M145）：解析交 Rust（`link_resolve_note`——
   * 相对当前文件所在目录的路径语义，与 wikilink 的名称匹配不同源），命中的文件走
   * 与 wikilink 同一条 `openFile` 打开链路，因此应用内只存在一套「打开一篇笔记」。
   *
   * 解析不到只提示、不创建文件：一键创建是 wikilink 的显式动作（spec §4.4），
   * 相对路径链接不继承它——作者写错路径时，凭空多出一个文件和只给一句提示相比，
   * 后者才是他要的。
   */
  async function followNoteLink(target: string, intent: "current" | "new"): Promise<void> {
    const from = resolveBase();
    if (from === undefined) return;
    try {
      const path = await linkResolveNote(from, target);
      if (path === null) {
        logEvent("link_open", { category: "internal-md", outcome: "unresolved" });
        toast(t("D81", { raw: target }));
        return;
      }
      logEvent("link_open", { category: "internal-md", outcome: "opened" });
      await openFile(path, openKind(path), intent);
    } catch (e) {
      toast(errorText(e), [], false, "error");
    }
  }

  /** 打开 vault 内的非 md 文件 / 目录 `[x](./doc.pdf)`：交系统默认应用。目标必须落在
   *  vault 内（Rust 侧前缀校验），落不进去 / 不存在时透传它的人话错误。 */
  async function openVaultAsset(target: string): Promise<void> {
    const from = resolveBase();
    if (from === undefined) return;
    try {
      await linkOpenPath(from, target);
    } catch (e) {
      toast(errorText(e), [], false, "error");
    }
  }

  /** 键位路径（⌘⏎ / link.follow）：判定 + 跟随。change unify-document-navigation-dec06 起
   *  与 ⌘-点击同义——应用内笔记打开到**新标签**（不再让键盘与鼠标落点相反）；外链 / 资产 /
   *  锚点的语义不变。
   *
   *  图片（change add-image-reveal-and-cmd-enter-dec12，Alex 2026-12-12 采纳）：光标处不是链接、而是一条已渲染出终态
   *  `<img>` 的图片引用（起点或内部）时打开它的大图——与单击同一个查看句柄、同一图像源（openImageAt）。次序是
   *  **链接先于图片**：套在链接里的图片在 linkTargetAt 里就判到外层链接（links.ts 的 linkOfNode 不在图片节点处停），
   *  键鼠一致取外层链接。都不是则无操作（不假装有反馈）。 */
  function followAt(pos: number): void {
    const target = linkTargetAt(pos);
    if (target !== null) {
      followLink(target, "new");
      return;
    }
    const image = imageRefAt(editor.view.state, pos);
    if (image !== null) openImageAt(editor.view, image);
  }

  // ── 链接菜单（change align-link-activation-dec11；ADR 0010 裁决点 1）──────────────────
  // ↗︎ 类（外链 / vault 内资产）的主动作。菜单本体在 src/link-menu.ts；这里只负责**编辑面**的
  // 三件事：判定哪些目标进菜单（与 followLink 同一份 linkTargetAt，不另分类）、给菜单锚点与
  // 面的可视区、把三个菜单项接到编辑面的动作上（打开 = 同一条 followLink；编辑 = 光标进目标源码）。
  type MenuLinkTarget = Extract<LinkTarget, { kind: "external" | "asset" }>;
  function menuTargetOf(target: LinkTarget | null): MenuLinkTarget | null {
    return target !== null && (target.kind === "external" || target.kind === "asset") ? target : null;
  }

  function openLinkMenuFor(view: EditorView, target: MenuLinkTarget, clickPos?: number): void {
    const { menu } = target;
    // 锚点 = 渲染态链接的第一个字形盒；链接折行且点在后续行时，锚到被点的那一行（菜单不盖住被点处）。
    const measure = (): { left: number; top: number; bottom: number } | null => {
      let box = view.coordsAtPos(menu.labelFrom, 1);
      if (clickPos !== undefined) {
        const clicked = view.coordsAtPos(clickPos);
        if (clicked !== null && (box === null || clicked.top >= box.bottom - 1)) box = clicked;
      }
      return box === null ? null : { left: box.left, top: box.top, bottom: box.bottom };
    };
    const host = view.dom.getBoundingClientRect();
    const anchor = measure() ?? { left: host.left, top: host.top, bottom: host.top };
    const win = view.dom.ownerDocument.defaultView;
    const editable = editor.activeSession().editable === true;
    deps.linkMenu.open({
      key: menuKeyOf(view, target),
      target: target.kind === "external" ? target.url : target.target,
      openKind: openKindOf(target),
      anchor: { left: anchor.left, top: anchor.top, bottom: anchor.bottom },
      currentAnchor: measure,
      // 面 = 该 pane 的滚动区，再与窗口求交：菜单整体钳制在可视区内。
      bounds: () => {
        const r = view.scrollDOM.getBoundingClientRect();
        return {
          left: Math.max(r.left, 0),
          top: Math.max(r.top, 0),
          right: Math.min(r.right, win?.innerWidth ?? r.right),
          bottom: Math.min(r.bottom, win?.innerHeight ?? r.bottom),
        };
      },
      open: () => followLink(target, "new"),
      edit: editable
        ? () => {
            const at = Math.min(target.menu.editAt, view.state.doc.length);
            view.dispatch({ selection: { anchor: at }, scrollIntoView: true });
          }
        : undefined,
      // 主动关闭后焦点回编辑器（选区由按下前恢复，菜单从不改选区）。**交还焦点走
      // focusPreservingReadingPosition，MUST NOT 写成裸 view.focus()**（M280）：点击前光标在视口之外时，
      // 裸 focus 会让引擎把视口拽回旧光标处（Alex 真机缺陷：复制链接 / 再点链接后视口跳到另一段）。
      restoreFocus: () => focusPreservingReadingPosition(view),
    });
  }

  /** 对象身份 → 序号（弱引用：视图 / 文档被回收后条目自动消失）。key 是字符串，身份靠序号编进去。 */
  const identityIds = new WeakMap<object, number>();
  let nextIdentityId = 0;
  function identityOf(owner: object): number {
    let id = identityIds.get(owner);
    if (id === undefined) {
      id = nextIdentityId++;
      identityIds.set(owner, id);
    }
    return id;
  }

  /** 菜单的链接身份：所在编辑视图 + 文档引用（`state.doc` 的对象身份）+ 类别 + 显示文本区间，**四项全同**才算同一个链接
   *  （change fix-link-menu-identity-and-registry-gaps-dec12）。只用「类别 + 区间」时，两个 pane 里同区间的链接、或菜单开着
   *  期间文档被改动（外部重载 / agent 写入 / 程序化改动）后落在原区间上的另一条链接，都被判成「同一个」，再点只关菜单不弹新菜单。
   *  文档是不可变值：任何改动都换新的 `state.doc`，选区 / 滚动等非文档状态变化不换，所以「菜单开着、文档没动、再点同一条」仍是同一个。 */
  function menuKeyOf(view: EditorView, target: MenuLinkTarget | FootnoteTarget): string {
    const [from, to] = target.kind === "footnote" ? [target.site.from, target.site.to] : [target.menu.labelFrom, target.menu.labelTo];
    return [identityOf(view), identityOf(view.state.doc), target.kind, from, to].join(":");
  }

  function openKindOf(target: MenuLinkTarget): LinkOpenKind {
    if (target.kind === "asset") return "default-app";
    return /^mailto:/i.test(target.url) ? "mail" : "browser";
  }

  function hasMenuAt(pos: number): boolean {
    return menuTargetOf(linkTargetAt(pos)) !== null;
  }

  function menuAt(pos: number): boolean {
    const target = menuTargetOf(linkTargetAt(pos));
    if (target === null) return false;
    openLinkMenuFor(editor.view, target);
    return true;
  }

  // ── 快照遮罩里的链接（change align-snapshot-link-activation-dec11）──────────────────────
  // 快照是只读面，所在标签是它下面的编辑器标签：手势与编辑器同义（ADR 0010 第 3 条），差异只有两处面的
  // 结构事实——没有可编辑落点（菜单没有「编辑链接」项）、应用内跳转要先收起盖在标签上的遮罩。
  function activateSnapshotLink(request: SnapshotLinkRequest): boolean {
    const { view, pos, gesture, anchorEl } = request;
    deps.activateView?.(view);
    const target = linkTargetAt(pos, view);
    if (target === null) return false;
    // ⌥⏎ 只对 ↗︎ 类（外链 / vault 内资产）弹链接菜单，其余类别不消费：先于「应用内跳转先收遮罩」判，遮罩保持原样。
    if (gesture === "alt" && menuTargetOf(target) === null) return false;
    // 脚注是文档内跳转，落点在遮罩下面的编辑器里：同样先收遮罩，再直达（快照里没有引用列表的锚点）。
    const internal = target.kind === "wikilink" || target.kind === "note" || target.kind === "footnote";
    if (internal) request.closeOverlay();
    if (gesture === "direct") {
      followLink(target, "new");
      return true;
    }
    const menuTarget = menuTargetOf(target);
    if (menuTarget === null) {
      followLink(target, "current");
      return true;
    }
    const rectOf = (): { left: number; top: number; bottom: number } | null => {
      if (!anchorEl.isConnected) return null;
      const r = anchorEl.getClientRects()[0];
      return r === undefined ? null : { left: r.left, top: r.top, bottom: r.bottom };
    };
    const anchor = rectOf() ?? { left: 0, top: 0, bottom: 0 };
    deps.linkMenu.open({
      target: menuTarget.kind === "external" ? menuTarget.url : menuTarget.target,
      openKind: openKindOf(menuTarget),
      anchor,
      currentAnchor: rectOf,
      bounds: request.bounds,
      open: () => followLink(menuTarget, "new"),
      // 只读面：没有「编辑链接」项。主动关闭后焦点回被激活的克隆元素（遮罩的 host 负责判它还在不在）。
      restoreFocus: () => anchorEl.focus({ preventScroll: true }),
    });
    return true;
  }

  // 点击跟随（change unify-document-navigation-dec06；change align-link-activation-dec11 起按
  // 类别分派，ADR 0010）：普通点击在 mouseup 执行该类别的**主动作**——应用内笔记落到当前标签、
  // 纯锚点给提示、外链 / vault 内资产弹链接菜单（不打开、不放光标、不显露源码）；
  //（按下不导航，widget 的按压进入源码 / 原生拖选照旧可达），⌘-点击在 mousedown 立即直达
  // （应用内笔记新标签、外链 / 资产直接打开）。Ctrl / Shift / Alt 的普通点击让回原生手势——⌃-Click 归 macOS 的系统级次级点击
  //（右键等价手势），不再被当作链接激活；键位表只管键盘，鼠标路径就地判定。
  // M144：鼠标路径同样覆盖外链——外链不需要 vault 上下文，故不再以 currentPath 提前返回。
  // M145：同一条路径覆盖全部可激活形态（应用内跳转类仍要求 vault 上下文，判定在 linkTargetAt）。
  // M272：字面 URL（裸 URL / 定义行 / 角括号自动链接）由同一判定自动获得 ⌘-Click。
  // M317 2.3：监听挂到**每个 pane** 的视图上（eachView 由装配层注入，现存与未来 pane 都挂）。
  // 判定与打开都取**被点 pane** 自己的视图：鼠标事件早于 focusin，若不按视图取值，非活跃 pane
  // 的点击会用活跃 pane 的 state 去算坐标 → 命中判定错位。同时先把该 pane 置为活跃 pane，
  // 让 `resolveBase()`（活读活跃 pane 前台文档）解析到被点的这一份。
  function bindClick(view: EditorView): void {
    // 普通点击在 **mouseup** 判定：mousedown 不导航，widget 的「按压进入源码」与原生拖选
    // 因此照旧可达（拖选不是新的鼠标编辑手势）；按下与抬起之间位移超过点击抖动即视为拖拽，
    // 不导航。目标取**按压瞬间**的判定——mousedown 的源码显露会重排文本，mouseup 重新
    // posAtCoords 可能落到链接外；click 事件在节点被替换后不一定派发，故不用 click 判定。
    // 导航后的 click 在 400ms 内被吞掉，避免它落到新文档的同坐标链接上。
    let pressed: {
      target: LinkTarget;
      x: number;
      y: number;
      session: ReturnType<typeof deps.editor.activeSession>;
      path: string | undefined;
      /** 按下前的选区：菜单 / 锚点两条「消费这次点击」的路径在抬起时把它恢复回去。 */
      selection: EditorSelection;
      /** 主动作：应用内笔记 / 纯锚点 "follow"，↗︎ 类 "menu"（pointerClickOutcome 原样带回）。 */
      action: "follow" | "menu";
      /** 按下时菜单正开着、且开的就是被点的这一个链接：这次点击是「关闭菜单」（切换语义），抬起时不再弹开。 */
      toggleClose: boolean;
    } | null = null;
    let suppressClickUntil = 0;
    // 任何一次新的按下 / 抬起 / 失焦都结束上一次指针手势：mouseup 落在编辑器外时 view.dom
    // 收不到它，过期记录若留着，下一次从外部按下再移回原链接处抬起会被当成同一次点击。
    const clearPressed = (): void => {
      pressed = null;
    };
    const win = view.dom.ownerDocument.defaultView;
    // 按下那一刻菜单开着的是哪一个链接：window 捕获段先于 link-menu 的 document 捕获监听（那个监听会把菜单
    // 被动关闭），所以只有在这里才读得到「按下之前菜单是不是开着」。
    let menuKeyAtDown: string | null = null;
    win?.addEventListener("mousedown", () => (menuKeyAtDown = deps.linkMenu.openKey()), true);
    win?.addEventListener("mousedown", clearPressed, true);
    win?.addEventListener("mouseup", clearPressed);
    win?.addEventListener("blur", clearPressed);
    // 按下后才按下的修饰键同样让手势作废（抬起时可能已经松开，不能只看 mouseup 的 flags）。
    win?.addEventListener(
      "keydown",
      (e) => {
        if (pressed === null) return;
        if (e.key === "Shift" || e.key === "Alt" || e.key === "Control" || e.key === "Meta") {
          pressed = null;
        }
      },
      true,
    );
    view.dom.addEventListener(
      "mousedown",
      (e) => {
        if (e.button !== 0) return;
        // 双击的第二下不再导航（第一下已经换过文档）。
        if (e.detail > 1) {
          pressed = null;
          return;
        }
        deps.activateView?.(view);
        pressed = null;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        const target = clickTargetAt(pos, view, e.target);
        if (target === null) return; // 不在链接上：不拦截，选区正常落点
        if (e.metaKey) {
          // ⌘-点击：既有口径（外链 / 资产 / 锚点也在这里激活），应用内笔记落到新标签。
          e.preventDefault();
          e.stopPropagation();
          followLink(target, "new");
          suppressClickUntil = performance.now() + 400;
          return;
        }
        // Shift / Alt / Ctrl 的普通点击保留原生手势（选区 / 次级点击），不导航、不弹菜单。
        if (e.shiftKey || e.altKey || e.ctrlKey) return;
        // 全部类别都记按压、抬起时按类别分派（ADR 0010 的主动作）：应用内笔记 / 纯锚点跟随，
        // ↗︎ 类弹菜单。按下 MUST NOT preventDefault、MUST NOT 预导航——原生拖选与「按压期显露取
        // 按压快照」（M259）照旧；放光标的那一拍留给 CM，抬起时再把选区恢复。
        const session = deps.editor.activeSession();
        pressed = {
          target,
          x: e.clientX,
          y: e.clientY,
          session,
          path: session.path,
          action: menuTargetOf(target) !== null || footnoteListsRefs(target) ? "menu" : "follow",
          toggleClose: ((m) => m !== null && menuKeyAtDown !== null && menuKeyAtDown === menuKeyOf(view, m))(
            menuTargetOf(target) ?? (footnoteListsRefs(target) ? target : null),
          ),
          selection: view.state.selection,
        };
      },
      true,
    );
    view.dom.addEventListener(
      "mouseup",
      (e) => {
        if (e.button !== 0 || pressed === null) return;
        const start = pressed;
        pressed = null;
        const active = deps.editor.activeSession();
        // 修饰键 / 位移 / 源会话身份三条都在纯函数里判（tests/unit/pointer-gesture.test.ts）。
        const outcome = pointerClickOutcome(
            start,
            {
              x: e.clientX,
              y: e.clientY,
              button: e.button,
              metaKey: e.metaKey,
              shiftKey: e.shiftKey,
              altKey: e.altKey,
              ctrlKey: e.ctrlKey,
            },
            { session: active, path: active.path },
          );
        if (outcome === "ignore") return;
        e.preventDefault();
        suppressClickUntil = performance.now() + 400;
        // 分派取 pointerClickOutcome 的结果（"menu" 由按下时的类别带进来），不在这里重判一次类别。
        const menuTarget = outcome === "menu" ? menuTargetOf(start.target) : null;
        const listTarget = outcome === "menu" && footnoteListsRefs(start.target) ? start.target : null;
        if (outcome === "follow" && start.target.kind !== "anchor" && start.target.kind !== "footnote") {
          // 应用内笔记：导航（换文档），选区随文档换掉，不需要恢复。
          e.stopPropagation();
          followLink(start.target, "current");
          return;
        }
        // 菜单 / 纯锚点：消费这次点击——选区恢复为按下前，链接不显露源码。
        // 时序：mousedown 时 CM 已把光标放进链接（显露判据在按压窗口内取快照，所以屏幕上没动）；
        // 若在这里立刻恢复，CM 挂在 document 上的 mouseup（点在已有选区内时会重新落点）与 window 上
        // 关按压窗口的监听还在后面。故把「恢复 + 弹菜单」排到 window 冒泡段**最后**：mouseup 监听在
        // 派发途中追加，会排在已登记的监听之后，同一个任务内完成，不会有一帧显露态落到屏幕上。
        // 兜底：事件被中途截停时，下一个宏任务补跑，保证选区一定恢复。
        let done = false;
        const finish = (): void => {
          if (done) return;
          done = true;
          const docLength = view.state.doc.length;
          // 菜单路径先让编辑器失焦、再把选区恢复为按下前的位置：持焦时恢复到视口之外的旧光标，CM 会把它写进
          // 原生 DOM 选区并留在那里；之后编辑器下一次拿到焦点（菜单关闭交还焦点 / 再点一次链接 / 点别处），
          // 真机同款 UA 的 WebKit 会为揭示这个陈旧的原生选区把视口拽回旧光标处（Alex 真机缺陷；webkit-realua 实测
          // scrollTop 1396 → 0）。失焦期间 CM 不写 DOM 选区，陈旧选区就不存在。菜单随后接管焦点。
          if (start.target.kind === "footnote" && listTarget === null) {
            // 脚注直达：选区直接换成落点（不先恢复按下前的选区——那只会多一次选区事务）。
            followLink(start.target, "current");
            return;
          }
          const popup = menuTarget !== null || listTarget !== null;
          if (popup && view.hasFocus) view.contentDOM.blur();
          if (start.selection.ranges.every((r) => r.to <= docLength) && !start.selection.eq(view.state.selection)) {
            view.dispatch({ selection: start.selection });
          }
          if (popup && start.toggleClose) {
            // 菜单开着时再点同一个链接 = 关闭（菜单已在按下时被动关闭）：不再弹开，免得关了又开的闪动；
            // 编辑器此刻失焦，交还焦点走 focusPreservingReadingPosition（陈旧选区不存在，不会跳段）。
            focusPreservingReadingPosition(view);
          } else if (listTarget !== null) {
            openFootnoteList(view, listTarget, start.selection);
          } else if (menuTarget !== null) {
            openLinkMenuFor(view, menuTarget, view.posAtCoords({ x: start.x, y: start.y }) ?? undefined);
          } else {
            followLink(start.target, "current");
          }
        };
        win?.addEventListener("mouseup", finish, { once: true });
        setTimeout(finish, 0);
      },
      true,
    );
    view.dom.addEventListener(
      "click",
      (e) => {
        if (performance.now() >= suppressClickUntil) return;
        e.preventDefault();
        e.stopPropagation();
      },
      true,
    );
  }
  if (deps.eachView) deps.eachView(bindClick);
  else bindClick(editor.view);

  return { resolver: wikilinkResolver, invalidate, resetForVault, followAt, hasMenuAt, menuAt, activateSnapshotLink };
}
