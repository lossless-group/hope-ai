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

import { myBoards } from "./board";
import { parseDue } from "./due";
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
export async function botInfo(env: Env): Promise<{ id: number; username: string; first_name?: string; can_read_all_group_messages: boolean }> {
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

// ---------------------------------------------------------------- judging posts

/** A Stretch the class has been given, as found in its group. */
export interface OpenStretch {
  id: number;
  title: string;
  announced_at: string;
  due_text: string | null;
  due_at: string | null;
  /** The assignment's wording, when known: posts often echo it without the title. */
  ask?: string | null;
}

export interface Judgment {
  kind: PostKind | "other";
  /** The class Stretch this post is about (an existing one). */
  stretchId: number | null;
  /** A Stretch announced in this post that isn't in the list yet. */
  newStretch: { title: string; due_text: string | null; due_at: string | null } | null;
  /** Does this post show its author completed the Stretch? */
  completes: boolean;
  confidence: number;
  note: string | null;
  by: "ai" | "rule";
}

export interface Candidate {
  text: string;
  hasMedia: boolean;
  author: string;
  date: string;
  open: OpenStretch[];
  /** The Stretch of the post this one replies to, if that post is archived. */
  replyTo?: { kind: PostKind; stretchId: number | null } | null;
}

const COMPLETION_WORDS = /\b(done|did (it|mine|this|the)|completed?|finished|stretch|called|spoke|talked)\b|[✅✔🎉🙌]/i;
const TIMEZONE = "America/Los_Angeles";

export async function judge(env: Env, c: Candidate): Promise<Judgment> {
  const text = c.text.trim();
  const none = (by: "ai" | "rule", confidence = 1): Judgment => ({ kind: "other", stretchId: null, newStretch: null, completes: false, confidence, note: null, by });
  // Short chatter with no sign of a Stretch never reaches the model.
  if (text.length < 40 && !c.hasMedia && !c.replyTo && !COMPLETION_WORDS.test(text)) return none("rule");
  if (!text) return none("rule", 0.5);

  const list = c.open.length
    ? c.open.map((s) => `[${s.id}] ${s.title} (announced ${s.announced_at.slice(0, 10)}${s.due_text ? `, due ${s.due_text}` : ""})${s.ask ? `\n    asks: ${s.ask.replace(/\s+/g, " ").slice(0, 450)}` : ""}`).join("\n")
    : "(none announced yet)";
  const system = `You read posts from a coaching class's Telegram "Stretch line". Coaches or staff announce "Stretches": homework with a deadline (e.g. "call your juiciest hero and ask these questions, post by Tuesday 4:44 PM"). Participants then post that they did it: who they spoke with, answers, photos, what they learned. Accountability captains need to count who completed each Stretch.

Stretches announced so far, newest first (id, title, the start of what it asks):
${list}

Classify the post:
- "announcement": assigns a NEW Stretch (give new_title and due_text), or restates/reminds about a listed one (give its stretch_id; no new_title). A follow-up with its own work to do ("Part 2", "Final Part") is NEW, even when it builds on a listed one.
- "response": the author reports doing a Stretch, with substance.
- "checkin": a short claim of having done it ("Done!", "Completed my stretch ✅").
- "reflection": what the author learned or felt from doing a Stretch.
- "other": anything else (logistics, encouragement, questions, jokes, cheering someone else on).

completes = true only if the post shows that ITS AUTHOR did a Stretch (response, checkin, or a reflection that makes clear they did it). Cheering for someone else, asking about the Stretch, or saying they will do it later is not completion.
stretch_id: the listed Stretch the post is about, old or new: people catch up on Stretches from weeks ago. Match on what the post says (its title, its questions, what the person did) against what each Stretch asks. The activity itself must fit: money raised for a cause is not a Stretch about something else. The class may be doing a Stretch that isn't listed. If nothing in the post ties it to one listed Stretch, use null. Never pick the most recent one just because it is recent.
match: the few words in the post that tie it to that Stretch, or null. Without them, stretch_id is null.
If this is a new announcement, also give due_at: the deadline as ISO 8601 with offset in ${TIMEZONE}, worked out from the post's date, or null.

Reply with JSON only: {"kind": "...", "match": <string or null>, "stretch_id": <id or null>, "new_title": <string or null>, "due_text": <string or null>, "due_at": <string or null>, "completes": <true|false>, "confidence": <0..1>, "note": "<one short reason>"}`;
  const user = `Posted by: ${c.author}\nPosted at: ${c.date}\nHas photo/video: ${c.hasMedia ? "yes" : "no"}${c.replyTo ? `\nIt replies to a ${c.replyTo.kind} post${c.replyTo.stretchId ? ` about Stretch [${c.replyTo.stretchId}]` : ""}` : ""}\nPost:\n${text.slice(0, 3500)}`;

  // Telegram never re-sends a message, so a failed call or a garbled reply gets a second try.
  let j: any = null;
  for (let attempt = 1; attempt <= 2 && !j; attempt++) {
    try {
      const out: any = await env.AI.run(MODEL as any, {
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        max_tokens: 320,
        temperature: 0,
      } as any);
      const raw = typeof out?.response === "string" ? out.response : JSON.stringify(out?.response ?? out);
      j = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
    } catch (e: any) {
      // The error's name only: a JSON error's message quotes the reply, which can quote the post.
      console.error("judge: no usable answer", JSON.stringify({ attempt, error: e?.name ?? "Error", posted_at: c.date, length: text.length }));
    }
  }
  if (!j) return none("rule", 0);
  const kind: PostKind | "other" = (KINDS as readonly string[]).includes(j.kind) ? j.kind : "other";
  const confidence = Math.max(0, Math.min(1, Number(j.confidence) || 0));
  if (kind === "other" || confidence < 0.5) return { ...none("ai", confidence), note: j.note ? String(j.note).slice(0, 200) : null };
  // For anything but an announcement, a Stretch picked without saying what ties the post to it is a guess.
  const known = kind === "announcement" || j.match ? c.open.find((s) => s.id === Number(j.stretch_id)) : undefined;
  const newStretch =
    kind === "announcement" && !known && j.new_title
      ? {
          title: String(j.new_title).slice(0, 120),
          due_text: j.due_text ? String(j.due_text).slice(0, 120) : null,
          due_at: j.due_at && !Number.isNaN(Date.parse(j.due_at)) ? new Date(j.due_at).toISOString() : null,
        }
      : null;
  // No Stretch named: take the replied-to post's, or, for a bare "Done ✅", the
  // newest one while it's still due. Anything else stays unsorted for a captain
  // (unsorted_stretch_posts) instead of being counted toward the wrong Stretch.
  const newest = c.open[0];
  const current = kind === "checkin" && text.length < 40 && newest?.due_at && c.date <= newest.due_at ? newest.id : null;
  return {
    kind,
    stretchId: known?.id ?? (kind !== "announcement" ? c.replyTo?.stretchId ?? current : null),
    newStretch,
    completes: kind !== "announcement" && j.completes === true,
    confidence,
    note: j.note ? String(j.note).slice(0, 200) : null,
    by: "ai",
  };
}

/** Back-compat for classify_preview: judge against the class's current Stretches. */
export async function classify(env: Env, c: { text: string; hasMedia: boolean; author: string; date: string; chatId?: number }): Promise<Judgment> {
  return judge(env, { ...c, open: c.chatId ? await openStretches(env, c.chatId, c.date) : [] });
}

/** Every Stretch this class had been given by a moment, newest first: all of them still count until Day 100. */
export async function openStretches(env: Env, chatId: number, at: string): Promise<OpenStretch[]> {
  const since = new Date(Date.parse(at) - 120 * 86400e3).toISOString();
  return (
    await env.DB.prepare(
      `SELECT cs.id, cs.title, cs.announced_at, cs.due_text, cs.due_at, COALESCE(a.text, cs.ask) AS ask
       FROM class_stretches cs LEFT JOIN stretch_posts a ON a.id = cs.announcement_id
       WHERE cs.chat_id = ? AND cs.announced_at <= ? AND cs.announced_at >= ? ORDER BY cs.announced_at DESC LIMIT 60`,
    )
      .bind(chatId, at, since)
      .all<OpenStretch>()
  ).results;
}

/** A Stretch in the repo's catalog whose title matches, so private responses line up. */
export function catalogFor(title: string): string | null {
  const words = (t: string) => new Set(t.toLowerCase().replace(/stretch/g, "").match(/[a-z]{3,}/g) ?? []);
  const w = words(title);
  let best: [string | null, number] = [null, 0];
  for (const [slug, s] of Object.entries(STRETCHES)) {
    const c = words(s.title);
    const overlap = [...w].filter((x) => c.has(x)).length / Math.max(1, Math.min(w.size, c.size));
    if (overlap > best[1]) best = [slug, overlap];
  }
  return best[1] >= 0.6 ? best[0] : null;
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
  class_stretch_id: number | null;
  completes: number;
  note: string | null;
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

async function adoptPlaceholder(env: Env, chatId: number, tgUserId: number, name: string): Promise<void> {
  const ph = await env.DB.prepare(
    "SELECT tg_user_id, role, first_seen, display_name FROM telegram_members WHERE chat_id = ? AND tg_user_id < 0 AND (lower(name) = lower(?) OR lower(display_name) = lower(?))",
  )
    .bind(chatId, name.trim(), name.trim())
    .first<{ tg_user_id: number; role: string; first_seen: string; display_name: string | null }>();
  if (!ph) return;
  await env.DB.batch([
    env.DB.prepare("UPDATE stretch_posts SET tg_user_id = ? WHERE chat_id = ? AND tg_user_id = ?").bind(tgUserId, chatId, ph.tg_user_id),
    env.DB.prepare(
      "UPDATE telegram_members SET first_seen = MIN(first_seen, ?), role = CASE WHEN role = 'participant' THEN ? ELSE role END, display_name = COALESCE(display_name, ?) WHERE chat_id = ? AND tg_user_id = ?",
    ).bind(ph.first_seen, ph.role, ph.display_name, chatId, tgUserId),
    env.DB.prepare("UPDATE OR IGNORE class_captains SET tg_user_id = ? WHERE chat_id = ? AND tg_user_id = ?").bind(tgUserId, chatId, ph.tg_user_id),
    env.DB.prepare("DELETE FROM class_captains WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, ph.tg_user_id),
    env.DB.prepare("UPDATE OR IGNORE board_flags SET tg_user_id = ? WHERE chat_id = ? AND tg_user_id = ?").bind(tgUserId, chatId, ph.tg_user_id),
    env.DB.prepare("DELETE FROM board_flags WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, ph.tg_user_id),
    env.DB.prepare("UPDATE telegram_members SET power_team = COALESCE(power_team, (SELECT power_team FROM telegram_members WHERE chat_id = ? AND tg_user_id = ?)) WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, ph.tg_user_id, chatId, tgUserId),
    env.DB.prepare("DELETE FROM telegram_members WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, ph.tg_user_id),
  ]);
}

/** Put someone on the group's roster, or note that they were here again. */
async function rosterSeen(env: Env, chatId: number, tgUserId: number, name: string, at: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO telegram_members (chat_id, tg_user_id, name, first_seen, last_seen) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(chat_id, tg_user_id) DO UPDATE SET name = excluded.name,
       first_seen = MIN(first_seen, excluded.first_seen), last_seen = MAX(last_seen, excluded.last_seen)`,
  )
    .bind(chatId, tgUserId, name, at, at)
    .run();
  // HTML exports carry no ids for people without a profile photo, so their
  // imported posts sit under a placeholder (a negative id) keyed by name. The
  // first post with a real id and the same name takes them over.
  if (tgUserId > 0) await adoptPlaceholder(env, chatId, tgUserId, name);
}

/** Classify one group message and archive it if it's about a Stretch. Returns the post id, or null. */
export async function ingest(env: Env, m: IncomingMessage): Promise<number | null> {
  const circleId = await groupCircle(env, m.chatId);
  // The roster: everyone who posts here, so "not completed" can be counted.
  if (m.tgUserId) await rosterSeen(env, m.chatId, m.tgUserId, m.author, m.postedAt);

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
  const j = await judge(env, {
    text: m.text,
    hasMedia: m.media.length > 0,
    author: m.author,
    date: m.postedAt,
    open: await openStretches(env, m.chatId, m.postedAt),
    replyTo: parent ? { kind: parent.kind, stretchId: parent.class_stretch_id } : null,
  });
  if (j.kind === "other") {
    // A long post that gets dropped may be a missed announcement. Leave a trace, never its text or author.
    if (m.text.length >= 400) console.warn("dropped a long post", JSON.stringify({ chat: m.chatId, message: m.messageId, posted_at: m.postedAt, length: m.text.length, by: j.by, confidence: j.confidence }));
    return null;
  }

  let media = m.media;
  if (m.mediaGroupId) {
    const key = `hopeai-tg-album:${m.chatId}:${m.mediaGroupId}`;
    const held = ((await env.OAUTH_KV.get(key, "json")) as any[]) ?? [];
    if (held.length) {
      media = [...media, ...held];
      await env.OAUTH_KV.delete(key);
    }
  }

  // A new Stretch: add it to the class's list, so later posts can complete it.
  let stretchId = j.stretchId;
  let catalog: string | null = null;
  if (j.newStretch) {
    catalog = catalogFor(j.newStretch.title);
    const dueAt = parseDue(j.newStretch.due_text, m.postedAt, TIMEZONE) ?? j.newStretch.due_at;
    // The same Stretch posted again within a week is a re-post (often with a new deadline), not a new one.
    const again = await env.DB.prepare(
      "SELECT id FROM class_stretches WHERE chat_id = ? AND lower(trim(title)) = lower(trim(?)) AND announced_at >= ? ORDER BY announced_at DESC LIMIT 1",
    )
      .bind(m.chatId, j.newStretch.title, new Date(Date.parse(m.postedAt) - 7 * 86400e3).toISOString())
      .first<{ id: number }>();
    if (again) {
      await env.DB.prepare("UPDATE class_stretches SET due_text = COALESCE(?, due_text), due_at = COALESCE(?, due_at) WHERE id = ?")
        .bind(j.newStretch.due_text, dueAt, again.id)
        .run();
      stretchId = again.id;
    } else {
      const created = await env.DB.prepare(
        `INSERT INTO class_stretches (chat_id, circle_id, title, catalog, announced_at, due_text, due_at, found_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'ai') RETURNING id`,
      )
        .bind(m.chatId, circleId, j.newStretch.title, catalog, m.postedAt, j.newStretch.due_text, dueAt)
        .first<{ id: number }>();
      stretchId = created?.id ?? null;
    }
  } else if (stretchId) {
    catalog = (await env.DB.prepare("SELECT catalog FROM class_stretches WHERE id = ?").bind(stretchId).first<{ catalog: string | null }>())?.catalog ?? null;
  }
  // Whoever assigns a new Stretch is staff or a coach, not a participant to count.
  // Reminders and re-shares don't count: captains and classmates post those too.
  if (j.kind === "announcement" && j.newStretch && m.tgUserId) {
    await env.DB.prepare("UPDATE telegram_members SET role = 'staff' WHERE chat_id = ? AND tg_user_id = ? AND role = 'participant'").bind(m.chatId, m.tgUserId).run();
  }

  const r = await env.DB.prepare(
    `INSERT INTO stretch_posts (chat_id, message_id, thread_id, circle_id, tg_user_id, author_name, stretch, stretch_guess, kind, text, media,
       media_group_id, reply_to, posted_at, classified_by, confidence, class_stretch_id, completes, note)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      catalog,
      j.newStretch?.title ?? null,
      j.kind,
      m.text,
      media.length ? JSON.stringify(media) : null,
      m.mediaGroupId,
      m.replyTo,
      m.postedAt,
      m.source === "import" ? `import:${j.by}` : j.by,
      j.confidence,
      stretchId,
      j.completes ? 1 : 0,
      j.note,
    )
    .first<{ id: number }>();
  if (j.newStretch && stretchId && r) {
    await env.DB.prepare("UPDATE class_stretches SET announcement_id = ? WHERE id = ?").bind(r.id, stretchId).run();
  }
  return r?.id ?? null;
}

// ---------------------------------------------------------------- /stretch

/** Who may change the class's list from Telegram: its captains and coaches, or a linked admin, captain or coach. */
async function stewardsHere(env: Env, chatId: number, tgUserId: number): Promise<boolean> {
  const r = await env.DB.prepare(
    `SELECT 1 FROM class_captains WHERE chat_id = ?1 AND tg_user_id = ?2
     UNION SELECT 1 FROM telegram_members WHERE chat_id = ?1 AND tg_user_id = ?2 AND role = 'coach'
     UNION SELECT 1 FROM telegram_links l JOIN members m ON m.id = l.member_id WHERE l.tg_user_id = ?2 AND m.role = 'admin'
     UNION SELECT 1 FROM telegram_links l JOIN memberships ms ON ms.member_id = l.member_id
       JOIN telegram_groups g ON g.circle_id = ms.circle_id WHERE g.chat_id = ?1 AND l.tg_user_id = ?2 AND ms.role IN ('captain', 'coach')`,
  )
    .bind(chatId, tgUserId)
    .first();
  return !!r;
}

const STRETCH_USAGE = `Captains: reply to the post that announced a Stretch with /stretch, and I'll add it to the class's list.

To set the title or deadline yourself: /stretch Title | Friday 10:44 PM
To change only the deadline: /stretch | Friday 10:44 PM`;

/**
 * A captain replies to an announcement with /stretch: add it to the class's
 * Stretches with its own wording and date. On a Stretch already listed, a
 * title or deadline after the command corrects it.
 */
async function stretchCommand(env: Env, m: any, arg: string): Promise<string> {
  const chatId: number = m.chat.id;
  await rosterSeen(env, chatId, m.from.id, nameOf(m.from), isoOf(m.date));
  if (!(await stewardsHere(env, chatId, m.from.id))) return "Only the class's captains and coaches can add a Stretch.";
  const target = m.reply_to_message;
  const ask = String(target?.text ?? target?.caption ?? "").trim();
  if (!target || !ask) return STRETCH_USAGE;
  if (target.from?.is_bot) return "That's one of my own posts. Reply to the announcement itself.";

  const [t = "", ...rest] = arg.split("|");
  const title = t.trim().replace(/\s+/g, " ").slice(0, 120);
  const dueText = rest.join("|").trim().slice(0, 120);
  const postedAt = isoOf(target.date);
  // Forwarded from another group: it was announced when it was first posted there.
  const announcedAt = target.forward_origin?.date ? isoOf(target.forward_origin.date) : postedAt;
  if (dueText && !parseDue(dueText, announcedAt, TIMEZONE)) return `I couldn't read "${dueText}" as a deadline. Try a day and time, like: /stretch | Friday 10:44 PM`;

  // The same post may be archived from an export, which numbers messages differently.
  const archived = await env.DB.prepare("SELECT * FROM stretch_posts WHERE chat_id = ? AND posted_at = ? AND substr(text, 1, 80) = substr(?, 1, 80)")
    .bind(chatId, postedAt, ask)
    .first<StretchPost>();
  type Row = { id: number; title: string; due_text: string | null; due_at: string | null; announced_at: string };
  const done = (verb: string, s: Row) => {
    const due = s.due_at ? new Date(s.due_at).toLocaleString("en-US", { timeZone: TIMEZONE, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
    return `${verb}: ${s.title}\n${due ? `Due ${due} (Las Vegas time).` : "No deadline set."}\n\nNot right? Captains can reply to the announcement with /stretch Title | Friday 10:44 PM`;
  };
  const correct = async (s: Row): Promise<string> => {
    const moved = announcedAt !== postedAt && s.announced_at === postedAt;
    if (!title && !dueText && !moved) return done("Already on the list", s);
    const from = moved ? announcedAt : s.announced_at;
    const fixed = await env.DB.prepare("UPDATE class_stretches SET title = ?, due_text = ?, due_at = ?, announced_at = ?, found_by = 'manual' WHERE id = ? RETURNING id, title, due_text, due_at, announced_at")
      .bind(title || s.title, dueText || s.due_text, dueText || moved ? parseDue(dueText || s.due_text, from, TIMEZONE) ?? s.due_at : s.due_at, from, s.id)
      .first<Row>();
    return done("Updated", fixed!);
  };

  if (archived) {
    const listed = await env.DB.prepare("SELECT id, title, due_text, due_at, announced_at FROM class_stretches WHERE announcement_id = ?").bind(archived.id).first<Row>();
    if (listed) return correct(listed);
  }
  // Read the title and deadline from the post. The captain has already said it's an announcement.
  const j = title && dueText ? null : await judge(env, { text: ask, hasMedia: false, author: nameOf(target.from), date: announcedAt, open: [] });
  const firstLine = ask.split("\n").map((l) => l.trim()).find(Boolean) ?? "Stretch";
  const name = title || j?.newStretch?.title || firstLine.slice(0, 80);
  const due = dueText || j?.newStretch?.due_text || null;
  const dueAt = parseDue(due, announcedAt, TIMEZONE) ?? j?.newStretch?.due_at ?? null;

  const same = await env.DB.prepare(
    "SELECT id, title, due_text, due_at, announced_at FROM class_stretches WHERE chat_id = ? AND lower(trim(title)) = lower(trim(?)) ORDER BY announced_at DESC LIMIT 1",
  )
    .bind(chatId, name)
    .first<Row>();
  if (same) return dueText ? correct(same) : done("Already on the list", same);

  const circleId = await groupCircle(env, chatId);
  const s = await env.DB.prepare(
    "INSERT INTO class_stretches (chat_id, circle_id, title, catalog, announced_at, due_text, due_at, ask, found_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual') RETURNING id, title, due_text, due_at, announced_at",
  )
    .bind(chatId, circleId, name, catalogFor(name), announcedAt, due, dueAt, ask.slice(0, 4000))
    .first<Row>();
  // File the post as this Stretch's announcement. If its message number is taken by an imported post, the Stretch keeps its own copy of the wording.
  const post = archived
    ? await env.DB.prepare("UPDATE stretch_posts SET kind = 'announcement', completes = 0, class_stretch_id = ?, classified_by = 'manual', note = 'announced (set by a captain)' WHERE id = ? RETURNING id").bind(s!.id, archived.id).first<{ id: number }>()
    : await env.DB.prepare(
        `INSERT INTO stretch_posts (chat_id, message_id, circle_id, tg_user_id, author_name, stretch_guess, kind, text, posted_at, classified_by, confidence, class_stretch_id, completes, note)
         VALUES (?, ?, ?, ?, ?, ?, 'announcement', ?, ?, 'manual', 1, ?, 0, 'announced (set by a captain)') ON CONFLICT(chat_id, message_id) DO NOTHING RETURNING id`,
      )
        .bind(chatId, target.message_id, circleId, target.from?.id ?? null, nameOf(target.from), name, ask, postedAt, s!.id)
        .first<{ id: number }>();
  if (post) await env.DB.prepare("UPDATE class_stretches SET announcement_id = ? WHERE id = ?").bind(post.id, s!.id).run();
  return done("Added to the class's Stretches", s!);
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

async function mineMessage(env: Env, tgUserId: number): Promise<string> {
  const boards = await myBoards(env, tgUserId);
  if (!boards.length) return "I don't have any Stretch posts from you yet. Post a Stretch in your class's STRETCH LINE and try /mine again.";
  return [
    "☀️ Your Stretch board. It's yours alone, so don't forward it.",
    ...boards.map((b) => `${b.title}: ${b.link}`),
    "",
    "Every Stretch still counts until Day 100.",
  ].join("\n");
}

const HELP = `${INTRO}

Commands:
/mine: your own Stretch board, with what's waiting for you (sent by DM)
/hide (reply to your post): keep it out of the class archive
/forget (reply to your post): delete it from the archive
/stretch (captains, reply to an announcement): add it to the class's Stretches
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
    if (/^\/(mine|start(?:@\w+)?\s+mine)\b/.test(text)) return void (await say(env, m.chat.id, await mineMessage(env, m.from.id)));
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
    if (name === "mine") {
      const bot = await botInfo(env);
      return void (await say(env, m.chat.id, `Your own Stretch board is private, so I send it by DM: open https://t.me/${bot.username}?start=mine and press Start.`, m.message_id, m.message_thread_id));
    }
    if (name === "help" || name === "start") return void (await say(env, m.chat.id, HELP, m.message_id, m.message_thread_id));
    if (name === "hide" || name === "forget") {
      const target = m.reply_to_message ? await postByMessage(env, m.chat.id, m.reply_to_message.message_id) : null;
      if (!target) return void (await say(env, m.chat.id, `Reply to your own post with /${name}.`, m.message_id, m.message_thread_id));
      if (target.tg_user_id !== m.from.id) return void (await say(env, m.chat.id, "Only the person who posted it can do that.", m.message_id, m.message_thread_id));
      if (name === "hide") await env.DB.prepare("UPDATE stretch_posts SET level = 'private' WHERE id = ?").bind(target.id).run();
      else await env.DB.prepare("DELETE FROM stretch_posts WHERE id = ?").bind(target.id).run();
      return void (await say(env, m.chat.id, name === "hide" ? "Hidden from the class archive. Only you can see it." : "Deleted from the archive.", m.message_id, m.message_thread_id));
    }
    if (name === "stretch") return void (await say(env, m.chat.id, await stretchCommand(env, m, arg), m.message_id, m.message_thread_id));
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
  // The bot's own posts (its notice, replies) show up in exports; they're not the class's.
  const me = env.TELEGRAM_BOT_TOKEN ? await botInfo(env).catch(() => null) : null;
  const isBot = (msg: any) =>
    !!me && (msg.from_id === `user${me.id}` || (msg.from && [me.first_name, me.username, `@${me.username}`].includes(String(msg.from).trim())));
  for (const msg of body.messages ?? []) {
    if (msg.type !== "message") continue;
    if (isBot(msg)) {
      newest = Math.max(newest, Number(msg.id));
      continue;
    }
    if (Number(msg.id) <= last) {
      skipped++;
      continue;
    }
    newest = Math.max(newest, Number(msg.id));
    const text = Array.isArray(msg.text) ? msg.text.map((t: any) => (typeof t === "string" ? t : t.text)).join("") : String(msg.text ?? "");
    // An export numbers messages differently from what the bot saw live, so a post
    // Tex already archived is recognised by its time and opening words instead.
    const postedAt = new Date(msg.date_unixtime ? Number(msg.date_unixtime) * 1000 : Date.parse(msg.date)).toISOString();
    if (text.trim()) {
      const seen = await env.DB.prepare("SELECT 1 FROM stretch_posts WHERE chat_id = ? AND posted_at = ? AND substr(text, 1, 80) = substr(?, 1, 80)")
        .bind(body.chat_id, postedAt, text)
        .first();
      if (seen) {
        skipped++;
        continue;
      }
    }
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
      postedAt,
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
      { command: "stretch", description: "Captains: reply to an announcement to add its Stretch" },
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
