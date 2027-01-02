// change blank-line-whitespace-markers-dec19：layoutProbe 命令白名单转发的单测（wsMarks 不能丢）。
//
// 真机 1308 的 14 条 ws 断言全 FAIL，但截图里 WKWebView 实际画出了 → / ·；报告只有既有字段、没有 ws_*。
// 根因：Vite dev server 的 acceptanceLayoutProbe 在 POST /command 时自己重建 command 白名单对象，
// 漏转 wsMarks —— runner 发对了、driver 的 cmd.wsMarks 却恒 undefined。
// 修复把形状白名单收进 scripts/acceptance/lib/layout-command-relay.ts（唯一实现），vite.config.ts 调用它；
// 本测对 relayLayoutCommand 做行为断言（wsMarks:true → 原样保留；缺省 / false → 不造字段），
// 并核对 vite.config.ts 的接线未被绕过。
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { relayLayoutCommand } from "../../scripts/acceptance/lib/layout-command-relay.ts";
import { acceptanceViteOverlay } from "../../scripts/acceptance/vite-probes.ts";

test("relayLayoutCommand：wsMarks:true 原样进 driver 命令（参数没传到即判红）", () => {
  const relayed = relayLayoutCommand({ id: "probe-ws", line: 2, wsMarks: true });
  assert.deepEqual(relayed, { id: "probe-ws", line: 2, wsMarks: true });
  // 与既有字段共存时一个都不能丢
  assert.deepEqual(
    relayLayoutCommand({ id: "probe-all", line: 3, indent: { markerLine: 1, k: 2, bodyUnits: 2 }, container: { extra: 1 }, reveal: { anchor: "x" }, wsMarks: true }),
    { id: "probe-all", line: 3, indent: { markerLine: 1, k: 2, bodyUnits: 2 }, container: { extra: 1 }, reveal: { anchor: "x" }, wsMarks: true },
  );
});

test("relayLayoutCommand：只转发 wsMarks === true（缺失 / false 不得凭空造字段）；未知键不转发", () => {
  assert.deepEqual(relayLayoutCommand({ id: "probe-no-ws", line: 2 }), { id: "probe-no-ws", line: 2 });
  assert.deepEqual(relayLayoutCommand({ id: "probe-false", line: 2, wsMarks: false }), { id: "probe-false", line: 2 });
  assert.deepEqual(relayLayoutCommand({ id: "probe-obj", line: 2, wsMarks: { count: 3 } }), { id: "probe-obj", line: 2 });
  const withExtra = { id: "probe-unknown", line: 2, bogus: 1 };
  assert.deepEqual(relayLayoutCommand(withExtra), { id: "probe-unknown", line: 2 });
});

test("vite-probes.ts 的 acceptanceLayoutProbe 走 relayLayoutCommand 唯一实现，且被 vite.config.ts 挂载", () => {
  const viteSource = readFileSync(new URL("../../vite.config.ts", import.meta.url), "utf8");
  assert.match(viteSource, /from "\.\/scripts\/acceptance\/vite-probes\.ts"/);
  assert.match(viteSource, /acceptanceViteOverlay\(\)/);
  const source = readFileSync(new URL("../../scripts/acceptance/vite-probes.ts", import.meta.url), "utf8");
  assert.match(source, /import \{ relayLayoutCommand \} from "\.\/lib\/layout-command-relay\.ts";/);
  const start = source.indexOf("function acceptanceLayoutProbe()");
  assert.ok(start >= 0, "scripts/acceptance/vite-probes.ts 必须仍有 acceptanceLayoutProbe");
  const layoutBody = source.slice(start, source.indexOf("\nfunction ", start + 1));
  assert.match(layoutBody, /command = relayLayoutCommand\(body\);/);
  // 旧的内联白名单若在 acceptanceLayoutProbe 里复活并与 helper 分叉，同样判红
  assert.doesNotMatch(layoutBody, /command = \{/);
});

test("验收探针按需注入：模块路径实际可读，生产与普通开发不挂载", (t) => {
  const flags = ["IME", "VAULT_OPEN", "LAYOUT", "SCROLL_PROBE", "STYLE_PROBE", "QUOTE_PROBE", "PARTIAL_TREE", "EDITOR_WITNESS"];
  const seen = new Set<string>();
  // partial-tree 在装配时会清旧记录，只传本测试新建的空目录。
  const home = mkdtempSync(join(tmpdir(), "probe-xdg-"));
  t.after(() => rmdirSync(home));
  const acceptance = { LUMIR_ACCEPTANCE_PORT: "1430", XDG_CONFIG_HOME: home };
  assert.equal(acceptanceViteOverlay(acceptance).plugins.length, 0);
  for (const flag of flags) {
    const enabled = { [`LUMIR_ACCEPTANCE_${flag}`]: "1" };
    assert.equal(acceptanceViteOverlay(enabled).plugins.length, 0);
    const { plugins } = acceptanceViteOverlay({ ...acceptance, ...enabled });
    assert.equal(plugins.length, 1, flag);
    assert.equal(plugins[0].apply, "serve");
    const modules = plugins[0].transformIndexHtml().filter((tag) => tag.attrs?.type === "module");
    assert.equal(modules.length, 1, flag);
    const src = modules[0].attrs?.src;
    assert.ok(src, flag);
    assert.match(src, /^\/scripts\/acceptance\/dev-probe\/[\w-]+\.mjs$/);
    assert.ok(readFileSync(new URL(`../..${src}`, import.meta.url), "utf8").length > 0, src);
    seen.add(src);
  }
  assert.equal(seen.size, flags.length);
});
