import test from "node:test";
import assert from "node:assert/strict";
import { deliveryFixture } from "./delivery-fixture.js";

const scope = "a".repeat(32);
const prefix = `console:run:s:topic:${scope}:`;
const view = {
  turn: 1,
  outputs: [{ id: "answer", text: "Restored answer" }],
  final: true,
};

test("replacement topic replays old final output once using separate receipts", async (t) => {
  const f = deliveryFixture(t);
  await f.surface.onRun("s", view, { replay: true });
  const old = structuredClone(f.record("console:run:s:1"));
  const oldIds = old.outputs?.flatMap((o) => o.messageIds) ?? [];
  await f.surface.save("s", { chatId: 1, threadId: 22, deliveryScope: scope });
  const before = f.calls.length;
  await f.surface.onRun("s", view, { replay: true });
  const after = f.calls.length;
  await f.surface.onRun("s", view, { replay: true });
  assert.equal(f.calls.length, after);
  const sends = f.calls
    .slice(before)
    .filter(
      (c) => c.method === "sendMessage" || c.method === "sendRichMessage",
    );
  assert.equal(sends.length, 1);
  assert.equal(sends[0]?.params.message_thread_id, 22);
  assert.equal(f.record(`${prefix}1`).final, true);
  assert.deepEqual(f.record("console:run:s:1"), old);
  assert.ok(
    !f.calls
      .slice(before)
      .some(
        (c) =>
          c.method === "editMessageReplyMarkup" &&
          oldIds.includes(c.params.message_id!),
      ),
  );
});

test("replacement replay leaves old pending and other destination receipts untouched", async (t) => {
  const f = deliveryFixture(t);
  const old = {
    chatId: 1,
    threadId: 2,
    messageId: 40,
    outputs: [{ id: "answer", messageIds: [41], pending: true }],
  };
  const otherKey = `console:run:s:topic:${"b".repeat(32)}:0`;
  const other = { chatId: 1, threadId: 33, messageId: 42, final: false };
  f.data.set("console:run:s:1", structuredClone(old));
  f.data.set(otherKey, structuredClone(other));
  await f.surface.save("s", { chatId: 1, threadId: 22, deliveryScope: scope });
  await f.surface.onRun("s", view, { replay: true });
  assert.deepEqual(f.record("console:run:s:1"), old);
  assert.deepEqual(f.record(otherKey), other);
  assert.ok(
    !f.calls.some(
      (c) =>
        c.method === "editMessageReplyMarkup" &&
        [40, 41, 42].includes(c.params.message_id!),
    ),
  );
  const fresh = f.record(`${prefix}1`);
  assert.equal(fresh.outputs?.[0]?.complete, true);
});

test("legacy receipt sweep cannot alter replacement topic receipts", async (t) => {
  const f = deliveryFixture(t);
  const scopedKey = `${prefix}0`;
  const scoped = { chatId: 1, threadId: 22, messageId: 43, final: false };
  f.data.set(scopedKey, structuredClone(scoped));
  await f.surface.onRun("s", view, { replay: true });
  assert.deepEqual(f.record(scopedKey), scoped);
  assert.ok(
    !f.calls.some(
      (c) =>
        c.method === "editMessageReplyMarkup" && c.params.message_id === 43,
    ),
  );
  assert.equal(f.record("console:run:s:1").final, true);
});

test("destination switch drops stale active draft before heartbeat", async (t) => {
  const f = deliveryFixture(t);
  await f.surface.onRun("s", { turn: 1, partialAnswer: "old text" });
  assert.ok(f.surface.active.has("s"));
  const old = structuredClone(f.record("console:run:s:1"));
  await f.surface.save("s", { chatId: 1, threadId: 22, deliveryScope: scope });
  const before = f.calls.length;
  await f.surface.refreshDrafts();
  assert.equal(f.surface.active.has("s"), false);
  assert.equal(f.calls.length, before);
  assert.deepEqual(f.record("console:run:s:1"), old);
});

test("new destination live draft heartbeat reads its scoped receipt", async (t) => {
  const f = deliveryFixture(t);
  await f.surface.onRun("s", { turn: 1, partialAnswer: "old text" });
  const old = structuredClone(f.record("console:run:s:1"));
  await f.surface.save("s", { chatId: 1, threadId: 22, deliveryScope: scope });
  f.surface.draftsUnsupported = true;
  await f.surface.onRun("s", { turn: 1, partialAnswer: "new text" });
  const fresh = f.record(`${prefix}1`);
  assert.notEqual(fresh.messageId, old.messageId);
  const before = f.calls.length;
  await f.surface.refreshDrafts();
  assert.ok(
    f.calls.slice(before).every((c) => c.params.message_id !== old.messageId),
  );
  assert.deepEqual(f.record("console:run:s:1"), old);
});

test("replay addressed to a superseded destination is detached without sends or receipts", async (t) => {
  const f = deliveryFixture(t);
  await f.surface.save("s", { chatId: 1, threadId: 22, deliveryScope: scope });
  const before = structuredClone([...f.data]);
  const result = await f.surface.onRun("s", view, {
    replay: true,
    expectedDestination: { chatId: 1, threadId: 2 },
  });
  assert.equal(result, "detached");
  assert.deepEqual([...f.data], before);
  assert.equal(f.calls.length, 0);
  const wrongScope = await f.surface.onRun("s", view, {
    replay: true,
    expectedDestination: {
      chatId: 1,
      threadId: 22,
      deliveryScope: "b".repeat(32),
    },
  });
  assert.equal(wrongScope, "detached");
  assert.equal(f.calls.length, 0);
});

test("invalid replacement receipt scopes fail closed", async (t) => {
  const f = deliveryFixture(t);
  await f.surface.save("s", {
    chatId: 1,
    threadId: 22,
    deliveryScope: "bad:scope",
  });
  await assert.rejects(
    f.surface.onRun("s", view, { replay: true }),
    /Invalid (?:topic delivery scope|persisted Telegram topic binding)/,
  );
  assert.ok(
    !f.calls.some(
      (c) => c.method === "sendMessage" || c.method === "sendRichMessage",
    ),
  );
});
