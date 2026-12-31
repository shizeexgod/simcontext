"""Optional actual local browser smoke. Requires Python Playwright and a Chromium runtime.

Run after npm run build. Configure SIMCONTEXT_CHROMIUM_EXECUTABLE if using an
explicit local Chromium binary. No server, browser installation or data upload.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "examples" / "workspace-map"
CLI = ROOT / "dist" / "cli" / "index.js"


def generate(plan: Path, destination: Path) -> None:
    pairs = [str(x) for module in ("core", "services", "client")
             for x in (module, FIXTURE / f"{module}.json")]
    subprocess.run(["node", str(CLI), "--inspect-workspace", str(plan), str(destination), *pairs],
                   check=True, capture_output=True, text=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots", type=Path, help="Optional new local screenshot directory")
    options = parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="simcontext-inspector-browser-") as directory:
        scratch = Path(directory)
        valid, invalid = scratch / "valid.html", scratch / "invalid.html"
        generate(FIXTURE / "workspace.json", valid)
        bad_plan = json.loads((FIXTURE / "workspace.json").read_text())
        bad_plan["links"].append({"consumer": {"moduleId": "core", "resourceId": "core"},
                                  "prerequisite": {"moduleId": "client", "resourceId": "core"}})
        plan_path = scratch / "invalid-plan.json"
        plan_path.write_text(json.dumps(bad_plan), encoding="utf-8")
        generate(plan_path, invalid)
        with sync_playwright() as playwright:
            launch = {"headless": True}
            if os.environ.get("SIMCONTEXT_CHROMIUM_EXECUTABLE"):
                launch["executable_path"] = os.environ["SIMCONTEXT_CHROMIUM_EXECUTABLE"]
            # Playwright's default headless launch supports a local disposable test page.
            browser = playwright.chromium.launch(**launch)
            try:
                page = browser.new_page(viewport={"width": 1440, "height": 1000}, color_scheme="dark")
                errors = []
                requests = []
                page.on("pageerror", lambda error: errors.append(str(error)))
                page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
                page.on("request", lambda request: requests.append(request.url))
                page.goto(valid.as_uri())
                assert page.locator("#workspace-title").inner_text() == "harbor-workspace"
                assert page.locator("#resources-count").inner_text() == "46"
                assert page.locator("#module-list button").count() == 4
                assert page.locator("#resource-list button").count() == 46
                assert page.locator("#health-label").inner_text() == "Graph valid"

                page.locator("#search").fill("inventory")
                assert page.locator("#resource-list button").count() == 2
                page.locator("#module-list button").filter(has_text="services").click()
                assert page.locator("#resource-list button").count() == 1
                assert page.locator("#selected-title").inner_text() == "services/inventory"
                page.locator("#clear").click()
                page.locator("#search").fill("core/storage")
                assert page.locator("#selected-title").inner_text() == "core/storage"
                details = page.locator("#details")
                assert details.get_by_text("Direct prerequisites (1)").count() == 1
                assert details.get_by_text("Direct dependents (1)").count() == 1
                assert details.get_by_text("Transitive dependents (6)").count() == 1
                assert details.get_by_role("button", name="services/inventory", exact=True).count() == 1
                assert details.get_by_role("button", name="client/inventory", exact=True).count() == 1

                # Keyboard activation of an SVG neighbor; selection may lie outside the active filter.
                graph_neighbor = page.get_by_role("button", name="Inspect services/inventory", exact=True)
                graph_neighbor.focus()
                page.keyboard.press("Enter")
                assert page.locator("#selected-title").inner_text() == "services/inventory"
                assert "outside current filter" in page.locator("#selected-meta").inner_text()
                page.locator("#search").fill("core/storage")
                assert page.locator("#selected-title").inner_text() == "core/storage"
                if options.screenshots:
                    page.screenshot(path=str(options.screenshots / "desktop-dark.png"), full_page=True)
                page.locator("#theme").focus()
                page.keyboard.press("Space")
                assert page.locator("html").get_attribute("data-theme") == "light"
                if options.screenshots:
                    page.screenshot(path=str(options.screenshots / "desktop-light.png"), full_page=True)
                page.set_viewport_size({"width": 390, "height": 844})
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                if options.screenshots:
                    page.screenshot(path=str(options.screenshots / "mobile-light.png"), full_page=True)
                page.locator("#search").fill("no-such-resource")
                assert page.locator("#resource-list button").count() == 0
                assert page.locator("#selected-title").inner_text() == "No resource selected"

                page.goto(invalid.as_uri())
                assert page.locator("#health-label").inner_text() == "Graph invalid"
                assert page.locator("#warning").is_visible()
                assert page.locator("#details").get_by_text("Transitive impact unavailable").is_visible()
                assert page.locator("#details").get_by_text("Transitive dependents", exact=False).count() == 0
                assert "1 cycles" in page.locator("#diag-count").inner_text()
                assert not errors, errors
                assert all(url in {valid.as_uri(), invalid.as_uri()} for url in requests), requests
                assert requests == [valid.as_uri(), invalid.as_uri()], requests
                print("Browser smoke passed: desktop 1440×1000, mobile 390×844, keyboard, filters, impact, invalid graph, no network or page errors.")
            finally:
                browser.close()


if __name__ == "__main__":
    main()
