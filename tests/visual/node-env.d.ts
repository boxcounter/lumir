// tests/visual 是自包含子项目（独立 lockfile，不进根 workspace），未装 @types/node；
// 但 scenes/*.ts 与 playwright.config.ts 是 Node 端执行的 spec（读 fixture、写探针读数、
// 起 vite dev server、读环境变量）。本文件补齐用到的那一小撮 Node API 的环境声明，让
// tests/visual/tsconfig.json 的 tsc --noEmit 在零新增依赖下通过。若将来允许改
// tests/visual/package.json，应换正装 @types/node 并删除本文件。
declare module "node:assert/strict" {
  interface Assert {
    ok(value: unknown, message?: string): asserts value;
    equal(actual: unknown, expected: unknown, message?: string): void;
  }
  const assert: Assert;
  export default assert;
}
declare module "node:fs" {
  export function readFileSync(path: string | URL, encoding: string): string;
  export function writeFileSync(path: string | URL, data: string): void;
  export function mkdirSync(path: string | URL, options: { recursive: boolean }): void;
  /** M280：playwright.config.ts 用它判「本机有没有 Playwright 的 webkit 构建」（CI 只装
   *  chromium，缺构建时那个 project 不挂）。 */
  export function existsSync(path: string | URL): boolean;
  /** playwright.config.ts 的跑道分道：扫 scenes/ 下的 spec 文件名。 */
  export function readdirSync(path: string | URL): string[];
  /** 空白行标记 spec 的源码静态清扫：递归列出 src 下文件、区分目录项。 */
  export function statSync(path: string | URL): { isDirectory(): boolean };
}
declare module "node:os" {
  /** playwright.config.ts 的 parallel 段缺省 worker 数（核数的一半）。 */
  export function availableParallelism(): number;
}
declare module "node:path" {
  export function join(...parts: string[]): string;
  export function resolve(...parts: string[]): string;
  export function dirname(p: string): string;
  export function basename(p: string): string;
}
declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}
declare module "node:zlib" {
  export function inflateSync(data: Uint8Array): Buffer;
}
declare class Buffer extends Uint8Array {
  static from(data: ArrayLike<number>): Buffer;
  static alloc(size: number): Buffer;
  static concat(list: readonly Uint8Array[]): Buffer;
  readUInt32BE(offset: number): number;
  toString(encoding?: string, start?: number, end?: number): string;
  subarray(start?: number, end?: number): Buffer;
}
declare var process: {
  cwd(): string;
  env: Record<string, string | undefined>;
};
