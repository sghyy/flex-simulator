# Separate process so Windows Installer COM releases all database handles.
param([Parameter(Mandatory)][string]$CopyPath, [switch]$UiProbe)
$ErrorActionPreference = 'Stop'
if ($env:FLEX_CI_HOST -ne 'github-hosted') { throw 'Requires a disposable Windows runner' }
$wi = New-Object -ComObject WindowsInstaller.Installer
$db = $wi.OpenDatabase($CopyPath, 1)
if ($UiProbe) {
    $binary = $wi.CreateRecord(1)
    $binary.SetStream(1, (Join-Path (Split-Path $CopyPath) 'EmitErrors.dll'))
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
} else {
    foreach ($sql in @(
        "INSERT INTO ``CustomAction`` (``Action``, ``Type``, ``Target``) VALUES ('FailAfterRemoval', 19, 'Expected CI rollback')",
        "INSERT INTO ``InstallExecuteSequence`` (``Action``, ``Sequence``) VALUES ('FailAfterRemoval', 1502)"
    )) {
        $view = $db.OpenView($sql)
        $view.Execute()
        $view.Close()
    }
}
$db.Commit()
