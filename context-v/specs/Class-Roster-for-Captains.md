---
title: "Class Roster for Captains"
lede: "One page where captains say who's a participant, who's staff, and who wears which hat, so nobody vanishes from the board by accident."
summary: "Mini-spec for a roster page and matching connector tool. Captains, coaches and admins see everyone in a class and set role, captain hats, power team and displayed name. Builds on telegram_members and class_captains; the existing tools do these one at a time. Open questions on sign-in and on who can grant captain access."
publish: false
date_created: 2026-12-21
date_modified: 2026-12-21
date_authored_initial_draft: 2026-12-21
date_authored_current_draft: 2026-12-21
date_authored_final_draft:
authors:
  - Michael Staton
augmented_with:
  - Claude Code on Claude Opus 5.5
at_semantic_version: 0.0.0.1
site_uuid: 2b1714c9-0ba4-4d0f-afae-31282960faac
hex_code: a7w69e
tags:
  - Spec
  - Roster
  - Captains
  - Momentum-Board
status: Draft
type: Specs
related:
  - "[[Momentum-Board-for-Class-Stretches]]"
  - "[[Telegram-Cohort-Bridge-for-Stretches-and-Accountability]]"
---

# Class Roster for Captains

## Why Care?

The Momentum Board counts participants. Who counts as one used to be partly a guess: anyone who
announced a new Stretch was marked staff. In December 2026 a participant posted a short summary
of an assignment, the classifier read it as a new Stretch, and he disappeared from the board
until a captain noticed.

The automatic rule is gone. People now decide who is staff, and the next class needs an easy way
to do that on day one.

## What exists today

Captains, coaches and admins can already make each change by asking their assistant:

| Change | Tool |
|---|---|
| Participant, coach, staff or exclude | `set_roster_role` |
| Captain hats | `set_captain` |
| Power team | `set_power_team` |
| Correct a name, or merge two entries for one person | `fix_person` |

No tool or page lists everyone with all of these side by side, including the people who aren't
counted. That is why a wrong role is hard to spot.

## What we're building

**A roster page** for each class, with one row per person:

- displayed name, and the Telegram name if it differs
- role: participant, coach, staff or exclude
- captain hats, any number
- power team
- first and last seen

Captains can change role, hats, team and displayed name in the row.

**Not counted** is its own group on the page, always visible, so a missing participant is easy
to find.

**New here** lists people who joined the group's roster since a captain last reviewed it.
They count as participants until someone says otherwise. This is where new coaches and staff
get marked, and where a second account for the same person gets merged.

**A `class_roster` tool** returns the same list to Claude or ChatGPT.

## Rules

1. Only a person changes a role. The classifier never does.
2. Changing a role never deletes posts or completions. Changing it back restores the count.
3. Each change records who made it, when, and the old value. Today nothing does.
4. A merge asks for confirmation and names both entries, because it can't be undone.

## Open questions

1. **Sign-in.** The captains' page is an unlisted link with no sign-in. Is that enough for a
   page that can change the roster? Recommendation: no. Require the existing connector sign-in
   to make changes.
2. **Hats and access.** A captain hat on the board (`class_captains`) and permission to use the
   captain tools (`memberships.role`) are separate today. Giving someone a hat gives them no
   access. Should the roster set both? Recommendation: show both, and let only admins grant access.
3. **Before anyone posts.** The roster holds only people who have posted in the group. Should
   captains be able to paste in a class list first, and match people as they post?

## Done when

- A captain can set up a new class's staff, coaches, hats and teams from one page on a phone.
- Someone wrongly marked staff can be found and restored from that page.
- Every role change shows who made it.
