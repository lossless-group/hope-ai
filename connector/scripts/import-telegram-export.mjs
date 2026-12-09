// Backfill a class's Stretch archive from a Telegram Desktop export.
// A bot only sees messages sent after it joins, so history comes from an export:
// Telegram Desktop → open the class group → ⋮ → Export chat history → Format: JSON
// (photos optional). Then:
//   TELEGRAM_WEBHOOK_SECRET=... node scripts/import-telegram-export.mjs <path/to/result.json>
// Every message goes through the same classifier as live posts; only Stretch
// posts are kept, and nothing else from the export is stored.
import { readFileSync } from "node:fs";

const [file] = process.argv.slice(2);
const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
const base = (process.env.PUBLIC_URL ?? "https://hope-ai.lossless-group.workers.dev").replace(/\/$/, "");
if (!file || !secret) {
  console.error("usage: TELEGRAM_WEBHOOK_SECRET=... node scripts/import-telegram-export.mjs <result.json>");
  process.exit(1);
}
const data = JSON.parse(readFileSync(file, "utf8"));
// Exports give a supergroup's bare id; the Bot API addresses it as -100<id>.
const chatId = /supergroup|channel/.test(data.type ?? "") ? Number(`-100${data.id}`) : -Math.abs(Number(data.id));
const messages = (data.messages ?? []).filter((m) => m.type === "message");
let kept = 0;
for (let i = 0; i < messages.length; i += 20) {
  const batch = messages.slice(i, i + 20);
  const res = await fetch(`${base}/telegram/import`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify({ chat_id: chatId, title: data.name, messages: batch }),
  });
  if (!res.ok) throw new Error(`import failed at message ${i}: ${res.status} ${await res.text()}`);
  kept += (await res.json()).kept;
  process.stdout.write(`\r${Math.min(i + 20, messages.length)}/${messages.length} read, ${kept} Stretch posts kept`);
}
console.log(`\nDone. Chat id ${chatId}: bind it to its class with bind_telegram_group if it isn't already.`);
