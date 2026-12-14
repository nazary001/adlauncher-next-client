// Scheduled ("deferred") launches — the pure half: the time rules the browser and the server agree
// on, the day / time arithmetic of the picker and the words a scheduled row shows. No React, no I/O
// (loadable by `node --test`).
//
// How a scheduled launch works: it is an ordinary job of the server launch queue whose `not_before`
// lies in the future (lib/launch-queue-store claims a job only once that moment has passed) and
// whose `sched_at` remembers the moment the buyer asked for. The every-minute sweep
// (/api/launch-queue/cron) starts its lane within a minute of that moment — the tab may be closed,
// a deploy may land in between. Everything a launch is checked against (the account limit, the
// token, the landing) is checked when it RUNS, exactly as for a launch pressed by hand.

/** The picker refuses a moment closer than this — "in a minute" is just Launch. */
export const SCHEDULE_MIN_LEAD_MS = 2 * 60_000;

/**
 * How far ahead a launch may be scheduled. The limit is the creative store: an uploaded file lives
 * 14 days and a re-attached one may already be 9 days old (lib/creative-url
 * CREATIVE_REUSE_MAX_AGE_MS), so only 5 days are certain when it is attached — 3 days of waiting
 * leave two of margin for a card that sat on the board first. A longer wait could reach the launch
 * with its creative gone.
 */
export const SCHEDULE_MAX_AHEAD_MS = 3 * 24 * 3_600_000;
export const SCHEDULE_MAX_AHEAD_DAYS = 3;

/** The server's slack on both ends: creatives may still be uploading between the click and the
 *  hand-off, and two clocks never agree to the second. */
export const SCHEDULE_SLACK_MS = 15 * 60_000;

/**
 * The server's reading of a scheduled hand-off's `at` (epoch ms). A hand-off that says "scheduled"
 * must carry a usable moment — it is never quietly launched at once instead:
 *   · not a whole positive number            → bad_schedule
 *   · further ahead than the horizon + slack → schedule_too_far
 *   · more than the slack in the past        → schedule_passed (a stale Retry of an old hand-off)
 * A moment that passed only just (the uploads took longer than the lead) is kept: the job is due
 * at once and its row still says when it was meant for.
 */
export function parseScheduleAt(raw: unknown, now: number): { ok: true; at: number } | { ok: false; error: string } {
  if (typeof raw !== "number" || !Number.isFinite(raw) || !Number.isInteger(raw) || raw <= 0) {
    return { ok: false, error: "bad_schedule — the scheduled time is missing or invalid" };
  }
  if (raw > now + SCHEDULE_MAX_AHEAD_MS + SCHEDULE_SLACK_MS) {
    return { ok: false, error: `schedule_too_far — a launch can be scheduled at most ${SCHEDULE_MAX_AHEAD_DAYS} days ahead` };
  }
  if (raw < now - SCHEDULE_SLACK_MS) {
    return { ok: false, error: "schedule_passed — the scheduled time has already passed; set a new time on the board and launch again" };
  }
  return { ok: true, at: raw };
}

/** Why the picked moment cannot be used right now — the sentence under the picker; null = fine. */
export function scheduleProblem(at: number | null, now: number): string | null {
  if (at == null || !Number.isFinite(at)) return "Pick a date and a time.";
  if (at < now + SCHEDULE_MIN_LEAD_MS) return "That time has passed or is less than 2 minutes away — pick a later one.";
  if (at > now + SCHEDULE_MAX_AHEAD_MS) return `A launch can be scheduled at most ${SCHEDULE_MAX_AHEAD_DAYS} days ahead (uploaded creatives are not kept longer).`;
  return null;
}

// ---- the picker's day / time arithmetic (the BROWSER's own time zone: `Date` local getters) ----

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** Local calendar day of a moment as YYYY-MM-DD. */
export function dayKeyOf(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Local wall-clock time of a moment as HH:MM. */
export function hhmmOf(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** A local day (YYYY-MM-DD) + a wall-clock time (HH:MM) → epoch ms; null when either is malformed
 *  or names a moment that does not exist (31.02, 25:00). */
export function atOf(dayKey: string, hhmm: string): number | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey ?? ""));
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm ?? "").trim());
  if (!d || !t) return null;
  const [y, mo, da, h, mi] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])];
  if (mo < 1 || mo > 12 || da < 1 || da > 31 || h > 23 || mi > 59) return null;
  const date = new Date(y, mo - 1, da, h, mi, 0, 0);
  // `new Date` rolls an impossible day over (31.02 → 03.03) — that is not what was picked.
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== da) return null;
  const ms = date.getTime();
  return Number.isFinite(ms) ? ms : null;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** Whole local calendar days from `now`'s day to `at`'s day (0 = today, 1 = tomorrow, −1 = yesterday). */
export function dayDistance(at: number, now: number): number {
  const a = new Date(at);
  const n = new Date(now);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(a) - day(n)) / 86_400_000);
}

export type ScheduleDay = { key: string; label: string; sub: string };

/** The days the picker offers: today and the next SCHEDULE_MAX_AHEAD_DAYS, each with a short label
 *  ("Today", "Tomorrow", "Wed") and its date ("17 Dec"). */
export function scheduleDays(now: number): ScheduleDay[] {
  const base = new Date(now);
  const out: ScheduleDay[] = [];
  for (let i = 0; i <= SCHEDULE_MAX_AHEAD_DAYS; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i, 12, 0, 0, 0);
    out.push({
      key: dayKeyOf(d.getTime()),
      label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : WEEKDAYS[d.getDay()],
      sub: `${d.getDate()} ${MONTHS[d.getMonth()]}`,
    });
  }
  return out;
}

/** "today 18:30" · "tomorrow 03:00" · "Wed 17 Dec, 03:00" — a moment in the viewer's own time. */
export function scheduleWhen(at: number, now: number): string {
  const d = new Date(at);
  const time = hhmmOf(at);
  const dist = dayDistance(at, now);
  if (dist === 0) return `today ${time}`;
  if (dist === 1) return `tomorrow ${time}`;
  if (dist === -1) return `yesterday ${time}`;
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}, ${time}`;
}

/** "in 12 min" · "in 5 h 12 min" · "in 2 d 3 h" · "any moment now" (the time has come; the sweep
 *  starts the lane within a minute). */
export function scheduleIn(at: number, now: number): string {
  const ms = at - now;
  if (ms < 45_000) return "any moment now";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) return m ? `in ${h} h ${m} min` : `in ${h} h`;
  const d = Math.floor(h / 24);
  const hh = h % 24;
  return hh ? `in ${d} d ${hh} h` : `in ${d} d`;
}

/** The viewer's time zone as the picker names it: "GMT+2 · Europe/Kyiv" (the zone name only when
 *  the browser knows one). */
export function zoneLabel(now: number = Date.now()): string {
  const off = -new Date(now).getTimezoneOffset();
  const sign = off < 0 ? "−" : "+";
  const abs = Math.abs(off);
  const gmt = `GMT${sign}${Math.floor(abs / 60)}${abs % 60 ? `:${pad2(abs % 60)}` : ""}`;
  let name = "";
  try {
    name = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    name = "";
  }
  return name && name !== "UTC" ? `${gmt} · ${name}` : gmt;
}

// ---- the account launch limit, for a wave that will run later ----

/** Launches already scheduled on an ad account, grouped by the moment they are due. */
export type ScheduledDemand = { account: string; at: number; n: number };

/** The shape check of the `scheduled` list GET /api/acct-limit answers with. */
export function asScheduledDemand(raw: unknown): ScheduledDemand[] {
  if (!Array.isArray(raw)) return [];
  const out: ScheduledDemand[] = [];
  for (const x of raw) {
    if (!x || typeof x !== "object") continue;
    const r = x as { account?: unknown; at?: unknown; n?: unknown };
    const account = String(r.account ?? "").replace(/^act_/, "");
    const at = Number(r.at);
    const n = Number(r.n);
    if (!account || !Number.isFinite(at) || !Number.isFinite(n) || n <= 0) continue;
    out.push({ account, at, n });
  }
  return out;
}

/**
 * How many already-scheduled launches would share one limit window with a launch of `account` at
 * `at`: everything of that account due less than a window away, on either side. The real window is
 * anchored at whichever launch runs first, so this counts a little wide — a board gate only; the
 * server's slot claim at run time is the authority.
 */
export function scheduledAround(list: readonly ScheduledDemand[], account: string, at: number, windowMs: number): number {
  const id = String(account ?? "").replace(/^act_/, "");
  if (!id) return 0;
  let n = 0;
  for (const x of list) if (x.account === id && Math.abs(x.at - at) < windowMs) n += x.n;
  return n;
}

/** The server's limit picture (GET /api/acct-limit), as much of it as a scheduled launch is judged by. */
export type LimitPicture = {
  /** Accounts with an open window: launches counted in it and the moment it resets (server clock). */
  accounts: Record<string, { count: number; resetAt: number }>;
  /** Jobs waiting on the server that are due within one window from now, per account. */
  queued: Record<string, number>;
  /** Launches scheduled further ahead than that. */
  scheduled: readonly ScheduledDemand[];
};

/**
 * What a launch of `account` scheduled for `at` would have to share its limit window with:
 *  - launches scheduled less than a window away from it;
 *  - the window that is open NOW, when it will still be open at `at`;
 *  - the jobs due within the coming window, when `at` falls less than a window after them.
 * Counts a little wide on purpose (see scheduledAround) — it is the board's gate, not the claim.
 */
export function scheduledLoad(pic: LimitPicture, account: string, at: number, serverNow: number, windowMs: number): number {
  const id = String(account ?? "").replace(/^act_/, "");
  if (!id) return 0;
  let n = scheduledAround(pic.scheduled, id, at, windowMs);
  const open = pic.accounts[id];
  if (open && open.resetAt > serverNow && open.resetAt > at) n += open.count;
  if (at < serverNow + 2 * windowMs) n += pic.queued[id] ?? 0;
  return n;
}

// ---- "as of this click" readers ----
// For event handlers only (a click, a hand-off answer): they read the clock, so a render must not
// call them — a render takes its clock from state (components/schedule-picker useSchedule).

/** scheduleWhen against the clock of this very moment. */
export function scheduleWhenFromNow(at: number): string {
  return scheduleWhen(at, Date.now());
}

/** The whole minute `addMin` minutes from now, rounded UP: "+30 min" at 14:07:40 means 14:38 — not
 *  a moment that reads 14:37 and is already 20 seconds short of half an hour. */
export function minuteFromNow(addMin: number): number {
  return Math.ceil((Date.now() + addMin * 60_000) / 60_000) * 60_000;
}

// ---- "Launch now" on a launch that was dated for another day ----
//
// A scheduled launch is NAMED for the day it is meant to be born on: Facebook cards carry the
// team's (Kyiv) day in the fixed prefix "[DD/MM] (MO) - …", a TikTok shot carries LION's (São
// Paulo) day at the head of its name suffix "DD.MM - buyer - …". Sent early with "Launch now" it is
// born TODAY — left as it was, the campaign would sit in every by-day list under a day it never ran
// on. HS names are built by the server at run time and need nothing.

const dayMonthIn = (t: number, timeZone: string): { day: string; month: string } => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, day: "2-digit", month: "2-digit" }).formatToParts(new Date(t));
  return { day: parts.find((p) => p.type === "day")?.value ?? "01", month: parts.find((p) => p.type === "month")?.value ?? "01" };
};
const asRecord = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/**
 * The job's body and row with the day in the name moved from the scheduled day to today — or null
 * when there is nothing to move (same day, a name without a date, a date that is not the scheduled
 * day's: such a name was not dated by the board and is not ours to touch). Pure; never mutates.
 */
export function redatedForNow(job: { body: unknown; row: unknown }, schedAt: number, now: number): { body: Record<string, unknown>; row: Record<string, unknown> } | null {
  const body = asRecord(job.body);
  if (!body || !Number.isFinite(schedAt) || !Number.isFinite(now)) return null;
  const row = asRecord(job.row) ?? {};
  const rowName = typeof row.name === "string" ? row.name : null;

  // Facebook (MO / AIF / AV / VC): the dated prefix of the card.
  const campaign = asRecord(body.campaign);
  const prefix = campaign && typeof campaign.namePrefix === "string" ? campaign.namePrefix : null;
  const pm = prefix ? /^\[(\d{2})([./])(\d{2})\]/.exec(prefix) : null;
  if (campaign && prefix && pm) {
    const was = dayMonthIn(schedAt, "Europe/Kyiv");
    const is = dayMonthIn(now, "Europe/Kyiv");
    if (pm[1] !== was.day || pm[3] !== was.month || (was.day === is.day && was.month === is.month)) return null;
    const oldHead = pm[0];
    const newHead = `[${is.day}${pm[2]}${is.month}]`;
    return {
      body: { ...body, campaign: { ...campaign, namePrefix: newHead + prefix.slice(oldHead.length) } },
      row: rowName != null && rowName.startsWith(oldHead) ? { ...row, name: newHead + rowName.slice(oldHead.length) } : row,
    };
  }

  // TikTok fresh launch: the head of our name suffix.
  const wire = asRecord(body.wire);
  const suffix = wire && typeof wire.name_suffix === "string" ? wire.name_suffix : null;
  const sm = suffix ? /^(\d{2})\.(\d{2})(?= - )/.exec(suffix) : null;
  if (wire && suffix && sm) {
    const was = dayMonthIn(schedAt, "America/Sao_Paulo");
    const is = dayMonthIn(now, "America/Sao_Paulo");
    if (sm[1] !== was.day || sm[2] !== was.month || (was.day === is.day && was.month === is.month)) return null;
    const newSuffix = `${is.day}.${is.month}${suffix.slice(sm[0].length)}`;
    const newWire = { ...wire, name_suffix: newSuffix };
    const at = rowName != null ? rowName.lastIndexOf(suffix) : -1;
    return {
      // `rowKey` is the wire without its reference (lib/tiktok-wave rowKeyOf): identical copies of a
      // wave share one refusal check, and a copy sent early is no longer identical to those that wait.
      body: { ...body, wire: newWire, ...(typeof body.rowKey === "string" ? { rowKey: JSON.stringify({ ...newWire, client_reference: undefined }) } : {}) },
      row: rowName != null && at >= 0 ? { ...row, name: rowName.slice(0, at) + newSuffix + rowName.slice(at + suffix.length) } : row,
    };
  }
  return null;
}
