# 5. The workspace

A **workspace** is a directory opened in cocoa. One workspace has one window.
The directory itself says which experiments it holds. cocoa keeps no list of
registered folders.

## 5.1 The scan

cocoa looks for `cocoa.toml` in the workspace directory and in two levels of
directories below it:

```text
experiments/                     the workspace
  nightly/                       level 1
    cocoa.toml                   an experiment, so cocoa does not look inside it
  solver/                        level 1, no manifest
    solver-gpu/cocoa.toml        level 2, an experiment
    old/solver-cpu/cocoa.toml    level 3, not found
```

- **An experiment is a leaf.** cocoa does not look below a directory that has
  a `cocoa.toml`. This rule includes the workspace directory itself: a
  workspace with its own `cocoa.toml` holds that one experiment.
- The scan skips `node_modules`, and directories whose name starts with a dot.
- The scan does not follow symbolic links. The workspace directory itself may
  be opened through one.

The scan runs when the workspace opens and on every refresh tick. A new
experiment folder appears within one tick, and a folder whose `cocoa.toml` is
gone leaves within one tick. Two cases keep what is listed:

- A folder with a deploy or a launch in flight stays until the script answers.
- When cocoa cannot read the workspace directory, every folder stays.

## 5.2 Kind and name

The manifest gives the kind and the name. A manifest that does not load still
gets a row, with its error (§4). Its kind is the one it had when it last
loaded in this window. If it did not load in this window, its kind is the
`kind` that the file declares. If that is not readable either, it is listed
as a job.

**Names are unique in a workspace.** A campaign finds its jobs by name, in its
own workspace only. When two folders have the same name, the folder that
already had the name keeps it, and the other one carries the error. When the
workspace opens, the first folder in path order gets the name.

Two workspaces can use the same name. They do not see each other.

## 5.3 One directory, one window

Two engines must not write the same `run.json`, so open workspaces do not
overlap:

| The directory asked for | Result |
|---|---|
| is already open | its window comes to the front |
| is inside an open workspace | that window comes to the front, and no window opens |
| contains an open workspace | refused until that window closes |
| anything else | a new window, or the window that has no workspace yet |

A request from an agent does not bring an open window to the front (§43.4).

**cocoa follows runs only while their window is open.** When a window closes,
its engine stops as it does when cocoa quits (§10). The runs continue on the
cluster. cocoa polls them, and runs the reports that are due, when the
directory opens again. A campaign that waits on its members' reports (§8.3)
forgets that wait, so the report must be asked for again.

## 5.4 Run ids

A run id is one past the highest id that the experiment already has. cocoa
reads it from the experiment's own records (§7), and stores no counter.
A counter is a second opinion about what a folder contains. The two could
disagree: a folder from another machine arrived with runs that the counter did
not know, and the next start overwrote one of them.

A run id is therefore unique only in its experiment. Every address of a run
also names the experiment.
