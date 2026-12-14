import { NextResponse } from "next/server";
import { sessionFromCookieHeader } from "@/lib/session";
import { deleteTaskRow, findTaskRow, pickTaskFields, readTeamTasks, storeConfigured, taskScopeFilter, upsertTaskRow } from "@/lib/task-store";

// HS tasks share the `launch_tasks` collection (no separate deploy), tagged partner="br" so they
// live alongside MO rows without colliding — the MO reader excludes "br", this reader takes only
// "br". Same shared-visibility + owner-authority model as /api/launch-tasks.
export const maxDuration = 60;

const HS_PARTNER = "br";

const WINDOW_MS = 7 * 24 * 3_600_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 3;

type Row = Record<string, unknown>;

const num = (v: unknown): number | undefined => {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** Stored row → HS client task. LION-specific fields ride in reused columns: the durable LION
 *  task id in `link`, the kind (launch|duplicate) in `gcm`, the ad count in `ad_id`. */
function toClient(r: Row): Row {
  const updated = typeof r.updatedAt === "string" ? Date.parse(r.updatedAt) : NaN;
  return {
    id: r.task_id,
    owner: r.owner ?? null,
    name: r.name ?? "",
    geo: r.geo ?? "",
    budget: r.budget ?? "",
    status: r.status ?? "queued",
    stage: r.stage ?? null,
    lionTaskId: r.link ?? null,
    kind: r.gcm ?? null,
    campaignId: r.campaign_id ?? null,
    adsetId: r.adset_id ?? null,
    adCount: num(r.ad_id) ?? null,
    bid: r.bid ?? null,
    error: r.error ?? null,
    // Server-launch-queue flags (same meaning as /api/launch-tasks): srv=1 the queue owns the row,
    // retry=1 the owner may re-queue it.
    srv: r.srv === 1 || r.srv === true ? 1 : 0,
    retry: r.retry === 1 || r.retry === true ? 1 : 0,
    queued_at: num(r.queued_at) ?? null,
    // A scheduled launch: the moment the queue holds it until (lib/launch-schedule); null otherwise.
    scheduled_at: num(r.scheduled_at) ?? null,
    started_at: num(r.started_at) ?? null,
    finished_at: num(r.finished_at) ?? null,
    updated_ms: Number.isFinite(updated) ? updated : null,
  };
}

function callerOf(req: Request): string | null {
  const session = sessionFromCookieHeader(req.headers.get("cookie"));
  return session?.username ? String(session.username) : null;
}

/** GET → the team's HS tasks from the last 7 days (shared view). */
export async function GET(req: Request) {
  const user = callerOf(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!storeConfigured()) return NextResponse.json({ ok: false, tasks: [] });
  // Bounded + short-cached read (task-store) — see /api/launch-tasks; keeps the team's HS polling
  // from hammering the shared store and serves the last good list through a store blip.
  const cutoff = Date.now() - WINDOW_MS;
  const { ok, tasks } = await readTeamTasks("hs", taskScopeFilter({ partner: HS_PARTNER }, cutoff), toClient, {
    limit: PAGE_SIZE * MAX_PAGES,
  });
  if (!ok) return NextResponse.json({ ok: false, tasks: [] });
  return NextResponse.json({ ok: true, now: Date.now(), tasks });
}

/** POST → upsert one HS task by task_id (partner forced to "br", owner from the session). */
export async function POST(req: Request) {
  const user = callerOf(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!storeConfigured()) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const items = (Array.isArray(body.tasks) ? body.tasks : [body]).filter(
    (x): x is Record<string, unknown> => !!x && typeof x === "object",
  );
  if (items.length === 0 || items.length > 25) {
    return NextResponse.json({ ok: false, reason: "bad_batch" }, { status: 400 });
  }
  if (items.some((item) => !String(item.task_id ?? ""))) {
    return NextResponse.json({ ok: false, reason: "no_task_id" }, { status: 400 });
  }
  let forbidden = false;
  let failed: string | null = null;
  // Failure states never get another write after them, so a failure-write for a row that no
  // longer exists can only be a stale client resurrecting an admin-deleted zombie (live 08-12:
  // a sleeping tab's 60-min cap re-created rows deleted minutes earlier). Skip the create; a
  // legit first-write is always queued/running/submitted (client) or the server-side stamp.
  // "done" stays writable as a first write — losing a real completion would be worse.
  const failureStates = new Set(["error", "interrupted"]);
  try {
    for (let i = 0; i < items.length; i += 8) {
      const results = await Promise.all(
        items.slice(i, i + 8).map(async (item) => {
          const fields = pickTaskFields(item);
          const incoming = String(fields.status ?? "");
          // STRICT read: a store blip must not read as "row absent" — the zombie-guard below
          // would swallow a terminal error-write while answering ok:true, and the client never
          // retries a claimed success. A store failure throws instead → the batch answers 502
          // below and the client's next save retries it.
          const existing = await findTaskRow(String(item.task_id), true);
          // A row the server pump parked on the BID GATE (LION resolved other bidding than the
          // buyer asked — the clone stays PAUSED) is the pump's verdict: no client poll may flip
          // it "done"/"running" (audit 09-09 — the read-back guard otherwise leaked through here).
          if (existing?.status === "error" && existing.stage === "bid-gate") return { ok: true as const };
          if (incoming !== "done") {
            if (!existing && failureStates.has(incoming)) return { ok: true as const };
            // done is TERMINAL: a stale tab's heartbeat, 60-min cap or late error must never
            // demote a row that already recorded the real completion (live 08-13: tasks the
            // buyer saw finish were re-written to "Still not finished after 60 min").
            if (existing?.status === "done") return { ok: true as const };
          }
          // partner:"br" is forced here — the wire never sets it, so an MO row can't masquerade as HS.
          // { client: true }: the server flags are stripped and a write to a queue-owned row is ignored.
          return upsertTaskRow(user, String(item.task_id), { ...fields, partner: HS_PARTNER }, { client: true });
        }),
      );
      for (const r of results) {
        if (!r.ok) {
          if (r.reason === "forbidden") forbidden = true;
          else failed = r.detail ?? r.reason;
        }
      }
    }
  } catch (e) {
    // Store down / timed out mid-batch — answer structured JSON (the proxyless 500 of a raised
    // rejection carries no body the client can read), and let the caller's next save retry.
    return NextResponse.json({ ok: false, error: `store: ${(e as Error).message ?? String(e)}` }, { status: 502 });
  }
  if (forbidden && items.length === 1) return NextResponse.json({ ok: false, reason: "forbidden" }, { status: 403 });
  if (failed) return NextResponse.json({ ok: false, error: failed }, { status: 502 });
  return NextResponse.json({ ok: true });
}

/** DELETE ?taskIds=… → remove the caller's HS rows (foreign rows skipped). Kept for parity/admin;
 *  the drawer itself never deletes (errors are a permanent team-visible record). */
export async function DELETE(req: Request) {
  const user = callerOf(req);
  if (!user) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!storeConfigured()) return NextResponse.json({ ok: false, reason: "not_configured" }, { status: 500 });
  const ids = (new URL(req.url).searchParams.get("taskIds") ?? new URL(req.url).searchParams.get("taskId") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0) return NextResponse.json({ ok: false, reason: "no_task_id" }, { status: 400 });
  try {
    for (let i = 0; i < ids.length; i += 8) {
      await Promise.all(
        ids.slice(i, i + 8).map(async (id) => {
          const found = await findTaskRow(id);
          // A row the launch queue still OWNS and has not settled (queued / running) is not the
          // client's to delete: its job would run on without a row (and re-create a nameless one).
          if (found && found.owner === user && !(found.srv && (found.status === "queued" || found.status === "running"))) {
            await deleteTaskRow(found.documentId);
          }
        }),
      );
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 502 });
  }
}
