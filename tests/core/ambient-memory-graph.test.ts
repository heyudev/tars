import { describe, expect, it } from "vitest";
import {
  AmbientCollector,
  exportKnowledgeMarkdown,
  PolicyConfigSchema,
  resolveEffectiveChatPolicy,
  VirtualClock,
  type ModelClient,
} from "../../src/core/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";

describe("Governed ambient memory graph & unified KnowledgeBundle", () => {
  it("links cross-chat fragments, enforces verbatim grounding, tracks supersedes/conflicts, and enforces evidence-level permissions", async () => {
    const clock = new VirtualClock(40_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });

    const policy = PolicyConfigSchema.parse({
      defaults: { mode: "live", proactiveLevel: "proactive" },
      chats: {
        oc_backend: {
          name: "Backend",
          enabled: true,
          memorySpaces: {
            ambientCollect: true,
            readableSpaces: ["release"],
            publishSpace: "release",
            defaultVisibility: "shared",
          },
        },
        oc_ops: {
          name: "Ops Release",
          enabled: true,
          memorySpaces: {
            ambientCollect: true,
            readableSpaces: ["release"],
            publishSpace: "release",
            defaultVisibility: "shared",
          },
        },
        oc_private_hr: {
          name: "Private HR",
          enabled: true,
          memorySpaces: {
            ambientCollect: true,
            readableSpaces: [],
            publishSpace: null,
            defaultVisibility: "chat",
          },
        },
      },
    });

    let callIndex = 0;
    const modelClient: ModelClient = {
      decideStructured: async ({ schema }) => {
        callIndex += 1;
        if (callIndex === 1) {
          // Call 1: Backend group defines initial canary rule (10%) + includes one fabricated claim (must be dropped!).
          return {
            value: schema.parse({
              entities: [
                {
                  kind: "matter",
                  name: "灰度回滚脚本验证",
                  aliases: ["回滚脚本"],
                  summary: "周五发版前需要完成灰度回滚脚本验证",
                  status: "NeedsOwner",
                  scopeHint: "shared",
                  confidence: 0.9,
                },
              ],
              relations: [],
              memories: [
                {
                  knowledgeType: "know_what",
                  secondaryType: "rule_policy",
                  category: "decision",
                  topics: ["发布", "灰度"],
                  title: "灰度比例口径",
                  content: "常规发布默认先放 10% 灰度流量观察 15 分钟。",
                  conditions: "测试环境常规发布",
                  evidenceQuote: "常规发布先放 10% 灰度流量观察 15 分钟",
                  originType: "extracted",
                  updateMode: "new",
                  entityNames: ["灰度回滚脚本验证"],
                  scopeHint: "shared",
                },
                {
                  // Fabricated claim not present in transcript -> MUST be rejected!
                  knowledgeType: "know_what",
                  category: "knowledge",
                  title: "编造的 SLA 规定",
                  content: "系统要求 99.9999% 可用性",
                  evidenceQuote: "完全不存在于聊天记录的虚构原句",
                  originType: "extracted",
                  updateMode: "new",
                  scopeHint: "shared",
                },
              ],
            }),
            model: "triage-model",
            usage: { inputTokens: 80, outputTokens: 40 },
          };
        }
        if (callIndex === 2) {
          // Call 2: Ops group supersedes canary rule to 5% + Alice claims ownership.
          return {
            value: schema.parse({
              entities: [
                {
                  kind: "matter",
                  name: "灰度回滚脚本验证",
                  aliases: ["周五回滚演练"],
                  summary: "Alice 已在 Ops 群认领周五灰度回滚验证",
                  status: "Open",
                  scopeHint: "shared",
                  confidence: 0.95,
                },
                {
                  kind: "person",
                  name: "Alice",
                  summary: "SRE 负责人",
                  scopeHint: "shared",
                },
              ],
              relations: [
                {
                  fromName: "Alice",
                  toName: "灰度回滚脚本验证",
                  relationType: "owns",
                  summary: "Alice 认领了灰度回滚脚本验证",
                  confidence: 0.95,
                },
              ],
              memories: [
                {
                  knowledgeType: "know_what",
                  secondaryType: "rule_policy",
                  category: "decision",
                  topics: ["发布", "灰度"],
                  title: "灰度比例口径",
                  content: "最新评审决定：核心接口发布改为先放 5% 灰度流量。",
                  conditions: "测试环境常规发布",
                  evidenceQuote: "核心接口发布改为先放 5% 灰度流量",
                  originType: "extracted",
                  updateMode: "supersede",
                  targetMemoryTitle: "灰度比例口径",
                  entityNames: ["Alice", "灰度回滚脚本验证"],
                  ownerName: "Alice",
                  dueDateIso: "2026-12-04",
                  scopeHint: "shared",
                },
              ],
            }),
            model: "triage-model",
            usage: { inputTokens: 90, outputTokens: 50 },
          };
        }
        if (callIndex === 3) {
          // Call 3: Unresolved dispute on rollback window -> marks BOTH memories disputed!
          return {
            value: schema.parse({
              entities: [],
              relations: [],
              memories: [
                {
                  knowledgeType: "know_what",
                  secondaryType: "rule_policy",
                  category: "decision",
                  topics: ["发布", "灰度"],
                  title: "灰度比例口径（研发异议）",
                  content: "研发认为 5% 流量太小，建议维持 20% 灰度。",
                  conditions: "测试环境常规发布",
                  evidenceQuote: "5% 流量太小，建议维持 20% 灰度",
                  originType: "extracted",
                  updateMode: "dispute",
                  targetMemoryTitle: "灰度比例口径",
                  entityNames: ["灰度回滚脚本验证"],
                  scopeHint: "shared",
                },
              ],
            }),
            model: "triage-model",
            usage: { inputTokens: 85, outputTokens: 45 },
          };
        }
        // Call 4: Private HR chat attempts scopeHint: "shared", forced to visibility="chat".
        return {
          value: schema.parse({
            entities: [
              {
                kind: "decision",
                name: "Q4 调薪预算",
                summary: "HR 内部机密调薪方案",
                scopeHint: "shared",
                confidence: 0.9,
              },
            ],
            relations: [],
            memories: [
              {
                knowledgeType: "know_what",
                secondaryType: "decision_commitment",
                category: "decision",
                title: "Q4 调薪机密决议",
                content: "仅 HR 群内可见，严禁外泄。",
                evidenceQuote: "Q4 调薪预算已确定，仅内部知晓",
                originType: "extracted",
                updateMode: "new",
                entityNames: ["Q4 调薪预算"],
                scopeHint: "shared",
              },
            ],
          }),
          model: "triage-model",
          usage: { inputTokens: 70, outputTokens: 30 },
        };
      },
      generateStream: async function* () {
        yield "";
      },
    };

    const collector = new AmbientCollector({
      memoryStore: store,
      modelClient,
      clock,
    });

    try {
      // 1) Backend chat: initial rule + fabricated claim rejected.
      const r1 = await collector.collectFromEvents({
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_backend" },
        policy: resolveEffectiveChatPolicy(policy, "oc_backend"),
        events: [
          {
            eventId: "evt_b1",
            kind: "message.received",
            occurredAtMs: 40_000_000,
            scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_backend" },
            actor: { id: "ou_bob", kind: "user", displayName: "Bob" },
            messageId: "om_b1",
            text: "常规发布先放 10% 灰度流量观察 15 分钟，周五发版的回滚脚本还没验证",
          },
        ],
      });
      expect(r1.memoriesUpserted).toBe(1);
      expect(r1.memoriesRejectedUngrounded).toBe(1);

      // 2) Ops chat: supersedes old rule to 5% + Alice owns matter.
      clock.advanceByMs(5_000);
      const r2 = await collector.collectFromEvents({
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_ops" },
        policy: resolveEffectiveChatPolicy(policy, "oc_ops"),
        events: [
          {
            eventId: "evt_o1",
            kind: "message.received",
            occurredAtMs: 40_005_000,
            scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_ops" },
            actor: { id: "ou_alice", kind: "user", displayName: "Alice" },
            messageId: "om_o1",
            text: "核心接口发布改为先放 5% 灰度流量，灰度回滚脚本验证我来负责",
          },
        ],
      });
      expect(r2.memoriesSuperseded).toBe(1);

      // 3) Backend chat raises competing opinion -> conflict marked!
      clock.advanceByMs(5_000);
      const r3 = await collector.collectFromEvents({
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_backend" },
        policy: resolveEffectiveChatPolicy(policy, "oc_backend"),
        events: [
          {
            eventId: "evt_b2",
            kind: "message.received",
            occurredAtMs: 40_010_000,
            scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_backend" },
            actor: { id: "ou_bob", kind: "user", displayName: "Bob" },
            messageId: "om_b2",
            text: "5% 流量太小，建议维持 20% 灰度",
          },
        ],
      });
      expect(r3.conflictsMarked).toBe(1);

      // 4) Private HR chat -> strictly isolated!
      clock.advanceByMs(5_000);
      await collector.collectFromEvents({
        scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_private_hr" },
        policy: resolveEffectiveChatPolicy(policy, "oc_private_hr"),
        events: [
          {
            eventId: "evt_hr1",
            kind: "message.received",
            occurredAtMs: 40_015_000,
            scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_private_hr" },
            actor: { id: "ou_hr", kind: "user", displayName: "HR" },
            messageId: "om_hr1",
            text: "Q4 调薪预算已确定，仅内部知晓",
          },
        ],
      });

      // 5) Also test evidence-level partial restriction graceful degradation:
      // A shared memory backed by BOTH a shared release evidence AND a private HR evidence.
      await store.upsertMemory({
        workspaceId: "ws_1",
        category: "knowledge",
        knowledgeType: "know_how",
        title: "混合依据安全验证",
        content: "统一变更须走审批流。",
        evidences: [
          {
            eventId: "ev_pub",
            chatId: "oc_ops",
            visibility: "shared",
            spaceId: "release",
            quote: "变更必须走审批流",
            authorId: "Alice",
            occurredAtMs: 40_016_000,
          },
          {
            eventId: "ev_priv",
            chatId: "oc_private_hr",
            visibility: "chat",
            quote: "HR 内部敏感补充依据",
            authorId: "HR",
            occurredAtMs: 40_016_500,
          },
        ],
        visibility: "shared",
        spaceId: "release",
        originChatId: "oc_ops",
        sourceEventIds: ["ev_pub", "ev_priv"],
        entityIds: [],
        nowMs: 40_016_500,
      });

      // Verify Backend bundle:
      const backendBundle = await store.queryKnowledgeBundleForChat({
        workspaceId: "ws_1",
        chatId: "oc_backend",
        readableSpaces: ["release"],
        enabledChats: [
          { chatId: "oc_backend", name: "Backend", mode: "live" },
          { chatId: "oc_ops", name: "Ops Release", mode: "live" },
        ],
        includeInactive: true,
      });

      // Fabricated claim never stored
      expect(
        backendBundle.items.some((m) => m.title.includes("编造")),
      ).toBe(false);
      // Old version marked superseded; new version active & disputed with competing view
      expect(
        backendBundle.items.some(
          (m) => m.title === "灰度比例口径" && m.lifecycleState === "superseded",
        ),
      ).toBe(true);
      expect(backendBundle.meta.activeConflicts).toHaveLength(1);
      expect(backendBundle.meta.coverageLedger.blindSpotNotice).toContain(
        "release",
      );

      // Private HR decision completely invisible to Backend
      expect(
        backendBundle.items.some((m) => m.title.includes("调薪")),
      ).toBe(false);

      // Evidence-level graceful degradation: Backend sees ONLY the authorized release evidence, NEVER the private HR evidence!
      const mixed = backendBundle.items.find(
        (m) => m.title === "混合依据安全验证",
      );
      expect(mixed?.evidences).toHaveLength(1);
      expect(mixed?.evidences[0]?.eventId).toBe("ev_pub");

      // Aggregated member profile for Alice shows owned matter + open commitment!
      const aliceProfile = backendBundle.memberProfiles.find(
        (p) => p.displayName === "Alice",
      );
      expect(aliceProfile?.ownedMatters).toContain("灰度回滚脚本验证");
      expect(aliceProfile?.commitments.open).toBeGreaterThanOrEqual(1);

      // Private HR sees its own private decision and ONLY its own evidence on mixed item (not release shared items).
      const hrBundle = await store.queryKnowledgeBundleForChat({
        workspaceId: "ws_1",
        chatId: "oc_private_hr",
        readableSpaces: [],
      });
      expect(
        hrBundle.items.some((m) => m.title === "Q4 调薪机密决议"),
      ).toBe(true);
      expect(
        hrBundle.items.some((m) => m.title === "灰度比例口径"),
      ).toBe(false);
      const hrMixed = hrBundle.items.find((m) => m.title === "混合依据安全验证");
      expect(hrMixed?.evidences).toHaveLength(1);
      expect(hrMixed?.evidences[0]?.eventId).toBe("ev_priv");

      // Markdown export renders Mermaid graph, Know-what/Know-how sections, and version/conflict lineage.
      const fullGraph = await store.getGraphSnapshot({ workspaceId: "ws_1" });
      const md = exportKnowledgeMarkdown(fullGraph, { bundle: backendBundle });
      expect(md).toContain("```mermaid");
      expect(md).toContain("未决争议告警");
      expect(md).toContain("Know-what");
      expect(md).toContain("supersedes");
      expect(md).toContain("conflicts_with");
    } finally {
      store.close();
    }
  });
});
