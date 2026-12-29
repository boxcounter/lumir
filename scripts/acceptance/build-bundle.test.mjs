// scripts/acceptance/build-bundle.test.mjs —— 验收 bundle 构建脚本的自测
// （change fix-acceptance-bundle-main-binary-dec20）。
//
// 覆盖：构建命令带 `--features acceptance-bundle`、整包 ad-hoc 签名（不再给内层钉身份）、
// LaunchServices 登记命令、产物形状判据（K4：主程序是带隔离入口的 Mach-O、无 `lumir-bin`、
// codesign Identifier = 本次 id 且 Info.plist 已绑定）对每种坏产物各自必红；以及 K1 / K2 的
// **源码级**防线（隔离 token 字面量只活在 feature 专属代码里、release 带开关即 compile_error!）。
// K1 / K2 的产物级读数（真 release 构建里检索字面量、真 cargo check 失败）是分钟级重构建，
// 由 `scripts/acceptance/check-bundle-feature.sh` 手跑，不进 quick。
//
// 纪律：全程对临时目录跑——不碰生产 token `/tmp/lumir-acceptance-isolate`、不跑 cargo / codesign。
//
// 跑法：node --test scripts/acceptance/build-bundle.test.mjs（经 check-suite.sh 进 quick 与 docs CI）
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import {
  assertBuiltBundle,
  buildCommand,
  codesignBindsInfoPlist,
  LSREGISTER,
  parseCodesignIdentifier,
  registerCommand,
  signCommands,
} from "./build-bundle.mjs";
import { ACCEPTANCE_BUNDLE_ID, BUNDLE_ISOLATION_TOKEN } from "./lib/app.mjs";
import { repoRoot } from "./lib/util.mjs";

const MACHO64 = Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0x00, 0x00, 0x01]);
const GOOD_CODESIGN = [
  "Executable=/x/Lumir.app/Contents/MacOS/lumir",
  `Identifier=${ACCEPTANCE_BUNDLE_ID}`,
  "Format=app bundle with Mach-O thin (arm64)",
  "CodeDirectory v=20400 size=1 flags=0x2(adhoc) hashes=1+7 location=embedded",
  "Signature=adhoc",
  "Info.plist entries=20",
].join("\n");

/** 造一份最小 .app：Info.plist（CFBundleExecutable=lumir）+ 主程序字节。 */
function fakeApp(executable, { extra = {} } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "lumir-build-bundle-"));
  const appPath = path.join(root, "Lumir.app");
  const macos = path.join(appPath, "Contents", "MacOS");
  mkdirSync(macos, { recursive: true });
  writeFileSync(path.join(appPath, "Contents", "Info.plist"), "<plist/>");
  writeFileSync(path.join(macos, "lumir"), executable);
  for (const [name, body] of Object.entries(extra)) writeFileSync(path.join(macos, name), body);
  const plist = path.join(appPath, "Contents", "Info.plist");
  const calls = [];
  const exec = (cmd, args) => {
    calls.push(cmd);
    assert.equal(cmd, "/usr/libexec/PlistBuddy");
    assert.deepEqual(args, ["-c", "Print :CFBundleExecutable", plist]);
    return "lumir\n";
  };
  return { root, appPath, exec, calls };
}

const goodBinary = () => Buffer.concat([MACHO64, Buffer.from(`\0padding\0${BUNDLE_ISOLATION_TOKEN}\0tail`)]);

test("构建命令：debug + 只出 .app + 带 acceptance-bundle feature + 构建期覆盖 identifier", () => {
  const [bin, args] = buildCommand("com.lumir.app.acceptance");
  assert.equal(bin, "pnpm");
  assert.deepEqual(args.slice(0, 5), ["tauri", "build", "--debug", "--bundles", "app"]);
  const f = args.indexOf("--features");
  const features = (args[f + 1] ?? "").split(",");
  assert.ok(f > 0 && features.includes("acceptance-bundle"), "漏了 feature 的产物没有隔离入口");
  assert.ok(features.includes("acceptance-tap-probe"), "漏了模拟 tap 探针 feature：simulateNotificationTap 场景会判 INVALID");
  assert.ok(!args.includes("--release"), "release 带该 feature 会编译失败，也不是验收构建");
  assert.equal(args[args.indexOf("--config") + 1], JSON.stringify({ identifier: "com.lumir.app.acceptance" }));
});

test("签名：只有一条整包 ad-hoc，不再给内层单独钉 identifier、不带 --deep", () => {
  const cmds = signCommands({ appPath: "/x/Lumir.app" });
  assert.deepEqual(cmds, [["--force", "--sign", "-", "/x/Lumir.app"]]);
});

test("LaunchServices 登记：lsregister -f <app>", () => {
  assert.deepEqual(registerCommand("/x/Lumir.app"), [LSREGISTER, ["-f", "/x/Lumir.app"]]);
});

test("codesign -dv 解析：Identifier 与 Info.plist 绑定", () => {
  assert.equal(parseCodesignIdentifier(GOOD_CODESIGN), ACCEPTANCE_BUNDLE_ID);
  assert.equal(parseCodesignIdentifier("Executable=/x\n"), null);
  assert.equal(codesignBindsInfoPlist(GOOD_CODESIGN), true);
  assert.equal(codesignBindsInfoPlist("Info.plist=not bound\n"), false);
});

test("产物形状（K4）：带隔离入口的 Mach-O + Identifier=本次 id + Info.plist 已绑定 ⇒ 通过", () => {
  const { root, appPath, exec, calls } = fakeApp(goodBinary());
  try {
    const out = assertBuiltBundle({ appPath, bundleId: ACCEPTANCE_BUNDLE_ID, exec, codesign: () => GOOD_CODESIGN });
    assert.equal(out.identifier, ACCEPTANCE_BUNDLE_ID);
    assert.equal(out.executablePath, path.join(appPath, "Contents", "MacOS", "lumir"));
    assert.equal(calls.length, 1, "主程序名必须从 Info.plist 的 CFBundleExecutable 读");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("产物形状（K4）：每种坏产物各自必红", () => {
  const cases = [
    ["旧 shell 包装", `#!/bin/sh\ncat ${BUNDLE_ISOLATION_TOKEN}\nexec lumir-bin\n`, {}, GOOD_CODESIGN, /不是 Mach-O/],
    ["漏了 feature（无隔离入口）", Buffer.concat([MACHO64, Buffer.from("no marker here")]), {}, GOOD_CODESIGN, /不含隔离入口/],
    ["残留 lumir-bin", goodBinary(), { "lumir-bin": "old" }, GOOD_CODESIGN, /残留旧包装/],
    ["Identifier 是别的 id", goodBinary(), {}, GOOD_CODESIGN.replace(ACCEPTANCE_BUNDLE_ID, "lumir-bin-55554944"), /Identifier/],
    ["Info.plist 未绑定", goodBinary(), {}, GOOD_CODESIGN.replace(/Info\.plist entries=\d+/, "Info.plist=not bound"), /绑定 Info.plist/],
  ];
  for (const [label, bytes, extra, sign, pattern] of cases) {
    const { root, appPath, exec } = fakeApp(bytes, { extra });
    try {
      assert.throws(
        () => assertBuiltBundle({ appPath, bundleId: ACCEPTANCE_BUNDLE_ID, exec, codesign: () => sign }),
        pattern,
        `${label} 必须判红`,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

test("默认路径：--config 只覆盖 identifier、仍登记 LaunchServices", () => {
  const [, args] = buildCommand(ACCEPTANCE_BUNDLE_ID);
  assert.equal(
    args[args.indexOf("--config") + 1],
    JSON.stringify({ identifier: ACCEPTANCE_BUNDLE_ID }),
    "--config 只覆盖 identifier，不夹带别的键",
  );
  assert.deepEqual(registerCommand("/x/Lumir.app"), [LSREGISTER, ["-f", "/x/Lumir.app"]], "默认路径保留 LaunchServices 登记");
});

// ── K1 / K2 的源码级防线 ─────────────────────────────────────────────────────────────

const srcDir = path.join(repoRoot(), "src-tauri", "src");

test("K1 源码级：token 字面量只在隔离模块的 feature 专属 enter() 里；模块只对 test / 该 feature 编译", () => {
  const lib = readFileSync(path.join(srcDir, "lib.rs"), "utf8");
  assert.match(lib, /#\[cfg\(any\(test, feature = "acceptance-bundle"\)\)\]\npub mod acceptance_isolation;/);
  const iso = readFileSync(path.join(srcDir, "acceptance_isolation.rs"), "utf8");
  const enterAt = iso.indexOf('#[cfg(feature = "acceptance-bundle")]\npub fn enter()');
  assert.ok(enterAt > 0, "enter() 必须整体挂在 feature cfg 下");
  const enterBody = iso.slice(enterAt, iso.indexOf("\n}\n", enterAt));
  const hits = iso.split(BUNDLE_ISOLATION_TOKEN).length - 1;
  assert.equal(hits, 1, "字面量在隔离模块里只能出现一次");
  assert.ok(enterBody.includes(BUNDLE_ISOLATION_TOKEN), "唯一一处必须在 enter() 内");
  const main = readFileSync(path.join(srcDir, "main.rs"), "utf8");
  assert.match(main, /#\[cfg\(feature = "acceptance-bundle"\)\]\n\s*lumir_lib::acceptance_isolation::enter\(\);\n\s*lumir_lib::run\(\);/, "enter() 必须在 run() 之前、且只在 feature 下调用");
});

test("K2 源码级：acceptance-bundle 与非 debug 同时出现即 compile_error!，且开关默认关", () => {
  const main = readFileSync(path.join(srcDir, "main.rs"), "utf8");
  assert.match(main, /#\[cfg\(all\(feature = "acceptance-bundle", not\(debug_assertions\)\)\)\]\ncompile_error!\(\s*"[^"]*acceptance-bundle[^"]*"\s*\);/);
  const cargo = readFileSync(path.join(repoRoot(), "src-tauri", "Cargo.toml"), "utf8");
  assert.match(cargo, /^acceptance-bundle = \[\]$/m);
  const defaults = /^default = \[(.*)\]$/m.exec(cargo)?.[1] ?? "";
  assert.ok(!defaults.includes("acceptance-bundle"), "不得进 default features");
});

// ── 模拟 tap 探针的源码级防线（change add-acceptance-tap-probe-dec23）──────────────────────
// 产物级读数（不带 feature 的构建里检索不到触发文件名 / 回执文件名 / `simulated` 字面量、
// release 带该 feature 即编译失败）是分钟级重构建，由 `scripts/acceptance/check-tap-probe-feature.sh`
// 手跑，不进 quick；这里钉源码级的同一批判据。

test("探针源码级：模块 / 调用点 / 日志字段都挂在 acceptance-tap-probe feature 下，且不进 default features", () => {
  const lib = readFileSync(path.join(srcDir, "lib.rs"), "utf8");
  assert.match(lib, /#\[cfg\(feature = "acceptance-tap-probe"\)\]\nmod acceptance_tap_probe;/, "模块必须整体挂在 feature 下");
  assert.match(lib, /#\[cfg\(feature = "acceptance-tap-probe"\)\]\n\s*acceptance_tap_probe::spawn\(\);/, "spawn 调用点必须在 feature 下");
  assert.match(
    lib,
    /#\[cfg\(not\(feature = "acceptance-tap-probe"\)\)\]\n\s*\{\n\s*let _ = request_id;\n\s*false\n\s*\}/,
    "生产构建里 click_is_simulated 恒 false",
  );
  const logging = readFileSync(path.join(srcDir, "logging.rs"), "utf8");
  // 白名单与写点由同一个 feature 门：不会出现「写了却不在白名单」而整条事件被丢弃的组合。
  assert.match(logging, /#\[cfg\(feature = "acceptance-tap-probe"\)\]\nfn cron_click_fields\(\) -> &'static \[&'static str\] \{\n\s*&\["task", "ok", "action", "error", "source", "simulated"\]/);
  assert.match(logging, /#\[cfg\(not\(feature = "acceptance-tap-probe"\)\)\]\nfn cron_click_fields\(\) -> &'static \[&'static str\] \{\n\s*&\["task", "ok", "action", "error", "source"\]/);
  const main = readFileSync(path.join(srcDir, "main.rs"), "utf8");
  assert.match(main, /#\[cfg\(all\(feature = "acceptance-tap-probe", not\(debug_assertions\)\)\)\]\ncompile_error!\(\s*"[^"]*acceptance-tap-probe[^"]*"\s*\);/);
  const cargo = readFileSync(path.join(repoRoot(), "src-tauri", "Cargo.toml"), "utf8");
  assert.match(cargo, /^acceptance-tap-probe = \[\]$/m);
  const defaults = /^default = \[(.*)\]$/m.exec(cargo)?.[1] ?? "";
  assert.ok(!defaults.includes("acceptance-tap-probe"), "不得进 default features");
});

test("探针走的是平台层同一个入队函数：归一化 + report_response，且源码里不出现 handle_click", () => {
  const probe = readFileSync(path.join(srcDir, "acceptance_tap_probe.rs"), "utf8");
  assert.match(probe, /crate::cron::normalize_action\(raw_action\)/, "动作归一化必须在链路里");
  assert.match(probe, /crate::notify::report_response\(request_id\.to_string\(\), action\.clone\(\)\)/, "入队必须走平台层同一个函数");
  const code = probe.replace(/\/\/.*$/gm, "");
  assert.ok(!/handle_click/.test(code), "探针不得绕过链路直接调 handle_click");
});

test("平台层入队函数的调用点只有三处（macOS delegate / 非 macOS 逐条等待 / 验收探针）——没有第二条注入路径", () => {
  const count = (file, pattern) =>
    readFileSync(path.join(srcDir, file), "utf8").split(pattern).length - 1;
  assert.equal(count("notify/macos.rs", "crate::notify::report_response("), 1, "delegate 一处");
  assert.equal(count("lib.rs", "notify::report_response("), 2, "非 macOS 逐条等待线程两处（tap / 自定义动作）");
  assert.equal(count("acceptance_tap_probe.rs", "crate::notify::report_response("), 1, "探针一处");
});
