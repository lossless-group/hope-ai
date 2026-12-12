// D1 access: members, their PSP files, circles and who can see what.
//
// Every read of another member's data goes through canSee(). Tools never
// query across members any other way: privacy is enforced here, in code, not
// asked of the model.

import { parse, stringify } from "yaml";
import { indexLogs, type Tracker, type WeekLog, type LogIndex } from "../../references/rendering/dashboard/tracker";

export interface Env {
  DB: D1Database;
  OAUTH_KV: KVNamespace;
  OAUTH_PROVIDER: import("@cloudflare/workers-oauth-provider").OAuthHelpers;
  /** Optional: a code the whole cohort can use once to create their own account. */
  JOIN_CODE?: string;
  /** Signs dashboard links. 32+ random characters. */
  LINK_SECRET: string;
  PUBLIC_URL?: string;
  DEFAULT_TIMEZONE?: string;
  COHORT?: string;
  AI: Ai;
  /** From @BotFather. Optional: without it the Telegram features are off. */
  TELEGRAM_BOT_TOKEN?: string;
  /** Telegram sends it on every webhook call; also guards /telegram/import. */
  TELEGRAM_WEBHOOK_SECRET?: string;
}

export interface Member {
  id: string;
  name: string;
  email: string | null;
  handle: string;
  role: "member" | "admin";
}

// The ChoiceCenter model (references/ChoiceCenter-Model.md): a pair is two
// participants and their coach; a power group is a coach and 4–8 participants;
// the class is everyone. Captains (two participants) see what the class sees.
export type Level = "private" | "pair" | "power-group" | "class";
export const LEVELS: Level[] = ["private", "pair", "power-group", "class"];
export const LEVEL_RANK: Record<Level, number> = { private: 0, pair: 1, "power-group": 2, class: 3 };
export const KIND_REACH: Record<string, number> = { pair: 1, "power-group": 2, class: 3, captains: 3 };
export const CIRCLE_KINDS = ["pair", "power-group", "class", "captains"];
export const DEFAULT_LEVEL: Level = "pair";

export const LEVEL_WHO: Record<Level, string> = {
  private: "only you",
  pair: "your pair (your partner and your coach)",
  "power-group": "your coach and power group",
  class: "the whole class",
};

/** Accept the program's words and older names: buddy/dyad → pair, team/cohort → class. */
export function normalizeLevel(raw: unknown): Level {
  const s = String(raw ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  const alias: Record<string, Level> = { dyad: "pair", buddy: "pair", "power-group": "power-group", powergroup: "power-group", team: "class", cohort: "class" };
  const level = (alias[s] ?? s) as Level;
  if (!LEVELS.includes(level)) throw new Error(`level must be one of ${LEVELS.join(", ")}.`);
  return level;
}

export function normalizeKind(raw: unknown): string {
  const s = String(raw ?? "").trim().toLowerCase().replace(/[\s_]+/g, "-");
  const alias: Record<string, string> = { dyad: "pair", buddy: "pair", team: "class", cohort: "class", captain: "captains" };
  const kind = alias[s] ?? s;
  if (!CIRCLE_KINDS.includes(kind)) throw new Error(`kind must be one of ${CIRCLE_KINDS.join(", ")}.`);
  return kind;
}

export const now = () => new Date().toISOString();

// ---------------------------------------------------------------- codes

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A personal access code: psp-xxxx-xxxx-xxxx, ~60 bits, no look-alike characters. */
export function newCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]).join("");
  return `psp-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

export const normalizeCode = (code: string) => code.trim().toLowerCase().replace(/\s+/g, "");

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "member";
}

// ---------------------------------------------------------------- members

const memberCols = "id, name, email, handle, role";

export async function memberByCode(env: Env, code: string): Promise<Member | null> {
  const hash = await sha256(normalizeCode(code));
  return env.DB.prepare(`SELECT ${memberCols} FROM members WHERE code_hash = ?`).bind(hash).first<Member>();
}

export async function memberById(env: Env, id: string): Promise<Member | null> {
  return env.DB.prepare(`SELECT ${memberCols} FROM members WHERE id = ?`).bind(id).first<Member>();
}

export async function memberByHandle(env: Env, handle: string): Promise<Member | null> {
  const h = handle.trim().replace(/^@/, "").toLowerCase();
  return env.DB.prepare(`SELECT ${memberCols} FROM members WHERE handle = ?`).bind(h).first<Member>();
}

export async function allMembers(env: Env): Promise<(Member & { last_seen: string | null })[]> {
  const r = await env.DB.prepare(`SELECT ${memberCols}, last_seen FROM members ORDER BY name`).all<Member & { last_seen: string | null }>();
  return r.results;
}

/** Create a member and return their access code (shown once; only its hash is kept). */
export async function createMember(
  env: Env,
  name: string,
  email: string | null,
  role: "member" | "admin" = "member",
): Promise<{ member: Member; code: string }> {
  const clean = name.trim().slice(0, 80);
  if (!clean) throw new Error("A name is required.");
  let handle = slugify(clean.split(/\s+/)[0] ?? clean);
  for (let n = 2; await memberByHandle(env, handle); n++) handle = `${slugify(clean.split(/\s+/)[0])}-${n}`;
  const code = newCode();
  const member: Member = { id: crypto.randomUUID(), name: clean, email: email?.trim() || null, handle, role };
  await env.DB.prepare(
    "INSERT INTO members (id, name, email, handle, role, code_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(member.id, member.name, member.email, member.handle, role, await sha256(code), now())
    .run();
  return { member, code };
}

export async function resetCode(env: Env, memberId: string): Promise<string> {
  const code = newCode();
  await env.DB.prepare("UPDATE members SET code_hash = ? WHERE id = ?").bind(await sha256(code), memberId).run();
  return code;
}

export async function touch(env: Env, memberId: string): Promise<void> {
  await env.DB.prepare("UPDATE members SET last_seen = ? WHERE id = ?").bind(now(), memberId).run();
}

// ---------------------------------------------------------------- PSP files

export interface Plan {
  tracker: Tracker | null;
  trackerYaml: string | null;
  planMd: string | null;
  updatedAt: string | null;
}

export async function getPlan(env: Env, memberId: string): Promise<Plan> {
  const row = await env.DB.prepare("SELECT tracker_yaml, plan_md, updated_at FROM plans WHERE member_id = ?")
    .bind(memberId)
    .first<{ tracker_yaml: string | null; plan_md: string | null; updated_at: string }>();
  const trackerYaml = row?.tracker_yaml ?? null;
  const tracker = trackerYaml ? (parse(trackerYaml) as Tracker) : null;
  if (tracker && !tracker.timezone) tracker.timezone = env.DEFAULT_TIMEZONE ?? "America/Los_Angeles";
  return {
    tracker,
    trackerYaml,
    planMd: row?.plan_md ?? null,
    updatedAt: row?.updated_at ?? null,
  };
}

async function remember(env: Env, memberId: string, kind: string, ref: string | null, before: string | null) {
  await env.DB.prepare("INSERT INTO history (member_id, kind, ref, before, at) VALUES (?, ?, ?, ?, ?)")
    .bind(memberId, kind, ref, before, now())
    .run();
}

export async function saveTracker(env: Env, memberId: string, yaml: string): Promise<void> {
  const prev = await getPlan(env, memberId);
  await remember(env, memberId, "tracker", null, prev.trackerYaml);
  await env.DB.prepare(
    `INSERT INTO plans (member_id, tracker_yaml, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET tracker_yaml = excluded.tracker_yaml, updated_at = excluded.updated_at`,
  )
    .bind(memberId, yaml, now())
    .run();
}

export async function savePlanMd(env: Env, memberId: string, md: string): Promise<void> {
  const prev = await getPlan(env, memberId);
  await remember(env, memberId, "plan", null, prev.planMd);
  await env.DB.prepare(
    `INSERT INTO plans (member_id, plan_md, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(member_id) DO UPDATE SET plan_md = excluded.plan_md, updated_at = excluded.updated_at`,
  )
    .bind(memberId, md, now())
    .run();
}

export async function getLogs(env: Env, memberId: string): Promise<{ week: number; yaml: string; log: WeekLog }[]> {
  const r = await env.DB.prepare("SELECT week, yaml FROM week_logs WHERE member_id = ? ORDER BY week")
    .bind(memberId)
    .all<{ week: number; yaml: string }>();
  return r.results.map((row) => ({ ...row, log: { ...((parse(row.yaml) ?? {}) as WeekLog), week: row.week } }));
}

export async function getWeekLog(env: Env, memberId: string, week: number): Promise<WeekLog> {
  const row = await env.DB.prepare("SELECT yaml FROM week_logs WHERE member_id = ? AND week = ?")
    .bind(memberId, week)
    .first<{ yaml: string }>();
  return row ? { ...((parse(row.yaml) ?? {}) as WeekLog), week } : { week };
}

export async function saveWeekLog(env: Env, memberId: string, log: WeekLog): Promise<void> {
  const prev = await env.DB.prepare("SELECT yaml FROM week_logs WHERE member_id = ? AND week = ?")
    .bind(memberId, log.week)
    .first<{ yaml: string }>();
  await remember(env, memberId, "week", String(log.week), prev?.yaml ?? null);
  await env.DB.prepare(
    `INSERT INTO week_logs (member_id, week, yaml, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(member_id, week) DO UPDATE SET yaml = excluded.yaml, updated_at = excluded.updated_at`,
  )
    .bind(memberId, log.week, weekYaml(log), now())
    .run();
}

/** A week log as the file the folder layout would hold, days in date order. */
export function weekYaml(log: WeekLog): string {
  const out: Record<string, unknown> = { week: log.week };
  if (log.days && Object.keys(log.days).length) {
    out.days = Object.fromEntries(Object.entries(log.days).sort(([a], [b]) => a.localeCompare(b)));
  }
  if (log.totals && Object.keys(log.totals).length) out.totals = log.totals;
  if (log.reasons && Object.keys(log.reasons).length) out.reasons = log.reasons;
  if (log.readings?.length) out.readings = [...log.readings].sort((a, b) => a.date.localeCompare(b.date));
  return stringify(out, { lineWidth: 0 });
}

export interface Dataset {
  member: Member;
  tracker: Tracker;
  logs: WeekLog[];
  idx: LogIndex;
}

export async function dataset(env: Env, member: Member): Promise<Dataset | null> {
  const plan = await getPlan(env, member.id);
  if (!plan.tracker) return null;
  const logs = (await getLogs(env, member.id)).map((l) => l.log);
  return { member, tracker: plan.tracker, logs, idx: indexLogs(logs) };
}

/** Undo the member's most recent change. Returns what was undone, in words. */
export async function undoLast(env: Env, memberId: string): Promise<string> {
  const last = await env.DB.prepare(
    "SELECT id, kind, ref, before FROM history WHERE member_id = ? AND kind != 'restart' ORDER BY id DESC LIMIT 1",
  )
    .bind(memberId)
    .first<{ id: number; kind: string; ref: string | null; before: string | null }>();
  if (!last) return "There's nothing to undo.";
  if (last.kind === "stretch") {
    if (last.before === null) {
      await env.DB.prepare("DELETE FROM stretch_responses WHERE member_id = ? AND stretch = ?").bind(memberId, last.ref).run();
    } else {
      await env.DB.prepare("UPDATE stretch_responses SET body = ?, updated_at = ? WHERE member_id = ? AND stretch = ?")
        .bind(last.before, now(), memberId, last.ref)
        .run();
    }
  } else if (last.kind === "week") {
    if (last.before === null) {
      await env.DB.prepare("DELETE FROM week_logs WHERE member_id = ? AND week = ?").bind(memberId, Number(last.ref)).run();
    } else {
      await env.DB.prepare("UPDATE week_logs SET yaml = ?, updated_at = ? WHERE member_id = ? AND week = ?")
        .bind(last.before, now(), memberId, Number(last.ref))
        .run();
    }
  } else {
    const col = last.kind === "tracker" ? "tracker_yaml" : "plan_md";
    await env.DB.prepare(`UPDATE plans SET ${col} = ?, updated_at = ? WHERE member_id = ?`)
      .bind(last.before, now(), memberId)
      .run();
  }
  await env.DB.prepare("DELETE FROM history WHERE id = ?").bind(last.id).run();
  if (last.kind === "stretch") return `Undid the last change to your response to ${last.ref}.`;
  return last.kind === "week" ? `Undid the last change to Week ${last.ref}'s log.` : `Undid the last change to your ${last.kind === "tracker" ? "tracker" : "plan"}.`;
}

/** Set the old cycle aside (kept in history) and start a fresh Day 1. */
export async function restart(env: Env, memberId: string, dayOne: string, label: string): Promise<void> {
  const plan = await getPlan(env, memberId);
  const logs = await getLogs(env, memberId);
  await remember(env, memberId, "restart", label, JSON.stringify({ tracker: plan.trackerYaml, logs: logs.map(({ week, yaml }) => ({ week, yaml })) }));
  await env.DB.prepare("DELETE FROM week_logs WHERE member_id = ?").bind(memberId).run();
  if (plan.tracker) {
    const t = { ...plan.tracker, day_one: dayOne };
    await env.DB.prepare("UPDATE plans SET tracker_yaml = ?, updated_at = ? WHERE member_id = ?")
      .bind(stringify(t, { lineWidth: 0 }), now(), memberId)
      .run();
  }
}

// ---------------------------------------------------------------- circles & visibility

export interface Circle {
  id: string;
  slug: string;
  name: string;
  kind: string;
  reach: number;
}

export async function circleBySlug(env: Env, slug: string): Promise<Circle | null> {
  return env.DB.prepare("SELECT id, slug, name, kind, reach FROM circles WHERE slug = ?").bind(slug.trim().toLowerCase()).first<Circle>();
}

export async function circlesOf(env: Env, memberId: string): Promise<(Circle & { role: string })[]> {
  const r = await env.DB.prepare(
    `SELECT c.id, c.slug, c.name, c.kind, c.reach, m.role FROM circles c
     JOIN memberships m ON m.circle_id = c.id WHERE m.member_id = ? ORDER BY c.reach, c.name`,
  )
    .bind(memberId)
    .all<Circle & { role: string }>();
  return r.results;
}

export async function circleMembers(env: Env, circleId: string): Promise<(Member & { circle_role: string; last_seen: string | null })[]> {
  const r = await env.DB.prepare(
    `SELECT p.id, p.name, p.email, p.handle, p.role, p.last_seen, m.role AS circle_role FROM members p
     JOIN memberships m ON m.member_id = p.id WHERE m.circle_id = ? ORDER BY m.role DESC, p.name`,
  )
    .bind(circleId)
    .all<Member & { circle_role: string; last_seen: string | null }>();
  return r.results;
}

export async function createCircle(env: Env, slug: string, name: string, kind: string): Promise<Circle> {
  const reach = KIND_REACH[kind] ?? 2;
  const circle: Circle = { id: crypto.randomUUID(), slug: slugify(slug), name: name.trim(), kind, reach };
  await env.DB.prepare("INSERT INTO circles (id, slug, name, kind, reach, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(circle.id, circle.slug, circle.name, kind, reach, now())
    .run();
  return circle;
}

export async function addToCircle(env: Env, circleId: string, memberId: string, role: string): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO memberships (circle_id, member_id, role) VALUES (?, ?, ?)
     ON CONFLICT(circle_id, member_id) DO UPDATE SET role = excluded.role`,
  )
    .bind(circleId, memberId, role)
    .run();
}

export async function removeFromCircle(env: Env, circleId: string, memberId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM memberships WHERE circle_id = ? AND member_id = ?").bind(circleId, memberId).run();
}

export async function visibilityOf(env: Env, memberId: string): Promise<Record<string, Level>> {
  const r = await env.DB.prepare("SELECT goal_id, level FROM visibility WHERE member_id = ?").bind(memberId).all<{ goal_id: string; level: Level }>();
  return Object.fromEntries(r.results.map((x) => [x.goal_id, x.level]));
}

export async function setVisibility(env: Env, memberId: string, goalId: string, level: Level): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO visibility (member_id, goal_id, level) VALUES (?, ?, ?)
     ON CONFLICT(member_id, goal_id) DO UPDATE SET level = excluded.level`,
  )
    .bind(memberId, goalId, level)
    .run();
}

export const levelFor = (vis: Record<string, Level>, goalId: string): Level => vis[goalId] ?? vis["*"] ?? DEFAULT_LEVEL;

/**
 * The closest circle viewer and owner share: the smallest reach (a pair is
 * closer than the class), or 0 when viewer is owner, or null when they share none.
 */
export async function closeness(env: Env, viewerId: string, ownerId: string): Promise<{ reach: number; viewerIsCoach: boolean } | null> {
  if (viewerId === ownerId) return { reach: 0, viewerIsCoach: false };
  const row = await env.DB.prepare(
    `SELECT MIN(c.reach) AS reach, MAX(CASE WHEN v.role = 'coach' AND c.reach = 1 THEN 1 ELSE 0 END) AS coach
     FROM circles c
     JOIN memberships v ON v.circle_id = c.id AND v.member_id = ?
     JOIN memberships o ON o.circle_id = c.id AND o.member_id = ?`,
  )
    .bind(viewerId, ownerId)
    .first<{ reach: number | null; coach: number | null }>();
  if (!row || row.reach === null) return null;
  return { reach: row.reach, viewerIsCoach: row.coach === 1 };
}

/** The one gate for reading another member's goals. */
/**
 * Kinds of class captain (ChoiceCenter: captains come in pairs, each pair
 * stewarding one outcome). Any other kind is allowed and shown as written;
 * these set the order and the label. Views per kind come later.
 */
export const CAPTAIN_KINDS: Record<string, string> = {
  enrollment: "Enrollment",
  motivation: "Motivation",
  stretch: "Stretch",
  accountability: "Accountability",
};
export const normalizeCaptainKind = (k: unknown) =>
  String(k ?? "").trim().toLowerCase().replace(/\s*captains?$/, "").replace(/\s+/g, "-");

export function canSee(reach: number, level: Level): boolean {
  if (reach === 0) return true;
  return LEVEL_RANK[level] >= reach;
}

// ---------------------------------------------------------------- stretch responses

export interface StretchResponse {
  stretch: string;
  body: string;
  level: Level;
  updated_at: string;
}

export async function getResponse(env: Env, memberId: string, stretch: string): Promise<StretchResponse | null> {
  return env.DB.prepare("SELECT stretch, body, level, updated_at FROM stretch_responses WHERE member_id = ? AND stretch = ?")
    .bind(memberId, stretch)
    .first<StretchResponse>();
}

export async function responsesOf(env: Env, memberId: string): Promise<StretchResponse[]> {
  const r = await env.DB.prepare("SELECT stretch, body, level, updated_at FROM stretch_responses WHERE member_id = ? ORDER BY stretch")
    .bind(memberId)
    .all<StretchResponse>();
  return r.results;
}

/** Save a response, keeping its level (private for a new one) and the version it replaces. */
export async function saveResponse(env: Env, memberId: string, stretch: string, body: string): Promise<void> {
  const prev = await getResponse(env, memberId, stretch);
  await remember(env, memberId, "stretch", stretch, prev?.body ?? null);
  await env.DB.prepare(
    `INSERT INTO stretch_responses (member_id, stretch, body, level, updated_at) VALUES (?, ?, ?, 'private', ?)
     ON CONFLICT(member_id, stretch) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
  )
    .bind(memberId, stretch, body, now())
    .run();
}

export async function setResponseLevel(env: Env, memberId: string, stretch: string, level: Level): Promise<boolean> {
  const r = await env.DB.prepare("UPDATE stretch_responses SET level = ? WHERE member_id = ? AND stretch = ?").bind(level, memberId, stretch).run();
  return (r.meta.changes ?? 0) > 0;
}

/** Remove a member and everything they stored. Their sign-in stops working at once. */
export async function deleteMember(env: Env, memberId: string): Promise<void> {
  await env.DB.batch(
    ["stretch_responses", "week_logs", "plans", "visibility", "memberships", "history", "telegram_links", "telegram_link_tokens"]
      .map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE member_id = ?`).bind(memberId))
      .concat(env.DB.prepare("DELETE FROM members WHERE id = ?").bind(memberId)),
  );
}
