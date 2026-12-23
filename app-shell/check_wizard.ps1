# Read the actual MSI dialog tables, not the WiX source. No interactive desktop required.
$ErrorActionPreference = 'Stop'
$installer = New-Object -ComObject WindowsInstaller.Installer
$packages = @(Get-ChildItem 'app-shell/dist/*.msi')
if ($packages.Count -ne 2) { throw 'Expected both installer languages' }
foreach ($file in $packages) {
    $database = $installer.OpenDatabase($file.FullName, 0)
    $view = $database.OpenView('SELECT `Text` FROM `Control` WHERE `Dialog_` = ''WelcomeDlg''')
    $view.Execute()
    $labels = while ($row = $view.Fetch()) { $row.StringData(1) }
    $view.Close()
    $expected = if ($file.Name.EndsWith('-zh-CN.msi')) { '欢迎使用' } else { 'Welcome' }
    if (($labels -join ' ') -notmatch $expected) { throw "Unexpected wizard language in $file" }
    $view = $database.OpenView('SELECT `Value` FROM `Property` WHERE `Property` = ''WIXUI_EXITDIALOGOPTIONALCHECKBOXTEXT''')
    $view.Execute()
    if ($view.Fetch().StringData(1) -notmatch '(Launch|启动) Flex Simulator') { throw 'Missing launch option' }
    $view.Close()
    Write-Host "Welcome and Finish controls verified in $($file.Name)"
}
