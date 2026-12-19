# Running experiments in the workbench

This guide covers the desktop controls available to the **Human**.
The [Agent guide](agents.md) covers the equivalent operations over MCP
and the Unix socket.

## Open a workspace

The Human selects **Open folder** in the Explorer or runs
`cocoa /absolute/path/to/experiments`. Each workspace opens in its own
window. Workspaces cannot overlap.

cocoa scans the workspace root and two levels below it for `cocoa.toml`.
The scan stops at each experiment folder. A campaign and all the jobs it
calls must be visible in the same window.

For a local example, the Human can open the repository's [examples](../../examples/README.md)
folder. The workspace includes three jobs and one campaign.

## Start a run

1. The Human selects a job or campaign in the Explorer and clicks **Launch**.
2. For a job, the Human selects a **Target cluster** and supplies every
   parameter. A single target is preselected. For the bundled `solver-gpu`
   job, try `local` with `nodes = 64` and `gpu = 0`. Try `beta` for a
   second simulated cluster. A campaign chooses a target for each call
   in its plan.
3. If the experiment supports email, the Human can enable **Mail the report**.
   The Human configures the sending account in Settings and recipients in
   the experiment settings.
4. The Human clicks **Launch** on the form to submit the request. A campaign
   can start all planned calls without a separate confirmation.

A new job run may appear while cocoa is still deploying files or waiting
for a submission ID. If deployment would disrupt an active run, the job's
check can reject the request before cocoa creates a run.

### Historical runs in a campaign

A [campaign plan](authoring.md#include-historical-runs) can include existing
results. The **Historical Runs** table opens each original job run. Only
new calls count toward progress. Cancelling or deleting the campaign and
regenerating its members leave historical runs alone.

If a source disappears, the campaign keeps any report it already generated.
The table identifies the unavailable input. Regeneration requires all the
original runs and their reports.

### Reuse parameters

The history row's context menu offers two actions.

| Action | Effect |
|---|---|
| **Refill** | Opens the launch form with the previous values for review or editing. |
| **Start over** | Submits the previous values immediately. |

Both actions reuse the recorded target while the job still offers it.
If the target was removed or the run predates target selection, both actions
open the form and require a new choice, even if only one target remains.
Existing runs continue to use their original targets.

For a campaign member that ended in any status except `SUCCEEDED`, the
Human can use the call's context menu to retry that call. Submitting the
replacement preserves the previous attempt in the job history and leaves
the other members unchanged.

## Monitor or cancel a run

The Human can open a run from the job history or a campaign's list of
calls. cocoa refreshes the workspace automatically. The Human can select
**Refresh now** to request an update. A run's status may take several
refreshes to change while cocoa waits for the scheduler.

| Scope | Action |
|---|---|
| One job run, including a campaign member | The Human selects **Cancel Run** and confirms. |
| A campaign | The Human selects **Cancel Campaign** and confirms. cocoa requests cancellation for each eligible member. |

Cancellation requires a submission ID. A run still deploying or launching
may continue. The next polls establish the outcome, so the Human should
check the final status of each affected run.

Closing a workspace stops monitoring. Submitted work can continue on the
scheduler. On reopening, cocoa resumes polling and generates pending reports.
Closing also stops a postprocess in progress. cocoa runs it again on reopening.
Closing during deployment or launch can interrupt the script and leave the
run in `DEPLOY_FAILED` or `LAUNCH_FAILED`. Closing the last window quits cocoa. The next session
restores the previous workspaces.

## Review a report

The run page displays the plain-text report directly. **Open** displays
the HTML report, with options to search and copy its source.
**Attachments** opens the attachment folder in the system file manager.
**Visualize** starts the experiment's optional viewer.

The Human checks the report for the experiment's result and the measurements
that support it. If a campaign fails, the statuses of its member runs
identify the member and the step that failed. A run whose execution failed
has no report. Its page shows the reason that the poll script gave.

### Regenerate or protect a report

**Regenerate** runs the current report script against an existing run. It
is available for a run that reads `Succeeded`, `Report failed` or
`Postprocess failed`.
On a campaign, **Member reports, then campaign…** regenerates the member
reports first. If any member report fails, cocoa skips the aggregate report.

A job with a postprocess script has a **Data** row on its run page. The row
shows when the run's data were written, opens the data directory and shows
the last postprocess failure. For such a run, **Regenerate** has two modes:

- **Report only** is the default. It runs the report on the existing data
  and never runs the postprocess. It is unavailable when the run has no
  data.
- **Postprocess and report** runs the postprocess again, then the report.
  If the postprocess fails, cocoa keeps the earlier data and the earlier
  report, and the run reads `Postprocess failed`.

On a campaign with such members, **Member postprocessing and reports, then
campaign…** runs each member's postprocess where it has one, then every
member report, then the aggregate report.

Regeneration clears the attachment directory and disables automatic email.
Old text or HTML files can remain after a failure. The Human should check
the latest report status before relying on those files.

**Lock** prevents regeneration and deletion of the associated run.
A locked member report also prevents deletion of its campaign run.

## Repair records manually

Only the Human may edit records manually. The Human must close the workspace
before making repairs because cocoa loads run records when the workspace
opens. The Agent always treats `runs/` and `report/` as read-only.
