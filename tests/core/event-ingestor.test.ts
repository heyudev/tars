import { describe, expect, it } from "vitest";
import { EventIngestor, type UnifiedEvent } from "../../src/core/index.js";
import { SqliteEventStore } from "../../src/support/storage/index.js";

function sampleMessage(eventId: string): UnifiedEvent {
  return {
    eventId,
    kind: "message.received",
    occurredAtMs: 1_700_000_000_000,
    scope: {
      workspaceId: "ws_1",
      channel: "feishu",
      chatId: "oc_1",
    },
    actor: { id: "ou_user1", kind: "user" },
    messageId: `om_${eventId}`,
    text: "Any updates on the release?",
  };
}

describe("EventIngestor", () => {
  it("processes duplicate events strictly once", async () => {
    const store = new SqliteEventStore({ dbPath: ":memory:" });
    const handled: string[] = [];

    const ingestor = new EventIngestor({
      store,
      onAcceptedEvent: async (evt) => {
        handled.push(evt.eventId);
      },
    });

    const first = await ingestor.handleEvent(sampleMessage("evt_same"));
    const second = await ingestor.handleEvent(sampleMessage("evt_same"));
    await ingestor.flushPending();
    store.close();

    expect(first.accepted).toBe(true);
    expect(second.accepted).toBe(false);
    expect(handled).toEqual(["evt_same"]);
  });

  it("acknowledges immediately without waiting for slow downstream work (< 3s limit)", async () => {
    const store = new SqliteEventStore({ dbPath: ":memory:" });
    let downstreamCompleted = false;

    const ingestor = new EventIngestor({
      store,
      onAcceptedEvent: async () => {
        await new Promise((resolve) => setTimeout(resolve, 120));
        downstreamCompleted = true;
      },
    });

    const t0 = Date.now();
    const res = await ingestor.handleEvent(sampleMessage("evt_fast_ack"));
    const elapsedMs = Date.now() - t0;

    expect(res.accepted).toBe(true);
    expect(elapsedMs).toBeLessThan(80);
    expect(downstreamCompleted).toBe(false);

    await ingestor.flushPending();
    expect(downstreamCompleted).toBe(true);
    store.close();
  });

  it("returns optimistic ack for card actions and isolates downstream failures", async () => {
    const store = new SqliteEventStore({ dbPath: ":memory:" });
    const errors: unknown[] = [];

    const ingestor = new EventIngestor({
      store,
      onCardActionAck: () => ({
        toast: { type: "success", content: "已确认，后台执行中" },
      }),
      onAcceptedEvent: async () => {
        throw new Error("downstream calendar api unavailable");
      },
      onError: (err) => {
        errors.push(err);
      },
    });

    const cardEvent: UnifiedEvent = {
      eventId: "evt_card_1",
      kind: "card.action",
      occurredAtMs: 1_700_000_000_000,
      scope: { workspaceId: "ws_1", channel: "feishu", chatId: "oc_1" },
      actor: { id: "ou_admin", kind: "user" },
      messageId: "om_card_1",
      cardActionKey: "confirm_meeting",
    };

    const res = await ingestor.handleEvent(cardEvent);
    await ingestor.flushPending();
    store.close();

    expect(res.accepted).toBe(true);
    expect(res.ack?.toast?.content).toBe("已确认，后台执行中");
    expect(errors).toHaveLength(1);
  });
});
