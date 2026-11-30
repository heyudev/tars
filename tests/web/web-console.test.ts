import { describe, expect, it } from "vitest";
import { PolicyConfigSchema } from "../../src/core/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";
import { dispatchWebConsoleRequest } from "../../src/web/server.js";

describe("Embedded Web Console API & UI", () => {
  it("enforces bearer auth, serves UI HTML, supports governed verify/supersede/bundle simulator, and exports Markdown & corrections", async () => {
    const store = new SqliteEventStore({ dbPath: ":memory:" });
    const policy = PolicyConfigSchema.parse({
      chats: {
        oc_dev: { name: "Engineering", enabled: true, mode: "live" },
      },
    });
    const opts = {
      store,
      getPolicy: () => policy,
      getBotName: () => "TeamBot",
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

      // 8) Delete entity cleanly.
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
});
