// 通知中心面板开合态的只读探针（2026-12-20，场景 170 人工点击模式 INVALID 的修复）。
//
// 为什么不再用「NC 的 AX 树里有没有 AXWindow」判开合：macOS 27.3 上面板收起后 NotificationCenter
// 仍常驻一扇全屏 `AXWindow "Notification Center"`（subrole AXSystemDialog），里面是 AXScrollArea
// （可能还挂着在屏的提醒条目）与 0×0 的 `widgets-overlay-view`（2026-12-20 面板关闭态只读探查）。
// 因此条目有无也不能判开合；判据取 widgets-overlay-view 的尺寸（面板打开才铺开）。用 AXWindow 判，
// 收起后的残留窗会被当成「仍打开」，closeNotificationCenter 点两次时钟后判 INVALID。
//
// 本脚本只读（不发任何 AX 动作），每扇窗输出一行 JSON：
//   {"subrole":"…","w":…,"h":…,"overlayW":…,"overlayH":…,"scrollItems":…}
// 开合判定在 execute.mjs 的 classifyNotificationCenterPanel（纯函数，有单测）。
// 用法：swift ax-nc-panel.swift <NotificationCenter pid>
import ApplicationServices
import Foundation

func attr(_ e: AXUIElement, _ k: String) -> AnyObject? {
    var v: AnyObject?
    return AXUIElementCopyAttributeValue(e, k as CFString, &v) == .success ? v : nil
}
func children(_ e: AXUIElement) -> [AXUIElement] { (attr(e, "AXChildren") as? [AXUIElement]) ?? [] }
func size(_ e: AXUIElement) -> CGSize {
    var s = CGSize.zero
    if let v = attr(e, "AXSize") { AXValueGetValue(v as! AXValue, .cgSize, &s) }
    return s
}
func countDescendants(_ e: AXUIElement, depth: Int = 0) -> Int {
    if depth > 12 { return 0 }
    return children(e).reduce(0) { $0 + 1 + countDescendants($1, depth: depth + 1) }
}

guard CommandLine.arguments.count == 2, let pid = pid_t(CommandLine.arguments[1]) else {
    FileHandle.standardError.write("用法：swift ax-nc-panel.swift <pid>\n".data(using: .utf8)!)
    exit(2)
}
let app = AXUIElementCreateApplication(pid)
var windowsRef: AnyObject?
let err = AXUIElementCopyAttributeValue(app, "AXWindows" as CFString, &windowsRef)
if err != .success && err != .noValue {
    FileHandle.standardError.write("读 AXWindows 失败：\(err.rawValue)\n".data(using: .utf8)!)
    exit(1)
}
for w in (windowsRef as? [AXUIElement]) ?? [] {
    var overlay = CGSize(width: -1, height: -1)  // -1 = 没找到 widgets-overlay-view
    var editorButton = false  // 面板打开态才有的「编辑小组件」按钮（2026-12-21 真机开/合对照）
    var scrollItems = 0
    func walk(_ e: AXUIElement, _ d: Int) {
        if d > 6 { return }
        for c in children(e) {
            if (attr(c, "AXIdentifier") as? String) == "widgets-overlay-view" { overlay = size(c) }
            if (attr(c, "AXIdentifier") as? String) == "widget-editor-button" { editorButton = true }
            if (attr(c, "AXRole") as? String) == "AXScrollArea" { scrollItems += countDescendants(c) }
            walk(c, d + 1)
        }
    }
    walk(w, 0)
    let ws = size(w)
    let sub = (attr(w, "AXSubrole") as? String) ?? ""
    print("{\"subrole\":\"\(sub)\",\"w\":\(Int(ws.width)),\"h\":\(Int(ws.height)),\"overlayW\":\(Int(overlay.width)),\"overlayH\":\(Int(overlay.height)),\"scrollItems\":\(scrollItems),\"editorButton\":\(editorButton)}")
}
