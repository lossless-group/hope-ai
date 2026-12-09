---
title: "Momentum Board, Spike C: Captains' Broadcast"
lede: "Put the momentum where the class already is: a weekly card the captains post in the Stretch line, a bot that cheers with reactions and rarely speaks, and a private DM that turns 'I'm behind' into a short list."
summary: "Spike C for the Momentum Board spec. Telegram-native: no participant-facing website. Captains post a weekly 'momentum moment' image card; the bot reacts to every counted post, sends one 6-hour deadline nudge per Stretch and one evening catch-up roll per day; each participant gets their own catch-up list by tapping a deep link that opens a bot DM. A small captain console previews, edits, copies and downloads every post and holds the per-person accountability grid. Built on class_stretches, stretch_posts.completes and telegram_members; needs a /start branch, inline keyboards, reactions, a cron and a PNG renderer."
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
  - Spike
  - Stretches
  - Accountability
  - Telegram
  - Group-Coaching
status: Draft
type: Explorations
related:
  - "[[Momentum-Board-for-Class-Stretches]]"
  - "[[Telegram-Cohort-Bridge-for-Stretches-and-Accountability]]"
  - "[[ChoiceCenter-Model]]"
---

# Momentum Board, Spike C: Captains' Broadcast

Prototype: `prototypes/momentum-board/spike-c-captains-broadcast.html` (open
from disk). All numbers below come from the shared fictional fixture
(`fixture.json`, LV236, "today" is Tue Dec 8, 8:00 PM, Day 72 of 100).

## Pitch

The class lives in Telegram, so the Momentum Board should too. Participants
never get a URL. Once a week the accountability captains post an image card
in the Stretch line: the rising sun of 100 day-ticks, each tick as long as
that day's completions, with the week's count in the middle. Between cards
the bot stays mostly quiet. It reacts 🎉 to every post it counts, posts one
"6 hours left, 5 already in" nudge per Stretch, and one evening roll naming
who caught up that day. Every one of those posts carries the same link,
"📋 My catch-up list", which opens a private DM with the bot. That DM is the
only place anyone sees what they're missing. Behind it sits one small page
for the captains: preview, tweak, copy, download, and the per-person grid.

## The feeling we're designing for

You open the Stretch line and a picture tells you the class is moving. Your
post gets a 🎉 within a minute. When you're three behind, nobody in the
group knows, and one tap gives you a list short enough to finish this
weekend, with your name read out that evening for each catch-up. What we
avoid: a bot that talks more than the coaches, or a post that lets anyone
work out who's missing.

## The posts and DMs

Times are the class's own (UTC−8). Wording is rendered from the fixture.

**1. Reaction on every counted post (bot, live).** When the judge marks a
post `completes = 1`, the bot sets a 🎉 reaction on it (`setMessageReaction`).
On time or late, same reaction. It's silent, adds nothing to the stream, and
tells the poster they were counted.

**2. The weekly momentum moment (captain, weekly).** An image card (1080×1350,
4:5, so it renders large on phones) plus a caption under Telegram's
1,024-character photo-caption limit:

> 🌅 **The week in Stretches** · Dec 1 – Dec 8
> LV236, you posted **23 Stretches** this week, and **17 of you** moved.
> ✨ 13 on time · 🔁 10 catch-ups
> ⏰ **Now open: Enroll a Team Member**, due Thursday, 4:44 PM. 5 already in 🙌
> 📋 Behind on one? Every Stretch still counts. Your private list: t.me/hopeai_stretch_bot?start=catchup
> — Nia & Gus, your accountability captains 💛

Counts only, no names. A captain posts it from their own account, so it
reads as people, not a system. The console can also send it through the
bot, signed by the captains, which adds inline buttons (a person's post
can't have them).

**3. The six-hour nudge (bot, once per Stretch).** Sent at `due_at − 6h`, only
if at least 3 people are already in, with notifications on because the deadline matters:

> ⏳ **6 hours left: Enroll a Team Member**
> 5 of you are already in: Ana R., Jules B., Carla M., Nia J. and Sam C. 🙌
> Have an enrolling conversation about the program with someone new. Post what happened.
> Due Thursday, 4:44 PM. Post it here and I'll count it.
> [📖 What it asks] [📋 My catch-up list]

It names only people who did it. Past 8 names it becomes "Ana R., Jules B.
and 9 more". "📖 What it asks" answers with a popup only the tapper sees
(`answerCallbackQuery` with `show_alert`), so the group stays clean.

**4. The catch-up roll (bot, at most once a day, 9 PM, silent).** Sent with
`disable_notification`, only on days with a catch-up. From Sun Dec 6:

> 🔁 **Catch-ups today** 🎉
> • Quinn A.: Forgiveness Letter
> • Elena S.: Mirror Work
> • Jules B.: Random Act x3
> • Marco D.: Mirror Work
> Every Stretch still counts. Nice work, LV236!
> [📋 My catch-up list]

When a catch-up clears someone's last closed Stretch, the line becomes
"🌅 **Kai N. is all caught up!** Every Stretch so far, done." That's the
biggest cheer we give. Nobody in the fixture has earned it yet, so the
prototype lets you earn it as Kai.

**5. The private DM (bot, on `/start catchup`).** The deep link
`t.me/<bot>?start=catchup` opens the bot with a START button. Pressing it
sends `/start catchup`, and the bot answers from the sender's Telegram id:

> Hi Kai 👋 This list is just for you. Nobody else sees it.
> You've done **9 of 12** Stretches. 🌱
> ⏰ **Open now: Enroll a Team Member**, due Thursday, 4:44 PM (in 1 d 20 h). 5 classmates are in.
> 🔁 **Still worth doing** (a catch-up gets celebrated just like on time):
> • Stand in Your Stand
> • Gratitude Call
> Any of these counts until Day 100 (Tue Jan 5).
> [📖 Enroll a Team Member] [📖 Stand in Your Stand] [📖 Gratitude Call]
> [⏰ Remind me Sunday] [🔕 Pause] [🤔 I did one, it's not counted]

The bot edits this message (`editMessageText`) as posts land, so it stays
current without new messages. After a counted catch-up it sends one line:
"🎉 Counted: Gratitude Call. It's in tonight's roll. 1 to go." "Remind me
Sunday" schedules one DM; it never repeats on its own. "I did one" flags the
Stretch for the captains, because the judge can miss things.

## The captain console

One page, served by the Worker, for captains and coaches:

- **Compose.** Pick a post type (weekly card, six-hour nudge, catch-up roll,
  Stretch tally), then a week, Stretch or day. See it rendered as Telegram
  will show it, edit the text, watch the character count against the limit,
  then **Copy post** (in Telegram's typed markdown, `**bold**`, which the
  apps convert on send), **Download card** (PNG), or **Send via bot**.
- **Accountability grid.** Everyone, alphabetical (never ranked), by Stretch:
  ✨ on time, 🔁 caught up, open, or not yet. Pick a person for their list and
  a **personal note** a captain can copy into their own DM. Captains can
  message anyone; the bot can only message people who pressed Start.
- **Not yet in on Stretch N.** Captains only, for their judgement, never for posting.

## Momentum, defined

All computed from `completions` (`who`, `stretch_id`, `posted_at`,
`on_time`) and `stretches` (`due_at`, `announced_at`):

| Metric | Definition | Fixture value (week to Dec 8) |
|---|---|---|
| Posts this week | completions with `posted_at` in the last 7 days | 23 |
| People moving | distinct `who` among those | 17 of 22 |
| Catch-ups | those with `on_time = false` | 10 |
| On time | those with `on_time = true` | 13 |
| In on the open Stretch | completions of the Stretch whose `due_at` is still ahead | 5 (Stretch 12) |
| Day ticks | completions per class day, Day 1 = `class.day_one` | Day 72 of 100 |
| All caught up | no closed Stretch without a completion | 0 people |

Across the whole fixture, 104 of 160 completions (65%) are catch-ups. That
figure argues for this spike's emphasis: celebrate catch-ups, and the class
celebrates most of what it actually does. Class completion rate (155 of 242
closed slots) goes in the console only. As a headline it reads like a grade.

## Positions on the spec's open questions

- **Identity for non-members:** Telegram itself. The DM answers whoever
  pressed Start, keyed on `from.id` matched to `telegram_members.tg_user_id`.
  No Hope AI account, no signed links, no name picker, and nobody can open
  someone else's list.
- **Where it lives:** in Telegram, for participants. The web page is for
  captains and coaches only.
- **Make-up rules:** every Stretch can be made up until Day 100, and a
  catch-up counts the same. No soft windows; a deadline-after-the-deadline
  is just another thing to miss.
- **Naming:** first name and last initial, as Telegram already shows. Names
  appear in the moment (nudge, roll), and the weekly card has counts only. A
  `/quiet` DM command keeps you counted but unnamed.
- **Cadence:** reactions live, the nudge once per Stretch, the roll at most
  daily, the card weekly (default Sunday evening, after the weekly form).
  That caps the bot at about 1.5 group posts a day.

## Data and bot needs vs. what exists

Exists: `class_stretches` with `due_at`, `stretch_posts.completes` with
author and `tg_user_id`, `telegram_members` with roles, `stretch_scoreboard`
(including `format: "post"`), `say()` over `sendMessage`, a private-chat
`/start` handler (today only for link tokens), and weekly export import.

Needed, kept small:

1. A `/start catchup` branch in the private-chat handler (and plain `/start`).
2. `parse_mode: "HTML"` and `reply_markup` on `say()`; a `callback_query`
   handler (`answerCallbackQuery`, `editMessageText`).
3. `setMessageReaction` after a post is judged a completion.
4. A Workers Cron (every 15 min) for nudges and the roll, with a
   `bot_posts(kind, key)` table so each one goes out once.
5. `telegram_dm(tg_user_id, started_at, paused, quiet, remind_at)`.
6. A card renderer: the SVG template to PNG (resvg-wasm with embedded fonts),
   then `sendPhoto`.
7. The console route, signed in with Hope AI (captains are the few who
   need accounts).

In export-only groups (no bot), the console still works: captains copy the
posts and download the card, and DMs and reactions simply don't exist.

## Risks and how it could backfire

- **Shame by subtraction.** In a class of 22, "17 moved" plus a list of names
  tells you who didn't. So the weekly card never lists names, the nudge names
  only the people who are in, and `/quiet` exists. Captains can edit any post
  before it goes out.
- **Spam.** The cadence cap above, silent rolls, reactions instead of
  replies, and no message when there's nothing to celebrate. If captains
  report the bot is noisy, drop the roll to twice a week first.
- **A wrong DM.** If the judge misses a post, the DM tells you you're missing
  something you did. The "it's not counted" button routes that to captains,
  and the DM never says "missing", only "still worth doing".
- **Reach.** The bot reaches only those who pressed Start. Every post links
  there, but some people never will. Captains' copyable personal notes
  cover them.
- **Card fonts.** Images rendered in a browser lose the brand fonts; the
  server renderer has to embed them.

## Build estimate

About two weeks for one developer. Bot pieces (start branch, keyboards,
callbacks, reactions, cron, dedupe) take 4–5 days; the card renderer 2 days; the
console 3 days; tuning wording with real captains, 1–2 days. The smallest
useful slice ships in about a week: reactions, the DM list, and a console with
copy and download (no cron, no `sendPhoto`).
