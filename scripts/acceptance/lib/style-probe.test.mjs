// style-probe.mjs 的判据单测（change unify-selection-focus-style-dec16）。
//   node --test scripts/acceptance/lib/style-probe.test.mjs
// 反向必红：同一条 judgeStyleProbe 判据在变异读数上判假。

import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeStyleProbe } from "./style-probe.mjs";

const base = (focused) => ({ inputSource: "pointer", focused });
const SESSION_NONE = { tag: "button", classes: ["lumir-hp-session"], outlineStyle: "none", outlineWidth: "0px", outlineColor: "rgb(33, 32, 26)", outlineOffset: "0px", color: "rgb(33, 32, 26)", backgroundColor: "rgba(0, 0, 0, 0)", boxShadow: "none", sel: "rgb(232, 231, 225)", ring: "rgb(33, 32, 26) 0px 0px 0px 1px inset" };

test("鼠标关闭后无框：通过；残留 UA 焦点环：判红", () => {
  assert.deepEqual(judgeStyleProbe(base(SESSION_NONE), { inputSource: "pointer", focusedClass: "lumir-hp-session", outline: "none" }), []);
  const ua = { ...SESSION_NONE, outlineStyle: "auto", outlineWidth: "5px", outlineColor: "rgb(0, 103, 244)" };
  assert.equal(judgeStyleProbe(base(ua), { outline: "none" }).length, 1);
});

test("键盘关闭后 1px currentColor：通过；颜色不是 currentColor 或宽 2px：判红", () => {
  const thin = { ...SESSION_NONE, outlineStyle: "solid", outlineWidth: "1px", outlineOffset: "1px" };
  assert.deepEqual(judgeStyleProbe({ inputSource: "keyboard", focused: thin }, { inputSource: "keyboard", outline: "thin-currentColor" }), []);
  assert.equal(judgeStyleProbe({ inputSource: "keyboard", focused: { ...thin, outlineColor: "rgb(58, 95, 205)" } }, { outline: "thin-currentColor" }).length, 1);
  assert.equal(judgeStyleProbe({ inputSource: "keyboard", focused: { ...thin, outlineWidth: "2px" } }, { outline: "thin-currentColor" }).length, 1);
  assert.equal(judgeStyleProbe({ inputSource: "pointer", focused: thin }, { inputSource: "keyboard" }).length, 1);
});

test("游标行：--sel + 内描边且无框通过；缺描边 / 叠框 / 底色不符各判红", () => {
  const row = { ...SESSION_NONE, classes: ["lumir-hp-sesspop-history"], backgroundColor: SESSION_NONE.sel, boxShadow: SESSION_NONE.ring };
  assert.deepEqual(judgeStyleProbe(base(row), { cursorRow: true, focusedClass: "lumir-hp-sesspop-history" }), []);
  assert.equal(judgeStyleProbe(base({ ...row, boxShadow: "none" }), { cursorRow: true }).length, 1);
  assert.equal(judgeStyleProbe(base({ ...row, outlineStyle: "solid", outlineWidth: "1px" }), { cursorRow: true }).length, 1);
  assert.equal(judgeStyleProbe(base({ ...row, backgroundColor: "rgba(0, 0, 0, 0)" }), { cursorRow: true }).length, 1);
});

test("焦点不在元素上：需要焦点的判据判红；outline none 无元素可画框，成立", () => {
  assert.equal(judgeStyleProbe({ inputSource: "pointer", focused: null }, { outline: "thin-currentColor" }).length, 1);
  assert.equal(judgeStyleProbe({ inputSource: "pointer", focused: null }, { cursorRow: true }).length, 1);
  assert.deepEqual(judgeStyleProbe({ inputSource: "pointer", focused: null }, { outline: "none" }), []);
});
