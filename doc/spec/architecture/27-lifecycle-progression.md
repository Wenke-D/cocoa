# 27. Lifecycle Progression

## 27.1 Job Start

```text
Starting → Running → Completed → Analyzing → Succeeded
```

`Starting` means the launch script was spawned, not that it answered (§3). The
refresh tick harvests the submission id. The poll script's reported word drives
the rest; `Completed` and `Analyzing` are the report's half (§10.2).

Also reachable:

```text
Running → Failed          (its report runs after, beside the status)
Running → Cancelling → Cancelled
anywhere → Error          (cocoa could not carry out its own side)
```

`Failed` is terminal the moment poll says it, and stays so: the report a failed
run gets is recorded beside its status and never moves it (convention §7.3.1).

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

One clock drives everything: `REFRESH_INTERVAL_MS = 3000` in
`src/main/bridge/refresh.ts`. On each tick the engine collects the finished
deploys and launches and reads the manifests again. It then starts the polls
and the reports that are due. Last, the main process builds the world again
and publishes the difference.

A tick waits for no script. A launch and a deploy are spawned by a start and
collected by a later tick (§27.1). A tick starts a poll, a report or a mail
script and does not wait for it either. Each of these scripts can take as long
as its timeout (convention §6), and a tick that waited would publish nothing
during that time. When the script ends, its result goes to the record of the
run, and the next tick publishes it. The tick that starts the report of a
`COMPLETED` run sets the run to `ANALYZING` and publishes that status itself.

- **Polls.** At most `poll_limit` (4) polls execute at the same time. This
  limit bounds the connections that cocoa holds to a cluster, for any number
  of runs. Each tick starts polls into the free places. The run whose last
  poll ended longest ago goes first, and a run that was never polled goes
  before all others. A run has at most one poll in flight. With four active
  runs or fewer, each run is thus polled on every tick. With more runs, the
  places go round and each run waits more ticks between two polls. After a
  poll reports `COMPLETED`, the engine does not poll the run again, because a
  later answer would replace `ANALYZING`. A failed poll stays among the
  failures that each tick tells of, until a later poll of that run succeeds
  (§26.4).
- **Reports.** A report starts on the first tick after it becomes due. At most
  `report_limit` (4) reports execute at the same time. The mail that follows a
  report keeps the place of that report. A run that waits for a free place
  stays `COMPLETED`.

These two limits are constants in `src/main/engine/config.ts`.

A tick that finds a pass under way is dropped. The status bar's refresh queues
behind it instead, one at a time: a second one while it is pending is ignored,
and the button is held down until the answer so that never happens by hand.
That refresh starts polls as a tick does, and then waits for the answers of
the polls in flight. The clock's ticks are dropped during that wait, which is
at most the timeout of a poll.

There is no filesystem watcher (§4.3) and no per-run timer. Duration fields tick
in the renderer off a clock of its own; they are display, and they must not
cause a request.
