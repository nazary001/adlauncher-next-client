// Run: node --test tests/hs-launch-conversion-source.test.ts
// The fresh HS launch on the partner's «Conversion Source»: the name, the link and the LION payload
// our launcher builds, compared with what the partner's own forms build (read 11.12.2026 on
// facebook-weapon.highstakes.tech — Weapon and ROAS Weapon, the same pick switched Old ↔ New):
//   ROAS Weapon, New:  name "[DD/MM] (ACR) API - (#ADX [HIGH]) - [..] - NEW-ROAS-SRC - "
//                      URL  "…&mb=<acr>&cl=NN&pixel=<id>&event=Purchase&pixel_mode=multi&fire=pageview&px_src=1"
//   Weapon, New:       name "… - [..] - NEW-PX-SRC - "
//                      URL  "…&event=ViewContent&pixel_mode=single&fire=click&px_src=1"
//   Old - Default:     no marker, no px_src.

import "./_resolve-hook.ts";
import { test } from "node:test";
import assert from "node:assert/strict";

const { makeCampaign } = await import("../lib/types.ts");
const { hsCampaignError, hsCreatePayload, hsFinalLink, hsFullName, hsNamePrefix } = await import("../lib/hs-launch.ts");

type Campaign = ReturnType<typeof makeCampaign>;
const ACR = "GLO-01";
const DDMM = "11/12";
const BASE = "https://example.com/cars";
const UTM = "?utm_source=facebook&utm_campaign={{campaign.id}}&utm_content={{ad.id}}&utm_term={{placement}}&utm_id={{site_source_name}}&mb=glo-01&cl=15&pixel=111";

const card = (over: Partial<Campaign> = {}): Campaign => ({
  ...makeCampaign("c1", "", "Cars Nazar"),
  redirectType: "HIGH ADX",
  countries: ["US"],
  title: "t",
  copy: "c",
  link: BASE,
  pixel: "111",
  budget: "50,00",
  bidStrategy: "LOWEST_COST_WITH_MIN_ROAS",
  bidCap: "0,30",
  ...over,
});
const CREATIVES = ["https://cdn.example.com/a.mp4"];

test("Old - Default is byte for byte what the launcher sent before the pick existed", () => {
  for (const c of [card(), card({ conversionSource: "default" })]) {
    assert.equal(hsFullName(c, ACR, DDMM), "[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - Cars Nazar");
    assert.equal(hsFinalLink(c.link, c.pixel, ACR, c), `${BASE}${UTM}&event=Purchase&pixel_mode=single&fire=click`);
    const p = hsCreatePayload(c, CREATIVES, [], ACR, DDMM);
    assert.equal("conversion_source" in p, false);
    assert.equal(p.campaign_name, "[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - Cars Nazar");
    assert.equal(hsCampaignError(c, CREATIVES), null);
  }
});

test("New - Ditus on ROAS = the partner's ROAS Weapon: NEW-ROAS-SRC after the countries, multi/pageview, px_src=1", () => {
  const c = card({ conversionSource: "new" });
  assert.equal(hsNamePrefix(c, ACR, DDMM), "[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - NEW-ROAS-SRC - ");
  assert.equal(hsFullName(c, ACR, DDMM), "[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - NEW-ROAS-SRC - Cars Nazar");
  assert.equal(hsFinalLink(c.link, c.pixel, ACR, c), `${BASE}${UTM}&event=Purchase&pixel_mode=multi&fire=pageview&px_src=1`);
  const p = hsCreatePayload(c, CREATIVES, [], ACR, DDMM);
  assert.equal(p.conversion_source, "new");
  assert.equal(p.campaign_name, hsFullName(c, ACR, DDMM));
  assert.equal(p.link, hsFinalLink(c.link, c.pixel, ACR, c));
  assert.equal(p.redirect_type, "HIGH ADX");
  assert.equal(p.conversion_event, "PURCHASE");
  assert.equal(hsCampaignError(c, CREATIVES), null);
});

test("New - Ditus on a cap strategy = the partner's Weapon: NEW-PX-SRC, single/click, px_src=1", () => {
  const c = card({ conversionSource: "new", bidStrategy: "LOWEST_COST_WITH_BID_CAP", bidCap: "0,50", conversionEvent: "CONTENT_VIEW" });
  assert.equal(hsFullName(c, ACR, DDMM), "[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - NEW-PX-SRC - Cars Nazar");
  assert.equal(hsFinalLink(c.link, c.pixel, ACR, c), `${BASE}${UTM}&event=ViewContent&pixel_mode=single&fire=click&px_src=1`);
  assert.equal(hsCreatePayload(c, CREATIVES, [], ACR, DDMM).conversion_source, "new");
  const lowest = card({ conversionSource: "new", bidStrategy: "LOWEST_COST_WITHOUT_CAP", bidCap: "" });
  assert.match(hsFullName(lowest, ACR, DDMM), / - \[US\] - NEW-PX-SRC - /);
});

test("off HIGH ADX the pick does not exist — a stored New is the old source in name, link and payload", () => {
  const c = card({ conversionSource: "new", redirectType: "META ADX" });
  assert.equal(hsFullName(c, ACR, DDMM), "[11/12] (GLO-01) API - (#ADX [META]) - [US] - Cars Nazar");
  assert.equal(hsFinalLink(c.link, c.pixel, ACR, c), `${BASE}?utm_source=facebook&utm_campaign={{campaign.id}}&mb=glo-01&pixel=111`);
  assert.equal("conversion_source" in hsCreatePayload(c, CREATIVES, [], ACR, DDMM), false);
});

test("the FB Token and TOOL rails never go to the new source", () => {
  const c = card({ conversionSource: "new" });
  for (const rail of ["token", "tool"] as const) {
    assert.doesNotMatch(hsFullName(c, ACR, DDMM, rail), /NEW-(ROAS|PX)-SRC/);
    assert.equal(hsFinalLink(c.link, c.pixel, ACR, c, rail), `${BASE}${UTM}&event=Purchase&pixel_mode=single&fire=click`);
  }
  assert.equal(hsFullName(c, ACR, DDMM, "token"), "[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - TOKEN - Cars Nazar");
});

test("a fully built link keeps its own tail; New only makes sure px_src is on it", () => {
  const built = `${BASE}?utm_source=facebook&mb=glo-01&cl=7&pixel=111&event=Purchase&pixel_mode=multi&fire=pageview`;
  assert.equal(hsFinalLink(built, "111", ACR, card({ conversionSource: "new", link: built })), `${built}&px_src=1`);
  assert.equal(hsFinalLink(`${built}&px_src=1`, "111", ACR, card({ conversionSource: "new" })), `${built}&px_src=1`);
  assert.equal(hsFinalLink(built, "111", ACR, card()), built);
});

test("the pair is never broken: px_src without the pick, or a marker typed into the name, is refused", () => {
  const pasted = `${BASE}?utm_source=facebook&fire=pageview&px_src=1`;
  assert.match(hsCampaignError(card({ link: pasted }), CREATIVES) ?? "", /^link_has_px_src/);
  assert.equal(hsCampaignError(card({ link: pasted, conversionSource: "new" }), CREATIVES), null);
  // …and the same link on a rail / redirect type that has no new source.
  assert.match(hsCampaignError(card({ link: pasted, conversionSource: "new" }), CREATIVES, "token") ?? "", /^link_has_px_src/);
  assert.match(hsCampaignError(card({ link: pasted, conversionSource: "new", redirectType: "META ADX" }), CREATIVES) ?? "", /^link_has_px_src/);
  assert.match(hsCampaignError(card({ name: "NEW-ROAS-SRC - Cars" }), CREATIVES) ?? "", /^name_has_source_marker/);
  assert.match(hsCampaignError(card({ name: "NEW-PX-SRC - Cars", conversionSource: "new" }), CREATIVES) ?? "", /^name_has_source_marker/);
});
