"""Validate local JSON documents against the schemas installed with the app."""
import json
import sys

from jsonschema import Draft7Validator
from opentrons_shared_data import get_shared_data_root


root = get_shared_data_root() / "labware"
validators = {
    version: Draft7Validator(json.loads((root / "schemas" / f"{version}.json").read_bytes()))
    for version in (2, 3)
}
standard = {
    (file.parent.name, file.stem)
    for version in validators
    for file in (root / "definitions" / str(version)).glob("*/*.json")
}


def validate(raw):
    try:
        doc = json.loads(raw.lstrip("\ufeff"))
        validator = validators[doc["schemaVersion"]]
        if not validator.is_valid(doc):
            return "invalid"
        name = doc["parameters"]["loadName"]
        if doc["namespace"] == "opentrons" and (name, str(doc["version"])) in standard:
            return "standard"
        return None
    except (KeyError, TypeError, ValueError, RecursionError):
        return "invalid"


if __name__ == "__main__":
    json.dump([validate(raw) for raw in json.load(sys.stdin)], sys.stdout)
