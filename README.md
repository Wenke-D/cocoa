# cocoa

cocoa is a desktop workbench for running experiments, monitoring progress
and reviewing reports. The Human and the Agent use the same local workspace
and share a run history.

Each experiment folder contains a `cocoa.toml` manifest and scripts for
running the experiment. cocoa stores run records and reports alongside
those files. The scripts can run work locally or submit it to a scheduler.

![The cocoa workbench](doc/manual/images/workbench-light.png)

## Run from source

```bash
cd cocoa-electron
npm install
npm run dev
```

For a local trial, the Human opens the repository's [examples](examples/README.md)
folder in cocoa. The examples simulate a scheduler and require no cluster.
Launch `solver-gpu` on `local` or `beta` to try two independent deployment
targets. Each job lists its `target_clusters` in `cocoa.toml`. Each run
keeps its selection, even after the list changes.

## Guides

| Document | Purpose |
|---|---|
| [Overview](doc/manual/overview.md) | The experiment model, shared history and design goals |
| [Running experiments](doc/manual/running.md) | Desktop controls for the Human |
| [Working with an Agent](doc/manual/agents.md) | Agent responsibilities, execution rules and connection setup |
| [Writing a job or a campaign](doc/manual/authoring.md) | Manifests, scripts, report content and library organization |
| [Agent instructions](manual.ai.md) | Entry point linked by the MCP server |

## Repository

| Directory | Contents |
|---|---|
| [`cocoa-electron/`](cocoa-electron/) | Desktop application built with Electron, Svelte 5 and a TypeScript engine in the main process |
| [`cocoa-mcp/`](cocoa-mcp/) | Rust MCP server for the Agent interface |
| [`examples/`](examples/) | Local jobs and campaigns |
| [`doc/`](doc/) | Guides and development specifications |

## Development specification

The [specification index](doc/spec/README.md) maps section numbers in
source comments to the corresponding documents.

| Section | Scope |
|---|---|
| [Product](doc/spec/product/README.md) | Purpose, core operations and scope |
| [Screens](doc/spec/screens/README.md) | Page behavior, navigation and accessibility |
| [Architecture](doc/spec/architecture/README.md) | Components, responsibilities and implementation constraints |
| [Convention](doc/spec/convention/README.md) | Authoritative requirements for manifests, scripts, records and statuses |
| [Agent interface](doc/spec/agent/README.md) | Unix socket, HTTP routes and MCP server |
| [UI system](doc/spec/ui-system.md) | Design system |
| [Development](doc/spec/developing/README.md) | Setup, testing and outstanding work |

## Acknowledgements

AI assistants including Claude, ChatGPT and DeepSeek contributed to the
design and development of cocoa.
