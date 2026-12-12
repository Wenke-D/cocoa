# 27. Lifecycle Progression

## 27.1 Job Start

```text
Starting → Running → Completed → Reporting → Succeeded
```

`Starting` means the launch script was spawned, not that it answered (§3). The
refresh tick harvests the submission id. The poll script's reported word drives
the execution. `Completed` and `Reporting` are the report's half (§10.2).

A run is a sequence of steps, and a step that fails ends the run (convention
§9). Also reachable:

```text
Deploying → Deploy failed      (the deploy script failed; nothing was launched)
Starting → Launch failed       (the launch script failed, or its answer was lost)
Running → Failed               (the execution failed; no later step runs)
Running → Cancelling → Cancelled
Reporting → Report failed      (the report script failed)
```

`Failed` is terminal the moment poll says it. cocoa runs no postprocess, no
report and no mail for such a run (convention §7.3.1).

A job that declares `[postprocess]` has one more step between the execution
and the report (convention §7.9).

```text
Completed → Postprocessing → Reporting → Succeeded
Postprocessing → Postprocess failed   (no report runs)
```

A request to regenerate moves a run from `Succeeded`, `Report failed` or
`Postprocess failed` to `Postprocessing` or `Reporting` again (convention
§7.3.2).

## 27.2 Campaign Start

Starting a Campaign creates a Campaign run plus one Job run per plan call, all at once.

```text
Campaign: Starting

Call 1: Starting
Call 2: Starting
Call 3: Starting
...
```

Every call starts together. No call is ever `Pending` on cocoa's account — only
the cluster can make a run pending.

Children advance independently, and finish out of order:

```text
Campaign Running · 0 / 6 finished
Call 2 Succeeded          Campaign Running · 1 / 6
Call 5 Failed             Campaign Running · 2 / 6   ← siblings keep running
Call 1 Succeeded          Campaign Running · 3 / 6
Call 3 Succeeded          Campaign Running · 4 / 6
Call 6 Succeeded          Campaign Running · 5 / 6
Call 4 Succeeded          Campaign Failed  · 6 / 6   ← aggregate resolves last
```

The Campaign must not reach a terminal status while any child is still active, and
a failed child must not stop its siblings. The Campaign's status is **derived** from
its children, not stored independently of them.

## 27.3 The Refresh Tick

Each workspace has a three-second refresh timer (`REFRESH_INTERVAL_MS` in
`src/main/bridge/refresh.ts`). The timer controls how often cocoa attempts
a refresh. The interval between polls of a particular run depends on script
duration and available capacity.

On each refresh, the engine collects completed deployments and launches,
rescans the workspace and reloads manifests. It then schedules polls,
postprocesses and reports, in that order. The main process publishes changes
to the renderer (§26.3).

### Automatic and manual refresh

The bridge skips a timer tick if a refresh is already in progress.
During an automatic refresh, the engine starts polls, postprocesses and
reports in the background and publishes the current state without waiting
for them.
As scripts finish, the engine updates the corresponding run records.
The next refresh publishes those changes.

When the Human selects **Refresh now**, the bridge waits for any current
refresh to finish. The engine schedules one batch of polls, then waits for
all polls in progress, including those started earlier, before scheduling
postprocesses and reports. Runs that did not fit in the batch remain eligible for a later
refresh. The bridge ignores additional manual requests while one is
queued or running.

### Poll, postprocess and report scheduling

Each workspace has three independent concurrency limits. The defaults are
defined in `src/main/engine/config.ts`.

- **Polls** (`poll_limit`, default 4). The engine skips runs with a poll
  in progress. It gives priority to runs it has never polled, then to the
  run whose previous poll finished earliest. A poll that spans several
  ticks occupies one slot throughout. Polling stops at `COMPLETED` or a
  terminal status (convention §9).
- **Reports** (`report_limit`, default 4). Job and campaign reports share
  this limit. The engine schedules job reports first, then campaign reports
  with any remaining capacity. If cocoa sends mail after a report, the
  same slot remains occupied until the mail operation finishes.
- **Postprocesses** (`postprocess_limit`, default 2). A postprocess can run
  for an hour or longer (`postprocess_timeout`, default 3600 s), so it has
  its own limit and occupies no report slot. A run with a pending
  postprocess is not eligible for a report. When the postprocess ends, a
  later refresh starts the run's report. A postprocess in progress does
  not delay polls or the reports of other runs.

When all slots of a kind are occupied, the pending postprocesses or reports
wait for a later refresh. A job that has just reached `COMPLETED` moves to
`POSTPROCESSING` or `REPORTING` when that step starts. A job awaiting
regeneration is already `POSTPROCESSING` or `REPORTING`, and a campaign
awaiting its report is already `REPORTING` (convention §7.3 and §8.3).

The renderer updates elapsed times locally. These display updates do not
trigger a refresh. The engine uses neither a filesystem watcher (§4.3)
nor per-run timers.
