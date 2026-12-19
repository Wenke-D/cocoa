# 8. Campaign scripts

## 8.1 `plan`

```
./plan.sh --mesh fine
```

The plan script receives the campaign parameters as `--name value` pairs
(§6) and prints one JSON object per job call or historical run.

```
COCOA_RETURN: {"job": "solver-gpu", "target_cluster": "alpha", "params": {"size": "256", "backend": "cuda", "mesh": "256", "profile": "false"}}
COCOA_RETURN: {"job": "solver-gpu", "target_cluster": "beta", "params": {"size": "512", "backend": "cuda", "mesh": "512", "profile": "true"}}
```

Each `job` must identify a valid job in the same workspace (§5.2).
Each call has a top-level `target_cluster` beside `job` and `params`: a
JSON string that the job's `target_clusters` lists (§2.3). A call without
one, or with a name the job does not list, is invalid. The `params` object
must include exactly the declared render and launch parameters. Each value
must be a JSON string or, for a list, an array of strings of the declared
type (§2.2). cocoa performs no type conversion.

The campaign itself has no target cluster. The plan script runs without
`COCOA_TARGET_CLUSTER` (§6.2), and the target cluster of each member run
comes only from its call.

**Historical runs**

A plan may include a successful run of any job in the same workspace as
a read-only report input, including a member of an earlier campaign.

```
COCOA_RETURN: {"historical_run": {"job": "solver-gpu", "run_id": 42}}
```

The entry contains only `historical_run`. Its value contains exactly a
string `job` and a non-negative integer `run_id`. The run must resolve,
read `SUCCEEDED` and have a report on disk. A plan may interleave calls
and historical runs or consist entirely of historical runs.

cocoa checks all entries before submission and reports invalid entries together.
An invalid entry, empty plan, non-zero exit or timeout rejects the entire
start before cocoa allocates a campaign run ID or dispatches work.

`plan` takes no `--run`. Starting a campaign in the window or over the
agent interface proceeds from validation to checks and dispatch without a
separate preview or confirmation.

## 8.2 Fan-out and the campaign record

Only new calls take a call number, contribute to `planned` and progress,
and go through checks, deployment and dispatch. With only historical runs,
the campaign starts at `REPORTING`.

After validating the plan, cocoa checks each distinct pair of job and
target cluster (§7.5). If all checks pass, cocoa allocates the campaign
run ID and dispatches the calls through their respective jobs. The calls
of a stale pair deploy once before launch. The deployments
of one job run one after another, also for different target clusters. The
campaign has no check, deployment or launch script of its own.

Every member run appears in its job's history and has its own record at
`runs/<run_id>/run.json` in that job's folder. The member's
`target_cluster` is the one its call named. Its `origin` identifies the
campaign run and the one-based call number in the plan. For example, a
member record includes these fields.

```json
{
  "run_id": 42,
  "target_cluster": "alpha",
  "origin": { "by": "campaign", "run_id": 41, "name": "nightly-benchmark", "call": 1 }
}
```

Direct starts have `{"by":"human"}` or `{"by":"agent"}` as their origin.

The campaign record below shows two calls. The second call originally
created run 43 and now refers to run 51.

```json
{
  "run_id": 41,
  "campaign": "nightly-benchmark",
  "by": "agent",
  "started_at": "2026-08-17T12:40:11+02:00",
  "params": { "mesh": "fine" },
  "planned": 2,
  "members": [
    { "run_id": 42, "job": "solver-gpu" },
    { "run_id": 51, "job": "solver-gpu", "attempts": [43] }
  ],
  "historical_runs": [
    { "job": "solver-gpu", "run_id": 37, "started_at": "2026-08-16T08:12:07.000+02:00" }
  ],
  "launch_failures": [],
  "report": { "attempted": true, "at": "2026-08-17T13:02:40+02:00" }
}
```

cocoa derives campaign status on each read (§9.1). The record stores
the outcome of the campaign report in `report.attempted`, `report.at`
and, on failure, `report.error`. The first report attempt determines the
campaign end time. A campaign that ends without a report normally ends
with its last member. Regeneration preserves the original end time.
The record includes `report_locked: true` while the report is locked.

`planned` counts the calls in the plan. `members` lists the runs created.
It does not repeat their target clusters: each member's is in its own
record. Each call that could not create a run adds its `job`,
`target_cluster`, `params` and `error` to `launch_failures`. A later failure
of a member's deployment or launch appears on the member's own record (§7.1). The optional `attempts` array
lists earlier runs of the same call in chronological order. The current
run is always identified by `run_id` (§8.5).

The optional `historical_runs` array records each source and its original
start time. cocoa checks that timestamp when resolving the run because its
ID may be reused after deletion (§12.1). The source keeps its origin and
may be included in multiple campaigns. Cancellation, replacement, member
regeneration and deletion operate only on the campaign’s own runs.

Dispatch continues after an individual call fails. A dispatch failure
counts as `LAUNCH_FAILED` in the campaign's status once the remaining
members finish. The campaign then reads `LAUNCH_FAILED`, unless the deploy
of a member failed (§9.1).
Those members can still be cancelled.

## 8.3 `report`

```
./report.py --run 41 --members runs/41/members.json --attachment-dir runs/41/report/attachment
```

Before invoking the report script, cocoa writes `members.json` with the
current run for each call and the historical runs. The two arrays use the
same fields, each in plan order. Either can be empty. Files written before
historical runs were introduced omit `historical_runs`.

```json
{
  "run_id": 41,
  "campaign": "nightly-benchmark",
  "params": { "mesh": "fine" },
  "members": [
    { "run_id": 42, "job": "solver-gpu", "target_cluster": "alpha",
      "params": { "size": "256", "backend": "cuda", "mesh": "256", "profile": "false" },
      "submission_id": "5001",
      "report": "/abs/path/to/solver-gpu/report/42.txt",
      "attachments": "/abs/path/to/solver-gpu/runs/42/report/attachment",
      "data": "/abs/path/to/solver-gpu/runs/42/data" },
    { "run_id": 51, "job": "solver-gpu", "target_cluster": "beta",
      "params": { "size": "512", "backend": "cuda", "mesh": "512", "profile": "true" },
      "submission_id": "5002",
      "report": "/abs/path/to/solver-gpu/report/51.html",
      "attachments": null,
      "data": "/abs/path/to/solver-gpu/runs/51/data" }
  ],
  "historical_runs": [
    { "run_id": 37, "job": "solver-gpu", "target_cluster": "alpha",
      "params": { "size": "128", "backend": "cuda", "mesh": "128", "profile": "false" },
      "submission_id": "4982",
      "report": "/abs/path/to/solver-gpu/report/37.txt",
      "attachments": null,
      "data": "/abs/path/to/solver-gpu/runs/37/data" }
  ]
}
```

Each member's `target_cluster` is the one in its record, or null for a
member run written before target clusters existed (§7.1). Its `report`
is an absolute path to the text report if present, otherwise to the
HTML report, and is never null. The `attachments`
field is an absolute directory path or null. The `data` field is the
absolute path of the member's postprocess data directory (§7.9). It is null
when the member's job has no `[postprocess]` or the member has no data.
The campaign report follows the job output and attachment rules (§7.3, §11.1).

A campaign has no postprocess of its own. Its report reads the members'
data through `data`. cocoa does not copy them.

**Eligibility**

All calls must have succeeded. A dispatch failure, a missing member or a
current member that did not end in `SUCCEEDED` prevents aggregation (§9.1).

Historical outputs stay in the source job. Each aggregation reads the
current files. If a historical run becomes unavailable, changes identity,
leaves `SUCCEEDED` or loses its report before aggregation, cocoa records
`REPORT_FAILED` with the source diagnostic. A completed aggregate retains
its status if a source later disappears. All regeneration requests require
available historical inputs. Member regeneration also requires a member.

**Regenerating the campaign report**

The Human selects **Campaign only** or, for a plan with only historical
runs, **Regenerate**. The Agent uses
`POST /experiments/{name}/runs/{run_id}/report`. Regeneration requires
a previous campaign report attempt, all members successful, and an
unlocked report with no generation pending or in progress.

cocoa resets `report.attempted` to `false`, preserves `report.at` and
creates a fresh `members.json`. During generation the campaign status
is `REPORTING`. Success changes it to `SUCCEEDED`. Failure changes it to
`REPORT_FAILED` and records the script diagnostic.

**Regenerating member reports first**

The Human selects **Member reports, then campaign…**. The Agent can request
the same operation with `{"members": true}`. cocoa validates the entire
request before scheduling any report.

- Every call must have a resolvable current member. A dispatch failure
  blocks this operation.
- Each member must be at `SUCCEEDED`, `REPORT_FAILED` or
  `POSTPROCESS_FAILED`. These are the statuses of a run whose execution
  completed (§7.3.2).
- No relevant report may be locked or already in progress.
- Each member of a job that declares `[postprocess]` must have data (§7.9).
  cocoa runs no postprocess in this operation.

This operation can produce the first aggregate report after a member's
report script has been fixed. The workbench and the socket display
`Reporting` across both stages, although the members alone give `RUNNING`
(§9.1). cocoa runs the campaign report only after all member reports
succeed.

If a member report fails, cocoa identifies the member, records
`REPORT_FAILED` for that run and leaves the previous aggregate report
unchanged. The campaign then reads `REPORT_FAILED` too (§9.1). Successful
member reports remain updated.

The pending request to aggregate the new member reports exists only in
memory. If the workspace closes during that wait, completed member reports
remain on disk and pending job reports resume on reopening. If the
campaign had a report attempt before, a new campaign report then requires
another request. A campaign with no earlier attempt gets its report
automatically when every member reads `SUCCEEDED` (§9.1).

**Regenerating member postprocessing first**

The Human selects **Member postprocessing and reports, then campaign…**.
The Agent sends `{"members": true, "postprocess": true}`. The rules of the
previous operation apply, except the data requirement.

- For each member of a job that declares `[postprocess]`, cocoa runs
  `postprocess` and then `report` (§7.9).
- For each other member, cocoa runs `report` only. One campaign can thus
  contain both kinds of job.
- cocoa rejects the request when no member's job declares `[postprocess]`.
- cocoa rejects `{"postprocess": true}` without `"members": true`.

If a member postprocess fails, that member ends in `POSTPROCESS_FAILED` and
keeps its earlier data. cocoa identifies the member, and leaves the previous
aggregate report unchanged.

## 8.4 `visualize`

```
./visualize.py --run 41 --report-dir report --attachment-dir runs/41/report/attachment
```

The Human can open the optional viewer after the campaign report becomes
available (§7.7). The viewer can use `runs/<run_id>/members.json` to locate
member reports, attachments and postprocess data.

## 8.5 Running a call again

The Human can replace the current run of a call that ended in any terminal
status except `SUCCEEDED`. The workbench offers the previous parameters,
and the previous target cluster while the job still lists it. cocoa
validates the chosen values and target cluster against the job's current
manifest, as for any start (§7.1).

The replacement must use the same job. It names its own target cluster,
which can differ from the call's. cocoa rejects the request if the
member cannot be resolved, is already being replaced or belongs to an
earlier attempt. A locked campaign report also blocks replacement (§7.3.3).

The job follows its usual start procedure (§7.5). A rejected start leaves
the campaign unchanged. An accepted start retains the original campaign
and call number. cocoa appends the previous run ID to `attempts` and sets
`run_id` to the replacement ID. The plan and other calls remain unchanged.

Only current attempts determine member status and appear in `members` in `members.json`.
Earlier attempts remain in the job history until campaign deletion (§12.1).
If the campaign already attempted a report, cocoa resets `report` to
`{ "attempted": false }` and clears the previous end time. The campaign
reports again once all calls succeed.

A call listed in `launch_failures` has no member run to replace. A member
whose launch script failed after its start was accepted can be replaced.

## 8.6 `mail`

```
./mail.py --run 7 --members runs/7/members.json --report-dir report --attachment-dir runs/7/report/attachment --out runs/7/mail.txt
```

The optional campaign mail script follows the job message format (§7.8).
It receives `--members` instead of `--submission`.

Automatic email requires an enabled switch and a successfully generated
campaign report. Regenerating the campaign or its members' reports through
§8.3, or replacing a call (§8.5), disables automatic email. Explicit
delivery remains available for an existing report.

The campaign setting applies only to its own report. Each member job
with a mail script has an independent setting on its run page.
