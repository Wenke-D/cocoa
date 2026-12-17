# Bundled example experiments

These folders are real cocoa experiments in miniature: each one has a
`cocoa.toml` manifest and its own scripts, and the app runs them exactly like
any other folder — no cluster needed. Opening this directory lets you watch the
engine's true behaviour end to end: launches, polls, reports, cancellations,
UNREACHABLE recovery, and campaign fan-out.

## Using them

```bash
cd cocoa-electron && npm run dev
```

Click **Open Folder** and pick this `examples/` directory. cocoa finds the five
experiments below it ([convention §5](../doc/spec/convention/05-workspace.md)).

The scripts simulate a scheduler with timers, so statuses advance on their own
while the app polls every few seconds.

## What each folder demonstrates

| Folder | Behaviour |
|---|---|
| `jobs/solver-gpu` | Healthy job. `PENDING` → `RUNNING` (15 s) → `COMPLETED` (30 s) → report. Its report has both formats, each for its own reading: a one-line verdict in `.txt`, shown on the run's page as it is, and the long read in `.html`, opened from there (convention §11). It attaches its status history as `history.csv`; its `visualize` opens the HTML report in the browser. Its `mail` sends the verdict as the subject and the text report as the body. Choose `local` or `beta` at Launch. Both are simulated on this computer. Its check compares `deployed/<target>/solver.cfg` with `solver.cfg`: the first start deploys (`DEPLOYING`, 2 s), later ones launch at once, and editing `solver.cfg` makes the next start deploy again — or be refused with `CONFLICT` while one of its runs on that target is still active. |
| `jobs/flaky-solver` | Same lifecycle, but between 5–10 s the poll reports `UNREACHABLE` (`squeue: connection timed out`), then recovers. Its report is HTML only, so the run's page shows just the button that opens it. |
| `jobs/failing-solver` | Launch with `mode=fail` and the poll reports `FAILED` at 8 s, with the reason. The run ends `FAILED` there: its execution failed, so cocoa runs no report for it. Launch with `mode=ok` and the run completes and gets a plain-text report, shown on the run's page. |
| `jobs/postprocess-solver` | Job with a `[postprocess]` script (convention §7.9). The run completes at 10 s. The postprocess then takes 2 s and writes `residuals.csv` and `summary.json` to the run's data directory, and the report reads only those data. The run's page has a `Data` row, and **Regenerate** has two modes. **Report only** keeps the `data reduced` time in the report, and **Postprocess and report** gives a new time. Launch with `reduce=fail-once` and the first postprocess fails: the run ends `POSTPROCESS_FAILED` with no data and no report. **Postprocess and report** then carries it to `SUCCEEDED`. |
| `campaigns/nightly-benchmark` | Fans out to three instances (one `solver-gpu` on each target, one `flaky-solver`) at once and produces a campaign report when all members succeed. Its `mail` carries that report. |

The submitted ids look like `slurm-<run id>`; the mock poll reads each run's
record and derives its status from how long ago it started. Cancelling a run
moves it to `CANCELLING`, and the next poll confirms `CANCELLED`.

Everything the mock scripts write lives inside the folder's own `runs/` and
`report/` directories, exactly like a real experiment — and, for
`solver-gpu`'s deploy, its `deployed/` directory, the "intended place" a real
deploy would copy to on a cluster.
