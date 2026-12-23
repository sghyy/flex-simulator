# Only run on a disposable Windows CI host. Never replace an existing installation.
$ErrorActionPreference = 'Stop'
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$name = "Flex-Simulator-$version-windows-x64"
$msi = (Resolve-Path "app-shell/dist/$name.msi").Path
$default = Join-Path $env:LOCALAPPDATA 'Flex Simulator'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Flex Simulator.lnk'
$desktop = Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'Flex Simulator.lnk'
$custom = Join-Path $env:RUNNER_TEMP 'Custom Flex App'
if ($env:FLEX_CI_HOST -ne 'github-hosted' -or (Test-Path @($default,$custom,$link,$desktop) | Where-Object { $_ })) {
    throw 'Requires a clean GitHub-hosted runner'
}
$hash = (Get-FileHash -Algorithm SHA256 $msi).Hash.ToLowerInvariant()
if ((Get-Content -Raw "$msi.sha256").Trim() -cne "$hash  $name.msi") { throw 'MSI checksum mismatch' }

function Invoke-FlexInstaller([string]$mode, [string]$log, [string]$options = '') {
    $logPath = Join-Path $env:RUNNER_TEMP "$log.log"
    $proc = Start-Process -FilePath msiexec.exe -ArgumentList "$mode `"$msi`" $options /qn /norestart /L*v `"$logPath`"" -PassThru -Wait
    if ($proc.ExitCode -ne 0) {
        Select-String -Path $logPath -Pattern 'Return value 3' -Context 10,2 | Select-Object -First 3
        throw "$log failed with code $($proc.ExitCode)"
    }
}

function Test-FlexRegistration([string]$state) {
    python app-shell/check_release.py --registration $state
    if ($LASTEXITCODE) { throw "MSI registration check failed ($state)" }
}

function Test-FlexShortcut([string]$path) {
    if (!(Test-Path $path)) { throw "Missing shortcut $path" }
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($path)
    if ($shortcut.TargetPath -ne $env:FLEX_DESKTOP_EXE) { throw "Shortcut target $($shortcut.TargetPath), expected $env:FLEX_DESKTOP_EXE" }
}

Test-FlexRegistration 'absent'
foreach ($root in @($default, $custom)) {
    $optional = $root -eq $custom
    $options = if ($optional) { "INSTALLFOLDER=`"$root`" ADDLOCAL=Complete,DesktopShortcut" } else { '' }
    Invoke-FlexInstaller '/i' "install-$optional" $options
    try {
        Test-FlexRegistration 'installed'
        $env:FLEX_DESKTOP_EXE = Join-Path $root 'Flex Simulator.exe'
        Test-FlexShortcut $link
        if ($optional) {
            Test-FlexShortcut $desktop
            if (Test-Path $default) { throw 'Default location also populated' }
        } elseif (Test-Path $desktop) { throw 'Unexpected desktop shortcut' }
        python app-shell/check_release.py --installed "$root"
        if ($LASTEXITCODE) { throw 'Installed files differ from portable files' }
        if ($optional) {
            $keep = Join-Path $root 'keep.txt'
            Set-Content $keep 'user file'
        }
        npm run test:desktop
        if ($LASTEXITCODE) { throw 'Installed desktop tests failed' }
    } finally {
        Invoke-FlexInstaller '/x' "uninstall-$optional"
    }
    Test-FlexRegistration 'absent'
    if ((Test-Path $link) -or (Test-Path $desktop)) { throw 'Shortcut remains after uninstall' }
    if ($optional) {
        if ((Get-Content $keep) -ne 'user file' -or @(Get-ChildItem -Force $root).Count -ne 1) {
            throw 'Uninstall must preserve only the unrelated file'
        }
    } elseif (Test-Path $root) {
        Get-ChildItem $root -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 10
        throw 'Uninstall left files behind'
    }
    Write-Host "MSI install, file verification, desktop launch and uninstall passed for $root"
}

# Validate an authentic previous release, followed by a same-version language switch.
$en = $msi
$zh = (Resolve-Path "app-shell/dist/$name-zh-CN.msi").Path
$hash = (Get-FileHash -Algorithm SHA256 $zh).Hash.ToLowerInvariant()
if ((Get-Content -Raw "$zh.sha256").Trim() -cne "$hash  $name-zh-CN.msi") { throw 'Chinese MSI checksum mismatch' }
$previous = Join-Path $env:RUNNER_TEMP 'previous.msi'
gh release download desktop-v0.32.1 -R sghyy/flex-simulator -p 'Flex-Simulator-0.32.1-windows-x64.msi' -O $previous
if ($LASTEXITCODE -or (Get-FileHash $previous).Hash -ne '185e4f8e95e7419a0e68e8cfda8c4b204721340112d4c284d1b9a01c6dddf41c') {
    throw 'Unverified previous MSI'
}
$root = Join-Path $env:RUNNER_TEMP 'Upgrade Flex'
$env:FLEX_DESKTOP_EXE = Join-Path $root 'Flex Simulator.exe'
$msi = $previous
Invoke-FlexInstaller '/i' 'previous' "INSTALLFOLDER=`"$root`" ADDLOCAL=Complete,DesktopShortcut"
node tests/desktop-upgrade.mjs seed
if ($LASTEXITCODE) { throw 'Old version profile could not be prepared' }
foreach ($msi in @($en, $zh)) {
    Invoke-FlexInstaller '/i' "upgrade-$([IO.Path]::GetFileName($msi))"
    Test-FlexRegistration 'installed'
    Test-FlexShortcut $link
    Test-FlexShortcut $desktop
    python app-shell/check_release.py --installed "$root"
    if ($LASTEXITCODE) { throw 'Upgrade payload mismatch' }
    $info = (Get-Item $env:FLEX_DESKTOP_EXE).VersionInfo
    if ($info.ProductName -ne 'Flex Simulator' -or $info.ProductVersion.Split('-')[0] -ne $version) {
        throw "Invalid EXE metadata $($info.ProductName) $($info.ProductVersion)"
    }
    node tests/desktop-upgrade.mjs verify
    if ($LASTEXITCODE) { throw 'Profile not preserved' }
}
$proc = Start-Process msiexec.exe -ArgumentList "/i `"$previous`" /qn /norestart /L*v `"$env:RUNNER_TEMP/downgrade.log`"" -PassThru -Wait
if ($proc.ExitCode -notin @(1603,1638)) { throw "Expected downgrade refusal, got $($proc.ExitCode)" }
Test-FlexRegistration 'installed'
Invoke-FlexInstaller '/x' 'uninstall-upgraded'
Test-FlexRegistration 'absent'
if ((Test-Path $root) -or (Test-Path $link) -or (Test-Path $desktop)) { throw 'Upgraded app left files behind' }
Write-Host 'Upgrade, language switch, preserved data, downgrade refusal and uninstall passed'
