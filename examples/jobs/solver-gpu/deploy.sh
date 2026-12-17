#!/bin/sh
# Mock deploy: puts solver.cfg where the runs read it, taking a moment so the
# run is seen DEPLOYING first.
set -eu
case "$COCOA_TARGET_CLUSTER" in
    local|beta) dest="deployed/$COCOA_TARGET_CLUSTER" ;;
    *) echo "unknown mock cluster" >&2; exit 1 ;;
esac
echo "mock: deploying solver.cfg to $COCOA_TARGET_CLUSTER"
sleep 2
mkdir -p "$dest"
cp solver.cfg "$dest/solver.cfg"
