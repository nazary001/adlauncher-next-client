// lib/team.ts — the one place that says what a team may use. Run: node --test tests/team.test.ts
// Excluded from the app's tsconfig — the explicit .ts import below is a Node requirement.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  DEFAULT_TEAM,
  campaignNameAcr,
  foreignTeamAcr,
  hsGeoRails,
  judgeCampaign,
  routeNeed,
  teamAcrProblem,
  teamAllowsDb,
  teamAllowsJob,
  teamAllowsPath,
  teamConfig,
  teamHsToolAccount,
  toolSessionsWhere,
  teamHas,
  teamMayUseCampaign,
  teamNamespace,
  teamOwnsProfile,
} from "../lib/team.ts";

const GLO1 = teamConfig("glo-01");
const GLO2 = teamConfig("glo-02");

test("teamConfig: unset is the first team, a typo is refused instead of silently becoming it", () => {
  assert.equal(teamConfig(undefined).id, DEFAULT_TEAM);
  assert.equal(teamConfig("").id, DEFAULT_TEAM);
  assert.equal(teamConfig("  ").id, DEFAULT_TEAM);
  assert.equal(teamConfig("glo-02").id, "glo-02");
  assert.equal(teamConfig(" GLO-02 ").id, "glo-02");
  assert.throws(() => teamConfig("glo-2"), /names no team/);
  assert.throws(() => teamConfig("glo-03"), /names no team/);
});

test("glo-01 keeps everything it had; glo-02 is HS through LION or TOOL on Facebook — and, of the platforms, TikTok (03.12)", () => {
  assert.deepEqual([...GLO1.partners], ["br", "in", "us", "av", "vc"]);
  assert.equal(GLO1.defaultPartner, "in");
  assert.deepEqual([...GLO1.hsChannels], ["lion", "token", "tool"]);
  assert.deepEqual([...GLO2.partners], ["br"]);
  assert.equal(GLO2.defaultPartner, "br");
  // TOOL for glo-02 (owner ask 09.11: «реализуй им на выбор тоже чтобы было tool и так как есть сейчас по
  // лиону») — its own TOOL key (TOOL team 3, sessions GLO-HS-02-*). Still no FB token of its own.
  assert.deepEqual([...GLO2.hsChannels], ["lion", "tool"]);
  assert.equal(teamHas("channel:tool", GLO2), true);
  assert.equal(teamHas("channel:token", GLO2), false);
  // the TOOL session console stays the first team's owner tool — glo-02 manages its sessions in TOOL itself
  assert.equal(teamHas("tool:sessions", GLO2), false);
  // TikTok for glo-02 (owner ask 03.12: «нужно теперь туда добавить еще и тик ток … чтобы они могли на свой
  // тт запускать тоже по lion») — the one platform tab next to Facebook. Google and Snapchat stay the first team's.
  assert.deepEqual([...GLO2.platforms], ["tiktok"]);
  assert.equal(teamHas("platform:tiktok", GLO2), true);
  assert.equal(teamHas("platform:google", GLO2), false);
  assert.equal(teamHas("platform:snap", GLO2), false);
  assert.deepEqual([...GLO2.ownerTools], ["accounts", "users"]);
  // Team logins (owner ask 20.10): every team's owners manage their own logins from the launcher.
  assert.ok(GLO1.ownerTools.includes("users"));
  assert.equal(GLO2.pagesRegistry, false);
  assert.equal(GLO2.toolsDirectory, false);
  assert.equal(GLO2.hsCreativesNote, false);
  assert.equal(GLO1.hsCreativesNote, true);
  assert.equal(teamHas("graph", GLO2), false);
  assert.equal(teamHas("fbTokens", GLO2), false);
  assert.equal(teamHas("platform:any", GLO2), true);
  assert.equal(teamHas("legacyBlob", GLO2), false);
  assert.equal(teamHas("partner:br", GLO2), true);
  for (const need of ["graph", "fbTokens", "platform:any", "legacyBlob", "channel:token", "channel:tool", "tool:sessions"] as const) {
    assert.equal(teamHas(need, GLO1), true, need);
  }
});

test("AV keys registered in ActiveView: glo-01 av001…av800 (av201–av300 made by AV 21.10, av301–av400 added 27.10, av401–av600 added 28.10, av601–av800 added 06.11), glo-02 none", () => {
  assert.equal(GLO1.avKeysRegistered, 800);
  assert.equal(GLO2.avKeysRegistered, 0, "glo-02 has no AV partner — nothing launchable");
});

test("the HS cabinets a TOOL session may launch into, by name: GC-HS-* on glo-01, DRGC-VD-C1-BR-* on glo-02 — never a persona's personal account", () => {
  // glo-01: 302/302 HS accounts are GC-HS-…; a TOOL session carrying another partner's (GC-AV-LA-*) must not light HS
  assert.equal(teamHsToolAccount("GC-HS-VD-C1-BR-1", GLO1), true);
  assert.equal(teamHsToolAccount(" gc-hs-x ", GLO1), true);
  assert.equal(teamHsToolAccount("GC-AV-LA-565", GLO1), false);
  assert.equal(teamHsToolAccount("DRGC-VD-C1-BR-583", GLO1), false);
  // glo-02: TOOL team 3 (09.11) — 51 DRGC-VD-C1-BR-* + one personal account per GLO-HS-02-n session
  assert.equal(teamHsToolAccount("DRGC-VD-C1-BR-583", GLO2), true);
  assert.equal(teamHsToolAccount("drgc-vd-c1-br-608", GLO2), true);
  assert.equal(teamHsToolAccount("Адель Иванова", GLO2), false);
  assert.equal(teamHsToolAccount("Bobi Mim", GLO2), false);
  assert.equal(teamHsToolAccount("GC-HS-VD-C1-BR-1", GLO2), false);
  assert.equal(teamHsToolAccount("", GLO2), false);
  assert.equal(teamHsToolAccount(null, GLO2), false);
});

test("sentences that send a buyer elsewhere name only what the team has: the session console, the geo rails", () => {
  assert.equal(toolSessionsWhere(GLO1), "Ads Manager sessions");
  assert.equal(toolSessionsWhere(GLO2), "TOOL (tool.gctracking.xyz)");
  assert.equal(hsGeoRails(GLO1), "LION API or FB Token");
  assert.equal(hsGeoRails(GLO2), "LION API");
});

// ---- every route and page of the app is classified -------------------------------------------------

const APP_DIR = fileURLToPath(new URL("../app", import.meta.url));

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === "route.ts" || e.name === "page.tsx") out.push(p);
  }
  return out;
}

/** app/(app)/google/clone/page.tsx → /google/clone · app/api/tool-sessions/[id]/route.ts → /api/tool-sessions/x */
function urlOf(file: string): string {
  const segs = path
    .relative(APP_DIR, path.dirname(file))
    .split(path.sep)
    .filter((s) => s && !/^\(.*\)$/.test(s))
    .map((s) => (/^\[.*\]$/.test(s) ? "x" : s));
  return `/${segs.join("/")}`;
}

const ROUTES = walk(APP_DIR).map(urlOf).sort();

test("every route and page under app/ has a row in lib/team.ts", () => {
  assert.ok(ROUTES.length > 100, `walked ${ROUTES.length} routes`);
  const unknown = ROUTES.filter((r) => routeNeed(r) === null);
  assert.deepEqual(unknown, [], "classify these in lib/team.ts (API_NEEDS / PAGE_NEEDS)");
});

test("glo-01 reaches every route of the app — nothing changes for the first team", () => {
  assert.deepEqual(ROUTES.filter((r) => !teamAllowsPath(r, GLO1)), []);
  assert.equal(teamAllowsPath("/api/some-route-added-later", GLO1), true);
});

test("glo-02 reaches exactly the HS surface — LION, and TOOL launches / clones (09.11) — and the TikTok boards (03.12)", () => {
  const allowed = ROUTES.filter((r) => teamAllowsPath(r, GLO2));
  assert.deepEqual(allowed, [
    "/",
    "/accounts",
    "/api/acct-assignments",
    "/api/acct-limit",
    "/api/auth/login",
    "/api/auth/logout",
    "/api/auth/session",
    "/api/creatives",
    "/api/hs-tasks",
    "/api/hs/activate",
    "/api/hs/duplicate",
    "/api/hs/jurar",
    "/api/hs/launch",
    "/api/hs/page-volume",
    "/api/hs/pixels",
    "/api/hs/profile-data",
    "/api/hs/profile-health",
    "/api/hs/profiles",
    "/api/hs/sources",
    "/api/hs/status",
    "/api/hs/tool-duplicate",
    "/api/hs/tool-launch",
    "/api/launch-queue",
    "/api/launch-queue/cron",
    "/api/launch-queue/pump",
    "/api/team",
    "/api/templates",
    "/api/templates/x",
    "/api/templates/x/use",
    "/api/tiktok-tasks",
    "/api/tiktok/advertisers",
    "/api/tiktok/clone",
    "/api/tiktok/config",
    "/api/tiktok/dataset",
    "/api/tiktok/identity-image",
    "/api/tiktok/juro",
    "/api/tiktok/landings",
    "/api/tiktok/launch",
    "/api/tiktok/sources",
    "/api/tiktok/status",
    "/api/tool/ready",
    "/api/users",
    "/api/users/x",
    "/api/wave-status",
    "/clone",
    "/login",
    "/tiktok",
    "/tiktok/clone",
    "/users",
  ]);
});

test("a held wave can be asked about on every team: the HS clone boards hold a LION wave whose answer was lost", () => {
  // components/hs-clone-board.tsx asks GET /api/wave-status?rail=hs — a LION-only team that could not
  // reach it kept such a wave's rows held forever (found on the live GLO-02 launcher, 12.10).
  assert.equal(routeNeed("/api/wave-status"), "always");
  assert.equal(teamAllowsPath("/api/wave-status", GLO1), true);
  assert.equal(teamAllowsPath("/api/wave-status", GLO2), true);
});

test("glo-02: the other partners, channels, platforms (Google, Snapchat) and owner tools are refused; unknown APIs fail closed", () => {
  for (const p of [
    "/api/launch",
    "/api/clone/run",
    "/api/adaccounts",
    "/api/fanpages/volume",
    "/api/gcm",
    "/api/aif/launch",
    "/api/av/launch",
    "/api/vc/launch",
    "/api/vc/adaccounts",
    "/api/hs/token-launch",
    "/api/hs/token-duplicate",
    "/api/hs/token-jurar",
    "/api/hs/token-status",
    "/api/hs/token-cron",
    "/api/tool-sessions",
    "/api/tool-sessions/abc/check",
    "/api/tool-sessions/jobs/7",
    "/api/fb-tokens/signers",
    "/api/google/launch",
    "/api/google/clone",
    "/api/google-tasks",
    "/api/snap/launch",
    "/api/snap-tasks",
    // a look-alike of the TikTok API is not the TikTok API — an unclassified route fails closed
    "/api/tiktok-thing",
    "/api/launch-tasks",
    "/api/auto-landings/1/prepare-launch",
    "/api/blob-upload",
    "/api/some-route-added-later",
    "/google",
    "/google/clone",
    "/snap",
    "/snap/clone",
    "/snap/keys",
    "/tokens",
    "/sessions",
    "/auto-landings",
    "/av/keys",
  ]) {
    assert.equal(teamAllowsPath(p, GLO2), false, p);
  }
});

test("a path is matched by whole segments, with or without a trailing slash", () => {
  assert.equal(routeNeed("/api/hs/launch"), "partner:br");
  assert.equal(routeNeed("/api/hs-tasks"), "partner:br");
  assert.equal(routeNeed("/api/hs/token-launch"), "channel:token");
  assert.equal(routeNeed("/api/launch"), "partner:in");
  assert.equal(routeNeed("/api/launch/"), "partner:in");
  assert.equal(routeNeed("/api/launch-queue/pump"), "always");
  assert.equal(routeNeed("/api/launch-tasks"), "graph");
  assert.equal(routeNeed("/api/tool/ready"), "channel:tool");
  assert.equal(routeNeed("/api/hs/tool-duplicate"), "channel:tool");
  // the TOOL session console's API follows its page (/sessions): an owner tool, not the launch channel
  assert.equal(routeNeed("/api/tool-sessions/jobs/7"), "tool:sessions");
  assert.equal(routeNeed("/api/tool-sessions"), "tool:sessions");
  assert.equal(routeNeed("/"), "always");
  // assets and framework internals are not pages of ours — never refused
  assert.equal(routeNeed("/icon.svg"), null);
  assert.equal(teamAllowsPath("/icon.svg", GLO2), true);
  assert.equal(teamAllowsPath("/_next/webpack-hmr", GLO2), true);
  // a look-alike prefix is not the page
  assert.equal(routeNeed("/google-thing"), null);
});

test("launch queue: glo-02 may hand over and run hs.lion and hs.tool — never the token rail", () => {
  assert.equal(teamAllowsJob("hs", "hs.lion", GLO2), true);
  assert.equal(teamAllowsJob("hs", "hs.tool", GLO2), true);
  for (const [scope, kind] of [
    ["hs", "hs.token"],
    ["hs", "mo.launch"],
    ["hs", "nonsense"],
    ["mo", "mo.launch"],
    ["mo", "fb.clone"],
    ["aif", "aif.launch"],
    ["aif", "fb.clone"],
    ["av", "av.launch"],
    ["vc", "vc.launch"],
    ["mo", "hs.lion"],
    ["xx", "hs.lion"],
  ] as const) {
    assert.equal(teamAllowsJob(scope, kind, GLO2), false, `${scope}/${kind}`);
  }
  for (const [scope, kind] of [
    ["hs", "hs.lion"],
    ["hs", "hs.token"],
    ["hs", "hs.tool"],
    ["mo", "mo.launch"],
    ["mo", "fb.clone"],
    ["aif", "aif.launch"],
    ["aif", "fb.clone"],
    ["av", "av.launch"],
    ["av", "fb.clone"],
    ["vc", "vc.launch"],
    ["vc", "fb.clone"],
  ] as const) {
    assert.equal(teamAllowsJob(scope, kind, GLO1), true, `${scope}/${kind}`);
  }
  assert.equal(teamAllowsJob("mo", "hs.lion", GLO1), false);
  assert.equal(teamAllowsJob("hs", "mo.launch", GLO1), false);
});

test("launch queue, the 09.10 kinds: glo-02 runs the LION duplicate / JURO submits, the TOOL clones (09.11), their follow-ups and the TikTok kinds (03.12) — never the token rails, Google or Snapchat; glo-01 everything, each scope its own kinds", () => {
  for (const kind of ["hs.dup", "hs.jurar", "hs.dup.follow", "hs.jurar.follow", "hs.tooldup", "tool.follow"]) {
    assert.equal(teamAllowsJob("hs", kind, GLO2), true, `glo-02 hs/${kind}`);
  }
  for (const kind of ["hs.tokendup", "hs.tokenjurar"]) assert.equal(teamAllowsJob("hs", kind, GLO2), false, `glo-02 hs/${kind}`);
  // TikTok (03.12): the fresh launch, the clone, JURO and the follow-up that settles a sent task
  for (const kind of ["tt.launch", "tt.clone", "tt.juro", "tt.follow"]) assert.equal(teamAllowsJob("tt", kind, GLO2), true, `glo-02 tt/${kind}`);
  for (const [scope, kind] of [
    ["sn", "sn.launch"],
    ["gg", "gg.clone"],
    ["gg", "gg.launch"],
    ["gg", "gg.juro"],
    // the TikTok lane carries TikTok kinds only, and no other lane carries them
    ["tt", "gg.launch"],
    ["tt", "sn.launch"],
    ["tt", "hs.lion"],
    ["tt", "nonsense"],
    ["gg", "tt.launch"],
    ["hs", "tt.launch"],
    ["mo", "tool.follow"],
  ] as const) {
    assert.equal(teamAllowsJob(scope, kind, GLO2), false, `glo-02 ${scope}/${kind}`);
  }
  for (const [scope, kind] of [
    ["hs", "hs.dup"],
    ["hs", "hs.jurar"],
    ["hs", "hs.tokendup"],
    ["hs", "hs.tokenjurar"],
    ["hs", "hs.tooldup"],
    ["hs", "hs.dup.follow"],
    ["hs", "hs.jurar.follow"],
    ["hs", "tool.follow"],
    ["mo", "tool.follow"],
    ["aif", "tool.follow"],
    ["av", "tool.follow"],
    ["sn", "sn.launch"],
    ["gg", "gg.launch"],
    ["gg", "gg.clone"],
    ["gg", "gg.juro"],
    ["tt", "tt.launch"],
    ["tt", "tt.clone"],
    ["tt", "tt.juro"],
    ["tt", "tt.follow"],
  ] as const) {
    assert.equal(teamAllowsJob(scope, kind, GLO1), true, `glo-01 ${scope}/${kind}`);
  }
  // a scope admits its own kinds only — a kind can never ride another scope's lane
  assert.equal(teamAllowsJob("sn", "gg.clone", GLO1), false);
  assert.equal(teamAllowsJob("gg", "hs.dup", GLO1), false);
  assert.equal(teamAllowsJob("mo", "tt.follow", GLO1), false);
  assert.equal(teamAllowsJob("tt", "sn.launch", GLO1), false);
  assert.equal(teamAllowsJob("mo", "sn.launch", GLO1), false);
});

test("LION profiles: each team owns its own prefix, the un-prefixed pools stay with glo-01", () => {
  // the company-wide list both keys returned on 08.10
  const live = [
    "glo-01-39", "glo-01-41", "glo-01-42", "glo-01-43", "glo-01-46", "glo-01-48", "glo-01-49", "glo-01-50",
    "glo-01-51", "glo-01-52", "glo-01-57", "glo-01-58", "glo-01-59", "glo-01-60", "glo-01-66", "glo-01-67",
    "glo-01-68", "globecoders-RENT-5", "globecoders-RENT-6", "globecoders-RENT-T4Y-7", "globecoders-RENT-T4Y-8",
    "glo-02-1", "glo-02-2", "glo-02-3", "glo-02-4", "glo-02-5",
  ];
  assert.deepEqual(live.filter((s) => teamOwnsProfile(s, GLO2)), ["glo-02-1", "glo-02-2", "glo-02-3", "glo-02-4", "glo-02-5"]);
  const glo1 = live.filter((s) => teamOwnsProfile(s, GLO1));
  assert.equal(glo1.length, 21);
  assert.ok(!glo1.some((s) => s.startsWith("glo-02-")));
  // no profile belongs to both, none is orphaned
  for (const s of live) assert.equal(Number(teamOwnsProfile(s, GLO1)) + Number(teamOwnsProfile(s, GLO2)), 1, s);
  // a third team's profiles belong to neither; junk belongs to nobody
  assert.equal(teamOwnsProfile("glo-03-1", GLO1), false);
  assert.equal(teamOwnsProfile("glo-03-1", GLO2), false);
  assert.equal(teamOwnsProfile("GLO-02-9", GLO2), true);
  assert.equal(teamOwnsProfile(" glo-02-9 ", GLO2), true);
  assert.equal(teamOwnsProfile("glo-020-1", GLO2), false);
  assert.equal(teamOwnsProfile("", GLO1), false);
  assert.equal(teamOwnsProfile("", GLO2), false);
});

test("campaign names: the acronym LION stamps at the head, and only there", () => {
  assert.equal(campaignNameAcr("[06/10] (GLO-01) API - (#ADX [HIGH]) - [US] - tima"), "GLO-01");
  assert.equal(campaignNameAcr("[20/08] (glo-02) API (CLONE) - (#ADX [HIGH]) - [MX] - x"), "GLO-02");
  assert.equal(campaignNameAcr("  [01/01] (GLO-01) API - JURO - (META ADX) - [BR] - y"), "GLO-01");
  assert.equal(campaignNameAcr("[06/10] (ABC-3) API - z"), "ABC-3");
  assert.equal(campaignNameAcr("Summer sale 2026"), null);
  assert.equal(campaignNameAcr("my copy of (GLO-01) winner"), null);
  assert.equal(campaignNameAcr(""), null);
  assert.equal(campaignNameAcr(null), null);
});

test("foreignTeamAcr: the OTHER launcher team a source name says it came from (a TOOL clone reads its source through the team's own TOOL sessions, which never see another team's accounts)", () => {
  const G1 = "[06/10] (GLO-01) API - (#ADX [HIGH]) - [US] - a";
  const G2 = "[06/10] (GLO-02) API (CLONE) - (#ADX [HIGH]) - [BR] - GCL TOOL - b";
  assert.equal(foreignTeamAcr(G1, GLO2), "GLO-01");
  assert.equal(foreignTeamAcr(G2, GLO1), "GLO-02");
  // the team's own, a non-launcher acronym, a hand-made name — nothing to say
  assert.equal(foreignTeamAcr(G2, GLO2), null);
  assert.equal(foreignTeamAcr(G1, GLO1), null);
  assert.equal(foreignTeamAcr("[06/10] (ABC-03) API - c", GLO2), null);
  assert.equal(foreignTeamAcr("Summer sale 2026", GLO2), null);
  assert.equal(foreignTeamAcr(null, GLO2), null);
});

test("whose campaign: glo-02 must prove a campaign is its own, glo-01 only loses the other launcher team's", () => {
  const G1 = "[06/10] (GLO-01) API - (#ADX [HIGH]) - [US] - a";
  const G2 = "[06/10] (GLO-02) API - (#ADX [HIGH]) - [US] - b";
  const THIRD = "[06/10] (ABC-03) API - c";
  const HAND = "made by hand in Ads Manager";
  // glo-02 — strict
  assert.equal(judgeCampaign(G2, "GLO-02", null, GLO2), "own");
  assert.equal(judgeCampaign(G1, "GLO-02", null, GLO2), "foreign");
  assert.equal(judgeCampaign(G1, "GLO-02", true, GLO2), "foreign"); // the name speaks first
  assert.equal(judgeCampaign(HAND, "GLO-02", true, GLO2), "own");
  assert.equal(judgeCampaign(HAND, "GLO-02", false, GLO2), "foreign");
  assert.equal(judgeCampaign(HAND, "GLO-02", null, GLO2), "unknown");
  assert.equal(judgeCampaign(THIRD, "GLO-02", false, GLO2), "foreign");
  assert.equal(judgeCampaign(THIRD, "GLO-02", true, GLO2), "own");
  // glo-01 — exactly as before, minus the other launcher team's campaigns
  assert.equal(judgeCampaign(G1, "GLO-01", null, GLO1), "own");
  assert.equal(judgeCampaign(G2, "GLO-01", null, GLO1), "foreign");
  assert.equal(judgeCampaign(HAND, "GLO-01", null, GLO1), "own");
  assert.equal(judgeCampaign(THIRD, "GLO-01", null, GLO1), "own");
  assert.equal(judgeCampaign(HAND, "GLO-01", false, GLO1), "own");
  // who may use what
  assert.deepEqual((["own", "foreign", "unknown"] as const).map((v) => teamMayUseCampaign(v, GLO2)), [true, false, false]);
  assert.deepEqual((["own", "foreign", "unknown"] as const).map((v) => teamMayUseCampaign(v, GLO1)), [true, false, true]);
});

test("a LION key of the other team is refused; an ACR that names no team is not judged", () => {
  assert.equal(teamAcrProblem("GLO-01", GLO1), null);
  assert.equal(teamAcrProblem("glo-02", GLO2), null);
  assert.match(String(teamAcrProblem("GLO-01", GLO2)), /lion_team_mismatch/);
  assert.match(String(teamAcrProblem("GLO-02", GLO1)), /lion_team_mismatch/);
  assert.equal(teamAcrProblem("", GLO2), null);
  assert.equal(teamAcrProblem("ACME", GLO2), null);
});

test("each team runs on its own database", () => {
  for (const db of ["gc", "gc_test"]) {
    assert.equal(teamAllowsDb(db, GLO1), true, db);
    assert.equal(teamAllowsDb(db, GLO2), false, db);
  }
  for (const db of ["gc_glo02", "gc_glo02_test", "gc_glo-02", "GC_GLO02"]) {
    assert.equal(teamAllowsDb(db, GLO2), true, db);
    assert.equal(teamAllowsDb(db, GLO1), false, db);
  }
  assert.equal(teamAllowsDb("gc_glo03", GLO2), false);
  assert.equal(teamAllowsDb("", GLO2), false);
});

test("the first team's store namespace is empty — its S3 keys stay what they were", () => {
  assert.equal(teamNamespace(GLO1), "");
  assert.equal(teamNamespace(GLO2), "glo-02");
});

// ---- GLO-04 (owner ask 26.11: «сделать лаунчер новый так же как мы под гло 2 сделали только под гло 4») ----

const GLO4 = teamConfig("glo-04");

test("glo-04 is a team of its own: named exactly, no near-miss becomes it", () => {
  assert.equal(teamConfig("glo-04").id, "glo-04");
  assert.equal(teamConfig(" GLO-04 ").id, "glo-04");
  assert.equal(GLO4.label, "GLO-04");
  assert.throws(() => teamConfig("glo-4"), /names no team/);
  assert.throws(() => teamConfig("glo04"), /names no team/);
});

test("glo-04 is GLO-02 as it started: HS through LION only, Facebook only, its own logins — no TOOL, no FB token", () => {
  assert.deepEqual([...GLO4.partners], ["br"]);
  assert.equal(GLO4.defaultPartner, "br");
  assert.deepEqual([...GLO4.hsChannels], ["lion"]);
  assert.deepEqual([...GLO4.platforms], []);
  assert.deepEqual([...GLO4.ownerTools], ["accounts", "users"]);
  assert.equal(GLO4.pagesRegistry, false);
  assert.equal(GLO4.toolsDirectory, false);
  assert.equal(GLO4.sharedPools, false);
  assert.equal(GLO4.openApi, false);
  assert.equal(GLO4.strictCampaigns, true);
  // what GLO-02's card has, GLO-04's has: the ready landings, no LION creatives note, business accounts only
  assert.equal(GLO4.hsReadyLinks, true);
  assert.equal(GLO4.hsCreativesNote, false);
  assert.equal(GLO4.personalAccounts, false);
  assert.equal(GLO4.avKeysRegistered, 0);
  assert.equal(GLO4.cityTargeting, false);
  for (const need of ["channel:tool", "channel:token", "graph", "fbTokens", "platform:any", "legacyBlob", "tool:sessions", "tool:tokens", "cities"] as const) {
    assert.equal(teamHas(need, GLO4), false, need);
  }
  for (const need of ["partner:br", "tool:accounts", "tool:users", "always"] as const) assert.equal(teamHas(need, GLO4), true, need);
  assert.equal(toolSessionsWhere(GLO4), "TOOL (tool.gctracking.xyz)");
  assert.equal(hsGeoRails(GLO4), "LION API");
});

test("glo-04 has no TOOL rail — no TOOL-listed account is ever its HS one", () => {
  for (const name of ["DRGC-VD-C1-BR-583", "GC-HS-VD-C1-BR-1", "GLO-HS-04-1", "anything", "", null]) {
    assert.equal(teamHsToolAccount(name, GLO4), false, String(name));
  }
});

test("glo-04 reaches exactly the HS surface through LION — GLO-02's routes minus TOOL's and TikTok's", () => {
  const allowed = ROUTES.filter((r) => teamAllowsPath(r, GLO4));
  const tool = ["/api/hs/tool-duplicate", "/api/hs/tool-launch", "/api/tool/ready"];
  // GLO-02 got the TikTok boards on 03.12; GLO-04 was not asked for them
  const tiktok = ROUTES.filter((r) => r === "/tiktok" || r.startsWith("/tiktok/") || r === "/api/tiktok-tasks" || r.startsWith("/api/tiktok/"));
  assert.equal(tiktok.length, 13, "the walk sees every TikTok route");
  assert.deepEqual(allowed, ROUTES.filter((r) => teamAllowsPath(r, GLO2) && !tool.includes(r) && !tiktok.includes(r)));
  assert.ok(allowed.includes("/api/hs/launch") && allowed.includes("/api/hs/duplicate") && allowed.includes("/api/hs/jurar"));
  assert.ok(allowed.includes("/users") && allowed.includes("/accounts") && allowed.includes("/clone"));
  for (const p of [
    ...tool,
    "/api/tool-sessions",
    "/api/hs/token-launch",
    "/api/hs/token-cron",
    "/api/fb-tokens/signers",
    "/api/launch",
    "/api/clone/run",
    "/api/aif/launch",
    "/api/av/launch",
    "/api/vc/launch",
    "/api/google/launch",
    "/api/tiktok/launch",
    "/api/tiktok-tasks",
    "/api/snap/launch",
    "/api/geo/cities",
    "/api/blob-upload",
    "/api/some-route-added-later",
    "/tokens",
    "/sessions",
    "/auto-landings",
    "/av/keys",
    "/google",
    "/tiktok",
    "/tiktok/clone",
    "/snap",
  ]) {
    assert.equal(teamAllowsPath(p, GLO4), false, p);
  }
});

test("launch queue on glo-04: the LION submits and their follow-ups only — never TOOL, a token rail, another partner or a platform", () => {
  for (const kind of ["hs.lion", "hs.dup", "hs.jurar", "hs.dup.follow", "hs.jurar.follow"]) {
    assert.equal(teamAllowsJob("hs", kind, GLO4), true, `glo-04 hs/${kind}`);
  }
  for (const [scope, kind] of [
    ["hs", "hs.tool"],
    ["hs", "hs.tooldup"],
    ["hs", "tool.follow"],
    ["hs", "hs.token"],
    ["hs", "hs.tokendup"],
    ["hs", "hs.tokenjurar"],
    ["hs", "nonsense"],
    ["mo", "mo.launch"],
    ["aif", "aif.launch"],
    ["av", "av.launch"],
    ["vc", "vc.launch"],
    ["sn", "sn.launch"],
    ["gg", "gg.launch"],
    ["tt", "tt.launch"],
    ["tt", "tt.clone"],
    ["tt", "tt.juro"],
    ["tt", "tt.follow"],
    ["xx", "hs.lion"],
  ] as const) {
    assert.equal(teamAllowsJob(scope, kind, GLO4), false, `glo-04 ${scope}/${kind}`);
  }
});

test("LION profiles with GLO-04 in the list: each of the three teams owns its own prefix, glo-03's belong to no launcher", () => {
  // the company-wide list of 26.11 (21 rows, no glo-04-* yet) plus the profiles HS will add for GLO-04
  const live = [
    "glo-01-88", "glo-01-89", "glo-01-90", "globecoders-RENT-5", "globecoders-RENT-6", "globecoders-RENT-T4Y-7",
    "glo-02-1", "glo-02-2", "glo-02-3",
    "glo-04-1", "glo-04-2", "glo-04-10",
  ];
  assert.deepEqual(live.filter((s) => teamOwnsProfile(s, GLO4)), ["glo-04-1", "glo-04-2", "glo-04-10"]);
  assert.ok(!live.filter((s) => teamOwnsProfile(s, GLO1)).some((s) => s.startsWith("glo-04-")));
  assert.ok(!live.filter((s) => teamOwnsProfile(s, GLO2)).some((s) => s.startsWith("glo-04-")));
  for (const s of live) {
    assert.equal(Number(teamOwnsProfile(s, GLO1)) + Number(teamOwnsProfile(s, GLO2)) + Number(teamOwnsProfile(s, GLO4)), 1, s);
  }
  for (const t of [GLO1, GLO2, GLO4]) assert.equal(teamOwnsProfile("glo-03-1", t), false, t.id);
  assert.equal(teamOwnsProfile("GLO-04-3", GLO4), true);
  assert.equal(teamOwnsProfile(" glo-04-3 ", GLO4), true);
  assert.equal(teamOwnsProfile("glo-040-1", GLO4), false);
  assert.equal(teamOwnsProfile("globecoders-RENT-5", GLO4), false);
  assert.equal(teamOwnsProfile("", GLO4), false);
});

test("campaigns with GLO-04 in the company: a GLO-04 campaign is foreign to GLO-01 and GLO-02, theirs to GLO-04", () => {
  const G1 = "[06/10] (GLO-01) API - (#ADX [HIGH]) - [US] - a";
  const G2 = "[06/10] (GLO-02) API - (#ADX [HIGH]) - [US] - b";
  const G4 = "[26/11] (GLO-04) API - (#ADX [HIGH]) - [BR] - d";
  const THIRD = "[06/10] (GLO-03) API - c";
  const HAND = "made by hand in Ads Manager";
  // glo-04 — strict, like glo-02
  assert.equal(judgeCampaign(G4, "GLO-04", null, GLO4), "own");
  assert.equal(judgeCampaign(G1, "GLO-04", true, GLO4), "foreign"); // the name speaks first
  assert.equal(judgeCampaign(G2, "GLO-04", true, GLO4), "foreign");
  assert.equal(judgeCampaign(HAND, "GLO-04", true, GLO4), "own");
  assert.equal(judgeCampaign(HAND, "GLO-04", false, GLO4), "foreign");
  assert.equal(judgeCampaign(HAND, "GLO-04", null, GLO4), "unknown");
  assert.equal(judgeCampaign(THIRD, "GLO-04", false, GLO4), "foreign");
  // the other launchers lose GLO-04's campaigns too
  assert.equal(judgeCampaign(G4, "GLO-01", null, GLO1), "foreign");
  assert.equal(judgeCampaign(G4, "GLO-02", true, GLO2), "foreign");
  assert.deepEqual((["own", "foreign", "unknown"] as const).map((v) => teamMayUseCampaign(v, GLO4)), [true, false, false]);
  // a TOOL clone source of another launcher team is named as such on every team
  assert.equal(foreignTeamAcr(G4, GLO1), "GLO-04");
  assert.equal(foreignTeamAcr(G4, GLO2), "GLO-04");
  assert.equal(foreignTeamAcr(G2, GLO4), "GLO-02");
  assert.equal(foreignTeamAcr(G1, GLO4), "GLO-01");
  assert.equal(foreignTeamAcr(G4, GLO4), null);
  assert.equal(foreignTeamAcr(THIRD, GLO4), null); // GLO-03 is not a launcher team
});

test("glo-04's LION key is GLO-04's: another team's key is refused on its build, its key on theirs", () => {
  assert.equal(teamAcrProblem("GLO-04", GLO4), null);
  assert.equal(teamAcrProblem("glo-04", GLO4), null);
  assert.match(String(teamAcrProblem("GLO-02", GLO4)), /lion_team_mismatch — this launcher is built for GLO-04 but LION_ACR is GLO-02/);
  assert.match(String(teamAcrProblem("GLO-01", GLO4)), /lion_team_mismatch/);
  assert.match(String(teamAcrProblem("GLO-04", GLO1)), /lion_team_mismatch/);
  assert.match(String(teamAcrProblem("GLO-04", GLO2)), /lion_team_mismatch/);
});

test("glo-04 runs on gc_glo04 (gc_glo04_test on the bench) and nothing else; no other team runs on it", () => {
  for (const db of ["gc_glo04", "gc_glo04_test", "GC_GLO04"]) {
    assert.equal(teamAllowsDb(db, GLO4), true, db);
    assert.equal(teamAllowsDb(db, GLO1), false, db);
    assert.equal(teamAllowsDb(db, GLO2), false, db);
  }
  for (const db of ["gc", "gc_test", "gc_glo02", "gc_glo02_test", "gc_glo03", ""]) assert.equal(teamAllowsDb(db, GLO4), false, db);
  assert.equal(teamNamespace(GLO4), "glo-04");
});

test("VC (ValueClick, 23.10 / clones 05.11): glo-01 only; its scope queues its launch (token or TOOL), its clones (fb.clone) and a TOOL follow-up — no other rail's kind", () => {
  assert.equal(routeNeed("/api/vc/launch"), "partner:vc");
  assert.equal(routeNeed("/api/vc"), "partner:vc");
  assert.equal(teamAllowsPath("/api/vc/fanpages", GLO1), true);
  assert.equal(teamAllowsPath("/api/vc/fanpages", GLO2), false);
  assert.equal(teamAllowsJob("vc", "vc.launch", GLO1), true);
  assert.equal(teamAllowsJob("vc", "tool.follow", GLO1), true);
  assert.equal(teamAllowsJob("vc", "fb.clone", GLO1), true);
  for (const kind of ["mo.launch", "av.launch", "hs.lion"]) assert.equal(teamAllowsJob("vc", kind, GLO1), false, `vc/${kind}`);
  for (const scope of ["mo", "aif", "av", "hs"]) assert.equal(teamAllowsJob(scope, "vc.launch", GLO1), false, `${scope}/vc.launch`);
  assert.equal(teamAllowsJob("vc", "vc.launch", GLO2), false);
});
