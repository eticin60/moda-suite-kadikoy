$ErrorActionPreference = "Continue"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root
# Tek dongu calissin: eski bot dongusu acik kalirsa iki dongu birbirinin botunu kapatir.
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*start_whatsapp_bot.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
# Elle acilmis eski pencerenin komut satirinda betik adi gorunmez; botun ust sureci uzerinden bulunur.
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue | Where-Object { $_.CommandLine -like '*whatsapp-bot.mjs*' } | ForEach-Object {
  $loop = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.ParentProcessId)" -ErrorAction SilentlyContinue
  if ($loop -and $loop.Name -eq 'powershell.exe' -and $loop.ProcessId -ne $PID) { Stop-Process -Id $loop.ProcessId -Force -ErrorAction SilentlyContinue }
}
& (Join-Path $PSScriptRoot "hide-task-windows.ps1")
# WhatsApp yeniden QR isterse: bu betigi elle calistirin; gizli bot kapanir, QR bu pencerede gorunur.
# Bot herhangi bir sebeple kapanirsa (WhatsApp Web gec yuklendi, internet koptu vb.) 30 sn sonra kendiliginden yeniden baslar.
$Log = Join-Path $PSScriptRoot "whatsapp-bot.log"
$Hidden = (Get-CimInstance Win32_Process -Filter "ProcessId=$PID").CommandLine -like '*-WindowStyle Hidden*'
while ($true) {
  Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -like '*whatsapp-bot.mjs*') -or ($_.Name -eq 'chrome.exe' -and $_.CommandLine -like '*.wwebjs_auth*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  Remove-Item -Path (Join-Path $Root ".wwebjs_auth\session\lockfile") -Force -ErrorAction SilentlyContinue
  Write-Host "Kadikoy Moda Suite WhatsApp Web Koprusu baslatiliyor... $(Get-Date -Format 'dd.MM HH:mm')" -ForegroundColor Cyan
  if ($Hidden) {
    # Pencere yokken kayit dosyaya yazilir (5 MB'i gecince yeniden baslar).
    if ((Test-Path $Log) -and (Get-Item $Log).Length -gt 5MB) { Remove-Item $Log -Force -ErrorAction SilentlyContinue }
    cmd /c "node `"$Root\scripts\whatsapp-bot.mjs`" >> `"$Log`" 2>&1"
  } else {
    node "$Root\scripts\whatsapp-bot.mjs"
  }
  Write-Host "Bot kapandi (kod $LASTEXITCODE). 30 sn sonra yeniden baslatiliyor... Durdurmak icin bu pencereyi kapatin." -ForegroundColor Yellow
  Start-Sleep -Seconds 30
}
