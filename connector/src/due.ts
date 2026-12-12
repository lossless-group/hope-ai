// Work out a Stretch's deadline from its wording ("by 4:44 PM on Tuesday",
// "Friday night, November 27, at 11:44 p.m.") and when it was announced.
// Done in code, not by the model: the model reads the wording well and does
// time-zone arithmetic badly. When a post names two deadlines ("reach out by
// Sunday, post by Monday"), the last one is the one that counts.

const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** Minutes east of UTC for a time zone at an instant (e.g. -420 for PDT). */
function offsetMinutes(tz: string, at: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - at) / 60000);
}

/** A wall-clock time in a time zone, as a UTC instant. */
export function zonedTime(tz: string, y: number, mo: number, d: number, h: number, mi: number): Date {
  const guess = Date.UTC(y, mo, d, h, mi);
  let t = guess - offsetMinutes(tz, guess) * 60000;
  t = guess - offsetMinutes(tz, t) * 60000; // settle across a DST change
  return new Date(t);
}

/** The local calendar date (and weekday) of an instant in a time zone. */
function localDate(tz: string, at: Date): { y: number; mo: number; d: number; dow: number } {
  const off = offsetMinutes(tz, at.getTime());
  const l = new Date(at.getTime() + off * 60000);
  return { y: l.getUTCFullYear(), mo: l.getUTCMonth(), d: l.getUTCDate(), dow: l.getUTCDay() };
}

export function parseDue(text: string | null | undefined, announcedAt: string, tz: string): string | null {
  if (!text) return null;
  const s = text.toLowerCase().replace(/\./g, "");
  // Every "10:44 pm" / "4:44pm" / "noon" in the text, with its position.
  const times = [...s.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/g)].map((m) => {
    let h = Number(m[1]) % 12;
    if (m[3] === "pm") h += 12;
    return { at: m.index ?? 0, h, mi: Number(m[2] ?? 0) };
  });
  if (/\bnoon\b/.test(s)) times.push({ at: s.search(/\bnoon\b/), h: 12, mi: 0 });
  if (/\bmidnight\b/.test(s)) times.push({ at: s.search(/\bmidnight\b/), h: 23, mi: 59 });
  const days = [...s.matchAll(new RegExp(`\\b(${DAYS.join("|")})\\b`, "g"))].map((m) => ({ at: m.index ?? 0, dow: DAYS.indexOf(m[1]) }));
  const dates = [...s.matchAll(new RegExp(`\\b(${MONTHS.join("|")})\\s+(\\d{1,2})\\b`, "g"))].map((m) => ({ at: m.index ?? 0, mo: MONTHS.indexOf(m[1]), d: Number(m[2]) }));
  if (!times.length && !days.length && !dates.length) return null;

  const time = times.sort((a, b) => a.at - b.at).at(-1) ?? { h: 23, mi: 59, at: 0 };
  const announced = new Date(announcedAt);
  const a = localDate(tz, announced);

  const date = dates.sort((x, y) => x.at - y.at).at(-1);
  if (date) {
    const y = date.mo < a.mo - 6 ? a.y + 1 : a.y; // "January 3" announced in December
    return zonedTime(tz, y, date.mo, date.d, time.h, time.mi).toISOString();
  }
  const day = days.sort((x, y) => x.at - y.at).at(-1);
  // A named weekday is the next one on or after the announcement; no day means today.
  let ahead = day ? (day.dow - a.dow + 7) % 7 : 0;
  let due = zonedTime(tz, a.y, a.mo, a.d + ahead, time.h, time.mi);
  if (due.getTime() <= announced.getTime()) {
    ahead += day ? 7 : 1;
    due = zonedTime(tz, a.y, a.mo, a.d + ahead, time.h, time.mi);
  }
  return due.toISOString();
}
