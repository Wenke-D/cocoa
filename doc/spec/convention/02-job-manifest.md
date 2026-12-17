# 2. `cocoa.toml` — a job

A **job** is an independently launchable experiment. An accepted start creates
one run. Deployment or launch can fail before a submission id arrives.

```toml
kind        = "job"
name        = "solver-gpu"          # unique in the workspace
description = "GPU solver sweep"    # optional
target_clusters = ["alpha", "beta"] # required; each start picks one, §2.3

[render]
template    = "job.sbatch.tmpl"     # rendered by cocoa, see §6

[[render.params]]                   # ALL required; must match the template exactly
name        = "size"
type        = "string"
description = "Nodes to request"

[[render.params]]
name        = "backend"
type        = "enum"
values      = ["cuda", "hip"]
description = "Which backend the solver is built against"

[launch]
command     = "./launch.sh"         # gets --script and --run

[[launch.params]]                   # ALL required; passed as --mesh v --profile v
name        = "mesh"
type        = "string"
description = "Mesh resolution, cells per side"

[[launch.params]]
name        = "profile"
type        = "enum"
values      = ["true", "false"]
description = "Run under nsys"

[poll]
command     = "./poll.py"           # gets --submission

[postprocess]                       # optional
command     = "./postprocess.py"    # gets --run, --submission and --data-dir
timeout     = 7200                  # optional; seconds, default 3600

[report]
command     = "./report.py"         # gets --run, --submission and --attachment-dir

[cancel]
command     = "./cancel.sh"         # gets --submission

[check]
command     = "./check.sh"          # gets nothing; asked before every start

[deploy]
command     = "./deploy.sh"         # gets nothing; run when check says STALE

[visualize]                         # optional
command     = "./visualize.py"      # gets --run, --report-dir and --attachment-dir; by hand

[mail]                              # optional
command     = "./mail.py"           # as report, with --report-dir and --out
```

All six scripts are **required**; `postprocess` (§7.9), `visualize` (§7.7) and `mail` (§7.8) are the three that are not. A run whose status can never update is a
dead end in a monitoring tool, and a run that cannot be stopped is worse. A
start that cannot ask whether what it runs is in place may launch against a
half-copied executable, which is worse than either (§7.5).

A job that declares `[postprocess]` gets `--data-dir` on its `report`, `mail` and
`visualize` too. A job that does not declare it gets the arguments it always got.

*Consequence worth stating plainly: a folder with no way to cancel its work
does not load, and cannot start. Such a folder needs a `cancel` script even if all
it does is exit 0 — and a folder with nothing to deploy needs a `check` that
always answers `CURRENT` and a `deploy` that exits 0.*

Either `params` list may be empty (`params = []`).

`command` values are split with shell-style word rules, so a prefix with
arguments is fine (`command = "python3 tools/report.py --strict"`). The split
is **lexical only** — no shell runs, nothing expands, and the result is an argv
list.

## 2.1 The two parameter sets

`[render].params` and `[launch].params` are independent and both required:

- **render params** are substituted into the template. They shape the artifact.
- **launch params** are passed to the launch script as `--name value`. They
  shape the submission.

**A name may not appear in both lists.** A manifest that declares one in both
fails to load, so that every field in the start form has exactly one meaning.

The start form shows both sets together as one list of fields, in declaration
order; the record stores them as two maps (§7.1).

**Every declared param must be given a value at start.** A value that is empty
or only whitespace is not a value: cocoa refuses the start, whether it came from
the start form or from a campaign plan dispatching a member.

## 2.2 A parameter's shape

Each `[[…params]]` entry declares one parameter:

```toml
[[launch.params]]
name        = "backends"            # required; unique within the job
type        = "enum"                # required: "string" or "enum"
values      = ["cuda", "hip"]       # enum only, and required there
list        = true                  # optional; string and enum only
description = "Backends to build, one build each"   # required
```

To cocoa a value is a string with a **shape**, and the shape is what it can
check and what the form can ask for. There are four:

| `type`   | `list`  | A value is…                                  |
|----------|---------|----------------------------------------------|
| `string` | —       | one non-blank string                         |
| `enum`   | —       | one of `values`, exactly (case matters)      |
| `string` | `true`  | one or more non-blank strings, none repeated |
| `enum`   | `true`  | one or more of `values`, none repeated       |

A list is never empty: "no value" is not a value, for a list as for a string.
A parameter that may legitimately be absent declares an enum with a value that
says so.

There is no boolean type. A yes/no parameter is an enum of two values —
`["true", "false"]`, or whatever words fit — and its value is the word, a
string like any other. One consequence is worth stating: in a template such a
value is a **string**, and a non-empty string is always truthy, so a branch
tests the word — `{% if profile == "true" %}` — never the bare name.

`description` is required. The form shows it under the field, and a field
without one can only be guessed at — which is the thing the form exists to
prevent.

Where a value goes, its shape goes with it. In JSON — the record (§7.1), a
plan's instances (§8.1), an agent's request — a `string` or `enum` value is a
JSON string and a `list` a JSON array of strings; nothing else is a value, and
nothing is coerced: a JSON boolean is refused, and `"a,b"` is not a list. On a
script's command line every value is `--name value` pairs (§6). In a template
a list is an array (§6.1).

A manifest written for the form before 2026-08-23 — `params = ["mesh", "gpu"]`,
names alone — does not load; the error says what replaced it.

## 2.3 Target clusters

`target_clusters` names the clusters that a run of the job can go to. It is a
top-level key, required in every job manifest: a non-empty array of non-blank
strings, none repeated. A name cannot contain NUL because scripts
receive it in the process environment. A campaign has no such key (§3).

Each start of the job selects exactly one of these names, separately from the
parameters. The run records it as `target_cluster` (§7.1), and every script of
the run receives it as `COCOA_TARGET_CLUSTER` (§6.2). cocoa refuses a start
that names no target cluster, or a name that the list does not hold exactly.

To cocoa a target cluster is a name and nothing more. The scripts decide what
a name means: a scheduler, a login host, a process on the workstation. cocoa
gives no name a special meaning — `local` is a name like any other — reads no
SSH configuration and keeps no workspace setting for it. It never picks a name
that the start did not give, and never sends a run to another cluster when its
own is unavailable.

The list governs new starts only. A name removed from it can no longer be
selected, but a run that recorded it keeps it: every later script of that run,
including after a restart of cocoa, gets the recorded name.

A job manifest written before target clusters existed has no
`target_clusters`, so it does not load (§4). The error names the missing key.
Adding the key repairs the job in place, its history intact.
