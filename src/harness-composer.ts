import {
  EditorSelection,
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
  Transaction,
} from "@codemirror/state";
import type { Extension, TransactionSpec } from "@codemirror/state";
import type { SelectionRange } from "@codemirror/state";
import {
  cursorLineStart,
  deleteCharForward,
  invertedEffects,
  isolateHistory,
  history,
  redo,
  selectLineStart,
  undo,
} from "@codemirror/commands";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import type { DecorationSet } from "@codemirror/view";
import type { CommandId } from "./keys";
import {
  clusterBackward,
  clusterForward,
  currentKillSlot,
  imageOrdinals,
  mergeKillText,
  normalizeLineEndings,
  projectDelivery,
  setKillSlot,
  wordEndForward,
  wordStartBackward,
} from "./quote-card";
import type { ComposerAttachment, ComposerBlock, DeliveryProjection } from "./quote-card";
import { isSkillName } from "./skill-menu";
import type { ComposerSkillRef } from "./skill-menu";

export interface PlacedAttachment {
  readonly id: number;
  readonly card: ComposerAttachment;
  readonly anchor: number;
}

export type PlacedAttachmentInput = Omit<PlacedAttachment, "id" | "anchor"> & {
  readonly id?: number;
  readonly anchor?: number;
  readonly at?: number;
};

export interface ComposerContent {
  text: string;
  caret: number | null;
  cards: readonly PlacedAttachment[];
  skills: readonly ComposerSkillRef[];
}

export interface ComposerContentInput {
  text: string;
  caret: number | null;
  cards: readonly PlacedAttachmentInput[];
  skills: readonly ComposerSkillRef[];
}

type AttachmentEdit =
  | { readonly type: "insert"; readonly cards: readonly PlacedAttachment[] }
  | { readonly type: "remove"; readonly ids: readonly number[] };

export const composerAttachmentEffect = StateEffect.define<AttachmentEdit>();
export const composerAnchorsSyncEffect = StateEffect.define<readonly PlacedAttachment[]>();

let attachmentId = 0;

function nextAttachmentId(): number {
  attachmentId += 1;
  return attachmentId;
}

function sortPlacedAttachments(cards: readonly PlacedAttachment[]): PlacedAttachment[] {
  return cards
    .map((card, index) => ({ card, index }))
    .sort((a, b) => a.card.anchor - b.card.anchor || a.index - b.index)
    .map(({ card }) => card);
}

function mapComposerAttachments(
  attachments: readonly PlacedAttachment[],
  tr: Transaction,
): PlacedAttachment[] {
  let next = tr.docChanged
    ? attachments.map((attachment) => ({
      ...attachment,
      anchor: tr.changes.mapPos(attachment.anchor, -1),
    }))
    : [...attachments];
  for (const effect of tr.effects) {
    if (!effect.is(composerAttachmentEffect)) continue;
    if (effect.value.type === "insert") {
      next.push(...effect.value.cards);
    } else {
      const removed = new Set(effect.value.ids);
      next = next.filter((attachment) => !removed.has(attachment.id));
    }
  }
  return sortPlacedAttachments(next);
}

export const composerAttachmentsField = StateField.define<readonly PlacedAttachment[]>({
  create: () => [],
  update(attachments, tr) {
    const sync = tr.effects.filter((effect) => effect.is(composerAnchorsSyncEffect));
    if (sync.length > 0) return sync[sync.length - 1].value as readonly PlacedAttachment[];
    const structural = tr.effects.some((effect) => effect.is(composerAttachmentEffect));
    if (!tr.docChanged && !structural) return attachments;
    return mapComposerAttachments(attachments, tr);
  },
});

const composerAttachmentInversions = invertedEffects.of((tr) => {
  if (!tr.effects.some((effect) => effect.is(composerAnchorsSyncEffect))) return [];
  return [composerAnchorsSyncEffect.of(tr.startState.field(composerAttachmentsField))];
});

const composerHistoryGuard = EditorState.transactionFilter.of((tr) => {
  if (
    tr.docChanged &&
    (tr.annotation(Transaction.addToHistory) === false || tr.annotation(Transaction.remote) === true)
  ) {
    throw new Error("composer: addToHistory:false / remote doc changes are forbidden; create a new EditorState");
  }
  return tr;
});

const composerAnchorSync = EditorState.transactionExtender.of((tr) => {
  const userEvent = tr.annotation(Transaction.userEvent) ?? "";
  if (/^(?:select\.)?(?:undo|redo)/.test(userEvent)) return null;
  if (tr.effects.some((effect) => effect.is(composerAnchorsSyncEffect))) return null;
  if (!tr.docChanged && !tr.effects.some((effect) => effect.is(composerAttachmentEffect))) return null;
  const before = tr.startState.field(composerAttachmentsField);
  return { effects: composerAnchorsSyncEffect.of(mapComposerAttachments(before, tr)) };
});

/** composer 的物理 Backspace 闸门（M860）：折叠 caret 上无修饰的 Backspace
 *  （`deleteContentBackward`）按一个字素簇删除，步长与正文 `⌃H` / `⌃D` 同一份核
 *  （`quote-card.clusterBackward`）。修饰键变体以不同 inputType 到达（`⌥⌫` =
 *  `deleteWordBackward`、`⌘⌫` = `deleteHardLineBackward` / `deleteSoftLineBackward`），
 *  折叠 caret 只认 `deleteContentBackward`，不读键盘修饰位；非空选区在 block widget 旁按
 *  Backspace / Delete 时按 `state.selection` 显式删除，避免原生 DOM 形状只移动选区而不改文档。
 *  IME 组合期、只读会话与多选区保持既有路径。正文侧同一判定在
 *  `src/editor.ts` 的 `absorbGraphemeBackspace`（两个编辑面各自的入口，字素步长核只有
 *  一份——REVIEW.md「同一语义两处真源」条）。 */
export function absorbComposerGraphemeBackspace(event: InputEvent, view: EditorView): boolean {
  if (event.inputType !== "deleteContentBackward" && event.inputType !== "deleteContentForward") return false;
  const state = view.state;
  if (state.readOnly || view.compositionStarted || event.isComposing) return false;
  const ranges = state.selection.ranges;
  if (ranges.length !== 1) return false;
  if (!ranges[0].empty) {
    event.preventDefault();
    deleteRange(view, ranges[0].from, ranges[0].to, "delete.selection");
    return true;
  }
  if (event.inputType !== "deleteContentBackward") return false;
  event.preventDefault();
  deleteCharBackward(view);
  return true;
}

const composerGraphemeBackspace = EditorView.domEventHandlers({
  beforeinput: (event, view) => absorbComposerGraphemeBackspace(event as InputEvent, view),
});

type ComposerSkillEdit =
  | { readonly type: "add"; readonly ref: ComposerSkillRef }
  | { readonly type: "remove"; readonly ref: ComposerSkillRef };

export const composerSkillEffect = StateEffect.define<ComposerSkillEdit>();

function skillRefValid(text: string, ref: ComposerSkillRef): boolean {
  if (!isSkillName(ref.name) || !Number.isInteger(ref.from) || ref.from < 0) return false;
  const to = ref.from + ref.name.length + 1;
  if (to > text.length || text.slice(ref.from, to) !== `/${ref.name}`) return false;
  return ref.from === 0 || /\s/.test(text[ref.from - 1]);
}

export const composerSkillsField = StateField.define<readonly ComposerSkillRef[]>({
  create: () => [],
  update(refs, tr) {
    let next = refs;
    if (tr.docChanged) {
      const text = tr.state.doc.toString();
      next = refs
        .map((ref) => ({ ...ref, from: tr.changes.mapPos(ref.from) }))
        .filter((ref) => skillRefValid(text, ref));
    }
    for (const effect of tr.effects) {
      if (!effect.is(composerSkillEffect)) continue;
      if (effect.value.type === "add") {
        next = [...next, effect.value.ref];
      } else {
        next = next.filter((ref) =>
          ref.name !== effect.value.ref.name || ref.from !== effect.value.ref.from);
      }
    }
    return next;
  },
});

const composerSkillInversions = invertedEffects.of((tr) => {
  const inverse: StateEffect<ComposerSkillEdit>[] = [];
  for (const effect of tr.effects) {
    if (!effect.is(composerSkillEffect)) continue;
    inverse.push(composerSkillEffect.of({
      type: effect.value.type === "add" ? "remove" : "add",
      ref: effect.value.ref,
    }));
  }
  return inverse.reverse();
});

export const composerStateExtensions = [
  history(),
  composerAttachmentsField,
  composerAttachmentInversions,
  composerSkillsField,
  composerSkillInversions,
  composerHistoryGuard,
  composerAnchorSync,
  composerGraphemeBackspace,
];

export function createComposerState(content: ComposerContentInput, extensions: readonly Extension[] = []): EditorState {
  const normalized = normalizeLineEndings(content.text);
  const text = normalized.text;
  const caret = content.caret === null
    ? text.length
    : Math.max(0, Math.min(normalized.mapOffset(content.caret), text.length));
  const cards = sortPlacedAttachments(content.cards.map((attachment) => {
    const suppliedId = attachment.id;
    const id = suppliedId ?? nextAttachmentId();
    attachmentId = Math.max(attachmentId, id);
    const rawAnchor = attachment.anchor ?? attachment.at ?? 0;
    const anchor = Math.max(0, Math.min(normalized.mapOffset(rawAnchor), text.length));
    return { id, card: attachment.card, anchor };
  }));
  const skills = (content.skills ?? [])
    .map((ref) => ({ name: ref.name, from: normalized.mapOffset(ref.from) }))
    .filter((ref) => skillRefValid(text, ref));
  return EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(caret),
    extensions: [
      ...composerStateExtensions,
      composerAttachmentsField.init(() => cards),
      composerSkillsField.init(() => skills),
      ...extensions,
    ],
  });
}

export function composerContentOf(state: EditorState): ComposerContent {
  return {
    text: state.doc.toString(),
    caret: state.selection.main.head,
    cards: state.field(composerAttachmentsField),
    skills: state.field(composerSkillsField),
  };
}

export function composerSkillsJson(state: EditorState): string {
  const seen = new Set<string>();
  const names: string[] = [];
  const text = state.doc.toString();
  const refs = [...state.field(composerSkillsField)].sort((a, b) => a.from - b.from);
  for (const ref of refs) {
    if (!skillRefValid(text, ref) || seen.has(ref.name)) continue;
    seen.add(ref.name);
    names.push(ref.name);
  }
  return JSON.stringify(names);
}

export function selectComposerSkill(
  state: EditorState,
  selection: ComposerSkillRef & { readonly to: number },
): TransactionSpec {
  const to = selection.to + (state.doc.sliceString(selection.to, selection.to + 1) === " " ? 1 : 0);
  const insert = `/${selection.name} `;
  return {
    changes: { from: selection.from, to, insert },
    selection: EditorSelection.cursor(selection.from + insert.length),
    effects: composerSkillEffect.of({
      type: "add",
      ref: { name: selection.name, from: selection.from },
    }),
    scrollIntoView: true,
    userEvent: "input.skill",
  };
}

export function composerIsEmpty(state: EditorState): boolean {
  return state.doc.length === 0 && state.field(composerAttachmentsField).length === 0;
}

/**
 * 发送被同步拒绝、而拒绝回包晚于用户的下一条输入时，输入区的确定性合并（typeahead 口径）：
 * 原文在前、当前输入在后；caret 按「原文长度 + 当前 caret」偏移（`null` = 末尾）；卡片原在
 * 前、当前在后。**不丢任何一边**——直接整份覆盖会把用户在等待期间打的字 / 贴的卡静默删掉。
 *
 * 输入区仍是发送后的空态（最常见路径）时原样返回 `restored`，逐字段还原（含 caret）不变。
 * 合并结果只是**内容**；落盘由调用方在 `resetComposer` 之后显式 `markDraft()`（换 state 不触发
 * updateListener）。
 */
export function mergeRejectedComposerContent(
  restored: ComposerContentInput,
  current: ComposerContentInput,
): ComposerContentInput {
  return mergeComposerContents(restored, current, "");
}

/**
 * 撤回后的 composer 合并（change add-harness-message-withdraw-nov26）：被撤回的原文在前、
 * 用户当前输入在后，两段之间补一个换行；光标落在**原文末尾**（用户接下来多半是改这句话再发）。
 * 与 [`mergeRejectedComposerContent`] 共用同一份合并核心，只差分隔符与光标位置。
 */
export function mergeWithdrawnComposerContent(
  restored: ComposerContentInput,
  current: ComposerContentInput,
): ComposerContentInput {
  const merged = mergeComposerContents(restored, current, restored.text.endsWith("\n") ? "" : "\n");
  return { ...merged, caret: restored.text.length };
}

/** 两份 composer 内容的确定性合并（原文在前、当前在后；卡片与 Skill 的偏移随原文长度平移）。
 *  `separator` 为空时与发送拒绝的既有口径逐字节相同。 */
function mergeComposerContents(
  restored: ComposerContentInput,
  current: ComposerContentInput,
  separator: string,
): ComposerContentInput {
  if (current.text === "" && current.cards.length === 0) return restored;
  const text = restored.text + separator + current.text;
  const shift = restored.text.length + separator.length;
  const skills = [
    ...(restored.skills ?? []),
    ...(current.skills ?? []).map((ref) => ({ ...ref, from: ref.from + shift })),
  ].filter((ref) => skillRefValid(text, ref));
  return {
    text,
    caret: current.caret === null ? null : shift + current.caret,
    cards: [
      ...restored.cards,
      ...current.cards.map((attachment) => ({
        ...attachment,
        anchor: (attachment.anchor ?? attachment.at ?? 0) + shift,
      })),
    ]
      .map((card, index) => ({ card, index }))
      .sort((a, b) => (a.card.anchor ?? 0) - (b.card.anchor ?? 0) || a.index - b.index)
      .map(({ card }) => card),
    skills,
  };
}

export function appendComposerAttachments(
  state: EditorState,
  cards: readonly ComposerAttachment[],
): TransactionSpec {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  let anchor = head;
  let changes: TransactionSpec["changes"];
  if (state.doc.length > 0 && head !== line.from) {
    if (head < line.to || line.number === state.doc.lines) {
      changes = { from: head, insert: "\n" };
      anchor = head + 1;
    } else {
      anchor = head + 1;
    }
  }
  const placed = cards.map((card) => ({ id: nextAttachmentId(), card, anchor }));
  return {
    changes,
    selection: EditorSelection.cursor(anchor),
    effects: composerAttachmentEffect.of({ type: "insert", cards: placed }),
    annotations: isolateHistory.of("full"),
    scrollIntoView: true,
    userEvent: "input.card-insert",
  };
}

export function removeComposerAttachment(id: number): TransactionSpec {
  return {
    effects: composerAttachmentEffect.of({ type: "remove", ids: [id] }),
    annotations: isolateHistory.of("full"),
    userEvent: "input.card-remove",
  };
}

export function composerBlocks(state: EditorState): ComposerBlock[] {
  const attachments = state.field(composerAttachmentsField);
  const blocks: ComposerBlock[] = [];
  let cursor = 0;
  let index = 0;
  while (index < attachments.length) {
    const anchor = attachments[index].anchor;
    let end = anchor;
    if (end > cursor && state.doc.sliceString(end - 1, end) === "\n") end -= 1;
    if (end > cursor) blocks.push({ kind: "paragraph", text: state.doc.sliceString(cursor, end) });
    while (index < attachments.length && attachments[index].anchor === anchor) {
      blocks.push(attachments[index].card);
      index += 1;
    }
    cursor = anchor;
  }
  if (cursor < state.doc.length || blocks.length === 0) {
    blocks.push({ kind: "paragraph", text: state.doc.sliceString(cursor) });
  }
  return blocks;
}

export function composerImageOrdinals(state: EditorState): ReadonlyMap<number, number> {
  const blocks = composerBlocks(state);
  const blockOrdinals = imageOrdinals(blocks);
  const imageIds = state.field(composerAttachmentsField)
    .filter((attachment) => attachment.card.kind === "image")
    .map((attachment) => attachment.id);
  const ordinals = new Map<number, number>();
  let imageIndex = 0;
  for (let index = 0; index < blocks.length; index += 1) {
    if (blocks[index].kind !== "image") continue;
    const id = imageIds[imageIndex];
    const ordinal = blockOrdinals.get(index);
    if (id !== undefined && ordinal !== undefined) ordinals.set(id, ordinal);
    imageIndex += 1;
  }
  return ordinals;
}

export interface ComposerInlineCardRenderer {
  create(attachment: PlacedAttachment, ordinal: number | null): HTMLElement;
  update?(element: HTMLElement, attachment: PlacedAttachment, ordinal: number | null): void;
  label(attachments: readonly PlacedAttachment[], ordinals: ReadonlyMap<number, number>): string;
  prune?(): void;
}

export class InlineCardsWidget extends WidgetType {
  private readonly attachments: readonly PlacedAttachment[];
  private readonly ordinals: ReadonlyMap<number, number>;
  private readonly renderer: ComposerInlineCardRenderer;

  constructor(
    attachments: readonly PlacedAttachment[],
    ordinals: ReadonlyMap<number, number>,
    renderer: ComposerInlineCardRenderer,
  ) {
    super();
    this.attachments = attachments;
    this.ordinals = ordinals;
    this.renderer = renderer;
  }

  private ordinalOf(attachment: PlacedAttachment): number | null {
    return this.ordinals.get(attachment.id) ?? null;
  }

  private sameIdentity(other: InlineCardsWidget): boolean {
    return this.attachments.length === other.attachments.length && this.attachments.every((attachment, index) => {
      const previous = other.attachments[index];
      return attachment.id === previous.id && attachment.card === previous.card;
    });
  }

  eq(other: InlineCardsWidget): boolean {
    return this.sameIdentity(other) && this.attachments.every((attachment) =>
      this.ordinalOf(attachment) === other.ordinalOf(attachment));
  }

  toDOM(): HTMLElement {
    const dom = document.createElement("div");
    dom.className = "lumir-hp-cwidget";
    dom.contentEditable = "false";
    dom.setAttribute("role", "group");
    dom.setAttribute("aria-label", this.renderer.label(this.attachments, this.ordinals));
    for (const attachment of this.attachments) {
      const element = this.renderer.create(attachment, this.ordinalOf(attachment));
      element.dataset.attachmentId = String(attachment.id);
      dom.append(element);
    }
    return dom;
  }

  updateDOM(dom: HTMLElement, _view: EditorView, previous: this): boolean {
    if (!this.sameIdentity(previous)) return false;
    dom.setAttribute("aria-label", this.renderer.label(this.attachments, this.ordinals));
    for (const attachment of this.attachments) {
      const element = dom.querySelector<HTMLElement>(`[data-attachment-id="${attachment.id}"]`);
      if (element === null) return false;
      this.renderer.update?.(element, attachment, this.ordinalOf(attachment));
    }
    return true;
  }

  get estimatedHeight(): number {
    return -1;
  }

  destroy(): void {
    if (this.renderer.prune === undefined) return;
    const composerInlineCardPrune = () => this.renderer.prune?.();
    requestAnimationFrame(composerInlineCardPrune);
  }
}

export function composerInlineCards(renderer: ComposerInlineCardRenderer): Extension {
  const decorations = StateField.define<DecorationSet>({
    create(state) {
      return inlineCardDecorations(state, renderer);
    },
    update(value, tr) {
      if (tr.startState.field(composerAttachmentsField) === tr.state.field(composerAttachmentsField)) return value;
      return inlineCardDecorations(tr.state, renderer);
    },
  });
  return [decorations, EditorView.decorations.from(decorations)];
}

function inlineCardDecorations(state: EditorState, renderer: ComposerInlineCardRenderer): DecorationSet {
  const attachments = state.field(composerAttachmentsField);
  const ordinals = composerImageOrdinals(state);
  const builder = new RangeSetBuilder<Decoration>();
  let index = 0;
  while (index < attachments.length) {
    const anchor = attachments[index].anchor;
    const group: PlacedAttachment[] = [];
    while (index < attachments.length && attachments[index].anchor === anchor) {
      group.push(attachments[index]);
      index += 1;
    }
    builder.add(anchor, anchor, Decoration.widget({
      widget: new InlineCardsWidget(group, ordinals, renderer),
      block: true,
      side: -1,
    }));
  }
  return builder.finish();
}

export function projectComposerDelivery(state: EditorState): DeliveryProjection {
  return projectDelivery(composerBlocks(state));
}

function readDoc(state: EditorState, from: number, to: number): string {
  return state.doc.sliceString(from, to);
}

function deleteRange(view: EditorView, from: number, to: number, userEvent: string): void {
  if (from >= to) return;
  view.dispatch({
    changes: { from, to },
    selection: EditorSelection.cursor(from),
    scrollIntoView: true,
    userEvent,
  });
}

/** composer 的 `⌃H`：折叠 caret 上删一个整字素簇（`quote-card.clusterBackward`），有选区则
 *  删选区；一次删除 = 一条 history 步。步长与正文 `editor.delete-char-backward` 同源。
 *  MUST NOT 再用 CM 的 `deleteCharBackward`：它按 CM 簇后缀（`includeExtending=false`）退、
 *  且在行首缩进区按缩进单位回退，与正文步长不同（M843 finding，M860 收口）。
 *
 *  只读早退沿用旧命令的口径（CM 的 `deleteBy` 在 `state.readOnly` 时直接返回）：命令入口
 *  自己守一道，不依赖 beforeinput 闸门的只读判定——直接调用 `runComposerCommand` 的路径
 *  没有闸门（review P2-1）。 */
function deleteCharBackward(view: EditorView): void {
  if (view.state.readOnly) return;
  const main = view.state.selection.main;
  if (!main.empty) {
    deleteRange(view, main.from, main.to, "delete.selection");
    return;
  }
  const start = clusterBackward((from, to) => readDoc(view.state, from, to), main.head, 0);
  if (start >= main.head) return;
  deleteRange(view, start, main.head, "delete.char.backward");
}

function killRange(view: EditorView, from: number, to: number, forward: boolean): void {
  if (from >= to) return;
  const text = view.state.doc.sliceString(from, to);
  const merged = mergeKillText(currentKillSlot(), text, forward, String(forward ? from : to));
  setKillSlot({ text: merged, forward, anchor: String(from) });
  deleteRange(view, from, to, "delete.kill");
}

function killWord(view: EditorView, forward: boolean): void {
  const main = view.state.selection.main;
  if (!main.empty) {
    killRange(view, main.from, main.to, forward);
    return;
  }
  const end = forward
    ? wordEndForward((from, to) => readDoc(view.state, from, to), main.head, view.state.doc.length)
    : wordStartBackward((from, to) => readDoc(view.state, from, to), main.head, 0);
  if (forward) killRange(view, main.head, end, true);
  else killRange(view, end, main.head, false);
}

function killLine(view: EditorView): void {
  const main = view.state.selection.main;
  if (!main.empty) {
    killRange(view, main.from, main.to, true);
    return;
  }
  const line = view.state.doc.lineAt(main.head);
  if (main.head < line.to) killRange(view, main.head, line.to, true);
  else if (line.number < view.state.doc.lines) killRange(view, line.to, line.to + 1, true);
}

function yank(view: EditorView): void {
  const text = currentKillSlot()?.text ?? "";
  if (text === "") return;
  const main = view.state.selection.main;
  view.dispatch({
    changes: { from: main.from, to: main.to, insert: text },
    selection: EditorSelection.cursor(main.from + text.length),
    scrollIntoView: true,
    userEvent: "input.yank",
  });
}

function transpose(view: EditorView): void {
  const main = view.state.selection.main;
  if (!main.empty) return;
  const line = view.state.doc.lineAt(main.head);
  const pos = Math.max(line.from, Math.min(main.head, line.to));
  const left = clusterBackward((from, to) => readDoc(view.state, from, to), pos, line.from);
  const right = clusterForward((from, to) => readDoc(view.state, from, to), pos, line.to);
  if (left < pos && right > pos) {
    const a = view.state.doc.sliceString(left, pos);
    const b = view.state.doc.sliceString(pos, right);
    view.dispatch({
      changes: { from: left, to: right, insert: b + a },
      selection: EditorSelection.cursor(right),
      scrollIntoView: true,
      userEvent: "move.transpose",
    });
    return;
  }
  const previous = clusterBackward((from, to) => readDoc(view.state, from, to), left, line.from);
  if (previous >= left) return;
  const a = view.state.doc.sliceString(previous, left);
  const b = view.state.doc.sliceString(left, pos);
  view.dispatch({
    changes: { from: previous, to: pos, insert: b + a },
    selection: EditorSelection.cursor(pos),
    scrollIntoView: true,
    userEvent: "move.transpose",
  });
}

function extendWord(view: EditorView, forward: boolean): void {
  const main = view.state.selection.main;
  const head = forward
    ? wordEndForward((from, to) => readDoc(view.state, from, to), main.head, view.state.doc.length)
    : wordStartBackward((from, to) => readDoc(view.state, from, to), main.head, 0);
  if (head === main.head) return;
  view.dispatch({ selection: EditorSelection.range(main.anchor, head), scrollIntoView: true, userEvent: "select" });
}

/** `SelectionRange.assoc` 的运行时值是 0 / ±1，类型是 number；本文件的取行与重建都只认这三档。 */
function assocOf(range: SelectionRange): -1 | 0 | 1 {
  return range.assoc < 0 ? -1 : range.assoc > 0 ? 1 : 0;
}

/** 光标所在**渲染行**（软折行的一屏行）的左右端。`includeWrap` 的 `moveToLineBoundary` 取的是
 *  该屏行的两侧（LTR：左侧 = 屏行行首、右侧 = 下一屏行行首）；`assoc` 参与取行——assoc=-1 且不在
 *  行首时按 `head - 1` 的 y 取行，停在折行点上的光标因此仍算前一屏行行尾（与 `coordsAtPos` 的
 *  画法一致）。空行 / 单屏行时两端重合。 */
function composerRowBounds(view: EditorView, pos: number, assoc: -1 | 0 | 1): { from: number; to: number } {
  const axis = EditorSelection.cursor(pos, assoc);
  const left = view.moveToLineBoundary(axis, false, true).head;
  const right = view.moveToLineBoundary(axis, true, true).head;
  return { from: Math.min(left, right), to: Math.max(left, right) };
}

/** ⌃N / ⌃P 一步的目标：**行选交给 CM、列位按行内字符列**。
 *
 *  为什么不用 `cursorLineUp` / `cursorLineDown`：CM 的竖直移动把 goal column 当**像素 x**
 *  （`view.moveVertically` 用 `coordsAtPos` 测光标左缘、落点用 `posAtCoords` 取最近的字符边界）。
 *  composer 的字体是比例字体（`--font-sans`），两行同一字符列的像素宽并不相等：`mn` 的 18.75px
 *  在上一行 `yabzcdw` 里离第 3 格（21.53px）比第 2 格（13.81px）更近，于是第 2 列按 ⌃P 落到第 3 列
 *  （真机 140 现场：期望 `yapbzcdw`、实得 `yabpzcdw`）。本条把列位定义成**行内字符列**（Emacs
 *  `previous-line` / `next-line` 的 goal column 口径），软折行的行间移动仍由 `moveVertically`
 *  选行（折行点、视口边界归 CM），落点按字符列在目标屏行里重算。
 *
 *  goal column 用**字符数**携带在 `SelectionRange.goalColumn` 里（CM 只把它当不透明数字传回调用方，
 *  本文件之外没有任何真实消费者；一旦调用 `moveVertically` 就必须先剥掉它，否则会被当成像素）：
 *  连续上下移动越过短行被钳到行尾后，回到长行仍回原列；水平移动 / 键入 / 换行替换选区时自然丢列。
 *
 *  **落点的 `assoc` 必须显式给**（CM 的边界语义，不是可选装饰）：行首 = +1（属于该屏行）、钳到
 *  非空行尾 = -1（属于该屏行行尾，而不是下一屏行行首）、行内其余位置 = 0。给 0 会被 CM 在非空
 *  range 上按扩选方向自动补侧（向下补 -1、向上补 +1），head 的文档 offset 到了目标屏行、assoc 却
 *  仍指向来路那一屏——下一次 `composerRowBounds` 按 assoc 取行又落回上一屏，连续 ⇧⌃N / ⇧⌃P 从
 *  第二次起原地不动（r1 review P2-1 的双向现场）。`bidiLevel` 沿用起点（RTL 段的光标从属侧不因
 *  竖直移动丢掉）。 */
function composerVerticalTarget(
  view: EditorView,
  start: SelectionRange,
  forward: boolean,
  lineBoundaryFallback: boolean,
): SelectionRange {
  const startAssoc = assocOf(start);
  const moved = view.moveVertically(EditorSelection.cursor(start.head, start.assoc), forward);
  const startRow = composerRowBounds(view, start.head, startAssoc);
  const goal = start.goalColumn ?? start.head - startRow.from;
  const targetRow = composerRowBounds(view, moved.head, assocOf(moved));
  // 没有跨出起点所在的屏行 = 该方向已无可停靠行（文档首 / 末行的原地不动，moveVertically 在末行
  // 会把落点钳到文档末尾、仍留在同一屏行）：折叠光标回落行首 / 行尾（与 CM cursorByLine 同序），
  // 扩选照 CM selectByLine 取 moveVertically 的落点（即文档末端）。
  if (targetRow.from === startRow.from && targetRow.to === startRow.to) {
    if (lineBoundaryFallback) {
      return view.moveToLineBoundary(EditorSelection.cursor(start.head, start.assoc), forward);
    }
    if (moved.head === start.head) return start;
    return EditorSelection.cursor(moved.head, assocOf(moved), start.bidiLevel ?? undefined, goal);
  }
  const width = targetRow.to - targetRow.from;
  const column = Math.max(0, Math.min(goal, width));
  const assoc = column === 0 ? 1 : column === width && width > 0 ? -1 : 0;
  return EditorSelection.cursor(targetRow.from + column, assoc, start.bidiLevel ?? undefined, goal);
}

/** ⌃N / ⌃P：空光标按 `composerVerticalTarget` 走一步；非空选区先折叠（与 CM `cursorByLine` 同序）。
 *  文档首 / 末行的原地不动落到行首 / 行尾（同上）。 */
function moveComposerLine(view: EditorView, forward: boolean): void {
  const main = view.state.selection.main;
  if (!main.empty) {
    view.dispatch({
      selection: EditorSelection.cursor(forward ? main.to : main.from),
      scrollIntoView: true,
      userEvent: "select",
    });
    return;
  }
  const target = composerVerticalTarget(view, main, forward, true);
  if (target.head === main.head && target.assoc === main.assoc) return;
  // 传 SelectionRange 会被 CM 按单 range 重建并丢掉 goalColumn，须包成 EditorSelection。
  view.dispatch({ selection: EditorSelection.create([target]), scrollIntoView: true, userEvent: "select" });
}

/** ⇧⌃N / ⇧⌃P：anchor 不动、head 走同一份 `composerVerticalTarget`（与 CM `selectByLine` 同序——
 *  扩选没有文档边界回落，原地不动即无动作）。 */
function extendComposerLine(view: EditorView, forward: boolean): void {
  const main = view.state.selection.main;
  const target = composerVerticalTarget(view, main, forward, false);
  if (target.head === main.head && target.assoc === main.assoc) return;
  // 与 CM `extendSel` 同形：anchor 不动、head 的 goalColumn / bidiLevel / assoc 全部随目标走。
  view.dispatch({
    selection: EditorSelection.create([
      EditorSelection.range(
        main.anchor,
        target.head,
        target.goalColumn ?? undefined,
        target.bidiLevel || undefined,
        target.assoc,
      ),
    ]),
    scrollIntoView: true,
    userEvent: "select",
  });
}

/** 行中 / 行尾卡片锚点上的折叠 caret 归属（合同 docs/specs/harness-composer.md HC7）。
 *
 *  卡片是零长度 block widget，同一偏移在视觉上把文字拆成上下两行；CM 的 DOM 选区同步对折叠
 *  光标按 `main.assoc || 1` 选 side（`@codemirror/view` 的 `inlineDOMNearPos`），assoc 0 / +1
 *  都会解析到卡片**上方**那一行的行尾。后移（⌃B / ←）、行尾落点（⌃E）与选区折叠给出的正是这两档，
 *  原生 caret 因此停在卡片上方，而模型的输入点仍在卡片下方。归一只把这类落点的 assoc 改成 -1：
 *  head / anchor / goalColumn / bidiLevel 与文档都不动；行首锚点（pos === line.from）没有「上方的
 *  行」，无卡文本没有 widget，两者都不归一。 */
function cardAnchorAfterLineStart(state: EditorState, pos: number): boolean {
  const line = state.doc.lineAt(pos);
  if (pos <= line.from) return false;
  return state.field(composerAttachmentsField).some((attachment) => attachment.anchor === pos);
}

function normalizedCardCaret(state: EditorState, range: SelectionRange): SelectionRange {
  if (!range.empty || range.assoc < 0 || !cardAnchorAfterLineStart(state, range.head)) return range;
  return EditorSelection.cursor(range.head, -1, range.bidiLevel ?? undefined, range.goalColumn ?? undefined);
}

/** ⌃F / ⌃B 与 ⇧ 扩选的共享入口。移动目标仍由 CM 的移动原语决定（bidi / 字素簇 / 跨行 / 原子
 *  跳过都在 `EditorView.moveByChar` 内），这里只在折叠落点上做 HC7 的 assoc 归一，并只发一次
 *  selection 事务——形态与 stock `cursorByChar` / `selectByChar` 同序。 */
function moveComposerChar(view: EditorView, forward: boolean, extend: boolean): void {
  const selection = view.state.selection;
  const next = EditorSelection.create(selection.ranges.map((range) => {
    if (!extend) {
      const target = range.empty
        ? view.moveByChar(range, forward)
        : EditorSelection.cursor(forward ? range.to : range.from);
      return normalizedCardCaret(view.state, target);
    }
    // 与 CM extendSel 同形：undirectional 选区先按方向翻转，head 的 goalColumn / bidiLevel /
    // assoc 全部随移动目标走；非空选区不归一（端点语义由 CM 定义）。
    const start = range.undirectional && (range.head >= range.anchor) !== forward
      ? EditorSelection.range(range.head, range.anchor)
      : range;
    const moved = view.moveByChar(start, forward);
    return EditorSelection.range(
      start.anchor,
      moved.head,
      moved.goalColumn ?? undefined,
      moved.bidiLevel || undefined,
      moved.assoc,
    );
  }), selection.mainIndex);
  // 与 stock 同口径：折叠命令比较 assoc（`moveSel`），扩选只比较端点（`extendSel`）。
  if (next.eq(selection, !extend)) return;
  view.dispatch({ selection: next, scrollIntoView: true, userEvent: "select" });
}

/** ⌃E / ⇧⌃E 的共享入口：落点与端点语义沿用 stock `cursorLineEnd` / `selectLineEnd`
 *  （折叠命令按 `moveToLineBoundary(head, true, false)`，扩选按 `extendSel` 形态——
 *  undirectional 选区先翻转，anchor 不动、head 走 `lineBlockAt(head).to`），只把落在
 *  行尾卡片锚点上的**折叠** caret 的 `assoc` 归一为 -1。一次 selection 事务；无卡文本与
 *  行首锚点不在归一范围内。
 *
 *  ⇧⌃E 的两个边界（r1 review P2）：
 *  - 归一只能作用于**最终仍折叠**的落点。反向非空选区的 head 落在行尾锚点时，stock
 *    `EditorSelection.range` 会按 `head < anchor` 推 assoc = +1；若先归一临时空 cursor 再
 *    构造 range，会把非空结果错误改成 -1。
 *  - 初始 caret 已在行尾锚点时端点不变，stock `extendSel` 的端点比较会吞掉 assoc-only 修正；
 *    这里只在「卡片归一确实改了 assoc」时放行事务。无卡端点不变仍是 stock no-op（不因
 *    stock cursor 的 assoc 0 与当前 assoc 不同而补发事务）。 */
function moveComposerLineEnd(view: EditorView, extend: boolean): void {
  const selection = view.state.selection;
  let cardAssocAdjusted = false;
  const next = EditorSelection.create(selection.ranges.map((range) => {
    if (!extend) {
      return normalizedCardCaret(view.state, view.moveToLineBoundary(range, true, false));
    }
    // 与 stock extendSel 同形：undirectional 选区先按方向翻转，anchor 不动、head 走行尾。
    const start = range.undirectional && range.head < range.anchor
      ? EditorSelection.range(range.head, range.anchor)
      : range;
    const head = view.lineBlockAt(start.head).to;
    // 非空结果保持 stock 的端点 / assoc 语义，不做卡片归一。
    if (start.anchor !== head) return EditorSelection.range(start.anchor, head);
    const normalized = normalizedCardCaret(view.state, EditorSelection.cursor(head));
    if (normalized.assoc !== 0) cardAssocAdjusted = true;
    return EditorSelection.range(
      start.anchor,
      normalized.head,
      normalized.goalColumn ?? undefined,
      normalized.bidiLevel || undefined,
      normalized.assoc,
    );
  }), selection.mainIndex);
  // 与 stock 同口径：折叠命令比较 assoc；扩选端点有变化就发事务，端点相同只有卡片
  // caret 的 assoc 修正可放行（无卡时 stock selectLineEnd 是 no-op）。
  const noChange = extend
    ? next.eq(selection, false) && (!cardAssocAdjusted || next.eq(selection, true))
    : next.eq(selection, true);
  if (noChange) return;
  view.dispatch({ selection: next, scrollIntoView: true, userEvent: "select" });
}

export function runComposerCommand(view: EditorView, command: CommandId): void {
  switch (command) {
    case "editor.select-all":
      view.dispatch({ selection: EditorSelection.range(0, view.state.doc.length), userEvent: "select" });
      return;
    case "editor.cursor-forward": moveComposerChar(view, true, false); return;
    case "editor.cursor-backward": moveComposerChar(view, false, false); return;
    case "editor.line-start": cursorLineStart(view); return;
    case "editor.line-end": moveComposerLineEnd(view, false); return;
    case "editor.cursor-up": moveComposerLine(view, false); return;
    case "editor.cursor-down": moveComposerLine(view, true); return;
    case "editor.extend-char-forward": moveComposerChar(view, true, true); return;
    case "editor.extend-char-backward": moveComposerChar(view, false, true); return;
    case "editor.extend-line-start": selectLineStart(view); return;
    case "editor.extend-line-end": moveComposerLineEnd(view, true); return;
    case "editor.extend-line-up": extendComposerLine(view, false); return;
    case "editor.extend-line-down": extendComposerLine(view, true); return;
    case "editor.extend-word-forward": extendWord(view, true); return;
    case "editor.extend-word-backward": extendWord(view, false); return;
    case "editor.delete-char-forward": deleteCharForward(view); return;
    case "editor.delete-char-backward": deleteCharBackward(view); return;
    case "editor.delete-word-forward": killWord(view, true); return;
    case "editor.delete-word-backward": killWord(view, false); return;
    case "editor.kill-line": killLine(view); return;
    case "editor.yank": yank(view); return;
    case "editor.transpose-chars": transpose(view); return;
    case "editor.undo": undo(view); return;
    case "editor.redo": redo(view); return;
    default: return;
  }
}

export function insertComposerText(view: EditorView, text: string, userEvent = "input.paste"): void {
  const main = view.state.selection.main;
  view.dispatch({
    changes: { from: main.from, to: main.to, insert: text },
    selection: EditorSelection.cursor(main.from + text.length),
    scrollIntoView: true,
    userEvent,
  });
}

export function applyComposerTransaction(
  state: EditorState,
  spec: TransactionSpec,
): EditorState {
  return state.update(spec).state;
}

export function composerUndo(state: EditorState): EditorState {
  let next = state;
  undo({ state, dispatch: (tr: Transaction) => { next = tr.state; } });
  return next;
}

export function composerRedo(state: EditorState): EditorState {
  let next = state;
  redo({ state, dispatch: (tr: Transaction) => { next = tr.state; } });
  return next;
}
