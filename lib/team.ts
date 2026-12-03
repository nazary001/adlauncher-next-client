// Which TEAM this deployment of the launcher serves (owner ask 08.10: "такой же точно ad launcher
// только для другой команды … вход с других акаунтов … только HS партнер … запуски только через
// Lion api … полностью разделено с командой glo 01").
//
// ONE codebase, ONE deployment per team. NEXT_PUBLIC_ADL_TEAM is inlined at build time into the
// client bundle AND the server of the same build (Next replaces the literal `process.env.NEXT_PUBLIC_*`
// reference everywhere), so the UI and the server gates of a build can never disagree. Unset = glo-01 =
// the launcher exactly as it was before teams existed.
//
// Everything a team may or may not use is decided HERE and only here:
//   • the UI hides what the team does not have (partners, launch channels, platform tabs, owner tools);
//   • the SERVER refuses it — proxy.ts by route path, the launch queue by job kind, lib/lion by profile;
//   • each team lives in its own Mongo DATABASE on the shared cluster, under its own AUTH_SECRET /
//     CRON_SECRET / LION key — and the session cookie carries the team (lib/session).
//
// Import-free and pure on purpose: loaded by proxy.ts, by client components and by `node --test`.

export type TeamId = "glo-01" | "glo-02" | "glo-04";
export const DEFAULT_TEAM: TeamId = "glo-01";

/** FB-board partner ids (= lib/partners PartnerId; repeated here so this file imports nothing). */
export type TeamPartner = "br" | "in" | "us" | "av" | "vc";
/** How an HS campaign can be submitted: the LION weapons, our own FB tokens, or the TOOL sessions. */
export type HsChannel = "lion" | "token" | "tool";
export type TeamPlatform = "google" | "tiktok" | "snap";
/** "users" = Team logins (/users): owners add, edit and delete the team's logins (owner ask 20.10). */
export type OwnerTool = "accounts" | "autoLandings" | "tokens" | "sessions" | "avKeys" | "users";

export type TeamConfig = {
  id: TeamId;
  /** The mark shown in the header, on the login card and in the tab title — also the LION ACR the
   *  team's key carries ("GLO-01"). */
  label: string;
  /** FB-board partners the team works with, in switcher order. Every other partner is HIDDEN. */
  partners: readonly TeamPartner[];
  /** Where a bare URL / an unknown ?partner= lands. */
  defaultPartner: TeamPartner;
  hsChannels: readonly HsChannel[];
  /** Platform tabs next to Facebook. A platform listed here still needs its own NEXT_PUBLIC_*_ENABLED
   *  build flag (the dormant-on-prod pattern); one that is NOT listed does not exist for the team. */
  platforms: readonly TeamPlatform[];
  ownerTools: readonly OwnerTool[];
  /** The hs-tools pages registry tracks this team's fanpages: the fanka OK-gate (only `ok` pages
   *  launch), the fill meters and the usage ledger. Without it every page LION lists for a profile
   *  is offered and accepted, nothing is reported to the box and the pickers carry no meters. */
  pagesRegistry: boolean;
  /** The HS card offers the partner's ready landings (lib/hs-ready-links — what LION's Campaign URL
   *  Builder hands a buyer) as a pick above the link field. The link stays free text either way;
   *  without this it is only ever pasted, as it always was on the first team. */
  hsReadyLinks: boolean;
  /** The HS card's Creatives field carries the note "one ad per creative (LION)", as it always did
   *  on the first team. false — the field carries no note. */
  hsCreativesNote: boolean;
  /** A LION profile lists its persona's own PERSONAL ad account next to the team's business ones
   *  (isPersonalAccount). true — it is part of the bind space, as it always was on the first team.
   *  false — it is left out at the source (lib/lion lionProfileData): no picker offers it and no
   *  creating route accepts it. */
  personalAccounts: boolean;
  /** LION pools whose slug carries no team prefix (globecoders-RENT-*) — the first team's. */
  sharedPools: boolean;
  /** Logins are the shared tools directory (`gc.up_users`, same accounts as Amazon Tools, with the
   *  lazy Strapi password migration). false = the team's own user list in its own database. */
  toolsDirectory: boolean;
  /** An API route this file does not classify: allowed (the first team — nothing may break there
   *  because a route was forgotten here) or refused (a restricted team fails closed). */
  openApi: boolean;
  /** How a campaign the team is about to CHANGE (an activation that arrives by ID) is judged — see
   *  judgeCampaign. A clone / JURO SOURCE is not judged at all: any campaign LION shows can be
   *  cloned, whichever team launched it (owner 13.10).
   *  false — the first team, as it always was: every campaign is workable EXCEPT one whose name
   *  carries another launcher team's acronym. true — a team that came later: a campaign is workable
   *  only when it is provably the team's own (its name carries the team's acronym, or it lives in one
   *  of the team's ad accounts); one LION cannot show right now waits until it can. */
  strictCampaigns: boolean;
  /** AV keys av001…avN registered in ActiveView's "UTM Campaign Values" — the launchable AV pool
   *  (lib/av-launch; the server env AV_KEYS_REGISTERED can only raise it). 0 = nothing launchable. */
  avKeysRegistered: number;
  /** The team's HS ad accounts BY NAME, as a TOOL session lists them (GET /accounts): the HS TOOL
   *  rail's account axis (app/api/tool/ready). TOOL has no partner field and a session also lists its
   *  persona's personal account and, on a shared key, another partner's cabinets — the name is what
   *  tells the team's HS business accounts apart (the card then intersects with the LION profile). */
  hsToolAccounts: RegExp;
  /** City targeting on TOOL launches (owner ask 18.11, GLO-01: «добавим функцию запусков на
   *  конкретный город»): the card's Cities + radius on the TOOL rail and the /api/geo/cities search.
   *  false — the card offers countries only, as before. */
  cityTargeting: boolean;
};

const TEAMS: Record<TeamId, TeamConfig> = {
  "glo-01": {
    id: "glo-01",
    label: "GLO-01",
    // VC (ValueClick) joined 23.10.
    partners: ["br", "in", "us", "av", "vc"],
    defaultPartner: "in",
    hsChannels: ["lion", "token", "tool"],
    platforms: ["google", "tiktok", "snap"],
    ownerTools: ["accounts", "autoLandings", "tokens", "sessions", "avKeys", "users"],
    pagesRegistry: true,
    hsReadyLinks: false,
    hsCreativesNote: true,
    personalAccounts: true,
    sharedPools: true,
    toolsDirectory: true,
    openApi: true,
    strictCampaigns: false,
    // av001–av200 uploaded by the owner 28.09 (all bound by 16.10); av201–av300 made by AV 21.10;
    // av301–av400 added in AV's "UTM Campaign Values" 27.10 (owner ask: "добавим 100 новых кодов на AV партнера");
    // av401–av600 added there 28.10 (owner ask: "добавь 200 новых ключей … и на прод пушнешь сразу");
    // av601–av800 added there 06.11 (owner ask: "добавь туда 200 новых ключей срочно").
    avKeysRegistered: 800,
    // every HS account of the first team is "GC-HS-…" (302/302 on glo-01, 28.09); a session carrying
    // ActiveView's GC-AV-LA-* cabinets (av-01, live 28.09) must not light the HS TOOL segment.
    hsToolAccounts: /^GC-HS-/i,
    cityTargeting: true,
  },
  // The second team (08.10): only the HS partner, through LION — and since 09.11 TOOL — on Facebook and,
  // since 03.12, TikTok. Its fanpages are
  // not in the hs-tools registry, so the fanka gate cannot judge them (probed 08.10: 0 of 10; 13.10,
  // after the registry got its per-team lists: `?team=glo-02` answers 0 rows, the team's 5 fanpages
  // are in no list). Turn `pagesRegistry` on only once the registry lists them — the gate hides
  // every page it has no OK row for.
  "glo-02": {
    id: "glo-02",
    label: "GLO-02",
    partners: ["br"],
    defaultPartner: "br",
    // TOOL (owner ask 09.11: «реализуй им на выбор тоже чтобы было tool и так как есть сейчас по лиону»):
    // the team's own TOOL key (TOOL team 3, sessions GLO-HS-02-1…8). No FB token — never "token".
    hsChannels: ["lion", "tool"],
    // TikTok (owner ask 03.12: «нужно теперь туда добавить еще и тик ток … так же как у гло 1 … чтобы они
    // могли на свой тт запускать тоже по lion»): the same Launch and Clone · JURO boards, through the
    // partner's tiktok-weapon under the team's OWN LION key — the partner lists a key only the TikTok
    // advertisers connected for that LION user (probed 03.12: GLO-01's 328 hold none of GLO-03's 20), so
    // the team's advertisers are whatever its key is given; nothing is shared with the first team.
    // Needs NEXT_PUBLIC_TIKTOK_ENABLED=1 in the team's build. Google and Snapchat stay the first team's.
    platforms: ["tiktok"],
    ownerTools: ["accounts", "users"],
    pagesRegistry: false,
    // Owner ask 13.10: the team picks the partner's Cars / MKD landings from a list on the card
    // (Clothes joined them 25.11).
    hsReadyLinks: true,
    // Owner ask 13.10: "one ad per creative (LION) вот эту надпись убери с лаунчера для команды гло 2".
    hsCreativesNote: false,
    // Owner ask 13.10: "из списка акаунтов убери личку … чтобы были только норм аки".
    personalAccounts: false,
    sharedPools: false,
    toolsDirectory: false,
    openApi: false,
    strictCampaigns: true,
    avKeysRegistered: 0,
    // TOOL team 3 on 09.11: 51 DRGC-VD-C1-BR-* (the same accounts LION's glo-02 profiles hold) + each
    // GLO-HS-02-n session's persona-named personal account, which this leaves out (personalAccounts).
    hsToolAccounts: /^DRGC-VD-C1-BR-/i,
    // City targeting was asked for GLO-01 only (18.11).
    cityTargeting: false,
  },
  // The fourth team (owner ask 26.11: «сделать лаунчер новый так же как мы под гло 2 сделали только под
  // гло 4 новую команду»): GLO-02's launcher as it started — only the HS partner, only through LION,
  // Facebook only, its own logins and database. Its LION key came with no TOOL key, so there is no
  // TOOL rail (it is one word here — "tool" in hsChannels — plus TOOL_SESSIONS_API_KEY in the Vercel
  // project, once the team has its own TOOL team). On 26.11 LION listed no glo-04-* profile yet (21
  // profiles: glo-01 ×9, glo-02 ×5, glo-03 ×4, RENT ×3) — the board says "LION lists no GLO-04
  // profiles" until HS adds them; they show up by themselves, by the slug prefix.
  "glo-04": {
    id: "glo-04",
    label: "GLO-04",
    partners: ["br"],
    defaultPartner: "br",
    hsChannels: ["lion"],
    platforms: [],
    ownerTools: ["accounts", "users"],
    // The hs-tools registry keeps lists for glo-01 / glo-02 only (an unknown team answers 400).
    pagesRegistry: false,
    // As on GLO-02: the partner's Cars / MKD / Clothes landings as a pick on the card, no
    // "one ad per creative (LION)" note, business ad accounts only.
    hsReadyLinks: true,
    hsCreativesNote: false,
    personalAccounts: false,
    sharedPools: false,
    toolsDirectory: false,
    openApi: false,
    strictCampaigns: true,
    avKeysRegistered: 0,
    // No TOOL rail, so no TOOL-listed account is ever the team's HS one: a pattern that matches nothing.
    hsToolAccounts: /(?!)/,
    cityTargeting: false,
  },
};

export const TEAM_IDS = Object.keys(TEAMS) as TeamId[];

/** The team an env value names. Unset / empty = the first team. A value that names NO team throws:
 *  a typo must never fall back to the first team's full access. */
export function teamConfig(raw: string | null | undefined): TeamConfig {
  const id = String(raw ?? "").trim().toLowerCase();
  if (!id) return TEAMS[DEFAULT_TEAM];
  const team = (TEAMS as Record<string, TeamConfig | undefined>)[id];
  if (!team) throw new Error(`NEXT_PUBLIC_ADL_TEAM="${raw}" names no team — use one of: ${TEAM_IDS.join(", ")}`);
  return team;
}

/** This deployment's team. The literal env reference is what the build inlines — keep it literal. */
export const TEAM: TeamConfig = teamConfig(process.env.NEXT_PUBLIC_ADL_TEAM);

// ---- what a route / job / tool needs ---------------------------------------------------------------

export type Need =
  | "always"
  | `partner:${TeamPartner}`
  /** At least one direct-Graph partner (MO / AIF / AV / VC) — their shared clone board and task drawers. */
  | "graph"
  | `channel:${"token" | "tool"}`
  /** Our own FB tokens exist for the team at all: a Graph partner or the HS token rail. */
  | "fbTokens"
  | `platform:${TeamPlatform}`
  | "platform:any"
  | `tool:${OwnerTool}`
  /** The pre-S3 Vercel Blob upload broker — only tabs opened before the S3 release still call it. */
  | "legacyBlob"
  /** City targeting on TOOL launches (TeamConfig.cityTargeting, owner ask 18.11). */
  | "cities";

const GRAPH_PARTNERS: readonly TeamPartner[] = ["in", "us", "av", "vc"];

export function teamHas(need: Need, team: TeamConfig = TEAM): boolean {
  if (need === "always") return true;
  if (need === "graph") return GRAPH_PARTNERS.some((p) => team.partners.includes(p));
  if (need === "fbTokens") return teamHas("graph", team) || team.hsChannels.includes("token");
  if (need === "platform:any") return team.platforms.length > 0;
  if (need === "legacyBlob") return team.id === DEFAULT_TEAM;
  if (need === "cities") return team.cityTargeting && team.hsChannels.includes("tool");
  const [kind, value] = need.split(":") as [string, string];
  if (kind === "partner") return team.partners.includes(value as TeamPartner);
  // The token / TOOL rails are HS channels first; MO / AIF only ride them where HS has them.
  if (kind === "channel") return team.hsChannels.includes(value as HsChannel);
  if (kind === "platform") return team.platforms.includes(value as TeamPlatform);
  if (kind === "tool") return team.ownerTools.includes(value as OwnerTool);
  return false;
}

// Route → need, most specific first. A row matches the path itself and everything under it
// ("/api/hs" matches "/api/hs/launch", never "/api/hs-tasks"). tests/team.test.ts walks app/ and
// fails when a route or page is missing here — classify it when you add one.
const API_NEEDS: ReadonlyArray<readonly [string, Need]> = [
  ["/api/auth", "always"],
  // HS: the FB-token and TOOL rails are their own routes; the rest of /api/hs is the LION rail.
  ["/api/hs/token-launch", "channel:token"],
  ["/api/hs/token-duplicate", "channel:token"],
  ["/api/hs/token-jurar", "channel:token"],
  ["/api/hs/token-status", "channel:token"],
  ["/api/hs/token-cron", "channel:token"],
  ["/api/hs/tool-launch", "channel:tool"],
  ["/api/hs/tool-duplicate", "channel:tool"],
  ["/api/hs", "partner:br"],
  ["/api/hs-tasks", "partner:br"],
  ["/api/tool", "channel:tool"],
  // The card's city search (owner ask 18.11) serves TOOL launches of a team with city targeting only.
  ["/api/geo", "cities"],
  // The TOOL session console's API (create / update / delete sessions) follows its page /sessions —
  // an owner tool. Launching through TOOL does not need it (09.11: glo-02 got TOOL launches only).
  ["/api/tool-sessions", "tool:sessions"],
  ["/api/fb-tokens", "fbTokens"],
  // The server-side launch queue serves every rail; what a JOB may be is teamAllowsJob below.
  ["/api/launch-queue", "always"],
  ["/api/launch-tasks", "graph"],
  ["/api/launch", "partner:in"],
  ["/api/clone", "graph"],
  ["/api/adaccounts", "partner:in"],
  ["/api/fanpages", "partner:in"],
  ["/api/fanpage-volume", "partner:in"],
  ["/api/gcm", "partner:in"],
  ["/api/landings", "partner:in"],
  ["/api/auto-landings", "tool:autoLandings"],
  ["/api/aif", "partner:us"],
  ["/api/av", "partner:av"],
  ["/api/vc", "partner:vc"],
  ["/api/google-tasks", "platform:google"],
  ["/api/google", "platform:google"],
  ["/api/tiktok-tasks", "platform:tiktok"],
  ["/api/tiktok", "platform:tiktok"],
  ["/api/snap-tasks", "platform:snap"],
  ["/api/snap", "platform:snap"],
  // "Did the server take this wave?" — asked by the three platform boards AND by the HS clone boards
  // (a LION duplicate / JURO wave whose answer was lost is held until this route answers), so every
  // team needs it: on a LION-only team a refusal here left such a wave's rows held for good (12.10).
  ["/api/wave-status", "always"],
  ["/api/acct-limit", "always"],
  ["/api/acct-assignments", "tool:accounts"],
  // Campaign templates (owner ask 16.10): every login of every team saves and applies them — the
  // team's own partners only (the route checks the partner), in the team's own database.
  ["/api/templates", "always"],
  ["/api/team", "tool:accounts"],
  // Team logins (owner ask 20.10): the owners of every team manage their own directory's logins.
  ["/api/users", "tool:users"],
  ["/api/creatives", "always"],
  ["/api/blob-upload", "legacyBlob"],
];

const PAGE_NEEDS: ReadonlyArray<readonly [string, Need]> = [
  ["/login", "always"],
  ["/clone", "always"],
  ["/accounts", "tool:accounts"],
  ["/auto-landings", "tool:autoLandings"],
  ["/tokens", "tool:tokens"],
  ["/sessions", "tool:sessions"],
  ["/av", "tool:avKeys"],
  ["/users", "tool:users"],
  ["/google", "platform:google"],
  ["/tiktok", "platform:tiktok"],
  ["/snap", "platform:snap"],
];

const under = (path: string, prefix: string): boolean => path === prefix || path.startsWith(`${prefix}/`);
const isApiPath = (path: string): boolean => under(path, "/api");

/** What a path needs, or null when this file does not know it. */
export function routeNeed(pathname: string): Need | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === "/" || path === "") return "always";
  for (const [prefix, need] of isApiPath(path) ? API_NEEDS : PAGE_NEEDS) if (under(path, prefix)) return need;
  return null;
}

/** May this team reach the path at all? An unknown API route follows the team's `openApi`; an unknown
 *  non-API path (an asset, a framework internal) always passes — only classified pages are refused. */
export function teamAllowsPath(pathname: string, team: TeamConfig = TEAM): boolean {
  const need = routeNeed(pathname);
  if (need === null) return isApiPath(pathname) ? team.openApi : true;
  return teamHas(need, team);
}

// ---- the launch queue --------------------------------------------------------------------------

const SCOPE_PARTNER: Record<string, TeamPartner> = { hs: "br", mo: "in", aif: "us", av: "av", vc: "vc" };
/** The platform drawers' scopes (lib/launch-queue-types QUEUE_SCOPES gg / sn / tt). */
const SCOPE_PLATFORM: Record<string, TeamPlatform> = { gg: "google", sn: "snap", tt: "tiktok" };
/** Which HS launch channel a queue kind rides: the LION weapons (launch, duplicate, JURO and their
 *  follow-ups), our FB tokens, or the TOOL sessions (a TOOL job's follow-up needs the channel too). */
const HS_KIND_CHANNEL: Record<string, HsChannel> = {
  "hs.lion": "lion",
  "hs.dup": "lion",
  "hs.jurar": "lion",
  "hs.dup.follow": "lion",
  "hs.jurar.follow": "lion",
  "hs.token": "token",
  "hs.tokendup": "token",
  "hs.tokenjurar": "token",
  "hs.tool": "tool",
  "hs.tooldup": "tool",
  "tool.follow": "tool",
};
/** What a Graph partner's scope (mo / aif / av) may queue: its launch, an FB clone, and the
 *  follow-up of a TOOL job (MO / AIF / AV launch or clone through TOOL — a channel these rails only
 *  have where HS has it). */
const GRAPH_SCOPE_KINDS: Record<string, readonly string[]> = {
  mo: ["mo.launch", "fb.clone", "tool.follow"],
  aif: ["aif.launch", "fb.clone", "tool.follow"],
  av: ["av.launch", "fb.clone", "tool.follow"],
  // VC (23.10): its launch (VC token or TOOL), its clones (05.11, fb.clone) and a TOOL job's follow-up.
  vc: ["vc.launch", "fb.clone", "tool.follow"],
};
const PLATFORM_SCOPE_KINDS: Record<string, readonly string[]> = {
  gg: ["gg.launch", "gg.clone", "gg.juro"],
  sn: ["sn.launch"],
  tt: ["tt.launch", "tt.clone", "tt.juro", "tt.follow"],
};

/** May this team hand over / run a queue job of this scope and kind? The runner calls the launch
 *  handlers IN-PROCESS (no HTTP hop → proxy.ts never sees a queued launch), so the queue asks here
 *  itself, at enqueue and again before dispatch. Unknown scope / kind, an HS kind without a
 *  channel, a platform the team was not given = no. */
export function teamAllowsJob(scope: string, kind: string, team: TeamConfig = TEAM): boolean {
  const platform = SCOPE_PLATFORM[scope];
  if (platform) return team.platforms.includes(platform) && (PLATFORM_SCOPE_KINDS[scope] ?? []).includes(kind);
  const partner = SCOPE_PARTNER[scope];
  if (!partner || !team.partners.includes(partner)) return false;
  if (scope !== "hs") {
    if (!(GRAPH_SCOPE_KINDS[scope] ?? []).includes(kind)) return false;
    return kind === "tool.follow" ? team.hsChannels.includes("tool") : true;
  }
  const channel = HS_KIND_CHANNEL[kind];
  return Boolean(channel) && team.hsChannels.includes(channel);
}

// ---- the fanpage registry -------------------------------------------------------------------------

/** The hs-tools pages registry keeps one HS fanpage list per launcher team (its update of 13.10:
 *  `/fb/api/v1/pages?team=glo-01 | glo-02`, `team=*` = every team's, an unknown team = 400 — glo-04
 *  has no list there yet and does not ask, pagesRegistry). The filter this team's reads carry — a
 *  launcher never reads the un-filtered list. */
export const teamPagesQuery = (team: TeamConfig = TEAM): string => `?team=${team.id}`;

// ---- LION profiles -----------------------------------------------------------------------------

// LION's profile list is COMPANY-WIDE: every team's key returns every team's profiles and may read
// and launch on any of them (probed 08.10 — both keys answer the same 26 rows, readonly:false). The
// team is the slug's own prefix ("glo-02-3"), so the separation is enforced by us, on that prefix.
const TEAM_SLUG = /^(glo-\d+)-/i;

/** Where an owner refreshes / adds a TOOL session, for the sentences that send them there: the
 *  launcher's own console (/sessions) on a team that has it, else TOOL itself (glo-02, 09.11). */
export const toolSessionsWhere = (team: TeamConfig = TEAM): string =>
  team.ownerTools.includes("sessions") ? "Ads Manager sessions" : "TOOL (tool.gctracking.xyz)";

/** The HS rails that CAN change geo on a clone, named for a sentence (TOOL /duplicates cannot). */
export const hsGeoRails = (team: TeamConfig = TEAM): string =>
  team.hsChannels.includes("token") ? "LION API or FB Token" : "LION API";

/** Is this TOOL-listed ad account (by its name) one of the team's HS accounts (hsToolAccounts)? */
export const teamHsToolAccount = (accountName: string | null | undefined, team: TeamConfig = TEAM): boolean =>
  team.hsToolAccounts.test(String(accountName ?? "").trim());

/** Does this profile belong to the team? Un-prefixed pools (globecoders-RENT-*) are the first team's. */
export function teamOwnsProfile(slug: string, team: TeamConfig = TEAM): boolean {
  const s = String(slug ?? "").trim();
  if (!s) return false;
  const m = TEAM_SLUG.exec(s);
  return m ? m[1].toLowerCase() === team.id : team.sharedPools;
}

const sameName = (v: string | null | undefined): string => String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();

/** Is this ad account the profile's own PERSONAL one? LION lists it under the persona's own name: on
 *  13.10 each of the five GLO-02 profiles carried 51 DRGC-VD-C1-BR-* accounts and one named exactly
 *  as its persona ("Адель Иванова" on glo-02-1) — the personal one, with no pixel to launch on. A
 *  profile whose persona name LION leaves empty has no account this can name. */
export function isPersonalAccount(accountName: string | null | undefined, personaName: string | null | undefined): boolean {
  const persona = sameName(personaName);
  return persona !== "" && sameName(accountName) === persona;
}

/** Is this account of a profile part of the team's bind space (lib/team personalAccounts)? */
export const teamOffersAccount = (accountName: string | null | undefined, personaName: string | null | undefined, team: TeamConfig = TEAM): boolean =>
  team.personalAccounts || !isPersonalAccount(accountName, personaName);

/** A LION key of ANOTHER team on this build is a deployment mistake that would launch one team's
 *  campaigns under the other's name: the reason to refuse every LION call — and every tiktok-weapon
 *  call, which rides the same key (lib/tiktok-weapon) — or null when the ACR is this team's (or names
 *  no team at all). */
export function teamAcrProblem(acr: string | null | undefined, team: TeamConfig = TEAM): string | null {
  const a = String(acr ?? "").trim().toLowerCase();
  if (!/^glo-\d+$/.test(a) || a === team.id) return null;
  return `lion_team_mismatch — this launcher is built for ${team.label} but LION_ACR is ${a.toUpperCase()}; fix NEXT_PUBLIC_ADL_TEAM or the LION key`;
}

// ---- LION campaigns ----------------------------------------------------------------------------

// LION's campaign reads AND writes are company-wide too (probed 08.10: the GLO-02 key read details/
// and targeting/ of live GLO-01 campaigns). Reading another team's campaign as a clone source is
// wanted (owner 13.10) — its copy is born in the team's own account; CHANGING one (an activation
// sent by hand with a foreign id) is not, so that is judged here. LION stamps the creator's acronym
// at the head of every name it builds, clones and JURO included: "[06/10] (GLO-01) API - …" (all
// 28 457 GLO-01 rows of 08.10 do).
const NAME_ACR = /^\s*\[\d{2}\/\d{2}\]\s*\(([A-Za-z]+-\d+)\)/;

/** The acronym at the head of a LION-built campaign name, upper-cased; null when the name carries
 *  none (a campaign made by hand in Ads Manager, a renamed one). */
export function campaignNameAcr(name: string | null | undefined): string | null {
  const m = NAME_ACR.exec(String(name ?? ""));
  return m ? m[1].toUpperCase() : null;
}

/** The OTHER launcher team a campaign name says launched it ("GLO-01" on a glo-02 build), or null —
 *  the team's own, a non-launcher acronym, or none at all. A TOOL clone reads its source through the
 *  team's own TOOL sessions, which only see the team's accounts (09.11: GLO-HS-02-n see DRGC-* only). */
export function foreignTeamAcr(name: string | null | undefined, team: TeamConfig = TEAM): string | null {
  const acr = campaignNameAcr(name);
  if (!acr || acr === team.label.toUpperCase()) return null;
  return TEAM_IDS.some((id) => id !== team.id && TEAMS[id].label.toUpperCase() === acr) ? acr : null;
}

export type CampaignTeam = "own" | "foreign" | "unknown";

/**
 * Whose campaign is it, from the two facts LION's details/ gives: its name and its ad account.
 * `ownAcr` = the acronym bound to this launcher's LION key; `inOwnAccount` = the account is one of
 * the team's own (null = not checked / not knowable right now).
 *   • the name carries OUR acronym → own;
 *   • it carries another LAUNCHER TEAM's acronym → foreign, for every team;
 *   • anything else (no acronym, or one of somebody who is not a launcher team) → the first team
 *     keeps working on it exactly as before; a strict team needs the account to be its own.
 */
export function judgeCampaign(name: string | null | undefined, ownAcr: string, inOwnAccount: boolean | null, team: TeamConfig = TEAM): CampaignTeam {
  const acr = campaignNameAcr(name);
  if (acr && acr === String(ownAcr ?? "").trim().toUpperCase()) return "own";
  if (acr && TEAM_IDS.some((id) => id !== team.id && TEAMS[id].label === acr)) return "foreign";
  if (!team.strictCampaigns) return "own";
  return inOwnAccount === null ? "unknown" : inOwnAccount ? "own" : "foreign";
}

/** May the team CHANGE a campaign with this verdict? The first team: anything but a foreign one.
 *  A strict team: only its own. (A clone source needs no verdict.) */
export const teamMayUseCampaign = (verdict: CampaignTeam, team: TeamConfig = TEAM): boolean =>
  team.strictCampaigns ? verdict === "own" : verdict !== "foreign";

// ---- the store ---------------------------------------------------------------------------------

const DB_TEAM_TAG = /glo[-_]?(\d+)/i;

/** May this team run on this Mongo database? Every team but the first lives in a database named
 *  after it (gc_glo02, gc_glo02_test, gc_glo04); the first one keeps `gc` / `gc_test` and must never be
 *  pointed at another team's. A wrong pairing would mix users, the launch queue and the task registry. */
export function teamAllowsDb(dbName: string, team: TeamConfig = TEAM): boolean {
  const m = DB_TEAM_TAG.exec(String(dbName ?? ""));
  const tagged = m ? `glo-${m[1].padStart(2, "0")}` : null;
  return tagged === null ? team.id === DEFAULT_TEAM : tagged === team.id;
}

/** Namespace for values two teams must not share inside one store (S3 object owner tags): empty for
 *  the first team — its keys stay byte-identical to the pre-team ones. */
export const teamNamespace = (team: TeamConfig = TEAM): string => (team.id === DEFAULT_TEAM ? "" : team.id);
