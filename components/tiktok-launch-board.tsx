"use client";

// TikTok LAUNCH board — the FB / Google launcher's shape for fresh TikTok campaigns: a column of
// campaign CARDS under LION's own "Campaign Launcher" header (Autofill / + / −) on the left, a
// sticky "Launch bay" on the right (per-card readiness, total/day, Preview → Launch). Copies are
// whole cards — Autofill makes N of card 01, + duplicates the last one — never a per-card
// multiplier: one card = one campaign, LION's launcher texture. Autofill has a second job (team
// ask 11.11, the FB clone board's "Autofill all rows" for cards): "Change all campaigns" — the
// ticked fields of one form (geo, landing, name tag, budget, bid, …) land on every picked card,
// with ONE Undo in the banner under the header (lib/tiktok-autofill). Next to it, "Accounts in a
// row" (team ask 01.12: fifteen copies of one campaign, each on the NEXT account — «выбираю в первой
// компании 16 ак алеф, и потом во второй компании делается 17 ак алеф»): campaign 01 keeps its
// advertiser, every next card takes the next account of its numbered family, with the same one Undo
// (lib/tiktok-advertiser-row). Like every LION rail
// the create is SERVER-side: one POST /api/tiktok/launch stamps the rows and an after() pump sends
// every campaign to LION and settles what LION built, so once the wave is accepted the tab is safe
// to close. Videos upload to OUR S3 bucket through the shared manager the moment they are attached
// (the Dropzone starts them); the identity avatar is cropped here to a 256² PNG and uploaded under
// the non-expiring keep/ prefix (uploadCreativeBlob, purpose "keep" — remembered for weeks). At
// Launch the board only joins those uploads (ensureCreativeUploaded) and hands the wave over; the
// hand-off screen (handoffBegin / handoffPatch) shows each campaign uploading → sending → with the
// server and owns the one leave-page guard — the tab is needed only until the wave is handed over.
// Gating is delegated to tiktokLaunchWire (the server's own validator) so the
// bay can never disagree with LION's refusal. Three rules keep a wave from building twice or from
// lying about what it sent: a card that was queued is NOT ready again until it is edited; the cards
// are LOCKED while a wave uploads and fires (what is on screen is what goes out); and a wave goes
// out with EVERY ready card or not at all — the wave id is cut from the ready set, so the body a
// retry re-sends under that id is always the body the first attempt sent.

import { useEffect, useRef, useState } from "react";
import { Header } from "./header";
import { TiktokNav } from "./tiktok-nav";
import { useTiktokAdvertisers, useTiktokConfigs, useTiktokLandings, type TwAdvertiser } from "./use-tiktok";
import { useTiktokTaskManager } from "./tiktok-task-manager";
import { useWaveHold } from "./wave-hold";
import { WAVE_ACCEPTED_NOTE, WAVE_HELD_NOTE, WAVE_RELEASED_NOTE } from "./wave-hold-core";
import { makeGate } from "@/lib/launch-guards";
import { moneyLabel, parseMoney } from "@/lib/types";
import { tiktokBidPlan, tiktokConversionSourceLabel, tiktokResolvePixel, type TiktokLaunchShotIn } from "@/lib/tiktok-launch";
import { type TiktokAutofillPatch, tiktokAutofillCards, tiktokAutofillNote, undoTiktokAutofill } from "@/lib/tiktok-autofill";
import { TIKTOK_ADVERTISER_ROW_FIELDS, tiktokAdvertiserRow, tiktokAdvertiserRowHint, tiktokAdvertiserRowNote } from "@/lib/tiktok-advertiser-row";
import { ensureCreativeUploaded, uploadCreativeBlob } from "./creative-uploads";
import { handoffBegin, handoffPatch } from "./launch-handoff";
import { AlertIcon, CalendarIcon, ChevronDownIcon, CopyIcon, EyeIcon, ListOrderedIcon, MinusIcon, PlusIcon, SparklesIcon, UndoIcon, XIcon } from "./icons";
import { SchedulePicker, useSchedule } from "./schedule-picker";
import { scheduleIn, scheduleWhen, scheduleWhenFromNow } from "@/lib/launch-schedule";
import {
  FIRST_TT_CARD_ID,
  TiktokLaunchCard,
  buildTiktokShot,
  cloneTiktokCard,
  freshTiktokCard,
  tiktokCardRefusal,
  tiktokCardSignature,
  type TiktokCard,
  type TiktokCardUpload,
} from "./tiktok-launch-card";
import { TiktokAutofillModal } from "./tiktok-autofill-modal";
import { forgetIdentity, identityAvatarPng, loadIdentities, rememberIdentity, type RememberedIdentity } from "./tiktok-identity";
import type { RichOption } from "@/lib/catalog";
import type { PartnerId } from "@/lib/partners";
import type { SessionUser } from "./user-menu";

/** One card = one campaign, so the board's card cap IS the server-side wave cap (lib/tiktok-wave
 *  TIKTOK_MAX_SHOTS) — an oversized wave can't be prepared in the first place. */
const MAX_CARDS = 45;

/** One card's derived, catalog-dependent view. */
type CardView = {
  card: TiktokCard;
  target: TwAdvertiser | null;
  effPixel: string;
  pixelNeeded: boolean;
  refusal: string | null;
  ready: boolean;
  why: string;
};

/** One hand-off item per CARD, not per wave (see the Google / Snapchat boards). */
const hid = (id: string) => `tt:${id}`;

export function TiktokLaunchBoard({ user }: { user?: SessionUser }) {
  const { advertisers, acr, liveLaunch, error: advError, retry: retryAdvertisers } = useTiktokAdvertisers();
  const { setOpen, counts, refresh } = useTiktokTaskManager();
  const landings = useTiktokLandings();

  const [cards, setCards] = useState<TiktokCard[]>(() => [freshTiktokCard(FIRST_TT_CARD_ID)]);
  const [previewed, setPreviewed] = useState(false);
  const [firing, setFiring] = useState(false);
  const [fireNote, setFireNote] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [autofillOpen, setAutofillOpen] = useState(false);
  // The last "Change all campaigns" or "Accounts in a row": the cards it changed as they were before,
  // the fields it wrote and the sentence about it — the banner under the header offers ONE Undo of it.
  const [autofillDone, setAutofillDone] = useState<{ before: TiktokCard[]; patch: TiktokAutofillPatch; text: string; changed: number } | null>(null);
  // "Accounts in a row" was pressed on a board it can make no row on: the reason is shown under the
  // header and follows the board — it changes with the cause and leaves by itself once a row is possible.
  const [rowAsked, setRowAsked] = useState(false);
  const [identities, setIdentities] = useState<RememberedIdentity[]>([]);
  const fireGate = useRef(makeGate());
  const hlTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // One waveId per prepared wave (same ready-card content): a retry after a lost answer re-sends
  // the same id, and the server's wave claim makes the re-POST a no-op instead of a second pump.
  const waveRef = useRef<{ sig: string; id: string } | null>(null);

  // Remembered identities live in localStorage — unreadable during SSR, so they join after mount.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot read of a browser-only store
    setIdentities(loadIdentities());
  }, []);

  const { configs, retry: retryConfig } = useTiktokConfigs(cards.map((c) => c.advertiser));

  const advertiserById = new Map((advertisers ?? []).map((a) => [a.advertiserId, a]));
  const advertisersLoading = advertisers === null && !advError;
  const advertisersFailed = Boolean(advError);

  const advertiserOptions: RichOption[] = (advertisers ?? []).map((a) => ({ value: a.advertiserId, label: a.name, subLabel: a.advertiserId, meta: a.timezone }));

  // Any edit makes a queued / failed card a fresh draft again (and drops the preview).
  // …except while the card's wave is HELD (its request got no answer and the server is being asked
  // whether it took it — components/wave-hold-core.ts): an edit then changes the fields but does not
  // make the card launchable. Launching it again is exactly what the hold prevents.
  const rearm = (c: TiktokCard) => (c.state === "unsure" ? {} : { state: "idle" as const, msg: undefined, progress: undefined });
  const patch = (id: string, p: Partial<TiktokCard>) => {
    if (firing) return; // the wave on its way out was cut from what is on screen — see the header
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, ...p, ...rearm(c) } : c)));
    setPreviewed(false);
  };
  // A launch-lifecycle patch (upload progress / result) must NOT reset the preview or the state.
  const setCardState = (id: string, p: Partial<TiktokCard>) => setCards((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));

  // A wave whose request got NO answer is held until the server says whether it took it.
  const { hold } = useWaveHold({
    rail: "tiktok",
    onAccepted: (w) => {
      for (const id of w.cardIds) {
        setCardState(id, { state: "ok", msg: WAVE_ACCEPTED_NOTE, progress: undefined });
        handoffPatch(hid(id), { phase: "accepted", error: null });
      }
      if (waveRef.current?.id === w.waveId) waveRef.current = null;
      setFireNote("The wave whose answer was lost IS with the server — nothing needs to be launched again. See the Task Manager.");
      refresh();
      setOpen(true);
    },
    onReleased: (w) => {
      for (const id of w.cardIds) {
        setCardState(id, { state: "error", msg: WAVE_RELEASED_NOTE, progress: undefined });
        handoffPatch(hid(id), { phase: "failed", uncertain: null, error: "the server never received it — launch it again from the board" });
      }
      setFireNote("The server never received that wave — its cards can be launched again.");
    },
  });

  const add = () => {
    if (firing) return;
    setCards((cs) => (cs.length >= MAX_CARDS ? cs : [...cs, freshTiktokCard()]));
    setPreviewed(false);
  };
  const duplicate = (id: string) => {
    if (firing) return;
    setCards((cs) => {
      const i = cs.findIndex((c) => c.id === id);
      if (i === -1 || cs.length >= MAX_CARDS) return cs;
      return [...cs.slice(0, i + 1), cloneTiktokCard(cs[i]), ...cs.slice(i + 1)];
    });
    setPreviewed(false);
  };
  const remove = (id: string) => {
    if (firing) return;
    setCards((cs) => (cs.length <= 1 ? cs : cs.filter((c) => c.id !== id)));
    setPreviewed(false);
  };
  // LION's header pair: + appends a copy of the LAST card, − deletes the last card.
  const addCopyOfLast = () => {
    if (firing) return;
    setCards((cs) => (cs.length >= MAX_CARDS ? cs : [...cs, cloneTiktokCard(cs[cs.length - 1])]));
    setPreviewed(false);
  };
  const removeLast = () => {
    if (firing) return;
    setCards((cs) => (cs.length <= 1 ? cs : cs.slice(0, -1)));
    setPreviewed(false);
  };
  // Autofill: append N whole cards copied from card 01 (capped at MAX_CARDS).
  const applyAutofill = (built: TiktokCard[]) => {
    setAutofillOpen(false);
    if (firing) return;
    setCards((cs) => [...cs, ...built].slice(0, MAX_CARDS));
    setPreviewed(false);
  };
  // Autofill, "Change all campaigns": the ticked fields of one form land on every picked card. A
  // changed queued / failed card is a fresh draft again and a held one keeps its hold — the same
  // rule as an edit on the card itself (rearm above); what was NOT ticked stays as each card has it.
  const applyAutofillAll = (p: TiktokAutofillPatch, ids: string[]) => {
    setAutofillOpen(false);
    if (firing) return;
    const res = tiktokAutofillCards(cards, p, new Set(ids));
    setCards(res.cards);
    const said = res.changed > 0 ? `Autofill set ${tiktokAutofillNote(p)} on ${res.changed} campaign${res.changed === 1 ? "" : "s"}` : "Autofill changed nothing — the picked campaigns already had these values";
    setAutofillDone({ before: cards.filter((c, i) => res.cards[i] !== c), patch: p, text: `${said}${res.skipped > 0 ? ` · ${res.skipped} skipped (on their way out)` : ""}.`, changed: res.changed });
    if (res.changed > 0) setPreviewed(false);
  };
  // "Accounts in a row": campaign 01 keeps its advertiser, every next card takes the next account of
  // its numbered family (lib/tiktok-advertiser-row). The row a press would make is worked out on every
  // render — it is the button's hint. A press that can make none changes nothing (the earlier Undo
  // stays) and says why under the header.
  const row = advertisers ? tiktokAdvertiserRow(cards, advertisers) : null;
  const rowRefusal = rowAsked && row && "refusal" in row ? row.refusal : null;
  const accountsInRow = () => {
    if (firing || !row) return;
    if ("refusal" in row) {
      setRowAsked(true);
      return;
    }
    setRowAsked(false);
    setCards(row.cards);
    setAutofillDone({ before: cards.filter((c, i) => row.cards[i] !== c), patch: TIKTOK_ADVERTISER_ROW_FIELDS, text: tiktokAdvertiserRowNote(row), changed: row.changed });
    if (row.changed > 0) setPreviewed(false);
  };
  // Undo puts back only what that autofill set, on the cards it changed — a field edited by hand
  // since stays, and a card added since is not touched.
  const undoLastAutofill = () => {
    if (!autofillDone || firing) return;
    const { before, patch: p } = autofillDone;
    setCards((cs) => undoTiktokAutofill(cs, before, p));
    setAutofillDone(null);
    setPreviewed(false);
  };
  const toggleCollapse = (id: string) => setCards((cs) => cs.map((c) => (c.id === id ? { ...c, collapsed: !c.collapsed } : c)));

  // ---- per-card derived view (pure — no effects) ---------------------------------------------
  const view: CardView[] = cards.map((card) => {
    const target = card.advertiser ? advertiserById.get(card.advertiser) ?? null : null;
    const entry = card.advertiser ? configs[card.advertiser] : undefined;
    const cfg = entry && !("error" in entry) ? entry : null;
    const px = cfg ? tiktokResolvePixel(cfg.pixels, card.pixel, target?.name ?? "") : null;
    const effPixel = px && !("refusal" in px) ? px.pixelCode : "";
    const pixelNeeded = Boolean(cfg && cfg.pixels.length > 1 && !effPixel);
    const refusal = tiktokCardRefusal(card, {
      pixelCode: effPixel,
      supportedModes: px && !("refusal" in px) ? px.supportedModes : undefined,
      config: cfg ? { countries: cfg.countries.map((c) => c.code), languages: cfg.languages.map((l) => l.code) } : undefined,
    });
    const why = !card.advertiser
      ? "pick an advertiser"
      : !target
        ? "advertiser not launchable"
        : entry && "error" in entry
          ? "advertiser config failed — retry"
          : !cfg
            ? "reading the advertiser…"
            : px && "refusal" in px
              ? px.refusal
              : refusal
                ? refusal
                : card.state === "unsure"
                  ? "no answer from the server — checking whether it took this wave"
                  : card.state === "ok"
                    ? "already queued — edit the card to launch it again"
                    : "";
    return { card, target, effPixel, pixelNeeded, refusal, ready: why === "", why };
  });

  const readyViews = view.filter((v) => v.ready);
  const totalShots = readyViews.length;
  const totalPerDay = readyViews.reduce((sum, v) => sum + parseMoney(v.card.budget), 0);

  const fireBlocked = firing || readyViews.length === 0 || advertisersLoading || advertisersFailed || !liveLaunch;
  // "Schedule launch" (lib/launch-schedule): the bay's switch + day + time. On → the wave is handed
  // over to be HELD until that moment; the server sends it to LION by itself, tab open or not.
  const schedule = useSchedule();
  const scheduling = schedule.state.on;

  // ---- launch bay row jump -------------------------------------------------------------------
  const jumpTo = (id: string) => {
    setCards((cs) => cs.map((c) => (c.id === id && c.collapsed ? { ...c, collapsed: false } : c)));
    setHighlightId(null);
    window.setTimeout(() => {
      document.getElementById(`ttcard-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      setHighlightId(id);
    }, 60);
    if (hlTimer.current) clearTimeout(hlTimer.current);
    hlTimer.current = setTimeout(() => setHighlightId(null), 1800);
  };

  /** Join one card's uploads on the shared manager: the avatar (cropped to a 256² PNG here, hosted
   *  under the non-expiring keep/ prefix) and the videos (started by the Dropzone on attach). The
   *  card goes out with ALL of its files or not at all — a campaign missing a creative is not what
   *  the buyer prepared. The manager caps concurrency and dedupes identical bytes, so there is no
   *  per-tab hosted map any more: re-firing the same card joins its earlier uploads / reuses the
   *  already-stored object by content. */
  async function uploadCard(c: TiktokCard): Promise<TiktokCardUpload> {
    const upload: TiktokCardUpload = {};
    setCardState(c.id, { state: "uploading", progress: "Uploading the creatives…" });
    const jobs: Promise<void>[] = [];
    if (c.identityFiles[0]) {
      jobs.push(
        identityAvatarPng(c.identityFiles[0].url)
          .then((png) => uploadCreativeBlob(png, { name: "identity.png", kind: "image", purpose: "keep" }))
          .then((url) => void (upload.identityUrl = url)),
      );
    }
    if (c.videoFiles.length > 0) {
      const slots: string[] = c.videoFiles.map(() => "");
      upload.videoUrls = slots;
      c.videoFiles.forEach((f, i) => {
        jobs.push(ensureCreativeUploaded(f.url, { name: f.name, kind: "video" }).then((url) => void (slots[i] = url)));
      });
    }
    await Promise.all(jobs);
    return upload;
  }

  // ---- fire: upload each ready card's files once (copies share them), one POST ------------------
  async function fireWave() {
    if (fireBlocked) return;
    // Scheduled? The moment is re-read against the clock at THIS click: a tab left open past its own
    // schedule must not hand over a time that is gone (the picker then says so).
    const when = schedule.resolve();
    if ("problem" in when) return;
    const at = when.at;
    if (!fireGate.current.enter()) return;
    setFireNote(null);
    setFiring(true);
    const ready = view.filter((v) => v.ready); // snapshot — the loop mutates card state below
    // The moment is part of the wave's identity: the same cards set for another time are another wave.
    const sig = JSON.stringify({ at, cards: ready.map((v) => tiktokCardSignature(v.card)) });
    if (!waveRef.current || waveRef.current.sig !== sig) waveRef.current = { sig, id: crypto.randomUUID() };
    const waveId = waveRef.current.id;

    // Register every campaign of this Launch click on the hand-off screen (it owns the leave-page
    // guard now). Its sources are the card's avatar (local file or remembered https) and videos.
    handoffBegin(
      ready.map((v) => {
        const c = v.card;
        const sources = [...(c.identityFiles[0] ? [c.identityFiles[0].url] : c.identityUrl ? [c.identityUrl] : []), ...c.videoFiles.map((f) => f.url)];
        return { id: hid(c.id), scope: "tt" as const, label: v.target?.name || "TikTok campaign", sub: `$${moneyLabel(c.budget)}/day · ${c.countries.join("+") || "—"}`, sources, scheduledAt: at };
      }),
    );

    // The cards that actually went out in the request — known to the catch, so a wave whose answer
    // is lost can be held (and nothing is held for a throw that came before anything was sent).
    let sentCards: string[] = [];
    try {
      const shots: TiktokLaunchShotIn[] = [];
      const shotCard: string[] = []; // parallel to shots: the card id each shot came from
      const hosted: Array<{ card: TiktokCard; upload: TiktokCardUpload }> = [];
      let uploadFailed = false;
      let failedId: string | null = null;
      for (const v of ready) {
        const c = v.card;
        let upload: TiktokCardUpload;
        try {
          upload = await uploadCard(c);
        } catch (e) {
          // This card's upload died → NOTHING is sent. A wave cut short would go out under the id of
          // the full ready set; if its answer were then lost, the retry (upload healed) would re-send
          // that id with MORE cards and be told "already accepted" for campaigns never launched.
          const msg = String((e as Error).message ?? e);
          setCardState(c.id, { state: "error", msg });
          handoffPatch(hid(c.id), { phase: "failed", error: msg });
          uploadFailed = true;
          failedId = c.id;
          break;
        }
        hosted.push({ card: c, upload });
        const shot = buildTiktokShot({ ...c, pixel: v.effPixel }, { currency: v.target?.currency, advertiserName: v.target?.name, upload });
        shots.push(shot);
        shotCard.push(c.id);
        setCardState(c.id, { state: "sending", msg: "queuing on server…" });
        handoffPatch(hid(c.id), { phase: "sending" });
      }

      if (uploadFailed || shots.length === 0) {
        setFireNote("Nothing was launched — a card's files failed to upload (see the note on it). Fix or remove that card and press Launch again: the files that did upload are kept, nothing is uploaded twice.");
        for (const h of hosted) setCardState(h.card.id, { state: "idle", msg: undefined, progress: undefined });
        // Nothing was sent: resolve every registered card. The one that failed keeps its reason; the
        // rest say the wave was held because of it.
        for (const v of ready) {
          if (v.card.id === failedId) continue;
          handoffPatch(hid(v.card.id), { phase: "failed", error: "the wave was not sent because another card's files failed to upload" });
        }
        return;
      }

      sentCards = [...new Set(shotCard)];
      const res = await fetch("/api/tiktok/launch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(at != null ? { waveId, at, scheduled: shots } : { waveId, shots }) });
      const d = (await res.json().catch(() => null)) as { ok?: boolean; queued?: number; error?: string; availablePixels?: string[] } | null;
      // An answer WITHOUT a verdict (a gateway's 502 / 504 page: the function may still be running
      // and may yet take the wave) is no answer — it is handled below exactly like a dropped connection.
      if (!d || typeof d.ok !== "boolean") throw new Error(`HTTP ${res.status} without a verdict`);
      sentCards = []; // a real answer arrived — whatever it says, this wave is not "unanswered"
      if (d?.ok) {
        waveRef.current = null; // accepted — the next wave is a new wave
        setPreviewed(false);
        // The card keeps its files: launching it again (after an edit) joins the same uploads on the
        // manager / reuses the stored object by content — nothing is uploaded a second time.
        for (const h of hosted) {
          setCardState(h.card.id, {
            state: "ok",
            msg: at != null ? `scheduled for ${scheduleWhenFromNow(at)} — the server launches it by itself; safe to close the tab` : "queued — safe to close the tab (LION builds it server-side)",
            progress: undefined,
          });
          handoffPatch(hid(h.card.id), { phase: "accepted" });
          const imageUrl = h.upload.identityUrl ?? h.card.identityUrl;
          if (imageUrl) setIdentities(rememberIdentity({ name: h.card.identityName, imageUrl }));
        }
        refresh();
        setOpen(true);
      } else {
        const px = Array.isArray(d?.availablePixels) && d.availablePixels.length ? ` · available pixels: ${d.availablePixels.join(", ")}` : "";
        // A scheduled wave the server would not take, in the buyer's words. "no_shots" = a server
        // from before scheduling (an update being rolled back): it must not launch at once what was
        // meant to wait, so it finds no shots and refuses.
        const raw = String(d?.error ?? `HTTP ${res.status}`);
        const human =
          at == null
            ? raw
            : /schedule_passed/.test(raw)
              ? "The scheduled time has already passed — set a new time and launch again (nothing was launched)."
              : /schedule_too_far|bad_schedule/.test(raw)
                ? "The scheduled time is not valid — set it again and launch (nothing was launched)."
                : /^no_shots/.test(raw)
                  ? "The server could not take a scheduled launch just now — nothing was launched. Reload the page and schedule it again."
                  : raw;
        const msg = human + px;
        setFireNote(msg);
        // "shot N: …" pins the failure to one card; otherwise every contributing card carries it.
        const m = /^shot (\d+):/.exec(String(d?.error ?? ""));
        const culprit = m ? shotCard[Number(m[1]) - 1] : null;
        for (const id of new Set(shotCard)) {
          const cardMsg = culprit ? (id === culprit ? msg : "wave refused — fix the flagged card") : msg;
          setCardState(id, { state: "error", msg: cardMsg });
          handoffPatch(hid(id), { phase: "failed", error: cardMsg });
        }
      }
    } catch (e) {
      const msg = String((e as Error).message ?? e);
      if (sentCards.length > 0) {
        // No ANSWER is not a refusal: the server may have taken the wave before the connection
        // dropped. Its cards are HELD — not launchable — while the server is asked whether it has
        // the wave (components/wave-hold). A warning alone was not enough: the cards stayed
        // launchable, and adding or editing one minted a new wave id under which the same campaigns
        // would be built a second time (review find 08.10).
        hold(waveId, sentCards);
        for (const id of sentCards) {
          setCardState(id, { state: "unsure", msg: WAVE_HELD_NOTE, progress: undefined });
          handoffPatch(hid(id), { phase: "failed", uncertain: true, error: "no answer from the server — checking whether it took the wave; this clears by itself. Do not launch it again." });
        }
        setFireNote(`No answer from the server (${msg}) — the wave MAY have been accepted. Its cards are held while the server is asked; nothing will be launched twice.`);
        refresh();
        setOpen(true);
      } else {
        // Thrown before anything was sent: nothing is with the server.
        setFireNote(msg);
        for (const v of ready) {
          setCardState(v.card.id, { state: "error", msg, progress: undefined });
          handoffPatch(hid(v.card.id), { phase: "failed", error: msg });
        }
      }
    } finally {
      setFiring(false);
      fireGate.current.exit();
    }
  }

  // Leaving the TikTok platform entirely → a full navigation back to the Facebook board on the
  // picked partner (a different server component tree, not a client route within TikTok).
  const changePartner = (id: PartnerId) =>
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/?partner=${id}`);

  const noAdvertiserCount = view.filter((v) => v.card.advertiser === "").length;
  const pixelNeededCount = view.filter((v) => v.pixelNeeded).length;
  const refusalCount = view.filter((v) => Boolean(v.card.advertiser) && v.target && !v.pixelNeeded && v.refusal).length;

  return (
    <>
      <Header partner="br" onPartnerChange={changePartner} user={user} platform="tiktok" />
      <TiktokNav active="launch" />
      <main className="flex-1">
        <div className="mx-auto grid w-full max-w-[1440px] items-start gap-5 px-4 pb-28 pt-6 sm:px-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:pb-24 lg:gap-6 xl:px-6">
          {/* ---- campaign cards ---- */}
          <section className="flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="text-[15px] font-semibold text-ink">Campaign Launcher</h1>
                  <span className="rounded-md border border-line bg-surface2 px-1.5 py-0.5 font-mono text-[11px] text-dim">{cards.length}</span>
                  <span className="rounded-md border border-line bg-surface2 px-1.5 py-0.5 text-[10.5px] text-faint">TikTok</span>
                </div>
                <p className="mt-1 max-w-[60ch] text-[11.5px] leading-snug text-faint">
                  One card is one campaign. Fill the first, then Autofill: it makes copies — and changes geo, landing, tag or anything else on all of them at once. Accounts in a row puts every copy on
                  the next account.
                </p>
              </div>
              <div className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAutofillOpen(true)}
                  disabled={firing}
                  title="Change geo, landing, tag and the rest on every campaign at once — or make copies of campaign 01"
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface2 px-3 text-[13px] font-medium text-dim transition-all duration-150 hover:border-accent/50 hover:text-ink active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <SparklesIcon className="h-4 w-4" />
                  Autofill
                </button>
                <button
                  type="button"
                  onClick={accountsInRow}
                  disabled={firing || !row}
                  data-accounts-in-row
                  aria-label="Accounts in a row"
                  title={tiktokAdvertiserRowHint(row)}
                  className="flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface2 px-3 text-[13px] font-medium text-dim transition-all duration-150 hover:border-accent/50 hover:text-ink active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <ListOrderedIcon className="h-4 w-4" />
                  <span className="hidden sm:inline">Accounts in a row</span>
                </button>
                <button
                  type="button"
                  onClick={addCopyOfLast}
                  disabled={cards.length >= MAX_CARDS || firing}
                  aria-label="Add a copy of the last campaign"
                  title="Add a copy of the last campaign"
                  className="flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-2.5 text-[13px] font-medium text-[#9db8ff] transition-all duration-150 hover:border-accent/60 hover:bg-accent/25 active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <PlusIcon className="h-4 w-4" />
                  <span className="hidden sm:inline">Copy last</span>
                </button>
                <button
                  type="button"
                  onClick={removeLast}
                  disabled={cards.length <= 1 || firing}
                  aria-label="Delete the last campaign"
                  title="Delete the last campaign"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface2 text-dim transition-all duration-150 hover:border-danger/50 hover:bg-danger/10 hover:text-danger active:scale-[0.95] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/40"
                >
                  <MinusIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            {autofillDone ? (
              <div role="status" data-autofill-banner className="animate-pop-in flex flex-wrap items-center gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2 text-[11.5px] leading-snug text-[#9db8ff]">
                <SparklesIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 flex-1">{autofillDone.text}</span>
                <button
                  type="button"
                  onClick={undoLastAutofill}
                  disabled={autofillDone.changed === 0 || firing}
                  className="inline-flex h-6 items-center gap-1 rounded-md border border-accent/40 bg-surface px-2 text-[11px] font-semibold text-[#9db8ff] transition-colors hover:bg-accent/20 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <UndoIcon className="h-3 w-3" />
                  Undo
                </button>
                <button
                  type="button"
                  onClick={() => setAutofillDone(null)}
                  aria-label="Dismiss"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-faint transition-colors hover:bg-raise hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <XIcon className="h-3 w-3" />
                </button>
              </div>
            ) : null}

            {rowRefusal ? (
              <div role="status" data-row-refusal className="animate-pop-in flex flex-wrap items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[11.5px] leading-snug text-warn">
                <AlertIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="min-w-0 flex-1">Accounts in a row: {rowRefusal}.</span>
                <button
                  type="button"
                  onClick={() => setRowAsked(false)}
                  aria-label="Dismiss"
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-warn/70 transition-colors hover:bg-raise hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <XIcon className="h-3 w-3" />
                </button>
              </div>
            ) : null}

            {view.map((v, i) => (
              <TiktokLaunchCard
                key={v.card.id}
                card={v.card}
                index={i}
                user={user}
                advertiserOptions={advertiserOptions}
                config={v.card.advertiser ? configs[v.card.advertiser] : undefined}
                onRetryConfig={retryConfig}
                acr={acr}
                advertiserName={v.target?.name ?? ""}
                currency={v.target?.currency ?? "USD"}
                effPixel={v.effPixel}
                pixelNeeded={v.pixelNeeded}
                refusal={v.refusal}
                ready={v.ready}
                advertisersLoading={advertisersLoading}
                highlight={highlightId === v.card.id}
                locked={firing}
                landings={landings}
                identities={identities}
                onForgetIdentity={(id) => setIdentities(forgetIdentity(id))}
                onPatch={patch}
                onDuplicate={duplicate}
                onRemove={remove}
                onToggleCollapse={toggleCollapse}
              />
            ))}

            <button
              type="button"
              onClick={add}
              disabled={cards.length >= MAX_CARDS || firing}
              className="flex h-13 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-line2 py-3 text-[13px] font-medium text-dim transition-all duration-200 hover:border-accent/50 hover:bg-accent/5 hover:text-ink active:scale-[0.995] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <PlusIcon className="h-4 w-4" />
              Add campaign
            </button>
          </section>

          {/* ---- launch bay ---- */}
          <aside id="tt-launch-bay" className="flex min-w-0 scroll-mt-36 flex-col gap-3 lg:sticky lg:top-32">
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 lg:max-h-[calc(100vh-9rem)] lg:overflow-y-auto lg:overscroll-contain">
              <div className="flex shrink-0 items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">Launch bay</span>
                <span
                  className={
                    "rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] " +
                    (readyViews.length === cards.length ? "border-launch/30 bg-launch/10 text-launch2" : "border-warn/25 bg-warn/5 text-warn")
                  }
                >
                  {readyViews.length}/{cards.length} ready
                </span>
              </div>

              <p className="text-[10.5px] leading-snug text-faint">
                Fresh TikTok campaigns — LION builds each one server-side (1–3 min). Avatar and videos upload as you attach them; keep this tab open only until the wave is handed over.
              </p>

              {/* per-card readiness rows */}
              <div className="-mx-2 flex flex-col">
                {view.map((v, i) => (
                  <button
                    key={v.card.id}
                    type="button"
                    onClick={() => jumpTo(v.card.id)}
                    title="Jump to this campaign"
                    className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors duration-150 hover:bg-raise/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    <span className="w-5 shrink-0 font-mono text-[10.5px] text-faint group-hover:text-[#9db8ff]">{String(i + 1).padStart(2, "0")}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-ink">{v.target?.name || "No advertiser"}</span>
                      <span className={"block truncate text-[10.5px] " + (v.ready ? "text-faint" : v.card.state === "ok" ? "text-launch2" : "text-warn")}>
                        {v.ready ? `${v.card.countries.join("+") || "—"}${v.card.smartPlus ? " · Smart+" : ""}${v.card.conversionSource === "new" ? ` · ${tiktokConversionSourceLabel("new")}` : ""}` : v.why}
                      </span>
                    </span>
                    <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-dim">${moneyLabel(v.card.budget)}</span>
                    <span className={"h-1.5 w-1.5 shrink-0 rounded-full " + (v.ready ? "bg-launch2" : v.card.state === "ok" ? "bg-launch2/40" : "bg-warn")} />
                  </button>
                ))}
              </div>

              {/* totals */}
              <div className="flex flex-col gap-1 rounded-lg border border-line bg-surface2/40 px-3 py-2 text-[11px] text-dim">
                <div className="flex items-center justify-between">
                  <span className="text-faint">Campaigns</span>
                  <span className="font-mono tabular-nums">{totalShots}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-faint">Total/day</span>
                  <span className="font-mono tabular-nums">${moneyLabel(totalPerDay)}</span>
                </div>
              </div>

              <SchedulePicker view={schedule} disabled={firing} />

              <button
                type="button"
                onClick={() => {
                  setPreviewed(true);
                  setFireNote(null);
                }}
                disabled={readyViews.length === 0}
                className="mt-1 flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-accent/40 bg-accent/10 text-[13px] font-semibold text-[#9db8ff] transition-all duration-150 hover:border-accent/60 hover:bg-accent/20 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <EyeIcon className="h-4 w-4" />
                Generate preview
              </button>

              {previewed && scheduling ? (
                // Scheduled: the same hand-off, held on the server until the picked moment. The brand
                // gradient, not emerald — emerald stays the colour of "goes live now".
                <button
                  type="button"
                  onClick={() => void fireWave()}
                  data-action="schedule-launch"
                  disabled={fireBlocked || Boolean(schedule.problem) || schedule.at == null}
                  className="animate-pop-in flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-b from-[#5b8dff] to-[#6d5cf0] text-white shadow-[0_8px_28px_rgba(93,120,255,0.35)] transition-all duration-150 hover:shadow-[0_10px_36px_rgba(93,120,255,0.5)] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <CalendarIcon className="h-4 w-4 shrink-0" />
                  <span className="flex min-w-0 flex-col items-start leading-tight">
                    <span className="text-[13.5px] font-bold">{firing ? "Scheduling…" : `Schedule ${totalShots}`}</span>
                    {schedule.at != null && schedule.now > 0 && !schedule.problem ? (
                      <span className="max-w-full truncate text-[10.5px] font-medium text-white/80">
                        {scheduleWhen(schedule.at, schedule.now)} · {scheduleIn(schedule.at, schedule.now)}
                      </span>
                    ) : null}
                  </span>
                </button>
              ) : previewed ? (
                <button
                  type="button"
                  onClick={() => void fireWave()}
                  disabled={fireBlocked}
                  className="animate-pop-in flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-launch2 to-launch text-[13.5px] font-bold text-[#032e20] shadow-[0_8px_28px_rgba(16,185,129,0.35)] transition-all duration-150 hover:shadow-[0_10px_36px_rgba(16,185,129,0.5)] hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 disabled:shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-launch2"
                >
                  <CopyIcon className="h-4 w-4" />
                  {firing ? "Launching…" : `Launch ${totalShots}`}
                </button>
              ) : null}

              {fireNote ? <div className="animate-pop-in rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-center text-[11px] leading-relaxed text-warn">{fireNote}</div> : null}

              {/* gates */}
              {!liveLaunch ? (
                <p className="animate-pop-in rounded-lg border border-line bg-surface2/40 px-3 py-2 text-center text-[11px] leading-relaxed text-dim">
                  This instance reads the live partner but won&apos;t fire at it (not production) — launching is off here.
                </p>
              ) : null}
              {advertisersFailed ? (
                <div className="animate-pop-in flex flex-col items-center gap-1.5 text-center text-[11px] font-semibold leading-relaxed text-warn">
                  <span>Couldn&apos;t load the TikTok advertisers — {advError}.</span>
                  <button
                    type="button"
                    onClick={retryAdvertisers}
                    className="rounded-md border border-accent/40 bg-accent/15 px-2.5 py-1 text-[11.5px] font-semibold text-[#9db8ff] transition-colors hover:bg-accent/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    Retry
                  </button>
                </div>
              ) : null}
              {noAdvertiserCount > 0 ? (
                <p className="animate-pop-in text-center text-[11px] font-semibold leading-relaxed text-warn">
                  {noAdvertiserCount} campaign{noAdvertiserCount === 1 ? " needs" : "s need"} an advertiser — every launch needs somewhere to land.
                </p>
              ) : null}
              {pixelNeededCount > 0 ? (
                <p className="animate-pop-in text-center text-[11px] font-semibold leading-relaxed text-warn">
                  {pixelNeededCount} campaign{pixelNeededCount === 1 ? " needs" : "s need"} a pixel — that advertiser has several, pick one.
                </p>
              ) : null}
              {refusalCount > 0 ? (
                <p className="animate-pop-in text-center text-[11px] font-semibold leading-relaxed text-warn">
                  {refusalCount} campaign{refusalCount === 1 ? " is" : "s are"} incomplete — see the note on the card.
                </p>
              ) : null}

              {/* preview list */}
              {previewed ? (
                <div className="animate-pop-in flex flex-col gap-1.5 rounded-lg border border-line bg-surface2/40 p-3">
                  <p className="pb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-faint">Preview</p>
                  {readyViews.map((v) => {
                    const plan = tiktokBidPlan({ kind: "launch", mode: v.card.mode, typedBid: v.card.bid.trim(), budget: v.card.budget });
                    const bidText = "refusal" in plan ? "—" : plan.label;
                    return (
                      <p key={v.card.id} className="text-[11.5px] leading-snug text-dim">
                        <span className="text-ink">{v.target?.name}</span> → ${moneyLabel(v.card.budget)}/day · {v.card.countries.join("+")}
                        {v.card.smartPlus ? ` · Smart+${v.card.cbo ? " CBO" : ""}` : ""}
                        {v.card.conversionSource === "new" ? ` · ${tiktokConversionSourceLabel("new")}` : ""}
                        <span className="text-[#9db8ff]"> · {bidText}</span>
                      </p>
                    );
                  })}
                  <div className="mt-1 border-t border-line pt-1.5 text-[11.5px] text-ink">
                    {totalShots} campaign{totalShots === 1 ? "" : "s"} · ${moneyLabel(totalPerDay)}/day ·{" "}
                    {scheduling && schedule.at != null && schedule.now > 0 && !schedule.problem
                      ? `held on the server until ${scheduleWhen(schedule.at, schedule.now)}, then fires ONE wave to LION by itself`
                      : "fires ONE wave to LION"}{" "}
                    · the tab is safe to close once accepted (uploads finish first).
                  </div>
                </div>
              ) : null}

              {counts.active > 0 ? (
                <p className="text-center text-[10.5px] leading-relaxed text-faint">
                  {counts.active} TikTok build{counts.active === 1 ? "" : "s"} in flight — the Task Manager drawer tracks them.
                </p>
              ) : null}
            </div>
          </aside>
        </div>
      </main>

      {/* Below `lg` the launch bay sits under every card — a long way down on a phone. This bar keeps
          the wave's state in reach and jumps to the bay; from `lg` up the bay itself is sticky. */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <div className="mx-auto flex max-w-[1440px] items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className={"text-[12.5px] font-semibold " + (readyViews.length === cards.length ? "text-launch2" : "text-warn")}>
              {readyViews.length}/{cards.length} ready
            </p>
            <p className="truncate font-mono text-[10.5px] text-faint">${moneyLabel(totalPerDay)}/day</p>
          </div>
          <button
            type="button"
            onClick={() => document.getElementById("tt-launch-bay")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-accent/40 bg-accent/15 px-3.5 text-[13px] font-semibold text-[#9db8ff] transition-all duration-150 hover:border-accent/60 hover:bg-accent/25 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            Launch bay
            <ChevronDownIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <TiktokAutofillModal
        open={autofillOpen && !firing}
        cards={cards}
        names={Object.fromEntries(view.map((v) => [v.card.id, v.target?.name ?? ""]))}
        room={MAX_CARDS - cards.length}
        advertiserOptions={advertiserOptions}
        configs={configs}
        landings={landings}
        identities={identities}
        onClose={() => setAutofillOpen(false)}
        onCreate={applyAutofill}
        onApply={applyAutofillAll}
      />
    </>
  );
}
