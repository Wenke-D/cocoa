#!/usr/bin/env python3
"""Mock poll: a healthy run that completes at 10 s.

It reads the run's record and derives the status from the time since the
run started.
"""
import argparse
import json
import re
import time
from datetime import datetime
from pathlib import Path

HERE = Path(__file__).resolve().parent


def parse_time(text):
    """Parses a run.json timestamp, cutting its fraction to microseconds."""
    match = re.match(
        r"^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d+)?([+-]\d{2}:\d{2}|Z)?$",
        text,
    )
    if not match:
        raise ValueError(f"unparseable timestamp: {text}")
    base, frac, zone = match.groups()
    if frac:
        base += "." + (frac[1:] + "000000")[:6]
    if zone and zone != "Z":
        base += zone
    return datetime.fromisoformat(base)


def status_of(record):
    """The status word for a run with this record, by its age."""
    elapsed = time.time() - parse_time(record["history"][0]["at"]).timestamp()
    if record.get("status") == "CANCELLING":
        return "CANCELLED mock: cancel confirmed"
    if elapsed < 3:
        return "PENDING"
    if elapsed < 10:
        return "RUNNING"
    return "COMPLETED"


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--submission", required=True)
    args = parser.parse_args()
    run_id = args.submission.rsplit("-", 1)[-1]
    try:
        record = json.loads((HERE / "runs" / run_id / "run.json").read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        print("COCOA_RETURN: UNREACHABLE mock: run record unreadable")
        return
    print(f"COCOA_RETURN: {status_of(record)}")


if __name__ == "__main__":
    main()
