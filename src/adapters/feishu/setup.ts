import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as Lark from "@larksuiteoapi/node-sdk";

export const TARS_FEISHU_REQUIRED_TENANT_SCOPES = [
  "im:message",
  "im:message:send_as_bot",
  "im:message.group_msg",
  "im:chat:readonly",
  "cardkit:card:write",
] as const;

export const TARS_FEISHU_REQUIRED_TENANT_EVENTS = [
  "im.message.receive_v1",
  "im.message.reaction.created_v1",
  "im.chat.member.bot.added_v1",
] as const;

export const TARS_FEISHU_REQUIRED_CALLBACKS = ["card.action.trigger"] as const;

/**
 * Safely upserts key=value pairs into a local `.env` file with 0600 permissions,
 * preserving existing comments and unrelated variables.
 */
export function upsertEnvFile(
  envPath: string,
  entries: Readonly<Record<string, string>>,
): void {
  const existingLines = fs.existsSync(envPath)
    ? fs.readFileSync(envPath, "utf8").split("\n")
    : [];

  const remaining = new Map<string, string>(Object.entries(entries));
  const updatedLines = existingLines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) return line;
    const eqIdx = line.indexOf("=");
    if (eqIdx <= 0) return line;
    const key = line.slice(0, eqIdx).trim();
    if (!remaining.has(key)) return line;
    const val = remaining.get(key)!;
    remaining.delete(key);
    return `${key}=${val}`;
  });

  if (
    updatedLines.length > 0 &&
    updatedLines[updatedLines.length - 1] !== "" &&
    remaining.size > 0
  ) {
    updatedLines.push("");
  }
  for (const [key, val] of remaining.entries()) {
    updatedLines.push(`${key}=${val}`);
  }

  const content = `${updatedLines.join("\n").replace(/\n+$/, "")}\n`;
  fs.mkdirSync(path.dirname(envPath), { recursive: true });
  fs.writeFileSync(envPath, content, { encoding: "utf8", mode: 0o600 });
  fs.chmodSync(envPath, 0o600);
}

async function runSetupCli(): Promise<void> {
  const args = process.argv.slice(2);
  const domainArgIdx = args.indexOf("--domain");
  const domainName =
    domainArgIdx >= 0 && args[domainArgIdx + 1] === "lark" ? "lark" : "feishu";
  const envArgIdx = args.indexOf("--env");
  const envPath = path.resolve(
    envArgIdx >= 0 && args[envArgIdx + 1] ? args[envArgIdx + 1]! : ".env",
  );

  const sdkDomain =
    domainName === "lark" ? "accounts.larksuite.com" : "accounts.feishu.cn";

  console.info(
    JSON.stringify({
      event: "feishu.setup.starting",
      domain: domainName,
      envPath,
    }),
  );

  const result = await Lark.registerApp({
    domain: sdkDomain,
    createOnly: true,
    appPreset: {
      name: "Tars",
      desc: "Autonomous AI teammate for team chat — knows when to speak, act, and stay quiet.",
    },
    addons: {
      preset: false,
      scopes: {
        tenant: [...TARS_FEISHU_REQUIRED_TENANT_SCOPES],
      },
      events: {
        items: {
          tenant: [...TARS_FEISHU_REQUIRED_TENANT_EVENTS],
        },
      },
      callbacks: {
        items: [...TARS_FEISHU_REQUIRED_CALLBACKS],
      },
    },
    onQRCodeReady: ({ url, expireIn }) => {
      console.info(
        JSON.stringify({
          event: "feishu.setup.qr_ready",
          url,
          expireIn,
        }),
      );
    },
    onStatusChange: (info) => {
      console.info(
        JSON.stringify({
          event: "feishu.setup.status",
          status: info.status,
        }),
      );
    },
  });

  upsertEnvFile(envPath, {
    TARS_FEISHU_DOMAIN: domainName,
    TARS_FEISHU_APP_ID: result.client_id,
    TARS_FEISHU_APP_SECRET: result.client_secret,
  });

  // Never log client_secret.
  console.info(
    JSON.stringify({
      event: "feishu.setup.completed",
      domain: domainName,
      appId: result.client_id,
      envPath,
    }),
  );
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  runSetupCli().catch((err: unknown) => {
    console.error(
      JSON.stringify({
        event: "feishu.setup.failed",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
    process.exit(1);
  });
}
