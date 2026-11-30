import { z } from "zod";
import { ItemStateSchema } from "./decision.js";

export const EntityKindSchema = z.enum([
  "person",
  "matter",
  "decision",
  "knowledge",
  "system",
  "chat",
]);
export type EntityKind = z.infer<typeof EntityKindSchema>;

export const RelationTypeSchema = z.enum([
  "owns",
  "mentions",
  "depends_on",
  "blocks",
  "conflicts_with",
  "supersedes",
  "explains",
  "relates_to",
  "decided_in",
  "participates_in",
]);
export type RelationType = z.infer<typeof RelationTypeSchema>;

/** Legacy-compatible display category alongside MECE primary knowledge classification. */
export const MemoryCategorySchema = z.enum([
  "person",
  "matter",
  "decision",
  "knowledge",
  "signal",
]);
export type MemoryCategory = z.infer<typeof MemoryCategorySchema>;

/** MECE 3-way primary knowledge classification (What / Why / How). */
export const KnowledgePrimaryTypeSchema = z.enum([
  "know_what",
  "know_why",
  "know_how",
]);
export type KnowledgePrimaryType = z.infer<typeof KnowledgePrimaryTypeSchema>;

/** Optional level-2 refinement under Know-what / Know-why / Know-how (nullable; no catch-all bucket). */
export const KnowledgeSecondaryTypeSchema = z.enum([
  "concept_definition",
  "rule_policy",
  "fact_status",
  "decision_commitment",
  "principle",
  "mechanism",
  "root_cause",
  "pattern",
  "strategy",
  "workflow_sop",
  "skill",
  "lesson_learned",
]);
export type KnowledgeSecondaryType = z.infer<
  typeof KnowledgeSecondaryTypeSchema
>;

/** Decoupled truth/verification dimension ("is it trustworthy?"). */
export const TrustStateSchema = z.enum(["verified", "unverified", "disputed"]);
export type TrustState = z.infer<typeof TrustStateSchema>;

/** Decoupled usability/lifecycle dimension ("is it currently active?"). */
export const LifecycleStateSchema = z.enum([
  "active",
  "needs_review",
  "superseded",
  "archived",
]);
export type LifecycleState = z.infer<typeof LifecycleStateSchema>;

/** Controlled provenance dimension distinguishing source extraction, inference, and manual entry. */
export const OriginTypeSchema = z.enum(["extracted", "inferred", "manual"]);
export type OriginType = z.infer<typeof OriginTypeSchema>;

export const FulfillmentStatusSchema = z.enum([
  "open",
  "fulfilled",
  "overdue",
  "cancelled",
  "unconfirmed",
]);
export type FulfillmentStatus = z.infer<typeof FulfillmentStatusSchema>;

export const MemoryVisibilitySchema = z.enum(["chat", "shared"]);
export type MemoryVisibility = z.infer<typeof MemoryVisibilitySchema>;

export interface MemoryEvidence {
  readonly eventId: string;
  readonly chatId: string;
  readonly visibility: MemoryVisibility;
  readonly spaceId?: string;
  readonly quote: string;
  readonly authorId: string;
  readonly occurredAtMs: number;
}

export interface CommitmentMetadata {
  readonly ownerId?: string;
  readonly ownerName?: string;
  readonly committedAtMs?: number;
  readonly dueAtMs?: number;
  readonly fulfilledAtMs?: number;
  readonly fulfillmentStatus: FulfillmentStatus;
}

export interface GraphEntity {
  readonly entityId: string;
  readonly workspaceId: string;
  readonly kind: EntityKind;
  readonly canonicalName: string;
  readonly aliases: readonly string[];
  readonly summary: string;
  readonly status?: string;
  readonly visibility: MemoryVisibility;
  readonly spaceId?: string;
  readonly originChatId: string;
  readonly confidence: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface GraphRelation {
  readonly relationId: string;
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
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface MemoryRelation {
  readonly relationId: string;
  readonly workspaceId: string;
  readonly fromMemoryId: string;
  readonly toMemoryId: string;
  readonly relationType: "supersedes" | "conflicts_with" | "explains" | "depends_on";
  readonly summary: string;
  readonly createdAtMs: number;
}

export interface MemoryEntry {
  readonly memoryId: string;
  readonly workspaceId: string;
  readonly category: MemoryCategory;
  readonly knowledgeType: KnowledgePrimaryType;
  readonly secondaryType?: KnowledgeSecondaryType;
  readonly topics: readonly string[];
  readonly title: string;
  readonly content: string;
  readonly conditions?: string;
  readonly evidences: readonly MemoryEvidence[];
  readonly originType: OriginType;
  readonly trustState: TrustState;
  readonly lifecycleState: LifecycleState;
  readonly supersededByMemoryId?: string;
  readonly supersedesMemoryId?: string;
  readonly commitment?: CommitmentMetadata;
  readonly visibility: MemoryVisibility;
  readonly spaceId?: string;
  readonly originChatId: string;
  readonly sourceEventIds: readonly string[];
  readonly entityIds: readonly string[];
  readonly status?: string;
  readonly pinned: boolean;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface MemoryGraphContext {
  readonly entities: readonly GraphEntity[];
  readonly relations: readonly GraphRelation[];
  readonly memories: readonly MemoryEntry[];
  readonly memoryRelations?: readonly MemoryRelation[];
}

export interface MemberProfileSummary {
  readonly entityId: string;
  readonly displayName: string;
  readonly aliases: readonly string[];
  readonly activeChats: readonly string[];
  readonly topTopics: readonly string[];
  readonly ownedMatters: readonly string[];
  readonly contributedKnowledgeCount: number;
  readonly commitments: {
    readonly open: number;
    readonly fulfilled: number;
    readonly overdue: number;
  };
}

export interface KnowledgeConflictAlert {
  readonly memoryIdA: string;
  readonly titleA: string;
  readonly memoryIdB: string;
  readonly titleB: string;
  readonly summary: string;
}

export interface KnowledgeBundleMeta {
  readonly snapshotAtMs: number;
  readonly viewerChatId: string;
  readonly visibleSpaces: readonly string[];
  readonly activeConflicts: readonly KnowledgeConflictAlert[];
  readonly coverageLedger: {
    readonly enabledChats: ReadonlyArray<{
      readonly chatId: string;
      readonly name: string;
      readonly mode: string;
    }>;
    readonly readableSpaces: readonly string[];
    readonly blindSpotNotice: string;
  };
}

/**
 * Unified retrieval contract across all scenarios:
 * permission-filtered knowledge items + relation subgraph + member profiles +
 * explicit conflict & coverage blind-spot metadata.
 */
export interface KnowledgeBundle {
  readonly entities: readonly GraphEntity[];
  readonly relations: readonly GraphRelation[];
  readonly items: readonly MemoryEntry[];
  readonly memoryRelations: readonly MemoryRelation[];
  readonly memberProfiles: readonly MemberProfileSummary[];
  readonly meta: KnowledgeBundleMeta;
}

export interface MemoryCorrectionRecord {
  readonly correctionId: string;
  readonly targetKind: "memory" | "entity";
  readonly targetId: string;
  readonly action: "edit" | "verify" | "supersede" | "dispute" | "delete" | "pin";
  readonly beforeJson?: string;
  readonly afterJson?: string;
  readonly reason?: string;
  readonly recordedAtMs: number;
}

export const ExtractedEntitySchema = z.object({
  kind: EntityKindSchema,
  name: z.string().min(1).max(120),
  aliases: z.array(z.string().min(1).max(120)).default([]),
  summary: z.string().min(1).max(400),
  status: ItemStateSchema.or(z.string().min(1).max(40)).nullable().default(null),
  scopeHint: MemoryVisibilitySchema.default("shared"),
  confidence: z.number().min(0).max(1).default(0.8),
});

export const ExtractedRelationSchema = z.object({
  fromName: z.string().min(1).max(120),
  toName: z.string().min(1).max(120),
  relationType: RelationTypeSchema,
  summary: z.string().min(1).max(300),
  confidence: z.number().min(0).max(1).default(0.8),
});

export const ExtractedMemorySchema = z.object({
  knowledgeType: KnowledgePrimaryTypeSchema.default("know_what"),
  secondaryType: KnowledgeSecondaryTypeSchema.nullable().default(null),
  category: MemoryCategorySchema.default("knowledge"),
  topics: z.array(z.string().min(1).max(60)).max(6).default([]),
  title: z.string().min(1).max(160),
  content: z.string().min(1).max(800),
  conditions: z.string().max(300).nullable().default(null),
  /** Verbatim quote from the chat transcript grounding this knowledge unit (required to prevent hallucination). */
  evidenceQuote: z.string().min(1).max(400),
  originType: OriginTypeSchema.default("extracted"),
  /**
   * Write mode against existing memory:
   * - "new": fresh knowledge unit
   * - "reinforce": synonymous confirmation/addition (appends evidence without duplicating)
   * - "supersede": substantive change replacing an older version (links supersedes edge)
   * - "dispute": unresolved contradiction against an existing active unit (marks both disputed)
   */
  updateMode: z.enum(["new", "reinforce", "supersede", "dispute"]).default("new"),
  targetMemoryTitle: z.string().min(1).max(160).nullable().default(null),
  entityNames: z.array(z.string().min(1).max(120)).default([]),
  status: ItemStateSchema.or(z.string().min(1).max(40)).nullable().default(null),
  dueDateIso: z.string().max(40).nullable().default(null),
  ownerName: z.string().max(80).nullable().default(null),
  scopeHint: MemoryVisibilitySchema.default("shared"),
});

export const AmbientExtractionOutputSchema = z.object({
  entities: z.array(ExtractedEntitySchema).max(10).default([]),
  relations: z.array(ExtractedRelationSchema).max(12).default([]),
  memories: z.array(ExtractedMemorySchema).max(6).default([]),
});
export type AmbientExtractionOutput = z.infer<
  typeof AmbientExtractionOutputSchema
>;

/**
 * Normalizes an entity or memory title for deterministic cross-chat canonical matching.
 */
export function normalizeEntityKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[\s\-_]+/g, " ");
}

/**
 * Derives a default MECE primary knowledge type from legacy memory categories when omitted.
 */
export function inferKnowledgePrimaryType(
  category: MemoryCategory,
): KnowledgePrimaryType {
  switch (category) {
    case "knowledge":
      return "know_how";
    case "decision":
    case "matter":
    case "person":
    case "signal":
    default:
      return "know_what";
  }
}
