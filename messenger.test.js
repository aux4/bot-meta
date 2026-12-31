import test from "node:test";
import assert from "node:assert/strict";
import { messenger } from "./lib/messenger.js";

const bot = { pageId: "123", token: "fixture" };
test("parse only the target Page's human messages", async () => {
  const event = { sender: { id: "456" }, recipient: { id: "123" }, message: { text: "hello", mid: "x" } };
  const rawBody = JSON.stringify({
    object: "page",
    entry: [
      {
        id: "123",
        messaging: [
          event,
          { ...event, message: { ...event.message, is_echo: true } },
          { ...event, recipient: { id: "222" } },
          { delivery: {} },
        ],
      },
      { id: "789", messaging: [event] },
    ],
  });
  assert.deepEqual(await messenger("ingest-parse", { bot, rawBody }), [
    { key: "x", kind: "message", chatId: "456", userId: "456", text: "hello", files: [] },
  ]);
});
test("post split replies to the correct Page and sender", async () => {
  const parts = [];
  await messenger("send", { bot, chatId: "456", text: "🌎".repeat(2001) }, async (config, path, body) => {
    assert.equal(path, "123/messages");
    assert.equal(body.recipient.id, "456");
    assert.equal(body.messaging_type, "RESPONSE");
    parts.push(Array.from(body.message.text).length);
    return { message_id: "ok" };
  });
  assert.deepEqual(parts, [2000, 1]);
  await assert.rejects(messenger("send", { bot, chatId: "bad", text: "hey" }));
});
