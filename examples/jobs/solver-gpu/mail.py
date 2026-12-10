#!/usr/bin/env python3
"""Mock mail: the report's verdict as the subject, the text report as the body."""
import os
import sys

args = sys.argv[1:]
run = args[args.index("--run") + 1]
sub = args[args.index("--submission") + 1]
report_dir = args[args.index("--report-dir") + 1]
out_path = args[args.index("--out") + 1]

with open(os.path.join(report_dir, f"{run}.txt")) as fh:
    report = fh.read()

verdict = " ".join(report.splitlines()[0].split())
with open(out_path, "w") as out:
    out.write(
        f"Subject: solver-gpu run {run}: {verdict}\n"
        "\n"
        f"Run {run}, submission {sub}.\n"
        "\n"
        f"{report}"
    )
