import test from "node:test";
import assert from "node:assert/strict";
import { messenger } from "./lib/messenger.js";
import { sendExtras, downloadMessenger } from "./lib/delivery.js";
const bot = {
  pageId: "1",
  phoneNumberId: "2",
  token: "test",
  includeContext: true,
  allowFileReplies: true,
  allowReactions: true,
};
const event = { messageId: "mid", chatId: "42" };
test("Messenger preserves file-only replies and distinguishes reactions", async () => {
  const records = [
    {
      message: {
        mid: "mid",
        reply_to: { mid: "parent" },
        attachments: [
          { type: "file", payload: { url: "https://a.fbcdn.net/test" } },
        ],
      },
    },
    { reaction: { mid: "mid", action: "unreact" } },
  ];
  const rawBody = JSON.stringify({
    object: "page",
    entry: [
      {
        id: "1",
        messaging: records.map((item) => ({
          ...item,
          sender: { id: "42" },
          recipient: { id: "1" },
        })),
      },
    ],
  });
  const [message, reaction] = await messenger("ingest-parse", {
    bot: { ...bot, token: "" },
    rawBody,
  });
  assert.equal(message.replyTo, "parent");
  assert.equal(message.files.length, 1);
  assert.equal(reaction.reaction.action, "remove");
  await assert.rejects(
    downloadMessenger({
      file: { url: "https://a.fbcdn.net.example.org/test" },
      bot,
    }),
  );
});
for (const channel of ["whatsapp", "messenger"]) {
  test(
    channel + " sends an inline document and a reaction to the current message",
    async () => {
      const calls = [];
      const post = async (_, path, body) => {
        calls.push(body);
        return { messages: [{ id: "sent" }] };
      };
      const multipart = async (_, path, data) => {
        const file = data.get(channel === "whatsapp" ? "file" : "filedata");
        assert.equal(file.name, "q.sql");
        assert.equal(await file.text(), "select 1;");
        calls.push(path);
        return { id: "f1", message_id: "sent" };
      };
      const input = {
        bot,
        chatId: "42",
        event,
        formatted: {
          files: [{ name: "q.sql", content: "select 1;" }],
          reaction: { action: "add", emoji: "love" },
        },
      };
      await sendExtras(channel, input, post, multipart);
      assert.equal((calls[0].payload || calls[0].reaction).message_id, "mid");
      if (channel === "whatsapp") assert.equal(calls[2].document.id, "f1");
      else assert.equal(calls[1], "1/messages");
      await assert.rejects(
        sendExtras(channel, { ...input, chatId: "43" }, post, multipart),
      );
      input.formatted.files[0].name = "../secret.txt";
      await assert.rejects(sendExtras(channel, input, post, multipart));
    },
  );
}

test("WhatsApp preserves caption, contact, parent and reaction target", async () => {
  const { spawnSync } = await import("node:child_process");
  const value = {
    contacts: [{ wa_id: "42", profile: { name: "Jess" } }],
    messages: [
      {
        id: "m1",
        from: "42",
        context: { id: "parent" },
        document: { id: "f1", caption: "read it" },
      },
      { id: "m2", from: "42", reaction: { message_id: "target", emoji: "👍" } },
    ],
  };
  const rawBody = JSON.stringify({ entry: [{ changes: [{ value }] }] });
  const result = spawnSync(
    process.execPath,
    ["index.js", "whatsapp-ingest-parse"],
    { input: JSON.stringify({ bot, rawBody }), encoding: "utf8" },
  );
  const [doc, reaction] = JSON.parse(result.stdout);
  assert.equal(doc.sender.displayName, "Jess");
  assert.equal(doc.replyTo, "parent");
  assert.equal(doc.text, "read it");
  assert.equal(reaction.reaction.messageId, "target");
});
