// Run this once to see the exact names of all your WhatsApp groups.
// Scan the QR code, wait for "ready", then copy the names you want
// into TARGET_GROUP_NAMES in your .env file.

import wwebjs from "whatsapp-web.js";
import qrcode from "qrcode-terminal";
import { listGroups } from "./wa-groups.js";

const { Client, LocalAuth } = wwebjs;

const client = new Client({
  authStrategy: new LocalAuth({ dataPath: ".wwebjs_auth" }),
  puppeteer: { headless: true, args: ["--no-sandbox"] },
});

client.on("qr", (qr) => {
  console.log("Scan this QR code with WhatsApp (Linked Devices > Link a Device):\n");
  qrcode.generate(qr, { small: true });
});

client.on("ready", async () => {
  console.log("\nConnected. Fetching your chats...\n");
  const groups = await listGroups(client);
  groups.sort((a, b) => a.name.localeCompare(b.name));

  console.log(`Found ${groups.length} groups:\n`);
  groups.forEach((g) => {
    console.log(`- "${g.name}"  (unread: ${g.unreadCount}, id: ${g.id})`);
  });

  console.log("\nCopy the exact name(s) you want into TARGET_GROUP_NAMES in .env");
  process.exit(0);
});

client.initialize();
