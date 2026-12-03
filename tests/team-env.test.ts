// The team is chosen by ONE env var read when lib/team.ts loads (NEXT_PUBLIC_ADL_TEAM — inlined by
// the build, a plain runtime read here). These tests load the real modules in a CHILD process per
// team, so they prove the wiring end to end: the session cookie, the store guard, the S3 owner tag.
// Run: node --test tests/team-env.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const lib = (name: string): string => JSON.stringify(pathToFileURL(`${ROOT}lib/${name}`).href);
const SECRET = "team-env-secret-0123456789-0123456789-abcdef";

/** Run a module script under a team's env and return what it printed as JSON. */
function under(team: string | null, script: string, env: Record<string, string> = {}): unknown {
  const childEnv: Record<string, string | undefined> = { ...process.env, AUTH_SECRET: SECRET, ...env };
  if (team === null) delete childEnv.NEXT_PUBLIC_ADL_TEAM;
  else childEnv.NEXT_PUBLIC_ADL_TEAM = team;
  const r = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", script], { env: childEnv, encoding: "utf8", cwd: ROOT });
  assert.equal(r.status, 0, `child failed: ${r.stderr}`);
  return JSON.parse(r.stdout.trim().split(/\r?\n/).pop() ?? "null");
}

const b64u = (s: string) => Buffer.from(s).toString("base64url");
/** A cookie exactly as lib/session signs one — built by hand so a payload WITHOUT a team can exist. */
function cookie(payload: Record<string, unknown>): string {
  const body = b64u(JSON.stringify(payload));
  return `${body}.${createHmac("sha256", SECRET).update(body).digest("base64url")}`;
}
const exp = Math.floor(Date.now() / 1000) + 3600;

const VERIFY = (token: string) => `
  const s = await import(${lib("session.ts")});
  const v = s.verifySession(${JSON.stringify(token)});
  console.log(JSON.stringify(v ? { username: v.username, team: v.team ?? null } : null));
`;
const SIGN = `
  const s = await import(${lib("session.ts")});
  const t = s.signSession({ sub: 1, username: "nazar", role: "owner" });
  console.log(JSON.stringify({ token: t, payload: JSON.parse(Buffer.from(t.split(".")[0], "base64url").toString()) }));
`;

test("every cookie a launcher mints carries its own team", () => {
  const first = under(null, SIGN) as { payload: { team: string } };
  const second = under("glo-02", SIGN) as { payload: { team: string } };
  assert.equal(first.payload.team, "glo-01");
  assert.equal(second.payload.team, "glo-02");
});

test("a cookie of one team is refused by the other team's launcher — even under the same secret", () => {
  const first = (under(null, SIGN) as { token: string }).token;
  const second = (under("glo-02", SIGN) as { token: string }).token;
  assert.deepEqual(under(null, VERIFY(first)), { username: "nazar", team: "glo-01" });
  assert.deepEqual(under("glo-02", VERIFY(second)), { username: "nazar", team: "glo-02" });
  assert.equal(under("glo-02", VERIFY(first)), null);
  assert.equal(under(null, VERIFY(second)), null);
  assert.equal(under("glo-01", VERIFY(second)), null);
});

test("a cookie signed before teams existed stays valid on glo-01 (nobody is logged out) and only there", () => {
  const legacy = cookie({ sub: 7, username: "tima", role: null, iat: exp - 7200, exp });
  assert.deepEqual(under(null, VERIFY(legacy)), { username: "tima", team: null });
  assert.deepEqual(under("glo-01", VERIFY(legacy)), { username: "tima", team: null });
  assert.equal(under("glo-02", VERIFY(legacy)), null);
});

test("renewal keeps the team — a renewed glo-02 cookie still verifies on glo-02", () => {
  const out = under(
    "glo-02",
    `
    const s = await import(${lib("session.ts")});
    const now = Math.floor(Date.now() / 1000);
    const old = { sub: 3, username: "kate", role: null, team: "glo-02", iat: now - 2 * 86400, exp: now - 2 * 86400 + s.SESSION_TTL_SEC };
    const r = s.renewedSessionToken(old, now);
    const v = r ? s.verifySession(r.token) : null;
    console.log(JSON.stringify({ renewed: Boolean(r), team: v?.team ?? null, username: v?.username ?? null }));
  `,
  );
  assert.deepEqual(out, { renewed: true, team: "glo-02", username: "kate" });
});

test("a team name that names no team stops the build's modules from loading at all", () => {
  const r = spawnSync(process.execPath, ["--no-warnings", "--input-type=module", "-e", `await import(${lib("team.ts")});`], {
    env: { ...process.env, NEXT_PUBLIC_ADL_TEAM: "glo-2" },
    encoding: "utf8",
    cwd: ROOT,
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /names no team/);
});

// lib/mongo.ts refuses BEFORE it connects, so a made-up URI is enough: nothing is ever dialled.
const GET_DB = `
  const m = await import(${lib("mongo.ts")});
  try { await m.getDb(); console.log(JSON.stringify("connected")); }
  catch (e) { console.log(JSON.stringify(String(e.message))); }
`;
const NO_DIAL = { MONGODB_URI: "mongodb://127.0.0.1:9/?serverSelectionTimeoutMS=300&connectTimeoutMS=300" };

test("the store: glo-02 refuses the first team's database, glo-01 refuses glo-02's", () => {
  assert.match(String(under("glo-02", GET_DB, { ...NO_DIAL, MONGODB_DB: "gc" })), /is not the GLO-02 launcher's database/);
  assert.match(String(under("glo-02", GET_DB, { ...NO_DIAL, MONGODB_DB: "gc_test" })), /is not the GLO-02 launcher's database/);
  assert.match(String(under(null, GET_DB, { ...NO_DIAL, MONGODB_DB: "gc_glo02" })), /is not the GLO-01 launcher's database/);
  // (the right pairings are tests/team.test.ts teamAllowsDb — past the guard a call would dial out)
});

test("glo-04's cookie is its own: refused by glo-01 and glo-02, theirs (and a pre-team one) refused by it", () => {
  const fourth = under("glo-04", SIGN) as { token: string; payload: { team: string } };
  assert.equal(fourth.payload.team, "glo-04");
  assert.deepEqual(under("glo-04", VERIFY(fourth.token)), { username: "nazar", team: "glo-04" });
  assert.equal(under(null, VERIFY(fourth.token)), null);
  assert.equal(under("glo-02", VERIFY(fourth.token)), null);
  const first = (under(null, SIGN) as { token: string }).token;
  const second = (under("glo-02", SIGN) as { token: string }).token;
  assert.equal(under("glo-04", VERIFY(first)), null);
  assert.equal(under("glo-04", VERIFY(second)), null);
  assert.equal(under("glo-04", VERIFY(cookie({ sub: 7, username: "tima", role: null, iat: exp - 7200, exp }))), null);
});

test("the store: glo-04 refuses every other team's database, and the others refuse gc_glo04", () => {
  for (const db of ["gc", "gc_test", "gc_glo02", "gc_glo02_test"]) {
    assert.match(String(under("glo-04", GET_DB, { ...NO_DIAL, MONGODB_DB: db })), /is not the GLO-04 launcher's database/, db);
  }
  assert.match(String(under(null, GET_DB, { ...NO_DIAL, MONGODB_DB: "gc_glo04" })), /is not the GLO-01 launcher's database/);
  assert.match(String(under("glo-02", GET_DB, { ...NO_DIAL, MONGODB_DB: "gc_glo04" })), /is not the GLO-02 launcher's database/);
});

test("the creative store: glo-01's owner tag is the pre-team one, glo-02's is its own", () => {
  const TAG = `
    const c = await import(${lib("creative-store.ts")});
    console.log(JSON.stringify(c.creativeOwnerTag("alice")));
  `;
  const first = under(null, TAG);
  const second = under("glo-02", TAG);
  const fourth = under("glo-04", TAG);
  assert.equal(first, "c13e915dbcdb"); // sha256("creative-owner:alice").slice(0, 12) — the key every glo-01 object already carries
  assert.match(String(second), /^[0-9a-f]{12}$/);
  assert.notEqual(second, first);
  // glo-04's "alice" is not glo-01's or glo-02's "alice" in the shared bucket
  assert.match(String(fourth), /^[0-9a-f]{12}$/);
  assert.notEqual(fourth, first);
  assert.notEqual(fourth, second);
});

// ---- TikTok (glo-02 since 03.12: «добавь так же тик ток еще в команду гло 2 чтобы они могли на свой тт
// запускать тоже по lion») — the rail rides the team's OWN LION key at the partner's tiktok-weapon ----

const RAIL = `
  const w = await import(${lib("tiktok-weapon.ts")});
  console.log(JSON.stringify(w.tiktokRailEnabled()));
`;

test("the TikTok rail is on for a team that HAS the platform and whose build carries the flag: glo-01 and glo-02, never glo-04", () => {
  const on = { NEXT_PUBLIC_TIKTOK_ENABLED: "1" };
  assert.equal(under(null, RAIL, on), true);
  assert.equal(under("glo-02", RAIL, on), true);
  assert.equal(under("glo-04", RAIL, on), false, "glo-04 was not given TikTok — the flag alone opens nothing");
  // the flag stays the dormancy switch of a team that has the platform
  assert.equal(under("glo-02", RAIL, { NEXT_PUBLIC_TIKTOK_ENABLED: "0" }), false);
  assert.equal(under("glo-02", RAIL, { NEXT_PUBLIC_TIKTOK_ENABLED: "" }), false);
});

/** twAdvertisers() under a team's env with a stubbed fetch: how many requests left, what came back. */
const TW_ADVERTISERS = (status: number, body: unknown) => `
  let calls = 0;
  let bearer = null;
  globalThis.fetch = async (_url, init) => {
    calls++;
    bearer = new Headers(init?.headers).get("authorization");
    return new Response(${JSON.stringify(JSON.stringify(body))}, { status: ${status}, headers: { "content-type": "application/json" } });
  };
  const w = await import(${lib("tiktok-weapon.ts")});
  let rows = null, error = null, errorStatus = null;
  try { rows = (await w.twAdvertisers()).map((a) => a.name); }
  catch (e) { error = String(e.message); errorStatus = e.status ?? null; }
  console.log(JSON.stringify({ calls, bearer, rows, error, errorStatus }));
`;
type TwOut = { calls: number; bearer: string | null; rows: string[] | null; error: string | null; errorStatus: number | null };
const TW_ENV = { LION_TOKEN: "team-key", TIKTOK_WEAPON_TOKEN: "", TIKTOK_WEAPON_BASE: "http://127.0.0.1:9" };
const ONE_ADVERTISER = { advertisers: [{ advertiser_id: "7000000000000000001", name: "TT-GC-HS-GLO-02-BR-1", status: "STATUS_ENABLE", launch_eligible: true }] };

test("tiktok-weapon is asked with the team's own LION key — a build whose LION_ACR names ANOTHER team sends nothing at all", () => {
  // the team's own key: the partner lists the advertisers of that LION user, and only those
  const own = under("glo-02", TW_ADVERTISERS(200, ONE_ADVERTISER), { ...TW_ENV, LION_ACR: "GLO-02" }) as TwOut;
  assert.deepEqual(own, { calls: 1, bearer: "Bearer team-key", rows: ["TT-GC-HS-GLO-02-BR-1"], error: null, errorStatus: null });
  // GLO-01's key (its ACR) on a GLO-02 build would launch TikTok campaigns on the first team's advertisers
  const foreign = under("glo-02", TW_ADVERTISERS(200, ONE_ADVERTISER), { ...TW_ENV, LION_ACR: "GLO-01" }) as TwOut;
  assert.equal(foreign.calls, 0, "nothing leaves the process");
  assert.equal(foreign.rows, null);
  assert.match(String(foreign.error), /lion_team_mismatch/);
  assert.match(String(foreign.error), /built for GLO-02 but LION_ACR is GLO-01/);
  assert.equal(foreign.errorStatus, 403, "a clean refusal for the pump — nothing was sent, nothing is ambiguous");
  // …and the other way round; a dedicated TIKTOK_WEAPON_TOKEN does not get around it
  const reversed = under(null, TW_ADVERTISERS(200, ONE_ADVERTISER), { ...TW_ENV, TIKTOK_WEAPON_TOKEN: "dedicated", LION_ACR: "GLO-02" }) as TwOut;
  assert.equal(reversed.calls, 0);
  assert.match(String(reversed.error), /lion_team_mismatch/);
  // an ACR that names no launcher team (or none at all) is not a mismatch — the first team as it always was
  assert.equal((under(null, TW_ADVERTISERS(200, ONE_ADVERTISER), { ...TW_ENV, LION_ACR: "" }) as TwOut).calls, 1);
  assert.equal((under(null, TW_ADVERTISERS(200, ONE_ADVERTISER), { ...TW_ENV, LION_ACR: "GLO-01" }) as TwOut).calls, 1);
});

test("a key tiktok-weapon does not know (401) says WHOSE key it is and where the team's TikTok accounts are connected", () => {
  // live 03.12: the GLO-02 key → 401 {"error":"invalid api key"} — as GLO-03's was until its accounts were connected
  const out = under("glo-02", TW_ADVERTISERS(401, { error: "invalid api key" }), { ...TW_ENV, LION_ACR: "GLO-02" }) as TwOut;
  assert.equal(out.calls, 1, "a 4xx is never re-asked");
  assert.equal(out.errorStatus, 401);
  assert.match(String(out.error), /^invalid api key — /);
  assert.match(String(out.error), /GLO-02 LION key/);
  assert.match(String(out.error), /tiktok-weapon\.highstakes\.tech/);
  assert.match(String(out.error), /activate them on Lion/);
  // an empty list is the same story one step later: connected, nothing switched on for Lion yet
  const empty = under("glo-02", TW_ADVERTISERS(200, { advertisers: [] }), { ...TW_ENV, LION_ACR: "GLO-02" }) as TwOut;
  assert.match(String(empty.error), /returned no advertisers/);
  assert.match(String(empty.error), /GLO-02/);
});

const NAME_PREVIEW = `
  const l = await import(${lib("tiktok-launch.ts")});
  const landing = "https://choice-flow.org/ht/age-gate/cars/en/";
  console.log(JSON.stringify({
    head: l.tiktokNameHeadPreview({ countries: ["US"], language: "en", landing }),
    link: l.tiktokLandingSegments(landing).map((s) => s.text).join(""),
    given: l.tiktokNameHeadPreview({ acr: "glo-09", countries: ["US"], language: "en", landing }),
  }));
`;

test("until the key's acronym is known a TikTok name / link preview carries the build's OWN team, never the first team's", () => {
  const first = under(null, NAME_PREVIEW) as { head: string; link: string; given: string };
  const second = under("glo-02", NAME_PREVIEW) as { head: string; link: string; given: string };
  assert.equal(first.head, "{HS-____} (GLO-01) [cl|US|EN] (ht/age-gate/cars/en/)");
  assert.match(first.link, /&mb=glo-01&pixel=/);
  assert.equal(second.head, "{HS-____} (GLO-02) [cl|US|EN] (ht/age-gate/cars/en/)");
  assert.match(second.link, /&mb=glo-02&pixel=/);
  // the acronym LION bound to the key wins whenever it is known
  assert.equal(second.given, "{HS-____} (GLO-09) [cl|US|EN] (ht/age-gate/cars/en/)");
});
