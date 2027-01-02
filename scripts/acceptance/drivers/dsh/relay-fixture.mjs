// 转接驱动两组自测共用的假 cua 与闸口依赖（不是测试文件，不进 `node --test` 清单）。
// 假对象按真实 cua 的形状给：顶层 listApps / getApp，应用对象 getWindows / getWindow / pressKey，
// 窗口对象 getAccessibilityTree / getScreenshot / invoke；另各放一个**不该被调用**的方法，
// 用来证明接收端的方法白名单真的在拦。
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Unix 套接字路径含两层随机目录。临时根在工作树内时用短相对路径；子进程继承 cwd。
export function relayTestDir() {
  const root = tmpdir();
  const relative = path.relative(process.cwd(), root);
  const base = relative.startsWith("..") ? root : relative;
  return mkdtempSync(path.join(base, "rt-"));
}

export const BUNDLE = "/private/tmp/lumir-acceptance/Lumir.app";
export const DAILY = "/Applications/Lumir.app";

export const TREE = [
  "AX scope=application offsets=UTF-16 bounds=global-points",
  '- [0] AXWindow subrole=AXStandardWindow "Lumir" @0,0 1200×800 actions=[AXRaise]',
  '  - [1] AXStaticText = "hello" @10,10 100×20',
].join("\n");

export const GUARD_DEPS = {
  readBundleInfo: (appPath) => ({
    bundleId: appPath === BUNDLE ? "com.lumir.app.acceptance" : "com.lumir.app",
    executable: "lumir",
  }),
  readProcessPath: () => null,
  realpath: (p) => p,
};

export const daily = { id: "com.lumir.app", identity: DAILY, pid: 14051, isRunning: true, displayName: "Lumir" };
export const testBuild = { id: "com.lumir.app.acceptance", identity: BUNDLE, pid: 4242, isRunning: true, displayName: "Lumir" };

export function fakeCua({ order = [], shotPath = "/tmp/lumir-relay-fake-shot.jpg", treeError = null, windowsDelayMs = 0 } = {}) {
  const apps = [daily, testBuild];
  const win = {
    windowId: "w1",
    async getAccessibilityTree(options) {
      order.push("tree:" + JSON.stringify(options ?? null));
      if (treeError) throw treeError;
      return TREE;
    },
    async getScreenshot() {
      order.push("shot");
      return { attachmentId: "a1", path: shotPath, width: 2, height: 2 };
    },
    async invoke(id) {
      order.push("invoke:" + id);
      return { dispatched: true };
    },
    async drag() {
      throw new Error("窗口 drag 不该被调用");
    },
  };
  const app = {
    appHandle: "h1",
    async getWindows() {
      order.push("getWindows");
      if (windowsDelayMs) await new Promise((r) => setTimeout(r, windowsDelayMs));
      return [
        { windowId: "w1", appName: "Lumir", title: "Lumir", bounds: { x: 0, y: 0, width: 1200, height: 800 }, isOnScreen: true, onCurrentSpace: true },
      ];
    },
    async getWindow(id) {
      order.push("getWindow:" + id);
      return win;
    },
    async pressKey(key, modifiers) {
      order.push("pressKey:" + key + "+" + JSON.stringify(modifiers ?? null));
      return { dispatched: true };
    },
    async launchApp() {
      throw new Error("应用 launchApp 不该被调用");
    },
  };
  return {
    order,
    async listApps() {
      return apps;
    },
    async getApp(selector) {
      order.push("getApp:" + selector);
      return app;
    },
    async findApps() {
      return apps;
    },
    async getState() {
      return { apps };
    },
    async getCapabilities() {
      return { platform: "macos" };
    },
    async launchApp() {
      throw new Error("顶层 launchApp 不该被调用");
    },
  };
}
