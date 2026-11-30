import type { Scope } from "../types/primitives.js";

export type ToolRiskLevel = "L1_read" | "L2_write";
export type ToolIdentityMode = "bot" | "user";
export type ToolCategory =
  | "doc"
  | "wiki"
  | "sheets"
  | "base"
  | "whiteboard"
  | "drive"
  | "calendar"
  | "task"
  | "contact";

export interface ToolSpec {
  readonly name: string;
  readonly label: string;
  readonly description: string;
  readonly riskLevel: ToolRiskLevel;
  readonly category: ToolCategory;
  readonly supportsBotIdentity: boolean;
  readonly supportsUserIdentity: boolean;
}

export interface ToolExecutionRequest {
  readonly toolName: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly identity: ToolIdentityMode;
  readonly timeoutMs?: number;
}

export interface ToolExecutionResult {
  readonly ok: boolean;
  readonly toolName: string;
  readonly identityUsed: ToolIdentityMode;
  readonly summary: string;
  readonly data?: unknown;
  readonly textExcerpt?: string;
  readonly error?: string;
  readonly degradedReason?: string;
}

export interface InstalledSkillInfo {
  readonly name: string;
  readonly description: string;
}

export interface ToolGatewayStatus {
  readonly available: boolean;
  readonly binary?: string;
  readonly version?: string;
  readonly reason?: string;
  readonly installedSkills: readonly InstalledSkillInfo[];
}

/**
 * IM-agnostic tool & skill gateway port.
 * Feishu implements this via parameterized `lark-cli` execution without leaking
 * any child-process or Feishu SDK dependencies into `src/core`.
 */
export interface ToolGateway {
  listTools(): readonly ToolSpec[];
  getStatus(): Promise<ToolGatewayStatus>;
  execute(request: ToolExecutionRequest): Promise<ToolExecutionResult>;
}

export type ToolConfirmationStatus =
  | "awaiting"
  | "executed"
  | "cancelled"
  | "expired"
  | "failed";

export interface PendingToolConfirmation {
  readonly confirmationId: string;
  readonly workspaceId: string;
  readonly chatId: string;
  readonly messageId?: string;
  readonly requestedByActorId: string;
  readonly toolName: string;
  readonly args: Readonly<Record<string, unknown>>;
  readonly summary: string;
  readonly identity: ToolIdentityMode;
  readonly status: ToolConfirmationStatus;
  readonly expiresAtMs: number;
  readonly resultJson?: string;
  readonly createdAtMs: number;
  readonly updatedAtMs: number;
}

export interface ToolConfirmationStore {
  createConfirmation(record: PendingToolConfirmation): Promise<void>;
  getConfirmation(
    confirmationId: string,
  ): Promise<PendingToolConfirmation | null>;
  updateConfirmation(
    confirmationId: string,
    patch: {
      readonly status: ToolConfirmationStatus;
      readonly messageId?: string;
      readonly resultJson?: string;
      readonly updatedAtMs: number;
    },
  ): Promise<PendingToolConfirmation | null>;
  listConfirmations(limit?: number): Promise<PendingToolConfirmation[]>;
}

export interface ToolPolicyDecision {
  readonly allowed: boolean;
  readonly requireConfirmation: boolean;
  readonly identity: ToolIdentityMode;
  readonly reason: string;
}

export interface ResolveToolPolicyInput {
  readonly tool: ToolSpec;
  readonly scope: Scope;
  readonly actorId: string;
  readonly isDirectMessage: boolean;
  readonly isWebAdmin?: boolean;
  readonly requestedIdentity?: ToolIdentityMode;
  readonly toolsEnabled: boolean;
  readonly privilegedUserOpenIds: readonly string[];
  readonly autoExecuteL2Tools: readonly string[];
}

/**
 * Deterministic hybrid identity & L2 confirmation policy (Option 3):
 * - Group chats ALWAYS enforce `bot` identity regardless of who invokes Tars (zero private doc leakage).
 * - Only privileged admins in DM or Web Console may use `user` identity.
 * - L2 write tools default to interactive confirmation card unless explicitly allowlisted in `autoExecuteL2Tools`.
 */
export function resolveToolPolicyDecision(
  input: ResolveToolPolicyInput,
): ToolPolicyDecision {
  if (!input.toolsEnabled) {
    return {
      allowed: false,
      requireConfirmation: false,
      identity: "bot",
      reason: "tools_disabled_by_policy",
    };
  }

  const isPrivilegedAdmin =
    Boolean(input.isWebAdmin) ||
    input.privilegedUserOpenIds.includes(input.actorId);

  // HARD SECURITY INVARIANT: Group chats NEVER use personal `--as user` credentials.
  const canUseUserIdentity =
    (input.isDirectMessage || Boolean(input.isWebAdmin)) &&
    isPrivilegedAdmin &&
    input.tool.supportsUserIdentity;

  let identity: ToolIdentityMode = "bot";
  if (canUseUserIdentity) {
    if (input.requestedIdentity === "user") {
      identity = "user";
    } else if (
      input.requestedIdentity === undefined &&
      !input.tool.supportsBotIdentity
    ) {
      identity = "user";
    } else if (input.requestedIdentity === undefined && input.isWebAdmin) {
      identity = "user";
    }
  }

  if (identity === "bot" && !input.tool.supportsBotIdentity) {
    return {
      allowed: false,
      requireConfirmation: false,
      identity: "bot",
      reason: input.isDirectMessage
        ? "tool_requires_privileged_user_identity"
        : "tool_requires_user_identity_disallowed_in_group",
    };
  }

  if (input.tool.riskLevel === "L2_write") {
    const autoAllowed = input.autoExecuteL2Tools.includes(input.tool.name);
    return {
      allowed: true,
      requireConfirmation: !autoAllowed,
      identity,
      reason: autoAllowed
        ? "l2_tool_auto_execute_allowlisted"
        : "l2_tool_requires_human_confirmation",
    };
  }

  return {
    allowed: true,
    requireConfirmation: false,
    identity,
    reason: "l1_read_tool_allowed",
  };
}
