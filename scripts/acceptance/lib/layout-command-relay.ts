// Vite dev server 的验收 layoutProbe「POST /command -> driver 命令」白名单转发（唯一实现）。
//
// 这里漏登记一个字段的代价：runner 把字段发对了、driver 的 cmd.<field> 却恒 undefined，报告里
// 完全没有新字段。真机 1308 的 14 条 ws 断言全 FAIL、截图里却明明画出了 → / · 就是这条路径丢了
// wsMarks（change blank-line-whitespace-markers-dec19）。tests/unit/acceptance-layout-probe-relay.test.ts
// 直接调用本函数并断言 Vite 接线，漏转即判红。
//
// 只做「形状白名单」，不做必填 / 类型校验——validateLayoutCommand（runner 侧）与 driver 各自判。

export interface LayoutProbeCommandBody {
  id?: unknown;
  line?: unknown;
  indent?: unknown;
  container?: unknown;
  reveal?: unknown;
  wsMarks?: unknown;
}

export interface RelayedLayoutProbeCommand {
  id: unknown;
  line: unknown;
  indent?: unknown;
  container?: unknown;
  reveal?: unknown;
  wsMarks?: true;
}

export function relayLayoutCommand(body: LayoutProbeCommandBody): RelayedLayoutProbeCommand {
  return {
    id: body.id,
    line: body.line,
    // 可选 indent（change show-list-leading-whitespace-dec12）：原样转交对象。
    ...(body.indent && typeof body.indent === "object" ? { indent: body.indent } : {}),
    // 容器链行的列带读数（change show-quote-leading-whitespace-dec13）：与 indent 同一转发口径。
    ...(body.container && typeof body.container === "object" ? { container: body.container } : {}),
    // 按压期间布局不动的读数（change native-drag-reveal-scenario-dec14）：同一转发口径。
    ...(body.reveal && typeof body.reveal === "object" ? { reveal: body.reveal } : {}),
    // 光标行空白标记只读读数（change blank-line-whitespace-markers-dec19）：only true。
    ...(body.wsMarks === true ? { wsMarks: true as const } : {}),
  };
}
