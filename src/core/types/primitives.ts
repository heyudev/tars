export type ChannelKind = "feishu" | "slack" | "discord" | "other";

/**
 * Isolation scope attached to every event, memory entry, item, and trace.
 * Storage queries must enforce scope filtering to prevent cross-chat leakage.
 */
export interface Scope {
  readonly workspaceId: string;
  readonly channel: ChannelKind;
  readonly chatId: string;
  readonly threadId?: string;
}

export interface Actor {
  readonly id: string;
  readonly kind: "user" | "bot" | "system";
  readonly displayName?: string;
}

export interface ChannelCapabilities {
  /** Whether the app can receive all group messages without @-mentions. */
  readonly groupAllMessages: boolean;
  /** Whether reply-in-thread is natively supported. */
  readonly threads: boolean;
  /** Whether emoji reactions can be added and subscribed to. */
  readonly reactions: boolean;
  /** Whether structured interactive cards with callbacks are supported. */
  readonly interactiveCards: boolean;
  /** Whether streaming card updates (e.g. Feishu CardKit 2.0) are supported. */
  readonly streamingCard: boolean;
}

export type UnifiedEventKind =
  | "message.received"
  | "reaction.added"
  | "card.action"
  | "bot.added"
  | "timer.fired";

export interface UnifiedEvent {
  readonly eventId: string;
  readonly kind: UnifiedEventKind;
  readonly occurredAtMs: number;
  readonly scope: Scope;
  readonly actor: Actor;
  readonly messageId?: string;
  readonly parentMessageId?: string;
  readonly mentionsBot?: boolean;
  readonly isDirectMessage?: boolean;
  readonly text?: string;
  readonly emojiType?: string;
  readonly cardActionKey?: string;
  readonly cardActionValue?: Readonly<Record<string, unknown>>;
  readonly rawPayload?: unknown;
}
