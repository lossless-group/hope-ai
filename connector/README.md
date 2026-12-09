# Hope AI connector

A remote MCP server that lets a ChoiceCenter cohort member keep their
Personal Strategic Plan from the assistant they already use: Claude (web,
desktop, phone) or ChatGPT. They say what they did; it logs the day, scores the
week against that week's base and stretch, and shows their progress. Their
coach, power group and team see only the goals they choose to share.

**Live:** `https://hope-ai.lossless-group.workers.dev/mcp` (landing page at the root).

It's Phases 1 and 2 of
[`context-v/specs/Shared-PSP-Workspace-with-Circles-and-a-Native-Connector.md`](../context-v/specs/Shared-PSP-Workspace-with-Circles-and-a-Native-Connector.md):
single player on a hosted store, plus identity, circles and per-goal
visibility. Discussion (posts, replies, reactions) is Phase 3 and not built.

## For members

1. In Claude: **Settings → Connectors → Add custom connector**, name it
   *Hope AI*, paste the URL above, then **Connect**. In ChatGPT: developer
   mode connectors, same URL, OAuth.
2. Sign in with your personal access code. First time, with no code yet: use
   the cohort join code and your name, and save the personal code it gives you
   (you'll need it on your phone or another computer).
3. Say *"Set up my PSP in Hope AI"* and paste your plan. Then *"Log today: …"*,
   *"How's my week?"*, *"Show my progress"*, *"Help me with my Sunday form"*.

The connector also offers four prompts: `check_in`, `sunday_review`,
`set_up_my_plan`, `show_my_progress`.

## How it's built

| Piece | What |
|---|---|
| Cloudflare Worker (`src/index.ts`) | Serves `/mcp` (MCP over Streamable HTTP, JSON responses), the sign-in page, the landing page, and dashboards at `/d/<signed link>` |
| OAuth (`@cloudflare/workers-oauth-provider`) | Dynamic client registration, PKCE, refresh tokens. A forwarded connector URL grants nothing on its own. Sign-in is a personal access code (only its SHA-256 is stored) or the cohort join code + a name. Code attempts are rate-limited per IP |
| D1 `hope-ai` (`migrations/`) | Members, circles, memberships, per-goal visibility, history (for undo and restarts), and each member's PSP stored **as the same YAML the PSP folder uses** (`tracker.yaml`, `log/week-NN.yaml`), so `export_my_data` hands back the folder unchanged |
| Rollups | `references/rendering/dashboard/tracker.ts`, **imported directly** (not copied), so the connector scores weeks and checkpoints exactly as the reference dashboard and mpstaton.com do |
| Skill | `scripts/bundle-skill.mjs` bundles `SKILL.md`, `references/*.md` and `templates/*` into the Worker at build time; `get_guide` serves them |

### Privacy, enforced in code

- Each goal has a level: `private`, `dyad` (default: member + coach),
  `power-group`, `team`. Circles have a reach (dyad 1, power group 2, team 3);
  a goal shows in a circle only if its level reaches that far
  (`canSee` in `src/store.ts`).
- `view_member` uses the closest circle two people share; `circle_progress`
  uses the circle being viewed, so a team listing never shows dyad-only goals.
- A member's reasons for a miss show to their dyad only. Daily notes are never
  shown to anyone else. "Last logged" shows only to their coach.
- Stretch responses start private, and are shared only at the level the
  member sets, through the same circle rules as goals. The Worker bundles
  Stretches from the last commit, never the working tree.
- Dashboard links are HMAC-signed and expire in 30 days; visibility is
  re-checked on every view, so narrowing a goal hides it on links already sent.

### Tools

Member: `whoami`, `get_guide`, `get_plan`, `set_plan`, `log_day`,
`log_readings`, `get_week`, `my_progress` (text, or `format: "data"` JSON for
drawing an artifact), `dashboard_link`, `set_visibility`, `my_circles`,
`circle_progress`, `view_member`, `undo`, `restart`, `export_my_data`.

Stretches: `list_stretches`, `get_stretch` (the assignment, verbatim, from
`stretches/` at the last commit), `save_stretch_response` (starts private),
`share_stretch_response` (private, dyad, power-group, team), and
`stretch_responses` (what others shared with you, optionally limited to one
circle's level).

Admin: `invite`, `members`, `reset_code`, `create_circle`, `add_to_circle`,
`remove_from_circle`.

## Operate it

```bash
pnpm install
pnpm test      # smoke test: every tool against a local D1, with privacy assertions
pnpm check     # typecheck
pnpm deploy    # bundles the skill, deploys the Worker

# first admin, or any member, without the invite tool (prints the code once)
node scripts/add-member.mjs "Full Name" [email] [--admin]

# load an existing PSP folder into an account
node scripts/import-folder.mjs <handle> <folder> [plan.md]

# secrets
wrangler secret put LINK_SECRET   # 32+ random chars: signs dashboard links
wrangler secret put JOIN_CODE     # optional: cohort self-signup; rotate or delete to close it
```

Setting circles up is conversational from an admin's Claude: *"Create the
team circle lv236 and add everyone"*, *"Make a dyad for Ana with Casey as
coach"*.

## Not yet

- Phase 3 discussion: posts, replies and reactions in a circle.
- A coach brief across all dyads in one call (today: `circle_progress` per dyad).
- Email magic-link sign-in instead of codes.
- mpstaton-site's `/psp/dashboard` reading from this store instead of committed YAML.
- Open questions in the spec (program consent norms, data retention, the Google Doc's role) still stand.
