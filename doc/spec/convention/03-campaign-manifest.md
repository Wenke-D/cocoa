# 3. `cocoa.toml` — a campaign

A **campaign** is a fan-out launcher. Its plan turns the campaign's parameters into
new calls and historical runs of jobs **in the same workspace** (§5.2, §8.1). A campaign never defines,
contains, or owns jobs.

```toml
kind        = "campaign"
name        = "nightly-benchmark"
description = "Mesh sweep across the GPU solver"

[plan]
command     = "./plan.sh"           # gets the campaign's params

[[plan.params]]                     # ALL required at start; shaped as §2.2
name        = "mesh"
type        = "enum"
values      = ["coarse", "fine"]
description = "Which mesh family to sweep"

[report]
command     = "./report.py"         # gets --run, --members and --attachment-dir

[visualize]                         # optional
command     = "./visualize.py"      # gets --run, --report-dir and --attachment-dir; by hand

[mail]                              # optional
command     = "./mail.py"           # as report, with --report-dir and --out
```

A campaign has no template, no launch, no poll, no cancel and no target
cluster of its own:

- it **launches** through its member jobs' own `launch`;
- each call of its plan names the **target cluster** of its member run
  (§8.1), so one campaign run can reach several clusters;
- its **status** is derived from its members, never polled (§9.1);
- it is **cancelled** by cancelling its still-active members, each through that
  member job's own `cancel` — and only while it reads `STARTING` or `RUNNING`
  (§9.1); a cancel of a campaign run in any other status is refused.
