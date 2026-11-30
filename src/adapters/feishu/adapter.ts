import * as Lark from "@larksuiteoapi/node-sdk";
import type {
  ChannelAdapter,
  ChannelCapabilities,
  EventHandler,
  Scope,
  SendActionInput,
  SendActionResult,
  StreamSession,
} from "../../core/index.js";
import {
  buildCardKitStreamingSchema,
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
  normalizeBotAddedEvent,
  normalizeCardActionEvent,
  normalizeMessageReceiveEvent,
  normalizeReactionCreatedEvent,
  type FeishuBotAddedPayload,
  type FeishuCardActionPayload,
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
      ...(this.botInfo.openId ? { botOpenId: this.botInfo.openId } : {}),
    };

    const eventDispatcher = new Lark.EventDispatcher({
      loggerLevel: Lark.LoggerLevel.warn,
    }).register({
      "im.message.receive_v1": async (data: unknown) => {
        const unified = normalizeMessageReceiveEvent(
          data as FeishuMessageReceivePayload,
          normalizeCtx,
        );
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
          reply_in_thread: input.action.type === "reply_in_thread",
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
  }): Promise<StreamSession> {
    const elementId = "zilu_md_body";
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
      replyInThread: Boolean(input.scope.threadId || input.replyToMessageId),
      elementId,
    });
    await session.open();
    return session;
  }
}
