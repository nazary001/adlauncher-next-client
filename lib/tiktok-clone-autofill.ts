// "Autofill all rows" for the TikTok clone / JURO board (owner ask 07.12.2026: «в нашем гло 1 клонере
// по тик току … нужно добавить смену гео, языка, бид роас, бюджет … автофил для массовых действий»,
// with a screenshot of the HS clone board's form): the ticked fields of ONE form land on every row of
// the wave — mode + bid / ROAS goal, budget, copies. Pure — the board's rows stay the board's, this
// only says what each row becomes (and what Undo puts back), so `node --test
// tests/tiktok-clone-autofill.test.ts` runs it straight off Node.
//
// Geo and language are NOT fields here: tiktok-weapon's clone and JURO copy the source's countries
// and language and read no override (partner docs: "Inherits identity, creative, locales, targeting
// …"; validation probes 07.12.2026 — no geo / language field changes any answer of the clone
// validator). The form shows the targeting block locked with that reason (TIKTOK_CLONE_GEO_LOCKED).

import {
  TIKTOK_BID_MAX,
  TIKTOK_BUDGET_MAX,
  TIKTOK_BUDGET_MIN,
  TIKTOK_CAMPAIGN_ID_RE,
  parseDecimal,
  parseTiktokBid,
  parseTiktokRoas,
  tiktokModeKind,
  type TiktokBidKind,
} from "./tiktok-launch.ts";

export type TiktokCloneBoardMode = "clone" | "juro";

/** Why the targeting block of the form is locked — the partner's clone / JURO keep the source's
 *  countries and language (see the header of this file). */
export const TIKTOK_CLONE_GEO_LOCKED =
  "LION's TikTok clone and JURO keep the source's countries and language — tiktok-weapon takes no geo or language on a copy (checked 07.12). Another geo = a fresh launch on the Launch board.";

/** What a row's value field means under a picked mode: "" (same as the source) and Bid cap take a
 *  DOLLAR bid, Min ROAS a multiplier, the value-less modes nothing. An unknown mode reads as dollars. */
export function tiktokValueKind(bidMode: string): TiktokBidKind {
  const k = bidMode ? tiktokModeKind(bidMode) : "bid";
  return k === "unknown" ? "bid" : k;
}

export type TiktokCloneAutofillPatch = {
  /** Clone: the mode ("" = same as each source) + the value in the field's human spelling. JURO:
   *  the mode is never touched (a JURO keeps the source's), only the bid. An empty value on a
   *  dollar field = every row takes its OWN source's bid again (the machine prefill). */
  bidding?: { bidMode: string; bid: string };
  /** Daily budget, USD, in the field's cash-register spelling ("25,00"). */
  budget?: string;
  /** Copies per row ("" = the wave default). */
  copies?: string;
};

/** The slice of a board row the autofill reads and writes. */
export type TiktokCloneAutofillRow = {
  id: string;
  campaignId: string;
  /** LION facts — null while the read is in flight; dataset "missing" = out of the wave anyway. */
  info: { dataset: { state: string } } | null;
  bidMode: string;
  bid: string;
  budget: string;
  copies: string;
  /** The budget / bid still hold a MACHINE value (seed or the source's own) — late LION facts may
   *  replace it. A value the autofill sets is pinned (false): late facts never overwrite it. */
  autoBid: boolean;
  autoBudget: boolean;
  state: "idle" | "sending" | "ok" | "error" | "unsure";
  msg?: string;
};

/** How the board re-reads a row's machine values from its LION facts (only auto* fields move). */
export type TiktokAutofillCtx<T> = { mode: TiktokCloneBoardMode; prefill: (row: T) => Partial<T> };

export const tiktokAutofillEmpty = (p: TiktokCloneAutofillPatch): boolean => !p.bidding && p.budget === undefined && p.copies === undefined;

/** Rows the autofill reaches: a real campaign id LION has not disowned, not mid-submit. A row still
 *  loading its facts is reached (its typed values are pinned before the facts land). */
export function tiktokAutofillTakes(row: Pick<TiktokCloneAutofillRow, "campaignId" | "info" | "state">): boolean {
  return TIKTOK_CAMPAIGN_ID_RE.test(String(row.campaignId ?? "").trim()) && row.state !== "sending" && row.info?.dataset.state !== "missing";
}

const sameValues = (a: TiktokCloneAutofillRow, b: TiktokCloneAutofillRow): boolean =>
  a.bidMode === b.bidMode && a.bid === b.bid && a.budget === b.budget && a.copies === b.copies;

/**
 * One row after the patch, and whether what it SENDS changed. The same object comes back when
 * nothing at all changes. A row whose values changed becomes an idle draft (a queued row is not
 * fireable until edited — the board's editRow rule); a held row keeps its hold. A pin alone (a
 * typed value equal to the machine one) changes no state.
 */
export function tiktokAutofillRow<T extends TiktokCloneAutofillRow>(row: T, patch: TiktokCloneAutofillPatch, ctx: TiktokAutofillCtx<T>): { row: T; changed: boolean } {
  if (!tiktokAutofillTakes(row)) return { row, changed: false };
  let next: T = { ...row };
  if (patch.bidding) {
    if (ctx.mode === "clone") next.bidMode = patch.bidding.bidMode;
    const kind = ctx.mode === "juro" ? "bid" : tiktokValueKind(next.bidMode);
    const typed = patch.bidding.bid.trim();
    if (kind === "none") {
      next.bid = "";
      next.autoBid = false;
    } else if (typed) {
      next.bid = typed;
      next.autoBid = false;
    } else {
      // An empty dollar field = each row's own source bid again; a ROAS mode never gets here empty
      // (tiktokAutofillProblem asks for the goal).
      next.bid = "";
      next.autoBid = true;
    }
  }
  if (patch.budget !== undefined) {
    next.budget = patch.budget;
    next.autoBudget = false;
  }
  if (patch.copies !== undefined) next.copies = patch.copies;
  next = { ...next, ...ctx.prefill(next) };
  const changed = !sameValues(row, next);
  if (!changed && next.autoBid === row.autoBid && next.autoBudget === row.autoBudget) return { row, changed: false };
  if (changed && row.state !== "unsure") {
    next.state = "idle";
    next.msg = undefined;
  }
  return { row: next, changed };
}

/** Every row after the patch, with how many changed and how many the autofill does not reach. */
export function tiktokAutofillRows<T extends TiktokCloneAutofillRow>(
  rows: readonly T[],
  patch: TiktokCloneAutofillPatch,
  ctx: TiktokAutofillCtx<T>,
): { rows: T[]; changed: number; skipped: number } {
  let changed = 0;
  let skipped = 0;
  const out = rows.map((r) => {
    if (!tiktokAutofillTakes(r)) {
      skipped++;
      return r;
    }
    const res = tiktokAutofillRow(r, patch, ctx);
    if (res.changed) changed++;
    return res.row;
  });
  return { rows: out, changed, skipped };
}

/**
 * Undo: the editable fields (with their machine / pinned flags) — and the state — of every row that
 * still exists go back to `before`; a restored machine field takes the facts that arrived since
 * (prefill), so an Undo never brings back the bare seed over a source LION has read meanwhile. Rows
 * added since keep theirs; a hold is neither lifted nor re-imposed by an undo.
 */
export function tiktokUndoAutofill<T extends TiktokCloneAutofillRow>(rows: readonly T[], before: readonly T[], prefill: (row: T) => Partial<T>): T[] {
  const byId = new Map(before.map((r) => [r.id, r]));
  return rows.map((r) => {
    const b = byId.get(r.id);
    if (!b) return r;
    const state = r.state === "unsure" || b.state === "unsure" || r.state === "sending" ? r.state : b.state;
    const back: T = {
      ...r,
      bidMode: b.bidMode,
      bid: b.bid,
      budget: b.budget,
      copies: b.copies,
      autoBid: b.autoBid,
      autoBudget: b.autoBudget,
      state,
      msg: state === b.state ? b.msg : r.msg,
    };
    return { ...back, ...prefill(back) };
  });
}

/** "mode + bid · budget · copies" — what the banner says landed. */
export function tiktokAutofillNote(p: TiktokCloneAutofillPatch, mode: TiktokCloneBoardMode): string {
  const parts: string[] = [];
  if (p.bidding) {
    const kind = mode === "juro" ? "bid" : tiktokValueKind(p.bidding.bidMode);
    const value = kind === "none" ? "" : p.bidding.bid.trim() ? (kind === "roas" ? "ROAS goal" : "bid") : "source's bid";
    parts.push(mode === "juro" ? value : value ? `mode + ${value}` : "mode");
  }
  if (p.budget !== undefined) parts.push("budget");
  if (p.copies !== undefined) parts.push("copies");
  return parts.join(" · ");
}

/** Why the form cannot be applied yet — null when it can. The board still runs the server's own
 *  builders on every row afterwards (a source-specific refusal shows on its row). */
export function tiktokAutofillProblem(p: TiktokCloneAutofillPatch, ctx: { mode: TiktokCloneBoardMode; maxCopies: number }): string | null {
  if (tiktokAutofillEmpty(p)) return "Tick at least one field";
  let bid: number | null = null;
  if (p.bidding) {
    const bidMode = ctx.mode === "juro" ? "" : p.bidding.bidMode;
    if (bidMode && tiktokModeKind(bidMode) === "unknown") return `Unknown mode "${bidMode}"`;
    const kind = ctx.mode === "juro" ? "bid" : tiktokValueKind(bidMode);
    const typed = p.bidding.bid.trim();
    if (kind === "roas") {
      if (!typed) return "Type the ROAS goal — a multiplier, 1,20 = 120 %";
      if (parseTiktokRoas(typed) == null) return "ROAS goal — 0,01 to 1000 (1,20 = 120 %)";
    } else if (kind === "bid") {
      if (!typed && bidMode) return "Type the bid per conversion in $ (e.g. 0,46)";
      if (typed) {
        bid = parseTiktokBid(typed);
        if (bid == null) return `Bid — above $0, up to $${TIKTOK_BID_MAX}`;
      }
    }
  }
  if (p.budget !== undefined) {
    const budget = parseDecimal(p.budget);
    if (!Number.isFinite(budget) || budget < TIKTOK_BUDGET_MIN) return `Budget — TikTok takes $${TIKTOK_BUDGET_MIN}/day at least`;
    if (budget > TIKTOK_BUDGET_MAX) return `Budget — at most $${TIKTOK_BUDGET_MAX}/day`;
    if (bid != null && bid >= budget) return "The bid must stay below the daily budget — check the decimal";
  }
  if (p.copies !== undefined && p.copies !== "") {
    const n = Number(p.copies);
    if (!Number.isInteger(n) || n < 1 || n > ctx.maxCopies) return `Copies — 1 to ${ctx.maxCopies}, or empty for the wave default`;
  }
  return null;
}
