# 7. Job scripts

## 7.1 `launch`

```
./launch.sh --script runs/41/job.sbatch --run 41 --mesh 256 --profile false
```

Receives the entity-relative path of the rendered artifact, the run id, and the
launch params as pairs (§6). It submits however it likes — ssh, sbatch, a local process — and
must print the identifier cocoa will track it by:

```
COCOA_RETURN: 5001
```

The **last** `COCOA_RETURN` line wins, so a script may retry and log freely
before it. A launch that exits 0 without one is an error: it is reported, and
**nothing is recorded** — cocoa will not track a run it cannot identify.

The payload must be a single token — a return line with whitespace is the same
error as a missing one. On any launch failure (non-zero exit, timeout, or a
missing or invalid return line), the start fails: no run record is written, the
run id is consumed and never reused (§5), and the rendered artifact stays in
`runs/<run_id>/` for inspection.

The submission id is opaque to cocoa: any non-empty token without whitespace.
cocoa stores it in the record and hands it back to `poll`, `report` and `cancel`
for the rest of the run's life.

The record written at this point holds both parameter sets separately:

```json
{
  "run_id": 41,
  "submission_id": "5001",
  "render": { "size": "256", "backend": "cuda" },
  "launch": { "mesh": "256", "profile": "false" },
  "status": "STARTING",
  "history": [ { "status": "STARTING", "at": "2026-08-17T12:40:11+02:00" } ]
}
```

The values keep their shapes (§2.2): a list is a JSON array. What the record
holds is what a Start over sends again.

## 7.2 `poll`

```
./poll.py --submission 5001
```

Called once per active run with that run's submission id — the same shape
`cancel` gets — and answers for that one run, no id prefix needed:

```
COCOA_RETURN: FAILED slurm reported TIMEOUT after 4h
```

Everything after the status is a free-text reason, kept and displayed as-is.

The answer is exactly one line, always — a run that is simply still running
is still an answer (`RUNNING`), and a poll with nothing to print is broken
code, treated as §10 treats a non-zero exit. One call per run rather than one
aggregated call, so a script stays a line of `squeue -j $sub` rather than a
loop with parsing, and one run's slow or broken poll never speaks for
another's.

Poll is where a scheduler's vocabulary gets translated: slurm's `COMPLETING`
is reported as `RUNNING`, `TIMEOUT` and `NODE_FAIL` as `FAILED`. That mapping
belongs to the script, which knows its scheduler. cocoa maintains no table of
foreign state names.

Note that poll reports `COMPLETED`, not `SUCCEEDED`: it speaks only for the
cluster, and `SUCCEEDED` is cocoa's word for "finished and reported" (§9).

If the first token after `COCOA_RETURN: ` is the keyword `UNREACHABLE` rather
than a status word, cocoa cannot currently see this run — see §10.

## 7.3 `report`

```
./report.py --run 41 --submission 5001 --attachment-dir runs/41/report/attachment
```

Must produce `report/<run_id>.txt`, `report/<run_id>.html`, or both. The
plain text is the quick answer, shown on the run's page as it is; the HTML is
the long read, opened from there. With both, the text is the verdict and the
HTML the reading behind it (§11.1). cocoa creates the `report/` directory
beforehand; its contents are entirely the script's business.

**Attachments.** What a report brings beside its text — plots, tables, a
copied output tree — goes in the directory `--attachment-dir` names, relative
to the folder like every path cocoa passes: `runs/<run_id>/report/attachment/`.
cocoa empties and creates it before every run of the script, so a re-run
replaces the attachments as it replaces the report, and removes it again
(with `runs/<run_id>/report/`) when the script left it empty. Attaching is
optional and never checked: a report with nothing attached is a whole report.

cocoa runs `report` automatically when a run reaches `COMPLETED`, holding the
run at `ANALYZING` until it finishes (§9), and when it reaches `FAILED`, beside
a status it never changes (§7.3.1). When the script exits 0, cocoa verifies
that `report/<run_id>.txt` or `report/<run_id>.html` exists; with neither,
the report has failed.

The arguments are the same either way. The cluster's outcome is in the
environment instead (§6): `COCOA_RUN_STATUS=COMPLETED` or
`COCOA_RUN_STATUS=FAILED`, so one script can serve both and one written before
the variable existed keeps working.

Re-running report by hand is available for any run whose cluster outcome was
`COMPLETED` — including one left at `ERROR` by a failed report — or `FAILED`,
and overwrites the output. A successful re-run moves a `COMPLETED` run to
`SUCCEEDED` (§11); a `FAILED` run stays `FAILED` (§7.3.1). How a re-run is
asked for and lands is §7.3.2.

### 7.3.1 A failed run's report

A failed run is the one most in need of a report: the script is where a person
finds out which stage broke and why. So `FAILED` gets one too — but beside the
status, never on it. `FAILED` is the cluster's verdict, and nothing the report
script does can change it: a report that lands does not make the run
`SUCCEEDED`, and one that fails does not make it `ERROR`.

The report's state therefore lives in the record, in the campaign report's shape
(§8.2):

```json
{ "status": "FAILED", "reason": "slurm reported NODE_FAIL",
  "report": { "attempted": true, "at": "2026-10-06T14:02:40.123+02:00" } }
```

- **Owed.** The poll answer that moves a run to `FAILED` writes
  `"report": { "attempted": false }` in the same write; so does a re-run by
  hand (§7.3.2). That is the whole of
  "in flight": the run reads `FAILED` at once, its clock stops there (§9), and
  it never passes through `ANALYZING`. cocoa runs `report` on the same tick.
  An owed report survives a close and is taken on the next session's first
  tick, as an `ANALYZING` run's is.
- **Landed.** `attempted: true` and `at`, with `report/<run_id>.txt` or
  `report/<run_id>.html` on disk.
- **Failed.** `attempted: true`, `at`, and `error` with the script's captured
  output — a non-zero exit, a timeout, or neither report file. The
  failure is raised as an operation error as well, like any report's. It is
  not retried: re-running by hand is the remedy (§7.3.2), and a re-run
  records its own outcome here, success or failure, and moves no status.

Polling stops at `FAILED` as at any terminal status. A run recorded `FAILED`
without a `report` field predates this rule; it owes nothing, is never
reported on its own, and can be reported by hand.

A run is not deleted while its report is owed (§12.1): the script would write
`report/<run_id>.*` after the record had gone, for the next run that takes the
id to find.

`CANCELLED` still has no report: the run stopped because someone asked, not
because it broke. And a campaign is unchanged: its member's own report runs, but
a campaign with a `FAILED` member still settles `FAILED` with no campaign report
(§8.3, §9.1).

### 7.3.2 Re-running a report by hand

A person (the run page's `Regenerate`) or an agent
(`POST /experiments/{name}/runs/{run_id}/report`) can ask for a job run's
report again — after rewriting the script, say, to regenerate every report it
ever wrote. Asking runs nothing. It marks the report **due**, exactly as the
automatic path marks it: a `COMPLETED`-path run moves to `ANALYZING`, a
`FAILED` run's report becomes owed (§7.3.1). The refresh tick then runs it
like any due report — asked for at once rather than at the next tick — so
there is one way a report runs and one way its outcome lands:

- a `COMPLETED`-path run ends `SUCCEEDED` when the report lands, and `ERROR`
  with the script's output when it does not — the healable `ERROR` of §11,
  whatever the run was before. A run that had succeeded keeps its end time:
  the first terminal change dates it (§9), and a re-run's are later ones;
- a `FAILED` run stays `FAILED`, its report state recording the outcome.

The answer to the asking is therefore "due", not "done": the run reads its
report as in flight until the outcome lands, and a failure is raised as an
operation error then, as an automatic report's is.

Refused, with the reason: a run whose cluster outcome was neither
`COMPLETED` nor `FAILED` (still running, `CANCELLED`, an `ERROR` that never
completed); a run whose report is already due or running — two scripts never
write one run's report at once; and a folder whose manifest does not load.

Who asked is not recorded. The record has one `origin`, for who started the
run (§8.2 for a campaign's), and a status change carries only its status and
moment; a re-run's `ANALYZING` is in the history like any other, and its
asker is not a fact any reader of the record has needed.

A campaign run's own report is regenerated the same way, and keeps the
campaign's end where it was (§8.3); its members' reports are each re-run under
their own jobs — one at a time, or all of them before the campaign's in one
asking (§8.3).

### 7.3.3 Locking a report

A report someone means to keep can be **locked**: by a person (the report
row's `Lock`) or an agent (`POST /experiments/{name}/runs/{run_id}/report/lock`
with `{"locked": true}`), and unlocked the same way with `false`. The record
carries it, and only while it holds:

```json
{ "run_id": 42, "status": "SUCCEEDED", "report_locked": true }
```

While it holds, the two ways cocoa would otherwise replace or remove the
report are refused, with the reason: regenerating it (§7.3.2) and deleting the
run (§12.1). A campaign run takes its members with it when it is deleted, so
it is held by its own locked report and by any member's. Nothing automatic is
held back: a report runs on its own once, before there is anything to lock.

Locking needs a report on disk that is not being written; a run with none, or
one whose report is due or running, is refused. Unlocking always succeeds, and
asking for the state the report is already in changes nothing. A campaign run's
own report locks the same way (§8.3). A person and an agent lock and unlock
alike; an agent does it only when the user asks (the agent manual's rule).

## 7.4 `cancel`

```
./cancel.sh --submission 5001
```

Cancels one submission. Returning 0 does **not** make the run cancelled — it
moves the run to `CANCELLING`, and only a later poll reporting `CANCELLED`
settles it. A non-zero exit or timeout is a cancel failure: the run keeps its
current status, nothing moves, and the captured output is shown as an operation
error.

## 7.5 `check`

```
./check.sh
```

Asked before **every** start, with no arguments: is what this job runs — its
executable, its configuration, whatever else its runs expect to find — in
place, and may it be put there now? It answers exactly one line:

```
COCOA_RETURN: CURRENT
COCOA_RETURN: STALE The config file solver.cfg has changed since the last deploy.
COCOA_RETURN: CONFLICT The solver binary is in use by run 38.
```

| Word | Means | cocoa |
|---|---|---|
| `CURRENT` | everything is in place | launches at once (§7.1) |
| `STALE` | something must be put in place, and nothing running is harmed by that | runs `deploy` (§7.6), then launches |
| `CONFLICT` | something must be put in place, but doing it now would race with work in progress | refuses the start |

Everything after the word is the reason, kept and shown as-is: on the run, as
the *why* of its deploy, and to whoever a `CONFLICT` refused. It is read on its
own, away from the word and the script, so it is **one full sentence saying
why** — `Nothing has been deployed yet.`, not `nothing deployed yet`, which
beside the run's `Deployed 10:32` reads as the deploy's outcome. `CURRENT`
needs no reason, and one given is not shown.

The judgement is the script's alone: cocoa does not know what a deploy touches or
what a running run reads — whether a new config file is harmless while runs
are going and a new binary is not is exactly the kind of thing only the folder
knows. A check may read `runs/` to see what is active (§12); its records are
safe to read.

A `CONFLICT` refuses the start as a bad value would: nothing is recorded, no
run id is taken, and the reason is what the person or agent who asked is
shown. Start again once what it names is over. So does a check that cannot
say — a non-zero exit, a timeout, no line, more than one, or a word other than
these three — with the captured output: whatever it would have said, cocoa
will not guess it.

The check runs **after** the start's values are validated and its template
rendered, so a start refused for a typing mistake never runs it, and **before**
anything is written.

**One start at a time.** A job is checked and deployed by one start at a time:
a second start of the same job, made while the first is checking or
deploying, waits for it and then checks afresh — so it sees what the first
deployed, and two deploys never write over each other. The wait lasts until
the first start's runs are launched.

A campaign start checks each job its plan calls **once**, before dispatching
anything (§8.2). Validation is all-or-nothing, as for the plan itself: a
`CONFLICT` or a broken check on any job refuses the whole start, naming every
job at fault, and nothing is dispatched. A stale job is deployed once, and all
the campaign's members of that job wait on that one deploy.

A run records what its check said:

```json
{ "run_id": 42, "status": "STARTING",
  "deploy": { "check": "STALE", "reason": "The config file solver.cfg has changed since the last deploy.",
              "at": "2026-10-06T15:02:40.123+02:00" } }
```

`check` is `CURRENT` or `STALE` — a `CONFLICT` leaves no run to record it on —
`reason` is what the script said beside the word, and `at` and `error` belong
to the deploy (§7.6). A run recorded before this rule has no `deploy` field.

## 7.6 `deploy`

```
./deploy.sh
```

Puts in place what `check` found stale — builds the executable, copies it and
its auxiliary material where the job's runs expect it, on whatever machine
they run. No arguments; exit 0 means it is done. It prints nothing to cocoa.

A deploy is spawned rather than waited for, as a launch is (§7.1): every run
whose start asked for it is recorded at once as `DEPLOYING`, and the refresh
tick collects the script's outcome:

- **exit 0** — each run waiting on it moves to `STARTING`, its `deploy.at`
  set, and its `launch` is spawned exactly as at a start (§7.1). A deploy is
  not followed by a second check: exit 0 is the script saying it is done.
- **non-zero exit or timeout** — each run waiting on it moves to `ERROR`, with
  the captured output in its `error` and its `deploy.error`. None of them was
  ever submitted. The failure is raised as an operation error as well; nothing
  retries it, and the next start checks afresh.

A `DEPLOYING` run has no submission, so there is nothing to poll and nothing
to cancel yet: a cancel is refused until it has launched, and a campaign cancel
names such members as not cancelled rather than passing over them. It cannot be
deleted while it is waiting (§12.1).

A close while a deploy is running kills it, and every run waiting on it is
moved to `ERROR` at the close — it was never launched, and nothing will launch
it. A *crash* leaves runs at `DEPLOYING` with nothing to finish them; the next
session's first tick moves them to `ERROR`, as it does a launch left
unanswered (§10). What a killed deploy had already put in place is the
folder's: the next check says whether it is current.

## 7.7 `visualize`

```
./visualize.py --run 41 --report-dir report --attachment-dir runs/41/report/attachment
```

**Optional** — the one script a manifest may leave out. It opens a viewer on
one reported run: a plotting window, ParaView on the output tree, a dashboard
in the browser — whatever looking at a run takes beyond reading its report.
`--report-dir` is the folder's report directory, where the run's
`<run_id>.txt`, `<run_id>.html`, or both are (§7.3); `--attachment-dir` is the run's attachment
directory, which exists only when the report attached something.

cocoa never runs it on its own. A person asks for it — the run page's
`Visualize` — once the run has a report on disk, in either format, and
not while that report is being generated. Any status will do: a `FAILED`
run's landed report is looked at as a succeeded run's is. Refused, with the
reason: a folder with no `[visualize]`, a run with no report, and a folder
whose manifest does not load.

A viewer is the person's to drive and to close, so it is not a script cocoa
waits for:

- it starts in a session of its own, and the asking is answered as soon as
  it has started. A script that cannot be started at all is refused with
  the reason;
- it has **no timeout**, and a close leaves it open;
- nothing is recorded: the run, its status and its report are untouched, and
  several viewers may be open at once, on one run or many;
- its stdout and stderr go to a temporary file outside the folder, not read
  for `COCOA_RETURN:` lines. When it exits non-zero — at once, or an hour
  later while cocoa is still open — that is raised as an operation error
  with the end of its output. Exit 0 says nothing.

It is a person's action: the agent interface does not offer it (§43), since
what it opens is a window.

## 7.8 `mail`

```
./mail.py --run 41 --submission 5001 --report-dir report --attachment-dir runs/41/report/attachment --out runs/41/mail.txt
```

**Optional**, as `visualize` is. It writes the mail that carries one run's
report. A mail is only a way for a report to travel: a run that has no report
has no mail, and a folder with no `[mail]` is never offered one.

The script gets what `report` got (§7.3) and where the report is.
`--report-dir` is the folder's report directory, where the run's
`<run_id>.txt`, `<run_id>.html`, or both are. `--attachment-dir` is the run's
attachment directory, which exists only when the report attached something.
`COCOA_RUN_STATUS` is in its environment as it was in the report's (§7.3.1),
so one script writes the mail of a failed run and of a completed one. cocoa
reads nothing the script prints. It reads the file `--out` names, which the
script writes:

```
Subject: solver-gpu run 41: PASS, residual 2.1e-07

Mesh fine, 256 nodes, 14 minutes.
Every stage passed.
```

The first line is `Subject: ` and the subject. The second line is empty. The
rest is the body, in plain text; there is no HTML mail. The mail is that text
and nothing more: cocoa attaches no file to it, not the report and not its
attachments. cocoa removes the file before the script runs. A script that exits non-zero, that writes no
file, or that writes one without a subject or without a body, has failed.

The script decides what the mail says, and nothing else. Who sends it and who
receives it are the person's, and are not in the folder: cocoa keeps the mail
account, and each experiment's recipients, in its own settings. A folder that is
copied or moved takes neither with it. One mail goes to all of an
experiment's recipients together.

**When it is sent.** Each run has a mail switch. It is off unless the person
who starts the run turns it on at the start. On the run's page, a person can
turn it on or off until the run has a report.

- With the switch on, cocoa sends the mail once, when the report the run
  gives without being asked lands: a completed run's, or a failed run's
  (§7.3.1). The mail is for a person who is away: a run that finishes without
  help brings them its result.
- A regenerate (§7.3.2) turns the switch off. Whoever asked for it is there
  to read the report, so nothing is sent for it, and also not when it gives
  the run its first report after the report script failed. The person may
  turn the switch on again while the run still has no report.
- A person may send the mail by hand, any number of times, for any run that
  has a report on disk, except while that report is being generated again.
  The switch plays no part there, and a send by hand does not change it.

Every send runs the script again, so the mail says what the report says now.

**The outcome** is recorded on the run, beside its status and never on it:

```json
"mail": { "on": true, "sent": { "at": "2026-08-19T17:20:01.123+02:00", "to": ["ada@example.org"] } }
```

`sent` is the last mail that went out. A send that fails — the script, a
missing account, no recipients, the mail service's refusal — puts `error`,
the reason as one string, beside `on`. An earlier `sent` stays, and the next
send that works removes `error`. A failure is said once as a notice. A mail that has
had an outcome, good or bad, is not sent again unless a person asks. The
run's status, its report and its lock are untouched either way.
