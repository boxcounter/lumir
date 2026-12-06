# multi-tabs 增量规格

## MODIFIED Requirements

### Requirement: 退出前的保存全部确认

有未保存修改时，后端退出守卫拦截 ⌘Q / 关窗后，前端 SHALL 显示**居中的模态弹框**作为唯一可见
出口，MUST NOT 只用瞬时 / 自消隐的 toast。弹框 SHALL 说明存在未保存修改，并提供三条动作：
「保存全部并退出」（主按钮、默认焦点）、「放弃全部并退出…」（destructive 样式、与其他动作分离、
MUST NOT 持默认焦点）与「取消」（次按钮）。

「保存全部并退出」SHALL 复用既有的保存全部屏障（与 `document.save-all` 同一实现）：保存全部
脏标签、标签会话真实 flush、阅读位置真实 flush、后端 dirty 镜像 awaited 同步，并在同步后复查
dirty。只有屏障报告全部成功且本地复查无新 dirty 时，才 SHALL 请求退出；保存失败 / 冲突 /
出现新 dirty 时 MUST NOT 退出，弹框与现场 SHALL 保持，错误 SHALL 可见，MUST NOT 自动重试。

「放弃全部并退出…」SHALL 在**同一个弹框**内进入第二确认，MUST NOT 叠出第二个遮罩。第一次选择
它 MUST NOT 保存、清理备份或请求退出；第二确认 SHALL 显示当前全部 pane 的实时 dirty 标签数
（MUST NOT 使用打开弹框时的旧快照），默认焦点 SHALL 落在「取消」，最终确认动作 MUST NOT 持默认
焦点。两个阶段的 Escape 均 SHALL 完整取消；取消后文档内容与磁盘文件逐字节不变。

最终确认后，前端 SHALL 先完成备份静默化（取消这些 dirty 路径的待写 debounce、阻止退出阶段排入
新备份、await 已在途的备份写入），再调用**独立的**显式 discard 退出命令。该命令 SHALL 逐条删除
这些 dirty 文档对应的崩溃备份，**全部删除成功后**才 SHALL 清 dirty 镜像并退出；任一删除失败
MUST NOT 退出、MUST NOT 清镜像，前端 SHALL 保持 dirty 与文档内容、恢复仍 dirty 文档的备份保护，
并 MUST NOT 自动重试。MUST NOT 只清 dirty 镜像放行退出，MUST NOT 清空整个 recovery 目录。

放弃路径 MUST NOT 调用保存屏障，MUST NOT 调用 `markCleanOf` 或伪造 dirty=false；dirty 真源 SHALL
保持到进程真正退出，vault 内原文件字节 SHALL 保持不变。保存全部在跑或有文档保存在写盘时 MUST NOT
开始清理（SHALL 给出可见提示并由用户稍后重新确认，MUST NOT 排队补做）。最终确认后 SHALL 单飞：
重复点击 / 取消 / Escape 均 MUST NOT 产生第二个清理或退出请求。

普通退出 SHALL 经后端命令执行，该命令 MUST 在退出前复核 dirty 镜像为 false；镜像仍为 true 时
MUST 拒绝退出并返回稳定错误码。普通退出守卫 MUST NOT 因本能力放宽；显式 discard 是另一条独立
入口，MUST NOT 通过给普通退出命令增加 mode 实现。前端 MUST NOT 通过合成键盘事件、Apple Event
或信号量绕过普通守卫。

「取消」SHALL 只关闭弹框，MUST NOT 退出、MUST NOT 保存或丢弃任何内容。正常干净退出 MUST NOT
出现弹框。

弹框 SHALL 满足：初始焦点落在主按钮；Tab / Shift+Tab 在弹框内循环（第二确认只在可见动作内）；
打开期间背景置 `inert`；关闭后焦点还原到打开前的元素。连续收到退出拦截通知时 MUST NOT 叠出
多个弹框、MUST NOT 重置确认阶段或触发重复退出；保存 / 清理 / 退出进行中收到的取消意图 MUST 被
忽略。

#### Scenario: 未保存时退出出现居中弹框

- **WHEN** 任一标签有未保存修改，用户按 ⌘Q（或点关闭窗口）
- **THEN** 应用不退出，出现居中的模态弹框，说明存在未保存修改，提供「保存全部并退出」「放弃全部
  并退出…」「取消」三条动作；「放弃全部并退出…」是 destructive 样式、与其他动作分离且不持焦点；
  背景不可交互，焦点在「保存全部并退出」

#### Scenario: 保存全部并退出

- **WHEN** 弹框内点「保存全部并退出」，保存屏障全部成功且没有新 dirty
- **THEN** 全部脏标签内容落盘、标签会话与阅读位置完成 flush，随后经受控后端命令退出；
  退出命令执行前复核 dirty 镜像为 false

#### Scenario: 保存失败保持弹框与现场

- **WHEN** 弹框内点「保存全部并退出」，保存冲突 / 写失败 / flush 失败 / 同步后出现新 dirty
- **THEN** 不退出；弹框仍在，错误可见，未保存内容仍在编辑器内；MUST NOT 自动重试

#### Scenario: 放弃全部并退出需要第二确认

- **WHEN** 有多个 dirty 标签，用户点「放弃全部并退出…」
- **THEN** 同一个弹框进入第二确认并显示实时 dirty 标签数；第一次点击 MUST NOT 保存、清理备份或
  退出；默认焦点落在「取消」；磁盘文件与编辑器内容逐字节不变

#### Scenario: 放弃全部并退出

- **WHEN** 第二确认中用户点「放弃并退出」
- **THEN** 备份写入先被静默化并等完在途写入，随后这些 dirty 文档的崩溃备份被逐条删除；全部成功
  后清 dirty 镜像并退出；MUST NOT 调用保存屏障；vault 内原文件字节不变；MUST NOT 为这些文档留下
  可恢复的崩溃备份

#### Scenario: 放弃清理失败保持现场

- **WHEN** 第二确认后任一备份删除失败，或显式退出命令被拒绝
- **THEN** 应用不退出、dirty 镜像不清；弹框留场、错误可见，文档内容仍在；前端恢复仍 dirty 文档
  的备份保护，MUST NOT 自动重试

#### Scenario: 取消与 Escape 只关闭弹框

- **WHEN** 弹框内点「取消」，或焦点在弹框内按 Escape（初始阶段或第二确认）
- **THEN** 弹框关闭、焦点回到打开前的元素；应用不退出，文档内容与磁盘文件逐字节不变

#### Scenario: 连续退出拦截不叠弹

- **WHEN** 弹框已打开时再次按 ⌘Q / 再次收到退出拦截通知
- **THEN** 仍然只有一个弹框，不新建第二个弹框，也不产生重复的退出请求；第二确认页 MUST NOT 被
  重置回初始阶段

#### Scenario: 保存期间新 dirty 不退出

- **WHEN** 「保存全部并退出」执行期间用户继续编辑，或保存完成后、退出命令到达前出现新的未保存修改
- **THEN** 不退出；弹框保持并给出可见错误；MUST NOT 以旧的保存成功结果放行退出

#### Scenario: 保存或备份在途时不开始放弃

- **WHEN** 保存全部正在执行或某文档保存在写盘，用户在第二确认点「放弃并退出」
- **THEN** 不发出显式 discard 命令、不清理备份、不退出；给出可见提示，焦点回到「取消」；
  MUST NOT 排队等待后自动补做

#### Scenario: 后端复核拒绝退出

- **WHEN** 普通退出请求到达时后端 dirty 镜像仍为 true
- **THEN** 后端拒绝退出并返回稳定错误码，应用不退出；该拒绝 MUST NOT 被前端当作成功；普通退出
  守卫不因显式 discard 能力放宽

#### Scenario: 干净退出不出现弹框

- **WHEN** 没有任何未保存修改，用户按 ⌘Q
- **THEN** 应用正常退出，MUST NOT 出现退出确认弹框
