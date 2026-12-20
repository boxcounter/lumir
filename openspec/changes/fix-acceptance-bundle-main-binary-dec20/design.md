# Design: fix-acceptance-bundle-main-binary-dec20

## 1. 约束

- 隔离必须在任何 Lumir 代码读取配置目录之前建立：`config::config_dir` 读 `XDG_CONFIG_HOME`，缺省回落 `$HOME/.config`（`src-tauri/src/config.rs:2087-2089`）；harness 另读 `$HOME/.agents`（`src-tauri/src/harness/context.rs:320-325`），sandbox 读 `$HOME`（`src-tauri/src/harness/sandbox_spec.rs:97、625`）。所以两个变量都要设，与现有包装同口径。
- 被系统拉起的进程不继承套件环境，只能从固定路径读隔离根（现有 token 约定不变）。
- `main()` 最前面是单线程，此时 `std::env::set_var` 不与任何读环境的线程竞争。
- 已知局限（与现有包装相同，不新增）：只改进程环境变量，不改 `NSHomeDirectory()`，WebKit 数据目录等按账户解析的路径不受隔离。

## 2. 方案对比

| 维度 | A. 编译期 feature + 开关内校验 bundle id | B. 仅运行时校验 bundle id |
|---|---|---|
| 生产二进制里有没有改配置目录的代码 | 没有 | 有，靠条件不走 |
| 绕过方式 | 必须重新编译并带上开关；release 带开关直接编译失败 | 复制安装版、改 Info.plist 的 id 再 ad-hoc 签名即可走进分支 |
| 验收构建的额外操作 | `build-bundle.mjs` 多传 `--features acceptance-bundle` | 无 |
| 先例 | `acceptance-web`（`src-tauri/Cargo.toml:202-205`） | 无 |
| 可机器验证「生产不含」 | 能（K1 检索字面量） | 不能（代码就在里面） |

推荐 A。开关内仍保留 bundle id 校验，作为「误把验收构建当正式版分发」时的第二道闸。

## 3. 隔离入口

纯函数 `decide(token_path, bundle_id, expected_id) -> Result<Isolation, Refusal>` 负责全部判定，`main()` 只做「调用 → 失败就 78 退出 / 成功就设两个变量」。`expected_id` 由构建期常量给出（默认 `com.lumir.app.acceptance`；M752 的 opt-in 隔离 id 经 `build-bundle.mjs` 以构建期环境变量传入），bundle id 由运行期读取主 bundle 的 Info.plist。判据与现有包装的 `case` 模式逐条对应，并补两条脚本里没有的：必须是绝对路径、规范化后不得经 `..` 逃出验收布局。

## 4. 与现有包装的关系

包装的唯一消费者是验收套件（`build-bundle.mjs` 产出、`lib/app.mjs` 前置门消费），属「零外部读者」，按 AGENTS.md「变更默认直接切断」整体删除，不保留双路径。存量产物（已构建的带包装 bundle）不迁移，下次 `build-bundle.mjs` 重建即覆盖。

## 5. 冷启动

生产构建没有这段代码，冷启动路径不变。验收构建多一次小文件读与两次 `set_var`，量级在微秒到亚毫秒，且验收构建不参与冷启动门禁。
