# 8. Campaign scripts

## 8.1 `plan`

```
./plan.sh --mesh fine
```

Receives the campaign's declared params as `--name value` pairs (§6), and prints
one JSON object per instance to launch:

```
COCOA_RETURN: {"job": "solver-gpu", "params": {"size": "256", "backend": "cuda", "mesh": "256", "profile": "false"}}
COCOA_RETURN: {"job": "solver-gpu", "params": {"size": "512", "backend": "cuda", "mesh": "512", "profile": "true"}}
```

`job` must name a **job in the same workspace** (§5.2) — not a campaign, not a
job in another workspace.
`params` must supply exactly that job's parameters, render and launch sets
together: no extras, none missing, each value of its declared shape (§2.2) —
a JSON string, or a JSON array of strings for a list. cocoa rejects numbers,
booleans, nulls, nested objects and any value of the wrong shape rather than
coercing it.

Every instance is validated **before anything is submitted**, and every instance
is validated — checking stops at no first failure. A plan naming an unknown
job, or supplying the wrong parameter set, fails the whole start with nothing
dispatched, and the failure names every call at fault. A plan is generated, so
its mistakes come in batches; reporting them one start at a time would make the
author rediscover the same mistake once per call. A referenced job whose manifest is not valid at start
(§4) fails the start the same way, naming the job. A plan producing no
instances, or exiting non-zero or timing out, is equally a start failure: no
run id is allocated and nothing is dispatched.

`plan` takes no `--run`, which is what lets it double as the dry run: starting a
campaign runs `plan` first and shows the resulting instance list for confirmation,
with no run id allocated and nothing submitted until the user agrees.

## 8.2 Fan-out and the campaign record

Once the user confirms the planned instances, cocoa checks every job the plan
calls (§7.5), allocates the campaign's run id and dispatches every instance
through **its own job's `launch`**, each in that job's folder — after that
job's deploy, for a job whose check said `STALE`. A campaign has no launch, check
or deploy script of its own.

Every member is an ordinary job run: it gets its own run id, its own
`runs/<run_id>/` record in its job's folder, and it appears in that job's
history like any other run. It is never hidden there for having come from a
campaign. A member's record carries two extra fields naming where it came from:

```json
{ "run_id": 42, "campaign": 41, "campaign_name": "nightly-benchmark", ... }
```

Both are absent from a directly started run.

The campaign's own record lists what it planned and what it got:

```json
{
  "run_id": 41,
  "campaign": "nightly-benchmark",
  "started_at": "2026-08-17T12:40:11+02:00",
  "params": { "mesh": "256", "gpu": "0" },
  "planned": 12,
  "members": [
    { "run_id": 42, "job": "solver-gpu" },
    { "run_id": 51, "job": "solver-gpu", "attempts": [43] }
  ],
  "launch_failures": [
    { "job": "solver-cpu",
      "params": { "mesh": "1024", "gpu": "0" },
      "error": "launch exited 1: ssh: connect to host cluster: timed out" }
  ],
  "report": { "attempted": true, "at": "2026-08-17T13:02:40+02:00" }
}
```

`report` appears once the campaign's own report has been attempted (§8.3):
`attempted`, the moment `at`, and `error` when the script failed. `at` is the
campaign's end, for a person reading its history — a campaign that succeeded ended
when its report landed, not when its last member did. A campaign that settles
without a report (§9.1, step 4) ended with its last member. A regenerate
(§8.3) writes `attempted: false` again and keeps `at`: the report is replaced,
and the campaign still ended when it first reported. `report_locked: true`
appears while the campaign's own report is locked (§7.3.3).

Note what is **not** in it: a status. A campaign's status is derived on every read
(§9.1) and is never stored.

`planned` is what the plan produced; `members` is what actually launched. The
difference is in `launch_failures`, which is how a campaign records that it could
not dispatch part of its own fan-out. A member's `attempts`, when it has any,
are the earlier runs of that call, oldest first, that a person ran again
(§8.5); `run_id` is always the call's current run.

**A failed dispatch does not abort the rest.** Instances are independent, so
cocoa attempts every one, records each failure, and the campaign ends at `ERROR`
because it never became what the plan asked for. The members that did launch
keep running and can be cancelled normally.

*(Decision: the alternative is to stop at the first failed dispatch. Continuing
is consistent with §9.1's rule that a failing member never aborts its siblings,
and it avoids leaving a fan-out half-attempted for an unclear reason. Worth
your confirmation, since it is the one rule here I chose rather than took from
your notes.)*

## 8.3 `report`

```
./report.py --run 41 --members runs/41/members.json --attachment-dir runs/41/report/attachment
```

The campaign's own report over its members' results. Because members live in
*other* folders, cocoa writes `members.json` first, so the script never goes
looking:

```json
{
  "run_id": 41,
  "campaign": "nightly-benchmark",
  "params": { "mesh": "256", "gpu": "0" },
  "members": [
    { "run_id": 42, "job": "solver-gpu",
      "params": { "mesh": "256", "gpu": "0" },
      "submission_id": "5001",
      "report": "/abs/path/to/solver-gpu/report/42.txt",
      "attachments": "/abs/path/to/solver-gpu/runs/42/report/attachment" }
  ]
}
```

Member `report` paths are **absolute**, since they point into the member jobs'
folders, and are **never null** — see the condition below. A member's `report`
is its `report/<id>.txt`, or its `report/<id>.html` when that is the only one
it wrote (§11), so a script reading members' reports checks the extension. A member's
`attachments` is the absolute path of its attachment directory (§7.3), or
`null` when its report attached nothing. Output goes to `report/<run_id>.txt`,
`report/<run_id>.html`, or both, and attachments to `--attachment-dir`, as for
a job (§7.3, §11.1).

**A campaign reports only when every member succeeded.** If any member ends
`FAILED`, `CANCELLED` or `ERROR`, the campaign terminates at that outcome and no
campaign report is produced — not automatically and not by hand. Every member in
`members.json` is therefore a succeeded run with a report on disk, which is why
the field is never null. (A `FAILED` member has a report of its own, §7.3.1;
it is that job's, and does not make one for the campaign.)

*(Consequence: there is no aggregate report over a partially failed sweep. If
that is ever wanted, this is the rule to revisit.)*

**Regenerating by hand.** Once a campaign run's own report has run — landed,
or failed — a person (the run page's `Regenerate`) or an agent
(`POST /experiments/{name}/runs/{run_id}/report`) can ask for it again, as for
a job run's (§7.3.2): asking marks it due, `report.attempted` back to `false`,
and the refresh tick runs it with a fresh `members.json`. The run reads
`ANALYZING` meanwhile, then `SUCCEEDED`, or `ERROR` with the script's output.
`at` is not touched, so the campaign's end does not move. Refused, with the
reason: a campaign run that has no report of its own (a member that did not
succeed, a launch that failed), one whose report is already due or running,
and one whose report is locked (§7.3.3).

**Regenerating the members first.** The same asking can take the members
along (`{"members": true}`; the run page's `Members, then campaign…`): each
member's report is re-run under its own job (§7.3.2), and once every one has
landed the campaign's own report is regenerated as above, over the members'
new reports. It is the way to bring a whole sweep up to a rewritten report
script. The campaign run reads `ANALYZING` from the asking until its own
report lands.

It is all or nothing at the asking. Refused, with the reason: a launch that
failed, a member that cannot be resolved, a member still running or still
reporting, a member that ended other than `SUCCEEDED` or an `ERROR` its own
report left (a `FAILED` or `CANCELLED` member would leave the campaign
without a report anyway), any locked report among the members or the
campaign's own (§7.3.3), and a campaign report already due or running. A
campaign whose report never ran because a member's report failed is not
refused: this is how it gets one, once the member's script is fixed.

A member's report that fails stops it there. That member reads `ERROR`, as
§7.3.2 has it, so the campaign has no report to regenerate (above); its
report on disk is left as it was, and the stop is raised as an operation
error naming the member. The members that landed keep their new reports.

The wait between the members and the campaign is held in memory, not in the
record. A close during it leaves the same half state: members that landed
are regenerated (a member still `ANALYZING` is reported on the next session's
first tick, as any is), and the campaign's own report is as it was, to be
regenerated by hand.

## 8.4 `visualize`

```
./visualize.py --run 41 --report-dir report --attachment-dir runs/41/report/attachment
```

A campaign's viewer, exactly as a job's (§7.7): optional, opened by hand once
the campaign's own report has landed, and let go. `runs/<run_id>/members.json`
stays beside it, so a viewer over the whole sweep finds every member's report
and attachments without going looking.

## 8.5 Running a call again

A member that did not succeed — `FAILED`, `CANCELLED` or `ERROR`, and finished
— can be run again **in its place**: a new run of the same job, started by a
person with values they give, takes over that call of the campaign run. The
job may have changed since the call first ran — a fixed script, a new
parameter — so the values are validated against the job's manifest as it is
now, exactly as any start's are (§7.1); the window offers the old run's values
to start from.

The new run is an ordinary start of the member's job (§7.5): checked, deployed
when stale, launched. Its record carries the campaign's origin and the call's
number, as the run it replaces does. Once it is recorded, the campaign
record's member points at it, and the run it replaced moves to the end of
that member's `attempts` (§8.2). Nothing else of the campaign changes: its
plan is not run again, and its other members are untouched.

The replaced run is kept. It stays in its job's history, still naming the
campaign and the call, and is deleted with the campaign run, as every run the
campaign dispatched is (§12.1). Only the current run of each call counts
toward the campaign: its status is derived from the current runs (§9.1), so a
`FAILED` campaign whose failed call runs again reads `RUNNING`, and once every
current run has succeeded it reports as any campaign does — `members.json`
lists the current runs. A campaign whose own report had already been
attempted owes a new one: its `report` is reset to `{ "attempted": false }`,
dropping `at`, since the campaign has not ended after all.

Refused, with the reason: a member still running or that succeeded, a member
that cannot be resolved, a run that is not a member of that campaign run (an
earlier attempt included: only the current run of a call is run again), a start
of another job than the member's, a locked campaign report (§7.3.3) — the new
run would have it regenerated — and a member already being run again. A start
that is itself refused (§7.1, §7.5) leaves the campaign as it was.

Launch failures are not members, so a planned instance that never launched
cannot be run again this way.

## 8.6 `mail`

```
./mail.py --run 7 --members runs/7/members.json --report-dir report --attachment-dir runs/7/report/attachment --out runs/7/mail.txt
```

A campaign's mail, as a job's (§7.8): optional, written to `--out` in the
same form, and sent when the campaign's own report lands unasked if the
campaign run's switch is on, or by hand afterwards. What turns a job run's
switch off turns the campaign run's off too: a regenerate of the campaign's
report or of its members' (§8.3), and a call run again (§8.5). In place of
`--submission` it gets `--members`, the file its report read (§8.3), and it
gets no `COCOA_RUN_STATUS`.

A campaign run with no report of its own — a member failed or was cancelled
(§8.3) — has no mail. The campaign's switch is the campaign's alone: it sends
nothing for the member runs, each of which has its own switch on its own
page when its job has a `[mail]`.
