import fs from "node:fs";
import path from "node:path";
import { exportKnowledgeMarkdown } from "../core/index.js";
import { SqliteEventStore } from "../support/storage/index.js";

function parseArgs(argv: readonly string[]): {
  readonly dbPath: string;
  readonly outPath: string;
  readonly spaceId?: string;
  readonly chatId?: string;
} {
  let dbPath = path.join(process.env.TARS_DATA_DIR ?? "./data", "tars.db");
  let outPath = "./data/knowledge-export.md";
  let spaceId: string | undefined;
  let chatId: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--db" && next) {
      dbPath = next;
      i++;
    } else if (arg === "--out" && next) {
      outPath = next;
      i++;
    } else if (arg === "--space" && next) {
      spaceId = next;
      i++;
    } else if (arg === "--chat" && next) {
      chatId = next;
      i++;
    }
  }
  return {
    dbPath,
    outPath,
    ...(spaceId !== undefined ? { spaceId } : {}),
    ...(chatId !== undefined ? { chatId } : {}),
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const store = new SqliteEventStore({ dbPath: args.dbPath });
  try {
    const snapshot = await store.getGraphSnapshot({
      ...(args.spaceId !== undefined ? { spaceId: args.spaceId } : {}),
      ...(args.chatId !== undefined ? { chatId: args.chatId } : {}),
    });
    const md = exportKnowledgeMarkdown(snapshot);
    fs.mkdirSync(path.dirname(path.resolve(args.outPath)), { recursive: true });
    fs.writeFileSync(args.outPath, md, "utf8");
    console.info(
      JSON.stringify({
        event: "tars.wiki.exported",
        outPath: path.resolve(args.outPath),
        entities: snapshot.entities.length,
        relations: snapshot.relations.length,
        memories: snapshot.memories.length,
      }),
    );
  } finally {
    store.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
