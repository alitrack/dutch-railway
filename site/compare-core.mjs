// Preserve nulls, bigint, decimal coefficients and list boundaries without JSON number coercion.
function cell(v) {
  if (v == null) return null;
  if (typeof v === "object" && !ArrayBuffer.isView(v) && v[Symbol.iterator])
    return Array.from(v, cell);
  return String(v);
}
export function snapshot(table) {
  const fields = table.schema.fields.map((f) => [f.name, String(f.type)]);
  const columns = fields.map((_, i) => table.getChildAt(i));
  return {
    fields,
    rows: Array.from({ length: table.numRows }, (_, i) =>
      columns.map((c) => cell(c.get(i))),
    ),
  };
}
export function compare(a, b) {
  const schema = JSON.stringify(a.fields) === JSON.stringify(b.fields);
  const keys = (t) => t.rows.map((row) => JSON.stringify(row));
  const x = keys(a),
    y = keys(b);
  const indices = [];
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if (x[i] !== y[i]) indices.push(i);
  const orderOnly =
    indices.length > 0 &&
    x.length === y.length &&
    JSON.stringify(x.sort()) === JSON.stringify(y.sort());
  return { schema, indices, orderOnly };
}
export function plan(period, key, engine) {
  const [y, m] = period.split("-").map(Number),
    ch = engine === "chDB";
  const dist = ch
    ? "greatCircleDistance(lon,lat,5.11,52.089)"
    : engine === "DuckDB"
      ? "ST_Distance_Sphere(ST_Point(lon,lat),ST_Point(5.11,52.089))"
      : `12742000*asin(sqrt(pow(sin(radians(lat-52.089)/2),2)
 +cos(radians(52.089))*cos(radians(lat))*pow(sin(radians(lon-5.11)/2),2)))`;
  const month = `year(d)=${y} AND month(d)=${m}`;
  const [names, sql] = {
    pair: [
      ["raw_month"],
      `SELECT count(*) AS stops, ${ch ? "uniqExact(train)" : "count(DISTINCT train)"} AS trains
 FROM raw_month WHERE station IN ('Amsterdam Centraal','Utrecht Centraal')`,
    ],
    rank: [
      ["daily"],
      `SELECT station, sum(n)::INT AS stops FROM daily WHERE ${month}
 GROUP BY station ORDER BY stops DESC, station LIMIT 5`,
    ],
    map: [
      ["daily", "stations"],
      `SELECT a.code AS code,s.station AS station,sum(n)::INT AS stops
 FROM daily a JOIN stations s USING(code) WHERE ${month}
 AND lat BETWEEN 50.65 AND 53.65 AND lon BETWEEN 2.8 AND 8
 GROUP BY a.code,s.station ORDER BY stops DESC,code,station`,
    ],
    years: [
      ["daily"],
      `SELECT year(d) AS y,sum(n)::INT AS stops,count(DISTINCT d) AS days
 FROM daily GROUP BY y ORDER BY y`,
    ],
    heat: [
      ["rides"],
      ch
        ? `SELECT w,${Array.from({ length: 12 }, (_, i) => "maxIf(n,m=" + (i + 1) + ') AS "' + (i + 1) + '"').join(", ")}
 FROM rides WHERE y=${y} GROUP BY w ORDER BY w`
        : `PIVOT (SELECT w,m,n FROM rides WHERE y=${y})
 ON m IN (1,2,3,4,5,6,7,8,9,10,11,12) USING max(n) GROUP BY w ORDER BY w`,
    ],
    near: [
      ["daily", "stations"],
      `SELECT station, round(${dist}/1000,2) AS km FROM stations
 WHERE code IN (SELECT code FROM daily WHERE year(d)=${y} GROUP BY code HAVING sum(n)>100)
 ORDER BY km,station LIMIT 5`,
    ],
  }[key];
  const files = names.map((name) => ({
    name,
    path:
      name === "raw_month"
        ? `detail/period=${period}/data_0.parquet`
        : name + ".parquet",
  }));
  return {
    files,
    sql: ch
      ? "WITH " +
        names
          .map((n) => `${n} AS (SELECT * FROM file('/${n}.parquet','Parquet'))`)
          .join(",\n") +
        "\n" +
        sql
      : sql,
  };
}
