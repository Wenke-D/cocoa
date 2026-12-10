# 32. Persistence

cocoa keeps the arrangement of its windows, separately for each workspace
(convention §5). It lives in two places:

- The renderer keeps its layout in localStorage (`ui_state.ts`), under a key
  that contains the directory. It writes once, as the page unloads.
- The main process keeps `session.json` in Electron's `userData` directory
  (`src/main/shell/session.ts`): the geometry of each workspace's window, and
  the directories that were open.

```json
{
  "open": ["/abs/experiments"],
  "windows": {
    "/abs/experiments": { "size": { "width": 1280, "height": 820 }, "position": { "x": 40, "y": 60 } }
  }
}
```

Persist:

- Sidebar width, and the Explorer's divider.
- Report wrap setting.
- Window geometry.
- The open directories.

A directory without a layout of its own starts from the layout that earlier
builds stored for the whole application, or from the defaults.

cocoa writes the geometry when a window opens and when it closes. Nothing
tracks resizes as they happen.

**A launch opens the directories that were open when cocoa quit**, then the
directories on its command line. Closing one window of several takes its
directory off the list. Closing the last window quits cocoa, so its directory
stays on the list. A directory that cannot open is named in a notice, and
leaves the list. If nothing opens, cocoa shows one window without a workspace
(§12).

Do not persist:

- **Where the user was.** Every window opens on the Explorer with nothing
  selected. A day later nobody remembers where they were, and the page that
  helps is the list of experiments. The route, the sidebar's view and whether
  it was open are session state.
- Anything about runs. The experiment folders hold their own records.
- Overlays. A modal is an action, not a place (§9).
- Transient notices.
- Parameter drafts. A draft survives a failed submission (§31) and nothing
  longer.

**What comes back is untrusted.** A file may be older or newer than this
build, or edited by hand. Everything loaded is sanitized: out-of-range values
are clamped, and unknown fields are not read. A file that does not parse gives
the defaults.

`store.json` and `window-state.json` from earlier builds are not read. They
stay where they are.

## 32.1 Mail settings

The main process also keeps `mail.json` in `userData`
(`src/main/mail/settings.ts`), for the Settings pages (§46):

```json
{
  "key": "<the Resend API key, encrypted>",
  "from": "cocoa <cocoa@example.org>",
  "recipients": { "/abs/experiments/solver-gpu": ["ada@example.org"] }
}
```

`key` is the API key encrypted with Electron's `safeStorage`, which uses the
operating system's key store, then written as base64. It opens only for this
user on this computer. When the system offers no encryption, the key is
refused and not written. `recipients` is keyed by the experiment folder's
canonical path. The file is per profile, as `session.json` is, and it is
written with mode `0600`.
