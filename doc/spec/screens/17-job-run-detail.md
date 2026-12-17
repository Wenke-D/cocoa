# 17. Job Run-Detail Page

Clicking a Job history row opens a full Job run-detail page in the main region.

## 17.1 Header

The head every run page shares (§18.1, §19), drawn by one component: the
status tile (§23) at the left; over the run id, the kind of run in small
uppercase — `JOB RUN`, `CAMPAIGN RUN`, `JOB RUN · CAMPAIGN CALL`; beside the
id, the status chip; the page's one action at the right. The facts below sit
in a panel, one row per fact, a hairline between rows.

Show:

- Breadcrumbs.
- Job name.
- Human-readable run time.
- Status pill.
- Cancel button only when cancellable.
- An Open button per report file when a report is available (§17.5).
- Optional overflow menu.

Example:

```text
Solver GPU / Run 2026-08-15 10:24

Running                                             Cancel Run
```

## 17.2 Overview Fields

Show:

```text
Run ID
Target cluster
Started
Ended
Waited
Duration
Last successful query
Query health
Source
```

`Source` is `Started directly` or a link to the dispatching Campaign run:

```text
Source    Nightly Benchmark · Run 2026-08-15 10:24 · call 4
```

`Target cluster` is the name the run recorded at start (convention §7.1),
also after the job's manifest stops listing it. A run recorded before target
clusters existed reads `not recorded`.

Do not show an end time for an active run.

`Waited` and `Duration` are the two lengths of time of §22.2: the time before
the run's work began, and the time of the work. They never count the same
second.

## 17.3 Arguments

Show the run's complete arguments in a selectable, monospace block, in the
wire form the scripts were given (convention §6), names sorted: `--gpu 0
--profile false --tags a --tags b`. What is read is what ran.

The word is deliberate. A *parameter* is what an experiment declares — a name,
a type, a description (§13.1) — and an *argument* is the value one run was
given for it. The overview lists parameters; a run, and every row of a
history, shows arguments.

Do not truncate parameters on this page.

## 17.4 Status Section

For a normal running state:

```text
Running

The Job is currently being monitored.
Last successful query: 1 second ago.
```

For query failure:

```text
Status unavailable

Last known status: Running
Last successful query: 38 seconds ago.

The application could not retrieve the current status.

Retry Now
```

For execution failure:

```text
Failed

The Job reported a failed execution state.
```

These presentations must be visually distinct.

## 17.5 Report Section

Possible states:

```text
Report is not yet available.
Report is being generated.
┌ PASS  residual 2.1e-07 < tolerance 1e-06 ┐        .txt only
└──────────────────────────────────────────┘
[📖 Open]                                            .html only
┌ PASS  residual 2.1e-07 < tolerance 1e-06 ┐        both
└──────────────────────────────────────────┘
[📖 Open]
Report is missing.
No report: <reason>.
Unable to read report: <message>
```

The run page displays each available report format (convention §11.1).

- **Plain text.** The page displays selectable, monospaced text in a code
  block. After about twelve lines, the block scrolls vertically.
- **HTML.** The **Open** button has a book icon and the tooltip
  `Open the HTML report`. It opens the Report Viewer (§20).
- **Both.** The page displays the text with **Open** first in the row of
  buttons below it.

The page reads the report after generation or regeneration and skips
unchanged reports on subsequent refreshes. Campaign runs use the same
report row (§18).

When the report attached anything (convention §7.3), an `Attachments`
button with an open-folder icon follows `Open` and opens the
attachment directory in the system file manager; its tooltip counts the
entries. Attachments may be any kind of file and any size, so the app does
not show them itself. The button is absent while the report is `Generating`.

When the run's `visualizable` is true — its job has a `[visualize]` script,
and the run a report that is not `Generating` (convention §7.7) — a
`Visualize` button with a line-chart icon follows. Pressed, it is busy
(`Opening…`) until the script has started, so one click opens one viewer;
the viewer appearing is the answer, and nothing else is said. A refusal, a
script that cannot be started, and a viewer that later exits non-zero are
each a notice in the error voice. A campaign run's Report row has the same
button, for the campaign's own script (convention §8.4).

Where the run has a report, `Save as…` follows, with a save icon. It asks
for a name in a save dialog and suggests `<experiment>-run-<id>-report` in
the home directory. It copies the run's report files to that name:
`<name>.txt`, `<name>.html`, or both. A `.txt` or `.html` that the person
typed is the end of the name. A report is self-contained (convention §11.1),
so `Save as…` copies no attachments and no postprocess data. The copy is the
person's: a later regenerate or delete leaves it alone. If one of the files
already exists, cocoa refuses the save and writes nothing. Saved, a notice
names the files. Closing the dialog says nothing. A campaign run's Report
row has the same button.

Where the run has a report, or a locked one, a `Lock` toggle follows: `Lock`
with an open padlock while the report is unlocked, `Locked` with a closed one,
pressed, while it is locked (convention §7.3.3). Its tooltip says what the lock
holds back. Locked, `Regenerate` stays in the row but disabled, and so does the
page's `Delete`, each with a tooltip saying to unlock the report first. A
refusal is a notice in the error voice. A campaign run's Report row has the
same toggle, for the campaign's own report.

The row's last action is `Regenerate`, a secondary button with a
counter-clockwise arrow, on every job run whose `report_rerunnable` is true —
`Succeeded`, `Report failed` or `Postprocess failed` — and absent otherwise,
including while the report is `Generating` and for a run whose execution did
not complete.
It asks nothing first: a re-run only replaces a file the script will write
again. Pressed, it is busy (`Regenerating…`) until the engine answers, which is
at once; by then the report is due, and the row reads `Report is being
generated.` until the outcome lands (convention §7.3.2). A refusal is a
notice in the error voice; so is a report that then fails, as on the
automatic path. A campaign run's own Report row has the same button once its
report has run, landed or failed — `report_rerunnable` on the campaign run —
and regenerates the campaign's report (convention §8.3).

Under the Report row, a run whose job has a `[mail]` script has a `Mail` row
(convention §7.8). A campaign run has the same row when the campaign has one
(convention §8.6). What it shows depends on the run's report:

- Until the run has a report, it is the run's mail switch. Off, it reads
  `Off`. On, it reads `Sent to <recipients> when the report lands`. While the
  mail account or the recipients are missing, a switch that is off cannot be
  turned on, and a line in the warning colour says what is missing, with a
  link to the page that sets it (§46).
- `Regenerate` turns the switch off (convention §7.8). On a run whose report
  script failed, the switch is then shown `Off`, and can be turned on again.
- Once the run has a report, the switch is gone. The row reads `Sent <time>
  to <recipients>` for the last mail that went out, or `Not sent`. A send
  that failed adds the reason, in the error voice.
- Where the run has a report that is not `Generating`, a `Send` button with
  a paper-plane icon follows, `Send again` once a mail has gone out. It
  sends the mail now. The row reads `Sending…` meanwhile, and a notice says
  `Mail sent.` or the reason it was not.

**A campaign run's `Regenerate` is a split button**, since its report can be
regenerated at two depths. The face is `Regenerate` as above: the campaign's
own report, over the members' reports as they are, with nothing asked first.
A chevron joined to its right opens a menu naming both depths, each with a
line under it saying what it does:

```text
[↺ Regenerate|▾]
               ┌──────────────────────────────────────┐
               │ Campaign only                        │
               │   Re-run the campaign's report on    │
               │   the members' reports as they are   │
               │ Member reports, then campaign…       │
               │   Re-run all 24 member reports       │
               │   first, then the campaign's         │
               └──────────────────────────────────────┘
```

`Campaign only` is the face's own action. `Member reports, then campaign…`
re-runs every member's report and then the campaign's (convention §8.3); it
touches every run of the fan-out, so it asks first (§16.5). The split button
is there whenever either depth is on offer (`report_rerunnable`,
`members_rerunnable`): a campaign with no report of its own because a
member's report failed offers only the second, its face disabled with a
tooltip saying the members' reports come first. Each item that cannot be
taken is disabled, its second line giving the reason in place of what it
does: a locked member report names the member run, since the whole asking is
refused for it. The campaign's own lock disables the face and both items, as
for a job run. From the asking until the campaign's report lands, the row
reads `Regenerating member reports: N of M done.` while the members report,
then `Report is being generated.`, with no button. A refusal is a notice in
the error voice; a member's report that fails stops it there, with a notice
naming the member, and the campaign's report is left as it was.

When a member's job has a `[postprocess]` script, the menu has a third
item, `Member postprocessing and reports, then campaign…` (convention §8.3).
Its second line counts the members that have a postprocess when not all
have one. It asks first (§16.5). A campaign of which no member has a
postprocess shows the two items above and nothing else. When a member has a
postprocess and no data, `Member reports, then campaign…` is disabled, and
its second line names the member run and the third item.

Job runs and a campaign's calls keep the plain `Regenerate` when their job
has no `[postprocess]` script: their reports have no members.

**A run of a job with a `[postprocess]` script** (convention §7.9) has two
additions.

A `Data` row precedes the Report row:

```text
Data      Written 2026-12-12 10:15 · 3 items   [📂 Open]
          Postprocess failed 2026-12-12 11:40: <output>
```

- The first line gives when the data were written and the number of entries
  in the data directory. It reads `No data yet.` before the first
  postprocess ends and `No data.` after a postprocess that left none.
- `Open`, with an open-folder icon, opens the data directory in the system
  file manager. The app does not show or copy the data.
- While the postprocess runs, the row shows a spinner and
  `Postprocess is running.` before the first line. The Report row reads
  `Postprocess is running. The report follows it.`
- After a failed postprocess, a second line in the error colour gives the
  time and the script output. The first line still describes the data of the
  last successful postprocess. When the output is also the run's error, the
  second line gives only the time.

`Regenerate` is a split button, as on a campaign run:

```text
[↺ Regenerate|▾]
               ┌──────────────────────────────────────┐
               │ Report only                          │
               │   Run the report script again on     │
               │   the data the run has               │
               │ Postprocess and report               │
               │   Run the postprocess again, then    │
               │   the report on its new data         │
               └──────────────────────────────────────┘
```

`Report only` is the face's own action, and the default. It never starts
the postprocess. On a run that has no data, the face and that item are
disabled, and the reason names the second item. `Postprocess and report`
asks nothing first. The lock disables the face and both items. Neither
button shows while the postprocess or the report is in progress.

A run whose execution did not complete has no report (convention §7.3.1).
Its Report row gives the reason and has no `Regenerate`. This applies to a
run that reads `Failed`, `Cancelled`, `Launch failed` or `Deploy failed`.
A run that reads `Postprocess failed` or `Report failed` with no report on
disk also gives the reason, and it keeps `Regenerate`.

| Status | Report row |
|---|---|
| `Deploy failed` | `No report: the deploy failed.` |
| `Launch failed` | `No report: the launch failed.` |
| `Failed` | `No report: the execution failed.` |
| `Cancelled` | `No report: the run was cancelled.` |
| `Postprocess failed` | `No report: the postprocess failed.` |
| `Report failed` | `No report: the report script failed.` |
| `Member missing`, a campaign run only | `No report: a member run is missing.` |

`Report is missing.` is only for a run that is due a report and has no
file on disk, such as a `Succeeded` run whose report file was deleted. A
campaign run's Report row uses the same sentences (§18).

When a script cocoa ran failed, the status pill names the
step, and the `Error` row shows the captured output (§10.2). For a `Failed`
run, the `Error` row shows the reason that the poll script gave.
