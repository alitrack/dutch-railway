import json
import os
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:18746/"
with sync_playwright() as pw, tempfile.TemporaryDirectory() as tmp:
    opts = {}
    if os.getenv("TEST_PROXY"):
        opts["proxy"] = {"server": os.environ["TEST_PROXY"]}
    b = pw.chromium.launch(executable_path=os.environ.get("CHROME"), **opts)
    p = b.new_page()
    errors = []
    urls = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("request", lambda r: urls.append(r.url))
    p.on("response", lambda r: print(r.status, r.url) if r.status >= 400 else None)
    p.goto(base + "compare.html?lang=zh")
    L = lambda s: p.locator("#" + s)
    assert not any(".wasm" in x for x in urls)

    def run(id):
        L(id).click()
        p.wait_for_selector("#export:enabled", timeout=240000)
        with p.expect_download() as dl:
            L("export").click()
        path = Path(tmp) / "report.json"
        dl.value.save_as(path)
        data = json.loads(path.read_text())
        print(L("progress").inner_text())
        return data

    def verify(d, values):
        assert len(d["runs"]) == 3, d.get("error")
        for e, a in d["runs"].items():
            print(
                e,
                a.get("error"),
                [
                    (
                        k,
                        r.get("error", "")[:90],
                        len(r.get("diff", {}).get("indices", [])),
                        round(r.get("warm", 0), 2),
                    )
                    for k, r in a["results"].items()
                ],
            )
            assert not a.get("error")
            assert a["results"]["pair"]["table"]["rows"] == [values]
            for k in d["queries"]:
                r = a["results"][k]
                assert len(r["times"]) == 6 and not r.get("error")
                assert not r.get("diff", {}).get("indices"), str(r)[:220]

    d = run("all")
    assert len(d["queries"]) == 6
    verify(d, ["66445", "59808"])
    assert sum("period=2023-04" in x for x in urls) == 1
    p.set_viewport_size({"width": 390, "height": 820})
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    L("theme").click()
    L("lang").click()
    assert p.locator("html").get_attribute("lang") == "en"
    L("period").select_option("2024-04")
    verify(run("all"), ["71225", "64393"])
    assert not errors, errors
    L("edit").locator("summary").click()
    p.locator("textarea").nth(1).fill("SELECT 1 AS stops, 2 AS trains")
    bad = run("run")
    assert bad["runs"]["Iceblood"]["results"]["pair"]["diff"]["indices"] == [0]
    assert "Values differ" in p.inner_text("body")
    L("reset").click()
    pattern = "**/detail/period=2024-04/data_0.parquet"
    p.route(pattern, lambda route: route.fulfill(body=b"corrupt"))
    assert "SHA-256" in run("run")["error"]
    p.unroute(pattern)
    verify(run("run"), ["71225", "64393"])
    assert not errors, errors
    print("PASS")
