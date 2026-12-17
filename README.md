# cocoa

cocoa is a desktop workbench for researchers and engineers who run
computational experiments locally or on remote clusters. You and your AI
agent share the same run history and reports, so you can delegate work,
follow its progress and verify the results.

## Features and usage

Open a folder of [experiment definitions](doc/manual/authoring.md) in cocoa.
Each experiment has a `cocoa.toml` file that defines its parameters and scripts.

- **Launch a job** by choosing its parameters and target cluster, or start a
  **campaign** to run several jobs from a single plan.
- **Monitor runs** in the workbench. You can [track and cancel jobs](doc/manual/running.md#monitor-or-cancel-a-run)
  even when your [AI agent](doc/manual/agents.md) started them.
- **Review results** in the run history. Each entry shows who started the
  run, where it ran and which parameters it used. Open the report or reuse
  the parameters for another run.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="doc/manual/images/workbench-dark.png">
  <img alt="The cocoa job overview with parameters and a shared run history for you and your agent" src="doc/manual/images/workbench-light.png">
</picture>

## Examples

The [examples directory](examples/) contains four jobs, one campaign and
a walkthrough you can follow on your computer without a cluster or GPU.

## Development

The [desktop app](cocoa-electron/) uses Electron, TypeScript and Svelte.
The [Model Context Protocol (MCP) server](cocoa-mcp/) is written in Rust.

[Build and test](doc/spec/developing/running.md) ·
[Architecture](doc/spec/architecture/README.md) ·
[Technical specification](doc/spec/README.md)

## Acknowledgements

AI assistants including Claude, ChatGPT and DeepSeek contributed to the
design and development of cocoa.
