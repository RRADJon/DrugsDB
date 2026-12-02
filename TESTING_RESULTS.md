# Testing results — FDA Evidence Atlas v0.7

Completed 1 December 2026.

| Check | Result | What this establishes |
|---|---|---|
| Baseline extraction workflow tests | 21 passed | Two-round handling, caching/resume, source validation, indexing guards and export mechanics using mock inference |
| Contract/source-export regressions | 10 passed | Citation bookkeeping, no fabricated values, correct absence/admin handling, distinct IDs, route/frequency guard, original PDF source checks and enforced calibration |
| Real Chromium interface checks | 24 passed | Direct Excel import; full Excel/JSON parity; search/filters; exact quotes; NCT search; citations; clinical/preclinical distinction; comparisons; downloads; invalid imports; keyboard navigation; mobile layout; every one of 105 drug pages; machine JSON import |
| Standalone notebook export | Passed | All 11 code cells compile; embedded modules equal source; embedded site assets export successfully; two-application subset excludes the full workbook |
| Workbook transfer audit | Passed | All 148 scientific result rows retain their released values; all 2,504 source fragments reassemble exactly |
| Saved primary PDF source check | Passed | 110 original saved PDF hashes and exact quoted page text checked; all 105 applications have source evidence |
| Expanded saved-version audit | Passed | All 130 saved versions match SHA-256; all 2,504 source fragments match their original PDF page offsets; 109 versions contain the cited fragments |
| Real Gemma/T4 inference | **NOT RUN** | The workspace had no GPU model runtime; Colab must pass calibration before processing documents |
| Live GitHub deployment | **NOT RUN** | Site files and workflow generated; no target repository was supplied |
| Independent scientific interpretation accuracy | **NOT MEASURED** | Source matches do not establish correct interpretation or exhaustive coverage |

The detailed machine-readable results are under `reports/`. The per-application source inventory is `reports/application_source_audit.csv`.

The source check used saved FDA document versions. It did not silently replace historical PDFs with potentially changed live files. The browser tests used the actual workbook and a separately labeled synthetic machine-import fixture; synthetic records are not present in the published dataset.

Scope limits surfaced in the interface: 100 label summaries are not 100 fully normalized study programs; saved sources are not all linked FDA documents; NCT mentions are not normalized trial outcomes; historical source dates are not study dates; animal efficacy can occur under Clinical Studies; missing evidence does not mean absent testing.
