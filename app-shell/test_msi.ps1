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
    Write-Host "Starting $log"
    $proc = Start-Process -FilePath msiexec.exe -ArgumentList "$mode `"$msi`" $options /qn /norestart /L*v `"$logPath`"" -PassThru
    if (!$proc.WaitForExit(300000)) { throw "Timeout during $log" }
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
    $customPath = $root -eq $custom
    $options = if ($customPath) { "INSTALLFOLDER=`"$root`" ADDLOCAL=Complete REMOVE=DesktopShortcut" } else { '' }
    Invoke-FlexInstaller '/i' "install-$customPath" $options
    try {
        Test-FlexRegistration 'installed'
        $env:FLEX_DESKTOP_EXE = Join-Path $root 'Flex Simulator.exe'
        Test-FlexShortcut $link
        if ($customPath) {
            if (Test-Path $desktop) { throw 'Desktop shortcut opt-out was ignored' }
            if (Test-Path $default) { throw 'Default location also populated' }
        } else { Test-FlexShortcut $desktop }
        python app-shell/check_release.py --installed "$root"
        if ($LASTEXITCODE) { throw 'Installed files differ from staging files' }
        if ($customPath) {
            $keep = Join-Path $root 'keep.txt'
            Set-Content $keep 'user file'
        }
        npm run test:desktop
        if ($LASTEXITCODE) { throw 'Installed desktop tests failed' }
    } finally {
        Invoke-FlexInstaller '/x' "uninstall-$customPath"
    }
    Test-FlexRegistration 'absent'
    if ((Test-Path $link) -or (Test-Path $desktop)) { throw 'Shortcut remains after uninstall' }
    if ($customPath) {
        if ((Get-Content $keep) -ne 'user file' -or @(Get-ChildItem -Force $root).Count -ne 1) {
            throw 'Uninstall must preserve only the unrelated file'
        }
    } elseif (Test-Path $root) {
        Get-ChildItem $root -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 10
        throw 'Uninstall left files behind'
    }
    Write-Host "MSI install, file verification, desktop launch and uninstall passed for $root"
}

# 1.0 is the first supported profile baseline. Swap languages without any legacy data.
$zh = (Resolve-Path "app-shell/dist/$name-zh-CN.msi").Path
$hash = (Get-FileHash -Algorithm SHA256 $zh).Hash.ToLowerInvariant()
if ((Get-Content -Raw "$zh.sha256").Trim() -cne "$hash  $name-zh-CN.msi") { throw 'Chinese MSI checksum mismatch' }
$root = Join-Path $env:RUNNER_TEMP 'Upgrade Flex'
$env:FLEX_DESKTOP_EXE = Join-Path $root 'Flex Simulator.exe'
Invoke-FlexInstaller '/i' 'baseline' "INSTALLFOLDER=`"$root`" ADDLOCAL=Complete,DesktopShortcut"
node tests/desktop-upgrade.mjs seed
if ($LASTEXITCODE) { throw 'Baseline profile could not be prepared' }
$msi = $zh
Invoke-FlexInstaller '/i' 'language-switch'
try {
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
} finally {
    Invoke-FlexInstaller '/x' 'uninstall-upgraded'
}
Test-FlexRegistration 'absent'
if ((Test-Path $root) -or (Test-Path $link) -or (Test-Path $desktop)) { throw 'Upgraded app left files behind' }
Write-Host 'Baseline install, language switch, preserved data and uninstall passed'
