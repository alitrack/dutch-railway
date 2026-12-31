import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, plan } from "./site/compare-core.mjs";
const t = { fields: [["n", "Int64"]], rows: [[null], ["1"], ["1"]] };
test("distinguish order, multiplicity, null and type", () => {
  assert.deepEqual(compare(t, { ...t, rows: [["1"], [null], ["1"]] }), {
    schema: true,
    indices: [0, 1],
    orderOnly: true,
  });
  for (const rows of [
    [[null], ["1"]],
    [["null"], ["1"], ["1"]],
    [[null], [null], ["1"]],
  ]) {
    const diff = compare(t, { ...t, rows });
    assert.ok(diff.indices.length);
    assert.equal(diff.orderOnly, false);
  }
  assert.equal(compare(t, { ...t, fields: [["n", "UInt64"]] }).schema, false);
});
test("share input paths and bind dates across dialects", () => {
  for (const key of ["pair", "map", "heat", "near", "rank", "years"])
    for (const engine of ["Iceblood", "chDB"]) {
      const p = plan("2024-02", key, engine);
      assert.deepEqual(p.files, plan("2024-02", key, "DuckDB").files);
      if (key === "pair") assert.match(p.files[0].path, /period=2024-02/);
      if (key === "rank")
        assert.match(p.sql, /year\(d\)=2024 AND month\(d\)=2/);
    }
});
