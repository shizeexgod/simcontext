"""Optional real local Chromium smoke for offline workspace revision comparison.

Requires built CLI, local TypeScript parser, Python Playwright and Chromium.
Only authored example metadata/source is staged temporarily; no server/network.
"""
import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "examples" / "workspace-map"
CLI = ROOT / "dist" / "cli" / "index.js"


def run(*args, check=True):
    return subprocess.run(["node", str(CLI), *map(str, args)], check=check, capture_output=True, text=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots", type=Path)
    options = parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="simcontext-revision-browser-") as directory:
        scratch = Path(directory)
        module_ids = ("core", "services", "client")
        plan = json.loads((FIXTURE / "workspace.json").read_text())
        pairs = [arg for module in module_ids for arg in (module, FIXTURE / f"{module}.json")]
        navigation = []
        for module in ("services", "client"):
            staged = scratch / module
            shutil.copytree(FIXTURE / "navigation" / module, staged)
            inv, idx = scratch / f"{module}-before-inv.json", scratch / f"{module}-before-idx.json"
            inv.write_text(run("--capture-source", FIXTURE / f"{module}.json", staged.resolve(), staged / "source-files.json").stdout)
            idx.write_text(run("--index-source", FIXTURE / f"{module}.json", staged.resolve(), inv).stdout)
            navigation.extend(["--module-source", module, inv, idx])
        before, after = scratch / "before.json", scratch / "after.json"
        run("--export-workspace-bundle", FIXTURE / "workspace.json", before, *pairs, *navigation)
        body = scratch / "services" / "src" / "inventory.ts"
        content = body.read_text()
        edited = content.replace("return true;", "return false;")
        assert edited != content
        body.write_text(edited)
        inv, idx = scratch / "after-inv.json", scratch / "after-idx.json"
        inv.write_text(run("--capture-source", FIXTURE / "services.json", (scratch / "services").resolve(), scratch / "services" / "source-files.json").stdout)
        idx.write_text(run("--index-source", FIXTURE / "services.json", (scratch / "services").resolve(), inv).stdout)
        run("--export-workspace-bundle", FIXTURE / "workspace.json", after, *pairs, "--module-source", "services", inv, idx, *navigation[4:])
        shutil.rmtree(scratch / "services")
        shutil.rmtree(scratch / "client")
        revised = scratch / "revision.html"
        run("--inspect-workspace-bundle", after, revised, "--baseline", before)
        baseline = scratch / "baseline.html"
        run("--inspect-workspace-bundle", after, baseline)

        edge_plan = json.loads(json.dumps(plan))
        edge_plan["links"] = [l for l in edge_plan["links"] if not (l["consumer"]["moduleId"] == "client" and l["consumer"]["resourceId"] == "inventory")]
        edge_plan_path = scratch / "edge-plan.json"
        edge_plan_path.write_text(json.dumps(edge_plan))
        edge_bundle = scratch / "edge.json"
        run("--export-workspace-bundle", edge_plan_path, edge_bundle, *pairs)
        edge = scratch / "edge.html"
        run("--inspect-workspace-bundle", edge_bundle, edge, "--baseline", before)

        invalid_plan = json.loads(json.dumps(plan))
        invalid_plan["links"].append(invalid_plan["links"][0])
        path = scratch / "invalid-plan.json"
        path.write_text(json.dumps(invalid_plan))
        bad = scratch / "bad.json"
        run("--export-workspace-bundle", path, bad, *pairs)
        invalid = scratch / "invalid.html"
        run("--inspect-workspace-bundle", bad, invalid, "--baseline", before)

        removed_plan = json.loads(json.dumps(plan))
        removed_plan["modules"] = [m for m in removed_plan["modules"] if m["id"] != "client"]
        removed_plan["links"] = [l for l in removed_plan["links"] if l["consumer"]["moduleId"] != "client" and l["prerequisite"]["moduleId"] != "client"]
        path = scratch / "removed-plan.json"
        path.write_text(json.dumps(removed_plan))
        removed_bundle = scratch / "removed.json"
        run("--export-workspace-bundle", path, removed_bundle, *pairs[:4])
        removed = scratch / "removed.html"
        run("--inspect-workspace-bundle", removed_bundle, removed, "--baseline", before)

        changed_plan = json.loads(json.dumps(plan))
        changed_pairs = []
        for module in module_ids:
            manifest = json.loads((FIXTURE / f"{module}.json").read_text())
            for resource in manifest["resources"]:
                resource["version"] = "reviewed-changed"
            dest = scratch / f"{module}-changed.json"
            dest.write_text(json.dumps(manifest))
            checked = json.loads(run("--check-manifest", dest).stdout)
            next(m for m in changed_plan["modules"] if m["id"] == module)["snapshotId"] = checked["snapshotId"]
            changed_pairs.extend([module, dest])
        changed_plan_path = scratch / "changed-plan.json"
        changed_plan_path.write_text(json.dumps(changed_plan))
        many_bundle = scratch / "many.json"
        run("--export-workspace-bundle", changed_plan_path, many_bundle, *changed_pairs)
        many = scratch / "many.html"
        run("--inspect-workspace-bundle", many_bundle, many, "--baseline", before)

        with sync_playwright() as pw:
            launch = {"headless": True}
            if os.environ.get("SIMCONTEXT_CHROMIUM_EXECUTABLE"):
                launch["executable_path"] = os.environ["SIMCONTEXT_CHROMIUM_EXECUTABLE"]
            browser = pw.chromium.launch(**launch)
            try:
                page = browser.new_page(viewport={"width": 1440, "height": 1000}, color_scheme="dark")
                errors, requests = [], []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
                page.on("request", lambda req: requests.append(req.url))
                page.goto(baseline.as_uri())
                assert page.locator("#revision-panel").count() == 0
                page.goto(revised.as_uri())
                assert page.locator("#revision-panel").is_visible()
                assert page.locator("#revision-count").inner_text() == "1 of 1 reviewed rows · all rows shown"
                assert "Changed selected files: 1" in page.locator("#revision-coverage").inner_text()
                assert "Matching selected files: 1" in page.locator("#revision-coverage").inner_text()
                assert "Uncovered both: 44" in page.locator("#revision-coverage").inner_text()
                root = page.locator("#revision-list").get_by_role("button", name="services/inventory", exact=False)
                root.focus()
                page.keyboard.press("Enter")
                assert page.locator("#selected-title").inner_text() == "services/inventory"
                assert page.locator("#selected-title").evaluate("el => el === document.activeElement")
                page.locator("#revision-category").select_option("after-impact")
                assert page.locator("#revision-list").get_by_role("button", name="client/inventory", exact=False).count() == 1
                page.locator("#revision-category").select_option("roots")
                if options.screenshots:
                    page.screenshot(path=str(options.screenshots / "revision-desktop.png"), full_page=True)
                page.locator("#theme").click()
                page.set_viewport_size({"width": 390, "height": 844})
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                page.locator("#revision-category").select_option("source")
                assert "26 of 46 reviewed rows" in page.locator("#revision-count").inner_text()
                assert "sampled" in page.locator("#revision-count").inner_text()
                if options.screenshots:
                    page.screenshot(path=str(options.screenshots / "revision-mobile.png"), full_page=True)
                page.goto(edge.as_uri())
                assert "Graph edge instances: +0 / −1" in page.locator("#revision-edges").inner_text()
                page.locator("#revision-category").select_option("edges")
                assert page.locator("#revision-count").inner_text() == "1 of 1 reviewed rows · all rows shown"
                changed_edge = page.locator("#revision-list").get_by_role("button", name="client/inventory", exact=False)
                assert "Prerequisite services/inventory · instances 1 → 0" in changed_edge.inner_text()
                changed_edge.click()
                assert page.locator("#selected-title").inner_text() == "client/inventory"
                page.goto(removed.as_uri())
                page.locator("#revision-category").select_option("removed")
                assert "14 of 14" in page.locator("#revision-count").inner_text()
                assert page.locator("#revision-list button").count() == 0
                assert page.locator("#revision-list [data-unavailable=true]").count() == 14
                page.goto(invalid.as_uri())
                assert page.locator("#revision-warning").is_visible()
                page.locator("#revision-category").select_option("after-impact")
                assert "Impact withheld" in page.locator("#revision-count").inner_text()
                assert page.locator("#revision-list button").count() == 0
                page.goto(many.as_uri())
                assert "24 of 46 reviewed rows" in page.locator("#revision-count").inner_text()
                assert "sampled" in page.locator("#revision-count").inner_text()
                assert page.locator("#revision-list button").count() == 24
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                assert not errors, errors
                assert requests == [x.as_uri() for x in (baseline, revised, edge, removed, invalid, many)], requests
                print("Revision browser smoke passed: actual body edit, explicit edge removal, graph selection, source sample, unavailable removed resources, invalid graph, 24/46 sample, responsive desktop/mobile, local requests only.")
            finally:
                browser.close()


if __name__ == "__main__":
    main()
