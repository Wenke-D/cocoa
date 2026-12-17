# Working with an Agent

The **Human** decides what to test, which parameters to use and how many
runs to perform. The **Agent** executes that work in cocoa and reports the
results. If a decision would change the experiment, the Agent asks the
Human before proceeding. The Human decides on new hypotheses, wider
parameter sweeps and follow-up runs.

[Execution rules](#execution-rules) · [Run management](#run-management) ·
[Connection setup](#connection-setup) · [Socket access](#socket-access)

## Execution rules

The Agent uses cocoa for every run, including a requested smoke test.
The Agent never runs experiment scripts directly or bypasses cocoa with
`sbatch`, `scancel` or `ssh`. The job scripts handle scheduler access.

| Action | Responsibility |
|---|---|
| Create or reuse an experiment | The Agent follows the [scope and reuse guidelines](authoring.md#choosing-the-scope). A change in the Human's motivation alone does not require a new folder. |
| Edit an experiment | The Agent edits the manifest and scripts in the experiment folder, follows the [report guidelines](authoring.md#8-what-a-report-should-say) and summarizes the changes. Remote copies must remain untouched. |
| Prepare the execution environment | cocoa runs [`check` and `deploy`](authoring.md#5-the-job-scripts). The Agent never installs files manually before a run. |
| Inspect records and reports | The Agent treats `runs/` and `report/` as read-only. The Human decides which history to keep. Reusing an experiment never authorizes the Agent to clear its history. |
| Open a workspace | The Agent may open the project's experiment folder and must tell the Human which folder it opened. |
| Close a window | Only the Human closes windows. The Agent leaves cocoa visible and never restarts, replaces or hides a running instance. |
| Cancel a run | The Agent may cancel a run the Human identified for cancellation or a malfunctioning run the Agent started. |
| Lock or unlock a report | The Agent may change a lock only at the Human's explicit request. |
| Enable or send email | Each action requires an explicit request from the Human. Only the Human configures the sending account and recipients. |

## Run management

### Select the workspace

The Agent calls `cocoa_help` first. If cocoa is unavailable or the
workspace is closed, the Agent calls `cocoa_open` with the absolute path
of the folder containing the experiments. This opens a visible window
and starts cocoa if necessary. The Agent must never run cocoa headlessly.

The MCP server initially sends its working directory with each request.
After `cocoa_open`, it sends the workspace directory returned by cocoa.
cocoa selects a workspace in this order.

1. The workspace at or containing the supplied directory.
2. The only open workspace below that directory.
3. If neither rule selects a workspace, cocoa lists the open directories
   and leaves the request unprocessed.

Opening a parent of an existing workspace requires the Human to close
the nested workspace first. The Agent identifies that folder when asking
the Human to close it.

### Start and monitor a run

| Step | Agent action |
|---|---|
| Find the experiment | The Agent calls `cocoa_list_jobs` or `cocoa_list_campaigns` and verifies the folder and declared parameters. Newly created experiments appear on refresh. |
| Inspect the definition | The Agent calls `cocoa_job` or `cocoa_campaign` with the experiment name. |
| Submit | The Agent calls `cocoa_start` with `experiment` and `parameters`. For a job, the Agent also passes `target_cluster` from the job’s `target_clusters` list. For a campaign, the plan supplies the target of each call. A campaign can dispatch every call without another prompt. |
| Follow | The Agent matches the returned `run_id` to `id` in the same experiment's details. The run can exist before the scheduler returns a submission ID. |

For example, the following arguments start the bundled `solver-gpu` job.

```json
{"experiment":"solver-gpu","target_cluster":"beta","parameters":{"nodes":"64","gpu":"0"}}
```

Even when a job offers only one target, the Agent must pass it explicitly.
A job run's `target_cluster` identifies where it was submitted. An older
record can return `null`. The Agent should never infer a target from the
current list.

For a job, the Agent checks `query_health` alongside `status`. When a query
fails, `status` shows the last known state. For a campaign, the Agent can
follow individual calls using the job name and member run ID.

**After a timeout**, the Agent checks the run history and the relevant
operation's status before retrying. If the outcome remains uncertain,
the Agent reports that uncertainty to the Human. Repeating the request
could submit duplicate work or send another email.

### Read and summarize results

The Agent reads the local files identified by `location.record`,
`location.report` and `location.attachments`. When both report formats
exist, `location.report` points to the text file. The HTML file has the
same basename and a `.html` extension. For a job with a postprocess
script, `location.data` is the run's data directory, or null when the run
has no data.

The Agent reports the experiment name, run ID, execution status and any
predefined validation results. A job can reach `SUCCEEDED` and still fail
a numerical check. For such checks, the Agent includes the measured value
and threshold when available. If the report is missing or still being
generated, the Agent states that explicitly.

For a comparison, the Agent points the Human to the HTML charts and any
measurement files in `location.attachments`. The Agent omits fixed settings
and leaves interpretation to the Human unless the Human requests analysis.

| Problem | Evidence to inspect |
|---|---|
| Job run failure | The Agent reads the status, which names the step that failed. `Failed` means that the execution failed: the Agent checks `error`, which has the reason that the poll script gave, and the scheduler output. There is no report. For the other failure statuses the Agent checks `error`, which has the diagnostic. |
| Postprocess failure | The Agent checks `postprocess.error`. A non-null `postprocess.data_at` means that `location.data` still has the data of an earlier postprocess. |
| Campaign failure | The Agent checks the member runs and their reports, then reads `launch_failures` and `report.error` in the campaign record. |

### Cancel a run

`cocoa_cancel` takes the experiment name and run ID. It sends the request
immediately without a confirmation dialog. To stop one campaign member,
the Agent targets that member's job and run ID.

A campaign cancellation can succeed for some members and fail for others.
A member still deploying or launching may continue. The Agent checks the
affected runs even if the request returns an error, then reports the run
IDs, reason and actual outcomes. Only a confirmed `Cancelled` status
establishes that a run stopped as requested.

### Regenerate or lock a report

The Agent checks `report_locked` before regeneration. If the lock blocks
the operation, the Agent informs the Human and leaves the lock in place.
The MCP tool for an explicitly requested lock change is `cocoa_lock_report`.

The MCP tool for regeneration is `cocoa_regenerate_report`. It takes the
experiment name and the run ID, and the optional switches `postprocess` and
`members`. The same request is available as a [socket request](#socket-access),
with the switches in the JSON body.

```http
POST /experiments/{name}/runs/{run_id}/report
```

For a campaign, `members: true` requests member
reports first. After acceptance, the Agent follows the run until
`report_running` is false and checks the latest outcome before reading
`location.report`. Regeneration clears attachments and disables automatic
email. Old report files may remain after a failure.

For a job with a postprocess script, the default runs the report only,
on the data the run has. cocoa never starts the postprocess by default.
The Agent sets `postprocess: true` in these cases:

- The Human requests new postprocessing.
- The postprocess script changed and the report needs its new output.
- cocoa refused the report-only request because the run has no data.

For a campaign, `members: true` with `postprocess: true` runs the
postprocess of each member that has one. While `report_running` is true,
the status reads `Postprocessing` or `Reporting`. After a failed
postprocess, the run reads `Postprocess failed`, `postprocess.error` has the
diagnostic, cocoa runs no report, and the earlier data and report stay on
disk.

### Send a report by email

For an experiment with `mailable: true`, the Agent can fulfill two
different requests from the Human.

- **Email the result when ready.** The Agent sets `mail: true` on
  `cocoa_start`. cocoa sends the report once after automatic generation.
- **Send an existing report.** The Agent calls `cocoa_send_mail` for
  the specified experiment and run.

If the sending account or recipients are missing, the Agent tells the
Human which setting is required. The Human manages both in the workbench.

## Connection setup

The Human builds the bundled MCP server with `alors mcp::build` from the
repository root or `cargo build` in `cocoa-mcp/`. The Human then registers
the binary in the MCP client.

**Claude Code**

```bash
claude mcp add cocoa -- /path/to/cocoa/cocoa-mcp/target/debug/cocoa-mcp-server
```

**JSON configuration**

```json
{ "mcpServers": { "cocoa": { "command": "/path/to/cocoa-mcp-server" } } }
```

By default, `cocoa_open` starts `cocoa` from `PATH` or the app bundle on
macOS. For a custom installation, the Human sets `COCOA_APP` in the MCP
server's environment to the executable path. The command
`cocoa-mcp-server --help-ai` prints the link to the [Agent instructions](../../manual.ai.md).

## Socket access

While a cocoa window is open, the Agent can access the same engine over
HTTP on a Unix socket. The default socket is `$HOME/.local/share/cocoa/cocoa.sock`.
For a named profile started with `--profile <name>`, the socket filename
is `cocoa-<name>.sock`. The Human can set `COCOA_SOCKET_PATH` in the MCP
server's environment to select that socket.

```bash
curl --unix-socket "$HOME/.local/share/cocoa/cocoa.sock" http://localhost/help
```

For experiment requests, the Agent sends the percent-encoded directory
in the `X-Cocoa-Directory` header. Without the header, cocoa requires
exactly one open workspace. `POST /workspaces` accepts a body such as
`{"path": "/absolute/folder"}`.

If cocoa is offline and MCP is unavailable, the Agent starts the app
detached with the workspace path and waits for the socket. For a named
profile, the Agent includes `--profile <name>` in the app arguments.

| Platform | Command |
|---|---|
| Linux | `setsid cocoa /absolute/folder >/dev/null 2>&1 &` |
| macOS | `open -a cocoa --args /absolute/folder` |

The [Agent interface](../spec/agent/43-agent-interface.md) documents the
routes, request bodies and response fields.
