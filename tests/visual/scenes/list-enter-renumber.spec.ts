import { expect, test, type Page } from "@playwright/test";
import { stubTauri } from "./tauri-stub";
import { readDocument } from "./parity-checks";
import { expectCurrentDoc } from "./current-doc";
// Guards: docs/specs/lists.md#L9

// 有序列表 Enter 自动编号重排后的后代缩进同步——**键位链路**层
//（change fix-ordered-list-marker-width-dec02；合同 docs/specs/lists.md L9）。
//
// 分工：
//   - `tests/unit/list-marker-width.test.ts` 判命令体本身（判定 + ChangeSet + 一次事务），
//     不经过 CM 键位分发；
//   - 本场景判 `Enter` → `Prec.highest` 键位 → 生产命令 → 文档 → `history` 的整条链路，
//     以及真 view 下一次 `⌘Z` 是否完整还原；
//   - 真机场景 893 判 WKWebView 下的落盘形态。
//
// 判据一律落在 CM 源码（`readDocument`）：列表 marker 与行首空白在 live preview 里被
// widget 吃掉，DOM 文本读不到缩进；显示编号是复合编号，也判不出源码嵌套。
// 本场景不写像素基线（结构断言，不触发基线更新）。

interface Case {
  name: string;
  input: string;
  expected: string;
  cursorToken: string;
}

const CASES: Case[] = [
  {
    name: "9→10：子项 3 → 4 空格、孙项 6 → 7",
    input: "7. seven\n8. eight\n9. nine\n   1. child\n      1. grand\n10. ten",
    expected: "7. seven\n8. eight\n9. \n10. nine\n    1. child\n       1. grand\n11. ten",
    cursorToken: "eight",
  },
  {
    name: "99→100：子项 4 → 5 空格",
    input: "98. alpha\n99. bravo\n    1. child\n100. delta",
    expected: "98. alpha\n99. \n100. bravo\n     1. child\n101. delta",
    cursorToken: "alpha",
  },
];

async function openFile(page: Page, name: string, text: string): Promise<void> {
  await stubTauri(page, {
    entries: [{ path: name, kind: "file", size: text.length, mtime_ms: 0 }],
    files: { [name]: text },
  });
  await page.goto("/");
  await page.locator(`.ft-row[title="${name}"]`).click();
  await expectCurrentDoc(page, name);
}

/** 把光标放到 token 所在行行尾，并把焦点交给编辑器（editor 作用域绑定要求事件目标在它里面）。 */
async function cursorToLineEnd(page: Page, text: string, token: string): Promise<void> {
  const lineEnd = text.indexOf("\n", text.indexOf(token));
  const pos = lineEnd < 0 ? text.length : lineEnd;
  await page.evaluate((p) => {
    const view = (document.querySelector(".cm-content") as unknown as { cmTile: { root: { view: any } } }).cmTile
      .root.view;
    view.dispatch({ selection: { anchor: p } });
    view.focus();
  }, pos);
}

for (const item of CASES) {
  test(`Enter 自动重排后后代缩进同步：${item.name}`, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 800 });
    await openFile(page, "list-renumber.md", item.input);
    await cursorToLineEnd(page, item.input, item.cursorToken);

    await page.keyboard.press("Enter");
    await expect.poll(() => readDocument(page)).toBe(item.expected);

    // 一次 ⌘Z 必须回到按键前全文——修复与上游 renumber 在同一个事务里，不能被拆成两步。
    await page.keyboard.press("Meta+z");
    await expect.poll(() => readDocument(page)).toBe(item.input);
  });
}
