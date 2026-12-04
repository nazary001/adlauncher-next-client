// `node --test tests/tiktok-advertiser-row.test.ts` — the TikTok launcher's "Accounts in a row" (team
// ask 01.12.2026: «я первый ак сделал как шаблон, потом делаю клоны их, например 15 шт … чтоб во втором
// аке был 2 алеф, в 3 аке 3 алеф … выбираю в первой компании 16 ак алеф, и потом во второй компании
// делается 17 ак алеф»): which accounts make one numbered family, what every campaign becomes when the
// row is counted from campaign 01, and what Undo puts back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { type TiktokAutofillCard, undoTiktokAutofill } from "../lib/tiktok-autofill.ts";
import {
  TIKTOK_ADVERTISER_ROW_FIELDS,
  tiktokAdvertiserFamily,
  tiktokAdvertiserRow,
  tiktokAdvertiserRowHint,
  tiktokAdvertiserRowNote,
} from "../lib/tiktok-advertiser-row.ts";

const aleph = (n: number) => ({ advertiserId: `76812${String(n).padStart(4, "0")}`, name: `GC MEDIACORE - HS - BR - ${n} - Aleph GC S UAE USD` });
const acc = (advertiserId: string, name: string) => ({ advertiserId, name });

// The picker's own order (name, numbers by value) with the gaps a real list has: BR - 4 is not launchable.
const LIST = [
  aleph(1),
  aleph(2),
  aleph(3),
  aleph(5),
  acc("900", "GC TT [S1] UTC - for Kate 15"),
  acc("19", "gcxunion 19"),
  acc("77", "gcxunion 77"),
  acc("308", "gcxunion 308 (London)"),
  acc("342", "gcxunion 342 (London)"),
  acc("500", "Main account"),
  acc("611", "TT-GC-HS-BR-1"),
  acc("616", "TT-GC-HS-BR-6"),
];
const id = (n: number) => aleph(n).advertiserId;

const card = (over: Partial<TiktokAutofillCard> = {}): TiktokAutofillCard => ({
  id: "c1",
  advertiser: id(2),
  pixel: "PX-ONE",
  budget: "20,00",
  cbo: false,
  mode: "NORMAL_WITH_BID",
  bid: "0,46",
  landingUrl: "https://guide-choice.com/ht/age-gate/cars/en/",
  suffix: "CREO",
  mosh: false,
  smartPlus: false,
  conversionSource: "default",
  adText: "Main text",
  ctas: ["LEARN_MORE"],
  identityName: "Daily Trends",
  identityFiles: [],
  identityUrl: "",
  videoFiles: [],
  countries: ["BR"],
  language: "",
  state: "idle",
  ...over,
});
/** A board of `n` copies of one card (what Autofill → copies leaves behind). */
const board = (n: number, over: Partial<TiktokAutofillCard> = {}): TiktokAutofillCard[] => Array.from({ length: n }, (_, i) => card({ id: `c${i + 1}`, ...over }));
const done = (cards: TiktokAutofillCard[], list = LIST) => {
  const res = tiktokAdvertiserRow(cards, list);
  if ("refusal" in res) throw new Error(`refused: ${res.refusal}`);
  return res;
};
const refusal = (cards: TiktokAutofillCard[], list = LIST): string => {
  const res = tiktokAdvertiserRow(cards, list);
  return "refusal" in res ? res.refusal : "";
};

// ---------- the family ----------

test("a family is the accounts whose names differ only in their number", () => {
  const fam = tiktokAdvertiserFamily(LIST, id(2));
  assert.deepEqual(fam?.family.map((a) => a.advertiserId), [id(1), id(2), id(3), id(5)]);
  assert.equal(fam?.at, 1);
  // "gcxunion 19" and "gcxunion 308 (London)" are two families: the text around the number differs
  assert.deepEqual(tiktokAdvertiserFamily(LIST, "19")?.family.map((a) => a.name), ["gcxunion 19", "gcxunion 77"]);
  assert.deepEqual(tiktokAdvertiserFamily(LIST, "342")?.family.map((a) => a.name), ["gcxunion 308 (London)", "gcxunion 342 (London)"]);
  assert.equal(tiktokAdvertiserFamily(LIST, "342")?.at, 1);
});

test("a family counts by the VALUE of the number, whatever order the list came in", () => {
  const shuffled = [aleph(10), aleph(2), aleph(100), aleph(9), aleph(1)];
  assert.deepEqual(
    tiktokAdvertiserFamily(shuffled, id(9))?.family.map((a) => a.advertiserId),
    [1, 2, 9, 10, 100].map(id),
  );
  assert.equal(tiktokAdvertiserFamily(shuffled, id(9))?.at, 2);
});

test("spaces and letter case in a name do not split a family", () => {
  const list = [acc("a", "gcxunion 5 (LA)"), acc("b", "GCXUNION  6  (la)"), acc("c", "gcxunion 7 (London)")];
  assert.deepEqual(tiktokAdvertiserFamily(list, "a")?.family.map((a) => a.advertiserId), ["a", "b"]);
});

test("with several numbers in the name, the family counts by the one that changes while the others stay", () => {
  const list = [acc("a", "S1-GC-DE-Slava-TT-1 (London)"), acc("b", "S1-GC-DE-Slava-TT-2 (London)"), acc("c", "S1-GC-DE-Slava-TT-3 (London)"), acc("d", "S2-GC-DE-Slava-TT-2 (London)")];
  assert.deepEqual(tiktokAdvertiserFamily(list, "b")?.family.map((a) => a.advertiserId), ["a", "b", "c"]);
  // one account alone: a family of one
  assert.deepEqual(tiktokAdvertiserFamily(LIST, "900")?.family.map((a) => a.advertiserId), ["900"]);
});

test("no family without a number in the name, or for an account the list does not have", () => {
  assert.equal(tiktokAdvertiserFamily(LIST, "500"), null);
  assert.equal(tiktokAdvertiserFamily(LIST, "nope"), null);
  assert.equal(tiktokAdvertiserFamily(LIST, ""), null);
});

// ---------- the row ----------

test("campaign 01 keeps its account, every next campaign takes the next one of the family", () => {
  const cards = board(3, { advertiser: id(1) });
  const res = done(cards);
  assert.deepEqual(res.cards.map((c) => c.advertiser), [id(1), id(2), id(3)]);
  assert.equal(res.cards[0], cards[0]); // the first campaign is not touched
  assert.equal(res.changed, 2);
  assert.equal(res.short, 0);
  assert.equal(res.skipped, 0);
  assert.equal(res.reach, 2);
});

test("the row is counted from the account campaign 01 HAS — 16 gives 17, 18, … not 1, 2, 3", () => {
  const list = Array.from({ length: 40 }, (_, i) => aleph(i + 1));
  const res = done(board(15, { advertiser: id(16) }), list);
  assert.deepEqual(
    res.cards.map((c) => c.advertiser),
    Array.from({ length: 15 }, (_, i) => id(16 + i)),
  );
  assert.equal(res.from, aleph(16).name);
  assert.equal(res.range, "GC MEDIACORE - HS - BR - 17–30 - Aleph GC S UAE USD");
});

test("a number that is not launchable is stepped over: 3 is followed by 5", () => {
  const res = done(board(3, { advertiser: id(2) }));
  assert.deepEqual(res.cards.map((c) => c.advertiser), [id(2), id(3), id(5)]);
});

test("everything else on the campaign stays; the pixel is the new account's own (a clean pick)", () => {
  const cards = board(2, { advertiser: id(1), pixel: "PX-ONE", suffix: "TAG", countries: ["BR", "MX"] });
  const res = done(cards);
  assert.equal(res.cards[1].pixel, "");
  // (a moved card is a draft: its launch state is cleared, as after any edit)
  assert.deepEqual({ ...res.cards[1], advertiser: "", pixel: "" }, { ...cards[1], advertiser: "", pixel: "", msg: undefined, progress: undefined });
  assert.equal(res.cards[0].pixel, "PX-ONE"); // campaign 01 keeps its own pick
});

test("the row never wraps: campaigns the family has no account for keep the one they have", () => {
  const cards = board(5, { advertiser: id(3) });
  const res = done(cards);
  assert.deepEqual(res.cards.map((c) => c.advertiser), [id(3), id(5), id(3), id(3), id(3)]);
  assert.equal(res.changed, 1);
  assert.equal(res.short, 3);
  assert.equal(res.reach, 1);
  assert.equal(res.end, aleph(5).name);
  for (const i of [2, 3, 4]) assert.equal(res.cards[i], cards[i]);
});

test("an empty campaign takes its account too; a campaign already on its account is left as it is", () => {
  const cards = [card({ id: "c1", advertiser: id(1) }), card({ id: "c2", advertiser: id(2), pixel: "PX-ONE" }), card({ id: "c3", advertiser: "", pixel: "" })];
  const res = done(cards);
  assert.deepEqual(res.cards.map((c) => c.advertiser), [id(1), id(2), id(3)]);
  assert.equal(res.cards[1], cards[1]); // the same object — its pixel pick survives
  assert.equal(res.changed, 1);
  const again = done(res.cards);
  assert.equal(again.changed, 0);
  assert.ok(again.cards.every((c, i) => c === res.cards[i]));
});

test("a queued or failed campaign that takes a new account is a draft again; a held one keeps its hold", () => {
  const cards = [
    card({ id: "c1", advertiser: id(1) }),
    card({ id: "c2", advertiser: id(1), state: "ok", msg: "queued" }),
    card({ id: "c3", advertiser: id(1), state: "error", msg: "boom" }),
    card({ id: "c4", advertiser: id(1), state: "unsure", msg: "held" }),
  ];
  const res = done(cards);
  assert.deepEqual(res.cards.map((c) => c.state), ["idle", "idle", "idle", "unsure"]);
  assert.deepEqual(res.cards.map((c) => c.msg), [undefined, undefined, undefined, "held"]);
  assert.deepEqual(res.cards.map((c) => c.advertiser), [id(1), id(2), id(3), id(5)]);
});

test("a campaign on its way out is not touched and still holds its place in the row", () => {
  const cards = [card({ id: "c1", advertiser: id(1) }), card({ id: "c2", advertiser: id(1), state: "sending" }), card({ id: "c3", advertiser: id(1), state: "uploading" }), card({ id: "c4", advertiser: id(1) })];
  const res = done(cards);
  assert.deepEqual(res.cards.map((c) => c.advertiser), [id(1), id(1), id(1), id(5)]);
  assert.equal(res.skipped, 2);
  assert.equal(res.changed, 1);
});

test("the row says why it cannot start", () => {
  assert.match(refusal(board(1)), /Add campaigns first/);
  assert.match(refusal(board(3, { advertiser: "" })), /Pick the advertiser of campaign 01/);
  assert.match(refusal(board(3, { advertiser: "gone" })), /not among the launchable accounts/);
  assert.match(refusal(board(3, { advertiser: "500" })), /Main account has no number in its name/);
  assert.match(refusal(board(3, { advertiser: id(5) })), /BR - 5 - Aleph GC S UAE USD is the last account of its family/);
  assert.match(refusal(board(3, { advertiser: "900" })), /is the last account of its family/);
  assert.match(refusal(board(3), []), /not among the launchable accounts/);
});

// ---------- what the board says ----------

test("the banner names the campaigns and the accounts they run", () => {
  const list = Array.from({ length: 40 }, (_, i) => aleph(i + 1));
  assert.equal(tiktokAdvertiserRowNote(done(board(15, { advertiser: id(16) }), list)), "Accounts in a row: campaigns 02–15 run GC MEDIACORE - HS - BR - 17–30 - Aleph GC S UAE USD.");
  assert.equal(tiktokAdvertiserRowNote(done(board(2, { advertiser: id(1) }))), "Accounts in a row: campaign 02 runs GC MEDIACORE - HS - BR - 2 - Aleph GC S UAE USD.");
  assert.equal(
    tiktokAdvertiserRowNote(done(board(5, { advertiser: id(2) }))),
    "Accounts in a row: campaigns 02–03 run GC MEDIACORE - HS - BR - 3–5 - Aleph GC S UAE USD · 2 campaigns kept their account — no account comes after GC MEDIACORE - HS - BR - 5 - Aleph GC S UAE USD.",
  );
  const inRow = done(board(3, { advertiser: id(1) })).cards;
  assert.equal(tiktokAdvertiserRowNote(done(inRow)), "The accounts are already in a row (campaigns 02–03 run GC MEDIACORE - HS - BR - 2–3 - Aleph GC S UAE USD) — nothing changed.");
  const out = [card({ id: "c1", advertiser: id(1) }), card({ id: "c2", advertiser: id(1), state: "sending" }), card({ id: "c3", advertiser: id(1) })];
  assert.match(tiktokAdvertiserRowNote(done(out)), / · 1 skipped \(on its way out\)\.$/);
});

test("the button's hint previews the row, or says why there is none", () => {
  assert.equal(
    tiktokAdvertiserRowHint(tiktokAdvertiserRow(board(3, { advertiser: id(1) }), LIST)),
    "Campaign 01 keeps GC MEDIACORE - HS - BR - 1 - Aleph GC S UAE USD; campaigns 02–03 take the next accounts of its family: GC MEDIACORE - HS - BR - 2–3 - Aleph GC S UAE USD.",
  );
  assert.match(tiktokAdvertiserRowHint(tiktokAdvertiserRow(board(1), LIST)), /^Every campaign after 01 takes the next account .* Add campaigns first/);
  assert.match(tiktokAdvertiserRowHint(null), /^Every campaign after 01 takes the next account/);
});

// ---------- Undo ----------

test("Undo puts back the account and the pixel of every campaign the row moved — and nothing else", () => {
  const cards = [card({ id: "c1", advertiser: id(1) }), card({ id: "c2", advertiser: id(1), pixel: "PX-ONE", state: "ok", msg: "queued" }), card({ id: "c3", advertiser: "gone", pixel: "PX-TWO" })];
  const res = done(cards);
  const before = cards.filter((c, i) => res.cards[i] !== c);
  assert.deepEqual(before.map((c) => c.id), ["c2", "c3"]);
  // the buyer edits a tag after the row, then presses Undo
  const edited = res.cards.map((c) => (c.id === "c3" ? { ...c, suffix: "MINE" } : c));
  const back = undoTiktokAutofill(edited, before, TIKTOK_ADVERTISER_ROW_FIELDS);
  assert.deepEqual(back.map((c) => [c.advertiser, c.pixel]), [[id(1), "PX-ONE"], [id(1), "PX-ONE"], ["gone", "PX-TWO"]]);
  assert.equal(back[1].state, "ok"); // exactly the queued content again → queued again
  assert.equal(back[2].suffix, "MINE"); // the hand edit stays
  assert.equal(back[2].state, "idle");
});
