"""Optional real local Chromium smoke for the reviewed task-scope panel."""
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

def run(*args):
    return subprocess.run(["node", str(CLI), *map(str, args)], check=True, capture_output=True, text=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--screenshots",type=Path)
    options=parser.parse_args()
    if options.screenshots:
        options.screenshots.mkdir(parents=True,exist_ok=False)
    with tempfile.TemporaryDirectory(prefix="simcontext-task-browser-") as directory:
        scratch=Path(directory)
        pairs=[arg for module in ("core","services","client") for arg in (module,FIXTURE/f"{module}.json")]
        nav=[]
        for module in ("client","services"):
            staged=scratch/module
            shutil.copytree(FIXTURE/"navigation"/module,staged)
            inv,idx=scratch/f"{module}-inv.json",scratch/f"{module}-idx.json"
            inv.write_text(run("--capture-source",FIXTURE/f"{module}.json",staged.resolve(),staged/"source-files.json").stdout)
            idx.write_text(run("--index-source",FIXTURE/f"{module}.json",staged.resolve(),inv).stdout)
            nav.extend(["--module-source",module,inv,idx])
        bundle=scratch/"workspace.json"
        run("--export-workspace-bundle",FIXTURE/"workspace.json",bundle,*pairs,*nav)
        for module in ("client","services"): shutil.rmtree(scratch/module)
        roots=["--task-roots","core/events","services/inventory"]
        plain,task,both,invalid=scratch/"plain.html",scratch/"task.html",scratch/"both.html",scratch/"invalid.html"
        run("--inspect-workspace-bundle",bundle,plain)
        run("--inspect-workspace-bundle",bundle,task,*roots)
        run("--inspect-workspace-bundle",bundle,both,*roots,"--baseline",bundle)
        plan=json.loads((FIXTURE/"workspace.json").read_text())
        plan["links"].append(plan["links"][0])
        invalid_plan=scratch/"invalid-plan.json";invalid_plan.write_text(json.dumps(plan))
        invalid_bundle=scratch/"invalid-bundle.json"
        run("--export-workspace-bundle",invalid_plan,invalid_bundle,*pairs)
        run("--inspect-workspace-bundle",invalid_bundle,invalid,*roots)
        with sync_playwright() as pw:
            launch={"headless":True}
            if os.environ.get("SIMCONTEXT_CHROMIUM_EXECUTABLE"): launch["executable_path"]=os.environ["SIMCONTEXT_CHROMIUM_EXECUTABLE"]
            browser=pw.chromium.launch(**launch)
            try:
                page=browser.new_page(viewport={"width":1440,"height":1000},color_scheme="dark")
                errors,requests=[],[]
                page.on("pageerror",lambda e:errors.append(str(e)))
                page.on("console",lambda m:errors.append(m.text) if m.type=="error" else None)
                page.on("request",lambda r:requests.append(r.url))
                page.goto(plain.as_uri())
                assert page.locator("#task-panel").count()==0
                page.goto(task.as_uri())
                assert page.locator("#task-panel").is_visible()
                assert page.locator("#task-roots button").count()==2
                assert "18 of 18" in page.locator("#task-count").inner_text()
                assert "20 including roots" in page.locator("#task-metrics").inner_text()
                assert "2 indexed in full scope" in page.locator("#task-metrics").inner_text()
                root=page.locator("#task-roots").get_by_role("button",name="services/inventory",exact=False)
                root.focus();page.keyboard.press("Enter")
                assert page.locator("#selected-title").inner_text()=="services/inventory"
                assert page.locator("[data-resource='services/inventory']").evaluate("el => el === document.activeElement")
                page.locator("#task-category").select_option("both")
                assert "2 of 2" in page.locator("#task-count").inner_text()
                assert page.locator("#task-list button").count()==2
                page.locator("#task-list").get_by_role("button",name="core/storage",exact=False).click()
                assert page.locator("#selected-title").inner_text()=="core/storage"
                page.locator("#task-category").select_option("all")
                if options.screenshots:
                    page.screenshot(path=str(options.screenshots/"task-desktop.png"),full_page=True)
                page.locator("#theme").click();page.set_viewport_size({"width":390,"height":844})
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                page.locator("#task-category").select_option("both")
                if options.screenshots:
                    page.screenshot(path=str(options.screenshots/"task-mobile.png"),full_page=True)
                page.goto(both.as_uri())
                assert page.locator("#task-panel").is_visible() and page.locator("#revision-panel").is_visible()
                assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
                page.goto(invalid.as_uri())
                assert page.locator("#task-warning").is_visible()
                assert not page.locator("#task-controls").is_visible()
                assert page.locator("#task-list button").count()==0
                assert not errors,errors
                assert requests==[p.as_uri() for p in (plain,task,both,invalid)],requests
                print("Task scope browser smoke passed: two roots, 18 unique related, indexed coverage, keyboard navigation, role filter, revision combination, invalid withholding, desktop/mobile, local requests only.")
            finally:
                browser.close()

if __name__=="__main__":main()
