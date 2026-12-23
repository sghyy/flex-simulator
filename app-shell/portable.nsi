; One-file portable launcher. NSIS removes its unique plug-in directory on exit.
Unicode true
RequestExecutionLevel user
Name "Flex Simulator"
Icon "brand\flex.ico"
VIAddVersionKey "CompanyName" "Flex Simulator contributors"
VIAddVersionKey "ProductVersion" "${VERSION}"
Caption "Flex Simulator ${VERSION}"
OutFile "${OUTPUT}"
SetCompressor /FINAL zlib
CRCCheck force
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Flex Simulator"
VIAddVersionKey "FileDescription" "Flex Simulator portable launcher (Windows x64)"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Flex Simulator contributors"
BrandingText "Flex Simulator"
SubCaption 3 " "
AutoCloseWindow true
ShowInstDetails nevershow
Page instfiles

Section
    InitPluginsDir
    SetOutPath "$PLUGINSDIR\Flex"
    SetDetailsPrint textonly
    DetailPrint "Preparing Flex Simulator in a temporary folder..."
    SetDetailsPrint none
    File /r "${SOURCE}\*"
    SetDetailsPrint both
    HideWindow
    ClearErrors
    ExecWait '"$OUTDIR\Flex Simulator.exe"' $0
    IfErrors failed
    SetErrorLevel $0
    Goto done
  failed:
    MessageBox MB_ICONSTOP "Unable to start Flex Simulator. Please try the MSI or extract the ZIP to a short local path."
    SetErrorLevel 1
  done:
    SetOutPath "$TEMP"
SectionEnd
