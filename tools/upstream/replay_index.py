"""Cross-reference pinned analysis command models without importing the upstream runtime."""
import argparse
import ast
import hashlib
import json
from pathlib import Path

from fetch import CACHE, DEFAULT, REPO

SCHEMA = "shared-data/command/schemas/18.json"
UNIONS = "api/src/opentrons/protocol_engine/commands/command_unions.py"
INDEX = REPO / "data/compatibility/replay.json"


def extract(source):
    lock = json.loads((REPO / "data/upstream.lock.json").read_bytes())

    def read(path):
        raw = (source / path).read_bytes()
        if hashlib.sha256(raw).hexdigest() != lock["inputs"][path][2]:
            raise ValueError(f"Input differs from the reviewed upstream lock: {path}")
        return raw

    schema = json.loads(read(SCHEMA))
    groups = {}
    for node in ast.parse(read(UNIONS)).body:
        if not isinstance(node, ast.Assign):
            continue
        name = getattr(node.targets[0], "id", "")
        if name in {"Command", "CommandCreate"}:
            union = node.value.slice.elts[0]  # Annotated[Union[...], ...]
            groups[name] = {ast.unparse(entry): entry.lineno for entry in union.slice.elts}

    creates = groups["CommandCreate"]
    records = groups["Command"]
    mapping = schema["discriminator"]["mapping"]
    refs = [variant["$ref"] for variant in schema["oneOf"]]
    if len(refs) != len(set(refs)) or set(refs) != set(mapping.values()):
        raise ValueError("Schema variants and discriminator disagree")
    rows = {}
    for name, ref in sorted(mapping.items()):
        definition = ref.rsplit("/", 1)[1]
        symbol = definition.split("__")[-1]
        # Duplicate class names (e.g. OpenLid) carry the Python module path in $defs.
        options = [n for n in creates if n.split(".")[-1] == symbol]
        if len(options) > 1:
            options = [n for n in options if "__" + n.split(".")[0] + "__" in definition]
        if len(options) != 1 or definition not in schema["$defs"]:
            raise ValueError(f"Ambiguous model for {name}: {options}")
        model = options[0].removesuffix("Create")
        rows[name] = {"model": model, "line": records[model]}
    if ({row["model"] for row in rows.values()} != set(records)
            or {model+"Create" for model in records} != set(creates)):
        raise ValueError("Missing or unmatched command model")
    return dict(version=DEFAULT, commit=lock["commit"], schema=SCHEMA, union=UNIONS, commands=rows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=CACHE / DEFAULT)
    parser.add_argument("--out", type=Path, help="write a candidate instead of checking the committed file")
    args = parser.parse_args()
    result = extract(args.source)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(result, indent=2, ensure_ascii=False)+"\n", encoding="utf-8", newline="\n")
    elif json.loads(INDEX.read_bytes()) != result:
        raise ValueError("Replay index is stale. Generate a candidate with --out and review it.")
    print(len(result["commands"]), "pinned upstream command names")


if __name__ == "__main__":
    main()
