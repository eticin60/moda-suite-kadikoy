$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*whatsapp-bot.mjs*') -or ($_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*.wwebjs_auth*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item -Path (Join-Path $Root ".wwebjs_auth\session\lockfile") -Force -ErrorAction SilentlyContinue
Write-Host "Kadikoy Moda Suite WhatsApp Web Koprusu baslatiliyor..." -ForegroundColor Cyan
node "$Root\scripts\whatsapp-bot.mjs"
