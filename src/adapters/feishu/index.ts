import type { ChannelCapabilities } from "../../core/index.js";

export type FeishuDomain = "feishu" | "lark";

export interface FeishuAdapterConfig {
  readonly domain: FeishuDomain;
  readonly appId: string;
  readonly appSecret: string;
  readonly enableStreamingCard?: boolean;
}

/**
 * Baseline capabilities declared by the Feishu / Lark enterprise self-built app adapter.
 * Runtime capability probing (M1) will downgrade `groupAllMessages` to false if
 * `im:message.group_msg` has not been approved by the workspace administrator.
 */
export const FEISHU_BASELINE_CAPABILITIES: ChannelCapabilities = {
  groupAllMessages: true,
  threads: true,
  reactions: true,
  interactiveCards: true,
  streamingCard: true,
};
