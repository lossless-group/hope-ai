// Telegram: the class's Stretch group, read by a bot, archived for Stretches only.
//
// The bot ignores every group until an admin gives it a purpose. In a group
// whose purpose is "stretches" (e.g. LV236 STRETCH LINE) it reads each
// message (privacy mode off), keeps only the posts that are about a Stretch (an announcement, a
// response, a check-in, a reflection), and drops the rest without storing it.
// The archive belongs to the class: members of the class circle can read it,
// and each author can narrow or delete their own posts. Members who link their
// Telegram account can pull a post into their private Stretch response, or
// push their response to the group.

import { STRETCHES } from "./skill.generated";
import { now, type Env } from "./store";

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const KINDS = ["announcement", "response", "checkin", "reflection"] as const;
export type PostKind = (typeof KINDS)[number];

// ---------------------------------------------------------------- Bot API

export async function tg(env: Env, method: string, body: Record<string, unknown> = {}): Promise<any> {
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("The Telegram bot isn't set up yet (TELEGRAM_BOT_TOKEN).");
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const out = (await res.json()) as { ok: boolean; result?: any; description?: string };
  if (!out.ok) throw new Error(`Telegram ${method}: ${out.description ?? res.status}`);
  return out.result;
}

/** The bot's own identity, cached for a day. */
export async function botInfo(env: Env): Promise<{ id: number; username: string; can_read_all_group_messages: boolean }> {
  const cached = await env.OAUTH_KV.get("hopeai-tg-me", "json");
  if (cached) return cached as any;
  const me = await tg(env, "getMe");
  await env.OAUTH_KV.put("hopeai-tg-me", JSON.stringify(me), { expirationTtl: 86400 });
  return me;
}

async function say(env: Env, chatId: number, text: string, replyTo?: number, threadId?: number | null): Promise<any> {
  const chunks = text.match(/[\s\S]{1,3900}(\n|$)|[\s\S]{1,3900}/g) ?? [text];
  let first: any = null;
  for (const [i, chunk] of chunks.entries()) {
    const sent = await tg(env, "sendMessage", {
      chat_id: chatId,
      text: chunk,
      ...(threadId ? { message_thread_id: threadId } : {}),
      ...(i === 0 && replyTo ? { reply_parameters: { message_id: replyTo, allow_sending_without_reply: true } } : {}),
      link_preview_options: { is_disabled: true },
    });
    first ??= sent;
  }
  return first;
}

// ---------------------------------------------------------------- classification

export interface Candidate {
  text: string;
  hasMedia: boolean;
  replyToKind?: PostKind | null;
  replyToStretch?: string | null;
  author: string;
  date: string;
}

export interface Classification {
  kind: PostKind | "other";
  stretch: string | null;
  stretch_guess: string | null;
  confidence: number;
  by: "ai" | "rule";
}

const catalog = () =>
  Object.entries(STRETCHES)
    .map(([slug, s]) => `- slug "${slug}": ${s.title}${s.assigned ? ` (assigned ${s.assigned}` : ""}${s.due ? `, due ${s.due})` : s.assigned ? ")" : ""}\n  ${s.text.replace(/^---[\s\S]*?---/, "").replace(/\s+/g, " ").slice(0, 500)}`)
    .join("\n");

export async function classify(env: Env, c: Candidate): Promise<Classification> {
  const text = c.text.trim();
  // Cheap rules first: short chatter isn't archived; a short reply to a Stretch post is a check-in.
  if (c.replyToKind && c.replyToStretch !== undefined && text.length < 120 && !c.hasMedia) {
    if (/\b(done|did it|completed|posted|✅|✔|check(ed)? in)\b/i.test(text) || /[✅✔🎉🙌]/.test(text)) {
      return { kind: "checkin", stretch: c.replyToStretch ?? null, stretch_guess: null, confidence: 0.8, by: "rule" };
    }
  }
  if (text.length < 40 && !c.hasMedia && !c.replyToKind) return { kind: "other", stretch: null, stretch_guess: null, confidence: 1, by: "rule" };
  if (!text && c.hasMedia) return { kind: "other", stretch: null, stretch_guess: null, confidence: 0.5, by: "rule" };

  const system = `You sort messages from a coaching program's class chat on Telegram. The program assigns "Stretches": homework like calling someone you admire and asking them set questions, then posting about it in the chat. Decide whether a message is part of a Stretch.

Kinds:
- "announcement": a coach or staff member assigns or explains a Stretch (often starts "NEW STRETCH", lists questions, gives a deadline).
- "response": a participant reports doing a Stretch: who they spoke with, the answers they got, a photo, what happened.
- "checkin": a short note that they did (or are doing) a Stretch.
- "reflection": what a participant learned or felt from a Stretch.
- "other": anything else (logistics, jokes, greetings, scheduling, general encouragement not tied to a Stretch).

Known Stretches:
${catalog() || "(none yet)"}

Reply with JSON only: {"kind": "...", "stretch": "<slug from the list, or null>", "stretch_guess": "<a short title if it's a Stretch not in the list, else null>", "confidence": <0..1>}`;
  const user = `From: ${c.author}\nDate: ${c.date}\nHas photo/video: ${c.hasMedia ? "yes" : "no"}${c.replyToKind ? `\nReplying to a ${c.replyToKind} post${c.replyToStretch ? ` about "${c.replyToStretch}"` : ""}` : ""}\nMessage:\n${text.slice(0, 3000)}`;

  try {
    const out: any = await env.AI.run(MODEL as any, {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      max_tokens: 160,
      temperature: 0,
    } as any);
    const raw = typeof out?.response === "string" ? out.response : JSON.stringify(out?.response ?? out);
    const json = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    const kind = (KINDS as readonly string[]).includes(json.kind) ? (json.kind as PostKind) : "other";
    const stretch = json.stretch && STRETCHES[json.stretch] ? String(json.stretch) : null;
    const confidence = Math.max(0, Math.min(1, Number(json.confidence) || 0));
    return {
      kind: kind !== "other" && confidence < 0.5 ? "other" : kind,
      stretch,
      stretch_guess: stretch ? null : json.stretch_guess ? String(json.stretch_guess).slice(0, 120) : null,
      confidence,
      by: "ai",
    };
  } catch {
    // If the model is unavailable, keep long posts that mention a known Stretch by name.
    const hit = Object.entries(STRETCHES).find(([, s]) => text.toLowerCase().includes(s.title.toLowerCase().replace(/ stretch$/, "").slice(0, 24)));
    return hit
      ? { kind: "response", stretch: hit[0], stretch_guess: null, confidence: 0.5, by: "rule" }
      : { kind: "other", stretch: null, stretch_guess: null, confidence: 0.3, by: "rule" };
  }
}

// ---------------------------------------------------------------- the archive

export interface StretchPost {
  id: number;
  chat_id: number;
  message_id: number;
  thread_id: number | null;
  circle_id: string | null;
  tg_user_id: number | null;
  author_name: string | null;
  stretch: string | null;
  stretch_guess: string | null;
  kind: PostKind;
  text: string | null;
  media: string | null;
  media_group_id: string | null;
  reply_to: number | null;
  posted_at: string;
  classified_by: string;
  confidence: number | null;
  level: string;
}

async function postByMessage(env: Env, chatId: number, messageId: number): Promise<StretchPost | null> {
  return env.DB.prepare("SELECT * FROM stretch_posts WHERE chat_id = ? AND message_id = ?").bind(chatId, messageId).first<StretchPost>();
}

async function groupCircle(env: Env, chatId: number): Promise<string | null> {
  const g = await env.DB.prepare("SELECT circle_id FROM telegram_groups WHERE chat_id = ?").bind(chatId).first<{ circle_id: string | null }>();
  return g?.circle_id ?? null;
}

export const PURPOSES = ["stretches", "linked", "none"] as const;
export type Purpose = (typeof PURPOSES)[number];

async function groupPurpose(env: Env, chatId: number): Promise<Purpose> {
  const g = await env.DB.prepare("SELECT purpose FROM telegram_groups WHERE chat_id = ? AND active = 1").bind(chatId).first<{ purpose: Purpose }>();
  return g?.purpose ?? "none";
}

async function ensureGroup(env: Env, chat: any): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO telegram_groups (chat_id, title, added_at) VALUES (?, ?, ?)
     ON CONFLICT(chat_id) DO UPDATE SET title = excluded.title, active = 1`,
  )
    .bind(chat.id, chat.title ?? null, now())
    .run();
}

function mediaOf(m: any): { type: string; file_id?: string; path?: string }[] {
  if (m.photo?.length) return [{ type: "photo", file_id: m.photo[m.photo.length - 1].file_id }];
  for (const type of ["video", "document", "voice", "audio", "animation", "video_note"]) if (m[type]) return [{ type, file_id: m[type].file_id }];
  return [];
}

const nameOf = (u: any) => [u?.first_name, u?.last_name].filter(Boolean).join(" ") || u?.username || "Someone";
const isoOf = (unix: number) => new Date(unix * 1000).toISOString();

export interface IncomingMessage {
  chatId: number;
  messageId: number;
  threadId: number | null;
  tgUserId: number | null;
  author: string;
  text: string;
  media: { type: string; file_id?: string; path?: string }[];
  mediaGroupId: string | null;
  replyTo: number | null;
  postedAt: string;
  source: "live" | "import";
}

/** Classify one group message and archive it if it's about a Stretch. Returns the post id, or null. */
export async function ingest(env: Env, m: IncomingMessage): Promise<number | null> {
  const circleId = await groupCircle(env, m.chatId);

  // Media without words: attach it to the post it belongs with (same album, or
  // the same author's Stretch post in the last 15 minutes); otherwise hold it
  // briefly in case its caption arrives next. Never archived on its own.
  if (!m.text.trim() && m.media.length) {
    const owner = m.mediaGroupId
      ? await env.DB.prepare("SELECT id, media FROM stretch_posts WHERE chat_id = ? AND media_group_id = ?").bind(m.chatId, m.mediaGroupId).first<{ id: number; media: string | null }>()
      : await env.DB.prepare(
          "SELECT id, media FROM stretch_posts WHERE chat_id = ? AND tg_user_id = ? AND posted_at >= ? ORDER BY posted_at DESC LIMIT 1",
        )
          .bind(m.chatId, m.tgUserId, new Date(Date.parse(m.postedAt) - 15 * 60e3).toISOString())
          .first<{ id: number; media: string | null }>();
    if (owner) {
      const media = [...JSON.parse(owner.media ?? "[]"), ...m.media];
      await env.DB.prepare("UPDATE stretch_posts SET media = ? WHERE id = ?").bind(JSON.stringify(media), owner.id).run();
      return owner.id;
    }
    if (m.mediaGroupId) {
      const key = `hopeai-tg-album:${m.chatId}:${m.mediaGroupId}`;
      const held = ((await env.OAUTH_KV.get(key, "json")) as any[]) ?? [];
      await env.OAUTH_KV.put(key, JSON.stringify([...held, ...m.media]), { expirationTtl: 3600 });
    }
    return null;
  }

  const parent = m.replyTo ? await postByMessage(env, m.chatId, m.replyTo) : null;
  const c = await classify(env, {
    text: m.text,
    hasMedia: m.media.length > 0,
    replyToKind: parent?.kind ?? null,
    replyToStretch: parent ? parent.stretch : undefined,
    author: m.author,
    date: m.postedAt,
  });
  if (c.kind === "other") return null;

  let media = m.media;
  if (m.mediaGroupId) {
    const key = `hopeai-tg-album:${m.chatId}:${m.mediaGroupId}`;
    const held = ((await env.OAUTH_KV.get(key, "json")) as any[]) ?? [];
    if (held.length) {
      media = [...media, ...held];
      await env.OAUTH_KV.delete(key);
    }
  }
  const r = await env.DB.prepare(
    `INSERT INTO stretch_posts (chat_id, message_id, thread_id, circle_id, tg_user_id, author_name, stretch, stretch_guess, kind, text, media,
       media_group_id, reply_to, posted_at, classified_by, confidence)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(chat_id, message_id) DO UPDATE SET text = excluded.text, media = COALESCE(excluded.media, stretch_posts.media)
     RETURNING id`,
  )
    .bind(
      m.chatId,
      m.messageId,
      m.threadId,
      circleId,
      m.tgUserId,
      m.author,
      c.stretch ?? parent?.stretch ?? null,
      c.stretch_guess,
      c.kind,
      m.text,
      media.length ? JSON.stringify(media) : null,
      m.mediaGroupId,
      m.replyTo,
      m.postedAt,
      m.source === "import" ? "import" : c.by,
      c.confidence,
    )
    .first<{ id: number }>();
  return r?.id ?? null;
}

// ---------------------------------------------------------------- linking

export async function linkToken(env: Env, memberId: string): Promise<string> {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  await env.DB.prepare("INSERT INTO telegram_link_tokens (token, member_id, expires_at) VALUES (?, ?, ?)")
    .bind(token, memberId, new Date(Date.now() + 3600e3).toISOString())
    .run();
  return token;
}

async function linkMember(env: Env, token: string, from: any): Promise<string> {
  const row = await env.DB.prepare("SELECT member_id, expires_at FROM telegram_link_tokens WHERE token = ?").bind(token).first<{ member_id: string; expires_at: string }>();
  await env.DB.prepare("DELETE FROM telegram_link_tokens WHERE token = ? OR expires_at < ?").bind(token, now()).run();
  if (!row || row.expires_at < now()) return "That link has expired. Ask your assistant for a new one (\"link my Telegram\").";
  await env.DB.prepare("DELETE FROM telegram_links WHERE tg_user_id = ? OR member_id = ?").bind(from.id, row.member_id).run();
  await env.DB.prepare("INSERT INTO telegram_links (member_id, tg_user_id, tg_name, linked_at) VALUES (?, ?, ?, ?)")
    .bind(row.member_id, from.id, nameOf(from), now())
    .run();
  return "Linked. Your Stretch posts in your class group now show up under your Hope AI account, where you can pull them into your private responses or change who sees them. Send /unlink to undo.";
}

export async function linkedMemberId(env: Env, tgUserId: number): Promise<string | null> {
  const r = await env.DB.prepare("SELECT member_id FROM telegram_links WHERE tg_user_id = ?").bind(tgUserId).first<{ member_id: string }>();
  return r?.member_id ?? null;
}

export async function tgUserOf(env: Env, memberId: string): Promise<number | null> {
  const r = await env.DB.prepare("SELECT tg_user_id FROM telegram_links WHERE member_id = ?").bind(memberId).first<{ tg_user_id: number }>();
  return r?.tg_user_id ?? null;
}

// ---------------------------------------------------------------- webhook

const INTRO = `👋 Hi, I'm the Hope AI archive bot.

I keep a private archive of this class's Stretch posts (assignments, responses, check-ins and reflections), so they don't get buried in the chat. I read the group to find them, and drop everything else without saving it.

• The archive is for this class only.
• Your posts are yours: reply to one with /hide to keep it out of the archive, or /forget to delete it.
• Hope AI members can link their Telegram account to pull their posts into their private Stretch responses.

/help shows this again.`;

const HELP = `${INTRO}

Commands:
/hide (reply to your post): keep it out of the class archive
/forget (reply to your post): delete it from the archive
/class <slug>: (Hope AI admin) bind this group to its class, e.g. /class lv236`;

export async function handleWebhook(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!env.TELEGRAM_WEBHOOK_SECRET || request.headers.get("x-telegram-bot-api-secret-token") !== env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response("forbidden", { status: 403 });
  }
  const update = (await request.json()) as any;
  ctx.waitUntil(processUpdate(env, update).catch((e) => console.error("telegram update failed", e?.message ?? e)));
  return new Response("ok");
}

export async function processUpdate(env: Env, update: any): Promise<void> {
  // Added to or removed from a group.
  const mcm = update.my_chat_member;
  if (mcm && ["group", "supergroup"].includes(mcm.chat?.type)) {
    const status = mcm.new_chat_member?.status;
    if (status === "member" || status === "administrator") {
      await ensureGroup(env, mcm.chat);
      // Silent until an admin enables it; then it introduces itself (bindGroup).
      if (!["member", "administrator"].includes(mcm.old_chat_member?.status) && (await groupPurpose(env, mcm.chat.id)) === "stretches") {
        await say(env, mcm.chat.id, INTRO);
      }
    } else if (status === "left" || status === "kicked") {
      await env.DB.prepare("UPDATE telegram_groups SET active = 0 WHERE chat_id = ?").bind(mcm.chat.id).run();
    }
    return;
  }

  const m = update.message ?? update.edited_message;
  if (!m || m.from?.is_bot) return;
  const text: string = m.text ?? m.caption ?? "";

  // Private chat with the bot: linking.
  if (m.chat?.type === "private") {
    const start = text.match(/^\/start(?:@\w+)?\s+(\S+)/);
    if (start) return void (await say(env, m.chat.id, await linkMember(env, start[1], m.from)));
    if (/^\/unlink/.test(text)) {
      await env.DB.prepare("DELETE FROM telegram_links WHERE tg_user_id = ?").bind(m.from.id).run();
      return void (await say(env, m.chat.id, "Unlinked. Your past posts stay in the class archive under your Telegram name; reply /forget to any of them in the group to delete it."));
    }
    return void (await say(env, m.chat.id, "Hi! To link this Telegram account to Hope AI, ask your assistant to \"link my Telegram\" and open the link it gives you."));
  }
  if (!["group", "supergroup"].includes(m.chat?.type)) return;
  await ensureGroup(env, m.chat);
  const purpose = await groupPurpose(env, m.chat.id);

  // Commands in the group. Outside a Stretch group, only an admin's /class is answered.
  const cmd = text.match(/^\/(\w+)(?:@\w+)?\s*(.*)$/s);
  if (cmd && purpose !== "stretches" && cmd[1] !== "class") return;
  if (cmd) {
    const [, name, arg] = cmd;
    if (name === "help" || name === "start") return void (await say(env, m.chat.id, HELP, m.message_id, m.message_thread_id));
    if (name === "hide" || name === "forget") {
      const target = m.reply_to_message ? await postByMessage(env, m.chat.id, m.reply_to_message.message_id) : null;
      if (!target) return void (await say(env, m.chat.id, `Reply to your own post with /${name}.`, m.message_id, m.message_thread_id));
      if (target.tg_user_id !== m.from.id) return void (await say(env, m.chat.id, "Only the person who posted it can do that.", m.message_id, m.message_thread_id));
      if (name === "hide") await env.DB.prepare("UPDATE stretch_posts SET level = 'private' WHERE id = ?").bind(target.id).run();
      else await env.DB.prepare("DELETE FROM stretch_posts WHERE id = ?").bind(target.id).run();
      return void (await say(env, m.chat.id, name === "hide" ? "Hidden from the class archive. Only you can see it." : "Deleted from the archive.", m.message_id, m.message_thread_id));
    }
    if (name === "class") {
      const memberId = await linkedMemberId(env, m.from.id);
      const admin = memberId ? await env.DB.prepare("SELECT role FROM members WHERE id = ?").bind(memberId).first<{ role: string }>() : null;
      if (admin?.role !== "admin") return void (await say(env, m.chat.id, "Only a Hope AI admin with a linked Telegram account can bind this group.", m.message_id, m.message_thread_id));
      const [slug, how] = arg.trim().split(/\s+/);
      return void (await say(env, m.chat.id, await bindGroup(env, m.chat.id, slug ?? "", (how as Purpose) ?? "stretches"), m.message_id, m.message_thread_id));
    }
    return;
  }

  // Only a Stretch group is read. Anywhere else, the message is dropped unread.
  if (purpose !== "stretches") return;

  await ingest(env, {
    chatId: m.chat.id,
    messageId: m.message_id,
    threadId: m.message_thread_id ?? null,
    tgUserId: m.from?.id ?? null,
    author: nameOf(m.from),
    text,
    media: mediaOf(m),
    mediaGroupId: m.media_group_id ?? null,
    replyTo: m.reply_to_message?.message_id ?? null,
    postedAt: isoOf(m.date),
    source: "live",
  });
}

/**
 * Give a group its purpose: "stretches" (archive its Stretch posts for the
 * class), "linked" (tied to the class, nothing read or kept), or "none"
 * (ignored, and its archive is left as it was).
 */
export async function bindGroup(env: Env, chatId: number, slug: string, purpose: Purpose = "stretches"): Promise<string> {
  if (!PURPOSES.includes(purpose)) return `Purpose must be one of ${PURPOSES.join(", ")}.`;
  const g = await env.DB.prepare("SELECT title, purpose FROM telegram_groups WHERE chat_id = ?").bind(chatId).first<{ title: string | null; purpose: Purpose }>();
  if (!g) return `The bot hasn't seen chat ${chatId}. Add it to the group first (see telegram_groups).`;
  if (purpose === "none") {
    await env.DB.prepare("UPDATE telegram_groups SET purpose = 'none' WHERE chat_id = ?").bind(chatId).run();
    return `${g.title ?? chatId}: ignored from now on. Nothing in it is read.`;
  }
  const c = await env.DB.prepare("SELECT id, name, kind FROM circles WHERE slug = ?").bind(slug.toLowerCase()).first<{ id: string; name: string; kind: string }>();
  if (!c) return `No circle "${slug}". Create the class circle first (create_circle, kind class).`;
  if (c.kind !== "class") return `"${slug}" is a ${c.kind} circle; bind the group to its class.`;
  await env.DB.prepare("UPDATE telegram_groups SET circle_id = ?, purpose = ? WHERE chat_id = ?").bind(c.id, purpose, chatId).run();
  await env.DB.prepare("UPDATE stretch_posts SET circle_id = ? WHERE chat_id = ?").bind(c.id, chatId).run();
  if (purpose === "stretches" && g.purpose !== "stretches") {
    try {
      await say(env, chatId, INTRO);
    } catch {
      /* the bot may not be able to post; binding still stands */
    }
    return `${g.title ?? chatId} is now ${c.name}'s Stretch group. The bot introduced itself and archives Stretch posts from here on.`;
  }
  return purpose === "stretches"
    ? `${g.title ?? chatId} is ${c.name}'s Stretch group.`
    : `${g.title ?? chatId} is linked to ${c.name}. The bot doesn't read or keep anything from it.`;
}

// ---------------------------------------------------------------- history import

/**
 * Import a Telegram Desktop export (result.json, "Export chat history" → JSON),
 * a batch at a time. Each message goes through the same classifier; only
 * Stretch posts are kept. Media shows as the export's file path.
 */
export async function handleImport(request: Request, env: Env): Promise<Response> {
  if (!env.TELEGRAM_WEBHOOK_SECRET || request.headers.get("authorization") !== `Bearer ${env.TELEGRAM_WEBHOOK_SECRET}`) {
    return new Response("forbidden", { status: 403 });
  }
  const body = (await request.json()) as { chat_id: number; title?: string; messages: any[] };
  await ensureGroup(env, { id: body.chat_id, title: body.title });
  // Weekly re-imports of a full export only process what's new since the last one.
  const lastKey = `hopeai-tg-import-last:${body.chat_id}`;
  const last = Number((await env.OAUTH_KV.get(lastKey)) ?? 0);
  let kept = 0;
  let skipped = 0;
  let newest = last;
  for (const msg of body.messages ?? []) {
    if (msg.type !== "message") continue;
    if (Number(msg.id) <= last) {
      skipped++;
      continue;
    }
    newest = Math.max(newest, Number(msg.id));
    const text = Array.isArray(msg.text) ? msg.text.map((t: any) => (typeof t === "string" ? t : t.text)).join("") : String(msg.text ?? "");
    const media = msg.photo ? [{ type: "photo", path: msg.photo }] : msg.media_type ? [{ type: msg.media_type, path: msg.file }] : [];
    const id = await ingest(env, {
      chatId: body.chat_id,
      messageId: msg.id,
      threadId: null,
      tgUserId: typeof msg.from_id === "string" && msg.from_id.startsWith("user") ? Number(msg.from_id.slice(4)) : null,
      author: msg.from ?? "Someone",
      text,
      media,
      mediaGroupId: null,
      replyTo: msg.reply_to_message_id ?? null,
      postedAt: new Date(msg.date_unixtime ? Number(msg.date_unixtime) * 1000 : Date.parse(msg.date)).toISOString(),
      source: "import",
    });
    if (id) kept++;
  }
  if (newest > last) await env.OAUTH_KV.put(lastKey, String(newest));
  return Response.json({ received: body.messages?.length ?? 0, kept, skipped });
}

export async function setupWebhook(env: Env): Promise<string> {
  const url = `${(env.PUBLIC_URL ?? "").replace(/\/$/, "")}/telegram/webhook`;
  await tg(env, "setWebhook", {
    url,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message", "edited_message", "my_chat_member"],
    drop_pending_updates: false,
  });
  await tg(env, "setMyCommands", {
    commands: [
      { command: "help", description: "What this bot keeps, and how to hide or delete your posts" },
      { command: "hide", description: "Reply to your post: keep it out of the class archive" },
      { command: "forget", description: "Reply to your post: delete it from the archive" },
    ],
  });
  await env.OAUTH_KV.delete("hopeai-tg-me");
  const me = await botInfo(env);
  const info = await tg(env, "getWebhookInfo");
  return [
    `Bot @${me.username} is connected. Webhook: ${info.url}${info.last_error_message ? ` (last error: ${info.last_error_message})` : ""}.`,
    me.can_read_all_group_messages
      ? "Privacy mode is off, so it can read the class group to find Stretch posts."
      : "⚠️ Privacy mode is ON, so the bot only sees commands. In @BotFather: /setprivacy → choose the bot → Disable. Then remove the bot from the group and add it again (Telegram applies the change only on re-adding).",
  ].join("\n");
}
