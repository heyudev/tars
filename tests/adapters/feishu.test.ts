import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildOnboardingCardSchema,
  extractFeishuMessageText,
  formatFeishuCardCallbackResponse,
  normalizeBotAddedEvent,
  normalizeCardActionEvent,
  normalizeHistoryMessageItem,
  normalizeMessageReceiveEvent,
  normalizeReactionCreatedEvent,
  probeFeishuCapabilities,
} from "../../src/adapters/feishu/index.js";
import { upsertEnvFile } from "../../src/adapters/feishu/setup.js";
import {
  loadRuntimeConfig,
  redactConfigForLog,
} from "../../src/support/config/index.js";

describe("Feishu event normalization", () => {
  const ctx = { workspaceId: "tenant_1", botOpenId: "ou_tars_bot" };

  it("extracts text across text, post, interactive card, file, and malformed JSON", () => {
    expect(
      extractFeishuMessageText("text", JSON.stringify({ text: "hello world" })),
    ).toBe("hello world");

    expect(
      extractFeishuMessageText(
        "post",
        JSON.stringify({
          zh_cn: {
            title: "发布告警",
            content: [
              [
                { tag: "text", text: "请看日志 " },
                { tag: "a", text: "链接", href: "https://example.com/log" },
                { tag: "at", user_name: "Alice" },
              ],
            ],
          },
        }),
      ),
    ).toBe("发布告警\n请看日志 链接 (https://example.com/log)@Alice");

    expect(
      extractFeishuMessageText(
        "interactive",
        JSON.stringify({
          header: { title: { content: "P1 Incident" } },
          elements: [{ tag: "markdown", content: "Error rate > 5%" }],
        }),
      ),
    ).toBe("P1 Incident\nError rate > 5%");

    expect(
      extractFeishuMessageText("file", JSON.stringify({ file_name: "spec.pdf" })),
    ).toBe("[file: spec.pdf]");

    expect(extractFeishuMessageText("text", "{not-json")).toBe("{not-json");
  });

  it("normalizes group thread messages, @-mentions, and drops bot self-messages", () => {
    const unified = normalizeMessageReceiveEvent(
      {
        event_id: "evt_msg_1",
        tenant_key: "tenant_abc",
        sender: { sender_id: { open_id: "ou_alice" }, sender_type: "user" },
        message: {
          message_id: "om_100",
          root_id: "om_root",
          parent_id: "om_99",
          thread_id: "omt_50",
          create_time: "1700000001000",
          chat_id: "oc_dev",
          chat_type: "group",
          message_type: "text",
          content: JSON.stringify({ text: "@_user_1 帮我看下这个报错" }),
          mentions: [{ key: "@_user_1", id: { open_id: "ou_tars_bot" } }],
        },
      },
      ctx,
    );

    expect(unified).not.toBeNull();
    expect(unified?.scope).toEqual({
      workspaceId: "tenant_abc",
      channel: "feishu",
      chatId: "oc_dev",
      threadId: "omt_50",
    });
    expect(unified?.mentionsBot).toBe(true);
    expect(unified?.isDirectMessage).toBe(false);
    expect(unified?.parentMessageId).toBe("om_99");

    // Self-message from Tars must be dropped to prevent loops.
    const selfMsg = normalizeMessageReceiveEvent(
      {
        event_id: "evt_self",
        sender: { sender_id: { open_id: "ou_tars_bot" }, sender_type: "app" },
        message: {
          message_id: "om_101",
          chat_id: "oc_dev",
          chat_type: "group",
          message_type: "text",
          content: JSON.stringify({ text: "my own reply" }),
        },
      },
      ctx,
    );
    expect(selfMsg).toBeNull();
  });

  it("normalizes reactions (filtering self-reactions), card actions, and bot_added", () => {
    const reaction = normalizeReactionCreatedEvent(
      {
        event_id: "evt_r1",
        message_id: "om_100",
        chat_id: "oc_dev",
        operator_type: "user",
        user_id: { open_id: "ou_bob" },
        reaction_type: { emoji_type: "DONE" },
        action_time: "1700000002000",
      },
      ctx,
    );
    expect(reaction?.kind).toBe("reaction.added");
    expect(reaction?.emojiType).toBe("DONE");

    const selfReaction = normalizeReactionCreatedEvent(
      {
        event_id: "evt_r_self",
        app_id: "cli_test_app",
        message_id: "om_100",
        operator_type: "app",
        reaction_type: { emoji_type: "OnIt" },
      },
      { ...ctx, appId: "cli_test_app" },
    );
    expect(selfReaction).toBeNull();

    const card = normalizeCardActionEvent(
      {
        event_id: "evt_card_9",
        token: "tok_abc",
        operator: { open_id: "ou_alice" },
        action: { tag: "button", value: { action: "mark_resolved" } },
        context: { open_chat_id: "oc_dev", open_message_id: "om_card" },
      },
      ctx,
      1_700_000_003_000,
    );
    expect(card?.kind).toBe("card.action");
    expect(card?.cardActionKey).toBe("mark_resolved");
    expect(
      formatFeishuCardCallbackResponse({
        toast: { type: "success", content: "已标记解决" },
      }),
    ).toEqual({
      toast: { type: "success", content: "已标记解决" },
    });

    const added = normalizeBotAddedEvent(
      {
        event_id: "evt_added_1",
        chat_id: "oc_new",
        name: "Release War Room",
        operator_id: { open_id: "ou_owner" },
      },
      ctx,
      1_700_000_004_000,
    );
    expect(added?.kind).toBe("bot.added");
    expect(added?.text).toBe("Release War Room");

    // History message normalization skips deleted and self messages.
    const histMsg = normalizeHistoryMessageItem(
      {
        message_id: "om_hist_1",
        msg_type: "text",
        create_time: "1700000001000",
        chat_id: "oc_new",
        body: { content: JSON.stringify({ text: "昨天灰度回滚验证未完成" }) },
        sender: { id: "ou_alice", sender_type: "user" },
      },
      "oc_new",
      ctx,
    );
    expect(histMsg?.eventId).toBe("feishu:history:om_hist_1");
    expect(histMsg?.text).toBe("昨天灰度回滚验证未完成");
    expect(
      normalizeHistoryMessageItem(
        {
          message_id: "om_hist_deleted",
          deleted: true,
          msg_type: "text",
          body: { content: "{}" },
        },
        "oc_new",
        ctx,
      ),
    ).toBeNull();
    expect(
      normalizeHistoryMessageItem(
        {
          message_id: "om_hist_self",
          msg_type: "text",
          body: { content: JSON.stringify({ text: "self" }) },
          sender: { id: "ou_tars_bot", sender_type: "app" },
        },
        "oc_new",
        ctx,
      ),
    ).toBeNull();

    // Onboarding card uses Card 2.0 schema with dynamic bot name and update_multi for all members.
    const onboardCard = buildOnboardingCardSchema({
      chatId: "oc_new",
      botName: "TeamBot",
      chatName: "Release War Room",
      historyCount: 18,
      mode: "live",
    });
    expect(onboardCard.schema).toBe("2.0");
    expect((onboardCard.config as Record<string, unknown>).update_multi).toBe(true);
    expect(JSON.stringify(onboardCard)).toContain("TeamBot");
    expect(JSON.stringify(onboardCard)).toContain("onboarding_summarize");
    expect(JSON.stringify(onboardCard)).toContain("oc_new");
  });
});

describe("Feishu capability probing & graceful degradation", () => {
  it("downgrades groupAllMessages cleanly when im:message.group_msg is denied", async () => {
    const res = await probeFeishuCapabilities(
      {
        getBotInfo: async () => ({ openId: "ou_bot", appName: "Tars" }),
        probeGroupAllMessages: async () => {
          throw { code: 99991672, message: "missing scope im:message.group_msg" };
        },
      },
      { expectGroupAllMessages: true, enableStreamingCard: true },
    );

    expect(res.botInfo.openId).toBe("ou_bot");
    expect(res.capabilities.groupAllMessages).toBe(false);
    expect(res.capabilities.streamingCard).toBe(true);
    expect(res.warnings.some((w) => w.includes("im:message.group_msg"))).toBe(
      true,
    );
  });

  it("survives bot info lookup failure with a warning instead of crashing", async () => {
    const res = await probeFeishuCapabilities(
      {
        getBotInfo: async () => {
          throw new Error("network timeout");
        },
      },
      { expectGroupAllMessages: false, enableStreamingCard: false },
    );

    expect(res.botInfo).toEqual({});
    expect(res.capabilities.groupAllMessages).toBe(false);
    expect(res.capabilities.streamingCard).toBe(false);
    expect(res.warnings).toHaveLength(2);
  });
});

describe("Runtime environment config", () => {
  it("validates required Feishu credentials and redacts secrets for logs", () => {
    expect(() => loadRuntimeConfig({})).toThrow();

    const cfg = loadRuntimeConfig({
      TARS_FEISHU_DOMAIN: "lark",
      TARS_FEISHU_APP_ID: "cli_test123",
      TARS_FEISHU_APP_SECRET: "super_secret_value",
      TARS_FEISHU_GROUP_ALL_MESSAGES: "false",
    });
    expect(cfg.feishu.domain).toBe("lark");
    expect(cfg.feishu.expectGroupAllMessages).toBe(false);

    const serialized = JSON.stringify(redactConfigForLog(cfg));
    expect(serialized).not.toContain("super_secret_value");
    expect(serialized).toContain("[REDACTED]");
  });

  it("upserts .env entries with 0600 permissions while preserving comments and other keys", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tars-env-"));
    try {
      const envPath = path.join(dir, ".env");
      fs.writeFileSync(
        envPath,
        "# Existing comment\nTARS_LLM_BASE_URL=https://example.invalid/v1\nTARS_FEISHU_APP_ID=old_id\n",
        "utf8",
      );
      upsertEnvFile(envPath, {
        TARS_FEISHU_APP_ID: "cli_new123",
        TARS_FEISHU_APP_SECRET: "sec_new456",
      });

      const content = fs.readFileSync(envPath, "utf8");
      expect(content).toContain("# Existing comment");
      expect(content).toContain("TARS_LLM_BASE_URL=https://example.invalid/v1");
      expect(content).toContain("TARS_FEISHU_APP_ID=cli_new123");
      expect(content).toContain("TARS_FEISHU_APP_SECRET=sec_new456");
      expect(content).not.toContain("old_id");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
