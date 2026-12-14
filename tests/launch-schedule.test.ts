// Node's built-in runner (v24 strips types natively): `node --test tests/launch-schedule.test.ts`.
// Scheduled launches (lib/launch-schedule.ts and the places that read it): which moments are
// accepted, how the picker's day + time become a moment and back, the plain-words labels, the
// hand-off shape a scheduled wave rides in, the limit picture a scheduled wave is judged by, and
// the name's day. No store, no network — every clock is injected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SCHEDULE_MAX_AHEAD_DAYS,
  SCHEDULE_MAX_AHEAD_MS,
  SCHEDULE_MIN_LEAD_MS,
  SCHEDULE_SLACK_MS,
  asScheduledDemand,
  atOf,
  dayDistance,
  dayKeyOf,
  hhmmOf,
  parseScheduleAt,
  redatedForNow,
  scheduleDays,
  scheduleIn,
  scheduleProblem,
  scheduleWhen,
  scheduledAround,
  scheduledLoad,
} from "../lib/launch-schedule.ts";
import { type EnqueueInput, type QueueJob, parseEnqueue, queuedRow } from "../lib/launch-queue-types.ts";
import { isHeldForSchedule } from "../lib/task-view.ts";
import { type Campaign, withNameDay } from "../lib/types.ts";
import { initialHandoffState, reduceBegin } from "../components/handoff-core.ts";

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// A fixed "now" built from LOCAL parts, so the day arithmetic below holds in any zone the tests run in.
const NOW = new Date(2026, 11, 14, 12, 0, 0, 0).getTime(); // 14 Dec 2026, 12:00 local

// ---------------------------------------------------------------------------
// the server's verdict on a moment
// ---------------------------------------------------------------------------

test("parseScheduleAt: a moment ahead of now, within the horizon, is taken as is", () => {
  assert.deepEqual(parseScheduleAt(NOW + HOUR, NOW), { ok: true, at: NOW + HOUR });
  assert.deepEqual(parseScheduleAt(NOW + SCHEDULE_MAX_AHEAD_MS, NOW), { ok: true, at: NOW + SCHEDULE_MAX_AHEAD_MS });
  // the picker allows exactly the horizon; the clocks of the tab and the server may differ a little
  assert.equal(parseScheduleAt(NOW + SCHEDULE_MAX_AHEAD_MS + SCHEDULE_SLACK_MS, NOW).ok, true);
});

test("parseScheduleAt: a moment that slipped into the past during the hand-off still launches — one much older does not", () => {
  // the buyer picked "in 2 minutes", the creatives took 3 to upload: launch it, do not refuse it
  const slipped = parseScheduleAt(NOW - 5 * MIN, NOW);
  assert.equal(slipped.ok, true);
  assert.equal(parseScheduleAt(NOW - SCHEDULE_SLACK_MS, NOW).ok, true);
  const gone = parseScheduleAt(NOW - SCHEDULE_SLACK_MS - 1, NOW);
  assert.equal(gone.ok, false);
  assert.match((gone as { error: string }).error, /^schedule_passed/);
});

test("parseScheduleAt: too far ahead and not-a-moment are refused with their own codes", () => {
  const far = parseScheduleAt(NOW + SCHEDULE_MAX_AHEAD_MS + SCHEDULE_SLACK_MS + 1, NOW);
  assert.match((far as { error: string }).error, /^schedule_too_far/);
  // a moment is a whole number of milliseconds — a string, even of digits, is not one
  for (const junk of [undefined, null, "", "tomorrow", String(NOW + HOUR), Number.NaN, Number.POSITIVE_INFINITY, {}, [], true, -5, 0, NOW + 0.5]) {
    const r = parseScheduleAt(junk, NOW);
    assert.equal(r.ok, false, `expected a refusal for ${String(junk)}`);
    assert.match((r as { error: string }).error, /^bad_schedule/);
  }
});

test("the horizon is three days — the constant the picker's text prints is the one the server enforces", () => {
  assert.equal(SCHEDULE_MAX_AHEAD_MS, SCHEDULE_MAX_AHEAD_DAYS * DAY);
  assert.equal(SCHEDULE_MAX_AHEAD_DAYS, 3);
});

// ---------------------------------------------------------------------------
// the picker
// ---------------------------------------------------------------------------

test("scheduleProblem: nothing picked, too soon, too far — each says what to do; a usable moment says nothing", () => {
  assert.match(String(scheduleProblem(null, NOW)), /date and a time/i);
  assert.ok(scheduleProblem(NOW - MIN, NOW), "a past moment is a problem");
  assert.ok(scheduleProblem(NOW + SCHEDULE_MIN_LEAD_MS - 1, NOW), "closer than the minimum lead is a problem");
  assert.equal(scheduleProblem(NOW + SCHEDULE_MIN_LEAD_MS, NOW), null);
  assert.equal(scheduleProblem(NOW + DAY, NOW), null);
  assert.equal(scheduleProblem(NOW + SCHEDULE_MAX_AHEAD_MS, NOW), null);
  assert.ok(scheduleProblem(NOW + SCHEDULE_MAX_AHEAD_MS + MIN, NOW), "past the horizon is a problem");
});

test("day + time ↔ moment: the picker's fields round-trip in the browser's own zone", () => {
  const at = new Date(2026, 11, 15, 3, 5, 0, 0).getTime();
  assert.equal(dayKeyOf(at), "2026-12-15");
  assert.equal(hhmmOf(at), "03:05");
  assert.equal(atOf("2026-12-15", "03:05"), at);
  assert.equal(atOf(dayKeyOf(NOW), hhmmOf(NOW)), NOW);
  // month / year turn
  const ny = new Date(2027, 0, 1, 0, 30, 0, 0).getTime();
  assert.equal(dayKeyOf(ny), "2027-01-01");
  assert.equal(atOf("2027-01-01", "00:30"), ny);
});

test("atOf: fields that name no moment give null — never a silently 'corrected' date", () => {
  for (const [d, t] of [
    ["", "10:00"],
    ["2026-12-15", ""],
    ["15.12.2026", "10:00"],
    ["2026-12-15", "25:00"],
    ["2026-12-15", "10:60"],
    ["2026-02-30", "10:00"], // would roll over to March
    ["2026-13-01", "10:00"],
  ] as const) {
    assert.equal(atOf(d, t), null, `${d} ${t}`);
  }
});

test("scheduleDays: today and the three days after it, named the way a buyer says them", () => {
  const days = scheduleDays(NOW);
  assert.equal(days.length, SCHEDULE_MAX_AHEAD_DAYS + 1);
  assert.deepEqual(days.map((d) => d.key), ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17"]);
  assert.equal(days[0].label, "Today");
  assert.equal(days[1].label, "Tomorrow");
  assert.equal(days[2].label, "Wed");
  assert.equal(days[3].label, "Thu");
  assert.equal(days[0].sub, "14 Dec");
  // late in the evening the list still starts at TODAY (local), not at a UTC day
  const late = new Date(2026, 11, 14, 23, 50, 0, 0).getTime();
  assert.equal(scheduleDays(late)[0].key, "2026-12-14");
});

test("dayDistance counts calendar days, not 24-hour blocks", () => {
  const lateToday = new Date(2026, 11, 14, 23, 59, 0, 0).getTime();
  const earlyTomorrow = new Date(2026, 11, 15, 0, 1, 0, 0).getTime();
  assert.equal(dayDistance(lateToday, NOW), 0);
  assert.equal(dayDistance(earlyTomorrow, lateToday), 1); // two minutes apart, yet "tomorrow"
  assert.equal(dayDistance(NOW + 3 * DAY, NOW), 3);
});

test("scheduleWhen / scheduleIn: the line under the picker and on a scheduled row", () => {
  const today = new Date(2026, 11, 14, 18, 30, 0, 0).getTime();
  const tomorrow = new Date(2026, 11, 15, 3, 0, 0, 0).getTime();
  const later = new Date(2026, 11, 17, 9, 15, 0, 0).getTime();
  assert.equal(scheduleWhen(today, NOW), "today 18:30");
  assert.equal(scheduleWhen(tomorrow, NOW), "tomorrow 03:00");
  assert.equal(scheduleWhen(later, NOW), "Thu 17 Dec, 09:15");
  assert.equal(scheduleIn(today, NOW), "in 6 h 30 min");
  assert.equal(scheduleIn(NOW + 45 * MIN, NOW), "in 45 min");
  assert.equal(scheduleIn(NOW + 2 * HOUR, NOW), "in 2 h");
  assert.match(scheduleIn(later, NOW), /^in 2 d 21 h/);
  // due (or a breath away): no "in 0 min", no negative time
  assert.equal(scheduleIn(NOW + 20_000, NOW), "any moment now");
  assert.equal(scheduleIn(NOW - HOUR, NOW), "any moment now");
});

// ---------------------------------------------------------------------------
// the hand-off: a scheduled wave rides under `scheduled` + `at`
// ---------------------------------------------------------------------------

type Case = { name: string; request: { scope: string; jobs: unknown[] }; expect: { value: EnqueueInput } };
const golden = JSON.parse(readFileSync(new URL("./fixtures/queue-wire-v1.json", import.meta.url), "utf8")) as { cases: Case[] };

for (const c of golden.cases) {
  test(`scheduled hand-off · ${c.name}: the same jobs, plus the moment`, () => {
    const at = NOW + 5 * HOUR;
    const parsed = parseEnqueue({ scope: c.request.scope, at, scheduled: structuredClone(c.request.jobs) }, NOW);
    assert.ok(parsed.ok, parsed.ok ? "" : parsed.error);
    // exactly what the unscheduled request parses to — scheduling changes WHEN, never WHAT
    assert.deepEqual(parsed.value.jobs, c.expect.value.jobs);
    assert.equal(parsed.value.scope, c.expect.value.scope);
    assert.equal(parsed.value.at, at);
  });
}

test("a request without `scheduled` carries no moment at all (launch at once, as before)", () => {
  const c = golden.cases[0];
  const parsed = parseEnqueue(structuredClone(c.request), NOW);
  assert.ok(parsed.ok);
  assert.equal("at" in parsed.value, false);
  // a stray `at` next to plain `jobs` does not schedule anything
  const stray = parseEnqueue({ ...structuredClone(c.request), at: NOW + HOUR }, NOW);
  assert.ok(stray.ok);
  assert.equal("at" in stray.value, false);
});

test("a scheduled wave never rides under `jobs`: a build from before scheduling finds no jobs and refuses, instead of launching at once", () => {
  const c = golden.cases[0];
  const wire = { scope: c.request.scope, at: NOW + HOUR, scheduled: c.request.jobs };
  // what an older parseEnqueue looked at
  assert.equal("jobs" in wire, false);
  // and this build refuses a request that tries to carry both
  const both = parseEnqueue({ ...wire, jobs: structuredClone(c.request.jobs) }, NOW);
  assert.equal(both.ok, false);
  assert.match((both as { error: string }).error, /bad_request/);
});

test("a scheduled wave is refused whole when its moment is unusable — nothing is queued 'for now' instead", () => {
  const c = golden.cases[0];
  const jobs = () => structuredClone(c.request.jobs);
  const e = (at: unknown) => {
    const r = parseEnqueue({ scope: c.request.scope, at, scheduled: jobs() }, NOW);
    assert.equal(r.ok, false);
    return (r as { error: string }).error;
  };
  assert.match(e(undefined), /^bad_schedule/);
  assert.match(e("soon"), /^bad_schedule/);
  assert.match(e(NOW - HOUR), /^schedule_passed/);
  assert.match(e(NOW + 4 * DAY), /^schedule_too_far/);
  // an empty scheduled list is still "no jobs"
  const none = parseEnqueue({ scope: c.request.scope, at: NOW + HOUR, scheduled: [] }, NOW);
  assert.match((none as { error: string }).error, /no_jobs/);
});

test("queuedRow: a scheduled job's row carries its moment; an ordinary one carries null", () => {
  const base = {
    job_id: "task-000001",
    kind: "mo.launch",
    scope: "mo",
    owner: "buyer",
    partner: "in",
    row: { name: "N", gcm: "g", geo: "US", budget: "10", bid: "" },
    account: null,
    queued_at: NOW,
  } as unknown as QueueJob;
  assert.equal(queuedRow(base).scheduled_at, null);
  assert.equal(queuedRow({ ...base, sched_at: NOW + HOUR }).scheduled_at, NOW + HOUR);
  assert.equal(queuedRow({ ...base, sched_at: null }).scheduled_at, null);
});

// ---------------------------------------------------------------------------
// the drawer: which rows read "Scheduled"
// ---------------------------------------------------------------------------

test("isHeldForSchedule: only a QUEUED row whose moment is still ahead", () => {
  assert.equal(isHeldForSchedule({ status: "queued", scheduledAt: NOW + MIN }, NOW), true);
  // its moment came: it is an ordinary queued row now (the pump takes it within a minute)
  assert.equal(isHeldForSchedule({ status: "queued", scheduledAt: NOW }, NOW), false);
  assert.equal(isHeldForSchedule({ status: "queued", scheduledAt: NOW - MIN }, NOW), false);
  // never scheduled
  assert.equal(isHeldForSchedule({ status: "queued" }, NOW), false);
  assert.equal(isHeldForSchedule({ status: "queued", scheduledAt: null }, NOW), false);
  // started, finished, canceled (a canceled job rides back as an error row) — not held
  for (const status of ["running", "done", "error", "interrupted", "submitted"]) {
    assert.equal(isHeldForSchedule({ status, scheduledAt: NOW + HOUR }, NOW), false, status);
  }
});

test("the hand-off screen knows a scheduled item — and an ordinary item gains no field", () => {
  const init = { id: "a", scope: "mo" as const, label: "A", sources: [] };
  const plain = reduceBegin(initialHandoffState, [init], NOW).items[0];
  assert.equal("scheduledAt" in plain, false);
  const nulled = reduceBegin(initialHandoffState, [{ ...init, scheduledAt: null }], NOW).items[0];
  assert.equal("scheduledAt" in nulled, false);
  const sched = reduceBegin(initialHandoffState, [{ ...init, scheduledAt: NOW + HOUR }], NOW).items[0];
  assert.equal(sched.scheduledAt, NOW + HOUR);
});

// ---------------------------------------------------------------------------
// the account limit of a scheduled wave
// ---------------------------------------------------------------------------

test("asScheduledDemand: keeps well-formed rows, strips act_, drops the rest", () => {
  assert.deepEqual(asScheduledDemand(undefined), []);
  assert.deepEqual(asScheduledDemand("x"), []);
  assert.deepEqual(
    asScheduledDemand([
      { account: "act_111", at: NOW + HOUR, n: 2 },
      { account: "222", at: String(NOW + DAY), n: "3" },
      { account: "", at: NOW, n: 1 },
      { account: "333", at: "later", n: 1 },
      { account: "444", at: NOW, n: 0 },
      null,
      "junk",
    ]),
    [
      { account: "111", at: NOW + HOUR, n: 2 },
      { account: "222", at: NOW + DAY, n: 3 },
    ],
  );
});

const WINDOW = 15 * MIN;

test("scheduledAround: launches of the SAME account less than a window away, on either side", () => {
  const at = NOW + DAY;
  const list = [
    { account: "111", at: at - 10 * MIN, n: 2 },
    { account: "111", at: at + 14 * MIN, n: 1 },
    { account: "111", at: at + WINDOW, n: 4 }, // exactly a window away: its own window
    { account: "111", at: at - 2 * HOUR, n: 5 },
    { account: "222", at, n: 5 }, // another account
  ];
  assert.equal(scheduledAround(list, "111", at, WINDOW), 3);
  assert.equal(scheduledAround(list, "act_111", at, WINDOW), 3);
  assert.equal(scheduledAround(list, "222", at, WINDOW), 5);
  assert.equal(scheduledAround(list, "999", at, WINDOW), 0);
  assert.equal(scheduledAround(list, "", at, WINDOW), 0);
});

test("scheduledLoad: an account full RIGHT NOW is free for a launch set for tomorrow", () => {
  const pic = { accounts: { "111": { count: 5, resetAt: NOW + 10 * MIN } }, queued: { "111": 3 }, scheduled: [] };
  assert.equal(scheduledLoad(pic, "111", NOW + DAY, NOW, WINDOW), 0);
});

test("scheduledLoad: a launch set for a few minutes from now shares the open window and the jobs due soon", () => {
  const pic = { accounts: { "111": { count: 4, resetAt: NOW + 10 * MIN } }, queued: { "111": 1 }, scheduled: [] };
  // inside the open window: its 4 launches + the queued one
  assert.equal(scheduledLoad(pic, "111", NOW + 5 * MIN, NOW, WINDOW), 5);
  // after the window resets, but still within reach of the jobs due soon
  assert.equal(scheduledLoad(pic, "111", NOW + 12 * MIN, NOW, WINDOW), 1);
  // far enough for neither
  assert.equal(scheduledLoad(pic, "111", NOW + 31 * MIN, NOW, WINDOW), 0);
  // a window that already ran out is not counted, whatever its stale count says
  const expired = { accounts: { "111": { count: 5, resetAt: NOW - MIN } }, queued: {}, scheduled: [] };
  assert.equal(scheduledLoad(expired, "111", NOW + 5 * MIN, NOW, WINDOW), 0);
});

test("scheduledLoad: what is already scheduled around the moment counts — five there fills it", () => {
  const at = NOW + DAY;
  const pic = { accounts: {}, queued: {}, scheduled: [{ account: "111", at, n: 5 }] };
  assert.equal(scheduledLoad(pic, "act_111", at, NOW, WINDOW), 5);
  assert.equal(scheduledLoad(pic, "111", at + 20 * MIN, NOW, WINDOW), 0); // twenty minutes later: a fresh window
  assert.equal(scheduledLoad(pic, "222", at, NOW, WINDOW), 0);
});

// ---------------------------------------------------------------------------
// the name's day
// ---------------------------------------------------------------------------

test("withNameDay: the [DD/MM] of the prefix becomes the day the launch is scheduled for (Kyiv)", () => {
  const card = { namePrefix: "[14/12] (MO) - ", name: "tail" } as Campaign;
  // 16 Dec 2026 10:00 UTC is 16 Dec in Kyiv
  const at = Date.UTC(2026, 11, 16, 10, 0, 0);
  const dated = withNameDay(card, at);
  assert.equal(dated.namePrefix, "[16/12] (MO) - ");
  assert.equal(dated.name, "tail");
  assert.notEqual(dated, card, "the card on the board is not touched");
  assert.equal(card.namePrefix, "[14/12] (MO) - ");
  // 23:30 UTC is already the next day in Kyiv (UTC+2 in winter)
  assert.equal(withNameDay(card, Date.UTC(2026, 11, 16, 23, 30, 0)).namePrefix, "[17/12] (MO) - ");
  // AV's longer fixed prefix keeps everything after the date
  const av = { namePrefix: "[14/12] (AV) - Loans | US | en | ", name: "x" } as Campaign;
  assert.equal(withNameDay(av, at).namePrefix, "[16/12] (AV) - Loans | US | en | ");
});

test("withNameDay: not scheduled, or no dated prefix (HS) — the very same card comes back", () => {
  const card = { namePrefix: "[14/12] (MO) - ", name: "tail" } as Campaign;
  assert.equal(withNameDay(card, null), card);
  assert.equal(withNameDay(card, undefined), card);
  assert.equal(withNameDay(card, Number.NaN), card);
  const hs = { namePrefix: "", name: "tail" } as Campaign;
  assert.equal(withNameDay(hs, Date.UTC(2026, 11, 16, 10, 0, 0)), hs);
  // same day → nothing to change → same object
  const sameDay = Date.UTC(2026, 11, 14, 10, 0, 0);
  assert.equal(withNameDay(card, sameDay), card);
});

// ---- "Launch now" on a launch dated for another day ----
const TODAY = Date.UTC(2026, 11, 14, 12, 0, 0); // 14 Dec in Kyiv and in São Paulo alike
const TOMORROW = Date.UTC(2026, 11, 15, 14, 0, 0); // 15 Dec in both

test("redatedForNow: a Facebook card scheduled for tomorrow and sent today carries today's day — body and row, nothing else", () => {
  const job = {
    body: { partnerId: "in", campaign: { namePrefix: "[15/12] (MO) - ", name: "Loans BR", budget: "10" }, medias: [{ url: "https://x/v.mp4" }] },
    row: { name: "[15/12] (MO) - Loans BR", gcm: "", geo: "BR", budget: "10", bid: "auto" },
  };
  const before = JSON.stringify(job);
  const out = redatedForNow(job, TOMORROW, TODAY);
  assert.ok(out);
  assert.deepEqual(out.body, { partnerId: "in", campaign: { namePrefix: "[14/12] (MO) - ", name: "Loans BR", budget: "10" }, medias: [{ url: "https://x/v.mp4" }] });
  assert.deepEqual(out.row, { name: "[14/12] (MO) - Loans BR", gcm: "", geo: "BR", budget: "10", bid: "auto" });
  assert.equal(JSON.stringify(job), before, "the job it was given is not touched");
  // the separator the prefix was written with is kept
  const dotted = redatedForNow({ body: { campaign: { namePrefix: "[15.12] (AV) - " } }, row: { name: "[15.12] (AV) - x" } }, TOMORROW, TODAY);
  assert.equal((dotted?.body.campaign as { namePrefix: string }).namePrefix, "[14.12] (AV) - ");
  assert.equal(dotted?.row.name, "[14.12] (AV) - x");
});

test("redatedForNow: a TikTok shot — the head of the name suffix, the copy key and the provisional row name move together", () => {
  const wire = { advertiser_id: "7681271094669852680", budget: "20.00", name_suffix: "15.12 - katya - GC-Launcher - promo 15.12", client_reference: "ttl-w-01" };
  const job = {
    body: { kind: "launch", campaignId: "", wire, rowKey: JSON.stringify({ ...wire, client_reference: undefined }), waveId: "w" },
    row: { name: "{HS-____} (GLO-01) [cl|US|EN] (ht/x/) | 15.12 - katya - GC-Launcher - promo 15.12 | ViewContent", gcm: "t-launch", geo: "US", budget: "20,00", bid: "0,46" },
  };
  const out = redatedForNow(job, TOMORROW, TODAY);
  assert.ok(out);
  const w = out.body.wire as typeof wire;
  assert.equal(w.name_suffix, "14.12 - katya - GC-Launcher - promo 15.12", "only the date at the HEAD — the buyer's own tail is theirs");
  assert.equal(w.client_reference, "ttl-w-01");
  assert.equal(out.body.rowKey, JSON.stringify({ ...w, client_reference: undefined }));
  assert.notEqual(out.body.rowKey, job.body.rowKey, "a copy sent early no longer shares a refusal check with those that wait");
  assert.equal(out.row.name, "{HS-____} (GLO-01) [cl|US|EN] (ht/x/) | 14.12 - katya - GC-Launcher - promo 15.12 | ViewContent");
  assert.equal(out.body.waveId, "w");
});

test("redatedForNow: nothing to move → null (same day, no dated name, a date that is not the scheduled day's, an HS job)", () => {
  const fb = { body: { campaign: { namePrefix: "[15/12] (MO) - " } }, row: { name: "[15/12] (MO) - x" } };
  const sameDayLater = Date.UTC(2026, 11, 15, 9, 0, 0);
  assert.equal(redatedForNow(fb, TOMORROW, sameDayLater), null, "sent early on its own day");
  assert.equal(redatedForNow({ body: { campaign: { namePrefix: "[13/12] (MO) - " } }, row: {} }, TOMORROW, TODAY), null, "a date the board did not put there");
  assert.equal(redatedForNow({ body: { campaign: { namePrefix: "", name: "HS card" } }, row: { name: "HS card" } }, TOMORROW, TODAY), null, "HS: the server names it at run time");
  assert.equal(redatedForNow({ body: { wire: { name_suffix: "katya - GC-Launcher" } }, row: {} }, TOMORROW, TODAY), null);
  assert.equal(redatedForNow({ body: { wire: { name_suffix: "15.12 - katya" } }, row: {} }, TOMORROW, Date.UTC(2026, 11, 15, 20, 0, 0)), null);
  assert.equal(redatedForNow({ body: null, row: null }, TOMORROW, TODAY), null);
  assert.equal(redatedForNow({ body: "x", row: [] }, TOMORROW, TODAY), null);
  assert.equal(redatedForNow(fb, Number.NaN, TODAY), null);
});

test("redatedForNow: each network reads its own day — Kyiv for the Facebook prefix, São Paulo for the TikTok suffix", () => {
  // 23:30 UTC on 14 Dec = 01:30 on 15 Dec in Kyiv, 20:30 on 14 Dec in São Paulo.
  const lateEvening = Date.UTC(2026, 11, 14, 23, 30, 0);
  const sched = Date.UTC(2026, 11, 15, 22, 30, 0); // 16 Dec in Kyiv (00:30), 15 Dec in São Paulo (19:30)
  const fb = redatedForNow({ body: { campaign: { namePrefix: "[16/12] (MO) - " } }, row: { name: "[16/12] (MO) - x" } }, sched, lateEvening);
  assert.equal((fb?.body.campaign as { namePrefix: string }).namePrefix, "[15/12] (MO) - ");
  const tt = redatedForNow({ body: { wire: { name_suffix: "15.12 - katya - GC-Launcher" } }, row: { name: "head | 15.12 - katya - GC-Launcher" } }, sched, lateEvening);
  assert.equal((tt?.body.wire as { name_suffix: string }).name_suffix, "14.12 - katya - GC-Launcher");
  assert.equal(tt?.row.name, "head | 14.12 - katya - GC-Launcher");
});
