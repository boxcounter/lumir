// tests/unit 是 Node 端执行的 TypeScript（node:test 用例 + 测试替身），未装 @types/node
// （本层零新增依赖）。本文件按 tests/visual/node-env.d.ts 的同一口径，补齐用到的这一小撮
// Node API 的环境声明，让 tsconfig.json 的 tsc --noEmit 能跑。
// 若将来允许加 devDependency，应换正装 @types/node 并删除本文件。
declare module "node:test" {
  export interface TestContext {
    name: string;
    diagnostic(message: string): void;
  }
  export function test(name: string, fn: (t: TestContext) => void | Promise<void>): void;
  export function after(fn: () => void | Promise<void>): void;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export const mock: {
    timers: {
      enable(options?: { apis?: string[]; now?: number | Date }): void;
      tick(ms: number): void;
      runAll(): void;
      reset(): void;
    };
  };
}

declare module "node:assert/strict" {
  interface Assert {
    ok(value: unknown, message?: string): asserts value;
    equal(actual: unknown, expected: unknown, message?: string): void;
    notEqual(actual: unknown, expected: unknown, message?: string): void;
    deepEqual(actual: unknown, expected: unknown, message?: string): void;
    notDeepEqual(actual: unknown, expected: unknown, message?: string): void;
    match(value: string, pattern: RegExp, message?: string): void;
    doesNotMatch(value: string, pattern: RegExp, message?: string): void;
    throws(fn: () => unknown, expected?: RegExp | string, message?: string): void;
    doesNotThrow(fn: () => unknown, message?: string): void;
  }
  const assert: Assert;
  export default assert;
}

// 用例读仓内文本 fixture（如 文案-Copy.md 的 deck 表格行）用到的两个读点。
declare module "node:fs" {
  export function existsSync(path: URL | string): boolean;
  export function readFileSync(path: URL | string, encoding: "utf8"): string;
  export function readdirSync(path: URL | string): string[];
  export function statSync(path: URL | string): { isDirectory(): boolean; isFile(): boolean };
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function mkdtempSync(prefix: string): string;
  export function writeFileSync(path: string, data: string): void;
  export function rmSync(path: string, options?: { recursive?: boolean; force?: boolean }): void;
}

declare module "node:path" {
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
  export function relative(from: string, to: string): string;
  export function dirname(p: string): string;
  export function basename(p: string): string;
  export function isAbsolute(p: string): boolean;
  const path: {
    join: typeof join;
    resolve: typeof resolve;
    relative: typeof relative;
    dirname: typeof dirname;
    basename: typeof basename;
    isAbsolute: typeof isAbsolute;
  };
  export default path;
}

// 登记表对账单测解析偏离跟踪指针时问 git 要主检出根（git 外的 .local 在主检出里，worktree 里没有）。
declare module "node:child_process" {
  export function execFileSync(
    file: string,
    args: string[],
    options: { cwd?: string; encoding: "utf8"; stdio?: Array<"ignore" | "pipe"> },
  ): string;
}

declare module "node:os" {
  export function tmpdir(): string;
}

declare module "node:url" {
  export function fileURLToPath(url: URL | string): string;
}

declare var process: {
  version: string;
  env: Record<string, string | undefined>;
  exitCode?: number;
  exit(code?: number): never;
};

// flush 微任务链用（mock timers 只接管 setTimeout，setImmediate 仍是 Node 原生的）。
declare function setImmediate(callback: (...args: unknown[]) => void, ...args: unknown[]): unknown;
