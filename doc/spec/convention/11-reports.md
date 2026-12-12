# 11. Reports

For a completed job, report generation follows the sequence
`COMPLETED` → `ANALYZING` → `SUCCEEDED`. If generation fails, the
status becomes `ERROR`. Successful regeneration restores `SUCCEEDED`
without rerunning the job (§7.3.2).

A failed job retains status `FAILED`. Its `report` field tracks generation
separately as pending, generated or failed (§7.3.1).

A report is `report/<run_id>.txt`, `report/<run_id>.html`, or both. cocoa
checks that the script exited successfully and at least one file exists.
It does not check the verdict or the age of the files.

Regeneration empties the attachment directory (§7.3) but leaves the
existing text and HTML in place for the script to overwrite. Update every
format the script produces. A failed regeneration can leave an older
report or partial output on disk. Check the latest report outcome before
using a file. For a `FAILED` job, inspect `report.error` in the record.
For a completed job, inspect its status and `error`. A campaign keeps
its own report outcome in `report` (§8.3).

A cancelled job gets no automatic report. A legacy `FAILED` record
without a `report` field can be reported by hand (§7.3.1).

## 11.1 Which format, for what

The two formats are for two kinds of reading, and the run's page treats them
so (screens §17.5):

- **Plain text is the quick answer** — a verdict, a few numbers, what someone
  checks at a glance. It is shown on the run's page as it is, with no page to
  open in between; past a dozen lines or so it scrolls inside its box, so keep
  it short.
- **HTML is the long read** — the analysis, its tables and plots, what someone
  sits down with. It is one button away: `Open` shows it in the app's report
  viewer (screens §20), rendered in a sandboxed frame, its source one click
  further for search and copy.
- **Both**: the text is the verdict — did the checks pass, is the number
  within bounds — and the HTML is the reading behind it. The text is on the
  page, `Open` beside it.

A report that only has something to say at length can be HTML alone; one
with nothing to say at length, text alone.

Attachments are any kind of file, so they are the system file manager's to
show: the UI offers to open their directory there. It also offers to save a
copy of a run's report, files and attachments, into a new folder the person
picks, outside cocoa's reach.

A folder with a `[visualize]` script gets one more action on a reported run:
`Visualize`, which starts that script on it (§7.7, §8.4) — for whatever
looking at a run takes beyond reading.
