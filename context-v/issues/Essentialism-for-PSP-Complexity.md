---
title: "Essentialism for PSP Complexity"
lede: "A thorough 100-day plan can be good work and still get abandoned. One number and one tiny habit per goal might not."
summary: "Issue for the PSP development and tracking track. A comprehensive PSP was well made and then dropped because it added pressure. Keeps the program's five goals but asks for one proxy outcome metric per goal, tiny habits scored as input progress, tracking by talking or tapping, goal classifications for class-level views, and member-chosen priorities that weight progress. Lists which existing docs would change. Read before changing the personal-strategic-plan skill, tracker.yaml or PSP tracking specs."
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
site_uuid: e93f65cf-06bf-4214-aae2-87dca43fa139
hex_code: btomyi
tags:
  - Issue
  - Personal-Strategic-Plan
  - Goal-Setting
  - Tiny-Habits
  - Progress-Tracking
status: Open
type: Issues
related:
  - "[[Shared-PSP-Workspace-with-Circles-and-a-Native-Connector]]"
  - "[[Progress-Dashboard-for-Flexible-PSP-Dataviz]]"
  - "[[Class-Roster-for-Captains]]"
---

# Essentialism for PSP Complexity

## The problem

Hope AI can help someone write a very thorough Personal Strategic Plan. The most thorough one so
far was good work, and its owner stopped using it.

The plan wasn't wrong. It was more pressure for someone who already puts plenty on themselves.
People like that focus on whatever is most urgent. When work heats up, health and balance go
first, and a long scorecard becomes one more thing to be behind on. They need the plan most when
they have the least room for it.

This is an extreme case. We don't know yet how common it is.

## What stays the same

The program's five goals:

- **Three personal goals**, chosen by the participant, of any type.
- **One creative goal.**
- **One relationship goal.** Its result is word-of-mouth enrollments. Reconnecting with someone,
  or deepening a relationship, counts as progress toward it but not as a result.

## What we want

### 1. One number per goal

Each goal gets one **proxy outcome metric**: a single number that stands in for everything
underneath it, like the key result in an OKR. Examples: weight, VO2 max, sleep efficiency,
number of third dates.

When someone lists many actions and measures, the agent coaches them toward the one that best
represents the rest.

### 2. Tiny habits count as progress

Each proxy metric has a few tiny habits attached. Doing them is **input progress**, and it shows
even when the number hasn't moved. Outcomes are often slow, and effort should be visible sooner.

### 3. Tracking takes almost no effort

Telling Claude or another agent what you did should be enough. When that isn't available, it
should be one tap on a button or a choice from a short list.

### 4. Goals are classified, not standardized

Everyone words their goals differently, and that's fine. A light classification behind the
scenes, such as body, income or relationships, would allow:

- progress added up across a class
- a sense of class momentum
- small groups of people working on similar things

### 5. People choose their priorities

Participants keep all five goals but say which matter most right now. Progress weighs those more
heavily, so a good week on the top priority still looks like a good week when other goals slip.

## What exists today

| Today | Gap |
|---|---|
| The five-goal shape is in the skill, the weekly form and `tracker.yaml` | None |
| `goal-pacing.md` already treats habits as leading indicators | Nothing limits how many a goal can have |
| `tracker.yaml` holds many habits and outcomes per goal | No field marks the one that matters most |
| `goal-pacing.md` warns against stacking too much across goals | It's advice in a document, not something the agent enforces |
| Members can log a day by talking to their assistant | No tap-to-log option |
| Each goal has a free-text `area` | No shared list, so goals can't be compared or grouped |
| Every goal carries the same weight | No priorities |

## Suggestions to test

These come from drafting this issue and haven't been decided.

- **Start small by default:** one metric and one to three tiny habits per goal. Someone can ask
  for more.
- **Keep a floor under the other goals.** Priorities alone could hide the balance problem: if
  work is the priority, health can vanish while progress looks great. Each goal could keep one
  tiny habit that stays visible whatever the weighting.
- **Let people change priorities at the Sunday session**, without it counting as failure.
- **Offer a lighter version to anyone who has gone quiet**, rather than showing what they missed.
- **Group people only by classification**, and only if they agree. Goals keep the visibility
  their owner chose.

## Questions

1. Who picks the classifications: a fixed list, or the agent, with the participant confirming?
2. How strong is the weighting? One top goal, or a ranking of all five?
3. How does a single metric per goal fit the weekly form the program requires?

## Resolved when

- Someone can go from five goals to five numbers and their tiny habits in one short conversation.
- A normal day takes under a minute to log.
- Someone who drops everything but their top priority for two weeks can come back without
  catching up on anything.
