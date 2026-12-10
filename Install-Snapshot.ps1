# Put all data ZIP parts next to this script, then run .\Install-Snapshot.ps1.
# No network access or FDA service is used. Verify every archive before extraction.
[CmdletBinding()]
param([string]$ArchivesDirectory = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
$manifestPath = Join-Path $PSScriptRoot 'Snapshot-Parts.json'
if (-not (Test-Path $manifestPath)) { throw 'Snapshot-Parts.json is missing. Extract the complete code package first.' }
$manifest = Get-Content -Raw $manifestPath | ConvertFrom-Json
foreach ($part in $manifest.parts) {
    $path = Join-Path $ArchivesDirectory $part.filename
    if (-not (Test-Path $path)) { throw "Missing data archive: $($part.filename). Nothing has been extracted." }
    if ((Get-Item $path).Length -ne $part.bytes -or (Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -ne $part.sha256) {
        throw "Archive checksum/size mismatch: $($part.filename). Download that archive again."
    }
}
foreach ($part in $manifest.parts) {
    Write-Host "Extracting verified $($part.filename) ..."
    Expand-Archive -LiteralPath (Join-Path $ArchivesDirectory $part.filename) -DestinationPath $PSScriptRoot -Force
}
$root = Join-Path $PSScriptRoot 'site/data/labels'
$pointer = Get-Content -Raw (Join-Path $root 'current.json') | ConvertFrom-Json
if ($pointer.manifest -notmatch '^snapshots/[\w-]+/manifest\.json$') { throw 'Invalid snapshot pointer path.' }
$path = Join-Path $root $pointer.manifest
if ((Get-FileHash -Algorithm SHA256 -LiteralPath $path).Hash -ne $pointer.manifest_sha256) { throw 'Snapshot manifest checksum mismatch.' }
$snapshot = Get-Content -Raw $path | ConvertFrom-Json
if ($snapshot.validation.all_records_roundtrip_verified -ne $snapshot.total_records) { throw 'Incomplete snapshot validation.' }
$packs = @($snapshot.index)
foreach ($kind in @('records','objects','locations')) { $packs += @($snapshot.$kind.PSObject.Properties | ForEach-Object { $_.Value }) }
$base = Split-Path -Parent $path
foreach ($pack in $packs) {
    $file = Join-Path $base $pack.path
    if (-not (Test-Path $file) -or (Get-Item $file).Length -ne $pack.bytes) { throw "Missing/incomplete snapshot pack: $($pack.path)" }
}
Write-Host "Installed complete snapshot $($snapshot.snapshot_id): $($snapshot.total_records) labels."
Write-Host 'Preview: python -m http.server 8765 --directory site'
Write-Host 'Open: http://localhost:8765/'
