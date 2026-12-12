# 10. When cocoa cannot see a run

Execution failure and query failure are different facts. A run cocoa cannot
currently see is not a run that failed, and `UNREACHABLE` exists so that the
difference survives: it sits on the same status axis, but it is **not terminal**
and it does not end anything.

A poll that cannot reach its scheduler says so and exits **0** — it did its
job; the scheduler is the problem:

```
COCOA_RETURN: UNREACHABLE squeue: connection timed out
```

cocoa moves that run to `UNREACHABLE`, showing the reason and the last known
status beside it (`UNREACHABLE — last known RUNNING`). Polling continues, and
the next successful poll overwrites it. Nothing needs recovering by hand. (A
scheduler that is down for one run is usually down for all of them — each
run's own poll call reports it for itself.)

A non-zero exit, a timeout or exit 0 without a return line also makes
the run `UNREACHABLE` and raises an operation error. An extra return
line is ignored after the first. A malformed first line or an unknown
status leaves the previous status unchanged. Polling continues, so a
corrected script can recover on the next poll (§7.2).

A run waiting for a submission id cannot be polled. If the workspace
closes during deployment or launch, cocoa records `ERROR` for interrupted
work. On reopening, the first refresh also detects leftover active records
without a submission id. An interrupted launch may have reached the scheduler
before cocoa lost the id (§7.1).
