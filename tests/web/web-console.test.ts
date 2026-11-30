import { describe, expect, it } from "vitest";
import { PolicyConfigSchema, type ToolGateway } from "../../src/core/index.js";
import { FEISHU_TOOL_SPECS } from "../../src/adapters/feishu/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";
import { dispatchWebConsoleRequest } from "../../src/web/server.js";

describe("Embedded Web Console API & UI", () => {
  it("enforces bearer auth, serves multi-dim Wiki UI HTML, supports governed verify/supersede/bundle simulator, tools API, and exports Markdown & corrections", async () => {
    const store = new SqliteEventStore({ dbPath: ":memory:" });
    const policy = PolicyConfigSchema.parse({
      chats: {
        oc_dev: { name: "Engineering", enabled: true, mode: "live" },
      },
    });
    const mockGateway: ToolGateway = {
      listTools: () => FEISHU_TOOL_SPECS,
      getStatus: async () => ({
        available: true,
        binary: "lark-cli",
        version: "1.0.95",
        installedSkills: [
          { name: "lark-doc", description: "飞书云文档操作" },
          { name: "lark-base", description: "飞书多维表格" },
        ],
      }),
      execute: async (req) => ({
        ok: true,
        toolName: req.toolName,
        identityUsed: req.identity,
        summary: `Executed ${req.toolName}`,
        textExcerpt: "# Mock Result",
      }),
    };
    const opts = {
      store,
      getPolicy: () => policy,
      getBotName: () => "TeamBot",
      toolGateway: mockGateway,
      authToken: "secret-test-token",
    };

    try {
      // 1) UI HTML is served directly without auth (prompts client-side for token).
      const uiRes = await dispatchWebConsoleRequest(
        { method: "GET", url: "/" },
        opts,
      );
      expect(uiRes.status).toBe(200);
      expect(uiRes.body).toContain("TeamBot");
      expect(uiRes.body).toContain("结构化 Wiki");
      expect(uiRes.body).toContain("3+2 分类");
      expect(uiRes.body).toContain("飞书技能 &amp; L2 审批");
      expect(uiRes.body).toContain("关系图谱");
      expect(uiRes.body).toContain("群视角");

      // 2) API rejects missing auth token.
      const unauth = await dispatchWebConsoleRequest(
        { method: "GET", url: "/api/overview" },
        opts,
      );
      expect(unauth.status).toBe(401);

      const authHeaders = {
        authorization: "Bearer secret-test-token",
      };

      // 3) Create entity & memory via API.
      const entRes = await dispatchWebConsoleRequest(
        {
          method: "POST",
          url: "/api/entities",
          headers: authHeaders,
          body: JSON.stringify({
            kind: "matter",
            canonicalName: "网关限流改造",
            summary: "大促前完成网关自适应限流上线",
            status: "Open",
            visibility: "shared",
            spaceId: "default",
          }),
        },
        opts,
      );
      expect(entRes.status).toBe(201);
      const createdEnt = JSON.parse(entRes.body) as { entityId: string };

      const memRes = await dispatchWebConsoleRequest(
        {
          method: "POST",
          url: "/api/memories",
          headers: authHeaders,
          body: JSON.stringify({
            knowledgeType: "know_how",
            category: "knowledge",
            title: "发布灰度标准",
            conditions: "常规服务发布",
            topics: ["发布", "灰度"],
            content: "默认 10% 金丝雀观察 15 分钟再全量。",
            entityIds: [createdEnt.entityId],
            visibility: "shared",
            spaceId: "default",
          }),
        },
        opts,
      );
      expect(memRes.status).toBe(201);
      const createdMem = JSON.parse(memRes.body) as {
        memoryId: string;
        knowledgeType: string;
        trustState: string;
      };
      expect(createdMem.knowledgeType).toBe("know_how");
      expect(createdMem.trustState).toBe("verified");

      // 4) Pin & verify & supersede memory via API -> logs corrections!
      const patchRes = await dispatchWebConsoleRequest(
        {
          method: "PATCH",
          url: `/api/memories/${createdMem.memoryId}`,
          headers: authHeaders,
          body: JSON.stringify({ pinned: true }),
        },
        opts,
      );
      expect(patchRes.status).toBe(200);

      const supersedeRes = await dispatchWebConsoleRequest(
        {
          method: "POST",
          url: `/api/memories/${createdMem.memoryId}/supersede`,
          headers: authHeaders,
          body: JSON.stringify({
            content: "更新口径：默认 5% 金丝雀观察 15 分钟再全量。",
            reason: "架构评审更新",
          }),
        },
        opts,
      );
      expect(supersedeRes.status).toBe(201);
      const sup = JSON.parse(supersedeRes.body) as {
        next: { memoryId: string; lifecycleState: string };
        previous: { lifecycleState: string };
      };
      expect(sup.next.lifecycleState).toBe("active");
      expect(sup.previous.lifecycleState).toBe("superseded");

      // 5) Chat-perspective simulator returns active bundle with coverage notice.
      const bundleRes = await dispatchWebConsoleRequest(
        {
          method: "GET",
          url: "/api/bundle?chatId=oc_dev",
          headers: authHeaders,
        },
        opts,
      );
      expect(bundleRes.status).toBe(200);
      const bundle = JSON.parse(bundleRes.body) as {
        items: Array<{ memoryId: string; content: string }>;
        meta: { coverageLedger: { blindSpotNotice: string } };
      };
      expect(bundle.items).toHaveLength(1);
      expect(bundle.items[0]?.memoryId).toBe(sup.next.memoryId);
      expect(bundle.meta.coverageLedger.blindSpotNotice).toContain("oc_dev");

      // 6) Corrections endpoint exports JSONL for replay tuning.
      const corrRes = await dispatchWebConsoleRequest(
        {
          method: "GET",
          url: "/api/corrections?format=jsonl",
          headers: authHeaders,
        },
        opts,
      );
      expect(corrRes.status).toBe(200);
      expect(corrRes.body).toContain('"action":"supersede"');

      // 7) Markdown export reflects governed sections & pinned new version.
      const mdRes = await dispatchWebConsoleRequest(
        { method: "GET", url: "/api/export/markdown", headers: authHeaders },
        opts,
      );
      expect(mdRes.status).toBe(200);
      expect(mdRes.body).toContain("[[网关限流改造]]");
      expect(mdRes.body).toContain("📌 发布灰度标准");
      expect(mdRes.body).toContain("supersedes");

      // 8) Tools status & L1/L2 execution endpoints.
      const toolStatusRes = await dispatchWebConsoleRequest(
        { method: "GET", url: "/api/tools/status", headers: authHeaders },
        opts,
      );
      expect(toolStatusRes.status).toBe(200);
      const ts = JSON.parse(toolStatusRes.body) as {
        enabled: boolean;
        status: { available: boolean; installedSkills: unknown[] };
        tools: unknown[];
      };
      expect(ts.enabled).toBe(true);
      expect(ts.status.available).toBe(true);
      expect(ts.tools.length).toBeGreaterThanOrEqual(16);

      // L2 write without confirm:true returns requiresConfirmation=true.
      const l2GateRes = await dispatchWebConsoleRequest(
        {
          method: "POST",
          url: "/api/tools/execute",
          headers: authHeaders,
          body: JSON.stringify({
            toolName: "feishu_doc_create",
            args: { title: "Wiki 快照", markdown: "# hello" },
          }),
        },
        opts,
      );
      expect(l2GateRes.status).toBe(200);
      expect(
        (JSON.parse(l2GateRes.body) as { requiresConfirmation: boolean })
          .requiresConfirmation,
      ).toBe(true);

      // L2 write with confirm:true executes and persists audit record.
      const l2ExecRes = await dispatchWebConsoleRequest(
        {
          method: "POST",
          url: "/api/tools/execute",
          headers: authHeaders,
          body: JSON.stringify({
            toolName: "feishu_doc_create",
            confirm: true,
            args: { title: "Wiki 快照", markdown: "# hello" },
          }),
        },
        opts,
      );
      expect(l2ExecRes.status).toBe(200);
      const l2Exec = JSON.parse(l2ExecRes.body) as {
        requiresConfirmation: boolean;
        result: { ok: boolean; identityUsed: string };
      };
      expect(l2Exec.requiresConfirmation).toBe(false);
      expect(l2Exec.result.ok).toBe(true);
      expect(l2Exec.result.identityUsed).toBe("user");
      expect((await store.listConfirmations(10)).length).toBe(1);

      // 9) Delete entity cleanly.
      const delRes = await dispatchWebConsoleRequest(
        {
          method: "DELETE",
          url: `/api/entities/${createdEnt.entityId}`,
          headers: authHeaders,
        },
        opts,
      );
      expect(delRes.status).toBe(200);
    } finally {
      store.close();
    }
  });

  it("hides private DM memories, entities, traces, exports, and bundle previews on the team Web Console by default", async () => {
    const store = new SqliteEventStore({ dbPath: ":memory:" });
    const policy = PolicyConfigSchema.parse({
      chats: {
        oc_team: { name: "Team Group", enabled: true, mode: "live" },
      },
    });
    const opts = {
      store,
      getPolicy: () => policy,
      getBotName: () => "Tars",
    };

    try {
      // Persist one DM event + one private DM memory + one shared team memory.
      await store.recordEventIfNew({
        eventId: "evt_dm_secret",
        kind: "message.received",
        occurredAtMs: 1_000,
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_dm_alice" },
        actor: { id: "ou_alice", kind: "user" },
        isDirectMessage: true,
        text: "这是我的私人备忘",
      });
      await store.upsertMemory({
        workspaceId: "ws_1",
        category: "knowledge",
        knowledgeType: "know_what",
        title: "私人备忘",
        content: "绝密私人备忘内容",
        visibility: "chat",
        originChatId: "oc_dm_alice",
        sourceEventIds: ["evt_dm_secret"],
        entityIds: [],
        nowMs: 1_000,
      });
      await store.upsertMemory({
        workspaceId: "ws_1",
        category: "knowledge",
        knowledgeType: "know_what",
        title: "团队公开规范",
        content: "公开规范正文",
        visibility: "shared",
        spaceId: "default",
        originChatId: "oc_team",
        sourceEventIds: [],
        entityIds: [],
        nowMs: 1_100,
      });

      const ovRes = await dispatchWebConsoleRequest(
        { method: "GET", url: "/api/overview" },
        opts,
      );
      const ov = JSON.parse(ovRes.body) as {
        counts: { memories: number };
        dmPrivacyGuard: { hideDmInTeamConsole: boolean; hiddenDmChatCount: number };
      };
      expect(ov.dmPrivacyGuard.hideDmInTeamConsole).toBe(true);
      expect(ov.dmPrivacyGuard.hiddenDmChatCount).toBe(1);
      expect(ov.counts.memories).toBe(1);

      const graphRes = await dispatchWebConsoleRequest(
        { method: "GET", url: "/api/graph" },
        opts,
      );
      expect(graphRes.body).toContain("团队公开规范");
      expect(graphRes.body).not.toContain("绝密私人备忘内容");

      const mdRes = await dispatchWebConsoleRequest(
        { method: "GET", url: "/api/export/markdown" },
        opts,
      );
      expect(mdRes.body).toContain("团队公开规范");
      expect(mdRes.body).not.toContain("绝密私人备忘内容");

      const dmBundleRes = await dispatchWebConsoleRequest(
        { method: "GET", url: "/api/bundle?chatId=oc_dm_alice" },
        opts,
      );
      expect(dmBundleRes.status).toBe(403);
    } finally {
      store.close();
    }
  });
});
