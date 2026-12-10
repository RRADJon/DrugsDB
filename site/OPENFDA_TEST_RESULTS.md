# Complete saved-label mirror: validation results

Prepared December 10, 2026. Source export: **December 9, 2026**.
Snapshot: **2026-12-09-71f2467a5e6c-br1**.

## Completed build and integrity checks

| Check | Result |
| --- | ---: |
| Downloaded bulk partitions with ZIP CRC and SHA-256 receipts | 14 / 14 |
| Source label records indexed | 265,535 / 265,535 |
| Full source records reconstructed and canonical hashes matched | 265,535 / 265,535 |
| Published original field values independently hash-checked | 1,321,546 |
| Published field references and locators checked | 2,588,408 |
| Compressed packs independently hash/size/decompression checked | 9,413 |
| Source positions and complete index IDs checked | All source records; no omissions/duplicate positions |
| Compressed data bytes | 611,192,092 |
| Pure JavaScript check groups | 7 passed |
| Actual complete-snapshot UI/worker/codec check groups | 9 passed |
| External requests during saved-reader integration tests | **0** |

The complete snapshot was actually downloaded and built in this workspace. It is
not a proposed future download and is not the previous eight-record example cache.
The prebuilt data are supplied in three checked ZIP parts. The installer verifies
every archive before extraction. Individual hosted data files are small; the
complete label site is about 617 MB before adding the existing curated assets,
comfortably below the 1 GB GitHub Pages publication limit. The deployment audit
also checks the final assembled site, including the existing curated data.

The original-value checker is independent of the builder's reconstruction check:
it reads the exported compressed files, verifies every file's SHA-256 and byte sizes,
decompresses them, checks every value hash and locator, checks all record references,
and verifies every source position and metadata-index record ID is covered once.

## Outage test evidence

The integration test uses the **real full saved index and data**, the actual search
worker code and the bundled Brotli WebAssembly decoder. Its fetch handler rejects
every origin except the simulated website host. It successfully:

- Initialized the whole catalog and opened Lipitor, including clinical and nonclinical sections.
- Downloaded a complete source JSON record and its machine-readable provenance.
- Exported section CSV and reassembled every selected-label section exactly, including hash checks.
- Browsed all 265,535 labels and paged forward.
- Searched a second application and opened Keytruda's clinical/nonclinical text.
- Reported a genuine no-match state without substituting a smaller example dataset.
- Completed without any external requests or uncaught UI exceptions.
- Reconstructed eight diverse retained source records exactly, including original
  metadata, text and tables: Lipitor, Keytruda, two Ozempic records, Viltepso,
  Qalsody, Tzield and raxibacumab.

The test artifacts are `tests/core-results.txt`, `tests/offline-results.json`,
`tests/offline-test.log` and `tests/snapshot-check-results.json`. The complete
manifest retains all 14 source ZIP hashes and exact JSON-member locations.

## Iterations and limits

The initial gzip-only format exceeded the Pages size budget and was rejected
before publication. Grouping similar original values and using the bundled Brotli
decoder reduced the complete data to 611 MB without deleting records or fields.
An excessive SQLite WAL during long export scanning was also identified and fixed
with bounded serial journaling. The run resumed from the indexed source files.
No partial snapshot was promoted during either failure.

These are **data-integrity tests**, not independent scientific validation of label
claims or of the old curated study assertions. All source values remain company-
submitted label data, not automatically FDA-approved/current-distributed labeling
or normalized study results. Counts refer to API label records, not unique drugs
or experiments. External image binaries, FDA review PDFs and FAERS are not included.

JSDOM tests do not verify visual rendering. A real local Chromium run is blocked by
this environment's Unix-socket restrictions. Real-browser end-to-end/mobile tests
are supplied and configured to run on GitHub **before** deployment, with external
requests blocked. They are not reported as locally passed. The Windows PowerShell
installer/publisher was reviewed but was not executed on Windows.

No authenticated GitHub session was available here, so no public commit, push or
deployment has been made. The code-only workflow builds a full snapshot on GitHub;
the `-IncludeSnapshot` publisher option can instead deploy the supplied prebuilt
snapshot without any FDA access. Failed refreshes do not replace the last complete
published deployment.
