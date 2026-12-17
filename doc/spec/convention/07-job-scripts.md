# 7. Job scripts

## 7.1 `launch`

```
./launch.sh --script runs/41/job.sbatch --run 41 --mesh 256 --profile false
```

The launch script receives the rendered file path relative to the job
folder, the run ID and the launch parameters as argument pairs (§6).
It submits the work to the run's target cluster, named in
`COCOA_TARGET_CLUSTER` (§6.2), and prints the submission ID.

```
COCOA_RETURN: 5001
```

cocoa uses the last `COCOA_RETURN` line. Its payload must be a single
non-empty token. A start can be accepted before the scheduler answers.

- With `CURRENT`, cocoa reserves the run and starts `launch`. If the
  command cannot be spawned, cocoa refuses the start and drops the record.
- With `STALE`, cocoa first starts `deploy` (§7.6). Once accepted, the
  run already has a record. If `launch` cannot be spawned after deployment,
  the run ends at `LAUNCH_FAILED`.
- While waiting for the launch result, the record reads `STARTING` with
  an empty `submission_id`. A non-zero exit, timeout or missing or invalid
  return line moves the run to `LAUNCH_FAILED` with the diagnostic. The rendered
  artifact stays in the run directory. Without an ID, cocoa cannot track
  the submission, even if the scheduler accepted it.

cocoa stores the submission ID unchanged and passes it to `poll`,
`cancel`, `postprocess`, `report` and `mail`.

After a successful launch the record includes the target cluster, both
parameter sets, the submission ID, the origin and the check result.

```json
{
  "run_id": 41,
  "target_cluster": "alpha",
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

**The target cluster.** Each start names one of the job's `target_clusters`
(§2.3), separately from the parameters. cocoa validates it before the check
(§7.5) and refuses a start that names none or a name the manifest does not
list. The record stores it as the top-level `target_cluster` from its first
write, and cocoa never changes it. Every script of the run receives it in
`COCOA_TARGET_CLUSTER` (§6.2). A record written before target clusters
existed has no `target_cluster`, and cocoa does not add one.

**Start over** reuses the parameter values and the target cluster of the
record. When the manifest no longer lists that target cluster, or the record
has none, nothing starts: the target cluster must be selected again
(screens §22.6).

## 7.2 `poll`

```
./poll.py --submission 5001
```

cocoa passes one submission ID per invocation. Polls for different runs
of the same job can overlap. cocoa waits for a run's current poll to finish
before polling that run again. Scripts must allow for variable intervals
between polls ([architecture §27.3](../architecture/27-lifecycle-progression.md#273-the-refresh-tick)).

Each invocation prints one return line without an ID prefix.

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

cocoa stops polling once it records `COMPLETED`, `FAILED` or `CANCELLED` (§9).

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

cocoa invokes `report` automatically after the execution completed. The
run reads `REPORTING` while the report is in progress. It then reads
`SUCCEEDED`, or `REPORT_FAILED` with the script diagnostic in `error`. A
report failure is a non-zero exit, a timeout or no report file after exit 0.
A run whose execution did not complete has no report (§7.3.1).

In a job that declares `[postprocess]`, cocoa invokes `postprocess` before
`report` and adds `--data-dir runs/<run_id>/data` to the report arguments
(§7.9). A job without `[postprocess]` gets the three arguments shown above.

After a report script changes, the Human or Agent can request regeneration
for a run whose execution completed (§7.3.2).

### 7.3.1 Runs without a report

A report describes the results of a completed execution. cocoa runs
`report` only after poll returned `COMPLETED` and, in a job that declares
`[postprocess]`, after the postprocess succeeded (§9).

| Run status | Report |
|---|---|
| `DEPLOY_FAILED`, `LAUNCH_FAILED` | None. The work was not submitted, or cocoa cannot track it. |
| `FAILED` | None. The execution failed. The poll reason is in the record field `reason` (§7.2). |
| `CANCELLED` | None. |
| `POSTPROCESS_FAILED` | No new report. The report of an earlier attempt stays on disk (§7.9). |

cocoa does not accept a regeneration request for the first three rows. To
examine a failed execution, read `reason`, the rendered artifact in the run
directory and the scheduler's own output.

cocoa runs no campaign report for a campaign with such a member (§8.3,
§9.1).

### 7.3.2 Re-running a report by hand

The Human selects **Regenerate** on the run page. The Agent uses
`POST /experiments/{name}/runs/{run_id}/report`. Both operations are
asynchronous. cocoa marks the report as pending and requests a refresh.
The Agent can follow progress through `status` and `report_running` (§43.4).

The request needs a run at `SUCCEEDED`, `REPORT_FAILED` or
`POSTPROCESS_FAILED`.

| Mode | During regeneration | On success | On failure |
|---|---|---|---|
| Report only, the default | `REPORTING` | `SUCCEEDED` | `REPORT_FAILED` with the diagnostic |
| Postprocess and report, for a job that declares `[postprocess]` (§7.9) | `POSTPROCESSING`, then `REPORTING` | `SUCCEEDED` | `POSTPROCESS_FAILED` or `REPORT_FAILED` with the diagnostic |

These three statuses are the statuses of a run whose execution completed
and whose later steps ended. cocoa rejects the request for a run in any
other status (§7.3.1). cocoa also rejects it if the manifest is invalid or
the report is locked, pending or already in progress. In a job that declares `[postprocess]`, it also
rejects the report-only mode for a run that has no postprocess data (§7.9).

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
whether the executable, configuration and supporting files are ready on
the start's target cluster, which the script reads from
`COCOA_TARGET_CLUSTER` (§6.2). The script prints exactly one of the
following responses.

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
`runs/*/run.json` to identify active runs (§12). Each record names its
`target_cluster`, so the script can consider only the runs on its own
target cluster.

For `STALE` or `CONFLICT`, the script should append a complete sentence
explaining the reason. cocoa displays it on the run page or in the
rejection message. `CURRENT` requires no explanation.

A conflict, non-zero exit, timeout, invalid result or incorrect number of
return lines prevents the start. cocoa reports the reason without allocating
a run ID or writing a record.

For a direct job start, cocoa validates the target cluster and the
parameters and renders the template before checking, then writes the
record after the check passes. A campaign validates the plan and checks
its jobs before rendering the individual calls during dispatch (§8.2).

**Concurrent starts.** cocoa serializes checks and deployments per job,
whatever their target clusters. A second start waits for the current
check and any resulting deployment and launch initialization to finish,
then runs its own check. The deployments of one job thus run one after
another, also when they go to different target clusters.

A campaign checks each distinct pair of job and target cluster once, and
checks every pair before it dispatches any call (§8.2). If any check
fails or returns `CONFLICT`, cocoa identifies the affected jobs and
target clusters and rejects the entire start. All calls with the same
job and target cluster share one check and, when it says `STALE`, one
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
supporting files to the execution environment of the target cluster in
`COCOA_TARGET_CLUSTER` (§6.2). It takes no arguments and requires no
return line. The runs waiting for one deployment all have that target
cluster. cocoa records each waiting run as `DEPLOYING` and processes the
script result asynchronously.

| Outcome | Effect on waiting runs |
|---|---|
| Exit 0 | cocoa sets `deploy.at`, changes the status to `STARTING` and invokes `launch` without another check (§7.1). |
| Non-zero exit or timeout | cocoa records `DEPLOY_FAILED` and stores the diagnostic in `error` and `deploy.error`. No work is submitted. The next start performs a fresh check. |

During deployment, runs have no submission ID. cocoa skips polling,
refuses cancellation and prevents deletion (§12.1). A campaign cancellation
identifies any members still deploying.

Closing the workspace stops deployment and marks the waiting runs as
`DEPLOY_FAILED`. After a crash, the first refresh detects interrupted deployments
and marks those runs as `DEPLOY_FAILED` (§10). The next check must account for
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
- `--data-dir runs/<run_id>/data` follows them in a job that declares
  `[postprocess]` (§7.9). The directory exists only when the run has data.

A valid manifest, a `[visualize]` command and an available report are
required. A run in any status is eligible when it has a report on disk. cocoa refuses the request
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
`--out`. In a job that declares `[postprocess]`, `--data-dir` comes before
`--out` (§7.9). The attachment directory may be absent.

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
generation. A run that ends without a report gets no automatic email (§7.3.1). Regeneration disables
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

## 7.9 `postprocess`

```
./postprocess.py --run 41 --submission 5001 --data-dir runs/41/data.new.k3Xq9a
```

The optional `postprocess` script produces the data that the report reads.
Examples are extracted fields, reduced tables and comparison results. It
separates expensive data processing from report generation. A change to a
report script then needs only the report to run again.

```toml
[postprocess]
command = "./postprocess.py"
timeout = 7200            # optional; seconds, default 3600
```

`timeout` is a positive number of seconds. cocoa stops the script at the
timeout. The table accepts no other key.
A job without `[postprocess]` has no postprocess step and no data directory.
cocoa passes its scripts no data argument.

**Arguments and result**

- `--run` and `--submission` identify the run, as for `report` (§7.3).
- `--data-dir` is a staging directory, relative to the job folder. cocoa
  creates a new, empty staging directory for each invocation. The name
  changes with each invocation, so the script must use the path in
  `--data-dir`. The script writes all its output there.
- Before it creates the directory, cocoa removes the staging directories of
  earlier invocations of that run. A script of an earlier invocation that
  is still alive thus cannot write into the directory of a later one.

The exit code is the result. The script prints no `COCOA_RETURN` line.
After exit 0 with at least one entry in the staging directory, cocoa
renames the staging directory to `runs/<run_id>/data/`. That directory is
the run's data. It replaces the data of an earlier postprocess as a whole.

A non-zero exit, a timeout, a script that cannot start or an empty staging
directory is a failure. cocoa removes the staging directory and keeps the
data of the last successful postprocess unchanged. The run's data are thus
always the complete output of one successful invocation.

The script must not write to `runs/<run_id>/data/` directly. `report`,
`mail` and `visualize` receive `--data-dir runs/<run_id>/data` and read
the data there. cocoa does not copy the data.

**Automatic sequence**

When poll returns `COMPLETED`, cocoa runs `postprocess` and then `report`.

| Step | Status in progress | On success | On failure |
|---|---|---|---|
| `postprocess` | `POSTPROCESSING` | `REPORTING` | `POSTPROCESS_FAILED` with the script diagnostic. cocoa does not run `report`. |
| `report` | `REPORTING` | `SUCCEEDED` | `REPORT_FAILED` with the script diagnostic (§7.3). |

After a postprocess failure, the report and the attachments of an earlier
attempt stay on disk unchanged. A run that ends `FAILED` or `CANCELLED`
receives no postprocess (§9).

**Record**

```json
{ "status": "SUCCEEDED",
  "postprocess": { "at": "2026-12-12T10:15:02.123+01:00",
                   "data_at": "2026-12-12T10:15:02.123+01:00" } }
```

| Field | Meaning |
|---|---|
| `at` | When the last postprocess ended. |
| `error` | The diagnostic of the last postprocess, when it failed. |
| `data_at` | When the data in `runs/<run_id>/data/` were written. Absent when the run has no data. |

`error` and `data_at` can occur together. The data are then the output of
an earlier postprocess.

```json
{ "status": "POSTPROCESS_FAILED", "error": "`./postprocess.py` exited 1: no scratch space",
  "postprocess": { "at": "2026-12-12T11:40:10.456+01:00",
                   "error": "`./postprocess.py` exited 1: no scratch space",
                   "data_at": "2026-12-12T10:15:02.123+01:00" } }
```

The record has no `postprocess` field until a postprocess of the run ended.
The status `POSTPROCESSING` identifies a postprocess that is due or in
progress. If a job removes `[postprocess]`, the data of its runs
stay on disk, and its scripts get no `--data-dir`.

**Regeneration**

The Human or Agent selects one of two modes (§7.3.2, §43.4).

| Mode | cocoa runs | Requirement |
|---|---|---|
| Report only (default) | `report` | The run has data. |
| Postprocess and report | `postprocess`, then `report` | The job declares `[postprocess]`. |

Report only never starts `postprocess`. If the run has no data, cocoa
rejects the request and names the other mode. A run has no data in three
cases:

- Its postprocess never succeeded.
- Its job added `[postprocess]` after the run ended.
- The data directory is no longer on disk.

After a failed postprocess, Report only is available when the run has
earlier data. The record keeps `postprocess.error` after that report. The
run can thus read `SUCCEEDED` beside a `postprocess.error`: the report
succeeded on the earlier data.

Both modes need a run at `SUCCEEDED`, `REPORT_FAILED` or
`POSTPROCESS_FAILED` (§7.3.2). Postprocess and report moves the run to
`POSTPROCESSING`. Report only moves it to `REPORTING`. The status and
failure rules are then those of the automatic sequence. The
report lock (§7.3.3) rejects both modes. Each mode disables automatic email
(§7.8). While the postprocess or the report is pending, cocoa rejects a
second request and blocks deletion (§12.1).

**Interruption**

cocoa writes `POSTPROCESSING` to the record before it starts the script.
Closing the workspace stops the script. When the workspace reopens, cocoa
runs the pending postprocess again with a new staging directory. A
postprocess that ended before the close does not run again. cocoa then
runs only the pending report. A pending report-only request stays a
report-only request. After a crash, cocoa also runs the pending postprocess
again when the workspace reopens.

**Scheduling and lifetime**

A postprocess in progress does not delay the polls, the postprocesses or
the reports of other runs. cocoa runs at most two postprocesses at a time
in a workspace (architecture §27.3).

A successful postprocess replaces the run's data. Apart from that, cocoa
deletes the data only when it deletes the run (§12.1).
