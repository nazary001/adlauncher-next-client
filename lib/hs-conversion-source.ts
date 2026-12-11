// «Conversion Source» of the HS partner's Facebook launches — pure and import-free, so
// `node --test tests/hs-conversion-source.test.ts` runs it straight off Node.
//
// What the partner did (their three forms — Weapon, ROAS Weapon, Juro Weapon — and their public API
// docs, read 11.12.2026): a HIGH ADX campaign takes its conversions either from the old source
// ("Old - Default") or from the new one ("New - Ditus"). A campaign on the new source carries TWO
// things that always go together:
//   · `px_src=1` at the end of its link (JURO: of its URL params);
//   · a marker in its name right after the countries group — NEW-ROAS-SRC when it bids on minimum
//     ROAS, NEW-PX-SRC on every other strategy. Their reports read the marker.
// LION refuses a campaign that has only one of the two, and an explicit "default" on a campaign
// that carries either. Their own forms write both themselves and send the field as well — and so
// do we, so the name and the link the buyer sees are the ones the campaign gets.

export type HsConversionSource = "default" | "new";

/** The pick, labels letter for letter as in the partner's forms. */
export const HS_CONVERSION_SOURCES: readonly { value: HsConversionSource; label: string }[] = [
  { value: "default", label: "Old - Default" },
  { value: "new", label: "New - Ditus" },
];

export const HS_SRC_MARK_ROAS = "NEW-ROAS-SRC";
export const HS_SRC_MARK_PX = "NEW-PX-SRC";
export type HsSourceMark = typeof HS_SRC_MARK_ROAS | typeof HS_SRC_MARK_PX;

/** The only redirect type the new source exists on (partner docs: "HIGH ADX only"). */
export const HS_NEW_SOURCE_REDIRECT = "HIGH ADX";

/** What the new source adds to a link. */
export const HS_PX_SRC = "px_src=1";

/** What a FRESH launch card is born with (owner, 11.12.2026: "по дефолту чтобы новое стояло") — the
 *  same default the partner's own forms open on. It applies where the pick is free (HIGH ADX through
 *  LION — hsSourceLock); elsewhere the card shows and launches "Old - Default". */
export const HS_FRESH_SOURCE: HsConversionSource = "new";

/** Anything that is not "new" is the old source — so a card sent by a tab opened before the pick
 *  existed (no field at all) launches exactly as that tab shows it. */
export const hsConversionSourceOf = (raw: unknown): HsConversionSource =>
  String(raw ?? "").trim().toLowerCase() === "new" ? "new" : "default";

export const hsConversionSourceLabel = (v: HsConversionSource): string =>
  HS_CONVERSION_SOURCES.find((o) => o.value === v)?.label ?? HS_CONVERSION_SOURCES[0].label;

/** The marker a campaign on the new source carries — by how it bids. */
export const hsSourceMark = (bidStrategy: string): HsSourceMark =>
  bidStrategy === "LOWEST_COST_WITH_MIN_ROAS" ? HS_SRC_MARK_ROAS : HS_SRC_MARK_PX;

/**
 * Why the pick is locked on "Old - Default" — null when the buyer may choose. The partner's own
 * select is disabled off HIGH ADX; ours also stays off the FB Token / TOOL rails, which create the
 * campaign without LION (nothing there was ever launched on the new source).
 */
export function hsSourceLock(redirectType: string, channel: "lion" | "token" | "tool" = "lion"): string | null {
  if (channel !== "lion") return "New - Ditus launches through LION API only";
  if (redirectType !== HS_NEW_SOURCE_REDIRECT) return "HIGH ADX only — the partner has no new source on other redirect types";
  return null;
}

/** Is this fresh launch on the new source? The stored pick counts only where the pick is free. */
export function hsNewSource(
  c: { conversionSource?: string; redirectType: string },
  channel: "lion" | "token" | "tool" = "lion",
): boolean {
  return hsConversionSourceOf(c.conversionSource) === "new" && hsSourceLock(c.redirectType, channel) === null;
}

/** Does the link already say "new source"? */
export const linkHasPxSrc = (link: string): boolean => /[?&]px_src=/.test(String(link ?? ""));

const MARK = "NEW-(?:ROAS|PX)-SRC";
const MARK_ANYWHERE = new RegExp(`(?:^|[\\s-])(${MARK})(?=$|[\\s-])`);
const MARK_SEGMENT = new RegExp(`^${MARK}$`);

/** The marker a name carries ("" = none) — the first one, wherever it stands. */
export function sourceMarkOf(name: string): HsSourceMark | "" {
  const m = MARK_ANYWHERE.exec(String(name ?? ""));
  return m ? (m[1] as HsSourceMark) : "";
}

/**
 * A free-text tail without any marker. The marker belongs to the fixed part of a name (right after
 * the countries) and is written by the launcher from the pick — left in the editable tail it would
 * ride to LION once more as `name_suffix`, next to the one LION writes itself (names with a doubled
 * marker exist: "… - [WORLD] - NEW-PX-SRC - NEW-PX-SRC - CAPTCHA-6 …", 21 GLO-01 clones on 11.12).
 * A tail with no marker is returned untouched.
 */
export function stripSourceMarks(tail: string): string {
  const t = String(tail ?? "");
  if (!MARK_ANYWHERE.test(t)) return t;
  return t
    .split(/\s+-\s+/)
    .map((seg) => seg.trim())
    .filter((seg) => seg && !MARK_SEGMENT.test(seg))
    .join(" - ")
    .replace(new RegExp(`(^|\\s)${MARK}(?=\\s|$)`, "g"), "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Is the name's redirect label HIGH ADX (`(#ADX [HIGH])`)? */
export const isHighAdxName = (name: string): boolean => /\(#ADX \[HIGH\]\)/.test(String(name ?? ""));

// ---- clones (LION duplicate / LION JURO) --------------------------------------------------------

/** A clone row's pick: "" = as the source (the field stays off the wire — LION keeps the source's). */
export type HsConvPick = "" | HsConversionSource;

export const HS_CONV_PICKS: readonly { value: HsConvPick; label: string }[] = [
  { value: "", label: "As source" },
  ...HS_CONVERSION_SOURCES,
];

export const hsConvPickOf = (raw: unknown): HsConvPick => {
  const v = String(raw ?? "").trim().toLowerCase();
  return v === "new" || v === "default" ? v : "";
};

/**
 * The marker a clone's name carries ("" = the clone is on the old source).
 *  - `pick` "" keeps the source's source: a source without a marker gives a clone without one; an
 *    untouched clone of a marked source keeps the source's own marker;
 *  - a clone that ends up on the new source with ANOTHER strategy than its source's, or by the
 *    buyer's pick, takes the marker of the strategy it will bid on.
 */
export function cloneSourceMark(a: {
  pick: HsConvPick;
  /** The marker in the SOURCE's name ("" = none). */
  sourceMark: HsSourceMark | "";
  /** The strategy the clone will bid on (the row's switch, else the source's). */
  strategy: string;
  /** The row switched the strategy away from the source's. */
  switched: boolean;
}): HsSourceMark | "" {
  if (a.pick === "default") return "";
  if (a.pick === "" && !a.sourceMark) return "";
  if (a.pick === "" && !a.switched) return a.sourceMark;
  return a.strategy ? hsSourceMark(a.strategy) : a.sourceMark || HS_SRC_MARK_PX;
}

/**
 * Why a clone row's pick cannot be fired — null when it can. `kind` is the LION call behind the
 * row: the duplicator or JURO (`/jurar/`).
 *  - "New - Ditus" needs a HIGH ADX source (partner docs; a name that does not follow the grammar
 *    is left to LION to judge);
 *  - JURO cannot move a publication OFF the new source: its link already carries `px_src` and JURO
 *    re-uses the publication as it is — LION refuses "default" there.
 */
export function clonePickProblem(pick: HsConvPick, sourceName: string, kind: "duplicate" | "juro"): string | null {
  const name = String(sourceName ?? "");
  if (pick === "new" && /\(#ADX[^)]*\)/.test(name) && !isHighAdxName(name)) {
    return "New - Ditus works on HIGH ADX only — this source is on another redirect type";
  }
  if (pick === "default" && kind === "juro" && sourceMarkOf(name)) {
    return "This source is already on New - Ditus and JURO re-uses its publications as they are — pick “As source” or “New - Ditus”";
  }
  return null;
}
