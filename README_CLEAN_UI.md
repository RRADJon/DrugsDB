# DrugsDB clean drug explorer

This is a frontend update for the existing RRADJon/DrugsDB GitHub Pages repository. It uses the complete saved-label snapshot already supported by that repository.

## Install on GitHub

1. Extract **DrugsDB_Clean_UI_Update.zip** on your computer.
2. Open the `DrugsDB` repository on GitHub. Choose **Add file → Upload files**.
3. Upload the extracted contents into the repository root. `index.html` must replace the existing root `index.html`; do not upload the ZIP itself or put everything inside an extra folder. Keep the `tests/` and `reports/` paths from the ZIP. When using a local Git checkout, copy the extracted contents over that checkout and merge folders.
4. Commit the changes. Let the existing Pages Actions workflow finish. Reload the website with **Ctrl+F5** once deployment succeeds.

Keep the existing `data/`, `vendor/`, `scripts/`, `labels-core.js`, `snapshot-io.js`, `package-lock.json`, source fixtures, and `.github/workflows/` files. This patch does not replace the saved dataset or deployment workflow. You do not need to upload the large source ZIPs again.

The `package.json` update adds a source-preservation test; dependency versions are unchanged. The existing `npm test` and `npm run test:browser` workflow commands remain valid.

## Interface

- One drug at a time, selected from a searchable A–Z list. Names beginning with numbers or other characters are under **#**.
- Records without harmonized names are listed by label ID under **#** and remain searchable by record or SPL set ID.
- Browse by drug name or ingredient. Names are navigation folders; the label selector still provides each separate source record.
- Topic tabs for nonclinical/tox, PK, PD, clinical safety, adverse reactions, clinical studies and other label fields.
- Tables and original text in one expandable list. The first matching item opens automatically. Large tables have an Expand control.
- Filters for application, product type, format and text within the selected label.
- Source metadata and exact field locations are available through **Source**, rather than occupying the main view.
- Existing `#drug=125514`, application links and label bookmarks remain supported. New bookmarks also retain topic, format and expanded item.

## Data and exports

No model-generated study results or inferred numeric values are added. The original JSON record stays unchanged.

**JSON:** filtered evidence includes original source content, parsed table cells, row/column coordinates, row/column spans, footnotes, source aliases and the original record's bulk provenance. Original label JSON is separately downloadable.

**Evidence CSV:** includes one or more reversible chunks per item, topic, record identifiers, exact field/array references, snapshot ID, record hash and complete provenance JSON. Table content is the original field HTML. Text content is the exact retained source span. Large content is chunked to fit spreadsheet cells. `formula_escaped=true` means remove exactly one leading apostrophe when reconstructing `content`.

**Table CSV:** each table has an export with one row per original cell, 0-based row/column coordinates, merged-header spans, multiline cell text, footnote references and full source provenance. `formula_escaped` applies to `cell_text`. It is a long-form grid, so it does not lose merged cells by guessing a single header row. Table JSON also retains the original cell HTML.

**Original sections CSV:** exports every original label section, including original repeated values. The clean presentation does not remove those values from the source record.

All source positions use JavaScript UTF-16 code units, with an exclusive `end`. `sources[].value_sha256` hashes the complete original field value. Bulk provenance identifies the source ZIP/member, record index and record hash.

## Presentation rules

- Identical table field HTML is shown once per table position; all original field/array aliases remain attached. Similar but nonidentical tables are not merged.
- Exact duplicated narrative spans and exact child-section text repeated inside parent fields are displayed once; original field values remain in raw exports.
- FDA SPL paragraph breaks and footnotes are rendered separately so footnote prose does not appear inside numeric cells.
- Explicit Animal Data / Human Data and Clinical Trials Experience / Postmarketing Experience headings produce separate, source-linked text spans when present.
- Topic assignment uses source field names and explicit headings; it is a navigation aid. It does not infer a test's clinical meaning or infer that a missing section means a study was not performed.
- Tables are sanitized before display. External image resources are not fetched; available image alt text is displayed. Original HTML remains available in exports.

## Run checks locally

From the repository root with Node.js 24:

```text
npm ci --ignore-scripts --no-audit --no-fund
npm test
```

Tests require the complete snapshot at `data/labels/current.json`, or a staged site supplied through `TEST_SITE_ROOT`. The source-preservation audit can also run against a directory of original label JSONs:

```text
node tests/evidence.test.cjs path/to/label-jsons
```

For Chromium checks, serve the complete site on port 8765, install the Playwright browser, and run `npm run test:browser`. The existing Pages workflow already does this. The accompanying test report distinguishes tests actually run here from the browser checks prepared for CI.
