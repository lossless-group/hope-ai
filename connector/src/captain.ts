// The buttons on the captains' page (/m/<class>/captains). Anyone with the
// address can read that page, so writing needs a captain's own access code,
// once per device; after that a signed cookie stands in for it. What a captain
// may do is decided by confirm_stretches, the same tool their assistant uses,
// so losing the role, or getting a new access code, takes effect at once.

import { hmac } from "./links";
import { memberByCode, memberById, type Env, type Member } from "./store";
import { HANDLERS } from "./tools";

const COOKIE = "hopeai_captain";
const DAYS = 60;

async function sign(env: Env, id: string, exp: number): Promise<string> {
  const row = await env.DB.prepare("SELECT code_hash AS h FROM members WHERE id = ?").bind(id).first<{ h: string }>();
  return hmac(env, `captain-page.${id}.${exp}.${row?.h ?? ""}`);
}

async function fromCookie(request: Request, env: Env): Promise<Member | null> {
  const [id, exp, sig] = (request.headers.get("cookie") ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`))?.[1].split(".") ?? [];
  if (!id || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
  const want = await sign(env, id, Number(exp));
  let diff = want.length ^ sig.length;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0 ? memberById(env, id) : null;
}

const reply = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ message }, { status, headers: { "cache-control": "no-store", ...headers } });

/** POST {action: "confirm" | "decline", name, stretch_id, code?} → {message} */
export async function captainAnswer(request: Request, env: Env, slug: string, allowAttempt: () => Promise<boolean>): Promise<Response> {
  const origin = request.headers.get("origin");
  if (!request.headers.get("content-type")?.includes("application/json") || (origin && origin !== new URL(request.url).origin)) return reply(400, "Open the captains' page and try again.");
  const b = (await request.json().catch(() => ({}))) as { action?: string; name?: string; stretch_id?: number; code?: string };
  if (b.action !== "confirm" && b.action !== "decline") return reply(400, "Nothing was changed.");

  let me = b.code ? null : await fromCookie(request, env);
  const headers: Record<string, string> = {};
  if (!me) {
    if (!b.code) return reply(401, "Enter your access code.");
    if (!(await allowAttempt())) return reply(429, "Too many tries. Wait an hour, then try again.");
    me = await memberByCode(env, String(b.code));
    if (!me) return reply(401, "That access code didn't match.");
    const exp = Math.floor(Date.now() / 1000) + DAYS * 86400;
    headers["set-cookie"] = `${COOKIE}=${me.id}.${exp}.${await sign(env, me.id, exp)}; Path=/m; Max-Age=${DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
  }
  try {
    const out = await HANDLERS.confirm_stretches({ circle: slug, [b.action]: [{ name: b.name, stretch_id: b.stretch_id }] }, env, me);
    return reply(200, out.split("\n")[0], headers);
  } catch (e) {
    return reply(403, e instanceof Error ? e.message : "Nothing was changed.");
  }
}
