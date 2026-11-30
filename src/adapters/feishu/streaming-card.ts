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
    this.minIntervalMs = options.minIntervalMs ?? 180;
    this.elementId = options.elementId ?? "zilu_md_body";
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
    elements.push({
      tag: "action",
      actions: [
        {
          tag: "button",
          text: { tag: "plain_text", content: "有帮助" },
          type: "default",
          value: { action: "feedback_helpful", action_id: ref },
        },
        {
          tag: "button",
          text: { tag: "plain_text", content: "已解决" },
          type: "default",
          value: { action: "mark_resolved", action_id: ref },
        },
        {
          tag: "button",
          text: { tag: "plain_text", content: "无需打扰" },
          type: "default",
          value: { action: "feedback_noisy", action_id: ref },
        },
      ],
    });
  }

  return {
    schema: "2.0",
    config: {
      streaming_mode: input.streamingMode,
      wide_screen_mode: true,
    },
    body: {
      elements,
    },
  };
}
