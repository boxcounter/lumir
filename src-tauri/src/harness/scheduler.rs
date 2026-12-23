//! 并发与唤醒调度原语（change add-harness-subagents design §12）。
//!
//! 本模块只放**纯调度机制**，不含运行引擎与任务知识：
//! - [`ProviderGate`]：每 provider 一个计数信号量（许可数 = `max_concurrent + 1`），父会话
//!   自己的往返优先取许可、子请求之间 FIFO（design §12.3）。**cron 运行共用同一个闸**——
//!   闸按 provider 进程内单例键控，任何触发源取的都必须是同一份计数（接 cron 的调用点归
//!   change add-cron-runtime-daemon 的后续任务）。
//! - [`ConcurrencyGate`]：会话级并发许可（`max_concurrent`），前台阻塞取、后台非阻塞取
//!   （design §12.1：后台的语义是「现在就跑」，排队会让人以为已经在跑）。
//! - 自动唤醒的两个常量与快照形状（design §12.6.3）：`AUTO_WAKE_CHAIN_MAX = 5`、
//!   `AUTO_WAKE_COALESCE_MS = 2000`。它们是**安全绳不是策略旋钮**，刻意不是配置键。
//!
//! 模块在 `harness.rs` 的 mod 表注册，对外路径是 `harness::scheduler`。

use std::collections::{BTreeSet, HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;

/// 连续自动回合上限（design §12.6.3，Alex 2026-10-18 节点 1 终审定为 5）。代码常量，
/// 不进 `SubagentsConfig`：可调大会直接抬高「不在场烧配额」的上界，需要继续时用户发言即可清零。
pub const AUTO_WAKE_CHAIN_MAX: u32 = 5;
/// 空闲时把同一窗口内收敛的后台结果合并为一个回合的窗口长度（从首条通知起算、不顺延）。
pub const AUTO_WAKE_COALESCE_MS: u64 = 2_000;

/// 自动唤醒状态的快照面（`harness_state` 的 `auto_wake` 字段，design §12.6.3）。
/// 面板据 `blocked` 渲染提示行；`chain` / `max` 给出「已连续几个自动回合」读数。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct AutoWakeSnapshot {
    /// 当前连续自动回合数（用户回合开始 / 「继续」/ 会话重建时清零，不持久化）。
    pub chain: u32,
    /// 链上限（恒 [`AUTO_WAKE_CHAIN_MAX`]，面板提示行的读数来源）。
    pub max: u32,
    /// 触顶原因：`chain_limit` / `stopped`；`None` = 未触顶。
    pub blocked: Option<&'static str>,
}

impl Default for AutoWakeSnapshot {
    fn default() -> Self {
        Self {
            chain: 0,
            max: AUTO_WAKE_CHAIN_MAX,
            blocked: None,
        }
    }
}

/// 取许可的一方（design §12.3：父会话自己的往返优先于子请求）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RequestPriority {
    /// 父会话自己的往返（交互 / cron 槽位的主请求）。
    Parent,
    /// 子运行（以及 cron 的无人值守运行）的请求。
    Child,
}

/// 一次请求许可（RAII）：drop 即归还。持有它期间才允许发起 provider 请求。
pub struct RequestPermit {
    gate: Arc<ProviderGate>,
}

impl Drop for RequestPermit {
    fn drop(&mut self) {
        self.gate.release();
    }
}

/// 每 provider 一个计数信号量（进程内单例）。许可数 = `max_concurrent + 1`：
/// 并行 N 路子运行时峰值 N+1 个在飞请求（含父自己的往返）。
pub struct ProviderGate {
    state: Mutex<GateState>,
    condvar: Condvar,
}

#[derive(Debug, Default)]
struct GateState {
    /// 允许的在飞请求数。每次 acquire 用调用方配置值刷新（配置改小后自然收紧）。
    permits: usize,
    active: usize,
    waiting_parents: usize,
    /// 子请求的取号 / 叫号（FIFO；父请求可越过队列，这是「父不被自己的子任务饿死」）。
    next_ticket: u64,
    serving_ticket: u64,
    /// 已放弃的号（等许可超时）：叫号时跳过它们，否则队首弃号会让后面的人永远等不到。
    cancelled: BTreeSet<u64>,
}

impl ProviderGate {
    fn new() -> Self {
        Self {
            state: Mutex::new(GateState {
                permits: 1,
                ..GateState::default()
            }),
            condvar: Condvar::new(),
        }
    }

    /// 取许可，最多等到 `deadline`（`None` = 无上限，既有阻塞语义）。超时或**取消**返回 `None`：
    /// **不占名额、不叫号**——子请求的号记进 `cancelled`，叫号时跳过（否则队首弃号会堵死整条 FIFO）。
    ///
    /// `cancel`（change add-cron-cross-vault-run-dec21 返修）：排队期间任务被移除 / 暂停 / 换配置时
    /// 由守护线程置位，这里**及时退队**——用短间隔有界等待（[`Self::CANCEL_POLL`]）轮流查取消位，
    /// 不等到拿许可或 `deadline` 才退。取消与超时同形：只退掉这一条请求，不影响其它排队者。
    fn acquire_until(
        self: &Arc<Self>,
        permits: usize,
        priority: RequestPriority,
        deadline: Option<Instant>,
        cancel: Option<&AtomicBool>,
    ) -> Option<RequestPermit> {
        let permits = permits.max(1);
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        state.permits = permits;
        // 许可数调大时唤醒等待者（配置热读路径不常见，但没有这个通知就会有人白等）。
        self.condvar.notify_all();
        // 有取消信号时用短间隔有界等待（250ms 轮一次取消位），否则等满 deadline。
        let wait_until = |now: Instant| -> Option<Instant> {
            if cancel.is_some() {
                Some(now + Self::CANCEL_POLL)
            } else {
                deadline
            }
        };
        match priority {
            RequestPriority::Parent => {
                state.waiting_parents += 1;
                loop {
                    if state.active < state.permits {
                        break;
                    }
                    if cancel.is_some_and(|c| c.load(Ordering::SeqCst)) || Self::expired(deadline) {
                        state.waiting_parents -= 1;
                        self.condvar.notify_all();
                        return None;
                    }
                    state = self.wait_once(state, wait_until(Instant::now()));
                }
                state.waiting_parents -= 1;
                state.active += 1;
            }
            RequestPriority::Child => {
                let ticket = state.next_ticket;
                state.next_ticket += 1;
                loop {
                    // 叫号前先跳过已放弃的号（它们永远等不到，也不该堵住后面的人）。
                    loop {
                        let head = state.serving_ticket;
                        if !state.cancelled.remove(&head) {
                            break;
                        }
                        state.serving_ticket = head + 1;
                        self.condvar.notify_all();
                    }
                    if state.active < state.permits
                        && state.waiting_parents == 0
                        && ticket == state.serving_ticket
                    {
                        break;
                    }
                    if cancel.is_some_and(|c| c.load(Ordering::SeqCst)) || Self::expired(deadline) {
                        state.cancelled.insert(ticket);
                        self.condvar.notify_all();
                        return None;
                    }
                    state = self.wait_once(state, wait_until(Instant::now()));
                }
                state.serving_ticket += 1;
                state.active += 1;
                // 叫到下一个号时唤醒它的等待者（FIFO 队列靠 ticket 配对，不靠唤醒顺序）。
                self.condvar.notify_all();
            }
        }
        drop(state);
        Some(RequestPermit { gate: self.clone() })
    }

    /// 有取消信号时的轮询间隔：排队者最多每 250ms 醒一次查取消位。只用在带取消位的准入等待上，
    /// 无取消位的既有阻塞语义不变（等满 deadline 才醒）。
    const CANCEL_POLL: Duration = Duration::from_millis(250);

    /// 截止时间是否已过（`None` = 无上限，永不过期）。
    fn expired(deadline: Option<Instant>) -> bool {
        deadline.is_some_and(|deadline| Instant::now() >= deadline)
    }

    /// 等一次条件变量并交还锁（截止时间已过时不等待，调用方下一轮按 [`Self::expired`] 收口）。
    fn wait_once<'a>(
        &'a self,
        state: std::sync::MutexGuard<'a, GateState>,
        deadline: Option<Instant>,
    ) -> std::sync::MutexGuard<'a, GateState> {
        match deadline {
            None => self.condvar.wait(state).unwrap_or_else(|e| e.into_inner()),
            Some(deadline) => {
                let now = Instant::now();
                if now >= deadline {
                    return state;
                }
                let (next, timeout) = self
                    .condvar
                    .wait_timeout(state, deadline - now)
                    .unwrap_or_else(|e| e.into_inner());
                let _ = timeout;
                next
            }
        }
    }

    fn release(&self) {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        state.active = state.active.saturating_sub(1);
        self.condvar.notify_all();
    }
}

/// 进程内 provider → 闸的映射（`OnceLock` 单例；键 = provider id，动态字符串——每个 provider
/// 各自一把闸，同名 id 跨回合复用同一把）。
fn provider_gates() -> &'static Mutex<HashMap<String, Arc<ProviderGate>>> {
    static GATES: OnceLock<Mutex<HashMap<String, Arc<ProviderGate>>>> = OnceLock::new();
    GATES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 取 provider 请求许可（阻塞）。`max_concurrent` 是配置值；许可数由调用点按
/// `max_concurrent + 1` 传入——闸内部只认这个数，不反向读配置（cron 与交互读的是同一份
/// 配置，接入点各自传同一口径即可）。
pub fn acquire_provider_request(
    provider: &str,
    max_concurrent: u32,
    priority: RequestPriority,
) -> RequestPermit {
    acquire_provider_request_until(provider, max_concurrent, priority, None, None)
        .expect("无截止时间时取许可不会超时")
}

/// 取 provider 请求许可，最多等 `timeout`（`None` = 无上限，既有阻塞语义）。
/// 超时或 `cancel` 置位都返回 `None`——调用方据此按「未发起」收口（cron 无人值守运行：
/// [`crate::cron::UNATTENDED_PROVIDER_WAIT`]；任务在等待期间被移除 / 暂停 / 换配置时置 `cancel`）。
pub fn acquire_provider_request_until(
    provider: &str,
    max_concurrent: u32,
    priority: RequestPriority,
    timeout: Option<Duration>,
    cancel: Option<&AtomicBool>,
) -> Option<RequestPermit> {
    let gate = {
        let mut gates = provider_gates().lock().unwrap_or_else(|e| e.into_inner());
        gates
            .entry(provider.to_string())
            .or_insert_with(|| Arc::new(ProviderGate::new()))
            .clone()
    };
    gate.acquire_until(
        max_concurrent as usize + 1,
        priority,
        timeout.map(|timeout| Instant::now() + timeout),
        cancel,
    )
}

/// 单测 introspection：`(active, waiting_parents, waiting_children)`。生产路径不读它。
#[cfg(test)]
pub fn provider_gate_state(provider: &str) -> (usize, usize, usize) {
    let gates = provider_gates().lock().unwrap_or_else(|e| e.into_inner());
    let Some(gate) = gates.get(provider) else {
        return (0, 0, 0);
    };
    let state = gate.state.lock().unwrap_or_else(|e| e.into_inner());
    (
        state.active,
        state.waiting_parents,
        (state.next_ticket - state.serving_ticket) as usize,
    )
}

/// 会话级并发许可（`max_concurrent`）。前台调用阻塞取；后台调用非阻塞取，取不到即
/// `concurrency_limit`（design §12.1）。
pub struct ConcurrencyGate {
    inner: Arc<ConcurrencyInner>,
}

struct ConcurrencyInner {
    active: Mutex<usize>,
    condvar: Condvar,
    /// 许可上限（配置值；每次 acquire 前刷新，改配置后自然收紧 / 放宽）。
    limit: std::sync::atomic::AtomicUsize,
}

impl ConcurrencyGate {
    pub fn new(limit: u32) -> Self {
        Self {
            inner: Arc::new(ConcurrencyInner {
                active: Mutex::new(0),
                condvar: Condvar::new(),
                limit: std::sync::atomic::AtomicUsize::new(limit.max(1) as usize),
            }),
        }
    }

    /// 配置刷新（`max_concurrent` 改变时调用；已在跑的许可不受影响）。
    pub fn set_limit(&self, limit: u32) {
        self.inner
            .limit
            .store(limit.max(1) as usize, std::sync::atomic::Ordering::SeqCst);
        self.inner.condvar.notify_all();
    }

    fn limit(&self) -> usize {
        self.inner.limit.load(std::sync::atomic::Ordering::SeqCst)
    }

    /// 前台：阻塞到拿到许可（父回合本来就在等它）。
    pub fn acquire(&self) -> ConcurrencyPermit {
        let mut active = self.inner.active.lock().unwrap_or_else(|e| e.into_inner());
        while *active >= self.limit() {
            active = self
                .inner
                .condvar
                .wait(active)
                .unwrap_or_else(|e| e.into_inner());
        }
        *active += 1;
        ConcurrencyPermit {
            inner: self.inner.clone(),
        }
    }

    /// 后台：非阻塞取，取不到返回 `None`（不排队、不自动补跑）。
    pub fn try_acquire(&self) -> Option<ConcurrencyPermit> {
        let mut active = self.inner.active.lock().unwrap_or_else(|e| e.into_inner());
        if *active >= self.limit() {
            return None;
        }
        *active += 1;
        Some(ConcurrencyPermit {
            inner: self.inner.clone(),
        })
    }
}

/// 一次会话级并发许可（RAII）：由子运行线程持有到段收尾。
pub struct ConcurrencyPermit {
    inner: Arc<ConcurrencyInner>,
}

impl Drop for ConcurrencyPermit {
    fn drop(&mut self) {
        let mut active = self.inner.active.lock().unwrap_or_else(|e| e.into_inner());
        *active = active.saturating_sub(1);
        self.inner.condvar.notify_all();
    }
}

// ===== 交互会话轮次的全局并发闸（change harness-multisession-dec16，design D4）=====

/// 同时在途的交互轮次上限。**代码常量，不是配置键**（沿用 `AUTO_WAKE_CHAIN_MAX` 的安全绳口径：
/// 调大会直接抬高同时烧配额的上界）。跨 vault 共用同一份额度；无人值守 cron（隔离 runtime）与
/// 子代理各有自己的并发配置，不占这里的名额。
pub const TURN_GATE_LIMIT: usize = 2;

/// 闸的读数（排队事件与会话列表脚注用）。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct TurnGateStats {
    pub running: usize,
    pub queued: usize,
    pub limit: usize,
}

#[derive(Default)]
struct TurnGateState {
    running: usize,
    /// 已被批准、等着续跑的轮次（优先于新轮次，以免被后来者饿死）。
    resumes: VecDeque<u64>,
    news: VecDeque<u64>,
    next_ticket: u64,
}

/// 进程内 FIFO 计数闸：新轮次与「批准后续跑」两条队列，续跑队列优先。
pub struct TurnGate {
    limit: usize,
    state: Mutex<TurnGateState>,
    cv: Condvar,
}

impl TurnGate {
    pub fn new(limit: usize) -> Self {
        Self {
            limit,
            state: Mutex::new(TurnGateState::default()),
            cv: Condvar::new(),
        }
    }

    /// 进程级单例（所有交互会话共用）。
    pub fn global() -> &'static TurnGate {
        static GATE: OnceLock<TurnGate> = OnceLock::new();
        GATE.get_or_init(|| TurnGate::new(TURN_GATE_LIMIT))
    }

    pub fn stats(&self) -> TurnGateStats {
        let state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        TurnGateStats {
            running: state.running,
            queued: state.resumes.len() + state.news.len(),
            limit: self.limit,
        }
    }

    /// 取名额：额度内立即返回 `true`；否则先调 `on_queued`（一次，带当时读数）再 FIFO 等待。
    /// `aborted` 在等待中被轮询（停止排队中的轮次）：返回 `false` = 没拿到名额、已退队。
    pub fn acquire(
        &self,
        resume: bool,
        aborted: &dyn Fn() -> bool,
        on_queued: &dyn Fn(TurnGateStats),
    ) -> bool {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        let ticket = state.next_ticket;
        state.next_ticket += 1;
        if resume {
            state.resumes.push_back(ticket);
        } else {
            state.news.push_back(ticket);
        }
        let mut announced = false;
        loop {
            let head = state
                .resumes
                .front()
                .or_else(|| state.news.front())
                .copied();
            if state.running < self.limit && head == Some(ticket) {
                if resume {
                    state.resumes.pop_front();
                } else {
                    state.news.pop_front();
                }
                state.running += 1;
                self.cv.notify_all();
                return true;
            }
            // 停止先于宣告排队：已被停止的轮次不再发 `turn_queued`（否则前端会留下一条没人收回的
            // 排队说明），直接退队。
            if aborted() {
                state.resumes.retain(|t| *t != ticket);
                state.news.retain(|t| *t != ticket);
                self.cv.notify_all();
                return false;
            }
            if !announced {
                announced = true;
                let stats = TurnGateStats {
                    running: state.running,
                    queued: state.resumes.len() + state.news.len(),
                    limit: self.limit,
                };
                drop(state);
                on_queued(stats);
                state = self.state.lock().unwrap_or_else(|e| e.into_inner());
                continue;
            }
            if aborted() {
                state.resumes.retain(|t| *t != ticket);
                state.news.retain(|t| *t != ticket);
                self.cv.notify_all();
                return false;
            }
            let (next, _) = self
                .cv
                .wait_timeout(state, std::time::Duration::from_millis(50))
                .unwrap_or_else(|e| e.into_inner());
            state = next;
        }
    }

    pub fn release(&self) {
        let mut state = self.state.lock().unwrap_or_else(|e| e.into_inner());
        state.running = state.running.saturating_sub(1);
        self.cv.notify_all();
    }
}

/// 一个轮次持有的名额（RAII）：`park` 在等待批准前让出、`resume` 批准后按续跑优先重新排队；
/// Drop 时若仍持有则释放——任何收口路径（含 panic 展开）都不会漏还名额。
pub struct TurnSlot {
    gate: &'static TurnGate,
    held: Mutex<bool>,
}

impl TurnSlot {
    /// 开轮取名额；`None` = 排队期间被停止（没拿到名额）。
    pub fn acquire(
        gate: &'static TurnGate,
        aborted: &dyn Fn() -> bool,
        on_queued: &dyn Fn(TurnGateStats),
    ) -> Option<Self> {
        gate.acquire(false, aborted, on_queued).then(|| Self {
            gate,
            held: Mutex::new(true),
        })
    }

    /// 等待批准期间让出名额（幂等）。
    pub fn park(&self) {
        let mut held = self.held.lock().unwrap_or_else(|e| e.into_inner());
        if *held {
            *held = false;
            self.gate.release();
        }
    }

    /// 批准后重新取名额（续跑优先）。停止时放弃等待并返回 `false`——这一轮正在收口，
    /// 不再占额度。
    pub fn resume(&self, aborted: &dyn Fn() -> bool, on_queued: &dyn Fn(TurnGateStats)) -> bool {
        {
            if *self.held.lock().unwrap_or_else(|e| e.into_inner()) {
                return true;
            }
        }
        let got = self.gate.acquire(true, aborted, on_queued);
        if got {
            *self.held.lock().unwrap_or_else(|e| e.into_inner()) = true;
        }
        got
    }

    pub fn stats(&self) -> TurnGateStats {
        self.gate.stats()
    }
}

impl Drop for TurnSlot {
    fn drop(&mut self) {
        self.park();
    }
}

#[cfg(test)]
mod turn_gate_tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::Arc;

    fn leak(limit: usize) -> &'static TurnGate {
        Box::leak(Box::new(TurnGate::new(limit)))
    }

    #[test]
    fn third_turn_queues_and_starts_when_a_slot_frees() {
        let gate = leak(2);
        let a = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
        let _b = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
        assert_eq!(
            gate.stats(),
            TurnGateStats {
                running: 2,
                queued: 0,
                limit: 2
            }
        );
        let queued_seen = Arc::new(AtomicUsize::new(0));
        let seen = queued_seen.clone();
        let handle = std::thread::spawn(move || {
            let slot = TurnSlot::acquire(gate, &|| false, &move |stats| {
                assert_eq!(stats.queued, 1);
                seen.fetch_add(1, Ordering::SeqCst);
            });
            slot.is_some()
        });
        while queued_seen.load(Ordering::SeqCst) == 0 {
            std::thread::yield_now();
        }
        assert_eq!(gate.stats().queued, 1);
        drop(a);
        assert!(handle.join().unwrap(), "名额释放后队首自动接上");
    }

    #[test]
    fn aborting_a_queued_turn_leaves_the_queue_without_a_slot() {
        let gate = leak(1);
        let _a = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let flag = stop.clone();
        let handle = std::thread::spawn(move || {
            TurnSlot::acquire(gate, &move || flag.load(Ordering::SeqCst), &|_| {}).is_none()
        });
        while gate.stats().queued == 0 {
            std::thread::yield_now();
        }
        stop.store(true, Ordering::SeqCst);
        assert!(handle.join().unwrap(), "排队中被停止：没拿到名额");
        assert_eq!(
            gate.stats(),
            TurnGateStats {
                running: 1,
                queued: 0,
                limit: 1
            }
        );
    }

    /// park / resume 与停止交错：已停止的 resume 不宣告排队、不占名额；各条收口路径之后名额归零。
    #[test]
    fn stop_interleaved_with_park_and_resume_leaves_no_slot_behind() {
        let gate = leak(1);
        let a = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
        a.park();
        let b = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
        // 额度被 b 占着；a 已被停止：resume 直接放弃，且没有宣告排队。
        let announced = std::sync::atomic::AtomicBool::new(false);
        let got = a.resume(&|| true, &|_| {
            announced.store(true, std::sync::atomic::Ordering::SeqCst)
        });
        assert!(!got, "停止后的 resume 不取名额");
        assert!(
            !announced.load(std::sync::atomic::Ordering::SeqCst),
            "也不残留 turn_queued"
        );
        assert_eq!(
            gate.stats(),
            TurnGateStats {
                running: 1,
                queued: 0,
                limit: 1
            }
        );
        // a 的收口 drop 不得二次释放（它已让出）；b 释放后名额归零。
        drop(a);
        assert_eq!(gate.stats().running, 1);
        drop(b);
        assert_eq!(
            gate.stats(),
            TurnGateStats {
                running: 0,
                queued: 0,
                limit: 1
            }
        );
    }

    #[test]
    fn parked_slot_frees_capacity_and_resume_beats_new_turns() {
        let gate = leak(1);
        let a = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
        a.park();
        assert_eq!(gate.stats().running, 0, "待批期间让出名额");
        let b = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
        // b 占着；一个新轮次与 a 的续跑同时排队，续跑必须先拿到。
        let order = Arc::new(Mutex::new(Vec::<&'static str>::new()));
        let o1 = order.clone();
        let new_turn = std::thread::spawn(move || {
            let slot = TurnSlot::acquire(gate, &|| false, &|_| {}).unwrap();
            o1.lock().unwrap().push("new");
            drop(slot);
        });
        while gate.stats().queued < 1 {
            std::thread::yield_now();
        }
        let o2 = order.clone();
        let resumer = std::thread::spawn(move || {
            assert!(a.resume(&|| false, &|_| {}));
            o2.lock().unwrap().push("resume");
            drop(a);
        });
        while gate.stats().queued < 2 {
            std::thread::yield_now();
        }
        drop(b);
        resumer.join().unwrap();
        new_turn.join().unwrap();
        assert_eq!(
            *order.lock().unwrap(),
            vec!["resume", "new"],
            "续跑优先于新轮次"
        );
    }

    /// provider 许可准入（change add-cron-cross-vault-run-dec21）：`acquire_provider_request_until`
    /// 超时返回 `None`、不占名额；队首弃号（ticket 进 `cancelled`）不堵死后继——后继在名额释放后
    /// 越过弃号拿到许可。每个 provider 用独立名字，不与全局闸里的其它用例串。
    #[test]
    fn provider_acquire_until_times_out_and_does_not_starve_successors() {
        let provider = "test-acquire-until-timeout";
        let holder =
            acquire_provider_request_until(provider, 0, RequestPriority::Parent, None, None)
                .expect("拿到第一枚许可");

        let start = std::time::Instant::now();
        let timed_out = acquire_provider_request_until(
            provider,
            0,
            RequestPriority::Child,
            Some(std::time::Duration::from_millis(50)),
            None,
        );
        assert!(timed_out.is_none(), "许可被打满且超时，返回 None");
        assert!(
            start.elapsed() < std::time::Duration::from_secs(5),
            "有截止时间时不无限阻塞"
        );

        // 后继不饿死：释放持有者后，新的 Child 越过已弃号的队首拿到许可。
        drop(holder);
        let next = acquire_provider_request_until(provider, 0, RequestPriority::Child, None, None)
            .expect("释放后后继拿到许可");
        drop(next);
    }

    /// 队首弃号不堵死整条 FIFO：`cancelled` 里的号在叫号时被跳过，`serving_ticket` 随之推进。
    /// 区分度：若弃号不跳过，第二个 Child（ticket 1）会永远等不到叫号（`serving_ticket` 停在 0）。
    #[test]
    fn provider_acquire_until_head_timeout_does_not_block_the_next_child() {
        let provider = "test-acquire-until-head";
        let holder =
            acquire_provider_request_until(provider, 0, RequestPriority::Parent, None, None)
                .expect("拿到第一枚许可");

        let head = acquire_provider_request_until(
            provider,
            0,
            RequestPriority::Child,
            Some(std::time::Duration::from_millis(30)),
            None,
        );
        assert!(head.is_none(), "队首 Child 超时弃号");

        drop(holder);
        let next = acquire_provider_request_until(
            provider,
            0,
            RequestPriority::Child,
            Some(std::time::Duration::from_secs(2)),
            None,
        );
        assert!(
            next.is_some(),
            "队首弃号不堵死后继（serving_ticket 跳过 cancelled）"
        );
        drop(next);
    }

    /// 取消信号及时退队（change add-cron-cross-vault-run-dec21 返修）：排队者带 `cancel` 时，置位后
    /// 在短轮询间隔内返回 `None`，不等到 `deadline`（10 分钟上限）或拿到许可才退。区分度：若取消
    /// 只在拿许可后才生效（旧实现），这条用例会在 10 分钟上限上挂到超时。
    #[test]
    fn provider_acquire_until_cancel_dequeues_promptly() {
        let provider = "test-acquire-until-cancel";
        let holder =
            acquire_provider_request_until(provider, 0, RequestPriority::Parent, None, None)
                .expect("拿到第一枚许可");

        let cancel = Arc::new(AtomicBool::new(false));
        let cancel_thread = Arc::clone(&cancel);
        let handle = std::thread::spawn(move || {
            acquire_provider_request_until(
                provider,
                0,
                RequestPriority::Child,
                Some(std::time::Duration::from_secs(600)), // 10 分钟上限
                Some(&cancel_thread),
            )
        });
        // 让它进入排队，然后置取消位。
        std::thread::sleep(std::time::Duration::from_millis(80));
        cancel.store(true, Ordering::SeqCst);
        let start = std::time::Instant::now();
        let got = handle.join().expect("排队线程正常结束");
        assert!(got.is_none(), "取消后返回 None");
        assert!(
            start.elapsed() < std::time::Duration::from_secs(5),
            "取消后及时退队（短轮询内返回，不等到 10 分钟上限）"
        );
        drop(holder);
    }
}
