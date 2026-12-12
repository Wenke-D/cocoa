# cocoa

cocoa is a desktop workbench for running experiments and reviewing results.
A **Human** defines the experiment and decides which runs to perform.
An **Agent** can carry out those instructions. Both use the same experiment
definitions, see the same run history and read the same reports.

![The cocoa workbench](images/workbench-light.png)

## Experiments and runs

An **experiment** is a folder containing a `cocoa.toml` manifest and the
scripts it declares. A **workspace** is the folder open in a cocoa window.
It can contain two kinds of experiments.

| Kind | Purpose | Example |
|---|---|---|
| Job | Submit one unit of work per run. | Run a solver on 64 nodes. |
| Campaign | Start a set of independent job runs from a plan. | Run the same solver on 64, 128 and 256 nodes. |

A campaign can call any job in its workspace, including the same job with
different parameters. Each accepted call creates a run in that job's history.
The campaign and job views refer to the same record. If one call fails, the
other runs continue.

## Shared execution and history

When the Agent starts a run, the Human can follow it in the workbench and
take over at any point. The run record identifies who started it. A campaign
member also identifies the campaign run and the call that created it.

cocoa stores the history in the experiment folder. Each run has a JSON
record at `runs/<id>/run.json`. The report script writes the result to
`report/<id>.txt`, `report/<id>.html` or both. Copying the folder preserves
the records and reports. They remain readable without cocoa or a database.

## What a status means

Execution, monitoring and validation answer different questions. For example,
a solver can finish normally and produce a report showing that its residual
exceeds the tolerance.

| Observation | Meaning |
|---|---|
| `SUCCEEDED` | Execution and report generation succeeded. The report contains the validation result. |
| `FAILED` | The work failed. cocoa still requests a diagnostic report for the job. |
| `UNREACHABLE` | cocoa cannot verify the current state. Polling continues and the last known state remains visible. |
| `ERROR` | A cocoa operation failed. The recorded error identifies the problem, such as a launch or report script failure. |

A campaign produces an aggregate report only when every call succeeds.
Individual job reports remain available for diagnosing a failed campaign.

## Where the work runs

cocoa runs on one workstation. The experiment scripts determine where to
execute the work and how to communicate with a scheduler. For example,
a launch script can start a local process, submit a Slurm job or run a
Snakemake workflow. In each case cocoa tracks one job run by its submission ID.

Build steps belong to the software project. A job's deployment script can
invoke that build. For steps with dependencies, a workflow tool such as
Snakemake or Nextflow can manage the sequence within a job. Campaign calls
are independent and have no guaranteed execution order.

## Guides

- [Running experiments in the workbench](running.md) covers the Human's workflow.
- [Working with an Agent](agents.md) covers execution rules and connection setup.
- [Writing a job or a campaign](authoring.md) covers manifests, scripts and report design.
- [Example experiments](../../examples/README.md) run locally without a cluster.
- [The development specification](../spec/README.md) defines cocoa's behavior and interfaces.
