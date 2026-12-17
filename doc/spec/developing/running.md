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

From the repository root, run `alors install` to build and install cocoa.
The task runs `cocoa-electron/scripts/install.py --package`. Omit `--package`
when running the script directly to install an existing build.

On macOS, the task builds only the unpacked app for this Mac (Apple silicon
or Intel). It installs to `/Applications/cocoa.app`, so you need write access
to `/Applications`. Updates replace the entire bundle without keeping a backup.
If cocoa was open, quit and reopen it to use the new build.

On Linux, the task installs the AppImage as `~/.local/bin/cocoa`, every icon
size into `~/.local/share/icons/hicolor/`, and a `.desktop` file for the current
user. Its `StartupWMClass` matches the window so the desktop can choose the
right icon size from the theme. The installer docstring covers removal.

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
alors install               # build and install the desktop app on macOS or Linux
alors mcp build             # build the MCP server
alors mcp                   # check Rust formatting, lint and run the tests
```

Each invocation selects one task. For example, `alors gate all` runs the
desktop gate and then the MCP gate. The desktop gate delegates to
`npm run gate` so npm defines the sequence in one place.

For `alors drive agent`, keep the default `cocoa-electron/.drive/` or set
`DRIVE_DIR` to an absolute path inside `cocoa-electron/`. The MCP server
uses its working directory to find the window that opened the test library.
