# Run only on the disposable CI runner. Test actual published packages, not
# a new build with its version field changed.
$ErrorActionPreference = 'Stop'
if ($env:FLEX_CI_HOST -ne 'github-hosted') { throw 'Requires a disposable Windows runner' }
$latest = (Get-ChildItem app-shell/dist/*-zh-CN.msi).FullName
$past = Get-Content -Raw "$PSScriptRoot/upgrade-baselines.json" | ConvertFrom-Json -AsHashtable
function Invoke-MsiTest($package, $action, $label, $options='', $expect=0) {
    Write-Host "Starting $label"
    $log = Join-Path $env:RUNNER_TEMP "$label.log"
    $proc = Start-Process msiexec.exe -PassThru -ArgumentList "$action `"$package`" $options /qn /norestart /L*v `"$log`""
    if (!$proc.WaitForExit(300000)) { throw "Timeout in $label" }
    if ($proc.ExitCode -ne $expect) {
        Select-String -Path $log -Pattern 'Return value 3|CheckPrevious|1926' | Select-Object -Last 6
        throw "$label returned $($proc.ExitCode)"
    }
}
function Get-InstallSnapshot($root) {
    # Include paths as well as contents so partial restoration is detectable.
    $summary = @'
from hashlib import sha256
from pathlib import Path
import sys
root = Path(sys.argv[1])
files = sorted(p for p in root.rglob('*') if p.is_file())
if not files: raise ValueError('Empty baseline')
total = sha256()
for p in files:
    total.update(p.relative_to(root).as_posix().encode() + bytes(1))
    with p.open('rb') as f:
        while block := f.read(1024*1024):
            total.update(block)
print(len(files),total.hexdigest())
'@ | python - "$root"
    if ($LASTEXITCODE -or !$summary) { throw 'Snapshot failed' }
    return $summary
}
function Test-OldVersion($root, $version) {
    $meta = Get-Content -Raw (Join-Path $root 'resources/app/package.json') | ConvertFrom-Json
    if ($meta.version -ne $version -or !(Test-Path (Join-Path $root 'Flex Simulator.exe'))) {
        throw 'Previous application not preserved'
    }
}
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Flex Simulator.lnk'
foreach ($version in $past.Keys) {
    python app-shell/check_release.py --registration absent
    if ($LASTEXITCODE) { throw 'Requires a clean runner' }
    $root = Join-Path $env:RUNNER_TEMP "Flex $version"
    if (Test-Path $root) { throw 'Upgrade test location must be empty' }
    $file = "Flex-Simulator-$version-windows-x64.msi"
    $old = Join-Path $env:RUNNER_TEMP $file
    curl.exe -fsSL --retry 3 "https://github.com/sghyy/flex-simulator/releases/download/desktop-v$version/$file" -o $old
    if ($LASTEXITCODE -or (Get-FileHash $old).Hash -ne $past[$version]) { throw 'Unexpected baseline MSI' }
    Invoke-MsiTest $old '/i' "seed-$version" "INSTALLFOLDER=`"$root`""
    Test-OldVersion $root $version
    if ((Test-Path $desktop) -ne ([version]$version -ge [version]'1.0.1')) {
        throw "Unexpected default desktop shortcut for $version"
    }
    if ([version]$version -ge [version]'1.0.0') {
        $env:FLEX_DESKTOP_EXE = Join-Path $root 'Flex Simulator.exe'
        $env:FLEX_TEST_PROFILE = "upgrade-from-$version"
        node tests/desktop-upgrade.mjs seed
        if ($LASTEXITCODE) { throw "Cannot seed profile for $version" }
    }
    if ($version -eq '0.32.1') {
        $before = Get-InstallSnapshot $root
        $lock = [IO.File]::Open((Join-Path $root 'resources/app/package.json'), 'Open', 'Read', 'None')
        try {
            Invoke-MsiTest $latest '/i' "locked-$version" 'MSIRESTARTMANAGERCONTROL=Disable' 1603
        } finally { $lock.Dispose() }
        $log = Join-Path $env:RUNNER_TEMP "locked-$version.log"
        if (!(Select-String -Path $log -Pattern 'CheckPrevious.*Return value 3' -Quiet)) {
            throw 'Expected preflight rejection before removal'
        }
        Test-OldVersion $root $version
        if ($before -ne (Get-InstallSnapshot $root)) { throw 'Preflight changed old files' }
        # A test-only Type 19 after removal must restore the old installation.
        $copy = Join-Path $env:RUNNER_TEMP 'rollback.msi'
        Copy-Item $latest $copy
        pwsh -NoProfile -File "$PSScriptRoot/inject_test.ps1" -CopyPath "$copy"
        if ($LASTEXITCODE) { throw 'Cannot prepare rollback fixture' }
        Invoke-MsiTest $copy '/i' 'rollback' '' 1603
        if (!(Select-String -Path (Join-Path $env:RUNNER_TEMP 'rollback.log') -Pattern 'FailAfterRemoval.*Return value 3' -Quiet)) {
            throw 'Expected post-removal failure'
        }
        Test-OldVersion $root $version
        if ($before -ne (Get-InstallSnapshot $root)) { throw 'Incomplete rollback' }
        Write-Host 'Preflight and rollback retained all previous files'
    }
    Invoke-MsiTest $latest '/i' "upgrade-$version"
    try {
        if (!(Test-Path $desktop)) { throw 'Upgrade did not create the default desktop shortcut' }
        $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($desktop)
        if ($shortcut.TargetPath -ne (Join-Path $root 'Flex Simulator.exe')) { throw 'Incorrect upgrade shortcut target' }
        python app-shell/check_release.py --registration installed
        if ($LASTEXITCODE) { throw "Upgrade from $version left incorrect registration" }
        python app-shell/check_release.py --installed "$root"
        if ($LASTEXITCODE) { throw "Upgrade from $version failed" }
        if ([version]$version -ge [version]'1.0.0') {
            node tests/desktop-upgrade.mjs verify
            if ($LASTEXITCODE) { throw "Lost profile upgrading from $version" }
        }
    } finally { Invoke-MsiTest $latest '/x' "cleanup-$version" }
    if ((Test-Path $root) -or (Test-Path $desktop)) { throw 'Upgrade left unexpected files or shortcut' }
    Write-Host "Upgrade from $version into original folder verified"
}
