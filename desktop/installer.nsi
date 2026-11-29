Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
Name "이음 CAD"
OutFile "release\EumCAD-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\EumCAD"
RequestExecutionLevel user
!define MUI_ABORTWARNING
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\EumCAD.exe"
!define MUI_FINISHPAGE_RUN_TEXT "이음 CAD 실행"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"
Section "Install"
  nsExec::Exec 'taskkill /F /IM EumCAD.exe'
  SetOutPath "$INSTDIR"
  File /r "release\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$DESKTOP\이음 CAD.lnk" "$INSTDIR\EumCAD.exe"
  CreateDirectory "$SMPROGRAMS\이음 CAD"
  CreateShortCut "$SMPROGRAMS\이음 CAD\이음 CAD.lnk" "$INSTDIR\EumCAD.exe"
  CreateShortCut "$SMPROGRAMS\이음 CAD\제거.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EumCAD" "DisplayName" "이음 CAD"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EumCAD" "UninstallString" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EumCAD" "DisplayIcon" "$INSTDIR\EumCAD.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EumCAD" "Publisher" "이음소프트웨어"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EumCAD" "DisplayVersion" "1.0.0"
SectionEnd
Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM EumCAD.exe'
  RMDir /r "$INSTDIR"
  Delete "$DESKTOP\이음 CAD.lnk"
  RMDir /r "$SMPROGRAMS\이음 CAD"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\EumCAD"
SectionEnd
