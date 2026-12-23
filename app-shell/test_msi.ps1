# Only run on a disposable Windows CI host. Never replace an existing installation.
$ErrorActionPreference = 'Stop'
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$name = "Flex-Simulator-$version-windows-x64"
$msi = (Resolve-Path "app-shell/dist/$name.msi").Path
$root = Join-Path $env:LOCALAPPDATA 'Flex Simulator'
$link = Join-Path ([Environment]::GetFolderPath('Programs')) 'Flex Simulator.lnk'
if ($env:FLEX_CI_HOST -ne 'github-hosted' -or (Test-Path $root) -or (Test-Path $link)) {
    throw 'Requires a clean GitHub-hosted runner'
}
$hash = (Get-FileHash -Algorithm SHA256 $msi).Hash.ToLowerInvariant()
if ((Get-Content -Raw "$msi.sha256").Trim() -cne "$hash  $name.msi") { throw 'MSI checksum mismatch' }

function Invoke-FlexInstaller([string]$mode, [string]$log) {
    $logPath = Join-Path $env:RUNNER_TEMP "$log.log"
    $proc = Start-Process -FilePath msiexec.exe -ArgumentList "$mode `"$msi`" /qn /norestart /L*v `"$logPath`"" -PassThru -Wait
    if ($proc.ExitCode -ne 0) {
        Select-String -Path $logPath -Pattern 'Return value 3' -Context 10,2 | Select-Object -First 3
        throw "$log failed with code $($proc.ExitCode)"
    }
}

$uninstallPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
function Get-FlexRegistration {
    Get-ItemProperty "$uninstallPath\*" -ErrorAction SilentlyContinue |
        Where-Object { $_.DisplayName -eq 'Flex Simulator' }
}
if (Get-FlexRegistration) { throw 'An installation is already registered' }
Invoke-FlexInstaller '/i' 'install'
try {
    $entry = @(Get-FlexRegistration)
    if ($entry.Count -ne 1 -or $entry[0].DisplayVersion -ne $version) { throw 'Unexpected MSI registration' }
    $env:FLEX_DESKTOP_EXE = Join-Path $root 'Flex Simulator.exe'
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
    if ($shortcut.TargetPath -ne $env:FLEX_DESKTOP_EXE) { throw 'Invalid Start menu shortcut' }
    python app-shell/check_release.py --installed "$root"
    if ($LASTEXITCODE) { throw 'Installed files differ from portable files' }
    npm run test:desktop
    if ($LASTEXITCODE) { throw 'Installed desktop tests failed' }
} finally {
    Invoke-FlexInstaller '/x' 'uninstall'
}
if ((Get-FlexRegistration) -or (Test-Path $root) -or (Test-Path $link)) {
    Get-ChildItem $root -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 10
    throw 'Uninstall left files or shortcut behind'
}
Write-Host 'MSI install, file verification, desktop launch, and uninstall passed'
