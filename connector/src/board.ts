// The Momentum Board: a class's Stretch momentum as one rising sun (the
// "Rising Tide" design, src/board.html), served from signed links:
//
//   /m/c.<chat>.0.<sig>       the class: names only people who did something
//   /m/p.<chat>.<user>.<sig>  one person: the class, plus their own catch-up list
//   /m/s.<chat>.0.<sig>       captains and coaches: plus the roster, everyone's
//                             "not yet", each person's link, and flags to check
//
// No accounts and no table: a link is an HMAC of its kind, chat and person.
// The page is computed from D1 on every load, so a post shows up as soon as
// Tex (or an import) judges it.

import { BOARD_HTML } from "./board.generated";
import { zonedTime } from "./due";
import { hmac } from "./links";
import { CAPTAIN_KINDS, now, type Env } from "./store";

// "n": the open class page at /m/<slug>, where anyone types their name to catch up.
export type BoardKind = "c" | "p" | "s" | "n";

const base = (env: Env) => (env.PUBLIC_URL ?? "https://hope-ai.lossless-group.workers.dev").replace(/\/$/, "");

export async function boardLink(env: Env, kind: BoardKind, chatId: number, tgUserId = 0): Promise<string> {
  const body = `${kind}.${chatId}.${kind === "p" ? tgUserId : 0}`;
  return `${base(env)}/m/${body}.${await hmac(env, `board.${body}`)}`;
}

export async function verifyBoard(env: Env, token: string): Promise<{ kind: BoardKind; chatId: number; tgUserId: number } | null> {
  const m = token.match(/^([cps])\.(-?\d+)\.(-?\d+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return null;
  const want = await hmac(env, `board.${m[1]}.${m[2]}.${m[3]}`);
  if (want.length !== m[4].length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ m[4].charCodeAt(i);
  return diff === 0 ? { kind: m[1] as BoardKind, chatId: Number(m[2]), tgUserId: Number(m[3]) } : null;
}

/** Everything the page draws, shaped like the prototype's fixture. */
export async function boardData(env: Env, kind: BoardKind, chatId: number, tgUserId = 0) {
  const tz = env.DEFAULT_TIMEZONE ?? "America/Los_Angeles";
  const group = await env.DB.prepare(
    `SELECT g.title, c.name, c.slug, c.day_one, c.length_days, c.enrollment_goal FROM telegram_groups g LEFT JOIN circles c ON c.id = g.circle_id WHERE g.chat_id = ?`,
  )
    .bind(chatId)
    .first<{ title: string | null; name: string | null; slug: string | null; day_one: string | null; length_days: number | null; enrollment_goal: number | null }>();
  if (!group) return null;

  const stretches = (
    await env.DB.prepare(
      `SELECT cs.id, cs.title, cs.announced_at, cs.due_text, cs.due_at, COALESCE(a.text, cs.ask) AS ask, a.author_name AS by
       FROM class_stretches cs LEFT JOIN stretch_posts a ON a.id = cs.announcement_id
       WHERE cs.chat_id = ? ORDER BY cs.announced_at`,
    )
      .bind(chatId)
      .all<{ id: number; title: string; announced_at: string; due_text: string | null; due_at: string | null; ask: string | null; by: string | null }>()
  ).results;
  const seq = new Map(stretches.map((s, i) => [s.id, i + 1]));

  const roster = (
    await env.DB.prepare("SELECT tg_user_id, COALESCE(display_name, name) AS name, power_team FROM telegram_members WHERE chat_id = ? AND role = 'participant' ORDER BY 2")
      .bind(chatId)
      .all<{ tg_user_id: number; name: string; power_team: string | null }>()
  ).results;
  const nameOf = new Map(roster.map((r) => [r.tg_user_id, r.name]));

  // The first post that completes each Stretch, per participant.
  const posts = (
    await env.DB.prepare(
      `SELECT id, tg_user_id, class_stretch_id, posted_at, kind, media FROM stretch_posts
       WHERE chat_id = ? AND completes = 1 AND class_stretch_id IS NOT NULL ORDER BY posted_at`,
    )
      .bind(chatId)
      .all<{ id: number; tg_user_id: number; class_stretch_id: number; posted_at: string; kind: string; media: string | null }>()
  ).results;
  const dueOf = new Map(stretches.map((s) => [s.id, s.due_at]));
  const seen = new Set<string>();
  const completions = [];
  for (const p of posts) {
    const who = nameOf.get(p.tg_user_id);
    const key = `${p.tg_user_id}|${p.class_stretch_id}`;
    if (!who || !seq.has(p.class_stretch_id) || seen.has(key)) continue;
    seen.add(key);
    const due = dueOf.get(p.class_stretch_id);
    completions.push({
      post_id: p.id,
      stretch_id: seq.get(p.class_stretch_id),
      who,
      posted_at: p.posted_at,
      on_time: !due || p.posted_at <= due,
      kind: p.kind,
      has_photo: !!p.media && p.media !== "[]",
    });
  }

  const first = stretches[0]?.announced_at ?? now();
  const dayOne = group.day_one ?? first.slice(0, 10);
  const [y, mo, d] = dayOne.slice(0, 10).split("-").map(Number);
  const you = kind === "p" ? nameOf.get(tgUserId) ?? null : null;
  const className = group.name ?? group.title ?? "Your class";

  // Captains, by the name the board shows: a hat next to each, and the roster.
  const capRows = (
    await env.DB.prepare(
      `SELECT COALESCE(m.display_name, m.name) AS name, c.kind FROM class_captains c
       JOIN telegram_members m ON m.chat_id = c.chat_id AND m.tg_user_id = c.tg_user_id
       WHERE c.chat_id = ? AND m.role <> 'exclude'`,
    )
      .bind(chatId)
      .all<{ name: string; kind: string }>()
  ).results;
  const captains: Record<string, string[]> = {};
  for (const r of capRows) (captains[r.name] ??= []).push(r.kind);

  // The Summit tab shows once a captain has put people on power teams.
  const teams = teamsOf(roster);
  const data: Record<string, unknown> = {
    class: { slug: group.slug, name: className, day_one: zonedTime(tz, y, mo - 1, d, 0, 0).toISOString(), length_days: group.length_days ?? 100, timezone: tz },
    group: group.title,
    today: now(),
    you,
    views: (kind === "s" ? ["class", "summit", "captains"] : kind === "n" || you ? ["class", "summit", "you"] : ["class", "summit"]).filter((v) => v !== "summit" || teams.length),
    teams,
    enrollments: group.enrollment_goal ? await enrollmentsOf(env, chatId, group.enrollment_goal, teams.map((t) => t.name)) : null,
    captains,
    captain_kinds: CAPTAIN_KINDS,
    captain_order: Object.keys(CAPTAIN_KINDS),
    participant_count: roster.length,
    stretches: stretches.map((s) => ({
      id: seq.get(s.id),
      rid: s.id,
      title: s.title,
      ask: (s.ask ?? s.title).trim(),
      announced_at: s.announced_at,
      due_text: s.due_text ?? "soon",
      due_at: s.due_at ?? new Date(Date.parse(s.announced_at) + 3 * 86400e3).toISOString(),
      announced_by: s.by,
    })),
    completions,
  };

  if (kind === "n" || kind === "s") {
    data.participants = roster.map((r) => ({ name: r.name }));
    data.class_link = group.slug ? `${base(env)}/m/${group.slug}` : await boardLink(env, "c", chatId);
  }
  if (kind === "s") {
    // "Copy their link" gives the class page opened to that person: <class link>#you=<name>.
    data.links = {};
    data.flags = (
      await env.DB.prepare(
        `SELECT f.tg_user_id, f.class_stretch_id, f.created_at FROM board_flags f WHERE f.chat_id = ? AND f.resolved_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM stretch_posts p WHERE p.chat_id = f.chat_id AND p.tg_user_id = f.tg_user_id AND p.class_stretch_id = f.class_stretch_id AND p.completes = 1) ORDER BY f.created_at DESC`,
      )
        .bind(chatId)
        .all<{ tg_user_id: number; class_stretch_id: number; created_at: string }>()
    ).results
      .filter((f) => nameOf.has(f.tg_user_id) && seq.has(f.class_stretch_id))
      .map((f) => ({ who: nameOf.get(f.tg_user_id), stretch_id: seq.get(f.class_stretch_id), at: f.created_at }));
  }
  return data;
}

/** Each power team's latest enrollment count toward the class's shared goal. A team with no entry counts as 0. */
export async function enrollmentsOf(env: Env, chatId: number, goal: number, teams: string[]) {
  const rows = (
    await env.DB.prepare("SELECT team, enrolled, as_of, note FROM team_enrollments WHERE chat_id = ? ORDER BY as_of, id")
      .bind(chatId)
      .all<{ team: string; enrolled: number; as_of: string; note: string | null }>()
  ).results;
  const latest = new Map(rows.map((r) => [r.team, r]));
  const counts = teams.map((team) => ({ team, enrolled: latest.get(team)?.enrolled ?? 0 }));
  const shown = teams.flatMap((t) => latest.get(t) ?? []);
  // The oldest of the counts shown, so the page never looks fresher than it is.
  const oldest = shown.sort((a, b) => a.as_of.localeCompare(b.as_of))[0];
  return { goal, total: counts.reduce((n, c) => n + c.enrolled, 0), teams: counts, as_of: oldest?.as_of ?? null, note: oldest?.note ?? null };
}

// Colors for power teams without one of their own below, in name order.
const TEAM_COLORS = ["#3b8ee6", "#17b897", "#a368cf", "#f28c5b", "#e8708a"];
// Teams that already have a color on the class's own Summit 100 chart keep it.
const TEAM_COLOR_BY_NAME: Record<string, string> = { "Team WIT": "#f4722b", "Legacy Team": "#237ee0", "Care Bears": "#c2449b" };

/** Power teams by name (numbers sort naturally), each with its members' board names. */
function teamsOf(roster: { name: string; power_team: string | null }[]) {
  const by = new Map<string, string[]>();
  for (const r of roster) if (r.power_team) (by.get(r.power_team) ?? by.set(r.power_team, []).get(r.power_team)!).push(r.name);
  return [...by.keys()]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((name, i) => ({ name, color: TEAM_COLOR_BY_NAME[name] ?? TEAM_COLORS[i % TEAM_COLORS.length], members: by.get(name)! }));
}

/** The class's Stretch group, from its class circle's slug (/m/lv236). */
export async function classChat(env: Env, slug: string): Promise<number | null> {
  const r = await env.DB.prepare(
    "SELECT g.chat_id FROM telegram_groups g JOIN circles c ON c.id = g.circle_id WHERE c.slug = ? AND c.kind = 'class' AND g.purpose = 'stretches' ORDER BY g.active DESC LIMIT 1",
  )
    .bind(slug.toLowerCase())
    .first<{ chat_id: number }>();
  return r?.chat_id ?? null;
}

/** /m/<slug> (the class, with Catch Up) and /m/<slug>/captains. Unlisted, not secret. */
export async function classPage(env: Env, slug: string, captains: boolean): Promise<Response> {
  const chatId = await classChat(env, slug);
  if (chatId == null) return new Response("No class board here.", { status: 404 });
  return render(env, await boardData(env, captains ? "s" : "n", chatId), `${base(env)}/m/${slug}${captains ? "/captains" : ""}`);
}

/** Share cards (og:image), screenshotted from the page's #card-tall / #card-wide and kept in KV, not the repo. */
export async function shareImage(env: Env, slug: string, shape: string): Promise<Response> {
  const img = await env.OAUTH_KV.get(`hopeai-og:${slug}:${shape}`, "arrayBuffer");
  if (!img) return new Response("not found", { status: 404 });
  return new Response(img, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=3600" } });
}

export async function boardPage(env: Env, token: string): Promise<Response> {
  const v = await verifyBoard(env, token);
  if (!v) return new Response("This link isn't valid. Ask a captain, or DM Tex /mine for yours.", { status: 404 });
  return render(env, await boardData(env, v.kind, v.chatId, v.tgUserId), `${base(env)}/m/${token}`);
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

async function render(env: Env, data: Awaited<ReturnType<typeof boardData>>, url: string): Promise<Response> {
  if (!data) return new Response("This class isn't on the board yet.", { status: 404 });
  const cls = data.class as { slug: string | null; name: string };
  const captains = (data.views as string[]).includes("captains");
  const v = cls.slug ? await env.OAUTH_KV.get(`hopeai-og:${cls.slug}:v`) : null; // set by scripts/share-cards.sh
  const fresh = v ? `?v=${v}` : "";
  const og = {
    __OG_TITLE__: captains ? `${cls.name} Stretch board · captains` : `${cls.name} Stretch board`,
    __OG_DESC__: captains
      ? "The count, done for you: who's in on each Stretch, who's quiet, and this week's post. Captains and coaches only."
      : "The class is rising. See every Stretch done together, and catch up on yours: every one counts until Day 100.",
    __OG_URL__: url,
    __OG_TALL__: `${base(env)}/m/${cls.slug}/og-tall.jpg${fresh}`,
    __OG_WIDE__: `${base(env)}/m/${cls.slug}/og-wide.jpg${fresh}`,
  };
  let page = BOARD_HTML;
  for (const [k, v] of Object.entries(og)) page = page.split(k).join(attr(v));
  const json = JSON.stringify(data).replace(/</g, "\\u003c").replace(new RegExp("[\\u2028\\u2029]", "g"), " ");
  return new Response(page.replace("__BOARD_DATA__", () => json), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-robots-tag": "noindex",
      "referrer-policy": "no-referrer",
    },
  });
}

/** "I already did this" from the open class page: the name they typed. */
export async function classFlag(request: Request, env: Env, slug: string): Promise<Response> {
  const chatId = await classChat(env, slug);
  if (chatId == null) return new Response("no such class", { status: 404 });
  const body = (await request.json().catch(() => ({}))) as { stretch?: number; who?: string };
  const who = await env.DB.prepare(
    "SELECT tg_user_id FROM telegram_members WHERE chat_id = ? AND role = 'participant' AND lower(COALESCE(display_name, name)) = lower(?)",
  )
    .bind(chatId, String(body.who ?? "").trim())
    .first<{ tg_user_id: number }>();
  if (!who) return new Response("who?", { status: 400 });
  return addFlag(env, chatId, who.tg_user_id, Number(body.stretch));
}

async function addFlag(env: Env, chatId: number, tgUserId: number, sid: number): Promise<Response> {
  const ok = await env.DB.prepare("SELECT 1 FROM class_stretches WHERE id = ? AND chat_id = ?").bind(sid, chatId).first();
  if (!ok) return new Response("no such Stretch", { status: 400 });
  await env.DB.prepare(
    "INSERT INTO board_flags (chat_id, tg_user_id, class_stretch_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET resolved_at = NULL, created_at = excluded.created_at",
  )
    .bind(chatId, tgUserId, sid, now())
    .run();
  return Response.json({ ok: true });
}

/** "I already did this", from a personal link. Captains see it on their view. */
export async function boardFlag(request: Request, env: Env, token: string): Promise<Response> {
  const v = await verifyBoard(env, token);
  if (!v || v.kind !== "p") return new Response("forbidden", { status: 403 });
  const body = (await request.json().catch(() => ({}))) as { stretch?: number };
  return addFlag(env, v.chatId, v.tgUserId, Number(body.stretch));
}

/** The Stretch groups a Telegram user posts in, for /mine. */
export async function myBoards(env: Env, tgUserId: number): Promise<{ title: string; link: string }[]> {
  const rows = (
    await env.DB.prepare(
      `SELECT g.chat_id, g.title FROM telegram_members m JOIN telegram_groups g ON g.chat_id = m.chat_id
       WHERE m.tg_user_id = ? AND g.purpose = 'stretches' AND g.active = 1`,
    )
      .bind(tgUserId)
      .all<{ chat_id: number; title: string | null }>()
  ).results;
  return Promise.all(rows.map(async (r) => ({ title: r.title ?? "your class", link: await boardLink(env, "p", r.chat_id, tgUserId) })));
}
