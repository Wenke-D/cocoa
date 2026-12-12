#!/usr/bin/env python3
"""Mock postprocess: reduces the solver's raw output into the run's data.

A real postprocess reads the output that the run left on the cluster. This
one makes up a residual history and takes a few seconds over it. It writes
every hundredth step to residuals.csv and the outcome to summary.json, both
in the directory cocoa hands it as --data-dir.

A run launched with reduce=fail-once fails its first postprocess. The run
then ends POSTPROCESS_FAILED until the postprocess is asked for again.
"""
import argparse
import json
import sys
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent
STEPS = 2000
STRIDE = 100
TOLERANCE = 1e-06


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--run", required=True)
    parser.add_argument("--submission", required=True)
    parser.add_argument("--data-dir", required=True)
    args = parser.parse_args()
    data = HERE / args.data_dir
    record = json.loads((HERE / "runs" / args.run / "run.json").read_text())

    residuals = [0.992**step for step in range(STEPS + 1)]
    with (data / "residuals.csv").open("w") as out:
        out.write("step,residual\n")
        for step in range(0, STEPS + 1, STRIDE):
            out.write(f"{step},{residuals[step]:.3e}\n")

    time.sleep(2)

    # cocoa records a postprocess when it ends, so a record with none is the
    # run's first.
    first = "postprocess" not in record
    if record.get("launch", {}).get("reduce") == "fail-once" and first:
        sys.exit("mock: the reduction ran out of scratch space")

    summary = {
        "steps": STEPS,
        "final_residual": residuals[-1],
        "tolerance": TOLERANCE,
        "reduced_at": datetime.now().astimezone().isoformat(timespec="seconds"),
    }
    (data / "summary.json").write_text(json.dumps(summary, indent=2) + "\n")


if __name__ == "__main__":
    main()
