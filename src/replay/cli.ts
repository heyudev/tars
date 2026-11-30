import fs from "node:fs";
import path from "node:path";
import { loadPolicyFromFile } from "../support/config/index.js";
import { OpenAICompatibleModelClient } from "../support/llm/index.js";
import { SqliteEventStore } from "../support/storage/index.js";
import { parseLabelsFromJsonl } from "./evaluator.js";
import {
  RecordedModelClient,
  type RecordedResponseEntry,
} from "./recorded-model-client.js";
import {
  exportRedactedEventsToJsonl,
  parseEventsFromJsonl,
} from "./redactor.js";
import { runHistoricalReplay } from "./replay-runner.js";

function parseArgs(argv: readonly string[]): {
  command: string | undefined;
  flags: Record<string, string>;
} {
  const [command, ...rest] = argv;
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (token?.startsWith("--")) {
      const key = token.slice(2);
      const val = rest[i + 1];
      if (val && !val.startsWith("--")) {
        flags[key] = val;
        i += 1;
      } else {
        flags[key] = "true";
      }
    }
  }
  return { command, flags };
}

function requireFlag(flags: Record<string, string>, name: string): string {
  const value = flags[name];
  if (!value) {
    throw new Error(`Missing required flag --${name}`);
  }
  return value;
}

async function handleExport(flags: Record<string, string>): Promise<void> {
  const dbPath = requireFlag(flags, "db");
  const outPath = requireFlag(flags, "out");
  const chatId = flags["chat"];
  const terms = flags["sensitive-terms"]
    ? flags["sensitive-terms"].split(",").map((s) => s.trim())
    : [];

  const store = new SqliteEventStore({ dbPath });
  try {
    const events = await store.listAllEvents({
      ...(chatId !== undefined ? { chatId } : {}),
    });
    const jsonl = exportRedactedEventsToJsonl(events, {
      sensitiveTerms: terms,
    });
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, jsonl ? `${jsonl}\n` : "", "utf8");
    console.info(
      JSON.stringify({
        event: "replay.exported",
        count: events.length,
        outPath,
      }),
    );
  } finally {
    store.close();
  }
}

async function handleRun(flags: Record<string, string>): Promise<void> {
  const eventsPath = requireFlag(flags, "events");
  const policyPath = requireFlag(flags, "policy");
  const mode = flags["mode"] ?? "recorded";

  const events = parseEventsFromJsonl(fs.readFileSync(eventsPath, "utf8"));
  const policySnapshot = loadPolicyFromFile(policyPath);
  const labels = flags["labels"]
    ? parseLabelsFromJsonl(fs.readFileSync(flags["labels"], "utf8"))
    : undefined;

  let modelClient;
  if (mode === "recorded") {
    const recordedPath = requireFlag(flags, "recorded");
    const entries = JSON.parse(
      fs.readFileSync(recordedPath, "utf8"),
    ) as RecordedResponseEntry[];
    modelClient = new RecordedModelClient(entries);
  } else if (mode === "live") {
    const baseUrl = process.env["TARS_LLM_BASE_URL"];
    const apiKey = process.env["TARS_LLM_API_KEY"];
    const triageModel = process.env["TARS_LLM_TRIAGE_MODEL"];
    const decisionModel = process.env["TARS_LLM_DECISION_MODEL"];
    if (!baseUrl || !apiKey || !triageModel || !decisionModel) {
      throw new Error(
        "Live replay requires TARS_LLM_BASE_URL, TARS_LLM_API_KEY, TARS_LLM_TRIAGE_MODEL, and TARS_LLM_DECISION_MODEL",
      );
    }
    modelClient = new OpenAICompatibleModelClient({
      baseUrl,
      apiKey,
      triageModel,
      decisionModel,
    });
  } else {
    throw new Error(`Unsupported --mode "${mode}" (expected "recorded" or "live")`);
  }

  const result = await runHistoricalReplay({
    events,
    policy: policySnapshot.config,
    policySha256: policySnapshot.sha256,
    modelClient,
    ...(labels !== undefined ? { labels } : {}),
  });

  console.info(
    JSON.stringify(
      {
        mode,
        policySha256: policySnapshot.sha256,
        evaluations: result.traces.length,
        sentMessages: result.sentMessages.length,
        reactions: result.reactions.length,
        metrics: result.metrics ?? null,
      },
      null,
      2,
    ),
  );
}

async function main(): Promise<void> {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "export-redacted") {
    await handleExport(flags);
    return;
  }
  if (command === "run") {
    await handleRun(flags);
    return;
  }
  console.error(
    "Usage:\n  tars-replay export-redacted --db <tars.db> --out <events.jsonl> [--chat <chatId>] [--sensitive-terms a,b]\n  tars-replay run --events <events.jsonl> --policy <policy.json> --mode recorded|live [--recorded <responses.json>] [--labels <labels.jsonl>]",
  );
  process.exit(2);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
