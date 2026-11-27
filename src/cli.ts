import path from "node:path";
import { EventIngestor } from "./core/index.js";
import { FeishuAdapter } from "./adapters/feishu/index.js";
import {
  loadRuntimeConfig,
  redactConfigForLog,
} from "./support/config/index.js";
import {
  acquireInstanceLock,
  SqliteEventStore,
} from "./support/storage/index.js";

async function main(): Promise<void> {
  const config = loadRuntimeConfig(process.env);
  const lock = acquireInstanceLock(config.dataDir);
  const dbPath = path.join(config.dataDir, "zilu.db");
  const store = new SqliteEventStore({ dbPath });

  const ingestor = new EventIngestor({
    store,
    onAcceptedEvent: async (event) => {
      // M1 logs metadata only (never message body by default per architecture §9).
      console.info(
        JSON.stringify({
          event: "event.accepted",
          eventId: event.eventId,
          kind: event.kind,
          chatId: event.scope.chatId,
          threadId: event.scope.threadId ?? null,
          mentionsBot: event.mentionsBot ?? false,
        }),
      );
    },
    onError: (err, event) => {
      console.error(
        JSON.stringify({
          event: "event.handler_error",
          eventId: event.eventId,
          error: err instanceof Error ? err.message : String(err),
        }),
      );
    },
  });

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

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(JSON.stringify({ event: "zilu.stopping", signal }));
    try {
      await adapter.stop();
      await ingestor.flushPending();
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
      event: "zilu.starting",
      config: redactConfigForLog(config),
    }),
  );

  await adapter.start(async (unifiedEvent) => {
    const res = await ingestor.handleEvent(unifiedEvent);
    return res.ack;
  });

  console.info(
    JSON.stringify({
      event: "zilu.started",
      capabilities: adapter.getCapabilities(),
      botOpenId: adapter.getBotInfo().openId ?? null,
    }),
  );
}

main().catch((err: unknown) => {
  console.error(
    JSON.stringify({
      event: "zilu.fatal",
      error: err instanceof Error ? err.message : String(err),
    }),
  );
  process.exit(1);
});
