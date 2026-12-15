"""Cross-file failures that cannot be described by a structural JSON schema."""

import json
import os
import runpy
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(os.environ.get("FLEX_HARDWARE_DATA", ROOT / "data"))
tool = runpy.run_path(str(ROOT / "tools/upstream/transform/hardware.py"))


class MechanicalValidationTest(unittest.TestCase):
    def setUp(self):
        self.defs, self.deck, self.geo = (
            json.loads((DATA / name).read_bytes())
            for name in ("definitions/hardware.json", "assembly/fixtures.json", "kinematics/anchors.json")
        )

    def check_invalid(self, pattern):
        with self.assertRaisesRegex(ValueError, pattern):
            tool["check_geometry"](self.defs, self.deck, self.geo)

    def test_current_projection(self):
        tool["validate"](DATA)

    def test_frame_cycle(self):
        self.geo["frames"]["carriage"]["parent"] = "left"
        self.check_invalid("cyclic frame")

    def test_invalid_address(self):
        self.deck["byId"]["heaterShakerModuleV1"]["areasBySlot"]["D1"] = ["bogus"]
        self.check_invalid("Unknown addressable area")

    def test_missing_rear_pair(self):
        self.deck["byId"]["thermocyclerModuleV2Rear"]["groupsBySlot"].clear()
        self.check_invalid("Asymmetric pair")

    def test_different_module_and_deck_origins(self):
        self.defs["definitions"]["flex.module.temperature-module-v2"]["upstreamLabwareOffsetMm"][2] += 0.05
        self.check_invalid("Module seat")

    def test_wrong_gripper_revision(self):
        self.geo["parts"]["grip"]["joints"]["jaws"]["rangeMm"] = [58, 90]
        self.check_invalid("Stale or modified")

    def test_swapped_mount(self):
        self.geo["mounts"]["right"] = self.geo["mounts"]["left"]
        self.check_invalid("Stale or modified")

    def test_missing_legacy_definition(self):
        del self.defs["legacy"]["flex.gripper"]
        self.check_invalid("Historical")


if __name__ == "__main__":
    unittest.main()
