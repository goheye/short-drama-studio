; Loaded by electron-builder's assisted NSIS installer.
!macro customInstallMode
  StrCpy $isForceCurrentInstall "1"
!macroend

; Refuse to kill a running editor or a job hidden in the tray.
!macro customCheckAppRunning
  !ifndef BUILD_UNINSTALLER
    ; Silent installs skip every wizard callback. Check the final destination here too.
    Call CheckDestination
    ${If} $R9 == 1
      MessageBox MB_OK|MB_ICONSTOP "安装目录已存在，请选择其他位置。" /SD IDOK
      SetErrorLevel 3
      Quit
    ${EndIf}
  !endif
  StrCpy $R2 20
  workbenchWait:
    nsProcess::_FindProcess "${APP_EXECUTABLE_FILENAME}"
    Pop $R0
    ${If} $R0 == 0
      ${If} $R2 > 0
        IntOp $R2 $R2 - 1
        Sleep 250
        Goto workbenchWait
      ${EndIf}
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "请保存工作，然后在系统托盘中退出工作台，再点重试。" /SD IDCANCEL IDRETRY workbenchWait
      SetErrorLevel 1
      Quit
    ${EndIf}
!macroend

!ifndef BUILD_UNINSTALLER
!include "LogicLib.nsh"
!include "WordFunc.nsh"
!include "StrFunc.nsh"
${StrRep}

 ; Suppress the template's unconditional link. Apply the user's choice in customInstall.
!define DO_NOT_CREATE_DESKTOP_SHORTCUT
Var desktopChoice
Var omitDesktop
Var libraryPath
Var libraryLabel
Var originalPath
Var installedVersion
Var selectedPath
Var pathLabel
Var previousMode
Var repairChoice
Var removeChoice

; /D and NSIS may create an empty directory before the first page.
Function CheckDestination
  StrCpy $R9 0
  ${If} $previousMode == "new"
    FindFirst $R7 $R8 "$INSTDIR\*.*"
    ${While} $R8 != ""
      ${If} $R8 != "."
      ${AndIf} $R8 != ".."
        StrCpy $R9 1
        ${Break}
      ${EndIf}
      FindNext $R7 $R8
    ${EndWhile}
    FindClose $R7
    ClearErrors
  ${EndIf}
FunctionEnd

; Compare only the release grammar supported by the desktop feed.
; Numeric component order is beta < rc < final, then the sequence number.
!macro comparable source dest
  ${StrRep} ${dest} "${source}" "-beta." ".1."
  ${If} ${dest} == "${source}"
    ${StrRep} ${dest} "${source}" "-rc." ".2."
    ${If} ${dest} == "${source}"
      StrCpy ${dest} "${source}.3"
    ${EndIf}
  ${EndIf}
!macroend

!macro customInit
  ; Also covers beta.1 clients which request --updated without /S.
  ${If} ${isUpdated}
    SetSilent silent
  ${EndIf}
  StrCpy $originalPath "$INSTDIR"
  StrCpy $selectedPath "$INSTDIR"
  ReadRegStr $omitDesktop HKCU "${INSTALL_REGISTRY_KEY}" "OmitDesktop"
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ReadRegStr $installedVersion HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  StrCpy $previousMode "new"
  ${If} $0 != ""
  ${AndIf} $installedVersion != ""
    StrCpy $selectedPath "$0"
    StrCpy $INSTDIR "$0"
    !insertmacro comparable "$installedVersion" $R4
    !insertmacro comparable "${VERSION}" $R5
    ${VersionCompare} "$R4" "$R5" $R6
    ${If} $R6 == 1
      MessageBox MB_OK|MB_ICONINFORMATION "已安装更新的版本 $installedVersion。请从开始菜单打开「出海改编工作台（桌面版）」。" /SD IDOK
      SetErrorLevel 2
      Quit
    ${ElseIf} $R6 == 0
      StrCpy $previousMode "same"
    ${Else}
      StrCpy $previousMode "upgrade"
    ${EndIf}
  ${EndIf}
!macroend

!macro customWelcomePage
  !insertmacro WorkbenchFunctions
  !insertmacro MUI_PAGE_INIT
  Page custom WorkbenchPage WorkbenchLeave
  !define MUI_FINISHPAGE_TITLE "出海改编工作台安装完成"
  !define MUI_FINISHPAGE_TEXT "桌面版 ${VERSION} 已安装。$\r$\n$\r$\n今后请从桌面或开始菜单打开「出海改编工作台（桌面版）」。若任务栏旧图标仍打开浏览器，请取消固定并重新固定桌面版。"
  !define MUI_FINISHPAGE_RUN_TEXT "立即打开工作台"
!macroend

!macro WorkbenchFunctions
Function ChooseLocation
  Pop $0
  nsDialogs::SelectFolderDialog "选择安装位置，将在此处创建工作台专用目录" "$LOCALAPPDATA\Programs"
  Pop $0
  ${If} $0 != "error"
    GetFullPathName $selectedPath "$0\${APP_FILENAME}"
    ${NSD_SetText} $pathLabel "$selectedPath"
  ${EndIf}
FunctionEnd

Function ChooseLibrary
  Pop $0
  nsDialogs::SelectFolderDialog "选择父目录，将创建独立的工作台项目库" "$DOCUMENTS"
  Pop $0
  ${If} $0 != "error"
    GetFullPathName $1 "$0\工作台项目库"
    ${If} ${FileExists} "$1"
      MessageBox MB_OK|MB_ICONEXCLAMATION "该项目库目录已存在。请选择其他位置，避免覆盖已有文件。"
      Return
    ${EndIf}
    StrCpy $libraryPath "$1"
    ${NSD_SetText} $libraryLabel "$libraryPath"
  ${EndIf}
FunctionEnd

Function ResetPaths
  Pop $0
  StrCpy $selectedPath "$originalPath"
  StrCpy $libraryPath ""
  ${NSD_SetText} $pathLabel "$selectedPath"
  ${NSD_SetText} $libraryLabel "默认 · 当前用户的应用数据目录"
FunctionEnd

Function WorkbenchPage
  !insertmacro MUI_HEADER_TEXT "出海改编工作台 · 桌面版" "版本 ${VERSION}    |    仅供当前用户使用"
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${If} $previousMode == "same"
    ${NSD_CreateLabel} 0 0 100% 13u "已安装相同版本 $installedVersion，请选择要执行的操作。"
    Pop $0
    ${NSD_CreateRadioButton} 0 18u 100% 12u "打开已安装的工作台"
    Pop $1
    ${NSD_CreateRadioButton} 0 34u 100% 12u "修复安装和快捷方式（保留工作资料）"
    Pop $repairChoice
    ${NSD_CreateRadioButton} 0 50u 100% 12u "卸载桌面版…"
    Pop $removeChoice
    ${If} ${FileExists} "$selectedPath\${APP_EXECUTABLE_FILENAME}"
      ${NSD_Check} $1
    ${Else}
      EnableWindow $1 0
      ${NSD_Check} $repairChoice
    ${EndIf}
  ${ElseIf} $previousMode == "upgrade"
    ${NSD_CreateLabel} 0 0 100% 36u "准备升级桌面版 $installedVersion → ${VERSION}。$\r$\n$\r$\n将使用原安装位置，保留项目和设置。"
    Pop $0
  ${Else}
    ${NSD_CreateLabel} 0 0 100% 11u "欢迎安装出海改编工作台   ·   Windows x64"
    Pop $0
    ${NSD_CreateLabel} 0 15u 100% 10u "应用位置"
    Pop $0
    ${NSD_CreateLabel} 0 27u 74% 19u "$selectedPath"
    Pop $pathLabel
    ${NSD_CreateButton} 76% 23u 24% 16u "更改位置…"
    Pop $0
    ${NSD_OnClick} $0 ChooseLocation
    ${NSD_CreateLabel} 0 48u 100% 10u "项目库位置"
    Pop $0
    ${NSD_CreateLabel} 0 60u 74% 19u "默认 · 当前用户的应用数据目录"
    Pop $libraryLabel
    ${NSD_CreateButton} 76% 56u 24% 16u "更改项目库…"
    Pop $0
    ${NSD_OnClick} $0 ChooseLibrary
    ${NSD_CreateLabel} 0 79u 100% 12u "原稿、蓝本、剧本与交付文件随库保存。重装沿用已有库。"
    Pop $0
    ${NSD_CreateCheckbox} 0 95u 60% 12u "创建桌面快捷方式"
    Pop $desktopChoice
    ${NSD_Check} $desktopChoice
    ${NSD_CreateButton} 70% 92u 30% 16u "恢复默认位置"
    Pop $0
    ${NSD_OnClick} $0 ResetPaths
  ${EndIf}
  ${If} $previousMode != "new"
    ${NSD_CreateLabel} 0 66u 100% 22u "$selectedPath"
    Pop $0
  ${EndIf}
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\{B4B3E9C0-5F8B-4BD9-9EF5-2BBE5F7F8C2D}_is1" "DisplayVersion"
  ${If} $0 != ""
    ${NSD_CreateLabel} 0 111u 100% 11u "检测到旧网页版 $0。旧资料保留在原处，卸载前请先备份。"
    Pop $0
    ${NSD_CreateButton} 0 123u 55% 15u "打开 Windows 已安装的应用"
    Pop $0
    ${NSD_OnClick} $0 OpenApps
  ${EndIf}
  GetDlgItem $0 $HWNDPARENT 1
  ${If} $previousMode == "new"
    ${NSD_SetText} $0 "安装"
  ${ElseIf} $previousMode == "upgrade"
    ${NSD_SetText} $0 "升级"
  ${Else}
    ${NSD_SetText} $0 "继续"
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function OpenApps
  Pop $0
  ExecShell "open" "ms-settings:appsfeatures"
FunctionEnd

Function WorkbenchLeave
  ${If} $previousMode == "new"
    ${NSD_GetState} $desktopChoice $0
    StrCpy $omitDesktop "false"
    ${If} $0 != ${BST_CHECKED}
      StrCpy $omitDesktop "true"
    ${EndIf}
    ${If} $libraryPath != ""
      StrCpy $0 "$selectedPath\"
      StrLen $1 "$0"
      StrCpy $2 "$libraryPath\" $1
      ${If} $0 == $2
      ${OrIf} ${FileExists} "$libraryPath"
        MessageBox MB_OK|MB_ICONEXCLAMATION "请选择应用目录之外的全新项目库位置。"
        Abort
      ${EndIf}
    ${EndIf}
  ${EndIf}
  StrCpy $INSTDIR "$selectedPath"
  Call CheckDestination
  ${If} $R9 == 1
    MessageBox MB_OK|MB_ICONEXCLAMATION "此安装目录已存在。请选择其他位置，避免覆盖已有文件。"
    Abort
  ${EndIf}
  ${If} $previousMode == "same"
    ${NSD_GetState} $removeChoice $0
    ${If} $0 == ${BST_CHECKED}
      ClearErrors
      ExecShell "open" "$selectedPath\${UNINSTALL_FILENAME}" "/currentuser"
      ${If} ${Errors}
        MessageBox MB_OK|MB_ICONEXCLAMATION "无法启动，请先选择「修复安装和快捷方式」再试。"
        Abort
      ${EndIf}
      Quit
    ${EndIf}
    ${NSD_GetState} $repairChoice $0
    ${If} $0 != ${BST_CHECKED}
      ClearErrors
      ExecShell "open" "$selectedPath\${APP_EXECUTABLE_FILENAME}"
      ${If} ${Errors}
        MessageBox MB_OK|MB_ICONEXCLAMATION "无法启动，请先选择「修复安装和快捷方式」再试。"
        Abort
      ${EndIf}
      Quit
    ${EndIf}
  ${EndIf}
FunctionEnd

!macroend

; The built-in current-user mode page recomputes INSTDIR after the welcome page.
!macro customPageAfterChangeDir
  Page custom ApplyLocation
!macroend
Function ApplyLocation
  StrCpy $INSTDIR "$selectedPath"
  Abort
FunctionEnd

!macro customInstall
  ; Always point the new, distinct desktop edition shortcuts at this executable.
  StrCpy $keepShortcuts "false"
  !insertmacro addStartMenuLink "false"
  !undef DO_NOT_CREATE_DESKTOP_SHORTCUT
  WriteRegStr HKCU "${INSTALL_REGISTRY_KEY}" "OmitDesktop" "$omitDesktop"
  ${If} $omitDesktop != "true"
    !insertmacro addDesktopLink "false"
  ${EndIf}
  ${If} $libraryPath != ""
    FileOpen $0 "$INSTDIR\initial-library.txt" w
    FileWriteUTF16LE $0 "$libraryPath"
    FileClose $0
  ${EndIf}
  StrCpy $launchLink "$appExe"
!macroend
!endif
