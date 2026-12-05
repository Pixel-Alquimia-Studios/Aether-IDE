# ============================================================
# Aether IDE - build de instaladores locales (prueba v0.6.0)
# Uso:  powershell -ExecutionPolicy Bypass -File scripts\build-installer.ps1 [-SkipTauriBuild]
#
# Genera en installer-dist\:
#   aether-ide-<v>-x64-setup.exe        (NSIS de Tauri: ES/EN/pt-BR, por usuario)
#   aether-ide-<v>-x64-setup-inno.exe   (Inno Setup: licencia Apache 2.0 + 3 idiomas)
#   aether-ide-<v>-x64-portable.zip     (exe suelto zipeado)
#   checksums.txt                       (SHA256 de todo)
#
# La version se lee de src-tauri\tauri.conf.json (unica fuente de verdad).
# NO firma de codigo (no hay certificado): SmartScreen avisara en maquinas
# sin reputacion - es lo esperado para pruebas locales.
# ASCII-only: PowerShell 5.1 lee .ps1 sin BOM como ANSI.
# ============================================================
param(
    [switch]$SkipTauriBuild
)
$ErrorActionPreference = "Stop"

$repo = Split-Path -Parent $PSScriptRoot
Set-Location $repo

# --- 1) Version: unica fuente de verdad = tauri.conf.json ---
$conf = Get-Content "src-tauri\tauri.conf.json" -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $conf.version
Write-Host "==> Aether IDE v$version" -ForegroundColor Cyan

# --- 2) Build de produccion (frontend + Rust) ---
if (-not $SkipTauriBuild) {
    Write-Host "==> Compilando app (vite + cargo release)..." -ForegroundColor Cyan
    npm run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build fallo" }
    cargo build --release --manifest-path src-tauri\Cargo.toml
    if ($LASTEXITCODE -ne 0) { throw "cargo build fallo" }
} else {
    Write-Host "==> -SkipTauriBuild: reusando src-tauri\target\release\aether-ide.exe" -ForegroundColor DarkCyan
}
$exe = "src-tauri\target\release\aether-ide.exe"
if (-not (Test-Path $exe)) { throw "No existe $exe - compila primero (sin -SkipTauriBuild)" }

# --- 3) Instalador NSIS (Tauri bundler: ES/EN/pt-BR, por usuario) ---
Write-Host "==> Compilando NSIS (tauri build --bundles nsis)..." -ForegroundColor Cyan
npx tauri build --bundles nsis
if ($LASTEXITCODE -ne 0) {
    # El fallo esperado en local es la firma del updater (no hay
    # TAURI_SIGNING_PRIVATE_KEY) que ocurre DESPUES de crear el bundle
    $nsisBundle = Get-ChildItem "src-tauri\target\release\bundle\nsis" -Filter "*-setup.exe" -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $nsisBundle) { throw "tauri build (nsis) fallo y no genero bundle" }
    Write-Warning "tauri build termino con error de firma del updater (esperado en local) - el bundle NSIS SI se genero"
}

# --- 4) Instalador Inno Setup (licencia Apache 2.0 + 3 idiomas) ---
$isccCandidates = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
    # Esta en el PATH?
    $cmd = Get-Command ISCC.exe -ErrorAction SilentlyContinue
    if ($cmd) { $iscc = $cmd.Source }
}
if ($iscc) {
    Write-Host "==> Compilando Inno Setup ($iscc)..." -ForegroundColor Cyan
    & $iscc "/DAppVersion=$version" "installer\aether-ide.iss"
    if ($LASTEXITCODE -ne 0) { throw "ISCC fallo" }
} else {
    Write-Warning "Inno Setup 6 no esta instalado - se omite el instalador Inno."
    Write-Warning "  Instalalo con: winget install JRSoftware.InnoSetup  (y re-ejecuta este script)"
}

# --- 5) Portable (.zip con el exe suelto) ---
Write-Host "==> Empaquetando portable..." -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "installer-dist" | Out-Null
$portableZip = "installer-dist\aether-ide-$version-x64-portable.zip"
Compress-Archive -Path $exe -DestinationPath $portableZip -Force

# --- 6) Copiar NSIS/MSI del bundler + checksums ---
$nsisDir = "src-tauri\target\release\bundle\nsis"
$nsisFile = Get-ChildItem $nsisDir -Filter "*-setup.exe" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($nsisFile) {
    Copy-Item $nsisFile.FullName "installer-dist\aether-ide-$version-x64-setup.exe" -Force
}

# --- 7) Checksums SHA256 de todo ---
$checksums = "installer-dist\checksums.txt"
Remove-Item $checksums -ErrorAction SilentlyContinue
Get-ChildItem "installer-dist" -File | Where-Object { $_.Name -ne "checksums.txt" } | ForEach-Object {
    $h = (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower()
    "$h  $($_.Name)" | Out-File -Append -Encoding ascii $checksums
}

Write-Host ""
Write-Host "== Listo: installer-dist\ ==" -ForegroundColor Green
Get-ChildItem "installer-dist" -File | ForEach-Object { "  {0}  ({1:N1} MB)" -f $_.Name, ($_.Length / 1MB) }
Write-Host ""
Write-Host "Prueba sugerida (checklist del skill pro-installers):"
Write-Host "  1. Instalacion nueva en Windows Sandbox/VM (sin admin)"
Write-Host "  2. Silencioso: aether-ide-$version-x64-setup-inno.exe /VERYSILENT"
Write-Host "  3. Desinstalar desde 'Aplicaciones instaladas' (pregunta por los datos)"
Write-Host "  4. SmartScreen: sin firma AVISARA - 'Mas informacion > Ejecutar de todos modos'"
