import { StateEffect } from "@codemirror/state";

/** 附件 provider 注入/变更时派发，强制重建装饰。独立成模块：attachments.ts 也要派发它（图片测量后变矮的重量），
 *  从 livePreview 引会形成循环依赖。 */
export const previewRefresh = StateEffect.define<null>();
