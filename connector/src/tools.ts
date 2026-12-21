// The connector's tools. Each takes (args, env, caller) and returns text.

import { parse } from "yaml";
import {
  STATUS_LABEL,
  addDays,
  checkpoint,
  currentWeek,
  dayNumber,
  goalWeek,
  lengthDays,
  outcomeProgress,
  outcomeSeries,
  totalWeeks,
  weekOfDay,
  type Goal,
  type Tracker,
  type WeekLog,
} from "../../references/rendering/dashboard/tracker";
import { parseDue, zonedTime } from "./due";
import { GUIDES, STRETCHES } from "./skill.generated";
import {
  CIRCLE_KINDS,
  LEVELS,
  LEVEL_WHO,
  addToCircle,
  normalizeKind,
  normalizeLevel,
  allMembers,
  deleteMember,
  getResponse,
  responsesOf,
  saveResponse,
  setResponseLevel,
  canSee,
  circleBySlug,
  circleMembers,
  circlesOf,
  closeness,
  createCircle,
  createMember,
  dataset,
  getLogs,
  getPlan,
  getWeekLog,
  levelFor,
  memberByHandle,
  removeFromCircle,
  resetCode,
  restart,
  savePlanMd,
  saveTracker,
  saveWeekLog,
  setVisibility,
  undoLast,
  visibilityOf,
  weekYaml,
  type Dataset,
  type Env,
  type Level,
  type Member,
  CAPTAIN_KINDS,
  normalizeCaptainKind,
} from "./store";
import { clockLine, summaryView, today, weekView } from "./views";
import { signLink } from "./links";
import { addPerson, editPerson, guessName, mergePeople, rosterData, rosterRows, shownName, type PersonPatch } from "./roster";
import { boardLink, enrollmentsOf } from "./board";
import { catalogFor, bindGroup, botInfo, classify, linkToken, setupWebhook, tg, tgUserOf, type StretchPost } from "./telegram";

type Args = Record<string, any>;
type Handler = (args: Args, env: Env, me: Member) => Promise<string>;

export interface Tool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  admin?: boolean;
  readOnly?: boolean;
}

const obj = (properties: Record<string, unknown> = {}, required: string[] = []) => ({
  type: "object",
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

const NO_PLAN =
  "You don't have a plan in the connector yet. Set it up with set_plan: turn the member's PSP into tracker.yaml (get_guide topic \"dashboard-guidelines\" for the format, \"template:tracker.yaml\" for a blank) and, if they have it, the plan itself as markdown.";

async function mine(env: Env, me: Member): Promise<Dataset> {
  const d = await dataset(env, me);
  if (!d) throw new Error(NO_PLAN);
  return d;
}

// ---------------------------------------------------------------- validation

const CADENCES = ["daily", "weekly", "biweekly", "monthly"];
const MEASURES = ["check", "count", "minutes", "hours", "amount"];
const isDate = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);

export function validateTracker(t: any): string[] {
  const errs: string[] = [];
  if (!t || typeof t !== "object") return ["tracker.yaml must be a YAML mapping."];
  if (!t.person) errs.push("person: required (the member's name).");
  if (!isDate(String(t.day_one ?? ""))) errs.push("day_one: required, as YYYY-MM-DD (Day 1 of the 100 days).");
  if (t.timezone) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: t.timezone });
    } catch {
      errs.push(`timezone: "${t.timezone}" isn't an IANA time zone (e.g. America/Chicago).`);
    }
  }
  if (!Array.isArray(t.goals) || !t.goals.length) {
    errs.push("goals: required, a list of goals.");
    return errs;
  }
  const ids = new Set<string>();
  const seen = (id: string, where: string) => {
    if (ids.has(id)) errs.push(`${where}: id "${id}" is used twice; habit, outcome and goal ids must all be unique (logs are keyed by them).`);
    ids.add(id);
  };
  t.goals.forEach((g: any, i: number) => {
    const where = `goals[${i}]`;
    if (!g?.id) errs.push(`${where}.id: required.`);
    else seen(String(g.id), where);
    if (g?.number === undefined) errs.push(`${where}.number: required (1, 2, 3…).`);
    if (!g?.area) errs.push(`${where}.area: required (e.g. Body, Career).`);
    if (!g?.title) errs.push(`${where}.title: required.`);
    if (!Array.isArray(g?.process)) errs.push(`${where}.process: required, a list of habits (may be empty).`);
    (g?.process ?? []).forEach((h: any, j: number) => {
      const hw = `${where}.process[${j}]`;
      if (!h?.id) errs.push(`${hw}.id: required.`);
      else seen(String(h.id), hw);
      if (!h?.label) errs.push(`${hw}.label: required.`);
      if (!CADENCES.includes(h?.cadence)) errs.push(`${hw}.cadence: one of ${CADENCES.join(", ")}.`);
      if (!MEASURES.includes(h?.measure)) errs.push(`${hw}.measure: one of ${MEASURES.join(", ")}.`);
    });
    (g?.outcomes ?? []).forEach((o: any, j: number) => {
      const ow = `${where}.outcomes[${j}]`;
      if (!o?.id) errs.push(`${ow}.id: required.`);
      else seen(String(o.id), ow);
      if (!o?.label) errs.push(`${ow}.label: required.`);
    });
  });
  return errs;
}

function habitIndex(t: Tracker) {
  const habits = new Map<string, { measure: string; label: string; goal: Goal }>();
  const outcomes = new Map<string, { label: string; goal: Goal }>();
  for (const g of t.goals) {
    for (const h of g.process ?? []) habits.set(h.id, { measure: h.measure, label: h.label, goal: g });
    for (const o of g.outcomes ?? []) outcomes.set(o.id, { label: o.label, goal: g });
  }
  return { habits, outcomes };
}

/** "today", "yesterday", "2 days ago", a weekday name (the most recent one), or YYYY-MM-DD. */
export function resolveDate(t: Tracker, raw: unknown): string {
  const now = today(t);
  const s = String(raw ?? "today").trim().toLowerCase();
  if (!s || s === "today") return now;
  if (s === "yesterday") return addDays(now, -1);
  const ago = s.match(/^(\d+)\s+days?\s+ago$/);
  if (ago) return addDays(now, -Number(ago[1]));
  const days = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  const wd = days.findIndex((d) => s.length >= 3 && d.startsWith(s.slice(0, 3)));
  if (wd >= 0 && /^[a-z]+$/.test(s)) {
    const dow = new Date(`${now}T00:00:00Z`).getUTCDay();
    return addDays(now, -((dow - wd + 7) % 7));
  }
  if (isDate(s)) return s;
  throw new Error(`I couldn't read the date "${raw}". Use YYYY-MM-DD, "today", "yesterday", or a weekday name.`);
}

function weekForDate(t: Tracker, date: string): number {
  const day = dayNumber(t, date);
  if (day < 1) throw new Error(`${date} is before Day 1 (${t.day_one}).`);
  if (day > lengthDays(t)) throw new Error(`${date} is after the last day of the plan (Day ${lengthDays(t)}).`);
  if (date > today(t)) throw new Error(`${date} hasn't happened yet (today is ${today(t)}). Log days once they're done.`);
  return weekOfDay(t, day);
}

function coerce(measure: string, raw: unknown, id: string): boolean | number {
  if (measure === "check") {
    if (typeof raw === "boolean") return raw;
    if (typeof raw === "number") return raw > 0;
    if (typeof raw === "string") {
      if (/^(y|yes|true|done|1|✓)$/i.test(raw.trim())) return true;
      if (/^(n|no|false|not done|0|✗)$/i.test(raw.trim())) return false;
    }
    throw new Error(`${id} is a yes/no habit: send true or false.`);
  }
  const n = typeof raw === "string" ? Number(raw.trim()) : Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${id} needs a number (got ${JSON.stringify(raw)}).`);
  return n;
}

// ---------------------------------------------------------------- tool list

export const TOOLS: Tool[] = [
  {
    name: "whoami",
    description:
      "Who the signed-in member is, where they are in their 100 days (Day N, Week N, when the Sunday form is due), whether their plan is set up, and the circles they're in. Call this first in every conversation.",
    inputSchema: obj(),
    readOnly: true,
  },
  {
    name: "get_guide",
    description:
      'The program\'s instructions, served from the hope-ai repo. topic "skill" is the personal-strategic-plan skill (read it before drafting, scoring, checking in or filling the Sunday form). Others: goal-pacing, dashboard-guidelines, dashboard-dataviz, outcome-progress, weekly-cadence, weekly-form, template-anatomy, psp-folder-and-modes, example-plan, template:tracker.yaml, template:log-week.yaml, template:psp-blank.md, template:goal-block-scored.md.',
    inputSchema: obj({ topic: { type: "string", description: "Guide name; omit to list them." } }),
    readOnly: true,
  },
  {
    name: "get_plan",
    description: "The member's tracker.yaml (their plan as numbers: goals, habits with base and stretch, outcomes and milestones) and their plan as markdown, if saved.",
    inputSchema: obj(),
    readOnly: true,
  },
  {
    name: "set_plan",
    description:
      "Save the member's tracker.yaml and/or their plan markdown. Replaces the whole file; the previous version is kept (undo restores it). Validate with the member before saving: read back goals, habits, base and stretch. tracker.yaml format: get_guide topic \"dashboard-guidelines\".",
    inputSchema: obj({
      tracker_yaml: { type: "string", description: "The full tracker.yaml text." },
      plan_md: { type: "string", description: "The full plan as markdown (the program's PSP wording)." },
    }),
  },
  {
    name: "log_day",
    description:
      "Log what the member did on one day. entries maps habit ids to values: true/false for yes/no habits, numbers for counts, minutes, hours or amounts. Logging a day marks it as logged, so any habit left out counts as not done that day: ask about each daily habit, or log only what they told you and say which ones you left as not done. Backfill earlier days by date; never put one day's numbers under another. Weekly habits can be logged on the day they happened or as week totals. reasons (by habit or goal id) are the member's own context for a miss; ask for one, never invent it.",
    inputSchema: obj({
      date: { type: "string", description: 'YYYY-MM-DD, "today" (default), "yesterday", or a weekday name (the most recent one).' },
      entries: { type: "object", description: 'Habit id → value, e.g. {"am-move": true, "chunks": 3}.', additionalProperties: true },
      note: { type: "string", description: "Optional free text for the day, in the member's words." },
      totals: { type: "object", description: "Optional week totals for the week this date falls in (habit id → number). A total wins over summing the days.", additionalProperties: true },
      reasons: { type: "object", description: "Optional, for the week this date falls in: habit or goal id → the member's reason.", additionalProperties: true },
    }),
  },
  {
    name: "log_readings",
    description: "Log outcome readings (weight, income, words written…), usually once a week at the Sunday session. readings maps outcome ids to numbers. Readings are a trend, scored only at Day 30/60/90.",
    inputSchema: obj(
      {
        date: { type: "string", description: 'The day the reading was taken: YYYY-MM-DD, "today" (default) or "yesterday".' },
        readings: { type: "object", description: 'Outcome id → number, e.g. {"weight": 207.2}.', additionalProperties: true },
      },
      ["readings"],
    ),
  },
  {
    name: "get_week",
    description: "The detailed view of one program week: each habit's value against that week's base and stretch, day by day for daily habits, with status, reasons, notes and outcome readings. Also returns the week's log file.",
    inputSchema: obj({ week: { type: "number", description: "Program week; omit for the current week." } }),
    readOnly: true,
  },
  {
    name: "my_progress",
    description:
      'The member\'s summary: goals × weeks grid, this week so far, last week, outcome trends and the Day 30/60/90 checkpoints. format "data" returns the same numbers as JSON for drawing a dashboard artifact (follow get_guide "dashboard-dataviz"). Answer "On track?" from these numbers; if the answer is No, say No.',
    inputSchema: obj({ format: { type: "string", enum: ["text", "data"], description: 'Default "text".' } }),
    readOnly: true,
  },
  {
    name: "dashboard_link",
    description:
      "A private link to a live dashboard page (works on a phone, no sign-in) for the member's own progress, or for another member's goals they've shared with the caller. Valid for 30 days. Anyone with the link can view it, so share it only with people the member chooses.",
    inputSchema: obj({ handle: { type: "string", description: "Another member's handle; omit for your own dashboard." } }),
    readOnly: true,
  },
  {
    name: "set_visibility",
    description:
      'Who can see a goal: "private" (only you), "pair" (your pair partner and your coach; the default), "power-group" (your coach\'s power group), or "class" (the whole class). Wider levels include the narrower circles. goal_id "*" sets the default for every goal without its own setting. Raw daily notes are never shown to anyone else.',
    inputSchema: obj(
      {
        goal_id: { type: "string", description: 'A goal id from the tracker, or "*" for all goals.' },
        level: { type: "string", enum: LEVELS },
      },
      ["goal_id", "level"],
    ),
  },
  {
    name: "my_circles",
    description: "The member's circles (their pair: partner and coach; their power group; their class; captains), who's in each, and what each goal's visibility is.",
    inputSchema: obj(),
    readOnly: true,
  },
  {
    name: "circle_progress",
    description:
      "How everyone in one of the member's circles is doing this week and last, showing only the goals each person has shared at that circle's level. A coach also sees when each member of their pairs last logged.",
    inputSchema: obj({ circle: { type: "string", description: "Circle slug (from my_circles)." } }, ["circle"]),
    readOnly: true,
  },
  {
    name: "view_member",
    description: "Another member's summary, limited to the goals they've shared with a circle you're both in.",
    inputSchema: obj({ handle: { type: "string" } }, ["handle"]),
    readOnly: true,
  },
  {
    name: "undo",
    description: "Undo the member's most recent change (a log edit or a plan save).",
    inputSchema: obj(),
  },
  {
    name: "restart",
    description:
      "Start the 100 days again from a new Day 1, without erasing anything: the old cycle's logs are set aside in history. Coming back is part of the program, never a failure. Confirm with the member first.",
    inputSchema: obj({ day_one: { type: "string", description: "The new Day 1, YYYY-MM-DD (default today)." } }),
  },
  {
    name: "export_my_data",
    description: "Everything the member has stored, as the PSP folder's files (tracker.yaml, plan.md, log/week-NN.yaml), ready to save or take elsewhere.",
    inputSchema: obj(),
    readOnly: true,
  },
  {
    name: "list_stretches",
    description: "The program's Stretches (homework the cohort is assigned, like Enroll Your Juiciest Hero): title, when it was assigned and due, and whether the member has saved a response and who can see it.",
    inputSchema: obj(),
    readOnly: true,
  },
  {
    name: "get_stretch",
    description: "One Stretch's assignment, in the program's words (verbatim, emoji included), plus the member's saved response if any. Quote the program's questions exactly when helping them answer.",
    inputSchema: obj({ stretch: { type: "string", description: "The Stretch's slug from list_stretches." } }, ["stretch"]),
    readOnly: true,
  },
  {
    name: "save_stretch_response",
    description:
      "Save the member's response to a Stretch (markdown, in their words: who they spoke with, what was said, what they learned). Replaces the saved response; the previous version is kept (undo restores it). A new response is private: only the member sees it until they choose a level with share_stretch_response. Responses usually name other people and repeat what they said, so never move one into a shared place without the member asking, and remind them to share someone else's words only with that person's permission. Never put responses in the hope-ai repo or any public file.",
    inputSchema: obj(
      {
        stretch: { type: "string", description: "The Stretch's slug." },
        response_md: { type: "string", description: "The full response, as markdown." },
      },
      ["stretch", "response_md"],
    ),
  },
  {
    name: "share_stretch_response",
    description:
      'Who can see the member\'s response to a Stretch: "private" (default), "pair" (partner and coach), "power-group", or "class". Confirm with the member first, and that the people quoted in it agreed to have their words shared.',
    inputSchema: obj({ stretch: { type: "string" }, level: { type: "string", enum: LEVELS } }, ["stretch", "level"]),
  },
  {
    name: "stretch_responses",
    description: "Responses to a Stretch that other members have shared with you (through a circle you're both in), or, with circle, only those shared at that circle's level.",
    inputSchema: obj({ stretch: { type: "string" }, circle: { type: "string", description: "Optional circle slug." } }, ["stretch"]),
    readOnly: true,
  },
  {
    name: "delete_my_data",
    description:
      'Permanently delete the member\'s account and everything in it: plan, logs, Stretch responses, sharing settings and history. It can\'t be undone. Offer export_my_data first, and only call this after the member has said yes to deleting; pass confirm: "delete everything".',
    inputSchema: obj({ confirm: { type: "string", description: 'Must be exactly "delete everything".' } }, ["confirm"]),
  },
  {
    name: "class_stretches",
    description:
      "The Stretches the class has been given, as found in its Telegram Stretch group (from the announcement posts), with id, when announced, the deadline, and how many participants completed each.",
    inputSchema: obj({ circle: { type: "string", description: "Class slug; omit for the member's class." } }),
    readOnly: true,
  },
  {
    name: "stretch_scoreboard",
    description:
      'For accountability captains, coaches and admins: who completed each Stretch and who hasn\'t yet. With stretch_id: one Stretch: each completion with when it was posted (on time or late against the deadline) and its post, then the participants with no completion. Without: every participant\'s completions across all Stretches. format "post" gives a short summary for the captains to share with the class (counts and names of who completed; not who hasn\'t, unless include_missing).',
    inputSchema: obj({
      stretch_id: { type: "number" },
      circle: { type: "string" },
      format: { type: "string", enum: ["detail", "post"] },
      include_missing: { type: "boolean", description: 'For format "post": also name who hasn\'t completed it yet.' },
    }),
    readOnly: true,
  },
  {
    name: "fix_completion",
    description:
      "Captains/coaches/admins: correct the AI's judgment of one post, or several at once with post_ids: whether it completes a Stretch, and which one. unassign: true takes a post off the Stretch it was filed under without choosing another (it goes to unsorted_stretch_posts).",
    inputSchema: obj({
      post_id: { type: "number" },
      post_ids: { type: "array", items: { type: "number" }, description: "Several posts, all given the same correction." },
      completes: { type: "boolean" },
      stretch_id: { type: "number" },
      unassign: { type: "boolean" },
    }),
  },
  {
    name: "confirm_stretches",
    description:
      "Captains/coaches/admins: confirm or decline that someone did a Stretch, with or without a saved post: the 'I already did this' claims waiting on the captains' page, and anything else the captain knows was done. With nothing to confirm or decline, lists the waiting claims. A confirmation counts right away and is recorded under the captain's name. Confirm only what the captain says was done. If the person's post is in the archive but filed wrongly, use fix_completion on it instead. Use stretch_id from class_stretches: the number the board prints beside a Stretch can differ.",
    inputSchema: obj({
      confirm: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string", description: "As the board shows it." },
            stretch_id: { type: "number" },
            done_on: { type: "string", description: "YYYY-MM-DD, if known; decides whether it was on time. Default: when they claimed it, else now." },
            note: { type: "string", description: 'How the captain knows, e.g. "did it with Gabe". The class can read it in the archive.' },
          },
          required: ["name", "stretch_id"],
        },
      },
      decline: { type: "array", items: { type: "object", properties: { name: { type: "string" }, stretch_id: { type: "number" } }, required: ["name", "stretch_id"] }, description: "Clear these claims without counting them." },
      circle: { type: "string" },
    }),
  },
  {
    name: "fix_person",
    description:
      "Captains/coaches/admins: correct someone on the class roster: rename_to changes the name the board and tools show; merge_into combines two roster entries that are the same person (their posts, claims, captain roles and power team move over, under the second name). A merge can't be undone from here, so first tell the captain both names and get their yes.",
    inputSchema: obj({ name: { type: "string", description: "As the board shows it now." }, rename_to: { type: "string" }, merge_into: { type: "string", description: "The entry to keep, as the board shows it." }, circle: { type: "string" } }, ["name"]),
  },
  {
    name: "class_roster",
    description:
      "Captains/coaches/admins: everyone in the class's Telegram group, with their handle, role, power group and captain roles. With no arguments, lists them. Pass name (as listed) with the fields to change, or add: true for someone who hasn't posted yet. The board shows called_as (or given_name) plus sur_name. Every change is logged under the caller's name. Captain roles: set_captain. Two entries for one person: fix_person.",
    inputSchema: obj({
      name: { type: "string", description: "Who to change, as the list shows them." },
      add: { type: "boolean", description: "Add someone new instead." },
      given_name: { type: "string" },
      called_as: { type: "string", description: "What people actually call them, if it isn't their given name." },
      sur_name: { type: "string" },
      handle: { type: "string", description: "Telegram @handle." },
      role: { type: "string", enum: ["participant", "staff", "coach", "exclude"], description: "coach means staff who coach; exclude means no longer in the class." },
      power_group: { type: "string" },
      circle: { type: "string" },
    }),
  },
  {
    name: "unsorted_stretch_posts",
    description:
      "Captains/coaches/admins: posts that look like someone did a Stretch, but don't say which, so they count toward none yet. File them with fix_completion (stretch_id), or set completes: false if they aren't completions. Ask the captain where each belongs; don't guess.",
    inputSchema: obj({ circle: { type: "string" }, limit: { type: "number", description: "Default 40." } }),
    readOnly: true,
  },
  {
    name: "add_class_stretch",
    description:
      "Captains/coaches/admins: add a Stretch the bot missed, or one announced on a call or in another group. Get the title, the day it was announced and the deadline from the captain; never invent them. Check class_stretches first so it isn't added twice. Posts already in the archive aren't moved: file those with fix_completion.",
    inputSchema: obj(
      {
        title: { type: "string" },
        announced_at: { type: "string", description: "When it was given: YYYY-MM-DD (class time), or an ISO date-time with offset." },
        due_text: { type: "string", description: 'The deadline as announced, e.g. "Tuesday at 4:44 PM". The date is worked out from it.' },
        due_at: { type: "string", description: "The deadline as an ISO date-time with offset, if known exactly." },
        ask: { type: "string", description: "The assignment, word for word, shown on the Momentum Board." },
        circle: { type: "string" },
      },
      ["title", "announced_at"],
    ),
  },
  {
    name: "fix_class_stretch",
    description:
      "Captains/coaches/admins: correct a found Stretch: rename it, set its deadline (ISO date-time), merge it into another (when one Stretch was found twice), or delete it (when an announcement wasn't really a Stretch).",
    inputSchema: obj(
      {
        stretch_id: { type: "number" },
        title: { type: "string" },
        due_at: { type: "string" },
        merge_into: { type: "number" },
        delete: { type: "boolean" },
      },
      ["stretch_id"],
    ),
  },
  {
    name: "set_roster_role",
    description:
      'Captains/coaches/admins: who counts. Everyone who posts in the Stretch group is on the roster as a "participant" (counted for completion) until set to "coach", "staff", or "exclude". Nobody is marked staff automatically, even if they announce a Stretch: when a coach or staff member joins the group, set their role here.',
    inputSchema: obj(
      { name: { type: "string", description: "Their Telegram name as the scoreboard shows it." }, role: { type: "string", enum: ["participant", "coach", "staff", "exclude"] }, circle: { type: "string" } },
      ["name", "role"],
    ),
  },
  {
    name: "momentum_board",
    description:
      "Captains/coaches/admins: links to the class's Momentum Board (the class's Stretch momentum as a rising sun). Returns the class page (/m/<class>: the class's momentum, plus Catch Up, where anyone types their name to see their Stretches and what's waiting), the captains' page (/m/<class>/captains, unlisted: the whole-class grid, everyone's 'not yet', and 'I already did this' flags), and optionally one person's private link. Participants get their own by DMing the bot /mine. Also sets the class's Day 1 (YYYY-MM-DD) for the 100-day sun.",
    inputSchema: obj({
      circle: { type: "string" },
      name: { type: "string", description: "A participant's name as the scoreboard shows it, for their personal link." },
      day_one: { type: "string", description: "The class's Day 1, YYYY-MM-DD." },
      resolve_flags: { type: "boolean", description: "Clear every 'I already did this' flag without counting any. To answer them one by one, use confirm_stretches." },
    }),
  },
  {
    name: "set_captain",
    description:
      "Captains/coaches/admins: name a class's captains by kind (enrollment, motivation, stretch, accountability, or another kind). Captains come in pairs; one person can hold more than one kind. They get a captain's hat next to their name on the Momentum Board, and a roster. Set remove to take the role away. With no names, lists the captains.",
    inputSchema: obj({
      names: { type: "array", items: { type: "string" }, description: "Names as the board shows them." },
      kind: { type: "string", description: "enrollment | motivation | stretch | accountability | …" },
      remove: { type: "boolean" },
      circle: { type: "string" },
    }),
  },
  {
    name: "set_power_team",
    description:
      "Captains/coaches/admins: put participants on a power team for the Momentum Board's Summit view (each team's climb toward 100% of Stretches). Names as the board shows them; team is free text like \"Power Team 1\" (omit it to take people off their team).",
    inputSchema: obj(
      { names: { type: "array", items: { type: "string" } }, team: { type: "string" }, circle: { type: "string" } },
      ["names"],
    ),
  },
  {
    name: "set_enrollments",
    description:
      "Captains/coaches/admins: set each power team's enrollment total for the Summit's Enrollments view, where every team adds to one shared goal. Totals so far, not new ones since last time. Take them from the class's own count (a spreadsheet, a screenshot, or what the captain says); never estimate them from chat, and never record who was enrolled. Teams left out keep their last count. With no counts or goal, shows where things stand.",
    inputSchema: obj({
      counts: {
        type: "array",
        items: { type: "object", properties: { team: { type: "string", description: "Power team name as the board shows it." }, enrolled: { type: "number", description: "Total so far." } }, required: ["team", "enrolled"] },
      },
      goal: { type: "number", description: "The class's shared goal, e.g. 95." },
      as_of: { type: "string", description: "The date the count is from, YYYY-MM-DD. Default today." },
      note: { type: "string", description: 'Where it came from, shown on the board, e.g. "from the class spreadsheet".' },
      circle: { type: "string" },
    }),
  },
  {
    name: "link_telegram",
    description:
      "A one-time link (valid an hour) that ties the member's Telegram account to Hope AI. After they open it and press Start, their Stretch posts in the class group show up under their account (my_stretch_posts) and they can pull them into private responses.",
    inputSchema: obj(),
  },
  {
    name: "class_archive",
    description:
      "The class's Stretch archive from its Telegram group: assignments, responses, check-ins and reflections, so they don't get lost in the chat. Shows only posts the viewer may see (each author can narrow theirs). Filter by stretch, kind or author handle.",
    inputSchema: obj({
      circle: { type: "string", description: "Class circle slug; omit for the member's class." },
      stretch: { type: "string" },
      kind: { type: "string", enum: ["announcement", "response", "checkin", "reflection"] },
      author: { type: "string", description: "A member handle." },
      limit: { type: "number", description: "Default 30." },
    }),
    readOnly: true,
  },
  {
    name: "my_stretch_posts",
    description: "The member's own posts in the class archive (needs link_telegram), with each one's id and who can see it.",
    inputSchema: obj(),
    readOnly: true,
  },
  {
    name: "pull_stretch_post",
    description:
      "Copy one of the member's archived Telegram posts into their private Stretch response (added below what's there, or as the response if there is none). The response stays private until they share it.",
    inputSchema: obj({ post_id: { type: "number" }, stretch: { type: "string", description: "Which Stretch, if the post isn't already filed under one." } }, ["post_id"]),
  },
  {
    name: "post_stretch_response",
    description:
      "Post the member's saved Stretch response to their class's Telegram group, from the Hope AI bot, signed with their name. Only after the member asks, and confirms the people they quote agreed. The response must already be shared at class level (share_stretch_response).",
    inputSchema: obj({ stretch: { type: "string" } }, ["stretch"]),
  },
  {
    name: "set_post_visibility",
    description: 'Who can see one of the member\'s archived posts: "private", "pair", "power-group", or "class" (the default, matching who saw it in the group).',
    inputSchema: obj({ post_id: { type: "number" }, level: { type: "string", enum: LEVELS } }, ["post_id", "level"]),
  },
  {
    name: "delete_stretch_post",
    description: "Delete one of the member's own posts from the class archive (the Telegram message itself is untouched).",
    inputSchema: obj({ post_id: { type: "number" } }, ["post_id"]),
  },
  // ---- admin
  {
    name: "invite",
    description: "Admin: create an account for a cohort member and return their personal access code (shown once). Send it to them privately.",
    inputSchema: obj({ name: { type: "string" }, email: { type: "string" }, admin: { type: "boolean" } }, ["name"]),
    admin: true,
  },
  {
    name: "members",
    description: "Admin: everyone with an account, their handle, role and when they were last active.",
    inputSchema: obj(),
    admin: true,
    readOnly: true,
  },
  {
    name: "reset_code",
    description: "Admin: issue a member a new access code (the old one stops working for new sign-ins). Send it privately.",
    inputSchema: obj({ handle: { type: "string" } }, ["handle"]),
    admin: true,
  },
  {
    name: "create_circle",
    description:
      'Admin: create a circle. kind "pair" (two participants and their coach), "power-group" (a coach and 4–8 participants), "class" (everyone, slug like lv236), or "captains" (a captain pair). See get_guide "choicecenter-model".',
    inputSchema: obj(
      { slug: { type: "string" }, name: { type: "string" }, kind: { type: "string", enum: CIRCLE_KINDS } },
      ["slug", "name", "kind"],
    ),
    admin: true,
  },
  {
    name: "add_to_circle",
    description: "Admin: add a member to a circle, as member, coach, or (in a class) accountability captain.",
    inputSchema: obj({ circle: { type: "string" }, handle: { type: "string" }, role: { type: "string", enum: ["member", "coach", "captain"] } }, ["circle", "handle"]),
    admin: true,
  },
  {
    name: "remove_from_circle",
    description: "Admin: take a member out of a circle.",
    inputSchema: obj({ circle: { type: "string" }, handle: { type: "string" } }, ["circle", "handle"]),
    admin: true,
  },
  {
    name: "telegram_setup",
    description: "Admin: connect the Telegram bot (webhook, commands) and report whether it can read class groups.",
    inputSchema: obj(),
    admin: true,
  },
  {
    name: "telegram_groups",
    description: "Admin: the Telegram groups the bot is in, which class each is bound to, and how many Stretch posts each has archived.",
    inputSchema: obj(),
    admin: true,
    readOnly: true,
  },
  {
    name: "bind_telegram_group",
    description:
      'Admin: give a Telegram group (chat_id from telegram_groups) its purpose. "stretches": archive its Stretch posts for the class (e.g. LV236 STRETCH LINE). "linked": tie it to the class but read nothing (e.g. LV236 OFFICIAL TEAM LINE). "none": ignore it. Every group the bot is in is ignored until this is set.',
    inputSchema: obj(
      { chat_id: { type: "number" }, circle: { type: "string", description: "Class circle slug, e.g. lv236 (not needed for none)." }, purpose: { type: "string", enum: ["stretches", "linked", "none"] } },
      ["chat_id"],
    ),
    admin: true,
  },
  {
    name: "refile_stretch_post",
    description: "Admin: correct the classifier: file a post under a different Stretch or kind, or remove it from the archive (kind \"other\").",
    inputSchema: obj({ post_id: { type: "number" }, stretch: { type: "string" }, kind: { type: "string", enum: ["announcement", "response", "checkin", "reflection", "other"] } }, ["post_id"]),
    admin: true,
  },
  {
    name: "classify_preview",
    description: "Admin: show how the archive would classify a message, without storing anything.",
    inputSchema: obj({ text: { type: "string" }, has_photo: { type: "boolean" } }, ["text"]),
    admin: true,
    readOnly: true,
  },
];

// ---------------------------------------------------------------- handlers

export const HANDLERS: Record<string, Handler> = {
  async whoami(_a, env, me) {
    const plan = await getPlan(env, me.id);
    const circles = await circlesOf(env, me.id);
    const lines = [`Signed in as ${me.name} (@${me.handle})${me.role === "admin" ? ", admin" : ""}.`];
    if (plan.tracker) {
      lines.push(clockLine(plan.tracker));
      lines.push(`Plan: ${plan.tracker.goals.length} goals${plan.planMd ? ", plan text saved" : ", plan text not saved yet"}. Time zone ${plan.tracker.timezone ?? "UTC (set timezone: in tracker.yaml so 'today' is right)"}.`);
      const logs = await getLogs(env, me.id);
      const days = logs.flatMap((l) => Object.keys(l.log.days ?? {})).sort();
      lines.push(days.length ? `Last day logged: ${days[days.length - 1]}.` : "Nothing logged yet.");
    } else {
      lines.push(NO_PLAN);
    }
    lines.push(
      circles.length
        ? `Circles: ${circles.map((c) => `${c.name} (${c.kind}, ${c.slug}${c.role === "coach" ? ", you coach" : ""})`).join("; ")}.`
        : "Not in any circles yet (the admin adds pairs, power groups and the class).",
    );
    return lines.join("\n");
  },

  async get_guide(a) {
    const topic = String(a.topic ?? "").trim().toLowerCase().replace(/\.md$/, "");
    const key = Object.keys(GUIDES).find((k) => k.toLowerCase() === topic || k.toLowerCase() === `template:${topic}`);
    if (!key) return `Guides: ${Object.keys(GUIDES).join(", ")}.`;
    let text = GUIDES[key];
    if (key === "skill") {
      text =
        "NOTE: You are connected to the hope-ai connector. It is the member's PSP folder: plan → get_plan/set_plan, tracker.yaml → set_plan, log/ → log_day/log_readings/get_week, dashboard → my_progress/dashboard_link. Where the skill says to read or write files, use these tools instead.\n\n" +
        text;
    }
    return text;
  },

  async get_plan(_a, env, me) {
    const p = await getPlan(env, me.id);
    if (!p.trackerYaml && !p.planMd) return NO_PLAN;
    return [
      p.trackerYaml ? `tracker.yaml:\n\`\`\`yaml\n${p.trackerYaml}\`\`\`` : "No tracker.yaml yet.",
      p.planMd ? `plan.md:\n${p.planMd}` : "No plan markdown saved.",
    ].join("\n\n");
  },

  async set_plan(a, env, me) {
    if (!a.tracker_yaml && !a.plan_md) throw new Error("Send tracker_yaml, plan_md, or both.");
    const out: string[] = [];
    if (a.tracker_yaml) {
      let t: any;
      try {
        t = parse(String(a.tracker_yaml));
      } catch (e: any) {
        throw new Error(`tracker.yaml isn't valid YAML: ${e?.message}`);
      }
      const errs = validateTracker(t);
      if (errs.length) throw new Error(`tracker.yaml needs fixing:\n- ${errs.join("\n- ")}`);
      await saveTracker(env, me.id, String(a.tracker_yaml));
      const habits = t.goals.reduce((n: number, g: any) => n + (g.process?.length ?? 0), 0);
      out.push(`Saved tracker.yaml: ${t.goals.length} goals, ${habits} habits. ${clockLine(t)}`);
    }
    if (a.plan_md) {
      await savePlanMd(env, me.id, String(a.plan_md));
      out.push("Saved the plan text.");
    }
    return out.join("\n");
  },

  async log_day(a, env, me) {
    const d = await mine(env, me);
    const t = d.tracker;
    const date = resolveDate(t, a.date);
    const week = weekForDate(t, date);
    const { habits, outcomes } = habitIndex(t);
    const log: WeekLog = await getWeekLog(env, me.id, week);
    const entry: Record<string, unknown> = { ...(log.days?.[date] ?? {}) };

    const unknown: string[] = [];
    for (const [id, raw] of Object.entries(a.entries ?? {})) {
      const h = habits.get(id);
      if (!h) {
        unknown.push(id);
        continue;
      }
      entry[id] = coerce(h.measure, raw, id);
    }
    if (unknown.length) {
      const hint = unknown.some((u) => outcomes.has(u)) ? " (outcomes go in log_readings)" : "";
      throw new Error(`Unknown habit id(s): ${unknown.join(", ")}${hint}. This plan's habits: ${[...habits.keys()].join(", ")}. Nothing was saved.`);
    }
    if (a.note) entry.note = String(a.note);
    log.days = { ...(log.days ?? {}), [date]: entry };

    if (a.totals) {
      for (const [id, raw] of Object.entries(a.totals)) {
        if (!habits.has(id)) throw new Error(`Unknown habit id in totals: ${id}. Nothing was saved.`);
        const n = Number(raw);
        if (!Number.isFinite(n)) throw new Error(`totals.${id} needs a number.`);
        log.totals = { ...(log.totals ?? {}), [id]: n };
      }
    }
    if (a.reasons) {
      for (const [id, why] of Object.entries(a.reasons)) {
        if (!habits.has(id) && !t.goals.some((g) => g.id === id)) throw new Error(`Unknown habit or goal id in reasons: ${id}. Nothing was saved.`);
        log.reasons = { ...(log.reasons ?? {}), [id]: String(why) };
      }
    }
    await saveWeekLog(env, me.id, log);

    // Left-out daily habits count as not done on a logged day: say so.
    const daily = t.goals.flatMap((g) => g.process.filter((h) => h.cadence === "daily"));
    const notDone = daily.filter((h) => !(h.id in entry) || entry[h.id] === false || entry[h.id] === 0).map((h) => h.label);
    const fresh = (await dataset(env, me))!;
    const now = today(t);
    const touched = t.goals.filter((g) => g.process.some((h) => h.id in entry || h.id in (a.totals ?? {})));
    const lines = [`Logged ${date} (Day ${dayNumber(t, date)}, Week ${week}).`];
    if (notDone.length) lines.push(`Counted as not done that day: ${notDone.join(", ")}. If any of those happened, log them too.`);
    lines.push(`Week ${week} so far:`);
    for (const g of touched.length ? touched : t.goals) {
      const gw = goalWeek(fresh.tracker, fresh.idx, g, week, now);
      lines.push(`  Goal ${g.number} · ${g.area} → ${STATUS_LABEL[gw.status]}`);
      for (const hw of gw.habits) {
        const st = hw.complete ? STATUS_LABEL[hw.status] : hw.provisional ? `${STATUS_LABEL[hw.provisional].toLowerCase()} so far` : "in progress";
        lines.push(`    ${hw.habit.label}: ${hw.value} (base ${hw.base ?? "—"}, stretch ${hw.stretch ?? "—"}) · ${st}`);
      }
    }
    return lines.join("\n");
  },

  async log_readings(a, env, me) {
    const d = await mine(env, me);
    const t = d.tracker;
    const date = resolveDate(t, a.date);
    const week = weekForDate(t, date);
    const { outcomes, habits } = habitIndex(t);
    const values: Record<string, number> = {};
    for (const [id, raw] of Object.entries(a.readings ?? {})) {
      if (!outcomes.has(id)) {
        const hint = habits.has(id) ? " (that's a habit: use log_day)" : "";
        throw new Error(`Unknown outcome id: ${id}${hint}. This plan's outcomes: ${[...outcomes.keys()].join(", ") || "none"}. Nothing was saved.`);
      }
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`${id} needs a number.`);
      values[id] = n;
    }
    if (!Object.keys(values).length) throw new Error("Send at least one reading.");
    const log = await getWeekLog(env, me.id, week);
    const readings = [...(log.readings ?? [])];
    const i = readings.findIndex((r) => String(r.date) === date);
    if (i >= 0) readings[i] = { ...readings[i], ...values };
    else readings.push({ date, ...values });
    log.readings = readings;
    await saveWeekLog(env, me.id, log);
    const fresh = (await dataset(env, me))!;
    const lines = [`Logged readings for ${date} (Week ${week}).`];
    for (const id of Object.keys(values)) {
      const o = t.goals.flatMap((g) => g.outcomes ?? []).find((x) => x.id === id)!;
      const p = outcomeProgress(fresh.tracker, fresh.idx, o, today(t));
      const share = p.share === null ? "" : `, ${Math.round(p.share * 100)}% of the way to the Day ${p.goal?.day} goal`;
      lines.push(`  ${o.label}: ${values[id]}${o.unit ? " " + o.unit : ""}${share}.`);
    }
    return lines.join("\n");
  },

  async get_week(a, env, me) {
    const d = await mine(env, me);
    const week = a.week ? Number(a.week) : Math.max(currentWeek(d.tracker, today(d.tracker)), 1);
    const log = d.logs.find((l) => l.week === week);
    return `${weekView(d, week, { notes: true })}\n\nlog/week-${String(week).padStart(2, "0")}.yaml:\n\`\`\`yaml\n${log ? weekYaml(log) : `week: ${week}\n`}\`\`\``;
  },

  async my_progress(a, env, me) {
    const d = await mine(env, me);
    if (a.format === "data") return JSON.stringify(progressData(d, d.tracker.goals), null, 1);
    return summaryView(d);
  },

  async dashboard_link(a, env, me) {
    let owner = me;
    if (a.handle) {
      const other = await memberByHandle(env, String(a.handle));
      if (!other) throw new Error(`No member @${a.handle}.`);
      const visible = await visibleGoals(env, me, other);
      if (!visible?.goals.length) throw new Error(`${other.name} hasn't shared any goals with a circle you're both in.`);
      owner = other;
    } else {
      await mine(env, me);
    }
    const url = await signLink(env, owner.id, me.id);
    return `${owner.id === me.id ? "Your" : `${owner.name}'s`} dashboard (private link, valid 30 days; anyone with it can view, so share it only with people ${owner.id === me.id ? "you choose" : "they'd choose"}):\n${url}`;
  },

  async set_visibility(a, env, me) {
    const level = normalizeLevel(a.level);
    const goalId = String(a.goal_id);
    if (goalId !== "*") {
      const plan = await getPlan(env, me.id);
      if (!plan.tracker?.goals.some((g) => g.id === goalId)) {
        throw new Error(`No goal "${goalId}". Goal ids: ${plan.tracker?.goals.map((g) => g.id).join(", ") ?? "(no plan yet)"}, or "*" for all.`);
      }
    }
    await setVisibility(env, me.id, goalId, level);
    const who = LEVEL_WHO[level];
    return `${goalId === "*" ? "Default for your goals" : `Goal ${goalId}`}: ${level} (${who}).`;
  },

  async my_circles(_a, env, me) {
    const circles = await circlesOf(env, me.id);
    const plan = await getPlan(env, me.id);
    const vis = await visibilityOf(env, me.id);
    const lines: string[] = [];
    if (!circles.length) lines.push("You're not in any circles yet. The admin adds pairs, power groups and the class.");
    for (const c of circles) {
      const people = await circleMembers(env, c.id);
      lines.push(`${c.name} (${c.kind}, slug ${c.slug}): ${people.map((p) => `${p.name} @${p.handle}${p.circle_role === "coach" ? " (coach)" : ""}`).join(", ")}`);
    }
    if (plan.tracker) {
      lines.push("", "Who can see your goals:");
      for (const g of plan.tracker.goals) lines.push(`  Goal ${g.number} · ${g.area} (${g.id}): ${levelFor(vis, g.id)}`);
      lines.push("Change with set_visibility. Daily notes are never shared.");
    }
    return lines.join("\n");
  },

  async circle_progress(a, env, me) {
    const c = await circleBySlug(env, String(a.circle));
    if (!c) throw new Error(`No circle "${a.circle}". See my_circles.`);
    const mineCircles = await circlesOf(env, me.id);
    const myRole = mineCircles.find((x) => x.id === c.id)?.role;
    if (!myRole && me.role !== "admin") throw new Error(`You're not in ${c.name}.`);
    const people = await circleMembers(env, c.id);
    const lines = [`${c.name} (${c.kind}) · ${people.length} people`];
    for (const p of people) {
      if (p.id === me.id) continue;
      const seen = await visibleGoals(env, me, p, c.reach);
      const d = await dataset(env, p);
      const head = `\n${p.name} @${p.handle}${p.circle_role === "coach" ? " (coach)" : ""}`;
      if (!d) {
        lines.push(`${head}: no plan set up yet.`);
        continue;
      }
      const now = today(d.tracker);
      const w = currentWeek(d.tracker, now);
      const shown = seen?.goals ?? [];
      lines.push(`${head}: ${clockLine(d.tracker, now).split(". The weekly")[0]}.`);
      if (seen?.coach) {
        const days = [...d.idx.days.keys()].sort();
        lines.push(`  Last logged: ${days.length ? days[days.length - 1] : "never"} (you see this as their coach; it's not shown to the group).`);
      }
      if (!shown.length) {
        lines.push("  Hasn't shared any goals at this level.");
        continue;
      }
      for (const g of shown) {
        const cur = w >= 1 ? goalWeek(d.tracker, d.idx, g, w, now) : null;
        const prev = w > 1 ? goalWeek(d.tracker, d.idx, g, w - 1, now) : null;
        lines.push(
          `  Goal ${g.number} · ${g.area}: ${g.title} · this week ${cur ? STATUS_LABEL[cur.status] : "—"}${prev ? ` · last week ${STATUS_LABEL[prev.status]}${prev.partlyLogged && prev.status !== "unlogged" ? " (partly logged)" : ""}` : ""}`,
        );
      }
    }
    return lines.join("\n");
  },

  async view_member(a, env, me) {
    const other = await memberByHandle(env, String(a.handle));
    if (!other) throw new Error(`No member @${a.handle}.`);
    if (other.id === me.id) return HANDLERS.my_progress({}, env, me);
    const seen = await visibleGoals(env, me, other);
    if (!seen) return `You and ${other.name} aren't in a circle together.`;
    const d = await dataset(env, other);
    if (!d) return `${other.name} hasn't set up their plan yet.`;
    if (!seen.goals.length) return `${other.name} hasn't shared any goals with a circle you're both in.`;
    // Reasons are the member's own context: shown to their pair, not wider.
    return summaryView(d, { goals: seen.goals, reasons: seen.reach <= 1, title: `${other.name}'s PSP (the goals they've shared with you)` });
  },

  async undo(_a, env, me) {
    return undoLast(env, me.id);
  },

  async restart(a, env, me) {
    const plan = await getPlan(env, me.id);
    if (!plan.tracker) throw new Error(NO_PLAN);
    const dayOne = a.day_one ? String(a.day_one) : today(plan.tracker);
    if (!isDate(dayOne)) throw new Error("day_one must be YYYY-MM-DD.");
    await restart(env, me.id, dayOne, `restart ${dayOne}`);
    const fresh = await getPlan(env, me.id);
    return `Day 1 is now ${dayOne}. The earlier cycle's logs are kept in history, not erased. ${clockLine(fresh.tracker!)}\nThe ramp (weeks: overrides) now counts from the new Day 1; review it with the member and set_plan if it should change.`;
  },

  async export_my_data(_a, env, me) {
    const p = await getPlan(env, me.id);
    const logs = await getLogs(env, me.id);
    const parts = [`Your PSP folder, ${logs.length} week logs. Save each block as the file named above it.`];
    if (p.trackerYaml) parts.push(`tracker.yaml\n\`\`\`yaml\n${p.trackerYaml}\`\`\``);
    if (p.planMd) parts.push(`plan.md\n\`\`\`markdown\n${p.planMd}\n\`\`\``);
    for (const l of logs) parts.push(`log/week-${String(l.week).padStart(2, "0")}.yaml\n\`\`\`yaml\n${l.yaml}\`\`\``);
    for (const r of await responsesOf(env, me.id)) parts.push(`private/stretches/${r.stretch}.md (${r.level})\n\`\`\`markdown\n${r.body}\n\`\`\``);
    return parts.join("\n\n");
  },

  async list_stretches(_a, env, me) {
    const mine = new Map((await responsesOf(env, me.id)).map((r) => [r.stretch, r]));
    const rows = Object.entries(STRETCHES).map(([slug, s]) => {
      const r = mine.get(slug);
      return `- ${s.title} (${slug})${s.assigned ? ` · assigned ${s.assigned}` : ""}${s.due ? ` · due ${s.due}` : ""} · ${r ? `your response saved ${r.updated_at.slice(0, 10)}, ${r.level}` : "no response saved"}`;
    });
    return rows.length ? `Stretches:\n${rows.join("\n")}` : "No Stretches have been published yet.";
  },

  async get_stretch(a, env, me) {
    const slug = stretchSlug(a.stretch);
    const r = await getResponse(env, me.id, slug);
    return `${STRETCHES[slug].text}\n\n---\n${r ? `Your response (${r.level}, saved ${r.updated_at.slice(0, 10)}):\n\n${r.body}` : "You haven't saved a response yet (save_stretch_response; it starts private)."}`;
  },

  async save_stretch_response(a, env, me) {
    const slug = stretchSlug(a.stretch);
    const body = String(a.response_md ?? "").trim();
    if (!body) throw new Error("The response is empty.");
    await saveResponse(env, me.id, slug, body);
    const r = (await getResponse(env, me.id, slug))!;
    return `Saved your response to ${STRETCHES[slug].title}. Who can see it: ${r.level}${r.level === "private" ? " (only you)" : ""}. Share it with share_stretch_response when you're ready, with the permission of anyone you quote.`;
  },

  async share_stretch_response(a, env, me) {
    const slug = stretchSlug(a.stretch);
    const level = normalizeLevel(a.level);
    if (!(await setResponseLevel(env, me.id, slug, level))) throw new Error("There's no saved response to that Stretch yet.");
    const who = LEVEL_WHO[level];
    return `Your response to ${STRETCHES[slug].title} is now ${level} (${who}).`;
  },

  async stretch_responses(a, env, me) {
    const slug = stretchSlug(a.stretch);
    let people: Member[];
    let atReach: number | undefined;
    if (a.circle) {
      const c = await circleBySlug(env, String(a.circle));
      if (!c) throw new Error(`No circle "${a.circle}".`);
      if (!(await circlesOf(env, me.id)).some((x) => x.id === c.id)) throw new Error(`You're not in ${c.name}.`);
      people = await circleMembers(env, c.id);
      atReach = c.reach;
    } else {
      people = await allMembers(env);
    }
    const out: string[] = [];
    for (const p of people) {
      if (p.id === me.id) continue;
      const r = await getResponse(env, p.id, slug);
      if (!r) continue;
      const close = await closeness(env, me.id, p.id);
      if (!close) continue;
      const reach = atReach === undefined ? close.reach : Math.max(close.reach, atReach);
      if (!canSee(reach, r.level)) continue;
      out.push(`## ${p.name} (@${p.handle})\n\n${r.body}`);
    }
    return out.length ? `Responses to ${STRETCHES[slug].title} shared with you:\n\n${out.join("\n\n")}` : `No one has shared a response to ${STRETCHES[slug].title} with you${a.circle ? " in that circle" : ""} yet.`;
  },

  async delete_my_data(a, env, me) {
    if (a.confirm !== "delete everything") throw new Error('Not deleted. Confirm with the member, then pass confirm: "delete everything".');
    if (me.role === "admin") {
      const admins = (await allMembers(env)).filter((m) => m.role === "admin");
      if (admins.length === 1) throw new Error("You're the only admin. Make someone else an admin first (invite with admin: true), then delete.");
    }
    await deleteMember(env, me.id);
    return `Deleted ${me.name}'s account and everything in it. Nothing is kept. The connector won't work for this account any more; remove it from your assistant's connectors.`;
  },

  async class_stretches(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    if (!chatIds.length) return `${circle.name} has no Telegram Stretch group connected yet.`;
    const rows = await stretchesWithCounts(env, chatIds);
    const roster = await participants(env, chatIds);
    if (!rows.length) return `No Stretches found in ${circle.name}'s Stretch group yet.`;
    return `${circle.name} · ${rows.length} Stretches · ${roster.length} participants\n\n${rows
      .map((s) => `[${s.id}] ${s.title} · announced ${s.announced_at.slice(0, 10)}${s.due_text ? ` · due ${s.due_text}` : ""} · ${s.done} of ${roster.length} completed`)
      .join("\n")}`;
  },

  async stretch_scoreboard(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    const roster = await participants(env, chatIds);
    if (!chatIds.length || !roster.length) return `Nothing to count yet in ${circle.name}.`;
    const completions = (
      await env.DB.prepare(
        `SELECT p.id, p.tg_user_id, p.author_name, p.posted_at, p.class_stretch_id, p.kind, p.note FROM stretch_posts p
         WHERE p.completes = 1 AND p.chat_id IN (${chatIds.map(() => "?").join(",")}) ORDER BY p.posted_at`,
      )
        .bind(...chatIds)
        .all<{ id: number; tg_user_id: number; author_name: string; posted_at: string; class_stretch_id: number; kind: string; note: string | null }>()
    ).results;

    if (a.stretch_id) {
      const s = await env.DB.prepare("SELECT * FROM class_stretches WHERE id = ?").bind(Number(a.stretch_id)).first<any>();
      if (!s || !chatIds.includes(s.chat_id)) throw new Error(`No Stretch ${a.stretch_id} in ${circle.name}. See class_stretches.`);
      const first = new Map<number, (typeof completions)[number]>();
      for (const c of completions) if (c.class_stretch_id === s.id && !first.has(c.tg_user_id)) first.set(c.tg_user_id, c);
      const done = roster.filter((p) => first.has(p.tg_user_id));
      const missing = roster.filter((p) => !first.has(p.tg_user_id));
      const when = (iso: string) => {
        const t = new Date(iso).toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        return s.due_at ? `${t}${iso <= s.due_at ? " (on time)" : " (late)"}` : t;
      };
      if (a.format === "post") {
        const lines = [
          `📣 ${s.title}: ${done.length} of ${roster.length} completed${s.due_text ? ` (due ${s.due_text})` : ""}.`,
          done.length ? `🙌 ${done.map((p) => p.name).join(", ")}` : "",
          a.include_missing && missing.length ? `Still to go: ${missing.map((p) => p.name).join(", ")}` : "",
        ];
        return lines.filter(Boolean).join("\n");
      }
      return [
        `[${s.id}] ${s.title} · announced ${s.announced_at.slice(0, 10)}${s.due_text ? ` · due ${s.due_text}` : ""}${s.due_at ? ` (${s.due_at})` : " (deadline not set: fix_class_stretch due_at)"}`,
        `${done.length} of ${roster.length} participants completed it.`,
        "",
        "Completed:",
        ...done.map((p) => {
          const c = first.get(p.tg_user_id)!;
          return `  ${p.name} · ${when(c.posted_at)} · post #${c.id} (${c.kind}${c.note ? `: ${c.note}` : ""})`;
        }),
        "",
        "No completion found:",
        ...missing.map((p) => `  ${p.name}`),
        "",
        "Wrong? fix_completion (a post), set_roster_role (who counts), fix_class_stretch (the Stretch).",
      ].join("\n");
    }

    const stretches = await stretchesWithCounts(env, chatIds);
    const by = new Map<number, Set<number>>();
    for (const c of completions) {
      if (!c.class_stretch_id) continue;
      if (!by.has(c.tg_user_id)) by.set(c.tg_user_id, new Set());
      by.get(c.tg_user_id)!.add(c.class_stretch_id);
    }
    const rows = roster
      .map((p) => ({ p, n: by.get(p.tg_user_id)?.size ?? 0, which: by.get(p.tg_user_id) ?? new Set<number>() }))
      .sort((x, y) => y.n - x.n || x.p.name.localeCompare(y.p.name));
    return [
      `${circle.name} · ${stretches.length} Stretches · ${roster.length} participants`,
      `Stretches: ${stretches.map((s) => `[${s.id}] ${s.title} (${s.done}/${roster.length})`).join("; ")}`,
      "",
      ...rows.map(({ p, n, which }) => `  ${p.name}: ${n} of ${stretches.length}${n ? ` · ${[...which].sort((a, b) => a - b).map((i) => `[${i}]`).join(" ")}` : ""}`),
    ].join("\n");
  },

  async fix_completion(a, env, me) {
    const ids = [...new Set([...(Array.isArray(a.post_ids) ? a.post_ids : []), ...(a.post_id === undefined ? [] : [a.post_id])].map(Number))];
    if (!ids.length) throw new Error("Say which post: post_id, or post_ids for several.");
    if (ids.length > 50) throw new Error("At most 50 posts at a time.");
    if (a.completes === undefined && a.stretch_id === undefined && !a.unassign) throw new Error("Say what to change: completes, stretch_id, or unassign.");
    if (a.unassign && a.stretch_id !== undefined) throw new Error("Pass stretch_id or unassign, not both.");
    // Check every post before changing any.
    for (const id of ids) {
      const p = await env.DB.prepare("SELECT id, circle_id, chat_id FROM stretch_posts WHERE id = ?").bind(id).first<{ id: number; circle_id: string | null; chat_id: number }>();
      if (!p?.circle_id) throw new Error(`No post ${id} in a class archive. Nothing was changed.`);
      await mustSteward(env, me, p.circle_id);
      if (a.stretch_id !== undefined) {
        const s = await env.DB.prepare("SELECT id FROM class_stretches WHERE id = ? AND chat_id = ?").bind(Number(a.stretch_id), p.chat_id).first();
        if (!s) throw new Error(`No Stretch ${a.stretch_id} in this group. Nothing was changed.`);
      }
    }
    await env.DB.batch(
      ids.map((id) =>
        env.DB.prepare(
          `UPDATE stretch_posts SET completes = COALESCE(?, completes), class_stretch_id = ${a.unassign ? "NULL" : "COALESCE(?, class_stretch_id)"}, classified_by = 'manual', note = 'set by ' || ? WHERE id = ?`,
        ).bind(...[a.completes === undefined ? null : a.completes ? 1 : 0, ...(a.unassign ? [] : [a.stretch_id === undefined ? null : Number(a.stretch_id)]), me.name, id]),
      ),
    );
    return ids.length === 1 ? `Post #${ids[0]} updated.` : `${ids.length} posts updated: ${ids.map((i) => `#${i}`).join(", ")}.`;
  },

  async confirm_stretches(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    if (!chatIds.length) throw new Error(`${circle.name} has no Telegram Stretch group connected yet.`);
    const chatId = chatIds[0];
    const now = new Date().toISOString();
    // Check every line before saving any.
    const find = async (x: any) => {
      const p = await env.DB.prepare(
        "SELECT tg_user_id, COALESCE(display_name, name) AS name FROM telegram_members WHERE chat_id = ? AND role = 'participant' AND lower(COALESCE(display_name, name)) = lower(?)",
      ).bind(chatId, String(x?.name ?? "").trim()).all<{ tg_user_id: number; name: string }>();
      if (p.results.length !== 1) throw new Error(`${p.results.length ? "More than one person" : "No one"} named "${x?.name}" is on the roster. stretch_scoreboard shows the names. Nothing was saved.`);
      const s = await env.DB.prepare("SELECT id, title, announced_at FROM class_stretches WHERE id = ? AND chat_id = ?").bind(Number(x.stretch_id), chatId).first<{ id: number; title: string; announced_at: string }>();
      if (!s) throw new Error(`No Stretch ${x.stretch_id} in ${circle.name}. See class_stretches. Nothing was saved.`);
      const who = p.results[0];
      const claim = await env.DB.prepare("SELECT created_at FROM board_flags WHERE chat_id = ? AND tg_user_id = ? AND class_stretch_id = ? AND resolved_at IS NULL").bind(chatId, who.tg_user_id, s.id).first<{ created_at: string }>();
      const done = await env.DB.prepare("SELECT id FROM stretch_posts WHERE chat_id = ? AND tg_user_id = ? AND class_stretch_id = ? AND completes = 1 LIMIT 1").bind(chatId, who.tg_user_id, s.id).first();
      return { who, s, claim, done: !!done };
    };
    const clear = (id: number, sid: number) =>
      env.DB.prepare("UPDATE board_flags SET resolved_at = ? WHERE chat_id = ? AND tg_user_id = ? AND class_stretch_id = ? AND resolved_at IS NULL").bind(now, chatId, id, sid);
    const writes: D1PreparedStatement[] = [];
    const out: string[] = [];
    const seen = new Set<string>();
    const once = (id: number, sid: number, label: string) => {
      if (seen.has(`${id}|${sid}`)) throw new Error(`${label} is listed twice. Nothing was saved.`);
      seen.add(`${id}|${sid}`);
    };
    for (const x of Array.isArray(a.confirm) ? a.confirm : []) {
      const { who, s, claim, done } = await find(x);
      once(who.tg_user_id, s.id, `${who.name}, ${s.title}`);
      writes.push(clear(who.tg_user_id, s.id));
      if (done) { out.push(`${who.name} already has ${s.title}.`); continue; }
      let at = claim?.created_at ?? now;
      if (x.done_on !== undefined) {
        const day = String(x.done_on);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || new Date(`${day}T00:00:00Z`).toJSON()?.slice(0, 10) !== day) throw new Error("done_on must be a date, e.g. 2026-11-27. Nothing was saved.");
        at = `${day}T20:00:00.000Z`; // midday in the class's time zone
        if (day > now.slice(0, 10) || day < new Date(Date.parse(s.announced_at) - 86400000).toISOString().slice(0, 10)) throw new Error(`${day} isn't between ${s.title}'s announcement and today. Nothing was saved.`);
        if (at > now) at = now;
      }
      const why = x.note ? ` ${String(x.note).trim().slice(0, 200)}` : "";
      // Not a Telegram message, so it takes the next free id below zero.
      writes.push(
        env.DB.prepare(
          `INSERT INTO stretch_posts (chat_id, message_id, circle_id, tg_user_id, author_name, kind, text, posted_at, classified_by, confidence, class_stretch_id, completes, note)
           VALUES (?1, (SELECT MIN(0, COALESCE(MIN(message_id), 0)) - 1 FROM stretch_posts WHERE chat_id = ?1), ?2, ?3, ?4, 'checkin', ?5, ?6, 'manual', 1, ?7, 1, ?8)`,
        ).bind(chatId, circle.id, who.tg_user_id, who.name, `Confirmed by ${me.name}, not a post.${why}`, at, s.id, `confirmed by ${me.name}`),
      );
      out.push(`${who.name} now has ${s.title}.`);
    }
    for (const x of Array.isArray(a.decline) ? a.decline : []) {
      const { who, s, claim } = await find(x);
      once(who.tg_user_id, s.id, `${who.name}, ${s.title}`);
      if (!claim) throw new Error(`${who.name} has no claim waiting for ${s.title}. Nothing was saved.`);
      writes.push(clear(who.tg_user_id, s.id));
      out.push(`Cleared ${who.name}'s claim for ${s.title} without counting it.`);
    }
    if (writes.length) await env.DB.batch(writes);
    const waiting = (
      await env.DB.prepare(
        `SELECT COALESCE(m.display_name, m.name) AS name, s.id, s.title, f.created_at FROM board_flags f
         JOIN telegram_members m ON m.chat_id = f.chat_id AND m.tg_user_id = f.tg_user_id AND m.role = 'participant'
         JOIN class_stretches s ON s.id = f.class_stretch_id
         WHERE f.chat_id = ? AND f.resolved_at IS NULL AND NOT EXISTS (SELECT 1 FROM stretch_posts p WHERE p.chat_id = f.chat_id AND p.tg_user_id = f.tg_user_id AND p.class_stretch_id = f.class_stretch_id AND p.completes = 1)
         ORDER BY name, s.id`,
      ).bind(chatId).all<{ name: string; id: number; title: string; created_at: string }>()
    ).results;
    if (out.length) out.push("");
    out.push(waiting.length ? `${waiting.length} claim${waiting.length === 1 ? "" : "s"} waiting in ${circle.name}:` : `No claims waiting in ${circle.name}.`);
    for (const w of waiting) out.push(`- ${w.name} says they did [${w.id}] ${w.title} · claimed ${w.created_at.slice(0, 10)}`);
    return out.join("\n");
  },

  async fix_person(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    if (!chatIds.length) throw new Error(`${circle.name} has no Telegram Stretch group connected yet.`);
    if (!a.rename_to === !a.merge_into) throw new Error("Pass rename_to or merge_into, one of them.");
    const chatId = chatIds[0];
    const find = async (name: unknown) => (await rosterRows(env, chatId)).filter((r) => shownName(r).toLowerCase() === String(name).trim().toLowerCase());
    const one = async (name: unknown) => {
      const r = await find(name);
      if (r.length !== 1) throw new Error(`${r.length ? "More than one person" : "No one"} named "${name}" is on ${circle.name}'s roster. stretch_scoreboard shows the names.`);
      return r[0];
    };
    const p = await one(a.name);
    if (a.rename_to) {
      const to = String(a.rename_to).trim().slice(0, 80);
      if (!to) throw new Error("rename_to is empty.");
      if ((await find(to)).some((r) => r.tg_user_id !== p.tg_user_id)) throw new Error(`${to} is already on the roster. If they're the same person, use merge_into.`);
      const { givenName, surName } = guessName(to);
      await editPerson(env, chatId, p.tg_user_id, { givenName, calledAs: "", surName }, me.name);
      return `${shownName(p)} now shows as ${to}.`;
    }
    return mergePeople(env, p, await one(a.merge_into), me.name);
  },

  async class_roster(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    if (!chatIds.length) throw new Error(`${circle.name} has no Telegram Stretch group connected yet.`);
    const chatId = chatIds[0];
    const patch: PersonPatch = { givenName: a.given_name, calledAs: a.called_as, surName: a.sur_name, handle: a.handle, role: a.role, team: a.power_group };
    const out: string[] = [];
    if (a.add) out.push(await addPerson(env, chatId, patch, me.name));
    else if (a.name) {
      const p = (await rosterRows(env, chatId)).filter((r) => shownName(r).toLowerCase() === String(a.name).trim().toLowerCase());
      if (p.length !== 1) throw new Error(`${p.length ? "More than one person" : "No one"} named "${a.name}" is on ${circle.name}'s roster.`);
      out.push(await editPerson(env, chatId, p[0].tg_user_id, patch, me.name));
    }
    const { people, class: cls } = await rosterData(env, chatId);
    const line = (p: (typeof people)[number]) =>
      `- ${p.shown}${p.handle ? ` (@${p.handle})` : ""}${p.telegram !== p.shown ? ` · Telegram name: ${p.telegram}` : ""}${p.team ? ` · ${p.team}` : ""}${p.captains.length ? ` · captain: ${p.captains.join(", ")}` : ""}${p.lastSeen ? "" : " · hasn't posted yet"}`;
    for (const [role, label] of [["participant", "Participants"], ["coach", "Coaches (staff)"], ["staff", "Other staff"], ["exclude", "Not in the class anymore"]]) {
      const group = people.filter((p) => p.role === role);
      if (group.length) out.push(`${label} (${group.length}):\n${group.map(line).join("\n")}`);
    }
    if (cls.slug) out.push(`Same list, editable on a phone: ${(env.PUBLIC_URL ?? "").replace(/\/$/, "")}/m/${cls.slug}/roster`);
    return out.join("\n\n");
  },

  async unsorted_stretch_posts(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    if (!chatIds.length) return `${circle.name} has no Telegram Stretch group connected yet.`;
    const limit = Math.max(1, Math.min(100, Number(a.limit) || 40));
    const where = `completes = 1 AND class_stretch_id IS NULL AND chat_id IN (${chatIds.map(() => "?").join(",")})`;
    const total = (await env.DB.prepare(`SELECT count(*) AS n FROM stretch_posts WHERE ${where}`).bind(...chatIds).first<{ n: number }>())?.n ?? 0;
    if (!total) return `Nothing to sort: every completion in ${circle.name} is filed under a Stretch.`;
    const rows = (await env.DB.prepare(`SELECT * FROM stretch_posts WHERE ${where} ORDER BY posted_at DESC LIMIT ?`).bind(...chatIds, limit).all<StretchPost>()).results;
    return [
      `${total} post${total === 1 ? "" : "s"} in ${circle.name} not filed under a Stretch${total > rows.length ? ` (newest ${rows.length} shown)` : ""}. They count toward none until a captain files them.`,
      // A post its author narrowed below the class keeps its text to itself here too.
      ...(await withBoardNames(env, rows)).map((p) => postLine(p.level === "class" ? p : { ...p, text: "(its author has hidden the text)" })),
      "File them with fix_completion: post_ids and stretch_id (class_stretches has the ids), or completes: false.",
    ].join("\n\n");
  },

  async add_class_stretch(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    if (!chatIds.length) throw new Error(`${circle.name} has no Telegram Stretch group connected yet.`);
    const title = String(a.title ?? "").trim().slice(0, 120);
    if (!title) throw new Error("The Stretch needs a title.");
    const tz = env.DEFAULT_TIMEZONE ?? "America/Los_Angeles";
    const day = String(a.announced_at ?? "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    const given = day ? zonedTime(tz, +day[1], +day[2] - 1, +day[3], 0, 0) : new Date(String(a.announced_at));
    if (Number.isNaN(given.getTime())) throw new Error("announced_at must be a date, e.g. 2026-12-09.");
    if (given.getTime() > Date.now()) throw new Error("announced_at is in the future. Check the date.");
    const announced = given.toISOString();
    if (a.due_at && Number.isNaN(Date.parse(String(a.due_at)))) throw new Error("due_at must be a date-time, e.g. 2026-12-15T16:44:00-08:00.");
    const dueText = a.due_text ? String(a.due_text).slice(0, 120) : null;
    const dueAt = a.due_at ? new Date(String(a.due_at)).toISOString() : parseDue(dueText, announced, tz);
    if (dueAt && dueAt < announced) throw new Error("The deadline is before the day it was announced. Check the dates.");
    const same = await env.DB.prepare(`SELECT id FROM class_stretches WHERE chat_id IN (${chatIds.map(() => "?").join(",")}) AND lower(trim(title)) = lower(?)`)
      .bind(...chatIds, title)
      .first<{ id: number }>();
    if (same) throw new Error(`"${title}" is already on the list as Stretch ${same.id}. Change it with fix_class_stretch.`);
    const s = await env.DB.prepare(
      "INSERT INTO class_stretches (chat_id, circle_id, title, catalog, announced_at, due_text, due_at, ask, found_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'manual') RETURNING id",
    )
      .bind(chatIds[0], circle.id, title, catalogFor(title), announced, dueText, dueAt, a.ask ? String(a.ask).slice(0, 4000) : null)
      .first<{ id: number }>();
    const local = dueAt ? new Date(dueAt).toLocaleString("en-US", { timeZone: tz, weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }) : null;
    return [
      `Added Stretch ${s!.id}: ${title}, announced ${announced.slice(0, 10)}.`,
      local ? `Deadline: ${local}. Check that with the captain.` : "No deadline set (fix_class_stretch due_at sets one).",
      "Posts already in the archive haven't moved. unsorted_stretch_posts and stretch_scoreboard show them; file them here with fix_completion (post_ids, stretch_id).",
    ].join("\n");
  },

  async fix_class_stretch(a, env, me) {
    const s = await env.DB.prepare("SELECT id, circle_id, chat_id FROM class_stretches WHERE id = ?").bind(Number(a.stretch_id)).first<{ id: number; circle_id: string | null; chat_id: number }>();
    if (!s?.circle_id) throw new Error(`No Stretch ${a.stretch_id} in a class.`);
    await mustSteward(env, me, s.circle_id);
    if (a.delete) {
      await env.DB.prepare("UPDATE stretch_posts SET class_stretch_id = NULL, completes = 0 WHERE class_stretch_id = ?").bind(s.id).run();
      await env.DB.prepare("DELETE FROM class_stretches WHERE id = ?").bind(s.id).run();
      return `Deleted Stretch ${s.id}; its posts are no longer counted as completions.`;
    }
    if (a.merge_into) {
      const into = await env.DB.prepare("SELECT id FROM class_stretches WHERE id = ? AND chat_id = ?").bind(Number(a.merge_into), s.chat_id).first();
      if (!into) throw new Error(`No Stretch ${a.merge_into} in this group.`);
      await env.DB.prepare("UPDATE stretch_posts SET class_stretch_id = ? WHERE class_stretch_id = ?").bind(Number(a.merge_into), s.id).run();
      await env.DB.prepare("DELETE FROM class_stretches WHERE id = ?").bind(s.id).run();
      return `Merged Stretch ${s.id} into ${a.merge_into}.`;
    }
    if (a.due_at && Number.isNaN(Date.parse(a.due_at))) throw new Error("due_at must be a date-time, e.g. 2026-12-01T16:44:00-08:00.");
    await env.DB.prepare("UPDATE class_stretches SET title = COALESCE(?, title), due_at = COALESCE(?, due_at), found_by = 'manual' WHERE id = ?")
      .bind(a.title ?? null, a.due_at ? new Date(a.due_at).toISOString() : null, s.id)
      .run();
    return `Stretch ${s.id} updated.`;
  },

  async set_roster_role(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    let found = 0;
    for (const chatId of chatIds) {
      for (const p of (await rosterRows(env, chatId)).filter((r) => shownName(r).toLowerCase() === String(a.name).trim().toLowerCase())) {
        await editPerson(env, chatId, p.tg_user_id, { role: String(a.role) }, me.name);
        found++;
      }
    }
    if (!found) throw new Error(`No one named "${a.name}" on ${circle.name}'s roster. class_roster shows the names.`);
    return `${a.name} is now ${a.role}${a.role === "participant" ? " (counted)" : " (not counted)"}.`;
  },

  async momentum_board(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    if (!chatIds.length) throw new Error(`${circle.name} has no Stretch group yet.`);
    const out: string[] = [];
    if (a.day_one) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(a.day_one))) throw new Error("day_one is YYYY-MM-DD.");
      await env.DB.prepare("UPDATE circles SET day_one = ? WHERE id = ?").bind(String(a.day_one), circle.id).run();
      out.push(`${circle.name}'s Day 1 is now ${a.day_one}.`);
    }
    if (a.resolve_flags) {
      await env.DB.prepare(`UPDATE board_flags SET resolved_at = ? WHERE resolved_at IS NULL AND chat_id IN (${chatIds.map(() => "?").join(",")})`).bind(new Date().toISOString(), ...chatIds).run();
      out.push("Flags cleared.");
    }
    const site = (env.PUBLIC_URL ?? "https://hope-ai.lossless-group.workers.dev").replace(/\/$/, "");
    out.push(`Class page (post it in the group; anyone can type their name under Catch Up): ${site}/m/${circle.slug}`);
    out.push(`Captains' page (unlisted; share with captains and coaches only): ${site}/m/${circle.slug}/captains`);
    for (const chatId of chatIds) {
      if (a.name) {
        const p = await env.DB.prepare("SELECT tg_user_id FROM telegram_members WHERE chat_id = ? AND lower(COALESCE(display_name, name)) = lower(?)").bind(chatId, String(a.name).trim()).first<{ tg_user_id: number }>();
        if (!p) out.push(`No one named "${a.name}" on the roster.`);
        else if (p.tg_user_id < 0) out.push(`${a.name}'s posts came from an export without their Telegram id; their link works once Tex sees them post, or they can DM Tex /mine then.`);
        else out.push(`${a.name}'s personal link (send it to them only): ${await boardLink(env, "p", chatId, p.tg_user_id)}`);
      }
    }
    out.push("Participants get their own list by DMing Tex /mine.");
    return out.join("\n");
  },

  async set_captain(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    const ids = chatIds.map(() => "?").join(",");
    const names = (Array.isArray(a.names) ? a.names : a.names ? [a.names] : []).map((n) => String(n).trim()).filter(Boolean);
    const out: string[] = [];
    if (names.length) {
      const kind = normalizeCaptainKind(a.kind);
      if (!kind) throw new Error("Which kind of captain? enrollment, motivation, stretch, accountability, or another.");
      const missing: string[] = [];
      for (const n of names) {
        const m = (await Promise.all(chatIds.map((c) => rosterRows(env, c)))).flat().find((r) => shownName(r).toLowerCase() === n.toLowerCase());
        if (!m) { missing.push(n); continue; }
        const has = (await env.DB.prepare("SELECT kind FROM class_captains WHERE chat_id = ? AND tg_user_id = ?").bind(m.chat_id, m.tg_user_id).all<{ kind: string }>()).results.map((r) => r.kind);
        await editPerson(env, m.chat_id, m.tg_user_id, { captains: a.remove ? has.filter((k) => k !== kind) : [...has, kind] }, me.name);
      }
      const label = `${CAPTAIN_KINDS[kind] ?? kind} Captain`;
      out.push(`${names.length - missing.length} ${a.remove ? "no longer" : "now"} ${label}.${missing.length ? ` Not on the roster: ${missing.join(", ")}.` : ""}`);
    }
    const rows = (
      await env.DB.prepare(
        `SELECT c.kind, COALESCE(m.display_name, m.name) AS name FROM class_captains c JOIN telegram_members m ON m.chat_id = c.chat_id AND m.tg_user_id = c.tg_user_id WHERE c.chat_id IN (${ids}) ORDER BY c.kind, name`,
      )
        .bind(...chatIds)
        .all<{ kind: string; name: string }>()
    ).results;
    const by: Record<string, string[]> = {};
    for (const r of rows) (by[r.kind] ??= []).push(r.name);
    out.push(rows.length ? `${circle.name}'s captains:\n` + Object.entries(by).map(([k, ns]) => `- ${CAPTAIN_KINDS[k] ?? k}: ${ns.join(", ")}`).join("\n") : `${circle.name} has no captains set yet.`);
    return out.join("\n");
  },

  async set_power_team(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    const names = (Array.isArray(a.names) ? a.names : [a.names]).map((n) => String(n).trim()).filter(Boolean);
    const team = a.team ? String(a.team).trim() : null;
    const missing: string[] = [];
    for (const n of names) {
      const found = (await Promise.all(chatIds.map((c) => rosterRows(env, c)))).flat().filter((r) => shownName(r).toLowerCase() === n.toLowerCase());
      for (const p of found) await editPerson(env, p.chat_id, p.tg_user_id, { team: team ?? "" }, me.name);
      if (!found.length) missing.push(n);
    }
    const done = names.length - missing.length;
    return `${done} ${done === 1 ? "person" : "people"} ${team ? `on ${team}` : "taken off their team"}.${missing.length ? ` Not on the roster: ${missing.join(", ")}.` : ""}`;
  },

  async set_enrollments(a, env, me) {
    const { circle, chatIds } = await classGroups(env, me, a.circle);
    await mustSteward(env, me, circle.id);
    if (!chatIds.length) throw new Error(`${circle.name} has no Telegram Stretch group connected yet.`);
    const chatId = chatIds[0];
    const teams = (
      await env.DB.prepare("SELECT DISTINCT power_team AS t FROM telegram_members WHERE chat_id = ? AND role = 'participant' AND power_team IS NOT NULL ORDER BY 1").bind(chatId).all<{ t: string }>()
    ).results.map((r) => r.t);
    if (!teams.length) throw new Error("No power teams yet. Put people on teams with set_power_team first.");
    // Check everything before saving anything.
    const whole = (v: unknown, what: string, min: number) => {
      const n = typeof v === "number" ? v : NaN;
      if (!Number.isInteger(n) || n < min) throw new Error(`${what} must be a whole number, ${min} or more. Nothing was saved.`);
      return n;
    };
    const counts = (Array.isArray(a.counts) ? a.counts : []).map((c: any) => {
      const team = teams.find((t) => t.toLowerCase() === String(c?.team ?? "").trim().toLowerCase());
      if (!team) throw new Error(`No power team "${c?.team}". The teams are ${teams.join(", ")}. Nothing was saved.`);
      return { team, enrolled: whole(c.enrolled, `${team}'s total`, 0) };
    });
    if (new Set(counts.map((c) => c.team)).size !== counts.length) throw new Error("A team is listed twice. Nothing was saved.");
    const goal = a.goal === undefined ? null : whole(a.goal, "The goal", 1);
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: env.DEFAULT_TIMEZONE ?? "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const asOf = a.as_of === undefined ? today : String(a.as_of);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || new Date(`${asOf}T00:00:00Z`).toJSON()?.slice(0, 10) !== asOf) throw new Error("as_of must be a date, e.g. 2026-12-17. Nothing was saved.");
    if (asOf > today) throw new Error("as_of is in the future. Nothing was saved.");
    const note = a.note ? String(a.note).trim().slice(0, 120) : null;
    const writes = counts.map((c) =>
      env.DB.prepare("INSERT INTO team_enrollments (chat_id, team, enrolled, as_of, note, set_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(chatId, c.team, c.enrolled, asOf, note, me.name, new Date().toISOString()),
    );
    if (goal !== null) writes.push(env.DB.prepare("UPDATE circles SET enrollment_goal = ? WHERE id = ?").bind(goal, circle.id));
    if (writes.length) await env.DB.batch(writes);
    const set = (await env.DB.prepare("SELECT enrollment_goal AS g FROM circles WHERE id = ?").bind(circle.id).first<{ g: number | null }>())?.g ?? null;
    const e = await enrollmentsOf(env, chatId, set ?? 0, teams);
    return [
      `${circle.name} enrollments: ${e.total}${set ? ` of ${set}` : ""}${e.as_of ? `, as of ${e.as_of}` : ""}.`,
      ...e.teams.map((t) => `- ${t.team}: ${t.enrolled}`),
      ...(set ? [] : ["No goal set, so the board doesn't show enrollments yet. Ask the captain for the class's goal."]),
    ].join("\n");
  },

  async link_telegram(_a, env, me) {
    const bot = await botInfo(env);
    const token = await linkToken(env, me.id);
    return `Open this on the phone or computer where you use Telegram, then press Start (valid for an hour):\nhttps://t.me/${bot.username}?start=${token}`;
  },

  async class_archive(a, env, me) {
    const circle = a.circle ? await circleBySlug(env, String(a.circle)) : (await circlesOf(env, me.id)).find((c) => c.kind === "class") ?? null;
    if (!circle) throw new Error(a.circle ? `No circle "${a.circle}".` : "You're not in a class circle yet.");
    if (!(await circlesOf(env, me.id)).some((c) => c.id === circle.id)) throw new Error(`You're not in ${circle.name}.`);
    const where = ["circle_id = ?"];
    const binds: unknown[] = [circle.id];
    if (a.stretch) { where.push("stretch = ?"); binds.push(stretchSlug(a.stretch)); }
    if (a.kind) { where.push("kind = ?"); binds.push(String(a.kind)); }
    if (a.author) {
      const m = await memberByHandle(env, String(a.author));
      const id = m ? await tgUserOf(env, m.id) : null;
      if (!id) throw new Error(`@${a.author} hasn't linked their Telegram account.`);
      where.push("tg_user_id = ?"); binds.push(id);
    }
    const rows = (await env.DB.prepare(`SELECT * FROM stretch_posts WHERE ${where.join(" AND ")} ORDER BY posted_at DESC LIMIT 200`).bind(...binds).all<StretchPost>()).results;
    const mineTg = await tgUserOf(env, me.id);
    const out: string[] = [];
    for (const p of await withBoardNames(env, rows)) {
      if (out.length >= Math.min(Number(a.limit) || 30, 100)) break;
      if (!(await canSeePost(env, me, p, mineTg))) continue;
      out.push(postLine(p));
    }
    return out.length ? `${circle.name} · Stretch archive (newest first)\n\n${out.join("\n\n")}` : `Nothing in ${circle.name}'s Stretch archive matches${a.stretch || a.kind || a.author ? " that" : " yet"}.`;
  },

  async my_stretch_posts(_a, env, me) {
    const tgId = await tgUserOf(env, me.id);
    if (!tgId) return "Your Telegram account isn't linked yet. Use link_telegram.";
    const rows = (await env.DB.prepare("SELECT * FROM stretch_posts WHERE tg_user_id = ? ORDER BY posted_at DESC LIMIT 100").bind(tgId).all<StretchPost>()).results;
    return rows.length ? rows.map((p) => `${postLine(p)}\n  visible to: ${p.level}`).join("\n\n") : "No Stretch posts of yours in the archive yet.";
  },

  async pull_stretch_post(a, env, me) {
    const p = await ownPost(env, me, Number(a.post_id));
    const slug = a.stretch ? stretchSlug(a.stretch) : p.stretch;
    if (!slug) throw new Error(`Post ${p.id} isn't filed under a Stretch yet${p.stretch_guess ? ` (it looks like "${p.stretch_guess}")` : ""}. Pass stretch.`);
    const prev = await getResponse(env, me.id, slug);
    const block = `<!-- from Telegram, ${p.posted_at.slice(0, 10)} -->\n${p.text ?? ""}`;
    await saveResponse(env, me.id, slug, prev ? `${prev.body}\n\n${block}` : block);
    const r = (await getResponse(env, me.id, slug))!;
    return `Added post ${p.id} to your response to ${STRETCHES[slug].title}. Who can see the response: ${r.level}.`;
  },

  async post_stretch_response(a, env, me) {
    const slug = stretchSlug(a.stretch);
    const r = await getResponse(env, me.id, slug);
    if (!r) throw new Error("There's no saved response to that Stretch.");
    if (r.level !== "class") throw new Error(`Your response is shared at "${r.level}". Posting it to the class group makes it visible to the whole class: set it to class with share_stretch_response first, if the member agrees.`);
    const classes = (await circlesOf(env, me.id)).filter((c) => c.kind === "class");
    const group = classes.length
      ? await env.DB.prepare(`SELECT chat_id FROM telegram_groups WHERE active = 1 AND circle_id IN (${classes.map(() => "?").join(",")}) LIMIT 1`).bind(...classes.map((c) => c.id)).first<{ chat_id: number }>()
      : null;
    if (!group) throw new Error("Your class doesn't have a connected Telegram group yet.");
    const sent = await tg(env, "sendMessage", { chat_id: group.chat_id, text: `${me.name}'s response to ${STRETCHES[slug].title}:\n\n${r.body}`.slice(0, 4000), link_preview_options: { is_disabled: true } });
    await env.DB.prepare(
      `INSERT OR IGNORE INTO stretch_posts (chat_id, message_id, circle_id, tg_user_id, author_name, stretch, kind, text, posted_at, classified_by, confidence)
       VALUES (?, ?, (SELECT circle_id FROM telegram_groups WHERE chat_id = ?), ?, ?, ?, 'response', ?, ?, 'manual', 1)`,
    )
      .bind(group.chat_id, sent.message_id, group.chat_id, await tgUserOf(env, me.id), me.name, slug, r.body, new Date().toISOString())
      .run();
    return `Posted your response to ${STRETCHES[slug].title} in the class group.`;
  },

  async set_post_visibility(a, env, me) {
    const p = await ownPost(env, me, Number(a.post_id));
    const level = normalizeLevel(a.level);
    await env.DB.prepare("UPDATE stretch_posts SET level = ? WHERE id = ?").bind(level, p.id).run();
    return `Post ${p.id} is now visible to ${LEVEL_WHO[level]}.`;
  },

  async delete_stretch_post(a, env, me) {
    const p = await ownPost(env, me, Number(a.post_id));
    await env.DB.prepare("DELETE FROM stretch_posts WHERE id = ?").bind(p.id).run();
    return `Deleted post ${p.id} from the archive. The message in Telegram is untouched.`;
  },

  async telegram_setup(_a, env) {
    if (!env.TELEGRAM_BOT_TOKEN) throw new Error("Set the bot token first: in connector/, run `npx wrangler secret put TELEGRAM_BOT_TOKEN`.");
    if (!env.TELEGRAM_WEBHOOK_SECRET) throw new Error("Set TELEGRAM_WEBHOOK_SECRET first (any 32+ random characters).");
    return setupWebhook(env);
  },

  async telegram_groups(_a, env) {
    const rows = (
      await env.DB.prepare(
        `SELECT g.chat_id, g.title, g.active, g.purpose, c.slug, (SELECT count(*) FROM stretch_posts p WHERE p.chat_id = g.chat_id) AS posts
         FROM telegram_groups g LEFT JOIN circles c ON c.id = g.circle_id ORDER BY g.added_at`,
      ).all<{ chat_id: number; title: string; active: number; purpose: string; slug: string | null; posts: number }>()
    ).results;
    const what: Record<string, string> = { stretches: "Stretch archive on", linked: "linked, nothing read", none: "ignored (nothing read)" };
    return rows.length
      ? rows.map((g) => `${g.title ?? "(untitled)"} · chat_id ${g.chat_id} · ${what[g.purpose] ?? g.purpose}${g.slug ? ` · class ${g.slug}` : ""} · ${g.posts} archived posts${g.active ? "" : " · bot removed"}`).join("\n")
      : "The bot isn't in any groups yet. Add it to the class group in Telegram.";
  },

  async bind_telegram_group(a, env) {
    return bindGroup(env, Number(a.chat_id), String(a.circle ?? ""), (a.purpose ?? "stretches") as any);
  },

  async refile_stretch_post(a, env) {
    const id = Number(a.post_id);
    if (a.kind === "other") {
      await env.DB.prepare("DELETE FROM stretch_posts WHERE id = ?").bind(id).run();
      return `Removed post ${id} from the archive.`;
    }
    const slug = a.stretch ? stretchSlug(a.stretch) : null;
    await env.DB.prepare("UPDATE stretch_posts SET stretch = COALESCE(?, stretch), kind = COALESCE(?, kind), classified_by = 'manual' WHERE id = ?")
      .bind(slug, a.kind ?? null, id)
      .run();
    return `Refiled post ${id}.`;
  },

  async classify_preview(a, env) {
    const c = await classify(env, { text: String(a.text), hasMedia: !!a.has_photo, author: "Preview", date: new Date().toISOString() });
    return JSON.stringify(c);
  },

  // ---- admin

  async invite(a, env) {
    const { member, code } = await createMember(env, String(a.name), a.email ? String(a.email) : null, a.admin ? "admin" : "member");
    return `Created ${member.name} (@${member.handle}).\nAccess code (shown once, send it privately): ${code}\nThey add the connector ${connectorUrl(env)} in Claude or ChatGPT and enter this code when asked to sign in.`;
  },

  async members(_a, env) {
    const all = await allMembers(env);
    return all.map((m) => `${m.name} @${m.handle}${m.role === "admin" ? " (admin)" : ""} · last active ${m.last_seen?.slice(0, 10) ?? "never"}`).join("\n") || "No members yet.";
  },

  async reset_code(a, env) {
    const m = await memberByHandle(env, String(a.handle));
    if (!m) throw new Error(`No member @${a.handle}.`);
    return `New access code for ${m.name} (send it privately): ${await resetCode(env, m.id)}`;
  },

  async create_circle(a, env) {
    if (await circleBySlug(env, String(a.slug))) throw new Error(`A circle "${a.slug}" already exists.`);
    const c = await createCircle(env, String(a.slug), String(a.name), normalizeKind(a.kind));
    return `Created ${c.name} (${c.kind}, slug ${c.slug}). Add people with add_to_circle.`;
  },

  async add_to_circle(a, env) {
    const c = await circleBySlug(env, String(a.circle));
    if (!c) throw new Error(`No circle "${a.circle}".`);
    const m = await memberByHandle(env, String(a.handle));
    if (!m) throw new Error(`No member @${a.handle}.`);
    const role = a.role === "coach" || a.role === "captain" ? a.role : "member";
    await addToCircle(env, c.id, m.id, role);
    return `Added ${m.name} to ${c.name}${role !== "member" ? ` as ${role}` : ""}.`;
  },

  async remove_from_circle(a, env) {
    const c = await circleBySlug(env, String(a.circle));
    if (!c) throw new Error(`No circle "${a.circle}".`);
    const m = await memberByHandle(env, String(a.handle));
    if (!m) throw new Error(`No member @${a.handle}.`);
    await removeFromCircle(env, c.id, m.id);
    return `Removed ${m.name} from ${c.name}.`;
  },
};

// ---------------------------------------------------------------- helpers

/** The member's class circle (or the one named) and its Stretch groups. */
async function classGroups(env: Env, me: Member, slug?: unknown) {
  const mine = await circlesOf(env, me.id);
  const circle = slug ? await circleBySlug(env, String(slug)) : mine.find((c) => c.kind === "class") ?? null;
  if (!circle) throw new Error(slug ? `No circle "${slug}".` : "You're not in a class yet.");
  if (!mine.some((c) => c.id === circle.id) && me.role !== "admin") throw new Error(`You're not in ${circle.name}.`);
  const chatIds = (
    await env.DB.prepare("SELECT chat_id FROM telegram_groups WHERE circle_id = ? AND purpose = 'stretches'").bind(circle.id).all<{ chat_id: number }>()
  ).results.map((r) => r.chat_id);
  return { circle, chatIds };
}

/** Accountability captains, coaches of the class, and admins steward the count. */
async function mustSteward(env: Env, me: Member, circleId: string): Promise<void> {
  if (me.role === "admin") return;
  const r = await env.DB.prepare("SELECT role FROM memberships WHERE circle_id = ? AND member_id = ?").bind(circleId, me.id).first<{ role: string }>();
  if (r?.role !== "captain" && r?.role !== "coach") throw new Error("Only the class's accountability captains, coaches and admins can see or change the count.");
}

async function participants(env: Env, chatIds: number[]): Promise<{ tg_user_id: number; name: string }[]> {
  if (!chatIds.length) return [];
  return (
    await env.DB.prepare(
      `SELECT tg_user_id, COALESCE(MAX(display_name), MAX(name)) AS name FROM telegram_members WHERE role = 'participant' AND chat_id IN (${chatIds.map(() => "?").join(",")}) GROUP BY tg_user_id ORDER BY 2`,
    )
      .bind(...chatIds)
      .all<{ tg_user_id: number; name: string }>()
  ).results;
}

async function stretchesWithCounts(env: Env, chatIds: number[]) {
  return (
    await env.DB.prepare(
      `SELECT s.id, s.title, s.announced_at, s.due_text, s.due_at,
         (SELECT count(DISTINCT p.tg_user_id) FROM stretch_posts p JOIN telegram_members t ON t.chat_id = p.chat_id AND t.tg_user_id = p.tg_user_id AND t.role = 'participant'
          WHERE p.class_stretch_id = s.id AND p.completes = 1) AS done
       FROM class_stretches s WHERE s.chat_id IN (${chatIds.map(() => "?").join(",")}) ORDER BY s.announced_at`,
    )
      .bind(...chatIds)
      .all<{ id: number; title: string; announced_at: string; due_text: string | null; due_at: string | null; done: number }>()
  ).results;
}

/** Posts keep the name Telegram showed when they were sent; print the one the board uses now. */
async function withBoardNames(env: Env, posts: StretchPost[]): Promise<StretchPost[]> {
  const chats = [...new Set(posts.map((p) => p.chat_id))];
  if (!chats.length) return posts;
  const rows = (
    await env.DB.prepare(`SELECT chat_id, tg_user_id, display_name FROM telegram_members WHERE display_name IS NOT NULL AND chat_id IN (${chats.map(() => "?").join(",")})`)
      .bind(...chats)
      .all<{ chat_id: number; tg_user_id: number; display_name: string }>()
  ).results;
  const names = new Map(rows.map((r) => [`${r.chat_id}|${r.tg_user_id}`, r.display_name]));
  return posts.map((p) => ({ ...p, author_name: names.get(`${p.chat_id}|${p.tg_user_id}`) ?? p.author_name }));
}

function postLine(p: StretchPost): string {
  const media = p.media ? ` [${JSON.parse(p.media).map((m: any) => m.type).join(", ")}]` : "";
  const what = p.class_stretch_id ? `Stretch [${p.class_stretch_id}]` : p.stretch ? STRETCHES[p.stretch]?.title ?? p.stretch : p.stretch_guess ?? "Stretch not identified";
  return `#${p.id} · ${p.posted_at.slice(0, 16).replace("T", " ")} · ${p.author_name ?? "Someone"} · ${p.kind}${p.completes ? " ✓ completion" : ""} · ${what}${media}\n${(p.text ?? "").trim()}`;
}

async function ownPost(env: Env, me: Member, id: number): Promise<StretchPost> {
  const p = await env.DB.prepare("SELECT * FROM stretch_posts WHERE id = ?").bind(id).first<StretchPost>();
  const mine = await tgUserOf(env, me.id);
  if (!p || !mine || p.tg_user_id !== mine) throw new Error(`Post ${id} isn't one of yours${mine ? "" : " (link your Telegram account first)"}.`);
  return p;
}

/** A class member sees a post at class level; narrower levels need a closer circle with its (linked) author. */
async function canSeePost(env: Env, viewer: Member, p: StretchPost, viewerTg: number | null): Promise<boolean> {
  if (viewerTg !== null && p.tg_user_id === viewerTg) return true;
  if (p.level === "class") return true; // the caller already checked class membership
  if (p.level === "private" || p.tg_user_id === null) return false;
  const authorId = await env.DB.prepare("SELECT member_id FROM telegram_links WHERE tg_user_id = ?").bind(p.tg_user_id).first<{ member_id: string }>();
  if (!authorId) return false;
  const close = await closeness(env, viewer.id, authorId.member_id);
  return !!close && canSee(close.reach, normalizeLevel(p.level));
}

function stretchSlug(raw: unknown): string {
  const want = String(raw ?? "").trim().toLowerCase().replace(/\.md$/, "");
  const slug = Object.keys(STRETCHES).find((k) => k.toLowerCase() === want || STRETCHES[k].title.toLowerCase() === want);
  if (!slug) throw new Error(`No Stretch "${raw}". Stretches: ${Object.keys(STRETCHES).join(", ") || "none yet"}.`);
  return slug;
}

export function connectorUrl(env: Env): string {
  return `${(env.PUBLIC_URL ?? "").replace(/\/$/, "")}/mcp`;
}

/** The goals of owner's that viewer may see, through the closest circle they share. */
/**
 * The goals of owner's that viewer may see: through the closest circle they
 * share, or, with atReach, only what's shared at that circle's level (so a
 * class listing never shows pair-only goals, even to the coach).
 */
export async function visibleGoals(
  env: Env,
  viewer: Member,
  owner: Member,
  atReach?: number,
): Promise<{ goals: Goal[]; coach: boolean; reach: number } | null> {
  const close = await closeness(env, viewer.id, owner.id);
  if (!close) return null;
  const reach = atReach === undefined ? close.reach : Math.max(close.reach, atReach);
  const plan = await getPlan(env, owner.id);
  if (!plan.tracker) return { goals: [], coach: close.viewerIsCoach, reach };
  const vis = await visibilityOf(env, owner.id);
  return { goals: plan.tracker.goals.filter((g) => canSee(reach, levelFor(vis, g.id))), coach: close.viewerIsCoach, reach };
}

/** The summary's numbers as JSON, for drawing a dashboard. */
export function progressData(d: Dataset, goals: Goal[], opts: { reasons?: boolean } = {}) {
  const showReasons = opts.reasons ?? true;
  const t = d.tracker;
  const now = today(t);
  const w = currentWeek(t, now);
  const weeks = totalWeeks(t);
  return {
    person: d.member.name,
    cohort: t.cohort ?? null,
    today: now,
    day: dayNumber(t, now),
    length_days: lengthDays(t),
    week: w,
    total_weeks: weeks,
    status_labels: STATUS_LABEL,
    goals: goals.map((g) => ({
      id: g.id,
      number: g.number,
      kind: g.kind ?? null,
      area: g.area,
      title: g.title,
      weeks: Array.from({ length: weeks }, (_, i) => {
        const gw = goalWeek(t, d.idx, g, i + 1, now);
        return { week: i + 1, status: gw.status, partly_logged: gw.partlyLogged && gw.status !== "unlogged", reasons: showReasons ? gw.reasons : [] };
      }),
      this_week: w >= 1
        ? goalWeek(t, d.idx, g, w, now).habits.map((hw) => ({
            id: hw.habit.id,
            label: hw.habit.label,
            cadence: hw.habit.cadence,
            direction: hw.habit.direction ?? "up",
            value: hw.value,
            base: hw.base,
            stretch: hw.stretch,
            status: hw.status,
            provisional: hw.provisional,
            complete: hw.complete,
            days: hw.cells.filter((c) => c.state !== "outside").map((c) => ({ date: c.date, day: c.day, state: c.state, value: c.value })),
          }))
        : [],
      outcomes: (g.outcomes ?? []).map((o) => {
        const s = outcomeSeries(t, d.idx, o, now);
        const p = outcomeProgress(t, d.idx, o, now);
        return {
          id: o.id,
          label: o.label,
          unit: o.unit ?? null,
          direction: o.direction ?? "up",
          points: s.points,
          band: s.band,
          latest: p.latest,
          goal: p.goal,
          share: p.share,
          projected: p.projected,
          status: p.status,
          note: p.reason,
        };
      }),
    })),
    checkpoints: (t.checkpoints ?? [30, 60, 90]).map((day) => {
      const cp = checkpoint(t, d.idx, day, now);
      const ids = new Set(goals.map((g) => g.id));
      return {
        day,
        date: cp.date,
        reached: cp.reached,
        through_day: cp.throughDay,
        goals: cp.goals
          .filter((gc) => ids.has(gc.goal.id))
          .map((gc) => ({
            goal: gc.goal.id,
            process: gc.process,
            share: gc.share,
            outcomes: gc.outcomes.map((op) => ({ id: op.outcome.id, milestone: op.milestone, reading: op.reading, status: op.status })),
          })),
      };
    }),
  };
}

