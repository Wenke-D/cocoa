# 37. Testing

Tests run under vitest against **real temp folders and real executable
scripts** — never mocks of the filesystem or of a process. The shared fixtures
live in `cocoa-electron/tests/fixtures/` (see its README); a suite copies one,
points it at a scratch store, and drives it.

The end-to-end scenarios began as ports of the first implementation's suite;
the questions outlived it.

Current coverage: 195 cases across 18 files — `engine`, `manifest`, `template`,
`invoke`, `status`, `store`, `words`, `world`, `operations`, `races`, `sync`,
`notices`, `uiState`, `agent`, `state.svelte`, `example-library`.

## 37.1 Engine Tests

At minimum, test:

1. Starting a Job creates a `Starting` run.
2. Advancing a Job moves it from `Starting` to `Running`.
3. Cancelling a Job moves it through `Cancelling` to `Cancelled`.
4. Starting a Campaign dispatches one run per plan call, all active at once.
5. Every run a Campaign dispatches also appears in the referenced Job's own history,
   stored exactly once, with `RunOrigin::CampaignStep`.
6. A plan may reference the same Job several times; each call gets its own run
   and its own parameters.
7. A failed child does not stop its siblings; the Campaign stays `Running` until
   every child is terminal, then becomes `Failed`.
8. A Campaign whose plan references an invalid or missing Job fails to start and
   dispatches nothing.
9. Cancelling a Campaign cancels exactly its still-active children, leaves finished
   children intact, and leaves unrelated runs of the same Jobs untouched.
10. Cancelling one child run does not cancel the Campaign run or its siblings.
11. Query failure does not overwrite the last known execution status.
12. Report generation changes report state to Available.
13. Starting a Job while runs are active always succeeds and creates an
    independent run.
14. A Job run whose execution fails ends `Failed`: no postprocess, no report
    and no mail run for it, and a request to regenerate is refused
    (convention §7.3.1).
15. Each step that fails ends the run in its own status: `Deploy failed`,
    `Launch failed`, `Postprocess failed`, `Report failed` (convention §9).
16. A settled Campaign run reads the earliest step that failed in any member,
    and `Member missing` when a member's run cannot be found (convention
    §9.1, §9.2).
17. A record with `ERROR` or `ANALYZING` from an earlier version opens with
    today's statuses (convention §9.3).

For a Job that declares `[postprocess]` (convention §7.9), also test:

18. A Job without `[postprocess]` runs as before, and its scripts get no
    `--data-dir`.
19. The first completion runs the postprocess and then the report.
20. Report-only regeneration does not run the postprocess, also after a
    close and reopen. On a run with no data, cocoa refuses it.
21. Regeneration with the postprocess replaces the data. A failed
    postprocess keeps the earlier data and the earlier report, and no
    report runs.
22. After a report failure, report-only regeneration needs no postprocess.
23. A postprocess that ended before a close does not run again on reopen.
    One that the close interrupted does.
24. The three campaign regeneration modes, also on a campaign that mixes
    jobs with and without a postprocess.
25. The lock refuses both modes. Mail, Visualize, Save as and deletion keep
    their rules.
26. A postprocess in progress does not delay the refresh, the polls or the
    reports of other runs.

## 37.2 Route Tests

Test:

- Selecting an entity opens its overview.
- Opening a Job run produces the correct route.
- Opening a Campaign child run preserves Campaign context and Explorer selection.
- Opening the same run from the Job's history yields `JobRunDetail` and selects
  the Job instead — same run record, different context.
- Opening and closing a report returns to the correct parent.
- Missing entity and missing run routes recover without panic.

## 37.3 Sync and Protocol Tests

Test:

- A rebuild with no change produces only the `refreshed` heartbeat.
- A `last_successful_query` stamp moving on its own produces no upsert.
- One logical operation produces one batch.
- A removed entity produces a `removed` event, and its runs go with it.
- A restored layout or `session.json` that is stale, malformed, or hand-edited comes back
  sanitized rather than rejected (§32).

## 37.4 Build Checks

The repository should pass:

```bash
npm run gate       # format:check → lint → check → test, cheapest failure first
npm run build      # the three bundles
```

or each on its own:

```bash
npm run format:check   # prettier
npm run lint           # eslint, with type-aware rules
npm run check          # svelte-check on the renderer, tsc --noEmit on main + preload
npm test               # vitest
```

Run these on both macOS and Linux where CI is available.

Three ESLint rules are on for a reason rather than by default:

- `no-floating-promises`, because an unawaited engine call runs unobserved and
  its failure vanishes (§26.2), and `no-misused-promises` with it.
- `curly: all`, so a body always gets braces and Prettier then always puts it
  on its own line. `if (x) return` reads as one thought and hides that it is
  two — the condition, and what happens — and a body on its own line is also
  what leaves room to add to it without restructuring first.

One is off for a reason: `require-await`, because here `async` is usually the
*contract* — an IPC handler answers a promise, a `Turn` takes one — and a body
that does not await yet is not a defect.

---

## 37.5 What the suites actually cover

`npm test` — vitest, about 450 cases, about 90 seconds, no mocks of the filesystem or of
`child_process`: every scenario writes real folders and real executable
scripts into a temp directory and lets the engine spawn them.

The suites mirror `src/`: the tests of `src/main/engine/job/start.ts` are
`tests/main/engine/job/start.test.ts`, and a file with no tests has no suite.
Renderer suites live under `tests/renderer/` and are type-checked by the web
config, since the modules they reach live in a window.

| Directory                       | Covers                                                                                                                                                                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/main/engine/`            | End-to-end tests with fixture folders cover job and campaign operations, checks, deployments and per-job locking (§7.5, §7.6), workspace scans, initial run loading, experiment names and kinds, shutdown, deletion (§12.1), pending launches, refreshes and asynchronous polling, postprocessing and reporting (§27.3). `job/postprocess.test.ts` and `data_dir.test.ts` cover the optional postprocess step (convention §7.9). |
| `tests/main/bridge/`            | What the renderer can ask for (`operations.ts`), the refresh gate, the world diff (`sync.ts`) and which failures are worth a notice.                                                                                                        |
| `tests/main/agent/`             | The agent interface (§43), every route over a real Unix socket with a real HTTP client.                                                                                                                                                    |
| `tests/main/workspace/`         | Which directories may open side by side, which workspace a request is for, and the directories on a command line.                                                                                                                           |
| `tests/main/shell/`             | What a relaunch makes of the window state, and the session's round trip through disk.                                                                                                                                                       |
| `tests/renderer/src/`           | The renderer's state, compiled as runes — applying events, recovering a lost address, notices, navigation, the modals, the history's prefill — and the journal's sentences, formatting, tones and the stored arrangement.                   |
| `tests/shared/`                 | A parameter's shape: what a value of each shape may be, and its wire form.                                                                                                                                                                  |
| `tests/example-library.test.ts` | The bundled `examples/` library end to end.                                                                                                                                                                                                  |

The renderer suites cover what the state *holds*, not what it *notifies*:
`$effect` does not schedule without a DOM, and `$derived` recomputes instead of
caching, so a lost reactive notification passes every assertion there. That
failure mode is caught where it shows, by the drive scenarios.

The fixture experiment folders are **real folders in the repository**:
`tests/fixtures/job` and `tests/fixtures/campaign` (see their README).
`tests/fixtures/postprocess` holds two scripts that `postprocess_job_folder`
copies over a `job` copy to give it a `[postprocess]`: the postprocess
answers from `postprocess-state`, `postprocess-value` and `postprocess-hold`
files and counts its invocations in `postprocesses`. Tests copy
one per scenario and rename it in the copy, so one folder serves twenty-odd
cases. The `job` fixture answers from a `poll-state`/`report-state` file and
the `campaign` fixture plans from a `plan-lines` file, so most tests change
behaviour by writing data, not by rewriting a script; a test whose _subject_
is a broken script still overwrites that one script in its copy. They sit
beside the suites rather than in `examples/`, which is a library to be shown,
not apparatus: `tests/example-library.test.ts` walks `examples/` expecting the
five demonstration experiments.

`tests/support/` holds the helpers, one file per kind: temp dirs, files,
fixtures (`job_folder`, `postprocess_job_folder`, `campaign_folder`,
`plan_lines`), the engine (`settle`, `refresh_to_rest`), run paths, and the agent's socket harness. Two things they are
careful about, both of which bite otherwise: temp dirs are `realpath`-ed (on
macOS `/var` is a symlink and the engine keys state by the canonical path),
and `hand_edit` pushes the file's mtime forward so a simulated hand-edit is
distinguishable from the engine's own write in the same millisecond.