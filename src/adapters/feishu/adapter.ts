import * as Lark from "@larksuiteoapi/node-sdk";
import type {
  ChannelAdapter,
  ChannelCapabilities,
  EventHandler,
  Scope,
  SendActionInput,
  SendActionResult,
  StreamSession,
  UnifiedEvent,
} from "../../core/index.js";
import {
  buildCardKitStreamingSchema,
  buildOnboardingCardSchema,
  buildToolConfirmationCardSchema,
  FeishuStreamingCardSession,
  type FeishuCardKitTransport,
} from "./streaming-card.js";
import {
  probeFeishuCapabilities,
  type FeishuBotInfo,
  type FeishuProbeClient,
} from "./capabilities.js";
import {
  formatFeishuCardCallbackResponse,
  harvestFeishuMentionNames,
  normalizeBotAddedEvent,
  normalizeCardActionEvent,
  normalizeHistoryMessageItem,
  normalizeMessageReceiveEvent,
  normalizeReactionCreatedEvent,
  type FeishuBotAddedPayload,
  type FeishuCardActionPayload,
  type FeishuHistoryMessageItem,
  type FeishuMessageReceivePayload,
  type FeishuReactionCreatedPayload,
} from "./normalize.js";

export type FeishuDomain = "feishu" | "lark";

export interface FeishuAdapterConfig {
  readonly domain: FeishuDomain;
  readonly appId: string;
  readonly appSecret: string;
  readonly workspaceId?: string;
  readonly expectGroupAllMessages?: boolean;
  readonly enableStreamingCard?: boolean;
  readonly onWarning?: (message: string) => void;
}

export const FEISHU_BASELINE_CAPABILITIES: ChannelCapabilities = {
  groupAllMessages: true,
  threads: true,
  reactions: true,
  interactiveCards: true,
  streamingCard: true,
};

function resolveSdkDomain(domain: FeishuDomain): Lark.Domain {
  return domain === "lark" ? Lark.Domain.Lark : Lark.Domain.Feishu;
}

export class FeishuAdapter implements ChannelAdapter {
  readonly kind = "feishu" as const;

  private readonly config: FeishuAdapterConfig;
  private readonly client: Lark.Client;
  private wsClient: Lark.WSClient | null = null;
  private capabilities: ChannelCapabilities;
  private botInfo: FeishuBotInfo = {};
  private readonly userNameCache = new Map<string, string>();
  private readonly triedChatMemberChats = new Set<string>();
  private readonly triedUserContactIds = new Set<string>();

  constructor(config: FeishuAdapterConfig) {
    this.config = config;
    this.capabilities = {
      ...FEISHU_BASELINE_CAPABILITIES,
      groupAllMessages: config.expectGroupAllMessages ?? true,
      streamingCard: config.enableStreamingCard ?? true,
    };
    this.client = new Lark.Client({
      appId: config.appId,
      appSecret: config.appSecret,
      appType: Lark.AppType.SelfBuild,
      domain: resolveSdkDomain(config.domain),
      loggerLevel: Lark.LoggerLevel.warn,
    });
  }

  getCapabilities(): ChannelCapabilities {
    return this.capabilities;
  }

  getBotInfo(): FeishuBotInfo {
    return this.botInfo;
  }

  getBotDisplayName(): string | undefined {
    return this.botInfo.appName;
  }

  private async warmChatMemberNames(chatId: string): Promise<void> {
    if (!chatId || this.triedChatMemberChats.has(chatId)) return;
    this.triedChatMemberChats.add(chatId);
    try {
      const res = await this.client.im.v1.chatMembers.get({
        path: { chat_id: chatId },
        params: { member_id_type: "open_id", page_size: 100 },
      });
      const items = res.data?.items ?? [];
      for (const m of items) {
        if (m.member_id && m.name?.trim()) {
          this.userNameCache.set(m.member_id, m.name.trim());
        }
      }
    } catch {
      // App may not have im:chat.members:read enabled yet; degrade silently to mention-harvested names.
    }
  }

  private async resolveUserDisplayName(
    openId: string,
    chatId?: string,
  ): Promise<string | undefined> {
    if (!openId || openId === "unknown") return undefined;
    const cached = this.userNameCache.get(openId);
    if (cached) return cached;
    if (chatId) {
      await this.warmChatMemberNames(chatId);
      const afterChat = this.userNameCache.get(openId);
      if (afterChat) return afterChat;
    }
    if (this.triedUserContactIds.has(openId)) return undefined;
    this.triedUserContactIds.add(openId);
    try {
      const res = await this.client.contact.v3.user.get({
        path: { user_id: openId },
        params: { user_id_type: "open_id" },
      });
      const name = res.data?.user?.name?.trim();
      if (name) {
        this.userNameCache.set(openId, name);
        return name;
      }
    } catch {
      // App may not have contact:user.base:readonly; degrade silently.
    }
    return undefined;
  }

  async start(onEvent: EventHandler): Promise<void> {
    const probeClient: FeishuProbeClient = {
      getBotInfo: async () => {
        const res = (await this.client.request({
          method: "GET",
          url: "/open-apis/bot/v3/info",
        })) as {
          bot?: { open_id?: string; app_name?: string };
        };
        return {
          ...(res.bot?.open_id ? { openId: res.bot.open_id } : {}),
          ...(res.bot?.app_name ? { appName: res.bot.app_name } : {}),
        };
      },
    };

    const probeResult = await probeFeishuCapabilities(probeClient, {
      expectGroupAllMessages: this.config.expectGroupAllMessages ?? true,
      enableStreamingCard: this.config.enableStreamingCard ?? true,
    });
    this.botInfo = probeResult.botInfo;
    this.capabilities = probeResult.capabilities;
    for (const warning of probeResult.warnings) {
      this.config.onWarning?.(warning);
    }

    const normalizeCtx = {
      workspaceId: this.config.workspaceId ?? this.config.appId,
      appId: this.config.appId,
      ...(this.botInfo.openId ? { botOpenId: this.botInfo.openId } : {}),
      userNames: this.userNameCache,
    };

    const eventDispatcher = new Lark.EventDispatcher({
      loggerLevel: Lark.LoggerLevel.warn,
    }).register({
      "im.message.receive_v1": async (data: unknown) => {
        const payload = data as FeishuMessageReceivePayload;
        harvestFeishuMentionNames(payload.message?.mentions, this.userNameCache);
        const senderOpenId = payload.sender?.sender_id?.open_id;
        if (senderOpenId && !this.userNameCache.has(senderOpenId)) {
          await this.resolveUserDisplayName(
            senderOpenId,
            payload.message?.chat_type === "group"
              ? payload.message?.chat_id
              : undefined,
          );
        }
        const unified = normalizeMessageReceiveEvent(payload, normalizeCtx);
        if (unified) {
          await onEvent(unified);
        }
      },
      "im.message.reaction.created_v1": async (data: unknown) => {
        const unified = normalizeReactionCreatedEvent(
          data as FeishuReactionCreatedPayload,
          normalizeCtx,
        );
        if (unified) {
          await onEvent(unified);
        }
      },
      "im.message.reaction.deleted_v1": async () => {
        // Handled silently to avoid SDK warning noise on reaction removal.
      },
      "card.action.trigger": async (data: unknown) => {
        const unified = normalizeCardActionEvent(
          data as FeishuCardActionPayload,
          normalizeCtx,
        );
        if (!unified) return {};
        const ack = await onEvent(unified);
        return formatFeishuCardCallbackResponse(ack ?? undefined);
      },
      "im.chat.member.bot.added_v1": async (data: unknown) => {
        const unified = normalizeBotAddedEvent(
          data as FeishuBotAddedPayload,
          normalizeCtx,
        );
        if (unified) {
          await onEvent(unified);
        }
      },
      "im.chat.member.bot.deleted_v1": async () => {
        // Handled silently to avoid SDK warning noise when bot is removed from a chat.
      },
    });

    this.wsClient = new Lark.WSClient({
      appId: this.config.appId,
      appSecret: this.config.appSecret,
      domain: resolveSdkDomain(this.config.domain),
      loggerLevel: Lark.LoggerLevel.warn,
    });

    await this.wsClient.start({ eventDispatcher });
  }

  async stop(): Promise<void> {
    if (this.wsClient) {
      this.wsClient.close({ force: true });
      this.wsClient = null;
    }
  }

  async addReaction(messageId: string, emojiType: string): Promise<void> {
    await this.client.im.v1.messageReaction.create({
      path: { message_id: messageId },
      data: {
        reaction_type: { emoji_type: emojiType },
      },
    });
  }

  async sendAction(input: SendActionInput): Promise<SendActionResult> {
    const content = JSON.stringify({ text: input.action.content });

    if (input.replyToMessageId) {
      const res = await this.client.im.v1.message.reply({
        path: { message_id: input.replyToMessageId },
        data: {
          msg_type: "text",
          content,
          reply_in_thread:
            input.replyInThread ?? Boolean(input.scope.threadId),
          uuid: input.idempotencyKey,
        },
      });
      return { messageId: res.data?.message_id ?? "" };
    }

    const receiveIdType = input.action.type === "send_dm" ? "open_id" : "chat_id";
    const receiveId =
      input.action.type === "send_dm" ? input.action.target : input.scope.chatId;

    const res = await this.client.im.v1.message.create({
      params: { receive_id_type: receiveIdType },
      data: {
        receive_id: receiveId,
        msg_type: "text",
        content,
        uuid: input.idempotencyKey,
      },
    });
    return { messageId: res.data?.message_id ?? "" };
  }

  async openStreamSession(input: {
    readonly actionId: string;
    readonly scope: Scope;
    readonly replyToMessageId?: string;
    readonly replyInThread?: boolean;
  }): Promise<StreamSession> {
    const elementId = "tars_md_body";
    const transport: FeishuCardKitTransport = {
      createStreamingCard: async ({ elementId: elId, initialContent }) => {
        const cardJson = buildCardKitStreamingSchema({
          elementId: elId,
          content: initialContent,
          streamingMode: true,
        });
        const res = (await this.client.request({
          method: "POST",
          url: "/open-apis/cardkit/v1/cards",
          data: {
            type: "card_json",
            data: JSON.stringify(cardJson),
          },
        })) as { data?: { card_id?: string } };
        const cardId = res.data?.card_id;
        if (!cardId) {
          throw new Error("CardKit createStreamingCard did not return card_id");
        }
        return { cardId };
      },

      sendCardMessage: async ({
        cardId,
        chatId,
        replyToMessageId,
        replyInThread,
        idempotencyKey,
      }) => {
        const content = JSON.stringify({
          type: "card",
          data: { card_id: cardId },
        });
        if (replyToMessageId) {
          const res = await this.client.im.v1.message.reply({
            path: { message_id: replyToMessageId },
            data: {
              msg_type: "interactive",
              content,
              reply_in_thread: replyInThread,
              uuid: idempotencyKey,
            },
          });
          return { messageId: res.data?.message_id ?? "" };
        }
        const res = await this.client.im.v1.message.create({
          params: { receive_id_type: "chat_id" },
          data: {
            receive_id: chatId,
            msg_type: "interactive",
            content,
            uuid: idempotencyKey,
          },
        });
        return { messageId: res.data?.message_id ?? "" };
      },

      updateElementContent: async ({
        cardId,
        elementId: elId,
        content,
        sequence,
      }) => {
        await this.client.request({
          method: "PUT",
          url: `/open-apis/cardkit/v1/cards/${cardId}/elements/${elId}/content`,
          data: {
            content,
            sequence,
            uuid: `${input.actionId.slice(0, 40)}-${sequence}`,
          },
        });
      },

      closeStreaming: async ({
        cardId,
        sequence,
        finalContent,
        attachFeedbackBar,
      }) => {
        // Explicitly turn off streaming_mode via PATCH settings first so Feishu
        // exits typewriter loading immediately (otherwise it lingers up to 10m).
        await this.client.request({
          method: "PATCH",
          url: `/open-apis/cardkit/v1/cards/${cardId}/settings`,
          data: {
            settings: JSON.stringify({ config: { streaming_mode: false } }),
            sequence,
            uuid: `${input.actionId.slice(0, 38)}-set-${sequence}`,
          },
        });

        if (attachFeedbackBar) {
          const finalCard = buildCardKitStreamingSchema({
            elementId,
            content: finalContent,
            streamingMode: false,
            attachFeedbackBar: true,
            actionId: input.actionId,
          });
          await this.client.request({
            method: "PUT",
            url: `/open-apis/cardkit/v1/cards/${cardId}`,
            data: {
              card: {
                type: "card_json",
                data: JSON.stringify(finalCard),
              },
              sequence: sequence + 1,
              uuid: `${input.actionId.slice(0, 38)}-fin-${sequence + 1}`,
            },
          });
        }
      },
    };

    const session = new FeishuStreamingCardSession({
      transport,
      actionId: input.actionId,
      chatId: input.scope.chatId,
      ...(input.replyToMessageId !== undefined
        ? { replyToMessageId: input.replyToMessageId }
        : {}),
      replyInThread: input.replyInThread ?? Boolean(input.scope.threadId),
      elementId,
    });
    await session.open();
    return session;
  }

  async fetchRecentHistory(input: {
    readonly scope: Scope;
    readonly limit: number;
    readonly sinceMs?: number;
  }): Promise<UnifiedEvent[]> {
    const limit = Math.max(1, Math.min(200, input.limit));
    await this.warmChatMemberNames(input.scope.chatId);
    const rawItems: FeishuHistoryMessageItem[] = [];
    let pageToken: string | undefined;
    const normalizeCtx = {
      workspaceId: input.scope.workspaceId,
      appId: this.config.appId,
      ...(this.botInfo.openId ? { botOpenId: this.botInfo.openId } : {}),
      userNames: this.userNameCache,
    };
    const startTimeSec =
      input.sinceMs !== undefined
        ? String(Math.floor(input.sinceMs / 1000))
        : undefined;

    while (rawItems.length < limit) {
      const pageSize = Math.min(50, limit - rawItems.length);
      const res = await this.client.im.v1.message.list({
        params: {
          container_id_type: "chat",
          container_id: input.scope.chatId,
          page_size: pageSize,
          sort_type: "ByCreateTimeDesc",
          ...(startTimeSec !== undefined ? { start_time: startTimeSec } : {}),
          ...(pageToken !== undefined ? { page_token: pageToken } : {}),
        },
      });

      const items = (res.data?.items ?? []) as FeishuHistoryMessageItem[];
      for (const item of items) {
        harvestFeishuMentionNames(item.mentions, this.userNameCache);
        rawItems.push(item);
        if (rawItems.length >= limit) break;
      }

      if (!res.data?.has_more || !res.data?.page_token) {
        break;
      }
      pageToken = res.data.page_token;
    }

    const collected: UnifiedEvent[] = [];
    for (const item of rawItems) {
      const normalized = normalizeHistoryMessageItem(
        item,
        input.scope.chatId,
        normalizeCtx,
      );
      if (normalized) {
        collected.push(normalized);
      }
    }

    // API returned newest -> oldest; return chronological oldest -> newest.
    return collected.reverse();
  }

  async sendOnboardingCard(input: {
    readonly scope: Scope;
    readonly targetKind: "chat" | "dm";
    readonly targetId: string;
    readonly botName?: string;
    readonly chatName?: string;
    readonly historyCount: number;
    readonly mode: "off" | "dry_run" | "live";
  }): Promise<SendActionResult> {
    const botName = input.botName ?? this.botInfo.appName;
    const card = buildOnboardingCardSchema({
      chatId: input.scope.chatId,
      ...(botName !== undefined ? { botName } : {}),
      ...(input.chatName !== undefined ? { chatName: input.chatName } : {}),
      historyCount: input.historyCount,
      mode: input.mode,
    });
    const res = await this.client.im.v1.message.create({
      params: {
        receive_id_type: input.targetKind === "dm" ? "open_id" : "chat_id",
      },
      data: {
        receive_id: input.targetId,
        msg_type: "interactive",
        content: JSON.stringify(card),
      },
    });
    return { messageId: res.data?.message_id ?? "" };
  }

  async sendToolConfirmationCard(input: {
    readonly scope: Scope;
    readonly confirmationId: string;
    readonly toolName: string;
    readonly toolLabel: string;
    readonly identity: "bot" | "user";
    readonly summary: string;
    readonly expiresAtMs: number;
    readonly replyToMessageId?: string;
  }): Promise<SendActionResult> {
    const card = buildToolConfirmationCardSchema({
      confirmationId: input.confirmationId,
      toolName: input.toolName,
      toolLabel: input.toolLabel,
      identity: input.identity,
      summary: input.summary,
      expiresAtMs: input.expiresAtMs,
    });
    const content = JSON.stringify(card);
    if (input.replyToMessageId) {
      const res = await this.client.im.v1.message.reply({
        path: { message_id: input.replyToMessageId },
        data: {
          msg_type: "interactive",
          content,
          reply_in_thread: Boolean(input.scope.threadId),
        },
      });
      return { messageId: res.data?.message_id ?? "" };
    }
    const res = await this.client.im.v1.message.create({
      params: { receive_id_type: "chat_id" },
      data: {
        receive_id: input.scope.chatId,
        msg_type: "interactive",
        content,
      },
    });
    return { messageId: res.data?.message_id ?? "" };
  }
}
