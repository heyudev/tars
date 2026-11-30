import crypto from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import {
  EntityKindSchema,
  exportKnowledgeMarkdown,
  KnowledgePrimaryTypeSchema,
  KnowledgeSecondaryTypeSchema,
  LifecycleStateSchema,
  MemoryCategorySchema,
  MemoryVisibilitySchema,
  RelationTypeSchema,
  resolveEffectiveChatPolicy,
  resolveToolPolicyDecision,
  TrustStateSchema,
  type EntityKind,
  type KnowledgePrimaryType,
  type LifecycleState,
  type MemoryVisibility,
  type PolicyConfig,
  type ToolGateway,
  type ToolIdentityMode,
  type TrustState,
} from "../core/index.js";
import type { SqliteEventStore } from "../support/storage/index.js";
import { renderWebConsoleHtml } from "./ui.js";

export interface WebConsoleOptions {
  readonly store: SqliteEventStore;
  readonly getPolicy: () => PolicyConfig;
  readonly getBotName?: () => string | undefined;
  readonly toolGateway?: ToolGateway;
  /** Keep false (default) so private 1:1 DM memories, traces & actions stay hidden on the team Web Console. */
  readonly includeDmInConsole?: boolean;
  readonly host?: string;
  readonly port?: number;
  readonly authToken?: string;
}

export interface WebConsoleHandle {
  readonly url: string;
  readonly port: number;
  close(): Promise<void>;
}

export interface WebRequestInput {
  readonly method: string;
  readonly url: string;
  readonly headers?: Readonly<Record<string, string | undefined>>;
  readonly body?: string;
}

export interface WebResponseOutput {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

async function readRawBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > 1_000_000) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function parseJsonBody(raw: string | undefined): Record<string, unknown> {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return {};
  const parsed: unknown = JSON.parse(trimmed);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Expected JSON object");
  }
  return parsed as Record<string, unknown>;
}

function jsonResp(status: number, body: unknown): WebResponseOutput {
  return {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
    body: JSON.stringify(body),
  };
}

function isAuthorized(
  headers: Readonly<Record<string, string | undefined>> | undefined,
  url: URL,
  expectedToken: string | undefined,
): boolean {
  if (!expectedToken) return true;
  const auth = headers?.authorization ?? headers?.Authorization;
  if (auth === `Bearer ${expectedToken}`) return true;
  if (url.searchParams.get("token") === expectedToken) return true;
  return false;
}

/**
 * Starts the single-process embedded Web Console for visualizing Tars's
 * knowledge graph, governed memories, chat perspective bundles, traces, and Markdown exports.
 */
export async function startWebConsole(
  options: WebConsoleOptions,
): Promise<WebConsoleHandle> {
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 3800;

  const server = http.createServer((req, res) => {
    void (async () => {
      const method = req.method ?? "GET";
      const body =
        method === "POST" || method === "PATCH" || method === "PUT"
          ? await readRawBody(req)
          : undefined;
      const flatHeaders: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(req.headers)) {
        flatHeaders[k] = Array.isArray(v) ? v[0] : v;
      }
      const out = await dispatchWebConsoleRequest(
        {
          method,
          url: req.url ?? "/",
          headers: flatHeaders,
          ...(body !== undefined ? { body } : {}),
        },
        options,
      );
      res.writeHead(out.status, out.headers);
      res.end(out.body);
    })().catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      const out = jsonResp(500, { error: msg });
      res.writeHead(out.status, out.headers);
      res.end(out.body);
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo;
  const boundPort = addr.port;
  const url = `http://${host}:${boundPort}`;

  return {
    url,
    port: boundPort,
    close: async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

/**
 * Pure request dispatcher for the embedded Web Console (also testable in-process without sockets).
 */
export async function dispatchWebConsoleRequest(
  req: WebRequestInput,
  options: WebConsoleOptions,
): Promise<WebResponseOutput> {
  const method = req.method || "GET";
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const pathname = url.pathname;

  if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
    const botName = options.getBotName?.();
    const html = renderWebConsoleHtml({
      ...(botName !== undefined ? { botName } : {}),
      requiresAuth: Boolean(options.authToken),
    });
    return {
      status: 200,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
      },
      body: html,
    };
  }

  if (pathname === "/healthz") {
    return jsonResp(200, { ok: true });
  }

  if (!isAuthorized(req.headers, url, options.authToken)) {
    return jsonResp(401, { error: "Unauthorized" });
  }

  const { store } = options;
  const hideDm = !options.includeDmInConsole;
  const dmChatIds = hideDm ? await store.listDirectMessageChatIds() : [];
  const dmChatIdSet = new Set(dmChatIds);

  // GET /api/overview
  if (method === "GET" && pathname === "/api/overview") {
    const [graph, rawTraces, rawOutbox, corrections] = await Promise.all([
      store.getGraphSnapshot({
        limit: 500,
        ...(dmChatIds.length > 0 ? { excludeChatIds: dmChatIds } : {}),
      }),
      store.listTraces({ limit: 200 }),
      store.listRecentOutboxActions(50),
      store.listCorrections(200),
    ]);
    const traces = hideDm
      ? rawTraces.filter((t) => !dmChatIdSet.has(t.scope.chatId))
      : rawTraces;
    const outbox = hideDm
      ? rawOutbox.filter((o) => !dmChatIdSet.has(o.scope.chatId))
      : rawOutbox;
    const policy = options.getPolicy();
    const spaces = new Set<string>(["default"]);
    for (const s of policy.defaults.memorySpaces.readableSpaces) spaces.add(s);
    if (policy.defaults.memorySpaces.publishSpace) {
      spaces.add(policy.defaults.memorySpaces.publishSpace);
    }
    for (const chat of Object.values(policy.chats)) {
      for (const s of chat.memorySpaces?.readableSpaces ?? []) spaces.add(s);
      if (chat.memorySpaces?.publishSpace) {
        spaces.add(chat.memorySpaces.publishSpace);
      }
    }
    for (const e of graph.entities) {
      if (e.spaceId) spaces.add(e.spaceId);
    }
    for (const m of graph.memories) {
      if (m.spaceId) spaces.add(m.spaceId);
    }

    const disputedCount = graph.memories.filter(
      (m) => m.trustState === "disputed" && m.lifecycleState === "active",
    ).length;

    const chatMap = new Map<
      string,
      {
        chatId: string;
        name: string;
        enabled: boolean;
        mode: string;
        proactiveLevel: string;
        readableSpaces: readonly string[];
      }
    >();
    for (const [chatId, cfg] of Object.entries(policy.chats)) {
      if (hideDm && dmChatIdSet.has(chatId)) continue;
      chatMap.set(chatId, {
        chatId,
        name: cfg.name ?? chatId,
        enabled: cfg.enabled,
        mode: cfg.mode ?? policy.defaults.mode,
        proactiveLevel: cfg.proactiveLevel ?? policy.defaults.proactiveLevel,
        readableSpaces:
          cfg.memorySpaces?.readableSpaces ??
          policy.defaults.memorySpaces.readableSpaces,
      });
    }
    if (policy.defaults.allowUnlistedGroups) {
      for (const e of graph.entities) {
        if (e.kind !== "chat") continue;
        const cid = e.originChatId;
        if (!cid || cid === "manual" || chatMap.has(cid)) continue;
        if (hideDm && dmChatIdSet.has(cid)) continue;
        chatMap.set(cid, {
          chatId: cid,
          name: e.canonicalName || cid,
          enabled: true,
          mode: policy.defaults.mode,
          proactiveLevel: policy.defaults.proactiveLevel,
          readableSpaces: policy.defaults.memorySpaces.readableSpaces,
        });
      }
    }

    return jsonResp(200, {
      botName: options.getBotName?.() ?? "Tars",
      dmPrivacyGuard: {
        hideDmInTeamConsole: hideDm,
        hiddenDmChatCount: dmChatIds.length,
      },
      counts: {
        entities: graph.entities.length,
        relations: graph.relations.length,
        memories: graph.memories.length,
        disputed: disputedCount,
        traces: traces.length,
        outbox: outbox.length,
        corrections: corrections.length,
      },
      spaces: [...spaces].sort(),
      chats: [...chatMap.values()],
    });
  }

  // GET /api/graph
  if (method === "GET" && pathname === "/api/graph") {
    const kindRaw = url.searchParams.get("kind") ?? undefined;
    const visRaw = url.searchParams.get("visibility") ?? undefined;
    const kTypeRaw = url.searchParams.get("knowledgeType") ?? undefined;
    const trustRaw = url.searchParams.get("trustState") ?? undefined;
    const lifeRaw = url.searchParams.get("lifecycleState") ?? undefined;
    const chatId = url.searchParams.get("chatId") ?? undefined;
    const spaceId = url.searchParams.get("spaceId") ?? undefined;
    const query = url.searchParams.get("q") ?? undefined;

    if (hideDm && chatId && dmChatIdSet.has(chatId)) {
      return jsonResp(200, {
        entities: [],
        relations: [],
        memories: [],
        memoryRelations: [],
      });
    }

    const parsedKind = kindRaw ? EntityKindSchema.safeParse(kindRaw) : null;
    const parsedVis = visRaw ? MemoryVisibilitySchema.safeParse(visRaw) : null;
    const parsedKType = kTypeRaw
      ? KnowledgePrimaryTypeSchema.safeParse(kTypeRaw)
      : null;
    const parsedTrust = trustRaw ? TrustStateSchema.safeParse(trustRaw) : null;
    const parsedLife = lifeRaw
      ? LifecycleStateSchema.safeParse(lifeRaw)
      : null;

    const snapshot = await store.getGraphSnapshot({
      ...(chatId ? { chatId } : {}),
      ...(dmChatIds.length > 0 ? { excludeChatIds: dmChatIds } : {}),
      ...(spaceId ? { spaceId } : {}),
      ...(parsedKind?.success ? { kind: parsedKind.data as EntityKind } : {}),
      ...(parsedVis?.success
        ? { visibility: parsedVis.data as MemoryVisibility }
        : {}),
      ...(parsedKType?.success
        ? { knowledgeType: parsedKType.data as KnowledgePrimaryType }
        : {}),
      ...(parsedTrust?.success
        ? { trustState: parsedTrust.data as TrustState }
        : {}),
      ...(parsedLife?.success
        ? { lifecycleState: parsedLife.data as LifecycleState }
        : {}),
      ...(query ? { query } : {}),
    });
    return jsonResp(200, snapshot);
  }

  // GET /api/bundle?chatId=&q=&includeInactive= — Chat Perspective Simulator & Member Profiles
  if (method === "GET" && pathname === "/api/bundle") {
    const policy = options.getPolicy();
    const firstChatId = Object.keys(policy.chats)[0] ?? "manual";
    const chatId = url.searchParams.get("chatId") || firstChatId;
    if (hideDm && dmChatIdSet.has(chatId)) {
      return jsonResp(403, {
        error: "dm_perspective_hidden_in_team_console",
      });
    }
    const q = url.searchParams.get("q")?.trim() ?? "";
    const includeInactive = url.searchParams.get("includeInactive") === "true";

    const chatPolicy = resolveEffectiveChatPolicy(policy, chatId);
    const enabledChats = Object.entries(policy.chats)
      .filter(
        ([, cfg]) =>
          cfg.enabled && (cfg.mode ?? policy.defaults.mode) !== "off",
      )
      .map(([id, cfg]) => ({
        chatId: id,
        name: cfg.name ?? id,
        mode: cfg.mode ?? policy.defaults.mode,
      }));

    // Determine workspaceId from stored entities/memories if available.
    const allSnap = await store.getGraphSnapshot({ limit: 5 });
    const workspaceId =
      url.searchParams.get("workspaceId") ||
      allSnap.entities[0]?.workspaceId ||
      allSnap.memories[0]?.workspaceId ||
      "manual";

    const bundle = await store.queryKnowledgeBundleForChat({
      workspaceId,
      chatId,
      readableSpaces: chatPolicy.memorySpaces.readableSpaces,
      enabledChats,
      ...(q ? { keywords: q.split(/\s+/).filter(Boolean) } : {}),
      includeInactive,
      entityLimit: 50,
      memoryLimit: 40,
      nowMs: Date.now(),
    });
    return jsonResp(200, bundle);
  }

  // POST /api/entities
  if (method === "POST" && pathname === "/api/entities") {
    const body = parseJsonBody(req.body);
    const kind = EntityKindSchema.parse(body.kind ?? "knowledge");
    const canonicalName = String(body.canonicalName ?? "").trim();
    const summary = String(body.summary ?? "").trim();
    if (!canonicalName || !summary) {
      return jsonResp(400, { error: "canonicalName and summary are required" });
    }
    const visibility = MemoryVisibilitySchema.parse(body.visibility ?? "shared");
    const spaceId =
      visibility === "shared"
        ? String(body.spaceId ?? "default").trim() || "default"
        : undefined;
    const status =
      typeof body.status === "string" && body.status.trim()
        ? body.status.trim()
        : undefined;

    const allSnap = await store.getGraphSnapshot({ limit: 1 });
    const workspaceId =
      String(body.workspaceId ?? "").trim() ||
      allSnap.entities[0]?.workspaceId ||
      "manual";

    const created = await store.upsertEntity({
      workspaceId,
      kind,
      canonicalName,
      summary,
      ...(status !== undefined ? { status } : {}),
      visibility,
      ...(spaceId !== undefined ? { spaceId } : {}),
      originChatId: String(body.originChatId ?? "manual"),
      confidence: 1,
      nowMs: Date.now(),
    });
    return jsonResp(201, created);
  }

  const entityMatch = /^\/api\/entities\/([^/]+)$/.exec(pathname);
  if (entityMatch?.[1]) {
    const entityId = decodeURIComponent(entityMatch[1]);
    if (method === "PATCH") {
      const body = parseJsonBody(req.body);
      const updated = await store.updateEntity(entityId, {
        ...(typeof body.canonicalName === "string"
          ? { canonicalName: body.canonicalName }
          : {}),
        ...(typeof body.summary === "string" ? { summary: body.summary } : {}),
        ...(body.status === null || typeof body.status === "string"
          ? { status: body.status }
          : {}),
        ...(typeof body.visibility === "string"
          ? { visibility: MemoryVisibilitySchema.parse(body.visibility) }
          : {}),
        ...(body.spaceId === null || typeof body.spaceId === "string"
          ? { spaceId: body.spaceId }
          : {}),
        updatedAtMs: Date.now(),
      });
      if (!updated) return jsonResp(404, { error: "Entity not found" });
      await store.recordCorrection({
        targetKind: "entity",
        targetId: entityId,
        action: "edit",
        afterJson: JSON.stringify(updated),
        recordedAtMs: Date.now(),
      });
      return jsonResp(200, updated);
    }
    if (method === "DELETE") {
      const ok = await store.deleteEntity(entityId);
      if (ok) {
        await store.recordCorrection({
          targetKind: "entity",
          targetId: entityId,
          action: "delete",
          recordedAtMs: Date.now(),
        });
      }
      return jsonResp(ok ? 200 : 404, { deleted: ok });
    }
  }

  // POST /api/relations
  if (method === "POST" && pathname === "/api/relations") {
    const body = parseJsonBody(req.body);
    const fromEntityId = String(body.fromEntityId ?? "").trim();
    const toEntityId = String(body.toEntityId ?? "").trim();
    const relationType = RelationTypeSchema.parse(
      body.relationType ?? "relates_to",
    );
    const summary = String(body.summary ?? "").trim() || relationType;
    if (!fromEntityId || !toEntityId) {
      return jsonResp(400, {
        error: "fromEntityId and toEntityId are required",
      });
    }
    const visibility = MemoryVisibilitySchema.parse(body.visibility ?? "shared");
    const rel = await store.upsertRelation({
      workspaceId: String(body.workspaceId ?? "manual"),
      fromEntityId,
      toEntityId,
      relationType,
      summary,
      visibility,
      ...(visibility === "shared"
        ? { spaceId: String(body.spaceId ?? "default") }
        : {}),
      originChatId: String(body.originChatId ?? "manual"),
      confidence: 1,
      nowMs: Date.now(),
    });
    return jsonResp(201, rel);
  }

  // POST /api/memories
  if (method === "POST" && pathname === "/api/memories") {
    const body = parseJsonBody(req.body);
    const category = MemoryCategorySchema.parse(body.category ?? "knowledge");
    const knowledgeType = body.knowledgeType
      ? KnowledgePrimaryTypeSchema.parse(body.knowledgeType)
      : undefined;
    const secondaryType = body.secondaryType
      ? KnowledgeSecondaryTypeSchema.parse(body.secondaryType)
      : undefined;
    const title = String(body.title ?? "").trim();
    const content = String(body.content ?? "").trim();
    if (!title || !content) {
      return jsonResp(400, { error: "title and content are required" });
    }
    const visibility = MemoryVisibilitySchema.parse(body.visibility ?? "shared");
    const spaceId =
      visibility === "shared"
        ? String(body.spaceId ?? "default").trim() || "default"
        : undefined;
    const conditions =
      typeof body.conditions === "string" && body.conditions.trim()
        ? body.conditions.trim()
        : undefined;
    const topics = Array.isArray(body.topics)
      ? body.topics.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : typeof body.topics === "string"
        ? body.topics
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    const allSnap = await store.getGraphSnapshot({ limit: 1 });
    const workspaceId =
      String(body.workspaceId ?? "").trim() ||
      allSnap.entities[0]?.workspaceId ||
      allSnap.memories[0]?.workspaceId ||
      "manual";

    const created = await store.upsertMemory({
      workspaceId,
      category,
      ...(knowledgeType !== undefined ? { knowledgeType } : {}),
      ...(secondaryType !== undefined ? { secondaryType } : {}),
      topics,
      title,
      content,
      ...(conditions !== undefined ? { conditions } : {}),
      originType: "manual",
      trustState: "verified",
      lifecycleState: "active",
      visibility,
      ...(spaceId !== undefined ? { spaceId } : {}),
      originChatId: String(body.originChatId ?? "manual"),
      sourceEventIds: [],
      entityIds: Array.isArray(body.entityIds)
        ? body.entityIds.filter((x): x is string => typeof x === "string")
        : [],
      pinned: Boolean(body.pinned),
      nowMs: Date.now(),
    });
    return jsonResp(201, created);
  }

  // POST /api/memories/:id/verify
  const verifyMatch = /^\/api\/memories\/([^/]+)\/verify$/.exec(pathname);
  if (method === "POST" && verifyMatch?.[1]) {
    const memoryId = decodeURIComponent(verifyMatch[1]);
    const before = await store.getMemory(memoryId);
    if (!before) return jsonResp(404, { error: "Memory not found" });
    const updated = await store.updateMemory(memoryId, {
      trustState: "verified",
      lifecycleState: "active",
      updatedAtMs: Date.now(),
    });
    await store.recordCorrection({
      targetKind: "memory",
      targetId: memoryId,
      action: "verify",
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(updated),
      recordedAtMs: Date.now(),
    });
    return jsonResp(200, updated);
  }

  // POST /api/memories/:id/supersede
  const supersedeMatch = /^\/api\/memories\/([^/]+)\/supersede$/.exec(pathname);
  if (method === "POST" && supersedeMatch?.[1]) {
    const oldMemoryId = decodeURIComponent(supersedeMatch[1]);
    const before = await store.getMemory(oldMemoryId);
    if (!before) return jsonResp(404, { error: "Memory not found" });
    const body = parseJsonBody(req.body);
    const title = String(body.title ?? before.title).trim();
    const content = String(body.content ?? "").trim();
    if (!content) {
      return jsonResp(400, { error: "content is required for new version" });
    }
    const conditions =
      typeof body.conditions === "string"
        ? body.conditions.trim() || undefined
        : before.conditions;

    const result = await store.supersedeMemory(oldMemoryId, {
      workspaceId: before.workspaceId,
      category: before.category,
      knowledgeType: body.knowledgeType
        ? KnowledgePrimaryTypeSchema.parse(body.knowledgeType)
        : before.knowledgeType,
      ...(before.secondaryType !== undefined
        ? { secondaryType: before.secondaryType }
        : {}),
      topics: before.topics,
      title,
      content,
      ...(conditions !== undefined ? { conditions } : {}),
      originType: "manual",
      trustState: "verified",
      lifecycleState: "active",
      visibility: before.visibility,
      ...(before.spaceId !== undefined ? { spaceId: before.spaceId } : {}),
      originChatId: before.originChatId,
      sourceEventIds: [],
      entityIds: before.entityIds,
      pinned: before.pinned,
      nowMs: Date.now(),
    });
    if (!result) return jsonResp(404, { error: "Memory not found" });

    await store.recordCorrection({
      targetKind: "memory",
      targetId: oldMemoryId,
      action: "supersede",
      beforeJson: JSON.stringify(before),
      afterJson: JSON.stringify(result.next),
      ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
      recordedAtMs: Date.now(),
    });
    return jsonResp(201, result);
  }

  // PATCH / DELETE /api/memories/:id
  const memMatch = /^\/api\/memories\/([^/]+)$/.exec(pathname);
  if (memMatch?.[1]) {
    const memoryId = decodeURIComponent(memMatch[1]);
    if (method === "PATCH") {
      const before = await store.getMemory(memoryId);
      if (!before) return jsonResp(404, { error: "Memory not found" });
      const body = parseJsonBody(req.body);
      const updated = await store.updateMemory(memoryId, {
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(typeof body.content === "string" ? { content: body.content } : {}),
        ...(typeof body.category === "string"
          ? { category: MemoryCategorySchema.parse(body.category) }
          : {}),
        ...(typeof body.knowledgeType === "string"
          ? {
              knowledgeType: KnowledgePrimaryTypeSchema.parse(
                body.knowledgeType,
              ),
            }
          : {}),
        ...(body.conditions === null || typeof body.conditions === "string"
          ? { conditions: body.conditions }
          : {}),
        ...(typeof body.trustState === "string"
          ? { trustState: TrustStateSchema.parse(body.trustState) }
          : {}),
        ...(typeof body.lifecycleState === "string"
          ? { lifecycleState: LifecycleStateSchema.parse(body.lifecycleState) }
          : {}),
        ...(body.status === null || typeof body.status === "string"
          ? { status: body.status }
          : {}),
        ...(typeof body.visibility === "string"
          ? { visibility: MemoryVisibilitySchema.parse(body.visibility) }
          : {}),
        ...(body.spaceId === null || typeof body.spaceId === "string"
          ? { spaceId: body.spaceId }
          : {}),
        ...(typeof body.pinned === "boolean" ? { pinned: body.pinned } : {}),
        updatedAtMs: Date.now(),
      });
      if (!updated) return jsonResp(404, { error: "Memory not found" });
      await store.recordCorrection({
        targetKind: "memory",
        targetId: memoryId,
        action:
          typeof body.pinned === "boolean" && Object.keys(body).length === 1
            ? "pin"
            : "edit",
        beforeJson: JSON.stringify(before),
        afterJson: JSON.stringify(updated),
        recordedAtMs: Date.now(),
      });
      return jsonResp(200, updated);
    }
    if (method === "DELETE") {
      const before = await store.getMemory(memoryId);
      const ok = await store.deleteMemory(memoryId);
      if (ok) {
        await store.recordCorrection({
          targetKind: "memory",
          targetId: memoryId,
          action: "delete",
          ...(before ? { beforeJson: JSON.stringify(before) } : {}),
          recordedAtMs: Date.now(),
        });
      }
      return jsonResp(ok ? 200 : 404, { deleted: ok });
    }
  }

  // GET /api/corrections (?format=jsonl for replay/eval export)
  if (method === "GET" && pathname === "/api/corrections") {
    const limit = Math.min(
      500,
      Math.max(1, Number(url.searchParams.get("limit") ?? 200) || 200),
    );
    const corrections = await store.listCorrections(limit);
    if (url.searchParams.get("format") === "jsonl") {
      return {
        status: 200,
        headers: {
          "content-type": "application/x-ndjson; charset=utf-8",
          "cache-control": "no-store",
        },
        body: corrections.map((c) => JSON.stringify(c)).join("\n") + "\n",
      };
    }
    return jsonResp(200, { corrections });
  }

  // GET /api/traces
  if (method === "GET" && pathname === "/api/traces") {
    const limit = Math.min(
      200,
      Math.max(1, Number(url.searchParams.get("limit") ?? 50) || 50),
    );
    const [rawTraces, rawOutbox] = await Promise.all([
      store.listTraces({ limit }),
      store.listRecentOutboxActions(limit),
    ]);
    const traces = hideDm
      ? rawTraces.filter((t) => !dmChatIdSet.has(t.scope.chatId))
      : rawTraces;
    const outbox = hideDm
      ? rawOutbox.filter((o) => !dmChatIdSet.has(o.scope.chatId))
      : rawOutbox;
    return jsonResp(200, {
      traces: [...traces].reverse(),
      outbox,
    });
  }

  // GET /api/tools/status
  if (method === "GET" && pathname === "/api/tools/status") {
    const policy = options.getPolicy();
    const rawConfirmations = await store.listConfirmations(50);
    const confirmations = hideDm
      ? rawConfirmations.filter((c) => !dmChatIdSet.has(c.chatId))
      : rawConfirmations;
    if (!options.toolGateway) {
      return jsonResp(200, {
        enabled: false,
        status: {
          available: false,
          reason: "tool_gateway_not_configured",
          installedSkills: [],
        },
        tools: [],
        confirmations,
        policy: {
          enabled: policy.defaults.tools.enabled,
          autoFetchFeishuLinks: policy.defaults.tools.autoFetchFeishuLinks,
          autoExecuteL2Tools: policy.defaults.tools.autoExecuteL2Tools,
          confirmationTtlMs: policy.defaults.tools.confirmationTtlMs,
          privilegedUserCount:
            policy.defaults.tools.privilegedUserOpenIds.length,
        },
      });
    }
    const status = await options.toolGateway.getStatus();
    return jsonResp(200, {
      enabled: true,
      status,
      tools: options.toolGateway.listTools(),
      confirmations,
      policy: {
        enabled: policy.defaults.tools.enabled,
        autoFetchFeishuLinks: policy.defaults.tools.autoFetchFeishuLinks,
        autoExecuteL2Tools: policy.defaults.tools.autoExecuteL2Tools,
        confirmationTtlMs: policy.defaults.tools.confirmationTtlMs,
        privilegedUserCount:
          policy.defaults.tools.privilegedUserOpenIds.length,
      },
    });
  }

  // POST /api/tools/execute
  if (method === "POST" && pathname === "/api/tools/execute") {
    if (!options.toolGateway) {
      return jsonResp(503, { error: "Tool gateway is not enabled" });
    }
    const body = parseJsonBody(req.body);
    const toolName = String(body.toolName ?? "").trim();
    if (!toolName) {
      return jsonResp(400, { error: "toolName is required" });
    }
    const tool = options.toolGateway
      .listTools()
      .find((t) => t.name === toolName);
    if (!tool) {
      return jsonResp(404, { error: `Unknown tool: ${toolName}` });
    }
    const requestedIdentity: ToolIdentityMode | undefined =
      body.identity === "bot" || body.identity === "user"
        ? body.identity
        : undefined;
    const rawArgs =
      typeof body.args === "object" &&
      body.args !== null &&
      !Array.isArray(body.args)
        ? (body.args as Record<string, unknown>)
        : {};
    const policy = options.getPolicy();
    const decision = resolveToolPolicyDecision({
      tool,
      scope: { workspaceId: "web", channel: "feishu", chatId: "web_console" },
      actorId: "web_admin",
      isDirectMessage: false,
      isWebAdmin: true,
      ...(requestedIdentity !== undefined ? { requestedIdentity } : {}),
      toolsEnabled: policy.defaults.tools.enabled,
      privilegedUserOpenIds: policy.defaults.tools.privilegedUserOpenIds,
      autoExecuteL2Tools: policy.defaults.tools.autoExecuteL2Tools,
    });
    if (!decision.allowed) {
      return jsonResp(403, { error: decision.reason, decision });
    }
    if (decision.requireConfirmation && body.confirm !== true) {
      return jsonResp(200, {
        requiresConfirmation: true,
        decision,
        tool,
        message:
          "该工具属于 L2 写操作，需要显式二次确认（confirm: true）后才会执行。",
      });
    }

    const result = await options.toolGateway.execute({
      toolName,
      args: rawArgs,
      identity: decision.identity,
    });

    if (tool.riskLevel === "L2_write") {
      const nowMs = Date.now();
      await store.createConfirmation({
        confirmationId: `tc_web_${crypto.randomUUID().slice(0, 12)}`,
        workspaceId: "web",
        chatId: "web_console",
        requestedByActorId: "web_admin",
        toolName,
        args: rawArgs,
        summary: `Web 控制台确认执行 ${tool.label}`,
        identity: decision.identity,
        status: result.ok ? "executed" : "failed",
        expiresAtMs: nowMs + policy.defaults.tools.confirmationTtlMs,
        resultJson: JSON.stringify(result),
        createdAtMs: nowMs,
        updatedAtMs: nowMs,
      });
    }

    return jsonResp(200, {
      requiresConfirmation: false,
      decision,
      result,
    });
  }

  // GET /api/export/markdown
  if (method === "GET" && pathname === "/api/export/markdown") {
    const chatId = url.searchParams.get("chatId") ?? undefined;
    const spaceId = url.searchParams.get("spaceId") ?? undefined;
    const visRaw = url.searchParams.get("visibility") ?? undefined;
    const parsedVis = visRaw ? MemoryVisibilitySchema.safeParse(visRaw) : null;
    if (hideDm && chatId && dmChatIdSet.has(chatId)) {
      return jsonResp(403, { error: "dm_export_hidden_in_team_console" });
    }
    const snapshot = await store.getGraphSnapshot({
      ...(chatId ? { chatId } : {}),
      ...(dmChatIds.length > 0 ? { excludeChatIds: dmChatIds } : {}),
      ...(spaceId ? { spaceId } : {}),
      ...(parsedVis?.success
        ? { visibility: parsedVis.data as MemoryVisibility }
        : {}),
    });
    const botName = options.getBotName?.() ?? "Tars";
    const md = exportKnowledgeMarkdown(snapshot, {
      title: `${botName} 团队记忆与知识图谱`,
    });
    return {
      status: 200,
      headers: {
        "content-type": "text/markdown; charset=utf-8",
        "cache-control": "no-store",
      },
      body: md,
    };
  }

  return jsonResp(404, { error: "Not found" });
}
