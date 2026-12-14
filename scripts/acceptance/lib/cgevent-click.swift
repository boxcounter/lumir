// 套件的双击注入通道（M209）：用 CGEvent 显式投递带 clickState 的点击。
//
// 为什么需要它：KimiCU 的注入通道造不出 WKWebView 的 DOM `dblclick`——坐标 `count: 2`、
// AX 索引 `count: 2`（AXPress ×2）、两次独立 `click`、`drag_paths` 两条单点路径都试过（M184）；
// 而 `swift` + `CGEvent` 显式设 `kCGMouseEventClickState = 1 / 2` 能造出来（M209 实测：树行
// 的双击固定效果与图片 lightbox 遮罩打开两条独立判据同时成立）。见 README「已知边界」。
//
// 用法：swift cgevent-click.swift <x> <y> <mode> [pid | x2 y2]
//   mode 0 = 只把光标移到 (x,y)（不动鼠标键；用于收尾复位光标）
//   mode 1 = 单击（clickState=1）
//   mode 2 = 双击（clickState=1 然后 2，间隔 60ms）——**套件动作 `doubleClick` 用这条**
//   mode 3 = 双击变体（间隔 150ms + 两次事件各带独立 timestamp）
//   mode 4 = 双击变体：直接投给目标进程（CGEventPostToPid，需 pid）——绕开 window server 对
//            HID tap 事件的 clickCount 重算，用于区分「clickState 被丢」与「WKWebView 不认合成双击」
//   mode 5 = 拖拽（需 x2 y2）：leftMouseDown at (x,y) → 24 步 leftMouseDragged 插值到 (x2,y2) →
//            leftMouseUp——**套件动作 `drag` 用这条**（M228：KimiCU 的 drag 工具在 WKWebView 里
//            连文本选择都造不出来，与 dblclick 同一类注入边界）。**它的可用边界（M536 定案）**：
//            对原生滑块 / 文件树拖放 / 1px 抖动点击这类 DOM 控件目标成立；**在 CM 编辑器正文上
//            造不出任何文本选区**（裸拖 / 前置 hover / 段内短拖三变体 3/3 全败，带修饰 flag 的
//            点击——mode 6——也不延拓选区）。编辑器侧需要选区只用双击族（mode 2，套件动作
//            `doubleClick`）或键盘 chord（`⌘A` 本机不可行）——见 REVIEW.md 「编辑器选区双击族」条。
//   mode 10/11/12 = **拆开的按压序列**（change native-drag-reveal-scenario-dec14；套件动作 `pointer`）：
//            10 = leftMouseDown at (x,y)（按住，不抬起）；11 = 从 (x,y) 插值 leftMouseDragged 到 (x2,y2)
//            （不按下不抬起，须在 10 之后调用；按键状态由 window server 持有，跨进程有效）；
//            12 = leftMouseUp at (x,y)。给「按压中途采样」用——mode 5 一气呵成，中途无法读数。
//   mode 6 = 修饰键点击（需 mods [count]）：鼠标 down/up 带**修饰键 flags** 投递——DOM 侧因此拿到
//            `metaKey` / `ctrlKey` / `shiftKey` / `altKey` 为真的点击（与 Playwright 的
//            `click({ modifiers })` 同形）。**套件动作 `click` 的 `target.modifiers` 用这条**：
//            KimiCU 的 click 没有修饰键参数（工具 schema 实测），⌘-Click 只能走这里。
//            mods 是 `,` 分隔的 cmd|shift|ctrl|opt（别名集与执行器一侧同源）。
//   mode 8 = 滚轮（需 dy [dx]，单位 = 行）：光标先移到 (x,y)，再按拍投 `CGEvent` 的
//            scrollWheel（M669 真机标定：正数 = 上滚）。离散事件没有手势相位，WebKit 的
//            橡皮筋不一定触发。
//   mode 9 = **连续滚动手势**（需 dy [holdMs] [steps]，单位 = 像素）：began → changed ×N →
//            保持 holdMs → ended，带 `scrollWheelEventIsContinuous` 与
//            `scrollWheelEventScrollPhase`。began / holding / ended 另以
//            `phase=<名> ts_ms=<epoch ms>` 无缓冲写 stdout，外部探针据此只在 holding 相位截图。
//            给「越界回弹」这类只在手势相期间出现的视觉位移用；
//            hold 窗口内可从外部截图（结束后回弹）。正数 = 上滚，与 mode 8 同向。
//            scrollWheel（units = .line；wheel1 = 纵向、wheel2 = 横向）。**套件动作 `scroll`
//            的 wheel 兜底用这条**（M644）：KimiCU 的 scroll 在本 app 上从未产出过位移
//            （M252 / M379 的通道边界），滚轮注入因此是唯一能真正滚起来的通道。**dy 符号已
//            真机标定（M669；M667 的同点位 A/B）**：**正数 = 上滚**（视口向文档开头移动）——
//            `dy: +20` 让视口离开底部、「回到底部」浮钮浮现，`dy: -20` 不产生任何位移
//            （两张截图 sha256 相同）。与 KimiCU legacy `dy` 的约定同向，场景因此不取反。
//            会移动真实光标、要求目标窗口在前台**且是 key window**（上滚前先 `focusWindow
//            click: true`；M667 现场：启动即前台时窗口未必是 key，手势会整批不落地）。
// 坐标是 Quartz 全局坐标（原点 = 主屏左上角，单位 pt）；KimiCU 的 AX dump 不给这个空间
// （mode=ax 给窗口局部点、要加 window_bounds 原点；mode=full 给截图像素），换算在 execute.mjs 里。
//
// 副作用：会移动真实光标，并在前台窗口上产生真实点击。套件用它时先 `focusWindow` 拿前台。
import AppKit
import CoreGraphics
import Foundation

let args = CommandLine.arguments
guard args.count >= 4, let x = Double(args[1]), let y = Double(args[2]), let mode = Int(args[3]) else {
    FileHandle.standardError.write("usage: cgevent-click <x> <y> <mode 0|1|2|3|4|5|6|7|8|9> [pid | x2 y2 | mods [count] | dy [dx] | dy [holdMs] [steps]]\n".data(using: .utf8)!)
    exit(2)
}
let point = CGPoint(x: x, y: y)
let source = CGEventSource(stateID: .hidSystemState)

@inline(__always) func post(_ event: CGEvent?) {
    event?.post(tap: .cghidEventTap)
}

/// 同一序列但**直接投给目标进程**（绕开 window server 的 HID tap 路径）。
@inline(__always) func clickToPid(_ p: CGPoint, clickCount: Int64, pid: pid_t) {
    let down = CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left)
    let up = CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left)
    for e in [down, up] { e?.setIntegerValueField(.mouseEventClickState, value: clickCount) }
    down?.postToPid(pid)
    usleep(25_000)
    up?.postToPid(pid)
}

@inline(__always) func moveCursor(_ p: CGPoint) {
    post(CGEvent(mouseEventSource: source, mouseType: .mouseMoved, mouseCursorPosition: p, mouseButton: .left))
}

/// 一次完整的按下/抬起，两次事件都带同一个显式 clickCount。
@inline(__always) func click(_ p: CGPoint, clickCount: Int64, useTimestamp: Bool = false) {
    let down = CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left)
    let up = CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left)
    for e in [down, up] {
        e?.setIntegerValueField(.mouseEventClickState, value: clickCount)
        if useTimestamp { e?.timestamp = clock_gettime_nsec_np(CLOCK_UPTIME_RAW) }
    }
    post(down)
    usleep(25_000)
    post(up)
}

/// 修饰键别名 → CGEventFlags（M379，mode 6）。别名集与执行器一侧（execute.mjs 的
/// MODIFIER_ALIASES）同源：`meta`/`cmd` 都是 ⌘。
func modifierFlags(_ names: [String]) -> CGEventFlags {
    var flags: CGEventFlags = []
    for name in names {
        switch name.lowercased() {
        case "meta", "cmd", "command", "super": flags.insert(.maskCommand)
        case "shift": flags.insert(.maskShift)
        case "control", "ctrl": flags.insert(.maskControl)
        case "alt", "option", "opt": flags.insert(.maskAlternate)
        default: break
        }
    }
    return flags
}

/// 带修饰键 flag 的点击（M379，mode 6）：down/up 两次事件都带同一组 flags——WebKit 的
/// `MouseEvent.metaKey` 等取自该事件的 `NSEvent.modifierFlags`，因此无需真的按下修饰键。
@inline(__always) func clickWithFlags(_ p: CGPoint, clickCount: Int64, flags: CGEventFlags) {
    let down = CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left)
    let up = CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left)
    for e in [down, up] {
        e?.flags = flags
        e?.setIntegerValueField(.mouseEventClickState, value: clickCount)
    }
    post(down)
    usleep(25_000)
    post(up)
}

/// 修饰键 flag → 左键 keycode（与 cgevent-key.swift 同一张表）。mode 6 只把 flags 挂在鼠标
/// 事件上，WebKit 读 `NSEvent.modifierFlags` 时同时受**事件源残留 flags** 影响：投完一次
/// Meta-Click 后 `CGEventSource.flagsState(.combinedSessionState)` 会停在 Command 上，后续
/// 普通点击 / 键入被当成 ⌘-点击、⌘X（真机 r1 的 899 现场：普通点击开出新标签、键入 x 落地 0 次）。
/// 因此 mode 6 结束必须逐个抬起用到的修饰键，并自检残留为零。
let modifierKeys: [(CGEventFlags, CGKeyCode, String)] = [
    (.maskControl, 59, "control"), (.maskShift, 56, "shift"),
    (.maskAlternate, 58, "option"), (.maskCommand, 55, "command"),
]
let modifierMask: CGEventFlags = [.maskShift, .maskControl, .maskAlternate, .maskCommand]

@inline(__always) func releaseModifierFlags(_ flags: CGEventFlags, source: CGEventSource?) {
    for (flag, keycode, _) in modifierKeys where flags.contains(flag) {
        if let release = CGEvent(keyboardEventSource: source, virtualKey: keycode, keyDown: false) {
            release.flags = []
            release.post(tap: .cghidEventTap)
            usleep(8_000)
        }
    }
}

let before = CGEvent(source: nil)?.location ?? .zero
moveCursor(point)
usleep(150_000)

switch mode {
case 0:
    break
case 1:
    click(point, clickCount: 1)
case 2:
    click(point, clickCount: 1)
    usleep(60_000)
    click(point, clickCount: 2)
case 3:
    click(point, clickCount: 1, useTimestamp: true)
    usleep(150_000)
    click(point, clickCount: 2, useTimestamp: true)
case 4:
    guard args.count >= 5, let target = pid_t(args[4]) else {
        FileHandle.standardError.write("mode 4 需要第 5 个参数：目标 pid\n".data(using: .utf8)!)
        exit(2)
    }
    clickToPid(point, clickCount: 1, pid: target)
    usleep(60_000)
    clickToPid(point, clickCount: 2, pid: target)
case 5:
    guard args.count >= 6, let x2 = Double(args[4]), let y2 = Double(args[5]) else {
        FileHandle.standardError.write("mode 5 需要第 5/6 个参数：拖拽终点 x2 y2\n".data(using: .utf8)!)
        exit(2)
    }
    let to = CGPoint(x: x2, y: y2)
    post(CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left))
    usleep(80_000)
    let dragSteps = 24
    for i in 1...dragSteps {
        let p = CGPoint(
            x: point.x + (to.x - point.x) * Double(i) / Double(dragSteps),
            y: point.y + (to.y - point.y) * Double(i) / Double(dragSteps),
        )
        post(CGEvent(mouseEventSource: source, mouseType: .leftMouseDragged, mouseCursorPosition: p, mouseButton: .left))
        usleep(12_000)
    }
    usleep(40_000)
    post(CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: to, mouseButton: .left))
case 10:
    post(CGEvent(mouseEventSource: source, mouseType: .leftMouseDown, mouseCursorPosition: point, mouseButton: .left))
    usleep(80_000)
    print("pointer-down x=\(Int(point.x)) y=\(Int(point.y))")
case 11:
    guard args.count >= 6, let x2 = Double(args[4]), let y2 = Double(args[5]) else {
        FileHandle.standardError.write("mode 11 需要第 5/6 个参数：移动终点 x2 y2\n".data(using: .utf8)!)
        exit(2)
    }
    let to = CGPoint(x: x2, y: y2)
    let moveSteps = 24
    for i in 1...moveSteps {
        let p = CGPoint(
            x: point.x + (to.x - point.x) * Double(i) / Double(moveSteps),
            y: point.y + (to.y - point.y) * Double(i) / Double(moveSteps),
        )
        post(CGEvent(mouseEventSource: source, mouseType: .leftMouseDragged, mouseCursorPosition: p, mouseButton: .left))
        usleep(12_000)
    }
    usleep(40_000)
    print("pointer-move x=\(Int(point.x)) y=\(Int(point.y)) -> x=\(Int(to.x)) y=\(Int(to.y))")
case 12:
    post(CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: point, mouseButton: .left))
    usleep(40_000)
    print("pointer-up x=\(Int(point.x)) y=\(Int(point.y))")
case 6:
    guard args.count >= 5 else {
        FileHandle.standardError.write("mode 6 需要第 5 个参数：修饰键清单（`,` 分隔的 cmd|shift|ctrl|opt）\n".data(using: .utf8)!)
        exit(2)
    }
    let names = args[4].split(separator: ",").map(String.init).filter { !$0.isEmpty }
    let flags = modifierFlags(names)
    guard !flags.isEmpty else {
        FileHandle.standardError.write("mode 6 的修饰键清单里没有已知键（cmd|shift|ctrl|opt 及其别名），实际 \"\(args[4])\"\n".data(using: .utf8)!)
        exit(2)
    }
    let count = args.count >= 6 ? (Int64(args[5]) ?? 1) : 1
    clickWithFlags(point, clickCount: count, flags: flags)
    releaseModifierFlags(flags, source: source)
    usleep(50_000)
    let leftover = CGEventSource.flagsState(.combinedSessionState).intersection(modifierMask)
    if !leftover.isEmpty {
        let remaining = modifierKeys.filter { leftover.contains($0.0) }.map { $0.2 }.joined(separator: "+")
        FileHandle.standardError.write(
            "mode 6 修饰位没有复位（残留：\(remaining)）——后续普通点击 / 键入会被当成 chord，拒绝按已投递返回\n".data(using: .utf8)!
        )
        exit(5)
    }
    print("click-with-flags x=\(Int(point.x)) y=\(Int(point.y)) flags=0x\(String(flags.rawValue, radix: 16)) count=\(count) flags-cleared")
case 8:
    // 滚轮注入（M644）：按拍投 `scrollWheel`。dy / dx 的符号已真机标定（M669）：正数 = 上滚
    // （头注释同口径）。分多拍而不是单发一个大 delta——单发在 WKWebView 的滚动容器里常被钳成
    // 一小段，多拍与真实滚轮的增量序列更接近。
    guard args.count >= 5, let totalY = Int32(args[4]) else {
        FileHandle.standardError.write("mode 8 需要第 5 个参数：纵向行数 dy（可带第 6 个：横向 dx）\n".data(using: .utf8)!)
        exit(2)
    }
    let totalX: Int32 = args.count >= 6 ? (Int32(args[5]) ?? 0) : 0
    guard totalY != 0 || totalX != 0 else {
        FileHandle.standardError.write("mode 8 的 dy / dx 都是 0（等价于「没滚」）\n".data(using: .utf8)!)
        exit(2)
    }
    let wheelSteps = 12
    var sentY: Int32 = 0
    var sentX: Int32 = 0
    for i in 1...wheelSteps {
        let targetY = Int32((Double(totalY) * Double(i) / Double(wheelSteps)).rounded())
        let targetX = Int32((Double(totalX) * Double(i) / Double(wheelSteps)).rounded())
        let stepY = targetY - sentY
        let stepX = targetX - sentX
        sentY = targetY
        sentX = targetX
        if stepY == 0 && stepX == 0 { continue }
        let wheel = CGEvent(
            scrollWheelEvent2Source: source,
            units: .line,
            wheelCount: 2,
            wheel1: stepY,
            wheel2: stepX,
            wheel3: 0,
        )
        wheel?.post(tap: .cghidEventTap)
        usleep(16_000)
    }
case 9:
    // 连续滚动手势（越界回弹的复现通道）：相位 began(1) / changed(2) / ended(4)，单位像素。
    // 保持窗口内不结束手势，外部可截图；结束后 WebKit 回弹，截图与静止态应逐像素回到原位。
    guard args.count >= 5, let totalY = Int32(args[4]) else {
        FileHandle.standardError.write("mode 9 需要第 5 个参数：纵向像素 dy（可带第 6 个 holdMs、第 7 个 steps）\n".data(using: .utf8)!)
        exit(2)
    }
    guard totalY != 0 else {
        FileHandle.standardError.write("mode 9 的 dy 是 0（等价于「没滚」）\n".data(using: .utf8)!)
        exit(2)
    }
    let holdMs = args.count >= 6 ? max(0, Int32(args[5]) ?? 800) : 800
    let steps = max(1, args.count >= 7 ? (Int32(args[6]) ?? 40) : 40)
    func postPhase(_ delta: Int32, _ phase: Int64) {
        let event = CGEvent(
            scrollWheelEvent2Source: source,
            units: .pixel,
            wheelCount: 2,
            wheel1: delta,
            wheel2: 0,
            wheel3: 0,
        )
        event?.setIntegerValueField(.scrollWheelEventIsContinuous, value: 1)
        event?.setIntegerValueField(.scrollWheelEventScrollPhase, value: phase)
        event?.post(tap: .cghidEventTap)
    }
    func emitPhase(_ phase: String) {
        let line = "phase=\(phase) ts_ms=\(Int64(Date().timeIntervalSince1970 * 1000))\n"
        FileHandle.standardOutput.write(line.data(using: .utf8)!)
    }
    postPhase(0, 1) // began
    emitPhase("began")
    var sentY: Int32 = 0
    for i in 1...steps {
        let targetY = Int32((Double(totalY) * Double(i) / Double(steps)).rounded())
        let stepY = targetY - sentY
        sentY = targetY
        if stepY != 0 { postPhase(stepY, 2) }
        usleep(16_000)
    }
    emitPhase("holding")
    usleep(useconds_t(Double(holdMs) * 1000))
    postPhase(0, 4) // ended
    emitPhase("ended")
default:
    FileHandle.standardError.write("unknown mode \(mode)\n".data(using: .utf8)!)
    exit(2)
}

usleep(120_000)
let after = CGEvent(source: nil)?.location ?? .zero
let front = NSWorkspace.shared.frontmostApplication?.localizedName ?? "?"
print("mode=\(mode) target=\(Int(point.x)),\(Int(point.y)) cursor_before=\(Int(before.x)),\(Int(before.y)) cursor_after=\(Int(after.x)),\(Int(after.y)) frontmost=\(front)")
