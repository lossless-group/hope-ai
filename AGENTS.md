# Agent instructions for `hope-ai`

> `CLAUDE.md` is a symlink to this file. Edit `AGENTS.md`; never replace the
> symlink with a copy.

`hope-ai` is a child of `ai-labs` (itself a child of `lossless-monorepo`). It is
the toolkit for the **ChoiceCenter Personal Strategic Plan (PSP)**, the 100-day
goal document a Leadership Legacy (LV) cohort works through together.

**Not an app.** It is an agent skill plus the templates, scripts, and
reference patterns that skill points at, and a `splash/` page whose job is to
get cohort members (mostly Claude desktop users, not developers) to hand
Claude the repo link or install the skill zip. Don't scaffold an app here
unless asked. The one exception, asked for: `connector/`, the hosted MCP
server that keeps a member's PSP and shows their progress from Claude or
ChatGPT.

## Layout

| Path | Role |
|---|---|
| `context-v/agent-skills/personal-strategic-plan/SKILL.md` | the skill; linked into `~/.claude/skills/` by the anchor's `sync-skills-symlinks.sh` |
| `templates/` | `psp-blank.md` (the program form) and `goal-block-scored.md` (the scored extension) |
| `scripts/build-psp.sh` | plan markdown → Google-Docs-pasteable HTML + .docx (needs `pandoc`, `python3`) |
| `references/` | goal pacing (the philosophy), dashboard guidelines, template anatomy, one finished example plan, the Astro rendering patterns |
| `scripts/package-skill.sh` | builds `personal-strategic-plan.zip` for Claude's Customize → Skills upload; the splash build runs it |
| `connector/` | the Hope AI connector: a Cloudflare Worker serving a remote MCP server (OAuth, D1) at `hope-ai.lossless-group.workers.dev/mcp`. Imports `references/rendering/dashboard/tracker.ts` directly and bundles the skill at build. See `connector/README.md` |
| `splash/` | GitHub Pages site (Astro), deployed on push to `main`; see `splash/README.md` and `splash/DESIGN.md` |
| `stretches/` | program homework ("Stretches"), one file per assignment, wording verbatim; not the goal-level `stretch` target |
| `changelog/` | ship log, per `changelog-conventions` |
| `context-v/specs/` | specs in progress; `Progress-Dashboard-for-Flexible-PSP-Dataviz.md` covers the dashboard, the PSP working folder, and the weekly form |

## Rules

- **Program wording is fixed.** Box labels, goal headers, and the closing
  sections are ChoiceCenter's and get pasted into a shared Google Doc. See
  `references/template-anatomy.md` before restructuring a template.
- **The scoring philosophy is the product.** Process goals (leading
  indicators) are scored weekly; outcomes (lagging) are paced to Day 30/60/90
  milestones and scored only there;
  habits are layered, never stacked. `references/goal-pacing.md` is the
  source of truth; the skill, templates, README, and splash copy restate it
  and must not drift from it.
- **Agent-agnostic.** Cohort members use Claude, other assistants, or none.
  Data formats and instructions must work for any agent or a person editing
  files by hand; never assume a daily check-in or a specific assistant.
- **The dashboard reference is copied from mpstaton-site.** When changing
  the rollup rules, change `references/dashboard-guidelines.md` and
  `references/rendering/dashboard/tracker.ts` together, and port the change
  back to the site (or note that it's pending).
- **This repo is public.** Never commit a member's filled-in plan, logs, or
  weekly form answers, and never commit identity details (phone, email,
  address, handles). The one example plan is already published on
  mpstaton-site and has its identity table stripped.
- **Other people's names are the most private data.** The weekly form asks
  for loved ones, enrolling conversations, a buddy's email, and team members.
  These go in the member's `private/` folder only: never in this repo, never
  in examples (use fictional people), never on a shared dashboard unless the
  member adds them. mpstaton-site is a public repo too.
- **One PSP folder per member.** Plan, `tracker.yaml`, `log/`, `weekly-form/`,
  and `private/` live together in a folder the member chooses (layout in the
  README). Ask for its location on first run; don't scatter files elsewhere.
- **Know which mode you're in and say so.** If you can write files, update
  the folder directly. In a Claude or ChatGPT Project, hand back the changed
  files at the end of each session to re-upload. In a single chat, tell the
  member plainly to stay in that chat, or download and re-attach their files
  to start a new one, and remind them each Sunday.
- **Sunday afternoon is the deadline.** The weekly form is due then, and it is
  what tracking is for. Draft what the log supports, ask for the rest, never
  invent a result or tick a box the member didn't confirm, and never submit
  the form for them. Form answers use the form's exact wording and option
  text (including its book list as written).
- **Honest answers over passing ones.** "On track?" and "Is your declaration
  10-15% of your goal?" are answered from the data. If the answer is No, say
  No. The open questions on that rule are in the dashboard spec.
- **The skill has to work inside the Claude app.** Its readers are usually
  non-technical cohort members. Paths in `SKILL.md` must resolve both from the
  repo root and from the zip's skill folder (`package-skill.sh` mirrors the
  layout), with raw GitHub URLs as the fallback.
- **After editing the skill, re-run the skills sync** so the link stays current:
  `bash /Users/mpstaton/code/lossless-monorepo/context-v/agent-skills/sync-skills-symlinks.sh`
- **Use the ChoiceCenter model's words** (`references/ChoiceCenter-Model.md`):
  pair (two participants and their coach; the program says "buddy"), power
  group, class, captains. Quote the program's own wording where it's quoted.
- **The class's Telegram archive is the class's.** The bot keeps Stretch posts
  only and drops all other messages unstored. Never copy archived posts into
  this repo or anywhere public, and never widen who can read them.
- **A Stretch is public; a response to it is private.** `stretches/` holds the
  program's assignments only. Responses name other people (a hero, what they
  said), so they go in the connector (`save_stretch_response`, private until
  shared) or the member's own `private/` folder, never in this repo, not even
  appended to the assignment file.
- **The connector holds members' real data.** Its D1 database is the one
  place filled-in plans and logs live outside a member's own folder. Never
  copy rows from it into this repo, a fixture, or a changelog; test against
  `references/rendering/dashboard/example/` (fictional) or a local D1.
- **Python: `uv`**, not plain `pip`, if a script ever grows dependencies.

## Branches and shipping

Same as the root `AGENTS.md`: when work is done, commit it, merge it, push, and bring
`development`, `main`, `master` (and any working branch) to the same commit. Bump parent
submodule pointers whenever a child moves, and sync the parents the same way.

