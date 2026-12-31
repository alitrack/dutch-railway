import { snapshot } from "./compare-core.mjs";
const url = (p) => new URL(p, import.meta.url).href;
export async function checked(path, hash) {
  const r = await fetch(path);
  if (!r.ok) throw Error(path + " HTTP " + r.status);
  let buf = await r.arrayBuffer();
  if (path.endsWith(".gz") && new Uint8Array(buf)[0] === 31)
    buf = await new Response(
      new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip")),
    ).arrayBuffer();
  const actual = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buf)),
    (x) => x.toString(16).padStart(2, "0"),
  ).join("");
  if (actual !== hash) throw Error("SHA-256: " + path);
  return buf;
}
export async function start(engine, spatial) {
  let ask, register, close;
  try {
    if (engine === "chDB") {
      const m = await import("./vendor/ch/index.js"),
        bundle = m.selectBundle({ baseUrl: url("vendor/ch"), threads: "st" });
      if (!bundle.supported) throw Error(bundle.reasons.join(", "));
      const buf = await checked(
        bundle.wasmUrl + ".gz",
        "fd083009c21cf350490e41d7d4d7a602fc7331048407a440f4ffbce5ccec0f23",
      );
      const wasmUrl = URL.createObjectURL(
        new Blob([buf], { type: "application/wasm" }),
      );
      let db;
      try {
        db = await m.AsyncChdb.create({ moduleUrl: bundle.moduleUrl, wasmUrl });
      } finally {
        URL.revokeObjectURL(wasmUrl);
      }
      close = () => db.terminate();
      register = (n, b) =>
        db.putFile("/" + n + ".parquet", new Uint8Array(b.slice(0)));
      ask = async (sql) => {
        const raw = (
          await db.query(sql, "JSONCompactEachRowWithNamesAndTypes")
        ).text();
        const [names, types, ...rows] = raw
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        return {
          fields: names.map((n, i) => [n, types[i]]),
          rows: rows.map((row) =>
            row.map((v) => (v === null ? null : String(v))),
          ),
        };
      };
    } else {
      let query, add;
      if (engine === "DuckDB") {
        const duck =
          await import("./vendor/duckdb-wasm-1.33.1-dev136.0.esm.js");
        const worker = new Worker(url("vendor/duckdb-browser-base.worker.js"));
        close = () => worker.terminate();
        const db = new duck.AsyncDuckDB(new duck.VoidLogger(), worker);
        await db.instantiate(url("vendor/duckdb-base.wasm"));
        await db.open({});
        const c = await db.connect();
        query = (s) => c.query(s);
        await query(`SET custom_extension_repository='${url("extensions")}'`);
        for (const ext of spatial ? ["parquet", "spatial"] : ["parquet"]) {
          await query("FORCE INSTALL " + ext);
          await query("LOAD " + ext);
        }
        if (spatial) await query("SET geometry_always_xy=true");
        add = async (n, b) => {
          await db.registerFileBuffer(n, new Uint8Array(b));
          return n;
        };
      } else {
        const db = await (await import("./vendor/ice/ice.js")).connect();
        close = () => db.close();
        query = async (s) => (await db.query(s)).arrow();
        add = (n, b) => db.addFile(n, b);
      }
      register = async (n, b) => {
        const path = await add(n + ".parquet", b.slice(0));
        await query(
          `CREATE TEMP VIEW ${n} AS SELECT * FROM read_parquet(['${path}'])`,
        );
      };
      ask = async (s) => snapshot(await query(s));
    }
    return {
      ask,
      register,
      close,
      version: (await ask("SELECT version()")).rows[0][0],
    };
  } catch (e) {
    await close?.();
    throw e;
  }
}
