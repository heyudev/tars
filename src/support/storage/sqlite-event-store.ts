import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  ActionLevel,
  ActionOutboxStore,
  ActionType,
  Actor,
  ChannelKind,
  Clock,
  DecisionTraceRecord,
  DecisionTraceStore,
  DeliveryStyle,
  DiscussionWindow,
  OutboxActionRecord,
  OutboxActionStatus,
  ScheduledTask,
  ScheduledTaskKind,
  ScheduledTaskStatus,
  Scope,
  ScopedEventStore,
  UnifiedEvent,
  UnifiedEventKind,
  WindowAndSchedulerStore,
  WindowStatus,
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

interface WindowRow {
  window_key: string;
  workspace_id: string;
  channel: string;
  chat_id: string;
  thread_id: string | null;
  first_event_at_ms: number;
  last_event_at_ms: number;
  next_eval_at_ms: number;
  last_evaluated_at_ms: number | null;
  status: string;
}

interface TaskRow {
  task_id: string;
  dedupe_key: string;
  kind: string;
  workspace_id: string;
  channel: string;
  chat_id: string;
  thread_id: string | null;
  run_at_ms: number;
  status: string;
  payload_json: string | null;
}

interface OutboxActionRow {
  action_id: string;
  idempotency_key: string;
  workspace_id: string;
  channel: string;
  chat_id: string;
  thread_id: string | null;
  action_type: string;
  level: string;
  delivery_style: string;
  target: string;
  content: string;
  reply_to_message_id: string | null;
  proactive: number;
  status: string;
  external_message_id: string | null;
  error: string | null;
  created_at_ms: number;
  updated_at_ms: number;
  sent_at_ms: number | null;
}

interface DecisionTraceRow {
  trace_id: string;
  window_key: string;
  workspace_id: string;
  channel: string;
  chat_id: string;
  thread_id: string | null;
  snapshot_at_ms: number;
  policy_sha256: string | null;
  event_ids_json: string;
  triage_outcome: string;
  triage_stage: string;
  triage_reason: string;
  triage_model: string | null;
  decision_outcome: string;
  decision_summary: string | null;
  decision_model: string | null;
  decision_fallback: number;
  triage_payload_json: string;
  deliberation_payload_json: string | null;
  gate_verdicts_json: string;
  execution_results_json: string;
  recorded_at_ms: number;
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

const MIGRATION_002_SQL = `
CREATE TABLE IF NOT EXISTS discussion_windows (
  window_key TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  thread_id TEXT,
  first_event_at_ms INTEGER NOT NULL,
  last_event_at_ms INTEGER NOT NULL,
  next_eval_at_ms INTEGER NOT NULL,
  last_evaluated_at_ms INTEGER,
  status TEXT NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS scheduled_tasks (
  task_id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  thread_id TEXT,
  run_at_ms INTEGER NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scheduled_tasks_due
  ON scheduled_tasks (status, run_at_ms);
`;

const MIGRATION_003_SQL = `
CREATE TABLE IF NOT EXISTS outbox_actions (
  action_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  workspace_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  thread_id TEXT,
  action_type TEXT NOT NULL,
  level TEXT NOT NULL,
  delivery_style TEXT NOT NULL,
  target TEXT NOT NULL,
  content TEXT NOT NULL,
  reply_to_message_id TEXT,
  proactive INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL,
  external_message_id TEXT,
  error TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  sent_at_ms INTEGER
);

CREATE INDEX IF NOT EXISTS idx_outbox_scope_sent
  ON outbox_actions (workspace_id, channel, chat_id, thread_id, status, sent_at_ms);

CREATE INDEX IF NOT EXISTS idx_outbox_chat_proactive
  ON outbox_actions (workspace_id, channel, chat_id, proactive, status, sent_at_ms);

CREATE TABLE IF NOT EXISTS token_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  total_tokens INTEGER NOT NULL,
  recorded_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_token_usage_chat_time
  ON token_usage (workspace_id, channel, chat_id, recorded_at_ms);
`;

const MIGRATION_004_SQL = `
CREATE TABLE IF NOT EXISTS decision_traces (
  trace_id TEXT PRIMARY KEY,
  window_key TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  thread_id TEXT,
  snapshot_at_ms INTEGER NOT NULL,
  policy_sha256 TEXT,
  event_ids_json TEXT NOT NULL,
  triage_outcome TEXT NOT NULL,
  triage_stage TEXT NOT NULL,
  triage_reason TEXT NOT NULL,
  triage_model TEXT,
  decision_outcome TEXT NOT NULL,
  decision_summary TEXT,
  decision_model TEXT,
  decision_fallback INTEGER NOT NULL DEFAULT 0,
  triage_payload_json TEXT NOT NULL,
  deliberation_payload_json TEXT,
  gate_verdicts_json TEXT NOT NULL,
  execution_results_json TEXT NOT NULL,
  recorded_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_decision_traces_scope_time
  ON decision_traces (workspace_id, channel, chat_id, snapshot_at_ms);
`;

const MIGRATIONS: ReadonlyArray<{ version: number; sql: string }> = [
  { version: 1, sql: MIGRATION_001_SQL },
  { version: 2, sql: MIGRATION_002_SQL },
  { version: 3, sql: MIGRATION_003_SQL },
  { version: 4, sql: MIGRATION_004_SQL },
];

export interface SqliteEventStoreOptions {
  /** File path or ":memory:" for in-memory tests. */
  readonly dbPath: string;
  readonly clock?: Clock;
  /** Whether to persist raw platform payload JSON (default true). */
  readonly persistRawPayload?: boolean;
}

export class SqliteEventStore
  implements
    ScopedEventStore,
    WindowAndSchedulerStore,
    ActionOutboxStore,
    DecisionTraceStore
{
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
    let currentVersion = row?.max_version ?? 0;

    for (const migration of MIGRATIONS) {
      if (currentVersion >= migration.version) continue;
      this.db.exec("BEGIN;");
      try {
        this.db.exec(migration.sql);
        this.db
          .prepare(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?, ?)",
          )
          .run(migration.version, this.clock.nowMs());
        this.db.exec("COMMIT;");
        currentVersion = migration.version;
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
           WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id IS NULL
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

  async getWindow(windowKey: string): Promise<DiscussionWindow | null> {
    const row = this.db
      .prepare("SELECT * FROM discussion_windows WHERE window_key = ?")
      .get(windowKey) as unknown as WindowRow | undefined;
    if (!row) return null;
    return this.toDiscussionWindow(row);
  }

  async saveWindow(window: DiscussionWindow): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO discussion_windows (
          window_key, workspace_id, channel, chat_id, thread_id,
          first_event_at_ms, last_event_at_ms, next_eval_at_ms,
          last_evaluated_at_ms, status, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(window_key) DO UPDATE SET
          first_event_at_ms = excluded.first_event_at_ms,
          last_event_at_ms = excluded.last_event_at_ms,
          next_eval_at_ms = excluded.next_eval_at_ms,
          last_evaluated_at_ms = excluded.last_evaluated_at_ms,
          status = excluded.status,
          updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        window.windowKey,
        window.scope.workspaceId,
        window.scope.channel,
        window.scope.chatId,
        window.scope.threadId ?? null,
        window.firstEventAtMs,
        window.lastEventAtMs,
        window.nextEvalAtMs,
        window.lastEvaluatedAtMs,
        window.status,
        this.clock.nowMs(),
      );
  }

  async upsertScheduledTask(input: {
    readonly taskId: string;
    readonly dedupeKey: string;
    readonly kind: ScheduledTaskKind;
    readonly scope: Scope;
    readonly runAtMs: number;
    readonly payloadJson?: string;
  }): Promise<ScheduledTask> {
    const now = this.clock.nowMs();
    this.db
      .prepare(
        `INSERT INTO scheduled_tasks (
          task_id, dedupe_key, kind, workspace_id, channel, chat_id, thread_id,
          run_at_ms, status, payload_json, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
        ON CONFLICT(dedupe_key) DO UPDATE SET
          kind = excluded.kind,
          run_at_ms = excluded.run_at_ms,
          status = 'pending',
          payload_json = excluded.payload_json,
          updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        input.taskId,
        input.dedupeKey,
        input.kind,
        input.scope.workspaceId,
        input.scope.channel,
        input.scope.chatId,
        input.scope.threadId ?? null,
        input.runAtMs,
        input.payloadJson ?? null,
        now,
        now,
      );

    const row = this.db
      .prepare("SELECT * FROM scheduled_tasks WHERE dedupe_key = ?")
      .get(input.dedupeKey) as unknown as TaskRow;
    return this.toScheduledTask(row);
  }

  async claimDueTasks(nowMs: number, limit = 20): Promise<ScheduledTask[]> {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const rows = this.db
        .prepare(
          `SELECT * FROM scheduled_tasks
           WHERE status = 'pending' AND run_at_ms <= ?
           ORDER BY run_at_ms ASC, task_id ASC
           LIMIT ?`,
        )
        .all(nowMs, limit) as unknown as TaskRow[];

      const updateStmt = this.db.prepare(
        "UPDATE scheduled_tasks SET status = 'running', updated_at_ms = ? WHERE task_id = ?",
      );
      for (const row of rows) {
        updateStmt.run(nowMs, row.task_id);
      }
      this.db.exec("COMMIT;");
      return rows.map((row) =>
        this.toScheduledTask({ ...row, status: "running" }),
      );
    } catch (err) {
      this.db.exec("ROLLBACK;");
      throw err;
    }
  }

  async markTaskDone(taskId: string): Promise<void> {
    this.db
      .prepare(
        "UPDATE scheduled_tasks SET status = 'done', updated_at_ms = ? WHERE task_id = ?",
      )
      .run(this.clock.nowMs(), taskId);
  }

  async cancelTaskByDedupeKey(dedupeKey: string): Promise<void> {
    this.db
      .prepare(
        "UPDATE scheduled_tasks SET status = 'cancelled', updated_at_ms = ? WHERE dedupe_key = ? AND status = 'pending'",
      )
      .run(this.clock.nowMs(), dedupeKey);
  }

  async createAction(record: OutboxActionRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO outbox_actions (
          action_id, idempotency_key, workspace_id, channel, chat_id, thread_id,
          action_type, level, delivery_style, target, content, reply_to_message_id,
          proactive, status, external_message_id, error,
          created_at_ms, updated_at_ms, sent_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.actionId,
        record.idempotencyKey,
        record.scope.workspaceId,
        record.scope.channel,
        record.scope.chatId,
        record.scope.threadId ?? null,
        record.actionType,
        record.level,
        record.deliveryStyle,
        record.target,
        record.content,
        record.replyToMessageId ?? null,
        record.proactive ? 1 : 0,
        record.status,
        record.externalMessageId ?? null,
        record.error ?? null,
        record.createdAtMs,
        record.updatedAtMs,
        record.sentAtMs ?? null,
      );
  }

  async updateActionStatus(
    actionId: string,
    update: {
      readonly status: OutboxActionStatus;
      readonly updatedAtMs: number;
      readonly externalMessageId?: string;
      readonly error?: string;
      readonly sentAtMs?: number;
    },
  ): Promise<void> {
    this.db
      .prepare(
        `UPDATE outbox_actions
         SET status = ?,
             updated_at_ms = ?,
             external_message_id = COALESCE(?, external_message_id),
             error = COALESCE(?, error),
             sent_at_ms = COALESCE(?, sent_at_ms)
         WHERE action_id = ?`,
      )
      .run(
        update.status,
        update.updatedAtMs,
        update.externalMessageId ?? null,
        update.error ?? null,
        update.sentAtMs ?? null,
        actionId,
      );
  }

  async getAction(actionId: string): Promise<OutboxActionRecord | null> {
    const row = this.db
      .prepare("SELECT * FROM outbox_actions WHERE action_id = ?")
      .get(actionId) as unknown as OutboxActionRow | undefined;
    return row ? this.toOutboxAction(row) : null;
  }

  async countProactiveSentSince(scope: Scope, sinceMs: number): Promise<number> {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM outbox_actions
         WHERE workspace_id = ? AND channel = ? AND chat_id = ?
           AND proactive = 1 AND status = 'sent' AND sent_at_ms >= ?`,
      )
      .get(scope.workspaceId, scope.channel, scope.chatId, sinceMs) as
      | { cnt: number }
      | undefined;
    return row?.cnt ?? 0;
  }

  async getLastSentActionInScope(
    scope: Scope,
  ): Promise<OutboxActionRecord | null> {
    const row =
      scope.threadId !== undefined
        ? (this.db
            .prepare(
              `SELECT * FROM outbox_actions
               WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id = ?
                 AND status = 'sent'
               ORDER BY sent_at_ms DESC, action_id DESC
               LIMIT 1`,
            )
            .get(
              scope.workspaceId,
              scope.channel,
              scope.chatId,
              scope.threadId,
            ) as unknown as OutboxActionRow | undefined)
        : (this.db
            .prepare(
              `SELECT * FROM outbox_actions
               WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id IS NULL
                 AND status = 'sent'
               ORDER BY sent_at_ms DESC, action_id DESC
               LIMIT 1`,
            )
            .get(scope.workspaceId, scope.channel, scope.chatId) as unknown as
            | OutboxActionRow
            | undefined);

    return row ? this.toOutboxAction(row) : null;
  }

  async listRecentSentActions(
    scope: Scope,
    limit = 5,
  ): Promise<OutboxActionRecord[]> {
    const rows =
      scope.threadId !== undefined
        ? (this.db
            .prepare(
              `SELECT * FROM outbox_actions
               WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id = ?
                 AND status = 'sent'
               ORDER BY sent_at_ms DESC, action_id DESC
               LIMIT ?`,
            )
            .all(
              scope.workspaceId,
              scope.channel,
              scope.chatId,
              scope.threadId,
              limit,
            ) as unknown as OutboxActionRow[])
        : (this.db
            .prepare(
              `SELECT * FROM outbox_actions
               WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id IS NULL
                 AND status = 'sent'
               ORDER BY sent_at_ms DESC, action_id DESC
               LIMIT ?`,
            )
            .all(
              scope.workspaceId,
              scope.channel,
              scope.chatId,
              limit,
            ) as unknown as OutboxActionRow[]);

    return rows.map((row) => this.toOutboxAction(row));
  }

  async recordTokenUsage(input: {
    readonly scope: Scope;
    readonly model: string;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly recordedAtMs: number;
  }): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO token_usage (
          workspace_id, channel, chat_id, model,
          input_tokens, output_tokens, total_tokens, recorded_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.scope.workspaceId,
        input.scope.channel,
        input.scope.chatId,
        input.model,
        input.inputTokens,
        input.outputTokens,
        input.inputTokens + input.outputTokens,
        input.recordedAtMs,
      );
  }

  async getChatTokensUsedSince(scope: Scope, sinceMs: number): Promise<number> {
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(total_tokens), 0) AS total FROM token_usage
         WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND recorded_at_ms >= ?`,
      )
      .get(scope.workspaceId, scope.channel, scope.chatId, sinceMs) as
      | { total: number }
      | undefined;
    return row?.total ?? 0;
  }

  async recordTrace(trace: DecisionTraceRecord): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO decision_traces (
          trace_id, window_key, workspace_id, channel, chat_id, thread_id,
          snapshot_at_ms, policy_sha256, event_ids_json,
          triage_outcome, triage_stage, triage_reason, triage_model,
          decision_outcome, decision_summary, decision_model, decision_fallback,
          triage_payload_json, deliberation_payload_json,
          gate_verdicts_json, execution_results_json, recorded_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        trace.traceId,
        trace.windowKey,
        trace.scope.workspaceId,
        trace.scope.channel,
        trace.scope.chatId,
        trace.scope.threadId ?? null,
        trace.snapshotAtMs,
        trace.policySha256 ?? null,
        JSON.stringify(trace.eventIds),
        trace.triageOutcome,
        trace.triageStage,
        trace.triageReason,
        trace.triageModel ?? null,
        trace.decisionOutcome,
        trace.decisionSummary ?? null,
        trace.decisionModel ?? null,
        trace.decisionFallback ? 1 : 0,
        trace.triagePayloadJson,
        trace.deliberationPayloadJson ?? null,
        trace.gateVerdictsJson,
        trace.executionResultsJson,
        trace.recordedAtMs,
      );
  }

  async listTraces(options?: {
    readonly scope?: Scope;
    readonly limit?: number;
  }): Promise<DecisionTraceRecord[]> {
    const limit = options?.limit ?? 500;
    const scope = options?.scope;
    const rows = scope
      ? (this.db
          .prepare(
            `SELECT * FROM decision_traces
             WHERE workspace_id = ? AND channel = ? AND chat_id = ?
             ORDER BY snapshot_at_ms ASC, trace_id ASC
             LIMIT ?`,
          )
          .all(
            scope.workspaceId,
            scope.channel,
            scope.chatId,
            limit,
          ) as unknown as DecisionTraceRow[])
      : (this.db
          .prepare(
            `SELECT * FROM decision_traces
             ORDER BY snapshot_at_ms ASC, trace_id ASC
             LIMIT ?`,
          )
          .all(limit) as unknown as DecisionTraceRow[]);

    return rows.map((row) => this.toDecisionTrace(row));
  }

  async listAllEvents(options?: {
    readonly chatId?: string;
    readonly limit?: number;
  }): Promise<UnifiedEvent[]> {
    const limit = options?.limit ?? 10_000;
    const rows = options?.chatId
      ? (this.db
          .prepare(
            `SELECT * FROM events
             WHERE chat_id = ?
             ORDER BY occurred_at_ms ASC, event_id ASC
             LIMIT ?`,
          )
          .all(options.chatId, limit) as unknown as EventRow[])
      : (this.db
          .prepare(
            `SELECT * FROM events
             ORDER BY occurred_at_ms ASC, event_id ASC
             LIMIT ?`,
          )
          .all(limit) as unknown as EventRow[]);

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

  private toDiscussionWindow(row: WindowRow): DiscussionWindow {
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

    return {
      windowKey: row.window_key,
      scope,
      firstEventAtMs: row.first_event_at_ms,
      lastEventAtMs: row.last_event_at_ms,
      nextEvalAtMs: row.next_eval_at_ms,
      lastEvaluatedAtMs: row.last_evaluated_at_ms,
      status: row.status as WindowStatus,
    };
  }

  private toScheduledTask(row: TaskRow): ScheduledTask {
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

    return {
      taskId: row.task_id,
      dedupeKey: row.dedupe_key,
      kind: row.kind as ScheduledTaskKind,
      scope,
      runAtMs: row.run_at_ms,
      status: row.status as ScheduledTaskStatus,
      ...(row.payload_json !== null ? { payloadJson: row.payload_json } : {}),
    };
  }

  private toOutboxAction(row: OutboxActionRow): OutboxActionRecord {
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

    return {
      actionId: row.action_id,
      idempotencyKey: row.idempotency_key,
      scope,
      actionType: row.action_type as ActionType,
      level: row.level as ActionLevel,
      deliveryStyle: row.delivery_style as DeliveryStyle,
      target: row.target,
      content: row.content,
      ...(row.reply_to_message_id !== null
        ? { replyToMessageId: row.reply_to_message_id }
        : {}),
      proactive: row.proactive === 1,
      status: row.status as OutboxActionStatus,
      ...(row.external_message_id !== null
        ? { externalMessageId: row.external_message_id }
        : {}),
      ...(row.error !== null ? { error: row.error } : {}),
      createdAtMs: row.created_at_ms,
      updatedAtMs: row.updated_at_ms,
      ...(row.sent_at_ms !== null ? { sentAtMs: row.sent_at_ms } : {}),
    };
  }

  private toDecisionTrace(row: DecisionTraceRow): DecisionTraceRecord {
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

    return {
      traceId: row.trace_id,
      windowKey: row.window_key,
      scope,
      snapshotAtMs: row.snapshot_at_ms,
      ...(row.policy_sha256 !== null
        ? { policySha256: row.policy_sha256 }
        : {}),
      eventIds: JSON.parse(row.event_ids_json) as string[],
      triageOutcome: row.triage_outcome as DecisionTraceRecord["triageOutcome"],
      triageStage: row.triage_stage,
      triageReason: row.triage_reason,
      ...(row.triage_model !== null ? { triageModel: row.triage_model } : {}),
      decisionOutcome:
        row.decision_outcome as DecisionTraceRecord["decisionOutcome"],
      ...(row.decision_summary !== null
        ? { decisionSummary: row.decision_summary }
        : {}),
      ...(row.decision_model !== null
        ? { decisionModel: row.decision_model }
        : {}),
      decisionFallback: row.decision_fallback === 1,
      triagePayloadJson: row.triage_payload_json,
      ...(row.deliberation_payload_json !== null
        ? { deliberationPayloadJson: row.deliberation_payload_json }
        : {}),
      gateVerdictsJson: row.gate_verdicts_json,
      executionResultsJson: row.execution_results_json,
      recordedAtMs: row.recorded_at_ms,
    };
  }
}
