// hope-ai connector: a remote MCP server for the ChoiceCenter PSP.
//
// Cloudflare Worker. OAuth (workers-oauth-provider) guards /mcp; sign-in is a
// personal access code, or the cohort join code plus a name for a first-time
// member. D1 holds members, circles, visibility and each member's PSP files
// as the same YAML the folder layout uses. Rollups are tracker.ts from
// references/rendering/dashboard, imported directly so they can't drift.

import { faviconResponse } from "./favicon";
import { boardFlag, boardPage, classFlag, classPage, shareImage } from "./board";
import { captainAnswer } from "./captain";
import { ROBOTS_TXT, isCrawler, unlisted } from "./crawlers";
import { rosterChange, rosterView } from "./roster";
import { OAuthProvider, AuthorizationError, CimdFetchError } from "@cloudflare/workers-oauth-provider";
import { handleMcp } from "./mcp";
import { createMember, dataset, memberByCode, memberById, normalizeCode, type Env } from "./store";
import { html, landingPage, messagePage, newCodePage, signInPage, type SignInView } from "./pages";
import { dashboardPage } from "./dashboard";
import { verifyLink } from "./links";
import { connectorUrl, visibleGoals } from "./tools";
import { handleImport, handleWebhook } from "./telegram";

const MAX_ATTEMPTS_PER_HOUR = 20;

// ---------------------------------------------------------------- /mcp (signed in)

const apiHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const props = (ctx as unknown as { props: { memberId: string } }).props;
    const member = props?.memberId ? await memberById(env, props.memberId) : null;
    if (!member) return new Response("This account no longer exists. Ask your program admin.", { status: 401 });
    return handleMcp(request, env, member);
  },
};

// ---------------------------------------------------------------- everything else

const defaultHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (new URL(request.url).pathname === "/robots.txt") return new Response(ROBOTS_TXT, { headers: { "content-type": "text/plain; charset=utf-8" } });
    if (isCrawler(request.headers.get("user-agent"))) return unlisted(new Response("Not for crawlers.", { status: 403 }));
    return unlisted(await pages.fetch(request, env, ctx));
  },
};

const pages = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (!env.PUBLIC_URL) env.PUBLIC_URL = url.origin;
    if (url.pathname === "/telegram/webhook" && request.method === "POST") return handleWebhook(request, env, ctx);
    if (url.pathname === "/telegram/import" && request.method === "POST") return handleImport(request, env);

    if (url.pathname === "/" && request.method === "GET") return html(landingPage(connectorUrl(env), !!env.JOIN_CODE));
    if (url.pathname === "/health") return new Response("ok");
    if (url.pathname === "/favicon.svg" || url.pathname === "/favicon.ico") return faviconResponse();
    if (url.pathname === "/apple-touch-icon.png") {
      const png = await env.OAUTH_KV.get("hopeai-icon:apple-touch", "arrayBuffer");
      return png ? new Response(png, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } }) : faviconResponse();
    }
    if (url.pathname === "/authorize") return authorize(request, env);

    const og = url.pathname.match(/^\/m\/([a-z0-9-]+)\/og-(tall|wide)\.jpg$/);
    if (og) return shareImage(env, og[1], og[2]);
    const roster = url.pathname.match(/^\/m\/([a-z0-9-]+)\/roster\/?$/);
    if (roster) return request.method === "POST" ? rosterChange(request, env, roster[1]) : rosterView(env, roster[1]);
    const cls = url.pathname.match(/^\/m\/([a-z0-9-]+)(\/captains|\/flag|\/answer)?\/?$/);
    if (cls) {
      if (cls[2] === "/flag") return request.method === "POST" ? classFlag(request, env, cls[1]) : new Response("POST only", { status: 405 });
      if (cls[2] === "/answer") return request.method === "POST" ? captainAnswer(request, env, cls[1], () => allowAttempt(env, request)) : new Response("POST only", { status: 405 });
      return classPage(env, cls[1], cls[2] === "/captains");
    }
    const board = url.pathname.match(/^\/m\/([A-Za-z0-9_.-]+?)(\/flag)?$/);
    if (board) return board[2] ? (request.method === "POST" ? boardFlag(request, env, board[1]) : new Response("POST only", { status: 405 })) : boardPage(env, board[1]);
    const dash = url.pathname.match(/^\/d\/([A-Za-z0-9_.-]+)$/);
    if (dash && request.method === "GET") return dashboard(env, dash[1]);

    return new Response("Not found", { status: 404 });
  },
};

async function dashboard(env: Env, token: string): Promise<Response> {
  const link = await verifyLink(env, token);
  if (!link) return html(messagePage("This link has expired", "Ask for a fresh one: say \"give me my dashboard link\" to your assistant."), { status: 404 });
  const owner = await memberById(env, link.ownerId);
  const viewer = await memberById(env, link.viewerId);
  if (!owner || !viewer) return html(messagePage("Not found", "This dashboard is no longer available."), { status: 404 });
  const d = await dataset(env, owner);
  if (!d) return html(messagePage("No plan yet", `${owner.name} hasn't set up their plan in Hope AI yet.`));
  const own = owner.id === viewer.id;
  const seen = own ? null : await visibleGoals(env, viewer, owner);
  const goals = own ? d.tracker.goals : (seen?.goals ?? []);
  if (!goals.length) return html(messagePage("Nothing shared", `${owner.name} isn't sharing any goals with you right now.`), { status: 403 });
  const reasons = own || (seen?.reach ?? 9) <= 1;
  return html(dashboardPage(d, goals, { own, reasons }), { headers: { "cache-control": "no-store" } });
}

// ---------------------------------------------------------------- sign-in

async function authorize(request: Request, env: Env): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (request.method === "GET") {
      const authReq = await oauth.parseAuthRequest(request);
      const details = await oauth.describeConsent(authReq);
      const consent = await oauth.beginConsent(authReq);
      const view: SignInView = {
        handle: consent.handle,
        clientName: details.clientName,
        clientDomain: details.clientDomain ?? null,
        redirectHost: details.redirectHost,
        loopback: !!details.redirectIsLoopback,
        joinOpen: !!env.JOIN_CODE,
      };
      return html(signInPage(view), { headers: consent.headers });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });

    const form = await request.formData();
    const get = (k: string) => String(form.get(k) ?? "").trim();
    const handle = get("handle");
    const view: SignInView = {
      handle,
      clientName: get("client_name"),
      clientDomain: get("client_domain") || null,
      redirectHost: get("redirect_host"),
      loopback: get("loopback") === "1",
      joinOpen: !!env.JOIN_CODE,
      name: get("name"),
      email: get("email"),
    };
    const again = (error: string, status = 400) => html(signInPage({ ...view, error }), { status });

    if (get("decision") !== "approve") {
      const denied = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: denied.headers });
    }

    if (!(await allowAttempt(env, request))) return again("Too many tries. Wait a while, then try again.", 429);

    // Returning member: their personal code.
    const code = get("code");
    if (code) {
      const member = await memberByCode(env, code);
      if (!member) return again("That access code didn't match. Check it, or ask your program admin for a new one.");
      return finish(request, env, handle, member.id);
    }

    // First time: the cohort join code and a name.
    const join = get("join_code");
    if (join) {
      if (!env.JOIN_CODE || normalizeCode(join) !== normalizeCode(env.JOIN_CODE)) return again("That cohort join code didn't match.");
      if (!view.name) return again("Add your name to create your account.");
      const { member, code: personal } = await createMember(env, view.name, view.email || null);
      const approved = await oauth.approveConsent(request, handle);
      const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: member.id,
        metadata: { name: member.name },
        scope: approved.request.scope,
        props: { memberId: member.id },
      });
      return html(newCodePage(member.name, personal, redirectTo), { headers: approved.headers });
    }

    return again("Enter your access code.");
  } catch (error) {
    if (error instanceof AuthorizationError && (error as any).redirectTo) {
      return Response.redirect((error as any).redirectTo, 302);
    }
    if (error instanceof AuthorizationError || error instanceof CimdFetchError) {
      const msg = error instanceof AuthorizationError ? (error as any).description ?? "This sign-in link has expired." : "This app could not be verified.";
      return html(messagePage("Couldn't sign in", `${msg} Go back to your assistant and press Connect again.`), { status: 400 });
    }
    throw error;
  }
}

async function finish(request: Request, env: Env, handle: string, memberId: string): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const member = await memberById(env, memberId);
  const approved = await oauth.approveConsent(request, handle);
  const { redirectTo } = await oauth.completeAuthorization({
    request: approved.request,
    userId: memberId,
    metadata: { name: member?.name },
    scope: approved.request.scope,
    props: { memberId },
  });
  approved.headers.set("Location", redirectTo);
  return new Response(null, { status: 302, headers: approved.headers });
}

/** A rough per-IP limit on code attempts, so codes can't be guessed at speed. */
async function allowAttempt(env: Env, request: Request): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const key = `hopeai-attempts:${ip}:${new Date().toISOString().slice(0, 13)}`;
  const n = Number((await env.OAUTH_KV.get(key)) ?? 0) + 1;
  await env.OAUTH_KV.put(key, String(n), { expirationTtl: 3700 });
  return n <= MAX_ATTEMPTS_PER_HOUR;
}

// The resource URL has to be absolute, so the provider is built on the first
// request, from PUBLIC_URL or the origin the Worker is served at.
const providers = new Map<string, OAuthProvider<Env>>();

function providerFor(origin: string): OAuthProvider<Env> {
  let p = providers.get(origin);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: "/mcp",
      apiHandler: apiHandler as any,
      defaultHandler: defaultHandler as any,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      clientRegistrationEndpoint: "/oauth/register",
      scopesSupported: ["psp"],
      resourceMetadata: {
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
        resource_name: "Hope AI · PSP progress",
      },
      accessTokenTTL: 60 * 60 * 24,
      refreshTokenTTL: 60 * 60 * 24 * 120,
    });
    providers.set(origin, p);
  }
  return p;
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = (env.PUBLIC_URL ?? new URL(request.url).origin).replace(/\/$/, "");
    return providerFor(origin).fetch(request, env, ctx);
  },
};
