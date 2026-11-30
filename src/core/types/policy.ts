import { z } from "zod";
import { ActionTypeSchema, ChatRunModeSchema } from "./decision.js";

export const RoleProfileSchema = z.enum([
  "project_followup",
  "tech_support",
  "general_discussion",
  "coordination",
]);
export type RoleProfile = z.infer<typeof RoleProfileSchema>;

export const ReplyModeSchema = z.enum(["quote", "thread"]);
export type ReplyMode = z.infer<typeof ReplyModeSchema>;

export const ProactiveLevelSchema = z.enum(["quiet", "balanced", "proactive"]);
export type ProactiveLevel = z.infer<typeof ProactiveLevelSchema>;

export const MemorySpacePolicySchema = z.object({
  /** Run silent background extraction to capture entities, relations, matters, and knowledge. */
  ambientCollect: z.boolean().default(true),
  /** Shared knowledge spaces this chat is permitted to read cross-chat context from. */
  readableSpaces: z.array(z.string().min(1)).default(["default"]),
  /**
   * Shared knowledge space this chat publishes cross-chat facts into (null = strictly private to this chat).
   */
  publishSpace: z.string().min(1).nullable().default("default"),
  /** Default visibility when storing extracted facts from this chat. */
  defaultVisibility: z.enum(["chat", "shared"]).default("shared"),
});
export type MemorySpacePolicy = z.infer<typeof MemorySpacePolicySchema>;

export const DirectMessagePolicySchema = z.object({
  /** Allow teammates to DM Tars directly without manually listing every personal DM chatId in `chats`. */
  enabled: z.boolean().default(true),
  /** Optional mode override for unlisted DMs (defaults to `defaults.mode`). */
  mode: ChatRunModeSchema.optional(),
  /** Capture private per-DM memories (hard-locked to `visibility: "chat"`, never published to shared spaces). */
  ambientCollect: z.boolean().default(true),
  /** Shared team spaces a teammate can read from inside their DM with Tars. */
  readableSpaces: z.array(z.string().min(1)).default(["default"]),
});
export type DirectMessagePolicy = z.infer<typeof DirectMessagePolicySchema>;

export const ToolsPolicySchema = z.object({
  /** Whether external IM skill tools (e.g. lark-cli docs/sheets/base/whiteboard) are enabled. */
  enabled: z.boolean().default(true),
  /** Automatically fetch Feishu Doc/Wiki links mentioned in messages (strictly respecting bot/user boundary). */
  autoFetchFeishuLinks: z.boolean().default(true),
  /**
   * Hybrid identity (Option 3): open_ids allowed to use `--as user` identity strictly in DM or Web Console.
   * Group chats ALWAYS enforce `--as bot` regardless of this list.
   */
  privilegedUserOpenIds: z.array(z.string().min(1)).default([]),
  /** L2 write tool names explicitly allowlisted to execute without interactive card confirmation. */
  autoExecuteL2Tools: z.array(z.string().min(1)).default([]),
  /** Expiry TTL for L2 tool confirmation cards in milliseconds (default 15 minutes). */
  confirmationTtlMs: z.number().int().min(30_000).default(900_000),
});
export type ToolsPolicy = z.infer<typeof ToolsPolicySchema>;

export const OnboardingCardTargetSchema = z.enum(["none", "dm_inviter", "chat"]);
export type OnboardingCardTarget = z.infer<typeof OnboardingCardTargetSchema>;

export const OnJoinPolicySchema = z.object({
  /** Silently fetch recent chat history into local event store when bot joins an enabled chat. */
  backfillHistory: z.boolean().default(true),
  /** Max number of recent messages to pull on join (1..200, default 150). */
  historyLimit: z.number().int().min(1).max(200).default(150),
  /** Lookback window in hours for join history backfill (default 168h = 7 days). */
  historyLookbackHours: z.number().int().min(1).max(720).default(168),
  /**
   * Where to send the compact onboarding card offering an opt-in "summarize history" button:
   * - "chat" (default): post a compact card directly in the group so any member can click it
   * - "dm_inviter": DM only the teammate who added the bot
   * - "none": stay completely silent (backfill context only)
   */
  onboardingCard: OnboardingCardTargetSchema.default("chat"),
});
export type OnJoinPolicy = z.infer<typeof OnJoinPolicySchema>;

export const QuietHoursSchema = z.object({
  /** IANA timezone or fixed UTC offset label (currently evaluated in UTC if unsupported). */
  timezone: z.string().min(1).default("Asia/Shanghai"),
  /** Inclusive start hour (0-23). */
  startHour: z.number().int().min(0).max(23),
  /** Exclusive end hour (0-23). Supports wrap-around across midnight (e.g. 22 -> 8). */
  endHour: z.number().int().min(0).max(23),
});
export type QuietHours = z.infer<typeof QuietHoursSchema>;

export const DebouncePolicySchema = z.object({
  /** Wait duration after the last message in a thread before evaluating. */
  silenceWindowMs: z.number().int().min(1_000).default(15_000),
  /** Upper bound from first unevaluated message to force evaluation during heated chat. */
  maxWaitMs: z.number().int().min(5_000).default(90_000),
});
export type DebouncePolicy = z.infer<typeof DebouncePolicySchema>;

export const RateLimitPolicySchema = z.object({
  threadCooldownMs: z.number().int().min(0).default(180_000),
  maxProactivePerChatPerDay: z.number().int().min(0).default(20),
  dailyTokenBudget: z.number().int().min(0).default(200_000),
});
export type RateLimitPolicy = z.infer<typeof RateLimitPolicySchema>;

export const StaticMemberSchema = z.object({
  id: z.string().min(1).optional(),
  name: z.string().min(1),
  role: z.string().min(1),
  responsibilities: z.string().optional(),
});

export const StaticDocSchema = z.object({
  title: z.string().min(1),
  summary: z.string().min(1),
  url: z.string().url().optional(),
});

export const StaticContextSchema = z.object({
  summary: z.string().optional(),
  members: z.array(StaticMemberSchema).default([]),
  docs: z.array(StaticDocSchema).default([]),
});
export type StaticContext = z.infer<typeof StaticContextSchema>;

export const PolicyDefaultsSchema = z.object({
  mode: ChatRunModeSchema.default("dry_run"),
  /**
   * When true, any group chat Tars is invited to automatically runs under `defaults`
   * without needing manual entry in `chats` (individual groups can still be blocked with `enabled: false`).
   */
  allowUnlistedGroups: z.boolean().default(false),
  /** "quote" replies in main chat with quote (continuing existing threads); "thread" always creates/uses threads. */
  replyMode: ReplyModeSchema.default("quote"),
  /** Controls how proactively Tars offers suggestions on related & tangential observations. */
  proactiveLevel: ProactiveLevelSchema.default("balanced"),
  onJoin: OnJoinPolicySchema.default({}),
  memorySpaces: MemorySpacePolicySchema.default({}),
  directMessages: DirectMessagePolicySchema.default({}),
  tools: ToolsPolicySchema.default({}),
  quietHours: QuietHoursSchema.nullable().default(null),
  debounce: DebouncePolicySchema.default({}),
  rateLimits: RateLimitPolicySchema.default({}),
  highPriorityKeywords: z.array(z.string().min(1)).default([]),
  allowedActionTypes: z
    .array(ActionTypeSchema)
    .default(["reply_in_thread", "post_in_chat"]),
  /** L2 actions require human confirmation unless explicitly allowlisted here. */
  autoExecuteL2Types: z.array(ActionTypeSchema).default([]),
});
export type PolicyDefaults = z.infer<typeof PolicyDefaultsSchema>;

export const ChatPolicyOverrideSchema = z.object({
  name: z.string().min(1).optional(),
  enabled: z.boolean().default(true),
  mode: ChatRunModeSchema.optional(),
  replyMode: ReplyModeSchema.optional(),
  proactiveLevel: ProactiveLevelSchema.optional(),
  onJoin: OnJoinPolicySchema.partial().optional(),
  memorySpaces: MemorySpacePolicySchema.partial().optional(),
  tools: ToolsPolicySchema.partial().optional(),
  profiles: z
    .array(RoleProfileSchema)
    .default(["general_discussion", "project_followup", "tech_support"]),
  quietHours: QuietHoursSchema.nullable().optional(),
  debounce: DebouncePolicySchema.partial().optional(),
  rateLimits: RateLimitPolicySchema.partial().optional(),
  highPriorityKeywords: z.array(z.string().min(1)).optional(),
  allowedActionTypes: z.array(ActionTypeSchema).optional(),
  autoExecuteL2Types: z.array(ActionTypeSchema).optional(),
  staticContext: StaticContextSchema.optional(),
});
export type ChatPolicyOverride = z.infer<typeof ChatPolicyOverrideSchema>;

export const PolicyConfigSchema = z.object({
  version: z.string().min(1).default("1"),
  defaults: PolicyDefaultsSchema.default({}),
  chats: z.record(z.string(), ChatPolicyOverrideSchema).default({}),
});
export type PolicyConfig = z.infer<typeof PolicyConfigSchema>;

export interface EffectiveChatPolicy {
  readonly chatId: string;
  readonly name?: string;
  readonly enabled: boolean;
  readonly mode: PolicyDefaults["mode"];
  readonly replyMode: ReplyMode;
  readonly proactiveLevel: ProactiveLevel;
  readonly onJoin: OnJoinPolicy;
  readonly memorySpaces: MemorySpacePolicy;
  readonly tools: ToolsPolicy;
  readonly profiles: readonly RoleProfile[];
  readonly quietHours: QuietHours | null;
  readonly debounce: DebouncePolicy;
  readonly rateLimits: RateLimitPolicy;
  readonly highPriorityKeywords: readonly string[];
  readonly allowedActionTypes: readonly z.infer<typeof ActionTypeSchema>[];
  readonly autoExecuteL2Types: readonly z.infer<typeof ActionTypeSchema>[];
  readonly staticContext?: StaticContext;
}

/**
 * Resolves the effective deterministic policy for a given chatId.
 * - Group chats not listed in `policy.chats` are disabled by default (allowlist model).
 * - Direct messages (1:1 p2p) follow `policy.defaults.directMessages` when unlisted, AND
 *   ALWAYS hard-lock `memorySpaces.publishSpace = null` + `defaultVisibility = "chat"` so
 *   personal DM knowledge can NEVER leak into team shared spaces.
 */
export function resolveEffectiveChatPolicy(
  policy: PolicyConfig,
  chatId: string,
  options?: { readonly isDirectMessage?: boolean },
): EffectiveChatPolicy {
  const isDm = Boolean(options?.isDirectMessage);
  const override = policy.chats[chatId];
  if (!override) {
    if (isDm && policy.defaults.directMessages.enabled) {
      const dm = policy.defaults.directMessages;
      return {
        chatId,
        enabled: true,
        mode: dm.mode ?? policy.defaults.mode,
        replyMode: policy.defaults.replyMode,
        proactiveLevel: policy.defaults.proactiveLevel,
        onJoin: policy.defaults.onJoin,
        memorySpaces: {
          ambientCollect: dm.ambientCollect,
          readableSpaces: dm.readableSpaces,
          publishSpace: null,
          defaultVisibility: "chat",
        },
        tools: policy.defaults.tools,
        profiles: ["general_discussion", "project_followup", "tech_support"],
        quietHours: policy.defaults.quietHours,
        debounce: policy.defaults.debounce,
        rateLimits: policy.defaults.rateLimits,
        highPriorityKeywords: policy.defaults.highPriorityKeywords,
        allowedActionTypes: policy.defaults.allowedActionTypes,
        autoExecuteL2Types: policy.defaults.autoExecuteL2Types,
      };
    }

    if (!isDm && policy.defaults.allowUnlistedGroups) {
      return {
        chatId,
        enabled: true,
        mode: policy.defaults.mode,
        replyMode: policy.defaults.replyMode,
        proactiveLevel: policy.defaults.proactiveLevel,
        onJoin: policy.defaults.onJoin,
        memorySpaces: policy.defaults.memorySpaces,
        tools: policy.defaults.tools,
        profiles: ["general_discussion", "project_followup", "tech_support"],
        quietHours: policy.defaults.quietHours,
        debounce: policy.defaults.debounce,
        rateLimits: policy.defaults.rateLimits,
        highPriorityKeywords: policy.defaults.highPriorityKeywords,
        allowedActionTypes: policy.defaults.allowedActionTypes,
        autoExecuteL2Types: policy.defaults.autoExecuteL2Types,
      };
    }

    return {
      chatId,
      enabled: false,
      mode: "off",
      replyMode: policy.defaults.replyMode,
      proactiveLevel: policy.defaults.proactiveLevel,
      onJoin: policy.defaults.onJoin,
      memorySpaces: isDm
        ? {
            ...policy.defaults.memorySpaces,
            publishSpace: null,
            defaultVisibility: "chat",
          }
        : policy.defaults.memorySpaces,
      tools: policy.defaults.tools,
      profiles: [],
      quietHours: policy.defaults.quietHours,
      debounce: policy.defaults.debounce,
      rateLimits: policy.defaults.rateLimits,
      highPriorityKeywords: policy.defaults.highPriorityKeywords,
      allowedActionTypes: policy.defaults.allowedActionTypes,
      autoExecuteL2Types: policy.defaults.autoExecuteL2Types,
    };
  }

  const silenceWindowMs =
    override.debounce?.silenceWindowMs ??
    policy.defaults.debounce.silenceWindowMs;
  const maxWaitMs = Math.max(
    silenceWindowMs,
    override.debounce?.maxWaitMs ?? policy.defaults.debounce.maxWaitMs,
  );

  const resolvedPublishSpace = isDm
    ? null
    : override.memorySpaces?.publishSpace !== undefined
      ? override.memorySpaces.publishSpace
      : policy.defaults.memorySpaces.publishSpace;
  const resolvedDefaultVisibility = isDm
    ? ("chat" as const)
    : (override.memorySpaces?.defaultVisibility ??
      policy.defaults.memorySpaces.defaultVisibility);

  return {
    chatId,
    ...(override.name !== undefined ? { name: override.name } : {}),
    enabled: override.enabled,
    mode: override.mode ?? policy.defaults.mode,
    replyMode: override.replyMode ?? policy.defaults.replyMode,
    proactiveLevel:
      override.proactiveLevel ?? policy.defaults.proactiveLevel,
    onJoin: {
      backfillHistory:
        override.onJoin?.backfillHistory ??
        policy.defaults.onJoin.backfillHistory,
      historyLimit:
        override.onJoin?.historyLimit ?? policy.defaults.onJoin.historyLimit,
      historyLookbackHours:
        override.onJoin?.historyLookbackHours ??
        policy.defaults.onJoin.historyLookbackHours,
      onboardingCard:
        override.onJoin?.onboardingCard ??
        policy.defaults.onJoin.onboardingCard,
    },
    memorySpaces: {
      ambientCollect:
        override.memorySpaces?.ambientCollect ??
        policy.defaults.memorySpaces.ambientCollect,
      readableSpaces:
        override.memorySpaces?.readableSpaces ??
        policy.defaults.memorySpaces.readableSpaces,
      publishSpace: resolvedPublishSpace,
      defaultVisibility: resolvedDefaultVisibility,
    },
    tools: {
      enabled: override.tools?.enabled ?? policy.defaults.tools.enabled,
      autoFetchFeishuLinks:
        override.tools?.autoFetchFeishuLinks ??
        policy.defaults.tools.autoFetchFeishuLinks,
      privilegedUserOpenIds:
        override.tools?.privilegedUserOpenIds ??
        policy.defaults.tools.privilegedUserOpenIds,
      autoExecuteL2Tools:
        override.tools?.autoExecuteL2Tools ??
        policy.defaults.tools.autoExecuteL2Tools,
      confirmationTtlMs:
        override.tools?.confirmationTtlMs ??
        policy.defaults.tools.confirmationTtlMs,
    },
    profiles: override.profiles,
    quietHours:
      override.quietHours !== undefined
        ? override.quietHours
        : policy.defaults.quietHours,
    debounce: { silenceWindowMs, maxWaitMs },
    rateLimits: {
      threadCooldownMs:
        override.rateLimits?.threadCooldownMs ??
        policy.defaults.rateLimits.threadCooldownMs,
      maxProactivePerChatPerDay:
        override.rateLimits?.maxProactivePerChatPerDay ??
        policy.defaults.rateLimits.maxProactivePerChatPerDay,
      dailyTokenBudget:
        override.rateLimits?.dailyTokenBudget ??
        policy.defaults.rateLimits.dailyTokenBudget,
    },
    highPriorityKeywords:
      override.highPriorityKeywords ?? policy.defaults.highPriorityKeywords,
    allowedActionTypes:
      override.allowedActionTypes ?? policy.defaults.allowedActionTypes,
    autoExecuteL2Types:
      override.autoExecuteL2Types ?? policy.defaults.autoExecuteL2Types,
    ...(override.staticContext !== undefined
      ? { staticContext: override.staticContext }
      : {}),
  };
}

/**
 * Evaluates whether `nowMs` falls within configured quiet hours.
 */
export function isWithinQuietHours(
  quietHours: QuietHours | null,
  nowMs: number,
): boolean {
  if (!quietHours) return false;
  let hour: number;
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone: quietHours.timezone,
      hour: "numeric",
      hour12: false,
    }).format(new Date(nowMs));
    hour = Number(formatted) % 24;
  } catch {
    hour = new Date(nowMs).getUTCHours();
  }

  const { startHour, endHour } = quietHours;
  if (startHour === endHour) return false;
  if (startHour < endHour) {
    return hour >= startHour && hour < endHour;
  }
  // Wraps across midnight, e.g. 22:00 -> 08:00.
  return hour >= startHour || hour < endHour;
}
