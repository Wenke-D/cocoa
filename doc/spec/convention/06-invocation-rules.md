# 6. Invocation rules

Every script cocoa invokes:

- runs with **cwd = the entity folder**, so relative paths in the manifest and
  inside the script resolve against it;
- receives arguments as `--name value` pairs only, never positionally — a
  list is the pair repeated, `--tags a --tags b`, one per item. A script
  parses every parameter the same way, and a loop that reads pairs never
  slips;
- receives user-supplied values as **separate argv elements**;
- receives **only** the arguments this convention specifies plus the declared
  params — cocoa never passes anything ad-hoc. Wanting to pass something else
  means editing the manifest first;
- inherits cocoa's own environment, with one exception: cocoa sets
  `COCOA_TARGET_CLUSTER` for a job script and removes it for every other
  script (§6.2);
- has stdout and stderr captured. `visualize` runs independently with
  its own output handling (§7.7).

**`--run` is passed only where it is needed**: to `launch` (so a script can tag
its submission) and to both `report` scripts (the report filename is the run
id), which also get `--attachment-dir`, the directory their attachments go
in (§7.3), and to `visualize`, which gets `--report-dir` and
`--attachment-dir` beside it (§7.7), and to `mail`, which gets what its `report` got
with `--report-dir` and `--out` (§7.8). `postprocess` gets `--run`,
`--submission` and `--data-dir` (§7.9). In a job that declares `[postprocess]`,
`report`, `mail` and `visualize` also get `--data-dir`. Each `poll` or
`cancel` invocation receives one submission id. `plan` gets the campaign
parameters. `check` and `deploy` get no arguments from cocoa (§7.5). They
read the target cluster from the environment, as every job script can
(§6.2).

**Exit codes.** A non-zero exit or timeout signals a script failure.
The effect depends on the operation (§7–§10). A timeout can occur after
an external action has taken effect. An exit of 0 still requires the
expected output.

**Control lines.** cocoa reads every stdout line beginning with `COCOA_RETURN: `
and ignores all other output, so scripts may log freely. How many such lines
are expected depends on the script:

| Script | `COCOA_RETURN:` lines | Payload |
|---|---|---|
| `check` | exactly one | `CURRENT`, `STALE [reason]`, or `CONFLICT [reason]` |
| `deploy` | none | — |
| `launch` | one or more (last wins) | the submission id |
| `poll` | exactly one | `<STATUS> [reason]`, or `UNREACHABLE <reason>` |
| `plan` | one or more | one JSON instance object |
| `postprocess` | none | — |
| `report` | none | — |
| `cancel` | none | — |
| `visualize` | none (not read) | — |
| `mail` | none | — |

**Timeouts** (defaults, tunable later): check, launch, poll and cancel 60 s;
plan 120 s; deploy and report 600 s; mail 60 s; postprocess 3600 s, or the
`timeout` its manifest table gives (§7.9). `visualize` has none: it is a viewer, and a person closes it (§7.7).

## 6.1 Template rendering

Before launching, cocoa renders `[render].template` with the render params. The
result is written into `runs/<run_id>/`, named after the template with a
trailing `.tmpl` removed (`job.sbatch.tmpl` → `job.sbatch`, `job.kkk.tmpl` →
`job.kkk`).

The template's variables and `[render].params` must match **exactly**. An
undefined variable is an error, not an empty string; a declared param the
template never uses is equally an error. Both directions are checked when the
manifest loads, so a mismatch is visible before anyone tries to start anything.

**`run_id` is not available in a template**, and neither is any other
cocoa-supplied value: a template sees exactly its declared params, and nothing
else. Referencing `run_id` is an undeclared variable like any other and fails
the manifest.

A run has no need to name itself. `launch` returns a submission id (§7.1), and
that is the identifier the scheduler and cocoa both use for the run from then
on — so the template, which is rendered before any submission exists, never has
to carry an identity.

```
#SBATCH --nodes={{ size }}
./solver --backend {{ backend }}
```

**A template is a single self-contained file.** `{% include %}`,
`{% extends %}` and `{% import %}` are rejected. They would pull in variables
from outside the file, which the exact-match check cannot see through — the
guarantee above would quietly stop being true. Loops, conditionals, filters and
`{% set %}` are all fine: they introduce nothing from outside.

Two other consequences of checking statically, both intentional:

- **Control flow is not considered.** A variable used only inside a branch that
  never executes still counts as used. The manifest describes the template's
  interface, not one render path.
- **The check is repeated at render time.** An undefined variable aborts the
  launch before anything is submitted, so even a template edited between one
  refresh and the next can never produce a half-rendered submission.

## 6.2 The target cluster

A job script learns the target cluster (§2.3) from one environment variable,
`COCOA_TARGET_CLUSTER`. The command lines stay as this section specifies: no
script gets the target cluster as an argument, and `check` and `deploy` still
get no arguments.

| Script | `COCOA_TARGET_CLUSTER` |
|---|---|
| `check`, `deploy` | The target cluster of the start being checked, or of the runs waiting for the deployment (§7.5, §7.6) |
| `launch`, also after a deployment | The run's `target_cluster` |
| `poll`, `cancel`, `postprocess`, `report`, `mail`, `visualize` | The run's `target_cluster`, also for a regeneration or a mail sent by hand |
| `plan`, and a campaign's `report`, `mail` and `visualize` | Not set |

cocoa sets the variable in the environment of each child process only. Its
own environment, and that of every other script, stay unchanged. A value that
cocoa itself inherited never reaches a script: a campaign script runs without
the variable even when cocoa was started with it set. A campaign has no target
cluster (§3). Its report reads the target cluster of each member in
`members.json` (§8.3).

A script gets the value recorded in the run. cocoa does not check it against
the current list of the manifest again, so a run whose name was removed from
the list still gets that name.

A record written before target clusters existed has no `target_cluster`.
cocoa does not guess one and does not add one. Scripts for that run receive no
target variable. A script that needs it fails as any script fails: a
failed poll leaves the run `UNREACHABLE` (§10), and a failed report ends in
`REPORT_FAILED` (§7.3).
