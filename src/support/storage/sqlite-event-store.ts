import crypto from "node:crypto";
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
  CommitmentMetadata,
  CreateMemoryInput,
  DecisionTraceRecord,
  DecisionTraceStore,
  DeliveryStyle,
  DiscussionWindow,
  EntityKind,
  GraphEntity,
  GraphRelation,
  KnowledgeBundle,
  KnowledgeConflictAlert,
  KnowledgePrimaryType,
  KnowledgeSecondaryType,
  LifecycleState,
  MemberProfileSummary,
  MemoryCategory,
  MemoryCorrectionRecord,
  MemoryEntry,
  MemoryEvidence,
  MemoryGraphContext,
  MemoryGraphStore,
  MemoryRelation,
  MemoryVisibility,
  OriginType,
  OutboxActionRecord,
  OutboxActionStatus,
  PendingToolConfirmation,
  RelationType,
  ScheduledTask,
  ScheduledTaskKind,
  ScheduledTaskStatus,
  Scope,
  ScopedEventStore,
  ToolConfirmationStatus,
  ToolConfirmationStore,
  ToolIdentityMode,
  TrustState,
  UnifiedEvent,
  UnifiedEventKind,
  UpsertEntityInput,
  UpsertRelationInput,
  WindowAndSchedulerStore,
  WindowStatus,
} from "../../core/index.js";
import {
  inferKnowledgePrimaryType,
  normalizeEntityKey,
  SystemClock,
} from "../../core/index.js";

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

const MIGRATION_005_SQL = `
CREATE TABLE IF NOT EXISTS entities (
  entity_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  normalized_key TEXT NOT NULL,
  canonical_name TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  summary TEXT NOT NULL,
  status TEXT,
  visibility TEXT NOT NULL DEFAULT 'shared',
  space_id TEXT,
  origin_chat_id TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0.8,
  metadata_json TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entities_lookup
  ON entities (workspace_id, kind, normalized_key, visibility, space_id, origin_chat_id);

CREATE INDEX IF NOT EXISTS idx_entities_scope
  ON entities (workspace_id, visibility, space_id, origin_chat_id, updated_at_ms);

CREATE TABLE IF NOT EXISTS relations (
  relation_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  from_entity_id TEXT NOT NULL,
  to_entity_id TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'shared',
  space_id TEXT,
  origin_chat_id TEXT NOT NULL,
  evidence_event_id TEXT,
  confidence REAL NOT NULL DEFAULT 0.8,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL,
  UNIQUE(workspace_id, from_entity_id, to_entity_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_relations_nodes
  ON relations (workspace_id, from_entity_id, to_entity_id);

CREATE TABLE IF NOT EXISTS memory_entries (
  memory_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  category TEXT NOT NULL,
  normalized_title TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'shared',
  space_id TEXT,
  origin_chat_id TEXT NOT NULL,
  source_event_ids_json TEXT NOT NULL DEFAULT '[]',
  entity_ids_json TEXT NOT NULL DEFAULT '[]',
  status TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_entries_scope
  ON memory_entries (workspace_id, visibility, space_id, origin_chat_id, updated_at_ms);
`;

const MIGRATION_006_SQL = `
ALTER TABLE memory_entries ADD COLUMN knowledge_type TEXT NOT NULL DEFAULT 'know_what';
ALTER TABLE memory_entries ADD COLUMN secondary_type TEXT;
ALTER TABLE memory_entries ADD COLUMN topics_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE memory_entries ADD COLUMN conditions TEXT;
ALTER TABLE memory_entries ADD COLUMN evidences_json TEXT NOT NULL DEFAULT '[]';
ALTER TABLE memory_entries ADD COLUMN origin_type TEXT NOT NULL DEFAULT 'extracted';
ALTER TABLE memory_entries ADD COLUMN trust_state TEXT NOT NULL DEFAULT 'unverified';
ALTER TABLE memory_entries ADD COLUMN lifecycle_state TEXT NOT NULL DEFAULT 'active';
ALTER TABLE memory_entries ADD COLUMN superseded_by_memory_id TEXT;
ALTER TABLE memory_entries ADD COLUMN supersedes_memory_id TEXT;
ALTER TABLE memory_entries ADD COLUMN commitment_json TEXT;

CREATE INDEX IF NOT EXISTS idx_memory_entries_gov
  ON memory_entries (workspace_id, lifecycle_state, trust_state, knowledge_type, updated_at_ms);

CREATE TABLE IF NOT EXISTS memory_relations (
  relation_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  from_memory_id TEXT NOT NULL,
  to_memory_id TEXT NOT NULL,
  relation_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  created_at_ms INTEGER NOT NULL,
  UNIQUE(workspace_id, from_memory_id, to_memory_id, relation_type)
);

CREATE INDEX IF NOT EXISTS idx_memory_relations_nodes
  ON memory_relations (workspace_id, from_memory_id, to_memory_id);

CREATE TABLE IF NOT EXISTS memory_corrections (
  correction_id TEXT PRIMARY KEY,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  action TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  recorded_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_memory_corrections_time
  ON memory_corrections (recorded_at_ms DESC);
`;

const MIGRATION_007_SQL = `
CREATE TABLE IF NOT EXISTS pending_tool_confirmations (
  confirmation_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  message_id TEXT,
  requested_by_actor_id TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  args_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  identity TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting',
  expires_at_ms INTEGER NOT NULL,
  result_json TEXT,
  created_at_ms INTEGER NOT NULL,
  updated_at_ms INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_tool_confirmations_status
  ON pending_tool_confirmations (status, updated_at_ms DESC);
`;

const MIGRATIONS: ReadonlyArray<{ version: number; sql: string }> = [
  { version: 1, sql: MIGRATION_001_SQL },
  { version: 2, sql: MIGRATION_002_SQL },
  { version: 3, sql: MIGRATION_003_SQL },
  { version: 4, sql: MIGRATION_004_SQL },
  { version: 5, sql: MIGRATION_005_SQL },
  { version: 6, sql: MIGRATION_006_SQL },
  { version: 7, sql: MIGRATION_007_SQL },
];

interface ToolConfirmationRow {
  confirmation_id: string;
  workspace_id: string;
  chat_id: string;
  message_id: string | null;
  requested_by_actor_id: string;
  tool_name: string;
  args_json: string;
  summary: string;
  identity: string;
  status: string;
  expires_at_ms: number;
  result_json: string | null;
  created_at_ms: number;
  updated_at_ms: number;
}

interface EntityRow {
  entity_id: string;
  workspace_id: string;
  kind: string;
  normalized_key: string;
  canonical_name: string;
  aliases_json: string;
  summary: string;
  status: string | null;
  visibility: string;
  space_id: string | null;
  origin_chat_id: string;
  confidence: number;
  metadata_json: string | null;
  created_at_ms: number;
  updated_at_ms: number;
}

interface RelationRow {
  relation_id: string;
  workspace_id: string;
  from_entity_id: string;
  to_entity_id: string;
  relation_type: string;
  summary: string;
  visibility: string;
  space_id: string | null;
  origin_chat_id: string;
  evidence_event_id: string | null;
  confidence: number;
  created_at_ms: number;
  updated_at_ms: number;
}

interface MemoryEntryRow {
  memory_id: string;
  workspace_id: string;
  category: string;
  knowledge_type: string;
  secondary_type: string | null;
  topics_json: string;
  normalized_title: string;
  title: string;
  content: string;
  conditions: string | null;
  evidences_json: string;
  origin_type: string;
  trust_state: string;
  lifecycle_state: string;
  superseded_by_memory_id: string | null;
  supersedes_memory_id: string | null;
  commitment_json: string | null;
  visibility: string;
  space_id: string | null;
  origin_chat_id: string;
  source_event_ids_json: string;
  entity_ids_json: string;
  status: string | null;
  pinned: number;
  created_at_ms: number;
  updated_at_ms: number;
}

interface MemoryRelationRow {
  relation_id: string;
  workspace_id: string;
  from_memory_id: string;
  to_memory_id: string;
  relation_type: string;
  summary: string;
  created_at_ms: number;
}

interface MemoryCorrectionRow {
  correction_id: string;
  target_kind: string;
  target_id: string;
  action: string;
  before_json: string | null;
  after_json: string | null;
  reason: string | null;
  recorded_at_ms: number;
}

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
    DecisionTraceStore,
    MemoryGraphStore,
    ToolConfirmationStore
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
    options?: {
      readonly sinceMs?: number;
      readonly limit?: number;
      readonly includeAllThreads?: boolean;
      readonly recent?: boolean;
    },
  ): Promise<UnifiedEvent[]> {
    const sinceMs = options?.sinceMs ?? 0;
    const limit = options?.limit ?? 200;
    const orderClause = options?.recent
      ? "ORDER BY occurred_at_ms DESC, event_id DESC"
      : "ORDER BY occurred_at_ms ASC, event_id ASC";

    let rows: EventRow[];
    if (scope.threadId !== undefined) {
      rows = this.db
        .prepare(
          `SELECT * FROM events
           WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id = ?
             AND occurred_at_ms >= ?
           ${orderClause}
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
    } else if (options?.includeAllThreads) {
      rows = this.db
        .prepare(
          `SELECT * FROM events
           WHERE workspace_id = ? AND channel = ? AND chat_id = ?
             AND occurred_at_ms >= ?
           ${orderClause}
           LIMIT ?`,
        )
        .all(
          scope.workspaceId,
          scope.channel,
          scope.chatId,
          sinceMs,
          limit,
        ) as unknown as EventRow[];
    } else {
      rows = this.db
        .prepare(
          `SELECT * FROM events
           WHERE workspace_id = ? AND channel = ? AND chat_id = ? AND thread_id IS NULL
             AND occurred_at_ms >= ?
           ${orderClause}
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

    const events = rows.map((row) => this.toUnifiedEvent(row));
    return options?.recent ? events.reverse() : events;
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
      readonly content?: string;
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
             content = COALESCE(?, content),
             external_message_id = COALESCE(?, external_message_id),
             error = COALESCE(?, error),
             sent_at_ms = COALESCE(?, sent_at_ms)
         WHERE action_id = ?`,
      )
      .run(
        update.status,
        update.updatedAtMs,
        update.content ?? null,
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

  // ---- MemoryGraphStore implementation (Migration 005) ----

  async upsertEntity(input: UpsertEntityInput): Promise<GraphEntity> {
    const normalizedKey = normalizeEntityKey(input.canonicalName);
    const spaceId = input.visibility === "shared" ? (input.spaceId ?? "default") : null;

    const existing =
      input.visibility === "shared"
        ? (this.db
            .prepare(
              `SELECT * FROM entities
               WHERE workspace_id = ? AND kind = ? AND normalized_key = ?
                 AND visibility = 'shared' AND space_id = ?
               LIMIT 1`,
            )
            .get(input.workspaceId, input.kind, normalizedKey, spaceId) as
            | EntityRow
            | undefined)
        : (this.db
            .prepare(
              `SELECT * FROM entities
               WHERE workspace_id = ? AND kind = ? AND normalized_key = ?
                 AND visibility = 'chat' AND origin_chat_id = ?
               LIMIT 1`,
            )
            .get(
              input.workspaceId,
              input.kind,
              normalizedKey,
              input.originChatId,
            ) as EntityRow | undefined);

    if (existing) {
      const mergedAliases = [
        ...new Set([
          ...(JSON.parse(existing.aliases_json) as string[]),
          ...(input.aliases ?? []),
        ]),
      ];
      const nextStatus = input.status ?? existing.status;
      const nextMeta =
        input.metadata !== undefined
          ? JSON.stringify({
              ...(existing.metadata_json
                ? (JSON.parse(existing.metadata_json) as Record<string, unknown>)
                : {}),
              ...input.metadata,
            })
          : existing.metadata_json;

      this.db
        .prepare(
          `UPDATE entities
           SET aliases_json = ?,
               summary = ?,
               status = ?,
               confidence = MAX(confidence, ?),
               metadata_json = ?,
               updated_at_ms = ?
           WHERE entity_id = ?`,
        )
        .run(
          JSON.stringify(mergedAliases),
          input.summary || existing.summary,
          nextStatus,
          input.confidence,
          nextMeta,
          input.nowMs,
          existing.entity_id,
        );

      const updated = this.db
        .prepare("SELECT * FROM entities WHERE entity_id = ?")
        .get(existing.entity_id) as unknown as EntityRow;
      return this.toGraphEntity(updated);
    }

    const entityId = input.entityId ?? `ent_${crypto.randomUUID().slice(0, 12)}`;
    const aliases = [...new Set(input.aliases ?? [])];
    this.db
      .prepare(
        `INSERT INTO entities (
          entity_id, workspace_id, kind, normalized_key, canonical_name,
          aliases_json, summary, status, visibility, space_id,
          origin_chat_id, confidence, metadata_json, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entityId,
        input.workspaceId,
        input.kind,
        normalizedKey,
        input.canonicalName.trim(),
        JSON.stringify(aliases),
        input.summary,
        input.status ?? null,
        input.visibility,
        spaceId,
        input.originChatId,
        input.confidence,
        input.metadata !== undefined ? JSON.stringify(input.metadata) : null,
        input.nowMs,
        input.nowMs,
      );

    const inserted = this.db
      .prepare("SELECT * FROM entities WHERE entity_id = ?")
      .get(entityId) as unknown as EntityRow;
    return this.toGraphEntity(inserted);
  }

  async updateEntity(
    entityId: string,
    patch: {
      readonly canonicalName?: string;
      readonly summary?: string;
      readonly status?: string | null;
      readonly visibility?: MemoryVisibility;
      readonly spaceId?: string | null;
      readonly aliases?: readonly string[];
      readonly updatedAtMs: number;
    },
  ): Promise<GraphEntity | null> {
    const existing = this.db
      .prepare("SELECT * FROM entities WHERE entity_id = ?")
      .get(entityId) as unknown as EntityRow | undefined;
    if (!existing) return null;

    const canonicalName = patch.canonicalName?.trim() || existing.canonical_name;
    const visibility = patch.visibility ?? (existing.visibility as MemoryVisibility);
    const spaceId =
      visibility === "shared"
        ? (patch.spaceId === undefined ? (existing.space_id ?? "default") : patch.spaceId)
        : null;

    this.db
      .prepare(
        `UPDATE entities
         SET canonical_name = ?,
             normalized_key = ?,
             summary = ?,
             status = ?,
             visibility = ?,
             space_id = ?,
             aliases_json = ?,
             updated_at_ms = ?
         WHERE entity_id = ?`,
      )
      .run(
        canonicalName,
        normalizeEntityKey(canonicalName),
        patch.summary ?? existing.summary,
        patch.status === undefined ? existing.status : patch.status,
        visibility,
        spaceId,
        patch.aliases !== undefined
          ? JSON.stringify([...new Set(patch.aliases)])
          : existing.aliases_json,
        patch.updatedAtMs,
        entityId,
      );

    const row = this.db
      .prepare("SELECT * FROM entities WHERE entity_id = ?")
      .get(entityId) as unknown as EntityRow;
    return this.toGraphEntity(row);
  }

  async deleteEntity(entityId: string): Promise<boolean> {
    this.db
      .prepare("DELETE FROM relations WHERE from_entity_id = ? OR to_entity_id = ?")
      .run(entityId, entityId);
    const res = this.db
      .prepare("DELETE FROM entities WHERE entity_id = ?")
      .run(entityId);
    return Number(res.changes) > 0;
  }

  async upsertRelation(input: UpsertRelationInput): Promise<GraphRelation> {
    const spaceId = input.visibility === "shared" ? (input.spaceId ?? "default") : null;
    const relationId = input.relationId ?? `rel_${crypto.randomUUID().slice(0, 12)}`;

    this.db
      .prepare(
        `INSERT INTO relations (
          relation_id, workspace_id, from_entity_id, to_entity_id, relation_type,
          summary, visibility, space_id, origin_chat_id, evidence_event_id,
          confidence, created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(workspace_id, from_entity_id, to_entity_id, relation_type) DO UPDATE SET
          summary = excluded.summary,
          visibility = excluded.visibility,
          space_id = excluded.space_id,
          evidence_event_id = COALESCE(excluded.evidence_event_id, relations.evidence_event_id),
          confidence = MAX(relations.confidence, excluded.confidence),
          updated_at_ms = excluded.updated_at_ms`,
      )
      .run(
        relationId,
        input.workspaceId,
        input.fromEntityId,
        input.toEntityId,
        input.relationType,
        input.summary,
        input.visibility,
        spaceId,
        input.originChatId,
        input.evidenceEventId ?? null,
        input.confidence,
        input.nowMs,
        input.nowMs,
      );

    const row = this.db
      .prepare(
        `SELECT * FROM relations
         WHERE workspace_id = ? AND from_entity_id = ? AND to_entity_id = ? AND relation_type = ?`,
      )
      .get(
        input.workspaceId,
        input.fromEntityId,
        input.toEntityId,
        input.relationType,
      ) as unknown as RelationRow;
    return this.toGraphRelation(row);
  }

  async deleteRelation(relationId: string): Promise<boolean> {
    const res = this.db
      .prepare("DELETE FROM relations WHERE relation_id = ?")
      .run(relationId);
    return Number(res.changes) > 0;
  }

  private mergeEvidences(
    existing: readonly MemoryEvidence[],
    incoming: readonly MemoryEvidence[],
  ): MemoryEvidence[] {
    const map = new Map<string, MemoryEvidence>();
    for (const ev of existing) {
      map.set(`${ev.eventId}:${ev.chatId}`, ev);
    }
    for (const ev of incoming) {
      map.set(`${ev.eventId}:${ev.chatId}`, ev);
    }
    return [...map.values()].slice(-30);
  }

  private insertMemoryRow(input: CreateMemoryInput): MemoryEntry {
    const normalizedTitle = normalizeEntityKey(input.title);
    const spaceId =
      input.visibility === "shared" ? (input.spaceId ?? "default") : null;
    const knowledgeType =
      input.knowledgeType ?? inferKnowledgePrimaryType(input.category);
    const originType: OriginType = input.originType ?? "extracted";
    // AI-inferred knowledge must never start as verified.
    const trustState: TrustState =
      originType === "inferred"
        ? "unverified"
        : (input.trustState ?? (originType === "manual" ? "verified" : "unverified"));
    const lifecycleState: LifecycleState = input.lifecycleState ?? "active";
    const memoryId =
      input.memoryId ?? `mem_${crypto.randomUUID().slice(0, 12)}`;

    this.db
      .prepare(
        `INSERT INTO memory_entries (
          memory_id, workspace_id, category, knowledge_type, secondary_type,
          topics_json, normalized_title, title, content, conditions,
          evidences_json, origin_type, trust_state, lifecycle_state,
          superseded_by_memory_id, supersedes_memory_id, commitment_json,
          visibility, space_id, origin_chat_id,
          source_event_ids_json, entity_ids_json, status, pinned,
          created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        memoryId,
        input.workspaceId,
        input.category,
        knowledgeType,
        input.secondaryType ?? null,
        JSON.stringify([...new Set(input.topics ?? [])]),
        normalizedTitle,
        input.title.trim(),
        input.content,
        input.conditions ?? null,
        JSON.stringify(input.evidences ?? []),
        originType,
        trustState,
        lifecycleState,
        null,
        input.supersedesMemoryId ?? null,
        input.commitment ? JSON.stringify(input.commitment) : null,
        input.visibility,
        spaceId,
        input.originChatId,
        JSON.stringify([...new Set(input.sourceEventIds)]),
        JSON.stringify([...new Set(input.entityIds)]),
        input.status ?? null,
        input.pinned ? 1 : 0,
        input.nowMs,
        input.nowMs,
      );

    const row = this.db
      .prepare("SELECT * FROM memory_entries WHERE memory_id = ?")
      .get(memoryId) as unknown as MemoryEntryRow;
    return this.toMemoryEntry(row);
  }

  async upsertMemory(input: CreateMemoryInput): Promise<MemoryEntry> {
    const normalizedTitle = normalizeEntityKey(input.title);
    const spaceId =
      input.visibility === "shared" ? (input.spaceId ?? "default") : null;

    // Only reinforce an ACTIVE memory with matching title & scope; superseded/archived remain immutable history.
    const existing =
      input.visibility === "shared"
        ? (this.db
            .prepare(
              `SELECT * FROM memory_entries
               WHERE workspace_id = ? AND normalized_title = ?
                 AND visibility = 'shared' AND space_id = ?
                 AND lifecycle_state = 'active'
               ORDER BY updated_at_ms DESC
               LIMIT 1`,
            )
            .get(input.workspaceId, normalizedTitle, spaceId) as
            | MemoryEntryRow
            | undefined)
        : (this.db
            .prepare(
              `SELECT * FROM memory_entries
               WHERE workspace_id = ? AND normalized_title = ?
                 AND visibility = 'chat' AND origin_chat_id = ?
                 AND lifecycle_state = 'active'
               ORDER BY updated_at_ms DESC
               LIMIT 1`,
            )
            .get(input.workspaceId, normalizedTitle, input.originChatId) as
            | MemoryEntryRow
            | undefined);

    if (existing) {
      const mergedEvents = [
        ...new Set([
          ...(JSON.parse(existing.source_event_ids_json) as string[]),
          ...input.sourceEventIds,
        ]),
      ].slice(-30);
      const mergedEntities = [
        ...new Set([
          ...(JSON.parse(existing.entity_ids_json) as string[]),
          ...input.entityIds,
        ]),
      ];
      const mergedTopics = [
        ...new Set([
          ...(JSON.parse(existing.topics_json) as string[]),
          ...(input.topics ?? []),
        ]),
      ];
      const mergedEvidences = this.mergeEvidences(
        JSON.parse(existing.evidences_json) as MemoryEvidence[],
        input.evidences ?? [],
      );

      this.db
        .prepare(
          `UPDATE memory_entries
           SET content = ?,
               conditions = COALESCE(?, conditions),
               topics_json = ?,
               evidences_json = ?,
               source_event_ids_json = ?,
               entity_ids_json = ?,
               status = COALESCE(?, status),
               commitment_json = COALESCE(?, commitment_json),
               updated_at_ms = ?
           WHERE memory_id = ?`,
        )
        .run(
          input.content,
          input.conditions ?? null,
          JSON.stringify(mergedTopics),
          JSON.stringify(mergedEvidences),
          JSON.stringify(mergedEvents),
          JSON.stringify(mergedEntities),
          input.status ?? null,
          input.commitment ? JSON.stringify(input.commitment) : null,
          input.nowMs,
          existing.memory_id,
        );

      const updated = this.db
        .prepare("SELECT * FROM memory_entries WHERE memory_id = ?")
        .get(existing.memory_id) as unknown as MemoryEntryRow;
      return this.toMemoryEntry(updated);
    }

    return this.insertMemoryRow(input);
  }

  async supersedeMemory(
    oldMemoryId: string,
    nextInput: CreateMemoryInput,
  ): Promise<{ readonly next: MemoryEntry; readonly previous: MemoryEntry } | null> {
    const oldRow = this.db
      .prepare("SELECT * FROM memory_entries WHERE memory_id = ?")
      .get(oldMemoryId) as unknown as MemoryEntryRow | undefined;
    if (!oldRow) return null;

    const next = this.insertMemoryRow({
      ...nextInput,
      supersedesMemoryId: oldMemoryId,
      lifecycleState: "active",
    });

    this.db
      .prepare(
        `UPDATE memory_entries
         SET lifecycle_state = 'superseded',
             superseded_by_memory_id = ?,
             updated_at_ms = ?
         WHERE memory_id = ?`,
      )
      .run(next.memoryId, nextInput.nowMs, oldMemoryId);

    this.db
      .prepare(
        `INSERT INTO memory_relations (
          relation_id, workspace_id, from_memory_id, to_memory_id,
          relation_type, summary, created_at_ms
        ) VALUES (?, ?, ?, ?, 'supersedes', ?, ?)
        ON CONFLICT(workspace_id, from_memory_id, to_memory_id, relation_type) DO UPDATE SET
          summary = excluded.summary`,
      )
      .run(
        `mrel_${crypto.randomUUID().slice(0, 12)}`,
        next.workspaceId,
        next.memoryId,
        oldMemoryId,
        `「${next.title}」取代旧版本「${oldRow.title}」`,
        nextInput.nowMs,
      );

    const prevRow = this.db
      .prepare("SELECT * FROM memory_entries WHERE memory_id = ?")
      .get(oldMemoryId) as unknown as MemoryEntryRow;
    return { next, previous: this.toMemoryEntry(prevRow) };
  }

  async markMemoryConflict(input: {
    readonly workspaceId: string;
    readonly memoryIdA: string;
    readonly memoryIdB: string;
    readonly summary: string;
    readonly nowMs: number;
  }): Promise<MemoryRelation> {
    this.db
      .prepare(
        `UPDATE memory_entries SET trust_state = 'disputed', updated_at_ms = ?
         WHERE memory_id IN (?, ?)`,
      )
      .run(input.nowMs, input.memoryIdA, input.memoryIdB);

    const relationId = `mrel_${crypto.randomUUID().slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO memory_relations (
          relation_id, workspace_id, from_memory_id, to_memory_id,
          relation_type, summary, created_at_ms
        ) VALUES (?, ?, ?, ?, 'conflicts_with', ?, ?)
        ON CONFLICT(workspace_id, from_memory_id, to_memory_id, relation_type) DO UPDATE SET
          summary = excluded.summary`,
      )
      .run(
        relationId,
        input.workspaceId,
        input.memoryIdA,
        input.memoryIdB,
        input.summary,
        input.nowMs,
      );

    const row = this.db
      .prepare(
        `SELECT * FROM memory_relations
         WHERE workspace_id = ? AND from_memory_id = ? AND to_memory_id = ? AND relation_type = 'conflicts_with'`,
      )
      .get(
        input.workspaceId,
        input.memoryIdA,
        input.memoryIdB,
      ) as unknown as MemoryRelationRow;
    return this.toMemoryRelation(row);
  }

  async getMemory(memoryId: string): Promise<MemoryEntry | null> {
    const row = this.db
      .prepare("SELECT * FROM memory_entries WHERE memory_id = ?")
      .get(memoryId) as unknown as MemoryEntryRow | undefined;
    return row ? this.toMemoryEntry(row) : null;
  }

  async findActiveMemoryByTitle(input: {
    readonly workspaceId: string;
    readonly title: string;
    readonly chatId: string;
    readonly readableSpaces: readonly string[];
  }): Promise<MemoryEntry | null> {
    const normalized = normalizeEntityKey(input.title);
    const spaces = input.readableSpaces.filter(Boolean);
    const visibilityClause =
      spaces.length > 0
        ? `((visibility = 'chat' AND origin_chat_id = ?) OR (visibility = 'shared' AND space_id IN (${spaces.map(() => "?").join(",")})))`
        : `(visibility = 'chat' AND origin_chat_id = ?)`;
    const row = this.db
      .prepare(
        `SELECT * FROM memory_entries
         WHERE workspace_id = ? AND normalized_title = ? AND lifecycle_state = 'active'
           AND ${visibilityClause}
         ORDER BY updated_at_ms DESC
         LIMIT 1`,
      )
      .get(input.workspaceId, normalized, input.chatId, ...spaces) as
      | MemoryEntryRow
      | undefined;
    return row ? this.toMemoryEntry(row) : null;
  }

  async updateMemory(
    memoryId: string,
    patch: {
      readonly title?: string;
      readonly content?: string;
      readonly category?: MemoryCategory;
      readonly knowledgeType?: KnowledgePrimaryType;
      readonly secondaryType?: KnowledgeSecondaryType | null;
      readonly topics?: readonly string[];
      readonly conditions?: string | null;
      readonly trustState?: TrustState;
      readonly lifecycleState?: LifecycleState;
      readonly status?: string | null;
      readonly visibility?: MemoryVisibility;
      readonly spaceId?: string | null;
      readonly pinned?: boolean;
      readonly updatedAtMs: number;
    },
  ): Promise<MemoryEntry | null> {
    const existing = this.db
      .prepare("SELECT * FROM memory_entries WHERE memory_id = ?")
      .get(memoryId) as unknown as MemoryEntryRow | undefined;
    if (!existing) return null;

    const title = patch.title?.trim() || existing.title;
    const visibility =
      patch.visibility ?? (existing.visibility as MemoryVisibility);
    const spaceId =
      visibility === "shared"
        ? patch.spaceId === undefined
          ? (existing.space_id ?? "default")
          : patch.spaceId
        : null;

    this.db
      .prepare(
        `UPDATE memory_entries
         SET title = ?,
             normalized_title = ?,
             content = ?,
             category = ?,
             knowledge_type = ?,
             secondary_type = ?,
             topics_json = ?,
             conditions = ?,
             trust_state = ?,
             lifecycle_state = ?,
             status = ?,
             visibility = ?,
             space_id = ?,
             pinned = ?,
             updated_at_ms = ?
         WHERE memory_id = ?`,
      )
      .run(
        title,
        normalizeEntityKey(title),
        patch.content ?? existing.content,
        patch.category ?? existing.category,
        patch.knowledgeType ?? existing.knowledge_type,
        patch.secondaryType === undefined
          ? existing.secondary_type
          : patch.secondaryType,
        patch.topics !== undefined
          ? JSON.stringify([...new Set(patch.topics)])
          : existing.topics_json,
        patch.conditions === undefined ? existing.conditions : patch.conditions,
        patch.trustState ?? existing.trust_state,
        patch.lifecycleState ?? existing.lifecycle_state,
        patch.status === undefined ? existing.status : patch.status,
        visibility,
        spaceId,
        patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned,
        patch.updatedAtMs,
        memoryId,
      );

    const row = this.db
      .prepare("SELECT * FROM memory_entries WHERE memory_id = ?")
      .get(memoryId) as unknown as MemoryEntryRow;
    return this.toMemoryEntry(row);
  }

  async deleteMemory(memoryId: string): Promise<boolean> {
    this.db
      .prepare(
        "DELETE FROM memory_relations WHERE from_memory_id = ? OR to_memory_id = ?",
      )
      .run(memoryId, memoryId);
    const res = this.db
      .prepare("DELETE FROM memory_entries WHERE memory_id = ?")
      .run(memoryId);
    return Number(res.changes) > 0;
  }

  async recordCorrection(
    record: Omit<MemoryCorrectionRecord, "correctionId"> & {
      readonly correctionId?: string;
    },
  ): Promise<MemoryCorrectionRecord> {
    const correctionId =
      record.correctionId ?? `corr_${crypto.randomUUID().slice(0, 12)}`;
    this.db
      .prepare(
        `INSERT INTO memory_corrections (
          correction_id, target_kind, target_id, action,
          before_json, after_json, reason, recorded_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        correctionId,
        record.targetKind,
        record.targetId,
        record.action,
        record.beforeJson ?? null,
        record.afterJson ?? null,
        record.reason ?? null,
        record.recordedAtMs,
      );
    return {
      correctionId,
      targetKind: record.targetKind,
      targetId: record.targetId,
      action: record.action,
      ...(record.beforeJson !== undefined
        ? { beforeJson: record.beforeJson }
        : {}),
      ...(record.afterJson !== undefined ? { afterJson: record.afterJson } : {}),
      ...(record.reason !== undefined ? { reason: record.reason } : {}),
      recordedAtMs: record.recordedAtMs,
    };
  }

  async listCorrections(limit = 100): Promise<MemoryCorrectionRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT * FROM memory_corrections ORDER BY recorded_at_ms DESC LIMIT ?`,
      )
      .all(limit) as unknown as MemoryCorrectionRow[];
    return rows.map((r) => ({
      correctionId: r.correction_id,
      targetKind: r.target_kind as MemoryCorrectionRecord["targetKind"],
      targetId: r.target_id,
      action: r.action as MemoryCorrectionRecord["action"],
      ...(r.before_json !== null ? { beforeJson: r.before_json } : {}),
      ...(r.after_json !== null ? { afterJson: r.after_json } : {}),
      ...(r.reason !== null ? { reason: r.reason } : {}),
      recordedAtMs: r.recorded_at_ms,
    }));
  }

  private filterMemoryForViewer(
    mem: MemoryEntry,
    viewerChatId: string,
    readableSpaces: readonly string[],
  ): MemoryEntry | null {
    const spaceSet = new Set(readableSpaces.filter(Boolean));
    const canSeeScope = (
      vis: MemoryVisibility,
      chatId: string,
      spaceId?: string,
    ): boolean => {
      if (vis === "chat") return chatId === viewerChatId;
      return Boolean(spaceId && spaceSet.has(spaceId));
    };

    // Evidence-level source permission inheritance:
    // If evidences exist, keep only authorized evidences; hide item completely if 0 remain.
    if (mem.evidences.length > 0) {
      const allowedEvidences = mem.evidences.filter((ev) =>
        canSeeScope(ev.visibility, ev.chatId, ev.spaceId),
      );
      if (allowedEvidences.length === 0) {
        return null;
      }
      return {
        ...mem,
        evidences: allowedEvidences,
        sourceEventIds: allowedEvidences.map((ev) => ev.eventId),
      };
    }

    // Manual or legacy entries without structured evidences fall back to entry-level visibility.
    if (!canSeeScope(mem.visibility, mem.originChatId, mem.spaceId)) {
      return null;
    }
    return mem;
  }

  private computeMemberProfiles(
    entities: readonly GraphEntity[],
    relations: readonly GraphRelation[],
    items: readonly MemoryEntry[],
  ): MemberProfileSummary[] {
    const entityById = new Map(entities.map((e) => [e.entityId, e]));
    const people = entities.filter((e) => e.kind === "person");

    return people.map((person) => {
      const personKeys = new Set([
        normalizeEntityKey(person.canonicalName),
        ...person.aliases.map((a) => normalizeEntityKey(a)),
      ]);
      const activeChats = new Set<string>();
      const ownedMatters = new Set<string>();
      const topicCounts = new Map<string, number>();
      let contributedKnowledgeCount = 0;
      let open = 0;
      let fulfilled = 0;
      let overdue = 0;

      for (const rel of relations) {
        if (rel.fromEntityId !== person.entityId) continue;
        const target = entityById.get(rel.toEntityId);
        if (!target) continue;
        if (rel.relationType === "participates_in" && target.kind === "chat") {
          activeChats.add(target.canonicalName);
        } else if (rel.relationType === "owns" && target.kind === "matter") {
          ownedMatters.add(target.canonicalName);
        }
      }

      for (const item of items) {
        const linked =
          item.entityIds.includes(person.entityId) ||
          item.evidences.some((ev) =>
            personKeys.has(normalizeEntityKey(ev.authorId)),
          ) ||
          (item.commitment?.ownerName
            ? personKeys.has(normalizeEntityKey(item.commitment.ownerName))
            : false);

        if (!linked) continue;
        contributedKnowledgeCount += 1;
        for (const t of item.topics) {
          topicCounts.set(t, (topicCounts.get(t) ?? 0) + 1);
        }
        if (item.commitment) {
          if (item.commitment.fulfillmentStatus === "fulfilled") fulfilled += 1;
          else if (item.commitment.fulfillmentStatus === "overdue") overdue += 1;
          else if (item.commitment.fulfillmentStatus === "open") open += 1;
        }
      }

      const topTopics = [...topicCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([t]) => t);

      return {
        entityId: person.entityId,
        displayName: person.canonicalName,
        aliases: person.aliases,
        activeChats: [...activeChats],
        topTopics,
        ownedMatters: [...ownedMatters],
        contributedKnowledgeCount,
        commitments: { open, fulfilled, overdue },
      };
    });
  }

  async queryKnowledgeBundleForChat(input: {
    readonly workspaceId: string;
    readonly chatId: string;
    readonly readableSpaces: readonly string[];
    readonly enabledChats?: ReadonlyArray<{
      readonly chatId: string;
      readonly name: string;
      readonly mode: string;
    }>;
    readonly keywords?: readonly string[];
    readonly intentType?: KnowledgePrimaryType;
    readonly includeInactive?: boolean;
    readonly entityLimit?: number;
    readonly memoryLimit?: number;
    readonly nowMs?: number;
  }): Promise<KnowledgeBundle> {
    const entityLimit = input.entityLimit ?? 30;
    const memoryLimit = input.memoryLimit ?? 15;
    const spaces = input.readableSpaces.filter(Boolean);
    const nowMs = input.nowMs ?? this.clock.nowMs();

    const visibilityClause =
      spaces.length > 0
        ? `((visibility = 'chat' AND origin_chat_id = ?) OR (visibility = 'shared' AND space_id IN (${spaces.map(() => "?").join(",")})))`
        : `(visibility = 'chat' AND origin_chat_id = ?)`;
    const scopeArgs: (string | number)[] = [
      input.workspaceId,
      input.chatId,
      ...spaces,
    ];

    const entityRows = this.db
      .prepare(
        `SELECT * FROM entities
         WHERE workspace_id = ? AND ${visibilityClause}
         ORDER BY updated_at_ms DESC
         LIMIT ?`,
      )
      .all(
        ...scopeArgs,
        Math.max(entityLimit * 3, 60),
      ) as unknown as EntityRow[];

    // Pull workspace candidate memories and apply strict evidence-level source permission inheritance.
    const lifecycleFilter = input.includeInactive
      ? ""
      : "AND lifecycle_state IN ('active', 'needs_review')";
    const rawMemoryRows = this.db
      .prepare(
        `SELECT * FROM memory_entries
         WHERE workspace_id = ? ${lifecycleFilter}
         ORDER BY pinned DESC, updated_at_ms DESC
         LIMIT ?`,
      )
      .all(input.workspaceId, Math.max(memoryLimit * 5, 100)) as unknown as MemoryEntryRow[];

    const kws = (input.keywords ?? [])
      .map((k) => k.toLowerCase())
      .filter(Boolean);
    const scoreText = (haystack: string): number => {
      if (kws.length === 0) return 0;
      const lower = haystack.toLowerCase();
      let score = 0;
      for (const kw of kws) {
        if (lower.includes(kw)) score += 1;
      }
      return score;
    };

    const entities = entityRows
      .map((r) => this.toGraphEntity(r))
      .sort((a, b) => {
        const sa =
          scoreText(`${a.canonicalName} ${a.aliases.join(" ")} ${a.summary}`) *
            10 +
          (a.kind === "matter" ? 3 : 0);
        const sb =
          scoreText(`${b.canonicalName} ${b.aliases.join(" ")} ${b.summary}`) *
            10 +
          (b.kind === "matter" ? 3 : 0);
        if (sb !== sa) return sb - sa;
        return b.updatedAtMs - a.updatedAtMs;
      })
      .slice(0, entityLimit);

    const authorizedItems = rawMemoryRows
      .map((r) => this.toMemoryEntry(r))
      .map((m) => this.filterMemoryForViewer(m, input.chatId, spaces))
      .filter((m): m is MemoryEntry => m !== null)
      .sort((a, b) => {
        const sa =
          (a.pinned ? 100 : 0) +
          (a.lifecycleState === "active" ? 20 : 0) +
          (a.trustState === "verified" ? 8 : a.trustState === "disputed" ? 5 : 0) +
          (input.intentType && a.knowledgeType === input.intentType ? 15 : 0) +
          scoreText(
            `${a.title} ${a.content} ${a.topics.join(" ")} ${a.conditions ?? ""}`,
          ) *
            10;
        const sb =
          (b.pinned ? 100 : 0) +
          (b.lifecycleState === "active" ? 20 : 0) +
          (b.trustState === "verified" ? 8 : b.trustState === "disputed" ? 5 : 0) +
          (input.intentType && b.knowledgeType === input.intentType ? 15 : 0) +
          scoreText(
            `${b.title} ${b.content} ${b.topics.join(" ")} ${b.conditions ?? ""}`,
          ) *
            10;
        if (sb !== sa) return sb - sa;
        return b.updatedAtMs - a.updatedAtMs;
      })
      .slice(0, memoryLimit);

    const entityIds = new Set(entities.map((e) => e.entityId));
    const relationRows = this.db
      .prepare(
        `SELECT * FROM relations
         WHERE workspace_id = ? AND ${visibilityClause}
         ORDER BY updated_at_ms DESC
         LIMIT 200`,
      )
      .all(...scopeArgs) as unknown as RelationRow[];

    const relations = relationRows
      .map((r) => this.toGraphRelation(r))
      .filter(
        (r) => entityIds.has(r.fromEntityId) && entityIds.has(r.toEntityId),
      );

    const visibleItemIds = new Set(authorizedItems.map((m) => m.memoryId));
    const itemById = new Map(authorizedItems.map((m) => [m.memoryId, m]));
    const memRelRows = this.db
      .prepare(
        `SELECT * FROM memory_relations WHERE workspace_id = ? ORDER BY created_at_ms DESC LIMIT 200`,
      )
      .all(input.workspaceId) as unknown as MemoryRelationRow[];
    const memoryRelations = memRelRows
      .map((r) => this.toMemoryRelation(r))
      .filter(
        (r) =>
          visibleItemIds.has(r.fromMemoryId) && visibleItemIds.has(r.toMemoryId),
      );

    const activeConflicts: KnowledgeConflictAlert[] = [];
    for (const rel of memoryRelations) {
      if (rel.relationType !== "conflicts_with") continue;
      const a = itemById.get(rel.fromMemoryId);
      const b = itemById.get(rel.toMemoryId);
      if (a && b && a.lifecycleState === "active" && b.lifecycleState === "active") {
        activeConflicts.push({
          memoryIdA: a.memoryId,
          titleA: a.title,
          memoryIdB: b.memoryId,
          titleB: b.title,
          summary: rel.summary,
        });
      }
    }

    const enabledChats = input.enabledChats ?? [];
    const blindSpotNotice =
      spaces.length > 0
        ? `当前视角仅覆盖本群（${input.chatId}）与已授权共享空间 [${spaces.join(", ")}]（已接入 ${enabledChats.length || 1} 个群）；未接入群聊、私聊及外部文档属于感知盲区，查不到不代表不存在。`
        : `当前群（${input.chatId}）处于完全隔离模式，仅可访问本群内部记录，无法看到其他群聊或共享空间的信息。`;

    const memberProfiles = this.computeMemberProfiles(
      entities,
      relations,
      authorizedItems,
    );

    return {
      entities,
      relations,
      items: authorizedItems,
      memoryRelations,
      memberProfiles,
      meta: {
        snapshotAtMs: nowMs,
        viewerChatId: input.chatId,
        visibleSpaces: spaces,
        activeConflicts,
        coverageLedger: {
          enabledChats,
          readableSpaces: spaces,
          blindSpotNotice,
        },
      },
    };
  }

  async queryContextForChat(input: {
    readonly workspaceId: string;
    readonly chatId: string;
    readonly readableSpaces: readonly string[];
    readonly keywords?: readonly string[];
    readonly entityLimit?: number;
    readonly memoryLimit?: number;
  }): Promise<MemoryGraphContext> {
    const bundle = await this.queryKnowledgeBundleForChat(input);
    return {
      entities: bundle.entities,
      relations: bundle.relations,
      memories: bundle.items,
      memoryRelations: bundle.memoryRelations,
    };
  }

  async listDirectMessageChatIds(): Promise<string[]> {
    const rows = this.db
      .prepare(
        `SELECT DISTINCT chat_id AS id FROM events WHERE is_direct_message = 1
         UNION
         SELECT DISTINCT origin_chat_id AS id FROM entities
         WHERE kind = 'chat' AND metadata_json LIKE '%"isDirectMessage":true%'`,
      )
      .all() as Array<{ id: string }>;
    return rows.map((r) => r.id).filter(Boolean);
  }

  async getGraphSnapshot(options?: {
    readonly workspaceId?: string;
    readonly chatId?: string;
    readonly excludeChatIds?: readonly string[];
    readonly spaceId?: string;
    readonly kind?: EntityKind;
    readonly visibility?: MemoryVisibility;
    readonly knowledgeType?: KnowledgePrimaryType;
    readonly trustState?: TrustState;
    readonly lifecycleState?: LifecycleState;
    readonly query?: string;
    readonly limit?: number;
  }): Promise<MemoryGraphContext> {
    const limit = options?.limit ?? 300;
    const entityWhere: string[] = ["1=1"];
    const entityArgs: (string | number)[] = [];
    const memWhere: string[] = ["1=1"];
    const memArgs: (string | number)[] = [];
    const excludeSet = new Set(
      (options?.excludeChatIds ?? []).filter((id) => id.trim().length > 0),
    );

    if (options?.workspaceId) {
      entityWhere.push("workspace_id = ?");
      entityArgs.push(options.workspaceId);
      memWhere.push("workspace_id = ?");
      memArgs.push(options.workspaceId);
    }
    if (options?.chatId) {
      entityWhere.push("origin_chat_id = ?");
      entityArgs.push(options.chatId);
      memWhere.push("origin_chat_id = ?");
      memArgs.push(options.chatId);
    }
    if (excludeSet.size > 0) {
      const excluded = [...excludeSet];
      const placeholders = excluded.map(() => "?").join(",");
      entityWhere.push(
        `NOT (origin_chat_id IN (${placeholders}) AND (visibility = 'chat' OR kind = 'chat'))`,
      );
      entityArgs.push(...excluded);
      memWhere.push(
        `NOT (origin_chat_id IN (${placeholders}) AND visibility = 'chat')`,
      );
      memArgs.push(...excluded);
    }
    if (options?.spaceId) {
      entityWhere.push("space_id = ?");
      entityArgs.push(options.spaceId);
      memWhere.push("space_id = ?");
      memArgs.push(options.spaceId);
    }
    if (options?.visibility) {
      entityWhere.push("visibility = ?");
      entityArgs.push(options.visibility);
      memWhere.push("visibility = ?");
      memArgs.push(options.visibility);
    }
    if (options?.kind) {
      entityWhere.push("kind = ?");
      entityArgs.push(options.kind);
    }
    if (options?.knowledgeType) {
      memWhere.push("knowledge_type = ?");
      memArgs.push(options.knowledgeType);
    }
    if (options?.trustState) {
      memWhere.push("trust_state = ?");
      memArgs.push(options.trustState);
    }
    if (options?.lifecycleState) {
      memWhere.push("lifecycle_state = ?");
      memArgs.push(options.lifecycleState);
    }

    const q = options?.query?.trim().toLowerCase();
    const entityRows = this.db
      .prepare(
        `SELECT * FROM entities
         WHERE ${entityWhere.join(" AND ")}
         ORDER BY updated_at_ms DESC
         LIMIT ?`,
      )
      .all(...entityArgs, limit) as unknown as EntityRow[];

    let entities = entityRows.map((r) => this.toGraphEntity(r));
    if (q) {
      entities = entities.filter((e) =>
        `${e.canonicalName} ${e.aliases.join(" ")} ${e.summary} ${e.status ?? ""}`
          .toLowerCase()
          .includes(q),
      );
    }

    const memRows = this.db
      .prepare(
        `SELECT * FROM memory_entries
         WHERE ${memWhere.join(" AND ")}
         ORDER BY pinned DESC, updated_at_ms DESC
         LIMIT ?`,
      )
      .all(...memArgs, limit) as unknown as MemoryEntryRow[];

    let memories = memRows.map((r) => this.toMemoryEntry(r));
    if (q) {
      memories = memories.filter((m) =>
        `${m.title} ${m.content} ${m.category} ${m.knowledgeType} ${m.topics.join(" ")} ${m.conditions ?? ""} ${m.status ?? ""}`
          .toLowerCase()
          .includes(q),
      );
    }

    const entityIds = new Set(entities.map((e) => e.entityId));
    const relRows = this.db
      .prepare("SELECT * FROM relations ORDER BY updated_at_ms DESC LIMIT 500")
      .all() as unknown as RelationRow[];
    const relations = relRows
      .map((r) => this.toGraphRelation(r))
      .filter(
        (r) => entityIds.has(r.fromEntityId) && entityIds.has(r.toEntityId),
      );

    const memIds = new Set(memories.map((m) => m.memoryId));
    const memRelRows = this.db
      .prepare(
        "SELECT * FROM memory_relations ORDER BY created_at_ms DESC LIMIT 500",
      )
      .all() as unknown as MemoryRelationRow[];
    const memoryRelations = memRelRows
      .map((r) => this.toMemoryRelation(r))
      .filter(
        (r) => memIds.has(r.fromMemoryId) && memIds.has(r.toMemoryId),
      );

    return { entities, relations, memories, memoryRelations };
  }

  async listRecentOutboxActions(limit = 50): Promise<OutboxActionRecord[]> {
    const rows = this.db
      .prepare(
        `SELECT * FROM outbox_actions ORDER BY created_at_ms DESC LIMIT ?`,
      )
      .all(limit) as unknown as OutboxActionRow[];
    return rows.map((r) => this.toOutboxAction(r));
  }

  private toGraphEntity(row: EntityRow): GraphEntity {
    return {
      entityId: row.entity_id,
      workspaceId: row.workspace_id,
      kind: row.kind as EntityKind,
      canonicalName: row.canonical_name,
      aliases: JSON.parse(row.aliases_json) as string[],
      summary: row.summary,
      ...(row.status !== null ? { status: row.status } : {}),
      visibility: row.visibility as MemoryVisibility,
      ...(row.space_id !== null ? { spaceId: row.space_id } : {}),
      originChatId: row.origin_chat_id,
      confidence: row.confidence,
      ...(row.metadata_json !== null
        ? {
            metadata: JSON.parse(row.metadata_json) as Record<string, unknown>,
          }
        : {}),
      createdAtMs: row.created_at_ms,
      updatedAtMs: row.updated_at_ms,
    };
  }

  private toGraphRelation(row: RelationRow): GraphRelation {
    return {
      relationId: row.relation_id,
      workspaceId: row.workspace_id,
      fromEntityId: row.from_entity_id,
      toEntityId: row.to_entity_id,
      relationType: row.relation_type as RelationType,
      summary: row.summary,
      visibility: row.visibility as MemoryVisibility,
      ...(row.space_id !== null ? { spaceId: row.space_id } : {}),
      originChatId: row.origin_chat_id,
      ...(row.evidence_event_id !== null
        ? { evidenceEventId: row.evidence_event_id }
        : {}),
      confidence: row.confidence,
      createdAtMs: row.created_at_ms,
      updatedAtMs: row.updated_at_ms,
    };
  }

  private toMemoryRelation(row: MemoryRelationRow): MemoryRelation {
    return {
      relationId: row.relation_id,
      workspaceId: row.workspace_id,
      fromMemoryId: row.from_memory_id,
      toMemoryId: row.to_memory_id,
      relationType: row.relation_type as MemoryRelation["relationType"],
      summary: row.summary,
      createdAtMs: row.created_at_ms,
    };
  }

  private toMemoryEntry(row: MemoryEntryRow): MemoryEntry {
    return {
      memoryId: row.memory_id,
      workspaceId: row.workspace_id,
      category: row.category as MemoryCategory,
      knowledgeType:
        (row.knowledge_type as KnowledgePrimaryType) ||
        inferKnowledgePrimaryType(row.category as MemoryCategory),
      ...(row.secondary_type !== null
        ? { secondaryType: row.secondary_type as KnowledgeSecondaryType }
        : {}),
      topics: JSON.parse(row.topics_json || "[]") as string[],
      title: row.title,
      content: row.content,
      ...(row.conditions !== null ? { conditions: row.conditions } : {}),
      evidences: JSON.parse(row.evidences_json || "[]") as MemoryEvidence[],
      originType: (row.origin_type as OriginType) || "extracted",
      trustState: (row.trust_state as TrustState) || "unverified",
      lifecycleState: (row.lifecycle_state as LifecycleState) || "active",
      ...(row.superseded_by_memory_id !== null
        ? { supersededByMemoryId: row.superseded_by_memory_id }
        : {}),
      ...(row.supersedes_memory_id !== null
        ? { supersedesMemoryId: row.supersedes_memory_id }
        : {}),
      ...(row.commitment_json !== null
        ? {
            commitment: JSON.parse(row.commitment_json) as CommitmentMetadata,
          }
        : {}),
      visibility: row.visibility as MemoryVisibility,
      ...(row.space_id !== null ? { spaceId: row.space_id } : {}),
      originChatId: row.origin_chat_id,
      sourceEventIds: JSON.parse(row.source_event_ids_json) as string[],
      entityIds: JSON.parse(row.entity_ids_json) as string[],
      ...(row.status !== null ? { status: row.status } : {}),
      pinned: row.pinned === 1,
      createdAtMs: row.created_at_ms,
      updatedAtMs: row.updated_at_ms,
    };
  }

  // ---- ToolConfirmationStore implementation (Migration 007) ----

  async createConfirmation(record: PendingToolConfirmation): Promise<void> {
    this.db
      .prepare(
        `INSERT INTO pending_tool_confirmations (
          confirmation_id, workspace_id, chat_id, message_id,
          requested_by_actor_id, tool_name, args_json, summary,
          identity, status, expires_at_ms, result_json,
          created_at_ms, updated_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.confirmationId,
        record.workspaceId,
        record.chatId,
        record.messageId ?? null,
        record.requestedByActorId,
        record.toolName,
        JSON.stringify(record.args),
        record.summary,
        record.identity,
        record.status,
        record.expiresAtMs,
        record.resultJson ?? null,
        record.createdAtMs,
        record.updatedAtMs,
      );
  }

  async getConfirmation(
    confirmationId: string,
  ): Promise<PendingToolConfirmation | null> {
    const row = this.db
      .prepare(
        "SELECT * FROM pending_tool_confirmations WHERE confirmation_id = ?",
      )
      .get(confirmationId) as unknown as ToolConfirmationRow | undefined;
    return row ? this.toToolConfirmation(row) : null;
  }

  async updateConfirmation(
    confirmationId: string,
    patch: {
      readonly status: ToolConfirmationStatus;
      readonly messageId?: string;
      readonly resultJson?: string;
      readonly updatedAtMs: number;
    },
  ): Promise<PendingToolConfirmation | null> {
    const existing = await this.getConfirmation(confirmationId);
    if (!existing) return null;

    this.db
      .prepare(
        `UPDATE pending_tool_confirmations
         SET status = ?,
             message_id = COALESCE(?, message_id),
             result_json = COALESCE(?, result_json),
             updated_at_ms = ?
         WHERE confirmation_id = ?`,
      )
      .run(
        patch.status,
        patch.messageId ?? null,
        patch.resultJson ?? null,
        patch.updatedAtMs,
        confirmationId,
      );
    return this.getConfirmation(confirmationId);
  }

  async listConfirmations(limit = 50): Promise<PendingToolConfirmation[]> {
    const rows = this.db
      .prepare(
        `SELECT * FROM pending_tool_confirmations ORDER BY created_at_ms DESC LIMIT ?`,
      )
      .all(limit) as unknown as ToolConfirmationRow[];
    return rows.map((r) => this.toToolConfirmation(r));
  }

  private toToolConfirmation(
    row: ToolConfirmationRow,
  ): PendingToolConfirmation {
    return {
      confirmationId: row.confirmation_id,
      workspaceId: row.workspace_id,
      chatId: row.chat_id,
      ...(row.message_id !== null ? { messageId: row.message_id } : {}),
      requestedByActorId: row.requested_by_actor_id,
      toolName: row.tool_name,
      args: JSON.parse(row.args_json) as Record<string, unknown>,
      summary: row.summary,
      identity: row.identity as ToolIdentityMode,
      status: row.status as ToolConfirmationStatus,
      expiresAtMs: row.expires_at_ms,
      ...(row.result_json !== null ? { resultJson: row.result_json } : {}),
      createdAtMs: row.created_at_ms,
      updatedAtMs: row.updated_at_ms,
    };
  }
}
