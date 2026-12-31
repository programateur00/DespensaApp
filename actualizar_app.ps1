# actualizar_app.ps1 - comprueba el codigo y compila el APK release (autocontenido,
# no necesita Metro). No toca git ni GitHub: el APK queda en la raiz del proyecto
# como DespensaApp.apk, listo para subirlo a Google Drive.
#
# Uso (desde la carpeta del proyecto):
#   powershell -ExecutionPolicy Bypass -File .\actualizar_app.ps1
#
# Opciones:
#   -SinTests   no pasa typecheck ni tests antes de compilar
#   -TestsUI    ademas pasa los tests de pantallas (jest): son lentos, por defecto solo typecheck + tests del nucleo

param(
    [Parameter(Position = 0)][string]$Mensaje = "",   # se ignora (compatibilidad con el uso anterior)
    [switch]$SinTests,
    [switch]$TestsUI
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$ApkBuild = Join-Path $PSScriptRoot "android\app\build\outputs\apk\release\app-release.apk"
$ApkFinal = Join-Path $PSScriptRoot "DespensaApp.apk"

# Ejecuta un comando y para si falla (PowerShell no lo hace solo con programas externos).
function Run {
    param([string]$Exe, [string[]]$Argumentos)
    & $Exe @Argumentos
    if ($LASTEXITCODE -ne 0) { throw "Ha fallado: $Exe $($Argumentos -join ' ') (codigo $LASTEXITCODE)" }
}

# 1) Comprobaciones
if (-not $SinTests) {
    Write-Host "==> Typecheck y tests del nucleo..." -ForegroundColor Cyan
    Run "npm" @("run", "typecheck")
    Run "npm" @("run", "test:core")
    if ($TestsUI) { Run "npm" @("run", "test:ui") }
}

# 2) APK release
Write-Host "==> Compilando APK release (tarda unos minutos)..." -ForegroundColor Cyan
if (-not $env:JAVA_HOME) {
    $jbr = "C:\Program Files\Android\Android Studio\jbr"
    if (Test-Path $jbr) { $env:JAVA_HOME = $jbr; $env:Path = "$jbr\bin;$env:Path" }
}
Push-Location (Join-Path $PSScriptRoot "android")
try {
    Run ".\gradlew.bat" @("assembleRelease", "-PreactNativeArchitectures=arm64-v8a")
} finally {
    Pop-Location
}
if (-not (Test-Path $ApkBuild)) { throw "No se ha encontrado el APK en $ApkBuild" }

# 3) Copia con nombre facil y abre la carpeta
Copy-Item $ApkBuild $ApkFinal -Force
Write-Host ""
Write-Host "Listo. APK para subir a Drive:" -ForegroundColor Green
Write-Host "  $ApkFinal"
Start-Process explorer.exe "/select,`"$ApkFinal`""
