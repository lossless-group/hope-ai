---
title: "Momentum Board, Spike B: Catch-Up Quest"
lede: "A person-first take on the Momentum Board: your path through the class's Stretches as a rising sun, missed Stretches as open doors, and a catch-up list that starts with the quickest way back in."
summary: "Spike B for the Momentum Board spec. Starts from the participant who is two to four Stretches behind and quietly giving up. Shows their path on the 100-day sunrise, orders their missed Stretches quickest-first, gives each one's ask in the program's words with two ways to make it up, and celebrates every catch-up with what it changed (rank, in-step count, mended streak). The class's momentum is the backdrop; captains get the who-hasn't detail, a ready-to-post Sunday message, and warm nudges. Needs one new catalog field (effort) and a signed per-person link; everything else is in D1 today."
publish: false
date_created: 2026-12-08
date_modified: 2026-12-08
authors:
  - Michael Staton
augmented_with:
  - Claude Code on Claude Opus 5.5
at_semantic_version: 0.0.0.1
tags:
  - Exploration
  - Stretches
  - Accountability
  - Dashboard
  - Spike
  - Telegram
status: Draft
type: Explorations
related:
  - "[[Momentum-Board-for-Class-Stretches]]"
  - "[[ChoiceCenter-Model]]"
  - "[[Telegram-Cohort-Bridge-for-Stretches-and-Accountability]]"
---

# Momentum Board, Spike B: Catch-Up Quest

Prototype: `prototypes/momentum-board/spike-b-catch-up-quest.html` (open it
from disk; fictional data from `fixture.json`).

## Pitch

Most people who fall behind on Stretches don't decide to quit. They miss two,
can't find what they missed in the Telegram stream, and the third one feels
pointless. Catch-Up Quest gives each participant a private link to their own
path: the 100-day sunrise from the hope.ai brand, with every Stretch placed on
the day it was due. Done ones are lit, missed ones are open doors, and the
current one is the next train leaving. Below it sits a short quest, ordered so
the first door takes fifteen minutes. Each door shows the program's ask and
two ways through it: post in the Stretch line, or tell your assistant. Making
one up is a small party: you're the 12th to do it, you're back in step with
six others, your streak goes from 3 to 11. The class's momentum is visible
behind all of it, so there's always a reason to get back on.

## The feeling we're designing for

Kai is three behind: two missed (Gratitude Call, Stand in Your Stand) and one
due Thursday. Kai opens the link expecting a scorecard and gets the opposite:
"Kai, the class is moving. There's room for you on it." The sun is mostly up,
because 9 of 11 are done. The two gaps glow softly instead of showing red.
The first card says "start here, about 15 minutes, one phone call."

We want relief first ("oh, it's only two, and one is quick"), then a pull
("eleven people did this one, ten of them late"), then a small win that's
worth telling someone about. Behind is a place you're in today, not a verdict
on you.

## Screens

**1. My path (the default).**
- *The sunrise.* 100 day-ticks on an arc, lit up to today (Day 72). The twelve
  Stretches sit on the arc at their due dates: marigold discs for done (a tiny
  dot for on time, nothing that makes late look lesser), dashed apricot rings
  that breathe for open doors, a sky ring for the open Stretch. The sun's
  height is your share of closed Stretches done, and it rises when you catch
  up. Every stone is tappable. It's one picture that says "mostly done" before
  any number does.
- *Three numbers:* Stretches done, doors still open, in a row.
- *Repairable streak.* Twelve pips, your current run highlighted, and the
  exact gain: "Make up Stand in Your Stand and it becomes 7; open every door
  and it's 11." A broken streak that can be mended is a motive. One that
  can't be mended is a reason to stop.
- *Your catch-up quest.* Missed Stretches, quickest first, each with its
  effort, how many in the class did it and how many of those caught up late,
  and "you'd be the 12th."
- *The next train.* The open Stretch, the deadline in the program's words
  ("Thursday, 4:44 PM"), time left, and the first names already aboard.
- *Every Stretch so far*, newest first, for scanning.

**2. The door (bottom sheet).** Opened from any stone or card. The ask, quoted
verbatim in the display serif; who announced it and when; "Still open until
Day 100"; then *how to make it up*: (1) do it, (2) post in the STRETCH LINE as
a reply to the announcement, with a starter line ("Catching up 🙌 Gratitude
Call: …") and a button that deep-links to the announcement, or (3) tell your
assistant, with a sentence to say. At the bottom: who's done it, first names
only, catch-ups marked 🙌. The prototype adds "Mark it made up" to stand in for
the bot counting the post.

**3. The celebration.** A sunrise with rays, then what changed, computed live:
your rank on that Stretch, how many others caught up on it, whether you're now
in step, your mended streak, and the line the class will see in the feed. One
button goes to the next door; the other says "Enough for today," because
stopping after one win is fine.

**4. The class (backdrop).** Stretch posts in the last 48 hours as the
headline, posts and catch-ups this week, how many people came back, a 14-day
"wave" bar chart, a feed of who just did what (🙌 for catch-ups, ⭐ for on
time, 🚂 for the open Stretch), a catch-up weekend banner, and each Stretch's
count, still climbing. It names only people who did something, and shows no
denominators.

**5. Captains.** The one view that names who hasn't. Class completion rate,
catch-ups, who came back; a Sunday momentum post ready to copy into Telegram
(names who did, never who didn't); a reach-out list split into **2–4 open
doors** ("a nudge usually works, start here") and **5+** ("a coach call, not a
nudge"), each with a copyable warm nudge that suggests their quickest door and
includes their link, plus a preview of their quest; and a per-Stretch drill-down
with names on both sides.

## Momentum, defined

All from the fixture's fields (`completions[].posted_at`, `on_time`,
`stretch_id`, `who`; `stretches[].due_at`; `today`):

| Metric | Definition | Fixture value |
|---|---|---|
| Last 48 h | completions with `today - posted_at ≤ 48h` | 6 |
| This week | completions in the last 7 days | 23 |
| Catch-ups this week | this week's completions with `on_time = false` | 10 |
| Back in motion | participants with ≥2 open doors as of 7 days ago who posted a catch-up this week | 7 |
| Class completion rate (captains) | completions on closed Stretches ÷ (participants × closed Stretches) | 64% |
| Open door (person) | closed Stretch (`due_at < today`) with no completion by that person | Kai: 2 |
| Streak (person) | consecutive done Stretches counting back from the latest closed one; late counts | Kai: 3 |
| In step | participants with ≤1 open door | 6 (Kai makes 7 after one catch-up) |
| Rank on a Stretch | position by `posted_at` among its completions | Kai would be 12th on Gratitude Call |
| Quest order | effort (days, then minutes) ascending; ties go to the Stretch more people did | Gratitude Call, then Stand in Your Stand |

"In step" is the key reframe. Nobody in the fixture has all eleven done, so
"in step" can't mean perfect. One open door or fewer is a bar Kai can clear
tonight.

## Positions on the open questions

- **Identity: a signed personal link, sent by the bot or a captain.** The quest
  needs to know who you are, and the "pick your name" option breaks principle
  3 because anyone could open anyone's open doors. The link is an HMAC of
  `chat_id` and `tg_user_id`, so it needs no account and no table. The bot
  DMs it after `/start`; for people who never start the bot, captains copy it
  from the reach-out list. A lost link can be re-sent; it reveals only
  Stretches, never responses.
- **Where it lives:** a page served by the Worker (phones, opened from
  Telegram). Telegram carries the pull: the captains' Sunday post and, for
  people who opted in, a bot DM. No Telegram mini-app for v1.
- **Make-up rules:** every Stretch stays open until Day 100, and the board says
  so on every door. No soft window. "Worth doing until Day 60" turns into a
  second deadline to miss. Captains can run a **catch-up weekend** that earns
  its own shout-out.
- **Naming:** first names in group views, and only for doing something. Full
  name plus initial in the feed, matching how they already appear in the group.
  A `/quiet` opt-out swaps your name for "someone." Counts everywhere else.
- **Cadence:** the page is live (as live as the data). Captains post a weekly
  momentum post Sunday afternoon, when the weekly form is due. The bot sends
  at most one DM a week, only to people who started it, and only to point at
  their quickest door.

## Data needs vs. what exists

Exists today: `class_stretches` (title, announced_at, due_text, due_at,
announcement_id), `stretch_posts` with `completes`, `class_stretch_id`,
`posted_at`, `kind`; `telegram_members`; `stretch_scoreboard`; `fix_completion`.
On time is `posted_at < due_at`. Everything in the table above is computable
from that.

New, kept small:

1. **`effort_minutes` and `effort_days` on `class_stretches`**, or in the
   `stretches/` catalog frontmatter, set by an admin or guessed by the model at
   announcement time. Without it, the quest falls back to "most people did it"
   order, which works but is worse.
2. **`quiet INTEGER DEFAULT 0` on `telegram_members`** for the naming opt-out.
3. **A signing secret** for quest links (no table).
4. **The announcement's Telegram message id** for the deep link. Check whether
   `stretch_posts` already keeps it; if not, add the column.
5. Optional: a `catch_up_weekends` date range on the class circle. A config
   value works too.

## Risks and how it could backfire

- **Shame by arithmetic.** "You'd be the 12th" is a nudge at 2 behind and a
  wound at 9 behind. Mitigation: past five open doors the quest shows only the
  first three doors, and captains route those people to a coach call rather
  than a link.
- **The celebration lags reality.** If the class relies on weekly exports and
  not the bot, a catch-up posted Monday shows up Sunday. The page has to say
  "counted at the next import," and the bot is the real fix.
- **Effort labels are guesses.** Calling the Hero call "45 minutes" belittles
  it. Keep the labels about shape ("one call," "five short chats"), not
  difficulty.
- **The judge misses a post.** Someone catches up and the door stays open.
  That turns the board against them. Captains need `fix_completion` within
  reach, and the door sheet should say "Posted it and it's not showing? Tell
  your captain."
- **Streaks invite gaming.** "Done ✅" with no content could count. That's the
  judge's job, and the class sees the posts anyway.
- **Leaked links.** A forwarded link shows one person's open doors. It's low
  stakes, but links should be revocable.

## Build estimate

About 5–7 days for one engineer on the existing Worker:

- Quest page (server-rendered HTML, no framework), sunrise SVG, sheets: 2 days
- Metrics queries over D1 plus effort and quiet columns: 1 day
- Signed links, bot `/start` DM, captain copy-link: 1 day
- Captains view, Sunday post, nudges: 1 day
- Deep links, catch-up weekend flag, polish, the cohort walk-through: 1–2 days

This prototype's JS ports almost directly; the computations are a few hundred
lines over the same fields.
