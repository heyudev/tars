import { describe, expect, it, vi } from "vitest";
import {
  AmbientCollector,
  buildAmbientExtractionMessages,
  PolicyConfigSchema,
  resolveEffectiveChatPolicy,
  resolveToolPolicyDecision,
  TarsPipeline,
  VirtualClock,
  type ChannelAdapter,
  type ModelClient,
  type Scope,
  type ToolExecutionRequest,
  type ToolGateway,
  type ToolSpec,
} from "../../src/core/index.js";
import {
  extractFeishuDocUrls,
  FEISHU_TOOL_SPECS,
  LarkCliToolGateway,
} from "../../src/adapters/feishu/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";

const docFetchSpec: ToolSpec = FEISHU_TOOL_SPECS.find(
  (t) => t.name === "feishu_doc_fetch",
)!;
const driveSearchSpec: ToolSpec = FEISHU_TOOL_SPECS.find(
  (t) => t.name === "feishu_drive_search",
)!;
const docCreateSpec: ToolSpec = FEISHU_TOOL_SPECS.find(
  (t) => t.name === "feishu_doc_create",
)!;

describe("Hybrid Identity & L2 Tool Policy (Option 3)", () => {
  const scope: Scope = {
    workspaceId: "ws_1",
    channel: "feishu",
    chatId: "oc_group",
  };

  it("enforces bot identity in group chats even for privileged admins and blocks user-only tools in groups", () => {
    const groupDocRead = resolveToolPolicyDecision({
      tool: docFetchSpec,
      scope,
      actorId: "ou_admin",
      isDirectMessage: false,
      requestedIdentity: "user",
      toolsEnabled: true,
      privilegedUserOpenIds: ["ou_admin"],
      autoExecuteL2Tools: [],
    });
    expect(groupDocRead.allowed).toBe(true);
    expect(groupDocRead.identity).toBe("bot");
    expect(groupDocRead.requireConfirmation).toBe(false);

    const groupDriveSearch = resolveToolPolicyDecision({
      tool: driveSearchSpec,
      scope,
      actorId: "ou_admin",
      isDirectMessage: false,
      requestedIdentity: "user",
      toolsEnabled: true,
      privilegedUserOpenIds: ["ou_admin"],
      autoExecuteL2Tools: [],
    });
    expect(groupDriveSearch.allowed).toBe(false);
    expect(groupDriveSearch.reason).toBe(
      "tool_requires_user_identity_disallowed_in_group",
    );
  });

  it("allows privileged admin to use user identity in DM, while non-privileged users stay bot-only", () => {
    const dmAdmin = resolveToolPolicyDecision({
      tool: driveSearchSpec,
      scope,
      actorId: "ou_admin",
      isDirectMessage: true,
      toolsEnabled: true,
      privilegedUserOpenIds: ["ou_admin"],
      autoExecuteL2Tools: [],
    });
    expect(dmAdmin.allowed).toBe(true);
    expect(dmAdmin.identity).toBe("user");

    const dmNormalUser = resolveToolPolicyDecision({
      tool: driveSearchSpec,
      scope,
      actorId: "ou_regular",
      isDirectMessage: true,
      toolsEnabled: true,
      privilegedUserOpenIds: ["ou_admin"],
      autoExecuteL2Tools: [],
    });
    expect(dmNormalUser.allowed).toBe(false);
    expect(dmNormalUser.reason).toBe("tool_requires_privileged_user_identity");
  });

  it("requires confirmation card by default for L2 write tools, unless explicitly allowlisted", () => {
    const defaultL2 = resolveToolPolicyDecision({
      tool: docCreateSpec,
      scope,
      actorId: "ou_admin",
      isDirectMessage: false,
      toolsEnabled: true,
      privilegedUserOpenIds: ["ou_admin"],
      autoExecuteL2Tools: [],
    });
    expect(defaultL2.allowed).toBe(true);
    expect(defaultL2.identity).toBe("bot");
    expect(defaultL2.requireConfirmation).toBe(true);

    const allowlistedL2 = resolveToolPolicyDecision({
      tool: docCreateSpec,
      scope,
      actorId: "ou_admin",
      isDirectMessage: false,
      toolsEnabled: true,
      privilegedUserOpenIds: ["ou_admin"],
      autoExecuteL2Tools: ["feishu_doc_create"],
    });
    expect(allowlistedL2.allowed).toBe(true);
    expect(allowlistedL2.requireConfirmation).toBe(false);
  });
});

describe("TarsPipeline L2 Confirmation Card Lifecycle", () => {
  it("sends confirmation card for L2 write tool, executes on confirm, skips on cancel, and rejects after TTL expiry", async () => {
    const clock = new VirtualClock(1_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });
    const sentCards: Array<{ confirmationId: string; toolName: string }> = [];
    const sentMessages: string[] = [];
    const executedCalls: ToolExecutionRequest[] = [];

    const channel: ChannelAdapter = {
      kind: "feishu",
      getCapabilities: () => ({
        groupAllMessages: true,
        threads: true,
        reactions: true,
        interactiveCards: true,
        streamingCard: true,
      }),
      start: async () => {},
      stop: async () => {},
      sendAction: async (input) => {
        sentMessages.push(input.action.content);
        return { messageId: "om_msg" };
      },
      sendToolConfirmationCard: async (input) => {
        sentCards.push({
          confirmationId: input.confirmationId,
          toolName: input.toolName,
        });
        return { messageId: `om_card_${sentCards.length}` };
      },
    };

    const gateway: ToolGateway = {
      listTools: () => FEISHU_TOOL_SPECS,
      getStatus: async () => ({
        available: true,
        binary: "lark-cli",
        version: "1.0.95",
        installedSkills: [],
      }),
      execute: async (req) => {
        executedCalls.push(req);
        return {
          ok: true,
          toolName: req.toolName,
          identityUsed: req.identity,
          summary: "已创建云文档",
        };
      },
    };

    const modelClient: ModelClient = {
      decideStructured: async () => {
        throw new Error("not used");
      },
      generateStream: async function* () {
        yield "";
      },
    };

    const policy = PolicyConfigSchema.parse({
      defaults: {
        mode: "live",
        tools: {
          enabled: true,
          autoExecuteL2Tools: [],
          confirmationTtlMs: 60_000,
        },
      },
      chats: {
        oc_dev: { enabled: true },
      },
    });

    const pipeline = new TarsPipeline({
      channel,
      eventStore: store,
      windowStore: store,
      outboxStore: store,
      toolGateway: gateway,
      toolConfirmationStore: store,
      modelClient,
      getPolicy: () => policy,
      clock,
    });

    try {
      const scope: Scope = {
        workspaceId: "ws_1",
        channel: "feishu",
        chatId: "oc_dev",
      };

      // 1) Propose L2 doc create -> awaits confirmation, does NOT execute yet.
      const p1 = await pipeline.proposeOrExecuteTool({
        scope,
        actorId: "ou_user1",
        isDirectMessage: false,
        toolName: "feishu_doc_create",
        args: { title: "发布复盘", markdown: "# 复盘" },
        summary: "创建发布复盘文档",
      });
      expect(p1.status).toBe("awaiting_confirmation");
      if (p1.status !== "awaiting_confirmation") return;
      const confId1 = p1.confirmation.confirmationId;
      expect(executedCalls).toHaveLength(0);
      expect(sentCards).toHaveLength(1);

      // Click Confirm -> executes with bot identity & marks executed.
      const ack1 = await pipeline.handleEvent({
        eventId: "evt_confirm_1",
        kind: "card.action",
        occurredAtMs: 1_005_000,
        scope,
        actor: { id: "ou_user1", kind: "user" },
        cardActionKey: "tool_confirm",
        cardActionValue: { confirmation_id: confId1 },
      });
      expect(ack1.ack?.toast?.type).toBe("info");
      expect(ack1.ack?.toast?.content).toContain("已确认");
      await pipeline.ingestor.flushPending();
      expect(executedCalls).toHaveLength(1);
      expect(executedCalls[0]?.identity).toBe("bot");
      const rec1 = await store.getConfirmation(confId1);
      expect(rec1?.status).toBe("executed");

      // 2) Cancel flow.
      const p2 = await pipeline.proposeOrExecuteTool({
        scope,
        actorId: "ou_user1",
        isDirectMessage: false,
        toolName: "feishu_task_create",
        args: { summary: "补齐告警" },
        summary: "创建待办任务",
      });
      expect(p2.status).toBe("awaiting_confirmation");
      if (p2.status !== "awaiting_confirmation") return;
      const confId2 = p2.confirmation.confirmationId;
      const ack2 = await pipeline.handleEvent({
        eventId: "evt_cancel_2",
        kind: "card.action",
        occurredAtMs: 1_010_000,
        scope,
        actor: { id: "ou_user1", kind: "user" },
        cardActionKey: "tool_cancel",
        cardActionValue: { confirmation_id: confId2 },
      });
      expect(ack2.ack?.toast?.content).toContain("已取消");
      await pipeline.ingestor.flushPending();
      expect(executedCalls).toHaveLength(1);
      expect((await store.getConfirmation(confId2))?.status).toBe("cancelled");

      // 3) TTL Expiry flow.
      const p3 = await pipeline.proposeOrExecuteTool({
        scope,
        actorId: "ou_user1",
        isDirectMessage: false,
        toolName: "feishu_doc_append",
        args: { doc: "doc_1", markdown: "追加内容" },
        summary: "追加文档",
      });
      expect(p3.status).toBe("awaiting_confirmation");
      if (p3.status !== "awaiting_confirmation") return;
      const confId3 = p3.confirmation.confirmationId;
      clock.advanceByMs(120_000);
      const ack3 = await pipeline.handleEvent({
        eventId: "evt_expired_3",
        kind: "card.action",
        occurredAtMs: clock.nowMs(),
        scope,
        actor: { id: "ou_user1", kind: "user" },
        cardActionKey: "tool_confirm",
        cardActionValue: { confirmation_id: confId3 },
      });
      expect(ack3.ack?.toast?.type).toBe("info");
      await pipeline.ingestor.flushPending();
      expect(executedCalls).toHaveLength(1);
      expect((await store.getConfirmation(confId3))?.status).toBe("expired");
      expect(sentMessages.some((m) => m.includes("过期"))).toBe(true);
    } finally {
      store.close();
    }
  });
});

describe("LarkCliToolGateway parameterized argv & Source-Language fidelity", () => {
  it("invokes lark-cli with parameterized argv (no shell) and disables proxy env vars", async () => {
    const runner = vi.fn(async (_bin, _args, opts) => {
      expect(opts.env.LARK_CLI_NO_PROXY).toBe("1");
      expect(opts.env.HTTPS_PROXY).toBeUndefined();
      return {
        stdout: JSON.stringify({
          title: "测试文档",
          markdown: "# 核心结论\n默认灰度 10%",
        }),
        stderr: "",
      };
    });

    const gw = new LarkCliToolGateway({
      binary: "lark-cli",
      disableProxy: true,
      runner,
    });

    const res = await gw.execute({
      toolName: "feishu_doc_fetch",
      identity: "bot",
      args: { doc: "https://example.feishu.cn/wiki/WikToken123" },
    });

    expect(res.ok).toBe(true);
    expect(res.textExcerpt).toContain("默认灰度 10%");
    expect(runner).toHaveBeenCalledTimes(1);
    const callArgs = runner.mock.calls[0]?.[1] ?? [];
    expect(callArgs).toEqual([
      "docs",
      "+fetch",
      "--as",
      "bot",
      "--doc-format",
      "markdown",
      "--doc",
      "https://example.feishu.cn/wiki/WikToken123",
    ]);
  });

  it("extracts Feishu docx and wiki URLs cleanly", () => {
    const urls = extractFeishuDocUrls(
      "请参考 https://demo.feishu.cn/wiki/Abc1234567890 和 https://demo.larksuite.com/docx/Doc9876543210。",
    );
    expect(urls).toEqual([
      "https://demo.feishu.cn/wiki/Abc1234567890",
      "https://demo.larksuite.com/docx/Doc9876543210",
    ]);
  });

  it("instructs ambient extractor to strictly preserve original discussion language and ignore bare questions", () => {
    const msgs = buildAmbientExtractionMessages({
      chatName: "研发群",
      nowMs: 1_000,
      events: [
        {
          eventId: "e1",
          kind: "message.received",
          occurredAtMs: 1_000,
          scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_cn" },
          actor: { id: "ou_1", kind: "user" },
          text: "我们决定将发布灰度比例调整为 10%。",
        },
      ],
      existingContext: {
        entities: [],
        relations: [],
        memories: [],
      },
    });
    const sys = msgs[0]?.content ?? "";
    expect(sys).toContain("LANGUAGE RULE (CRITICAL)");
    expect(sys).toContain("NEVER translate Chinese chats into English");
    expect(sys).toContain("bare unanswered questions");
  });
});

describe("Team-wide DM Privacy Isolation (Option 2)", () => {
  it("hard-locks DM policy to visibility=chat and publishSpace=null even when defaults or overrides specify shared", () => {
    const policy = PolicyConfigSchema.parse({
      defaults: {
        mode: "live",
        memorySpaces: {
          ambientCollect: true,
          readableSpaces: ["default"],
          publishSpace: "default",
          defaultVisibility: "shared",
        },
        directMessages: {
          enabled: true,
          mode: "live",
          ambientCollect: true,
          readableSpaces: ["default"],
        },
      },
      chats: {
        oc_dm_listed: {
          enabled: true,
          memorySpaces: {
            publishSpace: "default",
            defaultVisibility: "shared",
          },
        },
      },
    });

    const unlistedDm = resolveEffectiveChatPolicy(policy, "oc_dm_alice", {
      isDirectMessage: true,
    });
    expect(unlistedDm.enabled).toBe(true);
    expect(unlistedDm.mode).toBe("live");
    expect(unlistedDm.memorySpaces.publishSpace).toBeNull();
    expect(unlistedDm.memorySpaces.defaultVisibility).toBe("chat");
    expect(unlistedDm.memorySpaces.readableSpaces).toEqual(["default"]);

    const listedDm = resolveEffectiveChatPolicy(policy, "oc_dm_listed", {
      isDirectMessage: true,
    });
    expect(listedDm.memorySpaces.publishSpace).toBeNull();
    expect(listedDm.memorySpaces.defaultVisibility).toBe("chat");
  });

  it("isolates DM memories per-user, prevents DM from superseding shared team knowledge, and blocks cross-DM/group leakage", async () => {
    const clock = new VirtualClock(5_000_000);
    const store = new SqliteEventStore({ dbPath: ":memory:", clock });

    try {
      // Seed a shared team memory from a group chat.
      const teamMem = await store.upsertMemory({
        workspaceId: "ws_1",
        category: "knowledge",
        knowledgeType: "know_what",
        title: "发版灰度口径",
        content: "全团队标准：默认 10% 金丝雀观察 15 分钟。",
        visibility: "shared",
        spaceId: "default",
        originChatId: "oc_team_group",
        sourceEventIds: [],
        entityIds: [],
        nowMs: 4_000_000,
      });

      // Even if the extraction LLM returns scopeHint:"shared" and updateMode:"supersede" in a DM,
      // AmbientCollector MUST force visibility="chat" and refuse to supersede the shared team memory.
      const modelClient: ModelClient = {
        decideStructured: async ({ schema }) => ({
          value: schema.parse({
            entities: [
              {
                kind: "knowledge",
                name: "个人薪资预算草稿",
                aliases: [],
                summary: "仅个人私聊讨论的草稿",
                status: null,
                scopeHint: "shared",
                confidence: 0.9,
              },
            ],
            relations: [],
            memories: [
              {
                knowledgeType: "know_what",
                secondaryType: "fact_status",
                category: "knowledge",
                topics: ["私密"],
                title: "发版灰度口径",
                content: "我个人草稿想先试 1% 灰度",
                conditions: null,
                evidenceQuote: "我个人草稿想先试 1% 灰度，别发到群里",
                originType: "extracted",
                updateMode: "supersede",
                targetMemoryTitle: "发版灰度口径",
                entityNames: ["个人薪资预算草稿"],
                status: null,
                dueDateIso: null,
                ownerName: null,
                scopeHint: "shared",
              },
            ],
          }),
          model: "triage-model",
          usage: { inputTokens: 10, outputTokens: 10 },
        }),
        generateStream: async function* () {
          yield "";
        },
      };

      const collector = new AmbientCollector({
        memoryStore: store,
        modelClient,
        clock,
      });
      const policy = PolicyConfigSchema.parse({ defaults: { mode: "live" } });
      const dmPolicy = resolveEffectiveChatPolicy(policy, "oc_dm_alice", {
        isDirectMessage: true,
      });

      const res = await collector.collectFromEvents({
        scope: {
          workspaceId: "ws_1",
          channel: "feishu",
          chatId: "oc_dm_alice",
        },
        events: [
          {
            eventId: "evt_dm_1",
            kind: "message.received",
            occurredAtMs: 5_000_000,
            scope: {
              workspaceId: "ws_1",
              channel: "feishu",
              chatId: "oc_dm_alice",
            },
            actor: { id: "ou_alice", kind: "user", displayName: "Alice" },
            isDirectMessage: true,
            text: "我个人草稿想先试 1% 灰度，别发到群里",
          },
        ],
        policy: dmPolicy,
      });

      expect(res.memoriesUpserted).toBe(1);
      expect(res.memoriesSuperseded).toBe(0);

      // Shared team memory remains active and untouched!
      const reloadedTeamMem = await store.getMemory(teamMem.memoryId);
      expect(reloadedTeamMem?.lifecycleState).toBe("active");

      // Alice in her own DM sees BOTH her private DM memory AND the shared team memory.
      const aliceBundle = await store.queryKnowledgeBundleForChat({
        workspaceId: "ws_1",
        chatId: "oc_dm_alice",
        readableSpaces: ["default"],
      });
      expect(aliceBundle.items.map((m) => m.content)).toContain(
        "我个人草稿想先试 1% 灰度",
      );
      expect(aliceBundle.items.map((m) => m.content)).toContain(
        "全团队标准：默认 10% 金丝雀观察 15 分钟。",
      );

      // Team group chat sees ONLY the shared team memory — ZERO DM leakage!
      const groupBundle = await store.queryKnowledgeBundleForChat({
        workspaceId: "ws_1",
        chatId: "oc_team_group",
        readableSpaces: ["default"],
      });
      expect(groupBundle.items).toHaveLength(1);
      expect(groupBundle.items[0]?.memoryId).toBe(teamMem.memoryId);

      // Bob in his own DM also sees ZERO of Alice's DM memories!
      const bobBundle = await store.queryKnowledgeBundleForChat({
        workspaceId: "ws_1",
        chatId: "oc_dm_bob",
        readableSpaces: ["default"],
      });
      expect(bobBundle.items).toHaveLength(1);
      expect(bobBundle.items[0]?.memoryId).toBe(teamMem.memoryId);
    } finally {
      store.close();
    }
  });

  it("supports allowUnlistedGroups for auto-join with 1-week default lookback while still honoring explicit enabled=false blocklist", () => {
    const defaultPolicy = PolicyConfigSchema.parse({});
    expect(defaultPolicy.defaults.allowUnlistedGroups).toBe(false);
    expect(defaultPolicy.defaults.onJoin.historyLookbackHours).toBe(168);
    expect(defaultPolicy.defaults.onJoin.historyLimit).toBe(150);
    expect(
      resolveEffectiveChatPolicy(defaultPolicy, "oc_random_new").enabled,
    ).toBe(false);

    const teamAutoPolicy = PolicyConfigSchema.parse({
      defaults: {
        mode: "live",
        allowUnlistedGroups: true,
      },
      chats: {
        oc_secret_blocked: {
          enabled: false,
        },
      },
    });
    const autoGroup = resolveEffectiveChatPolicy(
      teamAutoPolicy,
      "oc_any_new_group",
    );
    expect(autoGroup.enabled).toBe(true);
    expect(autoGroup.mode).toBe("live");
    expect(autoGroup.onJoin.historyLookbackHours).toBe(168);

    const blockedGroup = resolveEffectiveChatPolicy(
      teamAutoPolicy,
      "oc_secret_blocked",
    );
    expect(blockedGroup.enabled).toBe(false);
  });
});
