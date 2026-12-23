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
    # Close all COM handles before msiexec opens the fixture.
    pwsh -NoProfile -File "$PSScriptRoot/inject_test.ps1" -CopyPath "$copy" -UiProbe
    if ($LASTEXITCODE) { throw 'Cannot prepare UI fixture' }
} finally { Pop-Location }
python app-shell/test_guard.py "$copy"
if ($LASTEXITCODE) { throw 'MSI error handling did not pass' }
