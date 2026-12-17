#!/bin/sh
# Mock plan: three instances, dispatched all at once. The values carry their
# shapes (convention §8.1): a list is a JSON list.
echo 'COCOA_RETURN: {"job": "solver-gpu", "target_cluster": "local", "params": {"nodes": "64", "gpu": "0"}}'
echo 'COCOA_RETURN: {"job": "solver-gpu", "target_cluster": "beta", "params": {"nodes": "128", "gpu": "1"}}'
echo 'COCOA_RETURN: {"job": "flaky-solver", "target_cluster": "local", "params": {"nodes": "32", "gpu": "0", "backends": ["cuda"]}}'
