# Running it

```bash
cd cocoa-electron
env -u ELECTRON_RUN_AS_NODE npm run dev     # VSCode terminals leak ELECTRON_RUN_AS_NODE; it breaks Electron
env -u ELECTRON_RUN_AS_NODE npm run dev -- -- --profile dev   # ... as the `dev` profile, beside an installed cocoa

npm run gate                                # format:check → lint → check → test
npm run format                              # prettier --write .
npm run lint                                # eslint, type-aware
npm run check                               # svelte-check + tsc (includes tests/)
npm test                                    # vitest, ~10 s
npm run test:watch                          # vitest in watch mode

npm run build && npm run drive scripts/scenarios/cancel.mjs   # drive the real app
DRIVE_HEADLESS=1 npm run drive scripts/scenarios/cancel.mjs   # ... without a window on screen
npm run package                             # electron-builder → release.noindex/ (unsigned)
npm run package:dir                         # unpacked .app only, for driving
DRIVE_PACKAGED=1 npm run drive scripts/scenarios/agent.mjs    # drive the packaged app
```

A dev run on the default profile shares the installed cocoa's session and lock,
so while that one is open it only hands over to it and quits. The `dev`
profile has its own (architecture §6.1): it opens beside it, titled
`cocoa (dev)`, with no folder open the first time. Open a folder there to
preview it on the working tree, or put its absolute path after `--profile dev`.
If the installed cocoa has the same folder open, start, cancel and delete from
one of the two only: both act on it.

From the repository root, `alors install` packages and then puts the build
where the desktop can find it, for this user and without root: the AppImage as
`~/.local/bin/cocoa`, every icon size into `~/.local/share/icons/hicolor/`, and
a `.desktop` whose `StartupWMClass` matches what the window reports. That match
is what lets a desktop environment resolve the icon through the theme and draw
it at the size it wants; without it the fallback is `_NET_WM_ICON`, which
carries one size and is scaled by whatever is drawing it. The task runs
`cocoa-electron/scripts/install.py`, whose docstring says how to undo it.

`npm run gate` is the one command that has to pass. It runs cheapest-failure
first.

The other tree:

```bash
cd cocoa-mcp  && cargo build && cargo test   # the MCP server; serde_json only
```

## Or through alors

Run `alors` **from the repository root**. The root `tasks.alors` combines
the desktop tasks in `alors/electron.alors` with the Rust tasks in
`alors/mcp.alors`. Desktop tasks keep their short names. Rust tasks use
the `mcp` namespace.

```bash
alors                       # validate the task graph and list the tasks
alors dev                   # the workbench as the `dev` profile, with ELECTRON_RUN_AS_NODE unset for you
alors fmt check             # check desktop formatting without writing files
alors test watch            # watch desktop tests
alors gate                  # the workbench's gate
alors gate all              # both trees
alors drive cancel          # build, then drive a scenario
alors drive agent           # build the MCP binary and workbench, then drive the agent scenario
alors drive empty-states    # allow time to see the startup screen
alors package dir           # build an unpacked desktop app
alors mcp build             # build the MCP server
alors mcp                   # check Rust formatting, lint and run the tests
```

Each invocation selects one task. For example, `alors gate all` runs the
desktop gate and then the MCP gate. The desktop gate delegates to
`npm run gate` so npm defines the sequence in one place.

For `alors drive agent`, keep the default `cocoa-electron/.drive/` or set
`DRIVE_DIR` to an absolute path inside `cocoa-electron/`. The MCP server
uses its working directory to find the window that opened the test library.
