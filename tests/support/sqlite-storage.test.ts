import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { UnifiedEvent } from "../../src/core/index.js";
import { VirtualClock } from "../../src/core/index.js";
import {
  acquireInstanceLock,
  InstanceLockError,
  SqliteEventStore,
} from "../../src/support/storage/index.js";

function makeEvent(overrides: Partial<UnifiedEvent> = {}): UnifiedEvent {
  return {
    eventId: "evt_1",
    kind: "message.received",
    occurredAtMs: 1_700_000_001_000,
    scope: {
      workspaceId: "ws_1",
      channel: "feishu",
      chatId: "oc_group_a",
      threadId: "omt_1",
    },
    actor: { id: "ou_alice", kind: "user", displayName: "Alice" },
    messageId: "om_1",
    text: "Deploy failed on staging",
    ...overrides,
  };
}

describe("SqliteEventStore", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("deduplicates repeated platform events atomically and across restarts", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zilu-sqlite-"));
    tempDirs.push(dir);
    const dbPath = path.join(dir, "zilu.db");
    const clock = new VirtualClock(1_700_000_000_000);

    const store1 = new SqliteEventStore({ dbPath, clock });
    const event = makeEvent({ eventId: "evt_dup_1" });
    expect(await store1.recordEventIfNew(event)).toBe(true);
    expect(await store1.recordEventIfNew(event)).toBe(false);
    expect(await store1.countEvents()).toBe(1);
    store1.close();

    // Reopen same database file: previously stored eventId must still be rejected.
    const store2 = new SqliteEventStore({ dbPath, clock });
    expect(await store2.recordEventIfNew(event)).toBe(false);
    expect(await store2.countEvents()).toBe(1);
    store2.close();
  });

  it("enforces strict workspace, chat, and thread scope isolation", async () => {
    const store = new SqliteEventStore({ dbPath: ":memory:" });
    try {
      await store.recordEventIfNew(
        makeEvent({
          eventId: "evt_a1",
          occurredAtMs: 1_000,
          scope: {
            workspaceId: "ws_1",
            channel: "feishu",
            chatId: "oc_chat_a",
            threadId: "omt_1",
          },
        }),
      );
      await store.recordEventIfNew(
        makeEvent({
          eventId: "evt_a2",
          occurredAtMs: 2_000,
          scope: {
            workspaceId: "ws_1",
            channel: "feishu",
            chatId: "oc_chat_a",
            threadId: "omt_2",
          },
        }),
      );
      await store.recordEventIfNew(
        makeEvent({
          eventId: "evt_b1",
          occurredAtMs: 5_000,
          scope: {
            workspaceId: "ws_1",
            channel: "feishu",
            chatId: "oc_chat_b",
            threadId: "omt_1",
          },
        }),
      );

      expect(
        await store.getLatestEventTimeMs({
          workspaceId: "ws_1",
          channel: "feishu",
          chatId: "oc_chat_a",
          threadId: "omt_1",
        }),
      ).toBe(1_000);

      const chatAThread1 = await store.listEventsByScope({
        workspaceId: "ws_1",
        channel: "feishu",
        chatId: "oc_chat_a",
        threadId: "omt_1",
      });
      expect(chatAThread1.map((e) => e.eventId)).toEqual(["evt_a1"]);

      // Different workspace must see nothing even with identical chatId/threadId.
      expect(
        await store.getLatestEventTimeMs({
          workspaceId: "ws_other",
          channel: "feishu",
          chatId: "oc_chat_a",
          threadId: "omt_1",
        }),
      ).toBeNull();
    } finally {
      store.close();
    }
  });
});

describe("acquireInstanceLock", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("blocks a second concurrent instance and releases cleanly", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zilu-lock-"));
    tempDirs.push(dir);

    const handle = acquireInstanceLock(dir);
    expect(() => acquireInstanceLock(dir)).toThrow(InstanceLockError);

    handle.release();
    expect(fs.existsSync(handle.lockPath)).toBe(false);

    const second = acquireInstanceLock(dir);
    second.release();
  });

  it("recovers automatically from a stale lock left by a dead PID", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zilu-stale-lock-"));
    tempDirs.push(dir);
    const lockPath = path.join(dir, "zilu.lock");
    fs.writeFileSync(
      lockPath,
      JSON.stringify({ pid: 999_999, startedAt: "2020-01-01T00:00:00.000Z" }),
      "utf8",
    );

    const handle = acquireInstanceLock(dir);
    expect(fs.existsSync(handle.lockPath)).toBe(true);
    handle.release();
  });
});
