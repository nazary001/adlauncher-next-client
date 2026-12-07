// `node --test tests/tiktok-clone-autofill.test.ts` — the TikTok clone / JURO board's "Autofill all
// rows" (owner ask 07.12.2026: «смену гео, языка, бид роас, бюджет … автофил для массовых действий»):
// what every row becomes when the ticked fields land on the whole wave, and what Undo puts back.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type TiktokAutofillCtx,
  type TiktokCloneAutofillRow,
  TIKTOK_CLONE_GEO_LOCKED,
  tiktokAutofillEmpty,
  tiktokAutofillNote,
  tiktokAutofillProblem,
  tiktokAutofillRow,
  tiktokAutofillRows,
  tiktokAutofillTakes,
  tiktokUndoAutofill,
  tiktokValueKind,
} from "../lib/tiktok-clone-autofill.ts";

type Row = TiktokCloneAutofillRow & { src: { budget: number | null; bid: number | null } | null };

const row = (over: Partial<Row> = {}): Row => ({
  id: over.id ?? "r1",
  campaignId: over.campaignId ?? "1883664564407809",
  info: over.info === undefined ? { dataset: { state: "fetching" } } : over.info,
  src: over.src === undefined ? { budget: 50, bid: 0.46 } : over.src,
  bidMode: over.bidMode ?? "",
  bid: over.bid ?? "0,46",
  budget: over.budget ?? "50,00",
  copies: over.copies ?? "",
  autoBid: over.autoBid ?? true,
  autoBudget: over.autoBudget ?? true,
  state: over.state ?? "idle",
  msg: over.msg,
});

const cents = (n: number): string => n.toFixed(2).replace(".", ",");
/** The board's machine prefill (derivePrefill), on the test row's own source facts. */
const prefill = (r: Row): Partial<Row> => {
  if (!r.src || !r.info) return {};
  const p: Partial<Row> = {};
  if (r.autoBudget) p.budget = r.src.budget != null && r.src.budget >= 20 ? cents(r.src.budget) : "20,00";
  if (r.autoBid) p.bid = tiktokValueKind(r.bidMode) === "bid" && r.src.bid ? cents(r.src.bid) : "";
  return p;
};
const CLONE: TiktokAutofillCtx<Row> = { mode: "clone", prefill };
const JURO: TiktokAutofillCtx<Row> = { mode: "juro", prefill };

// ---- which rows it reaches ----------------------------------------------------------------------

test("a real source not mid-submit takes the autofill; a bad id, a sending row and a source LION never saw are skipped", () => {
  assert.equal(tiktokAutofillTakes(row()), true);
  assert.equal(tiktokAutofillTakes(row({ info: null })), true); // facts still loading — the values get pinned
  assert.equal(tiktokAutofillTakes(row({ state: "ok" })), true); // a queued row becomes a draft
  assert.equal(tiktokAutofillTakes(row({ state: "unsure" })), true); // fields change, the hold stays
  assert.equal(tiktokAutofillTakes(row({ state: "sending" })), false);
  assert.equal(tiktokAutofillTakes(row({ campaignId: "123" })), false);
  assert.equal(tiktokAutofillTakes(row({ info: { dataset: { state: "missing" } } })), false);
});

test("value kinds: same-as-source and Bid cap are dollars, Min ROAS a multiplier, the value-less modes nothing", () => {
  assert.equal(tiktokValueKind(""), "bid");
  assert.equal(tiktokValueKind("NORMAL_WITH_BID"), "bid");
  assert.equal(tiktokValueKind("VO_MIN_ROAS"), "roas");
  for (const m of ["NORMAL_NO_BID", "VO_HIGHEST_VALUE", "WARM_UP"]) assert.equal(tiktokValueKind(m), "none");
  assert.equal(tiktokValueKind("SOMETHING_NEW"), "bid");
});

// ---- the fields ---------------------------------------------------------------------------------

test("Min ROAS with a goal lands on every row and pins the value (late LION facts never overwrite it)", () => {
  const res = tiktokAutofillRow(row(), { bidding: { bidMode: "VO_MIN_ROAS", bid: "1,20" } }, CLONE);
  assert.equal(res.changed, true);
  assert.equal(res.row.bidMode, "VO_MIN_ROAS");
  assert.equal(res.row.bid, "1,20");
  assert.equal(res.row.autoBid, false);
  assert.equal(res.row.budget, "50,00"); // budget untouched (not ticked)
  assert.equal(res.row.autoBudget, true);
});

test("a value-less mode clears the value on every row", () => {
  const res = tiktokAutofillRow(row({ bidMode: "NORMAL_WITH_BID", bid: "0,30", autoBid: false }), { bidding: { bidMode: "NORMAL_NO_BID", bid: "0,99" } }, CLONE);
  assert.equal(res.row.bidMode, "NORMAL_NO_BID");
  assert.equal(res.row.bid, "");
  assert.equal(res.row.autoBid, false);
});

test("Same as source with an EMPTY bid = every row takes its own source's bid again", () => {
  const a = row({ id: "a", bidMode: "VO_MIN_ROAS", bid: "1,50", autoBid: false, src: { budget: 20, bid: 0.31 } });
  const b = row({ id: "b", bidMode: "NORMAL_WITH_BID", bid: "0,90", autoBid: false, src: { budget: 20, bid: null } });
  const res = tiktokAutofillRows([a, b], { bidding: { bidMode: "", bid: "" } }, CLONE);
  assert.deepEqual(
    res.rows.map((r) => [r.bidMode, r.bid, r.autoBid]),
    [
      ["", "0,31", true],
      ["", "", true],
    ],
  );
  assert.equal(res.changed, 2);
});

test("Same as source with a typed bid rides that bid on every row", () => {
  const res = tiktokAutofillRow(row({ bidMode: "WARM_UP", bid: "" }), { bidding: { bidMode: "", bid: " 0,52 " } }, CLONE);
  assert.equal(res.row.bidMode, "");
  assert.equal(res.row.bid, "0,52");
  assert.equal(res.row.autoBid, false);
});

test("JURO: the autofill never touches the mode — only the bid", () => {
  const res = tiktokAutofillRow(row({ bidMode: "NORMAL_WITH_BID", bid: "0,46" }), { bidding: { bidMode: "VO_MIN_ROAS", bid: "0,60" } }, JURO);
  assert.equal(res.row.bidMode, "NORMAL_WITH_BID");
  assert.equal(res.row.bid, "0,60");
  const back = tiktokAutofillRow(res.row, { bidding: { bidMode: "", bid: "" } }, JURO);
  assert.equal(back.row.bid, "0,46"); // the source's own again
  assert.equal(back.row.autoBid, true);
});

test("budget and copies land as typed; the budget is pinned", () => {
  const res = tiktokAutofillRow(row({ info: null, budget: "20,00" }), { budget: "35,00", copies: "3" }, CLONE);
  assert.equal(res.row.budget, "35,00");
  assert.equal(res.row.autoBudget, false);
  assert.equal(res.row.copies, "3");
  const cleared = tiktokAutofillRow(res.row, { copies: "" }, CLONE);
  assert.equal(cleared.row.copies, "");
});

test("a typed budget EQUAL to the seed on a row still loading is pinned without becoming a change", () => {
  // The HS lesson (27.10 / 04.11): the autofill's $ on a row whose facts were still loading was
  // replaced by the source's own once LION answered. Here the pin survives the late facts.
  const loading = row({ info: null, budget: "20,00", autoBudget: true, state: "ok", msg: "queued" });
  const res = tiktokAutofillRow(loading, { budget: "20,00" }, CLONE);
  assert.equal(res.changed, false);
  assert.equal(res.row.autoBudget, false);
  assert.equal(res.row.state, "ok"); // nothing it sends changed — still queued, not fireable twice
  const landed = { ...res.row, info: { dataset: { state: "fetching" } } };
  assert.equal({ ...landed, ...prefill(landed) }.budget, "20,00");
});

test("nothing to change → the very same row object", () => {
  const r = row({ bidMode: "NORMAL_WITH_BID", bid: "0,46", autoBid: false, budget: "50,00", autoBudget: false });
  const res = tiktokAutofillRow(r, { bidding: { bidMode: "NORMAL_WITH_BID", bid: "0,46" }, budget: "50,00" }, CLONE);
  assert.equal(res.row, r);
  assert.equal(res.changed, false);
});

test("a changed queued / failed row becomes an idle draft; a held row keeps its hold", () => {
  const p = { budget: "40,00" };
  const q = tiktokAutofillRow(row({ state: "ok", msg: "1/1 queued" }), p, CLONE).row;
  assert.equal(q.state, "idle");
  assert.equal(q.msg, undefined);
  const e = tiktokAutofillRow(row({ state: "error", msg: "boom" }), p, CLONE).row;
  assert.equal(e.state, "idle");
  const h = tiktokAutofillRow(row({ state: "unsure", msg: "held" }), p, CLONE).row;
  assert.equal(h.state, "unsure");
  assert.equal(h.msg, "held");
  assert.equal(h.budget, "40,00");
});

test("the rows: changed and skipped are counted", () => {
  const rows = [row({ id: "a" }), row({ id: "b", state: "sending" }), row({ id: "c", info: { dataset: { state: "missing" } } }), row({ id: "d", budget: "30,00", autoBudget: false })];
  const res = tiktokAutofillRows(rows, { budget: "30,00" }, CLONE);
  assert.equal(res.changed, 1); // a: 50 → 30; d already 30
  assert.equal(res.skipped, 2);
  assert.equal(res.rows[1], rows[1]);
  assert.equal(res.rows[2], rows[2]);
});

// ---- undo ---------------------------------------------------------------------------------------

test("Undo puts back the values, the machine flags and the queued state", () => {
  const before = [row({ id: "a", state: "ok", msg: "1/1 queued" }), row({ id: "b" })];
  const after = tiktokAutofillRows(before, { bidding: { bidMode: "VO_MIN_ROAS", bid: "1,10" }, budget: "60,00", copies: "2" }, CLONE).rows;
  assert.equal(after[0].state, "idle");
  const undone = tiktokUndoAutofill(after, before, prefill);
  assert.deepEqual(
    undone.map((r) => [r.bidMode, r.bid, r.budget, r.copies, r.autoBid, r.autoBudget, r.state, r.msg]),
    before.map((r) => [r.bidMode, r.bid, r.budget, r.copies, r.autoBid, r.autoBudget, r.state, r.msg]),
  );
});

test("Undo after the facts arrived: a restored machine field takes the source's value, not the bare seed", () => {
  // Row added while LION was still reading: seed $20, no bid. Autofill $45. Then LION answers ($50,
  // bid 0,46). Undo must not bring back the seed over the facts it now has.
  const seed = row({ info: null, budget: "20,00", bid: "", autoBudget: true, autoBid: true });
  const filled = tiktokAutofillRow(seed, { budget: "45,00" }, CLONE).row;
  const withFacts = { ...filled, info: { dataset: { state: "fetching" } } };
  const [undone] = tiktokUndoAutofill([withFacts], [seed], prefill);
  assert.equal(undone.budget, "50,00");
  assert.equal(undone.bid, "0,46");
  assert.equal(undone.autoBudget, true);
});

test("Undo keeps rows added since, and neither lifts nor imposes a hold", () => {
  const before = [row({ id: "a" })];
  const added = row({ id: "z", budget: "70,00", autoBudget: false });
  const after = [{ ...tiktokAutofillRow(before[0], { budget: "33,00" }, CLONE).row, state: "unsure" as const, msg: "held" }, added];
  const undone = tiktokUndoAutofill(after, before, prefill);
  assert.equal(undone[0].state, "unsure");
  assert.equal(undone[0].msg, "held");
  assert.equal(undone[0].budget, "50,00");
  assert.equal(undone[1], added);
});

// ---- the form's verdict and the banner ----------------------------------------------------------

test("problems: nothing ticked, a missing or bad value, a budget TikTok refuses, a bid over the budget, copies", () => {
  const c = { mode: "clone" as const, maxCopies: 20 };
  assert.equal(tiktokAutofillProblem({}, c), "Tick at least one field");
  assert.match(tiktokAutofillProblem({ bidding: { bidMode: "VO_MIN_ROAS", bid: "" } }, c) ?? "", /ROAS goal/);
  assert.match(tiktokAutofillProblem({ bidding: { bidMode: "VO_MIN_ROAS", bid: "0" } }, c) ?? "", /0,01 to 1000/);
  assert.match(tiktokAutofillProblem({ bidding: { bidMode: "NORMAL_WITH_BID", bid: "" } }, c) ?? "", /bid per conversion/);
  assert.match(tiktokAutofillProblem({ bidding: { bidMode: "NORMAL_WITH_BID", bid: "150" } }, c) ?? "", /up to \$100/);
  assert.match(tiktokAutofillProblem({ bidding: { bidMode: "BOGUS", bid: "" } }, c) ?? "", /Unknown mode/);
  assert.match(tiktokAutofillProblem({ budget: "19,99" }, c) ?? "", /\$20\/day at least/);
  assert.match(tiktokAutofillProblem({ budget: "" }, c) ?? "", /\$20\/day at least/);
  assert.match(tiktokAutofillProblem({ budget: "20000,00" }, c) ?? "", /at most/);
  assert.match(tiktokAutofillProblem({ bidding: { bidMode: "", bid: "25,00" }, budget: "20,00" }, c) ?? "", /below the daily budget/);
  assert.match(tiktokAutofillProblem({ copies: "21" }, c) ?? "", /1 to 20/);
  assert.match(tiktokAutofillProblem({ copies: "0" }, c) ?? "", /1 to 20/);
});

test("fine: same-as-source with no bid, a value-less mode, a JURO bid, ROAS with any budget, empty copies", () => {
  const c = { mode: "clone" as const, maxCopies: 20 };
  assert.equal(tiktokAutofillProblem({ bidding: { bidMode: "", bid: "" } }, c), null);
  assert.equal(tiktokAutofillProblem({ bidding: { bidMode: "NORMAL_NO_BID", bid: "" } }, c), null);
  assert.equal(tiktokAutofillProblem({ bidding: { bidMode: "VO_MIN_ROAS", bid: "35,00" }, budget: "20,00" }, c), null); // a multiplier, not dollars
  assert.equal(tiktokAutofillProblem({ bidding: { bidMode: "NORMAL_WITH_BID", bid: "0,46" }, budget: "20,00", copies: "" }, c), null);
  // JURO ignores the mode in the form entirely — a bid alone is fine
  assert.equal(tiktokAutofillProblem({ bidding: { bidMode: "VO_MIN_ROAS", bid: "0,46" } }, { mode: "juro", maxCopies: 20 }), null);
  assert.equal(tiktokAutofillProblem({ bidding: { bidMode: "", bid: "" } }, { mode: "juro", maxCopies: 20 }), null);
});

test("the banner names what landed", () => {
  assert.equal(tiktokAutofillNote({ bidding: { bidMode: "VO_MIN_ROAS", bid: "1,2" }, budget: "50,00" }, "clone"), "mode + ROAS goal · budget");
  assert.equal(tiktokAutofillNote({ bidding: { bidMode: "NORMAL_NO_BID", bid: "" } }, "clone"), "mode");
  assert.equal(tiktokAutofillNote({ bidding: { bidMode: "", bid: "" }, copies: "2" }, "clone"), "mode + source's bid · copies");
  assert.equal(tiktokAutofillNote({ bidding: { bidMode: "", bid: "0,4" } }, "juro"), "bid");
  assert.equal(tiktokAutofillEmpty({}), true);
  assert.equal(tiktokAutofillEmpty({ copies: "" }), false);
});

test("the targeting block says why geo / language are locked", () => {
  assert.match(TIKTOK_CLONE_GEO_LOCKED, /keep the source's countries and language/);
  assert.match(TIKTOK_CLONE_GEO_LOCKED, /fresh launch/);
});
