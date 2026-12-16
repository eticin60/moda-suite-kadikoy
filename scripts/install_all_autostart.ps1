# Kadıköy Moda Suite — Otel PC'si: tüm servisleri Windows açılışına ekler + 5 dakikalık bekçi (watchdog).
# Bir kez, otel PC'sinde, YÖNETİCİ PowerShell ile çalıştırın:
#   powershell -ExecutionPolicy Bypass -File scripts\install_all_autostart.ps1
# Kurulanlar:
#   ModaSuite-WhatsApp-Bot      -> WhatsApp botu (OTA senkron 3 dk, raporlar, misafir mesajları)
#   ModaSuiteCameraBridge       -> go2rtc + güvenlik kapısı + cam.modasuitehotel.com tüneli
#   ModaSuite-CamGuard          -> Gece Bekçisi insan tespiti (00:00-07:00, .env.local ALERT_ACTIVE_HOURS ile değişir)
#   ModaSuite-Watchdog          -> 5 dakikada bir kontrol; kapanan servisi yeniden başlatır
$ErrorActionPreference = "Continue"
$scriptDir = $PSScriptRoot

Write-Host "1/4 WhatsApp botu açılışa ekleniyor..." -ForegroundColor Cyan
& (Join-Path $scriptDir "install_whatsapp_autostart.ps1")

Write-Host "2/4 Kamera köprüsü açılışa ekleniyor..." -ForegroundColor Cyan
& (Join-Path $scriptDir "install_camera_autostart.ps1")

Write-Host "3/4 Gece Bekçisi (insan tespiti, 00:00-07:00) açılışa ekleniyor..." -ForegroundColor Cyan
$guardScript = Join-Path $scriptDir "start_cam_guard.ps1"
$gAction = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$guardScript`"" -WorkingDirectory $scriptDir
$gTrigger = New-ScheduledTaskTrigger -AtLogOn
$gSettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 365) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName "ModaSuite-CamGuard" -Action $gAction -Trigger $gTrigger -Settings $gSettings -Force | Out-Null
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like "*cam-human-guard.mjs*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-ScheduledTask -TaskName "ModaSuite-CamGuard"

Write-Host "4/4 Bekçi (watchdog) kuruluyor..." -ForegroundColor Cyan
$watchdog = Join-Path $scriptDir "watchdog.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$watchdog`"" -WorkingDirectory $scriptDir
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Minutes 5)
$logon = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 4)
Register-ScheduledTask -TaskName "ModaSuite-Watchdog" -Action $action -Trigger @($trigger, $logon) -Settings $settings -Force | Out-Null

# Uyku / hazırda bekletme kapalı (servisler gece durmasın)
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Write-Host ""
Write-Host "✅ Kuruldu. Görevler:" -ForegroundColor Green
Get-ScheduledTask -TaskName "ModaSuite*" | Format-Table TaskName, State -AutoSize
Write-Host "ÖNEMLİ: Görevler Windows oturumu açılınca başlar. PC yeniden başlayınca şifresiz açılsın diye" -ForegroundColor Yellow
Write-Host "otomatik oturum açmayı SİZ ayarlayın: Win+R -> netplwiz -> kutucuğu kaldırın -> şifrenizi girin." -ForegroundColor Yellow
