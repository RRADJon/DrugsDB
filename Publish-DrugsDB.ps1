# Reviewed publication helper for Windows PowerShell 5.1+ / PowerShell 7.
# Run from the extracted update folder: .\Publish-DrugsDB.ps1
# Requires Git and GitHub CLI. No token is embedded in or printed by this script.
[CmdletBinding()]
param([switch]$IncludeSnapshot, [string]$Checkout = (Join-Path ([System.IO.Path]::GetTempPath()) ('DrugsDB-openfda-' + [guid]::NewGuid().ToString('N'))))
$ErrorActionPreference = 'Stop'
function Invoke-Checked {
    param([string]$Exe, [string[]]$Arguments)
    & $Exe @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Exe failed (exit $LASTEXITCODE). No force-push or destructive recovery was attempted." }
}
foreach ($tool in @('git','gh')) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "$tool is required. Install Git for Windows and GitHub CLI, reopen PowerShell, then run this script again."
    }
}
$Payload = Join-Path $PSScriptRoot 'site'
$Baseline = Get-Content -Raw (Join-Path $PSScriptRoot 'baseline-files.json') | ConvertFrom-Json
if (-not (Test-Path (Join-Path $Payload 'index.html'))) { throw 'Extract the entire ZIP before running this script.' }
if ($IncludeSnapshot -and -not (Test-Path (Join-Path $Payload 'data/labels/current.json'))) { throw 'Extract every snapshot data part into site/data/labels before using -IncludeSnapshot.' }
if (Test-Path $Checkout) { throw 'The checkout directory already exists. Choose a new empty location; nothing was changed.' }
$signedIn = $false
try { & gh auth status --hostname github.com 2>$null; $signedIn = ($LASTEXITCODE -eq 0) } catch { $signedIn = $false }
if (-not $signedIn) {
    Write-Host 'GitHub sign-in is needed to update your repository. Complete the GitHub CLI browser sign-in.'
    Invoke-Checked -Exe 'gh' -Arguments @('auth','login','--hostname','github.com','--web','--git-protocol','https')
}
Invoke-Checked -Exe 'git' -Arguments @('clone','--depth','1','--branch','main','https://github.com/rradjon/DrugsDB.git',$Checkout)
Push-Location $Checkout
try {
    # Compare Git blobs, not working-tree line endings (Windows autocrlf is safe).
    foreach ($property in $Baseline.existing_file_git_blobs.PSObject.Properties) {
        if (-not (Test-Path (Join-Path $Checkout $property.Name))) { continue }
        $blob = & git rev-parse ("HEAD:" + $property.Name)
        if ($LASTEXITCODE -ne 0 -or @($property.Value) -notcontains $blob.Trim()) {
            throw ("The existing file changed since this update was prepared: " + $property.Name + '. Review/merge it manually. The remote repository has not been changed.')
        }
    }
    $PayloadFiles = Get-ChildItem -LiteralPath $Payload -File -Recurse -Force
    # Do not silently replace newly added files from a newer repository revision.
    foreach ($file in $PayloadFiles) {
        $relative = $file.FullName.Substring($Payload.Length).TrimStart([char[]]@('\','/')).Replace('\','/')
        $known = $Baseline.existing_file_git_blobs.PSObject.Properties.Name -contains $relative
        if ((Test-Path (Join-Path $Checkout $relative)) -and -not $known) {
            throw "A new payload path already exists upstream: $relative. Review it manually before publishing."
        }
    }
    $branch = 'openfda-label-explorer-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
    Invoke-Checked -Exe 'git' -Arguments @('checkout','-b',$branch)
    foreach ($file in $PayloadFiles) {
        $relative = $file.FullName.Substring($Payload.Length).TrimStart([char[]]@('\','/'))
        $destination = Join-Path $Checkout $relative
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $destination) | Out-Null
        Copy-Item -LiteralPath $file.FullName -Destination $destination
    }
    # Retire only exact known legacy example-refresh files, never unknown edits.
    foreach ($property in $Baseline.removals.PSObject.Properties) {
        if (Test-Path (Join-Path $Checkout $property.Name)) {
            $blob = & git rev-parse ("HEAD:" + $property.Name)
            if ($LASTEXITCODE -ne 0 -or $blob.Trim() -ne $property.Value) { throw "Legacy file has changed; review manually: $($property.Name)" }
            Remove-Item -LiteralPath (Join-Path $Checkout $property.Name)
        }
    }
    # Use GitHub's public noreply identity only if this checkout has no Git identity.
    $gitName = & git config user.name
    if (-not $gitName) {
        $login = & gh api user --jq '.login'
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the signed-in GitHub identity.' }
        Invoke-Checked -Exe 'git' -Arguments @('config','user.name',$login.Trim())
    }
    $gitEmail = & git config user.email
    if (-not $gitEmail) {
        $identity = (& gh api user | ConvertFrom-Json)
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the signed-in GitHub identity.' }
        Invoke-Checked -Exe 'git' -Arguments @('config','user.email',("$($identity.id)+$($identity.login)@users.noreply.github.com"))
    }
    Invoke-Checked -Exe 'git' -Arguments @('add','--all')
    if ($IncludeSnapshot) { Invoke-Checked -Exe 'git' -Arguments @('add','--force','--','data/labels') }
    Invoke-Checked -Exe 'git' -Arguments @('diff','--cached','--check')
    & git diff --cached --stat
    Invoke-Checked -Exe 'git' -Arguments @('commit','-m','Serve complete saved label snapshot without runtime FDA requests')
    # Per-command helper uses existing gh authentication without changing global Git config.
    Invoke-Checked -Exe 'git' -Arguments @('-c','credential.helper=','-c','credential.helper=!gh auth git-credential','push','origin','HEAD:main')
    Write-Host "Published code to main. The Pages workflow will build and validate the COMPLETE snapshot before deployment; the previous deployment stays available until success."
    Write-Host 'Check: https://github.com/rradjon/DrugsDB/actions'
    Write-Host 'Site: https://rradjon.github.io/DrugsDB/'
    Write-Host "Local reviewed checkout retained at: $Checkout"
} finally { Pop-Location }
