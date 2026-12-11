# Kadıköy Moda Suite — QR'sız Güvenli Bot Güncelleyici
# Mevcut .wwebjs_auth oturumunu korur, eski süreci kapatıp günceller ve yeniden başlatır.
$ErrorActionPreference = 'SilentlyContinue'
Write-Host "🔄 Eski bot süreci kapatılıyor (oturum korunuyor)..." -ForegroundColor Yellow
Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*whatsapp-bot.mjs*') -or ($_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*.wwebjs_auth*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 2
Set-Location $PSScriptRoot\..
Remove-Item -Path ".wwebjs_auth\session\lockfile" -Force -ErrorAction SilentlyContinue
git fetch origin main
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) {
  Write-Host "⚠️ Normal güncelleme olmadı; yerel değişiklikler yedeğe (git stash) alınıp sunucudaki sürüme geçiliyor..." -ForegroundColor Yellow
  git stash push -m "update-bot otomatik yedek $(Get-Date -Format s)"
  git reset --hard origin/main
}
npm install --no-audit --no-fund
Write-Host "🚀 WhatsApp Botu yeniden başlatılıyor..." -ForegroundColor Green
& (Join-Path $PSScriptRoot "start_whatsapp_bot.ps1")
