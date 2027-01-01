import { createHash } from "node:crypto";
import { sendExtras, downloadMessenger } from "./delivery.js";
import { graphGet, graphPost } from "./graph.js";
const numeric = (value) =>
  typeof value === "string" && /^[0-9]{1,32}$/.test(value);

export async function messenger(action, input, post = graphPost) {
  const { bot, chatId, text } = input;
  if (action === "download") return downloadMessenger(input);
  if (action === "typing") return { ok: true };
  if (action === "format") return { text: input.markdown };
  if (action === "ingest-parse") {
    const body = JSON.parse(input.rawBody);
    if (body.object !== "page" || !numeric(bot.pageId)) return [];
    const events = body.entry.flatMap((entry) =>
      entry.id !== bot.pageId
        ? []
        : (entry.messaging || []).flatMap(
            ({ message, sender, recipient, reaction, timestamp }) => {
              if (
                !numeric(sender?.id) ||
                sender.id === bot.pageId ||
                recipient?.id !== bot.pageId ||
                message?.is_echo
              )
                return [];
              const actor = { chatId: sender.id, userId: sender.id };
              if (reaction) {
                if (
                  !bot.allowReactions ||
                  !reaction.mid ||
                  !["react", "unreact"].includes(reaction.action)
                )
                  return [];
                const key = createHash("sha256")
                  .update(
                    JSON.stringify([
                      sender.id,
                      timestamp,
                      reaction.mid,
                      reaction.action,
                      reaction.emoji,
                    ]),
                  )
                  .digest("hex");
                return [
                  {
                    key,
                    kind: "reaction",
                    ...actor,
                    reaction: {
                      messageId: reaction.mid,
                      action: reaction.action === "react" ? "add" : "remove",
                      emoji: reaction.emoji || reaction.reaction || "",
                    },
                  },
                ];
              }
              if (typeof message?.mid !== "string" || !message.mid) return [];
              const text = typeof message.text === "string" ? message.text : "";
              const files = (
                Array.isArray(message.attachments) ? message.attachments : []
              )
                .filter(
                  (a) =>
                    ["file", "image", "audio", "video"].includes(a.type) &&
                    typeof a.payload?.url === "string",
                )
                .slice(0, 5)
                .map((a) => ({ type: a.type, url: a.payload.url }));
              if (!text.trim() && !files.length) return [];
              return [
                {
                  key: message.mid,
                  kind: "message",
                  ...actor,
                  text,
                  files,
                  ...(bot.includeContext
                    ? { messageId: message.mid, replyTo: message.reply_to?.mid }
                    : {}),
                },
              ];
            },
          ),
    );
    if (bot.includeContext && bot.token) {
      const ids = [...new Set(events.map((e) => e.userId))].slice(0, 10);
      await Promise.all(
        ids.map(async (id) => {
          try {
            const profile = await graphGet(
              bot,
              id + "?fields=first_name,last_name",
              2500,
            );
            if (profile.id !== id) return;
            const displayName = [profile.first_name, profile.last_name]
              .filter(Boolean)
              .join(" ")
              .trim()
              .slice(0, 200);
            if (displayName)
              for (const e of events)
                if (e.userId === id) e.sender = { displayName };
          } catch {
            /* The Page may lack permission to read profiles. */
          }
        }),
      );
    }
    return events;
  }
  if (
    action !== "send" ||
    !numeric(bot.pageId) ||
    !numeric(chatId) ||
    !bot.token ||
    typeof text !== "string" ||
    (!text.trim() &&
      !input.formatted?.reaction &&
      !input.formatted?.files?.length)
  )
    throw new Error("Invalid Messenger request");
  await sendExtras("messenger", input, post);
  const chars = Array.from(text);
  for (let offset = 0; offset < chars.length; offset += 2000) {
    const result = await post(bot, bot.pageId + "/messages", {
      messaging_type: "RESPONSE",
      recipient: { id: chatId },
      message: { text: chars.slice(offset, offset + 2000).join("") },
    });
    if (!result?.message_id) throw new Error("Messenger rejected the reply");
  }
  return { ok: true };
}
