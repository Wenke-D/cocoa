#!/bin/sh
# Produces the run's data in the directory cocoa hands it, driven by state
# files. It counts itself into `postprocesses`, writes a half-made file at
# once, and holds while `postprocess-hold` exists, so a test can look at an
# attempt in the middle. `postprocess-state` set to `fail` makes it exit 1
# with the half-made file left behind. One that lands writes what
# `postprocess-value` holds (default 1).
run=""
data=""
while [ $# -gt 0 ]; do
  case "$1" in
    --run) run="$2"; shift 2 ;;
    --data-dir) data="$2"; shift 2 ;;
    *) shift ;;
  esac
done
echo "$run" >> postprocesses
echo "half-made" > "$data/residuals.csv"
while [ -f postprocess-hold ]; do
  sleep 0.05
done
if [ -f postprocess-state ] && [ "$(cat postprocess-state)" = "fail" ]; then
  echo "postprocess broke" >&2
  exit 1
fi
value="1"
if [ -f postprocess-value ]; then
  value=$(cat postprocess-value)
fi
echo "residual $value" > "$data/residuals.csv"
