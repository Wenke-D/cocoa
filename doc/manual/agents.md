# Working with an agent

An AI agent can drive cocoa as you do: open a folder, start runs,
follow them, cancel them, re-run a report. It reaches the same engine your window drives,
and everything it does lands on your screen, stamped `agent`. This page is how
to connect one, and the rules it should work by. The routes and their exact
answers are the [agent interface](../spec/agent/43-agent-interface.md).

## Connecting

cocoa answers on a Unix socket, `~/.local/share/cocoa/cocoa.sock`, **only
while a cocoa window is open**. An agent may open one (rule 2). A cocoa started with `--profile <name>` answers on
`cocoa-<name>.sock` beside it instead; point an agent there with
`COCOA_SOCKET_PATH`. An agent reaches it one of two ways:

- **Through MCP**, the usual way. Build the bundled server (`alors mcp::build`,
  or `cargo build` in `cocoa-mcp/`) and register the binary with your agent's
  MCP client — for Claude Code:

  ```bash
  claude mcp add cocoa -- /path/to/cocoa/cocoa-mcp/target/debug/cocoa-mcp-server
  ```

  or, in a client configured by JSON:

  ```json
  { "mcpServers": { "cocoa": { "command": "/path/to/cocoa-mcp-server" } } }
  ```

  Its tools are `cocoa_help`, `cocoa_list_jobs`, `cocoa_list_campaigns`,
  `cocoa_job`, `cocoa_campaign`, `cocoa_start`, `cocoa_cancel`,
  `cocoa_lock_report`, `cocoa_send_mail` and `cocoa_open`. `cocoa_open` opens a folder, and starts
  cocoa when it is not running (rule 2). It starts `cocoa` from the `PATH`, or
  the app bundle on macOS. If cocoa is somewhere else, set `COCOA_APP` in the
  server's environment to the cocoa executable.
  `cocoa-mcp-server --help-ai` prints where this guidance lives.

- **Over HTTP on the socket**, for a script or a quick look:

  ```bash
  curl --unix-socket ~/.local/share/cocoa/cocoa.sock http://localhost/help
  ```

Each window shows one folder, so each request needs to say which window it is
for. The MCP server sends the directory where the agent runs, and cocoa picks
the window on that directory, on a parent of it, or on the only open folder
below it. After `cocoa_open`, the server sends the folder of that
window instead. If no window matches, or several folders below the
directory are open, the answer lists them and nothing is done. This is also the
answer when one folder is open but the agent runs somewhere else. Over
raw HTTP, send the directory percent-encoded in the `X-Cocoa-Directory` header.
Without the header, cocoa answers only when exactly one folder is open.

`GET /help` (the `cocoa_help` tool) describes every route from the running
cocoa itself. Answers carry file locations rather than contents: the agent
reads a run's record and report straight from disk. A report's location is its
`.txt` — the short answer — or its `.html` when that is all it wrote; when both
exist, the HTML, the long analysis, sits beside the text with the other
extension.

## The rules

1. **Everything goes through cocoa.** Start runs with `cocoa_start`, follow
   them with `cocoa_job`, stop them with `cocoa_cancel`, re-run a report
   through the socket. Never submit or stop work by hand — no `sbatch`, no
   `scancel`, no `ssh` to launch — so that you and the agent look at the same
   runs. A quick test is still a cocoa experiment: make a
   small smoke job for it in the open folder. cocoa lists it within a few
   seconds.
2. **If cocoa is not answering, or the folder is not open, open it, and say
   so.** Call `cocoa_open`. It opens a window on the user's screen, in the cocoa
   that is running or in a new one, and returns the experiments in it. If the
   folder is open, or is inside an open one, it uses that window. Open the
   folder that holds the project's experiments, not each experiment. Over raw
   HTTP, send `POST /workspaces` with `{"path": "/absolute/folder"}`. If cocoa
   is not running, start the app detached with the folder as its argument:
   `setsid cocoa /absolute/folder >/dev/null 2>&1 &`, or
   `open -a cocoa --args /absolute/folder` on macOS. Add `--profile <name>` for
   a named profile's socket, then wait for the socket. Tell the user what you
   opened, and leave it open. Never restart or replace a cocoa that is running.
   Never run cocoa hidden or headless to get around the window.
3. **Change an experiment in its folder, deliberately.** The folder is the
   experiment: edit its manifest and scripts there, keep its `description` and
   its report in step with its purpose, and say what changed. Never patch
   what a run uses somewhere else — on the cluster, in a copied script —
   where the user cannot see it.
4. **Make it ready through `check` and `deploy`.** Putting the executable,
   its configuration and its auxiliary material in place is those scripts'
   job, run by cocoa before every start — never a step done by hand before
   one. See [authoring §5](authoring.md#5-the-job-scripts).
5. **Leave `runs/` and `report/` alone.** They are cocoa's. Read them; never
   edit them.
6. **Cancel only what you were asked to stop, or started yourself.** The
   window asks a person to confirm a cancel; `cocoa_cancel` does not. Cancel a
   run the user named, or one of your own that has gone wrong, and say which
   run you cancelled and why. Cancelling a campaign run stops every member
   still running; to stop just one, cancel it under its own job.
7. **A locked report is the user's.** A run's report can be locked, in the
   window or with `cocoa_lock_report`; while it is, it is not regenerated and
   its run is not deleted (`report_locked` on the run says so). Lock or unlock
   one only when the user asks. When something you were asked to do is
   refused because a report is locked, say so and leave the lock alone.
8. **Mail reaches people, so the user decides.** An experiment with a mail
   script (`mailable` in `cocoa_list_jobs`) can mail a run's report to the
   recipients the user set for it. Start a run with `mail: true` only when
   the user asks for the result by mail; cocoa then sends it when the run
   finishes and reports with nobody stepping in. Send a mail with
   `cocoa_send_mail` only when the user asks. The mail account and the
   recipients are the user's to set, in the window: when a mail is refused
   because one is missing, say so.
9. **The windows are the user's.** There is no way to close one over the
   socket. cocoa refuses a folder that contains an open one until the user
   closes that window: ask, naming the folder.

How to write the scripts themselves — and what a report should say — is
[authoring.md](authoring.md).
