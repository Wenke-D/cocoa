# Driving the built app

`npm run drive` launches the **built** app under Playwright, on a scratch copy
of `examples/` in `.drive/` and with a data directory of its own, so it cannot
disturb the real session. Screenshots land in `.drive/shots/`; renderer console
errors are reported at the end, including when the scenario fails. Scenarios
live in `scripts/scenarios/` and are plain modules exporting
`run({ page, app, shot, log, wait_text })`. Rebuild before driving — it runs
`out/`, not the dev server.

Scenarios that exist today: `agent.mjs`, `campaign-child.mjs`,
`cancel-campaign.mjs`, `cancel.mjs`, `deploy.mjs`, `empty-states.mjs`,
`events.mjs`, `gallery.mjs`, `history.mjs`, `mail.mjs`, `notice.mjs`, `open-folder.mjs`,
`persistence.mjs`, `postprocess.mjs`, `regenerate-campaign.mjs`, `report.mjs`,
`rerun-call.mjs`. `postprocess.mjs` adds a `[postprocess]` script to its copy of
`solver-gpu`, because the library has no job with one.
`agent.mjs` needs the MCP binary (`cargo build` in `cocoa-mcp/`), and
`empty-states.mjs` needs `COCOA_BOOTSTRAP_DELAY_MS=2500`. `mail.mjs` starts a
stand-in for Resend and points the app at it with `COCOA_RESEND_URL`, so it
mails nobody.

A scenario may export two settings for its launch:

- `open`: the directories on the command line, relative to the library. The
  default is the library itself, and `[]` opens nothing.
- `folders`: the experiments that the library copy holds. The default is all.

A scenario may also call `relaunch(directories)`, which quits and starts again
on the same data directory. That is the only way to drive what is supposed to
survive a launch. `DRIVE_PACKAGED=1` runs any scenario against the packaged
`.app` instead of the dev binary.

`COCOA_BOOTSTRAP_DELAY_MS=<n>` holds the bootstrap answer for n ms — the only
way the renderer's sub-second Starting state (§12) can be seen or driven.

`DRIVE_HEADLESS=1` opens the window without showing it (`COCOA_HIDE_WINDOW` on
the app side). Playwright drives the page over CDP and screenshots it the same
way, so nothing is lost but the view — and sweeping every scenario stops taking
the focus eleven times in a row, which made the machine unusable while it ran.
Off by default, because watching it is the point.

This is a verification tool, not a test suite. Scenarios are written to be
watched and to leave screenshots, and they are not run by `npm test` — an
Electron launch per scenario is too slow and too environment-dependent.
