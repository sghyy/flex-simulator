"""Read-only 10.1.0 analysis model comparison for scripts/audit-damage.mjs.

Accept JSON Lines on stdin and return only validation metadata. No protocol
execution, hardware connection, normalized data or corrected recording.
Use a separate environment with Opentrons 10.1.0 and --source pointing to
the pinned upstream tree for its robot-server response model.
"""

import argparse
from collections import Counter
from hashlib import sha256
from importlib import import_module
from importlib.metadata import version
import json
from pathlib import Path
import sys


def collect(check, raw, prefix=()):
    from pydantic import ValidationError

    try:
        check(raw)
    except ValidationError as error:
        for item in error.errors(include_input=False, include_context=False):
            yield (*prefix, *item["loc"]), item["type"]


def evidence(errors, commands):
    """Preserve step numbers for reporting, but match errors by original ID.

    Deleting a record renumbers the suffix. Index-based subtraction alone
    would count its pre-existing errors as fresh damage.
    """
    entries = []
    for loc, kind in errors:
        key = loc
        if len(loc) >= 2 and loc[0] == "commands" and isinstance(loc[1], int):
            row = commands[loc[1]]
            if isinstance(row, dict) and isinstance(row.get("id"), str):
                key = ("commands", row["id"], *loc[2:])
        entries.append(((key, kind), {"path": list(loc), "error": kind}))
    return entries


def diff(entries, prior):
    counts = prior.copy()
    added = []
    for key, display in entries:
        if counts[key]:
            counts[key] -= 1
        else:
            added.append(display)
    return {
        "valid": not entries,
        "errors": len(entries),
        "newErrors": len(added),
        "examples": added[:6],
    }


def validate(stream, source):
    packages = {name: version(name) for name in ("opentrons", "opentrons_shared_data", "pydantic")}
    if packages["opentrons"] != "10.1.0" or packages["opentrons_shared_data"] != "10.1.0":
        raise ValueError("Expected the pinned Opentrons 10.1.0 validation environment")
    from opentrons.protocol_engine.commands import command_unions

    analyze = import_module("opentrons.cli.analyze")
    # The CLI and server serializations have different mandatory fields.
    # Keep the baseline choice fixed when the variant loses a discriminator.
    repo = Path(__file__).resolve().parents[2]
    lock = json.loads((repo / "data/upstream.lock.json").read_bytes())
    server_model = "robot-server/robot_server/protocols/analysis_models.py"
    files = {
        server_model: source.resolve() / server_model,
        "api/src/opentrons/cli/analyze.py": Path(analyze.__file__),
        "api/src/opentrons/protocol_engine/commands/command_unions.py": Path(command_unions.__file__),
    }
    for key, file in files.items():
        if sha256(file.read_bytes()).hexdigest() != lock["inputs"][key][2]:
            raise ValueError(f"Analysis model differs from pinned source: {key}")
    folder = source.resolve() / "robot-server"
    sys.path.insert(0, str(folder))
    from robot_server.protocols import analysis_models

    if not Path(analysis_models.__file__).resolve().is_relative_to(folder):
        raise ValueError("Unexpected robot-server model source")
    yield {"packages": packages, "commit": lock["commit"], "checked": list(files)}
    models = {}
    baselines = {}
    for line in stream:
        item = json.loads(line)
        digest = item["sha256"]
        raw = item["json"]
        data = json.loads(raw)
        original = item["id"] == "original"
        if original:
            models[digest] = (analysis_models.CompletedAnalysis
                              if "id" in data and "status" in data else analyze.AnalyzeResults)
        model = models[digest]
        commands = data.get("commands")
        whole = evidence(collect(model.model_validate_json, raw), commands)
        command_errors = []
        if isinstance(commands, list):
            for index, command in enumerate(commands):
                encoded = json.dumps(command, separators=(",", ":"), ensure_ascii=False)
                command_errors.extend(collect(
                    command_unions.CommandAdapter.validate_json, encoded, ("commands", index)
                ))
        rows = evidence(command_errors, commands)
        previous = baselines.get(digest, (Counter(), Counter()))
        result = {"id": item["id"], "sha256": digest, "model": model.__name__,
                  "file": diff(whole, previous[0]),
                  "commands": diff(rows, previous[1]) if commands else None}
        if original:
            baselines[digest] = tuple(Counter(k for k, _ in entries) for entries in (whole, rows))
            for key in ("file", "commands"):
                if result[key] is not None:
                    del result[key]["newErrors"]
        yield result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True, help="Path to the 10.1.0 source tree")
    args = parser.parse_args()
    for report in validate(sys.stdin.buffer, args.source):
        sys.stdout.buffer.write(json.dumps(report, ensure_ascii=True).encode("ascii") + b"\n")
        sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
