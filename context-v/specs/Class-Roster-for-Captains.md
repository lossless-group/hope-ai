---
title: "Class Roster for Captains"
lede: "Everyone in the class on one page: who they are, who coaches them, who their buddy is, and who wears a captain's hat."
summary: "Spec for the class roster: every person in a cohort's Telegram group with their handle and three-part name, marked staff, coach or captain, and sorted into dyads and named power groups by coach. Staff and captains get admin access by default. Extends telegram_members and class_captains. Covers what the Telegram bot can and cannot see, blocking search and AI crawlers without breaking link previews, build order, and open questions."
publish: false
date_created: 2026-12-21
date_modified: 2026-12-21
date_authored_initial_draft: 2026-12-21
date_authored_current_draft: 2026-12-21
date_authored_final_draft:
date_first_published: 2026-12-21
authors:
  - Michael Staton
augmented_with:
  - Claude Code on Claude Opus 5.5
at_semantic_version: 0.0.1.0
site_uuid: 2b1714c9-0ba4-4d0f-afae-31282960faac
hex_code: a7w69e
tags:
  - Spec
  - Roster
  - Captains
  - Coaches
  - Power-Groups
  - Momentum-Board
status: Partially-Shipped
type: Specs
related:
  - "[[Momentum-Board-for-Class-Stretches]]"
  - "[[Telegram-Cohort-Bridge-for-Stretches-and-Accountability]]"
  - "[[Shared-PSP-Workspace-with-Circles-and-a-Native-Connector]]"
---

# Class Roster for Captains

## Why Care?

A class runs on relationships: a buddy, a coach, a power group, a few captains. Hope AI knows
almost none of them. It has a list of people who have posted in the Telegram group, and it used
to guess who was staff. In December 2026 that guess hid a participant from the Momentum Board
after they posted a helpful summary of an assignment.

The roster replaces guessing with one page the class's own leaders keep up to date.

## Where it fits

Hope AI has two feature sets, built in parallel:

- **Team Stretches:** the Momentum Board and its captain tools, in use by a class now. The
  roster is part of this one.
- **PSP development and tracking:** mostly guidance through the connector today. Tracking PSPs
  by dyad, power group and class is specced in
  [[Shared-PSP-Workspace-with-Circles-and-a-Native-Connector]] and not in use yet.

PSP tracking will need the same dyads, power groups and coaches, so it should read them from
this roster. Roster access doesn't open anyone's PSP: goals and saved responses keep the
visibility their owner chose.

## Who's who

| Word | Meaning |
|---|---|
| **Cohort** | The whole class. It has a name, such as "LV236" |
| **Participant** | Someone going through the program. The default for everyone |
| **Staff** | Someone running the program. Not counted for Stretches |
| **Coach** | A staff member who is assigned participants |
| **Dyad** | Two participants who are buddies, or three when the numbers are odd |
| **Power group** | All the participants assigned to one coach. The group picks its own name, so names differ in every cohort. The Momentum Board calls these "power teams" today |
| **Captain** | A role anyone can hold, participant or staff. One person can hold several |

Two rules follow from these definitions:

- Marking someone a coach makes them staff.
- Nobody is added to a power group directly. Assigning a participant to a coach does it.

The code calls a dyad a `pair`. The page says "dyad".

## Each person

| Field | Notes |
|---|---|
| `givenName` | |
| `calledAs` | What people actually call them |
| `surName` | |
| Telegram handle | Optional. Not everyone has one |
| Telegram name | As Telegram shows it. Kept for matching, never edited here |
| Participant or staff | Staff can also be a coach |
| Coach | Participants only |
| Dyad | Participants only. Two people, or three |
| Captain roles | Any number: enrollment, motivation, Stretch, accountability, or another |
| First and last seen | From their posts |

Everywhere else, the person appears as `calledAs` plus `surName`. If `calledAs` is empty, use
`givenName`. If all three are empty, use the Telegram name.

"Exclude" stays as a third choice beside participant and staff, for people who left.

## The page

`/m/<class>/roster`, built for a phone first.

- **Everyone**, searchable, one row each. Tap a row to edit it.
- **By power group:** each coach, the group's name, and its participants shown in dyads.
- **To sort:** people who are new, participants with no coach, and participants with no dyad.
- **Not counted:** staff and excluded people, always visible, so nobody goes missing quietly.
- **Add someone** by name or handle before they have posted.
- **Merge** two entries for the same person. This names both and asks first, because it can't
  be undone.

A `class_roster` tool gives Claude and ChatGPT the same list and the same edits.

## Getting everyone in

**A Telegram bot can't ask for a group's member list.** The Bot API returns a group's admins and
its member count, not its members. Today the roster holds only people who have posted. We fill
the gap four ways:

1. **Posts.** Already working. We also start saving the handle, which we currently drop.
2. **Joins and leaves.** If the bot is a group admin and asks for `chat_member` updates, it hears
   about each one from then on. It won't hear about people who joined earlier.
3. **Group admins.** One request gets their names and handles.
4. **By hand.** A captain adds or pastes in the rest. When that person first posts, we match them
   by handle, then by name.

The page compares the roster to Telegram's member count: "24 of 27 people". The count includes
bots, so we subtract our own.

## Access

This is a high-trust group, so access is loose on purpose.

- **Staff and captains see everything on the class's pages and can change it.** They get this by
  default when they're marked staff or captain, and lose it when the mark is removed.
- **The page opens from a link.** No password and no account. The only way in is a small link at
  the foot of the board; it isn't a tab. The first time you make a change it asks who you are,
  then remembers. That name is for the log, and nothing checks it.
- **Every change is logged:** who, when, and the old value. The log is there to undo mistakes.
- **In Claude and ChatGPT**, the same people get the class's captain tools. This needs their
  Hope AI account matched to their roster entry. No account is matched today, so the roster page
  shows the match and lets a captain set it.

Admin access covers the class. It does not cover other classes or other people's access codes.

## Keeping search engines and AI crawlers out

This applies to every page the connector serves, not only the roster.

| Today | Change |
|---|---|
| Pages carry a `noindex` tag, but not every response sends the matching header | Send `X-Robots-Tag: noindex, nofollow, noarchive` on every response |
| `robots.txt` has no rules for any crawler | Disallow known AI crawlers by name |
| Nothing stops a crawler that ignores the rules | Refuse known search and AI crawlers with a 403 |

- **Link previews must keep working.** Telegram, WhatsApp, iMessage and Slack fetch a page to
  draw its preview, so they stay allowed.
- **Search engines aren't blocked in `robots.txt`.** One that can't fetch a page never sees
  `noindex`, and can still list the bare address.
- No CAPTCHA and no login wall.

## What changes in the data

- `telegram_members` gains `username`, `given_name`, `called_as`, `sur_name`, `coach_id` and
  `dyad_id`. `display_name` stays, worked out from the three names, so every page and tool that
  reads it keeps working.
- `role` keeps its values. `coach` already means staff who coach.
- A new table holds each power group's name, keyed by coach. It replaces `power_team`, and the
  board's Summit view reads team names from it.
- Until every existing team has its coach set, the board keeps using `power_team`, so no team
  disappears from the Summit during the switch.
- A new table holds the change log.
- `class_captains` stays as it is.
- The cohort's name is already `circles.name`.
- `circles` can already hold pairs and power groups, but only for people with Hope AI accounts,
  and most of the class has none. The roster is the source, and circles are filled from it for
  anyone who has an account.

## Build order

1. **Names, handles and roles.** The page, the three names, staff, coach and captain marks, the
   change log, and adding people by hand.
2. **Crawler rules**, on every page.
3. **Dyads and power groups**, with group names.
4. **Access by role**, on the page and in the connector.
5. **Joins and leaves**, once the bot is a group admin.

## Done when

- Everyone in the Telegram group is on the roster, and the page's count matches Telegram's.
- A captain can set up a new cohort from a phone without asking for help.
- Every participant has a coach and a dyad, or shows under "To sort".
- A search or AI crawler gets nothing, and a link pasted in Telegram still shows its preview.
- Any change can be traced to a person and put back.

## Remaining work (as of 2026-12-21)

Shipped: steps 1 and 2 of the build order. That covers the page, names, handles, roles, captain
marks, the log with "Put back", adding by hand, merging, the `class_roster` tool, Telegram's head
count and admins, and the crawler rules. Power groups can be set on the page as a name on each
person.

Left:

- **Dyads, and coaches assigned to participants** (step 3), with each group's name kept on its coach.
- **Access by role in the connector** (step 4), including matching Hope AI accounts to roster entries.
- **Joins and leaves** (step 5). Today the page only notices that a known person has left.
