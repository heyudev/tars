import type { Clock, StreamSession } from "../../core/index.js";
import { SystemClock } from "../../core/index.js";

/**
 * Closes unbalanced Markdown delimiters (fenced code blocks, inline code, bold)
 * during intermediate streaming updates so Feishu clients render cleanly without flickering.
 */
export function closeIncompleteMarkdown(text: string): string {
  let result = text;

  const fenceMatches = result.match(/```/g);
  const insideCodeFence = (fenceMatches?.length ?? 0) % 2 === 1;
  if (insideCodeFence) {
    return `${result}\n\`\`\``;
  }

  // Only check inline markers outside closed fenced blocks.
  const withoutFences = result.replace(/```[\s\S]*?```/g, "");
  const inlineBackticks = (withoutFences.match(/`/g) ?? []).length;
  if (inlineBackticks % 2 === 1) {
    result += "`";
  }

  const boldMarkers = (withoutFences.match(/\*\*/g) ?? []).length;
  if (boldMarkers % 2 === 1) {
    result += "**";
  }

  return result;
}

export interface FeishuCardKitTransport {
  createStreamingCard(input: {
    readonly elementId: string;
    readonly initialContent: string;
  }): Promise<{ readonly cardId: string }>;

  sendCardMessage(input: {
    readonly cardId: string;
    readonly chatId: string;
    readonly replyToMessageId?: string;
    readonly replyInThread: boolean;
    readonly idempotencyKey: string;
  }): Promise<{ readonly messageId: string }>;

  updateElementContent(input: {
    readonly cardId: string;
    readonly elementId: string;
    readonly content: string;
    readonly sequence: number;
  }): Promise<void>;

  closeStreaming(input: {
    readonly cardId: string;
    readonly sequence: number;
    readonly finalContent: string;
    readonly attachFeedbackBar: boolean;
  }): Promise<void>;
}

export interface FeishuStreamingCardSessionOptions {
  readonly transport: FeishuCardKitTransport;
  readonly actionId: string;
  readonly chatId: string;
  readonly replyToMessageId?: string;
  readonly replyInThread: boolean;
  readonly clock?: Clock;
  /** Minimum interval between remote CardKit content updates (150-200ms recommended). */
  readonly minIntervalMs?: number;
  readonly elementId?: string;
}

/**
 * Implements smooth Feishu CardKit 2.0 streaming updates with local buffering,
 * 150-200ms throttling, monotonic sequence numbers, and Markdown closure protection.
 */
export class FeishuStreamingCardSession implements StreamSession {
  private readonly transport: FeishuCardKitTransport;
  private readonly actionId: string;
  private readonly chatId: string;
  private readonly replyToMessageId: string | undefined;
  private readonly replyInThread: boolean;
  private readonly clock: Clock;
  private readonly minIntervalMs: number;
  private readonly elementId: string;

  private cardId: string | null = null;
  private messageId = "";
  private accumulated = "";
  private sequence = 0;
  private lastFlushAtMs = 0;
  private closed = false;

  constructor(options: FeishuStreamingCardSessionOptions) {
    this.transport = options.transport;
    this.actionId = options.actionId;
    this.chatId = options.chatId;
    this.replyToMessageId = options.replyToMessageId;
    this.replyInThread = options.replyInThread;
    this.clock = options.clock ?? new SystemClock();
    this.minIntervalMs = options.minIntervalMs ?? 250;
    this.elementId = options.elementId ?? "tars_md_body";
  }

  async open(): Promise<void> {
    if (this.cardId) return;
    const created = await this.transport.createStreamingCard({
      elementId: this.elementId,
      initialContent: "…",
    });
    this.cardId = created.cardId;

    const sent = await this.transport.sendCardMessage({
      cardId: this.cardId,
      chatId: this.chatId,
      ...(this.replyToMessageId !== undefined
        ? { replyToMessageId: this.replyToMessageId }
        : {}),
      replyInThread: this.replyInThread,
      idempotencyKey: this.actionId.slice(0, 50),
    });
    this.messageId = sent.messageId;
    this.lastFlushAtMs = this.clock.nowMs();
  }

  async pushDelta(chunk: string): Promise<void> {
    if (this.closed || !chunk) return;
    if (!this.cardId) {
      await this.open();
    }
    this.accumulated += chunk;

    const nowMs = this.clock.nowMs();
    if (nowMs - this.lastFlushAtMs < this.minIntervalMs) {
      return;
    }

    this.sequence += 1;
    this.lastFlushAtMs = nowMs;
    await this.transport.updateElementContent({
      cardId: this.cardId!,
      elementId: this.elementId,
      content: closeIncompleteMarkdown(this.accumulated),
      sequence: this.sequence,
    });
  }

  async finalize(
    finalText: string,
    options?: { readonly attachFeedbackBar?: boolean },
  ): Promise<{ readonly messageId: string }> {
    if (!this.cardId) {
      await this.open();
    }
    this.closed = true;
    const content = finalText || this.accumulated;

    this.sequence += 1;
    await this.transport.updateElementContent({
      cardId: this.cardId!,
      elementId: this.elementId,
      content,
      sequence: this.sequence,
    });

    this.sequence += 1;
    await this.transport.closeStreaming({
      cardId: this.cardId!,
      sequence: this.sequence,
      finalContent: content,
      attachFeedbackBar: options?.attachFeedbackBar ?? true,
    });

    return { messageId: this.messageId };
  }

  async abort(reason: string): Promise<void> {
    if (this.closed || !this.cardId) {
      this.closed = true;
      return;
    }
    this.closed = true;
    const fallbackText = this.accumulated.trim()
      ? `${closeIncompleteMarkdown(this.accumulated)}\n\n> 生成中断（${reason}）`
      : `生成中断（${reason}）`;

    this.sequence += 1;
    await this.transport.closeStreaming({
      cardId: this.cardId,
      sequence: this.sequence,
      finalContent: fallbackText,
      attachFeedbackBar: false,
    });
  }
}

export function buildCardKitStreamingSchema(input: {
  readonly elementId: string;
  readonly content: string;
  readonly streamingMode: boolean;
  readonly attachFeedbackBar?: boolean;
  readonly actionId?: string;
}): Record<string, unknown> {
  const elements: Array<Record<string, unknown>> = [
    {
      tag: "markdown",
      element_id: input.elementId,
      content: input.content,
    },
  ];

  if (input.attachFeedbackBar && !input.streamingMode) {
    const ref = input.actionId ?? "";
    const makeBtn = (label: string, action: string): Record<string, unknown> => ({
      tag: "column",
      width: "auto",
      elements: [
        {
          tag: "button",
          text: { tag: "plain_text", content: label },
          type: "text",
          size: "small",
          behaviors: [{ type: "callback", value: { action, action_id: ref } }],
        },
      ],
    });

    elements.push({
      tag: "column_set",
      flex_mode: "none",
      horizontal_spacing: "small",
      columns: [
        makeBtn("有帮助", "feedback_helpful"),
        makeBtn("已解决", "mark_resolved"),
        makeBtn("无需打扰", "feedback_noisy"),
      ],
    });
  }

  return {
    schema: "2.0",
    config: {
      streaming_mode: input.streamingMode,
      update_multi: true,
    },
    body: {
      elements,
    },
  };
}

export function buildOnboardingCardSchema(input: {
  readonly chatId: string;
  readonly botName?: string;
  readonly chatName?: string;
  readonly historyCount: number;
  readonly mode: string;
}): Record<string, unknown> {
  const botLabel = input.botName?.trim() || "AI 助手";
  const label = input.chatName ? `「${input.chatName}」` : `本群`;
  const modeLabel =
    input.mode === "live"
      ? "正式模式（live）"
      : input.mode === "dry_run"
        ? "试跑模式（dry_run）"
        : "关闭（off）";
  const historyNote =
    input.historyCount > 0
      ? `已在后台静默同步最近 **${input.historyCount}** 条群消息作为初始上下文，不会主动刷屏。群内任何成员都可以点击下方按钮让我梳理近期未闭环事项与建议。`
      : "未拉取到入群前历史消息（可能暂无历史记录或受群历史可见性限制），将从后续新消息开始建立上下文。";

  const elements: Array<Record<string, unknown>> = [
    {
      tag: "markdown",
      content: `**${botLabel} 已加入 ${label}**\n\n${historyNote}\n当前运行模式：${modeLabel}。`,
    },
    {
      tag: "column_set",
      flex_mode: "none",
      horizontal_spacing: "small",
      columns: [
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: "梳理近期事项与建议" },
              type: "primary",
              size: "small",
              behaviors: [
                {
                  type: "callback",
                  value: {
                    action: "onboarding_summarize",
                    target_chat_id: input.chatId,
                  },
                },
              ],
            },
          ],
        },
        {
          tag: "column",
          width: "auto",
          elements: [
            {
              tag: "button",
              text: { tag: "plain_text", content: "保持静默" },
              type: "default",
              size: "small",
              behaviors: [
                {
                  type: "callback",
                  value: {
                    action: "onboarding_dismiss",
                    target_chat_id: input.chatId,
                  },
                },
              ],
            },
          ],
        },
      ],
    },
  ];

  return {
    schema: "2.0",
    config: {
      update_multi: true,
    },
    body: {
      elements,
    },
  };
}

export function buildToolConfirmationCardSchema(input: {
  readonly confirmationId: string;
  readonly toolName: string;
  readonly toolLabel: string;
  readonly identity: "bot" | "user";
  readonly summary: string;
  readonly expiresAtMs: number;
}): Record<string, unknown> {
  const expireStr = new Date(input.expiresAtMs).toLocaleTimeString("zh-CN", {
    hour12: false,
  });
  const idLabel =
    input.identity === "user" ? "管理员个人身份 (user)" : "应用机器人身份 (bot)";

  return {
    schema: "2.0",
    config: {
      update_multi: true,
    },
    body: {
      elements: [
        {
          tag: "markdown",
          content: [
            `**待确认操作 · ${input.toolLabel}**`,
            "",
            `${input.summary}`,
            "",
            `- **工具**：\`${input.toolName}\``,
            `- **执行身份**：${idLabel}`,
            `- **有效期至**：${expireStr}（过期自动失效）`,
          ].join("\n"),
        },
        {
          tag: "column_set",
          flex_mode: "none",
          horizontal_spacing: "small",
          columns: [
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: "确认执行" },
                  type: "primary",
                  size: "small",
                  behaviors: [
                    {
                      type: "callback",
                      value: {
                        action: "tool_confirm",
                        confirmation_id: input.confirmationId,
                      },
                    },
                  ],
                },
              ],
            },
            {
              tag: "column",
              width: "auto",
              elements: [
                {
                  tag: "button",
                  text: { tag: "plain_text", content: "取消" },
                  type: "default",
                  size: "small",
                  behaviors: [
                    {
                      type: "callback",
                      value: {
                        action: "tool_cancel",
                        confirmation_id: input.confirmationId,
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  };
}
