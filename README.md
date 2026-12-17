# cocoa

cocoa is a desktop workbench for running computational experiments with an
AI agent. You decide what to test. Every run your agent starts appears
alongside your own, with the same controls, history and reports.

> Run `solver-gpu` once on `beta` with 64 nodes and GPU 0. Tell me the run ID
> and whether the residual is below the tolerance.

You can check the parameters and target cluster while the run is in
progress, cancel it or inspect the report yourself. To try a different
node count, right-click the run in the history and choose **Refill**.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/manual/images/workbench-dark.png">
  <img alt="The cocoa desktop workbench with the experiment explorer and run details" src="doc/manual/images/workbench-light.png">
</picture>

## Try a run on your computer

The [examples](examples/README.md) simulate a scheduler and two targets,
`local` and `beta`, on your computer. You can try the first run without a
cluster, a GPU or an agent.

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
3. After about 30 seconds, the run should show **Succeeded**. Check the
   verdict on the run page and click **Open** for the full HTML report.

**Succeeded** tells you that the run finished and produced a report.
**PASS** means the mock solver met the convergence criterion. Its residual
of `2.1e-07` is below the tolerance of `1e-06`.

## Run the same experiment with your agent

Keep the examples workspace open. In a second terminal at the repository
root, build the [MCP server](cocoa-mcp/) with Rust 1.95 or later.

```bash
cargo build --manifest-path cocoa-mcp/Cargo.toml
```

[Register the server with your MCP client](doc/manual/agents.md#connection-setup)
and give your agent the [cocoa instructions](manual.ai.md). Ask it to open
the same `examples/` folder in cocoa, then send the request above.

In the `solver-gpu` history, look for two runs with identical arguments.

| Target | Arguments | By |
|---|---|---|
| `beta` | `--gpu 0 --nodes 64` | agent |
| `local` | `--gpu 0 --nodes 64` | you |

Open the `beta` run to check your agent's answer against the report.

## Bring your own experiments

A **job** is a folder with a `cocoa.toml` file and scripts. The manifest
lists the parameters and target clusters you can choose. Your scripts
decide how to run the work, whether that means starting a local process
or submitting to Slurm. Each run keeps its target so cocoa can continue
to poll and cancel it after you switch clusters.

A **campaign** starts several independent job runs from one plan. For
example, [nightly-benchmark](examples/campaigns/nightly-benchmark/plan.sh)
runs the solver on both targets and starts a third job that simulates a
temporary scheduler outage. You can retry a failed call while keeping the
other results and the earlier attempt.

cocoa saves each run's record in `runs/<id>/run.json` and its text or HTML
report in `report/`, inside the experiment folder. You can inspect those
files after the agent session ends or copy the folder with its history.

- [Understand jobs, campaigns and run status](doc/manual/overview.md)
- [Monitor runs, cancel work and regenerate reports](doc/manual/running.md)
- [Work with an agent and decide what to delegate](doc/manual/agents.md)
- [Write a job or campaign](doc/manual/authoring.md) · [Manifest and script reference](doc/spec/convention/README.md)

## Development

The [desktop app](cocoa-electron/) uses Electron, Svelte and TypeScript.
The [Rust MCP server](cocoa-mcp/) talks to the same engine over a local
Unix socket. See the [build and test commands](doc/spec/developing/running.md)
and the [specification index](doc/spec/README.md) for the architecture,
screens and agent interface.

## Acknowledgements

AI assistants including Claude, ChatGPT and DeepSeek contributed to the
design and development of cocoa.
