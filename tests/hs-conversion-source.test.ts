// Run: node --test tests/hs-conversion-source.test.ts
// The partner's «Conversion Source» rules (lib/hs-conversion-source): the pick, the name marker, the
// link flag — checked against what the partner's own forms and campaigns show (11.12.2026).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HS_CONVERSION_SOURCES,
  HS_CONV_PICKS,
  HS_FRESH_SOURCE,
  clonePickProblem,
  cloneSourceMark,
  hsConvPickOf,
  hsConversionSourceLabel,
  hsConversionSourceOf,
  hsNewSource,
  hsSourceLock,
  hsSourceMark,
  isHighAdxName,
  linkHasPxSrc,
  sourceMarkOf,
  stripSourceMarks,
} from "../lib/hs-conversion-source.ts";

test("a fresh card is born on New - Ditus; a card with no pick at all stays on the old source", () => {
  // Owner, 11.12.2026: the new source is the default of a new launch — as in the partner's forms.
  assert.equal(HS_FRESH_SOURCE, "new");
  assert.equal(hsNewSource({ conversionSource: HS_FRESH_SOURCE, redirectType: "HIGH ADX" }), true);
  // …and only where the pick is free: the same card on META ADX or off the LION rail is "Old - Default".
  assert.equal(hsNewSource({ conversionSource: HS_FRESH_SOURCE, redirectType: "META ADX" }), false);
  assert.equal(hsNewSource({ conversionSource: HS_FRESH_SOURCE, redirectType: "HIGH ADX" }, "token"), false);
  // A tab opened before the pick existed sends no field — it launches exactly as it shows: old source.
  assert.equal(hsNewSource({ redirectType: "HIGH ADX" }), false);
});

test("labels are the partner's, letter for letter", () => {
  assert.deepEqual(
    HS_CONVERSION_SOURCES.map((o) => `${o.value}|${o.label}`),
    ["default|Old - Default", "new|New - Ditus"],
  );
  assert.deepEqual(
    HS_CONV_PICKS.map((o) => `${o.value}|${o.label}`),
    ["|As source", "default|Old - Default", "new|New - Ditus"],
  );
  assert.equal(hsConversionSourceLabel("new"), "New - Ditus");
});

test("a draft saved before the pick existed is on the old source", () => {
  assert.equal(hsConversionSourceOf(undefined), "default");
  assert.equal(hsConversionSourceOf(""), "default");
  assert.equal(hsConversionSourceOf("anything"), "default");
  assert.equal(hsConversionSourceOf("new"), "new");
  assert.equal(hsConvPickOf(undefined), "");
  assert.equal(hsConvPickOf("NEW"), "new");
  assert.equal(hsConvPickOf("default"), "default");
  assert.equal(hsConvPickOf("bogus"), "");
});

test("the marker follows the bid strategy: ROAS → NEW-ROAS-SRC, everything else → NEW-PX-SRC", () => {
  assert.equal(hsSourceMark("LOWEST_COST_WITH_MIN_ROAS"), "NEW-ROAS-SRC");
  assert.equal(hsSourceMark("LOWEST_COST_WITH_BID_CAP"), "NEW-PX-SRC");
  assert.equal(hsSourceMark("COST_CAP"), "NEW-PX-SRC");
  assert.equal(hsSourceMark("LOWEST_COST_WITHOUT_CAP"), "NEW-PX-SRC");
});

test("the new source exists on HIGH ADX through LION only", () => {
  assert.equal(hsSourceLock("HIGH ADX", "lion"), null);
  assert.match(hsSourceLock("META ADX", "lion") ?? "", /HIGH ADX only/);
  assert.match(hsSourceLock("#ADX", "lion") ?? "", /HIGH ADX only/);
  assert.match(hsSourceLock("HIGH ADX", "token") ?? "", /LION API only/);
  assert.match(hsSourceLock("HIGH ADX", "tool") ?? "", /LION API only/);

  assert.equal(hsNewSource({ conversionSource: "new", redirectType: "HIGH ADX" }), true);
  assert.equal(hsNewSource({ conversionSource: "new", redirectType: "META ADX" }), false);
  assert.equal(hsNewSource({ conversionSource: "new", redirectType: "HIGH ADX" }, "token"), false);
  assert.equal(hsNewSource({ conversionSource: "default", redirectType: "HIGH ADX" }), false);
  assert.equal(hsNewSource({ redirectType: "HIGH ADX" }), false);
});

test("px_src in a link is seen as a parameter, not as a piece of another word", () => {
  assert.equal(linkHasPxSrc("https://a.com/x?utm_source=facebook&fire=click&px_src=1"), true);
  assert.equal(linkHasPxSrc("https://a.com/x?px_src=1"), true);
  assert.equal(linkHasPxSrc("https://a.com/x?utm_source=facebook&fire=click"), false);
  assert.equal(linkHasPxSrc("https://a.com/x?apx_src=1"), false);
});

test("the marker of a name is found where the partner writes it", () => {
  assert.equal(sourceMarkOf("[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - NEW-ROAS-SRC - Cars Nazar"), "NEW-ROAS-SRC");
  assert.equal(sourceMarkOf("[11/12] (GLO-01) API - JURO - (#ADX [HIGH]) - [BR] - NEW-PX-SRC - x"), "NEW-PX-SRC");
  assert.equal(sourceMarkOf("[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - Cars Nazar"), "");
  assert.equal(sourceMarkOf("[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - RENEW-PX-SRCX"), "");
});

test("a tail loses every marker and nothing else", () => {
  // The doubled marker of the 11.12 GLO-01 clones — both go, the family stays.
  assert.equal(stripSourceMarks("NEW-PX-SRC - NEW-PX-SRC - CAPTCHA-6 - Cars es (1) Kas3B"), "CAPTCHA-6 - Cars es (1) Kas3B");
  assert.equal(stripSourceMarks("NEW-ROAS-SRC - Cars - Nazar"), "Cars - Nazar");
  assert.equal(stripSourceMarks("Cars NEW-ROAS-SRC Nazar"), "Cars Nazar");
  assert.equal(stripSourceMarks("NEW-ROAS-SRC"), "");
  // No marker → the very same string (spacing the buyer typed included).
  assert.equal(stripSourceMarks("Cars  -  Nazar "), "Cars  -  Nazar ");
  assert.equal(stripSourceMarks(""), "");
});

test("HIGH ADX is read off the name's redirect label", () => {
  assert.equal(isHighAdxName("[11/12] (GLO-01) API - (#ADX [HIGH]) - [US] - x"), true);
  assert.equal(isHighAdxName("[11/12] (GLO-01) API - (#ADX [META]) - [US] - x"), false);
  assert.equal(isHighAdxName("free name"), false);
});

test("a clone's marker: the source's by default, the strategy's when the clone changes something", () => {
  const roas = "LOWEST_COST_WITH_MIN_ROAS";
  const cap = "LOWEST_COST_WITH_BID_CAP";
  // As source: an old-source source gives an old-source clone, a marked one keeps its own marker.
  assert.equal(cloneSourceMark({ pick: "", sourceMark: "", strategy: roas, switched: false }), "");
  assert.equal(cloneSourceMark({ pick: "", sourceMark: "NEW-PX-SRC", strategy: cap, switched: false }), "NEW-PX-SRC");
  assert.equal(cloneSourceMark({ pick: "", sourceMark: "NEW-ROAS-SRC", strategy: roas, switched: false }), "NEW-ROAS-SRC");
  // As source + a strategy switch: still the new source, the marker follows the clone's strategy.
  assert.equal(cloneSourceMark({ pick: "", sourceMark: "NEW-PX-SRC", strategy: roas, switched: true }), "NEW-ROAS-SRC");
  // The buyer's pick.
  assert.equal(cloneSourceMark({ pick: "new", sourceMark: "", strategy: roas, switched: false }), "NEW-ROAS-SRC");
  assert.equal(cloneSourceMark({ pick: "new", sourceMark: "", strategy: cap, switched: true }), "NEW-PX-SRC");
  assert.equal(cloneSourceMark({ pick: "default", sourceMark: "NEW-ROAS-SRC", strategy: roas, switched: false }), "");
  // Strategy not read yet: the source's own marker, else the non-ROAS one.
  assert.equal(cloneSourceMark({ pick: "new", sourceMark: "NEW-ROAS-SRC", strategy: "", switched: false }), "NEW-ROAS-SRC");
  assert.equal(cloneSourceMark({ pick: "new", sourceMark: "", strategy: "", switched: false }), "NEW-PX-SRC");
});

test("picks LION would refuse are named before anything is sent", () => {
  const high = "[11/12] (ELV-02) API - (#ADX [HIGH]) - [US] - Cars";
  const highNew = "[11/12] (ELV-02) API - (#ADX [HIGH]) - [US] - NEW-ROAS-SRC - Cars";
  const meta = "[11/12] (ELV-02) API - (#ADX [META]) - [US] - Cars";
  assert.equal(clonePickProblem("", meta, "duplicate"), null);
  assert.equal(clonePickProblem("new", high, "duplicate"), null);
  assert.equal(clonePickProblem("new", high, "juro"), null);
  assert.match(clonePickProblem("new", meta, "duplicate") ?? "", /HIGH ADX only/);
  assert.match(clonePickProblem("new", meta, "juro") ?? "", /HIGH ADX only/);
  // A name off the grammar is LION's to judge.
  assert.equal(clonePickProblem("new", "manual campaign", "duplicate"), null);
  // JURO re-uses the publication, px_src included — it cannot go back to the old source.
  assert.match(clonePickProblem("default", highNew, "juro") ?? "", /already on New - Ditus/);
  assert.equal(clonePickProblem("default", highNew, "duplicate"), null);
  assert.equal(clonePickProblem("default", high, "juro"), null);
});
