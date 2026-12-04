; Storyboarder Extended: always install for the current user only.
; electron-builder's assisted installer (oneClick: false, perMachine: false) shows a
; "for all users / only for me" page. Its pre-function calls this macro; setting
; $isForceCurrentInstall makes it pick per-user mode (%LOCALAPPDATA%\Programs) and skip the page.
; Only for the installer: the uninstaller keeps electron-builder's default behaviour.
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    StrCpy $isForceCurrentInstall "1"
  !endif
!macroend
