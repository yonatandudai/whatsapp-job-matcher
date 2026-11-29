// Lists group chats straight from WhatsApp Web's in-memory chat collection.
//
// We avoid client.getChats() because it fires a network request for EVERY
// group's metadata and fails entirely (cryptic "r: r" error) if any single one
// fails - which happens often right after linking a device, while WhatsApp is
// still syncing, or for groups you've left. Here we only read what's already
// loaded, so it's fast and can't fail per-group.
//
import wwebjs from "whatsapp-web.js";

// Stable unique key for a message, used for "already seen" tracking.
//
// Don't rely on msg.id._serialized alone: newer WhatsApp Web builds minify
// that field (it showed up as "$1"), leaving _serialized undefined - which
// made every message look like a duplicate of the first. Build the key from
// the parts that are still plain fields instead.
export function messageKey(msg) {
  const id = msg.id || {};
  if (typeof id._serialized === "string") return id._serialized;
  const remote = id.remote?._serialized ?? id.remote;
  if (!remote || !id.id) {
    throw new Error("Message has no usable id - WhatsApp Web format may have changed again.");
  }
  return `${id.fromMe ? "true" : "false"}_${remote}_${id.id}`;
}

// Fetches the last `limit` messages of a group by id.
//
// We avoid client.getChatById(id).fetchMessages() because getChatById first
// fetches the group's metadata over the network, which can hang until the
// protocol timeout. fetchMessages itself only needs the chat id (it looks the
// chat up locally), so we call it directly with a minimal chat object.
export async function fetchGroupMessages(client, groupId, limit) {
  return wwebjs.Chat.prototype.fetchMessages.call(
    { client, id: { _serialized: groupId } },
    { limit }
  );
}

// Returns [{ id, name, unreadCount }]
export async function listGroups(client) {
  return client.pupPage.evaluate(() => {
    const chats = window.require("WAWebCollections").Chat.getModelsArray();
    const byId = new Map(); // the collection can hold the same group twice
    for (const c of chats) {
      if (!c.id || c.id.server !== "g.us") continue;
      byId.set(c.id._serialized, {
        id: c.id._serialized,
        name: c.formattedTitle || c.name || "",
        unreadCount: c.unreadCount || 0,
      });
    }
    return [...byId.values()];
  });
}
