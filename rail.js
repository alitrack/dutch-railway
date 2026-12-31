import * as duck from "./vendor/duckdb-wasm-1.33.1-dev136.0.esm.js";
const $ = (id) => document.getElementById(id),
  url = (p) => new URL(p, document.baseURI).href;
let zh =
  (new URLSearchParams(location.search).get("lang") || localStorage.lang) ===
  "zh";
const tr = (en, cn) => (zh ? cn : en),
  fmt = (n) => Number(n).toLocaleString("en-US"),
  pad = (n) => String(n).padStart(2, "0");
let db,
  c,
  rings,
  point = [52.089, 5.11],
  tick,
  rev = 0,
  edited = false,
  seq = 0;
const year = () => +$("year").value,
  month = () => +$("month").value,
  day = () => +$("day").value;
const period = () => year() + "-" + pad(month()),
  date = () => period() + "-" + pad(day());
const names = {
  rank: ["Top 5", "前五名"],
  map: ["Station activity", "停靠热度"],
  near: ["Nearest 5", "最近五站"],
  heat: ["Train counts", "去重班次"],
  summer: ["Summer · max_by", "夏季前三"],
  window: ["Summer · rank", "夏季窗口排名"],
  far: ["Rail distance · UNPIVOT", "铁路距离"],
  compare: ["Year comparison", "年度对比"],
  detail: ["Raw stops · month", "当月停站明细"],
  full: ["Raw stops · year", "全年停站明细"],
};
function queries() {
  const where =
      `year(d)=${year()} AND month(d)=${month()}` +
      (day() ? ` AND d=DATE '${date()}'` : ""),
    summer = `WITH totals AS (
 SELECT month(d) AS m, station, sum(n)::INT AS stops FROM daily
 WHERE year(d)=${year()} AND month(d) BETWEEN 6 AND 8 GROUP BY ALL
)`;
  return {
    rank: `SELECT station, sum(n)::INT AS stops FROM daily
WHERE ${where}
GROUP BY station ORDER BY stops DESC, station LIMIT 5`,
    map: `SELECT code, s.station, lat, lon, sum(n)::INT AS stops
FROM daily a JOIN stations s USING(code)
WHERE ${where} AND lat BETWEEN 50.65 AND 53.65 AND lon BETWEEN 2.8 AND 8
GROUP BY ALL ORDER BY stops DESC`,
    near: `SELECT station, lat, lon, round(ST_Distance_Sphere(
 ST_Point(lon,lat), ST_Point(${point[1]},${point[0]})) / 1000, 2) AS km
FROM stations WHERE code IN (
 SELECT code FROM daily WHERE year(d)=${year()} GROUP BY code HAVING sum(n)>100
) ORDER BY km, station LIMIT 5`,
    heat: `PIVOT (SELECT w,m,n FROM rides WHERE y=${year()})
ON m IN (1,2,3,4,5,6,7,8,9,10,11,12) USING max(n) GROUP BY w ORDER BY w`,
    summer: `${summer}
SELECT m, max_by(station,stops,3) AS top3 FROM totals GROUP BY m ORDER BY m`,
    window: `${summer}
SELECT *, rank() OVER (PARTITION BY m ORDER BY stops DESC) AS r
FROM totals QUALIFY r<=3 ORDER BY m,r`,
    far: `WITH distances AS (FROM read_csv('tariff-distances-2022-01.csv',nullstr='XXX')),
pairs AS (UNPIVOT distances ON COLUMNS(* EXCLUDE Station) INTO NAME dest VALUE km),
nl AS (FROM 'stations-2022-01.csv' WHERE country='NL')
SELECT a.name_long AS origin,b.name_long AS destination,km
FROM pairs JOIN nl a ON Station=a.code JOIN nl b ON dest=b.code
WHERE Station<dest ORDER BY km DESC,origin LIMIT 3`,
    compare: `SELECT year(d) AS y, sum(n)::INT AS stops, count(DISTINCT d) AS days
FROM daily GROUP BY ALL ORDER BY y`,
    detail: `SELECT station,count(*) AS stops,count(DISTINCT train) AS trains
FROM raw_month GROUP BY station ORDER BY stops DESC LIMIT 10`,
    full: `SELECT month(d) AS m, arg_max(station,stops) AS busiest, max(stops) AS stops
FROM (SELECT date_trunc('month', d) AS d, station, count(*) AS stops
 FROM raw_year GROUP BY 1,2) GROUP BY 1 ORDER BY 1`,
  };
}
function translate() {
  $("compare").href = "compare.html?lang=" + tr("en", "zh");
  document.documentElement.lang = tr("en", "zh");
  $("lang").textContent = tr("中文", "EN");
  document
    .querySelectorAll("[data-t]")
    .forEach((el) => (el.textContent = tr(...el.dataset.t.split("|"))));
  for (const [id, opts] of [
    [
      "month",
      Array.from({ length: 12 }, (_, i) => [
        i + 1,
        tr(
          new Date(2023, i, 1).toLocaleString("en", { month: "long" }),
          `${i + 1}月`,
        ),
      ]),
    ],
    ["preset", Object.entries(names).map(([k, v]) => [k, tr(...v)])],
  ]) {
    const old = $(id).value;
    $(id).replaceChildren(...opts.map(([k, v]) => new Option(v, k)));
    if (old) $(id).value = old;
  }
  $("note").textContent = tr(
    "Scheduled stop records include cancellations. Map uses the September 2023 station list. Nearest stations require over 100 records in the selected year. Tariff distances use January 2022 data.",
    "停站记录含取消班次。地图使用 2023 年 9 月站表。最近五站限所选年份停站记录超过 100 条的车站。计费距离使用 2022 年 1 月数据。",
  );
  help();
}
function help() {
  const k = $("preset").value;
  $("info").textContent =
    {
      full: tr(
        "Loads 12 monthly files (~36 MiB). raw_year contains d, code, station, train.",
        "按需读取 12 个月（约 36 MiB）。raw_year 含 d、code、station、train。",
      ),
      detail: tr(
        "Loads one month (~3 MiB). Columns: d, code, station, train.",
        "按需读取当月（约 3 MiB），字段为 d、code、station、train。",
      ),
    }[k] ||
    tr(
      "Edit a query and run it to update the table. Charts use the original queries.",
      "修改 SQL 后运行可更新结果表。图表沿用原始查询。",
    );
}
const query = async (sql) =>
  (await c.query(sql)).toArray().map((r) => r.toJSON());
async function fetchOK(p) {
  const r = await fetch(url(p));
  if (!r.ok) throw Error(`${p} HTTP ${r.status}`);
  return r;
}
const files = new Map();
function register(name, path = name) {
  if (!files.has(name))
    files.set(
      name,
      fetchOK(path)
        .then((r) => r.arrayBuffer())
        .then((b) => db.registerFileBuffer(name, new Uint8Array(b)))
        .catch((e) => {
          files.delete(name);
          throw e;
        }),
    );
  return files.get(name);
}
function stop() {
  clearInterval(tick);
  tick = null;
  $("play").textContent = "▶";
}
function error(e) {
  stop();
  $("status").textContent = e.stack || String(e);
}
function items(id, data, key) {
  $(id).replaceChildren();
  for (const a of data) {
    const row = document.createElement("div");
    row.className = "item";
    const num = document.createElement("b");
    num.textContent = key === "km" ? a.km.toFixed(2) + " km" : fmt(a.stops);
    row.append(a.station, num);
    $(id).append(row);
    if (key === "stops") {
      const bar = document.createElement("div");
      bar.className = "bar";
      bar.style.width = (a.stops / data[0].stops) * 100 + "%";
      $(id).append(bar);
    }
  }
}
function paint(data) {
  const ctx = $("map").getContext("2d"),
    x = (l) => ((l - 2.8) * 1000) / 5.2,
    y = (l) => ((53.65 - l) * 940) / 3;
  ctx.fillStyle = "#d9e9f1";
  ctx.fillRect(0, 0, 1000, 940);
  ctx.fillStyle = "#fbf9ef";
  ctx.strokeStyle = "#a9c3ca";
  ctx.lineWidth = 2;
  for (const [j, geo] of rings.entries()) {
    ctx.fillStyle = j ? "#e1e6e3" : "#fbf9ef";
    for (const polygon of typeof geo.rings[0][0][0] === "number"
      ? [geo.rings]
      : geo.rings) {
      ctx.beginPath();
      for (const ring of polygon)
        for (const [i, [lon, lat]] of ring.entries())
          ctx[i ? "lineTo" : "moveTo"](x(lon), y(lat));
      ctx.fill("evenodd");
      ctx.stroke();
    }
  }
  const dot = (u, v, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(u, v, r, 0, 2 * Math.PI);
    ctx.fill();
  };
  for (const a of [...data].reverse()) {
    const u = x(a.lon),
      v = y(a.lat),
      t = Math.sqrt(a.stops / (day() ? 1500 : 46000)),
      r = 9 + 42 * t,
      g = ctx.createRadialGradient(u, v, 0, u, v, r);
    g.addColorStop(0, t > 0.6 ? "#f53c16ee" : "#0086a6ac");
    g.addColorStop(1, "#009cc000");
    dot(u, v, r, g);
    dot(u, v, 3 + 5 * t, "#143854");
  }
  ctx.font = "bold 23px sans-serif";
  ctx.lineWidth = 6;
  ctx.strokeStyle = "white";
  ctx.fillStyle = "#132e4d";
  for (const [code, label] of [
    ["ASD", "Amsterdam"],
    ["UT", "Utrecht"],
    ["RTD", "Rotterdam"],
    ["GN", "Groningen"],
    ["MT", "Maastricht"],
  ]) {
    const a = data.find((v) => v.code === code);
    if (a) {
      ctx.strokeText(label, x(a.lon) + 12, y(a.lat));
      ctx.fillText(label, x(a.lon) + 12, y(a.lat));
    }
  }
  const u = x(point[1]),
    v = y(point[0]);
  dot(u, v, 14, "white");
  dot(u, v, 10, "#e6205d");
  dot(u, v, 4, "white");
}
function heat(rows) {
  const v = rows.flatMap((r) =>
      Array.from({ length: 12 }, (_, i) => Number(r[i + 1])),
    ),
    lo = Math.min(...v),
    hi = Math.max(...v),
    table = document.createElement("table");
  const header = table.insertRow();
  header.insertCell();
  for (let i = 1; i <= 12; i++) header.insertCell().textContent = i;
  for (const r of rows) {
    const row = table.insertRow();
    row.insertCell().textContent = tr(
      "Mon Tue Wed Thu Fri Sat Sun",
      "周一 周二 周三 周四 周五 周六 周日",
    ).split(" ")[Number(r.w) - 1];
    for (let i = 1; i <= 12; i++) {
      const td = row.insertCell(),
        t = (Number(r[i]) - lo) / (hi - lo);
      td.style.background = `hsl(201 66% ${95 - 65 * t}%)`;
      td.style.color = t > 0.57 ? "white" : "#132e4d";
      td.textContent = fmt(r[i]);
      td.onclick = () => {
        $("month").value = i;
        change();
      };
    }
  }
  $("heat").replaceChildren(table);
  $("scale").textContent =
    tr("Light → dark · ", "浅色 → 深色 · ") +
    fmt(lo) +
    " – " +
    fmt(hi) +
    " · COUNT(DISTINCT Service:RDT-ID)";
}
function clear() {
  seq++;
  $("time").textContent = "";
  $("result").replaceChildren();
}
function reset() {
  edited = false;
  clear();
  $("sql").value = queries()[$("preset").value];
  help();
}
let heatYear = "";
async function refresh() {
  const id = ++rev,
    q = queries(),
    tag = year() + ":" + zh;
  $("date").textContent = day() ? date() : tr("All month", "全月");
  if (!edited && $("sql").value !== q[$("preset").value]) reset();
  try {
    const [ranking, points, near, totals, hm] = await Promise.all([
      query(q.rank),
      query(q.map),
      query(q.near),
      query(
        `SELECT sum(n)::INT AS n FROM daily WHERE year(d)=${year()} AND month(d)=${month()} ${day() ? `AND d=DATE '${date()}'` : ""}`,
      ),
      heatYear === tag ? null : query(q.heat),
    ]);
    if (id !== rev) return;
    items("ranking", ranking, "stops");
    items("nearby", near, "km");
    paint(points);
    if (hm) {
      heat(hm);
      heatYear = tag;
    }
    const n = totals[0].n;
    $("summary").textContent =
      (day() ? date() : period()) +
      "  ·  " +
      fmt(n) +
      tr(" stop records", " 条停站记录") +
      "  ·  " +
      points.length +
      tr(" mapped stations", " 个地图车站");
    $("legend").textContent =
      tr(
        "Blue → red · more stops. Outside map or unmatched: ",
        "蓝 → 红表示停靠次数增加。无坐标或图外记录 ",
      ) + fmt(n - points.reduce((s, r) => s + r.stops, 0));
    $("tools").dataset.ready = day() ? date() : period();
  } catch (e) {
    error(e);
  }
}
function change() {
  stop();
  clear();
  $("day").max = new Date(year(), month(), 0).getDate();
  $("day").value = 0;
  refresh();
}
async function raw(k) {
  const y = year(),
    m = month(),
    paths = [];
  for (let i = 1; i <= 12; i++) {
    if (k === "detail" && i !== m) continue;
    const p = y + "-" + pad(i),
      name = p + ".parquet";
    await register(name, `detail/period=${p}/data_0.parquet`);
    paths.push(`'${name}'`);
  }
  await c.query(
    `CREATE OR REPLACE VIEW ${k === "full" ? "raw_year" : "raw_month"} AS SELECT * FROM read_parquet([${paths}])`,
  );
}
async function execute() {
  stop();
  clear();
  const id = seq,
    k = $("preset").value,
    sql = $("sql").value.trim().replace(/;\s*$/, "");
  $("run").disabled = true;
  $("time").textContent = "…";
  const start = performance.now();
  try {
    if (k === "detail" || /\braw_month\b/i.test(sql)) await raw("detail");
    if (id !== seq) return;
    if (k === "full" || /\braw_year\b/i.test(sql)) await raw("full");
    if (id !== seq) return;
    const result = await c.query(
      `SELECT * FROM (${sql}\n) AS preview LIMIT 201`,
    );
    if (id !== seq) return;
    const table = document.createElement("table"),
      h = table.insertRow();
    for (const f of result.schema.fields) h.insertCell().textContent = f.name;
    for (const a of result.toArray().slice(0, 200)) {
      const r = table.insertRow();
      for (let i = 0; i < result.numCols; i++) {
        const val = a[result.schema.fields[i].name];
        r.insertCell().textContent = val == null ? "NULL" : String(val);
      }
    }
    $("result").replaceChildren(table);
    $("time").textContent =
      (result.numRows > 200
        ? tr(
            "More than 200 rows · first 200 shown",
            "超过 200 行，仅显示前 200 行",
          )
        : result.numRows + tr(" rows", " 行")) +
      " · " +
      Math.round(performance.now() - start) +
      " ms";
  } catch (e) {
    if (id === seq)
      $("time").textContent = tr("Query failed · ", "查询失败 · ") + e.message;
  } finally {
    $("run").disabled = false;
  }
}
$("lang").onclick = () => {
  zh = !zh;
  localStorage.lang = tr("en", "zh");
  translate();
  if (c && !$("tools").disabled) refresh();
};
$("theme").onclick = () =>
  (localStorage.theme = document.body.classList.toggle("dark")
    ? "dark"
    : "light");
document.body.classList.toggle("dark", localStorage.theme === "dark");
translate();
$("year").onchange = $("month").onchange = change;
$("day").oninput = () => {
  stop();
  refresh();
};
$("play").onclick = () => {
  if (tick) return stop();
  $("play").textContent = "Ⅱ";
  tick = setInterval(() => {
    $("day").value = (day() % Number($("day").max)) + 1;
    refresh();
  }, 650);
};
$("map").onclick = (e) => {
  const r = $("map").getBoundingClientRect();
  point = [
    53.65 - (3 * (e.clientY - r.top)) / r.height,
    2.8 + (5.2 * (e.clientX - r.left)) / r.width,
  ].map((n) => +n.toFixed(6));
  refresh();
};
$("sql").oninput = () => {
  edited = true;
  clear();
};
$("preset").onchange = $("reset").onclick = reset;
$("run").onclick = execute;
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("sql").value);
    $("copy").textContent = "✓";
    setTimeout(() => ($("copy").textContent = tr("Copy", "复制")), 1200);
  } catch {
    $("sql").select();
  }
};
document.querySelectorAll("[data-q]").forEach(
  (b) =>
    (b.onclick = () => {
      stop();
      $("preset").value = b.dataset.q;
      reset();
      $("lab").scrollIntoView();
      execute();
    }),
);
async function boot() {
  db = new duck.AsyncDuckDB(
    new duck.VoidLogger(),
    new Worker(url("vendor/duckdb-browser-base.worker.js")),
  );
  await db.instantiate(url("vendor/duckdb-base.wasm"));
  await db.open({});
  c = await db.connect();
  await c.query(`SET custom_extension_repository='${url("extensions")}'`);
  for (const x of ["parquet", "spatial"]) {
    $("status").textContent = "DuckDB · " + x + " …";
    await c.query(`FORCE INSTALL ${x}`);
    await c.query(`LOAD ${x}`);
  }
  await c.query("SET geometry_always_xy=true");
  rings = await (await fetchOK("nl.json")).json();
  await Promise.all(
    [
      "daily.parquet",
      "rides.parquet",
      "stations.parquet",
      "stations-2022-01.csv",
      "tariff-distances-2022-01.csv",
    ].map((f) => register(f)),
  );
  for (const x of ["daily", "rides", "stations"])
    await c.query(`CREATE TABLE ${x} AS FROM '${x}.parquet'`);
  $("status").textContent =
    "DuckDB-Wasm 1.33.1-dev136.0 · DuckDB " + (await query("SELECT version() AS v"))[0].v;
  $("day").max = 31;
  reset();
  await refresh();
  if (!$("tools").dataset.ready) return;
  $("tools").disabled = $("month").disabled = $("year").disabled = false;
  await execute();
}
boot().catch(error);
