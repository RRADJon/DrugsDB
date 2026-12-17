# Clean UI update — verification results

Prepared December 10, 2026 for RRADJon/DrugsDB. This update is packaged for upload; it has not been committed or deployed because no authenticated GitHub session is available here.

| Check | Result |
| --- | --- |
| Core helpers | 7 passed |
| Repository source-fixture presentation audit | 8 label records passed |
| Additional diverse-label audit | 22 records passed; 571 distinct tables |
| Full snapshot + real catalog worker + DOM integration checks | 19 passed |
| Catalog record coverage in both name and ingredient browsing | 265,535 source records |
| External network requests during integration checks | 0 |
| Local snapshot requests exercised | 637 |
| Original saved record comparisons | 8 reconstructions matched retained original API records exactly |
| CSS syntax | 124 rules parsed |
| JavaScript syntax / local HTML assets | Passed |
| Real Chromium layout and browser checks | Prepared for the existing GitHub Actions workflow; not executed in this workspace |

## What was verified

- A–Z navigation, list pagination, name and ingredient search, application lookup, and record/SPL ID lookup.
- Unknown-name records remain separate and accessible by ID rather than being collapsed into one drug.
- Topic and format filtering, within-drug search, readable first-item expansion, label switching and failure handling.
- CSV chunk reconstruction without truncation; JSON records stay unchanged.
- Per-item source references, hashes, field/array locations and bulk provenance in exports.
- Lipitor's 18 raw table occurrences display as 14 distinct tables across all label fields. Two PK tables each retain three source-field aliases. Numeric values such as 8.69 remain unchanged; source footnotes are separate from numeric cells.
- All retained narrative spans in the 22-record audit match their exact source substrings. Rendering does not change the underlying records.
- SPL paragraph breaks, footnotes and merged-header coordinates survive table processing.
- Sanitization drops scripts, event handlers and external resource loads.
- No requested banner/disclaimer/manifest status text appears in the success view. Source details remain available on demand.
- The complete saved catalog works during the tests with all outside servers, including openFDA, blocked.

This checks software behavior and faithful presentation of label data. It is not a new scientific study extraction or independent adjudication of the source label's conclusions. The full existing snapshot is retained; the diverse-label audit does not claim to have manually interpreted every label.

## Reproduce

Run `npm test` in the repository after merging the patch. This executes the 7 helper checks, the source-fixture presentation audit and the full-snapshot DOM suite. Run `node tests/evidence.test.cjs <directory>` to audit additional original-label JSON files.

The existing Pages workflow also runs `npm run test:browser` against the staged complete site with third-party requests blocked. That suite checks real rendering, downloads, A–Z navigation, footnotes, source dialogs and desktop/mobile page width. A successful deployment is still required before the live site will change.

Machine-readable results are in `reports/clean-ui-offline-results.json` and `reports/clean-ui-source-audit.json` inside the package.
