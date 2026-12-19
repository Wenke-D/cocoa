# Writing a job or a campaign

This guide covers the files that define an experiment. The same requirements
apply whether the **Human** or the **Agent** writes them. The Human decides
what the experiment should test.

| Task | Sections |
|---|---|
| Decide whether to create a job or campaign | [Scope and reuse](#choosing-the-scope) |
| Define a job | [Folder](#1-the-folder), [manifest](#2-a-jobs-manifest), [parameters](#3-parameters), [template](#4-the-template) and [scripts](#5-the-job-scripts) |
| Define a campaign | [Campaign manifest and scripts](#6-a-campaigns-manifest-and-scripts) |
| Check runtime behavior | [Environment, timeouts and records](#7-environment-timeouts-and-records) |
| Follow reporting and library conventions | [Report content](#8-what-a-report-should-say) and [library organization](#9-keeping-a-library-of-experiments) |

The scope guidelines, parameter choices and sections 8 and 9 describe
the Human's preferences. The [convention](../spec/convention/README.md)
defines the full contract and takes precedence if the documents differ.
References marked § point to that specification.

## Choosing the scope

The Agent keeps each job or campaign focused on one question. A library
can contain many small experiments. Separate folders let the Human retire
one line of work while keeping other experiments and their histories intact.

The Agent gives each experiment a specific `name` and writes a `description`
that states what the job measures or what the campaign compares. Although
the manifest format makes the description optional, the Agent supplies it
for every new experiment. Names such as `benchmark` or `test-v2` give the
Human too little information to distinguish experiments in the Explorer.

### When to reuse an experiment

| Situation | Preferred action |
|---|---|
| The question stays the same and existing parameters cover the requested values. | The Agent reuses the experiment. |
| The Human's reason for running it changes, but the same description still accurately describes the work. | The Agent keeps the existing definition. The Human can decide separately whether to clear old runs. |
| The new work changes the purpose or requires a materially different description. | The Agent creates a new job or campaign, even if much of the implementation is identical. |
| The change corrects a script, improves a report or clarifies wording without changing the question. | The Agent edits the existing definition. |

For example, if a job already accepts a mesh and the new mesh is a valid
choice for the same measurement, the Agent can reuse the job. If the mesh
is fixed and the Human switches to a different mesh, the Agent normally
creates a new job. Adding a mesh selector solely to combine the two cases
would widen the scope of the original job.

The Agent may copy the manifest, template and scripts into a new folder.
The new experiment starts with an empty history. The Agent leaves the
original folder intact and excludes `runs/` and `report/` from the copy.

### When to create a campaign

The Agent creates a campaign for a comparison across multiple runs. The
plan can call one job with different values or several different jobs.
The campaign description should identify the alternatives and the metric
that the aggregate report will compare. Unrelated requests can run as
separate jobs even when the Human wants them started together.

An existing job can serve multiple campaigns when its parameters and report
already support the comparison. If reuse requires a campaign-specific mode
or a different validation rule, the Agent prefers a separate job. The
Human may also need to retire the jobs independently. Removing a shared
job can break [historical campaign references](../spec/convention/09-status.md#92-members-that-cannot-be-resolved).

## 1. The folder

cocoa scans the workspace root and two directory levels below it for
`cocoa.toml`. Each manifest defines one experiment. The scan stops at that
folder, so jobs and campaigns must be in separate folders (§5.1).

```text
experiments/
  fine-mesh-solver-timing/
    cocoa.toml
    job.sbatch.tmpl
    check.sh  deploy.sh  launch.sh  poll.py  report.py  cancel.sh
    postprocess.py  visualize.py  mail.py       # optional
  fine-mesh-timing-256-vs-512-nodes/
    cocoa.toml
    plan.sh  report.py
    visualize.py  mail.py       # optional
```

cocoa detects new experiments and reloads manifests on refresh. If a
manifest fails validation, cocoa displays the error beside the folder.
Correcting the manifest preserves the run history.

Each `command` must specify an executable script with a shebang, such as
`./poll.py`, or an interpreter and script, such as `python3 poll.py`.
cocoa splits the command into arguments without shell expansion.

## 2. A job's manifest

A job requires a template and six scripts. The example below also declares
the optional `postprocess`, `visualize` and `mail` scripts. Experiment names must be
unique within a workspace.

```toml
kind        = "job"
name        = "fine-mesh-solver-timing"
description = "Measure solver wall time on the fine mesh at a given node count."
target_clusters = ["alpha", "beta"]

[check]
command     = "./check.sh"

[deploy]
command     = "./deploy.sh"

[render]
template    = "job.sbatch.tmpl"     # rendered by cocoa before launch

[[render.params]]
name        = "nodes"
type        = "string"
description = "Nodes to request"

[launch]
command     = "./launch.sh"
params      = []

[poll]
command     = "./poll.py"

[cancel]
command     = "./cancel.sh"

[postprocess]                       # optional
command     = "./postprocess.py"
timeout     = 7200                  # optional; seconds, default 3600

[report]
command     = "./report.py"

[visualize]                         # optional
command     = "./visualize.py"

[mail]                              # optional
command     = "./mail.py"
```

The `check`, `deploy` and `cancel` entries are required even when the job
has no work for them. If deployment is unnecessary, `check` returns
`CURRENT` and `deploy` exits with code 0. If there is nothing to cancel,
`cancel` can exit with code 0.

### Target clusters

`target_clusters` is required in every job manifest. It lists the names of
the clusters that a run of the job can go to: a non-empty array of
non-blank strings, none repeated (§2.3). A campaign manifest has no such
key.

Each job start selects exactly one of these names, separately from the
parameters. The run records it as `target_cluster`, and the name never
changes for that run. cocoa passes it to every script of the run in the
`COCOA_TARGET_CLUSTER` environment variable (§6.2). The scripts decide what
the name means, for example which login host or scheduler to use. cocoa
knows only the name: `local` has no special meaning, and cocoa reads no SSH
configuration and never chooses or replaces a target cluster.

A job with one target cluster lists one name, and the launch form selects
it. To add a cluster, add its name to the list and teach the scripts what it
means. Removing a name affects only new starts. Existing runs keep their
target cluster, and cocoa still polls, cancels and reports them with it.

A job manifest without `target_clusters` does not load. A manifest written
before target clusters existed must be repaired by adding the key. The run
history stays intact.

## 3. Parameters

**Authoring preference.** The Agent exposes only the high-level choices
that the Human or a campaign plan needs to vary for the current experiment.
Fixed settings stay in the configuration, template or script. Neither a job
nor a campaign needs a parameter solely for possible future reuse.

In the timing example, the job accepts a node count. The mesh, solver
settings and GPU assignment are fixed. The campaign in section 6 specifies
both node counts in its plan, so its launch form needs no parameters.

| Declaration | How cocoa uses the value |
|---|---|
| `[[render.params]]` | Substitutes the value into the job template. |
| `[[launch.params]]` | Passes the value to the job's launch script. |
| `[[plan.params]]` | Passes the value to the campaign's plan script. |

Each applicable section must declare `params`. An empty parameter list
uses `params = []` inside that section. A job cannot reuse a parameter name
across `render` and `launch`. Every declared parameter requires a value
at each start. There are no defaults (§2.1).

Each parameter requires a unique `name`, a `type` and a non-blank
`description`. The launch form displays the description below the field.
An enum also requires a non-empty list of distinct `values`. Other types
cannot declare `values`.

| Type | `list` | Accepted value |
|---|---|---|
| `string` | omitted or `false` | One non-blank string |
| `enum` | omitted or `false` | One of the declared strings, case-sensitive |
| `string` | `true` | One or more distinct non-blank strings |
| `enum` | `true` | One or more distinct entries from `values` |

A yes/no parameter uses an enum such as `["true", "false"]`. An enum can
also include a value such as `"none"` when the experiment allows that choice.

### List example

This separate example declares a list of launch options.

```toml
[[launch.params]]
name        = "backends"
type        = "enum"
values      = ["cuda", "hip"]
list        = true
description = "Backends to build, one build per backend"
```

The JSON value `["cuda", "hip"]` becomes `--backends cuda --backends hip`.
cocoa passes each name and value as separate arguments. Records, campaign
plans and Agent requests use JSON strings or arrays of strings. cocoa
rejects numbers, booleans and null values (§2.2).

## 4. The template

The job in section 2 uses this [Nunjucks](https://mozilla.github.io/nunjucks/)
template, saved as `job.sbatch.tmpl`.

```
#!/bin/sh
#SBATCH --nodes={{ nodes }}
./solver
```

For run 41, cocoa renders the file as `runs/41/job.sbatch` before launch.
The output filename keeps the template name with the final `.tmpl` removed.

- The template must use every declared render parameter. Any undeclared
  input causes validation to fail. cocoa supplies no implicit `run_id`.
- The template must be self-contained. cocoa rejects `include`, `extends`
  and imports. Loops, conditionals, filters and `set` are supported.
- A render list is an array. A template can iterate over a declared list
  with `{% for b in backends %}...{% endfor %}`.
- A yes/no enum is a string. For a render parameter named `profile`, the
  condition `{% if profile == "true" %}` tests its value explicitly.
  The string `"false"` is also truthy.

cocoa checks the template when loading the manifest and again before
rendering (§6.1).

## 5. The job scripts

cocoa runs each script in the experiment folder and appends the arguments
shown below to its manifest command. The sample commands illustrate the
calls cocoa makes. The Agent always invokes these operations through cocoa.

Only stdout lines starting with `COCOA_RETURN: ` supply return values.
Other output can contain diagnostics. Except for `visualize`, cocoa captures
stdout and stderr and checks the exit code and timeout. A successful script
must exit with code 0 and produce the required output (§6).

### `check`

cocoa runs `./check.sh` without arguments before every job start.
The script checks the executable, configuration and supporting files.
It must print exactly one return line (§7.5).

| Result | Condition | cocoa action |
|---|---|---|
| `CURRENT` | All required files are ready. | Start the launch script. |
| `STALE` | Deployment is necessary and safe for active runs. | Run `deploy` before launch. |
| `CONFLICT` | Deployment could disrupt active runs. | Reject the start without creating a run. |

Example responses for three different checks follow.

```
COCOA_RETURN: CURRENT
COCOA_RETURN: STALE solver.cfg has changed since the last deployment.
COCOA_RETURN: CONFLICT The solver binary is in use by run 38.
```

For `STALE` and `CONFLICT`, the reason should be a complete sentence.
cocoa displays it independently on the run page or in the rejection
message. For example, `Nothing has been deployed yet.` explains why an
initial deployment was necessary.

A failed check, an invalid result or the wrong number of return lines
prevents the start. Concurrent starts of the same job wait for the current
check or deployment to finish, then check again.

### `deploy`

After `STALE`, cocoa runs `./deploy.sh` without arguments. The script builds
or copies the required files and exits with code 0 when they are ready.
It requires no return line (§7.6).

Runs waiting for deployment have status `DEPLOYING`. A successful deployment
starts their launch scripts without another check. A failed deployment
moves all waiting runs to `DEPLOY_FAILED` before submission.

**Recommended practice**

- `deploy` records the deployed version separately for each target, such as an input hash, image tag
  or commit ID. `check` compares that record with the requested inputs.
- `check` should run quickly and must never deploy files. It can read
  `runs/*/run.json` to identify active runs before replacing a shared file.
- The software project maintains its own build process. `deploy` can invoke
  that build and copy the result to the execution environment.

### `launch`

```text
./launch.sh --script runs/41/job.sbatch --run 41
```

The launch script submits the rendered file and prints the submission ID
as a single token without whitespace (§7.1).

```
COCOA_RETURN: 5001
```

cocoa reads the last return line and passes the ID to `poll`, `report`
and `cancel`. In this example, `41` identifies the run within cocoa and
`5001` identifies the submission to the scheduler.

If the initial command cannot start, cocoa rejects the request and drops
the reserved record. Once cocoa accepts a start, a launch failure leaves
a `LAUNCH_FAILED` record. A timeout or invalid submission ID can occur even if
the scheduler accepted the work.

### `poll`

cocoa calls `./poll.py --submission 5001` periodically for each active run
with a submission ID. Each invocation prints exactly one
status line (§7.2). Examples from separate invocations follow.

```
COCOA_RETURN: RUNNING
COCOA_RETURN: FAILED The compute node failed.
COCOA_RETURN: UNREACHABLE The scheduler query timed out.
```

Valid statuses are `PENDING`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`
and `UNREACHABLE`. A reason should follow `FAILED` or `UNREACHABLE`.
If the scheduler is unavailable, the script returns `UNREACHABLE` and
exits with code 0. cocoa continues polling and displays the last known
status until a query succeeds (§10).

### `postprocess` (optional)

```text
./postprocess.py --run 41 --submission 5001 --data-dir runs/41/data.new.k3Xq9a
```

A job declares `postprocess` when its report needs data that are expensive
to produce, such as extracted fields, reduced tables or comparison results.
cocoa runs `postprocess` before the automatic report. A later change to the
report script then needs only **Regenerate** in its default mode, which runs
the report on the existing data (§7.9).

The script writes all its output into the directory in `--data-dir` and
needs no return line. That directory is a staging directory that cocoa
creates for each invocation, with a new name each time. After exit 0 with at least one entry, cocoa
makes it the run's data directory, `runs/41/data/`. After a failure or
timeout, cocoa discards it and keeps the data of the last successful
postprocess. The script must never write into `runs/41/data/` directly.

| Poll result | Postprocess behavior |
|---|---|
| `COMPLETED` | The run reads `POSTPROCESSING` during the postprocess. Success moves it to `REPORTING`, and cocoa runs the report. A failure ends the run in `POSTPROCESS_FAILED`, and cocoa skips the report. |
| `FAILED` or `CANCELLED` | cocoa runs no postprocess and no report. The run ends there (§9). |

The script thus always processes the output of a completed execution.

The default timeout is one hour. Set `timeout` in `[postprocess]`, in
seconds, when the processing takes longer.

The Agent writes the postprocess as follows:

- The postprocess program is in the experiment folder, under version
  control with the other scripts.
- The script copies the program to the execution host on each invocation.
  It does not depend on a copy from an earlier run.
- The program reduces the raw output on the execution host.
- The script downloads only the reduced files that the report needs. Raw
  solver output stays on the execution host.

When a job declares `postprocess`, cocoa adds `--data-dir runs/41/data` to
the arguments of `report`, `mail` and `visualize`. The report reads its
input there and does not query the execution host again.

### `report`

```text
./report.py --run 41 --submission 5001 --attachment-dir runs/41/report/attachment
```

With a `[postprocess]` table, the call also has `--data-dir runs/41/data`.

The script writes `report/41.txt`, `report/41.html` or both. It requires no
return line. The [report guidelines](#8-what-a-report-should-say) describe
the content of each format.

| Poll result | Report behavior |
|---|---|
| `COMPLETED` | cocoa sets `REPORTING` during generation. Success changes the status to `SUCCEEDED`. A report failure changes it to `REPORT_FAILED`. |
| `FAILED` or `CANCELLED` | cocoa runs no report. The run ends there (§7.3.1). |

The report script thus always describes a completed execution. For a failed
execution, the poll script gives the reason after `FAILED` (§7.2). That
reason is what the Human and the Agent read first, so it should name the
stage that failed.

The script can save plots, CSV files or solver output under
`--attachment-dir`. cocoa creates an empty directory before each invocation
and removes it if it remains empty. **Attachments** opens the directory
in the system file manager.

The Human can select **Regenerate** in the workbench. The Agent can
[request regeneration over the socket](agents.md#regenerate-or-lock-a-report).
For a job with `postprocess`, regeneration runs the report only, unless
the Human or Agent selects **Postprocess and report**.
After exit 0, cocoa checks that at least one report file exists. The script
should overwrite each format it produces because old files can remain
after regeneration (§11).

### `cancel`

`./cancel.sh --submission 5001` requests cancellation from the scheduler.
Exit 0 indicates that the request succeeded. A later poll establishes
whether the run was cancelled or finished before cancellation took effect.

### `visualize` (optional)

```text
./visualize.py --run 41 --report-dir report --attachment-dir runs/41/report/attachment
```

The Human selects **Visualize** on a run with a report to open an external
viewer. The viewer runs independently and can remain open after cocoa
closes. cocoa records no run event and displays the last part of the output
on a non-zero exit. The script must handle a missing attachment directory
when the report has no attachments (§7.7).

### `mail` (optional)

```text
./mail.py --run 41 --submission 5001 --report-dir report --attachment-dir runs/41/report/attachment --out runs/41/mail.txt
```

The script reads the report from `--report-dir` and writes the message to
`--out`. The first line must start with `Subject: `. A blank line separates
the subject from the plain-text body (§7.8).

```
Subject: fine-mesh-solver-timing run 41 completed in 14 minutes

256 nodes, wall time 840 s.
```

The subject should include the result and the body should include the key
measurements. The Human configures the Resend account in Settings
and the recipients in the experiment settings. Neither is stored in the
experiment folder.

When **Mail the report** is enabled, cocoa sends one message after successful
automatic report generation. Regeneration disables automatic email. The
[Agent guide](agents.md#send-a-report-by-email) describes the permissions
for sending email.

## 6. A campaign's manifest and scripts

A campaign requires `plan` and `report`. It can also declare `mail` and
`visualize`. Its member jobs provide the templates, deployment checks,
launch, polling and cancellation (§3).

```toml
kind        = "campaign"
name        = "fine-mesh-timing-256-vs-512-nodes"
description = "Compare solver wall time on the fine mesh at 256 and 512 nodes."

[plan]
command     = "./plan.sh"
params      = []

[report]
command     = "./report.py"
```

### `plan`

cocoa passes any declared campaign parameters to the plan script as
`--name value` pairs. The plan receives no run ID. In this fixed comparison,
cocoa calls `./plan.sh` without arguments. The script prints one JSON object
per call to the job from section 2.

```
COCOA_RETURN: {"job": "fine-mesh-solver-timing", "target_cluster": "alpha", "params": {"nodes": "256"}}
COCOA_RETURN: {"job": "fine-mesh-solver-timing", "target_cluster": "alpha", "params": {"nodes": "512"}}
```

Each `job` must name a job in the same workspace. Each `target_cluster`
must be one of that job’s declared names. The `params` object must
contain exactly that job's render and launch parameters, with the types
declared in its manifest (§8.1).

1. cocoa validates all calls and reports invalid calls together. An empty
   or invalid plan prevents dispatch.
2. cocoa checks each distinct pair of job and target cluster once. If any
   check fails or returns `CONFLICT`, cocoa rejects the whole campaign.
3. cocoa dispatches the calls without a separate confirmation. All calls
   to the same stale pair share one deployment. Deployments for one job
   run one at a time across targets. A failure during dispatch
   does not stop the other calls.

cocoa derives the campaign status from the current member runs and the
campaign report (§9.1). Cancelling the campaign requests cancellation
of eligible members.

### Include historical runs

Suppose the 256-node measurement is already available as run 42. The plan
can reuse it and launch only the 512-node measurement.

```
COCOA_RETURN: {"historical_run": {"job": "fine-mesh-solver-timing", "run_id": 42}}
COCOA_RETURN: {"job": "fine-mesh-solver-timing", "target_cluster": "alpha", "params": {"nodes": "512"}}
```

Use a job name from the same workspace and an integer run ID. The run must
have succeeded and its report must still exist. A member of another
campaign is eligible. A plan with only historical runs goes straight to
aggregation. A plan with no entries is invalid.

The report script reads the two groups from the same file. Each group
preserves the order in which the plan listed its runs.

```python
with open(args.members) as file:
    inputs = json.load(file)
current = inputs["members"]
historical = inputs.get("historical_runs", [])
for run in current + historical:
    print(run["params"]["nodes"], run["report"])
```

Both groups expose the same fields. Read historical outputs in place.
Regenerating the campaign uses the files then available from each source.
Lock a source report if it must remain unchanged (§7.3.3).

### Campaign `report`

```text
./report.py --run 7 --members runs/7/members.json --attachment-dir runs/7/report/attachment
```

cocoa generates the campaign report only when every call succeeds.
`members.json` lists each call's current run, job, target cluster, parameters, submission
ID and absolute paths to its report, attachments and postprocess data (§8.3).

The `report` field points to the text file when present and otherwise to
the HTML file. The script should check the extension before parsing.
`attachments` is null when the member has no attachments. `data` is null
when the member's job has no `postprocess` or the member has no data.
A campaign has no postprocess of its own.

The campaign script writes `report/7.txt`, `report/7.html` or both. It reads
member reports and attachments through `members.json` without querying
the cluster again. For a comparison, it [plots the member measurements
and saves the combined data](#8-what-a-report-should-say). The Human can
select **Member reports, then campaign…** from the **Regenerate** menu to
update the member reports before aggregation. **Member postprocessing and
reports, then campaign…** also runs the postprocess of each member that has
one.

### Optional campaign scripts

- `mail` receives `--members runs/7/members.json` in place of `--submission`.
  The campaign email setting applies only to its aggregate report (§8.6).
- `visualize` receives `--run`, `--report-dir` and `--attachment-dir` just
  like a job viewer. The viewer can read `runs/7/members.json` for member
  report and attachment paths (§8.4).

## 7. Environment, timeouts and records

Scripts inherit cocoa's environment except for `COCOA_TARGET_CLUSTER`.
cocoa sets it for each job script using the selected or recorded target.
It removes the variable for campaign scripts and for job runs that predate
target selection (§6.2).

| Scripts | Default timeout |
|---|---|
| `check`, `launch`, `poll`, `cancel`, `mail` | 60 seconds |
| `plan` | 120 seconds |
| `deploy`, `report` | 600 seconds |
| `postprocess` | 3600 seconds, or the `timeout` in its manifest table |
| `visualize` | No timeout |

### Files created during a run

```text
<experiment>/
  runs/<id>/
    run.json             # run record
    job.sbatch           # rendered job template in this example
    members.json         # campaign report inputs
    mail.txt             # message generated by the mail script
    report/attachment/   # optional report attachments
    data/                # postprocess data, when the job declares postprocess
  report/
    <id>.txt             # plain-text report
    <id>.html            # HTML report
```

cocoa writes records atomically. Scripts may read `run.json` but must never
modify it. The Agent treats `runs/` and `report/` as read-only. Postprocess,
report and mail scripts write their designated outputs when cocoa invokes them.

Run IDs start at zero within each experiment. Deleting a run removes its
run directory, attachments, postprocess data and both report formats. Deleting a campaign
run also removes its member runs and earlier attempts. Deleting the newest
run can free its ID for reuse (§12.1).

## 8. What a report should say

The Human opens a report to see the results of a known experiment. The
Agent presents measurements, metrics defined for the experiment and the
outcomes of predefined checks. Unless the Human explicitly requests
analysis, the Agent omits trend summaries, explanations, evaluations and
recommendations for further experiments.

### Report formats

The Agent normally chooses one format for each job or campaign. The
experiment's report script applies predefined validation criteria. A
successful execution can still fail a numerical check.

| What the Human needs to see | Format |
|---|---|
| A smoke run, a simple check or one standalone value | Plain text on the run page, for example `PASS  residual 2.1e-07 < tolerance 1e-06` |
| A comparison, trend, distribution or relationship between measurements | HTML with charts, available through **Open** |
| A check worth reading on the run page independently of the charts | Both, with the check in plain text and the charts in HTML |

A report is self-contained. The HTML embeds its charts and images in the
file and does not link to attachments, to postprocess data or to other files
of the run. **Save as…** copies only the report files, so a copy must be
complete without them.

### HTML layout

1. **Title.** The Agent sets both the document's `<title>` and a visible
   `<h1>` that identifies the experiment even when several reports are open.
   Include the metric and distinguishing conditions. A run ID or timestamp
   can distinguish repeated runs.
2. **Charts.** Place the main results immediately below the heading. Put
   parameters needed to read a chart in its title, axes or legend.
3. **Experiment parameters.** Include any remaining high-level parameters
   that distinguish the runs, if useful.
4. **Method.** If needed, briefly describe how the script obtained the
   displayed values, such as the number of repetitions, excluded warm-up
   runs or the baseline for speedup.
5. **Diagnostics.** Identify missing data, failed stages and relevant
   warnings when present. Group repeated warnings and give their counts.
   A report always describes a completed execution, because cocoa runs no
   report for a failed one (§7.3.1). When a stage of a completed execution
   failed, include the run and submission IDs and enough log excerpts to
   investigate locally.

Both formats omit fixed configuration lists and step-by-step execution
logs. The rendered submission script (for example, `runs/41/job.sbatch`)
and experiment logs retain the execution details.

### Chart design

- Use a white background, restrained colors and the available viewer width.
  Start with one or two charts per row. Give a complex chart a full row
  and allow vertical scrolling so labels and legends stay legible.
- Plot comparable series for one metric together. Separate different
  metrics and keep colors consistent for each series across charts.
  Label axes with quantities and units. Use comparable scales where useful.
- Use lines for ordered trends and bars for discrete comparisons. Choose
  linear or logarithmic axes to suit the data. Avoid dual axes, decorative
  effects and 3D bars.
- Make the main results readable on opening. Hover values, zoom and
  interactive legends are optional.

### Raw data attachments

Keep raw data tables out of HTML. The job's report script saves measurements
locally under `--attachment-dir`, retrieving them from the execution host
when necessary. For a campaign, the report script combines the local
member measurements and saves the data behind the charts in the campaign's
own attachment directory. The Human can open these files with **Attachments**
and reuse them in other tools.

Prefer CSV with descriptive column names, units and the parameters needed
to identify each observation. Preserve the original precision and, where
available, individual measurements behind averages or other aggregates.
Regeneration clears the attachment directory, so the script must recreate
these files on each invocation.

Attachments and postprocess data have different purposes. An attachment is
an output of the report script: each report invocation writes it again.
Postprocess data are the report's input: they stay in `runs/<id>/data/`.
**Save as…** copies neither. A report script of a job with `postprocess`
reads the reduced files from `--data-dir` and writes the tables behind its
charts under `--attachment-dir`.

For the campaign in section 6, the HTML heading could read **Fine-mesh solver
wall time at 256 and 512 nodes**. A bar chart compares wall time in seconds
at the two node counts. The script saves the measurements in
`timings.csv` with columns `nodes`, `run_id` and `wall_time_s`.

## 9. Keeping a library of experiments

- Each experiment folder contains its manifest, scripts and any job template.
  The `description` states the purpose and the report addresses it.
- The Human or Agent who adds an experiment also adds a row to the index
  in the library's README.
- Shared code belongs in a separate folder alongside the experiments.
- The [example library](../../examples/README.md) includes local jobs
  and a campaign for testing the interface.
