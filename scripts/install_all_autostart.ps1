# Kadıköy Moda Suite — Otel PC'si: tüm servisleri Windows açılışına ekler + 5 dakikalık bekçi (watchdog).
# Bir kez, otel PC'sinde, YÖNETİCİ PowerShell ile çalıştırın:
#   powershell -ExecutionPolicy Bypass -File scripts\install_all_autostart.ps1
# Kurulanlar:
#   ModaSuite-WhatsApp-Bot      -> WhatsApp botu (OTA senkron 3 dk, raporlar, misafir mesajları)
#   ModaSuiteCameraBridge       -> go2rtc + güvenlik kapısı + cam.modasuitehotel.com tüneli
#   ModaSuite-Watchdog          -> 5 dakikada bir kontrol; kapanan servisi yeniden başlatır
$ErrorActionPreference = "Continue"
$scriptDir = $PSScriptRoot

Write-Host "1/3 WhatsApp botu açılışa ekleniyor..." -ForegroundColor Cyan
& (Join-Path $scriptDir "install_whatsapp_autostart.ps1")

Write-Host "2/3 Kamera köprüsü açılışa ekleniyor..." -ForegroundColor Cyan
& (Join-Path $scriptDir "install_camera_autostart.ps1")

Write-Host "3/3 Bekçi (watchdog) kuruluyor..." -ForegroundColor Cyan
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
