"use client";

import { memo, useEffect, useState } from "react";
import type { Campaign } from "@/lib/types";
import { hiddenFankasNote, noFankasOfferedNote } from "@/lib/hs-page-gate";
import { LAUNCH_DEFAULT_BUDGET, MO_SOC_MARK, ROAS_DEFAULT_BUDGET, bidAmountMissing, bidKind, budgetOnStrategyChange, fullName, isHttpUrl, isLaunchable, limitMoney, limitMoneyCents, moEnsureSocMark, moneyLabel, normalizeRoasGoal, parseMoney } from "@/lib/types";
import {
  AGES,
  BID_STRATEGIES,
  CATEGORIES,
  CONVERSION_EVENTS,
  conversionEventsFor,
  COUNTRIES,
  COUNTRY_PRESETS,
  CTAS,
  LOCALES,
  OBJECTIVES,
  OPTIMIZATIONS,
  AV_OPTIMIZATIONS,
  VC_OPTIMIZATIONS,
  OS_OPTIONS,
  PLACEMENTS,
  PROFILES,
  REDIRECT_TYPES,
  type RichOption,
  accountsFor,
  geoSummary,
  pagesFor,
  pixelsFor,
} from "@/lib/catalog";
import { hsFinalLink, hsLinkSegments, hsNamePrefix, todaySaoPauloDDMM } from "@/lib/hs-launch";
import { HS_CONVERSION_SOURCES, HS_PX_SRC, hsConversionSourceOf, hsNewSource, hsSourceLock, hsSourceMark, linkHasPxSrc } from "@/lib/hs-conversion-source";
import { hsReadyLinkOf, hsReadyLinksFor } from "@/lib/hs-ready-links";
import { TEAM, toolSessionsWhere } from "@/lib/team";
import { TOOL_MARK, toolEnsureMark } from "@/lib/tool-launch";
import { DEFAULT_PLATFORM_CHOICE, PLATFORM_CHOICES } from "@/lib/publisher-platforms";
import { accountLoads, leastFilledPage, leastLoadedAccount } from "@/lib/pick-defaults";
import { AIF_VALUE_PIXEL, AV_PIXEL, AV_PIXELS, type LinkRole, type PartnerConfig, ROAS_PIXEL, aifOfferablePixels, avDelivery, avPixelName, fullLandingUrl, landingUrlSegments, launchReadyOpts, pickAifPixel } from "@/lib/partners";
import { VC_LEAD_PIXEL, VC_PIXEL, VC_READY_LINKS, isPageId, vcDelivery, vcDestination, vcLink, vcLinkSegments, vcModeOf, vcPixelName, vcReadyEventMismatch, vcReadyLinkOf, vcReadyMode } from "@/lib/vc-link";
import { aifFlowOf } from "@/lib/aif-link";
import type { FanpageOption } from "./use-fanpages";
import type { HsCatalog } from "./use-hs";
import { type AdAccountOption, defaultPixelFor, pixelOptionsOf } from "./use-adaccounts";
import { type AcctLimits, decorateAccountOptions, fmtCountdown, useAcctLimits, windowMinutes } from "./use-acct-limit";
import { Field, MoneyInput, Select, TextArea, TextInput, IconButton } from "./ui";
import type { ToolSessionOption } from "./use-tool-ready";
import { SearchSelect } from "./search-select";
import { AvDestinationField } from "./av-destination-field";
import type { AvDestinations } from "./use-av-destinations";
import { type AvDestinationKind, avDestinationKind } from "@/lib/av-link";
import { MultiSelect } from "./multi-select";
import { CityPicker } from "./city-picker";
import { CITY_RADII, DEFAULT_CITY_RADIUS, cityGeoLabel, orphanCities } from "@/lib/city-targeting";
import { Dropzone } from "./dropzone";
import {
  BookmarkPlusIcon,
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  GlobeIcon,
  LayersIcon,
  LockIcon,
  MegaphoneIcon,
  SlidersIcon,
  TargetIcon,
  TrashIcon,
} from "./icons";

/** Tracking-link preview colors, keyed by segment role (see landingUrlSegments).
 *  gcm = accent blue, fire = launch green, pixel = accent2 violet — each distinct. */
const LINK_ROLE_CLASS: Record<LinkRole, string> = {
  base: "text-faint",
  slug: "text-ink",
  gcmKey: "text-faint",
  gcm: "text-[#9db8ff]",
  params: "text-faint",
  fire: "text-launch2",
  pixel: "text-accent2",
};

/** Picker rows of the HS ready landings (lib/hs-ready-links) for a redirect type, built once per
 *  type: the niche is the section, the language the tag — "Cars · Captcha 3 · ES". */
const READY_LINK_OPTIONS = new Map<string, RichOption[]>();
function readyLinkOptions(redirectType: string): RichOption[] {
  let rows = READY_LINK_OPTIONS.get(redirectType);
  if (!rows) {
    rows = hsReadyLinksFor(redirectType).map((l) => ({
      value: l.url,
      label: `${l.short} · ${l.kind}`,
      group: l.niche,
      tag: l.lang,
    }));
    READY_LINK_OPTIONS.set(redirectType, rows);
  }
  return rows;
}

/** Picker rows of the ready VC Content Arb landingpages (lib/vc-link VC_READY_LINKS): the niche is the
 *  section, the language the tag — "Words or Actions? Explore Your Connection Style · EN". A landingpage
 *  whose VC Tracking fires Lead (the Black Friday ones, 05.11; the 10.11 quizzes, which also come in Spanish
 *  and Portuguese — "ES · Lead", "PT · Lead") is tagged "EN · Lead" in the warn tone, so the buyer sees it
 *  needs the Lead event, not VC's default Purchase; "lead" / "es" / "pt" in the search box finds them.
 *  The menu's language row is the language alone (`segment`): "EN" is every English quiz, Lead or not. */
const VC_READY_OPTIONS: RichOption[] = VC_READY_LINKS.map((l) => ({
  value: l.url,
  label: l.title,
  group: l.niche,
  segment: l.lang,
  tag: l.event === "LEAD" ? `${l.lang} · Lead` : l.lang,
  tagTone: l.event === "LEAD" ? ("warn" as const) : undefined,
}));

/** Human list of what a card is still missing to launch — partner-aware (mirrors isLaunchable +
 *  launchReadyOpts), so the draft-dot tooltip names the real blockers instead of a fixed string. */
function missingRequirements(
  c: Campaign,
  partner: PartnerConfig,
  opts: ReturnType<typeof launchReadyOpts> & { citiesAllowed?: boolean },
  /** The limits when the card's account is at its cap, else null. */
  acctFull: Pick<AcctLimits, "limit" | "windowMs"> | null = null,
): string[] {
  const m: string[] = [];
  if (acctFull) m.push(`account at its ${acctFull.limit}/${windowMinutes(acctFull)}min launch limit — pick another or wait for the reset`);
  if (!opts.nameOptional && !c.name.trim()) m.push("name");
  if (c.countries.length === 0) m.push("geo");
  if (!opts.citiesAllowed && (c.cities?.length ?? 0) > 0) m.push("the TOOL rail for the cities (or remove them)");
  if (opts.account && !c.account) m.push("account");
  if (opts.pixel && !c.pixel) m.push("pixel");
  if (opts.page && !c.page) m.push(partner.pageLabel.toLowerCase());
  if (opts.landing && !c.landing) m.push(partner.vcLaunch ? "VC link" : partner.aifLaunch || partner.avLaunch ? "destination" : "landing");
  else if (opts.landing && opts.landingValid && !opts.landingValid(c.landing)) m.push("a valid VC link");
  // VC: the picked ready landingpage fires one event — the optimization must agree (vcReadyEventMismatch)
  if (partner.vcLaunch) {
    const fires = vcReadyEventMismatch(c);
    if (fires) m.push(fires === "LEAD" ? "the Lead optimization (this quiz fires Lead)" : "the Purchase optimization (this quiz fires Purchase)");
  }
  if (opts.gcm && !c.gcm) m.push(partner.avLaunch ? "AV key" : partner.aifLaunch ? "brand" : "gcm code");
  if (opts.profile && !c.profile) m.push("profile");
  if (opts.link && !isHttpUrl(c.link)) m.push("link");
  if (opts.adText && !c.title.trim()) m.push("title");
  if (opts.adText && !c.copy.trim()) m.push("copy");
  if (parseMoney(c.budget) < 1) m.push("budget");
  if (bidAmountMissing(c)) m.push("bid cap");
  if (opts.roasPixel && bidKind(c.bidStrategy) === "roas" && c.pixel !== opts.roasPixel)
    m.push(`${partner.vcLaunch ? VC_PIXEL.name : ROAS_PIXEL.name} pixel`);
  if (!c.files.some((f) => f.kind === "video" || f.kind === "image")) m.push("creative");
  return m.length ? m : ["—"];
}

function SectionLabel({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-faint">{icon}</span>
      <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">
        {children}
      </span>
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}

/** Kind of a URL-added creative, judged by its extension (query strings tolerated). */
function urlCreativeKind(url: string): "video" | "image" {
  return /\.(jpe?g|png|gif|webp)([?#]|$)/i.test(url) ? "image" : "video";
}

/**
 * HS creatives can be public URLs (creative-studio renders, CDN assets) — LION downloads them
 * itself, so these skip the Blob upload entirely. One row: paste, Add, done.
 */
function AddByUrl({ onAdd }: { onAdd: (item: import("@/lib/types").FileItem) => void }) {
  const [draft, setDraft] = useState("");
  const valid = isHttpUrl(draft);
  const add = () => {
    if (!valid) return;
    const url = draft.trim();
    const name = url.split("?")[0].split("#")[0].split("/").filter(Boolean).pop() || "creative";
    onAdd({
      id: `u${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name,
      size: 0,
      kind: urlCreativeKind(url),
      url,
    });
    setDraft("");
  };
  return (
    <div className="flex gap-2">
      <TextInput
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            add();
          }
        }}
        maxLength={2000}
        placeholder="…or paste a public creative URL"
        className="font-mono text-[11.5px]"
      />
      <button
        type="button"
        onClick={add}
        disabled={!valid}
        className={
          "h-9 shrink-0 rounded-lg border px-3 text-[12px] font-semibold transition-all duration-150 " +
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 " +
          (valid
            ? "border-accent/40 bg-accent/15 text-[#9db8ff] hover:border-accent/60 hover:bg-accent/25 active:scale-[0.97]"
            : "cursor-not-allowed border-line bg-surface text-faint opacity-50")
        }
      >
        Add
      </button>
    </div>
  );
}

/** Read-only field for values pinned by the partner (single account / pixel). */
function LockedField({ value, hint, mono }: { value: string; hint?: string; mono?: boolean }) {
  return (
    <div
      title={value}
      className="flex h-9 items-center justify-between gap-2 rounded-lg border border-line bg-surface2/40 px-3"
    >
      <span className={"truncate text-ink " + (mono ? "font-mono text-[12px]" : "text-[13px]")}>
        {value || "—"}
      </span>
      <span className="flex shrink-0 items-center gap-1.5 text-faint">
        {hint ? (
          <span className="text-[9px] font-semibold uppercase tracking-[0.14em]">{hint}</span>
        ) : null}
        <LockIcon className="h-3.5 w-3.5" />
      </span>
    </div>
  );
}

/** The tracking-link preview's Copy control — one look for the MO and HS builders. */
function CopyLinkButton({
  copied,
  disabled,
  title,
  onClick,
}: {
  copied: boolean;
  disabled: boolean;
  title?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={disabled ? title : undefined}
      aria-label={copied ? "Link copied to clipboard" : "Copy link to clipboard"}
      className={
        "group inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-semibold " +
        "transition-all duration-200 active:scale-[0.94] focus-visible:outline-none " +
        "focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-40 " +
        (copied
          ? "animate-copy-flash border-launch/40 bg-launch/15 text-launch2"
          : "border-line2 bg-raise text-dim hover:border-accent/50 hover:bg-accent/10 hover:text-ink")
      }
    >
      <span className="relative inline-flex h-3.5 w-3.5 items-center justify-center">
        {copied ? (
          <CheckIcon key="copied" className="animate-check h-3.5 w-3.5" />
        ) : (
          <CopyIcon className="h-3.5 w-3.5 transition-transform duration-200 group-hover:-translate-y-px group-active:scale-90" />
        )}
      </span>
      <span className="w-12 text-left">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

// memo + the board's stable (useCallback) handlers: only the card whose `campaign` object
// actually changed re-renders — typing in one card of a 200-card wave no longer re-executes
// every card body (normalize/fillAccountDefaults preserve identity for untouched cards).
function CampaignCardBase({
  campaign: c,
  index,
  partner,
  fanpages,
  adAccounts,
  hs,
  avDestinations,
  highlight,
  coversEnabled,
  hsTokenRail,
  toolRail,
  moToolRail,
  toolAccounts,
  moSocRail,
  toolSessions,
  manualPage,
  onPatch,
  onToggleCollapse,
  onDuplicate,
  onRemove,
  onApplyFilesToAll,
  onApplyTemplate,
  onSaveTemplate,
}: {
  campaign: Campaign;
  index: number;
  partner: PartnerConfig;
  /** Token fanpages for the picker (value = page id, adCount = live ads-running-or-in-review
   *  count on that page). null = loading/unavailable. */
  fanpages?: FanpageOption[] | null;
  /** Token ad accounts (value = account_id digits, with their pixels). null = loading. */
  adAccounts?: AdAccountOption[] | null;
  /** LION catalog (HS partner): profiles + per-profile accounts/pages/locales + pixels. */
  hs?: HsCatalog;
  /** AV partner: the live ActiveView destination catalog (articles + redirect paths) shared by
   *  the board — feeds the card's Destination field. Undefined off the AV rail. */
  avDestinations?: AvDestinations;
  /** Focus-pulse this card after a jump from the Launch bay. */
  highlight?: boolean;
  /** Offer the per-video custom-cover picker. True wherever the launch rides OUR FB token
   *  (MO / AIF always; HS only while the FB Token rail is picked — LION's create contract
   *  takes bare URLs and picks its own frame, owner rule 2026-08-18). */
  coversEnabled?: boolean;
  /** HS: the FB Token rail is picked — the account picker offers only token-visible accounts
   *  (LION binds cover segments the token was never granted; a launch there burns on the first
   *  Graph POST — aleph, 2026-08-19). */
  hsTokenRail?: boolean;
  /** HS: the TOOL rail is the EFFECTIVE channel (owner ask 28.09) — the account picker offers only
   *  accounts a live TOOL session sees (profile accounts ∩ `toolAccounts`), and the name preview
   *  carries the GCL TOOL marker in the TOKEN slot (hsNamePrefix "tool"). Mirrors hsTokenRail. */
  toolRail?: boolean;
  /** MO/AIF/AV: the TOOL rail is the EFFECTIVE channel — the account picker is filtered to
   *  TOOL-visible accounts (∩ `toolAccounts`) and the name preview carries the GCL TOOL marker after
   *  the partner prefix (dropping any SOC marker). Set for AV-on-TOOL too (owner ask 28.09): AV
   *  launches ONLY through TOOL, so its cabinet list is the TOOL ready rows (passed as `adAccounts`)
   *  while the fanpage still comes from the AV token's own catalog (`fanpages`), same picker as the
   *  direct-Graph AV rail. */
  moToolRail?: boolean;
  /** Bare-digit account ids a live TOOL session can launch into (from useToolReady), used to
   *  filter the account picker when toolRail/moToolRail is set. Undefined = TOOL not the channel. */
  toolAccounts?: Set<string>;
  /** MO: a soc signer is picked — the name preview carries the fixed SOC marker the server
   *  will really put into the created campaign's name. */
  moSocRail?: boolean;
  /** AV: the live TOOL sessions (FB profiles) per cabinet (bare-digit account id → sessions) for the
   *  card's Profile pick (owner ask 30.09). null = the roster is still loading; undefined off AV. */
  toolSessions?: ReadonlyMap<string, ToolSessionOption[]> | null;
  /** VC through TOOL with no VC token (owner ask 23.10): there is no fanpage catalog to pick from, so
   *  the fanpage is TYPED as its id — TOOL checks the session's access to it at publish. */
  manualPage?: boolean;
  onPatch: (id: string, patch: Partial<Campaign>) => void;
  onToggleCollapse: (id: string) => void;
  onDuplicate: (id: string) => void;
  onRemove: (id: string) => void;
  /** Copy this card's creatives onto every card (only passed when >1 card exists). */
  onApplyFilesToAll?: (files: import("@/lib/types").FileItem[]) => void;
  /** Campaign templates (owner ask 16.10): open the picker for THIS card / save this card as one. */
  onApplyTemplate?: (id: string) => void;
  onSaveTemplate?: (id: string) => void;
}) {
  const [leaving, setLeaving] = useState(false);
  const [copied, setCopied] = useState(false);
  /* overflow must stay hidden while the collapse animation runs, but once the card
     is fully expanded it has to be released so field dropdowns can escape the card */
  const [settledOpen, setSettledOpen] = useState(!c.collapsed);
  const patch = (p: Partial<Campaign>) => onPatch(c.id, p);

  const accounts = accountsFor(c.profile);
  const pixels = pixelsFor(c.account);
  // Match the Launch bay + launch filter EXACTLY (isLaunchable = isReady + a video creative), so the
  // card dot can't show green "ready" while the rail refuses to launch it for want of a video.
  // City targeting launches through TOOL only (owner ask 18.11) — on any other rail a card carrying
  // cities is held (isReady citiesAllowed), never widened to its whole countries.
  const toolLaunch = TEAM.cityTargeting && Boolean(toolRail || moToolRail);
  const opts = { ...launchReadyOpts(partner), citiesAllowed: toolLaunch };
  // A city never outlives its country: removing BR from Geo (or picking World) drops BR's cities.
  const cityOrphanKeys = orphanCities(c.cities, c.countries).map((o) => o.key).join(",");
  useEffect(() => {
    if (!cityOrphanKeys) return;
    const drop = new Set(cityOrphanKeys.split(","));
    onPatch(c.id, { cities: (c.cities ?? []).filter((x) => !drop.has(x.key)) });
  }, [cityOrphanKeys, onPatch, c.id, c.cities]);
  // Account launch limit (5 campaigns / 15 min, all users & channels): a full account blocks the
  // card exactly like a missing field — dot, tooltip, rail and the launch filter all agree.
  const limits = useAcctLimits();
  const acctFull = Boolean(c.account) && limits.countFor(c.account) >= limits.limit;
  const acctResetAt = acctFull ? limits.resetAtFor(c.account) : null;
  const ready = isLaunchable(c, opts) && !acctFull;
  const missing = missingRequirements(c, partner, opts, acctFull ? limits : null);
  const bidCapEnabled = c.bidStrategy !== "LOWEST_COST_WITHOUT_CAP";

  // ---- AIF mode: MO-style pickers on the AIF token; destination = free-typed slug; the pixel
  // is derived (conversions → the AIF postback pixel, clicks → none) and never picked. ----
  const aifMode = Boolean(partner.aifLaunch);
  // ---- AV mode: MO-style token pickers, an AV destination (article / redirect path) in place of
  // the landing, an AV key in the marker slot, and Traffic / link-clicks delivery (no pixel). ----
  const avMode = Boolean(partner.avLaunch);
  // ---- VC mode: MO-style token pickers, the pasted VC landingpage link in the landing slot, and the
  // card's MODE — Purchase on VC_PIXEL (min-ROAS too), Lead on VC_LEAD_PIXEL (05.11) or Traffic / link
  // clicks — vcDelivery decides objective / pixel / event, never a pick. ----
  const vcMode = Boolean(partner.vcLaunch);
  const vcDeliv = vcMode ? vcDelivery(vcModeOf(c), c.bidStrategy) : null;
  const vcLead = vcDeliv?.conversionEvent === "LEAD";
  const vcPixelLabel = vcDeliv ? `${vcPixelName(vcDeliv.pixel)} ${vcDeliv.pixel}`.trim() : "";
  // The event the picked READY landingpage fires when it is not the one the card optimizes ("" = agree /
  // nothing to compare) — said under Optimization, holds readiness, refused by the route.
  const vcFires = vcMode ? vcReadyEventMismatch(c) : "";
  // ---- HS (LION) mode: the bind cascade + locales come from LION's catalog ----
  const hsMode = Boolean(partner.lionLaunch && hs);
  const hsData = hsMode && hs ? hs.dataFor(c.profile) : undefined;
  const hsPixels = hsMode && hs ? hs.pixelsFor(c.profile, c.account) : undefined;
  // Idempotent loaders — cover picked, duplicated and copy-to-all'ed cards alike.
  useEffect(() => {
    if (hsMode && c.profile) hs?.ensureProfile(c.profile);
  }, [hsMode, c.profile, hs]);
  useEffect(() => {
    if (hsMode && c.profile && c.account) hs?.ensurePixels(c.profile, c.account);
  }, [hsMode, c.profile, c.account, hs]);
  const kind = bidKind(c.bidStrategy);
  // ROAS-goal echo for the bid field: what the wire will actually set (normalizeRoasGoal), so a
  // percent-form entry is visible as its decimal goal right under the input.
  const roasEntered = kind === "roas" ? parseMoney(c.bidCap) : 0;
  const roasGoal = roasEntered > 0 ? normalizeRoasGoal(roasEntered) : null;
  // Self-heal restored/copied min-ROAS drafts: the value-pixel pin is STATE, not just display —
  // a draft restored with another pixel converges to the only ROAS-allowed one (MO →
  // VD-C1-HS-1, AIF → VD-C1-HS-11). Idempotent (patches only on mismatch), so the unstable
  // `patch` identity is safe to leave out of deps.
  const roasPin = vcMode ? VC_PIXEL : aifMode ? AIF_VALUE_PIXEL : ROAS_PIXEL;
  // AV never pins a value pixel (it refuses min-ROAS and carries no pixel at all) — the drift
  // effect must never touch an AV card, even if a restored draft momentarily reads as min-ROAS
  // before applyPartnerLocks snaps it back to lowest cost.
  const roasPixelDrift =
    !hsMode && !avMode && partner.accountsFromToken && kind === "roas" && c.pixel !== roasPin.id;
  useEffect(() => {
    if (roasPixelDrift) onPatch(c.id, { pixel: roasPin.id });
  }, [roasPixelDrift, onPatch, c.id, roasPin.id]);
  // HS: a one-pixel account needs no picking — the field self-fills, but only ONCE THE FANKA IS
  // PICKED (owner ask 08-13: an id materialising right after the account read as noise — the
  // pixel belongs at the fanka step). Converges back if a stale draft carries some other id.
  const hsOnlyPixel =
    hsMode && c.account && c.page && Array.isArray(hsPixels) && hsPixels.length === 1
      ? hsPixels[0].id
      : "";
  const hsPixelDrift = Boolean(hsOnlyPixel) && c.pixel !== hsOnlyPixel;
  useEffect(() => {
    if (hsPixelDrift) onPatch(c.id, { pixel: hsOnlyPixel });
  }, [hsPixelDrift, hsOnlyPixel, onPatch, c.id]);
  // A stored pixel the account's (FARM-filtered) list doesn't offer would sit in the closed
  // field as raw digits and submit a bind the picker can't display — clear it; the autofill
  // above then re-fills the right one when the list is a single pixel.
  const hsPixelUnlisted =
    hsMode && Boolean(c.account) && Array.isArray(hsPixels) && Boolean(c.pixel) &&
    !hsPixels.some((p) => p.id === c.pixel);
  useEffect(() => {
    if (hsPixelUnlisted) onPatch(c.id, { pixel: "" });
  }, [hsPixelUnlisted, onPatch, c.id]);
  // Account-visibility filter for the HS picker, by effective rail (owner ask 28.09):
  //  • FB Token → only accounts OUR token can act on (LION binds cover segments the token was
  //    never granted — aleph 08-19 — and a launch there dies on the first Graph POST);
  //  • TOOL → only accounts a live TOOL session sees (profile accounts ∩ toolAccounts);
  //  • LION → null (no filtering; fail open, the route's guard still refuses cleanly).
  // toolRail wins over hsTokenRail (the board only sets one at a time, but be explicit).
  const hsVisible = hsMode
    ? toolRail
      ? (toolAccounts ?? null)
      : hsTokenRail
        ? (hsData?.tokenAccounts ?? null)
        : null
    : null;
  // act_-insensitive membership: LION account values (and the token grant set) carry "act_",
  // /api/tool/ready answers BARE digits — a raw .has() left the TOOL picker empty (UI walk 28.09).
  const visibleHas = (set: ReadonlySet<string>, id: string): boolean => {
    const bare = id.replace(/^act_/, "");
    return set.has(id) || set.has(bare) || set.has(`act_${bare}`);
  };
  const hsAccountOptions =
    hsVisible !== null
      ? (hsData?.accounts ?? []).filter((a) => visibleHas(hsVisible, a.value))
      : (hsData?.accounts ?? []);
  // A stored account the rail switch just hid would submit a bind the picker can't display —
  // clear it (and the dependent pixel), same self-heal idiom as the unlisted-pixel guard above.
  const hsAccountHidden = Boolean(c.account) && hsVisible !== null && !visibleHas(hsVisible, c.account);
  useEffect(() => {
    if (hsAccountHidden) onPatch(c.id, { account: "", pixel: "" });
  }, [hsAccountHidden, onPatch, c.id]);
  // MO/AIF TOOL rail (owner ask 28.09): offer only accounts a live TOOL session sees (the token
  // catalog ∩ toolAccounts). null = not the TOOL channel → no filtering. The board's
  // fillAccountDefaults keeps the auto-pick inside this set too, so this self-heal only fires on a
  // channel switch that hides a previously-picked account (mirrors the HS picker's self-heal).
  const moToolVisible =
    !hsMode && partner.accountsFromToken && moToolRail ? (toolAccounts ?? null) : null;
  const moAccountOptions =
    moToolVisible !== null ? (adAccounts ?? []).filter((a) => visibleHas(moToolVisible, a.value)) : (adAccounts ?? []);
  const moAccountHidden = Boolean(c.account) && moToolVisible !== null && !visibleHas(moToolVisible, c.account);
  useEffect(() => {
    if (moAccountHidden) onPatch(c.id, { account: "", pixel: "" });
  }, [moAccountHidden, onPatch, c.id]);
  // Default binds (owner rule 09-08): once the profile's catalog lands, an EMPTY account fills
  // with the LEAST-LOADED one on the 5/15-min timer and an empty page with the LEAST-FILLED
  // fanka. Re-pickable like any pick; a duplicate keeps its source's (they arrive non-empty).
  const hsAutoAccount =
    hsMode && hsData && !c.account
      ? leastLoadedAccount(
          accountLoads(
            hsAccountOptions.map((a) => ({ id: a.value, disabled: a.disabled })),
            limits,
          ),
          limits.limit,
        )
      : "";
  useEffect(() => {
    if (hsAutoAccount) onPatch(c.id, { account: hsAutoAccount, pixel: "" });
  }, [hsAutoAccount, onPatch, c.id]);
  const hsAutoPage =
    hsMode && hsData && !c.page
      ? leastFilledPage(
          hsData.pages.map((p) => {
            const st = hs?.pageFill(p.value);
            return { id: p.value, used: st?.used ?? null, limit: st?.limit ?? null, disabled: p.disabled };
          }),
        )
      : "";
  useEffect(() => {
    if (hsAutoPage) onPatch(c.id, { page: hsAutoPage });
  }, [hsAutoPage, onPatch, c.id]);
  const hsCurrency = hsMode ? hsData?.currencies?.[c.account] || "" : "";
  // The LION-validated name prefix is DERIVED (date + ACR + redirect label + geo, and the FB
  // Token rail's fixed TOKEN marker) — it re-renders live as the buyer flips redirect type, geo
  // or the launch rail; the server rebuilds the exact same string.
  // TOOL wins over the FB-token/SOC markers when it is the effective channel (owner ask 28.09):
  // HS carries GCL TOOL in the TOKEN slot (hsNamePrefix "tool"); MO/AIF carry it right after the
  // partner prefix (toolEnsureMark), dropping any SOC marker. The server re-ensures it either way.
  // AV's prefix already carries the locked "<topic> | <GEO> | <lang> | " (pinAvNamePrefix) and VC's the
  // locked "<quiz title> - " (pinVcNamePrefix, 05.11), so their TOOL mark goes right after the partner
  // prefix, exactly where the server puts it (toolEnsureMark).
  const hsRail = toolRail ? "tool" : hsTokenRail ? "token" : "lion";
  // Conversion source (the partner's "Old - Default" / "New - Ditus", 11.12): free on HIGH ADX
  // through LION only — elsewhere the pick shows locked on Old with the reason, exactly what the
  // name, the link and the server then use (lib/hs-conversion-source).
  const hsSourceLocked = hsMode ? hsSourceLock(c.redirectType, hsRail) : null;
  const hsOnNewSource = hsMode && hsNewSource(c, hsRail);
  const displayPrefix = hsMode
    ? hsNamePrefix(c, hs?.acr ?? "", todaySaoPauloDDMM(), hsRail)
    : (avMode || vcMode) && moToolRail
      ? toolEnsureMark(c.namePrefix)
      : c.namePrefix + (moToolRail ? TOOL_MARK : moSocRail ? MO_SOC_MARK : "");
  const displayName = hsMode
    ? c.name.trim()
      ? displayPrefix + c.name
      : ""
    : moToolRail
      ? toolEnsureMark(fullName(c))
      : moSocRail
        ? moEnsureSocMark(fullName(c))
        : fullName(c);

  // Indians pin one account → its pixel and fanpage render locked, not searchable.
  const locked = Boolean(partner.lockedAccount);
  // Profile is a LION concept (Brazilians); hidden for direct-API partners like Indians. AV has its
  // own Profile — the TOOL session (FB profile) the launch runs on — so it lays out four across too.
  const setupCol = partner.usesProfile || avMode
    ? "col-span-12 md:col-span-6 xl:col-span-3"
    : "col-span-12 md:col-span-6 xl:col-span-4";
  // AV Profile pick (owner ask 30.09: TOOL took session_id — "теперь можем сделать выбор профилей"):
  // the live TOOL sessions that see the picked cabinet, plus Auto (TOOL picks, as before). A stored
  // pick the roster no longer lists for this cabinet stays visible, flagged — never silently Auto.
  const avSessions: ToolSessionOption[] =
    avMode && toolSessions && c.account ? (toolSessions.get(c.account.replace(/^act_/, "")) ?? []) : [];
  const avSessionPick = avMode ? (c.toolSession ?? "").trim() : "";
  const avSessionStale =
    Boolean(avSessionPick) && Boolean(toolSessions) && Boolean(c.account) && !avSessions.some((s) => s.id === avSessionPick);
  const avSessionOptions = [
    { value: "", label: "Auto — TOOL picks" },
    ...avSessions.map((s) => ({ value: s.id, label: s.profile ? `${s.name} · ${s.profile}` : s.name })),
    ...(avSessionStale ? [{ value: avSessionPick, label: `#${avSessionPick} — not live on this account` }] : []),
  ];
  // Fanpages (Indians) come from the partner, not the profile; other partners use profile pages.
  const pageOptions = partner.fanpages.length ? partner.fanpages : pagesFor(c.profile);
  // Niche section headers + language tags in the picker; searching "dental" / "es" narrows.
  // AIF Quiz Flow articles (another partner account + domain — lib/aif-link) wear a QUIZ tag in
  // place of the language, so the buyer sees which link shape the card is about to launch.
  const landingOptions = partner.landings.map((l) => ({
    value: l.slug,
    label: l.title,
    group: l.niche,
    tag: l.flow === "quiz" ? "QUIZ" : l.lang,
    tagTone: l.flow === "quiz" ? ("warn" as const) : l.lang === "ES" ? ("ok" as const) : ("dim" as const),
  }));
  // HS ready landings — only on a team that has them (lib/team hsReadyLinks): the partner pages
  // LION's Campaign URL Builder hands out, for THIS card's redirect type. A pick only fills the link
  // field below — the link stays the one truth, so a pasted one works exactly as it always did.
  const readyOn = hsMode && TEAM.hsReadyLinks;
  const readyOptions = readyOn ? readyLinkOptions(c.redirectType) : [];
  const readyLink = readyOn ? hsReadyLinkOf(c.link) : null;
  // A ready landing of ANOTHER redirect type sits in the field (the type was switched after the
  // pick): said under the field and never rewritten — the buyer decides which of the two is wrong.
  const readyMismatch = readyLink && readyLink.redirectType !== c.redirectType ? readyLink : null;
  const conversions = c.optimization === "conversions";
  // AIF: the cabinet's OFFERABLE pixels (token catalog minus the retired «GC for AIF» / «GC
  // for MO» — owner call 09-02 pt3) feed the picker; pickAifPixel is the auto-default (the
  // value pixel VD-C1-HS-11 when carried). Empty = nothing shared yet / account unpicked /
  // catalog loading — the field names the BM share remedy below.
  const aifPixels = aifMode ? aifOfferablePixels(pixelOptionsOf(adAccounts ?? null, c.account)) : [];
  const aifPixelPick = aifMode ? pickAifPixel(pixelOptionsOf(adAccounts ?? null, c.account)) : null;
  // HS derives its link from the pasted base + tracking tail + picked pixel; MO from the landing
  // catalog. Either way this string is exactly what launches (and what Copy copies).
  const derivedLink = hsMode
    ? isHttpUrl(c.link)
      ? hsFinalLink(c.link, c.pixel, hs?.acr ?? "", c, hsRail)
      : ""
    : vcMode
      ? vcLink(c.landing)
      : fullLandingUrl(partner, c.landing, c.gcm, conversions, c.pixel);
  // VC: the link's verdict (empty = nothing picked / pasted yet), the ready landingpage it is (null =
  // a pasted link of another landingpage) and whether its cabinet carries the mode's pixel.
  const vcDest = vcMode ? vcDestination(c.landing) : null;
  const vcReady = vcMode ? vcReadyLinkOf(c.landing) : null;
  // Only on the FB Token channel: a TOOL launch has its pixel checked by TOOL (or by the route when the
  // token holds the cabinet), and a TOOL-only cabinet carries no pixel list here.
  const vcPixelMissing =
    vcMode && !moToolRail && conversions && Boolean(c.account) && Boolean(adAccounts?.some((a) => a.value === c.account)) &&
    !pixelOptionsOf(adAccounts ?? null, c.account).some((p) => p.id === (vcDeliv?.pixel ?? VC_PIXEL.id));

  // Copy is offered only once the link is COMPLETE — for gcm partners that means a claimed code, so
  // the button never yields a "?gcm=" link with an empty code (which is also why the preview shows a
  // "…" placeholder until the code lands: preview and Copy now agree — nothing to copy until ready).
  // HS: same contract — no copy until the pixel is picked (the tail ends in pixel=<id>).
  const linkCopyable =
    Boolean(derivedLink) && (hsMode ? Boolean(c.pixel) : partner.usesGcm || aifMode || avMode ? Boolean(c.gcm) : true);
  function copyLink() {
    if (!linkCopyable) return;
    navigator.clipboard?.writeText(derivedLink);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  }
  // AV / VC click cards keep a stale event on the draft — the summary says what really runs.
  const eventLabel = (avMode || vcMode) && !conversions ? "link clicks" : (CONVERSION_EVENTS.find((e) => e.value === c.conversionEvent)?.label ?? "");
  const geo = cityGeoLabel(c.countries, c.cities, c.cityRadius, geoSummary(c.countries));
  // AV destination kind (article / redirect path / chat) — for the link-preview caption. Read off
  // the destination's address (lib/av-link avDestinationKind): a chat by its shape alone, a
  // redirect path on a redirect domain or any other subdomain of an AV site, the rest an article.
  const avKind: AvDestinationKind =
    avMode && c.landing
      ? avDestinationKind(c.landing, {
          sites: (avDestinations?.data?.sites ?? []).map((s) => s.domain),
          redirectDomains: (avDestinations?.data?.redirects ?? []).map((r) => r.domain),
        })
      : "article";

  function remove() {
    setLeaving(true);
    setTimeout(() => onRemove(c.id), 150);
  }

  return (
    <article
      id={`card-${c.id}`}
      className={
        "group/card relative scroll-mt-24 rounded-2xl border bg-surface " +
        "transition-[border-color,box-shadow] duration-200 hover:shadow-[0_12px_44px_rgba(0,0,0,0.35)] " +
        (highlight ? "border-accent/60 highlight-glow " : "border-line hover:border-line2 ") +
        (leaving ? "animate-card-out" : "animate-card-in")
      }
    >
      {/* header */}
      <div
        onClick={() => onToggleCollapse(c.id)}
        className="flex cursor-pointer select-none items-center gap-3 px-4 py-3"
      >
        <span className="flex h-6 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface2 font-mono text-[11px] text-faint transition-colors group-hover/card:text-dim">
          {String(index + 1).padStart(2, "0")}
        </span>
        <span
          title={ready ? "Ready to launch" : `Draft — needs: ${missing.join(", ")}`}
          className={
            "h-1.5 w-1.5 shrink-0 rounded-full transition-colors " +
            (ready ? "bg-launch2 shadow-[0_0_8px_rgba(52,211,153,0.9)]" : "bg-warn")
          }
        />
        <span className={"truncate text-[13.5px] font-medium " + (c.name ? "text-ink" : "text-faint")}>
          {displayName || "Untitled campaign"}
        </span>

        {c.collapsed ? (
          <span className="hidden items-center gap-2 text-[11px] text-faint md:flex">
            {c.profile ? (
              <span className="rounded border border-line bg-surface2 px-1.5 py-0.5">
                {c.profile.replace("globecoders-", "")}
              </span>
            ) : null}
            {(partner.usesGcm || aifMode || avMode) && c.gcm ? (
              <span className="rounded border border-accent/30 bg-accent/10 px-1.5 py-0.5 font-mono text-[#9db8ff]">
                {partner.usesGcm ? `gcm ${c.gcm}` : c.gcm}
              </span>
            ) : null}
            <span className="font-mono">${moneyLabel(c.budget)}</span>
            <span>·</span>
            <span>{geo}</span>
            <span>·</span>
            <span>{eventLabel}</span>
          </span>
        ) : null}

        <span className="ml-auto flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {onApplyTemplate ? (
            <IconButton label="Apply template" onClick={() => onApplyTemplate(c.id)} data-action="apply-template">
              <LayersIcon className="h-4 w-4" />
            </IconButton>
          ) : null}
          {onSaveTemplate ? (
            <IconButton label="Save as template" onClick={() => onSaveTemplate(c.id)} data-action="save-template">
              <BookmarkPlusIcon className="h-4 w-4" />
            </IconButton>
          ) : null}
          <IconButton label="Duplicate" onClick={() => onDuplicate(c.id)}>
            <CopyIcon className="h-4 w-4" />
          </IconButton>
          <IconButton label="Remove" danger onClick={remove}>
            <TrashIcon className="h-4 w-4" />
          </IconButton>
          <IconButton
            label={c.collapsed ? "Expand" : "Collapse"}
            onClick={() => onToggleCollapse(c.id)}
          >
            <ChevronDownIcon
              className={
                "h-4 w-4 transition-transform duration-200 " + (c.collapsed ? "" : "rotate-180")
              }
            />
          </IconButton>
        </span>
      </div>

      {/* body */}
      <div
        className={
          "collapse-grid " +
          (c.collapsed ? "is-collapsed" : "") +
          (settledOpen && !c.collapsed ? " is-open" : "")
        }
        onTransitionEnd={(e) => {
          if (e.target === e.currentTarget && e.propertyName === "grid-template-rows") {
            setSettledOpen(!c.collapsed);
          }
        }}
      >
        <div>
          <div className="flex flex-col gap-6 border-t border-line px-4 pb-5 pt-4">
            {/* setup */}
            <section className="flex flex-col gap-3">
              <SectionLabel icon={<SlidersIcon className="h-3.5 w-3.5" />}>Setup</SectionLabel>
              <div className="grid grid-cols-12 gap-3">
                <Field
                  label="Campaign name"
                  className="col-span-12"
                  hint={
                    hsMode
                      ? "prefix follows LION's format — date, buyer, redirect, geo"
                      : avMode
                        ? "locked: article topic | your geo | article language | — type your tail after it"
                        : vcMode
                          ? "locked: the title of the VC landingpage you picked — type your tail after it"
                          : undefined
                  }
                >
                  {displayPrefix ? (
                    <div className="flex h-9 items-center overflow-hidden rounded-lg border border-line bg-surface2 transition-[border-color,box-shadow] duration-150 hover:border-line2 focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/15">
                      <span
                        title={`${hsMode ? "LION name prefix (auto-built)" : "Fixed prefix"}: ${displayPrefix}`}
                        className="flex h-full min-w-0 shrink select-none items-center gap-1.5 overflow-hidden whitespace-pre border-r border-line bg-surface px-3 font-mono text-[12px] text-faint"
                      >
                        <LockIcon className="h-3 w-3 shrink-0" />
                        <span className="truncate">{displayPrefix}</span>
                      </span>
                      <input
                        autoComplete="off"
                        spellCheck={false}
                        value={c.name}
                        onChange={(e) => patch({ name: e.target.value })}
                        maxLength={Math.max(1, 400 - displayPrefix.length)}
                        placeholder={avMode ? "your tail — e.g. vd-01" : "suffix — e.g. Auto | vd-01"}
                        className="h-full min-w-[8rem] flex-1 bg-transparent px-3 text-[13px] text-ink placeholder:text-faint outline-none"
                      />
                    </div>
                  ) : (
                    <TextInput
                      value={c.name}
                      onChange={(e) => patch({ name: e.target.value })}
                      maxLength={400}
                      placeholder="ZA | Cars | vd-01"
                    />
                  )}
                </Field>
                {partner.usesProfile ? (
                  <Field
                    label="Profile"
                    className="col-span-12 md:col-span-6 xl:col-span-3"
                    error={
                      hsMode && hs?.profiles?.length && !c.profile
                        ? "Pick a profile"
                        : hsMode && c.profile
                          ? (hs?.errorFor(c.profile) ?? undefined) // LION cannot read it (checkpoint, 15.10)
                          : undefined
                    }
                  >
                    <SearchSelect
                      value={c.profile}
                      onChange={(v) =>
                        // A new profile is a new bind space — every dependent pick resets.
                        patch({ profile: v, account: "", page: "", pixel: "", locales: [] })
                      }
                      options={hsMode ? (hs?.profiles ?? []) : PROFILES}
                      placeholder="Search profile"
                      emptyHint={hsMode ? (hs?.profiles ? "No LION profiles" : "Loading profiles…") : undefined}
                      // Closed field reads "glo-01-10 · globecoders-44" (slug + LION's label).
                      metaWhenClosed
                    />
                  </Field>
                ) : null}
                <Field
                  label="Account"
                  className={setupCol}
                  error={
                    acctFull && acctResetAt
                      ? `Account 5/5 — resets in ${fmtCountdown(acctResetAt, limits.skew)}`
                      : hsMode
                        ? c.profile && hsData && !c.account
                          ? "Pick an account"
                          : undefined
                        : partner.accountsFromToken && (adAccounts?.length ?? 0) > 0 && !c.account
                          ? "Pick an account"
                          : undefined
                  }
                >
                  {hsMode ? (
                    <SearchSelect
                      value={c.account}
                      onChange={(v) => patch({ account: v, pixel: "" })}
                      options={decorateAccountOptions(hsAccountOptions, limits)}
                      placeholder="Search account"
                      emptyHint={
                        !c.profile
                          ? "Pick a profile first"
                          : !hsData
                            ? (hs?.errorFor(c.profile) ?? "Loading accounts…")
                            : hsVisible !== null &&
                                (hsData.accounts?.length ?? 0) > 0 &&
                                hsAccountOptions.length === 0
                              ? toolRail
                                ? `No accounts here are visible to a live TOOL session — use the LION API rail (or an owner refreshes the session on ${toolSessionsWhere()})`
                                : "No accounts here are visible to our FB token — use the LION API rail (or another profile)"
                              : "No accounts on this profile"
                      }
                      metaWhenClosed
                    />
                  ) : partner.accountsFromToken ? (
                    <SearchSelect
                      value={c.account}
                      onChange={(v) =>
                        patch({
                          account: v,
                          // AV's pixel follows its mode and its own pick, never the account (the picked
                          // AV pixel for Purchase, none for link clicks). A roas card keeps its pinned value pixel across account
                          // switches — defaultPixelFor would swap it back to the FARM-1 preference.
                          // AIF pixels are derived from the optimization (normalize re-pins) — never refilled.
                          pixel: avMode
                            ? avDelivery(c.optimization, c.pixel).pixel
                            : vcMode
                              ? vcDelivery(c.optimization, c.bidStrategy).pixel
                            : aifMode
                              ? c.pixel
                              : kind === "roas"
                                ? ROAS_PIXEL.id
                                : defaultPixelFor(adAccounts ?? null, v, partner.preferredPixel),
                          // AV: a picked profile that does not see the new cabinet falls back to Auto
                          // (the buyer just re-picked the account — re-pick the profile if needed).
                          ...(avMode && avSessionPick && toolSessions && !(toolSessions.get(v.replace(/^act_/, "")) ?? []).some((s) => s.id === avSessionPick)
                            ? { toolSession: "" }
                            : {}),
                        })
                      }
                      options={decorateAccountOptions(moAccountOptions, limits)}
                      placeholder="Search account"
                      emptyHint={
                        !adAccounts
                          ? "Loading accounts…"
                          : moToolVisible !== null && adAccounts.length > 0 && moAccountOptions.length === 0
                            ? "No accounts here are visible to a live TOOL session — switch to FB Token (or an owner refreshes the session on Ads Manager sessions)"
                            : "No accounts on the token"
                      }
                    />
                  ) : partner.lockedAccount ? (
                    <LockedField value={partner.lockedAccount.name} hint="only" />
                  ) : (
                    <SearchSelect
                      value={c.account}
                      onChange={(v) => patch({ account: v, pixel: "" })}
                      options={accounts}
                      placeholder="Search account"
                      emptyHint="Pick a profile first"
                    />
                  )}
                </Field>
                {avMode ? (
                  // Which TOOL session (FB profile) uploads the media and builds the campaign (owner
                  // ask 30.09). Auto = TOOL picks one that sees the cabinet, exactly as before.
                  <Field
                    label="Profile"
                    className={setupCol}
                    hint={toolSessions === null ? "loading profiles…" : "TOOL session"}
                    error={avSessionStale ? "Not live on this account — pick another profile or Auto" : undefined}
                  >
                    <Select
                      value={avSessionPick}
                      onChange={(e) => patch({ toolSession: e.target.value })}
                      options={avSessionOptions}
                      aria-label="TOOL profile"
                    />
                  </Field>
                ) : null}
                <Field
                  label={partner.pageLabel}
                  className={setupCol}
                  // HS: the picker offers only fankas hs-tools marks OK (server-filtered, owner
                  // rule 09-07) and none the HS team marked "(Not Eligible)" in the page name (owner
                  // ask 16.10) — say how many the rules hid, so a missing page isn't mistaken for a
                  // LION catalog gap.
                  hint={
                    hsMode && hsData && hsData.pages.length > 0
                      ? (hiddenFankasNote({ hidden: hsData.pagesHidden, marked: hsData.pagesMarked }) ?? undefined)
                      : undefined
                  }
                  error={
                    vcMode && manualPage
                      ? c.page && !isPageId(c.page)
                        ? "Digits only — the fanpage id"
                        : !c.page
                          ? "Type the fanpage id"
                          : undefined
                      : hsMode
                      ? c.profile && hsData && !c.page
                        ? "Pick a page"
                        : undefined
                      : partner.fanpagesFromToken && fanpages != null && !c.page
                        ? "Pick a fanpage"
                        : undefined
                  }
                >
                  {hsMode ? (
                    <SearchSelect
                      value={c.page}
                      onChange={(v) => patch({ page: v })}
                      options={hsData?.pages ?? []}
                      placeholder={partner.pagePlaceholder}
                      emptyHint={
                        !c.profile
                          ? "Pick a profile first"
                          : !hsData
                            ? (hs?.errorFor(c.profile) ?? "Loading pages…")
                            : hsData.pagesUnavailable
                              ? `No fankas offered — ${hsData.pagesUnavailable} (only OK fankas may launch)`
                              : (noFankasOfferedNote({ hidden: hsData.pagesHidden, marked: hsData.pagesMarked }) ?? "No pages on this profile")
                      }
                      metaWhenClosed
                    />
                  ) : vcMode && manualPage ? (
                    // VC through TOOL without a VC token: no fanpage catalog — the id is typed.
                    <TextInput
                      value={c.page}
                      onChange={(e) => patch({ page: e.target.value.replace(/\s+/g, "") })}
                      maxLength={30}
                      inputMode="numeric"
                      placeholder="Fanpage ID — digits"
                      className="font-mono text-[12px]"
                    />
                  ) : partner.fanpagesFromToken ? (
                    <SearchSelect
                      value={c.page}
                      onChange={(v) => patch({ page: v })}
                      options={fanpages ?? []}
                      placeholder={partner.pagePlaceholder}
                      emptyHint={fanpages ? "No fanpages on the token" : "Loading fanpages…"}
                      metaWhenClosed
                    />
                  ) : locked ? (
                    <LockedField value={partner.fanpages[0] ?? ""} hint="only" />
                  ) : (
                    <SearchSelect
                      value={c.page}
                      onChange={(v) => patch({ page: v })}
                      options={pageOptions}
                      placeholder={partner.pagePlaceholder}
                      emptyHint={partner.fanpages.length ? "No matches" : "Pick a profile first"}
                    />
                  )}
                </Field>
                <Field
                  label="Pixel"
                  className={setupCol}
                  hint={
                    avMode
                      ? conversions
                        ? c.pixel && c.pixel !== AV_PIXEL.id
                          ? "the AV site must fire it (Manage conversion)"
                          : "fired by the AV site script"
                        : "clicks need no pixel"
                      : vcMode
                        ? conversions
                          ? kind === "roas"
                            ? "min ROAS · VC sends the value"
                            : `VC fires ${vcLead ? "Lead" : "Purchase"} (Conversions API)`
                          : "clicks need no pixel"
                      : aifMode
                        ? kind === "roas"
                          ? "pinned by min ROAS"
                          : conversions
                            ? "postback CAPI pixel"
                            : "clicks need no pixel"
                        : !hsMode && partner.accountsFromToken && kind === "roas"
                          ? "pinned by min ROAS"
                          : undefined
                  }
                  error={
                    avMode
                      ? undefined
                      : vcMode
                        ? vcPixelMissing
                          ? `share ${vcPixelLabel} to this cabinet in BM first (or switch to Clicks)`
                          : undefined
                      : hsMode
                      ? // Quiet until the fanka is picked — that's where the pixel step starts
                        // (single-pixel accounts then self-fill and never show this nag).
                        c.account && c.page && Array.isArray(hsPixels) && hsPixels.length > 0 && !c.pixel
                        ? "Pick a pixel"
                        : undefined
                      : aifMode
                        ? // A launch-time refusal foretold on the field: min-ROAS needs the
                          // rail's value pixel on this cabinet; conversions need at least one
                          // offerable (non-retired) pixel.
                          kind === "roas" && c.account && adAccounts?.some((a) => a.value === c.account) && !aifPixels.some((p) => p.id === AIF_VALUE_PIXEL.id)
                          ? `share ${AIF_VALUE_PIXEL.name} to this cabinet in BM first`
                          : kind !== "roas" && conversions && c.account && adAccounts?.some((a) => a.value === c.account) && aifPixels.length === 0
                            ? `share ${AIF_VALUE_PIXEL.name} to this cabinet in BM first (or switch to Clicks)`
                            : kind !== "roas" && conversions && c.account && aifPixels.length > 0 && !c.pixel
                              ? "Pick a pixel"
                              : undefined
                        : !aifMode && partner.accountsFromToken && kind === "roas" && c.pixel !== ROAS_PIXEL.id
                          ? `min ROAS runs only on ${ROAS_PIXEL.name}`
                          : !aifMode && partner.accountsFromToken && c.account && !c.pixel
                            ? "Pick a pixel"
                            : undefined
                  }
                >
                  {avMode ? (
                    // AV's pixel is a PICK among the pixels the launcher knows for AV (owner ask 24.11,
                    // lib/av-delivery AV_PIXELS — each by its name and id; the AV site pixel is the
                    // default): Purchase optimizes on it, link clicks bind none. The list is the
                    // code's, not the cabinet's — TOOL lists no pixels. The locks keep a valid pick
                    // and the route re-reads it (avDelivery).
                    conversions ? (
                      <SearchSelect
                        value={c.pixel}
                        onChange={(v) => patch({ pixel: v || AV_PIXEL.id })}
                        options={AV_PIXELS.map((p) => ({ value: p.id, label: p.name, meta: p.id }))}
                        placeholder="Search pixel"
                        emptyHint="No matches"
                        metaWhenClosed
                      />
                    ) : (
                      <LockedField value="No pixel — link clicks" hint="auto" />
                    )
                  ) : vcMode ? (
                    // VC's pixel is never a pick either: Purchase / min-ROAS on VC_PIXEL, Lead on VC_LEAD_PIXEL
                    // (VC fires the event through the Conversions API), link clicks bind none — vcDelivery of
                    // the card's mode, pinned by the locks + route.
                    conversions && vcDeliv ? (
                      <LockedField value={`${vcPixelName(vcDeliv.pixel)} · ${vcDeliv.pixel}`} hint={vcLead ? "Lead" : "Purchase"} mono />
                    ) : (
                      <LockedField value="No pixel — link clicks" hint="auto" />
                    )
                  ) : aifMode ? (
                    // Pixel is a CHOICE on this rail (owner ask 09-02): conversions pick from
                    // the cabinet's own token-catalog pixels — the board auto-fills the
                    // account's pixel, and an empty pick still auto-derives server-side.
                    // Min-ROAS pins the rail's value pixel; clicks carry no pixel at all.
                    kind === "roas" ? (
                      <LockedField value={`${AIF_VALUE_PIXEL.name} · ${AIF_VALUE_PIXEL.id}`} hint="min ROAS" mono />
                    ) : conversions ? (
                      <SearchSelect
                        value={c.pixel}
                        onChange={(v) => patch({ pixel: v })}
                        options={aifPixels.map((p) => ({ value: p.id, label: p.name, meta: p.id }))}
                        placeholder="Search pixel"
                        emptyHint={
                          !c.account
                            ? "Pick an account first"
                            : adAccounts
                              ? `Share ${AIF_VALUE_PIXEL.name} to this cabinet in BM`
                              : "Loading pixels…"
                        }
                      />
                    ) : (
                      <LockedField value="No pixel — click optimization" hint="auto" />
                    )
                  ) : hsMode ? (
                    <SearchSelect
                      // While the pixel list is still loading there is no name to show — the raw
                      // id would render as bare digits, so the field shows its placeholder instead.
                      value={Array.isArray(hsPixels) ? c.pixel : ""}
                      onChange={(v) => patch({ pixel: v })}
                      options={(hsPixels ?? []).map((p) => ({ value: p.id, label: p.name, meta: p.id }))}
                      placeholder="Search pixel"
                      emptyHint={
                        !c.account
                          ? "Pick an account first"
                          : hsPixels
                            ? "No pixels on this account"
                            : "Loading pixels…"
                      }
                    />
                  ) : partner.accountsFromToken && kind === "roas" ? (
                    // Min-ROAS: the value pixel is the ONLY allowed one — rendered locked, and the
                    // switch to the strategy already patched c.pixel to it.
                    <LockedField value={`${ROAS_PIXEL.name} · ${ROAS_PIXEL.id}`} hint="min ROAS" mono />
                  ) : partner.accountsFromToken ? (
                    <SearchSelect
                      value={c.pixel}
                      onChange={(v) => patch({ pixel: v })}
                      options={pixelOptionsOf(adAccounts ?? null, c.account).map((p) => ({
                        value: p.id,
                        label: p.name,
                        meta: p.id,
                      }))}
                      placeholder="Search pixel"
                      emptyHint={c.account ? "No pixels on this account" : "Pick an account first"}
                    />
                  ) : partner.lockedPixel ? (
                    <LockedField value={partner.lockedPixel.id} hint="auto" mono />
                  ) : (
                    <SearchSelect
                      value={c.pixel}
                      onChange={(v) => patch({ pixel: v })}
                      options={pixels}
                      placeholder="Search pixel"
                      emptyHint="Pick an account first"
                    />
                  )}
                </Field>
              </div>
            </section>

            {/* delivery */}
            <section className="flex flex-col gap-3">
              <SectionLabel icon={<TargetIcon className="h-3.5 w-3.5" />}>Delivery</SectionLabel>
              <div className="grid grid-cols-12 gap-3">
                {avMode ? (
                  // AV: the objective follows the Optimization pick — Sales for Purchase on the AV
                  // site pixel, Traffic for link clicks (avDelivery; the locks and the route re-pin it).
                  <Field label="Objective" className="col-span-6 md:col-span-4">
                    <LockedField value={conversions ? "Sales" : "Traffic"} hint="AV" />
                  </Field>
                ) : vcMode ? (
                  // VC: the objective follows the Optimization pick (vcDelivery) — Sales / Leads / Traffic.
                  <Field label="Objective" className="col-span-6 md:col-span-4">
                    <LockedField value={!conversions ? "Traffic" : vcLead ? "Leads" : "Sales"} hint="VC" />
                  </Field>
                ) : !aifMode ? (
                  <Field label="Objective" className={hsMode ? "col-span-6 md:col-span-4" : "col-span-6 md:col-span-3"}>
                    <Select
                      value={c.objective}
                      onChange={(e) => {
                        const objective = e.target.value;
                        // Events are objective-specific — keep the current one if still valid, else
                        // fall back to the first event allowed for the new objective.
                        const allowed = conversionEventsFor(objective);
                        const conversionEvent = allowed.some((o) => o.value === c.conversionEvent)
                          ? c.conversionEvent
                          : allowed[0]?.value ?? c.conversionEvent;
                        patch({ objective, conversionEvent });
                      }}
                      options={OBJECTIVES}
                    />
                  </Field>
                ) : null}
                {/* The optimization toggle is an MO funnel concept — HS tails get fire=click
                    unconditionally on HIGH ADX (redirect type decides, see hsLinkSegments). AV picks
                    between its two modes here (owner ask 30.09): Purchase on the AV site pixel (the
                    default) or link clicks with no pixel. */}
                {avMode ? (
                  <Field label="Optimization" className="col-span-6 md:col-span-4" hint={conversions ? `Purchase on ${avPixelName(c.pixel || AV_PIXEL.id)}` : "Traffic — no pixel"}>
                    <Select
                      value={conversions ? "conversions" : "clicks"}
                      onChange={(e) => patch({ ...avDelivery(e.target.value, c.pixel) })}
                      options={AV_OPTIMIZATIONS}
                    />
                  </Field>
                ) : vcMode ? (
                  // The pick is the card's MODE (lib/vc-link VcMode): Purchase on the VC pixel, Lead on the S-1 nik
                  // pixel (05.11) or link clicks — the patch writes objective / optimization / pixel / event at once.
                  <Field
                    label="Optimization"
                    className="col-span-6 md:col-span-4"
                    hint={
                      kind === "roas"
                        ? "pinned by min ROAS"
                        : !conversions
                          ? "Traffic — no pixel"
                          : `${vcLead ? "Lead" : "Purchase"} on the ${vcPixelName(vcDeliv?.pixel ?? "")}`
                    }
                    error={
                      vcFires === "LEAD"
                        ? `this quiz's VC Tracking fires Lead into the ${VC_LEAD_PIXEL.name} — pick Lead (${VC_LEAD_PIXEL.name})${kind === "roas" ? "; min ROAS always optimizes Purchase value" : ""}`
                        : vcFires === "PURCHASE"
                          ? `this quiz's VC Tracking fires Purchase into the ${VC_PIXEL.name} — pick Purchase (${VC_PIXEL.name})`
                          : undefined
                    }
                  >
                    <Select
                      value={kind === "roas" ? "conversions" : vcModeOf(c)}
                      onChange={(e) => patch({ ...vcDelivery(e.target.value, c.bidStrategy) })}
                      options={VC_OPTIMIZATIONS}
                      disabled={kind === "roas"}
                    />
                  </Field>
                ) : !hsMode ? (
                  <Field
                    label="Optimization"
                    className={aifMode ? "col-span-6" : "col-span-6 md:col-span-3"}
                    hint={
                      kind === "roas"
                        ? "pinned by min ROAS"
                        : conversions
                          ? aifMode
                            ? "Purchase on the AIF pixel"
                            : "link gets &fire=click"
                          : undefined
                    }
                  >
                    <Select
                      value={kind === "roas" ? "conversions" : c.optimization}
                      onChange={(e) =>
                        patch({ optimization: e.target.value as Campaign["optimization"] })
                      }
                      options={OPTIMIZATIONS}
                      disabled={kind === "roas"}
                    />
                  </Field>
                ) : null}
                <Field
                  label="Bid strategy"
                  className={avMode || vcMode ? "col-span-6 md:col-span-4" : hsMode ? "col-span-6 md:col-span-4" : aifMode ? "col-span-6" : "col-span-6 md:col-span-3"}
                >
                  <Select
                    value={c.bidStrategy}
                    onChange={(e) => {
                      const bidStrategy = e.target.value;
                      // Owner rule 2026-09-11: a min-ROAS launch defaults to $50/day — an untouched
                      // default budget follows the strategy (back to $7 when leaving ROAS); a
                      // budget the buyer typed stays.
                      const budget = budgetOnStrategyChange(c.bidStrategy, bidStrategy, c.budget, LAUNCH_DEFAULT_BUDGET);
                      // Min-ROAS optimizes purchase value — the event pins to Purchase, the
                      // optimization pins to conversions (MO's link keeps &fire=click), and the
                      // pixel pins to the rail's value pixel (MO → VD-C1-HS-1, AIF →
                      // VD-C1-HS-11 — the VO-eligible ones).
                      if (bidKind(bidStrategy) === "roas") {
                        patch({
                          bidStrategy,
                          budget,
                          conversionEvent: "PURCHASE",
                          optimization: "conversions",
                          ...(partner.accountsFromToken ? { pixel: roasPin.id } : {}),
                        });
                      } else {
                        // Leaving min-ROAS unlocks the pixel back to the partner default (bid
                        // launches keep the choice): MO → preferred/first, AIF → the value
                        // pixel (the only offerable one).
                        patch({
                          bidStrategy,
                          budget,
                          ...(kind === "roas" && partner.accountsFromToken
                            ? {
                                pixel: vcMode
                                  ? vcDelivery(c.optimization, bidStrategy).pixel
                                  : aifMode
                                  ? (aifPixelPick?.id ?? "")
                                  : defaultPixelFor(adAccounts ?? null, c.account, partner.preferredPixel),
                              }
                            : {}),
                        });
                      }
                    }}
                    // AV refuses min-ROAS (no conversion signal without a pixel) — never offer it.
                    options={avMode ? BID_STRATEGIES.filter((s) => s.value !== "LOWEST_COST_WITH_MIN_ROAS") : BID_STRATEGIES}
                  />
                </Field>
                {!aifMode && !avMode && !vcMode ? (
                  <Field
                    label="Conversion event"
                    className={hsMode ? "col-span-6 md:col-span-4" : "col-span-6 md:col-span-3"}
                    hint={kind === "roas" ? "pinned by min ROAS" : undefined}
                  >
                    <Select
                      value={kind === "roas" ? "PURCHASE" : c.conversionEvent}
                      onChange={(e) => patch({ conversionEvent: e.target.value })}
                      options={conversionEventsFor(c.objective)}
                      disabled={kind === "roas"}
                    />
                  </Field>
                ) : null}
                <Field
                  label="Daily budget"
                  className="col-span-6"
                  hint={hsMode && hsCurrency ? `in ${hsCurrency} (account currency)` : undefined}
                >
                  <MoneyInput
                    value={c.budget}
                    onChange={(e) => patch({ budget: limitMoney(e.target.value, 10000) })}
                    placeholder={kind === "roas" ? ROAS_DEFAULT_BUDGET : LAUNCH_DEFAULT_BUDGET}
                    maxLength={8}
                  />
                </Field>
                <Field
                  label={kind === "roas" ? "ROAS goal *" : bidCapEnabled ? "Bid cap *" : "Bid cap"}
                  className="col-span-6"
                  hint={
                    kind === "roas"
                      ? // Live echo of normalizeRoasGoal: a percent/×10 entry shows the goal it
                        // will actually set, a clean decimal shows the semantics reminder.
                        roasEntered > 0 && roasGoal != null && roasGoal !== roasEntered
                        ? `sets goal ${String(roasGoal).replace(".", ",")} — % form auto-converted`
                        : "decimal: 0,30 = 30%"
                      : bidCapEnabled
                        ? "Digits fill cents — 50 → 0,50"
                        : "Lowest cost bids automatically"
                  }
                  error={
                    bidAmountMissing(c)
                      ? "Required for this bid strategy"
                      : kind === "roas" && roasEntered > 0 && roasGoal == null
                        ? "10–20 is ambiguous — type the decimal goal (0,30 = 30%)"
                        : undefined
                  }
                >
                  <MoneyInput
                    value={c.bidCap}
                    onChange={(e) =>
                      patch({ bidCap: limitMoneyCents(e.target.value, kind === "roas" ? 100 : 1000) })
                    }
                    placeholder={kind === "roas" ? "0,30" : "0,50"}
                    disabled={!bidCapEnabled}
                    maxLength={7}
                  />
                </Field>
              </div>
            </section>

            {/* creative */}
            <section className="flex flex-col gap-3">
              <SectionLabel icon={<MegaphoneIcon className="h-3.5 w-3.5" />}>Creative</SectionLabel>
              <div className="grid grid-cols-12 gap-3">
                <div className="col-span-12 flex flex-col gap-3 lg:col-span-7">
                  <Field label="Title">
                    <TextArea
                      value={c.title}
                      onChange={(e) => patch({ title: e.target.value })}
                      maxLength={255}
                      placeholder="Ad title"
                      className="min-h-[56px]"
                      rows={2}
                    />
                  </Field>
                  <Field label="Copy">
                    <TextArea
                      value={c.copy}
                      onChange={(e) => patch({ copy: e.target.value })}
                      maxLength={2000}
                      placeholder="Primary text"
                      rows={3}
                    />
                  </Field>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="CTA">
                      <Select
                        value={c.cta}
                        onChange={(e) => patch({ cta: e.target.value })}
                        options={CTAS}
                      />
                    </Field>
                    {/* Redirect type is an HS concept only (drives the LION tail/link — see
                        hsLinkSegments); MO/AIF links ignore it entirely, so the field renders
                        nowhere else (owner ask 09-01 — it used to show on MO doing nothing). */}
                    {hsMode ? (
                      <Field label="Redirect type">
                        <Select
                          value={c.redirectType}
                          onChange={(e) => patch({ redirectType: e.target.value })}
                          options={REDIRECT_TYPES}
                        />
                      </Field>
                    ) : null}
                  </div>
                  {/* Conversion source — the partner's own field, right under Redirect type as in
                      their forms; labels letter for letter. "New - Ditus" puts px_src=1 on the
                      link and the NEW-…-SRC marker into the fixed name part, both shown live. */}
                  {hsMode ? (
                    <Field
                      label="Conversion source"
                      error={
                        !hsOnNewSource && linkHasPxSrc(c.link)
                          ? `The link carries ${HS_PX_SRC.split("=")[0]} — that is New - Ditus: pick it here, or remove it from the link`
                          : undefined
                      }
                      hint={
                        hsSourceLocked ??
                        (hsOnNewSource
                          ? `${HS_PX_SRC} on the link + ${hsSourceMark(c.bidStrategy)} in the name — as the partner's launcher writes them`
                          : undefined)
                      }
                    >
                      <Select
                        value={hsSourceLocked ? "default" : hsConversionSourceOf(c.conversionSource)}
                        onChange={(e) => patch({ conversionSource: hsConversionSourceOf(e.target.value) })}
                        options={[...HS_CONVERSION_SOURCES]}
                        disabled={Boolean(hsSourceLocked)}
                      />
                    </Field>
                  ) : null}
                  {partner.usesGcm ? (
                    <>
                      <Field label="Landing">
                        <SearchSelect
                          value={c.landing}
                          onChange={(v) => patch({ landing: v })}
                          options={landingOptions}
                          placeholder="Search landing"
                          emptyHint="No landings match"
                          facets
                        />
                      </Field>
                      <Field label="Destination link">
                        <div className="overflow-hidden rounded-lg border border-line bg-surface2/50">
                          {c.landing ? (
                            <>
                              <div className="max-h-24 select-all overflow-y-auto break-all px-3 py-2 font-mono text-[11px] leading-relaxed">
                                {landingUrlSegments(partner, c.landing, c.gcm || "…", conversions, c.pixel).map(
                                  (seg, i) => (
                                    <span key={i} className={LINK_ROLE_CLASS[seg.role]}>
                                      {seg.text}
                                    </span>
                                  ),
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-2 border-t border-line bg-surface/50 px-2 py-1.5">
                                <span className="select-none font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                                  Tracking link
                                </span>
                                <CopyLinkButton
                                  copied={copied}
                                  disabled={!linkCopyable}
                                  title="Waiting for a gcm code…"
                                  onClick={copyLink}
                                />
                              </div>
                            </>
                          ) : (
                            <div className="px-3 py-2 font-mono text-[11px] text-faint">
                              Select a landing to build the link
                            </div>
                          )}
                        </div>
                      </Field>
                    </>
                  ) : aifMode ? (
                    <Field
                      label="Destination article"
                      hint="the partner's standard articles — RW links carry the bare slug; QUIZ-tagged articles launch on the Quiz Flow account (swiftsearch.co, clientId 52149)"
                    >
                      <div>
                        <SearchSelect
                          value={c.landing}
                          onChange={(v) => patch({ landing: v })}
                          options={landingOptions}
                          placeholder="Search article"
                          emptyHint="No articles match"
                          facets
                        />
                        {/* RW-link preview — the EXACT link the launch will send (same segments
                            the server joins); brand slot fills once the registry hands a code. */}
                        {c.landing ? (
                          <div className="mt-2 overflow-hidden rounded-lg border border-line bg-surface2/50">
                            <div className="max-h-24 select-all overflow-y-auto break-all px-3 py-2 font-mono text-[11px] leading-relaxed">
                              {landingUrlSegments(partner, c.landing, c.gcm || "…", conversions).map((seg, i) => (
                                <span key={i} className={LINK_ROLE_CLASS[seg.role]}>
                                  {seg.text}
                                </span>
                              ))}
                            </div>
                            <div className="flex items-center justify-between gap-2 border-t border-line bg-surface/50 px-2 py-1.5">
                              <span className="select-none font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                                {aifFlowOf(partner.landings, c.landing) === "quiz" ? "Quiz Flow link" : "RW link"}
                              </span>
                              <CopyLinkButton
                                copied={copied}
                                disabled={!linkCopyable}
                                title="Waiting for a brand…"
                                onClick={copyLink}
                              />
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </Field>
                  ) : vcMode ? (
                    <Field
                      label="VC landingpage (Content Arb)"
                      hint={
                        vcReady?.event === "LEAD"
                          ? "this landingpage's VC Tracking fires Lead into the S-1 nik pixel 2126539511577664 — optimize the Lead event on it, not Purchase"
                          : "pick a ready quiz or paste a Content Arb link from VC → Content Arb → Landingpages"
                      }
                      error={c.landing.trim() && vcDest && !vcDest.ok ? vcDest.error.replace(/^[a-z_]+ — /, "") : undefined}
                    >
                      <div>
                        <div className="mb-2">
                          <SearchSelect
                            value={vcReady ? vcReady.url : ""}
                            onChange={(v) => {
                              // The landingpage's VC Tracking decides the event (05.11): a Lead quiz puts the card in
                              // the Lead mode, a Purchase one back on Purchase — unless the card optimizes link clicks
                              // (no pixel event) or min-ROAS (Purchase value by definition; the mismatch is then named).
                              const ready = VC_READY_LINKS.find((l) => l.url === v);
                              const follows = ready && vcModeOf(c) !== "clicks" && kind !== "roas";
                              patch({ landing: v, ...(follows ? vcDelivery(vcReadyMode(ready.event), c.bidStrategy) : {}) });
                            }}
                            options={VC_READY_OPTIONS}
                            placeholder="Pick a ready VC quiz — Dating / Money / Cars …"
                            emptyHint="No ready VC landingpages match"
                            ariaLabel="Ready VC landingpage"
                            facets
                            tagQuery
                          />
                        </div>
                        <TextInput
                          value={c.landing}
                          onChange={(e) => patch({ landing: e.target.value.trim() })}
                          maxLength={2000}
                          placeholder="https://www.qualitydays.com/coa/<quiz>-<id>/"
                          className="font-mono text-[12px]"
                        />
                        {/* VC link preview — the landingpage link the ad lands on (vcLinkSegments): as
                            VC prints it, its landingpage id highlighted. The ad itself points at the
                            DE Postback tracking link the launch makes for it (lib/vc-pb), which
                            redirects here with click_id — the revenue comes back per campaign. */}
                        {vcDest?.ok ? (
                          <div className="mt-2 overflow-hidden rounded-lg border border-line bg-surface2/50">
                            <div className="max-h-24 select-all overflow-y-auto break-all px-3 py-2 font-mono text-[11px] leading-relaxed">
                              {vcLinkSegments(c.landing).map((seg, i) => (
                                <span key={i} className={LINK_ROLE_CLASS[seg.role]}>
                                  {seg.text}
                                </span>
                              ))}
                            </div>
                            <p className="border-t border-line px-3 py-1.5 text-[11px] leading-snug text-dim">
                              The ad points at a <span className="text-ink">DE Postback tracking link</span> made at launch
                              (trackwow3.xyz/r/…?campaign_id=&#123;&#123;campaign.id&#125;&#125;…) — it redirects here with a
                              click_id, so the revenue comes back per campaign, ad set and ad.
                            </p>
                            <div className="flex items-center justify-between gap-2 border-t border-line bg-surface/50 px-2 py-1.5">
                              <span className="select-none font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                                VC link · LP {vcDest.lpId}
                              </span>
                              <CopyLinkButton copied={copied} disabled={!linkCopyable} title="Paste a VC link first" onClick={copyLink} />
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </Field>
                  ) : avMode ? (
                    <Field
                      label="Destination"
                      hint="an article of an AV site, a Redirect path, or an AI chat — the ad points here; the tracking tail is ours"
                    >
                      <div>
                        <AvDestinationField
                          value={c.landing}
                          onChange={(v) => patch({ landing: v })}
                          destinations={avDestinations}
                        />
                        {/* AV link preview — the EXACT link the launch sends (avLinkSegments); the
                            key slot fills once the registry hands an AV key. No pixel, no fire. */}
                        {c.landing ? (
                          <div className="mt-2 overflow-hidden rounded-lg border border-line bg-surface2/50">
                            <div className="max-h-24 select-all overflow-y-auto break-all px-3 py-2 font-mono text-[11px] leading-relaxed">
                              {landingUrlSegments(partner, c.landing, c.gcm || "…", false).map((seg, i) => (
                                <span key={i} className={LINK_ROLE_CLASS[seg.role]}>
                                  {seg.text}
                                </span>
                              ))}
                            </div>
                            <div className="flex items-center justify-between gap-2 border-t border-line bg-surface/50 px-2 py-1.5">
                              <span className="select-none font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                                AV link · {avKind}
                              </span>
                              <CopyLinkButton
                                copied={copied}
                                disabled={!linkCopyable}
                                title="Waiting for an AV key…"
                                onClick={copyLink}
                              />
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </Field>
                  ) : (
                    <Field
                      label="Destination link"
                      hint={
                        hsMode
                          ? readyOptions.length
                            ? "pick a ready landing or paste a bare one — tracking + the picked pixel are appended"
                            : "paste the bare landing — tracking + the picked pixel are appended"
                          : undefined
                      }
                      error={hsMode && c.link.trim() !== "" && !isHttpUrl(c.link) ? "Must be an http(s) URL" : undefined}
                    >
                      <div>
                        {readyOptions.length ? (
                          <div className="mb-2">
                            <SearchSelect
                              value={readyLink && !readyMismatch ? readyLink.url : ""}
                              onChange={(v) => patch({ link: v })}
                              options={readyOptions}
                              placeholder="Ready landing — Cars / MKD / Clothes"
                              emptyHint="No ready landings match"
                              ariaLabel="Ready landing"
                              facets
                              tagQuery
                            />
                          </div>
                        ) : null}
                        <TextInput
                          value={c.link}
                          onChange={(e) => patch({ link: e.target.value })}
                          maxLength={2000}
                          placeholder="https://…"
                          className="font-mono text-[12px]"
                        />
                        {readyMismatch ? (
                          <p className="mt-1.5 text-[11px] leading-snug text-warn">
                            This is a {readyMismatch.redirectType} landing — the card&apos;s redirect type is{" "}
                            {REDIRECT_TYPES.find((t) => t.value === c.redirectType)?.label ?? c.redirectType}.{" "}
                            {readyOptions.length ? "Pick this type's landing from the list, or switch the type back." : "Switch the type back, or paste the link this type needs."}
                          </p>
                        ) : null}
                        {/* HS link builder preview — the EXACT link the launch will send (same
                            segments the payload joins); pixel slot mirrors the Pixel field live. */}
                        {hsMode && isHttpUrl(c.link) ? (
                          <div className="mt-2 overflow-hidden rounded-lg border border-line bg-surface2/50">
                            <div className="max-h-24 select-all overflow-y-auto break-all px-3 py-2 font-mono text-[11px] leading-relaxed">
                              {hsLinkSegments(c.link, c.pixel || "…", hs?.acr ?? "", c, hsRail).map((seg, i) => (
                                <span key={i} className={LINK_ROLE_CLASS[seg.role]}>
                                  {seg.text}
                                </span>
                              ))}
                            </div>
                            <div className="flex items-center justify-between gap-2 border-t border-line bg-surface/50 px-2 py-1.5">
                              <span className="select-none font-mono text-[10px] uppercase tracking-[0.14em] text-faint">
                                Final launch link
                              </span>
                              <CopyLinkButton
                                copied={copied}
                                disabled={!linkCopyable}
                                title="Pick a pixel first"
                                onClick={copyLink}
                              />
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </Field>
                  )}
                  {!hsMode ? (
                    <Field label="Headline">
                      <TextInput
                        value={c.headline}
                        onChange={(e) => patch({ headline: e.target.value })}
                        maxLength={255}
                        placeholder="Headline"
                      />
                    </Field>
                  ) : null}
                </div>

                <Field
                  label="Creatives"
                  className="col-span-12 lg:col-span-5"
                  hint={hsMode && TEAM.hsCreativesNote ? "one ad per creative (LION)" : undefined}
                >
                  <div className="flex flex-col gap-2">
                    <Dropzone
                      files={c.files}
                      onChange={(files) => patch({ files })}
                      maxFiles={partner.maxCreatives}
                      covers={coversEnabled}
                    />
                    {hsMode ? <AddByUrl onAdd={(item) => patch({ files: [...c.files, item] })} /> : null}
                    {onApplyFilesToAll && c.files.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => onApplyFilesToAll(c.files)}
                        className={
                          "flex items-center justify-center gap-1.5 rounded-lg border border-line bg-surface2/50 py-1.5 " +
                          "text-[11.5px] font-medium text-dim transition-colors hover:border-accent/40 hover:bg-accent/5 " +
                          "hover:text-[#9db8ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                        }
                      >
                        <CopyIcon className="h-3.5 w-3.5" />
                        Apply creative to all cards
                      </button>
                    ) : null}
                  </div>
                </Field>
              </div>
            </section>

            {/* targeting */}
            <section className="flex flex-col gap-3">
              <SectionLabel icon={<GlobeIcon className="h-3.5 w-3.5" />}>Targeting</SectionLabel>
              <div className="grid grid-cols-12 gap-3">
                <Field label="Geo" className="col-span-12 xl:col-span-6">
                  <MultiSelect
                    values={c.countries}
                    onChange={(countries) => patch({ countries })}
                    options={COUNTRIES.map((x) => ({ value: x.code, label: x.name }))}
                    presets={COUNTRY_PRESETS}
                    exclusiveValues={["WW"]}
                    chipMode="code"
                    placeholder="Search country"
                  />
                </Field>
                <Field
                  label="Languages"
                  className="col-span-12 xl:col-span-6"
                  hint={
                    hsMode
                      ? !c.profile
                        ? "pick a profile first"
                        : hsData
                          ? "FB locales from the profile · empty = all"
                          : "loading locales…"
                      : undefined
                  }
                >
                  <MultiSelect
                    values={c.locales}
                    onChange={(locales) => patch({ locales })}
                    options={
                      hsMode
                        ? (hsData?.locales ?? []).map((l) => ({ value: l.id, label: l.name }))
                        : LOCALES.map((l) => ({ value: l, label: l }))
                    }
                    placeholder="Search language"
                  />
                </Field>
                {toolLaunch || (c.cities?.length ?? 0) > 0 ? (
                  // City targeting (owner ask 18.11) — TOOL only. Shown on the TOOL rail, or on another
                  // rail while the card still carries cities (so the buyer sees why it is held and can
                  // clear them). A country with a picked city runs on its cities; the rest stay whole.
                  <>
                    <Field
                      label="Cities"
                      className="col-span-12 xl:col-span-9"
                      hint={(c.cities?.length ?? 0) > 0 ? "their countries run on these cities only" : "TOOL · empty = whole countries"}
                      error={!toolLaunch ? "TOOL only — switch the rail to TOOL or remove the cities" : undefined}
                    >
                      <CityPicker
                        values={c.cities ?? []}
                        onChange={(cities) => patch({ cities })}
                        countries={c.countries}
                        disabledReason={
                          c.countries.length === 0
                            ? "Pick a country in Geo first"
                            : c.countries.includes("WW")
                              ? "World can't mix with cities — pick countries"
                              : null
                        }
                      />
                    </Field>
                    <Field label="City radius" className="col-span-12 xl:col-span-3">
                      <Select
                        value={c.cityRadius || DEFAULT_CITY_RADIUS}
                        onChange={(e) => patch({ cityRadius: e.target.value })}
                        options={CITY_RADII as { value: string; label: string }[]}
                      />
                    </Field>
                  </>
                ) : null}
                <Field label="Category" className="col-span-6 xl:col-span-3">
                  <Select
                    value={c.category}
                    onChange={(e) => patch({ category: e.target.value })}
                    options={CATEGORIES}
                  />
                </Field>
                <Field label="Placement" className="col-span-6 xl:col-span-3">
                  <Select
                    value={c.placement}
                    onChange={(e) => patch({ placement: e.target.value })}
                    options={PLACEMENTS}
                  />
                </Field>
                {avMode ? (
                  // Which Meta platforms the AV launch runs on (owner ask 30.09) — Facebook unless
                  // picked otherwise; a card with no pick shows the default the server applies.
                  <Field label="Platforms" className="col-span-6 xl:col-span-3">
                    <Select
                      value={c.platforms || DEFAULT_PLATFORM_CHOICE}
                      onChange={(e) => patch({ platforms: e.target.value })}
                      options={PLATFORM_CHOICES}
                    />
                  </Field>
                ) : null}
                <Field label="Age" className="col-span-6 xl:col-span-3">
                  <Select
                    value={c.ageMin}
                    onChange={(e) => patch({ ageMin: e.target.value })}
                    options={AGES}
                  />
                </Field>
                <Field label="User OS" className="col-span-6 xl:col-span-3">
                  <Select
                    value={c.userOs}
                    onChange={(e) => patch({ userOs: e.target.value })}
                    options={OS_OPTIONS}
                  />
                </Field>
              </div>
            </section>
          </div>
        </div>
      </div>
    </article>
  );
}

export const CampaignCard = memo(CampaignCardBase);
