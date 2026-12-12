# Test fixtures

Two experiment folders that exist to be _driven_, not demonstrated: the
automated suites copy them into a temp directory and run the engine against the
copy. They are real folders with real executable scripts, so you can also
open a copy and watch cocoa work on it by hand.

They live here, beside the suites, rather than in the demonstration library at
`examples/`. That library is a thing to be _shown_ — a user opens it
and watches a run go by. These two are apparatus.

## `job/` — manifest name `fixture-job`

Driven by state files, neither of them committed; a test writes the ones it
needs after copying.

- `poll-state` — one status word, plus an optional reason, that the poll reports
  for every submission. Default `RUNNING`.
- `report-state` — `fail` makes the report script exit 1.
- `check-state` — what the check answers, word and optional reason. Default
  `CURRENT`; `STALE` makes the next start deploy.
- `deploy-hold` — while it exists the deploy waits, holding its runs at
  `DEPLOYING`. `deploy-state` set to `fail` makes the deploy exit 1. A deploy
  appends one line to `deploys`, so a test can count them, and one that lands
  writes `CURRENT` into `check-state`.

## `postprocess/` — what a job adds to have a postprocess

Not a folder of its own: two scripts that `postprocess_job_folder` lays over a
copy of `job/`, with a `[postprocess]` table added to the manifest.

- `postprocess.sh` appends the run id to `postprocesses`, so a test can count
  the attempts. It writes a half-made file into the directory it is given at
  once, and waits while `postprocess-hold` exists. `postprocess-state` set to
  `fail` makes it exit 1. One that lands writes `residuals.csv` with the value
  in `postprocess-value` (default `1`).
- `report.sh` replaces the job's: it writes the report from `residuals.csv` in
  its `--data-dir`, or `no data` when there is none. `report-state` works as
  in `job/`.

## `campaign/` — manifest name `fixture-campaign`

Driven by `plan-lines`: one planned call per line, as the JSON object the plan
contract expects.

## How one folder serves many tests

The manifest name is rewritten on copy (`fixture-job` → whatever the test calls
it), which is how one folder serves twenty-odd scenarios and how the
duplicate-name case gets two folders that claim the same name.

A test whose subject is a _broken_ script — a launch that exits 1, a poll that
cannot reach the cluster — overwrites that one script in its copy. The failure
is what the test is about, so it belongs in the test, not in here.

Used by `tests/support/fixtures.ts`.
