// Node's built-in runner: `node --test tests/mongo-launch-schedule.test.ts` (needs MONGODB_URI; runs
// on gc_test). SCHEDULED launches in the live queue store (lib/launch-queue-store.ts): a job held
// for its moment is invisible to the pump until then, "Launch now" lifts the hold for its owner
// only, a blanket cancel leaves it alone while a cancel by id takes it, and the limit picture keeps
// "due soon" apart from "scheduled for later". Import ./_mongo.ts FIRST (it pins MONGODB_DB=gc_test).
// Every row carries the per-run marker AND an owner of its own — the other live queue file cancels
// "everything queued of nazar" in its tests, and the files run side by side.
import { HAVE_DB, RUN, closeDb, ensureTestIndexes, wipe } from "./_mongo.ts";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { NewJob } from "../lib/launch-queue-store.ts";

const live = { skip: !HAVE_DB && "MONGODB_URI not set" };

type Store = typeof import("../lib/launch-queue-store.ts");
let S: Store;

const ME = `sched-${RUN}`;
const OTHER = `sched-other-${RUN}`;
const lane = (name: string) => `mo:${name}-${RUN}`;
const jid = (name: string) => `sjob-${RUN}-${name}`;
const HOUR = 3_600_000;
const MIN = 60_000;
const WINDOW = 15 * MIN;

const newJob = (over: Partial<NewJob> & Pick<NewJob, "job_id" | "lane">): NewJob => ({
  owner: ME,
  role: "buyer",
  sub: "u1",
  scope: "mo",
  kind: "mo.launch",
  partner: "in",
  account: null,
  body: { medias: [{ url: "https://cdn.example.com/v.mp4" }] },
  row: { name: "Camp", gcm: "mk1", geo: "US", budget: "10", bid: "" },
  seq: 1,
  queued_at: Date.now(),
  ...over,
});
/** A job scheduled for `at`: held until then, and remembering the moment it was asked for. */
const scheduled = (name: string, L: string, seq: number, at: number, over: Partial<NewJob> = {}): NewJob =>
  newJob({ job_id: jid(name), lane: L, seq, not_before: at, sched_at: at, ...over });

async function wipeAll() {
  await wipe("launch_jobs", { job_id: { $regex: RUN } });
  await wipe("launch_lanes", { lane: { $regex: RUN } });
}

before(async () => {
  if (!HAVE_DB) return;
  await ensureTestIndexes();
  S = await import("../lib/launch-queue-store.ts");
});
beforeEach(async () => {
  if (HAVE_DB) await wipeAll();
});
after(async () => {
  if (HAVE_DB) await wipeAll();
  await closeDb();
});

test("a scheduled job is stored with its moment and is not claimable, nor a reason to pump its lane, until that moment", live, async () => {
  const L = lane("held");
  const now = Date.now();
  const at = now + 2 * HOUR;
  assert.equal(await S.insertJob(scheduled("s1", L, 1, at)), "inserted");
  const row = await S.findJob(jid("s1"));
  assert.equal(row?.status, "queued");
  assert.equal(row?.not_before, at);
  assert.equal(row?.sched_at, at);
  assert.equal(await S.claimNextJob(L, "A", now), null, "nothing is due");
  assert.equal(await S.claimNextJob(L, "A", at - 1), null, "a millisecond early is still early");
  assert.ok(!(await S.lanesNeedingPump(now)).includes(L));
  // its moment came: the sweep sees the lane, the pump takes the job
  assert.ok((await S.lanesNeedingPump(at)).includes(L));
  const run = await S.claimNextJob(L, "A", at);
  assert.equal(run?.job_id, jid("s1"));
  assert.equal(run?.sched_at, at, "the running job still knows it was a scheduled one");
});

test("an ordinary job stores no moment — sched_at is null, not a leftover", live, async () => {
  const L = lane("plain");
  await S.insertJob(newJob({ job_id: jid("p1"), lane: L, seq: 1 }));
  const row = await S.findJob(jid("p1"));
  assert.equal(row?.sched_at ?? null, null);
  assert.equal(row?.not_before ?? null, null);
});

test("'Cancel queued' over a scope leaves scheduled jobs alone; a cancel by id takes one; Retry puts it back on its schedule", live, async () => {
  const L = lane("cancel");
  const now = Date.now();
  const at = now + 5 * HOUR;
  await S.insertJob(scheduled("s1", L, 1, at));
  await S.insertJob(scheduled("s2", L, 2, at));
  await S.insertJob(newJob({ job_id: jid("today"), lane: L, seq: 3 }));
  // a scheduled job whose moment has come is an ordinary queued job again — the blanket takes it
  await S.insertJob(scheduled("due", L, 4, now - MIN));

  const blanket = await S.cancelQueuedJobs(ME, { scope: "mo" }, now);
  assert.deepEqual(blanket.map((j) => j.job_id).sort(), [jid("today"), jid("due")].sort());
  assert.equal((await S.findJob(jid("s1")))?.status, "queued", "tomorrow's launch survived today's Cancel queued");
  assert.equal((await S.findJob(jid("s2")))?.status, "queued");

  const one = await S.cancelQueuedJobs(ME, { jobIds: [jid("s2")] }, now);
  assert.deepEqual(one.map((j) => j.job_id), [jid("s2")]);
  const canceled = await S.findJob(jid("s2"));
  assert.equal(canceled?.status, "canceled");
  assert.equal(canceled?.retryable, true);

  // Retry: queued again, still held for the same moment
  const back = await S.requeueJobs(ME, [jid("s2")], now + 1_000);
  assert.deepEqual(back.map((j) => j.job_id), [jid("s2")]);
  assert.equal(back[0].status, "queued");
  assert.equal(back[0].not_before, at);
  assert.equal(back[0].sched_at, at);
  assert.equal(await S.claimNextJob(L, "A", now + 2_000), null, "and so still not due");
});

test("'Launch now' lifts the hold — for the owner's own scheduled jobs that still wait, and nothing else", live, async () => {
  const L = lane("now");
  const now = Date.now();
  const at = now + 3 * HOUR;
  await S.insertJob(scheduled("mine", L, 1, at));
  await S.insertJob(scheduled("mine2", L, 2, at));
  await S.insertJob(scheduled("theirs", L, 3, at, { owner: OTHER }));
  await S.insertJob(newJob({ job_id: jid("plain"), lane: L, seq: 4 }));
  await S.insertJob(scheduled("canceled", L, 5, at));
  await S.cancelQueuedJobs(ME, { jobIds: [jid("canceled")] }, now);

  assert.deepEqual(await S.launchScheduledNow(ME, [], now), []);
  const sent = await S.launchScheduledNow(ME, [jid("mine"), jid("theirs"), jid("plain"), jid("canceled"), jid("missing")], now);
  assert.deepEqual(sent.map((j) => j.job_id), [jid("mine")], "not a teammate's, not one that was never scheduled, not a canceled one");
  assert.equal(sent[0].not_before, null);
  assert.equal(sent[0].sched_at, null, "it is an ordinary queued job now — its row stops saying Scheduled");
  assert.ok(sent[0].seq >= now * 1000, "it joins the lane behind what is already due");

  assert.equal((await S.findJob(jid("theirs")))?.not_before, at);
  assert.equal((await S.findJob(jid("mine2")))?.not_before, at, "a job that was not asked for keeps waiting");
  assert.equal((await S.findJob(jid("plain")))?.status, "queued");
  assert.equal((await S.findJob(jid("canceled")))?.status, "canceled");

  // the lane has due work at once: the plain job (older seq) first, then the one sent early
  assert.ok((await S.lanesNeedingPump(now)).includes(L));
  assert.equal((await S.claimNextJob(L, "A", now))?.job_id, jid("plain"));
  assert.equal((await S.claimNextJob(L, "A", now))?.job_id, jid("mine"));
  assert.equal(await S.claimNextJob(L, "A", now), null);
  // a second press on the same job changes nothing
  assert.deepEqual(await S.launchScheduledNow(ME, [jid("mine")], now + 1_000), []);
});

test("'Launch now' may rewrite the job as it leaves its schedule — in the same write that lifts the hold", live, async () => {
  const L = lane("rewrite");
  const now = Date.now();
  const at = now + 26 * HOUR;
  const body = { campaign: { namePrefix: "[15/12] (MO) - ", name: "x" }, medias: [{ url: "https://cdn.example.com/v.mp4" }] };
  await S.insertJob(scheduled("rw", L, 1, at, { body, row: { name: "[15/12] (MO) - x", gcm: "", geo: "US", budget: "10", bid: "" } }));
  await S.insertJob(scheduled("keep", L, 2, at, { body, row: { name: "[15/12] (MO) - x", gcm: "", geo: "US", budget: "10", bid: "" } }));
  const seen: Array<{ id: string; sched: unknown }> = [];
  const sent = await S.launchScheduledNow(ME, [jid("rw"), jid("keep"), jid("missing")], now, (job) => {
    seen.push({ id: job.job_id, sched: job.sched_at });
    if (job.job_id !== jid("rw")) return null; // null = leave the job exactly as it is
    return { body: { ...job.body, campaign: { namePrefix: "[14/12] (MO) - ", name: "x" } }, row: { ...job.row, name: "[14/12] (MO) - x" } };
  });
  assert.deepEqual(seen, [{ id: jid("rw"), sched: at }, { id: jid("keep"), sched: at }], "the rewrite sees each held job as stored — and never a job that is not there");
  assert.deepEqual(sent.map((j) => j.job_id), [jid("rw"), jid("keep")]);
  const rw = await S.findJob(jid("rw"));
  assert.equal((rw?.body.campaign as { namePrefix: string }).namePrefix, "[14/12] (MO) - ");
  assert.deepEqual(rw?.body.medias, body.medias, "the rest of the body is what the rewrite handed back");
  assert.equal(rw?.row.name, "[14/12] (MO) - x");
  assert.equal(rw?.not_before, null);
  assert.equal(rw?.sched_at, null);
  const keep = await S.findJob(jid("keep"));
  assert.equal((keep?.body.campaign as { namePrefix: string }).namePrefix, "[15/12] (MO) - ");
  assert.equal(keep?.row.name, "[15/12] (MO) - x");
  assert.equal(keep?.sched_at, null);
  // a job that is no longer held is neither read into the rewrite nor written
  let called = 0;
  assert.deepEqual(await S.launchScheduledNow(ME, [jid("rw")], now + 1_000, () => (called++, null)), []);
  assert.equal(called, 0);
});

test("'Cancel queued' over a scope never takes a wave's follow-up — the settle pass has no row and is not the buyer's to cancel", live, async () => {
  const L = lane("fol-shots");
  const F = `tt-follow:${ME}`;
  const now = Date.now();
  const at = now + 4 * HOUR;
  const group = `cwave-${RUN}`;
  await S.insertJob(scheduled("shot", L, 1, at, { scope: "tt", kind: "tt.launch", group }));
  await S.insertJob(newJob({ job_id: jid("plain-tt"), lane: L, seq: 2, scope: "tt", kind: "tt.launch" }));
  // the scheduled wave's follow-up sleeps until the wave's moment; an ordinary wave's is due at once
  await S.insertJob(newJob({ job_id: `fol-${group}`, lane: F, seq: 3, scope: "tt", kind: "tt.follow", group, idempotent: true, not_before: at + 20_000, body: { waveId: group, until: at + HOUR } }));
  await S.insertJob(newJob({ job_id: `fol-o${group}`, lane: F, seq: 4, scope: "tt", kind: "tt.follow", group: `o${group}`, idempotent: true, body: { waveId: `o${group}`, until: now + HOUR } }));

  const blanket = await S.cancelQueuedJobs(ME, { scope: "tt" }, now);
  assert.deepEqual(blanket.map((j) => j.job_id), [jid("plain-tt")], "only the launch that is due — not the scheduled one, not a follow-up");
  assert.equal((await S.findJob(`fol-${group}`))?.status, "queued");
  assert.equal((await S.findJob(`fol-o${group}`))?.status, "queued");
  assert.equal((await S.findJob(jid("shot")))?.status, "queued");
  await wipe("launch_jobs", { job_id: { $in: [`fol-${group}`, `fol-o${group}`] } });
});

test("the limit picture: what is due within one window counts as queued; what is scheduled later is listed by its moment", live, async () => {
  const L = lane("demand");
  const now = Date.now();
  const acctA = `8${String(now).slice(-9)}1`; // unique per run
  const acctB = `8${String(now).slice(-9)}2`;
  const tomorrow = now + 20 * HOUR;
  const later = now + 30 * HOUR;
  await S.insertJob(newJob({ job_id: jid("d-now"), lane: L, seq: 1, account: acctA }));
  await S.insertJob(scheduled("d-soon", L, 2, now + 5 * MIN, { account: acctA })); // inside the coming window
  await S.insertJob(scheduled("d-t1", L, 3, tomorrow, { account: acctA }));
  await S.insertJob(scheduled("d-t2", L, 4, tomorrow, { account: acctA }));
  await S.insertJob(scheduled("d-l1", L, 5, later, { account: acctA }));
  await S.insertJob(scheduled("d-b1", L, 6, tomorrow, { account: acctB }));
  await S.insertJob(scheduled("d-none", L, 7, tomorrow)); // no account bound — nothing to meter

  const horizon = now + WINDOW;
  const queued = await S.queuedDemandByAccount(horizon);
  assert.equal(queued[acctA], 2, "the plain job + the one due in five minutes — NOT tomorrow's");
  assert.equal(queued[acctB] ?? 0, 0, "an account with only tomorrow's launch is free today");

  const sched = (await S.scheduledDemandByAccount(horizon)).filter((x) => x.account === acctA || x.account === acctB);
  const key = (x: { account: string; at: number; n: number }) => `${x.account}@${x.at}=${x.n}`;
  assert.deepEqual(sched.map(key).sort(), [`${acctA}@${tomorrow}=2`, `${acctA}@${later}=1`, `${acctB}@${tomorrow}=1`].sort());

  // a canceled scheduled job stops counting
  await S.cancelQueuedJobs(ME, { jobIds: [jid("d-t1")] }, now);
  const after1 = (await S.scheduledDemandByAccount(horizon)).filter((x) => x.account === acctA && x.at === tomorrow);
  assert.deepEqual(after1.map((x) => x.n), [1]);
  // and one sent early moves from "scheduled" to "queued"
  await S.launchScheduledNow(ME, [jid("d-t2")], now);
  assert.equal((await S.queuedDemandByAccount(horizon))[acctA], 3);
  assert.deepEqual((await S.scheduledDemandByAccount(horizon)).filter((x) => x.account === acctA && x.at === tomorrow), []);
});

test("pullFollowUps: a scheduled wave's settle pass is brought forward when its shots go early — only ever earlier, only while queued", live, async () => {
  const L = `tt-follow:${RUN}`;
  const now = Date.now();
  const at = now + 4 * HOUR;
  const group = `wave-${RUN}`;
  const other = `wave2-${RUN}`;
  const fol = (g: string, nb: number): NewJob =>
    newJob({ job_id: `fol-${g}`, lane: L, seq: nb * 1000, scope: "tt", kind: "tt.follow", group: g, idempotent: true, not_before: nb, body: { waveId: g, until: nb + HOUR } });
  await S.insertJob(fol(group, at + 20_000));
  await S.insertJob(fol(other, at + 20_000));

  assert.deepEqual(await S.pullFollowUps([], now), []);
  const lanes = await S.pullFollowUps([group, group, ""], now + 20_000);
  assert.deepEqual(lanes, [L]);
  assert.equal((await S.findJob(`fol-${group}`))?.not_before, now + 20_000);
  assert.equal((await S.findJob(`fol-${other}`))?.not_before, at + 20_000, "another wave's settle pass is not touched");
  // never LATER: asking again with a later moment moves nothing
  assert.deepEqual(await S.pullFollowUps([group], now + 10 * MIN), []);
  assert.equal((await S.findJob(`fol-${group}`))?.not_before, now + 20_000);
  // it is claimable from its new moment
  assert.equal(await S.claimNextJob(L, "A", now), null);
  assert.equal((await S.claimNextJob(L, "A", now + 20_000))?.job_id, `fol-${group}`);
  // a running settle pass is not pulled
  assert.deepEqual(await S.pullFollowUps([group], now), []);
  await wipe("launch_jobs", { job_id: { $in: [`fol-${group}`, `fol-${other}`] } });
});
