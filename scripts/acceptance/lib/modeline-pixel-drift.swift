// 比较两张同窗口截图里 modeline 的上边界位置，判定合成层回弹。
// 用法：swift modeline-pixel-drift.swift <rest.png> <hold.png>
// 输出 JSON；deltaPx 绝对值 > 2 时退出 1，图片或边界不可读时退出 2。
import AppKit
import Foundation

func fail(_ message: String) -> Never {
  FileHandle.standardError.write("\(message)\n".data(using: .utf8)!)
  exit(2)
}

func load(_ path: String) -> NSBitmapImageRep {
  guard let data = FileManager.default.contents(atPath: path), let image = NSBitmapImageRep(data: data) else {
    fail("无法读取 \(path)")
  }
  return image
}

func luminance(_ image: NSBitmapImageRep, _ x: Int, _ y: Int) -> Double {
  guard let color = image.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB) else { return 0 }
  return 0.2126 * Double(color.redComponent) + 0.7152 * Double(color.greenComponent) + 0.0722 * Double(color.blueComponent)
}

struct SampledImage {
  let width: Int
  let height: Int
  let xs: [Int]
  let rows: [[Double]]

  init(_ image: NSBitmapImageRep) {
    width = image.pixelsWide
    height = image.pixelsHigh
    guard width > 100, height > 200 else { fail("图片尺寸过小：\(width)×\(height)") }
    let sampledXs = Array(stride(from: 48, to: width - 48, by: 12))
    xs = sampledXs
    rows = (0..<height).map { y in sampledXs.map { x in luminance(image, x, y) } }
  }

  func edgeScore(_ y: Int) -> Double {
    guard y >= 0, y + 2 < height else { return 0 }
    var total = 0.0
    for x in xs.indices { total += abs(rows[y][x] - rows[y + 2][x]) }
    return total / Double(xs.count)
  }
}

// 窗口外框在回弹时不动，不能拿全图最强横线当 modeline。静止图用相距 50 设备像素
// （25 CSS px、2x 截图）的上下边界共同标定；搜索只看窗底 320 设备像素，避免把
// Quick Open 等浮层的列表行当成 modeline。light 下上边界弱于外框也不会锁错。
func restModelineEdge(_ image: SampledImage) -> (y: Int, score: Double) {
  var best = (y: -1, score: -Double.infinity)
  for y in stride(from: max(image.height / 2, image.height - 320), to: image.height - 92, by: 1) {
    for gap in 48...52 {
      let score = min(image.edgeScore(y), image.edgeScore(y + gap)) - Double(abs(gap - 50)) * 0.0001
      if score > best.score { best = (y, score) }
    }
  }
  guard best.y >= 0, best.score >= 0.005 else { fail("找不到可判的 modeline 上下边界") }
  return best
}

// 保持图不重新选“最强线”，而是匹配静止图上边界的局部模板；否则强外框会制造假绿。
func matchModelineEdge(rest: SampledImage, hold: SampledImage, restY: Int) -> (y: Int, score: Double) {
  guard rest.width == hold.width, rest.height == hold.height else { fail("两张截图尺寸不一致") }
  let offsets = [-4, -2, 0, 2, 4, 8, 12, 16, 20]
  var best = (y: -1, score: Double.infinity)
  for y in stride(from: hold.height / 2, to: hold.height - 42, by: 1) {
    guard y - 4 >= 0, y + 20 < hold.height, restY - 4 >= 0, restY + 20 < rest.height else { continue }
    var total = 0.0
    for dy in offsets {
      for x in rest.xs.indices { total += abs(rest.rows[restY + dy][x] - hold.rows[y + dy][x]) }
    }
    let score = total / Double(offsets.count * rest.xs.count)
    if score < best.score { best = (y, score) }
  }
  guard best.y >= 0, best.score <= 0.04, hold.edgeScore(best.y) >= 0.005 else {
    fail("保持图里找不到带可辨边缘的 modeline 上边界模板")
  }
  return best
}

let rest = SampledImage(load(CommandLine.arguments[1]))
let hold = SampledImage(load(CommandLine.arguments[2]))
let restEdge = restModelineEdge(rest)
let holdEdge = matchModelineEdge(rest: rest, hold: hold, restY: restEdge.y)
let delta = holdEdge.y - restEdge.y
let result = [
  "restY": restEdge.y,
  "holdY": holdEdge.y,
  "deltaPx": delta,
  "restScore": restEdge.score,
  "holdScore": hold.edgeScore(holdEdge.y),
  "matchScore": holdEdge.score,
] as [String: Any]
let data = try JSONSerialization.data(withJSONObject: result, options: [.sortedKeys])
print(String(data: data, encoding: .utf8)!)
exit(abs(delta) > 2 ? 1 : 0)
