// Text views of a member's progress, built on the rollups in tracker.ts (the
// same code as the mpstaton.com dashboard). The connector returns these to the
// assistant; the HTML dashboard (dashboard.ts) draws the same numbers.

import {
  STATUS_LABEL,
  addDays,
  checkpoint,
  currentWeek,
  dayNumber,
  fmt,
  formatMilestone,
  goalWeek,
  isDeload,
  lengthDays,
  outcomeProgress,
  shortDate,
  todayIso,
  totalWeeks,
  weekDates,
  weekday,
  type Goal,
  type GoalWeekStatus,
  type HabitWeek,
  type LogIndex,
  type Tracker,
} from "../../references/rendering/dashboard/tracker";
import type { Dataset } from "./store";

export const CELL: Record<GoalWeekStatus, string> = {
  stretch: "●",
  base: "◑",
  miss: "○",
  progress: "◌",
  unlogged: "·",
  future: " ",
};

export const LEGEND =
  "● Stretch hit · ◑ Base met (a win) · ○ Below base · ◌ In progress · · Not logged (never a miss) · * partly logged";

export function today(t: Tracker): string {
  return todayIso(t);
}

/** Where the member is in their 100 days, in one line. */
export function clockLine(t: Tracker, now = today(t)): string {
  const day = dayNumber(t, now);
  const len = lengthDays(t);
  if (day < 1) return `Day 1 is ${shortDate(String(t.day_one))} (${1 - day} days away).`;
  if (day > len) return `The ${len} days ended ${shortDate(addDays(String(t.day_one), len - 1))}.`;
  const w = currentWeek(t, now);
  const deload = isDeload(t, w) ? " (deload week)" : "";
  return `Today is ${weekday(now)} ${shortDate(now)}: Day ${day} of ${len}, Week ${w} of ${totalWeeks(t)}${deload}. ${sundayLine(now)}`;
}

/** The weekly form is due Sunday afternoon. */
export function sundayLine(now: string): string {
  const dow = new Date(`${now}T00:00:00Z`).getUTCDay();
  if (dow === 0) return "The weekly form is due this afternoon.";
  const sunday = addDays(now, 7 - dow);
  return `The weekly form is due Sunday ${shortDate(sunday)}, afternoon.`;
}

const unitOf = (h: HabitWeek["habit"]) =>
  h.unit ?? (h.measure === "minutes" ? "min" : h.measure === "hours" ? "h" : h.measure === "check" && h.cadence === "daily" ? "days" : "");

export function habitLine(hw: HabitWeek, showReasons = true): string {
  const h = hw.habit;
  const u = unitOf(h);
  const bar =
    h.direction === "down"
      ? hw.stretch === null
        ? "no limit this week"
        : `limit ${fmt(hw.stretch)}`
      : hw.base === null && hw.stretch === null
        ? "optional this week"
        : `base ${fmt(hw.base)}, stretch ${fmt(hw.stretch)}`;
  const status = hw.complete ? STATUS_LABEL[hw.status] : `${STATUS_LABEL.progress}${hw.provisional ? ` (${STATUS_LABEL[hw.provisional].toLowerCase()} so far)` : ""}`;
  const window = hw.window.length > 1 ? ` [Weeks ${hw.window[0]}–${hw.window[hw.window.length - 1]}]` : "";
  const partly = hw.partlyLogged && hw.loggedDays > 0 ? ", partly logged" : "";
  const reason = showReasons && hw.reason ? `\n      reason: ${hw.reason}` : "";
  return `  - ${h.label} (${h.id}): ${fmt(hw.value)}${u ? " " + u : ""} · ${bar}${window} → ${status}${partly}${reason}`;
}

/** The detailed week, for the member. */
export function weekView(d: Dataset, week: number, opts: { notes?: boolean } = {}): string {
  const t = d.tracker;
  const now = today(t);
  const dates = weekDates(t, week);
  if (!dates.length) return `Week ${week} isn't part of the plan (Weeks 1–${totalWeeks(t)}).`;
  const head = `Week ${week} · Days ${dayNumber(t, dates[0])}–${dayNumber(t, dates[dates.length - 1])} · ${shortDate(dates[0])}–${shortDate(dates[dates.length - 1])}${isDeload(t, week) ? " · deload" : ""}`;
  const lines = [head];

  // Which days are logged at all.
  const dayRow = dates
    .map((date) => {
      const logged = d.idx.days.has(date);
      const mark = date > now ? "–" : logged ? "✓" : "·";
      return `${weekday(date)} ${shortDate(date)} ${mark}`;
    })
    .join(" | ");
  lines.push(`Days logged (✓ logged, · not logged yet, – ahead): ${dayRow}`);

  for (const g of t.goals) {
    const gw = goalWeek(t, d.idx, g, week, now);
    lines.push("", `Goal ${g.number} · ${g.area}: ${g.title} → ${STATUS_LABEL[gw.status]}${gw.partlyLogged ? " (partly logged)" : ""}`);
    for (const hw of gw.habits) {
      lines.push(habitLine(hw));
      if (hw.habit.cadence === "daily") {
        const cells = hw.cells
          .filter((c) => c.state !== "outside")
          .map((c) => {
            const v = c.state === "done" ? (hw.habit.measure === "check" ? "✓" : fmt(c.value)) : c.state === "not-done" ? "✗" : c.state === "future" ? "–" : "·";
            return `${weekday(c.date)} ${v}${c.missedTwice ? "!" : ""}`;
          })
          .join("  ");
        lines.push(`      ${cells}`);
        if (hw.cells.some((c) => c.missedTwice)) lines.push("      ! two logged misses in a row: never miss twice");
      }
    }
    const goalReason = d.logs.find((l) => l.week === week)?.reasons?.[g.id];
    if (goalReason) lines.push(`  reason (goal): ${goalReason}`);
  }

  const log = d.logs.find((l) => l.week === week);
  if (log?.readings?.length) {
    lines.push("", "Outcome readings this week (a trend, not a grade):");
    for (const r of log.readings) {
      const parts = Object.entries(r)
        .filter(([k]) => k !== "date")
        .map(([k, v]) => `${outcomeLabel(t, k)} ${v}`);
      lines.push(`  - ${r.date}: ${parts.join(", ")}`);
    }
  } else if (week <= currentWeek(t, now)) {
    lines.push("", "No outcome readings logged for this week yet (log them at the Sunday session).");
  }

  if (opts.notes && log?.days) {
    const notes = Object.entries(log.days)
      .filter(([, e]) => e && typeof e.note === "string")
      .map(([date, e]) => `  - ${date}: ${(e as Record<string, unknown>).note}`);
    if (notes.length) lines.push("", "Notes:", ...notes);
  }
  return lines.join("\n");
}

function outcomeLabel(t: Tracker, id: string): string {
  for (const g of t.goals) for (const o of g.outcomes ?? []) if (o.id === id) return o.label;
  return id;
}

/** Goals × weeks grid, one line per goal. */
export function grid(t: Tracker, idx: LogIndex, goals: Goal[], now: string): string[] {
  const weeks = totalWeeks(t);
  const header = "               " + Array.from({ length: weeks }, (_, i) => `W${i + 1}`.padEnd(4)).join("");
  const rows = goals.map((g) => {
    const cells = Array.from({ length: weeks }, (_, i) => {
      const gw = goalWeek(t, idx, g, i + 1, now);
      return `${CELL[gw.status]}${gw.partlyLogged && gw.status !== "unlogged" ? "*" : " "}`.padEnd(4);
    }).join("");
    return `Goal ${g.number} ${g.area.slice(0, 8).padEnd(9)}${cells}`;
  });
  return [header, ...rows];
}

export function nextCheckpoint(t: Tracker, now: string): number | null {
  const day = dayNumber(t, now);
  const cps = t.checkpoints ?? [30, 60, 90];
  return cps.find((c) => c >= day) ?? null;
}

export function checkpointLines(d: Dataset, day: number, goals: Goal[]): string[] {
  const t = d.tracker;
  const cp = checkpoint(t, d.idx, day, today(t));
  const ids = new Set(goals.map((g) => g.id));
  const lines = [`Day ${day} checkpoint (${shortDate(cp.date)}${cp.reached ? "" : `, numbers through Day ${cp.throughDay}`}):`];
  for (const gc of cp.goals.filter((x) => ids.has(x.goal.id))) {
    const share = gc.share === null ? "" : ` (${Math.round(gc.share * 100)}% of paced stretch)`;
    lines.push(`  Goal ${gc.goal.number} · ${gc.goal.area}: process ${STATUS_LABEL[gc.process]}${share}`);
    for (const op of gc.outcomes) {
      const reading = op.reading ? `${fmt(op.reading.value)} on ${shortDate(op.reading.date)}` : "no reading";
      lines.push(`    ${op.outcome.label}: ${reading} vs milestone ${formatMilestone(op.milestone, op.outcome.unit)} → ${STATUS_LABEL[op.status]}`);
    }
  }
  return lines;
}

export function outcomeLines(d: Dataset, goals: Goal[]): string[] {
  const t = d.tracker;
  const now = today(t);
  const lines: string[] = [];
  for (const g of goals) {
    for (const o of g.outcomes ?? []) {
      const p = outcomeProgress(t, d.idx, o, now);
      const u = o.unit ? ` ${o.unit}` : "";
      if (!p.latest) {
        lines.push(`  ${o.label}: ${p.reason ?? "no readings yet"}`);
        continue;
      }
      const from = p.baseline ? `from ${fmt(p.baseline.value)}${u}` : "";
      const share = p.share === null ? "" : `, ${Math.round(p.share * 100)}% of the way to ${fmt(p.goal?.value)}${u}`;
      const proj = p.projected === null ? "" : `; at this rate ${fmt(p.projected)}${u} by Day ${p.goal?.day} (${STATUS_LABEL[p.status].toLowerCase()})`;
      lines.push(`  ${o.label}: ${fmt(p.latest.value)}${u} ${from}${share}${proj}`);
    }
  }
  return lines;
}

/** The summary: what a coach reads in under a minute. */
export function summaryView(d: Dataset, opts: { goals?: Goal[]; title?: string; reasons?: boolean } = {}): string {
  const showReasons = opts.reasons ?? true;
  const t = d.tracker;
  const now = today(t);
  const goals = opts.goals ?? t.goals;
  const w = currentWeek(t, now);
  const lines = [opts.title ?? `${d.member.name}'s PSP${t.cohort ? ` · ${t.cohort}` : ""}`, clockLine(t, now), ""];
  if (!goals.length) return [...lines, "No goals shared."].join("\n");

  lines.push("Goals × weeks:", ...grid(t, d.idx, goals, now), LEGEND, "");
  lines.push("Goals:");
  for (const g of goals) lines.push(`  Goal ${g.number} · ${g.kind ? g.kind + " · " : ""}${g.area}: ${g.title}`);

  if (w >= 1) {
    lines.push("", `This week so far (Week ${w}):`);
    for (const g of goals) {
      const gw = goalWeek(t, d.idx, g, w, now);
      lines.push(`  Goal ${g.number} · ${g.area} → ${STATUS_LABEL[gw.status]}`);
      for (const hw of gw.habits) lines.push("  " + habitLine(hw, showReasons));
    }
    if (w > 1) {
      lines.push("", `Last week (Week ${w - 1}):`);
      for (const g of goals) {
        const gw = goalWeek(t, d.idx, g, w - 1, now);
        lines.push(`  Goal ${g.number} · ${g.area} → ${STATUS_LABEL[gw.status]}${gw.partlyLogged && gw.status !== "unlogged" ? " (partly logged)" : ""}${showReasons && gw.reasons.length ? ` · ${gw.reasons.join("; ")}` : ""}`);
      }
    }
  }

  const out = outcomeLines(d, goals);
  if (out.length) lines.push("", "Outcomes (read weekly as a trend; scored only at checkpoints):", ...out);

  const cps = t.checkpoints ?? [30, 60, 90];
  const day = dayNumber(t, now);
  for (const c of cps.filter((c) => c <= day)) lines.push("", ...checkpointLines(d, c, goals));
  const next = nextCheckpoint(t, now);
  if (next !== null && day >= 1) lines.push("", ...checkpointLines(d, next, goals));
  return lines.join("\n");
}
