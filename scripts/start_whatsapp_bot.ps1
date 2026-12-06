$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
Write-Host "Kadikoy Moda Suite WhatsApp Web Koprusu baslatiliyor..." -ForegroundColor Cyan
node "$Root\scripts\whatsapp-bot.mjs"
