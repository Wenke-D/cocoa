#!/usr/bin/env python3
"""Mock launch: prints the submission id that cocoa tracks the run by."""
import argparse


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--run", required=True)
    args, _ = parser.parse_known_args()
    print(f"mock: submitting run {args.run}")
    print(f"COCOA_RETURN: slurm-{args.run}")


if __name__ == "__main__":
    main()
