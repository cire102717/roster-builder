"""`build-snapshot`: builds the committed snapshot from the raw source files."""

import argparse
from pathlib import Path

from roster_pipeline.build import build

REPO_ROOT = Path(__file__).resolve().parents[3]


def main() -> None:
    parser = argparse.ArgumentParser(
        prog="build-snapshot",
        description="Build the snapshot and its JSON Schema from the raw source files.",
    )
    parser.add_argument("--sources", type=Path, default=REPO_ROOT / "data" / "raw",
                        help="directory holding lahman/ (default: data/raw)")
    parser.add_argument("--out", type=Path, default=REPO_ROOT / "data",
                        help="where to write the snapshot and schema (default: data)")
    args = parser.parse_args()
    build(args.sources, args.out)
    print(f"Wrote {args.out / 'snapshot.json'} and {args.out / 'snapshot.schema.json'}")
