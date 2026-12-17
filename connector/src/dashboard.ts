// The live dashboard page behind a signed link (/d/...). Same numbers as
// my_progress format "data"; drawn per references/dashboard-guidelines.md:
// goals × weeks grid, this week, outcome trends against their paced band,
// checkpoints, and a legend that's always visible.

import { fmt, STATUS_LABEL } from "../../references/rendering/dashboard/tracker";
import { progressData } from "./tools";
import type { Dataset } from "./store";
import type { Goal } from "../../references/rendering/dashboard/tracker";
import { clockLine } from "./views";
import { esc, page } from "./pages";

const EXTRA_CSS = `
.grid{border-collapse:separate;border-spacing:3px;font-size:.85rem;width:100%}
.grid th{font-weight:600;color:var(--color-text-soft);text-align:center;padding:2px}
.grid th.goal{text-align:left;min-width:150px;color:var(--color-text)}
.cell{width:26px;height:26px;border-radius:5px;border:1.5px solid transparent;text-align:center;font-size:.7rem;line-height:23px}
.s-stretch{background:var(--color-stretch)}
.s-base{background:var(--color-base)}
.s-miss{border-color:var(--color-miss);background:transparent}
.s-progress{border-color:var(--color-progress);border-style:dashed}
.s-unlogged{background:repeating-linear-gradient(45deg,var(--color-border-strong) 0 3px,transparent 3px 6px)}
.s-future{background:transparent;border-color:var(--color-border-strong);border-style:dotted}
.now{outline:2px solid var(--color-accent);outline-offset:1px}
.legend{display:flex;flex-wrap:wrap;gap:14px;font-size:.85rem;color:var(--color-text-soft);margin:10px 0}
.legend span{display:inline-flex;align-items:center;gap:6px}
.legend .cell{width:16px;height:16px;display:inline-block}
.scroll{overflow-x:auto}
.habit{display:grid;grid-template-columns:minmax(140px,1.3fr) 2fr auto;gap:10px;align-items:center;margin:6px 0;font-size:.92rem}
.bar{position:relative;height:12px;background:var(--tick-off);border-radius:999px;overflow:visible}
.bar .fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px;background:var(--color-base)}
.bar .fill.stretch{background:var(--color-stretch)}
.bar .fill.miss{background:var(--color-accent)}
.bar .mark{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--color-text);opacity:.55}
.chip{font-size:.78rem;padding:2px 9px;border-radius:999px;border:1px solid var(--color-border-strong);white-space:nowrap}
.chip.stretch{background:var(--color-stretch);color:var(--color-stretch-ink);border-color:transparent}
.chip.base{background:var(--color-base);color:var(--color-base-ink);border-color:transparent}
.chip.miss{border-color:var(--color-miss);color:var(--color-miss)}
.chip.bonus{background:var(--color-base);color:var(--color-base-ink)}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.cards .card{margin:0}
.spark{width:100%;height:90px}
.muted{color:var(--color-text-soft)}
.reason{font-size:.82rem;color:var(--color-text-soft);margin:-2px 0 6px 0}
`;

const chipClass = (s: string) => (["stretch", "base", "miss", "bonus"].includes(s) ? s : "");

export function dashboardPage(d: Dataset, goals: Goal[], opts: { own: boolean; reasons: boolean }): string {
  const data = progressData(d, goals, { reasons: opts.reasons });
  const title = `${d.member.name}'s PSP`;
  const weeks = data.total_weeks;

  const head = `<tr><th class="goal"></th>${Array.from({ length: weeks }, (_, i) => `<th>W${i + 1}</th>`).join("")}</tr>`;
  const rows = data.goals
    .map(
      (g) =>
        `<tr><th class="goal">${g.number}. ${esc(g.area)}</th>${g.weeks
          .map(
            (w) =>
              `<td><div class="cell s-${w.status}${w.week === data.week ? " now" : ""}" title="Week ${w.week}: ${esc(STATUS_LABEL[w.status])}${w.partly_logged ? " (partly logged)" : ""}${w.reasons.length ? " · " + esc(w.reasons.join("; ")) : ""}">${w.partly_logged ? "*" : w.reasons.length ? "ⓘ" : ""}</div></td>`,
          )
          .join("")}</tr>`,
    )
    .join("");

  const legend = `<div class="legend">${(["stretch", "base", "miss", "progress", "unlogged", "future"] as const)
    .map((s) => `<span><i class="cell s-${s}"></i>${STATUS_LABEL[s]}</span>`)
    .join("")}<span>* partly logged</span><span>Base met is a win. A day not logged is never a miss.</span></div>`;

  const thisWeek = data.week >= 1
    ? data.goals
        .map((g) => {
          const habits = g.this_week
            .map((h) => {
              const top = Math.max(h.stretch ?? 0, h.base ?? 0, h.value, 1);
              const pct = Math.min(100, (h.value / top) * 100);
              const st = h.complete ? h.status : h.provisional ?? h.status;
              const fillCls = st === "stretch" ? "stretch" : st === "miss" && h.complete ? "miss" : "";
              const marks = [h.base, h.stretch]
                .filter((x): x is number => typeof x === "number" && x > 0)
                .map((x) => `<i class="mark" style="left:${Math.min(100, (x / top) * 100)}%"></i>`)
                .join("");
              const bar = h.direction === "down" ? `limit ${fmt(h.stretch)}` : `base ${fmt(h.base)} · stretch ${fmt(h.stretch)}`;
              const label = h.complete ? STATUS_LABEL[h.status] : h.provisional ? `${STATUS_LABEL[h.provisional]} so far` : "In progress";
              return `<div class="habit"><div>${esc(h.label)}<div class="small">${fmt(h.value)} · ${bar}</div></div><div class="bar"><i class="fill ${fillCls}" style="width:${pct}%"></i>${marks}</div><span class="chip ${chipClass(st)}">${esc(label)}</span></div>`;
            })
            .join("");
          return `<h3>${g.number}. ${esc(g.area)}: ${esc(g.title)}</h3>${habits || '<p class="muted">No habits this week.</p>'}`;
        })
        .join("")
    : `<p class="muted">Day 1 hasn't started yet.</p>`;

  const outcomes = data.goals
    .flatMap((g) => g.outcomes.map((o) => ({ g, o })))
    .map(({ o }) => {
      const pts = o.points as { day: number; value: number }[];
      const band = o.band as { day: number; lo: number; hi: number }[];
      const u = o.unit ? ` ${esc(o.unit)}` : "";
      const vals = [...pts.map((p) => p.value), ...band.flatMap((b) => [b.lo, b.hi])];
      let svg = '<p class="muted small">No readings yet.</p>';
      if (pts.length) {
        const maxDay = Math.max(data.length_days, ...pts.map((p) => p.day));
        const lo = Math.min(...vals);
        const hi = Math.max(...vals);
        const pad = (hi - lo || 1) * 0.15;
        const x = (day: number) => 8 + ((day - 1) / Math.max(maxDay - 1, 1)) * 284;
        const y = (v: number) => 82 - ((v - (lo - pad)) / (hi - lo + 2 * pad)) * 74;
        const bandPath = band.length > 1 ? `<path d="M${band.map((b) => `${x(b.day)},${y(b.hi)}`).join("L")}L${[...band].reverse().map((b) => `${x(b.day)},${y(b.lo)}`).join("L")}Z" fill="var(--color-accent-wash)" opacity=".7"/>` : "";
        const line = `<path d="M${pts.map((p) => `${x(p.day)},${y(p.value)}`).join("L")}" fill="none" stroke="var(--color-stretch)" stroke-width="2.5" stroke-linejoin="round"/>`;
        const dots = pts.map((p) => `<circle cx="${x(p.day)}" cy="${y(p.value)}" r="3" fill="var(--color-stretch)"><title>Day ${p.day}: ${fmt(p.value)}${u}</title></circle>`).join("");
        svg = `<svg class="spark" viewBox="0 0 300 90" preserveAspectRatio="none" role="img" aria-label="${esc(o.label)} readings">${bandPath}${line}${dots}</svg>`;
      }
      const latest = o.latest ? `${fmt(o.latest.value)}${u}` : "—";
      const goal = o.goal ? `Day ${o.goal.day} goal ${fmt(o.goal.value)}${u}` : "Not paced yet";
      const share = o.share === null ? "" : ` · ${Math.round(o.share * 100)}% of the way`;
      return `<div class="card"><b>${esc(o.label)}</b> <span class="muted">${latest}</span><div class="small">${goal}${share}${o.projected !== null ? ` · at this rate ${fmt(o.projected)}${u}` : ""}</div>${svg}<div class="small">Shaded: the paced band. A trend, scored only at checkpoints.</div></div>`;
    })
    .join("");

  const cps = data.checkpoints
    .map((cp) => {
      const goalsHtml = cp.goals
        .map((gc) => {
          const g = data.goals.find((x) => x.id === gc.goal)!;
          const outs = gc.outcomes
            .map((op) => {
              const o = g.outcomes.find((x) => x.id === op.id);
              return `<div class="small">${esc(o?.label ?? op.id)}: ${op.reading ? fmt((op.reading as any).value) : "no reading"} → ${esc(STATUS_LABEL[op.status as keyof typeof STATUS_LABEL])}</div>`;
            })
            .join("");
          return `<div style="margin:6px 0"><b>${g.number}. ${esc(g.area)}</b> <span class="chip">${esc(STATUS_LABEL[gc.process as keyof typeof STATUS_LABEL])}${gc.share !== null ? ` · ${Math.round(gc.share * 100)}%` : ""}</span>${outs}</div>`;
        })
        .join("");
      const when = cp.reached ? "" : data.day >= 1 ? ` <span class="small">(so far, through Day ${cp.through_day})</span>` : "";
      return `<div class="card"><b>Day ${cp.day}</b>${when}${goalsHtml}</div>`;
    })
    .join("");

  return page(
    title,
    `<h1>${esc(title)}</h1>
<p class="lede">${esc(clockLine(d.tracker))}</p>
${opts.own ? "" : `<p class="small">Showing the goals ${esc(d.member.name)} has shared with you.</p>`}
<h2>The 100 days</h2>
<div class="scroll"><table class="grid">${head}${rows}</table></div>${legend}
<h2>This week${data.week >= 1 ? ` (Week ${data.week})` : ""}</h2>${thisWeek}
${outcomes ? `<h2>Outcomes</h2><div class="cards">${outcomes}</div>` : ""}
<h2>Checkpoints</h2><div class="cards">${cps}</div>
<p class="small" style="margin-top:32px">Hope AI · updated live from the member's log. Private link: don't post it publicly.</p>`,
    EXTRA_CSS,
  );
}
