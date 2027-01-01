import { apiBase, graphPost, fetchBinary } from "./graph.js";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const emoji = {
  like: "👍",
  love: "❤️",
  laugh: "😂",
  wow: "😮",
  sad: "😢",
  angry: "😡",
  eyes: "👀",
  done: "✅",
};

export async function downloadMessenger({ file, bot, tmpDir }) {
  const url = new URL(file.url);
  if (
    url.protocol !== "https:" ||
    !/\.(fbcdn\.net|fbsbx\.com|facebook\.com)$/.test(url.hostname) ||
    url.username ||
    url.password ||
    url.port
  )
    throw Error("Invalid Messenger CDN");
  const bytes = await fetchBinary(bot, url, false);
  await mkdir(tmpDir, { recursive: true, mode: 0o700 });
  const path = join(tmpDir, "meta-" + randomUUID() + ".bin");
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  return { path };
}

async function upload(bot, path, data) {
  const response = await fetch(apiBase(bot) + "/" + path, {
    method: "POST",
    headers: { Authorization: "Bearer " + bot.token },
    body: data,
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw Error("Media upload failed");
  return response.json();
}

export async function sendExtras(
  channel,
  input,
  post = graphPost,
  multipart = upload,
) {
  const { bot, chatId, event, formatted } = input;
  const { files = [], reaction } = formatted || {};
  if (!reaction && !files.length) return;
  const wa = channel === "whatsapp";
  const account = wa ? bot.phoneNumberId : bot.pageId;
  if (
    !bot.token ||
    !/^\d{1,32}$/.test(account) ||
    !/^\d{1,32}$/.test(chatId) ||
    event?.chatId !== chatId ||
    !Array.isArray(files) ||
    files.length > 5
  )
    throw Error("Invalid destination");
  const target = account + "/messages";
  const recipient = { id: chatId };
  const base = { messaging_product: "whatsapp", to: chatId };
  const context = event.messageId
    ? { context: { message_id: event.messageId } }
    : {};
  if (reaction) {
    const remove = reaction.action === "remove";
    if (
      !bot.allowReactions ||
      !event.messageId ||
      event.reaction ||
      !Object.hasOwn(emoji, reaction.emoji) ||
      (!remove && reaction.action !== "add")
    )
      throw Error("Invalid reaction");
    const value = wa
      ? emoji[reaction.emoji]
      : { laugh: "haha", eyes: "wow", done: "like" }[reaction.emoji] ||
        reaction.emoji;
    await post(
      bot,
      target,
      wa
        ? {
            ...base,
            type: "reaction",
            reaction: {
              message_id: event.messageId,
              emoji: remove ? "" : value,
            },
          }
        : {
            recipient,
            sender_action: remove ? "unreact" : "react",
            payload: {
              message_id: event.messageId,
              ...(remove ? {} : { reaction: value }),
            },
          },
    );
  }
  let total = 0;
  for (const { name, content } of files) {
    if (
      !bot.allowFileReplies ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,94}\.[a-zA-Z0-9]{1,12}$/.test(name) ||
      typeof content !== "string" ||
      !content.trim() ||
      (total += Buffer.byteLength(content)) > 1048576
    )
      throw Error("Invalid inline file");
    const data = new FormData();
    const blob = new Blob([content], { type: "text/plain" });
    if (wa) {
      data.set("messaging_product", "whatsapp");
      data.set("type", "text/plain");
      data.set("file", blob, name);
      const { id } = await multipart(bot, account + "/media", data);
      if (!id) throw Error("WhatsApp upload failed");
      const result = await post(bot, target, {
        ...base,
        ...context,
        type: "document",
        document: { id, filename: name },
      });
      if (!result?.messages?.[0]?.id) throw Error("WhatsApp delivery failed");
    } else {
      data.set("recipient", JSON.stringify(recipient));
      data.set("messaging_type", "RESPONSE");
      data.set(
        "message",
        JSON.stringify({ attachment: { type: "file", payload: {} } }),
      );
      data.set("filedata", blob, name);
      if (!(await multipart(bot, target, data)).message_id)
        throw Error("Messenger delivery failed");
    }
  }
}
