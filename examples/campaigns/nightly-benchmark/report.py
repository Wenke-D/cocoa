#!/usr/bin/env python3
"""Mock campaign report: summarizes new and historical runs from members.json."""
import json
import os
import sys

args = sys.argv[1:]
run = args[args.index("--run") + 1]
here = os.path.dirname(os.path.abspath(__file__))

with open(os.path.join(here, "runs", run, "members.json")) as fh:
    members = json.load(fh)

os.makedirs(os.path.join(here, "report"), exist_ok=True)
lines = [
    f"Mock campaign report for run {run}",
    f"Campaign params: {json.dumps(members.get('params', {}))}",
]
for key, heading in [("members", "Members"), ("historical_runs", "Historical Runs")]:
    if not members.get(key):
        continue
    lines.extend(["", heading])
    for result in members[key]:
        lines.append(
            f"  run {result['run_id']}  {result['job']}  {json.dumps(result['params'])}"
        )

with open(os.path.join(here, "report", f"{run}.txt"), "w") as out:
    out.write("\n".join(lines) + "\n")
