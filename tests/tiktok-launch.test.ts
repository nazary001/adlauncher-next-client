// Node's built-in runner (v24 strips types natively): `node --test tests/tiktok-launch.test.ts`.
// Excluded from the app's tsconfig — the explicit .ts import below is a Node requirement.
// TikTok rail — the pure decisions: money, the bid plan per kind, naming, locales, the ONE
// fresh-launch validator and the clone / JURO wires (partner docs + live name grammar 18.09).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TIKTOK_CLONE_MODES,
  TIKTOK_LAUNCH_MODES,
  isTiktokLaunchAccount,
  parseTiktokBid,
  parseTiktokRoas,
  tiktokBidPlan,
  tiktokBudgetWire,
  tiktokClaimVerdict,
  tiktokCloneWire,
  tiktokGeoLabel,
  tiktokJuroWire,
  tiktokLandingBase,
  tiktokConversionSourceWire,
  tiktokCopyTags,
  tiktokLandingSegments,
  tiktokLaunchTags,
  tiktokLaunchWire,
  tiktokLocalesWire,
  tiktokModeKind,
  tiktokNameHeadPreview,
  tiktokNamePreview,
  tiktokNameSuffix,
  tiktokResolvePixel,
  tiktokShotTaskId,
  tiktokSourceEvent,
  tiktokTaskOutcome,
  tiktokTaskStage,
  todaySaoPauloDotDDMM,
  type TiktokCloneShotIn,
  type TiktokLaunchShotIn,
  type TiktokResolved,
} from "../lib/tiktok-launch.ts";

const refusalOf = (r: object): string => ("refusal" in r ? String((r as { refusal: string }).refusal) : "");

// ---------- money ----------

test("budget: $20 floor, $10000 ceiling, two places on the wire", () => {
  assert.equal(tiktokBudgetWire("20"), "20.00");
  assert.equal(tiktokBudgetWire("20,5"), "20.50");
  assert.equal(tiktokBudgetWire("300.00"), "300.00");
  assert.equal(tiktokBudgetWire("1,234.56"), "1234.56");
  assert.equal(tiktokBudgetWire("19,99"), null);
  assert.equal(tiktokBudgetWire("10000,01"), null);
  assert.equal(tiktokBudgetWire(""), null);
  assert.equal(tiktokBudgetWire("abc"), null);
});

test("bid and ROAS parsing", () => {
  assert.equal(parseTiktokBid("0,46"), 0.46);
  assert.equal(parseTiktokBid("0.156"), 0.16);
  assert.equal(parseTiktokBid("100"), 100);
  assert.equal(parseTiktokBid("100,01"), null);
  assert.equal(parseTiktokBid("0"), null);
  assert.equal(parseTiktokBid("-1"), null);
  assert.equal(parseTiktokBid(""), null);
  assert.equal(parseTiktokRoas("1,2"), 1.2);
  assert.equal(parseTiktokRoas("0.01"), 0.01);
  assert.equal(parseTiktokRoas("1000"), 1000);
  assert.equal(parseTiktokRoas("1000,5"), null);
  assert.equal(parseTiktokRoas("0"), null);
});

test("mode vocabulary: four launch modes, clone adds WARM_UP", () => {
  assert.deepEqual(TIKTOK_LAUNCH_MODES.map((m) => m.value), ["NORMAL_WITH_BID", "NORMAL_NO_BID", "VO_HIGHEST_VALUE", "VO_MIN_ROAS"]);
  assert.deepEqual(TIKTOK_CLONE_MODES.map((m) => m.value), ["NORMAL_WITH_BID", "NORMAL_NO_BID", "VO_HIGHEST_VALUE", "VO_MIN_ROAS", "WARM_UP"]);
  assert.equal(tiktokModeKind("NORMAL_WITH_BID"), "bid");
  assert.equal(tiktokModeKind("VO_MIN_ROAS"), "roas");
  assert.equal(tiktokModeKind("WARM_UP"), "none");
  assert.equal(tiktokModeKind("nope"), "unknown");
});

// ---------- bid plan ----------

test("launch plan: a mode is required and carries exactly the value it takes", () => {
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "", typedBid: "" })), /Pick a mode/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "WARM_UP", typedBid: "" })), /Warm-up is a clone-only mode/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "BOGUS", typedBid: "" })), /Unknown mode/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "NORMAL_WITH_BID", typedBid: "" })), /needs a bid/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "NORMAL_NO_BID", typedBid: "0,3" })), /clear the bid/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "VO_MIN_ROAS", typedBid: "" })), /needs a ROAS goal/);
  assert.deepEqual(tiktokBidPlan({ kind: "launch", mode: "NORMAL_WITH_BID", typedBid: "0,46", budget: "20,00" }), {
    wireMode: "NORMAL_WITH_BID",
    conversionBidPrice: "0.46",
    bidKind: "bid",
    label: "bid 0,46",
  });
  assert.deepEqual(tiktokBidPlan({ kind: "launch", mode: "VO_MIN_ROAS", typedBid: "1,2" }), { wireMode: "VO_MIN_ROAS", roasBid: "1.20", bidKind: "roas", label: "ROAS 1,2" });
  assert.deepEqual(tiktokBidPlan({ kind: "launch", mode: "NORMAL_NO_BID", typedBid: "" }), { wireMode: "NORMAL_NO_BID", bidKind: "none", label: "auto" });
  assert.deepEqual(tiktokBidPlan({ kind: "launch", mode: "VO_HIGHEST_VALUE", typedBid: "" }), { wireMode: "VO_HIGHEST_VALUE", bidKind: "none", label: "max value" });
});

test("a bid at or above the daily budget reads as a typo and is refused", () => {
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "NORMAL_WITH_BID", typedBid: "20", budget: "20,00" })), /below the daily budget/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "clone", mode: "", typedBid: "46", budget: "20,00" })), /below the daily budget/);
});

test("value-optimisation modes ride only on a pixel that lists them", () => {
  const normalOnly = ["NORMAL_WITH_BID", "NORMAL_NO_BID"];
  assert.match(refusalOf(tiktokBidPlan({ kind: "launch", mode: "VO_MIN_ROAS", typedBid: "1,2", supportedModes: normalOnly })), /pixel doesn't support Min ROAS/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "clone", mode: "VO_HIGHEST_VALUE", typedBid: "", supportedModes: normalOnly })), /pixel doesn't support/);
  // NORMAL_* and WARM_UP are always available; an empty list means "unknown", not "nothing".
  assert.ok(!("refusal" in tiktokBidPlan({ kind: "clone", mode: "WARM_UP", typedBid: "", supportedModes: normalOnly })));
  assert.ok(!("refusal" in tiktokBidPlan({ kind: "launch", mode: "VO_MIN_ROAS", typedBid: "1,2", supportedModes: [] })));
});

test("clone plan: inherit carries a typed bid as conversion_bid_price; WARM_UP takes nothing", () => {
  assert.deepEqual(tiktokBidPlan({ kind: "clone", mode: "", typedBid: "" }), { bidKind: "unknown", label: "inherit" });
  assert.deepEqual(tiktokBidPlan({ kind: "clone", mode: "", typedBid: "0,5" }), { conversionBidPrice: "0.50", bidKind: "unknown", label: "bid 0,5" });
  assert.deepEqual(tiktokBidPlan({ kind: "clone", mode: "WARM_UP", typedBid: "" }), { wireMode: "WARM_UP", bidKind: "none", label: "warm-up" });
  assert.match(refusalOf(tiktokBidPlan({ kind: "clone", mode: "WARM_UP", typedBid: "0,5" })), /clear the bid/);
  assert.match(refusalOf(tiktokBidPlan({ kind: "clone", mode: "", typedBid: "x" })), /positive number/);
});

test("JURO plan: the source's mode is fixed; the bid is optional", () => {
  assert.match(refusalOf(tiktokBidPlan({ kind: "juro", mode: "NORMAL_NO_BID", typedBid: "" })), /JURO keeps the source's mode/);
  assert.deepEqual(tiktokBidPlan({ kind: "juro", mode: "", typedBid: "" }), { bidKind: "unknown", label: "inherit" });
  assert.deepEqual(tiktokBidPlan({ kind: "juro", mode: "", typedBid: "0,46" }), { conversionBidPrice: "0.46", bidKind: "unknown", label: "bid 0,46" });
});

// ---------- naming ----------

test("suffix follows the team pattern and carries the console mark", () => {
  assert.equal(tiktokNameSuffix({ user: "Nazar", ddmm: "18.09" }), "18.09 - Nazar - GC-Launcher");
  assert.equal(tiktokNameSuffix({ user: "Nazar", ddmm: "18.09", tail: "  CREO   APRUV " }), "18.09 - Nazar - GC-Launcher - CREO APRUV");
  assert.equal(tiktokNameSuffix({ user: "", ddmm: "18.09" }), "18.09 - buyer - GC-Launcher");
  // A pipe in the tail would fake a LION segment.
  assert.equal(tiktokNameSuffix({ user: "N", ddmm: "18.09", tail: "a | b" }), "18.09 - N - GC-Launcher - a / b");
  const long = tiktokNameSuffix({ user: "Nazar", ddmm: "18.09", tail: "x".repeat(200) });
  assert.equal(long.length, 80);
  assert.ok(long.startsWith("18.09 - Nazar - GC-Launcher - xxx"));
});

test("São Paulo date rolls over at São Paulo midnight, not UTC", () => {
  assert.equal(todaySaoPauloDotDDMM(new Date("2026-09-18T02:30:00Z")), "17.09");
  assert.equal(todaySaoPauloDotDDMM(new Date("2026-09-18T03:30:00Z")), "18.09");
});

test("landing: bare https base, query and hash dropped", () => {
  assert.deepEqual(tiktokLandingBase("https://guide-choice.com/ht/age-gate/cars/en/?utm_source=x#top"), {
    base: "https://guide-choice.com/ht/age-gate/cars/en/",
    host: "guide-choice.com",
    path: "ht/age-gate/cars/en/",
    strippedQuery: true,
  });
  assert.equal(tiktokLandingBase("https://guide-choice.com/ht/x/")?.strippedQuery, false);
  assert.equal(tiktokLandingBase("http://guide-choice.com/ht/x/"), null);
  assert.equal(tiktokLandingBase("https://localhost/x"), null);
  assert.equal(tiktokLandingBase("not a url"), null);
  assert.equal(tiktokLandingBase(""), null);
});

test("head preview mirrors LION's grammar", () => {
  assert.equal(
    tiktokNameHeadPreview({ acr: "glo-01", countries: ["us", "CA"], language: "en", landing: "https://choice-flow.org/ht/clothes/en/" }),
    "{HS-____} (GLO-01) [cl|US,CA|EN] (ht/clothes/en/)",
  );
  assert.equal(tiktokNameHeadPreview({ countries: ["WW"], language: "pt", landing: "" }), "{HS-____} (GLO-01) [cl|WW|PT] (<landing>)");
  assert.equal(tiktokNameHeadPreview({ countries: ["PL"], landing: "https://a.org/ht/cars/en/" }), "{HS-____} (GLO-01) [cl|PL|ALL] (ht/cars/en/)");
});

test("full name preview: source marker inside the head, Smart+ tag before our suffix", () => {
  const head = "{HS-____} (GLO-01) [cl|US|EN] (ht/x/)";
  assert.equal(tiktokNamePreview({ head, suffix: "18.09 - N - GC-Launcher", kind: "launch" }), `${head} | 18.09 - N - GC-Launcher`);
  assert.equal(tiktokNamePreview({ head, suffix: "s", kind: "launch", smartPlus: "campaign" }), `${head} | Smart+ CBO | s`);
  assert.equal(tiktokNamePreview({ head, suffix: "s", kind: "launch", smartPlus: "adgroup" }), `${head} | Smart+ | s`);
  assert.equal(tiktokNamePreview({ head, suffix: "s", kind: "clone", sourceId: "1876" }), `${head} (CLONE_FROM=1876) | s`);
  assert.equal(tiktokNamePreview({ head, suffix: "s", kind: "juro", sourceId: "1876" }), `${head} (JURO_FROM=1876) | s`);
});

// Real names of 04.12.2026, born through this console:
//   {HS-DNzb} (GLO-01) [104|AR,CL,CO,ES,MX,PE,UY|ALL] (ht/captcha-6/cars/es/) | Smart+ | ViewContent | 04.12 - Devich - GC-Launcher - CARS - WOMAN0412
//   {HS-Zpgn} (GLO-01) [103|WW|ES] (ht/captcha-6/cars/es/) (CLONE_FROM=1883615130316114) | NEW-PX-SRC | 04.12 - ANNA - Margo - GC-Launcher
test("full name preview: LION's locked tags sit after the Smart+ tag — the event, then the conversion-source marker", () => {
  const head = "{HS-____} (GLO-01) [cl|US|EN] (ht/x/)";
  assert.deepEqual(tiktokLaunchTags(), ["ViewContent"]);
  assert.deepEqual(tiktokLaunchTags("default"), ["ViewContent"]);
  assert.deepEqual(tiktokLaunchTags("new"), ["ViewContent", "NEW-PX-SRC"]);
  assert.equal(tiktokNamePreview({ head, suffix: "s", kind: "launch", tags: tiktokLaunchTags() }), `${head} | ViewContent | s`);
  assert.equal(tiktokNamePreview({ head, suffix: "s", kind: "launch", smartPlus: "adgroup", tags: tiktokLaunchTags("new") }), `${head} | Smart+ | ViewContent | NEW-PX-SRC | s`);
  assert.equal(tiktokNamePreview({ head, suffix: "s", kind: "clone", sourceId: "1876", tags: ["NEW-PX-SRC"] }), `${head} (CLONE_FROM=1876) | NEW-PX-SRC | s`);
});

test("a copy's locked tags: everything but the marker carries over; the marker follows the pick, or the source when nothing is picked", () => {
  // No pick — the partner keeps the source's own conversion source.
  assert.deepEqual(tiktokCopyTags(["ViewContent"]), ["ViewContent"]);
  assert.deepEqual(tiktokCopyTags(["ViewContent", "NEW-PX-SRC"]), ["ViewContent", "NEW-PX-SRC"]);
  assert.deepEqual(tiktokCopyTags(["ViewContent", "NEW-PX-SRC"], ""), ["ViewContent", "NEW-PX-SRC"]);
  // New on a default source adds the marker LAST; on a source that has it nothing doubles.
  assert.deepEqual(tiktokCopyTags(["ViewContent", "3 ADG"], "new"), ["ViewContent", "3 ADG", "NEW-PX-SRC"]);
  assert.deepEqual(tiktokCopyTags(["NEW-PX-SRC"], "new"), ["NEW-PX-SRC"]);
  assert.deepEqual(tiktokCopyTags([], "new"), ["NEW-PX-SRC"]);
  // Default takes it off.
  assert.deepEqual(tiktokCopyTags(["ViewContent", "NEW-PX-SRC"], "default"), ["ViewContent"]);
  assert.deepEqual(tiktokCopyTags([], "default"), []);
  // A source's own marker keeps its spelling.
  assert.deepEqual(tiktokCopyTags(["NEW-ROAS-SRC"], ""), ["NEW-ROAS-SRC"]);
});

test("conversion source on the wire: a fresh launch names only New; a clone's empty pick keeps the source's", () => {
  assert.deepEqual(tiktokConversionSourceWire(undefined, "launch"), {});
  assert.deepEqual(tiktokConversionSourceWire("", "launch"), {});
  assert.deepEqual(tiktokConversionSourceWire("default", "launch"), {});
  assert.deepEqual(tiktokConversionSourceWire("new", "launch"), { value: "new" });
  assert.deepEqual(tiktokConversionSourceWire("", "clone"), {});
  assert.deepEqual(tiktokConversionSourceWire("default", "clone"), { value: "default" });
  assert.deepEqual(tiktokConversionSourceWire(" new ", "clone"), { value: "new" });
  // The partner's own sentence is `conversion_source must be "default" or "new"` — refused here first.
  assert.match(refusalOf(tiktokConversionSourceWire("NEW", "launch")), /Unknown conversion source "NEW"/);
  assert.match(refusalOf(tiktokConversionSourceWire("roas", "clone")), /Unknown conversion source/);
});

test("link preview: bare landing + LION's TikTok tracking tail", () => {
  const segs = tiktokLandingSegments("https://guide-choice.com/ht/x/?a=1", { acr: "GLO-01", pixel: "CGUJ" });
  assert.equal(segs[0].text, "https://guide-choice.com/ht/x/");
  assert.equal(segs[0].role, "slug");
  const all = segs.map((s) => s.text).join("");
  assert.match(all, /\?utm_source=tiktok&utm_campaign=__CAMPAIGN_ID__/);
  // This console names no optimisation event, so the partner's own default rides: ViewContent.
  assert.match(all, /&mb=glo-01&pixel=CGUJ&cl=NN&event=ViewContent&fire=click&pixel_mode=single$/);
  assert.ok(!all.includes("px_src"));
  assert.deepEqual(tiktokLandingSegments("nope"), []);
});

// Live links 04.12.2026 — default: …&utm_campaign=__CAMPAIGN_ID__&utm_content=…&mb=glo-01&pixel=…&cl=1&event=…&fire=click&pixel_mode=single
//                        new:     …&utm_campaign=__CAMPAIGN_ID__&px_src=1&utm_content=…&mb=glo-01&pixel=…&cl=1&event=…
test("link preview: the new conversion source puts px_src=1 after the campaign id and ends the tail at the event", () => {
  const segs = tiktokLandingSegments("https://guide-choice.com/ht/x/", { acr: "GLO-01", pixel: "CGUJ", conversionSource: "new" });
  assert.equal(
    segs.map((s) => s.text).join(""),
    "https://guide-choice.com/ht/x/?utm_source=tiktok&utm_campaign=__CAMPAIGN_ID__&px_src=1&utm_content=__AID__&utm_term=__PLACEMENT__&utm_id=__SITE_ID__-__PUBLISHER_ID__&mb=glo-01&pixel=CGUJ&cl=NN&event=ViewContent",
  );
  assert.deepEqual(segs.find((s) => s.role === "source"), { text: "&px_src=1", role: "source" });
  // "default" and no pick read the same.
  const plain = (cs?: string) => tiktokLandingSegments("https://guide-choice.com/ht/x/", { acr: "GLO-01", pixel: "CGUJ", ...(cs ? { conversionSource: cs } : {}) });
  assert.deepEqual(plain("default"), plain());
  assert.equal(plain().some((s) => s.role === "source"), false);
});

test("geo label for the monitor column", () => {
  assert.equal(tiktokGeoLabel(["us", "CA", "US"]), "US+CA");
  assert.equal(tiktokGeoLabel(["WW"]), "WW");
  assert.equal(tiktokGeoLabel([]), "");
});

// ---------- locales ----------

const CFG = { countries: ["US", "CA", "PL"], languages: ["en", "pt", "zh-Hant"] };

test("locales: WW is exclusive and needs a language; codes come from the advertiser config", () => {
  assert.deepEqual(tiktokLocalesWire(["us", " ca ", "US"], "EN", CFG), { locales: { countries: ["US", "CA"], language: "en" } });
  assert.deepEqual(tiktokLocalesWire(["PL"], "", CFG), { locales: { countries: ["PL"] } });
  assert.deepEqual(tiktokLocalesWire(["WW"], "zh-hant", CFG), { locales: { countries: ["WW"], language: "zh-Hant" } });
  assert.match(refusalOf(tiktokLocalesWire([], "en", CFG)), /at least one country/);
  assert.match(refusalOf(tiktokLocalesWire(["WW", "US"], "en", CFG)), /cannot be mixed/);
  assert.match(refusalOf(tiktokLocalesWire(["WW"], "", CFG)), /Worldwide needs a language/);
  assert.match(refusalOf(tiktokLocalesWire(["BR"], "en", CFG)), /BR.*not targetable on this advertiser/);
  assert.match(refusalOf(tiktokLocalesWire(["US"], "xx", CFG)), /Language "xx" is not offered/);
  assert.match(refusalOf(tiktokLocalesWire(["USA"], "en")), /Unknown country code/);
  // Without a config the shapes are still checked and the language rides as typed.
  assert.deepEqual(tiktokLocalesWire(["br"], "pt"), { locales: { countries: ["BR"], language: "pt" } });
});

// ---------- the fresh-launch wire ----------

const SHOT: TiktokLaunchShotIn = {
  advertiser: "7000000000000000001",
  mode: "NORMAL_WITH_BID",
  budget: "20,00",
  bid: "0,15",
  suffix: "campaign september",
  landingUrl: "https://choice-flow.org/ht/clothes/en/?utm=1",
  identityName: "Daily Trends",
  identityImageUrl: "https://cdn.example.com/identity.png",
  title: "Discover today's latest trends",
  callToAction: "LEARN_MORE",
  videoUrls: ["https://cdn.example.com/video-01.mp4"],
  countries: ["US", "CA"],
  language: "en",
};
const RES: TiktokResolved = { advertiserId: "7000000000000000001", pixelCode: "EXAMPLEPIXELCODE0001", nameSuffix: "18.09 - Nazar - GC-Launcher - campaign september", clientReference: "ttl-w-01" };
const wireOf = (over: Partial<TiktokLaunchShotIn> = {}, res: Partial<TiktokResolved> = {}) => tiktokLaunchWire({ ...SHOT, ...over }, { ...RES, ...res });

test("launch wire: the documented body, nothing else", () => {
  const built = wireOf();
  assert.ok(!("refusal" in built));
  assert.deepEqual(built.wire, {
    advertiser_id: "7000000000000000001",
    mode: "NORMAL_WITH_BID",
    budget: "20.00",
    conversion_bid_price: "0.15",
    pixel_code: "EXAMPLEPIXELCODE0001",
    name_suffix: "18.09 - Nazar - GC-Launcher - campaign september",
    landing_page_url: "https://choice-flow.org/ht/clothes/en/",
    identity: { name: "Daily Trends", image_url: "https://cdn.example.com/identity.png" },
    creative_data: { title: "Discover today's latest trends", call_to_action: "LEARN_MORE", video_urls: ["https://cdn.example.com/video-01.mp4"] },
    locales: { countries: ["US", "CA"], language: "en" },
    client_reference: "ttl-w-01",
  });
  assert.equal(built.label, "bid 0,15");
  const json = JSON.stringify(built.wire);
  assert.ok(!json.includes("targeting"));
  assert.ok(!json.includes("postback_url"));
  assert.ok(!json.includes("mosh")); // default false is simply omitted
  assert.ok(!json.includes("conversion_source")); // the default source is the absence of the field
});

test("launch wire: the New conversion source rides as conversion_source: \"new\"; Default rides as no field at all", () => {
  const fresh = wireOf({ conversionSource: "new" });
  assert.ok(!("refusal" in fresh));
  assert.equal(fresh.wire.conversion_source, "new");
  const plain = wireOf();
  const dflt = wireOf({ conversionSource: "default" });
  assert.ok(!("refusal" in plain) && !("refusal" in dflt));
  assert.deepEqual(dflt.wire, plain.wire);
  // Everything else on the wire is untouched by the pick.
  assert.deepEqual({ ...fresh.wire, conversion_source: undefined }, { ...plain.wire, conversion_source: undefined });
  assert.match(refusalOf(wireOf({ conversionSource: "newest" })), /Unknown conversion source "newest"/);
});

test("launch wire: ROAS mode, MOSH and Smart+ extras", () => {
  const built = wireOf({
    mode: "VO_MIN_ROAS",
    bid: "1,2",
    mosh: true,
    smartPlus: true,
    budgetLevel: "campaign",
    adTexts: ["Second text", " Third   text "],
    callToActions: ["SHOP_NOW"],
  });
  assert.ok(!("refusal" in built));
  assert.equal(built.wire.roas_bid, "1.20");
  assert.equal(built.wire.conversion_bid_price, undefined);
  assert.equal(built.wire.mosh, true);
  assert.equal(built.wire.campaign_kind, "smart_plus");
  assert.equal(built.wire.budget_level, "campaign");
  assert.deepEqual(built.wire.creative_data.ad_texts, ["Discover today's latest trends", "Second text", "Third text"]);
  assert.deepEqual(built.wire.creative_data.call_to_actions, ["LEARN_MORE", "SHOP_NOW"]);
  // Smart+ with no extras sends no lists — `title` / `call_to_action` are the only ones.
  const bare = wireOf({ smartPlus: true });
  assert.ok(!("refusal" in bare));
  assert.equal(bare.wire.budget_level, "adgroup");
  assert.equal(bare.wire.creative_data.ad_texts, undefined);
  assert.equal(bare.wire.creative_data.call_to_actions, undefined);
});

test("launch wire: every refusal names its fix", () => {
  const cases: Array<[Partial<TiktokLaunchShotIn>, RegExp]> = [
    [{ budget: "19" }, /budget must be between 20 and 10000/i],
    [{ mode: "" }, /Pick a mode/],
    [{ landingUrl: "http://x.com/a" }, /https:\/\/ address/],
    [{ identityName: "  " }, /Identity name is required/],
    [{ identityName: "n".repeat(101) }, /Identity name.*100/],
    [{ identityImageUrl: "" }, /Identity image/],
    [{ identityImageUrl: "http://x/y.png" }, /Identity image/],
    [{ title: "" }, /Ad text is required/],
    [{ title: "t".repeat(101) }, /Ad text is 101 characters.*100/],
    [{ callToAction: "" }, /Pick a call to action/],
    [{ callToAction: "DANCE_NOW" }, /Unknown call to action/],
    [{ videoUrls: [] }, /At least one video/],
    [{ videoUrls: Array.from({ length: 21 }, (_, i) => `https://b/${i}.mp4`) }, /At most 20 videos/],
    [{ videoUrls: ["https://b/1.mp4", "https://b/1.mp4"] }, /listed twice/],
    [{ videoUrls: ["ftp://b/1.mp4"] }, /public https:\/\/ URLs/],
    [{ countries: [] }, /at least one country/],
    [{ adTexts: ["extra"] }, /Smart\+ only/],
    [{ callToActions: ["SHOP_NOW"] }, /Smart\+ only/],
    [{ budgetLevel: "campaign" }, /Smart\+ only/],
    [{ smartPlus: true, budgetLevel: "account" }, /Budget level/],
    [{ smartPlus: true, adTexts: ["a", "b", "c", "d", "e"] }, /At most 5 ad texts/],
    [{ smartPlus: true, adTexts: ["Discover today's latest trends"] }, /Ad texts must differ/],
    [{ smartPlus: true, adTexts: ["x".repeat(101)] }, /over 100 characters/],
    [{ smartPlus: true, callToActions: ["SHOP_NOW", "SIGN_UP", "DOWNLOAD_NOW"] }, /At most 3 calls to action/],
    [{ smartPlus: true, callToActions: ["LEARN_MORE"] }, /Calls to action must differ/],
    [{ smartPlus: true, callToActions: ["NOPE"] }, /Unknown call to action/],
  ];
  for (const [over, re] of cases) {
    const built = wireOf(over);
    assert.match(refusalOf(built), re, `expected ${re} for ${JSON.stringify(over).slice(0, 80)}`);
  }
  assert.match(refusalOf(wireOf({}, { pixelCode: "" })), /pixel/i);
  assert.match(refusalOf(wireOf({}, { advertiserId: "abc" })), /advertiser/i);
  assert.match(refusalOf(wireOf({ countries: ["BR"] }, { config: CFG })), /not targetable/);
  assert.match(refusalOf(wireOf({ mode: "VO_MIN_ROAS", bid: "1" }, { supportedModes: ["NORMAL_WITH_BID", "NORMAL_NO_BID"] })), /pixel doesn't support/);
});

// ---------- clone / JURO wires ----------

const CSHOT: TiktokCloneShotIn = { campaignId: "1900000000000001", budget: "20,00", bid: "0,15", mode: "", suffix: "x" };

test("clone wire: the documented body; an explicit mode drives which value rides", () => {
  const built = tiktokCloneWire(CSHOT, { advertiserId: "7000000000000000001", pixelCode: "PX", nameSuffix: "18.09 - N - GC-Launcher - x" });
  assert.ok(!("refusal" in built));
  assert.deepEqual(built.wire, {
    source_campaign_id: "1900000000000001",
    advertiser_id: "7000000000000000001",
    budget: "20.00",
    pixel_code: "PX",
    conversion_bid_price: "0.15",
    name_suffix: "18.09 - N - GC-Launcher - x",
  });
  const roas = tiktokCloneWire({ ...CSHOT, mode: "VO_MIN_ROAS", bid: "1,5" }, { advertiserId: "7000000000000000001", pixelCode: "PX", nameSuffix: "s" });
  assert.ok(!("refusal" in roas));
  assert.equal(roas.wire.mode, "VO_MIN_ROAS");
  assert.equal(roas.wire.roas_bid, "1.50");
  assert.equal(roas.wire.conversion_bid_price, undefined);
  assert.match(refusalOf(tiktokCloneWire({ ...CSHOT, campaignId: "12" }, { advertiserId: "7000000000000000001", pixelCode: "PX", nameSuffix: "s" })), /campaign id/i);
  assert.match(refusalOf(tiktokCloneWire(CSHOT, { advertiserId: "7000000000000000001", pixelCode: "", nameSuffix: "s" })), /pixel/i);
  assert.match(refusalOf(tiktokCloneWire({ ...CSHOT, budget: "5" }, { advertiserId: "7000000000000000001", pixelCode: "PX", nameSuffix: "s" })), /budget/i);
});

test("clone wire: no pick keeps the source's conversion source (no field); Default and New are both real instructions", () => {
  const R = { advertiserId: "7000000000000000001", pixelCode: "PX", nameSuffix: "s" };
  const keep = tiktokCloneWire({ ...CSHOT, conversionSource: "" }, R);
  assert.ok(!("refusal" in keep));
  assert.ok(!("conversion_source" in keep.wire));
  const fresh = tiktokCloneWire({ ...CSHOT, conversionSource: "new" }, R);
  assert.ok(!("refusal" in fresh));
  assert.equal(fresh.wire.conversion_source, "new");
  const dflt = tiktokCloneWire({ ...CSHOT, conversionSource: "default" }, R);
  assert.ok(!("refusal" in dflt));
  assert.equal(dflt.wire.conversion_source, "default");
  assert.match(refusalOf(tiktokCloneWire({ ...CSHOT, conversionSource: "same" }, R)), /Unknown conversion source/);
});

test("clone wire: value optimisation needs a Purchase source — a ViewContent / Search source is refused before the partner's 400", () => {
  // LION's validator (probed 07.12.2026): "value optimization requires SHOPPING (Purchase)"; a clone
  // keeps its source's event, and the event is the source's locked name tag (Purchase has none).
  const R = { advertiserId: "7000000000000000001", pixelCode: "PX", nameSuffix: "s" };
  const vc = "{HS-ab12} (GLO-01) [7|US|EN] (ht/x/en/) | ViewContent | 04.12 - Katya - GC-Launcher";
  const search = "{HS-ab12} (GLO-01) [7|US|EN] (ht/x/en/) | Smart+ | Search | 2 ADG | 04.12 - Katya";
  const purchase = "{HS-ab12} (GLO-01) [7|US|EN] (ht/x/en/) (CLONE_FROM=1900000000000009) | 04.12 - Katya";
  assert.match(refusalOf(tiktokCloneWire({ ...CSHOT, mode: "VO_MIN_ROAS", bid: "1,2", sourceName: vc }, R)), /Min ROAS needs a Purchase source — this one optimises for ViewContent/);
  assert.match(refusalOf(tiktokCloneWire({ ...CSHOT, mode: "VO_HIGHEST_VALUE", bid: "", sourceName: search }, R)), /Highest value needs a Purchase source — this one optimises for Search/);
  assert.ok(!("refusal" in tiktokCloneWire({ ...CSHOT, mode: "VO_MIN_ROAS", bid: "1,2", sourceName: purchase }, R)));
  // Unknown source (facts not read yet) → the partner decides; a bid mode on a ViewContent source is fine.
  assert.ok(!("refusal" in tiktokCloneWire({ ...CSHOT, mode: "VO_MIN_ROAS", bid: "1,2" }, R)));
  assert.ok(!("refusal" in tiktokCloneWire({ ...CSHOT, mode: "NORMAL_WITH_BID", bid: "0,3", sourceName: vc }, R)));
  assert.equal(tiktokSourceEvent(vc), "ViewContent");
  assert.equal(tiktokSourceEvent(search), "Search");
  assert.equal(tiktokSourceEvent(purchase), "");
  assert.equal(tiktokSourceEvent("free text | ViewContent ad"), "");
});

test("JURO wire: no advertiser, no pixel, no mode", () => {
  const built = tiktokJuroWire(CSHOT, { nameSuffix: "18.09 - N - GC-Launcher - x" });
  assert.ok(!("refusal" in built));
  assert.deepEqual(built.wire, { source_campaign_id: "1900000000000001", budget: "20.00", conversion_bid_price: "0.15", name_suffix: "18.09 - N - GC-Launcher - x" });
  const inherit = tiktokJuroWire({ ...CSHOT, bid: "" }, { nameSuffix: "s" });
  assert.ok(!("refusal" in inherit));
  assert.equal(inherit.wire.conversion_bid_price, undefined);
  assert.equal(inherit.label, "inherit");
  assert.match(refusalOf(tiktokJuroWire({ ...CSHOT, mode: "WARM_UP" }, { nameSuffix: "s" })), /JURO keeps/);
  // A JURO cannot change a publication's link — a pick left on the shot never reaches the wire.
  const picked = tiktokJuroWire({ ...CSHOT, conversionSource: "new" }, { nameSuffix: "s" });
  assert.ok(!("refusal" in picked));
  assert.ok(!JSON.stringify(picked.wire).includes("conversion_source"));
});

// ---------- tasks, ids ----------

test("task status → stage, and the row disposition of a final task", () => {
  assert.equal(tiktokTaskStage("pending"), "queue");
  assert.equal(tiktokTaskStage("RUNNING"), "lion");
  assert.equal(tiktokTaskStage("completed"), "done");
  assert.equal(tiktokTaskStage("failed"), "failed");
  assert.equal(tiktokTaskStage("weird"), "unknown");
  const base = { campaignId: null, campaignName: null, errorMessage: null, errorStep: null };
  assert.equal(tiktokTaskOutcome({ ...base, status: "pending" }), null);
  assert.equal(tiktokTaskOutcome({ ...base, status: "running" }), null);
  assert.equal(tiktokTaskOutcome({ ...base, status: "completed" }), null); // no campaign id yet → keep waiting
  assert.deepEqual(tiktokTaskOutcome({ ...base, status: "completed", campaignId: "1800", campaignName: "{HS-Ab3k} …" }), {
    status: "done",
    stage: "created",
    campaign_id: "1800",
    name: "{HS-Ab3k} …",
  });
  assert.deepEqual(tiktokTaskOutcome({ ...base, status: "failed", errorStep: "video_upload", errorMessage: "Video too short" }), {
    status: "error",
    stage: "lion",
    error: "video_upload: Video too short",
  });
  assert.deepEqual(tiktokTaskOutcome({ ...base, status: "failed" }), { status: "error", stage: "lion", error: "LION failed the build without a reason — check the task in LION" });
});

test("task ids and the account predicate", () => {
  assert.equal(tiktokShotTaskId("launch", "wave1234", 0), "ttl-wave1234-01");
  assert.equal(tiktokShotTaskId("clone", "wave1234", 9), "ttc-wave1234-10");
  assert.equal(tiktokShotTaskId("juro", "wave1234", 44), "ttj-wave1234-45");
  assert.equal(isTiktokLaunchAccount({ name: "gcxunion 308 (London)", advertiserId: "7501321230599962632", launchEligible: true }), true);
  assert.equal(isTiktokLaunchAccount({ name: "gcxunion 308 (London)", advertiserId: "7501321230599962632", launchEligible: false }), false);
});

test("pixel resolution: one → auto, several → a pick that belongs, none → refusal", () => {
  const A = { pixelCode: "PXA", supportedModes: ["NORMAL_WITH_BID"] };
  const B = { pixelCode: "PXB", supportedModes: [] };
  assert.deepEqual(tiktokResolvePixel([A], "", "acc"), A);
  assert.deepEqual(tiktokResolvePixel([A], "PXA", "acc"), A);
  assert.match(refusalOf(tiktokResolvePixel([A], "PXB", "acc")), /PXB is not on acc \(its only pixel is PXA\)/);
  assert.match(refusalOf(tiktokResolvePixel([A, B], "", "acc")), /acc has 2 pixels — pick one/);
  assert.deepEqual(tiktokResolvePixel([A, B], "PXB", "acc"), B);
  assert.match(refusalOf(tiktokResolvePixel([A, B], "PXC", "acc")), /PXC is not on acc/);
  assert.match(refusalOf(tiktokResolvePixel([], "", "acc")), /no usable pixel/);
});

test("wave claim: the OLDEST row under the key is the one winner", () => {
  const me = "n-me";
  // my POST landed and I am the oldest → pump, even with a twin's later row behind me
  assert.equal(tiktokClaimVerdict({ posted: true, readOk: true, nonces: [me], nonce: me }), "pump");
  assert.equal(tiktokClaimVerdict({ posted: true, readOk: true, nonces: [me, "n-twin"], nonce: me }), "pump");
  // both POSTs succeeded (Strapi's unique-key window) but the twin is older → it pumps, not me
  assert.equal(tiktokClaimVerdict({ posted: true, readOk: true, nonces: ["n-twin", me], nonce: me }), "twin");
  // my POST lost the unique check to a twin
  assert.equal(tiktokClaimVerdict({ posted: false, readOk: true, nonces: ["n-twin"], nonce: me }), "twin");
  // my POST timed out on my side but was COMMITTED — the read-back shows my nonce → I must pump
  assert.equal(tiktokClaimVerdict({ posted: false, readOk: true, nonces: [me], nonce: me }), "pump");
  // nobody holds a claim
  assert.equal(tiktokClaimVerdict({ posted: false, readOk: true, nonces: [], nonce: me }), "refused");
  assert.equal(tiktokClaimVerdict({ posted: true, readOk: true, nonces: [], nonce: me }), "pump");
  // the read-back failed: a POST that succeeded is a claim held; anything else is unknowable
  assert.equal(tiktokClaimVerdict({ posted: true, readOk: false, nonces: [], nonce: me }), "pump");
  assert.equal(tiktokClaimVerdict({ posted: false, readOk: false, nonces: [], nonce: me }), "unknown");
});

test("a failed build keeps the campaign shell it left behind; LION's name is clamped to the store's column", () => {
  const out = tiktokTaskOutcome({ status: "failed", campaignId: "1800000000000009", campaignName: null, errorStep: "ad_create", errorMessage: "rejected" });
  assert.deepEqual(out, { status: "error", stage: "lion", error: "ad_create: rejected", campaign_id: "1800000000000009" });
  const long = tiktokTaskOutcome({ status: "completed", campaignId: "1800", campaignName: "x".repeat(400), errorStep: null, errorMessage: null });
  assert.ok(long && long.status === "done" && long.name?.length === 250);
});
