; ============================================================
; Aether IDE — instalador Inno Setup (prueba local v0.6.0)
; Compilar: ISCC.exe /DAppVersion=0.6.0 installer\aether-ide.iss
; (el script build-installer.ps1 hace esto automáticamente leyendo la
;  versión de src-tauri/tauri.conf.json — única fuente de verdad)
;
; Decisión de diseño (v0.6.0, prueba):
;  - Por USUARIO (PrivilegesRequired=lowest + {autopf}) → %LOCALAPPDATA%\Programs\Aether IDE, sin admin
;  - Página de LICENCIA Apache 2.0 (el LICENSE del repo)
;  - Selector de idioma ES/EN/pt-BR (traducciones incluidas con Inno Setup 6)
;  - Desinstalación: pregunta si borrar datos del usuario (por defecto NO)
;  - Sin firma de código (no hay certificado) — SmartScreen avisará; ver
;    references/firma.md del skill pro-installers para el día que haya uno
; ============================================================

#ifndef AppVersion
  #define AppVersion "0.6.0"
#endif

#define AppName       "Aether IDE"
#define AppPublisher  "Pixel Alquimia Studios"
#define AppURL        "https://github.com/Pixel-Alquimia-Studios/Aether-IDE"
#define AppExe        "aether-ide.exe"
; Carpeta con el build de producción (relativa a installer\)
#define BuildDir      "..\src-tauri\target\release"
; Datos del usuario: Tauri appDataDir = %APPDATA%\{identifier} (roaming)
#define AppDataDir    "{userappdata}\dev.aether.ide"
#define WebViewDataDir "{localappdata}\dev.aether.ide"

[Setup]
; GUID fijo: identifica a la app para actualizar y desinstalar. NO cambiar.
AppId={{7E2C1F54-9B3A-4A6D-8E0F-1A2B3C4D5E6F}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
AppPublisherURL={#AppURL}
AppSupportURL={#AppURL}
AppUpdatesURL={#AppURL}
VersionInfoVersion={#AppVersion}
VersionInfoCompany={#AppPublisher}
VersionInfoDescription={#AppName} Setup
VersionInfoProductName={#AppName}
VersionInfoProductVersion={#AppVersion}

; Instalación por usuario; el asistente permite elegir "para todos"
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DefaultDirName={autopf}\{#AppName}
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
DisableDirPage=auto

; Salida
OutputDir=..\installer-dist
OutputBaseFilename=aether-ide-{#AppVersion}-x64-setup-inno
SetupIconFile=..\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}

; Compresión
Compression=lzma2/ultra64
SolidCompression=yes

; Apariencia
WizardStyle=modern
LicenseFile=..\LICENSE

; Arquitectura (x64)
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

; App en ejecución: sin plugin single-instance no hay mutex — el usuario
; cierra la app manualmente (limitación documentada, no bloquea)
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
; La app Tauri en Windows es autocontenida: el exe + WebView2 del sistema
Source: "{#BuildDir}\{#AppExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#AppName}";         Filename: "{app}\{#AppExe}"
Name: "{group}\Desinstalar {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}";   Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "{cm:LaunchProgram,{#AppName}}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; Nada dentro de {app} genera archivos hoy (los datos viven en el AppData
; del usuario y se conservan a propósito)

[Code]
// --- Preguntar si borrar datos del usuario al desinstalar (por defecto NO) ---
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
  begin
    if not UninstallSilent then
      if MsgBox('¿Quieres borrar también tus datos y configuración de {#AppName}? (workspaces recordados, ajustes y sesiones de chat)',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
      begin
        DelTree(ExpandConstant('{#AppDataDir}'), True, True, True);
        DelTree(ExpandConstant('{#WebViewDataDir}'), True, True, True);
      end;
  end;
end;
