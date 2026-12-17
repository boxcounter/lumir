# Tasks: harness-message-clock-dec17

> 节点 1：Alex 2026-12-17「采纳。」

## 1. 实现

- [x] 1.1 `messageClock`：`MM-DD HH:mm`，跨年加年份；操作行 when 首绘与刷新改用它
- [x] 1.2 复制 / 撤回 `::before` 底板默认透明，hover 保留 `--hover`

## 2. 验证

- [x] 2.1 单测：`messageClock` 同年 / 跨年 / 补零
- [x] 2.2 视觉结构断言：操作行读数形态、底板默认透明且 hover 显出
- [x] 2.3 含操作行的像素基线重截（18 张，Alex 2026-12-17 过目通过）
- [x] 2.4 验收场景：场景 96 / 152 / 1304 的操作行读数期望改为绝对时刻（真机复跑见报告）
- [x] 2.5 评审 nits（独立 reviewer merge-with-nits）：切断消息侧 `data-when-form` 来源标记；截图钉时取当年；补撤回 hover 底板断言

## 3. AI 入口

- [x] 3.1 豁免：纯呈现变更，模型侧无新能力，`lumir` skill 正文不受影响
