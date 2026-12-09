---
title: "Momentum Board Spike A: Rising Tide"
lede: "The class's Stretch momentum as one rising sun: every completion is a dot of light on the day it landed, catch-ups are the second wave, and the open Stretch glows where everyone is heading. Your own catch-up list opens from that picture."
summary: "Group-first concept for the Momentum Board. The brand's 100-tick sunrise becomes a live chart of the class: gold dots for on-time completions, blue for catch-ups, both equally bright. Three views from three links: a class page that names only who did things, a signed personal link with your own catch-up list, and a captain view with the ready-to-post weekly message, per-Stretch rosters, and a quiet-for-two-weeks list. Built on the existing D1 tables plus one optional column. Prototype: prototypes/momentum-board/spike-a-rising-tide.html."
publish: false
date_created: 2026-12-08
date_modified: 2026-12-08
authors:
  - Michael Staton
augmented_with:
  - Claude Code on Claude Opus 5.5
at_semantic_version: 0.0.0.1
tags:
  - Explorations
  - Stretches
  - Accountability
  - Dashboard
  - Telegram
  - Group-Coaching
status: Draft
type: Explorations
related:
  - "[[Momentum-Board-for-Class-Stretches]]"
  - "[[ChoiceCenter-Model]]"
---

# Momentum Board Spike A: Rising Tide

Prototype: `prototypes/momentum-board/spike-a-rising-tide.html` (open from disk;
fictional fixture embedded; tabs switch views; "Post it" simulates a completion
and you can watch it land in the class sun).

## Pitch

Open the link from Telegram and the first thing you see is the hope.ai sunrise,
but alive: each of the 100 day-ticks carries the Stretches the class finished
that day as dots of light, gold for on time and blue for catch-ups. The sun
holds one number, *160 Stretches done together*, and the headline says what
moved this week: "17 of you moved this week. 10 were catch-ups." The open
Stretch pulses on the arc a couple of days ahead of today, with the five people
already in it named underneath. A bar at the bottom says, only to you, "Kai, 3
Stretches are waiting for you. Every one still counts." Tap it and you get a
short list in the program's words, each with one button to post it.

## The feeling we're designing for

*The class is a sunrise, and I can still be part of it.* Seeing a lot of light
should pull you toward the sun, not make you look for your own dot. Three
choices carry that:

- **Light, not slots.** The picture shows only what happened. Nothing on the
  class page is an empty box with someone's name next to it. Gaps are just
  dark sky.
- **The second wave is as bright as the first.** Catch-ups are a different
  color, not a dimmer one, and the copy names them as a wave. In the fixture,
  65% of all completions are catch-ups (104 of 160), so the board can honestly
  say that catching up is how this class works.
- **A place to head toward.** The open Stretch is the only thing that pulses.
  The FOMO is "Ana, Jules, Carla, Nia and Sam are already in", never "you're
  behind".

## Screens

**1. The class (one shared link, posted in the Stretch line).**
- *The rising sun.* 100 ticks from Day 1 to Day 100; past days lit, today
  marked, future faint. Completions stack outward from the day they were
  posted. Numbered markers inside the arc show each Stretch's due day; the open
  one pulses. Dots from the last 48 hours twinkle. On first load the dots
  replay in posting order over about two seconds, so you watch the class rise.
- *Three momentum cards:* finished in the last 48 hours, catch-ups in the last
  7 days, people who posted this week.
- *Where everyone is heading:* the open Stretch, its ask verbatim, due text as
  announced, and faces of who's in.
- *Latest light:* the last eight completions, "Priya V. caught up on Mirror
  Work · 2d ago".
- *The wave, Stretch by Stretch:* a bar per Stretch (gold on time, blue
  catch-up) with "+N in the last 2 weeks" when catch-ups are still arriving.
  Tap to see who's in. Counts only, no list of who isn't.
- *Your bar* (only when opened from your personal link): how many are waiting
  for you.

**2. You (signed personal link).**
- Headline in your terms: "Kai, you've added 9 lights to the class."
- Twelve mini suns, one per Stretch: gold, blue, dashed (waiting), or ringed
  (open now). No percentage.
- *Your way back in:* the open Stretch first (it still lands on time), then
  catch-ups, newest first. Each card has the ask in the program's words, "counts
  until Day 100", social proof drawn from doers ("13 classmates did this, 9 of
  them as catch-ups"), and three actions: **Post it in the STRETCH LINE**
  (deep link to the group), **Plan it with my assistant** (copies a prompt for
  any assistant), **I already did this** (flags it to captains, who fix it with
  `fix_completion`).
- *Your record:* every Stretch you did, tagged on time or caught up, with
  equal weight.

**3. Captains (and coaches).**
- *This week's momentum moment:* a ready-to-paste Telegram post. It names who
  did the open Stretch and who caught up this week. It never names anyone who
  hasn't. One button copies it.
- *Who's in, by Stretch:* counts, the "In" names, and a "Not yet" list behind a
  lock note: for personal nudges, never for posting.
- *Quiet for two weeks:* participants with no completion in 14 days, with
  "Send their link" (the bot DMs their personal link with the captain's note).
- *The whole class grid:* 22 × 12, alphabetical on purpose, so it reads as a map
  rather than a ranking.
- *Week by week:* stacked bars per class week, plus the plain compliance numbers
  (64% of closed-Stretch slots done). Those numbers live here and nowhere else.

Coaches get the same view filtered to their power group. The fixture has no
groups, so the prototype skips the filter. The connector's circles already model
power groups.

## Momentum, defined

All computed from `stretch_posts` where `completes = 1`, deduplicated to the
**first completing post per (person, Stretch)**, with participants from
`telegram_members.role = 'participant'`. "Now" is page load.

| Metric | Definition | Fixture (Day 72) |
|---|---|---|
| Light | count of first completions | 160 |
| On time / catch-up | `posted_at <= due_at` / `>` | 56 / 104 |
| Day of class | `floor((t - day_one) / 1 day) + 1` | 72 of 100 |
| Ripples (48h) | completions with `now - posted_at <= 48h` | 6 |
| This week's wave | completions in the last 7 days; split by catch-up | 23, of which 10 catch-ups |
| Hands in the water | distinct participants with ≥1 completion in 7 days | 17 of 22 |
| Still rising | per Stretch, catch-ups in the last 14 days | e.g. Mirror Work +5 |
| Heading here | completions on the open Stretch, with names | 5 |
| Quiet | participants whose latest completion is >14 days old | 4 |
| Waiting for you | Stretches announced with no completion by you | Kai: 3 (2 catch-ups, 1 open) |
| Closed-slot rate (captains only) | completions on closed Stretches ÷ (participants × closed Stretches) | 155 / 242 = 64% |

The headline metric is **hands in the water**, people moving this week, because
it rewards anyone who did anything recently, late or not. A rolling completion
rate is the right number for captains, but on a class page it reads as a grade.

## Positions on the open questions

- **Identity for non-members.** Two links. The class page is one unlisted,
  signed class link that anyone in the group can open, and it is safe to share
  because it names only doers. The personal page is a **signed link per
  Telegram user** (HMAC of `chat_id` + `tg_user_id`, no login). The bot DMs it
  after `/start` or `/mine`, and captains can trigger it ("Send their link").
  We reject pick-your-name. It would let anyone see anyone's missing list,
  which breaks principle 3. Captains and coaches sign in through the existing
  Hope AI connector with the `captain` or `coach` role.
- **Where it lives.** A Worker-served page is the canonical surface. Telegram is
  the doorway: the weekly captain post carries the class link, and the bot
  sends personal links. No images for v1. A rendered sun card for the post is a
  nice v2.
- **Make-up rules.** Every Stretch can be made up until Day 100, and the board
  says so on every catch-up card. Practice Stretches like "5 AM Club" are made
  up by doing them in any week. If the program wants a Stretch closed early,
  an optional `makeup_until` column overrides the default.
- **Naming.** Names as Telegram shows them ("Ana R."), on doers only. A member
  can opt out of being named ("count me, don't name me") and then appears as
  "+1 other". Captain posts use first names, which is how the group already
  talks.
- **Cadence.** The page is live: recomputed on load from D1, so a post shows up
  as soon as the bot or the weekly import judges it. The ritual is weekly: a
  momentum moment the captains post Sunday evening, after the weekly form is
  in. The bot never auto-posts counts to the group.

## Data needs vs. what exists

Everything on all three screens comes from tables that already exist:
`class_stretches` (title, `announced_at`, `due_text`, `due_at`; the ask from
the announcement post or `stretches/`), `stretch_posts` (`completes`,
`posted_at`, `class_stretch_id`, `kind`, author), and `telegram_members`
(roster and role). New, kept minimal:

1. `class.day_one` (and `length_days`) on the class circle, if it isn't already
   stored. Required for the 100-tick arc.
2. `telegram_members.name_ok INTEGER NOT NULL DEFAULT 1`, the naming opt-out.
3. Optional `class_stretches.makeup_until TEXT`. Null means Day 100.
4. A signing secret (Worker env var) for class and personal links. No table.
5. One read endpoint, `GET /board/:class?sig=…[&who=…]`, returning the
   deduplicated completions. All the math runs in the page, as in the
   prototype.

The "I already did this" flag can reuse the existing correction path
(`fix_completion`), sent as a note to captains, so it needs no new table.

## Risks and how it could backfire

- **Your absence is visible to you.** Scanning the face rows for your own name
  and not finding it is a quiet kind of shame. Mitigations: the class page never
  lists names in bulk outside a tap; your bar always leads with what you've
  added; and the catch-up cards lead with how many classmates did it late.
- **A thin arc right after a new Stretch** can read as "the class is slowing".
  The open Stretch's pulse and "N already in" carry that moment, and we don't
  add trend arrows.
- **Judge errors land on the personal list.** If the AI misses someone's post,
  their list says they didn't do something they did. "I already did this" sits
  on every card, and captains see flags first.
- **The captain grid leaks.** It is the one shame-capable surface. It stays
  behind captain/coach auth, the copyable post is generated without any
  "not yet" names, and the lock note repeats the rule.
- **Performative posting.** Making light visible can reward quick "Done ✅"
  posts over real ones. The judge already requires evidence, and captains can
  correct.
- **Link forwarding.** A forwarded personal link exposes that one person's list.
  Make links rotate per class and revocable, and show only first-name context.

## Build estimate

About **5–6 working days** for one engineer, with the prototype's JS as the
starting point:

| Piece | Days |
|---|---|
| `/board` read endpoint, dedupe, link signing | 1 |
| Class page (sun SVG, cards, wave), ported from the prototype | 1.5 |
| Personal page + bot `/mine` DM + "send their link" | 1.5 |
| Captain view behind existing auth + weekly post generator | 1 |
| Migration (2 small columns + day_one), QA on a real export | 0.5–1 |

The biggest unknown is the AI judge's accuracy on real posts, not the board.
