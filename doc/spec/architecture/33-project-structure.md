# 33. Project Structure

```text
cocoa-electron/
├── package.json
├── electron.vite.config.ts        # three builds: main, preload, renderer
├── electron-builder.yml
├── vitest.config.ts
├── svelte.config.mjs              # preprocess; `kit.alias` only for the shadcn-svelte CLI
├── components.json                # the shadcn-svelte CLI's config: where components go
├── tsconfig.node.json             # main + preload
├── tsconfig.web.json              # renderer
│
├── src/
│   ├── shared/                    # both sides import these; one definition
│   │   ├── world.ts               #   the view model: domain types (§10)
│   │   ├── protocol.ts            #   the IPC protocol: events and answers (§26.3)
│   │   ├── run_status.ts          #   what a status allows: active, cancellable, deletable
│   │   ├── params.ts              #   a parameter's shape, the one value check, the wire form
│   │   ├── maybe.ts               #   present-or-absent, so nothing turns on `undefined`
│   │   └── error.ts               #   what a failure looks like on the wire
│   │
│   ├── main/                      # the server: owns everything
│   │   ├── index.ts               #   the process's lifetime: ready, quit, and nothing else
│   │   ├── boot.ts                #   what this launch is: its profile, directories, platform
│   │   ├── profile.ts             #   `--profile <name>` (§6.1)
│   │   ├── env.ts                 #   env vars: set-but-empty is absent
│   │   ├── log.ts                 #   how the process prints
│   │   ├── engine/                #   the domain — no Electron import anywhere
│   │   │   ├── engine.ts          #     Engine: the memory plus the operations over it
│   │   │   ├── config.ts          #     script timeouts and concurrency limits
│   │   │   ├── refresh.ts         #     workspace refresh and report scheduling (§27.3)
│   │   │   ├── memory.ts          #     the in-memory truth, written through to folders
│   │   │   ├── scan.ts            #     the experiment folders of a workspace (convention §5.1)
│   │   │   ├── runs.ts            #     one folder's runs/, read once
│   │   │   ├── job/               #     a job: the Job class, and one file per operation
│   │   │   │   ├── job.ts
│   │   │   │   ├── start.ts       #       validate, render, check, launch (§7.1)
│   │   │   │   ├── check.ts       #       CURRENT / STALE / CONFLICT (§7.5)
│   │   │   │   ├── poll.ts        #       (§7.2)
│   │   │   │   ├── postprocess.ts #       the optional step before the report (§7.9)
│   │   │   │   ├── report.ts      #       automatic and by hand (§7.3)
│   │   │   │   └── cancel.ts      #       (§7.4)
│   │   │   ├── campaign/          #     a campaign: the Campaign class, and its operations
│   │   │   │   ├── campaign.ts
│   │   │   │   ├── plan.ts        #       (§8.1)
│   │   │   │   ├── start.ts       #       (§8.2)
│   │   │   │   ├── report.ts      #       (§8.3)
│   │   │   │   ├── cancel.ts      #       (§9.1)
│   │   │   │   └── status.ts      #       derived from the members (§9.1)
│   │   │   ├── job_gates.ts       #     one start at a time checks or deploys a job (§7.5)
│   │   │   ├── deploys.ts         #     deploy scripts not yet answered (§7.6)
│   │   │   ├── in_flight.ts       #     launch scripts not yet answered (§7.1)
│   │   │   ├── polls.ts           #     poll scheduling and outstanding errors (§27.3, §26.4)
│   │   │   ├── underway.ts        #     active tasks by experiment folder and run ID (§26.2)
│   │   │   ├── report_paths.ts    #     report/<id>.txt and .html
│   │   │   ├── data_dir.ts        #     runs/<id>/data/ and its staging directory (§7.9)
│   │   │   ├── manifest.ts        #     cocoa.toml, fully validated
│   │   │   ├── params.ts          #     what a start must supply, checked the same on every way in
│   │   │   ├── template.ts        #     analyze / render (§15.2)
│   │   │   ├── invoke.ts          #     lexical command split, spawn
│   │   │   ├── record.ts          #     run.json, byte-compatible
│   │   │   ├── status.ts          #     the poll protocol (§10.2)
│   │   │   ├── write_atomic.ts    #     temp file, then rename
│   │   │   ├── words.ts           #     the protocol's vocabulary
│   │   │   ├── world.ts           #     folders → World
│   │   │   ├── delete.ts          #     removing a run, and what that may not touch
│   │   │   └── errors.ts
│   │   ├── workspace/             #   the open directories (convention §5)
│   │   │   ├── workspace.ts       #     one: its engine, publisher and refresh loop
│   │   │   ├── open_set.ts        #     all: what may open, and which one a request is for
│   │   │   └── directory_args.ts  #     the directories on the command line
│   │   ├── bridge/                #   everything the renderer is told or may ask for
│   │   │   ├── ipc.ts             #     the handlers: call an operation, publish, answer
│   │   │   ├── operations.ts      #     the asks as plain functions over the engine (§26)
│   │   │   ├── publish.ts         #     the model, and turning its changes into events
│   │   │   ├── sync.ts            #     diff_worlds — the backend judges change (§26.3)
│   │   │   ├── refresh.ts         #     automatic and manual refresh requests (§27.3)
│   │   │   └── notices.ts         #     refresh summaries and duplicate suppression (§26.4)
│   │   ├── shell/                 #   the desktop app around the server
│   │   │   ├── windows.ts         #     the windows and their workspaces: opening, closing
│   │   │   ├── window.ts          #     one window: making it, sending to it, its geometry
│   │   │   ├── window_state.ts    #     how a window was left (§32)
│   │   │   ├── session.ts         #     session.json: the open directories, each window's state
│   │   │   └── menu.ts            #     the platform's minimum: Edit roles + Quit
│   │   └── agent/                 #   the unix socket (§43)
│   │       ├── serve.ts           #     the socket's lifecycle
│   │       ├── app.ts             #     the Express route table
│   │       ├── host.ts            #     the open workspaces, as the routes see them
│   │       ├── workspaces.ts      #     listing and opening directories
│   │       ├── reads.ts           #     the GET answers
│   │       ├── start.ts           #     the POST answer
│   │       ├── help.ts            #     the self-description
│   │       └── answer.ts          #     AgentHost, AgentDeps, AgentResponse
│   │
│   ├── preload/index.ts           # the typed bridge — the page's whole vocabulary
│   │
│   └── renderer/                  # the client: renders, asks, holds nothing
│       ├── index.html
│       └── src/
│           ├── main.ts
│           ├── App.svelte
│           ├── state.svelte.ts    #   the one rune (§34)
│           ├── route.ts           #   Route, ReportContext, Crumb (§9)
│           ├── navigation.ts      #   moving the page, the sidebar's views
│           ├── apply_events.ts    #   the bootstrap and event batches, applied
│           ├── world_queries.ts   #   what the page asks of the world
│           ├── recover.ts         #   repairing an address the world lost
│           ├── overlays.svelte.ts #   the modals and what confirming one asks
│           ├── notice.ts          #   the one transient message
│           ├── commands.ts        #   asks with no modal: open folder, re-run report, refresh
│           ├── regenerate.ts      #   the modes a report can be regenerated in (§17.5)
│           ├── prefill.svelte.ts  #   a past run's parameters, used again (§22.6)
│           ├── ui_state.ts        #   UiState, sanitize (§32)
│           ├── journal.ts         #   what happened, in a sentence, from each event (§11.1)
│           ├── format.ts          #   wording and formatting of the view model
│           ├── tone.ts            #   what colours a status (§23)
│           ├── theme.css          #   the palette and cocoa's chrome (ui-system.md)
│           ├── app.css            #   Tailwind; shadcn's names for theme.css's tokens
│           ├── lib/
│           │   ├── utils.ts       #   `cn()` and the prop types the components import
│           │   └── components/    #   ActivityBar; Sidebar hosting Explorer, ActiveRuns,
│           │       │              #   Events under a ViewTitle; StatusBar, StatusPill,
│           │       │              #   Breadcrumbs, ModalFrame, CancelModal, DeleteModal,
│           │       │              #   RunFacts, DataFact
│           │       └── ui/        #   shadcn-svelte: Button, Dialog, ContextMenu,
│           │                      #   Input, Label, Spinner, Select, Checkbox,
│           │                      #   Textarea — copied-in, owned source
│           └── pages/             #   Empty, EntityOverview, StartRun,
│                                  #   JobRunDetail, CampaignRunDetail,
│                                  #   CampaignChildRunDetail, ReportViewer
│
├── scripts/drive.mjs + scenarios/ # drive the built app (§28)
└── tests/                         # vitest (§37)
    └── fixtures/                  #   the folders the suites copy and drive
```

Beside it in the repository:

```text
cocoa-mcp/         the MCP server (§43.5) — one binary, serde_json, nothing else
examples/         the demonstration library: real experiments, no cluster needed
doc/manual/       the user manual: the overview, and writing a job or a campaign
doc/spec/         the development specification: one file per section, a folder per area
```

Two boundaries are structural rather than stylistic, and must hold:

1. **`src/main/engine/` imports nothing from Electron.** It is the domain over a
   filesystem, and that is what makes it testable against real temp folders with
   no app around it, and portable between the two implementations.
2. **`src/renderer/` imports nothing from `src/main/`.** Its only channel is
   `window.cocoa` (§5). If the renderer needs a fact, the fact belongs in the
   world or in an operation's answer.

`RunFacts.svelte` exists because a dispatched run has two addresses (§2.3.1,
§19): the job-run page and the campaign-child page show the same record, so the
facts come from one component and cannot drift.
