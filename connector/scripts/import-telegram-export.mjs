// Fill a class's Stretch archive from a Telegram Desktop export: once to
// backfill history, or every week when the bot isn't allowed in the group.
// Telegram → open the group → ⋮ → Export chat history (photos optional). Either
// format works; pass the export folder or its result.json / messages.html:
//   pnpm import-telegram ~/Downloads/ChatExport_.../ [--chat -5360734273]
// HTML exports name the group but not its id, so give --chat (the bot's
// telegram_groups lists it). They carry no Telegram ids, so everyone is
// imported under a placeholder that their first live post takes over. Dates are read in this machine's time zone (set
// TZ to the exporter's if it differs).
// Every message goes through the same classifier as live posts; only Stretch
// posts are kept, nothing else from the export is stored, and messages already
// imported are skipped, so a full export each week only processes what's new.
// The secret comes from TELEGRAM_WEBHOOK_SECRET, or Doppler (hope-ai/prd,
// HOPE_AI_TELEGRAM_WEBHOOK_SECRET).
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const dry = args.includes("--dry") && args.splice(args.indexOf("--dry"), 1);
const chatFlag = args.indexOf("--chat");
const chatArg = chatFlag >= 0 ? Number(args.splice(chatFlag, 2)[1]) : null;
const [file] = args;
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
const data = load(file);
// Exports give a supergroup's bare id; the Bot API addresses it as -100<id>.
const chatId = chatArg ?? (/supergroup|channel/.test(data.type ?? "") ? Number(`-100${data.id}`) : -Math.abs(Number(data.id)));
if (!Number.isFinite(chatId)) {
  console.error("This export doesn't say which group it is: pass --chat <chat id> (from telegram_groups).");
  process.exit(1);
}
const messages = (data.messages ?? []).filter((m) => m.type === "message");
if (dry) {
  const people = new Map(messages.map((m) => [m.from_id, m.from]));
  const named = [...people.keys()].filter((k) => !k.startsWith("user-")).length;
  console.log(`${messages.length} messages, ${messages[0]?.date_unixtime && new Date(messages[0].date_unixtime * 1000).toISOString()} → ${new Date(messages.at(-1).date_unixtime * 1000).toISOString()}`);
  console.log(`${people.size} people: ${named} with a Telegram id, ${people.size - named} under a placeholder`);
  process.exit(0);
}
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

// ------------------------------------------------------------ export formats

function load(path) {
  if (statSync(path).isDirectory()) {
    if (existsSync(join(path, "result.json"))) return load(join(path, "result.json"));
    const pages = readdirSync(path)
      .filter((f) => /^messages\d*\.html$/.test(f))
      .sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 1) - Number(b.match(/\d+/)?.[0] ?? 1));
    if (!pages.length) throw new Error(`No result.json or messages.html in ${path}`);
    return fromHtml(pages.map((f) => readFileSync(join(path, f), "utf8")));
  }
  return path.endsWith(".html") ? fromHtml([readFileSync(path, "utf8")]) : JSON.parse(readFileSync(path, "utf8"));
}

function months() { return ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]; }
function unescape(s) {
  return s
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}
function plain(html) { return unescape(html.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "")).trim(); }
// A stable negative id per name, for people the export gives no id for.
function placeholder(name) {
  let h = 0;
  for (const c of name.toLowerCase()) h = (Math.imul(h, 31) + c.codePointAt(0)) | 0;
  return -(Math.abs(h) % 2_000_000_000 || 1);
}

// The Mac app writes "5 December 2026, 19:00:43" in local time; Telegram Desktop
// (Linux, Windows) writes "05.12.2026 19:00:43 UTC+01:00".
function exportDate(title) {
  const desktop = title.match(/^(\d+)\.(\d+)\.(\d{4}) (\d+:\d+:\d+)(?: UTC([+-]\d{2}:\d{2}))?/);
  if (desktop) {
    const [, d, mon, y, time, zone] = desktop;
    return new Date(`${y}-${mon.padStart(2, "0")}-${d.padStart(2, "0")}T${time}${zone ?? ""}`);
  }
  const mac = title.match(/^(\d+) (\w+) (\d{4}), (\d+):(\d+):(\d+)/);
  if (!mac) return null;
  const [, d, mon, y, hh, mm, ss] = mac;
  return new Date(Number(y), months().indexOf(mon.toLowerCase()), Number(d), Number(hh), Number(mm), Number(ss));
}

function fromHtml(pages) {
  const html = pages.join("\n");
  const title = plain(html.match(/<div class="text bold">([\s\S]*?)<\/div>/)?.[1] ?? "");
  const messages = [];
  let from = null;
  let fromId = null;
  // Each message block runs to the next one.
  const blocks = html.split(/(?=<div class="message )/).slice(1);
  for (const b of blocks) {
    const head = b.match(/^<div class="message ([^"]*)" id="message(-?\d+)"/);
    if (!head || !/\bdefault\b/.test(head[1])) continue;
    if (!/\bjoined\b/.test(head[1])) {
      from = plain(b.match(/<div class="from_name">([\s\S]*?)<\/div>/)?.[1] ?? "") || "Someone";
      // The number in a profile photo's filename is not the person's Telegram id,
      // so everyone from an HTML export starts as a name-keyed placeholder.
      fromId = placeholder(from);
    }
    const date = exportDate(b.match(/class="pull_right date details" title="([^"]+)"/)?.[1] ?? "");
    if (!date) continue;
    const text = plain(b.match(/<div class="text">([\s\S]*?)<\/div>/)?.[1] ?? "");
    const photo = b.match(/class="photo_wrap[^"]*" href="([^"]+)"/)?.[1];
    const media = b.match(/class="media_wrap[\s\S]*?href="([^"]+)"/)?.[1];
    const reply = b.match(/GoToMessage\((\d+)\)/)?.[1];
    messages.push({
      id: Number(head[2]),
      type: "message",
      date_unixtime: String(Math.floor(date.getTime() / 1000)),
      from,
      from_id: `user${fromId}`,
      text,
      ...(photo ? { photo } : media ? { media_type: "file", file: media } : {}),
      ...(reply ? { reply_to_message_id: Number(reply) } : {}),
    });
  }
  return { name: title || undefined, type: "html_export", messages };
}
