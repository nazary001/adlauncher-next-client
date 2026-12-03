import type { ComponentType, SVGProps } from "react";
import { AvFlag, BrazilFlag, IndiaFlag, UsaFlag, VcFlag } from "@/components/icons";
import type { Campaign } from "./types";
import { AIF_POOL_MAX, aifBrandCode, GCM_POOL_MAX, gcmCode } from "./pool-codes";
import { bidKind } from "./types";
import { type AifFlow, AIF_RW_BASE, aifFlowOf, aifLinkSegments } from "./aif-link";
import { AV_KEY_POOL_MAX, avKeyCode, avLinkSegments } from "./av-link";
import { avLockPatch } from "./av-delivery";
import { VC_PIXEL, vcDestination, vcLinkSegments, vcLockPatch, vcReadyEventMismatch } from "./vc-link";
import { TEAM } from "./team.ts";

export type Bound = { id: string; name: string };

export type PartnerId = "br" | "in" | "us" | "av" | "vc";

export type Landing = {
  slug: string;
  title: string;
  lang: "EN" | "ES" | "AR";
  /** Niche section the landing picker groups under (Cars / Loans / MK Digital / …). */
  niche: string;
  /** AIF only: which Airfind account + page shape the article launches on (lib/aif-link) — the
   *  Quiz Flow articles live on another domain under another clientId. Unset = RW. */
  flow?: AifFlow;
};

export type PartnerConfig = {
  id: PartnerId;
  label: string;
  Flag: ComponentType<SVGProps<SVGSVGElement>>;
  /** Indians (MagicAds/MagicBid) monetize by gcm marker → show landing + gcm block. */
  usesGcm: boolean;
  /** LION anti-detect profiles (Brazilians). Indians launch straight via Graph API — no profile. */
  usesProfile: boolean;
  /** Hardcoded naming tier — when set, new campaigns get a fixed prefix "[DD.MM] - (tier) - ". */
  nameTier?: string;
  /** Base for the destination link; slug is appended as `${base}/${slug}?gcm=NN`. */
  landingBase: string;
  landings: Landing[];
  /** Label + catalog for the page-binding field. Indians call these "fanky" (fanpages). */
  pageLabel: string;
  pagePlaceholder: string;
  /** Static fanpage catalog (LION partners). Empty when fanpages come from the token instead. */
  fanpages: string[];
  /** Fanpages are the launch token's own assigned pages (GET /api/fanpages) — the buyer PICKS one
   *  per campaign/clone (stored as the page ID in `Campaign.page` / `CloneEdit.pageId`), and the
   *  server validates the id against the same token list. Indians since the system-user token. */
  fanpagesFromToken?: boolean;
  /** Ad accounts are the launch token's own ACTIVE accounts (GET /api/adaccounts) — the buyer
   *  PICKS one per campaign (`Campaign.account` stores the account_id digits); the pixel field
   *  offers that account's own pixels. Server-validated against the same token data. */
  accountsFromToken?: boolean;
  /** Prefill for token-account partners: the account new cards default to (when still on the
   *  token) and the pixel auto-picked when the chosen account carries it. */
  defaultAccount?: Bound;
  preferredPixel?: Bound;
  /** redirectType a fresh card is born with (overrides makeCampaign's global default). */
  defaultRedirect?: string;
  /** When set, the flow is pinned to a single account/pixel — fields render locked. */
  lockedAccount?: Bound;
  lockedPixel?: Bound;
  /** Caption under the launch button naming the submit channel. Indians go straight through
   *  the Graph API; LION (anti-detect profiles) is a Brazilians/Americans concept. */
  launchNote: string;
  /** Launches submit to the LION create weapon (HS): profile/account/page/pixel cascade comes
   *  from LION, the name follows LION's validated format, creatives are public URLs (one ad per
   *  URL) and an independent HS task manager tracks the LION-side creation. */
  lionLaunch?: boolean;
  /** Airfind Rewarded Web (AIF): MO-style direct Graph launch on the AIF token, but the ad link
   *  is the partner's RW page (destination = a free-typed article slug) carrying a brand marker
   *  from the test01..test700 pool (the revenue key — one brand per campaign, own registry).
   *  Conversions arrive via the postback→CAPI forwarder, which routes each Purchase into the
   *  pixel named by the link's echoed &pixel= param (default: the legacy postback pixel for
   *  old links); the launch pixel is the buyer's PICK from the cabinet's OFFERABLE list
   *  (aifOfferablePixels — retired pixels excluded; empty pick auto-defaults via pickAifPixel)
   *  + Purchase. Min-ROAS pins the rail's value pixel AIF_VALUE_PIXEL (VD-C1-HS-11). */
  aifLaunch?: boolean;
  /** ActiveView (AV, lib/av-*): a direct Graph launch on AV's OWN token (slots av.launch/av.clone,
   *  no env default) onto an AV destination — an article of an AV site or an AV Redirect path, kept
   *  as a bare URL in Campaign.landing — with an AV key (av001…, the AIF-brand twin, only the range
   *  registered in AV's "UTM Campaign Values" is launchable) in utm_campaign. The page's pixel is
   *  fired by AV's own site script (AV_PIXEL): delivery is Purchase on it (default) or Traffic / link
   *  clicks with no pixel — the optimization picks, avDelivery maps (applyPartnerLocks + the route). */
  avLaunch?: boolean;
  /** ValueClick (VC, lib/vc-*): a direct Graph launch on VC's OWN token (slots vc.launch/vc.clone, no
   *  env default) or through TOOL onto a VC CONTENT-ARB landingpage — a ready one (VC_READY_LINKS) or
   *  the link the buyer copies from VC's dashboard (…qualitydays.com/coa/<quiz>-<id>/), kept in
   *  Campaign.landing and launched as is. VC fires Purchase (with value) — or, on a Lead landingpage,
   *  Lead — into the landingpage's pixel through the Conversions API, so delivery is the card's MODE:
   *  Purchase on VC_PIXEL (default, min-ROAS allowed), Lead on VC_LEAD_PIXEL (05.11) or Traffic / link
   *  clicks with no pixel (vcDelivery, applyPartnerLocks + the route). The fixed name prefix carries the
   *  landingpage's title (pinVcNamePrefix, 05.11). No marker pool. */
  vcLaunch?: boolean;
  /** Not built out yet → the switcher renders this partner disabled ("in development"). */
  inDevelopment?: boolean;
  /** Not one of THIS team's partners (lib/team) → the switcher does not render it at all. Such a
   *  partner is `inDevelopment` too, so nothing can land on it (sanitizePartnerId) and its task
   *  drawer stays dormant. */
  hidden?: boolean;
  /** Meta's per-Page ad-limit tier for the bound fanpage. The Graph API returns the live
   *  "ads running or in review" count but not this ceiling, so it's configured. Default = 250. */
  pageAdLimit?: number;
  /** Max creatives per campaign card. Indians = 1 (one video per ad). Undefined = unlimited. */
  maxCreatives?: number;
};

// MK Learn guides = the landings paid traffic is sent to. Slug → /guides/<slug>.
// Funnel domain is the MagicAds-monetized host (ads.js lives there), not the SEO host.
// Ordered by niche — the picker emits a section header whenever `niche` changes.
const MKLEARN_LANDINGS: Landing[] = [
  { slug: "auto-financing-explained", title: "Auto Financing Explained", lang: "EN", niche: "Cars" },
  { slug: "auto-loans-2026", title: "Auto Loans 2026 – Rates & How to Apply", lang: "EN", niche: "Cars" },
  { slug: "financiamiento-de-auto", title: "Financiamiento de auto", lang: "ES", niche: "Cars" },
  { slug: "prestamos-de-auto-2026", title: "Préstamos de auto 2026 – tasas y cómo solicitar", lang: "ES", niche: "Cars" },
  { slug: "personal-loans", title: "Personal Loans Explained", lang: "EN", niche: "Loans" },
  { slug: "personal-lending-and-investment", title: "Personal Lending & Investment", lang: "EN", niche: "Loans" },
  { slug: "digital-marketing-skills-course", title: "Digital Marketing Skills Course", lang: "EN", niche: "MK Digital" },
  { slug: "digital-marketing-jobs-2026", title: "Digital Marketing Jobs 2026 – Salary & How to Apply", lang: "EN", niche: "MK Digital" },
  { slug: "curso-marketing-digital", title: "Curso de Marketing Digital", lang: "ES", niche: "MK Digital" },
  { slug: "empleos-marketing-digital-2026", title: "Empleos de marketing digital 2026 – salario y cómo postular", lang: "ES", niche: "MK Digital" },
  { slug: "affiliate-marketing-basics-course", title: "Affiliate Marketing Basics", lang: "EN", niche: "MK Digital" },
  { slug: "ai-marketing-tools-course", title: "AI Marketing Tools Course", lang: "EN", niche: "MK Digital" },
  { slug: "copywriting-content-marketing-course", title: "Copywriting & Content Marketing", lang: "EN", niche: "MK Digital" },
  { slug: "ecommerce-marketing-course", title: "E-commerce Marketing Course", lang: "EN", niche: "MK Digital" },
  { slug: "email-marketing-mastery-course", title: "Email Marketing Mastery", lang: "EN", niche: "MK Digital" },
  { slug: "freelance-digital-marketing-career", title: "Freelance Digital Marketing Career", lang: "EN", niche: "MK Digital" },
  { slug: "marketing-analytics-course", title: "Marketing Analytics Course", lang: "EN", niche: "MK Digital" },
  { slug: "paid-search-advertising-course", title: "Paid Search Advertising Course", lang: "EN", niche: "MK Digital" },
  { slug: "seo-fundamentals-course", title: "SEO Fundamentals Course", lang: "EN", niche: "MK Digital" },
  { slug: "social-media-marketing-course", title: "Social Media Marketing Course", lang: "EN", niche: "MK Digital" },
  { slug: "high-paying-jobs-short-training", title: "High-Paying Jobs, Short Training", lang: "EN", niche: "Jobs" },
  { slug: "profesiones-bien-pagadas-en-semanas", title: "Profesiones bien pagadas en semanas", lang: "ES", niche: "Jobs" },
  { slug: "jobs-30-an-hour-no-degree", title: "Jobs $30+/Hour, No Degree", lang: "EN", niche: "Jobs" },
  { slug: "empleos-30-por-hora-sin-titulo", title: "Empleos $30+/hora sin título", lang: "ES", niche: "Jobs" },
  { slug: "fastest-growing-job-in-america", title: "Fastest-Growing Job in America", lang: "EN", niche: "Jobs" },
  { slug: "profesion-que-mas-crece-en-eeuu", title: "Profesión que más crece en EE. UU.", lang: "ES", niche: "Jobs" },
  { slug: "jobs-employers-cant-fill", title: "Jobs Employers Can't Fill", lang: "EN", niche: "Jobs" },
  { slug: "empleos-que-no-logran-cubrir", title: "Empleos que no logran cubrir", lang: "ES", niche: "Jobs" },
  { slug: "no-degree-jobs-hiring-fastest", title: "No-Degree Jobs Hiring Fastest", lang: "EN", niche: "Jobs" },
  { slug: "empleos-sin-diploma-que-mas-contratan", title: "Empleos sin diploma que más contratan", lang: "ES", niche: "Jobs" },
  { slug: "packing-jobs-in-dubai", title: "Packing Jobs in Dubai", lang: "EN", niche: "Jobs" },
  { slug: "packing-jobs-in-dubai-ar", title: "وظائف التغليف في دبي", lang: "AR", niche: "Jobs" },
  { slug: "warehouse-jobs-in-the-uae", title: "Warehouse Jobs in the UAE", lang: "EN", niche: "Jobs" },
  { slug: "warehouse-jobs-in-the-uae-ar", title: "وظائف المستودعات في الإمارات", lang: "AR", niche: "Jobs" },
  { slug: "hotel-jobs-in-dubai", title: "Hotel Jobs in Dubai", lang: "EN", niche: "Jobs" },
  { slug: "hotel-jobs-in-dubai-ar", title: "وظائف الفنادق في دبي", lang: "AR", niche: "Jobs" },
  { slug: "cleaning-jobs-in-the-uae", title: "Cleaning Jobs in the UAE", lang: "EN", niche: "Jobs" },
  { slug: "cleaning-jobs-in-the-uae-ar", title: "وظائف التنظيف في الإمارات", lang: "AR", niche: "Jobs" },
  // Swiss farm-work series (09.10) — the competitor's content-arb article layout 1:1: banners in
  // the text, anchor, side rails, interstitial; numbered buttons (rewarded first) chain the four.
  { slug: "farm-worker-jobs-switzerland", title: "Farm Worker Jobs in Switzerland (arb series, hub)", lang: "EN", niche: "Jobs" },
  { slug: "swiss-work-permit-non-eu-farm-workers", title: "Swiss Work Permits for Non-EU Farm Workers (arb series)", lang: "EN", niche: "Jobs" },
  { slug: "swiss-farm-jobs-with-accommodation", title: "Swiss Farm Jobs With Accommodation (arb series)", lang: "EN", niche: "Jobs" },
  { slug: "swiss-farm-worker-pay-experience", title: "Swiss Farm Worker Pay by Experience (arb series)", lang: "EN", niche: "Jobs" },
  { slug: "paying-twice-for-netflix", title: "Paying Twice for Netflix", lang: "EN", niche: "Streaming" },
  { slug: "retiree-health-coverage", title: "Retiree Health Coverage", lang: "EN", niche: "Health" },
  { slug: "nighttime-habit-ruining-your-sleep", title: "Nighttime Habit Ruining Your Sleep", lang: "EN", niche: "Health" },
  { slug: "doctors-recommend-this-before-its-too-late", title: "Doctors Recommend Before It's Too Late", lang: "EN", niche: "Health" },
  { slug: "habito-nocturno-arruina-tu-sueno", title: "Hábito nocturno que arruina tu sueño", lang: "ES", niche: "Health" },
  { slug: "medicos-recomiendan-antes-de-que-sea-tarde", title: "Médicos recomiendan antes de que sea tarde", lang: "ES", niche: "Health" },
  { slug: "free-12-week-weight-loss-plan", title: "Free 12-Week Weight-Loss Plan", lang: "EN", niche: "Health" },
  { slug: "never-do-this-on-a-plane", title: "Never Do This on a Plane", lang: "EN", niche: "Travel" },
  { slug: "secret-code-in-your-passport", title: "Secret Code in Your Passport", lang: "EN", niche: "Travel" },
  { slug: "hidden-rooms-on-cruise-ships", title: "Hidden Rooms on Cruise Ships", lang: "EN", niche: "Travel" },
  { slug: "never-book-this-cruise-cabin", title: "Never Book This Cruise Cabin", lang: "EN", niche: "Travel" },
  { slug: "what-hotel-staff-never-tell-guests", title: "What Hotel Staff Never Tell Guests", lang: "EN", niche: "Travel" },
  { slug: "secretos-del-personal-de-hotel", title: "Secretos del personal de hotel", lang: "ES", niche: "Travel" },
  { slug: "veneers-implants-abroad", title: "Veneers & Implants Abroad", lang: "EN", niche: "Dental" },
  { slug: "flew-abroad-for-new-teeth", title: "Flew Abroad for New Teeth", lang: "EN", niche: "Dental" },
  { slug: "world-capital-of-cheap-dentistry", title: "World Capital of Cheap Dentistry", lang: "EN", niche: "Dental" },
  { slug: "paid-to-film-your-cleaning", title: "Paid to Film Your Cleaning", lang: "EN", niche: "Side Gigs" },
  { slug: "dermatologists-ditching-this-popular-product", title: "Dermatologists Ditching This Product", lang: "EN", niche: "Beauty" },
  { slug: "dermatologos-abandonan-este-producto", title: "Dermatólogos abandonan este producto", lang: "ES", niche: "Beauty" },
  { slug: "hidden-sign-your-house-has-a-problem", title: "Hidden Sign Your House Has a Problem", lang: "EN", niche: "Home" },
  { slug: "senal-oculta-problema-en-tu-casa", title: "Señal oculta de problema en tu casa", lang: "ES", niche: "Home" },
  { slug: "luggage-no-one-claims-at-the-airport", title: "Luggage No One Claims", lang: "EN", niche: "Auctions" },
  { slug: "millions-of-packages-never-claimed", title: "Packages Never Claimed", lang: "EN", niche: "Auctions" },
  { slug: "confiscated-cars-sold-at-auction", title: "Confiscated Cars at Auction", lang: "EN", niche: "Auctions" },
  { slug: "strangest-finds-in-unclaimed-luggage", title: "Strangest Unclaimed Luggage Finds", lang: "EN", niche: "Auctions" },
  { slug: "what-your-dreams-are-telling-you", title: "What Your Dreams May Be Telling You", lang: "EN", niche: "Self-Discovery" },
  { slug: "significado-de-tus-suenos", title: "Significado de tus sueños", lang: "ES", niche: "Self-Discovery" },
  { slug: "zodiac-sign-compatibility", title: "Zodiac Sign Compatibility", lang: "EN", niche: "Self-Discovery" },
  { slug: "compatibilidad-de-signos", title: "Compatibilidad de signos", lang: "ES", niche: "Self-Discovery" },
  { slug: "pick-a-tarot-card", title: "Pick a Tarot Card", lang: "EN", niche: "Self-Discovery" },
  { slug: "elige-una-carta-de-tarot", title: "Elige una carta de tarot", lang: "ES", niche: "Self-Discovery" },
  { slug: "sun-moon-rising-signs", title: "Sun, Moon & Rising Signs", lang: "EN", niche: "Self-Discovery" },
  { slug: "sol-luna-y-ascendente", title: "Sol, Luna y ascendente", lang: "ES", niche: "Self-Discovery" },
  { slug: "why-you-keep-seeing-11-11", title: "Why You Keep Seeing 11:11", lang: "EN", niche: "Self-Discovery" },
  { slug: "por-que-ves-11-11", title: "Por qué ves 11:11", lang: "ES", niche: "Self-Discovery" },
  // Quiz landings (MK Learn <QuizFunnel />): a memory test whose Start / every round checkpoint /
  // result / breakdown button is the partner's rewarded gate, with the inline banner below.
  // Two lengths of our own design, like the reference funnel's A/B arms, plus the reference's
  // own paper look 1:1 (memory-test-challenge — same gates, our questions and brand).
  { slug: "memory-test-80-percent", title: "Memory Test – 10 Rounds, 70 Questions", lang: "EN", niche: "Quizzes" },
  { slug: "quick-memory-test", title: "Quick Memory Test – 10 Questions", lang: "EN", niche: "Quizzes" },
  { slug: "memory-test-challenge", title: "Memory Test Challenge – 10 Questions (paper style)", lang: "EN", niche: "Quizzes" },
  // A step-by-step dating-style quiz (MK Learn <DateQuizFunnel />, after the allfeellove.com
  // funnel): the gender tiles / "Halfway there!" after question 6 / "See my result" / the
  // breakdown are rewarded gates, with the inline banner on top of every step.
  { slug: "dating-style-quiz", title: "Dating Style Quiz – 12 Questions", lang: "EN", niche: "Quizzes" },
];

// The VD-C1 partner's value pixel «VD-C1-HS-11»: the ONE pixel the VD-C1 admin shares to every
// MO cabinet (all 16 GC-Magicoffers-BR-* as of 09-08) and to all 12 AIF cabinets (09-02). Both
// rails pin their min-ROAS to it and default their conversion launches to it; the MK Learn funnel
// fires it (browser + CAPI, signer = the MO launch soc) when the buy link carries &pixel=<id>.
const VD_C1_HS_11: Bound = { id: "1363973565348799", name: "VD-C1-HS-11" };

// Indians defaults: the token sees the ACTIVE GC-Magicoffers-BR-* accounts — the ACCOUNT is
// picked per campaign (/api/adaccounts), defaulting to BR-1500. Pixel policy: bid/lowest launches
// keep a free pixel CHOICE but default to the value pixel VD-C1-HS-11 (the buy link carries
// &pixel=<id> so the funnel fires whichever is picked), while min-ROAS is PINNED to ROAS_PIXEL
// below. HS-Pixel-FARM-1 (the funnel's original tracking pixel, BR-1500 only) stays selectable by
// hand. History: the old default «GC for MO Pixel» (3075610185982313) went is_unavailable on
// 08-28 and was unshared from every MO cabinet by 09-02 — it is never offered again.
const MAGICOFFERS_ACCOUNT: Bound = { id: "1297336295903991", name: "GC-Magicoffers-BR-1500" };
const MO_DEFAULT_PIXEL: Bound = VD_C1_HS_11;

/** The ONLY pixel MO min-ROAS launches may optimize on: the partner's value pixel with real
 *  purchase-value history. Owner rule 2026-08-11 pinned VD-C1-HS-1 (4367956310124642); that pixel
 *  was unshared from every MO cabinet by 09-02, so on 09-08 the pin moved to its sibling
 *  VD-C1-HS-11 (the one shared everywhere; validate_only VALUE + roas_average_floor probes on
 *  BR-1500/BR-1499 accepted it that day). Everything else (FARM-1, retired GC-for-MO) is rejected
 *  for ROAS even where technically eligible. Enforced in the card (pin + readiness), /api/launch
 *  and /api/clone/run. The AIF rail's pin — AIF_VALUE_PIXEL — is the same pixel. */
export const ROAS_PIXEL: Bound = VD_C1_HS_11;

// ---- AIF (Airfind "Google Rewarded Web" + "Quiz Flow Rewarded Web") -------------------------
// Link contract from the partner's implementation guide (GC-coding/AIF, 2026-08): traffic goes to
// the RW page with our clientId, a brand marker for revenue segmentation and the article slug in
// `destination`. `ppid={{campaign.id}}` is ours: the RW page echoes every query param into the
// postback (→ our CAPI forwarder), so the macro auto-ties each conversion to its campaign and
// feeds the partner's click-spam report. FB appends fbclid itself. Since 23.09 a SECOND partner
// account carries the Quiz Flow articles (another domain, clientId 52149, same echo postback):
// the shapes, bases and ids of BOTH flows live in lib/aif-link.ts (pure — shared with the route
// and `node --test`) and are re-exported here for the existing import sites. The flow is a
// property of the catalog entry (Landing.flow) — see the Quiz Flow section of AIF_LANDINGS.
export { AIF_RW_BASE, AIF_CLIENT_ID, AIF_QUIZ_BASE, AIF_QUIZ_CLIENT_ID, AIF_FLOWS } from "./aif-link";
export type { AifFlow } from "./aif-link";
/** The AIF rail's value pixel «VD-C1-HS-11» — the VD-C1 admin shared it to all 12 AIF cabinets
 *  on 09-02 (the rail's sibling of MO's VD-C1-HS-1), and a validate_only probe the same day
 *  confirmed it VO-ELIGIBLE (VALUE + roas_average_floor accepted) → min-ROAS pins THIS pixel
 *  on AIF. Conversions default to it too (pickAifPixel). */
export const AIF_VALUE_PIXEL: Bound = VD_C1_HS_11;

/** Pixels RETIRED from the AIF rail (owner call 09-02 pt3): the legacy «GC for AIF» postback
 *  pixel and MO's default «GC for MO Pixel» are never offered, never auto-picked and never
 *  launchable there — even if someone shares them back to a cabinet. */
export const AIF_RETIRED_PIXEL_IDS = new Set(["2130695154991928", "3075610185982313"]);

/** An AIF cabinet's OFFERABLE pixels: its own token-catalog list minus the retired ones —
 *  feeds the card/clone pickers and every server-side validation (one rule, no drift). */
export function aifOfferablePixels(pixels: Bound[]): Bound[] {
  return pixels.filter((p) => !AIF_RETIRED_PIXEL_IDS.has(p.id));
}

/** The AUTO-DEFAULT for an AIF conversion pixel when the buyer made no pick (fresh cards,
 *  legacy drafts, queued tasks): the value pixel when the cabinet carries it, else the single
 *  offerable pixel, else null — launches refuse with the BM share remedy rather than guess
 *  (and never fall back to a retired pixel). */
export function pickAifPixel(pixels: Bound[]): Bound | null {
  const offer = aifOfferablePixels(pixels);
  return offer.find((p) => p.id === AIF_VALUE_PIXEL.id) ?? (offer.length === 1 ? offer[0] : null);
}
/** Brand pool test01..test700 (partner-assigned): 1–9 keep the doc's 2-digit zero-padded shape
 *  ("test01"), 10+ are plain. One brand = one buy campaign — the registry enforces it. */
export { AIF_POOL_MAX, aifBrandCode } from "./pool-codes";
/** Normalize a pasted article reference to the bare slug the RW `destination` param takes
 *  (doc example: `destination=best-family-pets`): a full path/URL like
 *  "https://content.honeyandhues.com/article/foo" or "/article/foo" reduces to "foo", then
 *  everything a slug can't carry (spaces, slashes, query junk) is stripped. */
export const aifSlugSanitize = (raw: string): string =>
  raw
    .trim()
    .replace(/^https?:\/\/[^/]+/i, "")
    .replace(/^\/?article\//i, "")
    .replace(/^\/+/, "")
    .replace(/[^\w-]/g, "");

// The partner's standard article catalog (owner list 2026-08-18, pasted as /article/<slug>
// paths — `destination` takes the BARE slug per the implementation guide). Ordered by niche:
// the picker emits a section header whenever `niche` changes, so groups must stay contiguous.
const AIF_LANDINGS: Landing[] = [
  { slug: "daily-mobile-game-reward-tips", title: "Daily Mobile Game Reward Tips", lang: "EN", niche: "Mobile Games" },
  { slug: "mobile-games-how-to-earn-more-gems-for-free", title: "How to Earn More Gems for Free", lang: "EN", niche: "Mobile Games" },
  { slug: "how-to-get-more-free-rewards-on-mobile-games", title: "Get More Free Rewards on Mobile Games", lang: "EN", niche: "Mobile Games" },
  { slug: "free-daily-mobile-games-reward-tips", title: "Free Daily Mobile Games Reward Tips", lang: "EN", niche: "Mobile Games" },
  { slug: "watch-ads-to-earn-free-rewards-on-mobile-games", title: "Watch Ads to Earn Free Rewards", lang: "EN", niche: "Mobile Games" },
  { slug: "daily-mobile-games-free-reward-tips", title: "Daily Mobile Games Free Reward Tips", lang: "EN", niche: "Mobile Games" },
  { slug: "watch-free-videos-to-make-money-online", title: "Watch Free Videos to Make Money Online", lang: "EN", niche: "Make Money" },
  { slug: "best-apps-that-pay-you-for-your-opinion", title: "Best Apps That Pay for Your Opinion", lang: "EN", niche: "Make Money" },
  { slug: "make-money-online", title: "Make Money Online", lang: "EN", niche: "Make Money" },
  { slug: "credit-card-point-transfer-partner-sweet-spots", title: "Credit Card Point Transfer Sweet Spots", lang: "EN", niche: "Finance" },
  { slug: "pre-approval-tool-stacking-and-instant-virtual-card-access", title: "Pre-Approval Stacking & Instant Virtual Cards", lang: "EN", niche: "Finance" },
  { slug: "the-anti-budget-method-and-cash-flow-automation", title: "The Anti-Budget Method & Cash Flow Automation", lang: "EN", niche: "Finance" },
  { slug: "automated-lifestyle-creep-protection-and-low-cost-index-funds", title: "Lifestyle Creep Protection & Index Funds", lang: "EN", niche: "Finance" },
  // "habbits" [sic] — the slug is the partner's live URL, typo included.
  { slug: "wealth-building-habbits", title: "Wealth Building Habits", lang: "EN", niche: "Finance" },
  { slug: "no-code-web-integration-and-client-site-building", title: "No-Code Web Integration & Client Sites", lang: "EN", niche: "AI & Tech" },
  { slug: "ai-workflow-automation-for-small-businesses", title: "AI Workflow Automation for Small Businesses", lang: "EN", niche: "AI & Tech" },
  { slug: "the-multi-agent-economy-and-running-local-llms", title: "The Multi-Agent Economy & Local LLMs", lang: "EN", niche: "AI & Tech" },
  { slug: "skill-verification-and-micro-credentials-vs-traditional-degrees", title: "Micro-Credentials vs Traditional Degrees", lang: "EN", niche: "Education" },
  { slug: "assisted-living-for-seniors", title: "Assisted Living for Seniors", lang: "EN", niche: "Lifestyle" },
  { slug: "these-2026-bathroom-design-features-are-getting-attention", title: "2026 Bathroom Design Features", lang: "EN", niche: "Lifestyle" },
  // Quiz Flow (partner account 52149 on swiftsearch.co — partner message 23.09): the article opens
  // in the quiz layout and the reward ad plays after the quiz. Own contiguous section, tagged QUIZ
  // in the picker. The partner's catalog for this flow is ONE article so far — extend here as
  // they send more (flow: "quiz" is what switches the link shape + account, nothing else).
  { slug: "baseball-usa-2026", title: "Baseball USA 2026 — The Game Plan", lang: "EN", niche: "Quiz Flow", flow: "quiz" },
];

/** Google is a PLATFORM tab (not a PartnerId): the console's Google rail runs entirely through
 *  LION's google-weapon API, pinned to the HS partner. Built-time gate, same dormant-on-prod
 *  pattern as HS/AIF — set NEXT_PUBLIC_GOOGLE_ENABLED=1 in .env.local (NOT on Vercel yet). It
 *  unlocks the header's Google tab + the /google route; NEXT_PUBLIC_* is inlined at build time. */
export const GOOGLE_ENABLED = TEAM.platforms.includes("google") && process.env.NEXT_PUBLIC_GOOGLE_ENABLED === "1";

/** Snapchat is a PLATFORM tab too (not a PartnerId): the rail launches on our OWN Snapchat ad
 *  account through the Marketing API — there is no partner rail to pin. Build-time gate, same
 *  dormant-on-prod pattern — set NEXT_PUBLIC_SNAP_ENABLED=1 in .env.local ONLY (never on Vercel
 *  in this phase). It unlocks the header's Snapchat tab + the /snap routes. */
export const SNAP_ENABLED = TEAM.platforms.includes("snap") && process.env.NEXT_PUBLIC_SNAP_ENABLED === "1";

/** TikTok is a PLATFORM tab (not a PartnerId), pinned to the HS partner like Google: the rail runs
 *  entirely through LION's tiktok-weapon API. Two gates: the TEAM has the platform (lib/team — glo-01,
 *  and glo-02 since 03.12) AND its build carries NEXT_PUBLIC_TIKTOK_ENABLED=1 (the dormancy switch the
 *  rail shipped behind; inlined at build time). Together they unlock the header's TikTok tab + the
 *  /tiktok routes; on a team without the platform the flag opens nothing. */
export const TIKTOK_ENABLED = TEAM.platforms.includes("tiktok") && process.env.NEXT_PUBLIC_TIKTOK_ENABLED === "1";

/** A partner that is not this team's (lib/team): hidden from the switcher and, being "in
 *  development" as well, unreachable through every ?partner= path, with its task drawer dormant.
 *  The first team has every partner, so this is false for all four there. */
const offTeam = (id: PartnerId): boolean => !TEAM.partners.includes(id);

export const PARTNERS: PartnerConfig[] = [
  {
    id: "br",
    label: "HS",
    Flag: BrazilFlag,
    usesGcm: false,
    usesProfile: true,
    lionLaunch: true,
    landingBase: "",
    landings: [],
    pageLabel: "Page",
    pagePlaceholder: "Search page",
    fanpages: [],
    launchNote: "Submits through LION",
    pageAdLimit: 250,
    // HS launches default to the HIGH-ADX redirect (owner call 08-13) — META ADX stays pickable.
    defaultRedirect: "HIGH ADX",
    // HS ships DORMANT on prod: the switcher unlocks only where NEXT_PUBLIC_HS_ENABLED=1 is
    // baked into the build (.env.local locally; NOT set on Vercel until the LION_* env and a
    // battle smoke land). NEXT_PUBLIC_* is inlined at build time — enabling HS on prod means
    // setting the env var and redeploying, no code change.
    // A team whose ONLY partner is HS has nothing to fall back to — there it is always live.
    inDevelopment: offTeam("br") || (process.env.NEXT_PUBLIC_HS_ENABLED !== "1" && TEAM.partners.length > 1),
    hidden: offTeam("br"),
  },
  {
    id: "in",
    label: "MO",
    Flag: IndiaFlag,
    usesGcm: true,
    usesProfile: false,
    nameTier: "t1",
    landingBase: "https://finance.magicoffers.shop/guides",
    landings: MKLEARN_LANDINGS,
    pageLabel: "Fanpage",
    pagePlaceholder: "Search fanpage",
    fanpages: [],
    fanpagesFromToken: true,
    accountsFromToken: true,
    defaultAccount: MAGICOFFERS_ACCOUNT,
    preferredPixel: MO_DEFAULT_PIXEL,
    launchNote: "Submits directly via Graph API",
    pageAdLimit: 250,
    // Up to 5 creatives per campaign (owner ask 08-20): one campaign → one ad set → one ad per
    // creative, same tree shape as the HS token rail. Files ride through the Blob broker
    // (500MB/video ceiling, images pre-validated ≤8MB) — never through a function body.
    maxCreatives: 5,
    inDevelopment: offTeam("in"),
    hidden: offTeam("in"),
  },
  {
    id: "us",
    label: "AIF",
    Flag: UsaFlag,
    usesGcm: false,
    aifLaunch: true,
    usesProfile: false,
    nameTier: "aif",
    landingBase: AIF_RW_BASE,
    landings: AIF_LANDINGS,
    pageLabel: "Fanpage",
    pagePlaceholder: "Search fanpage",
    fanpages: [],
    fanpagesFromToken: true,
    accountsFromToken: true,
    launchNote: "Submits via the AIF token",
    pageAdLimit: 250,
    // Up to 5 creatives per campaign (owner ask 09-02, MO-parity): one campaign → one ad set →
    // one ad per creative; files ride the Blob broker, the route registers each and builds an
    // ad per creative under the single ad set.
    maxCreatives: 5,
    // AIF ships DORMANT on prod, same pattern as HS: the switcher unlocks only where
    // NEXT_PUBLIC_AIF_ENABLED=1 is baked into the build (.env.local locally; not set on Vercel
    // until the FB_AIF_LAUNCH_TOKEN env and a battle smoke land).
    inDevelopment: offTeam("us") || process.env.NEXT_PUBLIC_AIF_ENABLED !== "1",
    hidden: offTeam("us"),
  },
  {
    id: "av",
    label: "AV",
    Flag: AvFlag,
    usesGcm: false,
    avLaunch: true,
    usesProfile: false,
    nameTier: "av",
    // The destination is a full URL (article / redirect path) picked or pasted on the card — the
    // catalog comes live from AV (/api/av/destinations), never from a static list.
    landingBase: "",
    landings: [],
    pageLabel: "Fanpage",
    pagePlaceholder: "Search fanpage",
    fanpages: [],
    fanpagesFromToken: true,
    accountsFromToken: true,
    launchNote: "Submits via the AV token",
    pageAdLimit: 250,
    // AIF parity: one campaign → one ad set → one ad per creative, ≤5 creatives (Blob broker).
    maxCreatives: 5,
    // AV ships DORMANT, same pattern as HS/AIF: the switcher unlocks only where
    // NEXT_PUBLIC_AV_ENABLED=1 is baked into the build (.env.local — local only for now); every
    // /api/av/* route answers 404 av_rail_disabled without it (lib/av-launch avRailEnabled).
    inDevelopment: offTeam("av") || process.env.NEXT_PUBLIC_AV_ENABLED !== "1",
    hidden: offTeam("av"),
  },
  {
    id: "vc",
    label: "VC",
    Flag: VcFlag,
    usesGcm: false,
    vcLaunch: true,
    usesProfile: false,
    nameTier: "vc",
    // The destination is the VC landingpage link on the card (lib/vc-link) — picked from the ready
    // Content Arb list (VC_READY_LINKS, the card's own picker) or pasted; VC has no catalog API.
    landingBase: "",
    landings: [],
    pageLabel: "Fanpage",
    pagePlaceholder: "Search fanpage",
    fanpages: [],
    fanpagesFromToken: true,
    accountsFromToken: true,
    launchNote: "Submits via the VC token or TOOL",
    pageAdLimit: 250,
    // AIF/AV parity: one campaign → one ad set → one ad per creative, ≤5 creatives.
    maxCreatives: 5,
    // Live wherever the team lists it (owner ask 23.10: "сделай нового партнера VC … на прод") — no
    // build flag; without a token in the VC · Launches slot the board says so and nothing launches.
    inDevelopment: offTeam("vc"),
    hidden: offTeam("vc"),
  },
];

// AV delivery modes (owner ask 30.09) — Purchase on the card's AV pixel (one of AV_PIXELS, owner ask
// 24.11; the AV site pixel by default) or Traffic / link clicks with no pixel; pure module
// (lib/av-delivery) so node --test covers it.
export { AV_OBJECTIVE, AV_PIXEL, AV_PIXELS, AV_SALES_OBJECTIVE, type AvDelivery, avAdText, avDelivery, avLockPatch, avPixel, avPixelName } from "./av-delivery";
// VC (ValueClick) link / pixel / delivery contract — pure module, node --test covers it.
export { VC_LEAD_PIXEL, VC_PIXEL, VC_READY_LINKS, pinVcNamePrefix, vcDelivery, vcDestination, vcLink, vcLinkSegments, vcLockPatch, vcModeOf, vcReadyEventMismatch, vcReadyLinkOf, vcReadyMode } from "./vc-link";

export function partnerConfig(id: PartnerId): PartnerConfig {
  return PARTNERS.find((p) => p.id === id) ?? PARTNERS[0];
}

/** URL ?partner= → a partner id the switcher can actually be on: unknown values, in-development
 *  partners and partners that are not this team's fall back to the team's default (MO on the first
 *  team, lib/team). Shared by the launcher and clone pages so a refresh keeps the picked partner
 *  instead of snapping back to the default. */
export function sanitizePartnerId(raw: unknown): PartnerId {
  const id = Array.isArray(raw) ? raw[0] : raw;
  const p = PARTNERS.find((x) => x.id === String(id ?? ""));
  return p && !p.inDevelopment ? p.id : TEAM.defaultPartner;
}

/** Readiness requirements for a partner — single source for the card dot, the Launch bay and the
 *  launch filter, so a campaign can never count as "ready" while missing a required fanka,
 *  account or pixel. */
export function launchReadyOpts(p: PartnerConfig): {
  landing: boolean;
  profile: boolean;
  page: boolean;
  account: boolean;
  pixel: boolean;
  gcm: boolean;
  link: boolean;
  adText: boolean;
  roasPixel: string;
  nameOptional: boolean;
  landingValid?: (v: string) => boolean;
  fit?: (c: Campaign) => boolean;
} {
  return {
    // AIF reuses the landing slot for its free-typed destination slug — required all the same.
    // VC keeps its pasted landingpage link there and it must be a real VC link (vcDestination).
    landing: p.usesGcm || Boolean(p.aifLaunch) || Boolean(p.avLaunch) || Boolean(p.vcLaunch),
    ...(p.vcLaunch ? { landingValid: (v: string) => vcDestination(v).ok } : {}),
    // VC (05.11): a ready landingpage fires ONE event (its VC Tracking) — a card optimizing the other one
    // is held until the Optimization agrees (the card names it; the route refuses it too).
    ...(p.vcLaunch ? { fit: (c: Campaign) => !vcReadyEventMismatch(c) } : {}),
    profile: p.usesProfile,
    page: Boolean(p.fanpagesFromToken) || Boolean(p.lionLaunch),
    account: Boolean(p.accountsFromToken) || Boolean(p.lionLaunch),
    // AIF's pixel is a pick with a server-side auto-derive fallback (empty pick → the
    // cabinet's own pixel), and click cards legitimately carry none — requiring it here would
    // dead-lock them, so readiness never gates on it for AIF.
    // AV's pixel is a pick among AV_PIXELS (24.11) that is never empty on a Purchase card — the
    // locks pin the default (avDelivery) — and link clicks bind none: nothing for readiness to gate on.
    // VC's pixel is never a pick either: Purchase / min-ROAS bind VC_PIXEL, Lead binds VC_LEAD_PIXEL
    // (05.11), clicks none (vcDelivery of the card's mode).
    pixel: (Boolean(p.accountsFromToken) && !p.aifLaunch && !p.avLaunch && !p.vcLaunch) || Boolean(p.lionLaunch),
    // Marker-pool partners (MO gcm / AIF brand) need a claimed code before the card counts as
    // ready — a card whose code hasn't loaded (registry unreachable / pre-load window) must not
    // look launchable, and Copy must not offer a link with an empty marker.
    gcm: p.usesGcm || Boolean(p.aifLaunch) || Boolean(p.avLaunch),
    // LION builds ads from the typed destination link + title/copy — all hard-required by create/.
    link: Boolean(p.lionLaunch),
    adText: Boolean(p.lionLaunch),
    // Min-ROAS pins the partner's value pixel VD-C1-HS-11 on both rails (AIF since 09-02, MO
    // since 09-08 — both VO-probed); LION partners validate pixels their own way.
    // AV has no value pixel (and refuses min-ROAS) — no pin.
    // VC: min-ROAS runs on VC's own pixel (its Purchase carries a value).
    roasPixel: p.avLaunch ? "" : p.vcLaunch ? VC_PIXEL.id : p.aifLaunch ? AIF_VALUE_PIXEL.id : p.accountsFromToken ? ROAS_PIXEL.id : "",
    // AV: the name body is the locked "<topic> | <GEO> | <lang> | " from the (required) destination —
    // the buyer's typed tail may stay empty (owner ask 30.09).
    nameOptional: Boolean(p.avLaunch),
  };
}

/** Fixed naming prefix for a new campaign — non-editable in the card; the buyer types only the
 *  suffix (defaulting to their username). Owner format 2026-08-18: `[DD/MM] (MO) - ` /
 *  `[DD/MM] (AIF) - ` — LION-style slash date + the partner LABEL. nameTier stays a link
 *  concern only (MO's `utm_medium=t1`). Empty when the partner has no tier (HS builds its own
 *  LION-grammar prefix). */
export function namePrefixFor(p: PartnerConfig, ddmm: string): string {
  return p.nameTier ? `[${ddmm.replace(".", "/")}] (${p.label}) - ` : "";
}

/** FB macros must stay literal (unencoded), so the URL is built by hand, not URLSearchParams. */
const FB_MACROS = "&utm_campaign={{campaign.id}}&utm_term={{adset.id}}&utm_content={{ad.id}}";

/** A plausible Meta pixel id (matches the funnel's own guard). */
const isPixelId = (v?: string): v is string => !!v && /^\d{10,20}$/.test(v);

/** Role of a link segment — drives the color in the tracking-link preview. */
export type LinkRole = "base" | "slug" | "gcmKey" | "gcm" | "params" | "fire" | "pixel";
export type LinkSegment = { text: string; role: LinkRole };

/**
 * The destination link as ORDERED, role-tagged segments — the single source of truth for both the
 * launched URL (fullLandingUrl joins them) and the card's colored preview (colors each role), so
 * the preview can never drift from the real link again. Shape (per owner, 2026-08-04):
 *   {base}/{slug}?gcm=NN&utm_source=facebook&utm_medium={tier}&utm_campaign={{campaign.id}}
 *     &utm_term={{adset.id}}&utm_content={{ad.id}}[&fire=click][&pixel=<id>]
 * `fire=click` is appended for conversion campaigns (Purchase on the banner click). `pixel=<id>`
 * tells the funnel which Meta pixel to fire — the campaign's chosen pixel, so the conversion lands
 * on the same pixel the adset optimizes for (funnel defaults to its original pixel when omitted).
 */
export function landingUrlSegments(
  p: PartnerConfig,
  slug: string,
  gcm: string,
  conversions: boolean,
  pixel?: string,
): LinkSegment[] {
  if (!slug) return [];
  // AIF: the partner's RW page with the doc's exact params — destination slug, our clientId, the
  // brand marker (revenue key, rides the shared `gcm` slot) and the campaign.id macro the page
  // echoes into the postback. The RW page echoes EVERY query param into the postback, so the
  // campaign's pixel rides along too (09-02): the postback→CAPI forwarder routes the Purchase
  // into that pixel (absent/unknown → its default, the AIF postback pixel). No fire param — the
  // conversion side lives entirely in the forwarder, not on the landing.
  // WHICH Airfind account the link lands on (RW / Quiz Flow) is the article's property, read
  // from the catalog entry — so the card's preview and the launched link can never disagree
  // with the server's own catalog check (lib/aif-link builds both shapes).
  if (p.aifLaunch) return aifLinkSegments(aifFlowOf(p.landings, slug), slug, gcm, pixel);
  // AV: `slug` IS the destination URL (article / redirect path) and `gcm` the AV key; no pixel /
  // fire tail even for Purchase (AV's own site script fires the pixel) — lib/av-link builds <destination>?utm_source=facebook&utm_medium={{campaign.id}}
  // &utm_campaign=<key>&utm_term={{adset.id}}&utm_content={{ad.id}}.
  if (p.avLaunch) return avLinkSegments(slug, gcm);
  // VC: `slug` IS the landingpage link, launched as VC prints it (no marker, no pixel / fire tail:
  // VC fires the pixel itself through the Conversions API).
  if (p.vcLaunch) return vcLinkSegments(slug);
  const medium = p.nameTier ? `&utm_medium=${p.nameTier}` : "";
  const segs: LinkSegment[] = [
    { text: `${p.landingBase}/`, role: "base" },
    { text: slug, role: "slug" },
    { text: "?gcm=", role: "gcmKey" },
    { text: gcm, role: "gcm" },
    { text: `&utm_source=facebook${medium}${FB_MACROS}`, role: "params" },
  ];
  if (conversions) segs.push({ text: "&fire=click", role: "fire" });
  if (isPixelId(pixel)) segs.push({ text: `&pixel=${pixel}`, role: "pixel" });
  return segs;
}

/** Full destination link the ad points to — assembled from the segments (one source of truth). */
export function fullLandingUrl(
  p: PartnerConfig,
  slug: string,
  gcm: string,
  conversions: boolean,
  pixel?: string,
): string {
  const segs = landingUrlSegments(p, slug, gcm, conversions, pixel);
  return segs.length ? segs.map((s) => s.text).join("") : "";
}

/** Pin account/pixel/fanpage to the partner's single bound values (Indians), and keep AIF cards
 *  on their invariants: objective/event pinned to SALES/Purchase (the only event the CAPI
 *  forwarder ever sends), roas drafts snapped to lowest-cost while AIF_ROAS_LOCKED stands. The
 *  AIF pixel is the buyer's pick (fillAccountDefaults auto-fills the cabinet's own) — locks
 *  leave it alone.
 *  Pure and idempotent; covers fresh, duplicated, copy-to-all'ed and restored cards alike. */
export function applyPartnerLocks(rows: Campaign[], p: PartnerConfig): Campaign[] {
  const acct = p.lockedAccount?.name;
  const px = p.lockedPixel?.id; // pixel is identified by its numeric id, not its text name
  const fan = p.fanpages.length === 1 ? p.fanpages[0] : undefined;
  if (!acct && !px && !fan && !p.aifLaunch && !p.avLaunch && !p.vcLaunch) return rows;
  let changed = false;
  const next = rows.map((r) => {
    const patch: Partial<Campaign> = {};
    if (acct && r.account !== acct) patch.account = acct;
    if (px && r.pixel !== px) patch.pixel = px;
    if (fan && r.page !== fan) patch.page = fan;
    if (p.aifLaunch) {
      // Min-ROAS always optimizes purchase VALUE — the optimization pins to conversions (the
      // card disables the select; this converges restored/copied drafts too); the value pixel
      // pin itself rides the card's roasPixelDrift effect, exactly like MO.
      const roas = bidKind(r.bidStrategy) === "roas";
      if (roas && r.optimization !== "conversions") patch.optimization = "conversions";
      // The non-roas pixel is the buyer's PICK from the account's own token-catalog list (owner
      // ask 09-02) — the board fills/converges it via fillAccountDefaults, never the locks; an
      // empty pick still auto-derives server-side at launch.
      if (r.objective !== "OUTCOME_SALES") patch.objective = "OUTCOME_SALES";
      if (r.conversionEvent !== "PURCHASE") patch.conversionEvent = "PURCHASE";
    }
    if (p.avLaunch) {
      // Two AV modes (owner ask 30.09), picked by the optimization: Purchase on the AV site pixel
      // (conversions — what a fresh card carries) or Traffic / link clicks with no pixel; min-ROAS
      // snaps to lowest cost (no purchase value). The route re-pins it all (avLockPatch).
      Object.assign(patch, avLockPatch(r));
    }
    if (p.vcLaunch) {
      // VC: Purchase on VC_PIXEL (conversions / min-ROAS — a fresh card's default), Lead on VC_LEAD_PIXEL
      // (05.11) or Traffic / link clicks with no pixel; the route re-pins it all (vcDelivery of the mode).
      Object.assign(patch, vcLockPatch(r));
    }
    if (Object.keys(patch).length === 0) return r;
    changed = true;
    return { ...r, ...patch };
  });
  return changed ? next : rows;
}

/** The MagicAds gcm marker pool: codes 1..200 (widened from 99 per partner, 2026-08-10); the codec lives
 *  in lib/pool-codes (import-free, shared with the claim modules and their tests). */
export { GCM_POOL_MAX, gcmCode } from "./pool-codes";

/** A partner's revenue-marker pool: the codes that segment partner revenue per campaign, claimed
 *  atomically from a Strapi registry. MO = gcm 01..200, AIF = brand test01..test700, AV = av001…
 *  (registered range only). The two code
 *  shapes can never collide, but each partner previews/claims strictly from its own registry. */
export type MarkerPool = {
  /** What the code is called in UI copy ("gcm" / "brand"). */
  label: string;
  max: number;
  code: (n: number) => string;
  /** Board preview endpoint answering { used, next, poolMax }. */
  api: string;
};
export const GCM_POOL: MarkerPool = { label: "gcm", max: GCM_POOL_MAX, code: gcmCode, api: "/api/gcm" };
export const AIF_POOL: MarkerPool = { label: "brand", max: AIF_POOL_MAX, code: aifBrandCode, api: "/api/aif/brand" };
/** AV keys av001…av999 — the CODEC range; the launchable part is what the owner registered in AV
 *  (the preview endpoint answers it as `poolMax`, and the board walks that, not this max). */
export const AV_POOL: MarkerPool = { label: "AV key", max: AV_KEY_POOL_MAX, code: avKeyCode, api: "/api/av/keys" };

/** The marker pool a partner assigns from (null = partner has no marker concept, e.g. HS). */
export function markerPool(p: PartnerConfig): MarkerPool | null {
  return p.usesGcm ? GCM_POOL : p.aifLaunch ? AIF_POOL : p.avLaunch ? AV_POOL : null;
}

/**
 * Fill the lowest free pool code for landing-having campaigns missing one (the shared `gcm` slot
 * carries the marker for both MO codes and AIF brands). `reserved` = codes already taken in that
 * partner's Strapi registry. While it's null (not loaded yet) NOTHING is assigned — never hand
 * out a code that might already be live. The batch also avoids reusing a code across two
 * campaigns in the same session.
 */
export function assignPoolCodes<T extends { landing: string; gcm: string }>(
  rows: T[],
  reserved: Set<string> | null,
  pool: MarkerPool = GCM_POOL,
): T[] {
  if (!reserved) return rows;
  const used = new Set<string>(reserved);
  for (const r of rows) if (r.gcm) used.add(r.gcm);
  let changed = false;
  const next = rows.map((r) => {
    if (!r.landing || r.gcm) return r;
    let code = "";
    for (let n = 1; n <= pool.max; n++) {
      const c = pool.code(n);
      if (!used.has(c)) {
        code = c;
        break;
      }
    }
    if (!code) return r;
    used.add(code);
    changed = true;
    return { ...r, gcm: code };
  });
  return changed ? next : rows;
}
