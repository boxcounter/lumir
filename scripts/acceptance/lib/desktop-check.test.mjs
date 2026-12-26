import assert from "node:assert/strict";
import test from "node:test";
import { assertDesktopUnlocked, pauseActivityGuard } from "./desktop-check.mjs";

test("锁定、无信号或多会话不猜为已解锁", () => {
  assert.doesNotThrow(() => assertDesktopUnlocked(() => '"IOConsoleLocked" = No'));
  for (const input of ["", '"IOConsoleLocked" = Yes', '"IOConsoleLocked" = NotReadable',
    '"IOConsoleLocked" = No "IOConsoleLocked" = Yes']) {
    assert.throws(() => assertDesktopUnlocked(() => input), /桌面锁定/);
  }
});

test("保存中途有过输入，即使随后又空闲一段时间也不能退出", () => {
  let time = 0, last = -3000, missing = false;
  const check = pauseActivityGuard({ now: () => time, read: args => args[0] === "-n" ?
    '"IOConsoleLocked" = No' : missing ? "" : `"HIDIdleTime" = ${(time - last) * 1e6}` });
  check(); time = 300; check();
  last = 500; time = 5000;
  assert.throws(check, /用户活动/);
  last = 4999; assert.throws(check, /用户活动/);
  missing = true; assert.throws(check, /无法确认/);
});
