// 套件 `press_key` 的键名 DSL → computer use 能力侧的键名与修饰键（纯函数，单测钉住）。
//
// 两侧的 DSL 不同：套件侧是「一条 chord 串」（`+` 与 `-` 都是修饰键分隔符，字面量连字符 / 空格
// 走 `minus` / `space` 这两个键名，见 `lib/cu.mjs` 的 `keyDsl`），能力侧是「主键 + 修饰键数组」，
// 键名取自能力自己的键码表。这里只做**显式映射**：认不出的名字如实报错，不猜、不静默改写。

/** 能力侧接受的修饰键名（大小写不敏感）。套件侧写 `cmd` / `ctrl` / `alt` / `shift` / `fn`。 */
const MODIFIERS = new Map([
  ["cmd", "cmd"],
  ["command", "cmd"],
  ["ctrl", "ctrl"],
  ["control", "ctrl"],
  ["alt", "option"],
  ["option", "option"],
  ["shift", "shift"],
  ["fn", "fn"],
]);

/**
 * 套件侧键名 → 能力侧键名（字符串），或 `{ key, modifiers }`（别名自身要按 chord 表达时用）。
 * 能力侧键码表只有物理键的**字面量 / 少数命名键 / 小键盘名**（见 `KeyboardInput.keyCode`），
 * 没有 `minus` / `equals` / `plus` / `semicolon` / `leftbracket` / `rightbracket` 这类英文别名，
 * 也没有 `$`（它只认 US 布局的物理键名）；这些都在这里显式映射，场景文件保持驱动无关。
 */
const KEY_ALIASES = new Map([
  ["minus", "-"],
  ["equals", "="],
  ["plus", "+"],
  // forward Delete（⌦）在套件场景里的两种写法：能力侧键码表叫 `del`，场景里出现过
  // `forward_delete` 与 `forwarddelete`（无下划线）。别名收在驱动侧，不改场景语义。
  ["forward_delete", "del"],
  ["forwarddelete", "del"],
  // KimiCU 时代场景用英文键名写分号 / 方括号（45 / 230a / 230c / 865 / 899）；能力侧只认字面量。
  ["semicolon", ";"],
  ["leftbracket", "["],
  ["rightbracket", "]"],
  // 字面空格（153 / 260 / 272 写成 `key: " "`）与命名键 `space` 等价；能力侧只认 `space`。
  [" ", "space"],
  // `$` 不在能力侧键码表里，按物理键 + Shift 表达：`$` = shift+4（本机输入源 ABC，shift+4 产出 `$`）。
  ["$", { key: "4", modifiers: ["shift"] }],
]);

/**
 * 能力侧键码表认的名字（小写比较）。**只列能力侧实测接受的键名**（读自 macOS provider 的
 * `KeyboardInput.keyCode`），不在表里的名字一律报错——套件不猜键码。
 */
const KNOWN_KEYS = new Set([
  // 命名控制键
  "return", "enter", "tab", "space", "delete", "backspace", "escape", "esc", "capslock",
  "home", "end", "pageup", "pagedown", "del", "forward_delete",
  "left", "left_arrow", "right", "right_arrow", "up", "up_arrow", "down", "down_arrow",
  // 小键盘
  "kp_0", "kp_1", "kp_2", "kp_3", "kp_4", "kp_5", "kp_6", "kp_7", "kp_8", "kp_9",
  "kp_decimal", "kp_separator", "kp_multiply", "kp_add", "kp_clear", "kp_divide",
  "kp_enter", "kp_subtract", "kp_equal",
  // 标点（键码表里的字面量）
  "=", "-", "]", "[", ";", "'", "\\", ",", "/", ".", "`",
  // 字母与数字
  ..."abcdefghijklmnopqrstuvwxyz0123456789".split(""),
  // 功能键
  ..."f1 f2 f3 f4 f5 f6 f7 f8 f9 f10 f11 f12".split(" "),
]);

/** 把 chord 串切成 token：`+` 与 `-` 都是分隔符（`-` 单独成段时是主键，不是分隔符）。 */
function splitChord(keys) {
  const tokens = [];
  for (const segment of String(keys).split("+")) {
    if (segment === "") throw new Error(`键名 DSL 有空段：${JSON.stringify(keys)}`);
    if (segment.includes("-") && !KNOWN_KEYS.has(segment.toLowerCase())) {
      for (const sub of segment.split("-")) {
        if (sub === "") throw new Error(`键名 DSL 有空段：${JSON.stringify(keys)}`);
        tokens.push(sub);
      }
    } else {
      tokens.push(segment);
    }
  }
  return tokens;
}

/**
 * chord 串 → `{ key, modifiers }`。
 *
 * 末段是主键，其余段必须是修饰键；任一段认不出就抛错（**不静默改写、不猜键码**）。
 * 单一主键（无修饰键）也走这里，保证「认不出的名字」在两个形态下报错一致。
 */
export function mapChord(keys) {
  if (typeof keys !== "string" || keys === "") {
    throw new Error(`press_key 的 keys 必须是非空字符串，收到 ${JSON.stringify(keys)}`);
  }
  const tokens = splitChord(keys);
  const key = tokens.at(-1);
  const modifiers = tokens.slice(0, -1).map((token) => {
    const mapped = MODIFIERS.get(token.toLowerCase());
    if (!mapped) {
      throw new Error(
        `press_key 的修饰键 ${JSON.stringify(token)} 不认识（可用：cmd / ctrl / alt / shift / fn）——` +
          "不猜键码，如实报错",
      );
    }
    return mapped;
  });
  const lowered = key.toLowerCase();
  const alias = KEY_ALIASES.get(lowered);
  if (alias !== undefined) {
    // 别名自带修饰键时（如 `$` ⇒ shift+4）并进 chord；去重保证 `shift+$` 不会得到两个 shift。
    if (typeof alias === "string") return { key: alias, modifiers };
    return { key: alias.key, modifiers: [...new Set([...modifiers, ...alias.modifiers])] };
  }
  if (!KNOWN_KEYS.has(lowered)) {
    throw new Error(
      `press_key 的键名 ${JSON.stringify(key)} 不在能力侧的键码表里——不猜键码，如实报错` +
        "（套件侧别名 minus / equals / plus / semicolon / leftbracket / rightbracket / 空格 / $ 会先映射）",
    );
  }
  return { key, modifiers };
}