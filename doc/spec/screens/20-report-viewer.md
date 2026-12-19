# 20. Report Viewer

The Human selects **Open** on the run page (§17.5) to view the HTML
report in a sandboxed frame. The report script determines its content and
styling (convention §11). The run page displays plain text directly. The
viewer also supports plain text when restoring a saved address from an
earlier session (§20.3).

**The frame is the boundary.** The body goes into an `<iframe>` by `srcdoc`,
with `sandbox="allow-scripts"` and nothing else. `allow-scripts` is granted so
that a charting report — the common case for a benchmark — works at all.
`allow-same-origin` is deliberately withheld: without it the frame is an opaque
origin, so the report cannot reach cocoa's storage, its DOM, or `window.cocoa`.
A report is a file some experiment's script wrote, and it is treated as
untrusted input, not as part of the application.

The report's text is not part of the world (§10.5). The viewer asks for it by
run, and the read happens then, so a file deleted or broken since the last tick
raises its error at the moment the user asks to see it.

A report can be regenerated while the viewer shows it (convention §7.3.2,
§8.3). While the run's report is `Generating` (§10.5), the viewer keeps the
report it has read. When the new report lands, the viewer reads the file again
and shows the new one in its place; if that read fails, it shows the error.

The viewer opens in the full main-content area.

## 20.1 Header

Show:

- Breadcrumbs.
- Report title.
- Run ID or human-readable run time.
- `Source` / `Rendered` toggle, for an HTML report.
- Copy button.
- Wrap Lines toggle, while text is shown.

There is no `Open in Browser`: the report renders here, in full.

## 20.2 Search

Provide:

- Search input.
- Match count.
- Previous match.
- Next match.

P0 does not require advanced syntax or regex.

Search is case-insensitive by default.

Exact visual text highlighting is optional, but match counting must work.

## 20.3 Text Body

An HTML report's source, or a plain-text report addressed directly.

Requirements:

- Read-only.
- Selectable.
- Monospace.
- Vertically scrollable.
- Supports very long lines.
- Wrap toggle, off by default.
- Does not edit backend data.

With wrapping off, rows are uniform height, so only visible rows need laying
out. A report of several thousand lines must stay responsive (§35).

Do not display the report inside a small modal.

## 20.5 HTML Body

The page renders the report whole, in the sandboxed frame described above,
taking the full main-content area; the report scrolls inside it. `Source`
swaps the frame for the file's text (§20.3), so search and copy work on an
HTML report too, and `Rendered` swaps it back.

Do not render a subset of HTML, or restyle it. A partial rendering of an
unknown stylesheet looks like a broken report, not a simplified one: the frame
renders the file as the browser engine would anywhere else.

## 20.4 Copy

`Copy` copies the complete report text to the clipboard.

Show a small temporary confirmation such as:

```text
Report copied.
```
