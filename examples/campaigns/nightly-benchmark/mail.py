#!/usr/bin/env python3
"""Mock campaign mail: how many members ran as the subject, the report as the body."""
import json
import os
import sys

args = sys.argv[1:]
run = args[args.index("--run") + 1]
members_path = args[args.index("--members") + 1]
report_dir = args[args.index("--report-dir") + 1]
out_path = args[args.index("--out") + 1]

with open(members_path) as fh:
    members = json.load(fh)["members"]
with open(os.path.join(report_dir, f"{run}.txt")) as fh:
    report = fh.read()

with open(out_path, "w") as out:
    out.write(
        f"Subject: nightly-benchmark run {run}: {len(members)} members succeeded\n"
        "\n"
        f"{report}"
    )
