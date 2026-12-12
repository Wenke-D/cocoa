# 12. What cocoa writes

To be exhaustive, inside an experiment folder cocoa creates and maintains only:

- `runs/<run_id>/run.json` — the record;
- `runs/<run_id>/<rendered template>` — jobs, at launch;
- `runs/<run_id>/members.json` — campaigns, before a campaign report;
- `report/` — the directory, created before a report script runs. Its
  **contents** are the script's.
- `runs/<run_id>/report/attachment/` — emptied and created before a report
  script runs, and removed again if the script left it empty (§7.3). Its
  **contents** are the script's.
- `runs/<run_id>/data/` — the postprocess data of a job that declares
  `[postprocess]` (§7.9). Its **contents** are the script's. cocoa creates
  it only by renaming the staging directory of a successful postprocess.
- `runs/<run_id>/data.new.<suffix>/` — the staging directory of one
  postprocess invocation. cocoa creates it, with a new suffix, before the
  postprocess script runs. cocoa renames it to `data/` after a
  success and removes it after a failure. An interrupted postprocess can
  leave it on disk until the next postprocess of that run.
- `runs/<run_id>/data.old/` — the data being replaced, for the moment
  between the two renames. If cocoa stops at that moment, the next
  postprocess of that run restores or removes this directory before it starts.

`runs/<run_id>/mail.txt` is the `mail` script's (§7.8): cocoa removes it
before the script runs and reads it after. The mail account and each
experiment's recipients are not in the folder at all; cocoa keeps them in
its own per-user data.

`visualize` (§7.7) adds nothing here: what it prints goes to a temporary file
outside the folder, removed when it exits.

Records are written atomically: temp file, then rename.

If the initial command (`launch` or `deploy`) cannot start, cocoa drops the
reserved record. The rendered artifact may remain. Once the start is
accepted, a deployment or launch failure leaves a `DEPLOY_FAILED` or
`LAUNCH_FAILED` record (§7.1, §7.6).

If cocoa cannot read or parse a `run.json`, it keeps that id occupied
while loading the other records. The window and the agent's run list skip
the unreadable record.

cocoa never edits a script, a template, or a report.

## 12.1 Deleting a run

Deletion is the one operation that removes what cocoa wrote, and it is exact:
`runs/<run_id>/` goes whole — record, rendered artifact, `members.json`,
report attachments, postprocess data —
and so do `report/<run_id>.txt` and `report/<run_id>.html`. The folder's
other runs stay.

A fan-out is deleted whole, from the campaign's side. A run a campaign dispatched
cannot be deleted through its job — the refusal points at the campaign run —
and deleting the campaign run removes every member run it dispatched, each
from its own job's folder, along with the campaign's own files. A member's
earlier attempts (§8.5) were dispatched by it too, and go with it, held back
by a locked report as the current runs are. A member that
cannot be resolved (§9.2) has nothing left to delete and does not block the
rest. Deletion therefore never leaves half a fan-out behind: no campaign
pointing at members that are gone, no member naming a campaign that is.

Deletion requires a terminal status. An unreachable run may still be
active. A run whose postprocess or report is due or in progress is not
terminal (§9), so it cannot be deleted until that step ends. A locked
report blocks deletion until unlocked (§7.3.3).

For a campaign, the campaign itself and every resolvable member must have
finished. An unresolved member can cause `MEMBER_MISSING` while another member is
still running (§9.2). Locks and pending reports on members also prevent
deletion.

Because a run id is derived from the folder's own runs (§5), deleting the
newest run hands its id, and every id above what remains, back to the next
start. That is the deliberate consequence of having no counter beside the
disk; deleting from the middle frees nothing.
