// "Accounts in a row" for the TikTok launcher (team ask 01.12.2026: «я первый ак сделал как шаблон,
// потом делаю клоны их, например 15 шт, и можно чтоб в этих аках было все так же, кроме самого аккаунта,
// вот я взял 1 алеф, а чтоб во втором аке был 2 алеф, в 3 аке 3 алеф … выбираю в первой компании 16 ак
// алеф, и потом во второй компании делается 17 ак алеф, в третьей компании 18 ак алеф»). Campaign 01
// keeps the advertiser the buyer picked on it; every next campaign takes the NEXT account of the same
// numbered family — the accounts whose names differ from it only in their number ("GC MEDIACORE - HS -
// BR - 16 - Aleph GC S UAE USD" → BR - 17 → BR - 18 …). Only the accounts the picker offers take part,
// so a number that is not launchable right now is stepped over (… 23 → 25 …). The row never wraps: a
// campaign the family has no account for keeps the one it has, and the board says how many did. Pure —
// the board's cards stay the board's, `node --test tests/tiktok-advertiser-row.test.ts` runs it
// straight off Node.

import { type TiktokAutofillCard, type TiktokAutofillPatch, tiktokAutofillTakes } from "./tiktok-autofill.ts";

/** An account as the picker lists it. */
export type TiktokRowAdvertiser = { advertiserId: string; name: string };

/** The slice of a launcher card a row reads and writes. */
type RowCard = Pick<TiktokAutofillCard, "id" | "advertiser" | "pixel" | "state" | "msg" | "progress">;

const squash = (name: string): string => String(name ?? "").replace(/\s+/g, " ").trim();

/** A name as its texts and its numbers: "BR - 16 - Aleph" → ["BR - ", " - Aleph"] around ["16"]. */
function split(name: string): { texts: string[]; numbers: string[] } {
  const all = squash(name).split(/(\d+)/);
  return { texts: all.filter((_, i) => i % 2 === 0), numbers: all.filter((_, i) => i % 2 === 1) };
}

/** Digit runs by value — 9 before 10, whatever their length (no Number: a run can be any length). */
function byValue(a: string, b: string): number {
  const x = a.replace(/^0+(?=\d)/, "");
  const y = b.replace(/^0+(?=\d)/, "");
  return x.length - y.length || (x < y ? -1 : x > y ? 1 : 0);
}

/**
 * The numbered family of an account, in counting order, and where the account stands in it: every
 * listed account whose name is the same text around the numbers (spaces and letter case aside) and
 * differs in ONE number — with several numbers in a name, the one that changes across the most
 * accounts while the others stay ("S1-…-TT-2" counts TT-1, TT-2, TT-3 and leaves S2-…-TT-2 alone).
 * null = the account is not in the list, or its name carries no number.
 */
export function tiktokAdvertiserFamily(
  advertisers: readonly TiktokRowAdvertiser[],
  advertiserId: string,
): { family: TiktokRowAdvertiser[]; at: number; counter: number } | null {
  const start = advertisers.find((a) => a.advertiserId === advertiserId);
  if (!start) return null;
  const own = split(start.name);
  if (own.numbers.length === 0) return null;
  const ownTexts = own.texts.map((t) => t.toLowerCase());
  const alike = advertisers
    .map((account) => ({ account, name: split(account.name) }))
    .filter(({ name }) => name.texts.length === ownTexts.length && name.texts.every((t, i) => t.toLowerCase() === ownTexts[i]));
  let counter = 0;
  let members: typeof alike = [];
  for (let k = 0; k < own.numbers.length; k++) {
    const sameButK = alike.filter(({ name }) => name.numbers.every((n, i) => i === k || n === own.numbers[i]));
    if (sameButK.length >= members.length) {
      members = sameButK;
      counter = k;
    }
  }
  const family = [...members].sort((x, y) => byValue(x.name.numbers[counter], y.name.numbers[counter])).map((m) => m.account);
  return { family, at: family.findIndex((a) => a.advertiserId === advertiserId), counter };
}

/** Several accounts of one family as ONE name with the number as a range: "… BR - 17–30 - Aleph …". */
function rangeName(first: TiktokRowAdvertiser, last: TiktokRowAdvertiser, counter: number): string {
  if (first.advertiserId === last.advertiserId) return squash(first.name);
  const all = squash(first.name).split(/(\d+)/);
  const at = counter * 2 + 1;
  return `${all.slice(0, at).join("")}${all[at]}–${split(last.name).numbers[counter]}${all.slice(at + 1).join("")}`;
}

export type TiktokAdvertiserRow<T> = {
  cards: T[];
  /** Campaigns that took a new account. */
  changed: number;
  /** Campaigns the row could not reach — uploading or submitting right now. */
  skipped: number;
  /** Campaigns left on the account they had: the family has no account for them. */
  short: number;
  /** How many campaigns after 01 the family has an account for. */
  reach: number;
  /** The account the row is counted from — campaign 01's. */
  from: string;
  /** The accounts the row hands out, as one name ("… BR - 17–30 - Aleph …"). */
  range: string;
  /** The family's last account. */
  end: string;
};

/**
 * Every card after the row: campaign 01 as it is, campaign N on the (N−1)-th account after campaign
 * 01's in its family. A card that takes a new account starts with a clean pixel (the card's own rule:
 * the pixel is the account's) and, queued or failed, is a draft again; a held one keeps its hold. A
 * card that is already on its account, is on its way out, or has no account left in the family is the
 * SAME object. A refusal says why there is no row to make.
 */
export function tiktokAdvertiserRow<T extends RowCard>(cards: readonly T[], advertisers: readonly TiktokRowAdvertiser[]): TiktokAdvertiserRow<T> | { refusal: string } {
  if (cards.length < 2) return { refusal: "Add campaigns first — campaign 01 keeps its account and every next campaign takes the next one" };
  const first = cards[0].advertiser;
  if (!first) return { refusal: "Pick the advertiser of campaign 01 — the row is counted from it" };
  const start = advertisers.find((a) => a.advertiserId === first);
  if (!start) return { refusal: "Campaign 01's advertiser is not among the launchable accounts — pick another one" };
  const fam = tiktokAdvertiserFamily(advertisers, first);
  if (!fam) return { refusal: `${squash(start.name)} has no number in its name — there is no next account to count to` };
  const next = fam.family.slice(fam.at + 1);
  if (next.length === 0) return { refusal: `${squash(start.name)} is the last account of its family — no account comes after it` };

  let changed = 0;
  let skipped = 0;
  let short = 0;
  const out = cards.map((c, i) => {
    if (i === 0) return c;
    const target = next[i - 1];
    if (!target) {
      short++;
      return c;
    }
    if (!tiktokAutofillTakes(c)) {
      skipped++;
      return c;
    }
    if (c.advertiser === target.advertiserId) return c;
    changed++;
    const moved: T = { ...c, advertiser: target.advertiserId, pixel: "" };
    if (c.state !== "unsure") {
      moved.state = "idle";
      moved.msg = undefined;
      moved.progress = undefined;
    }
    return moved;
  });
  const reach = Math.min(cards.length - 1, next.length);
  return {
    cards: out,
    changed,
    skipped,
    short,
    reach,
    from: squash(start.name),
    range: rangeName(next[0], next[reach - 1], fam.counter),
    end: squash(fam.family[fam.family.length - 1].name),
  };
}

/** What a row writes — the account and its pixel — for the board's one Undo (undoTiktokAutofill). */
export const TIKTOK_ADVERTISER_ROW_FIELDS: TiktokAutofillPatch = { advertiser: { advertiser: "", pixel: "" } };

const no2 = (n: number): string => String(n).padStart(2, "0");
const who = (reach: number, one: string, many: string): string => (reach === 1 ? `campaign 02 ${one}` : `campaigns 02–${no2(reach + 1)} ${many}`);

/** The banner under the header after a row. */
export function tiktokAdvertiserRowNote(r: Omit<TiktokAdvertiserRow<unknown>, "cards">): string {
  const runs = `${who(r.reach, "runs", "run")} ${r.range}`;
  let note = r.changed > 0 ? `Accounts in a row: ${runs}` : `The accounts are already in a row (${runs}) — nothing changed`;
  if (r.short > 0) note += ` · ${r.short} campaign${r.short === 1 ? " kept its" : "s kept their"} account — no account comes after ${r.end}`;
  if (r.skipped > 0) note += ` · ${r.skipped} skipped (on ${r.skipped === 1 ? "its" : "their"} way out)`;
  return `${note}.`;
}

/** The button's hint: the row it would make now, or why it cannot (null = the accounts are not loaded). */
export function tiktokAdvertiserRowHint(r: Omit<TiktokAdvertiserRow<unknown>, "cards"> | { refusal: string } | null): string {
  const what = "Every campaign after 01 takes the next account of campaign 01's family (BR - 16 → 17 → 18 …).";
  if (!r) return what;
  if ("refusal" in r) return `${what} ${r.refusal}.`;
  return `Campaign 01 keeps ${r.from}; ${who(r.reach, "takes the next account", "take the next accounts")} of its family: ${r.range}.`;
}
