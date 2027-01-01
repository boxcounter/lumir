// 普通文本 IME 组合的撤销分组（change fix-ime-undo-grouping-dec11；评审 r1-delta IUG-D-P2-1 的反向必红）。
//
// 合同：editor-live-preview「IME 组合与键入的撤销分组」的「非空选区上组合后取消恢复被替换文本」——非空线性选区（含多行）上
// 开始组合再取消，文档与选区回到组合前。这条用例钉的是**真实事件顺序**：CM 的 runHandlers 先跑 observer 再跑 handler，
// CM compositionstart observer 会先以 userEvent "input" 删掉跨行选区；本 change 的复位必须在 plugin observer 里先跑，
// 早于 CM observer 的删除，否则捕获被清掉、取消不恢复（3699654c 上这条判红）。
// 两支（chromium + 真机同款 UA 的 WebKit）同判；真机终审归验收场景 992。
import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { expectCurrentDoc } from "./current-doc";
// Guards: openspec:editor-live-preview/IME 组合与键入的撤销分组

const PATH = "ime-undo-multiline.md";
const PDOC = "# probe\n\nline one\nline two\n";

async function openDoc(page: Page): Promise<void> {
  await stubTauri(page, { root: "/mock/vault", vault_id: "v1", files: { [PATH]: PDOC }, entries: [{ path: PATH, name: PATH, kind: "file", size: PDOC.length, mtime_ms: 0 }] });
  await page.goto("/");
  await page.locator('.ft-row[title="' + PATH + '"]').click();
  await expectCurrentDoc(page, PATH);
}

test("多行线性选区上开始组合再取消：文档与选区回到组合前（跨行选区被恢复，不是被删掉）", async ({ page }) => {
  await openDoc(page);
  const a = PDOC.indexOf("one");
  const h = PDOC.indexOf("two");
  const out = await page.evaluate(async ([a, h]) => {
    const view = (document.querySelector(".editor-pane .cm-content") as any).cmTile.root.view;
    view.focus();
    view.dispatch({ selection: { anchor: a, head: h }, userEvent: "select" });
    await new Promise((r) => setTimeout(r, 60));
    // compositionstart：CM observer 先删跨行选区（userEvent "input"），本 change 的 plugin observer 复位须在其之前。
    view.contentDOM.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    const afterStart = view.state.doc.toString();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    // 原生输入法在 DOM 选区落点写 marked text "shi"，随后删除（模拟 Esc 取消）。
    const sel = document.getSelection()!;
    const node = sel.focusNode as Text;
    node.insertData(sel.focusOffset, "shi");
    const end = sel.focusOffset + 3;
    sel.collapse(node, end);
    await new Promise((r) => setTimeout(r, 30));
    const range = document.createRange();
    range.setStart(node, Math.max(0, end - 3));
    range.setEnd(node, end);
    sel.removeAllRanges();
    sel.addRange(range);
    document.execCommand("delete");
    view.contentDOM.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    await new Promise((r) => setTimeout(r, 300));
    return { afterStart, end: view.state.doc.toString(), from: view.state.selection.main.from, to: view.state.selection.main.to, empty: view.state.selection.main.empty };
  }, [a, h] as const);
  // 取消后（恢复前）跨行选区确实被 CM observer 删掉过——不是「根本没触发」的假绿。
  expect(out.afterStart).not.toBe(PDOC);
  expect(out.end).toBe(PDOC);
  expect(out.empty).toBe(false);
});

