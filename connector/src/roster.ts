// The class roster: everyone in the class's Telegram group, who they are and
// what they do. Served at /m/<class>/roster, linked small at the foot of the
// board. Anyone with the address can read and change it, on purpose: this is a
// high-trust group (context-v/specs/Class-Roster-for-Captains.md). What keeps
// it safe is the log: every change records who made it and can be put back.

import { classChat } from "./board";
import { rosterPage } from "./roster-page";
import { html, messagePage } from "./pages";
import { tg } from "./telegram";
import { CAPTAIN_KINDS, normalizeCaptainKind, now, type Env } from "./store";

export interface RosterRow {
  chat_id: number;
  tg_user_id: number;
  name: string;
  display_name: string | null;
  username: string | null;
  given_name: string | null;
  called_as: string | null;
  sur_name: string | null;
  role: string;
  power_team: string | null;
  first_seen: string;
  last_seen: string;
  added_by: string | null;
}

/** What a person editing the roster can set. Leave a field out to keep it. */
export interface PersonPatch {
  givenName?: string;
  calledAs?: string;
  surName?: string;
  handle?: string;
  role?: string;
  team?: string;
  captains?: string[];
}

export const ROLES = ["participant", "staff", "coach", "exclude"];
const FIELDS = ["display_name", "username", "given_name", "called_as", "sur_name", "role", "power_team"] as const;
type Snapshot = Pick<RosterRow, (typeof FIELDS)[number]> & { captains: string[] };

export const shownName = (r: Pick<RosterRow, "display_name" | "name">) => r.display_name ?? r.name;
const text = (v: unknown, max = 60) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max) || null;
const same = (a: string | null, b: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export async function rosterRow(env: Env, chatId: number, id: number): Promise<RosterRow | null> {
  return env.DB.prepare("SELECT * FROM telegram_members WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, id).first<RosterRow>();
}

export async function rosterRows(env: Env, chatId: number): Promise<RosterRow[]> {
  return (await env.DB.prepare("SELECT * FROM telegram_members WHERE chat_id = ? ORDER BY COALESCE(display_name, name) COLLATE NOCASE").bind(chatId).all<RosterRow>()).results;
}

async function captainKinds(env: Env, chatId: number, id: number): Promise<string[]> {
  return (await env.DB.prepare("SELECT kind FROM class_captains WHERE chat_id = ? AND tg_user_id = ? ORDER BY kind").bind(chatId, id).all<{ kind: string }>()).results.map((r) => r.kind);
}

const snapshot = (r: RosterRow, captains: string[]): Snapshot => ({ ...(Object.fromEntries(FIELDS.map((f) => [f, r[f]])) as any), captains });

/** The fields that differ, before and after. */
function changed(before: Snapshot, after: Snapshot): { before: Partial<Snapshot>; after: Partial<Snapshot> } {
  const keys = [...FIELDS, "captains" as const].filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
  const pick = (s: Snapshot) => Object.fromEntries(keys.map((k) => [k, s[k]])) as Partial<Snapshot>;
  return { before: pick(before), after: pick(after) };
}

const logEntry = (env: Env, chatId: number, id: number, who: string, action: string, person: string, before: unknown, after: unknown) =>
  env.DB.prepare("INSERT INTO roster_log (chat_id, tg_user_id, who, action, person, before, after, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
    chatId, id, who, action, person, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, now(),
  );

/** Two people can't share a shown name (the tools find people by it) or a handle. */
function clash(rows: RosterRow[], id: number, s: Snapshot, telegramName: string): string | null {
  const others = rows.filter((r) => r.tg_user_id !== id);
  const shown = s.display_name ?? telegramName;
  const n = others.find((r) => same(shownName(r), shown));
  if (n) return `${shownName(n)} is already on the roster. If they're the same person, merge the two. If not, add something to tell them apart.`;
  const h = others.find((r) => same(r.username, s.username));
  if (h) return `@${s.username} already belongs to ${shownName(h)}. If they're the same person, merge the two.`;
  return null;
}

/** Work out the new values from what someone typed. Throws a plain sentence when something is wrong. */
function apply(rows: RosterRow[], was: Snapshot, p: PersonPatch, shown = ""): Snapshot {
  const next: Snapshot = { ...was };
  if (p.givenName !== undefined || p.calledAs !== undefined || p.surName !== undefined) {
    // Nobody has split their name yet: start from the one shown, so changing one part keeps the rest.
    if (shown && !was.given_name && !was.called_as && !was.sur_name) [next.given_name, next.sur_name] = [guessName(shown).givenName || null, guessName(shown).surName || null];
    if (p.givenName !== undefined) next.given_name = text(p.givenName);
    if (p.calledAs !== undefined) next.called_as = text(p.calledAs);
    if (p.surName !== undefined) next.sur_name = text(p.surName);
    next.display_name = [next.called_as ?? next.given_name, next.sur_name].filter(Boolean).join(" ") || null;
  }
  if (p.handle !== undefined) {
    const h = String(p.handle ?? "").trim().replace(/^(https?:\/\/)?(t\.me\/)?@?/i, "");
    if (h && !/^[A-Za-z0-9_]{4,32}$/.test(h)) throw new Error("That handle doesn't look right. It's the @name in their Telegram profile: letters, numbers and underscores.");
    next.username = h || null;
  }
  if (p.role !== undefined) {
    if (!ROLES.includes(p.role)) throw new Error(`Role is one of: ${ROLES.join(", ")}.`);
    next.role = p.role;
  }
  if (p.team !== undefined) {
    const t = text(p.team);
    next.power_team = rows.find((r) => same(r.power_team, t))?.power_team ?? t; // one spelling per group
  }
  if (p.captains !== undefined) {
    if (!Array.isArray(p.captains)) throw new Error("Captain roles should be a list.");
    next.captains = [...new Set(p.captains.map((k) => normalizeCaptainKind(k).slice(0, 40)).filter(Boolean))].sort();
  }
  return next;
}

function writes(env: Env, chatId: number, id: number, was: Snapshot, next: Snapshot): D1PreparedStatement[] {
  return [
    env.DB.prepare(`UPDATE telegram_members SET ${FIELDS.map((f) => `${f} = ?`).join(", ")} WHERE chat_id = ? AND tg_user_id = ?`).bind(...FIELDS.map((f) => next[f]), chatId, id),
    ...was.captains.filter((k) => !next.captains.includes(k)).map((k) => env.DB.prepare("DELETE FROM class_captains WHERE chat_id = ? AND tg_user_id = ? AND kind = ?").bind(chatId, id, k)),
    ...next.captains.filter((k) => !was.captains.includes(k)).map((k) => env.DB.prepare("INSERT OR IGNORE INTO class_captains (chat_id, tg_user_id, kind, created_at) VALUES (?, ?, ?, ?)").bind(chatId, id, k, now())),
  ];
}

export async function editPerson(env: Env, chatId: number, id: number, patch: PersonPatch, who: string): Promise<string> {
  const rows = await rosterRows(env, chatId);
  const row = rows.find((r) => r.tg_user_id === id);
  if (!row) throw new Error("They're not on the roster anymore. Reload the page.");
  const was = snapshot(row, await captainKinds(env, chatId, id));
  const next = apply(rows, was, patch, shownName(row));
  const diff = changed(was, next);
  if (!Object.keys(diff.after).length) return "Nothing to change.";
  if ("display_name" in diff.after || "username" in diff.after) {
    const problem = clash(rows, id, next, row.name);
    if (problem) throw new Error(problem);
  }
  const shown = next.display_name ?? row.name;
  await env.DB.batch([...writes(env, chatId, id, was, next), logEntry(env, chatId, id, who, "edit", shown, diff.before, diff.after)]);
  return `Saved ${shown}.`;
}

/** Someone who hasn't posted yet. Their first post is matched by handle, then by name. */
export async function addPerson(env: Env, chatId: number, patch: PersonPatch, who: string): Promise<string> {
  const rows = await rosterRows(env, chatId);
  const blank: Snapshot = { display_name: null, username: null, given_name: null, called_as: null, sur_name: null, role: "participant", power_team: null, captains: [] };
  const next = apply(rows, blank, patch);
  if (!next.display_name) throw new Error("Add at least a first name.");
  const problem = clash(rows, 0, next, next.display_name);
  if (problem) throw new Error(problem);
  const id = -Math.floor(1e12 + Math.random() * 1e12); // below any real or imported id
  const at = now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO telegram_members (chat_id, tg_user_id, name, role, first_seen, last_seen, added_by) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(chatId, id, next.display_name, next.role, at, at, who),
    ...writes(env, chatId, id, blank, next),
    logEntry(env, chatId, id, who, "add", next.display_name, null, changed(blank, next).after),
  ]);
  return `Added ${next.display_name}.`;
}

/** Move everything from one entry to the other, then drop it. */
export async function mergeRows(env: Env, keep: RosterRow, drop: RosterRow, values: RosterRow, extra: D1PreparedStatement[] = []): Promise<void> {
  const chatId = keep.chat_id;
  const bind = [keep.tg_user_id, chatId, drop.tg_user_id];
  await env.DB.batch([
    ...["stretch_posts", "roster_log"].map((t) => env.DB.prepare(`UPDATE ${t} SET tg_user_id = ? WHERE chat_id = ? AND tg_user_id = ?`).bind(...bind)),
    ...["class_captains", "board_flags"].flatMap((t) => [
      env.DB.prepare(`UPDATE OR IGNORE ${t} SET tg_user_id = ? WHERE chat_id = ? AND tg_user_id = ?`).bind(...bind),
      env.DB.prepare(`DELETE FROM ${t} WHERE chat_id = ? AND tg_user_id = ?`).bind(chatId, drop.tg_user_id),
    ]),
    env.DB.prepare(
      `UPDATE telegram_members SET ${FIELDS.map((f) => `${f} = ?`).join(", ")}, first_seen = MIN(first_seen, ?), last_seen = MAX(last_seen, ?), added_by = ? WHERE chat_id = ? AND tg_user_id = ?`,
    ).bind(...FIELDS.map((f) => (f === "username" ? values.username ?? drop.username : values[f])), drop.first_seen, drop.last_seen, keep.added_by && drop.added_by, chatId, keep.tg_user_id),
    env.DB.prepare("DELETE FROM telegram_members WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, drop.tg_user_id),
    ...extra,
  ]);
}

/** Two entries for one person. The second one's name, role and group win. */
export async function mergePeople(env: Env, p: RosterRow, into: RosterRow, who: string): Promise<string> {
  if (into.tg_user_id === p.tg_user_id) throw new Error("Those are the same roster entry already.");
  const [a, b] = [shownName(p), shownName(into)];
  // Keep the real Telegram id (above zero), so the person's next post lands on this entry.
  if (p.tg_user_id > 0 && into.tg_user_id > 0) throw new Error(`${a} and ${b} post from two different Telegram accounts, so a merge would come apart at the next post. Ask Michael to handle this one.`);
  const [keep, drop] = p.tg_user_id > 0 ? [p, into] : [into, p];
  await mergeRows(env, keep, drop, {
    ...into,
    display_name: b,
    username: keep.username ?? into.username ?? p.username,
    power_team: into.power_team ?? p.power_team,
  }, [logEntry(env, keep.chat_id, keep.tg_user_id, who, "merge", b, { person: a }, { person: b })]);
  return `Merged ${a} into ${b}: one entry now, with both sets of posts.`;
}

/** Put one change back: only the fields it touched. Later changes to other fields stay. */
export async function undoChange(env: Env, chatId: number, logId: number, who: string): Promise<string> {
  const e = await env.DB.prepare("SELECT * FROM roster_log WHERE id = ? AND chat_id = ?").bind(logId, chatId).first<{ id: number; tg_user_id: number; action: string; person: string; before: string | null; undone_at: string | null }>();
  if (!e || e.undone_at || !["add", "edit"].includes(e.action)) throw new Error("That change can't be put back.");
  const rows = await rosterRows(env, chatId);
  const row = rows.find((r) => r.tg_user_id === e.tg_user_id);
  if (!row) throw new Error("They're not on the roster anymore.");
  const mark = env.DB.prepare("UPDATE roster_log SET undone_at = ? WHERE id = ?").bind(now(), e.id);
  if (e.action === "add") {
    if (!row.added_by) throw new Error(`${shownName(row)} has posted since, so they stay on the roster. Mark them as not in the class instead.`);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM class_captains WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, row.tg_user_id),
      env.DB.prepare("DELETE FROM board_flags WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, row.tg_user_id),
      env.DB.prepare("DELETE FROM stretch_posts WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, row.tg_user_id),
      env.DB.prepare("DELETE FROM telegram_members WHERE chat_id = ? AND tg_user_id = ?").bind(chatId, row.tg_user_id),
      mark,
      logEntry(env, chatId, row.tg_user_id, who, "undo", shownName(row), null, null),
    ]);
    return `Took ${shownName(row)} off the roster.`;
  }
  const was = snapshot(row, await captainKinds(env, chatId, row.tg_user_id));
  const next: Snapshot = { ...was, ...JSON.parse(e.before ?? "{}") };
  const problem = clash(rows, row.tg_user_id, next, row.name);
  if (problem) throw new Error(problem);
  const diff = changed(was, next);
  const shown = next.display_name ?? row.name;
  await env.DB.batch([...writes(env, chatId, row.tg_user_id, was, next), mark, logEntry(env, chatId, row.tg_user_id, who, "undo", shown, diff.before, diff.after)]);
  return `Put ${shown} back as they were.`;
}

// ---------------------------------------------------------------- the page

/** First and last name from a Telegram name, for someone nobody has named yet. */
export function guessName(shown: string): { givenName: string; surName: string } {
  const words = shown.replace(/[^\p{L}\p{M}\p{N}'’.\- ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return { givenName: words[0] ?? "", surName: words.slice(1).join(" ") };
}

export async function rosterData(env: Env, chatId: number) {
  const [rows, caps, log, cls] = await Promise.all([
    rosterRows(env, chatId),
    env.DB.prepare("SELECT tg_user_id, kind FROM class_captains WHERE chat_id = ? ORDER BY kind").bind(chatId).all<{ tg_user_id: number; kind: string }>(),
    env.DB.prepare("SELECT id, who, action, person, before, after, at, undone_at FROM roster_log WHERE chat_id = ? ORDER BY id DESC LIMIT 40").bind(chatId).all<{ id: number; who: string; action: string; person: string; before: string | null; after: string | null; at: string; undone_at: string | null }>(),
    env.DB.prepare("SELECT c.name, c.slug, g.title FROM telegram_groups g LEFT JOIN circles c ON c.id = g.circle_id WHERE g.chat_id = ?").bind(chatId).first<{ name: string | null; slug: string | null; title: string | null }>(),
  ]);
  const people = rows.map((r) => {
    const named = !!(r.given_name || r.called_as || r.sur_name);
    const guess = guessName(shownName(r));
    return {
      id: r.tg_user_id,
      shown: shownName(r),
      telegram: r.name,
      handle: r.username ?? "",
      named,
      givenName: named ? r.given_name ?? "" : guess.givenName,
      calledAs: r.called_as ?? "",
      surName: named ? r.sur_name ?? "" : guess.surName,
      role: r.role,
      team: r.power_team ?? "",
      captains: caps.results.filter((c) => c.tg_user_id === r.tg_user_id).map((c) => c.kind),
      lastSeen: r.added_by ? null : r.last_seen,
    };
  });
  return {
    class: { name: cls?.name ?? cls?.title ?? "Your class", slug: cls?.slug ?? null },
    people,
    teams: [...new Set(rows.flatMap((r) => r.power_team ?? []))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })),
    captainKinds: CAPTAIN_KINDS,
    log: log.results.map((l) => ({ ...l, before: l.before && JSON.parse(l.before), after: l.after && JSON.parse(l.after) })),
  };
}

export async function rosterView(env: Env, slug: string): Promise<Response> {
  const chatId = await classChat(env, slug);
  if (chatId == null) return html(messagePage("No class here", "Check the address, or ask a captain."), { status: 404 });
  return html(rosterPage(await rosterData(env, chatId)), { headers: { "cache-control": "private, no-store" } });
}

const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** POST {op: "edit" | "add" | "merge" | "undo" | "check", who, id?, into?, log?, person?} → {message, data} */
export async function rosterChange(request: Request, env: Env, slug: string): Promise<Response> {
  const origin = request.headers.get("origin");
  if (!request.headers.get("content-type")?.includes("application/json") || (origin && origin !== new URL(request.url).origin)) return reply(400, { message: "Open the roster and try again." });
  const chatId = await classChat(env, slug);
  if (chatId == null) return reply(404, { message: "No class here." });
  const b = ((await request.json().catch(() => null)) ?? {}) as { op?: string; who?: string; id?: number; into?: number; log?: number; person?: PersonPatch };
  if (b.op === "check") return reply(200, { telegram: await checkTelegram(env, chatId), data: await rosterData(env, chatId) });
  const who = text(b.who, 80);
  if (!who) return reply(400, { message: "Pick your own name first, so people know who made the change." });
  try {
    let message: string;
    if (b.op === "edit") message = await editPerson(env, chatId, Number(b.id), b.person ?? {}, who);
    else if (b.op === "add") message = await addPerson(env, chatId, b.person ?? {}, who);
    else if (b.op === "undo") message = await undoChange(env, chatId, Number(b.log), who);
    else if (b.op === "merge") {
      const [p, into] = [await rosterRow(env, chatId, Number(b.id)), await rosterRow(env, chatId, Number(b.into))];
      if (!p || !into) throw new Error("Pick two people who are on the roster.");
      message = await mergePeople(env, p, into, who);
    } else return reply(400, { message: "Nothing was changed." });
    return reply(200, { message, data: await rosterData(env, chatId) });
  } catch (e) {
    return reply(400, { message: e instanceof Error ? e.message : "Nothing was changed." });
  }
}

/**
 * What Telegram will tell a bot: how many people are in the group, its admins,
 * and, one at a time, people we already know. It has no way to list members.
 * Saves handles we don't have. Kept for an hour. Null when Telegram won't say.
 */
export async function checkTelegram(env: Env, chatId: number): Promise<{ members: number; admins: { givenName: string; surName: string; handle: string }[]; left: number[] } | null> {
  if (!env.TELEGRAM_BOT_TOKEN) return null;
  const key = `hopeai-roster-check:${chatId}`;
  const kept = await env.OAUTH_KV.get(key, "json");
  if (kept) return kept as any;
  try {
    const known = (await rosterRows(env, chatId)).filter((r) => r.tg_user_id > 0).slice(0, 40);
    const [count, admins, ...each] = await Promise.all([
      tg(env, "getChatMemberCount", { chat_id: chatId }),
      tg(env, "getChatAdministrators", { chat_id: chatId }),
      ...known.map((r) => tg(env, "getChatMember", { chat_id: chatId, user_id: r.tg_user_id }).catch(() => null)),
    ]);
    const handles = known.flatMap((r, i) => (each[i]?.user?.username && !r.username ? [env.DB.prepare("UPDATE telegram_members SET username = ? WHERE chat_id = ? AND tg_user_id = ? AND username IS NULL").bind(each[i].user.username, chatId, r.tg_user_id)] : []));
    if (handles.length) await env.DB.batch(handles);
    const ids = new Set(known.map((r) => r.tg_user_id));
    const out = {
      members: Number(count) - 1, // not counting our own bot
      admins: (admins as any[]).filter((a) => !a.user.is_bot && !ids.has(a.user.id)).map((a) => ({ givenName: a.user.first_name ?? "", surName: a.user.last_name ?? "", handle: a.user.username ?? "" })),
      left: known.filter((_, i) => ["left", "kicked"].includes(each[i]?.status)).map((r) => r.tg_user_id),
    };
    await env.OAUTH_KV.put(key, JSON.stringify(out), { expirationTtl: 3600 });
    return out;
  } catch (e) {
    console.warn("roster check failed", e instanceof Error ? e.message : e);
    return null;
  }
}
