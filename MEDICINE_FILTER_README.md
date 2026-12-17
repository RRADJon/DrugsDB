# DrugsDB: default-on approved-medicine filter

## Install

1. Extract `DrugsDB_Medicine_Filter_Update.zip`.
2. Merge all its contents into the root of RRADJon/DrugsDB, preserving the paths. In particular, upload the small `data/medicines/` folder and the new `medicine-reference.js` and `medicine-filter.js` files along with the changed interface and test files. Do not upload the ZIP itself as the site.
3. Commit to main, let the existing Pages workflow finish, and reload with Ctrl+F5.

No workflow replacement is needed. Keep **refresh_labels OFF**. Do not upload the large FDA bulk files or rebuild the label snapshot for this interface change.

## Behavior

A visible **FDA-approved medicines** checkbox sits above A–Z. It is checked on a normal new visit. It filters name/ingredient searches, alphabet counts, pagination and the available label versions. Uncheck it to browse all the saved labels.

The checked scope requires a human prescription or OTC product type and an NDA, ANDA or BLA number matched to an approved ORIGINAL submission in the saved Drugs@FDA reference. Tentative-only approvals and supplemental approvals without an approved original do not qualify.

This is a reversible navigation filter, not a deletion or an ingredient blacklist. Some legitimate monograph-only OTC or otherwise unmatched labels are outside this narrower default scope and remain available when unchecked. Historical approved applications are retained; this is not a current-marketing-status filter. A match verifies the application's presence in the saved approval reference; it does not independently certify every label version as FDA-approved.

The present snapshot's exact-name Ethanol and Magnesium chloride groups have no qualifying labels and disappear in the default view. Approved medicinal uses of chemical ingredients are not blocked by name; for example, the approved ABLYSINOL application remains eligible.

If a hidden label is selected and the checkbox is re-enabled, that entry is cleared from the main view. An explicit bookmark to an excluded label instead opens with the checkbox visibly unchecked. The URL records the scope as medicines=1 or medicines=0. The general search Reset respects the separately selected medicine scope.

Original label JSON, document text, table cells and their hashes stay unchanged. Evidence JSON and Source details additionally expose the filter decision, matched application numbers and approval-reference provenance.

## Offline data reference

The small compressed approval lookup is included under `data/medicines/` and verified by SHA-256 before use. The browser and normal deployment do not contact FDA to build or use it. The complete existing label snapshot remains separate and unchanged.

The lookup was built from the FDA Drugs@FDA data ZIP, published-source date 2026-12-16, with Applications.txt joined to Submissions.txt on the zero-padded application number. ORIG/AP membership is deduplicated. There are 25,548 qualifying application numbers in this saved reference. Original ZIP and member hashes are recorded in `data/medicines/reference-source.json` and in the compressed lookup.

Official source:
https://www.fda.gov/drugs/drug-approvals-and-databases/drugsfda-data-files

Future maintenance is explicit: download a new official source ZIP and run the included standard-library Python helper. It is not part of normal deploys:

```text
python scripts/build_medicine_reference.py --zip drugsatfda.zip --output . --source-date YYYY-MM-DD
```

Commit the resulting reference assets together after running the tests. No source ZIP is included in this update.

## Verification

- All 265,535 saved metadata records were loaded through the actual catalog worker. All mode retains full coverage; checked scope has 40,799 label records grouped into 6,993 names, versus 219,806 groups in All mode. The largest default letter has 665 groups.
- 14 approval-rule, actual-client/worker, UI-scope and catalog-audit checks passed. The UI tests used synthetic navigation metadata and the original Lipitor fixture; record reading was stubbed, while both indexes were actually decoded and hash-checked.
- Four Python source-join regression tests passed, including tentative-only exclusion, zero padding, CP1252 decoding and deduplication.
- An independent line/column join over the two original FDA tables matched all 25,548 application IDs exactly.
- Seven existing core helper checks passed; modified JavaScript files passed syntax validation.
- New UI tests cover the default checkbox, group/letter counts, unchecking to restore all entries, filtered label pickers, browse-mode changes, exported provenance, clearing excluded active entries and explicit nonmedicine bookmarks. Original source objects remained unchanged.

The complete record-pack reconstruction suite and graphical Chromium/layout suite were not rerun locally for this change. Both remain required gates in the existing GitHub workflow. The browser suite now additionally exercises checking/unchecking this new control without bypassing any old assertions. Full-snapshot tests explicitly select All mode where they assert unfiltered coverage.

Run `npm test` after installing the existing dev dependencies; no dependency versions change. Optional source-generator tests:

```text
python -m unittest discover -s tests -p test_medicine_reference.py -v
```

Machine-readable counts and test results are under `reports/` in this package.
