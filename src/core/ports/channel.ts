import type {
  ChannelCapabilities,
  ChannelKind,
  Scope,
  UnifiedEvent,
} from "../types/primitives.js";
import type { ChatRunMode, ProposedAction } from "../types/decision.js";

/**
 * Optimistic acknowledgement returned synchronously for interactive card callbacks
 * (must finish well within Feishu's 3-second callback deadline).
 */
export interface CardActionAck {
  readonly toast?: {
    readonly type: "success" | "info" | "warning" | "error";
    readonly content: string;
  };
  readonly immediateStatusText?: string;
}

/**
 * Abstract streaming output session.
 * Feishu implements this via CardKit 2.0 streaming updates with local throttling;
 * channels without streaming cards buffer deltas and send a single final message.
 */
export interface StreamSession {
  pushDelta(chunk: string): Promise<void>;
  finalize(finalText: string, options?: { readonly attachFeedbackBar?: boolean }): Promise<{
    readonly messageId: string;
  }>;
  abort(reason: string): Promise<void>;
}

export interface SendActionInput {
  readonly actionId: string;
  readonly idempotencyKey: string;
  readonly scope: Scope;
  readonly action: ProposedAction;
  readonly replyToMessageId?: string;
  readonly replyInThread?: boolean;
}

export interface SendActionResult {
  readonly messageId: string;
}

export type EventHandler = (event: UnifiedEvent) => Promise<CardActionAck | void>;

export interface ChannelAdapter {
  readonly kind: ChannelKind;
  getCapabilities(): ChannelCapabilities;
  /** Returns the bot's display name configured on the IM platform (e.g. Feishu app_name). */
  getBotDisplayName?(): string | undefined;
  start(onEvent: EventHandler): Promise<void>;
  stop(): Promise<void>;
  addReaction?(messageId: string, emojiType: string): Promise<void>;
  sendAction(input: SendActionInput): Promise<SendActionResult>;
  openStreamSession?(input: {
    readonly actionId: string;
    readonly scope: Scope;
    readonly replyToMessageId?: string;
    readonly replyInThread?: boolean;
  }): Promise<StreamSession>;
  /**
   * Fetches recent message history for a chat (oldest -> newest) for silent cold-start context.
   * Channels or permissions that do not allow history reading may omit this or return [].
   */
  fetchRecentHistory?(input: {
    readonly scope: Scope;
    readonly limit: number;
    readonly sinceMs?: number;
  }): Promise<UnifiedEvent[]>;
  /**
   * Sends a compact onboarding card with an opt-in "summarize recent history" callback button.
   */
  sendOnboardingCard?(input: {
    readonly scope: Scope;
    readonly targetKind: "chat" | "dm";
    readonly targetId: string;
    readonly botName?: string;
    readonly chatName?: string;
    readonly historyCount: number;
    readonly mode: ChatRunMode;
  }): Promise<SendActionResult>;
  /**
   * Sends an interactive L2 confirmation card for write tools (docs/sheets/base/whiteboard/tasks).
   */
  sendToolConfirmationCard?(input: {
    readonly scope: Scope;
    readonly confirmationId: string;
    readonly toolName: string;
    readonly toolLabel: string;
    readonly identity: "bot" | "user";
    readonly summary: string;
    readonly expiresAtMs: number;
    readonly replyToMessageId?: string;
  }): Promise<SendActionResult>;
}
