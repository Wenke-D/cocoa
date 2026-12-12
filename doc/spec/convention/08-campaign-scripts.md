# 8. Campaign scripts

## 8.1 `plan`

```
./plan.sh --mesh fine
```

The plan script receives the campaign parameters as `--name value` pairs
(§6) and prints one JSON object per job call.

```
COCOA_RETURN: {"job": "solver-gpu", "params": {"size": "256", "backend": "cuda", "mesh": "256", "profile": "false"}}
COCOA_RETURN: {"job": "solver-gpu", "params": {"size": "512", "backend": "cuda", "mesh": "512", "profile": "true"}}
```

Each `job` must identify a valid job in the same workspace (§5.2).
The `params` object must include exactly the declared render and launch
parameters. Each value must be a JSON string or, for a list, an array
of strings of the declared type (§2.2). cocoa performs no type conversion.

cocoa checks all calls before submission and reports invalid calls together.
An invalid call, empty plan, non-zero exit or timeout rejects the entire
start before cocoa allocates a campaign run ID or dispatches work.

`plan` takes no `--run`. Starting a campaign in the window or over the
agent interface proceeds from validation to checks and dispatch without a
separate preview or confirmation.

## 8.2 Fan-out and the campaign record

After validating the plan, cocoa checks each distinct job (§7.5).
If all checks pass, cocoa allocates the campaign run ID and dispatches
the calls through their respective jobs. A stale job deploys before launch.
The campaign has no check, deployment or launch script of its own.

Every member run appears in its job's history and has its own record at
`runs/<run_id>/run.json` in that job's folder. The member's
`origin` identifies the campaign run
and the one-based call number in the plan. For example, a member record
includes these fields.

```json
{
  "run_id": 42,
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
Each call that could not create a run adds its `job`, `params` and `error`
to `launch_failures`. A later failure of a member's deployment or launch
appears on the member's own record (§7.1). The optional `attempts` array
lists earlier runs of the same call in chronological order. The current
run is always identified by `run_id` (§8.5).

Dispatch continues after an individual call fails. Any dispatch failure
causes the campaign to end in `ERROR` once the remaining members finish.
Those members can still be cancelled.

## 8.3 `report`

```
./report.py --run 41 --members runs/41/members.json --attachment-dir runs/41/report/attachment
```

Before invoking the report script, cocoa writes `members.json` with the
current run for each call and the paths to its outputs.

```json
{
  "run_id": 41,
  "campaign": "nightly-benchmark",
  "params": { "mesh": "fine" },
  "members": [
    { "run_id": 42, "job": "solver-gpu",
      "params": { "size": "256", "backend": "cuda", "mesh": "256", "profile": "false" },
      "submission_id": "5001",
      "report": "/abs/path/to/solver-gpu/report/42.txt",
      "attachments": "/abs/path/to/solver-gpu/runs/42/report/attachment" },
    { "run_id": 51, "job": "solver-gpu",
      "params": { "size": "512", "backend": "cuda", "mesh": "512", "profile": "true" },
      "submission_id": "5002",
      "report": "/abs/path/to/solver-gpu/report/51.html",
      "attachments": null }
  ]
}
```

Each member's `report` is an absolute path to the text report if present,
otherwise to the HTML report. The field cannot be null. The `attachments`
field is an absolute directory path or null. The campaign report follows
the job output and attachment rules (§7.3, §11.1).

**Eligibility**

All calls must have succeeded. A dispatch failure, a missing member or a
current member with status `FAILED`, `CANCELLED` or `ERROR` prevents
aggregation (§9.1). A failed job can still have a diagnostic report (§7.3.1).

**Regenerating the campaign report**

The Human selects **Regenerate**. The Agent uses
`POST /experiments/{name}/runs/{run_id}/report`. Regeneration requires
a previous campaign report attempt, all members successful, and an
unlocked report with no generation pending or in progress.

cocoa resets `report.attempted` to `false`, preserves `report.at` and
creates a fresh `members.json`. During generation the campaign status
is `ANALYZING`. Success changes it to `SUCCEEDED`. Failure changes it to
`ERROR` and records the script diagnostic.

**Regenerating member reports first**

The Human selects **Members, then campaign…**. The Agent can request
the same operation with `{"members": true}`. cocoa validates the entire
request before scheduling any report.

- Every call must have a resolvable current member. A dispatch failure
  blocks this operation.
- Each member must have succeeded or reached `ERROR` because its own
  report failed after successful execution.
- No relevant report may be locked or already in progress.

This operation can produce the first aggregate report after a member's
report script has been fixed. The workbench displays `ANALYZING` across
both stages. cocoa runs the campaign report only after all member reports
succeed.

If a member report fails, cocoa identifies the member, records `ERROR`
for that run and leaves the previous aggregate report unchanged. Successful
member reports remain updated.

The pending request to aggregate the new member reports exists only in
memory. If the workspace closes during that wait, completed member reports
remain on disk and pending job reports resume on reopening. Regenerating
the campaign report then requires another request.

## 8.4 `visualize`

```
./visualize.py --run 41 --report-dir report --attachment-dir runs/41/report/attachment
```

The Human can open the optional viewer after the campaign report becomes
available (§7.7). The viewer can use `runs/<run_id>/members.json` to locate
member reports and attachments.

## 8.5 Running a call again

The Human can replace the current run of a call that ended in `FAILED`,
`CANCELLED` or `ERROR`. The workbench offers the previous parameters.
cocoa validates the chosen values against the job's current manifest.

The replacement must use the same job. cocoa rejects the request if the
member cannot be resolved, is already being replaced or belongs to an
earlier attempt. A locked campaign report also blocks replacement (§7.3.3).

The job follows its usual start procedure (§7.5). A rejected start leaves
the campaign unchanged. An accepted start retains the original campaign
and call number. cocoa appends the previous run ID to `attempts` and sets
`run_id` to the replacement ID. The plan and other calls remain unchanged.

Only current runs determine campaign status and appear in `members.json`.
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
It receives `--members` instead of `--submission`. cocoa sets no
`COCOA_RUN_STATUS` for campaigns.

Automatic email requires an enabled switch and a successfully generated
campaign report. Regenerating the campaign or its members' reports through
§8.3, or replacing a call (§8.5), disables automatic email. Explicit
delivery remains available for an existing report.

The campaign setting applies only to its own report. Each member job
with a mail script has an independent setting on its run page.
