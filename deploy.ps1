# deploy.ps1 — compila el APK release de DespensaApp (autocontenido, sin
# necesitar Metro/ordenador) y lo publica como GitHub Release.
#
# Requisitos (una sola vez):
#   winget install --id GitHub.cli
#   gh auth login
#   gh repo create DespensaApp --private --source=. --remote=origin --push

$ErrorActionPreference = "Stop"

$ApkPath = "android\app\build\outputs\apk\release\app-release.apk"
$Tag = "v" + (Get-Date -Format "yyyyMMdd-HHmmss")

Write-Host "Compilando APK release..."
Push-Location android
.\gradlew assembleRelease
Pop-Location

if (-Not (Test-Path $ApkPath)) {
    Write-Error "No se ha encontrado el APK en $ApkPath"
    exit 1
}

Write-Host "Publicando release $Tag en GitHub..."
gh release create $Tag $ApkPath `
  --title "DespensaApp $Tag" `
  --notes "Build automática desde deploy.ps1"

Write-Host ""
Write-Host "Listo. Enlace de descarga directa del APK:"
gh release view $Tag --json assets --jq ".assets[0].url"
