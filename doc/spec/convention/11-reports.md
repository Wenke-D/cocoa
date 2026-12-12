# 11. Reports

For a completed job, report generation follows the sequence
`COMPLETED` → `REPORTING` → `SUCCEEDED`. If generation fails, the
status becomes `REPORT_FAILED`. Successful regeneration restores `SUCCEEDED`
without rerunning the job (§7.3.2).

A job whose execution failed has no report. Its status stays `FAILED`
(§7.3.1).

A job that declares `[postprocess]` runs that script before each automatic
report (§7.9). cocoa puts the output of a successful postprocess in
`runs/<run_id>/data/`, and the report reads the data there. The data and the report are separate:

- Regeneration in the default mode runs `report` only and leaves the data
  unchanged.
- A failed postprocess keeps the data of the last successful one. The run
  ends in `POSTPROCESS_FAILED`, and cocoa does not run the report.
- The record field `postprocess` gives the last postprocess outcome in
  `error` and the time the usable data were written in `data_at`.

A report is `report/<run_id>.txt`, `report/<run_id>.html`, or both. cocoa
checks that the script exited successfully and at least one file exists.
It does not check the verdict or the age of the files.

Regeneration empties the attachment directory (§7.3) but leaves the
existing text and HTML in place for the script to overwrite. Update every
format the script produces. A failed regeneration can leave an older
report or partial output on disk. Check the latest report outcome before
using a file. For a job, inspect its status and `error`. A campaign keeps
its own report outcome in `report` (§8.3).

A job run that ended `FAILED` or `CANCELLED` gets no report. A report file
that an earlier version of cocoa wrote for a `FAILED` run stays on disk
(§9.3).

## 11.1 Report formats and attachments

cocoa accepts either format or both. The experiment's report script
determines the content. The Agent follows the [report design
guidelines](../../manual/authoring.md#8-what-a-report-should-say) when
writing job and campaign scripts.

| File | How the Human reads it |
|---|---|
| `report/<run_id>.txt` | The run page displays the text directly, with scrolling after about twelve lines (screens §17.5). |
| `report/<run_id>.html` | **Open** displays the HTML in a sandboxed frame in the report viewer (screens §20). |
| Both | The run page displays the text and provides **Open** for the HTML. |

A report is self-contained. An HTML report embeds its charts and images in
the file. It does not link to attachments, to postprocess data or to other
files of the run. The report viewer displays the HTML alone (screens §20),
and a copy of the file is a complete report.

**Save as…** copies the report files to a name the Human chooses:
`<name>.txt`, `<name>.html`, or both. It copies no attachments and no
postprocess data.

The script can save measurements and other files under `--attachment-dir`
(§7.3, §8.3). Attachments are the files behind the report, for use in other
tools. **Attachments** opens the local directory in the system file
manager. Each report invocation starts from an empty attachment directory.

Postprocess data stay in `runs/<run_id>/data/` until the run is deleted.
The **Data** row of the run page opens that directory in the system file
manager (screens §17.5).

If the experiment declares `[visualize]`, **Visualize** starts the script
for that run (§7.7, §8.4). The script can open results in an external
application such as ParaView.
