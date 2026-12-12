# The ChoiceCenter model: classes, pairs, power groups, captains

How a ChoiceCenter Leadership class is organized and where it talks, so the
skill, the connector and any agent use the same words for the same people.
When something here disagrees with what a member says about their own class,
believe the member and fix this page.

## Classes

A **class** (also called a cohort) is one group going through the program
together. Classes are named by program, location and number: **LV236** is a
Leadership class in Las Vegas, and LV238 is a later one. The 100-day PSP runs
inside the class's program. A class has roughly twenty participants.

## The layers

From closest to widest. Each layer contains the one above it.

| Layer | Who | Program word | What it's for |
|---|---|---|---|
| **Self** | One participant | | Their own PSP, logs and Stretch answers |
| **Pair** | Two participants + one coach | "buddy" (the partner) | Day-to-day accountability. Partners check on each other; the coach sees both |
| **Power group** | One coach + 4–8 participants (two to four pairs) | Power Group | The coach's group: weekly results, Stretch debriefs, support |
| **Class** | Everyone in the class, coaches included | cohort, class, team | Announcements, Stretches, shared wins |
| **Captains** | Two participants, in a pair | Captains | Steward particular behaviors or outcomes for the whole class (for example, accountability: who has done this Stretch and posted it). *Not modeled in detail yet.* |

Notes:

- **A pair is three people, not two:** both participants and their coach. The
  program calls the partner a "buddy"; Hope AI says **pair** and **pair
  partner**.
- A coach serves one power group and is the coach in each pair inside it.
- Captains come in pairs, and a class can have several captain pairs, each
  stewarding something different. The kinds seen so far:

  | Kind | Stewards |
  |---|---|
  | **Enrollment** | enrollment |
  | **Motivation** | the class's motivation |
  | **Stretch** | Stretches: who has done each one and posted it |
  | **Accountability** | accountability |

  One person can hold more than one kind. What each kind sees beyond any
  other participant (their own views and dashboards) is still to come.

## Where the class talks

- **Telegram.** Each class has a Telegram group for announcements, Stretches,
  and accountability ("did you do your Stretch? If so, post it"). It's an
  ephemeral stream: posts that matter (a hero's answers, a breakthrough) get
  buried under chatter.
- **The weekly form**, a Google Form due Sunday afternoon. See `Weekly-Form.md`.
- **The shared PSP**, a Google Doc. See `template-anatomy.md`.
- **Coach calls**, including Stretch debriefs.

## Stretches

A **Stretch** is homework assigned to the whole class: an action to take before
a deadline (often an odd time, like 4:44 PM), usually followed by a post in the
class's Telegram group and a debrief with the coach. The assignment's wording
is the program's. See `stretches/` in the repo.

A participant's **response** to a Stretch (who they spoke with, what was said,
what they learned) is theirs and usually names other people. It is private
until they choose to share it.

Not to be confused with a goal's **stretch** target, the good-week number
beside its **base** (see `goal-pacing.md`).

## How Hope AI maps it

| ChoiceCenter | Hope AI connector |
|---|---|
| Participant | member |
| Pair | circle of kind `pair` (2 members + coach with role `coach`); visibility level `pair` |
| Power group | circle of kind `power-group`; visibility level `power-group` |
| Class | circle of kind `class` (slug like `lv236`); visibility level `class`; bound to the class's Telegram group |
| Captains | `class_captains` rows (class Telegram group, person, kind), from the connector's `set_captain`; shown with a captain's hat on the Momentum Board and in its "Meet the crew" roster. A Hope AI member can also hold role `captain` in the class circle, which lets them steward the count. Kinds share the board's views for now |
| Coach | a member with role `coach` in their pairs and their power group |

Visibility levels widen from `private` to `pair` to `power-group` to `class`,
and each includes the layers inside it. A participant's goals start at `pair`,
and their Stretch responses start at `private`.
