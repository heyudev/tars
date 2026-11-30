import type { UnifiedEvent } from "../core/index.js";

export interface RedactionOptions {
  /** Custom sensitive terms (project codenames, real names, domains) to strip from text. */
  readonly sensitiveTerms?: readonly string[];
  /** Whether to keep rawPayload (default false — always stripped for safe export). */
  readonly keepRawPayload?: boolean;
}

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_RE = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'*+;=%]+/gi;
const PHONE_RE = /(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/g;
const SECRET_RE =
  /(?<![A-Za-z0-9_-])(?:sk-[A-Za-z0-9_-]{12,}|cli_[A-Za-z0-9_-]{10,}|t-[A-Za-z0-9_-]{16,}|u-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,})(?![A-Za-z0-9_-])/g;
const FEISHU_ID_RE =
  /(?<![A-Za-z0-9_])(?:ou|on|oc|om|omt)_[A-Za-z0-9_-]{4,}(?![A-Za-z0-9_])/g;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Deterministically pseudonymizes identifiers and redacts PII/secrets from UnifiedEvents
 * so exported history can be safely shared, replayed, and used in open benchmarks.
 */
export class EventRedactor {
  private readonly maps = {
    ws: new Map<string, string>(),
    chat: new Map<string, string>(),
    thread: new Map<string, string>(),
    user: new Map<string, string>(),
    msg: new Map<string, string>(),
    link: new Map<string, string>(),
  };

  private readonly sensitiveTerms: readonly string[];
  private readonly keepRawPayload: boolean;

  constructor(options: RedactionOptions = {}) {
    this.sensitiveTerms = (options.sensitiveTerms ?? []).filter(
      (t) => t.trim().length > 0,
    );
    this.keepRawPayload = options.keepRawPayload ?? false;
  }

  private mapId(
    bucket: keyof EventRedactor["maps"],
    prefix: string,
    raw: string,
  ): string {
    const map = this.maps[bucket];
    const existing = map.get(raw);
    if (existing) return existing;
    const next = `${prefix}_${String(map.size + 1).padStart(3, "0")}`;
    map.set(raw, next);
    return next;
  }

  private redactText(text: string): string {
    let out = text;

    // 1. Secrets / tokens first.
    out = out.replace(SECRET_RE, "[SECRET_REDACTED]");

    // 2. Emails and phone numbers.
    out = out.replace(EMAIL_RE, "[EMAIL_REDACTED]");
    out = out.replace(PHONE_RE, "[PHONE_REDACTED]");

    // 3. URLs mapped consistently to placeholder domains.
    out = out.replace(URL_RE, (url) => {
      const alias = this.mapId("link", "link", url);
      return `https://redacted.example/${alias}`;
    });

    // 4. Inline Feishu IDs (ou_, oc_, om_, omt_).
    out = out.replace(FEISHU_ID_RE, (id) => {
      if (id.startsWith("ou_") || id.startsWith("on_")) {
        return this.mapId("user", "user", id);
      }
      if (id.startsWith("oc_")) return this.mapId("chat", "chat", id);
      if (id.startsWith("omt_")) return this.mapId("thread", "thread", id);
      return this.mapId("msg", "msg", id);
    });

    // 5. Custom sensitive terms (names, project codenames, internal hosts).
    for (const term of this.sensitiveTerms) {
      const re = new RegExp(escapeRegExp(term), "gi");
      out = out.replace(re, "[REDACTED_TERM]");
    }

    return out;
  }

  redactEvent(event: UnifiedEvent): UnifiedEvent {
    const workspaceId = this.mapId("ws", "ws", event.scope.workspaceId);
    const chatId = this.mapId("chat", "chat", event.scope.chatId);
    const threadId =
      event.scope.threadId !== undefined
        ? this.mapId("thread", "thread", event.scope.threadId)
        : undefined;
    const actorId = this.mapId("user", "user", event.actor.id);
    const messageId =
      event.messageId !== undefined
        ? this.mapId("msg", "msg", event.messageId)
        : undefined;
    const parentMessageId =
      event.parentMessageId !== undefined
        ? this.mapId("msg", "msg", event.parentMessageId)
        : undefined;
    const eventId = `evt_${String(this.maps.msg.size + 1).padStart(4, "0")}_${event.occurredAtMs}`;

    return {
      eventId,
      kind: event.kind,
      occurredAtMs: event.occurredAtMs,
      scope: {
        workspaceId,
        channel: event.scope.channel,
        chatId,
        ...(threadId !== undefined ? { threadId } : {}),
      },
      actor: {
        id: actorId,
        kind: event.actor.kind,
      },
      ...(messageId !== undefined ? { messageId } : {}),
      ...(parentMessageId !== undefined ? { parentMessageId } : {}),
      ...(event.mentionsBot !== undefined
        ? { mentionsBot: event.mentionsBot }
        : {}),
      ...(event.isDirectMessage !== undefined
        ? { isDirectMessage: event.isDirectMessage }
        : {}),
      ...(event.text !== undefined ? { text: this.redactText(event.text) } : {}),
      ...(event.emojiType !== undefined ? { emojiType: event.emojiType } : {}),
      ...(event.cardActionKey !== undefined
        ? { cardActionKey: event.cardActionKey }
        : {}),
      ...(this.keepRawPayload && event.rawPayload !== undefined
        ? { rawPayload: event.rawPayload }
        : {}),
    };
  }
}

export function exportRedactedEventsToJsonl(
  events: readonly UnifiedEvent[],
  options: RedactionOptions = {},
): string {
  const redactor = new EventRedactor(options);
  return events
    .map((evt) => JSON.stringify(redactor.redactEvent(evt)))
    .join("\n");
}

export function parseEventsFromJsonl(jsonl: string): UnifiedEvent[] {
  return jsonl
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as UnifiedEvent);
}
