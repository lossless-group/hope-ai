# Hope AI connector

A remote MCP server that lets a ChoiceCenter cohort member keep their
Personal Strategic Plan from the assistant they already use: Claude (web,
desktop, phone) or ChatGPT. They say what they did; it logs the day, scores the
week against that week's base and stretch, and shows their progress. Their
pair (partner and coach), power group and class see only the goals they choose to share. If the class adds the Hope AI bot to its Telegram group, its Stretch posts are kept in a private class archive.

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

- The circles follow the ChoiceCenter model (`references/ChoiceCenter-Model.md`):
  a **pair** is two participants and their coach, a **power group** is a coach
  and 4–8 participants, the **class** is everyone, and **captains** come in
  pairs (they see what the class sees, for now). Old words still work as
  aliases: dyad/buddy → pair, team/cohort → class.
- Each goal has a level: `private`, `pair` (the default), `power-group`,
  `class`. Circles have a reach (pair 1, power group 2, class and captains 3);
  a goal shows in a circle only if its level reaches that far
  (`canSee` in `src/store.ts`).
- `view_member` uses the closest circle two people share; `circle_progress`
  uses the circle being viewed, so a class listing never shows pair-only goals.
- A member's reasons for a miss show to their pair only. Daily notes are never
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
`share_stretch_response` (private, pair, power-group, class), and
`stretch_responses` (what others shared with you, optionally limited to one
circle's level).

Telegram (the class archive): `link_telegram`, `class_archive`,
`my_stretch_posts`, `pull_stretch_post` (into the private response),
`post_stretch_response` (to the class group, only at class level),
`set_post_visibility`, `delete_stretch_post`. Admin: `telegram_setup`,
`telegram_groups`, `bind_telegram_group`, `refile_stretch_post`,
`classify_preview`.

Admin: `invite`, `members`, `reset_code`, `create_circle`, `add_to_circle`,
`remove_from_circle`.

## Colors and modes

Every page (the Momentum Board, sign-in, the personal dashboard) shares one theme, built to
the `theme-system` skill and matching `splash/DESIGN.md`:

- `src/theme.css` holds all the colors, in two tiers. `--color__apricot` is a named raw value
  that only this file reads; `--color-accent` is what the pages read. To change a color, point
  the second kind at a different one of the first.
- Three modes: light ("dawn"), dark ("the night before") and vibrant ("golden hour", which is
  dark-based). `src/mode.js` sets `data-mode` on `<html>` before the page paints: the mode
  someone picked with the toggle, or else their device's light or dark. Share cards are
  always dark.
- `scripts/bundle-skill.mjs` puts the theme into the pages. The tests fail if a page has a raw
  color, reads a named value directly, or a mode leaves a token out.
- Team colors are data (`src/board.ts`), so a team looks the same everywhere. Team names are
  mixed toward the text color to stay readable.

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
class circle lv236 and add everyone"*, *"Make a pair for Ana and Ben with Casey as
coach"*.

## Telegram: the class's Stretch archive

ChoiceCenter runs each class through Telegram groups (LV236 has a STRETCH LINE
for Stretches and an OFFICIAL TEAM LINE for announcements), where Stretch posts
get buried under chatter. **The bot ignores every group until an admin gives it
a purpose** (`bind_telegram_group`, or `/class lv236 stretches` in the group):

| Purpose | Example | What the bot does |
|---|---|---|
| `stretches` | LV236 STRETCH LINE | Reads the group and archives its Stretch posts for the class |
| `linked` | LV236 OFFICIAL TEAM LINE | Tied to the class; reads and keeps nothing |
| `none` (default) | any other group | Records only the group's id and title; reads nothing, says nothing |

In a `stretches` group, the bot (`src/telegram.ts`) reads each message, sorts each
message with Workers AI (Llama 3.3 70B, on Cloudflare like the rest), and
keeps only Stretch posts: **announcement**, **response**, **checkin**,
**reflection**. Everything else is dropped without being stored. A short
reply like "Done ✅" to an archived post is filed as a check-in without a
model call.

- The archive belongs to the class: only members of the class circle can read
  it (`class_archive`). Each post starts at `class`; its author can narrow it,
  hide it (`/hide` as a reply in the group), or delete it (`/forget`).
- Photos in an album, or a photo posted right after its text, attach to their
  post. A photo on its own is never archived.
- Linked members (`link_telegram`, a one-time `t.me/<bot>?start=` link) can
  pull their posts into their private Stretch response, or post their response
  to the group from the bot once it's shared at `class`.
- The bot posts a short notice when it joins, saying what it keeps and how to
  opt out.
- **Exports instead of (or before) the bot.** A bot only sees messages sent
  after it's enabled (while a group's purpose is "none" it drops everything
  unread, and Telegram never re-sends), and some groups won't allow one. Either
  way, export the group (⋮ → Export chat history; photos and videos off) and run
  `pnpm import-telegram <export folder> --chat <chat id>` in `connector/`
  (`--dry` previews it). JSON or HTML both work; the Mac app only offers HTML,
  which has Telegram ids only for people with a profile photo, so everyone else
  is imported under a name-keyed placeholder that their first live post takes
  over. It uses the
  same classifier and keeps only Stretch posts. Messages already imported are
  skipped, so exporting the whole group **weekly** and importing it again only
  processes what's new. The secret comes from `TELEGRAM_WEBHOOK_SECRET` or
  Doppler (`hope-ai`/`prd`, `HOPE_AI_TELEGRAM_WEBHOOK_SECRET`).

### Counting completions (for the accountability captains)

The point of reading the Stretch line is to count who did each Stretch. Each
post is judged in time order against the Stretches announced before it:

1. **Find the Stretches.** A post that assigns a new Stretch becomes a class
   Stretch (title, when announced, the deadline as written, and the deadline
   as a date). The model reads the wording; `src/due.ts` works out the date in
   the class's time zone, since the model's own date arithmetic was often hours
   or a day off. The same title posted again within a week is a re-post, not a
   new Stretch (its deadline is updated). Announcing doesn't change anyone's
   role: captains, coaches and admins mark staff with `set_roster_role`.
2. **Judge completions.** A post completes a Stretch when it shows its author
   did it: a report, a "Done ✅", or a reflection that makes clear they did it.
   Cheering someone else on doesn't count. The judge's one-line reason is
   kept beside the post. The judge sees every Stretch so far with the start of
   its wording, so a catch-up weeks later is filed where it belongs. A post that
   doesn't say which Stretch it's for is kept **unsorted** and counts toward
   none until a captain files it; the exception is a bare "Done ✅" while the
   newest Stretch is still due.
3. **Keep the roster.** Everyone who posts in the Stretch group, with when they
   were first and last seen. Only participants count toward "not completed".

`class_stretches` lists the Stretches with counts. Captains, coaches and admins
get `stretch_scoreboard`: one Stretch's completions (on time or late) and who
has none, or everyone's totals across Stretches. With `format: "post"` it gives
a short summary to share with the class (names who completed it; names who
hasn't only if asked). The model will sometimes be wrong, so stewards can
correct it with `fix_completion` (one post or several), `fix_class_stretch`
(rename, set the deadline, merge duplicates, delete) and `set_roster_role`.
`unsorted_stretch_posts` lists what's waiting to be filed, and
`add_class_stretch` adds a Stretch the bot missed or one given on a call.

In the Stretch group itself, a captain or coach can reply to an announcement
with `/stretch` to add it with its own wording and date, or with
`/stretch Title | Friday 10:44 PM` to set or correct the title and deadline.
Captains are whoever `set_captain` has named; they don't need a Hope AI account.
A forwarded announcement keeps the date it was first posted.

A failed model call is retried once. When a post of 400 characters or more is
dropped, the Worker logs its message id and length (never its text or author),
so a missed announcement leaves a trace. Make someone a captain with
`add_to_circle` and role `captain`.

### The roster page

`/m/<class>/roster` lists everyone in the Stretch group: Telegram handle, given
name, what they're called, surname, role, power group and captain roles. Anyone
with the address can change it, with no sign-in, so it's linked only from the
small print at the foot of the board. Each change asks who is making it, and goes
in `roster_log` with the old values. Edits and additions can be put back from the
page; merges can't. Someone who hasn't posted can be added by hand; their first
post is matched by handle, then by name. The name shown everywhere
(`display_name`) is called-as, or given name, plus surname.

A bot can't list a group's members. At most once an hour the page asks Telegram for
the head count, the admins, and the handles of people already on the roster. The
`class_roster` tool gives assistants the same list and edits.

### Crawlers

Every page and its headers say `noindex`. Known search and AI crawlers get a 403,
and link-preview bots (Telegram, WhatsApp, iMessage, Slack) get through. The lists
are in `src/crawlers.ts`.

### What captains can correct

Captains, coaches and admins can fix the class's data themselves:

- **Mark a Stretch done without a post:** the **Mark complete** buttons on
  `/m/<class>/captains`, or `confirm_stretches` from their assistant. It's kept
  as a record under the captain's name, not passed off as a post. The page asks for their
  access code once per device (a signed, HttpOnly cookie after that); a new
  access code signs old devices out.
- **A post filed wrongly:** `fix_completion`. Undo a confirmation the same way.
- **A wrong name, or one person listed twice:** `fix_person`. Two people who both
  post from real Telegram accounts can't be merged.

### Enrollments on the Summit

The Summit tab has two trails: **Stretches** (a lane per power team) and
**Enrollments** (one trail every team adds to, toward the class's shared goal).
The toggle shows once the class has power teams and a goal.

Captains, coaches and admins enter each team's running total with
`set_enrollments` (*"Care Bears are at 12, Legacy Team 25, Team WIT 9, from
today's spreadsheet"*). Tex doesn't read enrollments from the chat, and the
table holds team totals only, never who was enrolled. Every entry is kept in
`team_enrollments`; a team's latest by date is what shows, along with the date of
the oldest count on the page. Counts are stored by team name, so re-enter them
after renaming a team.

### Setting up a class

1. In Telegram, talk to **@BotFather**: `/newbot`, give it a name. Then
   `/setprivacy` → choose the bot → **Disable**, so it can read the group.
2. In `connector/`: `npx wrangler secret put TELEGRAM_BOT_TOKEN` and paste the
   token (never commit it). `TELEGRAM_WEBHOOK_SECRET` is already set.
3. From an admin's Claude: *"Run telegram_setup."* It registers the webhook
   and confirms privacy mode is off.
4. Create the class circle (*"create the class circle lv236"*), add the bot to
   the class's Stretch group (a group admin has to), then *"make that group
   LV236's Stretch group"* (`telegram_groups`, then `bind_telegram_group` with
   purpose `stretches`), or send `/class lv236 stretches` in the group from a
   linked admin account. The bot stays silent until then, and introduces itself
   when it's enabled.

## Not yet

- Phase 3 discussion: posts, replies and reactions in a circle.
- A coach brief across all their pairs in one call (today: `circle_progress` per pair).
- What captains can see beyond the class (they steward particular behaviors; not modeled yet).
- Archiving photos themselves (today the archive keeps Telegram file ids, and an export's file paths).
- Email magic-link sign-in instead of codes.
- mpstaton-site's `/psp/dashboard` reading from this store instead of committed YAML.
- Open questions in the spec (program consent norms, data retention, the Google Doc's role) still stand.
