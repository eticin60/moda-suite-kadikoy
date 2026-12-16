# Kadıköy Moda Suite — Gece Bekçisi (cam-human-guard) başlatıcı. Kapanırsa 30 sn sonra yeniden başlar.
$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
while ($true) {
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*cam-human-guard.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  node "$Root\scripts\cam-human-guard.mjs" *>> "$Root\scripts\cam-guard.log"
  Start-Sleep -Seconds 30
}
