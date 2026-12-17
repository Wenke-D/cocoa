# cocoa instructions for the Agent

The **Human** defines the question, parameters and scope. The **Agent**
executes the requested work, reads the reports and returns the results.
The Human decides whether to run additional experiments.

## Before starting

1. The Agent reads [Working with an Agent](https://github.com/Wenke-D/cocoa/blob/main/doc/manual/agents.md)
   for permissions, workspace selection and run management.
2. Before making changes, the Agent also reads
   [Writing a job or a campaign](https://github.com/Wenke-D/cocoa/blob/main/doc/manual/authoring.md)
   for [scope and reuse](https://github.com/Wenke-D/cocoa/blob/main/doc/manual/authoring.md#choosing-the-scope),
   parameters, scripts and [report design](https://github.com/Wenke-D/cocoa/blob/main/doc/manual/authoring.md#8-what-a-report-should-say).
3. For live state, the Agent calls `cocoa_help` first. The
   [overview](https://github.com/Wenke-D/cocoa/blob/main/doc/manual/overview.md)
   explains the experiment model.

## Execution rules

- The Agent uses cocoa to start, monitor, cancel and report on runs.
  Direct submission or cancellation with `sbatch`, `scancel` or `ssh` is
  prohibited. A requested smoke test runs as a small cocoa job.
- If cocoa is unavailable or the workspace is closed, the Agent opens the
  project's experiment folder with `cocoa_open` and informs the Human.
  The Agent leaves the window open and never restarts or replaces a running
  instance. Only the Human closes windows.
- For a job, the Agent reads `target_clusters` from `cocoa_job` and passes
  the chosen name as `target_cluster` alongside `parameters` in `cocoa_start`.
  For a campaign, the plan supplies `target_cluster` alongside `job` and
  `params` for every call. Each job script reads `COCOA_TARGET_CLUSTER`.
- The Agent keeps each job or campaign focused on one question. Only
  choices relevant to the current experiment belong on the launch form.
  A new purpose generally calls for a new experiment folder.
- The Agent edits the experiment in its folder and summarizes the changes.
  The job's `check` and `deploy` scripts handle preparation. The Agent treats
  `runs/` and `report/` as read-only.
- The Agent writes report scripts that use plain text for simple checks
  and HTML with charts first for comparisons and trends. The script saves
  raw measurements as attachments and omits raw data tables from HTML.
  The HTML is self-contained: it embeds its charts and images and links to
  no attachment or data file.
  The Agent includes analysis only at the Human's explicit request.
- When a report needs expensive data processing, the Agent puts that
  processing in the job's optional `postprocess` script. The report script
  reads the result from `--data-dir`. Report regeneration with
  `cocoa_regenerate_report` runs the report only, unless the request sets
  `postprocess` to true.
- After a write timeout, the Agent checks the run history before retrying.
  The original request may still complete.
- The Agent may cancel a run the Human identified for cancellation or a
  malfunctioning run the Agent started. The Agent reports the run ID,
  reason and confirmed outcome.
- Locking or unlocking a report, enabling email and sending email each
  require an explicit request from the Human. Only the Human configures
  the mail account and recipients.

The [convention](https://github.com/Wenke-D/cocoa/blob/main/doc/spec/convention/README.md)
is authoritative for the experiment folder and script interfaces.
