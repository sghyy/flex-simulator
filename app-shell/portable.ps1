# Run on a clean Windows runner after check_release.py --extract.
$ErrorActionPreference = 'Stop'
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$source = (Resolve-Path "$env:RUNNER_TEMP/portable/Flex").Path
$release = (Get-Content -Raw "$source/resources/app/package.json" | ConvertFrom-Json).release
if (!$release) { $release = $version }
if ($release -notmatch '^\d+\.\d+\.\d+(-preview\.\d+)?$') { throw 'Invalid product version' }
$dist = (Resolve-Path app-shell/dist).Path
$exe = Join-Path $dist "Flex-$version-win64.exe"
$nsis = "${env:ProgramFiles(x86)}\NSIS\makensis.exe"
if (!(Test-Path $nsis)) {
    choco install nsis --version=3.11 -y --no-progress
    if ($LASTEXITCODE) { throw 'Could not install NSIS' }
}
& $nsis /V2 "/DRELEASE=$release" "/DVERSION=$version" "/DSOURCE=$source" "/DOUTPUT=$exe" app-shell/portable.nsi
if ($LASTEXITCODE -or !(Test-Path $exe)) { throw 'Portable EXE build failed' }
$hash = (Get-FileHash -Algorithm SHA256 $exe).Hash.ToLowerInvariant()
[IO.File]::WriteAllText("$exe.sha256", "$hash  $([IO.Path]::GetFileName($exe))`n", [Text.Encoding]::ASCII)

# Exercise the real launcher, including the wait for Electron and temporary file removal.
$launcher = Start-Process -FilePath $exe -PassThru
$deadline = (Get-Date).AddMinutes(4)
do {
    Start-Sleep -Seconds 2
    if ($launcher.HasExited) { throw "Launcher exited early ($($launcher.ExitCode))" }
    $child = Get-CimInstance Win32_Process -Filter "ParentProcessId=$($launcher.Id) AND Name='Flex Simulator.exe'"
    if ($child) {
        $app = Get-Process -Id $child.ProcessId
        if ($app.MainWindowHandle -ne 0) { break }
    }
    if ((Get-Date) -gt $deadline) { throw 'No application window' }
} while ($true)
$folder = Split-Path $app.Path
if ((Split-Path $folder -Leaf) -ne 'Flex' -or $folder -eq $source) {
    throw "Unexpected launch directory $folder"
}
Write-Host "Portable application window opened in $folder"
python app-shell/check_release.py --installed "$folder"
if ($LASTEXITCODE) { throw 'EXE payload mismatch' }
if (!$app.CloseMainWindow() -or !$launcher.WaitForExit(120000)) { throw 'Portable app did not close' }
if ($launcher.ExitCode -ne 0 -or (Test-Path $folder)) { throw "Exit or cleanup failed ($($launcher.ExitCode))" }
Write-Host "Portable EXE launch, file verification, exit and cleanup passed: $hash"
