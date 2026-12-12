---
title: "Momentum Board for Class Stretches"
lede: "A celebratory board for each class that makes the group's Stretch momentum visible, gives everyone a little FOMO, and shows each participant exactly which Stretches they're missing and how to catch up."
summary: "Product spec for the Momentum Board: a class-wide, mobile-first view built on the Stretch completion counts (class_stretches, stretch_posts.completes, telegram_members). It leads with momentum, not compliance. Group views celebrate completions and catch-ups; only each participant sees their own missing list; captains get the accountability detail. Three PM spikes explore different concepts before we choose. Data comes from the Telegram Stretch line (bot or weekly export)."
publish: false
date_created: 2026-12-08
date_modified: 2026-12-11
date_authored_initial_draft: 2026-12-08
date_authored_current_draft: 2026-12-08
date_authored_final_draft:
authors:
  - Michael Staton
augmented_with:
  - Claude Code on Claude Opus 5.5
at_semantic_version: 0.0.0.2
tags:
  - Spec
  - Stretches
  - Accountability
  - Dashboard
  - Telegram
  - Group-Coaching
status: In-Build
type: Specs
related:
  - "[[Telegram-Cohort-Bridge-for-Stretches-and-Accountability]]"
  - "[[Shared-PSP-Workspace-with-Circles-and-a-Native-Connector]]"
  - "[[ChoiceCenter-Model]]"
---

# Momentum Board for Class Stretches

## Why Care?

Stretches come fast. A new one lands every few days, often with a deadline
like "Tuesday 4:44 PM", and most participants miss the window. Once someone
is two or three behind, the Telegram stream makes it worse: what they missed
is buried, they don't know what's still open, and falling further behind
feels easier than catching up. The accountability captains count completions
by hand and post the results as encouragement.

We want the opposite feeling: **the class is moving, and you can still get
on.** A board that celebrates the group's momentum, makes people want in (a
little FOMO), and turns "I'm behind" into a short, doable list.

## Who it's for

| Who | What they need | What they see |
|---|---|---|
| **Participant** (most of the class, mostly on phones, many not Hope AI users) | To feel the class's energy; to know exactly which Stretches they're missing and how to make each one up | The group's momentum, plus **their own** catch-up list |
| **Accountability captains** (a pair) | To count, and to post encouragement back to the class | Everything participants see, plus per-person detail and something ready to share in Telegram |
| **Coaches** | To see their power group's people at a glance, and who to reach out to | The captain view, filtered to their people |

## Principles

1. **Momentum over compliance.** Lead with what's happening: completions
   today, catch-ups this week, the wave of people finishing. The count of who
   hasn't is the captains' tool, not the headline.
2. **Late is not failure.** A catch-up is a win and is celebrated like one.
   On time can earn a small extra mark; it never makes a late completion look
   lesser.
3. **Your gaps are yours.** A participant's missing list is shown only to them
   (and to captains and their coach). The group view names who *did*
   something, never who didn't.
4. **FOMO, not shame.** "11 people did the Hero Stretch this weekend" pulls you
   in. "You're in the bottom five" pushes you out. No ranked leaderboards with a
   visible bottom.
5. **One tap to catch up.** Each missing Stretch shows what it asks, in the
   program's words, and how to make it up (post in the Stretch line, or tell
   your assistant).
6. **Phone first.** People open it from Telegram, so it has to work there.
7. **The program's voice.** Celebratory and warm, emoji welcome (the program's
   own posts are full of them), in the hope.ai brand (`splash/DESIGN.md`).

## What we have (data)

From the connector's D1 (`connector/migrations/0003`–`0005`, `connector/src/tools.ts` → `stretch_scoreboard`):

- `class_stretches`: id, title, announced_at, due_text, due_at, catalog slug,
  and the announcement post.
- `stretch_posts` with `completes = 1`: who (tg_user_id, author_name), when
  (posted_at), which Stretch (class_stretch_id), kind (response, checkin,
  reflection), the judge's note, media refs, and the text.
- `telegram_members`: the roster (name, role, first and last seen).
- On time versus late is posted_at compared with due_at.
- Stretch assignment text: the announcement post, and `stretches/` in the repo
  for the ones we've catalogued.

## Open product questions (the spikes should take a position)

- **Identity for non-members.** Most participants aren't Hope AI users. How
  does someone see *their own* catch-up list? Options: a personal link
  captains or the bot send (signed, per Telegram user); a bot DM after
  `/start`; a class link where you pick your name, trusting it the way the
  Telegram group already does.
- **Where it lives.** A page served by the Worker, cards the captains post in
  Telegram, a bot message, or a mix.
- **Make-up rules.** Can every Stretch be made up, and until when? Should the
  board show a soft window ("still worth doing until Day 60")?
- **What momentum means** in numbers: completions in the last 48 hours? A
  rolling class completion rate? A count of catch-ups? Time-to-complete
  curves?
- **How much to name.** Names on group celebrations, first names only, or
  counts only?
- **Cadence.** Live, or a weekly "momentum moment" the captains post?

## Non-goals (for now)

- Visual life stories of each person's journey (v4).
- Ranking people against each other.
- Anything from the OFFICIAL TEAM LINE or private messages.
- PSP goal tracking (that's the personal dashboard; this board is Stretches only).

## Success

- More late completions ("catch-ups") per week after the board launches.
- Captains spend minutes, not hours, on the weekly count, and post it.
- Participants who were 2+ behind complete at least one catch-up within a week
  of seeing their list.
- No one reports feeling shamed by it. Ask the captains.

## Spike plan

Three product managers each take a different angle and deliver a concept doc
and a clickable prototype with fictional data, in
`context-v/explorations/Momentum-Board-Spike-*.md` and
`prototypes/momentum-board/*.html`:

| Spike | Angle |
|---|---|
| **A: Rising Tide** | Group-first. The class's momentum as one living picture; the personal catch-up list opens from it |
| **B: Catch-Up Quest** | Person-first. Your path through the Stretches, with missed ones as open doors and a clear way back in; the group is the backdrop |
| **C: Captains' Broadcast** | Telegram-native. What the captains post and the bot sends, with a minimal page behind it |

We'll compare them on how well they meet the principles above, and how
buildable they are on the data we have, then pick one or combine them.

## Spike results and recommendation (2026-12-08)

All three spikes are in, each with a concept doc in `context-v/explorations/`
and a clickable prototype in `prototypes/momentum-board/`. The prototypes run
from disk, fit a phone, and use the same fictional class.

### Where all three agree (adopt these)

- **Every Stretch can be made up until Day 100, with no soft window.** A
  second deadline is just another thing to miss. The board says so on every
  catch-up.
- **No pick-your-name page.** It would let anyone open anyone's missing list.
  Each person sees their own list through something keyed to them.
- **Group views name only who did something**, as Telegram shows names, with a
  `/quiet` opt-out ("count me, don't name me").
- **The ritual is weekly:** a momentum post from the captains on Sunday, after
  the weekly form. The page itself is live.
- **Catch-ups are the majority.** In the fixture, 104 of 160 completions (65%)
  came after the deadline. Celebrating catch-ups means celebrating most of what
  the class does.

### Where they differ

| | A: Rising Tide | B: Catch-Up Quest | C: Captains' Broadcast |
|---|---|---|---|
| Leads with | The class's wave | Your open doors | Posts in the stream |
| Your list via | Signed personal link | Signed personal link | Bot DM after `/start` |
| Works with exports only (no bot) | Yes | Yes | Mostly no: reactions, nudges and DMs need the bot |
| Build | 5–6 days | 5–7 days | ~2 weeks (1-week slice) |
| Standout idea | The sunrise as class momentum: gold on time, equally bright blue for catch-ups, the open Stretch pulsing ahead | Quickest-first quest; "you'd be the 12th"; a streak that can always be mended | The weekly sun card with counts only; one nudge per Stretch naming who's in; 🎉 reactions |

### Recommendation: one board with two links, then Telegram on top

The bot may not be allowed in the Stretch line, and then the weekly export is
the only data source. So the core can't depend on the bot.

1. **v1: the board (A + B).** A Worker-served page in two views:
   - the **class view** from A (the sunrise wave, "17 of you moved this week",
     "where everyone is heading");
   - **You** from B (the quickest-first catch-up quest, open doors, the
     mendable streak, "the next train").

   A signed class link for the class view, and a signed personal link per
   Telegram user for You (HMAC of chat id and Telegram user id: no accounts,
   no table). Captains and coaches see the steward view behind their Hope AI
   sign-in.
2. **v1: the captains' kit (from C).** C's console as the steward view's
   "share" tab: the weekly sun card (counts only), copyable posts, and each
   person's personal link to send from the captains' own Telegram. This works
   with exports only.
3. **v2, if the bot is allowed:** C's in-stream layer. 🎉 reactions on
   counted posts, one "6 hours left, 9 already in" nudge per Stretch, the
   daily catch-up roll, and `/mine` sending each person their personal link
   by DM.

### New data, kept small

- `effort` per Stretch (B's quickest-first order). The judge estimates it from
  the announcement when it finds the Stretch, and stewards can correct it.
- `quiet` per roster member (the `/quiet` opt-out).
- `class.day_one` for the sunrise's Day N.

### Before building

- Run the real LV236 export through the importer, and check the found
  Stretches and the scoreboard against what the captains know. The judge's
  accuracy on real posts is the biggest unknown; the board is the easy part.
- Show the three prototypes to the accountability captains and ask which
  makes them want to post it.

## v1 built (2026-12-11)

Built from Rising Tide (Spike A), on the real class's archive:

- `connector/src/board.html` is the prototype's page, fed by `connector/src/board.ts`
  instead of the fixture. Links are `/m/<kind>.<chat>.<person>.<sig>`: `c` the class
  (names only doers, sends no roster), `p` one person (adds **You**), `s` captains and
  coaches (adds the roster, "not yet", each person's link, and flags).
- Participants get their link by DMing Tex `/mine`. Captains get the class and
  captains' links from the `momentum_board` tool, which also sets the class's Day 1.
- "Post it" tells you to post in the STRETCH LINE (a basic Telegram group has no
  deep link). "I already did this" files a flag the captains' view lists.
  "Copy their link" replaces the bot DM nudge.
- Not yet: the `/quiet` naming opt-out, B's quickest-first order, C's 🎉 reactions.

### Change: open class page with Catch Up (2026-12-11)

Michael's call, reversing "no pick-your-name": the class page is `/m/<class>`,
and its **Catch Up** tab lets anyone type their name and see their Stretches,
what's waiting, and their way back in (remembered on that phone; `#you=<name>`
opens it for someone). Anyone typing a name is taken to be that person. The
whole-class grid and everyone's "not yet" stay on the captains' page,
`/m/<class>/captains`: unlisted, not secured. Signed links (`/mine`) still work.
