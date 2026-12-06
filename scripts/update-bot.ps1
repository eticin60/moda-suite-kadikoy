# Kadıköy Moda Suite — QR'sız Güvenli Bot Güncelleyici
# Mevcut .wwebjs_auth oturumunu korur, eski süreci kapatıp günceller ve yeniden başlatır.
$ErrorActionPreference = 'SilentlyContinue'
Write-Host "🔄 Eski bot süreci kapatılıyor (oturum korunuyor)..." -ForegroundColor Yellow
Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*whatsapp-bot.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 2
Set-Location $PSScriptRoot\..
git pull
npm install --no-audit --no-fund
Write-Host "🚀 WhatsApp Botu yeniden başlatılıyor..." -ForegroundColor Green
node scripts/whatsapp-bot.mjs
