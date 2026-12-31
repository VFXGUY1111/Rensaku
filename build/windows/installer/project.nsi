Unicode true

!define INFO_PROJECTNAME "Rensaku"
!define INFO_COMPANYNAME "VFXGuy Labs"
!define INFO_PRODUCTNAME "Rensaku"
!define INFO_PRODUCTVERSION "1.7.0"
!define INFO_COPYRIGHT "Copyright (c) 2026 VFXGuy Labs"
!define PRODUCT_EXECUTABLE "Rensaku.exe"
!define UNINST_KEY_NAME "VFXGuyLabs.Rensaku"

!include "wails_tools.nsh"

VIProductVersion "${INFO_PRODUCTVERSION}.0"
VIFileVersion "${INFO_PRODUCTVERSION}.0"
VIAddVersionKey "CompanyName" "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "${INFO_PRODUCTNAME} Installer"
VIAddVersionKey "ProductVersion" "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion" "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright" "${INFO_COPYRIGHT}"
VIAddVersionKey "ProductName" "${INFO_PRODUCTNAME}"

ManifestDPIAware true

!include "MUI2.nsh"
!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "resources\leftimage.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_FINISHPAGE_NOAUTOCLOSE
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "resources\eula.txt"
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Name "${INFO_PRODUCTNAME}"
OutFile "..\..\bin\Rensaku-1.7.0-Setup.exe"
InstallDir "$PROGRAMFILES64\${INFO_COMPANYNAME}\${INFO_PRODUCTNAME}"
ShowInstDetails show

Function .onInit
  !insertmacro wails.checkArchitecture
FunctionEnd

Function un.CheckExecutableLocked
  Push $0
  Push $2
  StrCpy $2 0
  ${If} ${FileExists} "$INSTDIR\${PRODUCT_EXECUTABLE}"
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${PRODUCT_EXECUTABLE}", i 0x40010000, i 0, p 0, i 3, i 0x80, p 0) p .r0'
    ${If} $0 == -1
    ${OrIf} $0 == 0
      StrCpy $2 1
    ${Else}
      System::Call 'kernel32::CloseHandle(p $0)'
    ${EndIf}
  ${EndIf}
  StrCpy $0 $2
  Pop $2
  Exch $0
FunctionEnd

Function un.onInit
  !insertmacro wails.setShellContext
  checkLoop:
    Call un.CheckExecutableLocked
    Pop $0
    ${If} $0 == 0
      Goto done
    ${EndIf}
    IfSilent 0 interactivePrompt
    SetErrorLevel 2
    Abort
  interactivePrompt:
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \
      "${INFO_PRODUCTNAME} is currently running or its program file is in use.$\r$\n$\r$\nPlease close ${INFO_PRODUCTNAME} before uninstalling, then click Retry to continue or Cancel to exit." \
      /SD IDCANCEL IDRETRY checkLoop
    SetErrorLevel 1
    Abort
  done:
FunctionEnd

Section "Rensaku (required)" SecMain
  SectionIn RO
  !insertmacro wails.setShellContext
  !insertmacro wails.webview2runtime
  SetOutPath $INSTDIR
  !insertmacro wails.files
  CreateDirectory "$SMPROGRAMS\${INFO_PRODUCTNAME}"
  CreateShortcut "$SMPROGRAMS\${INFO_PRODUCTNAME}\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"
  !insertmacro wails.associateFiles
  !insertmacro wails.associateCustomProtocols
  !insertmacro wails.writeUninstaller
SectionEnd

Section /o "Desktop shortcut" SecDesktop
  CreateShortcut "$DESKTOP\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"
SectionEnd

Section "uninstall"
  !insertmacro wails.setShellContext
  SetOutPath "$TEMP"

  removeExeLoop:
    ${If} ${FileExists} "$INSTDIR\${PRODUCT_EXECUTABLE}"
      ClearErrors
      Delete "$INSTDIR\${PRODUCT_EXECUTABLE}"
      ${If} ${FileExists} "$INSTDIR\${PRODUCT_EXECUTABLE}"
        IfSilent 0 removeExeInteractive
        DetailPrint "Cannot uninstall while ${PRODUCT_EXECUTABLE} is running or locked."
        SetErrorLevel 2
        Abort
      removeExeInteractive:
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION \
          "Could not remove ${PRODUCT_EXECUTABLE} because ${INFO_PRODUCTNAME} is still running or the file is in use.$\r$\n$\r$\nPlease close ${INFO_PRODUCTNAME}, then click Retry to continue or Cancel to abort uninstall." \
          /SD IDCANCEL IDRETRY removeExeLoop
        DetailPrint "Uninstall cancelled: ${PRODUCT_EXECUTABLE} could not be removed."
        SetErrorLevel 1
        Abort
      ${EndIf}
    ${EndIf}

  ${If} ${FileExists} "$INSTDIR\${PRODUCT_EXECUTABLE}"
    DetailPrint "Uninstall aborted: ${PRODUCT_EXECUTABLE} remains on disk."
    SetErrorLevel 2
    Abort
  ${EndIf}

  Delete "$SMPROGRAMS\${INFO_PRODUCTNAME}\${INFO_PRODUCTNAME}.lnk"
  RMDir "$SMPROGRAMS\${INFO_PRODUCTNAME}"
  Delete "$DESKTOP\${INFO_PRODUCTNAME}.lnk"
  !insertmacro wails.unassociateFiles
  !insertmacro wails.unassociateCustomProtocols
  RMDir /r "$INSTDIR"
  !insertmacro wails.deleteUninstaller
  RMDir "$INSTDIR"
  ; Intentionally preserve %APPDATA%\Rensaku and legacy %APPDATA%\AniLoom settings/cache.
SectionEnd
