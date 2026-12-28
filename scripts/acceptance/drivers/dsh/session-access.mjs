// 只管理会话验收对 getApp 的请求资格；是否允许访问始终由宿主决定。
import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { SESSION_BUNDLE_ID_RE } from "../../build-bundle.mjs";
import { InfraError } from "../../lib/util.mjs";

// 宿主对象是共享的：更换适配器或并发调用不能令它忘记刚才的拒绝。
const stopped = new WeakMap();
const applying = new WeakSet();
const attempt = new AsyncLocalStorage();

// 当前程序桥只保留工具名和消息，不传 NativeError.code。只接受原 getApp 调用
// 直接抛出的、已核对版本与异常类型的完整固定消息，且仅匹配专用包。
// 不能用截取的状态码、日志、其他来源的同文错误或复合异常恢复。
const timeoutMessage = "APP_ACCESS_TIMED_OUT: Approval request for \"Lumir\" timed out without a user response, so access was not granted. Do not retry Computer Use for this application on your own; use an alternative non-Computer-Use approach if appropriate, or inform the user and wait before trying again.";

function isUnanswered(error, ToolCallError, version, target) {
  return version === "0.4.0-rc.1" && typeof ToolCallError === "function" &&
    error?.name === "ToolCallError" && Object.getPrototypeOf(error) === ToolCallError.prototype &&
    error.toolName === "cua" && error.message === timeoutMessage &&
    !("code" in error) && !("cause" in error) && !("errors" in error) &&
    typeof target.bundleId === "string" && SESSION_BUNDLE_ID_RE.test(target.bundleId) &&
    path.isAbsolute(target.appPath) && path.normalize(target.appPath) === target.appPath &&
    path.basename(target.appPath) === "Lumir.app";
}

function matches(a, b) {
  return a && b && a.appPath === b.appPath && a.bundleId === b.bundleId && a.id === b.id;
}

export function sessionAccess({ cua, toolVersion, ToolCallError }) {
  const owner = {};
  function stop() { stopped.set(cua, { owner }); }

  function check() {
    const incident = stopped.get(cua);
    if (!incident) return;
    const scope = attempt.getStore();
    if (incident.owner === owner && scope?.incident === incident && scope.active && !scope.used) return;
    throw new InfraError(incident.unanswered
      ? "应用访问未回应，停止自动申请；仅在用户明确许可重新申请后使用原会话的一次性入口"
      : "应用访问已中止；一般性明确许可不替代宿主决定，不能自动恢复，继续非桌面工作");
  }

  // 此入口只能由编排方在收到针对本次超时的新用户指令后显式使用。程序桥无法
  // 读取聊天消息。回执只是关联对象，不是用户同意，更不是应用访问权。
  async function afterUserRequest(unanswered, target, run) {
    const incident = stopped.get(cua);
    if (!unanswered || !incident || incident.unanswered !== unanswered || incident.owner !== owner ||
        !matches(incident.target, target) || incident.running || applying.has(cua) || attempt.getStore()) {
      throw new InfraError("没有与原应用、场景和驱动一致的未回应回执");
    }
    const scope = { incident, active: true, used: false };
    incident.running = true;
    try {
      return await attempt.run(scope, run);
    } finally {
      scope.active = false;
      incident.running = false;
    }
  }

  async function select({ appPath, bundleId, id }, record) {
    check();
    const scope = attempt.getStore();
    if (applying.has(cua)) throw new InfraError("已有应用访问请求在途，不重复申请");
    if (scope) {
      if (!scope.active || scope.used || stopped.get(cua) !== scope.incident ||
          !matches(scope.incident.target, { appPath, bundleId, id })) {
        throw new InfraError("非本次未回应的原目标或申请已用完");
      }
      scope.used = true;
      record({ operation: "app-access-retry", status: "REQUEST_ONLY" });
    }
    // check 与登记之间不 await：同时到达的另一场也不能重复弹卡。
    applying.add(cua);
    const previous = stopped.get(cua);
    try {
      let app;
      try {
        app = await cua.getApp(appPath);
      } catch (error) {
        // 先停再分类；即使错误对象不可读，也不能丢掉保护。
        const incident = { owner };
        if (stopped.get(cua) === previous) stopped.set(cua, incident);
        const target = { appPath, bundleId, id };
        const eligible = stopped.get(cua) === incident && isUnanswered(error, ToolCallError, toolVersion, target);
        const status = /^APP_ACCESS_(?:DENIED|REVOKED|TIMED_OUT)(?=:|$)/.exec(error?.message)?.[0] ?? "APP_ACCESS_UNCONFIRMED";
        if (eligible) {
          incident.target = target;
          incident.unanswered = Object.freeze({ id, bundleId });
        }
        record({ operation: "app-access", status, ...(eligible && { unanswered: incident.unanswered }) });
        throw new InfraError(`${status}：验收副本未获应用访问许可；停止后续界面操作，不自动重试`, { cause: error });
      }
      if (stopped.get(cua) !== previous) throw new InfraError("等待授权期间访问状态已变");
      if (scope) stopped.delete(cua);
      return app;
    } finally {
      applying.delete(cua);
    }
  }
  return { check, select, stop, afterUserRequest };
}
