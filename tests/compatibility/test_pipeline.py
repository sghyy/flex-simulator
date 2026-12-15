"""Exercise the sync transaction with disposable data, no downloads and no Node process."""

import hashlib
import io
import json
import sys
import tarfile
import tempfile
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest.mock import patch


TOOLS = Path(__file__).resolve().parents[2] / "tools/upstream"
with patch.object(sys, "path", [str(TOOLS), *sys.path]), patch.dict(sys.modules):
    # Match the CLI's local imports without shadowing other test suites' modules.
    for module in ("fetch", "inventory", "cli"):
        sys.modules.pop(module, None)
    import fetch
    import inventory
    import cli


VERSION = "10.1.0"
SOURCE = "api/src/opentrons/protocol_api/device.py"
ARTIFACTS = (
    "upstream.lock.json",
    "definitions/hardware.json",
    "assembly/fixtures.json",
    "kinematics/anchors.json",
    "compatibility/api/index.json",
    "compatibility/commands/index.json",
    "compatibility/commands/constraints.json",
    "compatibility/mappings/index.json",
)


def put(path, raw):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(raw)


def snapshot(path):
    return {p.relative_to(path).as_posix(): p.read_bytes() for p in path.rglob("*") if p.is_file()}


class Sandbox(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.cache, self.data = root / "cache", root / "repo/data"
        self.cache.mkdir()
        for module in (cli, inventory, fetch):
            self.enterContext(patch.object(module, "CACHE", self.cache))
        self.enterContext(patch.object(cli, "DATA", self.data))
        self.enterContext(patch.object(cli, "REPO", self.data.parent))
        self.enterContext(patch("urllib.request.urlopen", side_effect=AssertionError("offline test")))


class SourceTest(Sandbox):
    def setUp(self):
        super().setUp()
        self.root = self.cache / VERSION
        self.manifest = self.cache / f"tree-{VERSION}.json"
        self.inputs = {SOURCE: b"class Device: pass\n", "shared-data/module/info.json": b"{}\n"}
        self.tree = {"sha": fetch.PINS[VERSION], "truncated": False, "tree": []}
        for name, raw in self.inputs.items():
            self.add_blob(name, raw)
        self.write_tree()

    def add_blob(self, name, raw, mode="100644"):
        digest = hashlib.sha1(b"blob " + str(len(raw)).encode() + b"\0" + raw).hexdigest()
        self.tree["tree"].append(dict(path=name, type="blob", mode=mode, sha=digest))

    def write_tree(self):
        self.manifest.write_bytes(json.dumps(self.tree).encode())

    def pack(self, files):
        with tarfile.open(self.cache / f"v{VERSION}.tar.gz", "w:gz") as tar:
            for name, raw in files.items():
                info = tarfile.TarInfo("source-commit/" + name)
                info.size = len(raw)
                tar.addfile(info, io.BytesIO(raw))

    def test_only_selected_regular_sources_are_installed_and_cached(self):
        self.add_blob("api/link", b"outside", mode="120000")
        self.add_blob("docs/readme.md", b"notes")
        self.write_tree()
        self.pack({**self.inputs, "api/link": b"outside", "docs/readme.md": b"notes"})
        self.assertEqual(fetch.fetch(VERSION), self.root)
        self.assertEqual(snapshot(self.root), self.inputs)
        with patch.object(tarfile, "open", side_effect=AssertionError("unexpected re-extraction")):
            self.assertEqual(fetch.fetch(VERSION), self.root)
        put(self.root / SOURCE, b"changed after extraction")
        with self.assertRaises(ValueError):
            fetch.fetch(VERSION)

    def test_reject_invalid_version_truncated_or_unpinned_tree(self):
        with self.assertRaises(ValueError):
            fetch.fetch("../10.1.0")
        for field, value in (("truncated", True), ("sha", "1" * 40)):
            with self.subTest(field=field):
                self.manifest.write_bytes(json.dumps({**self.tree, field: value}).encode())
                with self.assertRaises(ValueError):
                    fetch.tree(VERSION)

    def test_corrupt_or_missing_blob_leaves_no_partial_source_root(self):
        for files in ({**self.inputs, SOURCE: b"wrong"}, {SOURCE: self.inputs[SOURCE]}):
            with self.subTest(files=files):
                self.pack(files)
                with self.assertRaises(ValueError):
                    fetch.fetch(VERSION)
                self.assertFalse(self.root.exists())
                self.assertFalse(any(p.is_dir() for p in self.cache.iterdir()))
        self.pack(self.inputs)
        self.assertEqual(snapshot(fetch.fetch(VERSION)), self.inputs)

    def test_cached_tree_cannot_read_outside_source_root(self):
        self.pack(self.inputs)
        fetch.fetch(VERSION)
        put(self.cache / "outside.py", b"pass")
        self.add_blob("api/../../outside.py", b"pass")
        self.write_tree()
        with self.assertRaises(ValueError):
            fetch.verify(VERSION)

    def test_untracked_python_source_cannot_enter_the_ast_index(self):
        self.pack(self.inputs)
        fetch.fetch(VERSION)
        put((self.root / SOURCE).with_name("unlisted.py"), b"class Surprise: pass")
        with self.assertRaises(ValueError):
            fetch.verify(VERSION)


class PromotionTest(Sandbox):
    def setUp(self):
        super().setUp()
        self.out = cli.candidate(VERSION)
        self.assertTrue(self.out.is_relative_to(self.cache))
        for name in ARTIFACTS:
            put(self.out / name, json.dumps(["new", name]).encode())
            put(self.data / name, json.dumps(["old", name]).encode())
        put(self.data / "schemas/private.json", b"untouched")
        # Schema validation has its own integration tests. Here use small, structurally
        # distinct byte sequences to isolate file selection, hashing and rollback.
        self.validation = self.enterContext(patch.object(cli, "validate"))

    def invoke(self, *args):
        with patch.object(sys, "argv", ["cli.py", *args]), redirect_stderr(io.StringIO()), \
                redirect_stdout(io.StringIO()):
            cli.main()

    def test_build_requires_separate_explicit_review_and_pinned_version(self):
        before = snapshot(self.data)
        with patch.object(cli, "extract") as extract:
            self.invoke("build")
            extract.assert_called_once_with(VERSION)
        self.assertEqual(snapshot(self.data), before)
        for version in ("9.0.0", "11.0.0"):
            with self.subTest(version=version), self.assertRaises(SystemExit):
                self.invoke("build", "--version", version, "--accept", cli.digest(self.out))
        self.assertEqual(snapshot(self.data), before)

    def test_private_snapshot_cannot_be_replaced_after_staging(self):
        expected = snapshot(self.out)
        def swap_source(path):
            if path != self.data:
                self.assertNotEqual(path, self.out)
                put(self.out / ARTIFACTS[-1], b"late modification")
        self.validation.side_effect = swap_source
        self.invoke("build", "--accept", cli.digest(self.out))
        self.assertEqual(snapshot(self.data), {**expected, "schemas/private.json": b"untouched"})
        self.assertEqual(self.validation.call_args.args, (self.data,))

    def test_wrong_digest_and_modified_bytes_never_write_live_files(self):
        before = snapshot(self.data)
        reviewed = cli.digest(self.out)
        writes = []
        original = Path.write_bytes
        def record(path, raw):
            if path.is_relative_to(self.data):
                writes.append(path)
            return original(path, raw)
        with patch.object(Path, "write_bytes", record):
            with self.assertRaises(ValueError):
                cli.promote(self.out, "0" * 64)
            for name in ARTIFACTS:
                with self.subTest(file=name):
                    path = self.out / name
                    raw = path.read_bytes()
                    put(path, raw + b" ")
                    with self.assertRaises(ValueError):
                        cli.promote(self.out, reviewed)
                    put(path, raw)
        self.assertEqual(writes, [])
        self.assertEqual(snapshot(self.data), before)

    def test_missing_index_or_constraints_cannot_fall_back_to_live_files(self):
        before = snapshot(self.data)
        for name in ARTIFACTS:
            with self.subTest(file=name):
                path = self.out / name
                raw = path.read_bytes()
                path.unlink()
                try:
                    # Even a fresh digest of an incomplete set must fail closed.
                    with self.assertRaises((ValueError, FileNotFoundError)):
                        cli.promote(self.out, cli.digest(self.out))
                finally:
                    put(path, raw)
                self.assertEqual(snapshot(self.data), before)

    def test_unexpected_compatibility_artifact_is_not_promoted(self):
        before = snapshot(self.data)
        put(self.out / "compatibility/api/stale.json", b"{}")
        with self.assertRaises(ValueError):
            cli.promote(self.out, cli.digest(self.out))
        self.assertEqual(snapshot(self.data), before)

    def test_validation_failure_before_or_after_write_preserves_old_and_absent_files(self):
        (self.data / ARTIFACTS[1]).unlink()
        before = snapshot(self.data)
        for after in (False, True):
            def fail(path):
                if (path == self.data) == after:
                    if after:
                        self.assertTrue((self.data / ARTIFACTS[1]).exists())
                    raise RuntimeError("invalid contract")
            with self.subTest(after=after):
                self.validation.side_effect = fail
                with self.assertRaisesRegex(RuntimeError, "invalid contract"):
                    cli.promote(self.out, cli.digest(self.out))
                self.assertEqual(snapshot(self.data), before)

    def test_partial_write_restores_modified_files_and_removes_new_ones(self):
        (self.data / ARTIFACTS[1]).unlink()
        before = snapshot(self.data)
        target = self.data / ARTIFACTS[3]
        original = Path.write_bytes
        def fail_once(path, raw):
            if path == target and raw != before[ARTIFACTS[3]]:
                original(path, raw[:2])
                raise OSError("disk write interrupted")
            return original(path, raw)
        with patch.object(Path, "write_bytes", fail_once):
            with self.assertRaisesRegex(OSError, "disk write interrupted"):
                cli.promote(self.out, cli.digest(self.out))
        self.assertEqual(snapshot(self.data), before)


if __name__ == "__main__":
    unittest.main()
