import type {
  CommitmentMetadata,
  EntityKind,
  GraphEntity,
  GraphRelation,
  KnowledgeBundle,
  KnowledgePrimaryType,
  KnowledgeSecondaryType,
  LifecycleState,
  MemoryCategory,
  MemoryCorrectionRecord,
  MemoryEntry,
  MemoryEvidence,
  MemoryGraphContext,
  MemoryRelation,
  MemoryVisibility,
  OriginType,
  RelationType,
  TrustState,
} from "../types/memory.js";

export interface UpsertEntityInput {
  readonly entityId?: string;
  readonly workspaceId: string;
  readonly kind: EntityKind;
  readonly canonicalName: string;
  readonly aliases?: readonly string[];
  readonly summary: string;
  readonly status?: string;
  readonly visibility: MemoryVisibility;
  readonly spaceId?: string;
  readonly originChatId: string;
  readonly confidence: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly nowMs: number;
}

export interface UpsertRelationInput {
  readonly relationId?: string;
  readonly workspaceId: string;
  readonly fromEntityId: string;
  readonly toEntityId: string;
  readonly relationType: RelationType;
  readonly summary: string;
  readonly visibility: MemoryVisibility;
  readonly spaceId?: string;
  readonly originChatId: string;
  readonly evidenceEventId?: string;
  readonly confidence: number;
  readonly nowMs: number;
}

export interface CreateMemoryInput {
  readonly memoryId?: string;
  readonly workspaceId: string;
  readonly category: MemoryCategory;
  readonly knowledgeType?: KnowledgePrimaryType;
  readonly secondaryType?: KnowledgeSecondaryType;
  readonly topics?: readonly string[];
  readonly title: string;
  readonly content: string;
  readonly conditions?: string;
  readonly evidences?: readonly MemoryEvidence[];
  readonly originType?: OriginType;
  readonly trustState?: TrustState;
  readonly lifecycleState?: LifecycleState;
  readonly supersedesMemoryId?: string;
  readonly commitment?: CommitmentMetadata;
  readonly visibility: MemoryVisibility;
  readonly spaceId?: string;
  readonly originChatId: string;
  readonly sourceEventIds: readonly string[];
  readonly entityIds: readonly string[];
  readonly status?: string;
  readonly pinned?: boolean;
  readonly nowMs: number;
}

export interface MemoryGraphStore {
  upsertEntity(input: UpsertEntityInput): Promise<GraphEntity>;
  updateEntity(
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
  ): Promise<GraphEntity | null>;
  deleteEntity(entityId: string): Promise<boolean>;

  upsertRelation(input: UpsertRelationInput): Promise<GraphRelation>;
  deleteRelation(relationId: string): Promise<boolean>;

  upsertMemory(input: CreateMemoryInput): Promise<MemoryEntry>;
  /**
   * Creates a new active version of a knowledge unit, marks `oldMemoryId` as
   * `lifecycleState = "superseded"`, and adds a rigid `supersedes` edge.
   */
  supersedeMemory(
    oldMemoryId: string,
    nextInput: CreateMemoryInput,
  ): Promise<{ readonly next: MemoryEntry; readonly previous: MemoryEntry } | null>;
  /**
   * Marks two competing knowledge units as `trustState = "disputed"` and links
   * them via a `conflicts_with` memory relation without silently picking a winner.
   */
  markMemoryConflict(input: {
    readonly workspaceId: string;
    readonly memoryIdA: string;
    readonly memoryIdB: string;
    readonly summary: string;
    readonly nowMs: number;
  }): Promise<MemoryRelation>;
  getMemory(memoryId: string): Promise<MemoryEntry | null>;
  findActiveMemoryByTitle(input: {
    readonly workspaceId: string;
    readonly title: string;
    readonly chatId: string;
    readonly readableSpaces: readonly string[];
  }): Promise<MemoryEntry | null>;
  updateMemory(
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
  ): Promise<MemoryEntry | null>;
  deleteMemory(memoryId: string): Promise<boolean>;

  recordCorrection(
    record: Omit<MemoryCorrectionRecord, "correctionId"> & {
      readonly correctionId?: string;
    },
  ): Promise<MemoryCorrectionRecord>;
  listCorrections(limit?: number): Promise<MemoryCorrectionRecord[]>;

  /**
   * Legacy-compatible chat context query (delegates to unified permission rules).
   */
  queryContextForChat(input: {
    readonly workspaceId: string;
    readonly chatId: string;
    readonly readableSpaces: readonly string[];
    readonly keywords?: readonly string[];
    readonly entityLimit?: number;
    readonly memoryLimit?: number;
  }): Promise<MemoryGraphContext>;

  /**
   * Unified retrieval contract ("Knowledge Bundle"):
   * - Enforces evidence-level source permission inheritance (gracefully strips unauthorized evidences;
   *   hides the entire item if zero authorized evidences remain)
   * - Surfaces `supersedes` / `conflicts_with` subgraph edges & active conflict alerts
   * - Aggregates member profiles dynamically from facts & commitments
   * - Attaches explicit source coverage / blind-spot metadata
   */
  queryKnowledgeBundleForChat(input: {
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
  }): Promise<KnowledgeBundle>;

  /**
   * Full or filtered graph snapshot for the Web visualization & Markdown export.
   */
  getGraphSnapshot(options?: {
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
  }): Promise<MemoryGraphContext>;
}
