// Import a PSP folder (tracker.yaml, log/week-NN.yaml, optional plan .md)
// into a member's account, replacing what's there.
//   node scripts/import-folder.mjs <handle> <folder> [plan.md] [--local]
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const args = process.argv.slice(2);
const local = args.includes("--local");
const [handle, folder, planPath] = args.filter((a) => !a.startsWith("--"));
if (!handle || !folder) {
  console.error("usage: node scripts/import-folder.mjs <handle> <folder> [plan.md] [--local]");
  process.exit(1);
}
const q = (s) => (s == null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);
const now = new Date().toISOString();
const id = `(SELECT id FROM members WHERE handle = ${q(handle)})`;
const tracker = readFileSync(join(folder, "tracker.yaml"), "utf8");
const plan = planPath ? readFileSync(planPath, "utf8") : null;
const stmts = [
  `INSERT INTO plans (member_id, tracker_yaml, plan_md, updated_at) VALUES (${id}, ${q(tracker)}, ${q(plan)}, ${q(now)})
   ON CONFLICT(member_id) DO UPDATE SET tracker_yaml = excluded.tracker_yaml, plan_md = COALESCE(excluded.plan_md, plans.plan_md), updated_at = excluded.updated_at;`,
  `DELETE FROM week_logs WHERE member_id = ${id};`,
];
const logs = readdirSync(join(folder, "log")).filter((f) => /^week-\d+\.ya?ml$/.test(f)).sort();
for (const f of logs) {
  const week = Number(f.match(/\d+/)[0]);
  stmts.push(`INSERT INTO week_logs (member_id, week, yaml, updated_at) VALUES (${id}, ${week}, ${q(readFileSync(join(folder, "log", f), "utf8"))}, ${q(now)});`);
}
const file = join(mkdtempSync(join(tmpdir(), "hope-import-")), "import.sql");
writeFileSync(file, stmts.join("\n"));
execFileSync("npx", ["wrangler", "d1", "execute", "hope-ai", local ? "--local" : "--remote", "--file", file, "-y"], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Imported tracker.yaml, ${logs.length} week logs${plan ? " and the plan" : ""} for @${handle}.`);
