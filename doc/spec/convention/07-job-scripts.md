# 7. Job scripts

## 7.1 `launch`

```
./launch.sh --script runs/41/job.sbatch --run 41 --mesh 256 --profile false
```

The launch script receives the rendered file path relative to the job
folder, the run ID and the launch parameters as argument pairs (§6).
It submits the work locally or through a scheduler and prints the
submission ID.

```
COCOA_RETURN: 5001
```

cocoa uses the last `COCOA_RETURN` line. Its payload must be a single
non-empty token. A start can be accepted before the scheduler answers.

- With `CURRENT`, cocoa reserves the run and starts `launch`. If the
  command cannot be spawned, cocoa refuses the start and drops the record.
- With `STALE`, cocoa first starts `deploy` (§7.6). Once accepted, the
  run already has a record. If `launch` cannot be spawned after deployment,
  the run ends at `ERROR`.
- While waiting for the launch result, the record reads `STARTING` with
  an empty `submission_id`. A non-zero exit, timeout or missing or invalid
  return line moves the run to `ERROR` with the diagnostic. The rendered
  artifact stays in the run directory. Without an ID, cocoa cannot track
  the submission, even if the scheduler accepted it.

cocoa stores the submission ID unchanged and passes it to `poll`,
`report` and `cancel`.

After a successful launch the record includes both parameter sets, the
submission ID, the origin and the check result.

```json
{
  "run_id": 41,
  "submission_id": "5001",
  "render": { "size": "256", "backend": "cuda" },
  "launch": { "mesh": "256", "profile": "false" },
  "origin": { "by": "agent" },
  "deploy": { "check": "CURRENT" },
  "status": "STARTING",
  "history": [ { "status": "STARTING", "at": "2026-08-17T12:40:11+02:00" } ]
}
```

The record preserves parameter types (§2.2), including arrays for lists.
**Start over** reuses those values.

## 7.2 `poll`

```
./poll.py --submission 5001
```

cocoa invokes the poll script separately for each active run with a
submission ID. Each invocation prints one return line without an ID prefix.

```
COCOA_RETURN: FAILED slurm reported TIMEOUT after 4h
```

Text after the status is a free-text reason. A change to `FAILED` or
`UNREACHABLE` stores that reason. Other status changes clear it.

The script maps scheduler states to cocoa statuses. For example, a Slurm
script can map `COMPLETING` to `RUNNING` and both `TIMEOUT` and
`NODE_FAIL` to `FAILED`. A successful execution returns `COMPLETED`.
cocoa assigns `SUCCEEDED` after successful report generation (§9).

When the scheduler cannot be reached, the script returns `UNREACHABLE`.
A missing return line or non-zero exit also causes a query failure (§10).

Polls of different runs execute at the same time, at most four together.
cocoa starts polls every three seconds, as long as one of the four places
is free. The run that waited longest for a poll goes first. With four
active runs or fewer, cocoa thus polls each run every three seconds. With
more runs, each run waits longer between two polls. After a poll returns
`COMPLETED`, `FAILED` or `CANCELLED`, cocoa does not poll the run again.

## 7.3 `report`

```
./report.py --run 41 --submission 5001 --attachment-dir runs/41/report/attachment
```

cocoa creates the `report/` directory before invoking the script.
The script must write `report/<run_id>.txt`, `report/<run_id>.html` or
both (§11.1). After exit 0, cocoa checks for at least one of these files.

The script may write plots, tables and other attachments to the relative
path supplied in `--attachment-dir`, normally
`runs/<run_id>/report/attachment/`. cocoa clears this directory before
each invocation and removes it and its empty parent if the script leaves
no attachments.

cocoa invokes `report` automatically after `COMPLETED` and `FAILED` with
the same arguments. The environment variable `COCOA_RUN_STATUS` identifies
the original outcome. A completed run enters `ANALYZING` while the script
runs. A failed run retains its status (§7.3.1).

After a report script changes, the Human or Agent can request regeneration
for a completed or failed run (§7.3.2).

### 7.3.1 A failed run's report

When a job fails, cocoa stops polling and records `FAILED` as the terminal
status. Report generation cannot change that status or the run's end time.
cocoa stores the report outcome separately in `report`, using the same
fields as a campaign report (§8.2).

```json
{ "status": "FAILED", "reason": "slurm reported NODE_FAIL",
  "report": { "attempted": true, "at": "2026-10-06T14:02:40.123+02:00" } }
```

| Report state | Record fields | Behavior |
|---|---|---|
| Pending or running | `attempted: false` | cocoa sets this field when it records `FAILED` or accepts a regeneration request. The job skips `ANALYZING`. |
| Generated | `attempted: true`, `at` | The script succeeded and at least one report file exists. |
| Failed | `attempted: true`, `at`, `error` | The script exited unsuccessfully, timed out or left no report file. cocoa reports the operation error and retains the diagnostic. |

cocoa resumes pending reports when the workspace reopens. Deletion is
blocked while generation is pending or in progress (§12.1). After a report
failure, another attempt requires an explicit regeneration request.
Legacy `FAILED` records without a `report` field also require an explicit
request.

A cancelled job receives no report. A failed campaign member can have its
own diagnostic report even though it prevents aggregation (§8.3, §9.1).

### 7.3.2 Re-running a report by hand

The Human selects **Regenerate** on the run page. The Agent uses
`POST /experiments/{name}/runs/{run_id}/report`. Both operations are
asynchronous. cocoa marks the report as pending and requests a refresh.
The Agent can follow progress through `report_running` (§43.4).

| Original job outcome | During regeneration | On success | On failure |
|---|---|---|---|
| `COMPLETED` | `ANALYZING` | `SUCCEEDED` | `ERROR` with the script diagnostic |
| `FAILED` | `FAILED` | `FAILED` with a new report | `FAILED` with `report.error` |

A job that completed successfully but encountered a report error remains
eligible for regeneration. cocoa rejects the request if the job never
reached `COMPLETED` or `FAILED`, its manifest is invalid, or the report
is locked, pending or already in progress.

The first terminal status determines the run's end time (§9). Regeneration
can add status changes to the history but preserves the original end time
and `origin`. The record does not identify who requested regeneration.
Campaign regeneration follows §8.3.

### 7.3.3 Locking a report

The Human can lock a report from the run page. The Agent can change a lock
only at the Human's explicit request, using
`POST /experiments/{name}/runs/{run_id}/report/lock` with
`{"locked": true}` or `{"locked": false}`. The record includes
`report_locked` only while the lock is active.

```json
{ "run_id": 42, "status": "SUCCEEDED", "report_locked": true }
```

A lock prevents regeneration and deletion of the run. A locked member
report also prevents deletion of its campaign run (§12.1).

Locking requires a report file on disk with no pending or active generation.
The same rules apply to campaign reports (§8.3). Repeating the current lock
state has no effect.

## 7.4 `cancel`

```
./cancel.sh --submission 5001
```

The script requests cancellation for one submission. The run needs a
submission ID and a
status of `STARTING`, `PENDING`, `RUNNING` or `UNREACHABLE`. Exit 0 moves
a still-cancellable run to `CANCELLING`. Follow subsequent polls for the
actual outcome. Work can finish before the stop takes effect. A non-zero
exit or timeout reports an operation error and leaves the status unchanged
by this request.

## 7.5 `check`

```
./check.sh
```

Before each start, cocoa invokes `check` without arguments to determine
whether the executable, configuration and supporting files are ready.
The script prints exactly one of the following responses.

```
COCOA_RETURN: CURRENT
COCOA_RETURN: STALE The config file solver.cfg has changed since the last deploy.
COCOA_RETURN: CONFLICT The solver binary is in use by run 38.
```

| Word | Means | cocoa |
|---|---|---|
| `CURRENT` | Required files are ready | Launch immediately (§7.1) |
| `STALE` | Deployment is necessary and safe | Deploy (§7.6), then launch |
| `CONFLICT` | Deployment could disrupt active runs | Reject the start |

The script determines whether deployment is safe. For example, replacing
a binary used by an active run may cause a conflict. The script can inspect
`runs/*/run.json` to identify active runs (§12).

For `STALE` or `CONFLICT`, the script should append a complete sentence
explaining the reason. cocoa displays it on the run page or in the
rejection message. `CURRENT` requires no explanation.

A conflict, non-zero exit, timeout, invalid result or incorrect number of
return lines prevents the start. cocoa reports the reason without allocating
a run ID or writing a record.

For a direct job start, cocoa validates the parameters and renders the
template before checking, then writes the record after the check passes.
A campaign validates the plan and checks its jobs before rendering the
individual calls during dispatch (§8.2).

**Concurrent starts.** cocoa serializes checks and deployments per job.
A second start waits for the current check and any resulting deployment
and launch initialization to finish, then runs its own check.

A campaign checks each distinct job once before dispatch (§8.2). If any
check fails or returns `CONFLICT`, cocoa identifies the affected jobs
and rejects the entire start. All calls to the same stale job share one
deployment.

The run record includes the check result and any deployment details.

```json
{ "run_id": 42, "status": "STARTING",
  "deploy": { "check": "STALE", "reason": "The config file solver.cfg has changed since the last deploy.",
              "at": "2026-10-06T15:02:40.123+02:00" } }
```

The `deploy.check` field contains `CURRENT` or `STALE`. The optional
`reason` contains the explanation from the script. The fields `at` and
`error` describe the deployment (§7.6). Older records may omit `deploy`.

## 7.6 `deploy`

```
./deploy.sh
```

The deployment script builds or copies the required executable and
supporting files to the execution environment. It takes no arguments
and requires no return line. cocoa records each waiting run as `DEPLOYING`
and processes the script result asynchronously.

| Outcome | Effect on waiting runs |
|---|---|
| Exit 0 | cocoa sets `deploy.at`, changes the status to `STARTING` and invokes `launch` without another check (§7.1). |
| Non-zero exit or timeout | cocoa records `ERROR` and stores the diagnostic in `error` and `deploy.error`. No work is submitted. The next start performs a fresh check. |

During deployment, runs have no submission ID. cocoa skips polling,
refuses cancellation and prevents deletion (§12.1). A campaign cancellation
identifies any members still deploying.

Closing the workspace stops deployment and marks the waiting runs as
`ERROR`. After a crash, the first refresh detects interrupted deployments
and marks those runs as `ERROR` (§10). The next check must account for
any files already copied.

## 7.7 `visualize`

```
./visualize.py --run 41 --report-dir report --attachment-dir runs/41/report/attachment
```

The optional `visualize` script opens a viewer for a run with a report.
The Human selects **Visualize** on the run page. The Agent interface has
no equivalent operation (§43).

- `--report-dir` identifies the directory containing the text or HTML report.
- `--attachment-dir` identifies the attachment directory. The directory
  exists only when the report has attachments.

A valid manifest, a `[visualize]` command and an available report are
required. A failed job with a report is eligible. cocoa refuses the request
while report generation is in progress or if the viewer cannot start.

The viewer runs in its own session without a timeout. The operation returns
as soon as the process starts. Multiple viewers can run concurrently and
remain open after cocoa closes. The Human controls and closes them.

cocoa leaves the run record and report unchanged. It redirects stdout and
stderr to a temporary file outside the experiment folder and ignores
`COCOA_RETURN:` lines. If the viewer exits with a non-zero code while
cocoa is open, cocoa displays an error with the end of the output.

## 7.8 `mail`

```
./mail.py --run 41 --submission 5001 --report-dir report --attachment-dir runs/41/report/attachment --out runs/41/mail.txt
```

The optional mail script writes a plain-text message about an existing
report. It receives the report arguments (§7.3), `--report-dir` and
`--out`. The attachment directory may be absent. `COCOA_RUN_STATUS`
identifies the job outcome.

cocoa removes the previous output file before invoking the script and
reads the message from `--out`. Script output on stdout is ignored.

```
Subject: solver-gpu run 41: PASS, residual 2.1e-07

Mesh fine, 256 nodes, 14 minutes.
Every stage passed.
```

The first line must contain `Subject: ` followed by a subject. A blank
line separates it from the plain-text body. cocoa sends no attachments.
A non-zero exit, missing file, empty subject or empty body causes a failure.

The Human configures the sending
account and recipients in cocoa. These settings remain outside the experiment
folder. All configured recipients receive the same message.

**Automatic email**

The switch defaults to off. The Human can enable it at launch or change
it before a report is available. The Agent may enable it at launch only
when the Human requests email delivery (§43.4).

When enabled, cocoa sends one message after successful automatic report
generation for a completed or failed job (§7.3.1). Regeneration disables
automatic email even when it produces the first successful report.
The Human can re-enable the switch while a report is still unavailable.

**Explicit delivery**

The Human can send an existing report from the run page. The Agent can
send it only at the Human's explicit request. Each send runs the script
again and leaves the automatic email switch unchanged. Sending requires
an available report with no generation in progress.

**Delivery record**

```json
{
  "mail": {
    "on": true,
    "sent": { "at": "2026-08-19T17:20:01.123+02:00", "to": ["ada@example.org"] }
  }
}
```

`sent` records the most recent successful delivery. A failed send stores
the reason in `error` and preserves any earlier `sent` value. The next
successful delivery clears `error`. cocoa reports each failure once and
does not retry automatically. The status, report and lock remain unchanged.
