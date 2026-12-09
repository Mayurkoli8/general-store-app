<#
  Builds the signed Android APK for clients.
    powershell -ExecutionPolicy Bypass -File scripts\build-android-apk.ps1
  Output: dist\BSL-Store-<version>.apk

  Why the detour through C:\b: React Native's native code produces build paths longer than Windows'
  260-character limit when built from "C:\Users\...\Desktop\Mauli Masale BSL". A short folder plus
  CMake 3.31 / ninja 1.12 (C:\b-tools\cmake, long-path aware) avoids it.

  Signing uses %USERPROFILE%\BSL-keys\signing.properties + bsl-release.keystore. BACK THESE UP:
  every future update must be signed with the same key or phones will refuse to install it.
#>
param(
  [string]$ApiUrl = 'https://bsl-store-api.vercel.app',
  [string]$Abis = 'arm64-v8a,armeabi-v7a',
  # Reuse the generated native project and native build outputs (use only when app.json / native deps did not change).
  [switch]$Fast
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$work = 'C:\b'
$cmakeDir = 'C:\b-tools\cmake'
$sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk'
$keys = Join-Path $env:USERPROFILE 'BSL-keys\signing.properties'
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'
$env:ANDROID_HOME = $sdk
$env:Path = "$env:JAVA_HOME\bin;$env:Path"

foreach ($p in @($sdk, $cmakeDir, $keys)) { if (-not (Test-Path $p)) { throw "Missing: $p" } }

Write-Host '1/4 Mirroring project to C:\b'
robocopy $repo $work /MIR /MT:16 /NFL /NDL /NJH /NJS /NP /XD "$repo\.git" "$repo\.data" "$repo\deploy" "$repo\dist" "$repo\apps\mobile\android" "$work\apps\mobile\android" | Out-Null
if ($LASTEXITCODE -ge 8) { throw "robocopy failed ($LASTEXITCODE)" }
# Stale native build folders can hold absolute paths from earlier builds.
if (-not $Fast) { Get-ChildItem "$work\node_modules" -Directory -Recurse -Depth 3 -Force -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -eq '.cxx' -or ($_.Name -eq 'build' -and $_.Parent.Name -eq 'android') } |
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue }

Write-Host '2/4 Generating Android project (https only)'
Push-Location "$work\apps\mobile"
try {
  Remove-Item Env:ALLOW_HTTP -ErrorAction SilentlyContinue
  $env:EXPO_PUBLIC_API_URL = $ApiUrl
  $env:CI = '1'
  # -Fast keeps the generated project and native build outputs, but still re-applies app config changes.
  $clean = if ($Fast -and (Test-Path android)) { @() } else { @('--clean') }
  npx expo prebuild --platform android @clean --no-install
  if ($LASTEXITCODE -ne 0) { throw 'expo prebuild failed' }
  $sdkFwd = $sdk -replace '\\', '/'
  $cmakeFwd = $cmakeDir -replace '\\', '/'
  Set-Content -Path android\local.properties -Value "sdk.dir=$sdkFwd`ncmake.dir=$cmakeFwd" -Encoding ascii

  Write-Host "3/4 Building release APK ($Abis) against $ApiUrl"
  $props = Get-Content $keys | Where-Object { $_ -match '=' } | ForEach-Object { "-P$_" }
  Push-Location android
  try {
    & .\gradlew.bat assembleRelease "-PreactNativeArchitectures=$Abis" @props --console=plain
    if ($LASTEXITCODE -ne 0) { throw 'gradle build failed' }
  } finally { Pop-Location }
} finally { Pop-Location }

Write-Host '4/4 Copying APK'
$version = (Get-Content "$repo\apps\mobile\app.json" -Raw | ConvertFrom-Json).expo.version
New-Item -ItemType Directory -Force "$repo\dist" | Out-Null
$out = "$repo\dist\BSL-Store-$version.apk"
Copy-Item "$work\apps\mobile\android\app\build\outputs\apk\release\app-release.apk" $out -Force
$hash = (Get-FileHash $out -Algorithm SHA256).Hash
Write-Host "Done: $out"
Write-Host "SHA-256: $hash"
