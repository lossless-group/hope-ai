// Smoke test: run the tools against a local D1 (wrangler's platform proxy)
// with the sample tracker and logs from references/rendering/dashboard/example.
import { getPlatformProxy } from "wrangler";
import { readFileSync, readdirSync } from "node:fs";
import { HANDLERS } from "../src/tools";
import { handle } from "../src/mcp";
import { createMember, type Env } from "../src/store";

const ex = new URL("../../references/rendering/dashboard/example/", import.meta.url);
const proxy = await getPlatformProxy<Env>({ persist: false });
const env = { ...proxy.env, DEFAULT_TIMEZONE: "America/Los_Angeles", LINK_SECRET: "x".repeat(40), PUBLIC_URL: "https://hope-ai.test" } as Env;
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
await call("create_circle", { slug: "ana-dyad", name: "Ana + Casey", kind: "dyad" }, admin);
await call("create_circle", { slug: "lv236", name: "LV236 team", kind: "team" }, admin);
await call("add_to_circle", { circle: "ana-dyad", handle: "ana", role: "member" }, admin);
await call("add_to_circle", { circle: "ana-dyad", handle: "casey", role: "coach" }, admin);
for (const h of ["ana", "casey", "michael"]) await call("add_to_circle", { circle: "lv236", handle: h }, admin);
await call("view_member", { handle: "ana" }, coach); // dyad default → coach sees all
await call("view_member", { handle: "ana" }, admin); // team only → sees nothing yet
await call("set_visibility", { goal_id: "career", level: "team" }, ana);
await call("set_visibility", { goal_id: "body", level: "private" }, ana);
const teamView = await call("view_member", { handle: "ana" }, admin);
if (!teamView.includes("Career") || teamView.includes("Goal 1 · Body")) { fails++; console.log("✗ team view should show only career"); }
const coachView = await call("view_member", { handle: "ana" }, coach);
if (coachView.includes("Goal 1 · Body")) { fails++; console.log("✗ private goal leaked to coach"); }
const team = await call("circle_progress", { circle: "lv236" }, coach);
if (team.includes("Writing") || team.includes("Body")) { fails++; console.log("✗ team listing showed dyad-only or private goals"); }
if (teamView.includes("Travel.")) { fails++; console.log("✗ reasons leaked beyond the dyad"); }
await call("circle_progress", { circle: "ana-dyad" }, coach);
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
await call("share_stretch_response", { stretch: S, level: "team" }, ana, true); // nothing saved yet
await call("save_stretch_response", { stretch: S, response_md: "My hero: Sample Hero (fictional). They said: be present." }, ana);
const expect = async (who: any, circle: string | undefined, see: boolean, label: string) => {
  const out = await call("stretch_responses", circle ? { stretch: S, circle } : { stretch: S }, who);
  if (out.includes("Sample Hero") !== see) { fails++; console.log(`✗ ${label}`); }
};
await expect(coach, undefined, false, "private response visible to coach");
await call("share_stretch_response", { stretch: S, level: "dyad" }, ana);
await expect(coach, undefined, true, "dyad response hidden from coach");
await expect(admin, undefined, false, "dyad response visible to team");
await expect(coach, "lv236", false, "dyad response shown in team circle listing");
await call("share_stretch_response", { stretch: S, level: "team" }, ana);
await expect(admin, "lv236", true, "team response hidden from team");
await call("save_stretch_response", { stretch: S, response_md: "Edited." }, ana);
await call("undo", {}, ana);
const back = await call("get_stretch", { stretch: S }, ana);
if (!back.includes("Sample Hero")) { fails++; console.log("✗ undo didn't restore the response"); }
if (!(await call("export_my_data", {}, ana)).includes("private/stretches/")) { fails++; console.log("✗ export missing responses"); }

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

await proxy.dispose();
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
