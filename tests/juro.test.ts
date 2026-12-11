// Node's built-in runner: `node --test tests/juro.test.ts`.
// JURO rail helpers — wire facts probed live 2026-08-25 (see lib/juro.ts header).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bidKind } from "../lib/types.ts";
import {
  juroBidPlan,
  juroBlockingError,
  juroConversionEvent,
  juroEnsureMark,
  juroLionStrategyAccepted,
  juroSourceGeo,
  juroSourceLocaleIds,
  juroStoryPage,
  juroStoryPages,
  juroTokenCountries,
  juroTokenRegionalCategories,
  juroTokenTargeting,
  juroWireCountries,
} from "../lib/juro.ts";

// ---- juroStoryPage: page id from object story ids --------------------------------------------

test("story page = the id prefix", () => {
  assert.equal(juroStoryPage(["205747821470626_122243753336046865", "205747821470626_122243753330046865"]), "205747821470626");
});

test("malformed / empty stories → no page", () => {
  assert.equal(juroStoryPage([]), "");
  assert.equal(juroStoryPage(["not-a-story"]), "");
  assert.equal(juroStoryPage(["123_"]), "");
});

// ---- juroStoryPages: per-page ad tally (profile check + registry ledger) ---------------------

test("single-page source → one tally with the ad count", () => {
  assert.deepEqual(juroStoryPages(["205747821470626_1", "205747821470626_2"]), [
    { pageId: "205747821470626", delta: 2 },
  ]);
});

test("multi-page source → one tally per page", () => {
  assert.deepEqual(juroStoryPages(["11111_1", "22222_1", "11111_2"]), [
    { pageId: "11111", delta: 2 },
    { pageId: "22222", delta: 1 },
  ]);
});

test("any malformed story id → null (caller refuses the shot)", () => {
  assert.equal(juroStoryPages(["11111_1", "broken"]), null);
});

// ---- juroConversionEvent: rides the bid kind -------------------------------------------------

test("MIN_ROAS optimizes PURCHASE, everything else CONTENT_VIEW", () => {
  assert.equal(juroConversionEvent("LOWEST_COST_WITH_MIN_ROAS"), "PURCHASE");
  assert.equal(juroConversionEvent("LOWEST_COST_WITH_BID_CAP"), "CONTENT_VIEW");
  assert.equal(juroConversionEvent("LOWEST_COST_WITHOUT_CAP"), "CONTENT_VIEW");
  assert.equal(juroConversionEvent(""), "CONTENT_VIEW");
});

// ---- juroWireCountries: override wins, WW → WORLD, no inheritance guesses --------------------

test("override wins over the source's geo", () => {
  assert.deepEqual(juroWireCountries({ countries: ["MX", "CO"], localeIds: [] }, ["US"]), ["MX", "CO"]);
});

test("WW override → LION's WORLD token", () => {
  assert.deepEqual(juroWireCountries({ countries: ["WW"], localeIds: [] }, ["US"]), ["WORLD"]);
});

test("a [WORLD]-labelled source whose targeting read is empty → LION's WORLD token (live 09-09: every WORLD-broad source refused JURO)", () => {
  assert.deepEqual(juroWireCountries(null, [], "[05/09] (GLO-01) API - (#ADX [HIGH]) - [WORLD] - AGE-GATE - Digital-marketing en"), ["WORLD"]);
  // explicit countries still win over the label; an unlabelled empty read stays undecidable
  assert.deepEqual(juroWireCountries(null, ["MX"], "[05/09] (GLO-01) API - (#ADX [HIGH]) - [WORLD] - x"), ["MX"]);
  assert.deepEqual(juroWireCountries(null, [], "[05/09] (GLO-01) API - (#ADX [HIGH]) - [LATAM] - x"), []);
  assert.deepEqual(juroWireCountries({ countries: ["BR"], localeIds: [] } as never, [], "… - [WORLD] - x"), ["BR"]);
});

test("no override → source countries; nothing resolvable → empty (caller refuses)", () => {
  assert.deepEqual(juroWireCountries(null, ["MX"]), ["MX"]);
  assert.deepEqual(juroWireCountries(null, []), []);
  assert.deepEqual(juroWireCountries({ countries: [], localeIds: [6] }, []), []);
});

// ---- juroBlockingError: non-transient Meta walls ---------------------------------------------

test("certification wall → account scope (live 08-25: [MX]-only shot hit it too)", () => {
  const w = juroBlockingError(
    "You must certify compliance with our non-discrimination policy, before running ads. Visit facebook.com/certification/nondiscrimination to certify compliance.",
  );
  assert.equal(w?.scope, "account");
});

test("verified-advertiser / beneficiary walls → family scope", () => {
  assert.equal(juroBlockingError("Provide a verified advertiser to run ads here")?.scope, "family");
  assert.equal(juroBlockingError("Enter the person or organization being promoted by an ad")?.scope, "family");
});

test("min-ROAS eligibility rejection (subcode 2446671, partner docs 09-09) → family scope", () => {
  const wall = juroBlockingError("(#100) Minimum ROAS Isn't Available (code 100, subcode 2446671)");
  assert.equal(wall?.scope, "family");
  assert.match(String(wall?.reason), /min ROAS/i);
});

test("transient noise → null", () => {
  assert.equal(juroBlockingError(undefined), null);
  assert.equal(juroBlockingError(""), null);
  assert.equal(juroBlockingError("Service temporarily unavailable"), null);
});

// ---- juroEnsureMark: the `API - JURO -` marker (token JURO names) ----------------------------

test("marker splices into the grammar zone, dropping a (CLONE)", () => {
  assert.equal(
    juroEnsureMark("[28/08] (GLO-01) API (CLONE) - (#ADX [HIGH]) - [MX] - tail"),
    "[28/08] (GLO-01) API - JURO - (#ADX [HIGH]) - [MX] - tail",
  );
  assert.equal(
    juroEnsureMark("[28/08] (GLO-01) API - (#ADX [HIGH]) - [MX] - "),
    "[28/08] (GLO-01) API - JURO - (#ADX [HIGH]) - [MX] - ",
  );
});

test("idempotent — an already-marked name/prefix is normalized, never doubled", () => {
  const marked = "[28/08] (GLO-01) API - JURO - (#ADX [HIGH]) - [MX] - tail";
  assert.equal(juroEnsureMark(marked), marked);
  // a JURO-born source run through the clone board gets "(CLONE)" ensured — the marker collapses
  assert.equal(
    juroEnsureMark("[28/08] (GLO-01) API (CLONE) - JURO - (#ADX [HIGH]) - [MX] - t"),
    "[28/08] (GLO-01) API - JURO - (#ADX [HIGH]) - [MX] - t",
  );
});

test("grammar-less names get the marker prepended; empty stays empty", () => {
  assert.equal(juroEnsureMark("manual ads-manager name"), "JURO - manual ads-manager name");
  assert.equal(juroEnsureMark(""), "");
});

// ---- juroTokenCountries: override wins verbatim (WW stays the board sentinel) ----------------

test("token wire: override verbatim, WW NOT translated (the targeting builder resolves it)", () => {
  assert.deepEqual(juroTokenCountries({ countries: ["WW"], localeIds: [] }, ["US"]), ["WW"]);
  assert.deepEqual(juroTokenCountries({ countries: ["MX", "CO"], localeIds: [] }, ["US"]), ["MX", "CO"]);
  assert.deepEqual(juroTokenCountries(null, ["US"]), ["US"]);
  assert.deepEqual(juroTokenCountries({ countries: [], localeIds: [6] }, []), []);
});

// ---- juroSourceGeo / juroSourceLocaleIds: Graph targeting → board codes ----------------------

test("explicit countries verbatim; worldwide group → WW; region-only → [] (refuse)", () => {
  assert.deepEqual(juroSourceGeo({ geo_locations: { countries: ["MX", "AR"] } }), ["MX", "AR"]);
  assert.deepEqual(juroSourceGeo({ geo_locations: { country_groups: ["worldwide"] } }), ["WW"]);
  assert.deepEqual(juroSourceGeo({ geo_locations: { regions: [{ key: "3859" }] } }), []);
  assert.deepEqual(juroSourceGeo({}), []);
});

test("locale ids pass through numeric-clean (the field LION's jurar wire loses)", () => {
  assert.deepEqual(juroSourceLocaleIds({ locales: [7, 23] }), [7, 23]);
  assert.deepEqual(juroSourceLocaleIds({ locales: ["7", "x"] }), [7]);
  assert.deepEqual(juroSourceLocaleIds({}), []);
});

// ---- juroTokenTargeting: fresh jurar-shape targeting for the Graph build ---------------------

test("explicit countries → country-level geo, 18–65, locales riding along", () => {
  assert.deepEqual(juroTokenTargeting(["MX", "CO"], [7, 23]), {
    age_min: 18,
    age_max: 65,
    geo_locations: { location_types: ["home", "recent"], countries: ["MX", "CO"] },
    locales: [7, 23],
  });
});

test("WW → worldwide group minus TW/SG (owner rule), declarations pair rides separately", () => {
  assert.deepEqual(juroTokenTargeting(["WW"], []), {
    age_min: 18,
    age_max: 65,
    geo_locations: { location_types: ["home", "recent"], country_groups: ["worldwide"] },
    excluded_geo_locations: { countries: ["TW", "SG"] },
  });
  assert.deepEqual(juroTokenRegionalCategories(["WW"]), ["TAIWAN_UNIVERSAL", "SINGAPORE_UNIVERSAL"]);
  assert.deepEqual(juroTokenRegionalCategories(["MX"]), []);
});

// ---- juroLionStrategyAccepted: the strategies LION's /jurar/ takes as bid_strategy ----------

test("LION jurar takes lowest / bid cap / cost cap / min ROAS — junk is refused", () => {
  assert.equal(juroLionStrategyAccepted("LOWEST_COST_WITHOUT_CAP"), true);
  assert.equal(juroLionStrategyAccepted("LOWEST_COST_WITH_BID_CAP"), true);
  assert.equal(juroLionStrategyAccepted("LOWEST_COST_WITH_MIN_ROAS"), true);
  // The partner's own Juro Weapon form offers Cost Cap and LION carries JURO-born COST_CAP
  // campaigns (both seen 11.12) — the rail takes it since then.
  assert.equal(juroLionStrategyAccepted("COST_CAP"), true);
  assert.equal(juroLionStrategyAccepted(""), false);
  assert.equal(juroLionStrategyAccepted("lowest_cost_with_bid_cap"), false);
});

// ---- juroBidPlan: the copy's effective strategy + which bid rides (per-row switch, 09-08) ----

const CAP = "LOWEST_COST_WITH_BID_CAP";
const COST = "COST_CAP";
const ROAS = "LOWEST_COST_WITH_MIN_ROAS";
const LOWEST = "LOWEST_COST_WITHOUT_CAP";

test("no override rides the source's strategy — the typed bid wins, else the source's own", () => {
  assert.deepEqual(juroBidPlan({ sourceStrategy: CAP, override: "", typedBid: 0.5, sourceBid: 0.4 }), {
    strategy: CAP,
    switched: false,
    kind: "cap",
    human: 0.5,
    wireStrategy: CAP,
  });
  assert.deepEqual(juroBidPlan({ sourceStrategy: ROAS, override: "", typedBid: null, sourceBid: 0.4 }), {
    strategy: ROAS,
    switched: false,
    kind: "roas",
    human: 0.4,
    wireStrategy: ROAS,
  });
});

test("an override equal to the source's strategy is not a switch", () => {
  const plan = juroBidPlan({ sourceStrategy: CAP, override: CAP, typedBid: null, sourceBid: 0.4 });
  assert.deepEqual(plan, { strategy: CAP, switched: false, kind: "cap", human: 0.4, wireStrategy: CAP });
});

test("unswitched lowest-cost source keeps today's bid-less wire; a typed bid is refused", () => {
  assert.deepEqual(juroBidPlan({ sourceStrategy: LOWEST, override: "", typedBid: null, sourceBid: null }), {
    strategy: LOWEST,
    switched: false,
    kind: "none",
    human: null,
    wireStrategy: undefined,
  });
  const refused = juroBidPlan({ sourceStrategy: LOWEST, override: "", typedBid: 0.5, sourceBid: null });
  assert.match((refused as { refusal: string }).refusal, /source bids lowest-cost.*clear the Bid/);
});

test("cap/ROAS source with an unreadable bid and nothing typed → refusal (LION metrics lag)", () => {
  const refused = juroBidPlan({ sourceStrategy: ROAS, override: "", typedBid: null, sourceBid: null });
  assert.match((refused as { refusal: string }).refusal, /source bid unreadable.*type a Bid/);
});

test("switched to cap/ROAS needs a typed bid — the source's bid doesn't carry across strategies", () => {
  const refused = juroBidPlan({ sourceStrategy: ROAS, override: CAP, typedBid: null, sourceBid: 0.4 });
  assert.match((refused as { refusal: string }).refusal, /switched to LOWEST_COST_WITH_BID_CAP.*type a Bid/);
  assert.deepEqual(juroBidPlan({ sourceStrategy: ROAS, override: CAP, typedBid: 0.5, sourceBid: 0.4 }), {
    strategy: CAP,
    switched: true,
    kind: "cap",
    human: 0.5,
    wireStrategy: CAP,
  });
  assert.deepEqual(juroBidPlan({ sourceStrategy: CAP, override: ROAS, typedBid: 0.3, sourceBid: 0.5 }), {
    strategy: ROAS,
    switched: true,
    kind: "roas",
    human: 0.3,
    wireStrategy: ROAS,
  });
});

test("a ROAS goal above 100 is refused whether switched or inherited", () => {
  const switched = juroBidPlan({ sourceStrategy: CAP, override: ROAS, typedBid: 150, sourceBid: 0.5 });
  assert.deepEqual(switched, { refusal: "roas_goal_invalid" });
  const inherited = juroBidPlan({ sourceStrategy: ROAS, override: "", typedBid: null, sourceBid: 150 });
  assert.deepEqual(inherited, { refusal: "roas_goal_invalid" });
});

test("switched to lowest cost rides an EXPLICIT strategy on the wire; a typed bid is refused", () => {
  assert.deepEqual(juroBidPlan({ sourceStrategy: ROAS, override: LOWEST, typedBid: null, sourceBid: 0.4 }), {
    strategy: LOWEST,
    switched: true,
    kind: "none",
    human: null,
    wireStrategy: LOWEST,
  });
  const refused = juroBidPlan({ sourceStrategy: ROAS, override: LOWEST, typedBid: 0.5, sourceBid: 0.4 });
  assert.match((refused as { refusal: string }).refusal, /switched to lowest cost.*clear the Bid/);
});

// Buyer report 11.12: nine JURO copies of a COST_CAP source ($0,20) were refused by the launcher
// itself ("LION's jurar takes lowest cost / bid cap / min ROAS only") while the partner's Juro
// Weapon form launches cost cap — the copy now rides the source's own strategy and bid.
test("a COST_CAP source rides as COST_CAP — the typed bid wins, else the source's own", () => {
  assert.deepEqual(juroBidPlan({ sourceStrategy: COST, override: "", typedBid: null, sourceBid: 0.2 }), {
    strategy: COST,
    switched: false,
    kind: "cap",
    human: 0.2,
    wireStrategy: COST,
  });
  assert.deepEqual(juroBidPlan({ sourceStrategy: COST, override: "", typedBid: 0.25, sourceBid: 0.2 }), {
    strategy: COST,
    switched: false,
    kind: "cap",
    human: 0.25,
    wireStrategy: COST,
  });
  const unreadable = juroBidPlan({ sourceStrategy: COST, override: "", typedBid: null, sourceBid: null });
  assert.match((unreadable as { refusal: string }).refusal, /source bid unreadable.*type a Bid/);
});

test("bid cap ↔ cost cap is a switch like any other — it needs a typed bid", () => {
  const refused = juroBidPlan({ sourceStrategy: CAP, override: COST, typedBid: null, sourceBid: 0.4 });
  assert.match((refused as { refusal: string }).refusal, /switched to COST_CAP.*type a Bid/);
  assert.deepEqual(juroBidPlan({ sourceStrategy: CAP, override: COST, typedBid: 0.3, sourceBid: 0.4 }), {
    strategy: COST,
    switched: true,
    kind: "cap",
    human: 0.3,
    wireStrategy: COST,
  });
  assert.deepEqual(juroBidPlan({ sourceStrategy: COST, override: CAP, typedBid: 0.5, sourceBid: 0.2 }), {
    strategy: CAP,
    switched: true,
    kind: "cap",
    human: 0.5,
    wireStrategy: CAP,
  });
  // …and off cost cap to lowest cost: the explicit strategy on the wire, no bid.
  assert.deepEqual(juroBidPlan({ sourceStrategy: COST, override: LOWEST, typedBid: null, sourceBid: 0.2 }), {
    strategy: LOWEST,
    switched: true,
    kind: "none",
    human: null,
    wireStrategy: LOWEST,
  });
});

test("a cost-cap copy keeps the team's CONTENT_VIEW pairing (only min ROAS optimizes PURCHASE)", () => {
  assert.equal(juroConversionEvent(COST), "CONTENT_VIEW");
});

test("the plan's bid kind agrees with lib/types bidKind for every strategy", () => {
  for (const s of [LOWEST, CAP, COST, ROAS, "", "SOME_EXOTIC_STRATEGY"]) {
    const plan = juroBidPlan({ sourceStrategy: s, override: "", typedBid: null, sourceBid: 1 });
    assert.equal((plan as { kind: string }).kind, bidKind(s), s);
  }
});

// jurar's bid wire = hsWireBid's "lion" channel (ROAS ×100 / cap cents), probed live 08-25:
// starting_bid 90 → Meta floor 9000; the doc's "decimal 1.20" lands as a min-clamped floor 100.
// The TOKEN channel writes Meta-native adset fields instead (hsWireBid "graph": ROAS ×10000 /
// cap cents). (hsWireBid itself isn't importable here — lib/hs-launch pulls extensionless
// "./types", which node --test's type stripping can't resolve; the routes wire it directly.)
