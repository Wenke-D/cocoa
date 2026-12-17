# cocoa examples

Open this directory as a workspace to try four jobs and one campaign.
The scripts simulate a scheduler and two targets, `local` and `beta`, on
your computer. You can run all five experiments without a cluster, a GPU
or an AI agent.

## Run a job from the desktop

On macOS or Linux, start from the repository root with Node.js 24, npm and
Python 3 installed.

```bash
cd cocoa-electron
npm ci
env -u ELECTRON_RUN_AS_NODE npm run dev
```

1. Click **Open Folder** and choose the repository's `examples/` folder.
2. Select **solver-gpu** and click **Launch**. Choose `local` as the target
   cluster, enter `64` for `nodes` and `0` for `gpu`, then click **Launch**.
3. When the run shows **Succeeded**, check the verdict on the run page
   and click **Open** for the full HTML report.

**Succeeded** tells you that the run finished and produced a report.
**PASS** means the mock solver met the convergence criterion. Its residual
of `2.1e-07` is below the tolerance of `1e-06`.

## Run the same experiment with your agent

Keep the examples workspace open. In a second terminal at the repository
root, build the [MCP server](../cocoa-mcp/) with Rust 1.95 or later.

```bash
cargo build --manifest-path cocoa-mcp/Cargo.toml
```

[Register the server with your MCP client](../doc/manual/agents.md#connection-setup)
and give your agent the [cocoa instructions](../manual.ai.md). Ask it to open
the same `examples/` folder in cocoa, then send this request.

> Run `solver-gpu` once on `beta` with 64 nodes and GPU 0. Tell me the run ID
> and whether the residual is below the tolerance.

In the `solver-gpu` history, look for two runs with identical arguments.

| Target | Arguments | By |
|---|---|---|
| `beta` | `--gpu 0 --nodes 64` | agent |
| `local` | `--gpu 0 --nodes 64` | you |

Open the `beta` run to check your agent's answer against the report.

To try a different node count, right-click either run in the history and
choose **Refill**. Change `nodes` and launch a new run.

## Explore the experiments

| Experiment | What to try |
|---|---|
| [solver-gpu](jobs/solver-gpu/) | Run on each target and compare the text verdict, HTML report and attached `history.csv`. |
| [flaky-solver](jobs/flaky-solver/) | Watch the scheduler time out between 5 and 10 seconds. cocoa keeps polling and recovers from `UNREACHABLE`. This job produces only an HTML report. |
| [failing-solver](jobs/failing-solver/) | Set `mode=fail` to see a failure after 8 seconds with no report. Run again with `mode=ok` to get a text report. |
| [postprocess-solver](jobs/postprocess-solver/) | Set `reduce=fail-once` to trigger `POSTPROCESS_FAILED`. Choose **Regenerate** and then **Postprocess and report** to recover. Look for `residuals.csv` and `summary.json` in the run's data directory. |
| [nightly-benchmark](campaigns/nightly-benchmark/) | Launch the campaign and follow its three jobs. The [plan](campaigns/nightly-benchmark/plan.sh) starts one solver on each target and one flaky solver. When all three succeed, open the campaign report. |

## How the simulation works

The mock scheduler assigns IDs of the form `slurm-<run id>`. The poll
script reads the run record and uses elapsed time to simulate progress.
For `solver-gpu`, the scheduler reports `PENDING` for the first 3 seconds,
then `RUNNING` until 15 seconds and `COMPLETED` thereafter. Polling can
skip a short state. If you cancel a run, the next poll confirms the change
from `CANCELLING` to `CANCELLED`.

On the first launch of `solver-gpu` on each target, deployment takes about
two seconds. Later launches compare `solver.cfg` with
`deployed/<target>/solver.cfg`. Editing the source file triggers another
deployment unless a run is active on that target, in which case cocoa
reports `CONFLICT`.

Each experiment keeps its run records under `runs/` and reports under
`report/`. The solver's visualization script opens its HTML report in a
browser. Its mail script uses the verdict as the subject and the text
report as the body. The campaign's mail script sends the campaign report.

See the [user manual](../doc/manual/overview.md) for run status and
[the authoring guide](../doc/manual/authoring.md) to write your own
experiments.
