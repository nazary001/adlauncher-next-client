# Teams — one codebase, one launcher per team

Since 08.10.2026 the launcher serves more than one team. The code is the same; a **build** belongs to
exactly one team, chosen by `NEXT_PUBLIC_ADL_TEAM` (inlined at build time into the client bundle and
the server of that build). Unset = `glo-01` = the launcher as it always was.

| | GLO-01 | GLO-02 | GLO-04 (since 26.11) |
|---|---|---|---|
| Launcher | https://adlauncher.gcamazingtool.xyz | https://glo-02adlauncher.gcamazingtool.xyz | https://glo-04adlauncher.gcamazingtool.xyz |
| GitHub repo | `nazary001/adlauncher-next-client` | `nazary001/glo-02adLauncher-next-client` | `nazary001/glo-04adLauncher-next-client` |
| Vercel project (team GlobeCoders) | `adlauncher-next-client` | `glo-02adlauncher-next-client` | `glo-04adlauncher-next-client` |
| Local folder | `GC-coding/adlauncher-mongo` | `GC-coding/adLauncher_glo-2` | `GC-coding/adLauncher_glo-4` |
| Partners | HS, MO, AIF, AV, VC | HS only | HS only |
| HS launch channels | LION, FB token, TOOL | LION, TOOL (since 09.11) | LION only (no TOOL key yet) |
| Platform tabs | Facebook, TikTok, Google, Snapchat | Facebook, TikTok (since 03.12) | Facebook only |
| TikTok advertisers | the ones tiktok-weapon lists its key | the ones tiktok-weapon lists ITS key (none on 03.12 — see below) | — |
| Owner tools | all | Account access, Team logins | Account access, Team logins |
| Logins | the shared tools directory (`gc.up_users`) | its own list (`gc_glo02.up_users`) | its own list (`gc_glo04.up_users`) |
| Mongo database (same cluster) | `gc` | `gc_glo02` | `gc_glo04` |
| LION key / acronym | GLO-01 | GLO-02 | GLO-04 |
| LION profiles it works on | `glo-01-*`, `globecoders-RENT-*` | `glo-02-*` | `glo-04-*` (none in LION yet on 26.11) |
| hs-tools pages registry (fanka gate) | on | off — its pages are not tracked there | off — no list for the team there |
| Ready landings on the HS card | no — the link is pasted | a pick above the link field (Cars / MKD / Clothes) | the same pick |
| A profile's personal ad account | listed, as LION lists it | left out — business accounts only | left out — business accounts only |
| S3 creative bucket | `gc-adlauncher-creatives` | the same bucket, own key namespace | the same bucket, own key namespace |
| Team mark | cyan GLO-01 | amber GLO-02 | pink GLO-04 |

Everything a team has is declared in **`lib/team.ts`** and nowhere else. The UI hides the rest; the
server refuses it (`proxy.ts` by route path, the launch queue by job kind, `lib/lion.ts` by profile
and by campaign, `lib/mongo.ts` by database, `lib/session.ts` by the team claim in the cookie).

## What "separated" means here

LION itself separates nothing: every team's API key lists **all** profiles of the company, reads any
of them, reads any campaign and duplicates any campaign (probed 08.10). The launcher keeps each team
on its own:

- **Profiles** — by the slug's prefix (`glo-02-3` is GLO-02's, `glo-04-1` GLO-04's; `glo-03-*` are
  GLO-03's own tool's and no launcher's). The list is filtered and every read and campaign-creating
  write refuses a foreign slug before a request leaves. A team LION lists no profile for yet (GLO-04 on
  26.11) gets "LION lists no GLO-04 profiles" on the board until HS adds them — nothing else changes.
- **Clone / JURO sources** — not separated (owner 13.10): any campaign LION shows can be cloned,
  whichever team launched it. The copy is born on the team's own profile and ad account; a JURO copy
  re-uses the source's page posts, so the picked profile must carry their fanpage.
- **Campaigns the team changes** (an activation that arrives by id) — by the acronym LION stamps at
  the head of every name it builds (`[06/10] (GLO-01) API - …`), else by the ad account. GLO-02 and
  GLO-04 activate only a campaign that is provably their own; GLO-01 everything except another
  launcher team's campaign (a build knows the teams of its own `lib/team.ts` — a launcher built before
  GLO-04 existed does not know `(GLO-04)` yet).
- **Stored state** — users, the launch queue, the task registry, per-account launch limits,
  account assignments and campaign templates live in the team's own database. A build refuses to run
  on another team's.
- **Sessions** — own `AUTH_SECRET` per team, and the cookie carries the team as well.
- A LION key whose acronym names another team is refused outright (`lion_team_mismatch`) — by the
  LION client and by the tiktok-weapon client, which rides the same key.
- **TikTok advertisers** — here the PARTNER separates: tiktok-weapon lists a key only the TikTok
  advertisers connected for that key's LION user (probed 03.12: GLO-01's key 328 advertisers, none of
  the 20 `TT-GC-HS-GLO-03-BR-*` that GLO-03's own tool launches on), and by its contract refuses a
  launch on any other (403 "advertiser not allowed for the LION user" — not tried live across teams).
  So a team's launcher is handed its own accounts by its own key; the launcher adds no
  filter of its own. Clone sources are not separated, as on Facebook; a JURO stays on the source's own
  advertiser, so it works only for a campaign that runs on one of the team's.

## Environment of a team other than GLO-01

Own values — never copied from another team: `NEXT_PUBLIC_ADL_TEAM`, `MONGODB_DB`, `AUTH_SECRET`,
`CRON_SECRET`, `LION_TOKEN`, `LION_ACR`, `ADL_SELF_ORIGIN` — and `TOOL_SESSIONS_API_KEY` on a team
with the TOOL rail (GLO-02). Shared: `MONGODB_URI`, the four `CREATIVES_S3_*`, `GEMINI_API_KEY` (the
TikTok card's avatar "Generate"). Not set at all: every `FB_*` token, `HS_PAGES_API_*`,
`STRAPI_TOOLS_URL`, `TIKTOK_WEAPON_TOKEN` (the TikTok rail rides the team's `LION_TOKEN`; a copy of
another team's bearer would launch on that team's advertisers), the `NEXT_PUBLIC_*_ENABLED` flags of
rails the team does not have — GLO-02 sets `NEXT_PUBLIC_TIKTOK_ENABLED=1`. See `.env.example`.

## Team logins (both teams) — Owner tools → Team logins (`/users`)

Since 20.10 an owner manages the team's logins in the launcher itself: add an owner or a designer
(a password is generated and shown once, with a sign-in note to copy), rename, change the role, reset
the password, block / unblock, "sign out everywhere", delete (typed confirm). `lib/user-admin.ts` does
the work, `/api/users` serves the page. Rules the server keeps: an owner never deletes, blocks, demotes
or signs out their OWN login, and the team always keeps one active owner. A rename moves the same
things `rename-user` moves (below) and the old name stops signing in; a deletion takes the login out
of the account assignments (an account it held alone is visible to everyone again) — its launch history
and templates stay; both are refused while the login has launches in the queue. On GLO-01 the logins
are the shared Amazon Tools accounts — a change there is a change in Amazon Tools too.

Every proxied request holds the session cookie against the directory (`lib/session-live.ts`, answers
remembered ~15 s per instance, a directory that does not answer changes nothing): a deleted or blocked
login, or one whose password was changed / that was signed out everywhere, is refused within seconds
(API: 401 `session_revoked`, pages: /login, an open tab goes to /login by itself); a renamed login or a
changed role has its cookie re-issued in place — no new sign-in.

## Logins from the terminal (GLO-02)

Run from the team's own folder — the script reads its `.env.local` and lands in its database:

```bash
npm run add-user -- <username> --password '<password>'          # a buyer
npm run add-user -- <username> --password '<password>' --role owner
npm run add-user -- <username> --password '<new password>'      # an existing user: new password
npm run add-user -- <username> --block                          # no more logins   (--unblock)
npm run add-user -- --list
```

Usernames are exact and case-sensitive. A user blocked here is signed out within seconds (the
session check above); a password set here does NOT end the user's open sessions — use the page's
"Sign out everywhere" (or its password reset, which does). To cut everyone off at once, change the
team's `AUTH_SECRET` and redeploy.

### Renaming a login (either team)

The console writes the login into campaign names, so a login should be the name the team calls its
buyer by. Run from the team's own folder:

```bash
npm run rename-user -- <old> <new>            # dry run: what would change
npm run rename-user -- <old> <new> --apply
```

The account assignments, the keys and wave claims the login holds and the owner of its task rows
move with it; names of campaigns already launched are not rewritten. The buyer can still sign in
under the old name (and lands under the new one), and an open tab switches by itself within minutes.
Refused while the login has launches in the queue.

## Shipping an update to every launcher

The second (and the fourth) launcher's repo is the first one's history plus nothing of its own — keep
it that way.

```bash
# 1. the first launcher, as always
git -C GC-coding/adlauncher-mongo push origin feat/s3-server-queue:main

# 2. the second one: take the same commits, push to ITS repo (Vercel deploys it)
cd GC-coding/adLauncher_glo-2
git pull --ff-only upstream main          # or: git pull --ff-only main-launcher-local <branch> for commits not on GitHub yet
git push origin main

# 3. GLO-04 — the same two lines in its own folder
cd GC-coding/adLauncher_glo-4
git pull --ff-only upstream main
git push origin main
```

`upstream` (the first launcher's GitHub repo) and `main-launcher-local` are fetch-only in those
folders on purpose.

**A commit that is already in the second repo keeps its id.** A branch that holds such commits is
brought up to date with `git merge origin/main` — never `git rebase` / `git pull --rebase`: a rebase
renames them, the two histories part, and step 2 stops being a fast-forward (it fails loudly; the way
back is to reset the second folder to the first launcher's `main` and force-push it). Commits the
second repo has not seen can be rebased as usual. The habit that keeps this from ever coming up: the
second launcher takes its commits from `upstream main` — after the first one has shipped them. (It
came up on day one: the first launcher's `main` gained a Snapchat fix while this branch was already
the second repo's history — hence the merge commit `a8090bb`.)

A push to the second repo's `main` is a production deploy of the GLO-02 launcher (Vercel builds it
in about a minute); its every-minute queue sweep moves to the new build by itself. The same goes for
GLO-04's repo and launcher.

## Ready landings on the HS card (GLO-02, GLO-04)

Above the link field the card offers the partner's landings that LION's Campaign URL Builder hands
out — Cars, Digital Marketing (MKD) and Clothes in EN / ES / FR / PT: the direct article and the captcha
templates. The list follows the card's redirect type (HIGH ADX → `fast-flow.org`, META ADX →
`routerix.tech`; plain ADX has none). A pick only fills the link field, which stays free text: a
pasted landing launches exactly as before, and the tracking tail is appended either way.

The list is `lib/hs-ready-links.ts` (read off the builder 13.10, Clothes 25.11; pinned by
`tests/hs-ready-links.test.ts`) — another template, niche or language is one more row there. To offer
it to GLO-01 as well, set `hsReadyLinks: true` in its entry in `lib/team.ts`.

The Creatives field of the GLO-02 and GLO-04 cards carries no "one ad per creative (LION)" note
(`hsCreativesNote: false`, owner ask 13.10); GLO-01 keeps it.

## Business accounts only (GLO-02, GLO-04)

LION lists, next to the team's business ad accounts, the personal ad account of each profile's
persona — under the persona's own name (`Адель Иванова` in the profile of persona `Адель Иванова`),
first in the list and with no pixel to launch on. A team with `personalAccounts: false` in
`lib/team.ts` never sees it: `lionProfileData` leaves it out at the source, so the launch card, the
clone boards and the Account access page do not offer it and the creating routes answer
`account_not_on_profile`. A campaign that already lives in such an account is still the team's own.

## Campaign templates (both teams)

Since 16.10 a buyer can save a launcher card — every field but the creatives — as a named **template**
(the card's "Save as template" button) and anyone on the team can apply it to a card, to every card,
or add a card from it (the card's "Apply template" button, the toolbar's **Templates**). Templates are
the partner's (an HS template never shows on MO), live in the team's database (`launch_templates`,
one name per buyer per partner), and are listed with the buyer's own first; only the creator or an
owner-role login edits or deletes one — everyone else gets "Copy to mine". `lib/templates.ts` holds
the rules, `lib/template-store.ts` the store, `/api/templates` the routes (need `always`);
`npm run ensure-indexes` creates the collection's indexes on a database that has none yet.

## Giving GLO-02 (or GLO-04) more

Edit its entry in `lib/team.ts` — the tests in `tests/team.test.ts` pin what each team reaches and
must be updated in the same commit.

- **TOOL for GLO-04** (GLO-02 got it 09.11) — once the team has its own TOOL team and key: `"tool"` in
  its `hsChannels`, `hsToolAccounts` = the name pattern of its HS cabinets as TOOL lists them, and
  `TOOL_SESSIONS_API_KEY` in its Vercel project.

- **Another partner / the FB-token or TOOL rail / a platform tab** — add it to `partners` /
  `hsChannels` / `platforms`, give the Vercel project that rail's own credentials, redeploy. Google
  additionally hard-codes the first team's account book (`lib/google-bid.ts`, `GLO-HS-NNN`) — scope
  it per team before switching it on. TikTok has no such book (GLO-02 got it 03.12, next section).
- **The fanka gate** — the registry keeps one HS fanpage list per team and each launcher reads its
  own (`/fb/api/v1/pages?team=glo-02`, `lib/team.ts` `teamPagesQuery`). Once that list holds the
  team's fanpages (13.10: none of GLO-02's 5): `pagesRegistry: true` and set `HS_PAGES_API_URL` /
  `HS_PAGES_API_KEY`. Not before — the gate hides every page the registry has no OK row for.
- **City targeting on TOOL launches** (GLO-01 since 18.11) — `cityTargeting: true`; the search signs
  with the team's own FB tokens (`lib/city-search.ts`), so the Vercel project needs at least one live
  launch token. Contract: the TOOL channel spec §6.

## TikTok on a team other than GLO-01 (GLO-02 since 03.12)

The same boards as the first team's — Launch (`/tiktok`), Clone · JURO (`/tiktok/clone`), the task
drawer — through the partner's tiktok-weapon, under the team's own LION key. In the code it is one
word, `"tiktok"` in the team's `platforms` (`lib/team.ts`); the routes, the queue kinds (`tt.*`) and
the header tab follow from it, and the team's rows live in its own database like everything else.

What the team's deployment needs:

1. `NEXT_PUBLIC_TIKTOK_ENABLED=1` in its Vercel project, then a new build (the flag is build-time;
   without it the tab is the dormant "in development" cue and `/api/tiktok*` answers
   `tiktok_rail_disabled`).
2. Nothing else of its own: the bearer is the team's `LION_TOKEN`, the acronym in the name previews
   its `LION_ACR`. `GEMINI_API_KEY` (shared) only lights the avatar "Generate" button.
3. **Its TikTok ad accounts at the partner.** tiktok-weapon answers a key it does not know
   `401 invalid api key` (GLO-02's on 03.12; GLO-03's own tool saw the same until 20.11). The accounts
   are connected in TikTok Weapon itself — https://tiktok-weapon.highstakes.tech → Connections, signed
   in with the team's LION login: New Connection for the TikTok profile, Sync, enable the Business
   Center, pick the team's accounts → "Activate on Lion" (HS guide: lion.highstakes.tech/guides,
   "TikTok — connecting BC to Weapon") — and each needs a pixel LION knows before the partner marks it
   `launch_eligible`. Until then the boards say so in one sentence ("TikTok Weapon does not know the
   GLO-02 LION key yet: connect the team's TikTok accounts …") and launch nothing; once the partner
   lists the accounts they are in the pickers on the next load of a board (its Retry asks at once) —
   no change in the launcher. A list that was read is kept 10 minutes per instance.

Not there for any team: Account access (`/accounts`) splits Facebook ad accounts only, and the
per-account launch limit is Facebook's — every login of the team sees every TikTok advertiser its key
is given.

## Another team (GLO-04 was added this way on 26.11)

Add it to `TEAMS` in `lib/team.ts` and its colour to `components/team-badge.tsx` (its LION slugs must
start with its id, e.g. `glo-04-`), create its database (`npm run ensure-indexes` with
`MONGODB_DB=gc_glo04`), its own secrets and LION key, its folder (a clone of this repo with
fetch-only `upstream` / `main-launcher-local` remotes), a GitHub repo and a Vercel project
(framework = Next.js — `vercel project add` creates "Other", which answers 404 everywhere), the
subdomain (CNAME → `cname.vercel-dns.com`, DNS only, in Cloudflare), and add its origin to the bucket
CORS list in `scripts/creatives-bucket-setup.mjs` — on the live bucket append just that one origin to
the PUT rule (read it first: other tools may have added origins this script does not list).
