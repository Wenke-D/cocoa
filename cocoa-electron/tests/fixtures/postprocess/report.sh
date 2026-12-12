#!/bin/sh
# Writes the run's report from the data its postprocess left, unless
# `report-state` says `fail`. A run with no data gets a report that says so.
run=""
data=""
while [ $# -gt 0 ]; do
  case "$1" in
    --run) run="$2"; shift 2 ;;
    --data-dir) data="$2"; shift 2 ;;
    *) shift ;;
  esac
done
if [ -f report-state ] && [ "$(cat report-state)" = "fail" ]; then
  echo "report script exploded" >&2
  exit 1
fi
mkdir -p report
if [ -f "$data/residuals.csv" ]; then
  echo "run $run: $(cat "$data/residuals.csv")" > "report/$run.txt"
else
  echo "run $run: no data" > "report/$run.txt"
fi
