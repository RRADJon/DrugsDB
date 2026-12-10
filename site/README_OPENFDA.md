# Complete stored openFDA label snapshot

This release replaces live openFDA search with a **complete local static mirror**
of the Drug Labeling bulk JSON export. Every record in the source export is stored
with the website. Search, browsing, original text/tables, JSON/CSV downloads and
provenance use only files hosted with the site. API/FDA/DailyMed links are optional
citations, never reader dependencies. There is no fallback to eight examples.

Built snapshot: **2026-12-09-71f2467a5e6c-br1**, source export December 9, 2026:

| Measure | Count |
| --- | ---: |
| Source ZIP partitions | 14 |
| Label records, all included | 265,535 |
| Distinct stored field values | 1,321,546 |
| References to those field values | 2,588,408 |
| Integrity-checked compressed data packs | 9,413 |
| Compressed pack bytes | 611,192,092 |

Records are not counts of unique drugs, applications, experiments or approvals.
The export contains prescription, OTC and unapproved products and can contain
multiple SPL sets/versions for related products. They remain separate by record ID.
This does not mirror all Drugs@FDA review PDFs, all historic SPL versions, FAERS,
or image binaries referenced outside the API JSON. Original image URL/alt strings
remain in JSON; the table viewer shows descriptive image text rather than fetching
outside images. All values actually present in the source JSON are preserved.

## Reader architecture

- `current.json` selects an immutable, dated snapshot and contains its manifest hash.
- A background worker loads the complete compressed metadata index and performs
  name/ingredient/manufacturer, application and product-type searches locally.
  No query limits from the openFDA API apply. All pages are browsable.
- A selected label loads its record pack, value locators and compressed source values.
  Repeated values are stored once; similar passages share a compression dictionary.
  This reduces bytes without removing words, tables or label identities.
- Gzip is decoded by the browser. A bundled, Apache-2.0-licensed Brotli WebAssembly
  decoder is served from `vendor/`; it uses no CDN or external service.
- Every loaded file is SHA-256 checked. Reconstructed labels must match their full
  source-record SHA-256 before display. The source-preserving JSON is rendered
  through the existing safe text/table viewer. Active HTML/resource URLs are removed
  from displayed tables; exact original values remain visible/downloadable.
- Text/table packs have a bounded memory cache and at most four concurrent loads
  per phase. The entire 611 MB dataset is not downloaded by every visitor.

The complete metadata index must finish loading before complete searches are
enabled. Its progress is visible. Failure is displayed as a missing/corrupt snapshot,
not as zero results or a complete-but-smaller fallback dataset. Search covers
metadata; within-label search covers the selected label's full section text.

The host still needs to be available. An FDA outage has no effect on saved reading.
For internet-disconnected use, install all snapshot parts and serve the folder
locally; no service worker or silent full-dataset browser download is installed.
Use HTTPS or localhost for SHA-256; `file://` is unsupported.

## Provenance and exports

Each record retains its API ID, SPL set ID, SPL version, effective time and complete
`openfda` metadata. Provenance adds the snapshot ID/manifest, source export date,
retrieval timestamp, bulk source ZIP URL/hash, ZIP member name, **zero-based record
index inside that source JSON**, record SHA-256 and stored record-pack URL.
Each source passage is cited by `section_field[array_index]`. PDF page numbers are
not invented for JSON sources. The full bulk URLs are citations; no browser request
to those URLs is needed to reconstruct the saved label.

Downloads:

| Button | Content |
| --- | --- |
| Original record JSON | Entire reconstructed original record, unaltered values |
| Provenance JSON | Machine-readable snapshot and bulk-source receipt |
| All sections CSV | Every section/array value, including raw HTML tables, regardless of visible filters |
| Result-page JSON | Full records and provenance for the current 10-record result page, not the whole catalog |

CSV rows represent section chunks, not unique experiments. Group by record ID,
section field and array index; sort `chunk_number`; remove one leading apostrophe
when `spreadsheet_formula_escaped=true`; concatenate `content` with no separator.
UTF-8 SHA-256 must equal `content_sha256`. Chunks stay within 30,000 UTF-16 code units
without breaking Unicode characters. All cells are RFC-4180 quoted, newlines are
preserved and UTF-8 BOM is included. Metadata cells are formula-guarded too; original
metadata arrays remain exact in JSON. The CSV includes all snapshot/bulk provenance
columns. Import IDs as text to avoid spreadsheet coercion.

Source content is not independently scientifically verified by openFDA or by this
lossless storage check. FDA states company-submitted API labels may differ from
approved/current-distributed labeling. Revision dates are not approval dates.
Nonclinical/clinical/safety group labels are navigation aids, not experimental
classifications; sections can include both animal and human findings. Missing
sections do not establish absent testing. Adverse-reaction text is not FAERS or
causal surveillance evidence. Existing curated assertions were not newly validated.

## Build and refresh

Python 3.10+ (3.12 recommended); about **20 GB free working disk** is recommended,
more if keeping earlier build directories. No GPU, model or key is required:

```sh
python -m pip install -r requirements-snapshot.txt
python -u scripts/build_snapshot.py --work-dir .snapshot-work --output data/labels
python -u scripts/check_snapshot.py --site .
python -m http.server 8765
```

The builder is sequential and resumable after completed source partitions. It
keeps source ZIPs, CRC-checks them, records SHA-256 receipts, checks each partition's
record count, rejects repeated IDs, and reconstructs every source record against
its original canonical hash. Partial ZIPs are resumed when supported. If the
upstream export changes during/resuming a run, choose a new work directory; it
does not silently mix exports. Build logs show progress. Temporary working files
are retained for restart; remove unneeded work directories manually after verifying
the complete snapshot and keeping any desired source backup.

Field-value storage is clustered losslessly for compression. A bounded-journal
SQLite export prevents the long scan from generating an unbounded WAL. Files are
written atomically into an unpublished staging snapshot. The builder rejects
oversized output and writes `current.json` only after whole-catalog validation.
`check_snapshot.py` then independently verifies every published pack, value hash,
locator, record reference, source position and index ID. It also rejects a complete
site at or above 1,000,000,000 bytes to leave margin beneath the Pages limit.

GitHub workflow `static.yml` builds a fresh full snapshot into `_site` when generated
data are not committed. Only tracked frontend/curated files and the final complete
mirror enter the Pages artifact; source ZIPs, SQLite work files and dependencies do
not. A failed download, build, audit, test or publication leaves the prior deployed
snapshot available. Schedule: Thursday 10:25 UTC plus pushes/manual dispatches.
Successful data refreshes are Pages artifacts rather than huge commits.

If a complete `data/labels/current.json` is explicitly committed, the workflow uses
that frozen snapshot instead and makes no FDA calls, including scheduled runs.
Replace/commit another complete snapshot to update this mode. This alternative
is useful for a fully prebuilt deployment but grows Git history on each replacement.
Do not mix partial data with a pointer to a complete snapshot. The supplied Windows
helper supports `-IncludeSnapshot` explicitly; default mode keeps generated data
out of Git using `.gitignore`. Pages must use GitHub Actions as before.

## Tests

```sh
npm ci --ignore-scripts
npm test
```

The integration test reads the actual complete data and actual worker/decoder
code with every external origin blocked. `TEST_SITE_ROOT` selects a staged site.
The eight retained source fixtures are compared only for their matching source
export date; comparisons for a different export date are explicitly skipped.

For real browser tests, run the HTTP server in another terminal:

```sh
npx playwright install chromium
npm run test:browser
```

The GitHub runner executes browser tests before deployment. They were not locally
executed in the preparation environment because Chromium requires sockets that
environment prohibits. See `OPENFDA_TEST_RESULTS.md` for evidence and limits.

## Format and dependency references

The JSON manifest describes all compressed files, byte sizes and hashes. Record
packs are addressed by the first 3 hex characters of SHA-256(record ID). They store
`direct` original fields and `pooled` field-to-value-hash references. Locator packs
are addressed by the first 3 hex characters of a value hash and identify its content
pack. The content pack maps each value hash to the complete original JSON value.
This is a reversible storage format, not a new scientific schema.

Official source/download guidance: https://open.fda.gov/apis/drug/label/ and
https://open.fda.gov/apis/downloads/ . Upstream bulk-file manifest:
https://api.fda.gov/download.json . Hosting limit reference:
https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits .
Brotli decoder: https://github.com/httptoolkit/brotli-wasm, version 3.0.1;
license is bundled as `vendor/BROTLI_LICENSE.txt`. The prebundled decoder and WASM
are included; no npm/build step is needed for visitors or a local static server.
