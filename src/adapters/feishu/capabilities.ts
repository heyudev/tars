import type { ChannelCapabilities } from "../../core/index.js";

export interface FeishuBotInfo {
  readonly openId?: string;
  readonly appName?: string;
}

export interface FeishuCapabilityProbeResult {
  readonly botInfo: FeishuBotInfo;
  readonly capabilities: ChannelCapabilities;
  readonly warnings: readonly string[];
}

export interface FeishuProbeClient {
  getBotInfo(): Promise<FeishuBotInfo>;
  /**
   * Optional probe to check whether the app can read group messages without @-mentions
   * (`im:message.group_msg`). Returning false or throwing a permission error downgrades
   * `capabilities.groupAllMessages` cleanly to false.
   */
  probeGroupAllMessages?(): Promise<boolean>;
}

const PERMISSION_DENIED_ERROR_CODES = new Set([
  99991672, // Missing required application scopes
  99991663, // Token / scope access denied
  230027, // Missing IM scope / bot access
]);

export function isFeishuPermissionDeniedError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const rec = err as Record<string, unknown>;
  const code =
    typeof rec.code === "number"
      ? rec.code
      : typeof (rec.response as Record<string, unknown> | undefined)?.data ===
          "object"
        ? (
            (rec.response as Record<string, unknown>).data as Record<
              string,
              unknown
            >
          )?.code
        : undefined;
  if (typeof code === "number" && PERMISSION_DENIED_ERROR_CODES.has(code)) {
    return true;
  }
  const msg = typeof rec.message === "string" ? rec.message.toLowerCase() : "";
  return (
    msg.includes("im:message.group_msg") ||
    msg.includes("permission denied") ||
    msg.includes("no permission") ||
    msg.includes("missing scope")
  );
}

/**
 * Probes bot identity and runtime capabilities at startup.
 * Degrades cleanly to @-mention & DM mode when `im:message.group_msg` is unavailable.
 */
export async function probeFeishuCapabilities(
  client: FeishuProbeClient,
  options: {
    readonly expectGroupAllMessages: boolean;
    readonly enableStreamingCard: boolean;
  },
): Promise<FeishuCapabilityProbeResult> {
  const warnings: string[] = [];
  let botInfo: FeishuBotInfo = {};

  try {
    botInfo = await client.getBotInfo();
  } catch (err) {
    warnings.push(
      `Failed to query Feishu bot info (/open-apis/bot/v3/info): ${
        err instanceof Error ? err.message : String(err)
      }. Self-message and @-mention detection may be limited.`,
    );
  }

  let groupAllMessages = options.expectGroupAllMessages;
  if (!groupAllMessages) {
    warnings.push(
      "Group all-message perception is disabled by configuration; running in @-mention & DM only mode.",
    );
  } else if (client.probeGroupAllMessages) {
    try {
      const granted = await client.probeGroupAllMessages();
      if (!granted) {
        groupAllMessages = false;
        warnings.push(
          "Feishu scope `im:message.group_msg` is not approved; downgraded to @-mention & DM only mode.",
        );
      }
    } catch (err) {
      if (isFeishuPermissionDeniedError(err)) {
        groupAllMessages = false;
        warnings.push(
          "Feishu scope `im:message.group_msg` denied at startup; downgraded to @-mention & DM only mode.",
        );
      } else {
        warnings.push(
          `Could not verify \`im:message.group_msg\` scope at startup: ${
            err instanceof Error ? err.message : String(err)
          }.`,
        );
      }
    }
  }

  return {
    botInfo,
    capabilities: {
      groupAllMessages,
      threads: true,
      reactions: true,
      interactiveCards: true,
      streamingCard: options.enableStreamingCard,
    },
    warnings,
  };
}
