# 43. Agent Interface

The Agent controls experiments through cocoa. Only cocoa invokes the
experiment scripts. The [Agent guide](../../manual/agents.md) defines
what the Agent may do on the Human's behalf.

## 43.1 Availability

The interface serves workspaces open in visible cocoa windows (convention
§5). The Agent can open a folder with `cocoa_open` (§43.5). This starts
cocoa if necessary and leaves the window open for the Human. The Agent
must never restart cocoa or use a hidden instance.

When a workspace reopens, cocoa resumes monitoring submitted runs and
processing pending reports (§10).

## 43.2 Transport

cocoa serves HTTP/1.1 over a Unix domain socket. Each profile uses its own
single-instance lock and socket (§6.1).

| Profile | Default path |
|---|---|
| Default | `$HOME/.local/share/cocoa/cocoa.sock` |
| `--profile <name>` | `$HOME/.local/share/cocoa/cocoa-<name>.sock` |

`COCOA_SOCKET_PATH` overrides the path. cocoa removes an existing socket
file at that path before binding. A bind failure stops startup and reports
the path. File permissions control access.

The workbench uses Express and Node's `http` server. The MCP server uses
libcurl. Direct clients can use `curl --unix-socket`. Request bodies are
limited to 64 KiB. Larger requests receive `413`.

## 43.3 Path through the application

The Human and the Agent use the same engine and event loop. Both interfaces
apply the same validation, origin tracking (§10.6), write guards (§26.2)
and screen updates.

Reads use the latest published snapshot of the workspace. Start and cancel
requests wait up to 30 seconds for an answer. If that wait expires the
socket returns `503`. The underlying operation can still finish. Check
the run history before deciding whether to retry. Mail waits for the send
result. A client timeout can also leave the outcome unknown.

## 43.4 Surface

```text
GET  /help                         what this is, and every route, from the tool itself
GET  /workspaces                   the open directories
POST /workspaces                   {"path": "/abs/dir"} → 201, its window is open
GET  /jobs                         every Job: name, folder, target clusters,
                                   parameters, run tallies
GET  /campaigns                    every Campaign, same shape without target clusters
GET  /jobs/{name}                  one Job and its runs, with file locations
GET  /campaigns/{name}             one Campaign, its runs, their calls (each with
                                   the earlier `attempts` it replaced) and locations
POST /experiments/{name}/runs      {"parameters": {…}, "target_cluster": "…", "mail": false}
                                   → 201 {"run_id": "…"}
POST /experiments/{name}/runs/{run_id}/report
                                   re-run a run's report → 202, once it is due
POST /experiments/{name}/runs/{run_id}/report/lock
                                   {"locked": true|false} → 200
POST /experiments/{name}/runs/{run_id}/mail
                                   send the report by email → 200 on success
POST /experiments/{name}/runs/{run_id}/cancel
                                   cancel a job or campaign run → 202, once its
                                   cancel script accepts
```

**Which workspace a request is for.** Names are unique only in a workspace
(convention §5), so every `/jobs`, `/campaigns` and `/experiments` request is
answered by one workspace. The request gives a directory, usually the Agent's
working directory, in the `X-Cocoa-Directory` header, percent-encoded. cocoa
uses the first rule that applies:

1. The directory is an open workspace or is inside one: that workspace.
2. Exactly one open workspace is below the directory: that workspace.
3. The request has no header, and exactly one workspace is open: that one.
4. Otherwise `409`. The answer lists the open directories and says how to open
   one.

Read requests never open windows.

**Opening a directory** has the same results as `Open Folder` (convention
§5.3). The path must be **absolute**, because the Agent's working directory is
not cocoa's:

```json
{ "directory": "/abs/experiments", "already": false,
  "jobs": ["solver-gpu"], "campaigns": ["nightly"] }
```

`201` is a new window. `200` with `already: true` means that the directory was
open, or is inside the open workspace that `directory` names. The Agent's
request does not bring that window to the front. `400` carries the refusal: a
path that is not absolute or not a directory, or a directory that contains an
open workspace.

There is no registration. Look for a new experiment in `GET /jobs` or
`GET /campaigns` after the next workspace refresh.

**Starting a run.** A job start requires the top-level `target_cluster`
beside `parameters`: one name from the job's `target_clusters`
(convention §2.3). A request without one, or with a name the job does not
list, returns `400` with the engine's reason, and nothing starts. cocoa
never picks a target cluster for the Agent, even when the job lists only
one. A campaign has no target cluster: its plan names one for each call
(convention §8.1). A campaign start with a `target_cluster` other than
absent or null returns `400`.

An accepted start returns `201` with a string
`run_id`. For a job, `CURRENT` starts the launch script and the run reads
`Starting`. With `STALE` it reads `Deploying` first. A `CONFLICT`
refuses the start with `400` and the reason. Each job run's `deploy`
field describes the check and any deployment. A concurrent start of that
job waits for the check or deployment in progress (§43.3).

For a campaign, cocoa validates the plan and checks each pair of job and
target cluster once before dispatch. There is no confirmation step. A `201` identifies the campaign
run even if some calls could not be dispatched. Inspect `calls` and the
campaign record's `launch_failures` (§8.2 of the convention).

**Reading a run.** Match the returned `run_id` to the run's string `id`
under the same experiment. A job's `target_clusters` is the array of names
a new start can use. Each job run has `target_cluster`, the name it
recorded at start, or null for a run recorded before target clusters
existed. A name that the job no longer lists stays on its runs. Each call
in `GET /campaigns/{name}` has the `target_cluster` of its member run.
The socket uses display statuses such as
`Running` and `Succeeded`. Job records on disk use `RUNNING` and
`SUCCEEDED`, with a numeric `run_id`. For an `UNREACHABLE` job run the
socket returns the last known status and `query_health.Unavailable.message`.
A campaign's status is derived from its members. Check each member under
its job for query failures.

**Status.** A run is a sequence of steps (convention §9). The status names
the step that the run is at or the step that ended it.

| Step | In progress | Ended without success |
|---|---|---|
| Deploy | `Deploying` | `Deploy failed` |
| Launch | `Starting` | `Launch failed` |
| Execution | `Pending`, `Running`, `Cancelling` | `Failed`, `Cancelled` |
| Postprocess | `Postprocessing` | `Postprocess failed` |
| Report | `Reporting` | `Report failed` |

`Completed` means that the execution finished successfully and the next
step has not started. `Succeeded` means that the report, the last step,
succeeded.

- A step that fails ends the run. cocoa runs no later step.
- `Failed` means that the execution of the experiment failed. cocoa runs no
  postprocess, no report and no mail for such a run. The run's `error` has
  the reason that the poll script gave, or null when the script gave none.
- Each other failure status means that a step cocoa ran failed. The run's
  `error` has the diagnostic.
- A campaign run that settled reads the first step in the table above that
  failed in any of its members (convention §9.1). `Failed` thus means that
  a member's execution failed. `Report failed` can be a member's report or the
  campaign's own report. `Member missing` means that cocoa cannot find a
  member's run (convention §9.2).

Each run in `GET /campaigns/{name}` lists `historical_runs` separately
from dispatched `calls`. Each entry gives the original `job`, string
`run_id` and a `problem` diagnostic (null while available). The campaign
reads those results during aggregation and never regenerates them.

**Local files**

`GET /help` describes each route. Detail responses include file paths
under `location`. The Agent reads these files directly from disk.

| Field | Contents |
|---|---|
| `run_dir` | Run directory |
| `record` | Path to `run.json` |
| `report` | Plain-text report if present, otherwise the HTML report, or null when unavailable |
| `attachments` | Attachment directory or null |
| `data` | Postprocess data directory of a job run, or null when the run has no data (convention §7.9) |
| `members` | Path to the campaign's `members.json`, created for aggregation |

When both report formats exist, they share the same basename (§11).

**Email delivery**

- `mailable` indicates whether an experiment declares a mail script.
  The `mail` field in a run contains `on`, `sent_at`, `sent_to` and
  `error`, or null if the experiment has no mail script.
- A start with `"mail": true` requests automatic delivery. The response
  includes `"mail": true`. Without a mail script, cocoa returns `400`
  before starting the run. The default is off.
- `POST /experiments/{name}/runs/{run_id}/mail` sends an existing report.
  The response is `200` with `{run_id, sent_to}` after delivery, `400`
  with the reason for failure, or `404` for an unknown experiment or run.

The Human manages the mail account and recipients in the workbench (§46).
The Agent cannot change these settings or toggle email on an existing
run through the socket. Enabling or sending email requires an explicit
request from the Human.

The Human can start a viewer with **Visualize** (§7.7). The Agent reads
the report and attachments directly. The socket exposes no viewer command.

The fields `report_running` and `report_locked` indicate whether generation
is in progress or the report is locked. `report_running` is true while
the status is `Completed`, `Postprocessing` or `Reporting`.

**Postprocess**

A run of a job that declares `[postprocess]` (convention §7.9) has these
fields in `GET /jobs/{name}`. For a job without the script, `postprocess`
and `location.data` are null.

| Field | Contents |
|---|---|
| `postprocess.at` | When the last postprocess ended, or null |
| `postprocess.error` | The diagnostic of the last postprocess when it failed, otherwise null |
| `postprocess.data_at` | When the data in `location.data` were written, or null when the run has no data |
| `location.data` | The data directory. The Agent reads the files directly from disk. |

A `postprocess.error` beside a `data_at` means that the last postprocess
failed and the data are the output of an earlier one. A run reads
`Postprocess failed` after a failed postprocess, and its `error` has the same
diagnostic. An accepted regeneration changes the status and clears `error`.
`postprocess.error` stays until a postprocess succeeds.

For a run that ended before its job declared the script, the three
`postprocess` values are null.

The status says which step is in progress: `Postprocessing` or `Reporting`.
For a campaign run, the Agent follows each member under its job.

**Regenerating a report** takes the `Regenerate` button's path, for a job run
(convention §7.3.2) or a campaign run (§8.3): the report is marked due and the
refresh tick runs it. The route answers **`202` as soon as the report is due**.
Generation can take up to the ten-minute report timeout. A request with
`{"postprocess": true}` can also take the postprocess timeout, one hour by
default.

```json
{ "run_id": "41", "report_running": true,
  "location": { "report": "/abs/solver-gpu/report/41.txt" },
  "follow": "/jobs/solver-gpu" }
```

Read the route in `follow` until that run's `report_running` is false.
Check the latest `location.report` and the outcome. A job run reads
`Succeeded`, or `Report failed` with its `error`. A campaign's
top-level `error` can be null even when its status is `Report failed`. Read
`report.error` in the file at `location.record` for a failure of its own
report script. Older files may survive a failed regeneration (§11 of the
convention).

An unknown experiment or run returns `404`. An ineligible run, locked
report or generation already in progress returns `400`. A job run is
eligible when it reads `Succeeded`, `Report failed` or `Postprocess failed`.
A run that reads `Failed`, `Cancelled`, `Launch failed` or `Deploy failed`
is not eligible, because its execution did not complete. cocoa does not
record who requested regeneration (convention §7.3.2).
The MCP binary has no tool for this route.

For a campaign, `{"members": true}` regenerates the member reports before
the aggregate report (§8.3). The response is `202` and `report_running`
covers both steps. The Agent can inspect each member through
`GET /jobs/{job}`. An empty body or `{"members": false}` requests only
the aggregate report.

cocoa returns `400` if a member is ineligible, a required report is
locked or the request specifies `members: true` for a job. If a member
report fails after acceptance, the member and the campaign show
`Report failed`.
The previous campaign report remains unchanged.

**Regenerating with the postprocess.** The optional boolean `postprocess`
selects the mode for a job that declares `[postprocess]` (convention §7.9).

| Target | Body | cocoa runs |
|---|---|---|
| Job run | empty, `{}` or `{"postprocess": false}` | `report` only, on the data the run has |
| Job run | `{"postprocess": true}` | `postprocess`, then `report` |
| Campaign run | `{"members": true}` | Each member's `report`, then the campaign's |
| Campaign run | `{"members": true, "postprocess": true}` | `postprocess` for each member that has one, each member's `report`, then the campaign's |

The default never starts a postprocess. cocoa returns `400` in these cases:

- `postprocess` is not a boolean.
- `{"postprocess": true}` targets a job without a postprocess script.
- `{"postprocess": true}` targets a campaign run without `"members": true`.
- `{"members": true, "postprocess": true}` targets a campaign run of which
  no member's job has a postprocess script.
- A report-only request targets a job run that has no data.
- `{"members": true}` without `postprocess` targets a campaign run of which
  a member has a postprocess script and no data.

In the last two cases the error names the mode to use. A campaign request
without `members` runs only the campaign report and has no data requirement.

The `202` response is the same in both modes. Follow `status` and
`postprocess` in the route in `follow`. After a failed postprocess, cocoa
runs no report. The earlier data and the earlier report stay on disk. If a
member postprocess fails, that member reads `Postprocess failed` with
`postprocess.error` under its job, and the campaign reads
`Postprocess failed`. The workbench notice identifies the member.

**Locking a report** takes the `Lock` button's path (convention §7.3.3):
`POST /experiments/{name}/runs/{run_id}/report/lock` with `{"locked": true}`
or `{"locked": false}`, for a job run or a campaign run. It answers `200` with
the state the report is now in:

```json
{ "run_id": "41", "report_locked": true }
```

Repeated requests for the current lock state have no effect. cocoa returns
`400` for a missing or invalid boolean, an unavailable report or a report
in progress. Unknown experiments and runs return `404`. A lock blocks
regeneration and deletion until removed. The Agent may change a lock
only at the Human's explicit request.

**Cancelling a run**

The Human confirms cancellation in the workbench. The Agent route has
no confirmation step. A campaign request targets every cancellable member.
A request for one member under its own job leaves the other calls running.
The response is `202` on acceptance (§7.4).

```json
{ "run_id": "41", "follow": "/jobs/solver-gpu" }
```

The Agent follows the route in `follow` for the final outcome. A run can
finish before cancellation takes effect. Only a poll can confirm
`Cancelled`. The run record does not identify who requested cancellation.

A job still deploying, waiting for a submission ID, already cancelling or
finished cannot be cancelled. A failed cancellation script leaves the
status unchanged. A campaign must be `Starting` or `Running`. If a member
cannot be cancelled, the error identifies that member. The Agent checks
each member because other cancellation requests may have succeeded.

**Errors**

The socket returns the workbench diagnostic in `error`. A rejected
operation returns `400`. A missing experiment or run returns `404`.
A lookup under the wrong experiment type identifies the correct route.
A start or cancellation timeout returns `503` (§43.3).

## 43.5 The MCP binary

`cocoa-mcp-server` exposes a subset of the routes over JSON-RPC on stdio.
The tools are `cocoa_help`, `cocoa_open`, `cocoa_list_jobs`,
`cocoa_list_campaigns`, `cocoa_job`, `cocoa_campaign`, `cocoa_start`,
`cocoa_cancel`, `cocoa_lock_report`, `cocoa_regenerate_report` and
`cocoa_send_mail`. `cocoa_start` takes an optional `target_cluster`
string and forwards it only when given, so a job start without it gets the
socket's `400`. `cocoa_regenerate_report` sends the report route's
request, with `members` and `postprocess` false unless the Agent sets them.
Listing open workspaces requires a direct socket request.

Each request carries the server's working directory as `X-Cocoa-Directory`
(§43.4). After a successful `cocoa_open`, the requests carry the directory that
it opened instead, until the server exits.

`cocoa_open` takes an absolute `path`, or uses the working directory. When the
socket answers, it is `POST /workspaces`. When the socket does not answer, it
first starts cocoa with that directory as an argument. It runs `COCOA_APP` if
that is set, otherwise the installed app: `cocoa` on the `PATH`, or `open -a
cocoa` on macOS. It adds `--profile <name>` when the socket is the named
profile's `cocoa-<name>.sock`. The app starts detached, in a process group of
its own with no stdio, so it outlives the Agent's session and prints nothing
into the JSON-RPC stream. It starts without an inherited
`ELECTRON_RUN_AS_NODE`, which an editor's terminal leaks and which turns
Electron into Node. The tool then waits for the socket, at most 30 s, and sends
`POST /workspaces`. Every other tool's not-answering error names `cocoa_open`.

The MCP subset it needs (initialize, tools/list, tools/call,
one JSON message per line) is written out by hand rather than taken from an SDK.

`cocoa-mcp-server --help-ai` prints the GitHub and raw URLs for
[manual.ai.md](../../../manual.ai.md). The MCP initialization instructions
and the `manual` field in `GET /help` also link to this document. The
server links to the repository so the Agent can read documentation updates
without reinstalling the binary.

The binary lives in its own Rust crate, `cocoa-mcp/`. Build it there
with `cargo build`. Its direct dependencies are `curl` and `serde_json`.
It communicates with the workbench through the socket protocol. Its tests
use a stub socket to check requests and responses independently of Electron.

## 43.6 What is not here

The socket has no separate approval, notification or authentication step.
Local filesystem permissions restrict access. The run record identifies
who started the run (§10.6). Only the Human can close windows. The
interface has no event stream.
