# 26. The Engine Boundary

The engine is the whole domain: manifests, templates, the run lifecycle, the
poll protocol, reports, cancel, campaign fan-out. Each workspace has its own
(convention §5). It lives in the **main process**
(`src/main/engine/`) and the renderer never contains a copy of any of it.

The renderer reads a snapshot and asks for operations by name. It must not
mutate domain state, and there must be no path by which it could.

```ts
// src/main/bridge/operations.ts — plain functions over the engine, so they can be
// exercised without an Electron app around them. The ipcMain handlers in
// index.ts are wiring: call one of these, publish, answer.
start(engine, name, parameters, target_cluster, trigger): StartResult
cancel(engine, target): CancelResult
report(engine, target): ReportResult
rerun_report(engine, target): RerunReportResult
refresh(engine): RefreshReport
```

Every one of them **answers rather than throws**. A refusal is an outcome the
user reads — an invalid manifest, a campaign plan with a bad call, a report too
large to send — not a crash and not an exception the renderer has to catch.

`start` on a Campaign entity performs the whole fan-out: it produces the plan,
validates it against the Explorer, dispatches every call, and returns the Campaign
run id. Plan production lives behind this boundary — the UI never builds a plan.

Because a Campaign dispatch creates several Job runs at once, `start` must be
atomic from the UI's perspective: either the Campaign run and all its child runs
exist, or nothing was created.

`trigger` — `Human` or `Agent` — is the whole difference between a click and an
agent's call (§43): same lookup, same validation, same guarded engine, one
word on the record (§10.6).

`target_cluster` is the name a Job start chose, or null for a Campaign. The
engine validates it against the job's current manifest on every way in,
before the check, so the Start page's choice and an agent's request are
refused alike (convention §7.1).

## 26.1 In-memory State and Persistence

The engine reads run records from memory. It applies changes in memory
and writes them to the experiment folders
([convention §12](../convention/12-what-cocoa-writes.md)).

The engine loads run records when it first discovers an experiment folder.
External edits to those records become visible when the workspace reopens.
On each refresh, the engine scans the workspace for added and removed folders
and reloads each `cocoa.toml` (convention §5.1).

The engine maintains separate maps for jobs and campaigns. Each entry holds
the manifest and run records for one experiment. If a manifest becomes
invalid, the entry stays in its current map with the validation error. If the
manifest changes kind, the engine moves the entry to the corresponding map.
The engine derives the next run ID from the experiment's records (§5.4).

When the workspace window closes, `close()` marks interrupted deployments and
launches as errors (convention §10) and stops active poll, postprocess,
report and mail scripts. The engine rejects further writes to the workspace.
When the workspace reopens, cocoa retries interrupted postprocesses and
reports. The run record identifies the pending step, so a postprocess that
ended before the close does not run again (convention §7.9).

## 26.2 Guarded Writes, No Queue

Engine operations can run while a script is in progress. After an `await`,
each operation must verify that its write is still valid.

- `poll_run` records `history.length` before starting the poll script. If the
  status history changes before the script returns, the engine discards the
  result. For example, a poll started before cancellation cannot overwrite
  a subsequent transition to `CANCELLING`.
- `cancel_run` checks again after the cancel script finishes. It sets
  `CANCELLING` only if the run is still cancellable.
- `start_job` allocates the run ID and creates its record in one synchronous
  step before starting the launch script. Concurrent starts therefore receive
  distinct IDs.

- `postprocess_run` checks after the script returns that the workspace is
  still open and the run still exists. Otherwise it writes nothing and
  leaves the staging directory for the next attempt to remove.

The bridge allows only one refresh at a time per workspace (§27.3). Polls,
postprocesses and reports can continue after a refresh ends. The engine uses
separate `Underway` instances to track active polls, postprocesses and
reports by experiment folder and run ID, preventing duplicate invocations of
a script for a run. A run's report does not start while its record marks a
postprocess as pending, so the two scripts never run together for one run.

## 26.3 The Backend Judges Change

The renderer is told conclusions, never asked to work them out.

The main process keeps its own model of the world, rebuilds it each cycle, and
turns the difference into events (`diff_worlds` in `src/main/bridge/sync.ts`):

```text
cocoa:bootstrap   once, on load — the one full-state message
cocoa:events      batches thereafter:
                   entity   | job-run | campaign-run   upserted | removed
                   notice
                   refreshed                        (content-free heartbeat)
```

Rules that make this safe:

- **Upserts carry the whole entry.** Entry-level over-push, never field diffs.
- **A removal names the experiment as well as the run.** An upsert does not
  need to — the run carries its own `job_id` — but a removal has no run left to
  carry it, and a run id alone no longer identifies anything (§10).
- **One batch per logical operation**, so the renderer never sees a torn world.
  A start's events are sent *before* its answer resolves.
- **`last_successful_query` is excluded from entry identity.** It changes on
  every rebuild, so including it would mark every entry changed on every tick.
  When query health actually flips, other fields change with it.
- A fresh page owns nothing, which is why bootstrap is irreducible.
- The Events view (§11.1) is the renderer's alone: it holds every entry as
  it was, so when an upsert arrives it can say what moved, in a sentence
  (`journal.ts`). The backend sends nothing for it and keeps nothing; a fresh
  page starts with an empty journal.

## 26.4 Notices

The engine tracks poll errors by run. Each refresh includes the first
outstanding poll error for each job. The engine clears a run's error when
a later poll returns without an exception, the run disappears or the run
is no longer eligible for polling. A valid `UNREACHABLE` response updates
the run status without raising a script error (convention §10).

The bridge summarizes refresh errors in `src/main/bridge/notices.ts`. It
shows the first error message and the number of additional errors, if any.

- **Automatic refresh.** The bridge sends a `notice` when the error summary
  changes or an error recurs after a successful refresh. It suppresses
  consecutive identical summaries.
- **Manual refresh.** When the Human selects **Refresh now**, the bridge
  sends the error summary or `Refreshed.` on success.

The renderer displays one notice at a time. A new notice replaces the
previous one. Informational notices expire after four seconds. Errors
remain visible until the Human dismisses them or another notice replaces them.
