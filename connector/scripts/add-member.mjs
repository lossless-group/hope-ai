// Create a member directly in D1 (the first admin, or anyone, without the
// invite tool). Prints their access code once; only its hash is stored.
//   node scripts/add-member.mjs "Full Name" [email] [--admin] [--local]
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const args = process.argv.slice(2);
const admin = args.includes("--admin");
const local = args.includes("--local");
const [name, email] = args.filter((a) => !a.startsWith("--"));
if (!name) {
  console.error('usage: node scripts/add-member.mjs "Full Name" [email] [--admin] [--local]');
  process.exit(1);
}
const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
const chars = [...randomBytes(12)].map((b) => alphabet[b % alphabet.length]).join("");
const code = `psp-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
const hash = createHash("sha256").update(code).digest("hex");
const handle = name.trim().split(/\s+/)[0].toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "member";
const q = (s) => (s == null ? "NULL" : `'${String(s).replace(/'/g, "''")}'`);
const sql = `INSERT INTO members (id, name, email, handle, role, code_hash, created_at) VALUES (${q(randomUUID())}, ${q(name.trim())}, ${q(email)}, ${q(handle)}, ${q(admin ? "admin" : "member")}, ${q(hash)}, ${q(new Date().toISOString())});`;
execFileSync("npx", ["wrangler", "d1", "execute", "hope-ai", local ? "--local" : "--remote", "--command", sql], { stdio: ["ignore", "ignore", "inherit"] });
console.log(`Created ${name} (@${handle})${admin ? ", admin" : ""}.\nAccess code (save it; it isn't stored): ${code}`);
