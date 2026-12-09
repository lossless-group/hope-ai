// MCP over Streamable HTTP, JSON responses only (no SSE): one JSON-RPC
// message or batch per POST. The caller is already signed in (OAuth); their
// member id arrives as ctx.props.

import { HANDLERS, TOOLS } from "./tools";
import { touch, type Env, type Member } from "./store";

const SERVER = { name: "hope-ai", title: "Hope AI · PSP progress", version: "0.1.0" };
const PROTOCOLS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export const INSTRUCTIONS = `hope-ai is the ChoiceCenter Personal Strategic Plan (PSP) toolkit: a member's 100-day plan, their daily and weekly logs, and their progress, kept for them and shared only as they choose with their pair (partner and coach), power group and class.

How to use it:
- Start with whoami: who they are, Day N and Week N, when the Sunday form is due, and whether their plan is set up. If it isn't, help them set it up: read get_guide "skill" first, then turn their PSP into tracker.yaml (get_guide "dashboard-guidelines") and save it with set_plan once they've confirmed the goals, habits, base and stretch.
- The program's rules are the product. Process habits (leading indicators) are scored weekly against that week's base and stretch; base is a win. Outcomes (lagging) are read weekly as a trend and scored only at Day 30, 60 and 90. A day nobody logged is "not logged", never a miss. Read get_guide "goal-pacing" before changing a plan's numbers.
- Logging: log_day with the member's own words turned into habit values. A logged day counts left-out habits as not done, so ask about each daily habit or say which ones you'll mark not done. Backfill by date. Ask for a reason on a miss; never invent one. Readings go in log_readings, usually at the Sunday session.
- Never invent a result or tick a box the member didn't confirm.
- Progress: my_progress for the summary (format "data" to draw a dashboard artifact; follow get_guide "dashboard-dataviz"), get_week for the detail, dashboard_link for a live page they can open on their phone or send to their coach. Answer "On track?" from the numbers; if it's No, say No, kindly.
- Sunday afternoon is the deadline for the program's weekly form (get_guide "weekly-form"). Draft the answers the logs support, ask for the rest, use the form's exact wording and option text, and never submit it for them.
- The class model (get_guide "choicecenter-model"): a pair is two participants and their coach; a power group is a coach and 4–8 participants; the class is everyone; captains come in pairs. The program says "buddy" for the pair partner; say "pair partner".
- Sharing: every goal defaults to "pair" (the member's partner and coach). set_visibility widens or narrows it per goal. Other people's data comes only through view_member and circle_progress, which show only what each person shared. Daily notes are never shown to anyone else. Other people's names the member mentions (loved ones, enrolling conversations) stay out of logs and notes unless the member asks.
- Stretches are the program's homework (list_stretches, get_stretch). A member's response (who they spoke with, what was said) is private data: save it with save_stretch_response, where it starts private, and share it only when they ask, with the permission of anyone they quote. Never write a response into the hope-ai repo or any public file.
- Members choose this connector; they don't need it. If one asks to leave, offer export_my_data, then delete_my_data once they confirm.
- Coming back is part of the program: if they've stopped logging, help them pick up from today (or restart from a new Day 1) without dwelling on the gap.
- Keep the member moving: end with one short line of two or three things they could say next, in their words.`;

const PROMPTS = [
  {
    name: "check_in",
    description: "Log today (or catch up on missed days) and see the week so far.",
    text: "Check in on my PSP: call whoami, then ask me what I did today for each daily habit (and anything weekly that happened), log it with log_day, and show me the week so far. If I've missed days, help me backfill them by date.",
  },
  {
    name: "sunday_review",
    description: "The Sunday session: outcome readings, the week's results, and the weekly form draft.",
    text: "It's my Sunday review. Call whoami and get_guide \"weekly-form\". Ask for this week's outcome readings and log them, show me my week with get_week, ask for reasons on any misses, then draft my weekly form answers from the data using the form's exact wording. Don't submit anything.",
  },
  {
    name: "set_up_my_plan",
    description: "Turn your PSP into a tracker so the connector can score it.",
    text: "Help me set up my PSP in the hope-ai connector. Read get_guide \"skill\" and get_guide \"dashboard-guidelines\", ask me for my plan (I can paste it), turn it into tracker.yaml, read the goals, habits, base and stretch back to me, and save it with set_plan when I say it's right.",
  },
  {
    name: "show_my_progress",
    description: "A dashboard of your 100 days so far.",
    text: "Show me my PSP progress: call my_progress with format \"data\", read get_guide \"dashboard-dataviz\", and draw it as a dashboard. Then give me my dashboard_link too.",
  },
];

function isAdminTool(name: string) {
  return TOOLS.find((t) => t.name === name)?.admin === true;
}

export async function handleMcp(request: Request, env: Env, member: Member): Promise<Response> {
  if (request.method === "GET") return new Response("This endpoint speaks MCP over POST.", { status: 405, headers: { allow: "POST, DELETE" } });
  if (request.method === "DELETE") return new Response(null, { status: 204 });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: { allow: "POST" } });

  let body: any;
  try {
    body = await request.json();
  } catch {
    return json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  await touch(env, member.id);
  const out = Array.isArray(body)
    ? (await Promise.all(body.map((m) => handle(m, env, member)))).filter(Boolean)
    : await handle(body, env, member);
  if (!out || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202 });
  return json(out);
}

function json(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { headers: { "content-type": "application/json" } });
}

export async function handle(msg: any, env: Env, member: Member): Promise<any | null> {
  const { id, method, params } = msg ?? {};
  const isNotification = id === undefined || id === null;
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

  try {
    switch (method) {
      case "initialize": {
        const requested = params?.protocolVersion;
        return reply({
          protocolVersion: PROTOCOLS.includes(requested) ? requested : PROTOCOLS[1],
          capabilities: { tools: {}, prompts: {} },
          serverInfo: SERVER,
          instructions: INSTRUCTIONS,
        });
      }
      case "ping":
        return reply({});
      case "tools/list":
        return reply({
          tools: TOOLS.filter((t) => !t.admin || member.role === "admin").map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            annotations: { readOnlyHint: !!t.readOnly, destructiveHint: false, openWorldHint: false },
          })),
        });
      case "tools/call": {
        const name = params?.name;
        const tool = HANDLERS[name];
        if (!tool || (isAdminTool(name) && member.role !== "admin")) return fail(-32602, `Unknown tool: ${name}`);
        try {
          const text = await tool(params?.arguments ?? {}, env, member);
          return reply({ content: [{ type: "text", text }] });
        } catch (err: any) {
          return reply({ content: [{ type: "text", text: `Error: ${err?.message ?? String(err)}` }], isError: true });
        }
      }
      case "prompts/list":
        return reply({ prompts: PROMPTS.map(({ text, ...p }) => p) });
      case "prompts/get": {
        const p = PROMPTS.find((x) => x.name === params?.name);
        if (!p) return fail(-32602, `Unknown prompt: ${params?.name}`);
        return reply({ description: p.description, messages: [{ role: "user", content: { type: "text", text: p.text } }] });
      }
      case "resources/list":
        return reply({ resources: [] });
      case "resources/templates/list":
        return reply({ resourceTemplates: [] });
      default:
        if (isNotification) return null;
        return fail(-32601, `Method not found: ${method}`);
    }
  } catch (err: any) {
    return isNotification ? null : fail(-32603, err?.message ?? String(err));
  }
}
