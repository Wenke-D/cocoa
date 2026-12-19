# 9. Status

cocoa keeps its own closed vocabulary. Scripts speak it; cocoa does not learn new
state names at runtime.

A run is a sequence of steps. cocoa runs one script for each step, with one
exception: the scheduler runs the execution, and cocoa observes it through
`poll`. Each step has the statuses that say it is in progress and the statuses
that say how it ended without success.

| Step | Runs it | In progress | Ended without success |
|---|---|---|---|
| Deploy (§7.6), only when the check said `STALE` | cocoa, with `deploy` | `DEPLOYING` | `DEPLOY_FAILED` |
| Launch (§7.1) | cocoa, with `launch` | `STARTING` | `LAUNCH_FAILED` |
| Execution | the scheduler | `PENDING`, `RUNNING`, `CANCELLING`, `UNREACHABLE` | `FAILED`, `CANCELLED` |
| Postprocess (§7.9), only when the job declares `[postprocess]` | cocoa, with `postprocess` | `POSTPROCESSING` | `POSTPROCESS_FAILED` |
| Report (§7.3) | cocoa, with `report` | `REPORTING` | `REPORT_FAILED` |

Two statuses say that a step succeeded. `COMPLETED` says that the execution
succeeded. `SUCCEEDED` says that the report, the last step, succeeded. After
each other successful step, the run moves to the next step.

These rules apply to every step:

- A step starts only after the step before it succeeded.
- A step that fails ends the run. cocoa runs no later step for that run.
- `FAILED` means that the execution failed. It is the only failure status
  that describes the experiment. cocoa runs no postprocess, no report and no
  mail for a `FAILED` run, because these steps need a completed execution.
- `DEPLOY_FAILED`, `LAUNCH_FAILED`, `POSTPROCESS_FAILED` and `REPORT_FAILED`
  mean that a step cocoa ran did not succeed. They do not describe the
  experiment. The record field `error` holds the diagnostic. cocoa does not
  record the cause inside the step. The script can fail or time out, or a
  tool that the script calls can fail. A deploy or a launch also fails when
  cocoa closes during it.
- `poll` is an observation, not a step. A poll that fails does not end the
  run. The record reads `UNREACHABLE` until a later poll answers. cocoa
  displays the last known status and the reason during that time (§10).
- The mail (§7.8) is not a step. A mail that fails does not change the
  status.

| Status | Set by | Terminal | Meaning |
|---|---|---|---|
| `DEPLOYING` | cocoa | no | Record written. The job's deploy is in progress. The run is not launched (§7.6). |
| `DEPLOY_FAILED` | cocoa | **yes** | The deploy script failed, or cocoa closed during the deploy. The run was not launched. |
| `STARTING` | cocoa | no | The launch script is in progress, or it returned and no poll answered yet. |
| `LAUNCH_FAILED` | cocoa | **yes** | The launch script failed, or cocoa closed before the script returned a submission id. |
| `PENDING` | poll | no | Accepted by the scheduler, not yet running. |
| `RUNNING` | poll | no | Executing. |
| `CANCELLING` | cocoa | no | Cancel invoked, not yet confirmed by a poll. |
| `UNREACHABLE` | poll / cocoa | no | cocoa cannot currently see this run (§10). |
| `COMPLETED` | poll | no | The execution finished successfully. cocoa did not start the script of the next step yet. |
| `FAILED` | poll | **yes** | The execution finished unsuccessfully. |
| `CANCELLED` | poll | **yes** | Confirmed cancelled. |
| `POSTPROCESSING` | cocoa | no | The postprocess is in progress, or a regeneration requested it (§7.9). |
| `POSTPROCESS_FAILED` | cocoa | **yes**\* | The postprocess failed. The report did not run. |
| `REPORTING` | cocoa | no | The report is in progress, or it is due after a postprocess or a regeneration request (§7.3). |
| `REPORT_FAILED` | cocoa | **yes**\* | The report failed. |
| `SUCCEEDED` | cocoa | **yes**\* | The report succeeded and is on disk. After a regeneration, this is the report of the last request (§7.9). |

The path of a run in which every step succeeds is:

```
STARTING → PENDING → RUNNING → COMPLETED → REPORTING → SUCCEEDED
```

`DEPLOYING` comes first when the start's check said `STALE` (§7.5).
`POSTPROCESSING` comes between `COMPLETED` and `REPORTING` when the job
declares `[postprocess]` (§7.9).

\* A person or an Agent can ask for the steps after the execution again
(§7.3.2, §7.9). The request moves a run from `SUCCEEDED`, `REPORT_FAILED` or
`POSTPROCESS_FAILED` to `POSTPROCESSING` or `REPORTING`. The run then follows
the path above from that status. A failed regeneration may leave older report files on
disk (§11). No request moves a run from `DEPLOY_FAILED`, `LAUNCH_FAILED`,
`FAILED` or `CANCELLED`. Start a new run instead.

An accepted request deletes the record field `error`. The status after the
request thus describes the steps that the request ran.

**Who owns what.** The poll script reports `PENDING`, `RUNNING`,
`COMPLETED`, `FAILED`, `CANCELLED` or `UNREACHABLE`. cocoa also records
`UNREACHABLE` when polling fails (§10). cocoa sets all other statuses for
its own operations.

cocoa stops polling when a run reaches `COMPLETED` or a terminal status.
The statuses after `COMPLETED` are never the result of a poll.
If the run changes status while a poll is in progress, cocoa discards
that poll's result.

cocoa continues polling a run marked `UNREACHABLE`. The run record stores
each status change with a timestamp, so cocoa can display the last known
status until the scheduler reports the current one (§10).

The history also gives a run two lengths of time, and they do not overlap:

- **The wait** is from the record's start to the moment the run's work began.
  It includes the deploy, the launch and the time in the scheduler's queue.
- **The duration** is from the moment the work began to the first terminal
  change. It includes the first postprocess and the first report, and it
  does not include the wait. A regeneration does not change it.

The work began at the first change to `RUNNING`. A poll can miss `RUNNING` on
a short run. For such a run, the work began at the first change to
`COMPLETED` or `FAILED`. A run that ended without one of these three statuses
never ran: all its time is wait, and it has no duration.

Every timestamp a record carries — `started_at`, each status change, the
campaign's `report.at` — is RFC 3339 with the writer's UTC offset,
`2026-08-23T13:02:40.123+02:00`: a moment, never a wall-clock reading that
only means something in the room it was taken in. A reader converts to its
own local zone for display; the folder may be read from another one.

## 9.1 Campaign status is derived, never stored

A campaign run's status is computed from its members every time it is read. It is
not a field in the record and not cached in the UI. In order:

1. Any member unresolvable → `MEMBER_MISSING` (§9.2).
2. Any member `CANCELLING` → `CANCELLING`.
3. Any member non-terminal → `RUNNING`, or `STARTING` while every member is
   `STARTING` or `DEPLOYING`.
4. All members terminal → the campaign settles. If a step failed in a member,
   the campaign reads the status of the earliest such step, in this order:
   `DEPLOY_FAILED`, `LAUNCH_FAILED`, `FAILED`, `POSTPROCESS_FAILED`,
   `REPORT_FAILED`. Recorded `launch_failures` (§8.2) count as
   `LAUNCH_FAILED`. Otherwise any member that ended `CANCELLED` makes the
   campaign `CANCELLED`. No campaign report runs in any of these cases (§8.3).
5. All members succeeded and nothing failed to launch → the campaign's own
   report decides: due or in progress → `REPORTING`, failed →
   `REPORT_FAILED`, otherwise on disk → `SUCCEEDED`. A regeneration (§8.3)
   also gives `REPORTING`, and the old report stays on disk during that time.

A campaign run thus uses status words of a job run, and `MEMBER_MISSING`.
`RUNNING` means
that a member is not terminal, at any step. `FAILED` means that the
execution of a member failed, and that no member failed at an earlier step.
Each other failure status means that a step cocoa ran failed, in a member
or, for `REPORT_FAILED`, in the campaign's own report. The members' own
statuses identify the member and the step. When every member reads
`SUCCEEDED`, a `REPORT_FAILED` is the campaign's own report, and the
campaign record has the diagnostic in `report.error`.

The order in item 4 is the order of the steps in a run, not the order in
time. For example, members that ended `SUCCEEDED`, `REPORT_FAILED` and
`FAILED` give a campaign that reads `FAILED`.

One display differs from this derivation. While a campaign waits for its
members in a regeneration that starts with the members, the workbench and
the socket display `Reporting` (§8.3).

A campaign with only historical runs begins aggregation at its start time.
For other campaigns, work begins when the first member begins its work (§9).
The earlier attempts of a call that was run again (§8.5) count as its runs.
Its wait and its duration follow from that moment as a job run's do, to the
campaign's end (§8.2).

A failing member never aborts its siblings — instances are independent — so the
campaign stays active until every member is terminal.

Note the order: a recorded launch failure counts in the campaign's *final* outcome,
but it does not cut the run short. A campaign that dispatched ten of twelve
instances still reads `RUNNING` while those ten work, and only settles once
they are all terminal. It then reads `LAUNCH_FAILED`, or `DEPLOY_FAILED` when
the deploy of a member failed. Items 2 and 3 come first for exactly that
reason.

## 9.2 Members that cannot be resolved

A campaign run's members are ordinary job runs living in their own jobs' folders,
referenced by `{run_id, job name}`. If that job leaves the workspace, or its
record is gone, the member cannot be resolved.

The campaign run then reads `MEMBER_MISSING`, and **names the members it cannot find** —
their job names are in the record, so cocoa always knows which ones are missing.
`MEMBER_MISSING` is a status of campaign runs only. It comes first in the
derivation, so the campaign reads it even while other members are active.
cocoa treats it as terminal, so the campaign run can be deleted (§12.1).
cocoa rejects the deletion while a member that it can find is active. It
is not a failed step: cocoa does not know how the missing run ended.
Bringing the job's folder back heals every one of its member rows and the campaign returns
to its real status.

## 9.3 Records from earlier versions

Earlier versions of cocoa wrote two statuses that no longer exist.
`ANALYZING` said that the report was in progress. `ERROR` said that a
deploy, a launch or a report failed. cocoa reads them as follows when it
opens a workspace, in the status and in each history entry. It writes the
new statuses the next time it writes the record.

| Written | Read as |
|---|---|
| `ANALYZING` | `REPORTING` |
| `ERROR`, after a `COMPLETED` in the history | `REPORT_FAILED` |
| `ERROR`, directly after `DEPLOYING` | `DEPLOY_FAILED` |
| `ERROR`, in all other cases | `LAUNCH_FAILED` |

The rules of the new statuses then apply. A run that reads `REPORTING` gets
its report, and a run that reads `REPORT_FAILED` can be regenerated.

Earlier versions also ran the report script for a `FAILED` run and stored
the result in a `report` field of the job run record. cocoa ignores this
field and deletes it the next time it writes the record. The report files
of such a run stay on disk. cocoa displays them, and they can be locked,
visualized and mailed on request as any report on disk. cocoa accepts no
regeneration for such a run.

All other statuses keep their meaning. A run that an earlier version ended
in `SUCCEEDED` reads `SUCCEEDED`.
