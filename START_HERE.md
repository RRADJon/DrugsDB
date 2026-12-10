# A complete saved label website

This version searches and reads **all 265,535 label records** in the December 9,
2026 openFDA Drug Labeling bulk export. It does **not** call openFDA while people
use the website. Text, tables, original metadata and provenance are stored in a
complete compressed snapshot. The data files occupy about **611 MB**; individual
files are small, and the site fits GitHub Pages' 1 GB publication limit.

The update has not been pushed or deployed: there is no authenticated GitHub
session in the preparation workspace. Your current public site remains unchanged.

## Publish on GitHub without putting the dataset into Git history

1. Extract the code ZIP. Open PowerShell in the folder containing this file.
2. Install Git for Windows and GitHub CLI if needed.
3. Run ` .\Publish-DrugsDB.ps1 ` and complete GitHub CLI sign-in if requested.
4. Watch https://github.com/rradjon/DrugsDB/actions .

The helper checks for unexpected upstream edits and preserves your curated data.
The GitHub Actions build downloads all 14 bulk partitions, builds and validates
the entire static dataset, tests operation with FDA servers blocked, and publishes
the finished website. **This source download happens during maintenance, not when
visitors search or read labels.** It can take tens of minutes. A failed refresh
does not deploy a partial dataset or replace the last complete published site.
The scheduled weekly build updates the dated snapshot only after full success.
No API key, paid model or GPU is required.

## Use the already-built complete snapshot with no FDA access

The three data ZIP parts contain the complete prebuilt snapshot. To preview locally,
keep an independent backup, or publish a frozen snapshot without any FDA access:

1. Download **all three data ZIPs** and put them next to `Install-Snapshot.ps1`.
2. Run ` .\Install-Snapshot.ps1 `. It checks all archive hashes before extracting.
3. For a local preview, run:

   ```powershell
   python -m http.server 8765 --directory site
   ```

   Open http://localhost:8765/ . It works with the internet disconnected. Use a
   server rather than opening `index.html` as `file://`.
4. To publish that exact prebuilt snapshot, use:

   ```powershell
   .\Publish-DrugsDB.ps1 -IncludeSnapshot
   ```

   This explicitly commits the complete generated data directory, despite its
   default Git ignore rule. The Pages workflow detects it and performs no FDA
   download, including on scheduled runs. It validates that saved dataset before
   deploying. **It stays frozen to its displayed date until you replace and commit
   another complete snapshot.** Git history will grow when replacing large datasets;
   the code-only/Pages-artifact method above avoids that growth.

If Windows policy prevents script execution, no policy change is required: extract
all data ZIPs into this folder using Explorer, preserving `site/data/labels/` paths.
For publication, copy the contents of `site/` into the existing repository root,
preserving unrelated files and `.github/workflows/`, then commit/push. Do not upload
the data ZIP archives or model weights as repository files. Remove the superseded
example-refresh workflow if upgrading from the previous openFDA package; the helper
does this only when that file matches the known previous version.

## What this covers

This is the complete **openFDA label JSON dataset**, not every FDA review PDF or
every historical label version ever published. Company-submitted labels are not
automatically FDA-approved/current-distributed labeling. Label sections are not
normalized experiments or validated scientific interpretations. Externally
referenced image binaries and review PDFs are not mirrored; all text, tables,
metadata and URL strings actually present in the JSON records are preserved.
The original curated study browser remains available separately as `atlas.html`.

Read `site/README_OPENFDA.md` for the data format, maintenance and export details,
and `site/OPENFDA_TEST_RESULTS.md` for validation evidence and remaining limits.
