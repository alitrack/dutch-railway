import os
import re
import sys

from playwright.sync_api import expect, sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:18746/"
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.getenv("CHROME"))
    p = b.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on(
        "console", lambda m: errors.append(m.text[:220]) if m.type == "error" else None
    )
    p.context.on(
        "request",
        lambda r: errors.append(r.url) if not r.url.startswith(base) else None,
    )
    p.on("response", lambda r: errors.append(r.url) if r.status >= 400 else None)
    expect.set_options(timeout=120000)
    p.goto(base, timeout=120000)
    L = lambda s: p.locator("#" + s)
    try:
        expect(L("run")).to_be_enabled(timeout=120000)
        expect(L("result")).to_contain_text("34760")
    finally:
        print(L("status").inner_text(), errors, L("time").inner_text()[:220])
    expect(L("status")).to_have_text("DuckDB-Wasm 1.33.1-dev136.0 · DuckDB v2.0.1")
    assert L("nearby").inner_text().splitlines() == [
        "Utrecht Centraal",
        "0.02 km",
        "Utrecht Vaartsche Rijn",
        "1.38 km",
        "Utrecht Maliebaan",
        "1.47 km",
        "Utrecht Zuilen",
        "2.08 km",
        "Utrecht Overvecht",
        "2.54 km",
    ]
    expect(p.locator("body")).to_have_css("font-family", re.compile("IBM Plex Mono"))
    expect(L("run")).to_have_css("border-radius", "0px")
    print(L("summary").inner_text(), L("nearby").inner_text())
    p.screenshot(path=os.getenv("TMPDIR", ".") + "/rail.png", full_page=True)

    def sql(k, text=None):
        L("preset").select_option(k)
        if text:
            L("sql").fill(text)
        L("run").click()
        expect(L("run")).to_be_enabled(timeout=60000)
        v = L("result").inner_text()
        print(k, L("time").inner_text()[:200], v[:80])
        assert v
        return v

    for k in [
        "map",
        "near",
        "heat",
        "summer",
        "window",
        "far",
        "compare",
        "detail",
        "full",
    ]:
        v = sql(k)
        assert {
            "far": "426",
            "compare": "21857914",
            "full": "34760",
            "detail": "34760",
            "summer": "Schiphol",
            "window": "39252",
        }.get(k, "") in v
    assert "33426" in v
    L("month").select_option("4")
    expect(L("ranking")).to_contain_text("33,426")
    counts = sql(
        "detail",
        "SELECT count(*), count(DISTINCT train) FROM raw_month "
        "WHERE station IN ('Amsterdam Centraal','Utrecht Centraal')",
    )
    assert counts.splitlines()[-1].split() == ["66445", "59808"]
    L("year").select_option("2024")
    L("month").select_option("2")
    expect(L("ranking")).to_contain_text("39,201")
    assert L("day").get_attribute("max") == "29"
    assert "21857914" in sql("full", "SELECT count(*) FROM raw_year")
    assert "39201" in sql("full")
    L("map").click(position={"x": 150, "y": 170})
    expect(L("nearby")).not_to_contain_text("0.02 km")
    L("play").click()
    expect(L("summary")).to_contain_text("2024-02-01")
    L("play").click()
    L("sql").fill("SELECT 731 AS answer")
    L("lang").click()
    expect(L("sql")).to_have_value("SELECT 731 AS answer")
    L("run").click()
    expect(L("result")).to_contain_text("731")
    L("theme").click()
    p.set_viewport_size({"width": 390, "height": 844})
    assert p.evaluate("document.documentElement.scrollWidth<=innerWidth")
    p.screenshot(path=os.getenv("TMPDIR", ".") + "/rail-mobile.png", full_page=True)
    L("sql").fill("select from")
    L("run").click()
    expect(L("time")).to_contain_text("查询失败")
    assert not L("result").inner_text()
    L("reset").click()
    p.locator("[data-q=near]").click()
    expect(L("result")).to_contain_text("km")
    p.reload()
    expect(L("run")).to_be_enabled()
    assert (
        p.locator("html").get_attribute("lang") == "zh"
        and p.locator("body").get_attribute("class") == "dark"
    )
    import json
    import subprocess

    def native(q):
        return json.loads(
            subprocess.check_output(["duckdb", "-no-agent", "-json", "-c", q])
        )

    expected = native(
        "SELECT year(d) y,month(d) m,station,count(*) n FROM 'site/detail/*/*.parquet' GROUP BY 1,2,3 QUALIFY row_number() over(partition by year(d),month(d) order by count(*) desc,station)<=5 order by y,m,n desc,station"
    )
    cells = native(
        "SELECT year(d) y,isodow(d) w,month(d) m,count(distinct train) n FROM 'site/detail/*/*.parquet' group by all order by y,w,m"
    )
    assert len(expected) == 120 and len(cells) == 168
    for y in [2023, 2024]:
        L("year").select_option(str(y))
        for m in range(1, 13):
            L("month").select_option(str(m))
            expect(L("tools")).to_have_attribute("data-ready", f"{y}-{m:02d}")
            assert L("ranking").inner_text().splitlines() == [
                v
                for r in expected
                if r["y"] == y and r["m"] == m
                for v in (r["station"], format(r["n"], ","))
            ]
        assert p.locator(
            "#heat tr:not(:first-child) td:not(:first-child)"
        ).all_text_contents() == [format(r["n"], ",") for r in cells if r["y"] == y]
    print("120 rankings, 168 cells verified")
    assert not errors, errors
    print("PASS")
    b.close()
