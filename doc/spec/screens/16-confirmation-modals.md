# 16. Cancel and Delete Confirmation Modals

Cancel is destructive and requires confirmation.

## 16.1 Job Copy

```text
Cancel this Job run?

Solver GPU
Started at 10:24:31
Running for 6 minutes.

The cancellation operation defined by the manifest
will be requested.

Keep Running                         Cancel Run
```

The `Running for` line is for a run whose work began, and its time is the
run's duration (§22.2). For a run that still waits, the line is
`Waiting for 6 minutes.`, and its time is the run's wait.

## 16.2 Campaign Copy

```text
Cancel this Campaign run?

Nightly Benchmark

All 4 runs still active will be cancelled.
2 runs have already finished and keep their results.

Runs of the same Jobs started outside this Campaign
are not affected.

Keep Running                       Cancel Campaign
```

## 16.3 Behavior

After confirmation:

1. Close the confirmation modal.
2. Set status to `Cancelling`.
3. Keep the user on the current detail page.
4. After the mock transition, set status to `Cancelled`.
5. If the mock operation fails, restore the prior status and display an error.

Never immediately label a run `Cancelled` before the cancellation transition completes.

## 16.4 Deleting a Run

Deletion is the one operation that cannot be taken back: cancel stops work,
delete destroys the record. It removes from disk
everything the run left behind — `runs/<id>/` whole, and its `report/<id>.*`
files — and nothing else (convention §12.1).

Where it is offered:

- On a run's detail page, in the place Cancel occupies while the run is
  active — the stop icon becomes the trash icon; a run is either stoppable
  or deletable, never both.
- In the history's row menu (§22.6), as `Delete…` after a separator, in the
  destructive colour, disabled where deletion is not allowed.

Only a **finished** run can be deleted. An active run must be cancelled
first, and the cancellation must land; `UNREACHABLE` is refused too — a run
cocoa cannot see may still be running, and deleting its record would be the
one way to never find out. A run whose postprocess or report is in progress
is not finished, and offers no Delete until that step ends (convention
§12.1). A run whose report
is locked keeps its Delete, disabled, with "unlock it to delete this run" as
its tooltip, and its history row's `Delete…` disabled; a campaign run is held
the same way by its own locked report or any member's (convention §7.3.3).

**A fan-out is deleted whole, from the campaign's side.** A run a campaign
dispatched offers no Delete anywhere — not on its page, not in the job's
history row — and the engine refuses it whatever the UI shows, pointing at
the campaign run. Deleting the campaign run takes every run it dispatched with
it, and requires each resolvable member to be finished itself, since a
campaign can settle while a member still runs (§9.1 of the convention). So
deletion never leaves half a fan-out: no campaign pointing at members that
are gone, no member naming a campaign that is.

The click asks first, always — that modal is the second confirmation. Its
copy speaks the user's language, never cocoa's file names: the run
disappears from the history forever, its report goes with it — for a campaign
run, the runs it dispatched too — and `This cannot be undone.` The confirm
button wears the destructive colour and never a neutral one.

On success the run is gone from every table before the modal closes (the
events ride the same answer), the transient message says `Run N deleted.`,
and a page that was looking at that run — its detail page, or its report —
steps back to the experiment's overview. A refusal keeps the modal open with
the reason.

One consequence is stated rather than hidden: a run id is derived from what
is on disk (convention §5), so deleting the newest run hands its id — and
every id above what remains — back to the next start. Deleting from the
middle frees nothing.

## 16.5 Regenerating a Campaign's Reports

`Member reports, then campaign…` in a campaign run's `Regenerate` menu (§17) asks
first, since it re-runs a report script for every run of the fan-out. The
modal counts what it replaces:

```text
Regenerate 24 member reports, then the campaign's?

nightly-sweep
Each member's report script runs again, then the campaign's.
Every report is replaced by its script's new output.
A member report that fails stops it there; the campaign's report is then
left as it is.

[Keep them]                                        [Regenerate All]
```

The confirm is the primary colour, not the destructive one: a regenerate
replaces files the scripts will write again, and the person may have saved
or locked the ones to keep. Confirmed, the modal is busy until the engine
answers, which is at once; accepted, it closes and the Report row says the
rest. A refusal keeps the modal open with the reason.

`Member postprocessing and reports, then campaign…` opens the same modal
with a different text (convention §8.3). The title counts the members that
have a postprocess:

```text
Postprocess 16 of 24 members again, then regenerate 24 member reports
and the campaign's?

nightly-sweep
The postprocess script of each member that has one runs again. This can
take a long time. A member's data are replaced only when its postprocess
succeeds.
Then each member's report script runs again, then the campaign's.
If a member's postprocess or report fails, the campaign's report is left
as it is.

[Keep them]                                        [Regenerate All]
```
