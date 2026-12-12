# 10. When cocoa cannot see a run

When the poll script cannot reach the scheduler, it returns `UNREACHABLE`
with a reason and exits with code **0**. For example, a timeout while
querying Slurm can produce the following line.

```
COCOA_RETURN: UNREACHABLE squeue: connection timed out
```

cocoa displays the reason and the last known status for that run
(`UNREACHABLE — last known RUNNING`). Polling continues automatically.
When the scheduler responds again, cocoa records the reported status.

If the poll script times out, exits with a non-zero code or prints no
return line, cocoa marks the run `UNREACHABLE` and raises an operation
error. cocoa reads only the first return line. If that line is malformed
or contains an unknown status, cocoa keeps the previous status. In each
case, cocoa polls the run again (§7.2).

A run waiting for a submission id cannot be polled. If the workspace
closes during deployment or launch, cocoa records `DEPLOY_FAILED` or
`LAUNCH_FAILED` for interrupted work. On reopening, the first refresh also detects leftover active records
without a submission id. An interrupted launch may have reached the scheduler
before cocoa lost the id (§7.1).
