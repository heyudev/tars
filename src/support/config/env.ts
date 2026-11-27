import { z } from "zod";

const BooleanEnvSchema = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

export const ZiluEnvSchema = z.object({
  ZILU_FEISHU_DOMAIN: z.enum(["feishu", "lark"]).default("feishu"),
  ZILU_FEISHU_APP_ID: z.string().min(1, "ZILU_FEISHU_APP_ID is required"),
  ZILU_FEISHU_APP_SECRET: z
    .string()
    .min(1, "ZILU_FEISHU_APP_SECRET is required"),
  ZILU_FEISHU_GROUP_ALL_MESSAGES: BooleanEnvSchema.optional(),
  ZILU_FEISHU_STREAMING_CARD: BooleanEnvSchema.optional(),
  ZILU_DATA_DIR: z.string().min(1).default("./data"),
  ZILU_LOG_LEVEL: z
    .enum(["debug", "info", "warn", "error"])
    .default("info"),
});

export interface ZiluRuntimeConfig {
  readonly feishu: {
    readonly domain: "feishu" | "lark";
    readonly appId: string;
    readonly appSecret: string;
    readonly expectGroupAllMessages: boolean;
    readonly enableStreamingCard: boolean;
  };
  readonly dataDir: string;
  readonly logLevel: "debug" | "info" | "warn" | "error";
}

export function loadRuntimeConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ZiluRuntimeConfig {
  const parsed = ZiluEnvSchema.parse(env);
  return {
    feishu: {
      domain: parsed.ZILU_FEISHU_DOMAIN,
      appId: parsed.ZILU_FEISHU_APP_ID,
      appSecret: parsed.ZILU_FEISHU_APP_SECRET,
      expectGroupAllMessages: parsed.ZILU_FEISHU_GROUP_ALL_MESSAGES ?? true,
      enableStreamingCard: parsed.ZILU_FEISHU_STREAMING_CARD ?? true,
    },
    dataDir: parsed.ZILU_DATA_DIR,
    logLevel: parsed.ZILU_LOG_LEVEL,
  };
}

/**
 * Returns a log-safe view of runtime config with secrets redacted.
 */
export function redactConfigForLog(
  config: ZiluRuntimeConfig,
): Record<string, unknown> {
  return {
    feishu: {
      domain: config.feishu.domain,
      appId: config.feishu.appId,
      appSecret: "[REDACTED]",
      expectGroupAllMessages: config.feishu.expectGroupAllMessages,
      enableStreamingCard: config.feishu.enableStreamingCard,
    },
    dataDir: config.dataDir,
    logLevel: config.logLevel,
  };
}
