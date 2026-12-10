# Writing a job or a campaign

This is the guide for authoring an experiment folder — everything needed to
build one that cocoa can find, start, watch and report, with nothing else
required reading. The normative contract, with every edge case and the
reasoning behind it, is [the convention](../spec/convention/README.md); section references
below (§) point into it. Where this guide and that document disagree, that
document wins.

cocoa manages two kinds of experiment:

- A **job** is an independently launchable experiment. One start = one run =
  one submission to whatever runs it (a cluster, a queue, a local process).
- A **campaign** is a fan-out launcher: its plan turns the campaign's parameters
  into instances of jobs *that are in the same open folder*. A campaign never
  defines, contains, or owns jobs.

An experiment is a folder. You open a directory in cocoa, and cocoa finds every
folder with a `cocoa.toml` in it, up to two levels below that directory (§5.1).
It invokes the scripts that the manifest declares. It stores its own
records inside the folder — copy the folder and the history comes along.

## 1. The folder

```
<entity folder>/
  cocoa.toml              # the manifest: the interface to cocoa
  job.sbatch.tmpl        # jobs: the template (the middle name is yours)
  check.sh  deploy.sh  launch.sh  poll.py  report.py  cancel.sh
  mail.py                # optional: the mail that carries a report
  runs/                  # maintained by cocoa: this folder's history
    <run_id>/
      run.json           # record: arguments, submission id, status history
      job.sbatch         # the rendered template (jobs)
      members.json       # the fan-out (campaigns)
      mail.txt           # the mail, when the folder has a mail script
      report/attachment/ # the report's attachments, when it brings any
  report/                # report output, at the folder root
    <run_id>.txt         # the quick answer   } at least one,
    <run_id>.html        # the long read      } or both (§11)
```

cocoa creates and maintains only `runs/` and `report/` (§12); it never edits a
script, a template, or a report. cocoa reads `cocoa.toml` again on
every refresh, so an edit takes effect within a few seconds. So does a new
experiment folder. cocoa does not look for more experiments inside an
experiment folder.

**Scripts must be runnable without guessing.** Either the file is executable
and carries a shebang (`command = "./poll.py"`), or the manifest names the
interpreter (`command = "python3 poll.py"`). There is no
extension-to-executor table and no shell: `command` is split into an argv
list lexically, nothing expands.

## 2. A job's manifest

```toml
kind        = "job"
name        = "solver-gpu"          # platform-wide unique
description = "GPU solver sweep"    # optional, shown on the overview page

[check]
command     = "./check.sh"

[deploy]
command     = "./deploy.sh"

[render]
template    = "job.sbatch.tmpl"     # rendered by cocoa before launch

[[render.params]]
name        = "size"
type        = "string"
description = "Nodes to request"

[launch]
command     = "./launch.sh"

[[launch.params]]
name        = "gpu"
type        = "enum"
values      = ["0", "1"]
description = "Which GPU to pin to"

[poll]
command     = "./poll.py"

[cancel]
command     = "./cancel.sh"

[report]
command     = "./report.py"

[visualize]                         # optional
command     = "./visualize.py"

[mail]                              # optional
command     = "./mail.py"
```

All six scripts are **required**; `visualize` and `mail` are the two optional scripts. A run whose status can never update is a
dead end in a monitoring tool, and a run that cannot be stopped is worse — a
folder that truly has nothing to cancel still declares a `cancel` script,
even one that only exits 0. Likewise a folder with nothing to deploy declares
a `check` that always answers `CURRENT` and a `deploy` that exits 0.

A manifest either loads or it does not (§4). A broken one leaves the folder
visible in cocoa, carrying the error, until it is fixed in place.

## 3. Parameters

Parameters come in two sets with one meaning each: `[render].params` are
substituted into the template (they shape the artifact), `[launch].params`
are passed to the launch script (they shape the submission). A name may not
appear in both. Every declared parameter must be given a value at every
start — there are no defaults, no optional parameters, and no memory of what
was typed last time (§2.1).

Each parameter declares a **shape** (§2.2):

```toml
[[launch.params]]
name        = "backends"            # required; unique within the folder
type        = "enum"                # required: "string" or "enum"
values      = ["cuda", "hip"]       # enum only, and required there
list        = true                  # optional: the value is one or more
description = "Backends to build, one build each"   # required
```

| `type`   | `list`  | A value is…                                  |
|----------|---------|----------------------------------------------|
| `string` | —       | one non-blank string                         |
| `enum`   | —       | one of `values`, exactly (case matters)      |
| `string` | `true`  | one or more non-blank strings, none repeated |
| `enum`   | `true`  | one or more of `values`, none repeated       |

There is no boolean type: a yes/no parameter is an enum of two values —
`["true", "false"]`, or whatever words fit — and its value is the word. A
list is never empty; a parameter that may legitimately be absent declares an
enum with a value that says so. `description` is required: the start form
shows it under the field.

**How values reach a script**: always as `--name value` pairs, never
positionally, never bare. A list repeats the pair — `--tags a --tags b` — so
an argv loop that reads pairs never slips. In JSON (records, plan instances,
agent requests) a value is a string or an array of strings; booleans,
numbers and nulls are refused, never coerced.

## 4. The template

`[render].template` is a single self-contained [nunjucks](https://mozilla.github.io/nunjucks/)
file, rendered into `runs/<run_id>/` with the render params before launch:

```
#SBATCH --nodes={{ size }}
{% for b in backends %}--{{ b }} {% endfor %}
{% if profile == "true" %}--profile{% endif %}
```

Rules that are checked when the manifest loads (§6.1):

- The template's variables and `[render].params` must match **exactly** —
  an undefined variable is an error, and a declared param the template never
  uses is equally an error.
- `{% include %}`, `{% extends %}` and `{% import %}` are rejected; loops,
  conditionals, filters and `{% set %}` are fine.
- `run_id` is not available, nor any other cocoa-supplied value. A run has no
  need to name itself: launch returns the submission id, and that is the
  identity from then on.

A list value is an array in the template; a yes/no enum's value is a
**string**, and a non-empty string is always truthy — so branch on the word,
`{% if profile == "true" %}`, never the bare name.

## 5. The job scripts

Every script runs with **cwd = the folder**, gets only what this contract
names, has stdout/stderr captured, and can be killed from the UI. Exit 0
means the script did its job; non-zero (or a timeout) is a script failure,
reported with the captured output — it never marks a run finished. Lines
beginning with `COCOA_RETURN: ` are the answer; everything else is free
logging (§6).

**`check`** — `./check.sh`, no arguments, before **every** start (§7.5). Is
what the runs use — the executable, its configuration, any auxiliary material
— in place where they expect it? One line:

```
COCOA_RETURN: CURRENT
COCOA_RETURN: STALE The config file solver.cfg has changed since the last deploy.
COCOA_RETURN: CONFLICT The solver binary is in use by run 38.
```

Write the reason after `STALE` or `CONFLICT` as **one full sentence saying
why**, for a person who reads it on its own: the run page shows it as the *why*
of the run's deploy, and a refused start quotes it. `Nothing has been deployed
yet.` reads well there; `nothing deployed yet`, next to `Deployed 10:32`, reads
as if the deploy did nothing.

`CURRENT` launches at once. `STALE` means it must be put in place and nothing
running is harmed by that — say, a new config file: cocoa runs `deploy`, then
launches. `CONFLICT` means it must be put in place but doing it now would race
with work in progress — say, replacing a binary that a running run is
executing: the start is refused with the reason, and nothing is recorded.
Which change is which is your script's call; read `runs/*/run.json` to see
what is still active. A check that fails, prints no line, or a word other than
these three refuses the start too.

cocoa checks one job for one start at a time, so a second start waits for the
first one's deploy and then checks again — two deploys never overlap. A campaign
checks each job it calls once, before dispatching anything, and any refusal
refuses the whole campaign.

**`deploy`** — `./deploy.sh`, no arguments, when the check said `STALE`
(§7.6). Builds and copies whatever the check found stale to where the runs
expect it, and exits 0 when it is done; it prints nothing to cocoa. The run
shows `DEPLOYING` meanwhile, and launches once the deploy exits 0. A deploy
that fails moves every run waiting on it to `ERROR` with its output — none of
them was submitted.

Two habits make the pair work well:

- **A check remembers what was deployed.** It runs before every start, so it
  must be quick and must not deploy anything itself. Have `deploy` leave a
  record of what it put in place — a hash of the inputs, an image tag, a
  commit — and have `check` compare that record with what is there now.
  Without it, every start either redeploys or guesses.
- **Building stays out of the experiment.** The folder describes runs. What
  builds the executable or the image is its own project; `deploy` may call
  that project's build and then copy the result where the runs expect it, but
  the build itself does not live in the experiment.

**`launch`** — `./launch.sh --script runs/41/job.sbatch --run 41 --gpu 1`.
Submits however it likes and prints the identifier cocoa will track:

```
COCOA_RETURN: 5001
```

One token, no whitespace; the last such line wins. The submission id is
opaque to cocoa and is handed back to `poll`, `report` and `cancel` for the
rest of the run's life. Exit 0 without a return line is a failed launch:
nothing is recorded (§7.1).

**`poll`** — `./poll.py --submission 5001`, called per active run on a
timer. Prints one line:

```
COCOA_RETURN: RUNNING
COCOA_RETURN: FAILED node fell over
COCOA_RETURN: UNREACHABLE squeue timed out
```

The words cocoa accepts: `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`,
`CANCELLED`, and `UNREACHABLE` (§9). `COMPLETED` means the work finished and
the report has not been taken yet — cocoa then runs `report` by itself. So
does `FAILED`; only `CANCELLED` ends a run without one.
`FAILED` and `UNREACHABLE` may carry a reason after the word. `UNREACHABLE`
is for "I cannot see the cluster right now": cocoa keeps polling, shows the
last known status, and the next good answer replaces it (§10).

**`report`** — `./report.py --run 41 --submission 5001 --attachment-dir
runs/41/report/attachment`. Writes `report/41.txt`, `report/41.html`, or both,
and prints nothing to cocoa. Which to write is *Text, HTML, or both*, below. A
report script that exits 0 without producing either file is a failure.

Anything else the report brings — plots, CSV tables, a copy of the solver's
output directory — goes in the `--attachment-dir` directory, which cocoa
creates empty before every run of the script and removes again if nothing
was put there. The run's page then has an `Attachments` button that opens it
in the file manager. Attaching is optional; a script that ignores the
argument still works.

It runs when the poll says `COMPLETED` **and** when it says `FAILED`, with the
same arguments; `COCOA_RUN_STATUS` in its environment says which (§7.3).
A failed run is where a report earns its keep — which stage broke, the
residuals, the tail of the solver log — so write for it (*What a report should
say*, below, has a shape that works):

```python
if os.environ.get("COCOA_RUN_STATUS") == "FAILED":
    ...  # say where it broke
```

A script that ignores the variable still works; it just reports a failed run
as it would a finished one. Whatever the report does, a `FAILED` run stays
`FAILED`: a report that fails there is recorded beside the run and shown as
the report's error, never as cocoa's `ERROR` (§7.3.1). Re-running the report
by hand — `Regenerate` on the run's page, or the agent socket — runs the
script again and overwrites it, for a failed run as for a completed one: the
way to regenerate old reports after changing the script (§7.3.2). For a
whole sweep, a campaign run's `Regenerate` menu has `Members, then
campaign…`, which re-runs every member's report and then the campaign's
(§8.3).

**`cancel`** — `./cancel.sh --submission 5001`. Tells the scheduler to stop
the run; the next poll reports what actually happened. Cancel requests the
stop, poll confirms it.

**`visualize`** (optional) — `./visualize.py --run 41 --report-dir report
--attachment-dir runs/41/report/attachment`. Opens a viewer on a reported
run: a plotting window, ParaView on the attachments, the HTML report in a
browser. cocoa never runs it by itself; the run's page gets a `Visualize`
button once the run has a report, and pressing it starts the script and lets
it go — no timeout, nothing recorded, and closing cocoa leaves the viewer
open (§7.7). Print freely; only a non-zero exit is shown, as an error with
the end of the output. The attachment directory is absent when the report
attached nothing, so check before reading it.

**`mail`** (optional) — `./mail.py --run 41 --submission 5001 --report-dir
report --attachment-dir runs/41/report/attachment --out runs/41/mail.txt`.
Writes the mail that carries the run's report, into the file `--out` names
(§7.8):

```
Subject: solver-gpu run 41: PASS, residual 2.1e-07

Mesh fine, 256 nodes, 14 minutes.
Every stage passed.
```

The first line is `Subject: ` and the subject, the second line is empty, and
the rest is the body. The body is plain text only. Read the report from
`--report-dir` (`<run>.txt`, `<run>.html`, or both) and say what a person
needs without opening cocoa: the verdict in the subject, the numbers in the
body. `COCOA_RUN_STATUS` is `FAILED` for a failed run, as for `report`.

A folder with this script gets a `Mail the report` switch on its launch page
and a `Mail` row on each run's page. With the switch on, cocoa sends the mail
once, when the run finishes and reports without help. A run with no report
has no mail, and a `Regenerate` turns the switch off: the person who asked
is there to read the report. From then on a person sends the mail from the
run's page. The script does not choose
the recipients or the sender: the person sets the Resend account in cocoa's
Settings, and the recipients in the experiment's settings, and neither is
stored in the folder.

## 6. A campaign's manifest and scripts

```toml
kind        = "campaign"
name        = "nightly-benchmark"
description = "Mesh sweep across the GPU solver"

[plan]
command     = "./plan.sh"

[[plan.params]]
name        = "mesh"
type        = "enum"
values      = ["coarse", "fine"]
description = "Which mesh family to sweep"

[report]
command     = "./report.py"
```

A campaign has no template, no launch, no poll, no cancel, no check and no
deploy of its own: it launches through its member jobs — each checked, and
deployed if stale, as at a job's own start — its status is derived from
theirs, and it is cancelled by cancelling them (§3, §7.5, §9.1).

**`plan`** — `./plan.sh --mesh fine`. Prints one JSON object per instance to
launch:

```
COCOA_RETURN: {"job": "solver-gpu", "params": {"size": "256", "gpu": "0", "backends": ["cuda"]}}
COCOA_RETURN: {"job": "solver-gpu", "params": {"size": "512", "gpu": "1", "backends": ["cuda", "hip"]}}
```

`job` names a job in the same open folder (§5.2); `params` supplies exactly that job's
parameters — render and launch together, no extras, none missing, each value
of its declared shape (string, or array of strings for a list). Every
instance is validated before anything is submitted, and every fault is named
at once (§8.1). A plan that produces no instances fails the start. `plan`
takes no run id, which is what lets it double as the dry run cocoa shows
before dispatching.

**`report`** — `./report.py --run 7 --members runs/7/members.json
--attachment-dir runs/7/report/attachment`. The members file lists every
dispatched run — its job, arguments, submission id, where that job's report
landed, and its attachment directory when it has one — so the campaign's
report can aggregate them. A member's `report` is its `.txt`, or its `.html`
when that is all it wrote, so check the extension before parsing it. Output
rules are the job report's: `report/7.txt`, `report/7.html`, or both;
attachments optional.

**`mail`** (optional) — as a job's, with `--members runs/7/members.json` in
place of `--submission`, for the campaign's own report (§8.6). The member
runs are not mailed by the campaign's switch.

**`visualize`** (optional) — as a job's, with `--run 7`, once the campaign's
report has landed. `runs/7/members.json` is still there to find every
member's report and attachments.

## 7. What to count on, and what not to

- Values arrive exactly as given — separate argv elements, no shell, no
  expansion, no re-quoting.
- Scripts inherit the environment cocoa was started with. cocoa adds one
  variable, `COCOA_RUN_STATUS` (`COMPLETED` or `FAILED`), and only for a
  job's `report` (§6).
- Records in `runs/` are readable JSON and safe to read from scripts; they
  are written atomically. Never write them.
- Timeouts (defaults): check, launch, poll, cancel 60 s; plan 120 s; deploy,
  report 600 s; mail 60 s; visualize none — a person closes it.
- A run cocoa deletes takes `runs/<id>/` (its attachments included) and
  `report/<id>.*` with it — for a
  campaign run, its dispatched runs too (§12.1); run ids otherwise never repeat.
- Nothing else in the folder is cocoa's business: keep source, data and
  scratch wherever suits the scripts.

## 8. What a report should say

A report is not the run's log. It answers what the experiment was run for,
and it carries enough to understand a failure without logging into the
machine the run ran on. What counts as the answer depends on the purpose,
and a purpose can change: when an experiment is reused for something else,
its report changes with it.

### Text, HTML, or both

A report is `report/<run_id>.txt`, `report/<run_id>.html`, or both, and cocoa
shows each for the reading it is meant for (convention §11.1):

- **Text is for a quick, short result.** cocoa shows it on the run's page as
  it is, with nothing to open; past a dozen lines or so it scrolls inside its
  box. Write it for a glance: the verdict and the number it rests on.
- **HTML is for the long analysis** — tables, plots, the diagnosis, anything
  that is read sitting down. The run's page has an `Open` button that shows
  it in the app.
- **Both**, and the text says whether the run passed its checks — `PASS`,
  `FAIL`, and the line that decides it — while the HTML carries the reading
  behind that.

Text alone suits an experiment whose whole answer fits in a few lines; HTML
alone, one that has nothing to say at a glance.

### A shape that works

A shape that serves most purposes, top to bottom — the verdict in the text,
the rest in the HTML when there is an HTML:

1. **Verdict** — the first line: the answer, and the number it rests on.
2. **What ran** — the run and its submission id; where it ran and on what
   resources; when; and the version of everything that ran — the executable,
   its build, the image.
3. **Checklist** — each stage of the run, `ok` or `FAIL`, with the detail
   that says so.
4. **Diagnosis** — only when something failed: what broke, the end of that
   stage's log, the error lines, the scheduler's own output with its noise
   removed. `COCOA_RUN_STATUS=FAILED` (§7.3.1) is when this matters most.
5. **Warnings** — each once, with a count.

Each experiment owns its report script, which decides the verdict and what
to show. Two experiments with the same purpose may start from a copy of one
script and are free to diverge. What they share — how to reach the cluster,
how to read what a run left behind — lives in one shared folder beside them,
and that shared code reads; it never decides what a report says.

A campaign's report is one table that answers the campaign's question. It
reads its members' reports (`members.json` lists where they are, §8.3) and
never goes back to the cluster.

## 9. Keeping a library of experiments

- One folder with a `cocoa.toml` is one experiment. Its `description` says
  what it is for, and its report answers that.
- Keep an index of the folders — a table in the library's README — and add a
  row with each new experiment.
- An experiment folder is self-contained: its manifest, its template, its
  report script (a campaign: its plan and its report script). Code several
  experiments share sits in one place beside them.
- `runs/` and `report/` belong to cocoa. Read them; never edit them by hand.

