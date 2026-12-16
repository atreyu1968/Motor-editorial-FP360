param(
 [Parameter(Mandatory=$true)][string]$Previous,
 [Parameter(Mandatory=$true)][string]$Current,
 [Parameter(Mandatory=$true)][string]$Output
)
$ErrorActionPreference = 'Stop'
# Runs ONLY on an ephemeral hosted Windows runner. Never use on a teacher's PC.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Hosted GitHub Windows runner required.' }
function OneFile($root,$filter) {
 $files=@(Get-ChildItem -LiteralPath $root -Recurse -File -Filter $filter)
 if ($files.Count -ne 1) { throw "Expected one $filter in $root; found $($files.Count)" }
 return $files[0].FullName
}
function Invoke-Checked($file,$arguments,$accepted=@(0)) {
 $p=Start-Process -FilePath $file -ArgumentList $arguments -Wait -PassThru
 if ($accepted -notcontains $p.ExitCode) { throw "Installer exit code $($p.ExitCode): $file" }
 return $p.ExitCode
}
function Hash($file) { return (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() }
$old=OneFile $Previous '*-setup.exe'
$new=OneFile $Current '*-setup.exe'
$msi=OneFile $Current '*.msi'
$exe=(Resolve-Path (Join-Path $Current 'motor-editorial-fp360.exe')).Path
$folder=Join-Path $env:RUNNER_TEMP 'fp360-install-smoke'
$install=Join-Path $folder 'installed'
$extract=Join-Path $folder 'msi'
$data=Join-Path $env:APPDATA 'net.redfp360.motor.editorial'
$db=Join-Path $data 'fp360.sqlite3'
if ((Test-Path $folder) -or (Test-Path $data)) { throw 'Pre-existing test or application data; abort.' }
New-Item -ItemType Directory -Path $folder,$data,$extract | Out-Null
New-Item -ItemType Directory -Force -Path $Output | Out-Null
$env:FP360_SMOKE_DB=$db
@'
import os, sqlite3, json
from pathlib import Path
p=Path(os.environ["FP360_SMOKE_DB"])
with sqlite3.connect(p) as c:
    c.executescript("""CREATE TABLE library (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE assets(id INTEGER PRIMARY KEY,module_id TEXT NOT NULL,role TEXT NOT NULL,slot TEXT NOT NULL,name TEXT NOT NULL,version INTEGER NOT NULL,sha256 TEXT NOT NULL,size INTEGER NOT NULL,active INTEGER NOT NULL CHECK(active IN (0,1)),data BLOB NOT NULL,created_at TEXT NOT NULL DEFAULT (datetime('now')),UNIQUE(module_id,slot,version));
    CREATE UNIQUE INDEX assets_one_active ON assets(module_id,slot) WHERE active=1;""")
    raw={"version":1,"modules":[{"id":"fixture-m","module":"FICTICIO","units":[{"id":"fixture-u","unit":"FICTICIA"}]}],"mid":"fixture-m","uid":"fixture-u"}
    c.execute("INSERT INTO library VALUES(1,?,datetime('now'))",(json.dumps(raw),))
    import hashlib
    data=b"synthetic asset"
    c.execute("INSERT INTO assets(module_id,role,slot,name,version,sha256,size,active,data) VALUES(?,?,?,?,?,?,?,?,?)",("fixture-m","other","other:fixture.txt","fixture.txt",1,hashlib.sha256(data).hexdigest(),len(data),1,data))
'@ | python -
if ($LASTEXITCODE -ne 0) { throw 'Synthetic SQLite creation failed.' }
$before=Hash $db
$expectedJson=python (Join-Path $PSScriptRoot 'expected-bundle-hashes.py') $exe
if ($LASTEXITCODE -ne 0) { throw 'Cannot derive exact per-bundle hashes.' }
$expected=$expectedJson | ConvertFrom-Json
if ((Hash $exe) -ne $expected.raw) { throw 'Raw executable changed.' }
$expectedJson | Set-Content -LiteralPath (Join-Path $Output 'expected-hashes.json') -Encoding utf8
Write-Host "Expected NSIS SHA256: $($expected.nsis)"
Write-Host "Expected MSI SHA256: $($expected.msi)"
# Install previous verified NSIS build, then upgrade in the same directory.
$oldExit=Invoke-Checked $old "/S /D=$install"
$oldApp=OneFile $install 'motor-editorial-fp360.exe'
$oldHash=Hash $oldApp
if ($oldHash -eq $expected.nsis) { throw 'Old and new executable are unexpectedly identical.' }
if ((Hash $db) -ne $before) { throw 'Previous installer changed SQLite fixture.' }
$newExit=Invoke-Checked $new "/S /D=$install"
$newApp=OneFile $install 'motor-editorial-fp360.exe'
$newHash=Hash $newApp
Write-Host "Installed NSIS SHA256: $newHash"
if ($newHash -ne $expected.nsis) { throw "Updated executable does not match expected NSIS binary: $newHash" }
if ((Hash $db) -ne $before) { throw 'Upgrade changed SQLite fixture.' }
# Administrative extraction validates MSI contents without installing a second product.
$msiExit=Invoke-Checked 'msiexec.exe' "/a `"$msi`" /qn TARGETDIR=`"$extract`" /l*v `"$folder\msi.log`"" @(0,3010)
$msiApp=OneFile $extract 'motor-editorial-fp360.exe'
$msiHash=Hash $msiApp
Write-Host "Extracted MSI SHA256: $msiHash"
if ($msiHash -ne $expected.msi) { throw "Extracted MSI executable does not match expected MSI binary: $msiHash" }
$report=[ordered]@{
 status='PASS'; previous='0.25.0'; current='0.27.2'; nsis_previous_exit=$oldExit;nsis_upgrade_exit=$newExit;msi_extract_exit=$msiExit;
 raw_executable_sha256=$expected.raw;nsis_expected_sha256=$expected.nsis;nsis_installed_sha256=$newHash;msi_expected_sha256=$expected.msi;msi_extracted_sha256=$msiHash;previous_executable_sha256=$oldHash;marker_offset=$expected.marker_offset;sqlite_before=$before;sqlite_after=(Hash $db);
 limitations=@('Synthetic SQLite fixture; native WebView2 smoke, not an interactive human test.','MSI administrative extraction, not interactive installation.','No production data, no digital signature certification.')
}

# Test the installed WebView2 application with the same synthetic database.
$proc=Start-Process -FilePath $newApp -ArgumentList '--fp360-native-smoke' -PassThru
if (-not $proc.WaitForExit(90000)) {
 Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
 throw 'Native app failed to finish the WebView2 smoke test within 90 seconds.'
}
$nativeFile=Join-Path $folder 'native.json'
if (Test-Path $nativeFile) { Copy-Item -LiteralPath $nativeFile -Destination (Join-Path $Output 'webview2.json') }
if ($proc.ExitCode -ne 0 -or -not (Test-Path $nativeFile)) { throw "Native test failed: $($proc.ExitCode)" }
$nativeReport=Get-Content -LiteralPath $nativeFile -Raw | ConvertFrom-Json
if ($nativeReport.status -ne 'PASS' -or $nativeReport.version -ne '0.27.2') { throw 'Native audit not passed.' }
$report.native='PASS'
$report | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $Output 'instalacion.json') -Encoding utf8
Write-Host 'Installer and upgrade smoke checks passed.'
