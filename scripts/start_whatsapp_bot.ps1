$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
# Bot herhangi bir sebeple kapanirsa (WhatsApp Web gec yuklendi, internet koptu vb.) 30 sn sonra kendiliginden yeniden baslar.
while ($true) {
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*whatsapp-bot.mjs*') -or ($_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*.wwebjs_auth*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Remove-Item -Path (Join-Path $Root ".wwebjs_auth\session\lockfile") -Force -ErrorAction SilentlyContinue
  Write-Host "Kadikoy Moda Suite WhatsApp Web Koprusu baslatiliyor... $(Get-Date -Format 'dd.MM HH:mm')" -ForegroundColor Cyan
  node "$Root\scripts\whatsapp-bot.mjs"
  Write-Host "Bot kapandi (kod $LASTEXITCODE). 30 sn sonra yeniden baslatiliyor... Durdurmak icin bu pencereyi kapatin." -ForegroundColor Yellow
  Start-Sleep -Seconds 30
}
