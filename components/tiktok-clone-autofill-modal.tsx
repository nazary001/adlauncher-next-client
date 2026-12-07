"use client";

// "Autofill all rows" for the TikTok clone / JURO board (owner ask 07.12.2026: «в нашем гло 1 клонере по
// тик току … нужно добавить смену гео, языка, бид роас, бюджет … автофил для массовых действий», with a
// screenshot of the HS clone board's form) — one form whose TICKED fields land on every row of the
// wave: mode + bid / ROAS goal, budget, copies. The form starts from a row's current values ("Start
// from row #N", row 1 by default); editing a value ticks its field, a tick alone sends the value as
// shown. lib/tiktok-clone-autofill says what each row becomes — this file is only the form, in the HS
// form's grammar (components/hs-autofill-modal). Geo and language show LOCKED with the reason: the
// partner's clone and JURO copy the source's countries and language and take no override.

import { useEffect, useState } from "react";
import { TIKTOK_BID_MAX, TIKTOK_BUDGET_MAX, TIKTOK_BUDGET_MIN, TIKTOK_CLONE_MODES, TIKTOK_DEFAULT_BUDGET, TIKTOK_ROAS_MAX, tiktokModeLabel } from "@/lib/tiktok-launch";
import {
  type TiktokCloneAutofillPatch,
  type TiktokCloneBoardMode,
  TIKTOK_CLONE_GEO_LOCKED,
  tiktokAutofillProblem,
  tiktokValueKind,
} from "@/lib/tiktok-clone-autofill";
import { limitMoneyCents, moneyLabel } from "@/lib/types";
import { CheckIcon, ChevronDownIcon, LockIcon, MinusIcon, PlusIcon, SparklesIcon, XIcon } from "./icons";

/** A board row as the form reads it (its current values — the seed of the form). */
export type TiktokAutofillSeedRow = {
  id: string;
  label: string;
  /** The autofill reaches this row (a real source LION has not disowned, not mid-submit). */
  takes: boolean;
  /** Clone: the row's mode ("" = same as the source). JURO: always "" (the source's mode). */
  bidMode: string;
  bid: string;
  budget: string;
  copies: string;
  /** The source's geo / language as LION's name says them ("" while unread) — shown, never set. */
  geo: string;
  language: string;
};

type FieldKey = "bidding" | "budget" | "copies";

type Draft = { bidMode: string; bid: string; budget: string; copies: string };

const draftOf = (r: TiktokAutofillSeedRow | undefined): Draft => ({
  bidMode: r?.bidMode ?? "",
  bid: r?.bid ?? "",
  budget: r?.budget ?? "",
  copies: r?.copies ?? "",
});

const fieldLabel: Record<FieldKey, string> = { bidding: "mode and bid", budget: "budget", copies: "copies" };

export function TiktokCloneAutofillModal({
  rows,
  mode,
  maxCopies,
  defaultCopies,
  onClose,
  onApply,
}: {
  /** The board's rows in table order. */
  rows: TiktokAutofillSeedRow[];
  /** Cloner or JURO — a JURO keeps each source's mode, only its bid is set. */
  mode: TiktokCloneBoardMode;
  maxCopies: number;
  defaultCopies: number;
  onClose: () => void;
  onApply: (patch: TiktokCloneAutofillPatch) => void;
}) {
  const targets = rows.filter((r) => r.takes);
  const skipped = rows.length - targets.length;
  const [seedId, setSeedId] = useState(() => targets[0]?.id ?? rows[0]?.id ?? "");
  const [draft, setDraft] = useState<Draft>(() => draftOf(rows.find((r) => r.id === seedId)));
  const [ticked, setTicked] = useState<Set<FieldKey>>(() => new Set());
  const seed = rows.find((r) => r.id === seedId);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const tick = (k: FieldKey) =>
    setTicked((s) => {
      if (s.has(k)) return s;
      const next = new Set(s);
      next.add(k);
      return next;
    });
  const toggle = (k: FieldKey) =>
    setTicked((s) => {
      const next = new Set(s);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  /** An edit ticks its field — what the buyer types is what they mean to send. */
  const edit = (k: FieldKey, patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    tick(k);
  };
  /** Start over from another row's current values. */
  const reseed = (id: string) => {
    setSeedId(id);
    setDraft(draftOf(rows.find((r) => r.id === id)));
    setTicked(new Set());
  };

  const juro = mode === "juro";
  const kind = juro ? "bid" : tiktokValueKind(draft.bidMode);
  const modeDef = TIKTOK_CLONE_MODES.find((o) => o.value === draft.bidMode);
  const copiesN = Math.min(maxCopies, Math.max(1, Math.round(Number(draft.copies) || defaultCopies)));
  const patch: TiktokCloneAutofillPatch = {
    ...(ticked.has("bidding") ? { bidding: { bidMode: juro ? "" : draft.bidMode, bid: kind === "none" ? "" : draft.bid } } : {}),
    ...(ticked.has("budget") ? { budget: draft.budget } : {}),
    ...(ticked.has("copies") ? { copies: draft.copies } : {}),
  };
  const problem = targets.length === 0 ? "No row takes an autofill right now" : tiktokAutofillProblem(patch, { mode, maxCopies });

  const modeName = juro ? "Source's mode" : draft.bidMode ? tiktokModeLabel(draft.bidMode) : "Same as source";
  const valueText = kind === "none" ? "" : draft.bid.trim() ? (kind === "roas" ? ` · ×${draft.bid}` : ` · $${draft.bid}`) : " · source's bid";
  const bidHint = juro
    ? "A JURO keeps each source's mode — only the bid is yours. Empty = every row takes its own source's bid again."
    : !draft.bidMode
      ? "Every row keeps its source's mode. A typed bid (USD) rides on every row; empty = each row takes its own source's bid again."
      : kind === "roas"
        ? "Every row: Min ROAS with this goal — a multiplier, 1,20 = 120 %. Value optimisation needs a Purchase source: a ViewContent / Search one is flagged on its row."
        : kind === "bid"
          ? "Every row: Bid cap with this bid per conversion, USD — digits fill cents (46 → 0,46)."
          : `Every row: ${modeDef?.label ?? "this mode"} — it takes no bid and no ROAS goal.${draft.bidMode === "VO_HIGHEST_VALUE" ? " Value optimisation needs a Purchase source." : ""}`;

  const check = (k: FieldKey, on: boolean, disabled = false) => (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={`Set ${fieldLabel[k]} on every row`}
      disabled={disabled}
      onClick={() => toggle(k)}
      className={
        "flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors disabled:cursor-not-allowed disabled:opacity-40 " +
        (on ? "border-accent bg-accent text-white" : "border-line2 bg-surface hover:border-accent/60")
      }
    >
      {on ? <CheckIcon className="h-3.5 w-3.5" /> : null}
    </button>
  );
  const group = (k: FieldKey, title: string, preview: string, body: React.ReactNode) => {
    const on = ticked.has(k);
    return (
      <section className={"flex flex-col gap-2.5 rounded-xl border px-3.5 py-3 transition-colors " + (on ? "border-accent/40 bg-accent/[0.06]" : "border-line bg-surface2/40")}>
        <div className="flex items-center gap-2.5">
          {check(k, on)}
          <button type="button" onClick={() => toggle(k)} className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left focus-visible:outline-none">
            <span className={"text-[13px] font-semibold " + (on ? "text-ink" : "text-dim")}>{title}</span>
            <span className="max-w-[55%] truncate text-right font-mono text-[11px] text-faint">{preview}</span>
          </button>
        </div>
        {body}
      </section>
    );
  };

  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div className="animate-fade-in absolute inset-0 bg-black/55 backdrop-blur-[2px]" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Autofill all rows"
        className="animate-pop-in relative flex max-h-[88vh] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_30px_80px_rgba(0,0,0,0.6)]"
      >
        {/* header */}
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-accent/25 to-accent2/25 text-[#9db8ff]">
              <SparklesIcon className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold leading-tight text-ink">Autofill all rows</h2>
              <p className="mt-1 text-[12px] leading-snug text-dim">
                The ticked fields land on <span className="font-medium text-ink">every row</span> of the wave — {targets.length} row{targets.length === 1 ? "" : "s"}
                {skipped > 0 ? ` (${skipped} skipped: not a source LION knows, or in flight)` : ""}. Untouched fields stay as each row has them.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-faint transition-colors hover:bg-raise hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>

        {/* seed */}
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-faint">Start from</span>
          <div className="relative min-w-0 flex-1 sm:max-w-[360px]">
            <select
              value={seedId}
              onChange={(e) => reseed(e.target.value)}
              aria-label="Start from row"
              className="h-8 w-full cursor-pointer appearance-none truncate rounded-md border border-line bg-surface2 px-2 pr-7 text-[12px] text-ink outline-none transition-colors hover:border-line2 focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
            >
              {rows.map((r, i) => (
                <option key={r.id} value={r.id} className="bg-surface text-ink">
                  #{i + 1} · {r.label.length > 60 ? `${r.label.slice(0, 60)}…` : r.label}
                  {r.takes ? "" : " (not in the wave)"}
                </option>
              ))}
            </select>
            <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-faint" />
          </div>
        </div>

        {/* fields */}
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
          {/* Targeting — locked: the partner's clone / JURO copy the source's geo and language. */}
          <section className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface2/40 px-3.5 py-3 opacity-80" aria-label="Targeting (locked)">
            <div className="flex items-center gap-2.5">
              <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border border-dashed border-line2 text-faint">
                <LockIcon className="h-2.5 w-2.5" />
              </span>
              <span className="flex min-w-0 flex-1 items-center justify-between gap-3">
                <span className="text-[13px] font-semibold text-dim">Targeting · Geo · Language</span>
                <span className="max-w-[55%] truncate text-right font-mono text-[11px] text-faint">
                  {seed?.geo ? `${seed.geo}${seed.language ? ` · ${seed.language}` : ""} — as the source` : "as each source"}
                </span>
              </span>
            </div>
            <p className="text-[11px] leading-snug text-warn">{TIKTOK_CLONE_GEO_LOCKED}</p>
          </section>

          {group(
            "bidding",
            juro ? "Bid" : "Mode · Bid · ROAS",
            `${modeName}${valueText}`,
            <div className="grid grid-cols-[minmax(0,1fr)_130px] gap-2">
              <div className="relative">
                {juro ? (
                  <span className="flex h-9 items-center gap-1.5 rounded-lg border border-dashed border-line px-3 text-[12px] text-faint" title="JURO keeps the source's mode — only the bid is yours">
                    <LockIcon className="h-3 w-3 shrink-0" />
                    Source&apos;s mode
                  </span>
                ) : (
                  <>
                    <select
                      value={draft.bidMode}
                      onChange={(e) => {
                        const bidMode = e.target.value;
                        // Dollars and a multiplier never trade places: a change of KIND clears the value.
                        edit("bidding", { bidMode, bid: tiktokValueKind(bidMode) === kind ? draft.bid : "" });
                      }}
                      aria-label="Mode for every row"
                      className="h-9 w-full cursor-pointer appearance-none rounded-lg border border-line bg-surface2 px-3 pr-7 text-[12.5px] text-ink outline-none transition-colors hover:border-line2 focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
                    >
                      <option value="" className="bg-surface text-ink">
                        Same as source
                      </option>
                      {TIKTOK_CLONE_MODES.map((o) => (
                        <option key={o.value} value={o.value} className="bg-surface text-ink">
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDownIcon className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-faint" />
                  </>
                )}
              </div>
              <div className="relative">
                {kind === "roas" ? (
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 font-mono text-[12px] font-semibold text-[#9db8ff]">×</span>
                ) : kind === "bid" ? (
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[11.5px] text-faint">$</span>
                ) : null}
                <input
                  value={kind === "none" ? "" : draft.bid}
                  onChange={(e) => edit("bidding", { bid: limitMoneyCents(e.target.value, kind === "roas" ? TIKTOK_ROAS_MAX : TIKTOK_BID_MAX) })}
                  disabled={kind === "none"}
                  inputMode="decimal"
                  aria-label={kind === "roas" ? "ROAS goal for every row" : "Bid for every row"}
                  placeholder={kind === "none" ? "no value" : kind === "roas" ? "1,20" : !juro && draft.bidMode ? "0,46" : "source's bid"}
                  title={kind === "roas" ? "ROAS goal as a MULTIPLIER — 1,20 = 120 % · digits fill hundredths (120 → 1,20)" : kind === "bid" ? "Bid per conversion, USD — digits fill cents (46 → 0,46)" : "This mode takes no value"}
                  className={
                    "h-9 w-full rounded-lg border border-line bg-surface2 px-3 font-mono text-[12.5px] tabular-nums text-ink outline-none transition-colors hover:border-line2 focus:border-accent/60 focus:ring-2 focus:ring-accent/15 disabled:cursor-not-allowed disabled:opacity-50 " +
                    (kind === "bid" ? "pl-6" : kind === "roas" ? "pr-6" : "")
                  }
                />
              </div>
              <p className="col-span-2 text-[11px] leading-snug text-faint">{bidHint}</p>
            </div>,
          )}

          {group(
            "budget",
            "Budget",
            draft.budget ? `$${moneyLabel(draft.budget)}/day` : "—",
            <div className="flex flex-col gap-1.5">
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[12px] text-faint">$</span>
                <input
                  value={draft.budget}
                  onChange={(e) => edit("budget", { budget: limitMoneyCents(e.target.value, TIKTOK_BUDGET_MAX) })}
                  inputMode="decimal"
                  placeholder={TIKTOK_DEFAULT_BUDGET}
                  aria-label="Daily budget for every row"
                  title={`Daily budget, USD — digits fill cents (2500 → 25,00) · TikTok takes $${TIKTOK_BUDGET_MIN}/day at least`}
                  className="h-9 w-full rounded-lg border border-line bg-surface2 px-3 pl-6 font-mono text-[12.5px] tabular-nums text-ink outline-none transition-colors hover:border-line2 focus:border-accent/60 focus:ring-2 focus:ring-accent/15"
                />
              </div>
              <p className="text-[11px] leading-snug text-faint">
                USD a day for every row (a Smart+ CBO source: the campaign&apos;s budget) · TikTok takes ${TIKTOK_BUDGET_MIN} at least · digits fill cents (2500 → 25,00)
              </p>
            </div>,
          )}

          {group(
            "copies",
            "Copies",
            draft.copies ? `×${draft.copies}` : `wave default (${defaultCopies})`,
            <div className="flex items-center gap-3">
              <div className="flex h-9 items-stretch overflow-hidden rounded-lg border border-line bg-surface2 transition-colors focus-within:border-accent/60 focus-within:ring-2 focus-within:ring-accent/15">
                <button
                  type="button"
                  onClick={() => edit("copies", { copies: String(Math.max(1, copiesN - 1)) })}
                  disabled={copiesN <= 1}
                  aria-label="Fewer copies"
                  className="flex w-9 shrink-0 items-center justify-center text-faint transition-colors hover:bg-raise hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <MinusIcon className="h-3.5 w-3.5" />
                </button>
                <span className="pointer-events-none self-center font-mono text-[11px] text-faint">×</span>
                <input
                  value={draft.copies}
                  onChange={(e) => {
                    const raw = e.target.value.replace(/\D/g, "").slice(0, 2);
                    edit("copies", { copies: raw !== "" && Number(raw) > maxCopies ? String(maxCopies) : raw });
                  }}
                  inputMode="numeric"
                  placeholder={String(defaultCopies)}
                  aria-label="Copies for every row"
                  className="w-12 bg-transparent px-1 text-center font-mono text-[12.5px] tabular-nums text-ink outline-none placeholder:text-faint"
                />
                <button
                  type="button"
                  onClick={() => edit("copies", { copies: String(Math.min(maxCopies, copiesN + 1)) })}
                  disabled={copiesN >= maxCopies}
                  aria-label="More copies"
                  className="flex w-9 shrink-0 items-center justify-center text-faint transition-colors hover:bg-raise hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="text-[11px] leading-snug text-faint">
                empty = the wave default ({defaultCopies}) · max {maxCopies}
              </p>
            </div>,
          )}
        </div>

        {/* footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-5 py-3.5">
          <p className={"min-w-0 flex-1 text-[11px] leading-snug " + (problem && ticked.size > 0 ? "text-warn" : "text-faint")}>
            {ticked.size === 0
              ? "Tick a field — or just edit it — and it lands on every row."
              : (problem ?? `Will set ${Object.keys(patch).length} field${Object.keys(patch).length === 1 ? "" : "s"} on ${targets.length} row${targets.length === 1 ? "" : "s"}. The board re-previews before the fire.`)}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line bg-surface px-3.5 py-2 text-[13px] font-medium text-dim transition-colors hover:border-line2 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={problem !== null}
              onClick={() => onApply(patch)}
              className={
                "flex items-center gap-2 rounded-lg border border-accent/40 bg-accent/15 px-3.5 py-2 text-[13px] font-semibold " +
                "text-[#9db8ff] transition-all duration-150 hover:border-accent/60 hover:bg-accent/25 active:scale-[0.98] " +
                "disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              }
            >
              <SparklesIcon className="h-4 w-4" />
              Apply to {targets.length} row{targets.length === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
