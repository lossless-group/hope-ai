---
title: "Telegram Cohort Bridge for Stretches and Accountability"
lede: "The program runs its cohort on Telegram. A small bot in the class's group can take Stretch check-ins and roll call for the accountability captain, and, for members who chose the Hope AI connector, post only what they've shared with the team."
summary: "Proposal for connecting a ChoiceCenter class (e.g. LV236) to Hope AI through a Telegram bot served by the existing connector Worker. Phase A is an accountability roll call for Stretches that needs no Hope AI account. Phase B links Telegram users to connector accounts so they can log and share from the group. The bot runs in Telegram's privacy mode, so it never reads the group's conversation, only commands sent to it. Not yet scheduled; needs the class's group admin and accountability captain to agree."
publish: false
date_created: 2026-12-08
date_modified: 2026-12-08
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
  - Personal-Strategic-Plan
  - Telegram
  - Stretches
  - Accountability
  - MCP
status: In-Build
type: Specs
related:
  - "[[Shared-PSP-Workspace-with-Circles-and-a-Native-Connector]]"
  - "[[Progress-Dashboard-for-Flexible-PSP-Dataviz]]"
  - "[[personal-strategic-plan]]"
---

# Telegram Cohort Bridge for Stretches and Accountability

> **Update 2026-12-08: the direction changed, and the archive is built.** The
> class's stream buries content that matters, so the bot now **reads the
> group** (privacy mode off) and keeps a private, class-only **Stretch archive**:
> it classifies each message with Workers AI, keeps announcements, responses,
> check-ins and reflections, and drops everything else unstored. Each author can
> narrow, hide or delete their posts, and linked members can pull them into
> their private responses or post a response to the group. History comes from a
> Telegram Desktop export. The roll call (Phase A below) isn't built yet; the
> archive is the base it will read from. See `connector/README.md` → Telegram,
> and `references/ChoiceCenter-Model.md` for pairs, power groups, the class and
> captains. Still true: nothing touches a class's group until its admin adds the
> bot, and the bot announces itself when it joins.

## Why Care?

ChoiceCenter runs each class (named by location and number: **LV236** is a
Leadership class in Las Vegas, and its Stretch posts address "LV236") through
Telegram. Announcements, group talk, Stretches and accountability all happen
there: "did you do your Stretch? If so, post it." An accountability captain
keeps track of who has posted, by reading the thread.

Hope AI now has the pieces to help with that: the program's Stretches
(`stretches/`), private Stretch responses, circles with sharing levels, and a
hosted connector. What it doesn't have is a way into the place the class
already talks. Members won't move off Telegram, so meet them there, doing
as little as possible.

## What we'd build on

| Piece | Where | What it gives us |
|---|---|---|
| The connector Worker | `connector/` (`hope-ai.lossless-group.workers.dev`) | A place to receive Telegram webhooks, the D1 store, members and circles, and `canSee` |
| Circles | `circles` table, kind `team` | A class is a team circle (slug `lv236`), bound to one Telegram group |
| Stretches | `stretches/*.md`, bundled into the Worker | The assignment text, title, and due line for each Stretch |
| Stretch responses | `stretch_responses` | Private by default. Posting one to the group is a share at `team` level, done only when the member asks |

## The shape

### Telegram facts that shape the design

- **Only an admin can add a bot to a group** (or a member, if the group lets
  them). So the class's admin decides, and we ask before building Phase A.
- **Privacy mode is on by default.** In a group, a bot in privacy mode receives
  only commands (`/done`), replies to its own messages, and messages that
  mention it. It never sees the general conversation. **We keep it on.** The bot
  shouldn't read the class's thread, and doesn't need to.
- **A bot can't message someone first.** Private messages work only after a
  member opens the bot and presses Start. Linking uses a one-time deep link
  (`t.me/<bot>?start=<token>`).
- **Group messages aren't end-to-end encrypted**, and everything the bot posts
  goes through Telegram's servers. So the bot never posts anything a member
  hasn't chosen to share with the whole class.

### Phase A: Stretch roll call (no Hope AI account needed)

For the accountability captain, with no change to how members post.

- The captain (or the admin) adds the bot and runs `/class LV236` once. That
  binds the group to the class's team circle.
- When a Stretch goes out, the captain runs `/stretch enroll-your-juiciest-hero`.
  The bot posts the title and due time from `stretches/` and opens a roll call.
- Members who did it post as they do now (photo, answers, learnings), then send
  **`/done`**, or reply `/done` to their own post. The bot records only that they
  did it, and when. It doesn't keep their post.
- **`/rollcall`** posts the count and the names of those who've checked in.
  Whether it also lists who hasn't is the captain's call, set per class: some
  groups want the nudge, others find it shaming. The default is checked-in only.
- Before the deadline, the bot can post one reminder that the roll call closes
  at the due time.

What's stored: Telegram user id, display name, class, Stretch, a timestamp.
No message text.

### Phase B: Hope AI members in the group (opt-in)

For members who chose the connector. Nothing changes for anyone who didn't.

- **Link.** A member asks their assistant for `telegram_link` (a new connector
  tool) and gets a one-time `t.me/<bot>?start=<token>` link that ties their
  Telegram account to their Hope AI account. `/unlink` undoes it.
- **Check in with a reason.** `/done` from a linked member can also mark the
  Stretch done in Hope AI. Their response stays private unless they say
  `/share` (equivalent to `share_stretch_response` at `team`).
- **Weekly card, by choice.** On Sunday, a linked member can send `/week`. The
  bot posts their goals that are shared at `team` level, for this week: status
  only, never notes or reasons. This is the same view `circle_progress` gives a
  teammate.
- **Log from Telegram, privately.** In a private chat with the bot, a linked
  member can log the day the way they would in Claude ("morning move yes, two
  chunks"). Parsing free text needs a model call; a stricter command
  (`/log am-move yes chunks 2`) works without one. **Open question: is this
  worth having when Claude already does it?**

### What the bot never does

- Read the group's conversation (privacy mode stays on).
- Post anyone's plan, logs, notes, reasons or Stretch answers unless that member
  asked, in that moment, and the item is shared at `team` level.
- Message a member who hasn't started a chat with it.
- Keep copies of what members post in the group.

## Phasing

1. **Ask first.** The captain and the group's admin agree to a bot in the
   class's group, and choose what roll call shows.
2. **Phase A** in the connector Worker: webhook route, a bot token secret,
   `/class`, `/stretch`, `/done`, `/rollcall`, a `stretch_checkins` table.
   Test in a throwaway group before the real one.
3. **Phase B**: `telegram_link`, linked `/done` and `/share`, `/week`.
4. Private `/log`, only if members ask for it.

## Open questions

- **Will the group admin allow a bot?** Who is the admin: the captain, a coach,
  or ChoiceCenter staff? Does the program have a policy on bots in class groups?
- **Roll call: names of who hasn't checked in, or only who has?**
- **Is the class LV236?** The Stretch text addresses LV236 and mentions LV238
  as the next class, which fits. Confirm with the captain.
- **One bot for every class, or one per class?** One bot, many groups, each
  bound to its own team circle, is simpler to run. Each class's data stays
  inside its own circle either way.
- **Telegram itself.** Some members distrust it. The bot doesn't make that
  worse (privacy mode, nothing stored but check-ins), and it isn't a reason to
  move private data there. If the program ever moves off Telegram, the roll call
  is the only piece to port.
