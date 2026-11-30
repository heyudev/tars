import { z } from "zod";

const BooleanEnvSchema = z
  .enum(["true", "false", "1", "0"])
  .transform((v) => v === "true" || v === "1");

export const TarsEnvSchema = z.object({
  TARS_FEISHU_DOMAIN: z.enum(["feishu", "lark"]).default("feishu"),
  TARS_FEISHU_APP_ID: z.string().min(1, "TARS_FEISHU_APP_ID is required"),
  TARS_FEISHU_APP_SECRET: z
    .string()
    .min(1, "TARS_FEISHU_APP_SECRET is required"),
  TARS_FEISHU_GROUP_ALL_MESSAGES: BooleanEnvSchema.optional(),
  TARS_FEISHU_STREAMING_CARD: BooleanEnvSchema.optional(),
  TARS_LLM_BASE_URL: z.string().url().optional(),
  TARS_LLM_API_KEY: z.string().min(1).optional(),
  TARS_LLM_TRIAGE_MODEL: z.string().min(1).optional(),
  TARS_LLM_DECISION_MODEL: z.string().min(1).optional(),
  TARS_LLM_REASONING_EFFORT: z
    .enum(["none", "minimal", "low", "medium", "high"])
    .optional(),
  TARS_POLICY_PATH: z.string().min(1).optional(),
  TARS_DATA_DIR: z.string().min(1).default("./data"),
  TARS_LOG_LEVEL: z
    .enum(["debug", "info", "warn", "error"])
    .default("info"),
  TARS_WEB_ENABLED: BooleanEnvSchema.optional(),
  TARS_WEB_HOST: z.string().min(1).default("127.0.0.1"),
  TARS_WEB_PORT: z.coerce.number().int().min(0).max(65535).default(3800),
  TARS_WEB_TOKEN: z.string().min(1).optional(),
  TARS_WEB_INCLUDE_DM: BooleanEnvSchema.optional(),
  TARS_LARK_CLI_ENABLED: BooleanEnvSchema.optional(),
  TARS_LARK_CLI_BIN: z.string().min(1).default("lark-cli"),
});

export interface TarsRuntimeConfig {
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
    readonly reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high";
  };
  readonly web: {
    readonly enabled: boolean;
    readonly host: string;
    readonly port: number;
    readonly authToken?: string;
    readonly includeDmInConsole: boolean;
  };
  readonly larkCli: {
    readonly enabled: boolean;
    readonly binary: string;
  };
  readonly policyPath?: string;
  readonly dataDir: string;
  readonly logLevel: "debug" | "info" | "warn" | "error";
}

export function loadRuntimeConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): TarsRuntimeConfig {
  const parsed = TarsEnvSchema.parse(env);
  const hasLlm =
    parsed.TARS_LLM_BASE_URL !== undefined &&
    parsed.TARS_LLM_API_KEY !== undefined &&
    parsed.TARS_LLM_TRIAGE_MODEL !== undefined &&
    parsed.TARS_LLM_DECISION_MODEL !== undefined;

  return {
    feishu: {
      domain: parsed.TARS_FEISHU_DOMAIN,
      appId: parsed.TARS_FEISHU_APP_ID,
      appSecret: parsed.TARS_FEISHU_APP_SECRET,
      expectGroupAllMessages: parsed.TARS_FEISHU_GROUP_ALL_MESSAGES ?? true,
      enableStreamingCard: parsed.TARS_FEISHU_STREAMING_CARD ?? true,
    },
    ...(hasLlm
      ? {
          llm: {
            baseUrl: parsed.TARS_LLM_BASE_URL!,
            apiKey: parsed.TARS_LLM_API_KEY!,
            triageModel: parsed.TARS_LLM_TRIAGE_MODEL!,
            decisionModel: parsed.TARS_LLM_DECISION_MODEL!,
            ...(parsed.TARS_LLM_REASONING_EFFORT !== undefined
              ? { reasoningEffort: parsed.TARS_LLM_REASONING_EFFORT }
              : {}),
          },
        }
      : {}),
    ...(parsed.TARS_POLICY_PATH !== undefined
      ? { policyPath: parsed.TARS_POLICY_PATH }
      : {}),
    web: {
      enabled: parsed.TARS_WEB_ENABLED ?? true,
      host: parsed.TARS_WEB_HOST,
      port: parsed.TARS_WEB_PORT,
      includeDmInConsole: parsed.TARS_WEB_INCLUDE_DM ?? false,
      ...(parsed.TARS_WEB_TOKEN !== undefined
        ? { authToken: parsed.TARS_WEB_TOKEN }
        : {}),
    },
    larkCli: {
      enabled: parsed.TARS_LARK_CLI_ENABLED ?? true,
      binary: parsed.TARS_LARK_CLI_BIN,
    },
    dataDir: parsed.TARS_DATA_DIR,
    logLevel: parsed.TARS_LOG_LEVEL,
  };
}

/**
 * Returns a log-safe view of runtime config with secrets redacted.
 */
export function redactConfigForLog(
  config: TarsRuntimeConfig,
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
            ...(config.llm.reasoningEffort !== undefined
              ? { reasoningEffort: config.llm.reasoningEffort }
              : {}),
          },
        }
      : {}),
    web: {
      enabled: config.web.enabled,
      host: config.web.host,
      port: config.web.port,
      includeDmInConsole: config.web.includeDmInConsole,
      authToken: config.web.authToken ? "[REDACTED]" : null,
    },
    larkCli: {
      enabled: config.larkCli.enabled,
      binary: config.larkCli.binary,
    },
    ...(config.policyPath !== undefined
      ? { policyPath: config.policyPath }
      : {}),
    dataDir: config.dataDir,
    logLevel: config.logLevel,
  };
}
