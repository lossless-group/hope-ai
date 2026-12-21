// Smoke test: run the tools against a local D1 (wrangler's platform proxy)
// with the sample tracker and logs from references/rendering/dashboard/example.
import { getPlatformProxy } from "wrangler";
import { readFileSync, readdirSync } from "node:fs";
import { HANDLERS } from "../src/tools";
import { handle } from "../src/mcp";
import { createMember, resetCode, type Env } from "../src/store";
import { captainAnswer } from "../src/captain";
import { processUpdate, linkToken } from "../src/telegram";
import { boardData } from "../src/board";
import { checkTelegram, rosterChange, rosterData, rosterView } from "../src/roster";
import { ROBOTS_TXT, isCrawler } from "../src/crawlers";

const ex = new URL("../../references/rendering/dashboard/example/", import.meta.url);
const proxy = await getPlatformProxy<Env>({ persist: false });
// Fake Workers AI judge: "NEW STRETCH" announces; "hero" reports doing it; "Done" checks in.
const AI = {
  failures: 0,
  async run(_m: string, input: any) {
    if (AI.failures > 0) { AI.failures--; throw new Error("model down"); }
    const heroId = Number(String(input.messages[0].content).match(/\[(\d+)\] Enroll Your Juiciest Hero/)?.[1]) || null;
    const post = String(input.messages[1].content).split("Post:\n")[1] ?? "";
    let j: any = { kind: "other", completes: false, confidence: 0.9 };
    if (/NEW STRETCH/.test(post)) j = { kind: "announcement", new_title: "Enroll Your Juiciest Hero", due_text: "Tuesday 4:44 PM", due_at: "2030-01-01T16:44:00-08:00", completes: false, confidence: 0.95 };
    else if (/hero/i.test(post)) j = { kind: "response", stretch_id: heroId, match: "my hero", completes: true, confidence: 0.9, note: "reports the call" };
    else if (/donation/.test(post)) j = { kind: "response", stretch_id: null, completes: true, confidence: 0.8, note: "reports a donation" };
    else if (/^Done/.test(post)) j = { kind: "checkin", stretch_id: null, completes: true, confidence: 0.8 };
    return { response: JSON.stringify(j) };
  },
};
// Fake Telegram Bot API.
const sent: any[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: any, init?: any) => {
  if (String(url).startsWith("https://api.telegram.org/")) {
    const method = String(url).split("/").pop();
    const body = init?.body ? JSON.parse(init.body) : {};
    sent.push({ method, body });
    const result = method === "getMe" ? { id: 999, username: "hope_ai_test_bot", can_read_all_group_messages: true }
      : method === "getChatMemberCount" ? 31
      : method === "getChatAdministrators" ? [{ user: { id: 999, is_bot: true, first_name: "Tex" } }, { user: { id: 7070, first_name: "Quiet", last_name: "Admin", username: "quietadmin" } }]
      : method === "getChatMember" ? { status: body.user_id === 6060 ? "left" : "member", user: { id: body.user_id, username: `h${body.user_id}` } }
      : { message_id: 5000 + sent.length };
    return new Response(JSON.stringify({ ok: true, result }), { headers: { "content-type": "application/json" } });
  }
  return realFetch(url, init);
}) as typeof fetch;
const env = { ...proxy.env, AI, TELEGRAM_BOT_TOKEN: "test", TELEGRAM_WEBHOOK_SECRET: "s".repeat(40), DEFAULT_TIMEZONE: "America/Los_Angeles", LINK_SECRET: "x".repeat(40), PUBLIC_URL: "https://hope-ai.test" } as unknown as Env;
for (const sql of readdirSync(new URL("../migrations/", import.meta.url)).sort()) {
  const text = readFileSync(new URL(`../migrations/${sql}`, import.meta.url), "utf8").replace(/--.*$/gm, "");
  for (const stmt of text.split(";").map((s) => s.trim()).filter(Boolean)) await env.DB.prepare(stmt).run();
}
let fails = 0;
async function call(name: string, args: Record<string, unknown>, me: any, expectError = false) {
  try {
    const out = await HANDLERS[name](args, env, me);
    if (expectError) { fails++; console.log(`✗ ${name} should have failed`); }
    console.log(`\n=== ${name} ${JSON.stringify(args).slice(0, 80)}\n${out.slice(0, 1400)}`);
    return out;
  } catch (e: any) {
    if (!expectError) { fails++; console.log(`✗ ${name}: ${e.message}`); }
    else console.log(`\n=== ${name} (expected error) → ${e.message.slice(0, 200)}`);
    return "";
  }
}

const { member: admin } = await createMember(env, "Michael Staton", null, "admin");
const { member: ana } = await createMember(env, "Ana Sample", null);
const { member: coach } = await createMember(env, "Casey Coach", null);

// Sample tracker with day_one moved so the plan is in progress today.
const today = new Date().toISOString().slice(0, 10);
const dayOne = new Date(Date.now() - 40 * 86400e3).toISOString().slice(0, 10);
let tracker = readFileSync(new URL("tracker.yaml", ex), "utf8").replace(/day_one: .*/, `day_one: ${dayOne}`).replace(/timezone: .*/, "timezone: UTC");
await call("whoami", {}, ana);
await call("set_plan", { tracker_yaml: "person: x\ngoals: []" }, ana, true);
await call("set_plan", { tracker_yaml: tracker, plan_md: "# Ana's PSP\n" }, ana);
await call("log_day", { date: "today", entries: { walks: 2, "low-carb": "yes", "writing-min": 30 }, note: "Good day." }, ana);
await call("log_day", { date: "yesterday", entries: { walks: 1 } }, ana);
await call("log_day", { entries: { nope: 1 } }, ana, true);
await call("log_day", { entries: { weight: 1 } }, ana, true);
await call("log_readings", { readings: { weight: 204.5 } }, ana);
await call("log_day", { date: "3 days ago", entries: { walks: 2 }, reasons: { "low-carb": "Travel." } }, ana);
await call("get_week", {}, ana);
await call("my_progress", {}, ana);
const data = await call("my_progress", { format: "data" }, ana);
JSON.parse(data);
await call("undo", {}, ana);
await call("dashboard_link", {}, ana);

// Circles and visibility.
await call("create_circle", { slug: "ana-pair", name: "Ana + Casey", kind: "pair" }, admin);
await call("create_circle", { slug: "lv236", name: "LV236 team", kind: "class" }, admin);
await call("add_to_circle", { circle: "ana-pair", handle: "ana", role: "member" }, admin);
await call("add_to_circle", { circle: "ana-pair", handle: "casey", role: "coach" }, admin);
for (const h of ["ana", "casey", "michael"]) await call("add_to_circle", { circle: "lv236", handle: h }, admin);
await call("view_member", { handle: "ana" }, coach); // dyad default → coach sees all
await call("view_member", { handle: "ana" }, admin); // team only → sees nothing yet
await call("set_visibility", { goal_id: "career", level: "class" }, ana);
await call("set_visibility", { goal_id: "body", level: "private" }, ana);
const teamView = await call("view_member", { handle: "ana" }, admin);
if (!teamView.includes("Career") || teamView.includes("Goal 1 · Body")) { fails++; console.log("✗ team view should show only career"); }
const coachView = await call("view_member", { handle: "ana" }, coach);
if (coachView.includes("Goal 1 · Body")) { fails++; console.log("✗ private goal leaked to coach"); }
const team = await call("circle_progress", { circle: "lv236" }, coach);
if (team.includes("Writing") || team.includes("Body")) { fails++; console.log("✗ team listing showed dyad-only or private goals"); }
if (teamView.includes("Travel.")) { fails++; console.log("✗ reasons leaked beyond the dyad"); }
await call("circle_progress", { circle: "ana-pair" }, coach);
await call("my_circles", {}, ana);
await call("dashboard_link", { handle: "ana" }, admin);
await call("export_my_data", {}, ana);
await call("invite", { name: "New Person" }, admin);
await call("members", {}, admin);
// Stretch responses: private until shared, then only as far as the level reaches.
const S = "Enroll-Your-Juiciest-Hero";
await call("list_stretches", {}, ana);
const assignment = await call("get_stretch", { stretch: S }, ana);
if (!assignment.includes("juiciest hero") && !assignment.includes("JUICIEST HERO")) { fails++; console.log("✗ stretch text missing"); }
await call("share_stretch_response", { stretch: S, level: "class" }, ana, true); // nothing saved yet
await call("save_stretch_response", { stretch: S, response_md: "My hero: Sample Hero (fictional). They said: be present." }, ana);
const expect = async (who: any, circle: string | undefined, see: boolean, label: string) => {
  const out = await call("stretch_responses", circle ? { stretch: S, circle } : { stretch: S }, who);
  if (out.includes("Sample Hero") !== see) { fails++; console.log(`✗ ${label}`); }
};
await expect(coach, undefined, false, "private response visible to coach");
await call("share_stretch_response", { stretch: S, level: "pair" }, ana);
await expect(coach, undefined, true, "dyad response hidden from coach");
await expect(admin, undefined, false, "dyad response visible to team");
await expect(coach, "lv236", false, "dyad response shown in team circle listing");
await call("share_stretch_response", { stretch: S, level: "class" }, ana);
await expect(admin, "lv236", true, "team response hidden from team");
await call("save_stretch_response", { stretch: S, response_md: "Edited." }, ana);
await call("undo", {}, ana);
const back = await call("get_stretch", { stretch: S }, ana);
if (!back.includes("Sample Hero")) { fails++; console.log("✗ undo didn't restore the response"); }
if (!(await call("export_my_data", {}, ana)).includes("private/stretches/")) { fails++; console.log("✗ export missing responses"); }

// ---- Telegram: the class archive
const CHAT = -1001234;
const user = (id: number, first: string) => ({ id, is_bot: false, first_name: first });
const ANA_TG = 111, ADMIN_TG = 222, OUTSIDER_TG = 333;
let mid = 1;
const msg = (from: any, text: string, extra: any = {}) =>
  processUpdate(env, { message: { message_id: mid++, date: Math.floor(Date.now() / 1000), chat: { id: CHAT, type: "supergroup", title: "LV236" }, from, text, ...extra } });
await processUpdate(env, { my_chat_member: { chat: { id: CHAT, type: "supergroup", title: "LV236 STRETCH LINE" }, old_chat_member: { status: "left" }, new_chat_member: { status: "member" } } });
if (sent.some((x) => x.method === "sendMessage")) { fails++; console.log("✗ bot spoke in a group nobody enabled"); }
// A group nobody enabled: nothing is read or kept, even Stretch-like posts.
const OTHER = -1009999;
await processUpdate(env, { message: { message_id: 1, date: Math.floor(Date.now() / 1000), chat: { id: OTHER, type: "supergroup", title: "Some other group" }, from: { id: 444, first_name: "Zed" }, text: "Called my hero today, a long story about what she told me." } });
const otherKept = await env.DB.prepare("SELECT count(*) AS n FROM stretch_posts WHERE chat_id = ?").bind(OTHER).first<{ n: number }>();
if (otherKept?.n) { fails++; console.log("✗ archived a post from a group with no purpose"); }
// Link the admin and Ana through the private /start deep link.
for (const [member, tgUser] of [[admin, user(ADMIN_TG, "Michael")], [ana, user(ANA_TG, "Ana")]] as const) {
  const token = await linkToken(env, member.id);
  await processUpdate(env, { message: { message_id: mid++, date: 0, chat: { id: tgUser.id, type: "private" }, from: tgUser, text: `/start ${token}` } });
}
await msg(user(OUTSIDER_TG, "Olive"), "/class lv236");
if (!/Only a Hope AI admin/.test(sent[sent.length - 1].body.text)) { fails++; console.log("✗ non-admin could bind the group"); }
await msg(user(ADMIN_TG, "Michael"), "/class lv236");
if (!sent.some((x) => x.method === "sendMessage" && /archive bot/.test(x.body.text))) { fails++; console.log("✗ no intro posted when enabled"); }
const STAFF_TG = 555;
await msg(user(STAFF_TG, "Coach Staff"), "NEW STRETCH! Enroll your juiciest hero. Ask the four questions and post by Tuesday 4:44 PM.");
await msg(user(ANA_TG, "Ana"), "lol see you thursday");
await msg(user(ANA_TG, "Ana"), "Anyone know where we're meeting for the session on Saturday morning, and what time?");
const heroMsgId = mid;
await msg(user(ANA_TG, "Ana"), "Called my hero today! She said the most important thing is to be present with the people in front of you.", { media_group_id: "alb1", photo: [{ file_id: "p1" }] });
await processUpdate(env, { message: { message_id: mid++, date: Math.floor(Date.now() / 1000), chat: { id: CHAT, type: "supergroup" }, from: user(ANA_TG, "Ana"), media_group_id: "alb1", photo: [{ file_id: "p2" }] } });
await msg(user(OUTSIDER_TG, "Olive"), "Done ✅", { reply_to_message: { message_id: heroMsgId } });
const arch = await call("class_archive", {}, coach);
if (!arch.includes("Called my hero") || arch.includes("lol see you") || arch.includes("meeting for the session")) { fails++; console.log("✗ archive kept the wrong posts"); }
if (!arch.includes("[photo, photo]")) { fails++; console.log("✗ album photo not attached"); }
if (!arch.includes("checkin")) { fails++; console.log("✗ reply check-in not archived"); }
await msg(user(OUTSIDER_TG, "Olive"), "/forget", { reply_to_message: { message_id: heroMsgId } });
if (!(await call("class_archive", {}, coach)).includes("Called my hero")) { fails++; console.log("✗ someone else could forget Ana's post"); }
const mine = await call("my_stretch_posts", {}, ana);
const postId = Number(mine.match(/#(\d+)/)?.[1]);
await call("set_post_visibility", { post_id: postId, level: "private" }, ana);
if ((await call("class_archive", {}, coach)).includes("Called my hero")) { fails++; console.log("✗ private post visible to coach"); }
await call("set_post_visibility", { post_id: postId, level: "pair" }, ana);
if (!(await call("class_archive", {}, coach)).includes("Called my hero")) { fails++; console.log("✗ pair post hidden from pair coach"); }
if ((await call("class_archive", {}, admin)).includes("Called my hero")) { fails++; console.log("✗ pair post visible to the class"); }
await call("set_post_visibility", { post_id: postId, level: "class" }, coach, true); // not the author
await call("pull_stretch_post", { post_id: postId }, ana);
if (!(await call("get_stretch", { stretch: S }, ana)).includes("be present with the people")) { fails++; console.log("✗ pull didn't reach the response"); }
await call("share_stretch_response", { stretch: S, level: "pair" }, ana);
await call("post_stretch_response", { stretch: S }, ana, true); // only pair-level: refused
await call("share_stretch_response", { stretch: S, level: "class" }, ana);
await call("post_stretch_response", { stretch: S }, ana);
if (!sent.some((x) => x.body.chat_id === CHAT && /Ana Sample's response/.test(x.body.text ?? ""))) { fails++; console.log("✗ response not posted to the group"); }
await call("telegram_groups", {}, admin);

// ---- Counting completions
const found = await call("class_stretches", {}, coach);
const sid = Number(found.match(/\[(\d+)\] Enroll Your Juiciest Hero/)?.[1]);
if (!sid) { fails++; console.log("✗ announcement didn't become a class Stretch"); }
await call("stretch_scoreboard", { stretch_id: sid }, coach, true); // a plain member can't see the count
await call("add_to_circle", { circle: "lv236", handle: "casey", role: "captain" }, admin);
const board = await call("stretch_scoreboard", { stretch_id: sid }, coach);
if (!/Ana[\s\S]*Olive/.test(board.split("No completion found:")[0])) { fails++; console.log("✗ completions missing from the scoreboard"); }
if (!board.includes("Coach Staff")) { fails++; console.log("✗ announcing a Stretch took its author off the roster"); }
await call("set_roster_role", { name: "Coach Staff", role: "staff" }, coach);
if ((await call("stretch_scoreboard", { stretch_id: sid }, coach)).includes("Coach Staff")) { fails++; console.log("✗ someone marked staff is still counted"); }
const post = await call("stretch_scoreboard", { stretch_id: sid, format: "post" }, coach);
if (!/2 of \d+ completed/.test(post)) { fails++; console.log("✗ post summary count wrong"); }
await call("stretch_scoreboard", {}, coach);
const olivePost = Number(board.match(/Olive · .*post #(\d+)/)?.[1]);
await call("fix_completion", { post_id: olivePost, completes: false }, coach);
if (!/1 of \d+ completed/.test(await call("stretch_scoreboard", { stretch_id: sid, format: "post" }, coach))) { fails++; console.log("✗ fix_completion didn't change the count"); }
await call("set_roster_role", { name: "Olive", role: "exclude" }, coach);
await call("fix_class_stretch", { stretch_id: sid, due_at: "2030-01-02T16:44:00-08:00" }, coach);

// ---- Posts that name no Stretch wait for a captain; a missed Stretch can be added by hand
const live = (id: number, text: string, date = Math.floor(Date.now() / 1000), from: any = { id: 4242, first_name: "Uma" }) =>
  processUpdate(env, { message: { message_id: id, date, chat: { id: CHAT, type: "supergroup", title: "LV236" }, from, text } });
const row = (id: number) => env.DB.prepare("SELECT id, class_stretch_id, completes FROM stretch_posts WHERE chat_id = ? AND message_id = ?").bind(CHAT, id).first<any>();
const check = (ok: boolean, label: string) => { if (!ok) { fails++; console.log(`✗ ${label}`); } };
await live(9001, "Just got off the phone with a $700 donation for the foundation!");
const don = await row(9001);
check(!!don && don.class_stretch_id === null && don.completes === 1, "a post naming no Stretch should be kept, unsorted");
await live(9002, "Done ✅");
check((await row(9002))?.class_stretch_id === sid, "a bare Done while the newest Stretch is due should count for it");
await env.DB.prepare("UPDATE class_stretches SET due_at = '2020-01-01T00:00:00.000Z' WHERE id = ?").bind(sid).run();
await live(9003, "Done ✅");
check((await row(9003))?.class_stretch_id === null, "a bare Done after the deadline should stay unsorted");
AI.failures = 1;
await live(9004, "I called my hero again and they said to keep going, every single day.");
check((await row(9004))?.class_stretch_id === sid, "one failed model call should be retried");
await env.DB.prepare("UPDATE class_stretches SET announced_at = ? WHERE id = ?").bind(new Date(Date.now() - 60 * 86400e3).toISOString(), sid).run();
await live(9005, "Catching up: I finally called my hero, two months late, and it was worth it.");
check((await row(9005))?.class_stretch_id === sid, "a catch-up on a 60-day-old Stretch should be filed under it");

const ago = (days: number) => new Date(Date.now() - days * 86400e3).toISOString().slice(0, 10);
await call("unsorted_stretch_posts", {}, ana, true); // not a captain
await call("add_class_stretch", { title: "Shine", announced_at: ago(3) }, ana, true);
check((await call("unsorted_stretch_posts", {}, coach)).includes("$700 donation"), "the unsorted post should be listed for a captain");
await call("add_class_stretch", { title: "Sample Fundraiser", announced_at: "soon" }, coach, true);
await call("add_class_stretch", { title: "Sample Fundraiser", announced_at: "2099-01-01" }, coach, true);
await call("add_class_stretch", { title: "Sample Fundraiser", announced_at: ago(3), due_at: "2020-01-01T00:00:00Z" }, coach, true);
const added = await call("add_class_stretch", { title: "Sample Fundraiser", announced_at: ago(3), due_text: "Tuesday at 4:44 PM", ask: "Raise it together." }, coach);
const fid = Number(added.match(/Added Stretch (\d+)/)?.[1]);
check(!!fid && /Deadline: Tuesday, .*4:44 PM/.test(added), "add_class_stretch should work out the deadline");
await call("add_class_stretch", { title: "sample fundraiser ", announced_at: ago(3) }, coach, true); // already there
await call("fix_completion", { post_ids: [don.id, 999999], stretch_id: fid }, coach, true);
check((await row(9001)).class_stretch_id === null, "a bad id in the list should change nothing");
await call("fix_completion", { post_ids: [don.id, (await row(9003)).id], stretch_id: fid }, coach);
check((await row(9001)).class_stretch_id === fid && (await row(9003)).class_stretch_id === fid, "fix_completion should move several posts");
await call("fix_completion", { post_id: don.id, unassign: true }, coach);
check((await row(9001)).class_stretch_id === null, "unassign should take a post off its Stretch");
await env.DB.prepare("UPDATE stretch_posts SET level = 'private' WHERE id = ?").bind(don.id).run();
check(!(await call("unsorted_stretch_posts", {}, coach)).includes("$700 donation"), "a hidden post's text should stay hidden");
const bd: any = await boardData(env, "c", CHAT);
check(bd.stretches.some((x: any) => x.title === "Sample Fundraiser" && x.ask.includes("Raise it together")), "the added Stretch should be on the board with its wording");

// ---- captains confirm a claim that has no saved post
const gap = (await env.DB.prepare("SELECT m.tg_user_id, m.name FROM telegram_members m WHERE m.chat_id = ?1 AND m.role = 'participant' AND NOT EXISTS (SELECT 1 FROM stretch_posts p WHERE p.chat_id = ?1 AND p.tg_user_id = m.tg_user_id AND p.class_stretch_id = ?2 AND p.completes = 1) LIMIT 1").bind(CHAT, fid).first<{ tg_user_id: number; name: string }>())!;
const claimIt = () => env.DB.prepare("INSERT INTO board_flags (chat_id, tg_user_id, class_stretch_id, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET resolved_at = NULL").bind(CHAT, gap.tg_user_id, fid, new Date().toISOString()).run();
const tally = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM stretch_posts WHERE chat_id = ? AND tg_user_id = ? AND class_stretch_id = ? AND completes = 1").bind(CHAT, gap.tg_user_id, fid).first<{ n: number }>())!.n;
await claimIt();
await call("confirm_stretches", {}, ana, true); // not a captain
check((await call("confirm_stretches", {}, coach)).includes(`${gap.name} says they did [${fid}]`), "the claim should be listed");
await call("confirm_stretches", { confirm: [{ name: gap.name, stretch_id: fid }, { name: "Nobody Here", stretch_id: fid }] }, coach, true);
await call("confirm_stretches", { confirm: [{ name: gap.name, stretch_id: fid, done_on: "2020-01-01" }] }, coach, true);
await call("confirm_stretches", { confirm: [{ name: gap.name, stretch_id: 99999 }] }, coach, true);
check((await tally()) === 0, "a bad line should confirm nothing");
await call("confirm_stretches", { decline: [{ name: gap.name, stretch_id: fid }] }, coach);
check((await tally()) === 0 && (await call("confirm_stretches", {}, coach)).includes("No claims waiting"), "declining should clear the claim without counting it");
await claimIt();
check((await call("confirm_stretches", { confirm: [{ name: gap.name.toUpperCase(), stretch_id: fid, note: "saw it" }] }, coach)).includes("No claims waiting"), "confirming should clear the claim");
await call("confirm_stretches", { confirm: [{ name: gap.name, stretch_id: fid }] }, coach);
check((await tally()) === 1, "a confirmation should count once");
await env.DB.prepare("DELETE FROM stretch_posts WHERE chat_id = ? AND note LIKE 'confirmed by %'").bind(CHAT).run();

// ---- everything a class captain (not an admin or coach) corrects, including people
const { member: cap } = await createMember(env, "Cam Captain", null);
await env.DB.prepare("INSERT INTO memberships (circle_id, member_id, role) SELECT circle_id, ?, 'captain' FROM telegram_groups WHERE chat_id = ?").bind(cap.id, CHAT).run();
await env.DB.prepare("INSERT INTO telegram_members (chat_id, tg_user_id, name, first_seen, last_seen, role) VALUES (?1, -501, 'Dup Placeholder', '2026-01-01', '2026-01-01', 'participant'), (?1, 501, 'Dup Live', '2026-02-01', '2026-02-01', 'participant'), (?1, 502, 'Other Live', '2026-02-01', '2026-02-01', 'participant')").bind(CHAT).run();
check((await call("confirm_stretches", { confirm: [{ name: "Dup Placeholder", stretch_id: fid }] }, cap)).includes("now has"), "a captain should be able to confirm a Stretch");
// The same, from the captains' page: a code the first time, then the cookie.
const slugOf = (await env.DB.prepare("SELECT c.slug FROM circles c JOIN telegram_groups g ON g.circle_id = c.id WHERE g.chat_id = ?").bind(CHAT).first<{ slug: string }>())!.slug;
const press = (body: any, headers: Record<string, string> = {}, allow = true) =>
  captainAnswer(new Request("https://x.test/m/a/answer", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ name: "Other Live", stretch_id: fid, action: "confirm", ...body }) }), env, slugOf, async () => allow);
const otherDone = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM stretch_posts WHERE tg_user_id = 502 AND completes = 1").first<{ n: number }>())!.n;
const capCode = await resetCode(env, cap.id);
check((await press({})).status === 401 && (await press({ code: "WRONG" })).status === 401, "the page needs a real access code");
check((await press({ code: capCode }, {}, false)).status === 429, "code tries should be limited");
check((await press({ code: await resetCode(env, ana.id) })).status === 403, "a member who isn't a captain can't mark anyone complete");
check((await press({ code: capCode }, { origin: "https://evil.test" })).status === 400, "another site can't press the button");
check((await otherDone()) === 0, "refused presses should change nothing");
const pressed = await press({ code: capCode });
const jar = (pressed.headers.get("set-cookie") ?? "").split(";")[0];
check(pressed.status === 200 && (await otherDone()) === 1 && /HttpOnly; Secure; SameSite=Strict/.test(pressed.headers.get("set-cookie")!), "a captain's press should count");
check((await press({}, { cookie: jar })).status === 200 && (await otherDone()) === 1, "the cookie should stand in for the code, and count once");
check((await press({}, { cookie: jar.slice(0, -2) + "xx" })).status === 401, "a forged cookie should fail");
await resetCode(env, cap.id);
check((await press({}, { cookie: jar })).status === 401, "a new access code should sign old devices out");
await env.DB.prepare("DELETE FROM stretch_posts WHERE tg_user_id = 502").run();
await call("fix_person", { name: "Dup Live", rename_to: "Other Live" }, cap, true); // taken
await call("fix_person", { name: "Dup Live", merge_into: "Other Live" }, cap, true); // two real accounts
await call("fix_person", { name: "Dup Live", rename_to: "X" }, ana, true);
await call("fix_person", { name: "Dup Live", merge_into: "Dup Placeholder" }, cap);
const merged = (await env.DB.prepare("SELECT m.tg_user_id, m.display_name, (SELECT COUNT(*) FROM stretch_posts p WHERE p.chat_id = m.chat_id AND p.tg_user_id = m.tg_user_id) AS n FROM telegram_members m WHERE m.chat_id = ? AND ABS(m.tg_user_id) = 501").bind(CHAT).all<any>()).results;
check(merged.length === 1 && merged[0].tg_user_id === 501 && merged[0].display_name === "Dup Placeholder" && merged[0].n === 1, "a merge should keep the real Telegram id, the chosen name and the posts");
check((await call("fix_person", { name: "Dup Placeholder", rename_to: "Dana Right" }, cap)).includes("Dana Right"), "a captain should be able to rename someone");
await call("fix_completion", { post_id: (await env.DB.prepare("SELECT id FROM stretch_posts WHERE tg_user_id = 501").first<{ id: number }>())!.id, completes: false }, cap);
await env.DB.batch(["DELETE FROM stretch_posts WHERE tg_user_id = 501", "DELETE FROM telegram_members WHERE tg_user_id IN (501, 502)"].map((q) => env.DB.prepare(q)));

// ---- a corrected name shows in the tools too, not only on the board
const renamed = (await env.DB.prepare("SELECT m.tg_user_id, m.name FROM telegram_members m WHERE m.chat_id = ? AND m.role = 'participant' AND EXISTS (SELECT 1 FROM stretch_posts p WHERE p.chat_id = m.chat_id AND p.tg_user_id = m.tg_user_id AND p.level = 'class') LIMIT 1").bind(CHAT).first<{ tg_user_id: number; name: string }>())!;
await env.DB.prepare("UPDATE telegram_members SET display_name = 'Corrected Name' WHERE chat_id = ? AND tg_user_id = ?").bind(CHAT, renamed.tg_user_id).run();
const board1 = await call("stretch_scoreboard", {}, coach);
check(board1.includes("Corrected Name") && !board1.includes(renamed.name), "the scoreboard should use the corrected name");
check((await call("class_archive", { limit: 100 }, coach)).includes("· Corrected Name ·"), "the archive should use the corrected name");
await call("set_roster_role", { name: "corrected name", role: "participant" }, coach);
await env.DB.prepare("UPDATE telegram_members SET display_name = NULL WHERE chat_id = ? AND tg_user_id = ?").bind(CHAT, renamed.tg_user_id).run();

// ---- the roster page: open to anyone with the address, every change logged
{
  const post = async (body: any, headers: Record<string, string> = {}) => {
    const r = await rosterChange(new Request("https://x.test/m/a/roster", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ who: "Hope Sample", ...body }) }), env, slugOf);
    return { status: r.status, ...((await r.json()) as any) };
  };
  const people = async () => (await rosterData(env, CHAT)).people;
  const find = async (shown: string) => (await people()).find((p) => p.shown === shown);
  const before = (await people()).length;
  check((await post({ op: "add", who: "", person: { givenName: "Rosa" } })).status === 400, "a change needs a name on it");
  check((await post({ op: "add", person: { givenName: "Rosa" } }, { origin: "https://evil.test" })).status === 400, "another site can't change the roster");
  check((await post({ op: "add", person: {} })).status === 400 && (await post({ op: "add", person: { givenName: "Rosa", handle: "no spaces" } })).status === 400, "a bad entry should be refused");
  check((await people()).length === before, "refused changes should change nothing");
  check((await post({ op: "add", person: { givenName: "Rosalind", calledAs: "Rosa", surName: "Quill", handle: "https://t.me/rosaq", role: "participant", team: "Otters", captains: ["Motivation"] } })).status === 200, "someone can be added before they post");
  let rosa = (await find("Rosa Quill"))!;
  check(!!rosa && rosa.id < 0 && rosa.handle === "rosaq" && rosa.lastSeen === null && rosa.captains[0] === "motivation", "the board name is called-as plus surname");
  check((await post({ op: "add", person: { givenName: "Rosa", surName: "Quill" } })).status === 400 && (await post({ op: "add", person: { givenName: "Other", handle: "@RosaQ" } })).status === 400, "names and handles can't repeat");
  await live(9050, "hello everyone", undefined, { id: 6060, first_name: "R", username: "RosaQ" });
  rosa = (await find("Rosa Quill"))!;
  check(rosa?.id === 6060 && rosa.team === "Otters" && rosa.captains[0] === "motivation" && !!rosa.lastSeen && (await people()).length === before + 1, "a first post should match the added person by handle");
  await live(9051, "hello again", undefined, { id: 6060, first_name: "Renamed" });
  check((await find("Rosa Quill"))?.handle === "RosaQ", "a post with no handle shouldn't erase it, or the name");
  await post({ op: "edit", id: 6060, person: { role: "coach", captains: [] } });
  check((await find("Rosa Quill"))?.role === "coach" && !((await boardData(env, "c", CHAT)) as any).teams.some((t: any) => t.name === "Otters"), "a coach isn't on the board");
  const entry = (await rosterData(env, CHAT)).log[0];
  check(entry.who === "Hope Sample" && entry.before.role === "participant" && entry.after.role === "coach", "the log keeps who, before and after");
  await post({ op: "edit", id: 6060, person: { surName: "Quillon" } });
  await post({ op: "undo", log: entry.id });
  rosa = (await find("Rosa Quillon"))!;
  check(rosa?.role === "participant" && rosa.captains[0] === "motivation", "putting a change back should leave later changes to other fields alone");
  check((await post({ op: "undo", log: entry.id })).status === 400, "a change can be put back once");
  await post({ op: "add", person: { givenName: "Rosie" } });
  check((await post({ op: "merge", id: (await find("Rosie"))!.id, into: 6060 })).status === 200 && !(await find("Rosie")) && (await find("Rosa Quillon"))?.id === 6060, "two entries should merge");
  await call("class_roster", {}, ana, true); // not a captain
  await call("class_roster", { name: "Rosa Quillon", called_as: "", power_group: "otters" }, coach);
  check((await call("class_roster", {}, coach)).includes("Rosalind Quillon (@RosaQ)"), "the tool should list people with handles");
  await call("set_captain", { names: ["Rosalind Quillon"], kind: "motivation", remove: true }, coach);
  check((await rosterData(env, CHAT)).log[0].who === coach.name && (await find("Rosalind Quillon"))!.captains.length === 0, "tool changes should be logged too");
  const tele = (await checkTelegram(env, CHAT))!;
  check(tele.members === 30 && tele.admins.length === 1 && tele.admins[0].handle === "quietadmin" && tele.left.includes(6060), "Telegram's count, silent admins and leavers should show, without our bot");
  check((await find("Rosalind Quillon"))?.handle === "RosaQ" && (await people()).filter((p) => p.id > 0).every((p) => p.handle), "missing handles get filled in, and known ones stay");
  const asked = sent.length;
  await checkTelegram(env, CHAT);
  check(sent.length === asked, "Telegram is asked at most once an hour");
  await env.DB.prepare("UPDATE telegram_members SET display_name = 'Bad </script><b>' WHERE tg_user_id = 6060").run();
  const html = await (await rosterView(env, slugOf)).text();
  check(html.includes("roster") && !html.includes("Bad </script>"), "a name can't break out of the page");
  check((await rosterView(env, "nope")).status === 404, "no roster for a class that doesn't exist");
  await env.DB.batch(["DELETE FROM telegram_members WHERE tg_user_id = 6060", "DELETE FROM class_captains WHERE tg_user_id = 6060"].map((q) => env.DB.prepare(q)));
  check(["Mozilla/5.0 (compatible; GPTBot/1.2)", "ClaudeBot/1.0", "Mozilla/5.0 (compatible; Googlebot/2.1)"].every(isCrawler), "crawlers should be refused");
  check(!["TelegramBot (like TwitterBot)", "WhatsApp/2.23", "facebookexternalhit/1.1 Facebot Twitterbot/1.0", "Mozilla/5.0 (iPhone) Safari/604.1", "", null].some(isCrawler), "people and link previews should get through");
  check(/GPTBot[\s\S]*Disallow: \/\n/.test(ROBOTS_TXT) && !ROBOTS_TXT.includes("Googlebot"), "robots.txt should turn AI crawlers away");
}

// ---- enrollments: captains enter each power team's total toward one shared goal
check(bd.enrollments === null, "no enrollments on the board until there's a goal");
await env.DB.prepare("UPDATE telegram_members SET power_team = CASE WHEN tg_user_id = (SELECT MIN(tg_user_id) FROM telegram_members WHERE chat_id = ?1 AND role = 'participant') THEN 'Red' ELSE 'Blue' END WHERE chat_id = ?1 AND role = 'participant'").bind(CHAT).run();
await call("set_enrollments", { counts: [{ team: "Red", enrolled: 5 }], goal: 20 }, ana, true); // not a captain
await call("set_enrollments", { counts: [{ team: "Red", enrolled: 5 }, { team: "Green", enrolled: 1 }], goal: 20 }, coach, true);
await call("set_enrollments", { counts: [{ team: "Red", enrolled: -1 }] }, coach, true);
await call("set_enrollments", { counts: [{ team: "Red", enrolled: 5 }], as_of: "2099-01-01" }, coach, true);
await call("set_enrollments", { counts: [{ team: "Red", enrolled: 5 }], as_of: "2026-02-31" }, coach, true);
check((await env.DB.prepare("SELECT COUNT(*) AS n FROM team_enrollments").first<{ n: number }>())!.n === 0, "a bad count should save nothing");
await call("set_enrollments", { counts: [{ team: "red", enrolled: 5 }], goal: 20, as_of: "2026-12-10", note: "from the sheet" }, coach);
await call("set_enrollments", { counts: [{ team: "Red", enrolled: 3 }], as_of: "2026-12-01" }, coach); // older: kept, not shown
const enr = ((await boardData(env, "c", CHAT)) as any).enrollments;
check(enr.goal === 20 && enr.total === 5 && enr.as_of === "2026-12-10" && enr.note === "from the sheet", "the newest count should show with its date");
check((await call("set_enrollments", {}, coach)).includes("5 of 20"), "set_enrollments with nothing to set should report");

// ---- /stretch: a captain adds a missed announcement by replying to it
const CAP_TG = 777;
const said = () => String(sent[sent.length - 1].body.text);
const annDate = Math.floor(Date.now() / 1000) - 2 * 86400;
const annPost = (extra: any = {}) => ({ message_id: 9100, date: annDate, from: user(888, "Dana"), text: "Light the Way\n\nRaise money for the shelter together.", ...extra });
const stretchRow = (title: string) => env.DB.prepare("SELECT * FROM class_stretches WHERE title = ?").bind(title).first<any>();
await msg(user(CAP_TG, "Cap"), "/stretch", { reply_to_message: annPost() });
check(/Only the class's captains/.test(said()) && !(await stretchRow("Light the Way")), "a non-captain must not add a Stretch");
await env.DB.prepare("INSERT INTO class_captains (chat_id, tg_user_id, kind, created_at) VALUES (?, ?, 'stretch', ?)").bind(CHAT, CAP_TG, new Date().toISOString()).run();
await msg(user(CAP_TG, "Cap"), "/stretch");
check(/reply to the post that announced/.test(said()), "/stretch with no reply should explain itself");
await msg(user(CAP_TG, "Cap"), "/stretch", { reply_to_message: annPost() });
let lit = await stretchRow("Light the Way");
check(/^Added/.test(said()) && lit?.announced_at === new Date(annDate * 1000).toISOString() && !!lit.announcement_id, "/stretch should add it with the post's own date");
check((await row(9100))?.class_stretch_id === lit?.id, "the announcement should be archived under its Stretch");
await msg(user(CAP_TG, "Cap"), "/stretch", { reply_to_message: annPost() });
check(/^Already on the list/.test(said()), "a second /stretch shouldn't add it again");
await msg(user(CAP_TG, "Cap"), "/stretch | whenever", { reply_to_message: annPost() });
check(/couldn't read/.test(said()), "an unreadable deadline should be refused");
await msg(user(CAP_TG, "Cap"), "/stretch@hope_ai_test_bot Light Their Way | Friday 10:44 PM", { reply_to_message: annPost() });
lit = await stretchRow("Light Their Way");
check(/^Updated/.test(said()) && /Friday, .*10:44 PM/.test(said()) && !!lit?.due_at, "/stretch Title | deadline should correct it");
const fwd = annDate - 5 * 86400;
await msg(user(CAP_TG, "Cap"), "/stretch Team Line Stretch", { reply_to_message: annPost({ message_id: 9101, date: annDate + 60, text: "From the other group", forward_origin: { type: "user", date: fwd } }) });
check((await stretchRow("Team Line Stretch"))?.announced_at === new Date(fwd * 1000).toISOString(), "a forwarded announcement should keep its first date");
await processUpdate(env, { message: { message_id: 5, date: annDate, chat: { id: OTHER, type: "supergroup", title: "Some other group" }, from: user(CAP_TG, "Cap"), text: "/stretch", reply_to_message: annPost({ text: "Not here" }) } });
check(!(await env.DB.prepare("SELECT 1 FROM class_stretches WHERE chat_id = ?").bind(OTHER).first()), "/stretch must do nothing outside a Stretch group");

await call("restart", { day_one: today }, ana);
await call("delete_my_data", { confirm: "yes" }, coach, true);
await call("delete_my_data", { confirm: "delete everything" }, coach);
if ((await call("members", {}, admin)).includes("Casey")) { fails++; console.log("✗ deleted member still listed"); }
await call("delete_my_data", { confirm: "delete everything" }, admin, true); // last admin
await call("get_guide", {}, ana);

// MCP layer: admin tools hidden from members.
const list = await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, env, ana);
if (list.result.tools.some((t: any) => t.name === "invite")) { fails++; console.log("✗ admin tool listed for member"); }
const denied = await handle({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "invite", arguments: { name: "x" } } }, env, ana);
if (!denied.error) { fails++; console.log("✗ member could call invite"); }
const init = await handle({ jsonrpc: "2.0", id: 3, method: "initialize", params: { protocolVersion: "2025-06-18" } }, env, ana);
console.log("\ninitialize →", init.result.protocolVersion, init.result.serverInfo.name, `${list.result.tools.length} member tools`);

// Theme (theme-system skill): colors live only in theme.css, pages read only tier 2
// tokens, and every mode defines every token.
{
  const read = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
  const theme = read("theme.css");
  const defined = new Set([...theme.matchAll(/(--[a-z_-]+):/g)].map((m) => m[1]));
  for (const f of ["board.html", "pages.ts", "dashboard.ts", "roster-page.ts"]) {
    const css = read(f);
    const used = [...css.matchAll(/var\((--[a-z_-]+)/g)].map((m) => m[1]);
    const missing = used.filter((t) => !defined.has(t) && !["--k", "--team"].includes(t));
    check(!missing.length, `${f} uses tokens theme.css doesn't define: ${missing.join(", ")}`);
    check(!used.some((t) => t.includes("__")), `${f} reads a tier 1 token`);
    const raw = css.match(/#[0-9a-f]{6}\b|rgba?\(/gi) ?? [];
    check(!raw.length, `${f} has raw colors: ${raw.join(", ")}`);
    check(!css.includes("prefers-color-scheme"), `${f} picks its own mode; mode.js does that`);
  }
  const tokens = (mode: string) => new Set([...theme.split(`:root[data-mode='${mode}'] {`)[1].split("\n}")[0].matchAll(/(--[a-z-]+):/g)].map((m) => m[1]));
  const light = tokens("light");
  for (const mode of ["dark", "vibrant"]) {
    const missing = [...light].filter((t) => !tokens(mode).has(t));
    check(light.size > 30 && !missing.length, `${mode} mode doesn't set: ${missing.join(", ")}`);
  }
}

await proxy.dispose();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
