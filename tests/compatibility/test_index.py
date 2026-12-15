"""Offline index integrity tests. No Python or hardware dependencies from upstream."""

import ast
import json
import os
import runpy
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
INDEX = Path(os.environ.get("FLEX_INDEX_ROOT", ROOT / "data"))
tool = runpy.run_path(str(ROOT / "tools/upstream/extract/index.py"))


def read(relative):
    return json.loads((INDEX / "compatibility" / relative).read_bytes())


class ExtractionTest(unittest.TestCase):
    def test_interface_details(self):
        tree = ast.parse("""
class Dummy:
    @requires_version(2, 24)
    def default(self, key: str, /, *values, flag: bool = True, **extra) -> None:
        'Deprecated in version 2.29'
        pass
""")
        fn = tree.body[0].body[0]
        entry = tool["signature"](fn, Path("api/test.py"))
        self.assertEqual(entry["requires"], "2.24")
        self.assertEqual(entry["returns"], "None")
        self.assertEqual(entry["versionNotes"], ["deprecated 2.29"])
        self.assertEqual([p["kind"] for p in entry["params"]],
                         ["positionalOnly", "varargs", "keywordOnly", "kwargs"])
        self.assertEqual(entry["params"][2]["default"], "True")

    def test_hash_omits_trivia_not_logic(self):
        def digest(source):
            return tool["fingerprint"](ast.parse(source))

        self.assertEqual(digest('def f():\n "docs"\n return True'),
                         digest('\n# comment\ndef f():return True'))
        self.assertNotEqual(digest("def f():return False"), digest("def f():return True"))
        self.assertEqual(tool["stable"]({"source": "a.py#L100"}), {"source": "a.py"})

    def test_overloads(self):
        trees = {
            tool["API"] / "__init__.py": ast.parse("__all__ = ['Device']"),
            tool["LEVELS"]: ast.parse(
                "MIN_SUPPORTED_VERSION_FOR_FLEX = APIVersion(2, 15)\n"
                "MAX_SUPPORTED_VERSION = APIVersion(2, 31)"
            ),
            tool["API"] / "device.py": ast.parse("""
class Device:
    @overload
    def status(self, key: int) -> str: ...
    @overload
    def status(self, key: str) -> bool: ...
    def status(self, key): ...
"""),
        }
        member = tool["api_index"](trees)["classes"]["Device"]["members"]["status"]
        self.assertEqual([v["returns"] for v in member["overloads"]], ["str", "bool"])


class BaselineTest(unittest.TestCase):
    def setUp(self):
        self.api = read("api/index.json")
        self.index = read("commands/index.json")
        self.commands = self.index["commands"]
        self.mapping = read("mappings/index.json")["methods"]

    def test_definitions_and_aliases(self):
        self.assertEqual((self.api["minFlex"], self.api["max"]), ("2.15", "2.31"))
        self.assertFalse(self.api["aboveMax"])
        aliases = self.index["aliases"]
        self.assertEqual((self.index["version"], len(self.commands), len(aliases)), (18, 112, 113))
        self.assertEqual(aliases["pause"], aliases["waitForResume"])
        self.assertEqual(set(aliases.values()), self.commands.keys())
        self.assertIn("barcodePeripheral/scanBarcode", self.index["sourceOnly"])
        self.assertNotIn("barcodePeripheral/scanBarcode", self.commands)
        defs = read("commands/constraints.json")["$defs"]
        for key, spec in self.commands.items():
            self.assertIn(spec["status"], ("indexed", "excluded", "internal"))
            self.assertEqual(defs[spec["request"]]["properties"]["commandType"]["default"], key)
            self.assertTrue(spec["resultType"])
            self.assertTrue(spec["errorType"])

        def check_references(value):
            if isinstance(value, dict):
                if "$ref" in value:
                    self.assertIn(value["$ref"].split("/")[-1], defs)
                for item in value.values():
                    check_references(item)
            if isinstance(value, list):
                for item in value:
                    check_references(item)
        check_references(defs)

    def test_mappings_keep_class_and_state(self):
        classes = self.api["classes"]
        self.assertEqual(classes["ThermocyclerContext"]["bases"], ["ModuleContext"])
        self.assertEqual(self.mapping.keys(), tool["members"](self.api).keys())
        for mapping in self.mapping.values():
            self.assertLessEqual(set(mapping["commands"]), self.commands.keys())
            self.assertIn(mapping["status"], ("direct", "review", "query"))
        for cls, command, result in [
            ("ThermocyclerContext", "thermocycler/openLid", "str"),
            ("AbsorbanceReaderContext", "absorbanceReader/openLid", "None"),
        ]:
            edge = self.mapping[cls + ".open_lid"]
            self.assertEqual(edge["commands"], [command])
            self.assertEqual(edge["status"], "direct")
            self.assertEqual(classes[cls]["members"]["open_lid"]["returns"], result)
            self.assertTrue(edge["core"])
            self.assertTrue(any("state/modules.py#" in s for s in self.commands[command]["stateReferences"]))
        self.assertIn("state_update.clear_all_pipette_locations", self.commands["thermocycler/openLid"]["effects"])
        self.assertIn("pipetteRetracted", self.commands["heaterShaker/openLabwareLatch"]["resultFields"])
        self.assertEqual(self.mapping["ProtocolContext.load_module"]["status"], "review")

    @unittest.skipUnless(os.environ.get("FLEX_INDEX_OLD"), "optional pinned 9.0.0 checkout")
    def test_release_comparison(self):
        report = tool["diff"](Path(os.environ["FLEX_INDEX_OLD"]), INDEX)
        self.assertEqual(report["api"]["max"], ["2.28", "2.31"])
        self.assertEqual(report["api"]["aboveMax"], [["VacuumModuleContext.serial_number"], []])
        self.assertNotIn("VacuumModuleContext", report["api"]["classes"]["added"])
        members = report["api"]["members"]["added"]
        self.assertIn("ProtocolContext.group_steps", members)
        self.assertEqual(sum(v.startswith("VacuumModuleContext.") for v in members), 11)
        self.assertEqual(report["commands"]["version"], [16, 18])
        self.assertEqual(len(report["commands"]["requests"]["added"]), 8)
        self.assertIn("ThermocyclerContext.execute_profile", report["api"]["implementationOnly"])


if __name__ == "__main__":
    unittest.main()
