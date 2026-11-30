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
  ZILU_LLM_BASE_URL: z.string().url().optional(),
  ZILU_LLM_API_KEY: z.string().min(1).optional(),
  ZILU_LLM_TRIAGE_MODEL: z.string().min(1).optional(),
  ZILU_LLM_DECISION_MODEL: z.string().min(1).optional(),
  ZILU_POLICY_PATH: z.string().min(1).optional(),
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
  readonly llm?: {
    readonly baseUrl: string;
    readonly apiKey: string;
    readonly triageModel: string;
    readonly decisionModel: string;
  };
  readonly policyPath?: string;
  readonly dataDir: string;
  readonly logLevel: "debug" | "info" | "warn" | "error";
}

export function loadRuntimeConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ZiluRuntimeConfig {
  const parsed = ZiluEnvSchema.parse(env);
  const hasLlm =
    parsed.ZILU_LLM_BASE_URL !== undefined &&
    parsed.ZILU_LLM_API_KEY !== undefined &&
    parsed.ZILU_LLM_TRIAGE_MODEL !== undefined &&
    parsed.ZILU_LLM_DECISION_MODEL !== undefined;

  return {
    feishu: {
      domain: parsed.ZILU_FEISHU_DOMAIN,
      appId: parsed.ZILU_FEISHU_APP_ID,
      appSecret: parsed.ZILU_FEISHU_APP_SECRET,
      expectGroupAllMessages: parsed.ZILU_FEISHU_GROUP_ALL_MESSAGES ?? true,
      enableStreamingCard: parsed.ZILU_FEISHU_STREAMING_CARD ?? true,
    },
    ...(hasLlm
      ? {
          llm: {
            baseUrl: parsed.ZILU_LLM_BASE_URL!,
            apiKey: parsed.ZILU_LLM_API_KEY!,
            triageModel: parsed.ZILU_LLM_TRIAGE_MODEL!,
            decisionModel: parsed.ZILU_LLM_DECISION_MODEL!,
          },
        }
      : {}),
    ...(parsed.ZILU_POLICY_PATH !== undefined
      ? { policyPath: parsed.ZILU_POLICY_PATH }
      : {}),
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
    ...(config.llm !== undefined
      ? {
          llm: {
            baseUrl: config.llm.baseUrl,
            apiKey: "[REDACTED]",
            triageModel: config.llm.triageModel,
            decisionModel: config.llm.decisionModel,
          },
        }
      : {}),
    ...(config.policyPath !== undefined
      ? { policyPath: config.policyPath }
      : {}),
    dataDir: config.dataDir,
    logLevel: config.logLevel,
  };
}
