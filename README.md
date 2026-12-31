# Dutch Railway Explorer

[Open the live demo](https://alitrack.github.io/dutch-railway/?lang=en) · [中文版](https://alitrack.github.io/dutch-railway/?lang=zh)

Explore Dutch railway stops in 2023 and 2024 with DuckDB-Wasm, interactive maps and editable SQL in your browser.

## Compare three engines

[Compare in English](https://alitrack.github.io/dutch-railway/compare.html?lang=en) · [中文对比页](https://alitrack.github.io/dutch-railway/compare.html?lang=zh)

Use desktop Chromium with Memory64 over HTTPS or localhost. Click **Run selected** or **Run all 6**. Only the comparison page loads Iceblood and chDB, after a run starts. Each run reads each required Parquet file once and verifies its SHA-256 against `site/rail-hashes.json`. Regenerate these hashes when rebuilding data. Workers execute serially in DuckDB, Iceblood, chDB order. Each engine receives its own copy of the same bytes. Stop reloads the page and discards edits.

Compare April 2023 and April 2024 for Amsterdam Centraal and Utrecht Centraal. The monthly files yield 66,445 stops and 59,808 unique trains, then 71,225 and 64,393. Other presets use precomputed daily or weekday counts and station coordinates. No preset scans all 43 million raw records. The distance example uses a fixed Utrecht point and rounds to 0.01 km. Different spherical formulas can diverge near rounding boundaries.

The first execution and median of five repeats include data conversion into comparable rows. Startup includes fetching the runtime and loading required extensions. Setup registers files and creates views where applicable. chDB uses inline CTEs. Browser caches and execution order affect timing. This measures end-to-end query latency in this page. No memory measurement is available. JSON includes raw samples, query text, runtime versions, checksums, complete rows and zero-based difference indices. Scalar values are compared as text with nulls preserved. Field names and native type labels are compared separately. Use deterministic, ordered, read-only SQL with small result sets. Each edit runs six times. The preview displays up to ten rows.

Run `uv run --with playwright python check_compare.py` against the local site. Set `CHROME` for a custom executable. Pass a trailing-slash site URL to test a deployment.

## Explorer

Select April 2023, open **Raw stops · month** and run `SELECT station, count(*) AS stops FROM raw_month GROUP BY station ORDER BY stops DESC LIMIT 1`. Expect Amsterdam Centraal with 33,426 stops.

Serve `site` with any static HTTP host. For local use run `python -m http.server 18746 --bind 127.0.0.1 --directory site` and visit http://127.0.0.1:18746/?lang=zh or `?lang=en`. No API or Python runtime is needed in the browser. The Worker loads DuckDB-Wasm, Parquet and Spatial from this directory. The SQL editor accepts a query and previews up to 200 rows. Chart buttons restore the original query. Run only trusted SQL.

The browser runs DuckDB **v2.0.1** via the pinned `@duckdb/duckdb-wasm@1.33.1-dev136.0` prerelease. See [runtime provenance](site/vendor/VENDOR-NOTES.md).

## Data and semantics

Based on [Dutch railway SQL](https://duckdb.org/2024/05/31/analyzing-railway-traffic-in-the-netherlands) and [the Streamlit example](https://duckdb.org/2025/03/28/using-duckdb-in-streamlit). Railway data from [Rijden de Treinen](https://www.rijdendetreinen.nl/en/open-data/), via DuckDB. The [train archive](https://www.rijdendetreinen.nl/en/open-data/train-archive) is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). This project selects four columns, partitions them by month and aggregates them for charts. [Stations](https://www.rijdendetreinen.nl/en/open-data/stations) and [distances](https://www.rijdendetreinen.nl/en/open-data/station-distances) are CC0. Country outlines from Natural Earth, public domain.

For a rebuild, download [2023](https://blobs.duckdb.org/nl-railway/services-2023.parquet), [2024](https://blobs.duckdb.org/nl-railway/services-2024.csv.gz), [stations](https://blobs.duckdb.org/nl-railway/stations-2023-09.csv), [tariff stations](https://blobs.duckdb.org/data/stations-2022-01.csv) and [distances](https://blobs.duckdb.org/data/tariff-distances-2022-01.csv) into an empty staging directory. Save [Natural Earth](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson) as `world.json`. Run `duckdb -bail -f /path/to/prepare.sql` and likewise `boundary.sql` there. Copy `daily.parquet`, `rides.parquet`, `stations.parquet`, `detail/`, `nl.json` and the two 2022 CSVs into `site/`.

Rankings count stop rows including cancellations. The map filters to matched stations within its bounds. Nearest uses stations with more than 100 annual stop records and DuckDB 2.0.1 spherical distance with explicit longitude-first coordinates (`geometry_always_xy=true`). The calendar counts distinct service IDs per month and ISO weekday. Raw views keep one row per stop with date, station code, name and service ID. Select a month or year query to fetch the corresponding partitions. The chart uses fixed queries and the SQL editor displays a separate table.

## Verification

With the server running, DuckDB CLI on PATH and Playwright Chromium installed, run `uv run --with playwright python check.py`. Set CHROME to a Chromium executable if needed. The test independently queries monthly Parquet files via native DuckDB and compares the displayed rankings and weekday counts.

## GitHub Pages

The `main` branch holds the project. Publish the contents of `site/` with `git subtree push --prefix=site origin gh-pages`. The `.nojekyll` file keeps the static assets unchanged.
