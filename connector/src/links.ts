// Signed dashboard links: /d/<owner>.<viewer>.<expiry>.<signature>.
// The page re-checks visibility on every view, so narrowing a goal's
// visibility takes effect even on links already sent.

import type { Env } from "./store";

const TTL_DAYS = 30;

export async function hmac(env: Env, text: string): Promise<string> {
  if (!env.LINK_SECRET || env.LINK_SECRET.length < 32) throw new Error("LINK_SECRET isn't set (32+ characters).");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.LINK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 32);
}

export async function signLink(env: Env, ownerId: string, viewerId: string): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + TTL_DAYS * 86400;
  const body = `${ownerId}.${viewerId}.${exp}`;
  return `${(env.PUBLIC_URL ?? "").replace(/\/$/, "")}/d/${body}.${await hmac(env, body)}`;
}

export async function verifyLink(env: Env, token: string): Promise<{ ownerId: string; viewerId: string } | null> {
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [ownerId, viewerId, exp, sig] = parts;
  if (!/^\d+$/.test(exp) || Number(exp) < Date.now() / 1000) return null;
  const want = await hmac(env, `${ownerId}.${viewerId}.${exp}`);
  if (want.length !== sig.length) return null;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0 ? { ownerId, viewerId } : null;
}
