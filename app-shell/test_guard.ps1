# Never change the distributable. Inject a fixture before the welcome page
# in a throwaway copy, and cancel before the transaction can start.
$ErrorActionPreference = 'Stop'
if ($env:FLEX_CI_HOST -ne 'github-hosted') { throw 'Requires a disposable Windows runner' }
$probe = Join-Path $env:RUNNER_TEMP 'guard-probe'
python -B app-shell/test_distribution.py --probe "$probe"
if ($LASTEXITCODE) { throw 'Guard probe MSI build failed' }
$file = (Get-ChildItem "$probe/*-zh-CN.msi").FullName
$folder = New-Item -ItemType Directory (Join-Path $env:RUNNER_TEMP 'guard-test')
$copy = Join-Path $folder 'ui-test.msi'
Copy-Item $file $copy
$build = (Resolve-Path 'app-shell/build_guard.cmd').Path
Push-Location $folder
try {
    & $build test
    if ($LASTEXITCODE) { throw 'Guard test DLL build failed' }
    $wi = New-Object -ComObject WindowsInstaller.Installer
    $db = $wi.OpenDatabase($copy, 1)
    $binary = $wi.CreateRecord(1)
    $binary.SetStream(1, (Join-Path $folder 'EmitErrors.dll'))
    $v = $db.OpenView("INSERT INTO ``Binary`` (``Name``, ``Data``) VALUES ('EmitErrors', ?)")
    $v.Execute($binary)
    $v.Close()
    foreach ($sql in @(
        "INSERT INTO ``CustomAction`` (``Action``, ``Type``, ``Source``, ``Target``) VALUES ('EmitErrors', 1, 'EmitErrors', 'EmitErrors')",
        "INSERT INTO ``InstallUISequence`` (``Action``, ``Sequence``) VALUES ('EmitErrors', 9)"
    )) {
        $v = $db.OpenView($sql)
        $v.Execute()
        $v.Close()
    }
    $db.Commit()
    foreach ($obj in @($v,$binary,$db,$wi)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($obj) }
} finally { Pop-Location }
python app-shell/test_guard.py "$copy"
if ($LASTEXITCODE) { throw 'MSI error handling did not pass' }
