// HTML: the landing page, sign-in (OAuth authorize), and the shell the
// dashboard renders into. Colors and type from splash/DESIGN.md ("dawn").
import { ICON_LINKS } from "./favicon";

export const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const CSS = `
:root{--cream:#fffaf2;--ink:#2a1f1a;--muted:#6b5a50;--apricot:#f28c5b;--apricot-deep:#c95a2c;--apricot-soft:#fbd2bb;--marigold:#f5b83d;--sky:#5aa6d6;--sky-deep:#2b6f9e;--rose:#e8708a;--line:#ead9c8;--card:#fff;
--stretch:#2b6f9e;--base:#8cc2e4;--miss:#c95a2c;--progress:#f5b83d}
@media (prefers-color-scheme:dark){:root{--cream:#0c0f24;--ink:#f4ece4;--muted:#b9aca2;--line:#2c3050;--card:#151a36;--apricot-soft:#5a3424;--stretch:#7fc0ea;--base:#3d6f92;--miss:#f28c5b}}
*{box-sizing:border-box}
body{margin:0;background:var(--cream);color:var(--ink);font:16px/1.55 Figtree,system-ui,-apple-system,sans-serif}
main{max-width:980px;margin:0 auto;padding:32px 20px 64px}
h1{font:italic 400 2.4rem/1.1 "Instrument Serif",Georgia,serif;margin:0 0 .3em}
h2{font:italic 400 1.6rem/1.2 "Instrument Serif",Georgia,serif;margin:1.6em 0 .5em}
h3{font-size:1rem;margin:1.2em 0 .4em}
p{margin:.5em 0}
a{color:var(--apricot-deep)}
code,.mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-size:.9em}
.lede{color:var(--muted);font-size:1.1rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:20px;margin:16px 0}
.copy{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.copy code{background:var(--apricot-soft);padding:8px 12px;border-radius:6px;word-break:break-all}
button,.btn{font:600 1rem Figtree,system-ui,sans-serif;background:var(--apricot-deep);color:#fff;border:0;border-radius:999px;padding:10px 22px;cursor:pointer;text-decoration:none;display:inline-block}
button.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
input{font:inherit;width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:6px;background:var(--cream);color:var(--ink);margin:4px 0 12px}
label{font-weight:600;font-size:.95rem}
.error{background:#fde6dc;color:#8a2f0c;border-radius:6px;padding:10px 12px}
.small{font-size:.88rem;color:var(--muted)}
ol li{margin:.3em 0}
.sun{display:block;margin:0 0 12px}
`;

const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700&family=Instrument+Serif:ital@0;1&family=JetBrains+Mono&display=swap" rel="stylesheet">`;

const SUN = `<svg class="sun" width="56" height="30" viewBox="0 0 56 30" aria-hidden="true"><path d="M8 28a20 20 0 0 1 40 0" fill="#f5b83d"/><path d="M2 28h52" stroke="#c95a2c" stroke-width="2.5" stroke-linecap="round"/></svg>`;

export function page(title: string, body: string, extraCss = ""): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">${ICON_LINKS}<title>${esc(title)}</title>${FONTS}<style>${CSS}${extraCss}</style></head><body><main>${body}</main></body></html>`;
}

export function html(body: string, init: ResponseInit & { headers?: HeadersInit } = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  headers.set("x-frame-options", "DENY");
  headers.set("content-security-policy", "frame-ancestors 'none'");
  headers.set("referrer-policy", "no-referrer");
  return new Response(body, { ...init, headers });
}

export function landingPage(connector: string, joinOpen: boolean): string {
  return page(
    "Hope AI · track your PSP from Claude or ChatGPT",
    `${SUN}<h1>Track your 100 days from the assistant you already use</h1>
<p class="lede">Hope AI is a connector for the ChoiceCenter Personal Strategic Plan. Say what you did today, and it keeps your log, scores your week against your base and stretch, and shows your progress. Your pair, power group and class see only what you choose to share.</p>
<div class="card"><h3>Your connector URL</h3><div class="copy"><code id="u">${esc(connector)}</code><button class="ghost" onclick="navigator.clipboard.writeText(document.getElementById('u').textContent);this.textContent='Copied'">Copy</button></div></div>
<h2>Add it to Claude</h2>
<ol><li>On claude.ai or the Claude desktop app, open <b>Settings → Connectors</b> and choose <b>Add custom connector</b>.</li>
<li>Name it <b>Hope AI</b> and paste the URL above. Save it, then press <b>Connect</b>.</li>
<li>Sign in with your personal access code${joinOpen ? ", or with the cohort join code and your name if it's your first time" : ""}.</li>
<li>Once it's connected on the web or desktop, it works in the Claude phone app too.</li></ol>
<h2>Add it to ChatGPT</h2>
<p>In ChatGPT, open <b>Settings → Apps &amp; Connectors</b>, turn on developer mode under <b>Advanced</b>, then <b>Create</b> a connector with the URL above and OAuth sign-in. Connector support varies by plan; if yours doesn't offer it, use the skill and files instead (see the <a href="https://lossless-group.github.io/hope-ai/">Hope AI site</a>).</p>
<h2>Then say</h2>
<ul><li>"Set up my PSP in Hope AI" (paste your plan)</li><li>"Log today: morning move yes, two chunks, no carbs"</li><li>"How's my week?" · "Show my progress" · "Am I on track for Day 30?"</li><li>"Help me with my Sunday form"</li><li>"Share my career goal with my power group"</li></ul>
<h2>Do you need this?</h2>
<p>Not to do the program. Most people keep their whole PSP in one chat with the <a href="https://lossless-group.github.io/hope-ai/">Hope AI skill</a>, with nothing stored anywhere else. The connector is for people who want to log from their phone without carrying files between chats, open a live dashboard, or share chosen goals with their pair, power group or class.</p>
<p class="small">If you connect, your plan, logs and Stretch responses are stored on a server Lossless runs on Cloudflare. Each goal starts visible only to you and your coach, and each Stretch response only to you. You can export everything ("export my data") or delete it all ("delete my data") at any time. No access code? Ask your program admin.</p>`,
  );
}

export interface SignInView {
  handle: string;
  clientName: string;
  clientDomain?: string | null;
  redirectHost: string;
  loopback: boolean;
  joinOpen: boolean;
  error?: string;
  name?: string;
  email?: string;
}

export function signInPage(v: SignInView): string {
  const who = v.clientDomain
    ? `<b>${esc(v.clientName)}</b> (published by <b>${esc(v.clientDomain)}</b>)`
    : `<b>${esc(v.clientName)}</b> (this app registered itself; its name isn't verified)`;
  const hidden = `<input type="hidden" name="handle" value="${esc(v.handle)}"><input type="hidden" name="client_name" value="${esc(v.clientName)}"><input type="hidden" name="client_domain" value="${esc(v.clientDomain ?? "")}"><input type="hidden" name="redirect_host" value="${esc(v.redirectHost)}"><input type="hidden" name="loopback" value="${v.loopback ? "1" : ""}">`;
  return page(
    "Sign in to Hope AI",
    `${SUN}<h1>Sign in to Hope AI</h1>
<p>${who} is asking to read and update your PSP: your plan, your logs, and what others have shared with you. Access will be sent to <b>${esc(v.redirectHost)}</b>.</p>
${v.loopback ? `<p class="error">This sends access to an app on your computer. Continue only if you just started connecting from it.</p>` : ""}
${v.error ? `<p class="error">${esc(v.error)}</p>` : ""}
<div class="card"><form method="post">${hidden}
<label for="code">Your personal access code</label>
<input id="code" name="code" autocomplete="one-time-code" placeholder="psp-xxxx-xxxx-xxxx" autofocus>
<button name="decision" value="approve">Allow and sign in</button> <button class="ghost" name="decision" value="deny">Cancel</button>
</form></div>
${
  v.joinOpen
    ? `<details class="card"${v.name || v.email ? " open" : ""}><summary><b>First time? Join with the cohort code</b></summary><form method="post">${hidden}
<p class="small">Use the code your program shared. You'll get your own access code for your other devices.</p>
<label for="join">Cohort join code</label><input id="join" name="join_code" autocomplete="off">
<label for="name">Your name</label><input id="name" name="name" value="${esc(v.name ?? "")}" autocomplete="name">
<label for="email">Email (optional, so the admin can reach you)</label><input id="email" name="email" type="email" value="${esc(v.email ?? "")}" autocomplete="email">
<button name="decision" value="approve">Create my account and sign in</button></form></details>`
    : ""
}
<p class="small">Each goal starts visible only to you and your coach. You can change that, or export everything, at any time.</p>`,
  );
}

export function newCodePage(name: string, code: string, continueTo: string): string {
  return page(
    "Your Hope AI access code",
    `${SUN}<h1>Welcome, ${esc(name)}</h1>
<p>Your account is ready. This is your personal access code. <b>Save it now</b> (a password manager or a note to yourself): you'll use it to connect on your phone or another computer, and it won't be shown again.</p>
<div class="card copy"><code id="c">${esc(code)}</code><button class="ghost" onclick="navigator.clipboard.writeText(document.getElementById('c').textContent);this.textContent='Copied'">Copy</button></div>
<p><a class="btn" href="${esc(continueTo)}">I've saved it, continue</a></p>
<p class="small">Lost it? Your program admin can issue a new one.</p>`,
  );
}

export function messagePage(title: string, text: string): string {
  return page(title, `${SUN}<h1>${esc(title)}</h1><p>${esc(text)}</p>`);
}
