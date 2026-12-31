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

test("Meta publishes independent WhatsApp and Messenger forms", async () => {
  const { readFile } = await import("node:fs/promises");
  const {
    cloud: { botProviders },
  } = JSON.parse(await readFile(new URL("./package/config.spec.yaml", import.meta.url), "utf8"));
  assert.deepEqual(
    botProviders.map((p) => p.channel),
    ["whatsapp", "messenger"],
  );
  for (const p of botProviders) {
    const fields = Object.fromEntries(p.fields.map((field) => [field.key, field]));
    assert.equal(fields.token.kind, "password");
    assert.equal(fields.appSecret.kind, "password");
    assert.equal(Boolean(fields.businessId), p.channel === "whatsapp");
    assert.equal(fields.accountId.label, p.channel === "whatsapp" ? "Phone number ID" : "Facebook Page ID");
    assert(!fields.agent && !fields.configurationToken);
    assert.deepEqual(p.webhook, {
      name: p.channel,
      command: "cloud-bot " + p.channel,
      preset: "meta",
      async: true,
      payloadFormat: "envelope",
    });
  }
});
