"use client";

// The "Schedule launch" control of a launch bay (Facebook board, TikTok board): a switch, the day
// as four chips (today … +3 days — the horizon, lib/launch-schedule), the time as one field with a
// few one-tap picks, and a line that says in plain words when the wave will start. All times are
// the BROWSER's own zone, named under the line. The board owns the state (useSchedule) and reads
// `at` / `problem` from it at the click; this file only draws and edits it.

import { useEffect, useState } from "react";
import {
  SCHEDULE_MAX_AHEAD_DAYS,
  atOf,
  dayKeyOf,
  hhmmOf,
  minuteFromNow,
  scheduleDays,
  scheduleIn,
  scheduleProblem,
  scheduleWhen,
  zoneLabel,
} from "@/lib/launch-schedule";
import { CalendarIcon } from "./icons";

export type ScheduleState = {
  /** The switch: off = Launch fires at once, exactly as before. */
  on: boolean;
  /** Local calendar day, YYYY-MM-DD. */
  day: string;
  /** Local wall-clock time, HH:MM. */
  time: string;
};

export type ScheduleView = {
  state: ScheduleState;
  set: (next: ScheduleState) => void;
  /** A clock that ticks every 15 s — the "in 2 h 5 min" line and the validity follow it. */
  now: number;
  /** The picked moment (epoch ms) — null while the switch is off or the fields name no moment. */
  at: number | null;
  /** Why the picked moment cannot be used (the sentence under the picker); null = fine or off. */
  problem: string | null;
  /** The moment to launch at, re-checked against the clock at the click: `at` when the switch is on
   *  and the moment is usable, null when the switch is off, and `{ problem }` when it is on but the
   *  moment has gone stale meanwhile (a tab left open past its own schedule). */
  resolve: () => { at: number | null } | { problem: string };
};

/** A sensible first suggestion when the switch is turned on: the next full hour that is at least
 *  half an hour away. */
function suggest(now: number): { day: string; time: string } {
  const d = new Date(now + 30 * 60_000);
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  return { day: dayKeyOf(d.getTime()), time: hhmmOf(d.getTime()) };
}

export function useSchedule(): ScheduleView {
  const [state, setState] = useState<ScheduleState>({ on: false, day: "", time: "" });
  // 0 until mounted: the server render and the hydration must agree, and the clock is the browser's.
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const iv = window.setInterval(tick, 15_000);
    return () => window.clearInterval(iv);
  }, []);

  const set = (next: ScheduleState) => {
    // Turned on without a moment yet → start from the suggestion instead of two empty fields.
    if (next.on && (!next.day || !next.time)) {
      const s = suggest(Date.now());
      setState({ on: true, day: next.day || s.day, time: next.time || s.time });
      return;
    }
    setState(next);
  };

  const at = state.on ? atOf(state.day, state.time) : null;
  const problem = state.on && now > 0 ? scheduleProblem(at, now) : null;
  const resolve = (): { at: number | null } | { problem: string } => {
    if (!state.on) return { at: null };
    const fresh = atOf(state.day, state.time);
    const clock = Date.now();
    const why = scheduleProblem(fresh, clock);
    if (!why) return { at: fresh };
    setNow(clock); // the picker shows the reason at once, not at its next tick
    return { problem: why };
  };
  return { state, set, now, at, problem, resolve };
}

const QUICK: ReadonlyArray<{ label: string; addMin: number }> = [
  { label: "+30 min", addMin: 30 },
  { label: "+1 h", addMin: 60 },
  { label: "+3 h", addMin: 180 },
  { label: "+12 h", addMin: 720 },
];

export function SchedulePicker({ view, disabled = false }: { view: ScheduleView; disabled?: boolean }) {
  const { state, set, now, at, problem } = view;
  const days = now > 0 ? scheduleDays(now) : [];
  // A day that fell off the front of the list (the tab stayed open past midnight) is still shown
  // as picked nowhere — the problem line says the time has passed.
  const quick = (addMin: number) => {
    const t = minuteFromNow(addMin);
    set({ on: true, day: dayKeyOf(t), time: hhmmOf(t) });
  };

  return (
    <div
      data-schedule={state.on ? "on" : "off"}
      className={
        "flex flex-col rounded-xl border transition-colors duration-150 " +
        (state.on ? "border-accent/40 bg-accent/[0.06]" : "border-line bg-surface2/40")
      }
    >
      <button
        type="button"
        role="switch"
        aria-checked={state.on}
        disabled={disabled}
        onClick={() => set({ ...state, on: !state.on })}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-raise/40 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      >
        <CalendarIcon className={"h-4 w-4 shrink-0 " + (state.on ? "text-[#9db8ff]" : "text-faint")} />
        <span className="min-w-0 flex-1">
          <span className={"block text-[12.5px] font-semibold " + (state.on ? "text-ink" : "text-dim")}>Schedule launch</span>
          <span className="block truncate text-[10.5px] text-faint">
            {state.on ? "The server starts it at the set time — the tab can be closed" : "Off — Launch starts right away"}
          </span>
        </span>
        <span
          aria-hidden="true"
          className={
            "relative h-5 w-9 shrink-0 rounded-full border transition-colors duration-150 " +
            (state.on ? "border-accent/60 bg-accent/50" : "border-line2 bg-surface2")
          }
        >
          <span
            className={
              "absolute top-[2px] h-3.5 w-3.5 rounded-full transition-all duration-150 " +
              (state.on ? "left-[18px] bg-white" : "left-[2px] bg-faint")
            }
          />
        </span>
      </button>

      {state.on ? (
        <div className="animate-pop-in flex flex-col gap-2.5 border-t border-accent/20 px-3 pb-3 pt-2.5">
          <div className="flex flex-col gap-1.5">
            <span className="select-none text-[10px] font-medium uppercase tracking-[0.14em] text-faint">Day</span>
            <div className="grid grid-cols-4 gap-1">
              {days.map((d) => {
                const active = state.day === d.key;
                return (
                  <button
                    key={d.key}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    data-day={d.key}
                    onClick={() => set({ ...state, day: d.key })}
                    className={
                      "flex min-w-0 flex-col items-center rounded-lg border px-1 py-1.5 leading-tight transition-colors duration-150 " +
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50 " +
                      (active
                        ? "border-accent/50 bg-accent/20 text-[#9db8ff]"
                        : "border-line bg-surface2/50 text-dim hover:border-line2 hover:text-ink")
                    }
                  >
                    <span className="max-w-full truncate text-[11.5px] font-semibold">{d.label}</span>
                    <span className="max-w-full truncate font-mono text-[9.5px] opacity-75">{d.sub}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="select-none text-[10px] font-medium uppercase tracking-[0.14em] text-faint">Time</span>
            <div className="flex items-center gap-1.5">
              <input
                type="time"
                value={state.time}
                disabled={disabled}
                aria-label="Launch time"
                onChange={(e) => set({ ...state, time: e.target.value })}
                className="h-9 w-[104px] shrink-0 rounded-lg border border-line bg-surface px-2 font-mono text-[13.5px] tabular-nums text-ink outline-none transition-colors [color-scheme:dark] focus:border-accent/60 disabled:cursor-not-allowed disabled:opacity-50"
              />
              <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
                {QUICK.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    disabled={disabled}
                    onClick={() => quick(q.addMin)}
                    title={`Set the time to ${q.label.replace("+", "")} from now`}
                    className="h-9 min-w-0 truncate rounded-lg border border-line bg-surface2/50 px-0.5 font-mono text-[10px] text-dim transition-colors hover:border-accent/40 hover:text-[#9db8ff] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {q.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {problem ? (
            <p role="alert" data-schedule-problem className="text-[11px] font-semibold leading-relaxed text-warn">
              {problem}
            </p>
          ) : at != null && now > 0 ? (
            <p data-schedule-when className="text-[11.5px] leading-relaxed text-ink">
              Starts <span className="font-semibold text-[#9db8ff]">{scheduleWhen(at, now)}</span>
              <span className="text-dim"> · {scheduleIn(at, now)}</span>
            </p>
          ) : null}
          <p className="text-[10px] leading-relaxed text-faint">
            Your time ({zoneLabel(now || undefined)}) · up to {SCHEDULE_MAX_AHEAD_DAYS} days ahead · cancel or launch early from the Task Manager
          </p>
        </div>
      ) : null}
    </div>
  );
}
