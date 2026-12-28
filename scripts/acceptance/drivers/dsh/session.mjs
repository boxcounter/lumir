// 仅在持有授权对象的会话中导入。没有 CLI、进程发现脚本、系统输入或抢前台的兜底。
import path from "node:path";
import { readFile } from "node:fs/promises";
import { InfraError, sleep } from "../../lib/util.mjs";
import { sessionActionPolicy } from "../../lib/session-plan.mjs";
import { parseDshTree, renderSnapshot } from "./ax-render.mjs";
import { sessionAccess } from "./session-access.mjs";

function requireState(ok, message) {
  if (!ok) throw new InfraError(message);
}

function unique(nodes, match, label) {
  const found = nodes.filter(match);
  requireState(found.length === 1 && found[0].index !== null && !found[0].disabled, `${label} 不唯一或不可用`);
  return found[0];
}

// 原生切换器把库名、「当前」和摘要拼成同一行。只在标题为 vault 的列表里认这两个直接子项；
// 不能在整个窗口搜库名（正文、帮助或旁边的移除按钮都能命中）。
const accessibleLabel = n => n.title || n.description || n.value || "";
function vaultDestination(nodes, active, destination) {
  const label = accessibleLabel;
  const list = unique(nodes, n => n.role === "AXList" && label(n) === "vault", "资料库列表");
  const rows = [];
  for (let i = nodes.indexOf(list) + 1; i < nodes.length && nodes[i].level > list.level; i++) {
    const n = nodes[i];
    if (n.level === list.level + 1 && n.role === "AXStaticText") rows.push(n);
  }
  requireState(rows.length === 2, "资料库列表不是预期的双库");
  function row(name, current) {
    const prefix = `${name} ${current ? "当前 " : ""}`;
    return unique(rows, n => {
      const text = label(n);
      if (!text.startsWith(prefix)) return false;
      const summary = text.slice(prefix.length);
      return summary === "还没有打开过文件" || /^[1-9][0-9]* 个标签(?: · .+)?$/.test(summary);
    }, current ? "当前库行" : "目标库行");
  }
  row(active, true);
  const target = row(destination, false);
  requireState(nodes.filter(n => n.index === target.index).length === 1 && target.actions.includes("AXPress"),
    "目标库行索引不唯一或不支持默认动作");
  return target;
}

function descendants(nodes, group) {
  const children = [];
  for (let i = nodes.indexOf(group) + 1; i < nodes.length && nodes[i].level > group.level; i++) {
    children.push(nodes[i]);
  }
  return children;
}

// 名称即使有草稿也在。只有无正文、无附件时，同组才另有一个 CSS 占位文本。
// 用能力侧原始节点，不用会裁去首尾空白的 renderSnapshot。
const COMPOSER_HINT = "问点什么…（Enter 发送，⇧Enter 换行）";
function composerPlaceholder(nodes, field, expected = "") {
  const textOf = n => [n.title, n.description, n.value].filter(t => t != null && t !== "");
  const onlyText = (n, text) => textOf(n).includes(text) && textOf(n).every(t => t === text);
  const group = unique(nodes, n => n.role === "AXGroup" && onlyText(n, COMPOSER_HINT), "输入区分组");
  const passive = n => !n.disabled && !n.url && !n.selectedText &&
    n.actions.every(a => a === "AXShowMenu" || a === "AXScrollToVisible");
  requireState(passive(group), "输入区分组含额外动作或内容");
  const children = descendants(nodes, group);
  requireState(children.includes(field) && nodes.filter(n => n.index === field.index).length === 1,
    "输入区不属于目标分组或索引重复");
  requireState(field.valueForm === "quoted" && field.valueWritable === "true" &&
    (field.title ?? field.description) === COMPOSER_HINT,
    "输入区名称、写入能力或值不可核实");
  const empty = expected === "";
  if (empty) {
    requireState(field.value === "" || field.value === "\n", "composer 非空或不可读，拒绝输入");
    requireState(field.selectionWritable === "true" && field.selection === "0,0" && !field.selectedText,
      "无法确认输入区空选区");
  } else {
    requireState(field.value === expected, "Enter 前 composer 实际内容与注入文本不符");
  }
  let placeholder = false;
  const fieldAt = children.indexOf(field);
  let inField = false;
  for (const [i, n] of children.entries()) {
    if (n.level <= field.level) inField = n === field;
    if (n === field) continue;
    requireState(passive(n), "输入区含不可用节点或交互控件");
    if (n.role === "AXGroup" && !textOf(n).length) continue;
    // 非空时文字也可能作为输入框的子节点暴露；附件、其他控件和额外文字均不允许。
    if (!empty && inField && n.role === "AXStaticText" && onlyText(n, expected)) continue;
    requireState(empty && !placeholder && n.role === "AXStaticText" && n.level === group.level + 1 &&
      i < fieldAt && n.value === COMPOSER_HINT && onlyText(n, COMPOSER_HINT),
      "输入区含卡片、异常占位或其他内容");
    placeholder = true;
  }
  return placeholder;
}

// 身份、窗口与控件都只在本次观察中有效。只有明确标注为聚焦的动作才可用 AXPress。
export function sessionDriver({ cua, toolVersion, ToolCallError }) {
  const driver = "dsh-session";
  const access = sessionAccess({ cua, toolVersion, ToolCallError });
  async function checkCapabilities() {
    access.check();
    const caps = await cua.getCapabilities();
    requireState(caps.sessionLocked === false, "桌面锁定或状态未知，停止会话验收");
    requireState(caps.platform === "macos" && caps.permissions.accessibility && caps.permissions.screenRecording,
      "会话需要已授权的 macOS 可访问性与窗口截图");
    // getCapabilities 报的是底层方法：会话的 getAccessibilityTree 通过 getState 读树。
    for (const method of ["listApps", "getApp", "listWindows", "getState", "invoke", "screenshot", "pressKey", "typeText"]) {
      requireState(caps.methods.includes(method), `会话缺少能力 ${method}`);
    }
    requireState(caps.keyboard.includes("app") && caps.appLevelAccessibility, "会话不支持应用定向操作");
  }

  // 这个通道没有后台跑道认证，按严格的外来实例规则拒跑。只查应用身份，不查其他窗口。
  async function instances(own = () => false) {
    const apps = await cua.listApps();
    const foreign = apps.some((a) => !own(a) && (
      a.id === "com.lumir.app" || a.id?.startsWith("com.lumir.app.") ||
      a.displayName?.toLowerCase() === "lumir" || /\/lumir(?:\.app)?$/i.test(a.identity ?? "")
    ));
    requireState(!foreign, "其他 Lumir 实例在场；此宿主缺少启动时间证据及受保护暂停能力，且未经后台对照。不要手工退出或改走其他通道");
    return apps;
  }

  async function ready() {
    await checkCapabilities();
    await instances();
  }

  async function connect(fixture, scenario, record) {
    const { appPath, bundleId, vault, verify } = fixture;
    const vaultName = path.basename(vault);
    const policy = await sessionActionPolicy(scenario);
    const observation = policy?.observeOnly;
    const panel = observation ? null : policy;
    const activity = panel !== null;
    const pair = Boolean(panel?.switchAfter) || policy?.emptyPane === "return";
    const readOnly = Boolean(panel?.readMock);
    if ((observation && !pair) || readOnly) requireState(!fixture.secondVault, "只读验收不接受第二个资料库");
    if (readOnly) requireState(typeof fixture.verifyUnchangedNote === "function", "只读提问必须复核原笔记");
    const alternate = pair && path.basename(fixture.secondVault ?? "");
    if (pair) requireState(vaultName === "lumir-m102-acceptance" && fixture.secondVault === `${vault}-b`,
      "双库不属于本次合成环境");
    let activeVault = vaultName;
    let movingTo = null;
    let choosing = false;
    let crossings = 0;
    const vaultLabel = name => `vault：${name}（点击查看全部 vault）`;
    const expected = (a) => a.identity === appPath && a.id === bundleId;
    await ready();
    await verify();
    const occupied = (await instances()).some((a) => a.id === bundleId || a.identity === appPath);
    requireState(!occupied, "目标验收副本已经在运行，不接管已有窗口");
    const app = await access.select({ appPath, bundleId, id: scenario.id }, record);
    const launched = (await instances(expected)).filter(expected);
    requireState(launched.length === 1 && Number.isSafeInteger(launched[0].pid) && launched[0].pid > 0,
      "启动后无法锁定唯一的验收进程");
    const { pid } = launched[0];
    record({ operation: "launch", pid, bundleId, appPath, vaultName });
    let win, info, seq = 0, stopped = false;
    let failure;
    let beforeInputStop;
    let previous;

    async function check(pidArg) {
      if (failure) throw failure; // 清理前的复核不能吞掉锁屏、拒绝授权等原始原因。
      return verifyTarget(pidArg);
    }

    async function verifyTarget(pidArg, singleWindow = false, menuNodes) {
      requireState(!stopped && pidArg === pid, "会话已停用或目标进程不符");
      await checkCapabilities();
      await verify();
      const running = (await instances(expected)).filter(expected);
      requireState(running.length === 1 && running[0].pid === pid, "验收实例已更换");
      const windows = (await app.getWindows()).filter((w) => w.isOnScreen);
      const main = windows.filter(w => w.title === "Lumir");
      requireState(main.length === 1 && (!win || main[0].windowId === win.windowId),
        "验收主窗口不可见、不唯一或已更换");
      info = main[0];
      if (windows.length > 1) {
        // 异常收尾不接受额外窗口，也不能在菜单快照与 invoke 之间读取另一份树。
        requireState(!singleWindow, "收尾期间出现额外窗口");
        // 系统窗口共享控件：截图后出现，窗口本身可能不提供 AX 树。
        // 只认主窗左上角这一个固定控件；应用树也必须正向证实仅有一个标准主窗和本轮资料库。
        const aux = windows.find(w => w !== info);
        const b = aux?.bounds;
        requireState(windows.length === 2 && aux.title === "Window" && b?.width === 66 && b.height === 20 &&
          b.x === info.bounds.x + 6 && b.y === info.bounds.y + 6, "出现其他窗口，拒绝输入");
        // 已取退出菜单时只用这次快照，不能再取一份树令即将调用的菜单索引失效。
        const nodes = menuNodes ?? validateTree(await app.getAccessibilityTree({ details: true }));
        const roots = nodes.filter(n => n.role === "AXWindow");
        requireState(roots.length === 1 && roots[0].title === "Lumir" && roots[0].subrole === "AXStandardWindow",
          "无法确认共享控件下的唯一主窗");
      }
      win ??= await app.getWindow(info.windowId);
      return windows.length === 1;
    }

    function validateTree(tree) {
      const { nodes, notices } = parseDshTree(tree);
      requireState(!notices.some((n) => /truncated/i.test(n)), "可访问性树不完整");
      requireState(!nodes.some((n) => ["AXSheet", "AXDialog"].includes(n.role)), "出现额外对话框");
      if (activity || observation) {
        requireState(!notices.some(n => /incomplete|could not be read/i.test(n)), "活动窗口读取不完整");
        requireState(!tree.includes("（未保存）"), "合成笔记存在未保存修改，保留现场");
        const root = nodes.filter(n => n.role === "AXWindow");
        requireState(root.length === 1 && root[0].title === "Lumir" && root[0].subrole === "AXStandardWindow",
          "无法确认唯一活动主窗");
      }
      if (pair || readOnly || observation) {
        const header = unique(nodes, n => n.role === "AXPopUpButton" && n.title?.startsWith("vault："), "合成资料库");
        requireState(header.title === vaultLabel(activeVault) || (movingTo && header.title === vaultLabel(movingTo)),
          "出现未授权的资料库");
      } else {
        unique(nodes, (n) => n.role === "AXPopUpButton" && n.title?.startsWith(`vault：${vaultName}（`), "合成资料库");
      }
      return nodes;
    }

    async function observe(target, { mode = "ax", windowId } = {}) {
      const singleWindow = await check(target);
      requireState(!windowId || windowId === info.windowId, "请求了不同窗口");
      const tree = await win.getAccessibilityTree({ details: true });
      const nodes = validateTree(tree);
      if (movingTo && !nodes.some(n => n.role === "AXProgressIndicator") &&
          nodes.some(n => n.role === "AXPopUpButton" && n.title === vaultLabel(movingTo))) {
        activeVault = movingTo;
        movingTo = null;
        crossings++;
      }
      const img = mode === "full" ? await win.getScreenshot() : null;
      const image = img ? (await readFile(img.path)).toString("base64") : null;
      const { text } = renderSnapshot({ appName: info.appName, pid, window: info, tree,
        imageBounds: policy?.imageBounds,
        shot: img ? { w: img.width, h: img.height } : null, snapshotId: String(++seq), screenshotId: String(seq) });
      if (failure) throw failure; // 取窗期间可能已有并发调用触发停手。
      previous = nodes;
      return { text, image, nodes, singleWindow };
    }

    // 启动后 WebKit 可能尚未发布内容，不对不明窗口尝试输入。
    const deadline = Date.now() + 15000;
    while (true) {
      try {
        await observe(pid);
        break;
      } catch (e) {
        if (!(e instanceof InfraError) || !/^(合成资料库|验收主窗口)/.test(e.message) || Date.now() >= deadline) throw e;
        await sleep(200);
      }
    }
    const editor = (nodes) => unique(nodes, (n) => n.role === "AXTextArea", "编辑器");
    const focused = (nodes) => {
      const node = editor(nodes);
      requireState(node.focused && node.value?.includes(scenario.marker), "编辑器焦点或正文不匹配");
      return node;
    };
    function dispatched(operation, result) {
      // 未采样的前台变化记录为 null；本通道不声称后台跑道通过，不写入其台账。
      record({ operation, pid, dispatched: result.dispatched, foregroundChanged: result.foregroundChanged ?? null });
      requireState(result.foregroundChanged !== true && result.dispatched === true, `${operation} 未派发或意外抢前台`);
      return { json: result };
    }
    async function press(node, operation) {
      if (failure) throw failure;
      requireState(node.actions.includes("AXPress"), "目标没有默认按下动作");
      return dispatched(operation, await win.invoke(String(node.index)));
    }
    function stop(e) {
      if (e === failure) throw failure;
      const code = e.message?.match(/APP_ACCESS[A-Z_]*|ACCESS_REVOKED|PERMISSION_DENIED|SESSION_LOCKED/)?.[0];
      if (code) access.stop();
      const reason = code ?? e.message;
      const error = e instanceof InfraError ? e : new InfraError(`会话操作中止：${reason}`, { cause: e });
      record({ operation: failure ? "cleanup-stop" : "stop", pid, reason: error.message });
      failure ??= error; // 即便收尾也失败，仍把首次中止交给原执行器。
      throw failure;
    }
    // 节点索引仅属于最近一次观察。两个并行调用不能共享这次快照或都通过单次动作检查。
    let inFlight = false;
    function safe(action, { cleanup = false } = {}) {
      return async (...args) => {
        if (failure && !(cleanup && beforeInputStop?.error === failure)) throw failure;
        if (inFlight) stop(new InfraError("会话操作尚未结束，不允许并发操作"));
        inFlight = true;
        try {
          return await action(...args);
        } catch (e) {
          stop(e);
        } finally {
          inFlight = false;
        }
      };
    }
    async function close(verifyEmpty, sourceText) {
      // 仅首次输入前缺失占位这一项可尝试重新取证。错误锁不清除，失败也不重试。
      const recovery = beforeInputStop;
      beforeInputStop = null;
      if (failure) {
        if (recovery?.error !== failure) throw failure;
        await verifyTarget(pid, true);
        await fixture.verifyUnchangedNote(recovery.editor);
      } else {
        await check(pid);
      }
      const tree = await app.getAccessibilityTree({ details: true, includeMenus: true });
      const nodes = validateTree(tree);
      requireState(!tree.includes("（未保存）"), "验收实例仍有未保存修改，不自动关闭或丢弃");
      const quit = unique(nodes, (n) => n.role === "AXMenuItem" && n.title === "Quit Lumir" && n.actions.includes("AXPress"), "正常退出");
      if (activity || observation) verifyEmpty(nodes, recovery);
      if (recovery || readOnly || observation) {
        requireState(nodes.filter(n => n.index === quit.index).length === 1, "退出菜单索引重复");
      }
      if (recovery) {
        await fixture.verifyUnchangedNote(recovery.editor);
        await verifyTarget(pid, true);
        record({ operation: "cleanup-only", pid });
      } else if (readOnly || observation) {
        if (readOnly) await fixture.verifyUnchangedNote(sourceText(nodes), { sent: true, closing: true });
        await verifyTarget(pid, false, nodes);
      }
      if (failure && !recovery) throw failure;
      dispatched("quit", await app.invoke(String(quit.index)));
      stopped = true;
      for (let i = 0; i < 25; i++) {
        await sleep(200);
        await checkCapabilities();
        if (!(await instances(expected)).some((a) => a.pid === pid || expected(a))) {
          record({ operation: "exited", pid });
          return;
        }
      }
      throw new InfraError("未证实正常退出，不强制终止");
    }

    if (policy?.restorePanes) {
      // 由应用自行恢复，连打开动作都不提供。只在原宿主确认合成文档后正常退出。
      function verifyRestored(nodes) {
        const editors = nodes.filter(n => n.role === "AXTextArea");
        requireState(editors.length === policy.restorePanes && editors.every(n => /标签场景 [AB]/.test(n.value ?? "")),
          "未确认恢复后的合成标签");
      }
      return { pid, driverLabel: driver, state: safe(observe), close: safe(() => close(verifyRestored)) };
    }

    if (policy?.emptyPane) {
      // 仅限无提问的两个原件。开合只影响本次空面板，往返只选择已登记的合成库。
      let opened = pair, phase = 0;
      function checkView(nodes, menu = false) {
        requireState(opened && !movingTo && !nodes.some(n => n.role === "AXProgressIndicator" ||
          (n.role === "AXButton" && accessibleLabel(n) === "停止")), "空面板或资料库切换尚未就绪");
        const lists = nodes.filter(n => n.role === "AXList" && accessibleLabel(n) === "vault");
        requireState(lists.length === Number(menu), "资料库列表不符合本步状态");
        const fields = nodes.filter(n => n.role === "AXTextArea");
        const send = nodes.filter(n => n.role === "AXButton" && accessibleLabel(n) === "发送");
        if (activeVault === alternate) {
          requireState(pair && fields.length === 0 && send.length === 0 &&
            !nodes.some(n => n.role === "AXSplitter"), "空副库出现文档或面板");
          return;
        }
        const footer = unique(nodes, n => n.role === "AXGroup" && n.subrole === "AXSectionFooter", "主库状态栏");
        unique(descendants(nodes, footer), n => n.role === "AXStaticText" && n.value === policy.open, "主库文件名");
        const editor = unique(fields, n => n.value?.includes(policy.marker), "主库合成正文");
        const visible = pair || phase % 2 === 1;
        requireState(fields.length === 1 + Number(visible) && send.length === Number(visible), "面板开合状态不符");
        if (!visible) return;
        const input = fields.find(n => n !== editor);
        requireState(composerPlaceholder(nodes, input), "未确认面板仍为空");
        if (!pair && phase === 3) requireState(input.focused && nodes.filter(n => n.focused).length === 1,
          "未确认要关闭的是空面板");
      }
      return {
        pid, driverLabel: driver, state: safe(observe),
        click: safe(async (target, options) => {
          const index = options?.index;
          requireState(Number.isSafeInteger(index) && index >= 0 && Object.keys(options).length === 1, "只允许索引目标");
          const destination = activeVault === vaultName ? alternate : vaultName;
          const resolve = list => {
            if (!pair) {
              requireState(!opened, "不重复打开文档");
              return unique(list, n => n.role === "AXButton" && n.title === policy.open, "合成文件入口");
            }
            requireState(choosing && phase === crossings + 1 && crossings < 2, "没有待切换的受审目标");
            checkView(list, true);
            return vaultDestination(list, activeVault, destination);
          };
          const checkIndex = list => {
            const node = resolve(list);
            requireState(node.index === index && list.filter(n => n.index === index).length === 1, "面板操作目标已变");
            return node;
          };
          checkIndex(previous);
          const node = checkIndex((await observe(target)).nodes);
          const result = await press(node, pair ? "switch-vault" : "open");
          if (pair) {
            movingTo = destination;
            choosing = false;
            if (destination === alternate) await verify({ enteredSecondary: true });
          } else opened = true;
          return result;
        }),
        pressKey: safe(async (target, chord) => {
          requireState(phase < policy.keys.length && policy.keys[phase] === chord && !choosing && !movingTo &&
            (!pair || phase === crossings), "空面板按键不符合审查顺序");
          checkView((await observe(target)).nodes);
          phase++;
          if (pair) {
            choosing = true;
            return dispatched(chord, await app.pressKey("o", ["command"]));
          }
          return dispatched(chord, chord === "alt+w" ? await app.pressKey("w", ["option"]) :
            await app.pressKey("a", ["command", "shift"]));
        }),
        close: safe(async () => {
          requireState(!choosing && !movingTo && activeVault === vaultName && phase === policy.keys.length &&
            (!pair || crossings === 2), "空面板尚未按序收口");
          await verify({ closing: true });
          await close(checkView);
        }),
      };
    }

    if (observation) {
      // 只在原场景指定的步骤打开下一份已验证的文档。渲染结果不替代磁盘原件核对。
      let opened = 0, revealed = Boolean(policy.effortFixture);
      let effort = 0, page = 0, focusConfirmed = false;
      let secondaryUsed = false, outlineDismissed = false;
      const outlineHint = n => n.role === "AXStaticText" && n.value?.includes("Enter 跳转 · Esc ⌃G 关闭");
      function verifyOpen(nodes) {
        const { file, marker } = policy.route[opened - 1] ?? {};
        const footer = unique(nodes, n => n.role === "AXGroup" && n.subrole === "AXSectionFooter", "状态栏");
        unique(descendants(nodes, footer), n => n.role === "AXStaticText" && n.value === file, "状态栏文档");
        const areas = nodes.filter(n => n.role === "AXTextArea");
        const body = unique(areas, n => n.value?.includes(marker) || (page > 0 &&
          n.value?.split("\n").some(line => policy.paragraphs.includes(line))), "观察文档正文");
        requireState(opened && areas.length === (revealed ? 2 : 1), "观察文档未确认");
        if (revealed) {
          const input = areas.find(n => n !== body);
          unique(nodes, n => n.role === "AXButton" && n.title === "发送", "健康面板");
          requireState(composerPlaceholder(nodes, input), "面板没有空输入占位");
        }
        if (policy.revealOnly || policy.effortFixture) requireState(!nodes.some(n => n.role === "AXProgressIndicator" ||
          (n.role === "AXButton" && (accessibleLabel(n) === "停止" || (!revealed && accessibleLabel(n) === "发送")))),
          "空面板状态不符");
        return footer;
      }
      function pageEditor(list, needsFocus) {
        verifyOpen(list);
        const body = editor(list);
        requireState(list.filter(n => n.index === body.index).length === 1 &&
          !list.some(n => n.role === "AXProgressIndicator" || n.role === "AXMenu"), "翻页编辑区被遮挡或目标重复");
        if (needsFocus) requireState(body.focused && list.filter(n => n.focused).length === 1, "翻页焦点不唯一");
        return body;
      }
      function effortButton(list, index) {
        verifyOpen(list);
        requireState(effort < 3, "不重复操作模拟档位");
        const chip = unique(list, n => n.role === "AXPopUpButton" && accessibleLabel(n).startsWith("模型："), "模拟模型入口");
        const value = effort === 2 ? "Max" : "High";
        requireState(accessibleLabel(chip) === `模型：mock · 思考程度：${value}（点击切换）`, "不是本轮模拟模型或档位");
        let node = chip;
        if (effort === 0) requireState(!list.some(n => n.role === "AXMenu"), "模型浮层已经打开");
        if (effort === 1) {
          const menu = unique(list, n => n.role === "AXMenu" && accessibleLabel(n) === "模型与思考程度", "模拟模型浮层");
          node = unique(descendants(list, menu), n => ["AXMenuItem", "AXMenuItemRadio"].includes(n.role) &&
            accessibleLabel(n) === "Max", "会话档位");
        }
        if (effort === 2) node = unique(list, n => n.role === "AXButton" && accessibleLabel(n) === "新会话", "空会话重置");
        requireState(node.index === index && list.filter(n => n.index === index).length === 1 &&
          node.actions.includes("AXPress"), "档位操作目标或次序不符");
        return node;
      }
      function secondary(list, index) {
        const footer = verifyOpen(list);
        let node;
        if (policy.outline) {
          node = unique(list, n => n.role === "AXButton" && n.help === "点击展开大纲", "大纲入口");
          requireState(!list.some(outlineHint) && descendants(list, footer).includes(node), "无法核实状态栏大纲入口");
        } else if (policy.diagram) {
          node = unique(list, n => n.role === "AXGroup" && n.help?.includes("```mermaid"), "图表入口");
          requireState(node.help === policy.diagram && !node.url && descendants(list, editor(list)).includes(node),
            "图表不属于本次正文或原始围栏不符");
        } else {
          requireState(policy.migration && !list.some(n => n.role === "AXList" && accessibleLabel(n) === "vault"),
            "不允许在已展开的列表中切库");
          node = unique(list, n => n.role === "AXPopUpButton" && n.title === vaultLabel(activeVault), "本库入口");
        }
        requireState(node.index === index && list.filter(n => n.index === index).length === 1 &&
          node.actions.includes("AXPress"), "观察节点不可用或已变化");
        return node;
      }
      return {
        pid, driverLabel: driver, state: safe(observe),
        click: safe(async (target, options) => {
          const index = options?.index;
          requireState(Number.isSafeInteger(index) && index >= 0 && Object.keys(options).length === 1, "只允许索引目标");
          if (opened && policy.effortFixture) {
            effortButton(previous, index);
            const node = effortButton((await observe(target)).nodes, index);
            effort++;
            return press(node, "mock-effort");
          }
          if (opened && (policy.outline || policy.diagram || policy.migration)) {
            requireState(!secondaryUsed, "不重复点击观察控件");
            secondary(previous, index);
            const node = secondary((await observe(target)).nodes, index);
            secondaryUsed = true;
            return press(node, policy.outline ? "outline" : policy.diagram ? "diagram" : "vault-selector");
          }
          const file = policy.route[opened]?.file;
          requireState(file, "只允许按索引各打开一次观察文档");
          if (opened && policy.sibling) await verify({ requireSample: true });
          if (policy.migration) await verify({ requireMigration: true });
          const entry = list => {
            if (opened) verifyOpen(list);
            const node = unique(list, n => n.role === "AXButton" && n.title === file, "观察文件入口");
            requireState(node.index === index && list.filter(n => n.index === index).length === 1, "观察文档目标已变");
            return node;
          };
          entry(previous);
          const node = entry((await observe(target)).nodes);
          opened++;
          return press(node, "open");
        }),
        ...(policy.pages && {
          focusEditor: safe(async target => {
            requireState(opened === 1 && !focusConfirmed && !page, "不重复聚焦翻页文档");
            const prior = pageEditor(previous, false);
            const node = pageEditor((await observe(target)).nodes, false);
            requireState(prior.index === node.index, "翻页编辑区已更换");
            if (!node.focused) await press(node, "focus");
            pageEditor((await observe(target)).nodes, true);
            focusConfirmed = true;
          }),
          pressKey: safe(async (target, chord) => {
            requireState(focusConfirmed && page < policy.pages.length && policy.pages[page] === chord, "翻页顺序不符");
            pageEditor((await observe(target)).nodes, true);
            page++;
            return dispatched(chord, await app.pressKey("v", [chord === "ctrl+v" ? "control" : "option"]));
          }),
        }),
        ...((policy.revealOnly || policy.outline) && { pressKey: safe(async (target, chord) => {
          if (policy.outline) {
            requireState(secondaryUsed && !outlineDismissed && chord === "ctrl+g", "只允许关闭一次已打开的大纲");
            const { nodes } = await observe(target);
            verifyOpen(nodes);
            unique(nodes, outlineHint, "大纲提示");
            outlineDismissed = true;
            return dispatched(chord, await app.pressKey("g", ["control"]));
          }
          requireState(opened === 1 && !revealed && chord === "cmd+shift+a", "只允许展开一次健康面板");
          verifyOpen((await observe(target)).nodes);
          revealed = true;
          return dispatched(chord, await app.pressKey("a", ["command", "shift"]));
        }) }),
        close: safe(() => close(nodes => {
          verifyOpen(nodes);
          if (policy.outline) requireState(!nodes.some(outlineHint), "大纲尚未收起");
        })),
      };
    }

    if (activity) {
      // 不能把「不是编辑器」当作对话输入区：同时复核原合成文档与唯一问答控件。
      const checkedEditor = (nodes) => unique(nodes,
        n => n.role === "AXTextArea" && n.value?.includes(scenario.marker), "合成笔记正文");
      const composer = (nodes, focused = false) => {
        const body = checkedEditor(nodes);
        const c = unique(nodes, n => n.role === "AXTextArea" && n.index !== body.index, "composer");
        if (focused) requireState(c.focused && nodes.filter(n => n.focused).length === 1, "composer 焦点不唯一");
        return c;
      };
      const { messages, switchAfter, stopAfter } = panel;
      let opened = false, revealed = false, focusAttempted = false;
      let sent = 0;
      let pending = null;
      let stoppedRound = false;
      let disclosure = 0;
      // 等待留存只能发生在读取本轮操作目标之前，不能拿等待前的窗口、焦点或授权派发。
      async function beforeNextInput() {
        if (readOnly && sent > 0 && sent < messages.length && (sent !== stopAfter || stoppedRound)) {
          await verify({ beforeTurn: sent });
        }
      }
      function requireTurn() {
        if (pair) requireState(crossings === switchAfter.filter(n => n <= sent).length, "当前轮次还未完成预定的切换");
        if (readOnly) requireState(revealed && sent < messages.length && pending === null &&
          (sent !== stopAfter || stoppedRound), "只读提问未就绪或已输入");
      }
      function requireClosed(nodes) {
        requireState(!nodes.some(n => n.role === "AXProgressIndicator" ||
          (n.role === "AXButton" && ["发送", "停止"].includes(n.title ?? n.description))),
          "面板不在初始状态");
      }
      const choose = async (nodes, node, prior) => {
        requireState(!movingTo && !pending && !nodes.some(n => n.role === "AXProgressIndicator"), "切换或输入尚未收口");
        requireState(switchAfter[crossings] === sent, "切换次序不符合原场景");
        const destination = activeVault === vaultName ? alternate : vaultName;
        const resolve = list => choosing
          ? vaultDestination(list, activeVault, destination)
          : unique(list, n => n.role === "AXPopUpButton" && n.title === vaultLabel(activeVault), "资料库选择器");
        requireState(prior && resolve(prior).index === node.index && resolve(nodes) === node,
          "库选择目标已变化或方向不符");
        const result = await press(node, choosing ? "switch-vault" : "vault-selector");
        if (choosing) movingTo = destination;
        choosing = !choosing;
        return result;
      };
      function requirePrimary() {
        requireState(!choosing && !movingTo && activeVault === vaultName, "仅可在已确认的主库输入");
      }
      function requireIdle(nodes) {
        requirePrimary();
        requireState(!nodes.some(n => n.role === "AXProgressIndicator" ||
          (n.role === "AXButton" && (n.title ?? n.description) === "停止")), "面板仍在运行");
        unique(nodes, n => n.role === "AXButton" && n.title === "发送", "空闲面板");
      }
      // WebKit 会把最后一个空行渲染成额外的换行。只为核对合成笔记，
      // 用状态栏的实际文档行数交叉验证；绝不对待发送文本做同样处理。
      function sourceText(nodes) {
        const footer = unique(nodes, n => n.role === "AXGroup" && n.subrole === "AXSectionFooter", "状态栏");
        const items = descendants(nodes, footer).filter(n => n.level === footer.level + 1 && n.role === "AXStaticText");
        unique(items, n => n.value === scenario.open, "状态栏笔记");
        const meta = unique(items, n => /^[1-9][0-9]* 行$/.test(n.value), "状态栏行数");
        const lines = Number.parseInt(meta.value, 10);
        const raw = checkedEditor(nodes).value;
        const count = raw.split("\n").length;
        if (count === lines + 1 && raw.endsWith("\n")) return raw.slice(0, -1);
        requireState(count === lines, "合成笔记与状态栏行数不符");
        return raw;
      }
      function verifyEmpty(nodes, initial) {
        requireIdle(nodes);
        const field = composer(nodes, Boolean(initial));
        requireState(composerPlaceholder(nodes, field), "未确认输入区独立占位");
        if (initial) {
          requireState(field.value === initial.value && checkedEditor(nodes).value === initial.rawEditor &&
            sourceText(nodes) === initial.editor, "未确认输入区和正文仍为初始状态");
        }
      }
      return {
        pid, driverLabel: driver, state: safe(observe),
        click: safe(async (target, { index } = {}) => {
          const prior = previous;
          if (prior?.some(n => n.index === index && n.role === "AXTextArea")) await beforeNextInput();
          const { nodes } = await observe(target);
          requireState(Number.isInteger(index) && index >= 0, "缺少索引目标");
          const node = nodes.find((n) => n.index === index);
          requireState(node, "索引目标不存在或不可用");
          if (pair && (choosing || node.role === "AXPopUpButton")) return choose(nodes, node, prior);
          requirePrimary();
          if (node.role === "AXButton" && node.title === scenario.open) {
            if (readOnly) {
              // 工具结果也可能显示同名路径按钮。只允许在面板打开前点击一次原文件入口。
              requireState(!opened, "文档已打开");
              requireClosed(nodes);
              const initial = unique(prior, n => n.role === "AXButton" && n.title === scenario.open, "初始文件");
              requireState(initial.index === index && nodes.filter(n => n.index === index).length === 1, "初始文件目标已变化");
              opened = true;
            }
            const file = unique(nodes, (n) => n.role === "AXButton" && n.title === scenario.open, "文件入口");
            requireState(file.index === index, "只支持当前场景文档的默认动作");
            return press(file, "open");
          }
          if (node.role === "AXTextArea") {
            requireIdle(nodes);
            const c = composer(nodes);
            requireState(c.index === index, "composer 目标已更换");
            if (readOnly) {
              requireTurn();
              requireState(!focusAttempted && !c.focused && composer(prior).index === index, "不重复聚焦或改投输入区");
              await fixture.verifyUnchangedNote(sourceText(nodes), { sent: sent > 0, next: sent });
              focusAttempted = true;
            }
            requireState(composerPlaceholder(nodes, c), "未确认输入区独立占位");
            return press(c, "focus");
          }
          if (panel.disclosures && node.role === "AXButton" && node.title?.startsWith("思考过程")) {
            requireState(sent === 1 && !pending && disclosure < panel.disclosures.length, "折叠头不属于本轮");
            const select = list => {
              verifyEmpty(list);
              const headers = list.filter(n => n.role === "AXButton" && n.title?.startsWith("思考过程"));
              requireState(headers.length === 2 && headers.every(h => !h.disabled && /^思考过程 · \d+ 秒$/.test(h.title) &&
                h.actions.includes("AXPress") && Number.isSafeInteger(h.index) && h.index >= 0 &&
                list.filter(n => n.index === h.index).length === 1), "思考折叠头数量或身份不符");
              const head = headers[panel.disclosures[disclosure]];
              requireState(head.index === index, "折叠头不符合本次次序");
              return head;
            };
            const seen = select(prior);
            requireState(select(nodes) === node && seen.title === node.title, "思考折叠头已变化");
            await fixture.verifyUnchangedNote(sourceText(nodes), { sent: true });
            disclosure++;
            return press(node, "disclosure");
          }
          if (stopAfter && node.role === "AXButton" && node.title === "停止") {
            const stop = unique(nodes, (n) => n.role === "AXButton" && n.title === "停止", "停止按钮");
            requireState(stop.index === index, "停止按钮已更换");
            checkedEditor(nodes);
            requireState(sent === stopAfter && pending === null && !stoppedRound, "停止按钮不属于本轮");
            if (readOnly) {
              const seen = unique(prior, n => n.role === "AXButton" && n.title === "停止", "已观察的停止按钮");
              requireState(seen.index === index && nodes.filter(n => n.index === index).length === 1, "停止按钮身份不符");
              await fixture.verifyUnchangedNote(sourceText(nodes), { sent: true });
            }
            stoppedRound = true;
            return press(stop, "stop");
          }
          requireState(false, "未授权的点击目标");
        }),
        typeText: safe(async (target, text, options = {}) => {
          const index = options?.index;
          if (readOnly) requireState(options && Object.keys(options).every(k => k === "index"), "不允许其他输入选项");
          requireTurn();
          requirePrimary();
          await beforeNextInput();
          const prior = previous;
          const { nodes, singleWindow } = await observe(target);
          requireIdle(nodes);
          const node = composer(nodes, true);
          requireState(index === undefined || node.index === index, "composer 目标已更换");
          requireState(sent < messages.length && text === messages[sent] && pending === null, "输入不符合本轮受审顺序");
          const placeholder = composerPlaceholder(nodes, node);
          // 只记分类，不保存输入框内容。此时的原始值才是本次键入决定的依据。
          record({ operation: "composer-check", pid, raw: node.value === "" ? "empty" : "lf", placeholder });
          if (!placeholder) {
            const error = new InfraError("未确认输入区独立占位");
            // 单次缺占位不代表空。仅允许之前和收尾时都证实同一空态的首轮中止。
            if (singleWindow && sent === 0 && crossings === 0 && typeof fixture.verifyUnchangedNote === "function") {
              const initial = { error, value: node.value, rawEditor: checkedEditor(nodes).value, editor: sourceText(nodes) };
              verifyEmpty(prior, initial);
              beforeInputStop = initial;
            }
            throw error;
          }
          if (readOnly) await fixture.verifyUnchangedNote(sourceText(nodes), { sent: sent > 0, next: sent });
          pending = text;
          return dispatched("type", await app.typeText(text));
        }),
        pressKey: safe(async (target, chord) => {
          requirePrimary();
          if (chord === "cmd+shift+a") {
            const { nodes } = await observe(target);
            checkedEditor(nodes);
            if (readOnly) {
              requireState(opened && !revealed, "只读提问只允许打开一次面板");
              requireClosed(nodes);
              await fixture.verifyUnchangedNote(sourceText(nodes));
              revealed = true;
            }
            requireState(pending === null, "文本待发送，不切换面板");
            return dispatched(chord, await app.pressKey("a", ["command", "shift"]));
          }
          if (chord === "enter") {
            const { nodes } = await observe(target);
            requireIdle(nodes);
            const node = composer(nodes, true);
            requireState(pending !== null, "没有待发送的注入文本");
            composerPlaceholder(nodes, node, pending);
            if (readOnly) await fixture.verifyUnchangedNote(sourceText(nodes), { sent: sent > 0, next: sent, sending: true });
            sent += 1;
            focusAttempted = false; // 下一轮仅在已核对前序留存、且输入区确实失焦时才可再聚焦一次。
            pending = null;
            return dispatched(chord, await app.pressKey("enter", []));
          }
          requireState(false, "该场景不支持此快捷键");
        }),
        close: safe(async () => {
          if (!failure) requireState(pending === null && !choosing && !movingTo, "输入或切库尚未收口，保留现场");
          if (readOnly && !failure) requireState(sent === messages.length && (!stopAfter || stoppedRound),
            "只读提问未完成，保留现场");
          await close(verifyEmpty, sourceText);
        }, { cleanup: true }),
      };
    }

    return {
      pid, driverLabel: driver, state: safe(observe),
      click: safe(async (target, { index }) => {
        const match = (n) => n.role === "AXButton" && n.title === scenario.open;
        const last = unique(previous, match, "文件入口");
        requireState(last.index === index, "只支持当前场景文档的默认动作");
        const { nodes } = await observe(target);
        return press(unique(nodes, match, "文件入口"), "open");
      }),
      focusEditor: safe(async (target) => {
        const { nodes } = await observe(target);
        await press(editor(nodes), "focus");
        focused((await observe(target)).nodes);
      }),
      typeText: safe(async (target, text, { index, clear }) => {
        const input = scenario.steps.find((step) => step.do === "type");
        requireState(!clear && text && text === input?.text && previous && editor(previous).index === index, "输入目标已变");
        const node = focused((await observe(target)).nodes);
        requireState(node.index === index, "编辑区已更换");
        requireState(!node.value.includes(text), "样本已经包含待输入内容");
        return dispatched("type", await app.typeText(text));
      }),
      pressKey: safe(async (target, chord) => {
        requireState(chord === "cmd+s" || chord === "ctrl+s", "不支持该快捷键");
        const { nodes } = await observe(target);
        const input = scenario.steps.find((step) => step.do === "type").text;
        requireState(focused(nodes).value.split(input).length === 2, "输入未按预期落地");
        return dispatched(chord, await app.pressKey("s", [chord === "cmd+s" ? "command" : "control"]));
      }),
      close: safe(() => close()),
    };
  }
  // 不提供 installed：该宿主不能承诺开始时刻或关闭用户原有窗口的权限。
  return { driver, toolVersion, checkCapabilities, ready, connect, afterUserRequest: access.afterUserRequest };
}
