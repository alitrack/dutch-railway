import { compare, plan } from "./compare-core.mjs";
import { start, checked } from "./engines.mjs";
const $ = (id) => document.getElementById(id),
  engines = ["DuckDB", "Iceblood", "chDB"],
  clock = () => performance.now();
let zh =
    (new URLSearchParams(location.search).get("lang") || localStorage.lang) ===
    "zh",
  report,
  busy = false;
const tr = (a, b) => (zh ? b : a);
function add(parent, tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text ?? "";
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
const tasks = {
  pair: ["Two stations · distinct trains", "两站班次去重"],
  rank: ["Top 5 stations", "车站前五"],
  map: ["Mapped stops", "地图站点关联"],
  years: ["Both years", "两年汇总"],
  heat: ["Weekday × month", "星期 × 月份"],
  near: ["Nearest 5 · Utrecht", "乌得勒支最近五站"],
};
const keys = Object.keys(tasks),
  label = (k) => tr(...tasks[k]);
for (let y of [2023, 2024])
  for (let m = 1; m <= 12; m++)
    $("period").add(new Option(`${y}-${String(m).padStart(2, "0")}`));
$("period").value = "2023-04";
for (let k of keys) $("preset").add(new Option(label(k), k));
const edits = {};
function refresh() {
  const k = $("preset").value;
  $("editors").replaceChildren();
  for (let e of engines) {
    const l = add($("editors"), "label", e),
      a = add(l, "textarea");
    a.rows = 5;
    a.spellcheck = false;
    a.value = edits[k]?.[e] ?? plan($("period").value, k, e).sql;
    a.oninput = () => {
      (edits[k] ??= {})[e] = a.value;
      clear();
    };
  }
}
function clear() {
  report = null;
  $("export").disabled = true;
  $("reports").replaceChildren();
  $("progress").textContent = "";
}
$("reset").onclick = () => {
  delete edits[$("preset").value];
  clear();
  refresh();
};
$("period").onchange = () => {
  for (let k of keys) delete edits[k];
  clear();
  refresh();
};
$("preset").onchange = () => {
  clear();
  refresh();
};
function translate() {
  const lang = tr("en", "zh");
  document.documentElement.lang = lang;
  $("back").href = "./?lang=" + lang;
  const labels = {
    back: ["← Explorer", "← 铁路探索"],
    lang: ["中文", "EN"],
    title: ["Compare SQL engines", "SQL 引擎对比"],
    intro: [
      "DuckDB · Iceblood · chDB. Run locally in sequence. Desktop Chromium recommended (Memory64). The first run downloads large Wasm files. Changing month resets edits.",
      "DuckDB · Iceblood · chDB 依次在本机运行。首次运行需下载较大的引擎文件，建议使用支持 Memory64 的桌面 Chromium。切换月份会重置编辑。",
    ],
    run: ["▶ Run selected", "▶ 运行所选"],
    all: ["Run all 6", "全部运行 · 6 项"],
    stop: ["Stop & reload", "停止并重载"],
    label: ["Edit SQL · selected query", "编辑 SQL · 当前查询"],
    reset: ["Restore SQL", "恢复默认 SQL"],
    notes: [
      "The first three queries use the selected month. Heat and distance use its year. Annual totals cover both years. Times in ms include result conversion. Warm = median of 5 repeats. Startup includes runtime loading. Data fetch includes SHA-256 verification. Memory estimates are unavailable without cross-origin isolation. Values are compared as text, preserving nulls and duplicates. Type labels are engine-specific. JSON contains full results and SQL.",
      "前三项使用所选月份，热力图和距离使用所选年份，年度汇总覆盖两年。耗时单位为毫秒，查询含结果转换，热查询取后五次中位数。启动包含运行时加载，数据读取包含 SHA-256 校验。页面未启用跨源隔离，无法可靠测量内存。按文本核对值，保留空值和重复行。类型名称因引擎而异。JSON 包含完整结果和 SQL。",
    ],
  };
  for (const [id, v] of Object.entries(labels)) $(id).textContent = tr(...v);
  document.title = "Rail Lab · " + $("title").textContent;
  for (let o of $("preset").options) o.textContent = label(o.value);
  render();
}
$("lang").onclick = () => {
  zh = !zh;
  localStorage.lang = tr("en", "zh");
  history.replaceState(null, "", "?lang=" + localStorage.lang);
  translate();
};
document.body.classList.toggle("dark", localStorage.theme === "dark");
$("theme").onclick = () =>
  (localStorage.theme = document.body.classList.toggle("dark")
    ? "dark"
    : "light");
const ms = (n) => n.toFixed(2) + " ms";
function render() {
  const root = $("reports");
  root.replaceChildren();
  if (!report) return;
  const { runs, queries } = report;
  $("progress").textContent =
    report.error ||
    (busy ? report.stage : tr("Finished", "运行完成")) + " · " + report.period;
  if (report.fetchMs != null)
    add(
      root,
      "p",
      tr("Shared data", "共享数据") +
        "  " +
        (report.bytes / 1048576).toFixed(2) +
        " MiB / " +
        ms(report.fetchMs),
    );
  for (let k of queries) {
    const box = add(root, "section");
    add(box, "h2", label(k));
    const res = engines.map((e) => runs[e]?.results?.[k]);
    const done = res.every((x) => x?.table);
    const mismatch = res.some(
        (x) => x?.diff?.indices.length && !x.diff.orderOnly,
      ),
      order = res.some((x) => x?.diff?.orderOnly);
    const verdict = add(
      box,
      "p",
      !done
        ? tr("Incomplete", "未完成")
        : mismatch
          ? tr("Values differ", "数值有差异")
          : order
            ? tr("Same rows, different order", "内容一致，顺序不同")
            : tr("✓ Values and order match", "✓ 数值与顺序一致"),
    );
    verdict.style.color = done && !mismatch ? "var(--val)" : "var(--fn)";
    const grid = add(box, "div", "", "cards"),
      max = Math.max(0.001, ...res.map((r) => r?.warm || 0));
    engines.forEach((e, i) => {
      const a = runs[e],
        r = res[i],
        card = add(grid, "div");
      card.style.minWidth = "0";
      add(card, "b", e);
      add(card, "small", a?.version || "—");
      if (a?.error || r?.error) {
        add(card, "p", a.error || r.error);
        return;
      }
      if (!r?.table) return;
      add(card, "div", ms(r.warm), "metric");
      add(card, "div", "", "bar").style.width = (100 * r.warm) / max + "%";
      add(
        card,
        "small",
        tr("Warm ↑ · First ", "热查询 ↑ · 首次 ") + ms(r.times[0]),
      );
      add(
        card,
        "small",
        tr("Startup / setup ", "启动 / 注册 ") +
          ms(a.boot) +
          " / " +
          ms(a.setup),
      );
      add(
        card,
        "p",
        r.table.rows.length +
          tr(" rows", " 行") +
          (r.diff
            ? r.diff.schema
              ? tr(" · same schema", " · 字段一致")
              : tr(" · schema differs", " · 字段或类型不同")
            : tr(" · reference", " · 参照")),
      );
      const table = add(add(card, "div", "", "scroll"), "table"),
        head = add(table, "tr");
      for (let [name, type] of r.table.fields) {
        const th = add(head, "th", name);
        add(th, "small", type);
      }
      const changed = new Set(r.diff?.indices);
      r.table.rows.slice(0, 10).forEach((row, j) => {
        const line = add(table, "tr");
        if (changed.has(j)) line.style.color = "var(--fn)";
        for (let cell of row) add(line, "td", cell ?? "NULL");
      });
      if (r.table.rows.length > 10)
        add(
          card,
          "small",
          tr(
            "First 10 · full data in JSON",
            "仅展示前 10 行 · 完整数据见 JSON",
          ),
        );
      if (changed.size)
        add(
          card,
          "small",
          tr("First differing row ", "首个差异行 ") + (r.diff.indices[0] + 1),
        );
    });
  }
}
async function run(queries) {
  if (busy) return;
  busy = true;
  clear();
  const period = $("period").value,
    runs = {};
  report = {
    period,
    queries,
    runs,
    files: {},
    bytes: 0,
    agent: navigator.userAgent,
    utc: new Date().toISOString(),
    units: "ms",
    packages: ["1.33.1-dev136.0", "0.4.2", "0.4.0"],
  };
  const lock = () => {
    for (let el of document.querySelectorAll(
      "select,textarea,#run,#all,#reset,#lang",
    ))
      el.disabled = busy;
    $("stop").hidden = !busy;
  };
  lock();
  const stage = (s) => {
    report.stage = s;
    render();
  };
  try {
    stage(tr("Checking data", "校验数据"));
    const hashes = await (await fetch("rail-hashes.json")).json(),
      data = new Map(),
      t = clock();
    for (let k of queries)
      for (let { name, path } of plan(period, k, engines[0]).files)
        if (!data.has(name)) {
          const buf = await checked(path, hashes[path]);
          data.set(name, buf);
          report.bytes += buf.byteLength;
          report.files[path] = hashes[path];
        }
    report.fetchMs = clock() - t;
    for (let e of engines) {
      let db;
      const a = (runs[e] = { results: {} });
      stage(e + " …");
      try {
        const t = clock();
        db = await start(e, queries.includes("near"));
        a.boot = clock() - t;
        a.version = db.version;
        const s = clock();
        for (let [name, buf] of data) await db.register(name, buf);
        a.setup = clock() - s;
        for (let k of queries) {
          stage(e + " / " + label(k));
          const sql = edits[k]?.[e] ?? plan(period, k, e).sql,
            r = (a.results[k] = { sql, times: [] });
          try {
            for (let i = 0; i < 6; i++) {
              const t = clock(),
                table = await db.ask(sql);
              r.times.push(clock() - t);
              if (!i) r.table = table;
              else if (JSON.stringify(table) !== JSON.stringify(r.table))
                throw Error(
                  tr("Results changed between repeats", "重复执行结果发生变化"),
                );
            }
            r.warm = r.times.slice(1).sort((a, b) => a - b)[2];
            const ref = runs.DuckDB.results[k]?.table;
            if (e !== "DuckDB" && ref) r.diff = compare(ref, r.table);
          } catch (err) {
            delete r.table;
            r.error = String(err);
          }
        }
      } catch (err) {
        a.error = String(err);
      } finally {
        await db?.close();
      }
    }
  } catch (err) {
    report.error = String(err);
  } finally {
    busy = false;
    lock();
    $("export").disabled = false;
    render();
  }
}
$("run").onclick = () => run([$("preset").value]);
$("all").onclick = () => run(keys);
$("stop").onclick = () => location.reload();
$("export").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(report)], { type: "application/json" }),
  );
  a.download = "rail-" + report.period + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
translate();
refresh();
$("run").disabled = $("all").disabled = false;
