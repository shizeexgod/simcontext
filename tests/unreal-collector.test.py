"""Injected registry contract checks. No Unreal Editor or native capture."""
import copy
import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "examples" / "unreal-reviewed"
SPEC = importlib.util.spec_from_file_location("reviewed_unreal_collector", FIXTURE / "capture_selected_packages.py")
COLLECTOR = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(COLLECTOR)
SELECTED = json.loads((FIXTURE / "selection.json").read_text(encoding="utf-8"))
EXPECTED = json.loads((FIXTURE / "reviewed-export.json").read_text(encoding="utf-8"))


class Registry:
    def __init__(self):
        self.rows = {p["packageName"]: copy.deepcopy(p) for p in EXPECTED["packages"]}
        self.calls = []
        self.loading = False
        self.gathering = False

    def is_loading_assets(self):
        return self.loading

    def is_gathering(self):
        return self.gathering

    def get_assets_by_package_name(self, name, *, include_only_on_disk_assets, skip_ar_filtered_assets):
        assert include_only_on_disk_assets is True and skip_ar_filtered_assets is False
        self.calls.append(("assets", name))
        return [SimpleNamespace(package_name=name)] if name in self.rows else []

    def get_dependencies(self, name, options):
        assert options.include_game_package_references and options.include_editor_only_package_references
        assert not options.include_searchable_names and not options.include_soft_management_references and not options.include_hard_management_references
        assert options.include_hard_package_references != options.include_soft_package_references
        category = "hard" if options.include_hard_package_references else "soft"
        self.calls.append((category, name))
        return self.rows[name][category + "PackageReferences"]


def api(registry, version="5.8.0-12345+++UE5"):
    return SimpleNamespace(SystemLibrary=SimpleNamespace(get_engine_version=lambda: version),
                           AssetRegistryHelpers=SimpleNamespace(get_asset_registry=lambda: registry),
                           AssetRegistryDependencyOptions=lambda **kwargs: SimpleNamespace(**kwargs))


class SelectionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.dir = Path(self.temp.name).resolve()
        self.selection = self.dir / "selection.json"
        self.output = self.dir / "capture.json"
        self.selection.write_text(json.dumps(SELECTED), encoding="utf-8")
        self.registry = Registry()

    def tearDown(self):
        self.temp.cleanup()

    def test_capture_exact_selection_then_real_cli(self):
        result = COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry))
        self.assertEqual(result["engineVersion"], "5.8.0")
        self.assertEqual(result["project"], EXPECTED["project"])
        expected_packages = sorted(copy.deepcopy(EXPECTED["packages"]), key=lambda p: p["packageName"].lower())
        for p in expected_packages:
            for field in ("hardPackageReferences", "softPackageReferences"):
                p[field] = sorted(p[field], key=str.lower)
        self.assertEqual(result["packages"], expected_packages)
        self.assertEqual(len(self.registry.calls), 12)
        self.assertEqual(set(name for _, name in self.registry.calls), set(p["packageName"] for p in SELECTED["packages"]))
        self.assertEqual(json.loads(self.output.read_text(encoding="utf-8")), result)
        baseline = self.output.read_bytes()
        with self.assertRaises(ValueError):
            COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry))
        self.assertEqual(self.output.read_bytes(), baseline)
        cli = ROOT / "dist" / "cli" / "index.js"
        proc = subprocess.run(["node", str(cli), "--check-unreal-export", str(self.output)], capture_output=True, encoding="utf-8", timeout=15, check=True)
        value = json.loads(proc.stdout)
        self.assertTrue(value["graph"]["valid"])
        self.assertFalse(value["evidence"]["verifiedEditor"])
        self.assertEqual(value["evidence"]["selectedPackages"], 4)

    def test_exact_version_and_registry_status(self):
        for version in ("5.7.0", "5.8", "6.0.0", "fake5.8.0"):
            with self.assertRaises(ValueError):
                COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry, version))
            self.assertFalse(self.output.exists())
        for field in ("loading", "gathering"):
            setattr(self.registry, field, True)
            with self.assertRaises(ValueError):
                COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry))
            setattr(self.registry, field, False)
        self.assertEqual(self.registry.calls, [])

    def test_missing_package_or_metadata_fails_without_output(self):
        del self.registry.rows["/Game/Arena/Rules"]
        with self.assertRaises(ValueError):
            COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry))
        self.assertFalse(self.output.exists())
        self.registry = Registry()
        for refs in (None, ["/Game/../Private"], ["/Game/A", "/game/a"], [f"/Game/P{i}" for i in range(11)]):
            self.registry.rows["/Game/Arena/Rules"]["hardPackageReferences"] = refs
            with self.assertRaises(ValueError):
                COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry))
            self.assertFalse(self.output.exists())

    def test_bad_selection_rejected_before_registry_calls(self):
        for changes in (
            {"extra": "not allowed"},
            {"packages": [{"packageName": "/Game/../Private", "type": "asset"}]},
            {"packages": [{"packageName": "/Engine/A", "type": "asset"}]},
            {"packages": [{"packageName": "/Game/P", "type": "asset"}, {"packageName": "/game/p", "type": "asset"}]},
            {"packages": [{"packageName": "/Game/P", "type": "asset", "body": "not allowed"}]},
        ):
            x = copy.deepcopy(SELECTED)
            x.update(changes)
            self.selection.write_text(json.dumps(x), encoding="utf-8")
            with self.assertRaises(ValueError):
                COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry))
            self.assertFalse(self.output.exists())
        self.assertEqual(self.registry.calls, [])

    def test_registry_gathering_during_read_fails(self):
        original = self.registry.get_dependencies

        def changed(name, options):
            result = original(name, options)
            self.registry.gathering = True
            return result

        self.registry.get_dependencies = changed
        with self.assertRaisesRegex(ValueError, "changed while gathering"):
            COLLECTOR.capture_selected_packages(self.selection, self.output, api(self.registry))
        self.assertFalse(self.output.exists())


if __name__ == "__main__":
    unittest.main()
