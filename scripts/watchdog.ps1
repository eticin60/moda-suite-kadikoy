# Kadıköy Moda Suite — Bekçi: 5 dakikada bir çalışır, kapanmış servisi yeniden başlatır.
$ErrorActionPreference = "SilentlyContinue"
$log = Join-Path $PSScriptRoot "watchdog.log"
function Write-Log($m) { Add-Content -Path $log -Value "$(Get-Date -Format 's') $m" -Encoding UTF8 }

$procs = Get-CimInstance Win32_Process
$botUp = $procs | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*whatsapp-bot.mjs*' }
$botTask = Get-ScheduledTask -TaskName "ModaSuite-WhatsApp-Bot"
if (-not $botUp -and $botTask) {
  # Döngü betiği çalışıyorsa (30 sn bekleme arası) dokunma
  $loopUp = $procs | Where-Object { $_.Name -eq 'powershell.exe' -and ($_.CommandLine -like '*start_whatsapp_bot.ps1*' -or $_.CommandLine -like '*update-bot.ps1*') }
  if (-not $loopUp) {
    Start-ScheduledTask -TaskName "ModaSuite-WhatsApp-Bot"
    Write-Log "WhatsApp botu kapalıydı -> yeniden başlatıldı"
  }
}

$camTask = Get-ScheduledTask -TaskName "ModaSuiteCameraBridge"
if ($camTask) {
  $go2rtc = Get-Process -Name go2rtc
  $cf = Get-Process -Name cloudflared
  $proxy = $procs | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*cam-auth-proxy.mjs*' }
  $info = Get-ScheduledTaskInfo -TaskName "ModaSuiteCameraBridge"
  $startedMinAgo = if ($info.LastRunTime) { ((Get-Date) - $info.LastRunTime).TotalMinutes } else { 999 }
  # Yeni başlatılmışsa (10 dk) dokunma: açılış sürerken öldürüp döngüye sokmayalım.
  # Kayıt cihazı adres değiştirdiyse (modem yeniden başlamış) köprü yeni adresle açılır. Cihaz ağda hiç yoksa dokunulmaz.
  $nvrMoved = $false
  $nvrFile = Join-Path $PSScriptRoot "nvr-host.txt"
  if ($startedMinAgo -ge 10 -and (Test-Path $nvrFile)) {
    $old = (Get-Content $nvrFile -Raw).Trim()
    $new = & node (Join-Path $PSScriptRoot "find-nvr.mjs") $old | Select-Object -Last 1
    if ($new -and $new -ne $old) { $nvrMoved = $true; Write-Log "Kamera kayıt cihazı adres değiştirdi ($old -> $new)" }
  }
  if ($startedMinAgo -ge 10 -and ($nvrMoved -or -not $go2rtc -or -not $cf -or -not $proxy)) {
    Stop-ScheduledTask -TaskName "ModaSuiteCameraBridge"
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*setup_permanent_cam_tunnel.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Stop-Process -Name cloudflared -Force
    Stop-Process -Name go2rtc -Force
    $proxy | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
    Start-ScheduledTask -TaskName "ModaSuiteCameraBridge"
    Write-Log "Kamera köprüsü yeniden kuruldu (go2rtc=$([bool]$go2rtc) tünel=$([bool]$cf) kapı=$([bool]$proxy)) -> yeniden başlatıldı"
  }
}

$guardTask = Get-ScheduledTask -TaskName "ModaSuite-CamGuard"
if ($guardTask) {
  $guardLoop = $procs | Where-Object { $_.Name -eq 'powershell.exe' -and $_.CommandLine -like '*start_cam_guard.ps1*' }
  if (-not $guardLoop) {
    Start-ScheduledTask -TaskName "ModaSuite-CamGuard"
    Write-Log "Gece Bekçisi kapalıydı -> yeniden başlatıldı"
  }
}

# Log 1 MB'ı geçmesin
if ((Get-Item $log).Length -gt 1MB) { Get-Content $log -Tail 500 | Set-Content $log -Encoding UTF8 }
