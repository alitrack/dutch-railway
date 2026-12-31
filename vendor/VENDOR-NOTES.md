# Local runtime

The [npm package](https://registry.npmjs.org/@duckdb/duckdb-wasm/-/duckdb-wasm-1.33.1-dev136.0.tgz) is pinned to `1.33.1-dev136.0` (prerelease). Chromium reports DuckDB `v2.0.1` and platform `wasm_eh` from `SELECT version(), platform FROM pragma_platform()`. The single-threaded base Worker and engine are copied directly from `dist/`. The ESM file is `dist/duckdb-browser.mjs` with both `apache-arrow` imports redirected to `./apache-arrow.esm.js`.

Apache Arrow 17.0.0, flatbuffers 24.3.25 and tslib 2.6.3 remain local. Signed Parquet and Spatial binaries come from https://extensions.duckdb.org/v2.0.1/wasm_eh/. Keep the engine, Worker and extensions matched.

## SHA-256

```text
fa88a43aa7366f3ac3b6d0ea6b3a0292c8da45b06070aabcd56da1233078ebcf  site/extensions/v2.0.1/wasm_eh/parquet.duckdb_extension.wasm
078fd6e1d9236835d1731e2df893723a5a2a91e41ac0fab802972bcd1db2d9d6  site/extensions/v2.0.1/wasm_eh/spatial.duckdb_extension.wasm
5ecb7b199c69d6c4fcfd72fb8052ac44433d344aee2f7cdae2ff1df76a352429  site/vendor/duckdb-browser-base.worker.js
a09f306e600ed5ef708b9c41983735d914fbaec26e9d38959239b99678cbdca5  site/vendor/duckdb-base.wasm
b26dea76877feea79b1b7cd4a231009fa6cb45d9b5ed2fac08d541ade21b0734  site/vendor/duckdb-wasm-1.33.1-dev136.0.esm.js
```
## Optional comparison engines

* `ice/` uses [iceblood-wasm 0.4.2](https://www.npmjs.com/package/iceblood-wasm/v/0.4.2), including the Arrow 21 browser bundle built in `alitrack/stocks-parquet-demo` at `9120f30`. See the included notices. Snapshot and row comparison functions are adapted from that project.
* `ch/` uses the single-threaded [chdb-wasm 0.4.0](https://www.npmjs.com/package/chdb-wasm/v/0.4.0) distribution from `alitrack/stocks-chdb-demo` at `9cc268f`. The Wasm file was compressed with `gzip -n -1`. The page verifies the decompressed SHA-256 before passing it to the worker. See `ch/LICENSE`.
