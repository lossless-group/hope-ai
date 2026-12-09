// Fill a class's Stretch archive from a Telegram Desktop export: once to
// backfill history, or every week when the bot isn't allowed in the group.
// Telegram Desktop → open the group → ⋮ → Export chat history → Machine-readable
// JSON (photos optional). Then, from connector/:
//   pnpm import-telegram ~/Downloads/Telegram\ Desktop/ChatExport_.../result.json
// Every message goes through the same classifier as live posts; only Stretch
// posts are kept, nothing else from the export is stored, and messages already
// imported are skipped, so a full export each week only processes what's new.
// The secret comes from TELEGRAM_WEBHOOK_SECRET, or Doppler (hope-ai/prd,
// HOPE_AI_TELEGRAM_WEBHOOK_SECRET).
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const [file] = process.argv.slice(2);
let secret = process.env.TELEGRAM_WEBHOOK_SECRET;
if (!secret) {
  try {
    secret = execFileSync("doppler", ["secrets", "get", "HOPE_AI_TELEGRAM_WEBHOOK_SECRET", "--project", "hope-ai", "--config", "prd", "--plain"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    /* falls through to the usage message */
  }
}
const base = (process.env.PUBLIC_URL ?? "https://hope-ai.lossless-group.workers.dev").replace(/\/$/, "");
if (!file || !secret) {
  console.error("usage: pnpm import-telegram <result.json>  (secret from TELEGRAM_WEBHOOK_SECRET or Doppler hope-ai/prd HOPE_AI_TELEGRAM_WEBHOOK_SECRET)");
  process.exit(1);
}
const data = JSON.parse(readFileSync(file, "utf8"));
// Exports give a supergroup's bare id; the Bot API addresses it as -100<id>.
const chatId = /supergroup|channel/.test(data.type ?? "") ? Number(`-100${data.id}`) : -Math.abs(Number(data.id));
const messages = (data.messages ?? []).filter((m) => m.type === "message");
let kept = 0;
let skipped = 0;
for (let i = 0; i < messages.length; i += 20) {
  const batch = messages.slice(i, i + 20);
  const res = await fetch(`${base}/telegram/import`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${secret}` },
    body: JSON.stringify({ chat_id: chatId, title: data.name, messages: batch }),
  });
  if (!res.ok) throw new Error(`import failed at message ${i}: ${res.status} ${await res.text()}`);
  const out = await res.json();
  kept += out.kept;
  skipped += out.skipped ?? 0;
  process.stdout.write(`\r${Math.min(i + 20, messages.length)}/${messages.length} read, ${skipped} already imported, ${kept} new Stretch posts kept`);
}
console.log(`\nDone. Chat id ${chatId}: bind it to its class with bind_telegram_group if it isn't already.`);
