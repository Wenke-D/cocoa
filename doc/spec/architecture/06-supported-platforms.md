# 6. Supported Platforms

## 6.1 Mandatory

The application must run and build using:

```bash
npm install
npm run dev            # electron-vite, hot reload in the renderer
npm run build          # type-check and bundle main, preload, renderer
npm run package        # electron-builder, an installable cocoa.app
```

on:

- macOS on the developer's native architecture.
- Linux on the developer's native architecture.

The implementation must not contain architecture-specific code that prevents
either Apple Silicon or Intel macOS builds.

The application is one process per profile, with one window and one engine per
workspace (convention §5). `cocoa [--profile <name>] [directory ...]` opens each
directory. A second launch gives its directories to the running cocoa and
quits. Without a directory, it brings the running cocoa to the front. The
instance lock follows `userData`, so a drive run's private profile runs
alongside a real cocoa rather than refusing to start.

`--profile <name>` (or `--profile=<name>`) starts a named profile: `userData`
moves to the default directory with `-<name>` appended
(`~/.config/cocoa-<name>` on Linux), and with it the session (§32) and the
lock. The agent socket becomes `cocoa-<name>.sock` (§43.2), and each window
title ends with `cocoa (<name>)`. Two profiles therefore run side by side.
`alors dev` is the `dev` profile, so a dev build opens beside an installed
cocoa. A name is letters, digits, `-` and `_`. Any other name refuses the
launch rather than open the default profile.

A profile separates cocoa's own state, not the experiment folders. The rule
against overlapping workspaces holds in one profile only: a directory that is
open in two profiles is polled, reported and started from by both, and two
starts can take the same run id. Look at a shared directory from the second
profile. Act on it from one.

## 6.2 macOS Requirements

On macOS:

- Use the normal operating-system window frame and title bar.
- Do not implement a custom frameless title bar.
- Respect Retina/HiDPI scaling.
- The application menu carries no workbench commands for now — it is the
  platform's minimum: the Edit roles, which are what wire up the clipboard on
  macOS, and Quit. Other platforms get no menu at all. If commands return, they
  declare platform-aware `CmdOrCtrl` accelerators, and a menu pick and a click
  must route through the same operation (§25).
- Closing the window quits the app — cocoa deliberately breaks with the macOS
  stay-in-the-dock convention. Cocoa is its window: a windowless engine would
  keep refreshing and answering the agent socket with nothing watching it.
- Do not assume `/home/...` paths.
- Do not depend on Bash-specific commands.
- Do not depend on Homebrew packages to run the application.
- The application must remain usable at 100%, 150%, and Retina scaling.

## 6.3 Linux Requirements

On Linux:

- The same source tree must build without UI forks.
- Do not hardcode macOS-specific paths or keyboard labels.
- Support normal window resizing.
- Preserve the application's main two-column structure at small sizes.
- Document any required distribution packages in the README.

## 6.4 No Browser Target

cocoa is a desktop application. The renderer is a web client, but it is not a web
page: it depends on the main process for every fact it shows and every operation
it performs, and that process spawns local scripts against local folders. There
is no hosted build and none is planned.
