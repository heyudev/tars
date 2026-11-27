import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  Actor,
  ChannelKind,
  Clock,
  Scope,
  ScopedEventStore,
  UnifiedEvent,
  UnifiedEventKind,
} from "../../core/index.js";
import { SystemClock } from "../../core/index.js";

interface EventRow {
  event_id: string;
  kind: string;
  occurred_at_ms: number;
  received_at_ms: number;
  workspace_id: string;
  channel: string;
  chat_id: string;
  thread_id: string | null;
  actor_id: string;
  actor_kind: string;
  actor_name: string | null;
  message_id: string | null;
  parent_message_id: string | null;
  mentions_bot: number;
  is_direct_message: number;
  text: string | null;
  emoji_type: string | null;
  card_action_key: string | null;
  raw_payload_json: string | null;
}

const MIGRATION_001_SQL = `
CREATE TABLE IF NOT EXISTS events (
  event_id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  occurred_at_ms INTEGER NOT NULL,
  received_at_ms INTEGER NOT NULL,
  workspace_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  thread_id TEXT,
  actor_id TEXT NOT NULL,
  actor_kind TEXT NOT NULL,
  actor_name TEXT,
  message_id TEXT,
  parent_message_id TEXT,
  mentions_bot INTEGER NOT NULL DEFAULT 0,
  is_direct_message INTEGER NOT NULL DEFAULT 0,
  text TEXT,
  emoji_type TEXT,
  card_action_key TEXT,
  raw_payload_json TEXT
);

CREATE INDEX IF NOT EXISTS idx_events_scope_time
  ON events (workspace_id, channel, chat_id, thread_id, occurred_at_ms);

CREATE INDEX IF NOT EXISTS idx_events_chat_time
  ON events (workspace_id, channel, chat_id, occurred_at_ms);
`;

export interface SqliteEventStoreOptions {
  /** File path or ":memory:" for in-memory tests. */
  readonly dbPath: string;
  readonly clock?: Clock;
  /** Whether to persist raw platform payload JSON (default true). */
  readonly persistRawPayload?: boolean;
}

export class SqliteEventStore implements ScopedEventStore {
  private readonly db: DatabaseSync;
  private readonly clock: Clock;
  private readonly persistRawPayload: boolean;

  constructor(options: SqliteEventStoreOptions) {
    if (options.dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(options.dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(options.dbPath);
    this.clock = options.clock ?? new SystemClock();
    this.persistRawPayload = options.persistRawPayload ?? true;
    this.configure();
    this.migrate();
  }

  private configure(): void {
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA synchronous = NORMAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec("PRAGMA foreign_keys = ON;");
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at_ms INTEGER NOT NULL
      );
    `);

    const row = this.db
      .prepare("SELECT MAX(version) AS max_version FROM schema_migrations")
      .get() as { max_version: number | null } | undefined;
    const currentVersion = row?.max_version ?? 0;

    if (currentVersion < 1) {
      this.db.exec("BEGIN;");
      try {
        this.db.exec(MIGRATION_001_SQL);
        this.db
          .prepare(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?, ?)",
          )
          .run(1, this.clock.nowMs());
        this.db.exec("COMMIT;");
      } catch (err) {
        this.db.exec("ROLLBACK;");
        throw err;
      }
    }
  }

  async recordEventIfNew(event: UnifiedEvent): Promise<boolean> {
    const stmt = this.db.prepare(`
      INSERT OR IGNORE INTO events (
        event_id, kind, occurred_at_ms, received_at_ms,
        workspace_id, channel, chat_id, thread_id,
        actor_id, actor_kind, actor_name,
        message_id, parent_message_id,
        mentions_bot, is_direct_message,
        text, emoji_type, card_action_key, raw_payload_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const rawJson =
      this.persistRawPayload && event.rawPayload !== undefined
        ? JSON.stringify(event.rawPayload)
        : null;

    const result = stmt.run(
      event.eventId,
      event.kind,
      event.occurredAtMs,
      this.clock.nowMs(),
      event.scope.workspaceId,
      event.scope.channel,
      event.scope.chatId,
      event.scope.threadId ?? null,
      event.actor.id,
      event.actor.kind,
      event.actor.displayName ?? null,
      event.messageId ?? null,
      event.parentMessageId ?? null,
      event.mentionsBot ? 1 : 0,
      event.isDirectMessage ? 1 : 0,
      event.text ?? null,
      event.emojiType ?? null,
      event.cardActionKey ?? null,
      rawJson,
    );

    return Number(result.changes) > 0;
  }

  async getLatestEventTimeMs(scope: Scope): Promise<number | null> {
    if (scope.threadId !== undefined) {
      const row = this.db
        .prepare(
          `SELECT MAX(occurred_at_ms) AS latest
           FROM events
           WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id = ?`,
        )
        .get(
          scope.workspaceId,
          scope.channel,
          scope.chatId,
          scope.threadId,
        ) as { latest: number | null } | undefined;
      return row?.latest ?? null;
    }

    const row = this.db
      .prepare(
        `SELECT MAX(occurred_at_ms) AS latest
         FROM events
         WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id IS NULL`,
      )
      .get(scope.workspaceId, scope.channel, scope.chatId) as
      | { latest: number | null }
      | undefined;
    return row?.latest ?? null;
  }

  async listEventsByScope(
    scope: Scope,
    options?: { readonly sinceMs?: number; readonly limit?: number },
  ): Promise<UnifiedEvent[]> {
    const sinceMs = options?.sinceMs ?? 0;
    const limit = options?.limit ?? 200;

    let rows: EventRow[];
    if (scope.threadId !== undefined) {
      rows = this.db
        .prepare(
          `SELECT * FROM events
           WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id = ?
             AND occurred_at_ms >= ?
           ORDER BY occurred_at_ms ASC, event_id ASC
           LIMIT ?`,
        )
        .all(
          scope.workspaceId,
          scope.channel,
          scope.chatId,
          scope.threadId,
          sinceMs,
          limit,
        ) as unknown as EventRow[];
    } else {
      rows = this.db
        .prepare(
          `SELECT * FROM events
           WHERE workspace_id = ? AND channel = ? AND chat_id = ?
             AND occurred_at_ms >= ?
           ORDER BY occurred_at_ms ASC, event_id ASC
           LIMIT ?`,
        )
        .all(
          scope.workspaceId,
          scope.channel,
          scope.chatId,
          sinceMs,
          limit,
        ) as unknown as EventRow[];
    }

    return rows.map((row) => this.toUnifiedEvent(row));
  }

  async countEvents(): Promise<number> {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM events")
      .get() as { cnt: number } | undefined;
    return row?.cnt ?? 0;
  }

  close(): void {
    this.db.close();
  }

  private toUnifiedEvent(row: EventRow): UnifiedEvent {
    const scope: Scope =
      row.thread_id !== null
        ? {
            workspaceId: row.workspace_id,
            channel: row.channel as ChannelKind,
            chatId: row.chat_id,
            threadId: row.thread_id,
          }
        : {
            workspaceId: row.workspace_id,
            channel: row.channel as ChannelKind,
            chatId: row.chat_id,
          };

    const actor: Actor =
      row.actor_name !== null
        ? {
            id: row.actor_id,
            kind: row.actor_kind as Actor["kind"],
            displayName: row.actor_name,
          }
        : {
            id: row.actor_id,
            kind: row.actor_kind as Actor["kind"],
          };

    return {
      eventId: row.event_id,
      kind: row.kind as UnifiedEventKind,
      occurredAtMs: row.occurred_at_ms,
      scope,
      actor,
      ...(row.message_id !== null ? { messageId: row.message_id } : {}),
      ...(row.parent_message_id !== null
        ? { parentMessageId: row.parent_message_id }
        : {}),
      mentionsBot: row.mentions_bot === 1,
      isDirectMessage: row.is_direct_message === 1,
      ...(row.text !== null ? { text: row.text } : {}),
      ...(row.emoji_type !== null ? { emojiType: row.emoji_type } : {}),
      ...(row.card_action_key !== null
        ? { cardActionKey: row.card_action_key }
        : {}),
      ...(row.raw_payload_json !== null
        ? { rawPayload: JSON.parse(row.raw_payload_json) as unknown }
        : {}),
    };
  }
}
