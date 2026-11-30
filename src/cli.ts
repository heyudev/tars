import path from "node:path";
import {
  EventIngestor,
  PolicyConfigSchema,
  TarsPipeline,
  type PolicyConfig,
} from "./core/index.js";
import { FeishuAdapter, LarkCliToolGateway } from "./adapters/feishu/index.js";
import {
  loadPolicyFromFile,
  loadRuntimeConfig,
  redactConfigForLog,
} from "./support/config/index.js";
import { OpenAICompatibleModelClient } from "./support/llm/index.js";
import {
  acquireInstanceLock,
  SqliteEventStore,
} from "./support/storage/index.js";
import { startWebConsole, type WebConsoleHandle } from "./web/server.js";

async function main(): Promise<void> {
  const config = loadRuntimeConfig(process.env);
  const lock = acquireInstanceLock(config.dataDir);
  const dbPath = path.join(config.dataDir, "tars.db");
  const store = new SqliteEventStore({ dbPath });

  let currentPolicy: PolicyConfig = PolicyConfigSchema.parse({});
  let currentPolicySha256: string | undefined;
  if (config.policyPath) {
    const loaded = loadPolicyFromFile(config.policyPath);
    currentPolicy = loaded.config;
    currentPolicySha256 = loaded.sha256;
    console.info(
      JSON.stringify({
        event: "policy.loaded",
        sourcePath: loaded.sourcePath,
        sha256: loaded.sha256,
      }),
    );
  }

  const adapter = new FeishuAdapter({
    domain: config.feishu.domain,
    appId: config.feishu.appId,
    appSecret: config.feishu.appSecret,
    expectGroupAllMessages: config.feishu.expectGroupAllMessages,
    enableStreamingCard: config.feishu.enableStreamingCard,
    onWarning: (message) => {
      console.warn(JSON.stringify({ event: "feishu.warning", message }));
    },
  });

  const toolGateway = config.larkCli.enabled
    ? new LarkCliToolGateway({ binary: config.larkCli.binary })
    : undefined;

  let schedulerTimer: ReturnType<typeof setInterval> | null = null;
  let flushFn: () => Promise<void>;
  let handleEventFn: Parameters<FeishuAdapter["start"]>[0];

  if (config.llm) {
    const modelClient = new OpenAICompatibleModelClient(config.llm);
    const pipeline = new TarsPipeline({
      channel: adapter,
      eventStore: store,
      windowStore: store,
      outboxStore: store,
      traceStore: store,
      memoryStore: store,
      ...(toolGateway ? { toolGateway, toolConfirmationStore: store } : {}),
      modelClient,
      getPolicy: () => currentPolicy,
      getPolicySha256: () => currentPolicySha256,
      fastStreamDirectSummons: true,
      onTrace: (trace) => {
        console.info(
          JSON.stringify({
            event: "pipeline.evaluated",
            windowKey: trace.windowKey,
            triageOutcome: trace.triage.outcome,
            triageStage: trace.triage.stage,
            decision: trace.deliberation?.output.decision ?? null,
            actions: trace.actionResults.map((r) => ({
              verdict: r.verdict.outcome,
              rule: r.verdict.matchedRule,
              status: r.execution?.status ?? null,
            })),
          }),
        );
      },
      onUnlistedChat: (chatId, kind) => {
        console.info(
          JSON.stringify({
            event: "chat.unlisted",
            chatId,
            kind,
            hint: "Add this chatId under chats in your policy file to enable Tars in this group",
          }),
        );
      },
      onBotJoined: (info) => {
        console.info(
          JSON.stringify({
            event: "bot.joined",
            ...info,
          }),
        );
      },
      onAmbientCollected: ({ chatId, result }) => {
        if (
          result.entitiesUpserted > 0 ||
          result.memoriesUpserted > 0 ||
          result.error
        ) {
          console.info(
            JSON.stringify({
              event: "memory.ambient_collected",
              chatId,
              entities: result.entitiesUpserted,
              relations: result.relationsUpserted,
              memories: result.memoriesUpserted,
              ...(result.error ? { error: result.error } : {}),
            }),
          );
        }
      },
      onError: (err, context) => {
        console.error(
          JSON.stringify({
            event: "pipeline.error",
            context,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      },
    });

    handleEventFn = async (unifiedEvent) => {
      const res = await pipeline.handleEvent(unifiedEvent);
      return res.ack;
    };
    flushFn = () => pipeline.ingestor.flushPending();

    let ticking = false;
    schedulerTimer = setInterval(() => {
      if (ticking) return;
      ticking = true;
      void pipeline
        .processDueTasks()
        .catch((err: unknown) => {
          console.error(
            JSON.stringify({
              event: "scheduler.error",
              error: err instanceof Error ? err.message : String(err),
            }),
          );
        })
        .finally(() => {
          ticking = false;
        });
    }, 1_000);
  } else {
    console.warn(
      JSON.stringify({
        event: "tars.ingest_only_mode",
        reason: "TARS_LLM_* not configured; persisting events only.",
      }),
    );
    const ingestor = new EventIngestor({
      store,
      onAcceptedEvent: async (event) => {
        console.info(
          JSON.stringify({
            event: "event.accepted",
            eventId: event.eventId,
            kind: event.kind,
            chatId: event.scope.chatId,
            threadId: event.scope.threadId ?? null,
          }),
        );
      },
    });
    handleEventFn = async (unifiedEvent) => {
      const res = await ingestor.handleEvent(unifiedEvent);
      return res.ack;
    };
    flushFn = () => ingestor.flushPending();
  }

  let webConsole: WebConsoleHandle | null = null;
  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(JSON.stringify({ event: "tars.stopping", signal }));
    if (schedulerTimer) {
      clearInterval(schedulerTimer);
      schedulerTimer = null;
    }
    try {
      if (webConsole) {
        await webConsole.close();
        webConsole = null;
      }
      await adapter.stop();
      await flushFn();
    } finally {
      store.close();
      lock.release();
    }
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  console.info(
    JSON.stringify({
      event: "tars.starting",
      config: redactConfigForLog(config),
    }),
  );

  await adapter.start(handleEventFn);

  if (config.web.enabled) {
    webConsole = await startWebConsole({
      store,
      getPolicy: () => currentPolicy,
      getBotName: () => adapter.getBotDisplayName(),
      ...(toolGateway ? { toolGateway } : {}),
      includeDmInConsole: config.web.includeDmInConsole,
      host: config.web.host,
      port: config.web.port,
      ...(config.web.authToken !== undefined
        ? { authToken: config.web.authToken }
        : {}),
    });
    console.info(
      JSON.stringify({
        event: "tars.web.started",
        url: webConsole.url,
        authProtected: Boolean(config.web.authToken),
      }),
    );
  }

  console.info(
    JSON.stringify({
      event: "tars.started",
      capabilities: adapter.getCapabilities(),
      botOpenId: adapter.getBotInfo().openId ?? null,
      botName: adapter.getBotDisplayName() ?? null,
      webUrl: webConsole?.url ?? null,
    }),
  );
}

main().catch((err: unknown) => {
  console.error(
    JSON.stringify({
      event: "tars.fatal",
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  process.exit(1);
});
