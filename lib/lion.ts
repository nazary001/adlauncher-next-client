// Server-only client for the LION REST API (HS partner launches). One place holds the base URL,
// the bearer token, the retry policy and the read caches — routes stay thin.

import { juroStoryPages } from "./juro";
import { activateRetryDelay } from "./activate-retry";
import { type CampaignTeam, TEAM, judgeCampaign, teamAcrProblem, teamOffersAccount, teamOwnsProfile } from "./team.ts";

const BASE = (process.env.LION_BASE || "https://lion.highstakes.tech").replace(/\/+$/, "");
const TOKEN = process.env.LION_TOKEN ?? "";
/** Media-buyer acronym bound to the token's LION user. Campaign names must carry it — LION
 *  rejects a mismatched `(ACR)` segment, so it is configuration, not user input. */
export const LION_ACR = process.env.LION_ACR ?? "";

export class LionError extends Error {
  status?: number;
  detail?: unknown;
  constructor(message: string, status?: number, detail?: unknown) {
    super(message);
    this.name = "LionError";
    this.status = status;
    this.detail = detail;
  }
}

export const lionConfigured = (): boolean => Boolean(TOKEN && LION_ACR);
/** Token-only readiness for reads that carry no campaign name (the Snapchat report): LION_ACR is
 *  the FB rail's account and must not gate them. */
export const lionTokenConfigured = (): boolean => Boolean(TOKEN);

/** Fetch with auth + one retry on network errors / 5xx (LION lags routinely per live memory).
 *  4xx bodies are surfaced verbatim — they carry the actionable reason.
 *  `attempts=1` disables the retry — REQUIRED for campaign-creating writes: a network error or
 *  5xx is an AMBIGUOUS outcome (LION may have accepted the task before the answer was lost), and
 *  re-sending such a call can create a second campaign. Reads and idempotent status/budget
 *  writes keep the retry. */
async function lionFetch(path: string, init?: RequestInit, attempts = 2): Promise<unknown> {
  if (!TOKEN) throw new LionError("LION_TOKEN is not configured");
  // Another team's LION key on this build would launch one team's campaigns under the other's name.
  const wrongTeam = teamAcrProblem(LION_ACR);
  if (wrongTeam) throw new LionError(wrongTeam, 500);
  const url = `${BASE}${path}`;
  let lastErr: unknown;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          "Content-Type": "application/json",
          ...(init?.headers ?? {}),
        },
        cache: "no-store",
        // A hung LION socket must not eat a whole function window (the duplicate pump fires up
        // to 45 sequential calls). Aborting a WRITE is the same ambiguous outcome as a network
        // cut — exactly-once callers surface it as an error and never resend.
        signal: AbortSignal.timeout(60_000),
      });
      const text = await res.text();
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        body = text; // LION sends some errors as plain text (e.g. 404 with a sentence)
      }
      if (res.ok) return body;
      if (res.status >= 500 && attempt < attempts - 1) {
        lastErr = new LionError(`LION ${res.status}`, res.status, body);
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const msg =
        typeof body === "string" && body
          ? body.slice(0, 300)
          : ((body as Record<string, unknown> | null)?.error as string) || `LION HTTP ${res.status}`;
      throw new LionError(msg, res.status, body);
    } catch (e) {
      if (e instanceof LionError && e.status && e.status < 500) throw e;
      lastErr = e;
      if (attempt < attempts - 1) {
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new LionError(String(lastErr));
}

export const lionGet = (path: string): Promise<unknown> => lionFetch(path);
export const lionPost = (path: string, body: unknown): Promise<unknown> =>
  lionFetch(path, { method: "POST", body: JSON.stringify(body) });
/** Campaign-CREATING writes go out exactly once — an ambiguous failure (network cut, 5xx) is
 *  reported as an error and NEVER re-sent: LION may have already accepted the task, and a resend
 *  would build a second campaign. The buyer re-fires consciously after checking. */
const lionPostOnce = (path: string, body: unknown): Promise<unknown> =>
  lionFetch(path, { method: "POST", body: JSON.stringify(body) }, 1);

// ---------- typed reads (cached) ----------

export type LionAccount = { id: string; name: string; currency: string; status: number };
export type LionPage = { id: string; name: string };
export type LionLocale = { id: number; name: string };
export type LionPixel = { id: string; name: string };
export type LionProfileData = { accounts: LionAccount[]; pages: LionPage[]; locales: LionLocale[] };

type CacheEntry<T> = { at: number; value: T };
const TTL_MS = 10 * 60_000;

// Module caches are per-instance (fine locally; on Vercel a cold start just re-fetches).
const profilesCache: { entry?: CacheEntry<LionProfile[]> } = {};
const profileDataCache = new Map<string, CacheEntry<LionProfileData>>();
const pixelsCache = new Map<string, CacheEntry<LionPixel[]>>();
// De-dupe concurrent fetches of the same key (several cards ensure the same profile at once).
const inflight = new Map<string, Promise<unknown>>();

function dedupe<T>(key: string, run: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const p = run().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

const fresh = <T>(e: CacheEntry<T> | undefined): T | undefined =>
  e && Date.now() - e.at < TTL_MS ? e.value : undefined;

const str = (v: unknown): string => (v == null ? "" : String(v));

/** LION's profile list is COMPANY-WIDE: every team's key lists, reads and may launch on every team's
 *  profiles (probed 08.10). A profile of another team is therefore refused HERE — before anything is
 *  read or sent — by every reader and every campaign-creating write below, so no route can forget it. */
function assertOwnProfile(slug: string): void {
  if (!teamOwnsProfile(slug)) throw new LionError(`profile "${slug}" is not a ${TEAM.label} profile`, 403);
}

export type LionProfile = {
  /** The stable identifier every LION wire takes ("glo-01-10") — binds validate against it. */
  slug: string;
  /** LION's internal profile label ("globecoders-44") — display material; "" on FARM/RENT. */
  label: string;
  /** The anti-detect persona name ("Allie Hoile") — display material; may be empty. */
  name: string;
};

/** Profiles the token can operate on: the slug (identifier) plus LION's display fields (owner
 *  ask 09-01 — the pickers show the internal "globecoders-NN" label next to the slug). Probed
 *  09-01: names now arrive clean UTF-8 (the historical double-encoded-cyrillic issue is gone).
 *  Only THIS team's profiles (lib/team teamOwnsProfile) — LION answers the whole company's list. */
export async function lionProfiles(): Promise<LionProfile[]> {
  const cached = fresh(profilesCache.entry);
  if (cached) return cached;
  return dedupe("profiles", async () => {
    const body = (await lionGet("/api/facebook/profiles/list/")) as Record<string, unknown> | null;
    const raw = Array.isArray(body?.profiles) ? (body!.profiles as Record<string, unknown>[]) : [];
    const rows = raw
      .map((p) => ({ slug: str(p.slug), label: str(p.label).trim(), name: str(p.name).trim() }))
      .filter((p) => p.slug && teamOwnsProfile(p.slug))
      .sort((a, b) => a.slug.localeCompare(b.slug));
    if (rows.length === 0) {
      throw new LionError(raw.length > 0 ? `LION lists no ${TEAM.label} profiles` : "LION returned no profiles", undefined, body);
    }
    profilesCache.entry = { at: Date.now(), value: rows };
    return rows;
  });
}

// ---------- a profile LION itself cannot read ----------
//
// Facebook refuses a profile's user — checkpointed ("You cannot access the app till you log in to
// www.facebook.com and follow the instructions given", OAuth error 190 / subcode 459) or a session
// that died — and LION then answers profile/data/ with HTTP 200 and `data: { status: false,
// error: {…} }`, its FacebookRequestError inside. Live on GLO-01 15.10: glo-01-39 and glo-01-66,
// the FIRST profile of the picker among them — read as "no data" here, answered as a bare 502 by
// the route, shown as an endless "Loading…" by every account picker ("accounts do not load in the
// cloner"). The problem is named here, at the source: the boards tag such a profile and tell the
// buyer to pick another one until the HS team re-logs it (their anti-detect browser, not ours).

export type LionProfileProblem = {
  slug: string;
  /** Facebook's own sentence (LION relays it verbatim). */
  message: string;
  fbCode: number | null;
  fbSubcode: number | null;
  /** The user must log in on facebook.com again (subcode 459 / the checkpoint sentence). */
  checkpoint: boolean;
};

function profileReadProblem(slug: string, data: Record<string, unknown>): LionProfileProblem | null {
  if (data.status !== false && data.error == null) return null;
  const err = (data.error && typeof data.error === "object" ? data.error : {}) as Record<string, unknown>;
  // The Graph error body rides as `response` — an object, or its JSON as a string.
  let resp: Record<string, unknown> = {};
  const raw = err.response ?? err.data;
  if (raw && typeof raw === "object") resp = raw as Record<string, unknown>;
  else if (typeof raw === "string") {
    try {
      resp = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      /* a sentence, not JSON */
    }
  }
  const message =
    (str(err.message) || str(resp.message) || (typeof data.error === "string" ? data.error : "") || "LION could not read it").trim();
  const num = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const fbCode = num(resp.code ?? err.code);
  const fbSubcode = num(resp.error_subcode ?? err.error_subcode);
  const checkpoint =
    fbSubcode === 459 || /log in to www\.facebook\.com/i.test(message) || /checkpoint_url/i.test(str(resp.error_data));
  return { slug, message, fbCode, fbSubcode, checkpoint };
}

/** The sentence the route answers and the pickers show where the accounts would be. */
export const lionProfileProblemText = (p: LionProfileProblem): string =>
  p.checkpoint
    ? `LION cannot read profile "${p.slug}" — Facebook asks its user to log in again (checkpoint, error ${p.fbCode ?? 190}/${p.fbSubcode ?? 459}) — pick another profile until the HS team re-logs this one`
    : `LION cannot read profile "${p.slug}" — Facebook: ${p.message} — pick another profile until the HS team restores this one`;

/** The problem behind a thrown error when it is LION's own "cannot read this profile" verdict —
 *  never a LION outage, a timeout or an empty answer (those say nothing about the profile). */
export function lionProfileUnreadable(e: unknown): LionProfileProblem | null {
  const d = e instanceof LionError ? (e.detail as { profileUnreadable?: LionProfileProblem } | undefined) : undefined;
  return d?.profileUnreadable ?? null;
}

// Health of the team's profiles: slug → why it cannot be read right now. Remembered briefly (a
// re-logged profile should show up within minutes); a readable profile costs nothing after its
// first read (the per-slug data cache), so a re-probe re-asks LION only about the dead ones.
const HEALTH_TTL_MS = 2 * 60_000;
let healthCache: CacheEntry<Record<string, string>> | undefined;
export async function lionProfilesHealth(): Promise<Record<string, string>> {
  if (healthCache && Date.now() - healthCache.at < HEALTH_TTL_MS) return healthCache.value;
  return dedupe("profiles-health", async () => {
    const queue = [...(await lionProfiles())];
    const unreadable: Record<string, string> = {};
    // A few reads at a time — profile/data/ is LION's heaviest read (hundreds of accounts).
    await Promise.all(
      Array.from({ length: Math.min(4, queue.length) }, async () => {
        for (let p = queue.shift(); p; p = queue.shift()) {
          try {
            await lionProfileDataListed(p.slug);
          } catch (e) {
            unreadable[p.slug] = e instanceof Error ? e.message : String(e);
          }
        }
      }),
    );
    healthCache = { at: Date.now(), value: unreadable };
    return unreadable;
  });
}

/** A profile's accounts, pages and locales (the create/ bind space). A team that does not take a
 *  profile's personal ad account (lib/team personalAccounts) gets the list WITHOUT it — left out
 *  here, at the source, so no picker offers it and no creating route accepts it. */
export async function lionProfileData(slug: string): Promise<LionProfileData> {
  const listed = await lionProfileDataListed(slug);
  if (TEAM.personalAccounts) return listed;
  // The personal account is the one named after the profile's persona; when the profile list
  // cannot be read the persona is not known and nothing is hidden.
  const persona = (await lionProfiles().catch((): LionProfile[] => [])).find((p) => p.slug === slug)?.name ?? "";
  const accounts = listed.accounts.filter((a) => teamOffersAccount(a.name, persona));
  // A new object when something was left out — `listed` is the shared cache entry, never mutated.
  return accounts.length === listed.accounts.length ? listed : { ...listed, accounts };
}

/** The profile's data exactly as LION lists it. Heavy (hundreds of accounts) → cached 10 min per slug. */
async function lionProfileDataListed(slug: string): Promise<LionProfileData> {
  assertOwnProfile(slug);
  const cached = fresh(profileDataCache.get(slug));
  if (cached) return cached;
  return dedupe(`data:${slug}`, async () => {
    const body = (await lionGet(
      `/api/facebook/profile/data/?profile_slug=${encodeURIComponent(slug)}`,
    )) as Record<string, unknown> | null;
    const data = (body?.data ?? body ?? {}) as Record<string, unknown>;
    // LION's own "cannot read it" verdict (HTTP 200, data.status === false) — named before the
    // empty-answer fallback below, so the boards can tell a checkpointed profile from a hiccup.
    const problem = profileReadProblem(slug, data);
    if (problem) throw new LionError(lionProfileProblemText(problem), undefined, { profileUnreadable: problem, body });
    const accounts = (Array.isArray(data.accounts) ? (data.accounts as Record<string, unknown>[]) : []).map(
      (a) => ({ id: str(a.id), name: str(a.name), currency: str(a.currency), status: Number(a.status ?? 0) }),
    );
    const pages = (Array.isArray(data.pages) ? (data.pages as Record<string, unknown>[]) : []).map((p) => ({
      id: str(p.id),
      name: str(p.name),
    }));
    const locales = (Array.isArray(data.locales) ? (data.locales as Record<string, unknown>[]) : []).map(
      (l) => ({ id: Number(l.id ?? 0), name: str(l.name) }),
    );
    if (accounts.length === 0 && pages.length === 0) {
      throw new LionError(`LION returned no data for profile "${slug}"`, undefined, body);
    }
    const value: LionProfileData = { accounts, pages, locales };
    profileDataCache.set(slug, { at: Date.now(), value });
    return value;
  });
}

/** Pixels of one ad account under a profile. */
export async function lionAccountPixels(slug: string, accountId: string): Promise<LionPixel[]> {
  assertOwnProfile(slug);
  const key = `${slug}|${accountId}`;
  const cached = fresh(pixelsCache.get(key));
  if (cached) return cached;
  return dedupe(`px:${key}`, async () => {
    const body = (await lionGet(
      `/api/facebook/profile/account/pixels/?profile_slug=${encodeURIComponent(slug)}&account_id=${encodeURIComponent(accountId)}`,
    )) as unknown;
    // Tolerant shape read: {pixels:[…]} | {data:[…]} | bare array; entries {id,name} | {pixel_id,…}.
    const rec = (body ?? {}) as Record<string, unknown>;
    const rawList = Array.isArray(body) ? (body as unknown[]) : (rec.pixels ?? rec.data ?? []);
    const pixels = (Array.isArray(rawList) ? (rawList as Record<string, unknown>[]) : []).map((p) => ({
      id: str(p.id ?? p.pixel_id),
      name: str(p.name ?? p.pixel_name) || str(p.id ?? p.pixel_id),
    }));
    const value = pixels.filter((p) => p.id);
    // Never cache an EMPTY answer: a transient blank (LION lag) would pin "no pixels" on the
    // picker and hs/launch's bind validation for the whole TTL (review find 08-24). Profiles/
    // profile-data throw on empty for the same reason; an account can legitimately be pixel-less,
    // so here the empty list is returned but re-read on the next call.
    if (value.length > 0) pixelsCache.set(key, { at: Date.now(), value });
    return value;
  });
}

// ---------- whose campaign is it ----------
//
// LION answers details/ and targeting/ for ANY campaign of the company, whatever key asks (probed
// 08.10 — like the profile list), takes a duplicate of any of them and flips the status of any.
//   • A clone / JURO SOURCE is only read, and the copy is born on the team's own profile and ad
//     account — so a source may be anybody's campaign (owner 13.10: "клонировать же чтобы они могли
//     с любой команды кампании"; until then a team was shown its own campaigns only, and GLO-02's
//     board answered "not a GLO-02 campaign" to every id pasted from another team). The source
//     readers and the duplicate below ask no question about whose it is.
//   • A campaign the team CHANGES — an activation that arrives by ID — is judged first (lib/team
//     judgeCampaign: the acronym LION stamps at the head of the name, else the ad account).

type TeamedRow = { campaign_id?: string | number; campaign_name?: string; account_id?: string | number; error?: string };

const campaignTeams = new Map<string, CacheEntry<CampaignTeam>>();
let ownAccountsCache: CacheEntry<Set<string>> | undefined;
const bareAccount = (v: unknown): string => str(v).trim().replace(/^act_/, "");

/** Every ad account of the team's own profiles (they mirror a pool or two) — only ever needed by a
 *  strict team, for a campaign whose name carries no acronym of ours. The list as LION gives it: an
 *  account the team is not OFFERED (a persona's personal one) is the team's own all the same. */
async function ownAccountIds(): Promise<Set<string>> {
  const cached = fresh(ownAccountsCache);
  if (cached) return cached;
  return dedupe("ownaccounts", async () => {
    const ids = new Set<string>();
    let readable = 0;
    for (const p of await lionProfiles()) {
      try {
        for (const a of (await lionProfileDataListed(p.slug)).accounts) ids.add(bareAccount(a.id));
        readable++;
      } catch (e) {
        // A profile LION itself cannot read (a checkpointed Facebook user — glo-01-39 on 15.10)
        // is skipped: the team's profiles mirror one pool, so its accounts are listed by the
        // others. A LION outage still throws — a blind judge must not guess.
        if (!lionProfileUnreadable(e)) throw e;
      }
    }
    if (readable === 0) throw new LionError(`LION could not read any ${TEAM.label} profile`);
    ownAccountsCache = { at: Date.now(), value: ids };
    return ids;
  });
}

/** Judge the rows of one details/ answer and remember the verdicts. A row LION could not read
 *  (its per-id error) stays "unknown" and is NOT remembered — the next read may see it. */
async function judgeRows(rows: readonly TeamedRow[]): Promise<Map<string, CampaignTeam>> {
  const out = new Map<string, CampaignTeam>();
  for (const r of rows) {
    const id = str(r?.campaign_id);
    if (!id) continue;
    if (r.error || (!r.campaign_name && !r.account_id)) {
      out.set(id, "unknown");
      continue;
    }
    let verdict = judgeCampaign(r.campaign_name, LION_ACR, null);
    if (verdict === "unknown") {
      // A strict team and a name without our acronym: the ad account decides.
      const account = bareAccount(r.account_id);
      const mine = account ? await ownAccountIds().then((s) => s.has(account), () => null) : null;
      verdict = judgeCampaign(r.campaign_name, LION_ACR, mine);
    }
    out.set(id, verdict);
    if (verdict !== "unknown") campaignTeams.set(id, { at: Date.now(), value: verdict });
  }
  return out;
}

/** Whose campaign this is: the remembered verdict, else one bounded details/ read. "unknown" = LION
 *  cannot show it right now (a newborn it has not synced, a hiccup). */
export async function lionCampaignTeam(campaignId: string, timeoutMs = 8_000): Promise<CampaignTeam> {
  const known = fresh(campaignTeams.get(campaignId));
  if (known) return known;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<CampaignTeam>((resolve) => {
    timer = setTimeout(() => resolve("unknown"), timeoutMs);
  });
  const read = (async (): Promise<CampaignTeam> => {
    const body = (await lionPost("/api/facebook/campaigns/details/", { campaign_ids: [campaignId] })) as Record<string, unknown> | null;
    const rows = Array.isArray(body?.campaignsData) ? (body!.campaignsData as TeamedRow[]) : [];
    return (await judgeRows(rows)).get(campaignId) ?? "unknown";
  })().catch((): CampaignTeam => "unknown");
  return Promise.race([read, late]).finally(() => clearTimeout(timer));
}

/** Why this team may not change a campaign with that verdict — the text a refusal carries. */
export const lionCampaignRefusal = (campaignId: string, verdict: CampaignTeam): string =>
  verdict === "foreign"
    ? `campaign ${campaignId} is not a ${TEAM.label} campaign`
    : `campaign ${campaignId} could not be confirmed as a ${TEAM.label} campaign — LION does not show it right now; try again in a minute`;

// ---------- writes ----------

export type LionCreateResult = { result: string; task_id?: string; reason?: string; campaign_name?: string };

/** Submit ONE campaign-create task. The caller builds the campaign object (lib/hs-launch). */
export async function lionCreateCampaign(binds: {
  profile_slug: string;
  account_id: string;
  page_id: string;
  pixel_id: string;
  campaign: Record<string, unknown>;
}): Promise<LionCreateResult> {
  assertOwnProfile(binds.profile_slug);
  const body = (await lionPostOnce("/api/facebook/campaigns/create/", {
    profile_slug: binds.profile_slug,
    account_id: binds.account_id,
    page_id: binds.page_id,
    pixel_id: binds.pixel_id,
    campaigns: [binds.campaign],
  })) as Record<string, unknown> | null;
  const results = Array.isArray(body?.creation_results)
    ? (body!.creation_results as LionCreateResult[])
    : [];
  if (results.length === 0) {
    throw new LionError("LION create returned no creation_results", undefined, body);
  }
  return results[0];
}

export type LionDuplicationResult = {
  result?: string;
  task_ids?: string[];
  reason?: string;
  campaign_id?: string;
  /** v2 (partner docs 09-09): LION's RESOLVED bidding — read back to catch unit/strategy slips
   *  before a clone is activated (lib/lion-dup-bid dupBiddingMismatch). */
  bidding?: { bid_strategy?: string; conversion_event?: string; roas_goal?: number; starting_bid?: number };
  /** v2 advisories (e.g. value/currency on ROAS) — never block the task. */
  warnings?: string[];
};

/**
 * Clone ONE existing LION campaign into the picked binds (playbook-proven flow: duplicate →
 * creation-status → activate). The SOURCE may be any campaign LION shows, whichever team launched
 * it; the binds must be this team's own profile. `starting_budget` is integer CENTS of the account currency
 * (write-side convention). LION builds the clone's WHOLE name itself (re-dated prefix, "(CLONE)"
 * marker, "<landing family> <lang> <random5>") and `name_suffix` is the ONLY naming input its
 * body takes (partner API docs 09-08) — it is appended verbatim at the end. A `name` field is not
 * in the contract and was silently dropped: every clone 08-14→09-08 lost the buyer's tail that
 * way (lib/hs-clone-name). Preflight rejections (object-story creatives → "No valid creative
 * URL…") come back in duplication_results with a reason and create NOTHING.
 */
export async function lionDuplicate(args: {
  profile_slug: string;
  account_id: string;
  page_id: string;
  pixel_id: string;
  campaign_id: string;
  starting_budget: number;
  number_of_copies: number;
  name_suffix: string;
  /** Duplicate v2 (partner docs 09-09): target strategy — omitted = the source's (COST_CAP
   *  included; a provided starting_bid no longer implies bid cap). Switching to a capped
   *  strategy REQUIRES starting_bid / roas_goal, lowest cost takes neither. */
  bid_strategy?: string;
  /** Integer Meta account units of the DESTINATION currency for bid cap / cost cap (150 = $1.50
   *  or R$1,50). Legacy ROAS reading (strategy omitted on a ROAS source: goal ×100) still works
   *  but new ROAS values ride as `roas_goal` — with an EXPLICIT ROAS strategy LION reads
   *  starting_bid as a decimal multiplier, so a ×100 value would land as 90×. Omitted = inherit
   *  (LION rejects inheriting a monetary bid across account currencies). */
  starting_bid?: number;
  /** Minimum-ROAS multiplier 0.01–1000 (1.2 = 120%), never together with starting_bid. */
  roas_goal?: number;
  /** Event override (PURCHASE / CONTENT_VIEW / …) — omitted = the source's event. */
  conversion_event?: string;
  /** Targeting override (partner note 22.09, docs #fb-duplicate): ISO codes or ["WORLD"];
   *  omitted = the source's countries. Applies to every copy; LION names the clone after it. */
  country_codes?: string[];
  /** FB locales as { name, id }; omitted = the source's languages, [] = all languages. */
  locales?: { name: string; id: string }[];
  /** Conversion source (partner docs 11.12): "new" = px_src=1 on the clone's link + the NEW-…-SRC
   *  marker in its name, "default" = the old source; omitted = the source's own. */
  conversion_source?: "default" | "new";
}): Promise<LionDuplicationResult> {
  assertOwnProfile(args.profile_slug);
  const body = (await lionPostOnce("/api/facebook/campaigns/duplicate/", {
    profile_slug: args.profile_slug,
    account_id: args.account_id,
    page_id: args.page_id,
    pixel_id: args.pixel_id,
    campaigns: [
      {
        campaign_id: args.campaign_id,
        starting_budget: args.starting_budget,
        number_of_copies: args.number_of_copies,
        name_suffix: args.name_suffix,
        ...(args.bid_strategy ? { bid_strategy: args.bid_strategy } : {}),
        ...(args.starting_bid != null ? { starting_bid: args.starting_bid } : {}),
        ...(args.roas_goal != null ? { roas_goal: args.roas_goal } : {}),
        ...(args.conversion_event ? { conversion_event: args.conversion_event } : {}),
        ...(args.country_codes ? { country_codes: args.country_codes } : {}),
        ...(args.locales ? { locales: args.locales } : {}),
        ...(args.conversion_source ? { conversion_source: args.conversion_source } : {}),
      },
    ],
  })) as Record<string, unknown> | null;
  const results = Array.isArray(body?.duplication_results)
    ? (body!.duplication_results as LionDuplicationResult[])
    : [];
  if (results.length === 0) {
    throw new LionError("LION duplicate returned no duplication_results", undefined, body);
  }
  return results[0];
}

export type LionJuroResult = {
  object_story_ids?: string[];
  result?: string;
  message?: string;
  reason?: string;
  task_ids?: string[];
};

/**
 * Launch a NEW campaign from a source's page posts (`POST /jurar/`) — the JURO clone: every ad
 * re-uses an existing object story, so the ads live on the SOURCE post's fanpage (no page_id in
 * the wire — but the executor profile must list that page, probed live 08-25: "Page with ID …
 * not found in profile data"). Targeting is explicit (countries + locales); LION builds the name
 * itself (`… API - JURO - …`) and only appends `name_suffix`.
 * Money: starting_budget = CENTS. Bid: cap = CENTS; MIN_ROAS = goal ×100 int (0,9 → 90 → Meta
 * floor 9000 — probed live 08-25; the doc's "decimal 1.20" is WRONG: 1.2 lands as floor 100).
 * ⚠️ Born ACTIVE (probed live 08-25, unlike duplicate's PAUSED births) — a failed shot leaves an
 * ACTIVE 0-ad shell that LION's status/ endpoint 404s on.
 * ⚠️ This is a BUILDER, not a cloner: the campaign shell is fixed (OUTCOME_SALES, 18+, FULL
 * placement — the HS pool's contract, same as the team's bot) — the source's objective/age/
 * placements are NOT inherited, only its posts and (by the caller) its targeting/bid.
 */
export async function lionJurar(args: {
  profile_slug: string;
  account_id: string;
  pixel_id: string;
  object_story_ids: string[];
  starting_budget: number;
  country_codes: string[];
  locales: { id: number; name: string }[];
  name_suffix: string;
  bid_strategy?: string;
  starting_bid?: number;
  conversion_event: string;
  /** Conversion source (partner docs 11.12): "new" (HIGH ADX publications only) = px_src=1 and
   *  event_juro in the URL params + the NEW-…-SRC marker; "default" is refused on a publication
   *  whose link already carries px_src; omitted = the publication's own source. */
  conversion_source?: "default" | "new";
}): Promise<LionJuroResult> {
  assertOwnProfile(args.profile_slug);
  const body = (await lionPostOnce("/api/facebook/campaigns/jurar/", {
    profile_slug: args.profile_slug,
    account_id: args.account_id,
    pixel_id: args.pixel_id,
    campaigns: [
      {
        object_story_ids: args.object_story_ids,
        starting_budget: args.starting_budget,
        conversion_event: args.conversion_event,
        age_min: "18",
        position: "FULL",
        objective: "OUTCOME_SALES",
        country_codes: args.country_codes,
        locales: args.locales,
        number_of_copies: 1,
        name_suffix: args.name_suffix,
        ...(args.bid_strategy ? { bid_strategy: args.bid_strategy } : {}),
        ...(args.starting_bid != null ? { starting_bid: args.starting_bid } : {}),
        ...(args.conversion_source ? { conversion_source: args.conversion_source } : {}),
      },
    ],
  })) as Record<string, unknown> | null;
  const results = Array.isArray(body?.juro_results) ? (body!.juro_results as LionJuroResult[]) : [];
  if (results.length === 0) {
    throw new LionError("LION jurar returned no juro_results", undefined, body);
  }
  return results[0];
}

export type LionJuroSource = {
  campaignId: string;
  name: string;
  /** "UNREADABLE" = details/ can't see the campaign right now (deleted or fresh-campaign lag). */
  status: string;
  /** The page-post ids behind the source's ads — what jurar re-uses. Empty on UNREADABLE. */
  stories: string[];
  /** Page carrying those posts (story id prefix) — the executor profile must list it. */
  page: string;
  countries: string[];
  locales: { id: number; name: string }[];
  adsCount: number;
  bidStrategy: string;
  /** Source's own bid in HUMAN units (cap $ / ROAS goal decimal); null = unknown right now. */
  bid: number | null;
};

/** Everything the JURO rail needs about source campaigns in ONE details/ + targeting/ pass:
 *  the ads' object_story_ids (the posts jurar re-launches), the source targeting it inherits by
 *  default, and the bid facts for the wire scaling. MIN_ROAS goals only exist in metrics —
 *  filled from lionMyBids like lionSourceInfo does. Uncached: read once at fire time. */
export async function lionJuroSources(campaignIds: string[]): Promise<Record<string, LionJuroSource>> {
  const out: Record<string, LionJuroSource> = {};
  if (campaignIds.length === 0) return out;
  type Ad = { creative?: { object_story_id?: string } };
  type DetailsRow = {
    campaign_id?: string | number;
    campaign_name?: string;
    campaign_status?: string;
    error?: string;
    bid_strategy?: string;
    adsets?: Array<{ bid_amount?: number; adset_bid?: number; ads?: Ad[] }>;
  };
  type TargetingRow = {
    campaign_id?: string | number;
    countries_code?: string[];
    locales?: string[];
    locales_ids?: Array<number | string>;
  };
  const [detailsBody, targetingBody] = await Promise.all([
    lionPost("/api/facebook/campaigns/details/", { campaign_ids: campaignIds }) as Promise<Record<string, unknown> | null>,
    lionGet(
      `/api/facebook/campaigns/targeting/?campaign_ids=${encodeURIComponent(JSON.stringify(campaignIds))}`,
    ) as Promise<Record<string, unknown> | null>,
  ]);
  const details = Array.isArray(detailsBody?.campaignsData) ? (detailsBody!.campaignsData as DetailsRow[]) : [];
  const targeting = Array.isArray(targetingBody?.campaignsData)
    ? (targetingBody!.campaignsData as TargetingRow[])
    : [];
  const tById = new Map(targeting.map((t) => [String(t.campaign_id ?? ""), t]));
  const dById = new Map(details.map((d) => [String(d.campaign_id ?? ""), d]));
  for (const cid of campaignIds) {
    const d = dById.get(cid);
    const t = tById.get(cid);
    const locales = (t?.locales_ids ?? [])
      .map((id, i) => ({ id: Number(id), name: String((t?.locales ?? [])[i] ?? "") }))
      .filter((l) => Number.isFinite(l.id) && l.id > 0);
    if (!d || d.error) {
      out[cid] = {
        campaignId: cid, name: "", status: "UNREADABLE", stories: [], page: "",
        countries: (t?.countries_code ?? []).map(String), locales, adsCount: 0, bidStrategy: "", bid: null,
      };
      continue;
    }
    const adsets = Array.isArray(d.adsets) ? d.adsets : [];
    const ads = adsets.flatMap((a) => (Array.isArray(a.ads) ? a.ads : []));
    const stories = [...new Set(ads.map((a) => String(a.creative?.object_story_id ?? "")).filter(Boolean))];
    const bidRaw = adsets[0]?.bid_amount ?? adsets[0]?.adset_bid;
    out[cid] = {
      campaignId: cid,
      name: String(d.campaign_name ?? ""),
      status: String(d.campaign_status ?? ""),
      stories,
      page: stories[0]?.split("_")[0] ?? "",
      countries: (t?.countries_code ?? []).map(String),
      locales,
      adsCount: ads.length,
      bidStrategy: String(d.bid_strategy ?? ""),
      // A numeric 0 (lowest-cost sources on some reads) is "no bid", not a cap of 0,00 — the
      // board would prefill "0,00" into a disabled field and the wave die on bid_invalid (audit 09-09).
      bid: typeof bidRaw === "number" && bidRaw > 0 ? bidRaw : null,
    };
  }
  // MIN_ROAS goals never appear in details/ — metrics is the only read that has them (same
  // fallback as lionSourceInfo; metrics down = bid stays null and the route asks for a typed bid).
  if (campaignIds.some((cid) => out[cid].bid == null && out[cid].status !== "UNREADABLE")) {
    try {
      const bids = await lionMyBids();
      for (const cid of campaignIds) {
        if (out[cid].bid == null) {
          const b = bids.get(cid);
          if (b != null) out[cid].bid = b;
        }
      }
    } catch {
      /* metrics down — bids stay null */
    }
  }
  return out;
}

/** Flip one campaign's status. A clone's birth status is unpredictable (PAUSED in the morning,
 *  ACTIVE by afternoon — live 07-07), so the duplicate flow always activates after COMPLETED;
 *  re-activating an already-active campaign answers "Application does not have permission for
 *  this action", which is SUCCESS in disguise (playbook) — reported as alreadyActive. */
export async function lionSetCampaignStatus(
  campaignId: string,
  status: "ACTIVE" | "PAUSED",
): Promise<{ ok: boolean; alreadyActive?: boolean; message?: string }> {
  try {
    await lionPost(`/api/facebook/campaigns/${campaignId}/status/`, { status });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    // "does not have permission" = success in disguise ONLY for ACTIVATE (the playbook's probed
    // already-active answer). For PAUSE it must stay a failure: mapping it to ok would report
    // "paused" on a genuine rights denial while an override clone keeps delivering on the wrong
    // geo (review find 08-24) — a false "not confirmed" retry is the safe direction there.
    if (status === "ACTIVE" && /does not have permission/i.test(msg)) return { ok: true, alreadyActive: true };
    return { ok: false, message: msg };
  }
}

/**
 * Activate a campaign LION has just born, retrying the one refusal that heals by waiting:
 * `{id}/status/` answers "Campaign not found" until LION's own store syncs the newborn (seconds
 * to a minute — live 09-09 on a JURO clone WITH ads; the 09-08 duplicate "activate race" left a
 * born-PAUSED clone paused forever under a green row after a single attempt). Policy in
 * lib/activate-retry (tested); every other answer returns at once.
 */
export async function lionActivateWithRetry(
  campaignId: string,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<{ ok: boolean; alreadyActive?: boolean; message?: string; attempts: number }> {
  let attempt = 0;
  for (;;) {
    attempt++;
    const r = await lionSetCampaignStatus(campaignId, "ACTIVE");
    const wait = activateRetryDelay(r, attempt);
    if (wait == null) return { ...r, attempts: attempt };
    await sleep(wait);
  }
}

/** Today in LION's timezone (America/Sao_Paulo) as YYYY-MM-DD — the metrics date param. */
const saoPauloToday = (): string =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );

// campaign_bid map from metrics/ — the ONLY read that exposes a MIN_ROAS goal (details/ answers
// adset_bid:null for those). The payload is huge (tens of thousands of rows), so it's fetched
// lazily, kept as a slim id→bid map and cached 10 min.
let bidsCache: { at: number; map: Map<string, number> } | null = null;

async function lionMyBids(): Promise<Map<string, number>> {
  if (bidsCache && Date.now() - bidsCache.at < TTL_MS) return bidsCache.map;
  return dedupe("mybids", async () => {
    const body = (await lionGet(`/api/facebook/campaigns/metrics/?date=${saoPauloToday()}`)) as unknown;
    const rows = Array.isArray(body)
      ? (body as Record<string, unknown>[])
      : Array.isArray((body as Record<string, unknown> | null)?.campaigns)
        ? ((body as Record<string, unknown>).campaigns as Record<string, unknown>[])
        : [];
    const map = new Map<string, number>();
    for (const r of rows) {
      const bid = r.campaign_bid;
      if (typeof bid === "number" && bid > 0) map.set(String(r.campaign_id ?? ""), bid);
    }
    bidsCache = { at: Date.now(), map };
    return map;
  });
}

// Ads-per-fanpage tally — the HS "N/250" fill badge feed. LION has no per-page volume read, so
// the tally reduces today's metrics (the same multi-MB payload lionMyBids reads): every ACTIVE
// campaign contributes its ads to its page_id bucket. object_story_ids is 1:1 with the
// campaign's ads on this pool (verified live 08-13: 0 of 13.5k ACTIVE rows lacked it) — the
// max(1, …) floor covers a row that materializes before its stories do. Only campaigns this
// token's LION user sees are counted (the whole GLO-01 team — the dominant load on these
// pages), so like MO's tally backstop the number is an honest lower bound of what Meta's
// per-page limit meters. Cached slim (page → count), never the raw rows.
let pageVolumeCache: { at: number; counts: Record<string, number> } | null = null;

export async function lionPageAdCounts(opts: { emptyOk?: boolean } = {}): Promise<Record<string, number>> {
  if (pageVolumeCache && Date.now() - pageVolumeCache.at < TTL_MS) return pageVolumeCache.counts;
  return dedupe("pagevolume", async () => {
    const body = (await lionGet(`/api/facebook/campaigns/metrics/?date=${saoPauloToday()}`)) as unknown;
    const rows = Array.isArray(body)
      ? (body as Record<string, unknown>[])
      : Array.isArray((body as Record<string, unknown> | null)?.campaigns)
        ? ((body as Record<string, unknown>).campaigns as Record<string, unknown>[])
        : [];
    // An empty answer is a LION hiccup (or the São Paulo midnight reset), not "every page is
    // free" — throw so the client leaves badges off instead of painting believable zeros.
    // (`emptyOk`: a team that has launched nothing yet really has no rows, and its tally is only
    // ever advisory — see /api/hs/page-volume mode "tally".)
    if (rows.length === 0 && !opts.emptyOk) throw new LionError("LION metrics returned no rows", undefined, null);
    const counts: Record<string, number> = {};
    for (const r of rows) {
      if (str(r.campaign_status) !== "ACTIVE") continue;
      const pid = str(r.page_id);
      if (!pid) continue;
      const stories = Array.isArray(r.object_story_ids) ? r.object_story_ids.length : 0;
      counts[pid] = (counts[pid] ?? 0) + Math.max(1, stories);
    }
    pageVolumeCache = { at: Date.now(), counts };
    return counts;
  });
}

export type LionSourceInfo = {
  campaignId: string;
  name: string;
  status: string;
  /** MAJOR units (dollars) — LION reads are major, writes are cents (asymmetry, verified live). */
  budget: number | null;
  /** Ad set bid as LION reports it — MAJOR/decimal like all LION reads (cap $2.45 reads as
   *  2.45, verified 08-12 details==metrics; MIN_ROAS goals are the ROAS decimal, e.g. 0.34).
   *  Null = none (lowest cost) or unknown. */
  bid: number | null;
  /** Campaign-level bid strategy (details/ carries it) — names the empty-bid case. */
  bidStrategy: string;
  /** The source account's REAL billing currency (details/ account_currency; "" = unknown) —
   *  duplicate v2 refuses to inherit a monetary bid into an account of another currency. */
  currency: string;
  adsCount: number;
  countries: string[];
  /** Fanpage(s) the source's ads live on, tallied per page from the ads' story ids (one JURO ad
   *  is born per unique story, ON its page). [] = underivable (UNREADABLE / malformed stories) —
   *  the board shows no fanka meter for the row and never blocks on it. */
  pages: { pageId: string; ads: number }[];
};

/** Read source campaigns for the duplicator table: details/ (name, budget, adsets/ads) +
 *  targeting/ (countries), both answering {campaignsData:[…]} ARRAYS (form gotcha, verified
 *  07-13 — never index by campaign id). Any campaign LION shows is read in full, whichever team
 *  launched it (see "whose campaign is it"). A source details/ can't read ("Campaign data not
 *  found") is reported with status "UNREADABLE" — its duplicate would die the same way. */
export async function lionSourceInfo(campaignIds: string[]): Promise<LionSourceInfo[]> {
  if (campaignIds.length === 0) return [];
  type DetailsRow = {
    campaign_id?: string | number;
    campaign_name?: string;
    campaign_status?: string;
    /** LION answers a per-id error row ("Campaign data not found") instead of omitting the id —
     *  such a row is UNREADABLE too (its duplicate would die the same way). */
    error?: string;
    bid_strategy?: string;
    campaign_budget?: number;
    /** The account's real billing currency (partner docs: details/ account_currency). */
    account_currency?: string;
    adsets?: Array<{
      bid_amount?: number;
      adset_bid?: number;
      ads?: Array<{ creative?: { object_story_id?: string } }>;
    }>;
  };
  type TargetingRow = { campaign_id?: string | number; countries_code?: string[]; countries?: string[] };
  const [detailsBody, targetingBody] = await Promise.all([
    lionPost("/api/facebook/campaigns/details/", { campaign_ids: campaignIds }) as Promise<Record<string, unknown> | null>,
    lionGet(`/api/facebook/campaigns/targeting/?campaign_ids=${encodeURIComponent(JSON.stringify(campaignIds))}`) as Promise<
      Record<string, unknown> | null
    >,
  ]);
  const details = Array.isArray(detailsBody?.campaignsData) ? (detailsBody!.campaignsData as DetailsRow[]) : [];
  const targeting = Array.isArray(targetingBody?.campaignsData)
    ? (targetingBody!.campaignsData as TargetingRow[])
    : [];
  const geoById = new Map(
    targeting.map((t) => [String(t.campaign_id ?? ""), (t.countries_code ?? t.countries ?? []).map(String)]),
  );
  const byId = new Map(details.map((d) => [String(d.campaign_id ?? ""), d]));
  const rows = campaignIds.map((cid) => {
    const d = byId.get(cid);
    if (!d || d.error) {
      return { campaignId: cid, name: "", status: "UNREADABLE", budget: null, bid: null, bidStrategy: "", currency: "", adsCount: 0, countries: geoById.get(cid) ?? [], pages: [] as { pageId: string; ads: number }[] };
    }
    const adsets = Array.isArray(d.adsets) ? d.adsets : [];
    const ads = adsets.flatMap((a) => (Array.isArray(a.ads) ? a.ads : []));
    const bidRaw = adsets[0]?.bid_amount ?? adsets[0]?.adset_bid;
    // Same page derivation as lionJuroSources: unique stories → per-page tally (what a JURO copy
    // lands per page — the board's fanka fill meter compares this against the registry's free).
    const stories = [...new Set(ads.map((a) => String(a.creative?.object_story_id ?? "")).filter(Boolean))];
    const pages = juroStoryPages(stories)?.map((p) => ({ pageId: p.pageId, ads: p.delta })) ?? [];
    return {
      campaignId: cid,
      name: String(d.campaign_name ?? ""),
      status: String(d.campaign_status ?? ""),
      budget: typeof d.campaign_budget === "number" ? d.campaign_budget : null,
      // A numeric 0 (lowest-cost sources on some reads) is "no bid", not a cap of 0,00 — the
      // board would prefill "0,00" into a disabled field and the wave die on bid_invalid (audit 09-09).
      bid: typeof bidRaw === "number" && bidRaw > 0 ? bidRaw : null,
      bidStrategy: String(d.bid_strategy ?? ""),
      currency: String(d.account_currency ?? ""),
      adsCount: ads.length,
      countries: geoById.get(cid) ?? [],
      pages,
    };
  });
  // MIN_ROAS goals never appear in details/ — metrics' campaign_bid is the only read that has
  // them (verified live: 0.34/0.3/0.35 matched the weapon UI). Consulted only when needed.
  if (rows.some((r) => r.bid == null && r.status !== "UNREADABLE")) {
    try {
      const bids = await lionMyBids();
      for (const r of rows) {
        if (r.bid == null) {
          const b = bids.get(r.campaignId);
          if (b != null) r.bid = b;
        }
      }
    } catch {
      /* metrics down — bids stay null, the UI says "inherits" */
    }
  }
  return rows;
}

/** The two facts the duplicate route needs about a source before deciding its bid wire: the
 *  campaign-level bid strategy and the source account's billing currency (details/ carries
 *  both). "" = source unreadable right now ("Campaign data not found" — known LION lag on fresh
 *  campaigns). Uncached: one submit-time read, and a stale answer here would mis-scale a bid or
 *  let a cross-currency inherit reach LION's rejection. */
export async function lionSourceBidFacts(campaignId: string): Promise<{ bidStrategy: string; currency: string; bid: number | null }> {
  try {
    const body = (await lionPost("/api/facebook/campaigns/details/", {
      campaign_ids: [campaignId],
    })) as Record<string, unknown> | null;
    const rows = Array.isArray(body?.campaignsData)
      ? (body!.campaignsData as Array<{
          campaign_id?: string | number;
          bid_strategy?: string;
          account_currency?: string;
          adsets?: Array<{ bid_amount?: number; adset_bid?: number }>;
        }>)
      : [];
    const row = rows.find((r) => String(r.campaign_id ?? "") === campaignId);
    // The source's own cap (major, as LION reads) — the board prefills the Bid with it, and the
    // plan must tell that prefill from a value the buyer typed (cross-currency guard, audit 09-09).
    const bidRaw = row?.adsets?.[0]?.bid_amount ?? row?.adsets?.[0]?.adset_bid;
    return {
      bidStrategy: String(row?.bid_strategy ?? ""),
      currency: String(row?.account_currency ?? ""),
      bid: typeof bidRaw === "number" && bidRaw > 0 ? bidRaw : null,
    };
  } catch {
    return { bidStrategy: "", currency: "", bid: null };
  }
}

export type LionTaskStatus = {
  task_id: string;
  campaign_id?: string | null;
  adset_id?: string | null;
  ad_ids?: string[];
  campaign_name?: string | null;
  status: string;
  error?: { message?: string; method?: string; date?: string } | null;
};

/** Creation progress of previously submitted tasks. */
export async function lionCreationStatus(taskIds: string[]): Promise<LionTaskStatus[]> {
  if (taskIds.length === 0) return [];
  const body = (await lionPost("/api/facebook/campaigns/creation-status/", {
    task_ids: taskIds,
  })) as Record<string, unknown> | null;
  return Array.isArray(body?.tasks) ? (body!.tasks as LionTaskStatus[]) : [];
}

/** The REAL countries of campaigns as their ad sets target them (targeting/ — one GET, uncached).
 *  An id targeting/ does not answer is absent from the map; a worldwide campaign answers []. */
export async function lionCampaignCountries(campaignIds: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  if (campaignIds.length === 0) return out;
  const body = (await lionGet(
    `/api/facebook/campaigns/targeting/?campaign_ids=${encodeURIComponent(JSON.stringify(campaignIds))}`,
  )) as Record<string, unknown> | null;
  const rows = Array.isArray(body?.campaignsData) ? (body!.campaignsData as Array<{ campaign_id?: unknown; countries_code?: unknown }>) : [];
  for (const r of rows) {
    const id = str(r.campaign_id);
    if (id) out[id] = Array.isArray(r.countries_code) ? r.countries_code.map(String).filter(Boolean) : [];
  }
  return out;
}

export type LionCampaignReality = { status: string; adsCount: number };

/** Reality check behind the task manager's poll: does the campaign itself exist and carry ads?
 *  LION's creation-status record is NOT a reliable proxy for that — on WORLD creates its
 *  beneficiary retry loop keeps the record "creating" for 45+ min after the ads are live, and
 *  finished records get pruned to NOT_FOUND (both live 08-13) — while details/ reads the real
 *  tree. "UNREADABLE" = details answered nothing for the id (deleted, or the known fresh-campaign
 *  lag) — the caller keeps waiting rather than concluding anything from it. Uncached: callers
 *  throttle, and a stale answer here would mislabel a live launch. */
export async function lionCampaignAds(campaignIds: string[]): Promise<Record<string, LionCampaignReality>> {
  if (campaignIds.length === 0) return {};
  type Row = { campaign_id?: string | number; campaign_status?: string; adsets?: Array<{ ads?: unknown[] }> };
  const body = (await lionPost("/api/facebook/campaigns/details/", {
    campaign_ids: campaignIds,
  })) as Record<string, unknown> | null;
  const rows = Array.isArray(body?.campaignsData) ? (body!.campaignsData as Row[]) : [];
  const out: Record<string, LionCampaignReality> = {};
  for (const id of campaignIds) out[id] = { status: "UNREADABLE", adsCount: 0 };
  for (const r of rows) {
    const id = str(r.campaign_id);
    if (!id) continue;
    const adsets = Array.isArray(r.adsets) ? r.adsets : [];
    out[id] = {
      status: str(r.campaign_status),
      adsCount: adsets.reduce((s, a) => s + (Array.isArray(a.ads) ? a.ads.length : 0), 0),
    };
  }
  return out;
}
