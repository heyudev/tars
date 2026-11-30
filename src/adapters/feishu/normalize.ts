import type {
  CardActionAck,
  Scope,
  UnifiedEvent,
} from "../../core/index.js";

export interface FeishuNormalizeContext {
  readonly workspaceId: string;
  readonly appId?: string;
  readonly botOpenId?: string;
  readonly userNames?: ReadonlyMap<string, string>;
}

export interface FeishuMention {
  readonly key?: string;
  readonly id?:
    | string
    | {
        readonly open_id?: string;
        readonly user_id?: string;
        readonly union_id?: string;
      };
  readonly name?: string;
}

function getMentionOpenId(m: FeishuMention): string | undefined {
  if (typeof m.id === "string") return m.id;
  return m.id?.open_id ?? m.id?.user_id;
}

/**
 * Passively harvests `open_id -> displayName` mappings from Feishu message mentions
 * without requiring any additional Feishu contact scopes.
 */
export function harvestFeishuMentionNames(
  mentions: readonly FeishuMention[] | undefined,
  cache: Map<string, string>,
): void {
  if (!mentions) return;
  for (const m of mentions) {
    const id = getMentionOpenId(m);
    const name = m.name?.trim();
    if (id && name && !id.startsWith("@_")) {
      cache.set(id, name);
    }
  }
}

function resolveMentionPlaceholders(
  text: string,
  mentions: readonly FeishuMention[] | undefined,
): string {
  if (!text || !mentions || mentions.length === 0) return text;
  let result = text;
  for (const m of mentions) {
    if (m.key && m.name?.trim()) {
      result = result.split(m.key).join(`@${m.name.trim()}`);
    }
  }
  return result;
}

export interface FeishuMessageReceivePayload {
  readonly event_id?: string;
  readonly tenant_key?: string;
  readonly sender?: {
    readonly sender_id?: {
      readonly open_id?: string;
      readonly user_id?: string;
      readonly union_id?: string;
    };
    readonly sender_type?: string;
  };
  readonly message?: {
    readonly message_id?: string;
    readonly root_id?: string;
    readonly parent_id?: string;
    readonly thread_id?: string;
    readonly create_time?: string;
    readonly chat_id?: string;
    readonly chat_type?: string;
    readonly message_type?: string;
    readonly content?: string;
    readonly mentions?: readonly FeishuMention[];
  };
}

export interface FeishuReactionCreatedPayload {
  readonly event_id?: string;
  readonly tenant_key?: string;
  readonly app_id?: string;
  readonly message_id?: string;
  readonly chat_id?: string;
  readonly operator_type?: string;
  readonly user_id?: {
    readonly open_id?: string;
    readonly user_id?: string;
    readonly union_id?: string;
  };
  readonly operator_id?: {
    readonly open_id?: string;
    readonly user_id?: string;
    readonly union_id?: string;
  };
  readonly reaction_type?: {
    readonly emoji_type?: string;
  };
  readonly action_time?: string;
}

export interface FeishuCardActionPayload {
  readonly event_id?: string;
  readonly tenant_key?: string;
  readonly token?: string;
  readonly operator?: {
    readonly open_id?: string;
    readonly user_id?: string;
    readonly union_id?: string;
  };
  readonly action?: {
    readonly tag?: string;
    readonly value?: Record<string, unknown>;
  };
  readonly context?: {
    readonly open_message_id?: string;
    readonly open_chat_id?: string;
  };
}

export interface FeishuBotAddedPayload {
  readonly event_id?: string;
  readonly tenant_key?: string;
  readonly chat_id?: string;
  readonly name?: string;
  readonly operator_id?: {
    readonly open_id?: string;
    readonly user_id?: string;
    readonly union_id?: string;
  };
  readonly create_time?: string;
}

function parseTimestampMs(raw: string | undefined, fallbackMs: number): number {
  if (!raw) return fallbackMs;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallbackMs;
  // Feishu create_time is milliseconds; guard against seconds-precision timestamps.
  return parsed < 1_000_000_000_000 ? parsed * 1000 : Math.trunc(parsed);
}

function safeParseJson(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extractPostText(parsed: Record<string, unknown>): string {
  // Post content may be wrapped by locale (e.g. { zh_cn: { title, content } }) or unwrapped.
  const body =
    typeof parsed.content === "object" && Array.isArray(parsed.content)
      ? parsed
      : (Object.values(parsed).find(
          (v) =>
            typeof v === "object" &&
            v !== null &&
            Array.isArray((v as Record<string, unknown>).content),
        ) as Record<string, unknown> | undefined);

  if (!body) return "[post]";
  const lines: string[] = [];
  if (typeof body.title === "string" && body.title.trim()) {
    lines.push(body.title.trim());
  }
  const paragraphs = Array.isArray(body.content) ? body.content : [];
  for (const para of paragraphs) {
    if (!Array.isArray(para)) continue;
    const parts: string[] = [];
    for (const node of para) {
      if (typeof node !== "object" || node === null) continue;
      const elem = node as Record<string, unknown>;
      if (elem.tag === "text" && typeof elem.text === "string") {
        parts.push(elem.text);
      } else if (elem.tag === "a" && typeof elem.text === "string") {
        const href = typeof elem.href === "string" ? ` (${elem.href})` : "";
        parts.push(`${elem.text}${href}`);
      } else if (elem.tag === "at") {
        const name =
          typeof elem.user_name === "string" ? elem.user_name : "user";
        parts.push(`@${name}`);
      } else if (elem.tag === "img") {
        parts.push("[image]");
      }
    }
    const line = parts.join("").trim();
    if (line) lines.push(line);
  }
  return lines.length > 0 ? lines.join("\n") : "[post]";
}

function extractInteractiveCardText(parsed: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof parsed.title === "string" && parsed.title.trim()) {
    parts.push(parsed.title.trim());
  }
  const header = parsed.header as Record<string, unknown> | undefined;
  const headerTitle = header?.title as Record<string, unknown> | undefined;
  if (typeof headerTitle?.content === "string" && headerTitle.content.trim()) {
    parts.push(headerTitle.content.trim());
  }

  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const obj = node as Record<string, unknown>;
    if (
      (obj.tag === "markdown" || obj.tag === "lark_md" || obj.tag === "plain_text") &&
      typeof obj.content === "string" &&
      obj.content.trim()
    ) {
      parts.push(obj.content.trim());
    }
    if (obj.tag === "text" && typeof obj.text === "string" && obj.text.trim()) {
      parts.push(obj.text.trim());
    }
    if (obj.elements) walk(obj.elements);
    if (obj.text) walk(obj.text);
    if (obj.body) walk(obj.body);
  };

  walk(parsed.elements);
  walk(parsed.body);
  return parts.length > 0 ? parts.join("\n") : "[interactive card]";
}

/**
 * Extracts normalized human-readable text from Feishu message payloads across
 * text, post, interactive cards, media, files, and merge-forwards.
 */
export function extractFeishuMessageText(
  messageType: string | undefined,
  rawContent: string | undefined,
): string {
  const parsed = safeParseJson(rawContent);
  switch (messageType) {
    case "text":
      return typeof parsed?.text === "string" ? parsed.text : rawContent ?? "";
    case "post":
      return parsed ? extractPostText(parsed) : "[post]";
    case "interactive":
      return parsed ? extractInteractiveCardText(parsed) : "[interactive card]";
    case "image":
      return "[image]";
    case "file": {
      const name =
        typeof parsed?.file_name === "string" ? parsed.file_name : "file";
      return `[file: ${name}]`;
    }
    case "audio":
      return "[audio]";
    case "media":
      return "[video]";
    case "sticker":
      return "[sticker]";
    case "merge_forward":
      return "[merge_forward]";
    default:
      return messageType ? `[${messageType}]` : "";
  }
}

export function normalizeMessageReceiveEvent(
  payload: FeishuMessageReceivePayload,
  ctx: FeishuNormalizeContext,
  nowMs: number = Date.now(),
): UnifiedEvent | null {
  const msg = payload.message;
  if (!msg?.message_id || !msg.chat_id) return null;

  const senderOpenId =
    payload.sender?.sender_id?.open_id ??
    payload.sender?.sender_id?.user_id ??
    "unknown";

  // Prevent self-loops by ignoring messages sent by Tars itself.
  if (ctx.botOpenId && senderOpenId === ctx.botOpenId) {
    return null;
  }

  const threadId = msg.thread_id ?? msg.root_id;
  const scope: Scope = threadId
    ? {
        workspaceId: payload.tenant_key ?? ctx.workspaceId,
        channel: "feishu",
        chatId: msg.chat_id,
        threadId,
      }
    : {
        workspaceId: payload.tenant_key ?? ctx.workspaceId,
        channel: "feishu",
        chatId: msg.chat_id,
      };

  const mentions = msg.mentions ?? [];
  const mentionsBot =
    ctx.botOpenId !== undefined &&
    mentions.some((m) => getMentionOpenId(m) === ctx.botOpenId);

  const eventId = payload.event_id ?? `feishu:msg:${msg.message_id}`;
  const rawText = extractFeishuMessageText(msg.message_type, msg.content);
  const text = resolveMentionPlaceholders(rawText, mentions);
  const displayName = ctx.userNames?.get(senderOpenId);

  return {
    eventId,
    kind: "message.received",
    occurredAtMs: parseTimestampMs(msg.create_time, nowMs),
    scope,
    actor: {
      id: senderOpenId,
      kind: payload.sender?.sender_type === "app" ? "bot" : "user",
      ...(displayName ? { displayName } : {}),
    },
    messageId: msg.message_id,
    ...(msg.parent_id ? { parentMessageId: msg.parent_id } : {}),
    mentionsBot,
    isDirectMessage: msg.chat_type === "p2p",
    text,
    rawPayload: payload,
  };
}

export function normalizeReactionCreatedEvent(
  payload: FeishuReactionCreatedPayload,
  ctx: FeishuNormalizeContext,
  nowMs: number = Date.now(),
): UnifiedEvent | null {
  if (!payload.message_id || !payload.reaction_type?.emoji_type) return null;

  const operatorOpenId =
    payload.user_id?.open_id ??
    payload.operator_id?.open_id ??
    payload.user_id?.user_id ??
    "unknown";

  // Ignore Tars's own acknowledgement reactions (Feishu omits user_id when operator_type === "app").
  if (payload.operator_type === "app") {
    const isSelfApp =
      (ctx.appId !== undefined && payload.app_id === ctx.appId) ||
      (ctx.botOpenId !== undefined && operatorOpenId === ctx.botOpenId);
    if (isSelfApp) {
      return null;
    }
  }

  const occurredAtMs = parseTimestampMs(payload.action_time, nowMs);
  const eventId =
    payload.event_id ??
    `feishu:reaction:${payload.message_id}:${operatorOpenId}:${payload.reaction_type.emoji_type}:${occurredAtMs}`;

  return {
    eventId,
    kind: "reaction.added",
    occurredAtMs,
    scope: {
      workspaceId: payload.tenant_key ?? ctx.workspaceId,
      channel: "feishu",
      chatId: payload.chat_id ?? "unknown",
    },
    actor: {
      id: operatorOpenId,
      kind: payload.operator_type === "app" ? "bot" : "user",
    },
    messageId: payload.message_id,
    emojiType: payload.reaction_type.emoji_type,
    rawPayload: payload,
  };
}

export function normalizeCardActionEvent(
  payload: FeishuCardActionPayload,
  ctx: FeishuNormalizeContext,
  nowMs: number = Date.now(),
): UnifiedEvent | null {
  const chatId = payload.context?.open_chat_id;
  const messageId = payload.context?.open_message_id;
  if (!chatId || !messageId) return null;

  const operatorOpenId =
    payload.operator?.open_id ?? payload.operator?.user_id ?? "unknown";
  const actionVal = payload.action?.value;
  const actionKey =
    typeof actionVal?.action === "string"
      ? actionVal.action
      : payload.action?.tag ?? "card_action";

  const eventId =
    payload.event_id ??
    (payload.token
      ? `feishu:card:${payload.token}`
      : `feishu:card:${messageId}:${operatorOpenId}:${nowMs}`);

  return {
    eventId,
    kind: "card.action",
    occurredAtMs: nowMs,
    scope: {
      workspaceId: payload.tenant_key ?? ctx.workspaceId,
      channel: "feishu",
      chatId,
    },
    actor: {
      id: operatorOpenId,
      kind: "user",
    },
    messageId,
    cardActionKey: actionKey,
    ...(actionVal ? { cardActionValue: actionVal } : {}),
    rawPayload: payload,
  };
}

export interface FeishuHistoryMessageItem {
  readonly message_id?: string;
  readonly root_id?: string;
  readonly parent_id?: string;
  readonly thread_id?: string;
  readonly msg_type?: string;
  readonly create_time?: string;
  readonly deleted?: boolean;
  readonly chat_id?: string;
  readonly body?: { readonly content?: string };
  readonly sender?: {
    readonly id?: string;
    readonly id_type?: string;
    readonly sender_type?: string;
  };
  readonly mentions?: readonly FeishuMention[];
}

export function normalizeHistoryMessageItem(
  item: FeishuHistoryMessageItem,
  chatId: string,
  ctx: FeishuNormalizeContext,
  nowMs: number = Date.now(),
): UnifiedEvent | null {
  if (!item.message_id || item.deleted) return null;

  const senderId = item.sender?.id ?? "unknown";
  if (
    (ctx.botOpenId && senderId === ctx.botOpenId) ||
    (ctx.appId && senderId === ctx.appId)
  ) {
    return null;
  }

  const threadId = item.thread_id ?? item.root_id;
  const scope: Scope = threadId
    ? {
        workspaceId: ctx.workspaceId,
        channel: "feishu",
        chatId: item.chat_id ?? chatId,
        threadId,
      }
    : {
        workspaceId: ctx.workspaceId,
        channel: "feishu",
        chatId: item.chat_id ?? chatId,
      };

  const mentions = item.mentions ?? [];
  const rawText = extractFeishuMessageText(item.msg_type, item.body?.content);
  const text = resolveMentionPlaceholders(rawText, mentions);
  const mentionsBot =
    ctx.botOpenId !== undefined &&
    mentions.some((m) => getMentionOpenId(m) === ctx.botOpenId);
  const displayName = ctx.userNames?.get(senderId);

  return {
    eventId: `feishu:history:${item.message_id}`,
    kind: "message.received",
    occurredAtMs: parseTimestampMs(item.create_time, nowMs),
    scope,
    actor: {
      id: senderId,
      kind: item.sender?.sender_type === "app" ? "bot" : "user",
      ...(displayName ? { displayName } : {}),
    },
    messageId: item.message_id,
    ...(item.parent_id ? { parentMessageId: item.parent_id } : {}),
    mentionsBot,
    isDirectMessage: false,
    text,
    rawPayload: item,
  };
}

export function normalizeBotAddedEvent(
  payload: FeishuBotAddedPayload,
  ctx: FeishuNormalizeContext,
  nowMs: number = Date.now(),
): UnifiedEvent | null {
  if (!payload.chat_id) return null;

  const operatorOpenId =
    payload.operator_id?.open_id ?? payload.operator_id?.user_id ?? "unknown";
  const occurredAtMs = parseTimestampMs(payload.create_time, nowMs);
  const eventId =
    payload.event_id ?? `feishu:bot_added:${payload.chat_id}:${occurredAtMs}`;

  return {
    eventId,
    kind: "bot.added",
    occurredAtMs,
    scope: {
      workspaceId: payload.tenant_key ?? ctx.workspaceId,
      channel: "feishu",
      chatId: payload.chat_id,
    },
    actor: {
      id: operatorOpenId,
      kind: "user",
    },
    ...(payload.name ? { text: payload.name } : {}),
    rawPayload: payload,
  };
}

/**
 * Converts a core CardActionAck into the response payload expected by Feishu's
 * `card.action.trigger` callback (must be returned within 3 seconds).
 */
export function formatFeishuCardCallbackResponse(
  ack: CardActionAck | undefined,
): Record<string, unknown> {
  if (!ack?.toast) return {};
  return {
    toast: {
      type: ack.toast.type,
      content: ack.toast.content,
    },
  };
}
