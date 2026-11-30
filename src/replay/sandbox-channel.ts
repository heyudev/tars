import type {
  ChannelAdapter,
  ChannelCapabilities,
  EventHandler,
  Scope,
  SendActionInput,
  SendActionResult,
  StreamSession,
} from "../core/index.js";

export interface SandboxSentMessage {
  readonly actionId: string;
  readonly scope: Scope;
  readonly deliveryStyle: string;
  readonly content: string;
  readonly replyToMessageId?: string;
  readonly attachedFeedbackBar?: boolean;
}

export interface SandboxReaction {
  readonly messageId: string;
  readonly emojiType: string;
}

/**
 * Offline sandbox channel adapter used by historical replay.
 * Never makes external network calls; records every proposed outbound action in memory.
 */
export class SandboxChannelAdapter implements ChannelAdapter {
  readonly kind = "feishu" as const;

  private readonly capabilities: ChannelCapabilities;
  readonly sentMessages: SandboxSentMessage[] = [];
  readonly reactions: SandboxReaction[] = [];
  private seq = 0;

  constructor(capabilities?: Partial<ChannelCapabilities>) {
    this.capabilities = {
      groupAllMessages: true,
      threads: true,
      reactions: true,
      interactiveCards: true,
      streamingCard: true,
      ...capabilities,
    };
  }

  getCapabilities(): ChannelCapabilities {
    return this.capabilities;
  }

  async start(_onEvent: EventHandler): Promise<void> {}

  async stop(): Promise<void> {}

  async addReaction(messageId: string, emojiType: string): Promise<void> {
    this.reactions.push({ messageId, emojiType });
  }

  async sendAction(input: SendActionInput): Promise<SendActionResult> {
    this.seq += 1;
    const messageId = `sandbox_msg_${this.seq}`;
    this.sentMessages.push({
      actionId: input.actionId,
      scope: input.scope,
      deliveryStyle: input.action.deliveryStyle,
      content: input.action.content,
      ...(input.replyToMessageId !== undefined
        ? { replyToMessageId: input.replyToMessageId }
        : {}),
    });
    return { messageId };
  }

  async openStreamSession(input: {
    readonly actionId: string;
    readonly scope: Scope;
    readonly replyToMessageId?: string;
  }): Promise<StreamSession> {
    let buffer = "";
    return {
      pushDelta: async (chunk: string) => {
        buffer += chunk;
      },
      finalize: async (finalText: string, options) => {
        this.seq += 1;
        const messageId = `sandbox_stream_${this.seq}`;
        this.sentMessages.push({
          actionId: input.actionId,
          scope: input.scope,
          deliveryStyle: "streaming_card",
          content: finalText || buffer,
          ...(input.replyToMessageId !== undefined
            ? { replyToMessageId: input.replyToMessageId }
            : {}),
          ...(options?.attachFeedbackBar !== undefined
            ? { attachedFeedbackBar: options.attachFeedbackBar }
            : {}),
        });
        return { messageId };
      },
      abort: async () => {},
    };
  }
}
