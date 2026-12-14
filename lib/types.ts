export type FileItem = {
  id: string;
  name: string;
  size: number;
  kind: "image" | "video" | "other";
  url: string;
  /** Optional custom COVER image for a video creative (session-local object URL, like `url`).
   *  Rides to the launch as the creative's thumbnail — HS FB-Token rail only (LION's create
   *  contract takes bare creative URLs and picks its own frame). */
  cover?: { url: string; name: string };
};

/** One Meta city (Graph search type=adgeolocation, location_types city): `key` is Meta's stable id,
 *  `country` its ISO-2, `name` / `region` what the picker shows. */
export type CityPick = { key: string; name: string; region: string; country: string };

export type Campaign = {
  id: string;
  collapsed: boolean;
  /** Fixed, non-editable naming prefix (e.g. "[04.08] - (t1) - "); baked at creation. */
  namePrefix: string;
  /** Editable suffix the user types after the prefix. Full name = namePrefix + name. */
  name: string;
  profile: string;
  account: string;
  /** LION partners: page name from the profile catalog. Token-fanpage partners (Indians): the
   *  PICKED fanpage ID (names duplicate across the token's pages, so the id is the value). */
  page: string;
  /** Token-fanpage partners: the page id the board's least-filled fill chose for this card. While
   *  `page` still equals it the fill may move the card as fill counts land; a buyer's own pick
   *  (page ≠ autoPage) is never touched. Client-side only — the server ignores it. */
  autoPage?: string;
  pixel: string;
  objective: string;
  bidStrategy: string;
  conversionEvent: string;
  /** conversions → link gets &fire=click (Purchase on click); clicks → no fire. */
  optimization: "conversions" | "clicks";
  budget: string;
  bidCap: string;
  title: string;
  copy: string;
  cta: string;
  link: string;
  landing: string;
  gcm: string;
  redirectType: string;
  /** HS cards: where the campaign takes its conversions from — "default" (the partner's "Old -
   *  Default") or "new" ("New - Ditus": `px_src=1` in the link + a NEW-…-SRC marker in the name;
   *  HIGH ADX through LION only — lib/hs-conversion-source). A fresh HS card is born "new"
   *  (HS_FRESH_SOURCE); missing = "default" — a card from a tab opened before the pick existed. */
  conversionSource?: "default" | "new";
  paramMode: string;
  headline: string;
  countries: string[];
  locales: string[];
  category: string;
  placement: string;
  /** AV cards: which Meta platforms the launch runs on — "facebook" | "instagram" |
   *  "facebook+instagram" | "auto" (lib/publisher-platforms, owner ask 30.09). Missing = the default,
   *  Facebook (drafts saved before the pick existed); only the AV route reads it. */
  platforms?: string;
  /** AV cards: the TOOL session (FB profile) the launch runs on — its id as digits; "" / missing =
   *  Auto (TOOL picks a session that sees the account). Owner ask 30.09; only the AV route reads it. */
  toolSession?: string;
  /** City targeting (owner ask 18.11: «запуски на конкретный город») — Meta cities picked from the
   *  /api/geo/cities search, each inside one of `countries`. Launches through TOOL ONLY (TOOL takes
   *  them in targeting.raw.geo_locations — lib/city-targeting); a country with a picked city is
   *  targeted by its cities, the others stay whole. Missing / [] = whole countries (old drafts). */
  cities?: CityPick[];
  /** Radius around every picked city, km as digits ("0" = the city alone) — lib/city-targeting
   *  CITY_RADII. Missing = DEFAULT_CITY_RADIUS. */
  cityRadius?: string;
  ageMin: string;
  userOs: string;
  files: FileItem[];
};

/** A fresh campaign. `name` = the editable suffix, defaulted to the launching user's username. */
export function makeCampaign(id: string, namePrefix = "", name = ""): Campaign {
  return {
    id,
    collapsed: false,
    namePrefix,
    name,
    profile: "",
    account: "",
    page: "",
    pixel: "",
    objective: "OUTCOME_SALES",
    bidStrategy: "LOWEST_COST_WITHOUT_CAP",
    conversionEvent: "PURCHASE",
    optimization: "conversions",
    budget: LAUNCH_DEFAULT_BUDGET,
    bidCap: "",
    title: "",
    copy: "",
    cta: "LEARN_MORE",
    link: "",
    landing: "",
    gcm: "",
    redirectType: "META ADX",
    paramMode: "url_tags",
    headline: "",
    countries: [],
    locales: [],
    category: "",
    placement: "FULL",
    platforms: "facebook", // = publisher-platforms DEFAULT_PLATFORM_CHOICE (this file stays import-free)
    cities: [],
    cityRadius: "40", // = city-targeting DEFAULT_CITY_RADIUS
    ageMin: "18",
    userOs: "all",
    files: [],
  };
}

/** Full campaign name for display and launch = fixed prefix + editable suffix. */
export function fullName(c: Campaign): string {
  return `${c.namePrefix}${c.name}`.trim();
}

/**
 * Channel marker inside the FIXED name part for MO launches born through a PERSONAL "soc" token
 * (FB_MO_SOC_TOKENS) instead of the system user — same convention as HS's ` TOKEN - ` marker:
 * the marker says HOW THE RUN WAS CREATED, so soc-born and system-born campaigns are tellable
 * apart in every list that only shows names. WHICH soc signed it lives in the gcm registry notes
 * (`claimed via adlauncher launch (soc:<name>)`), not in the name.
 */
export const MO_SOC_MARK = "SOC - ";

/** Guarantee the SOC marker on a name about to be created through a soc token (server-side truth —
 *  an old/tampered client may send an unmarked name). Prefix-shaped names (`[DD/MM] (MO) - …`)
 *  get it between the fixed prefix and the tail; anything else gets it prepended. */
export function moEnsureSocMark(name: string): string {
  if (/(?:^|\s)SOC\s*-\s*/.test(name)) return name;
  const m = /^(\[\d{2}[./]\d{2}\]\s*\([^)]*\)\s*-\s*)([\s\S]*)$/.exec(name);
  return m ? `${m[1]}${MO_SOC_MARK}${m[2]}` : `${MO_SOC_MARK}${name}`;
}

/** The fixed name prefix follows the ACTIVE partner, never the one the card was born on: a card
 *  built on MO and launched after a switch to AIF must read "(AIF)" everywhere the name shows
 *  (live bug 23.09: AIF launches went out as "[DD/MM] (MO) - …" and read as MO runs in every
 *  list). Pure — the SAME array comes back when every prefix already matches, so the board's
 *  normalize never cascades. `prefix` is namePrefixFor(partner, today) — "" for HS. */
export function pinNamePrefix(rows: Campaign[], prefix: string): Campaign[] {
  let changed = false;
  const next = rows.map((c) => {
    if (c.namePrefix === prefix) return c;
    changed = true;
    return { ...c, namePrefix: prefix };
  });
  return changed ? next : rows;
}

/** A SCHEDULED launch is named for the day it will be BORN on, not the day it was set up: the
 *  `[DD/MM]` at the head of the fixed prefix becomes the team's (Kyiv) day of the moment `at`.
 *  A card without the dated prefix (HS — LION dates its own names) passes through untouched;
 *  `at` null = a launch pressed by hand, untouched too. Returns the SAME object when nothing changes. */
export function withNameDay(c: Campaign, at: number | null | undefined): Campaign {
  if (at == null || !Number.isFinite(at)) return c;
  const ddmm = todayPrefixDDMM(new Date(at)).replace(".", "/");
  const namePrefix = c.namePrefix.replace(/^\[\d{2}[./]\d{2}\]/, `[${ddmm}]`);
  return namePrefix === c.namePrefix ? c : { ...c, namePrefix };
}

/** Server-side belt for the partner mark inside a prefix-shaped name (`[DD/MM] (X) - …`): the
 *  route that CREATES the campaign stamps its own partner's label into the parentheses, so a
 *  stale or tampered client prefix can never name an AIF campaign "(MO)" (or vice versa).
 *  Names without the prefix grammar pass through untouched; the SOC marker after the prefix is
 *  kept (it composes with moEnsureSocMark either way round). */
export function withPartnerMark(name: string, label: string): string {
  return name.replace(/^(\[\d{2}[./]\d{2}\]\s*)\(([^)]*)\)(\s*-\s*)/, (_m, a: string, _b: string, c: string) => `${a}(${label})${c}`);
}

export function parseMoney(v: string): number {
  const s = String(v ?? "").replace(/\s/g, "");
  // Mixed "1,234.56" reads the comma as a thousands separator; otherwise every comma is a
  // decimal point (the first one wins via parseFloat). The old single-comma replace parsed
  // "1,234.56" as 1.234 — under-parsing only, but wrong.
  const n = parseFloat(s.includes(",") && s.includes(".") ? s.replace(/,/g, "") : s.replace(/,/g, "."));
  return Number.isFinite(n) ? n : 0;
}

/** Money for display — whole amounts show as a plain integer ("10"); fractional keep their value
 *  ("0,5"). No trailing ",00" cents anywhere in the UI. */
export function moneyLabel(v: string | number): string {
  const n = typeof v === "number" ? v : parseMoney(v);
  if (!Number.isFinite(n)) return "0";
  return Number.isInteger(n) ? String(n) : String(n).replace(".", ",");
}

/** Keep a money field sane: strip junk to digits + a single decimal separator (≤2 places), and
 *  clamp to `max` so absurd amounts (e.g. $100000000) can't be entered. */
export function limitMoney(raw: string, max: number): string {
  const cleaned = raw.replace(/[^\d.,]/g, "");
  const sep = cleaned.search(/[.,]/);
  let s: string;
  if (sep === -1) {
    s = cleaned;
  } else {
    const int = cleaned.slice(0, sep).replace(/[.,]/g, "");
    const dec = cleaned.slice(sep + 1).replace(/[.,]/g, "").slice(0, 2);
    s = `${int},${dec}`;
  }
  return parseMoney(s) > max ? moneyLabel(max) : s;
}

/** Cash-register entry for decimal-heavy money fields (bid cap / ROAS goal): typed digits fill
 *  hundredths from the right — "5" → "0,05", "50" → "0,50", "120" → "1,20" — so the separator
 *  places itself and a missed comma can never inflate a bid 100× ($0,50 typed as "50" → $50).
 *  The whole string re-reads as bare digits every keystroke (separator keys are no-ops, deleting
 *  shifts right), clamped to `max` like limitMoney. Budgets stay on limitMoney — integer-first
 *  fields ("7" = $7) would be maddening in this mode. */
export function limitMoneyCents(raw: string, max: number): string {
  const digits = raw.replace(/\D/g, "").slice(0, 8);
  if (!digits) return "";
  const cents = Math.min(parseInt(digits, 10), Math.round(max * 100));
  const s = String(cents).padStart(3, "0");
  return `${s.slice(0, -2)},${s.slice(-2)}`;
}

/** Cash-register DISPLAY of a money value — always two decimals, comma separator: "10" → "10,00",
 *  "0,5" → "0,50", 12.5 → "12,50". The clone boards' budget cells run in limitMoneyCents mode
 *  (owner ask 2026-09-08 — the same entry as the ROAS/bid fields, cents always visible), so
 *  every value SEEDED into them (defaults, a source's own budget) must already carry the cents:
 *  a bare "10" would re-read as 0,10 on the first keystroke. Empty/unknown stays "" (the field
 *  shows its placeholder and the $1 floor blocks the row, instead of a fake "0,00"). */
export function moneyCentsLabel(v: string | number): string {
  if (typeof v === "string" && v.trim() === "") return "";
  const n = typeof v === "number" ? v : parseMoney(v);
  if (!Number.isFinite(n)) return "";
  const s = String(Math.max(0, Math.round(n * 100))).padStart(3, "0");
  return `${s.slice(0, -2)},${s.slice(-2)}`;
}

/** Bid semantics per strategy: `cap` takes a money amount (cents at FB), `roas` takes a ROAS
 *  decimal (1,20 = 120%; event forced to PURCHASE, optimization goal VALUE), `none` bids
 *  automatically. Shared by MO (Graph API) and HS (LION) — a strategy means the same on both
 *  rails, only the submit channel differs. */
export function bidKind(strategy: string): "none" | "cap" | "roas" {
  if (strategy === "LOWEST_COST_WITH_MIN_ROAS") return "roas";
  if (strategy === "LOWEST_COST_WITH_BID_CAP" || strategy === "COST_CAP") return "cap";
  return "none";
}

/** Daily-budget defaults in major units, plain spelling (cash-register cells wrap them in
 *  moneyCentsLabel). Owner rules: launch small — a blank launcher card starts at $7, a clone at
 *  $10 — and scale winners; EXCEPT min-ROAS runs, which default to $50/day (owner ask 2026-09-11):
 *  a ROAS floor needs enough daily spend to get out of learning, $10 starves it. */
export const LAUNCH_DEFAULT_BUDGET = "7";
export const CLONE_DEFAULT_BUDGET = "10";
export const ROAS_DEFAULT_BUDGET = "50";

/** The budget a launch/clone DEFAULTS to under `strategy`: $50 on min ROAS, otherwise `base` —
 *  the surface's own default (the blank card's $7, the clone boards' $10, a source's own budget). */
export function defaultBudgetFor(strategy: string, base: string): string {
  return bidKind(strategy) === "roas" ? ROAS_DEFAULT_BUDGET : base;
}

/** The budget a row should carry after its strategy moves `prev` → `next`: an UNTOUCHED default
 *  (the value equals what `prev` defaulted to — any spelling, "10" or "10,00") follows the new
 *  strategy's default; anything the buyer typed (or cleared) stays. When both strategies default
 *  to the same amount nothing moves. Spelling-agnostic on purpose — callers re-wrap the result in
 *  their own cell format. */
export function budgetOnStrategyChange(prev: string, next: string, current: string, base: string): string {
  const from = defaultBudgetFor(prev, base);
  const to = defaultBudgetFor(next, base);
  if (parseMoney(from) === parseMoney(to)) return current;
  const untouched = current.trim() !== "" && parseMoney(current) === parseMoney(from);
  return untouched ? to : current;
}

/**
 * Compact "what it bids on" tag for the launch-monitor cards — the kind plus its amount, formatted
 * the way the delivery fields show it: min-ROAS goal → "ROAS 0,3", bid/cost cap → "bid $0,5"
 * (moneyLabel drops trailing zeros), lowest cost → "auto". `value` is the raw ROAS goal / bid-cap
 * string (or number); a ROAS goal typed in percent / ×10 form is shown as the decimal the wire
 * actually sends (normalizeRoasGoal), the ambiguous 10–20 band stays as typed. An empty value
 * on a cap/roas strategy → the kind name alone ("ROAS" / "bid") — the amount is unknown right now
 * (an inherited clone whose source bid LION hasn't reported yet). "" only when there is nothing to
 * say (a non-lowest strategy with no amount and no kind), so callers can drop the segment cleanly.
 */
export function bidTag(strategy: string, value: string | number | null | undefined): string {
  const v = value == null || value === "" ? "" : moneyLabel(value);
  switch (bidKind(strategy)) {
    case "roas": {
      const goal = v ? normalizeRoasGoal(parseMoney(String(value))) : null;
      const shown = goal != null ? moneyLabel(goal) : v;
      return shown ? `ROAS ${shown}` : "ROAS";
    }
    case "cap":
      return v ? `bid $${v}` : "bid";
    default:
      return strategy === "LOWEST_COST_WITHOUT_CAP" ? "auto" : v ? `$${v}` : "";
  }
}

/**
 * Min-ROAS goals the team actually runs are decimals well under 2 (0,20–0,50 typical; the live
 * optimizer nudges floors ±0,01). Buyers still keep typing the PERCENT form (30 = 30%) or a ×10
 * slip (3 = 0,30) — exactly what put ×100/×10 floors on 1159 campaigns (mass ÷100 Graph fix
 * 2026-08-20). One shared rule, same bands as that fix, applied at EVERY wire point (MO create,
 * MO clones, HS token create, LION create/duplicate, token-duplicate) so a mis-entered goal can
 * never reach Meta again:
 *   goal < 2       → already the decimal → kept as typed;
 *   2 ≤ goal ≤ 10  → ×10 slip           → ÷10  (3 → 0,30);
 *   goal ≥ 20      → percent form       → ÷100 (30 → 0,30);
 *   10 < goal < 20 → ambiguous (1,2? 0,12?) → null = refuse, the buyer must retype.
 * Rounded to 4 decimals — the Meta wire unit is the floor × 10000 integer.
 */
/**
 * The MO/AIF `[DD/MM]` born-prefix date of a campaign name as `DD.MM` — ALWAYS the team's
 * (Kyiv) calendar day, the zone the auto-landings prepare-launch route stamps too (HS names keep
 * LION's São Paulo day through hs-launch todaySaoPauloDDMM). Never the renderer's clock: the
 * boards are server-rendered on Vercel (UTC) and hydrated in the buyer's zone, and a clock-local
 * date differed between the two for hours every night (React #418 hydration error on every
 * board open, live 09-09) and stamped zone-dependent born-dates across the team. Deterministic
 * for a given instant on server and client alike.
 */
export function todayPrefixDDMM(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", day: "2-digit", month: "2-digit" }).formatToParts(now);
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  return `${day}.${month}`;
}

export function normalizeRoasGoal(goal: number): number | null {
  if (!Number.isFinite(goal) || goal <= 0) return null;
  if (goal < 2) return goal;
  if (goal <= 10) return Math.round(goal * 1000) / 10000;
  if (goal >= 20) return Math.round(goal * 100) / 10000;
  return null;
}

/** Cap-based bid strategies (bid cap / cost cap) need a positive bid amount; without it Meta
 *  rejects the ad set ("Bid amount required for the bid strategy provided"). Min-ROAS equally
 *  needs its positive ROAS goal (same field). Lowest-cost bids automatically and needs none. */
export function bidAmountMissing(c: Campaign): boolean {
  if (c.bidStrategy === "LOWEST_COST_WITHOUT_CAP") return false;
  const v = parseMoney(c.bidCap);
  if (v <= 0) return true;
  // Min-ROAS: the ambiguous 10–20 band is rejected at EVERY wire point (normalizeRoasGoal →
  // null) — a card carrying it must not read "ready" while the bid field shows the band error;
  // the dot, the bay count and the launch filter must agree with the field (review find 08-24).
  return bidKind(c.bidStrategy) === "roas" && normalizeRoasGoal(v) == null;
}

type ReadyOpts = {
  landing?: boolean;
  /** VC: the landing slot holds a pasted partner link — readiness also needs it to pass this check
   *  (lib/vc-link vcDestination), not just be non-empty. */
  landingValid?: (v: string) => boolean;
  profile?: boolean;
  page?: boolean;
  account?: boolean;
  pixel?: boolean;
  gcm?: boolean;
  /** LION partners: the typed destination link is the ad's landing — require a real http(s) URL. */
  link?: boolean;
  /** LION partners: title + primary text are hard-required by the create weapon. */
  adText?: boolean;
  /** When set (MO), a min-ROAS card is ready ONLY with this exact pixel id — the partner's HS
   *  value pixel; every other pixel fails value optimization or is banned by owner rule. */
  roasPixel?: string;
  /** AV: the name body is the locked destination part inside the prefix — the typed tail may be empty. */
  nameOptional?: boolean;
  /** A partner's own whole-card check (VC: the optimization agrees with the event the picked ready
   *  landingpage fires — lib/vc-link vcReadyEventMismatch); false = not ready. */
  fit?: (c: Campaign) => boolean;
  /** The launch rides TOOL — the only rail that can target cities. Off (the default), a card carrying
   *  cities is NOT ready: every other rail would silently widen it to the whole country. */
  citiesAllowed?: boolean;
};

/** A usable ad destination — http(s) and no whitespace inside. */
export const isHttpUrl = (v: string): boolean => /^https?:\/\/\S+$/i.test((v ?? "").trim());

export function isReady(c: Campaign, opts: ReadyOpts = {}): boolean {
  // All requirements default OFF — callers pass launchReadyOpts(partner) to turn on exactly what
  // that partner needs. (profile used to default ON, which would wrongly gate the Indians partner —
  // usesProfile:false — as never-ready if ever called without opts.)
  const {
    landing = false,
    landingValid,
    profile = false,
    page = false,
    account = false,
    pixel = false,
    gcm = false,
    link = false,
    adText = false,
    roasPixel = "",
    nameOptional = false,
    fit,
    citiesAllowed = false,
  } = opts;
  if ((!nameOptional && !c.name.trim()) || c.countries.length === 0) return false;
  if (fit && !fit(c)) return false;
  if (!citiesAllowed && (c.cities?.length ?? 0) > 0) return false;
  if (profile && !c.profile) return false;
  if (landing && !c.landing) return false;
  if (landing && landingValid && !landingValid(c.landing)) return false;
  if (page && !c.page) return false;
  if (account && !c.account) return false;
  if (pixel && !c.pixel) return false;
  if (link && !isHttpUrl(c.link)) return false;
  if (adText && (!c.title.trim() || !c.copy.trim())) return false;
  // gcm-monetized partners: a card without a claimed code isn't ready (its tracking link would
  // carry an empty gcm=). The server re-claims on launch, but the UI must not show "ready" without it.
  if (gcm && !c.gcm) return false;
  // A cleared/zero daily budget would create the campaign then get the ad set rejected by Meta
  // (orphan + burnt gcm) — never let such a card count as launchable. $1 = Meta's USD daily floor.
  if (parseMoney(c.budget) < 1) return false;
  if (bidAmountMissing(c)) return false;
  // Min-ROAS is pinned to the partner's value pixel (owner rule 2026-08-11) — any other pixel
  // would be rejected by the launch route anyway, so the card must not read as launchable.
  if (roasPixel && bidKind(c.bidStrategy) === "roas" && c.pixel !== roasPixel) return false;
  return true;
}

/** A campaign can actually fire only if it's ready AND carries a creative (video or image). */
export function isLaunchable(c: Campaign, opts: ReadyOpts = {}): boolean {
  return isReady(c, opts) && firstMedia(c) !== undefined;
}

/** The creative a launch will upload: the first video, else the first image (video is the
 *  launcher's native format and wins when a card carries both). */
export function firstMedia(c: Campaign): FileItem | undefined {
  return c.files.find((f) => f.kind === "video") ?? c.files.find((f) => f.kind === "image");
}
