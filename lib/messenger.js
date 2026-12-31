import { graphPost } from "./graph.js";
const numeric = (value) => typeof value === "string" && /^[0-9]{1,32}$/.test(value);

export async function messenger(action, input, post = graphPost) {
  const { bot, chatId, text } = input;
  if (action === "download") return { ok: false, error: "Messenger supports text only" };
  if (action === "typing") return { ok: true };
  if (action === "format") return { text: input.markdown };
  if (action === "ingest-parse") {
    const body = JSON.parse(input.rawBody);
    if (body.object !== "page" || !numeric(bot.pageId)) return [];
    return body.entry.flatMap((entry) =>
      entry.id !== bot.pageId
        ? []
        : (entry.messaging || []).flatMap(({ message, sender, recipient }) => {
            if (
              !message ||
              message.is_echo ||
              typeof message.mid !== "string" ||
              !message.mid ||
              typeof message.text !== "string" ||
              !message.text.trim() ||
              !numeric(sender?.id) ||
              sender.id === bot.pageId ||
              recipient?.id !== bot.pageId
            )
              return [];
            return [
              {
                key: message.mid,
                kind: "message",
                chatId: sender.id,
                userId: sender.id,
                text: message.text,
                files: [],
              },
            ];
          }),
    );
  }
  if (
    action !== "send" ||
    !numeric(bot.pageId) ||
    !numeric(chatId) ||
    !bot.token ||
    typeof text !== "string" ||
    !text.trim()
  )
    throw new Error("Invalid Messenger request");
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
