#!/usr/bin/env python3
"""Mock report: writes report/<run>.txt from the run's postprocess data.

cocoa runs it after a postprocess that succeeded, and alone when the report
is regenerated. It reads only what the postprocess wrote in --data-dir. A
report regenerated alone thus shows the same `data reduced` time, and one
regenerated after a new postprocess shows a new time. It attaches
residuals.csv.
"""
import argparse
import json
import shutil
from pathlib import Path

HERE = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--run", required=True)
    parser.add_argument("--submission", required=True)
    parser.add_argument("--attachment-dir", required=True)
    parser.add_argument("--data-dir", required=True)
    args = parser.parse_args()
    data = HERE / args.data_dir

    summary = json.loads((data / "summary.json").read_text())
    residual = summary["final_residual"]
    tolerance = summary["tolerance"]
    passed = residual < tolerance

    attachments = HERE / args.attachment_dir
    attachments.mkdir(parents=True, exist_ok=True)
    shutil.copy2(data / "residuals.csv", attachments)

    report = HERE / "report"
    report.mkdir(exist_ok=True)
    (report / f"{args.run}.txt").write_text(
        f"{'PASS' if passed else 'FAIL'}  residual {residual:.1e} "
        f"{'<' if passed else '>='} tolerance {tolerance:.0e} "
        f"after {summary['steps']} steps\n"
        f"      data reduced {summary['reduced_at']}\n"
    )


if __name__ == "__main__":
    main()
