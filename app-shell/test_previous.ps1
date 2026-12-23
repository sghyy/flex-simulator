# Run only on the disposable CI runner. Test actual published packages, not
# a new build with its version field changed.
$ErrorActionPreference = 'Stop'
if ($env:FLEX_CI_HOST -ne 'github-hosted') { throw 'Requires a disposable Windows runner' }
$latest = (Get-ChildItem app-shell/dist/*-zh-CN.msi).FullName
$past = [ordered]@{
    '0.32.1' = '185e4f8e95e7419a0e68e8cfda8c4b204721340112d4c284d1b9a01c6dddf41c'
    '1.0.0' = '1ea4f10b828cfa9006d78036c11877fffaa94073f3552a059b058bb15587b2dd'
}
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
function Test-OldVersion($root, $version) {
    $meta = Get-Content -Raw (Join-Path $root 'resources/app/package.json') | ConvertFrom-Json
    if ($meta.version -ne $version -or !(Test-Path (Join-Path $root 'Flex Simulator.exe'))) {
        throw 'Previous application not preserved'
    }
}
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
    if ($version -eq '0.32.1') {
        $lock = [IO.File]::Open((Join-Path $root 'resources/app/package.json'), 'Open', 'Read', 'None')
        try {
            Invoke-MsiTest $latest '/i' "locked-$version" 'MSIRESTARTMANAGERCONTROL=Disable' 1603
        } finally { $lock.Dispose() }
        $log = Join-Path $env:RUNNER_TEMP "locked-$version.log"
        if (!(Select-String -Path $log -Pattern 'CheckPrevious.*Return value 3' -Quiet)) {
            throw 'Expected preflight rejection before removal'
        }
        Test-OldVersion $root $version
        # A test-only Type 19 after removal must restore the old installation.
        $copy = Join-Path $env:RUNNER_TEMP 'rollback.msi'
        Copy-Item $latest $copy
        $wi = New-Object -ComObject WindowsInstaller.Installer
        $db = $wi.OpenDatabase($copy, 1)
        foreach ($sql in @(
            "INSERT INTO `CustomAction` (`Action`, `Type`, `Target`) VALUES ('FailAfterRemoval', 19, 'Expected CI rollback')",
            "INSERT INTO `InstallExecuteSequence` (`Action`, `Sequence`) VALUES ('FailAfterRemoval', 1502)"
        )) {
            $view = $db.OpenView($sql)
            $view.Execute()
            $view.Close()
        }
        $db.Commit()
        foreach ($obj in @($view,$db,$wi)) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($obj) }
        Invoke-MsiTest $copy '/i' 'rollback' '' 1603
        if (!(Select-String -Path (Join-Path $env:RUNNER_TEMP 'rollback.log') -Pattern 'FailAfterRemoval.*Return value 3' -Quiet)) {
            throw 'Expected post-removal failure'
        }
        Test-OldVersion $root $version
    }
    Invoke-MsiTest $latest '/i' "upgrade-$version"
    try {
        python app-shell/check_release.py --registration installed --installed "$root"
        if ($LASTEXITCODE) { throw "Upgrade from $version failed" }
    } finally { Invoke-MsiTest $latest '/x' "cleanup-$version" }
    if (Test-Path $root) { throw 'Upgrade left unexpected files' }
    Write-Host "Upgrade from $version into original folder verified"
}
