$ErrorActionPreference = "Continue"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$tunnelScript = Join-Path $scriptDir "setup_permanent_cam_tunnel.ps1"
$taskName = "ModaSuiteCameraBridge"

# Eski gorevi ve takili kalmis surecleri temizle (hata verirse devam et)
Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*setup_permanent_cam_tunnel.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Stop-Process -Name "cloudflared" -Force -ErrorAction SilentlyContinue
Stop-Process -Name "go2rtc" -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*cam-auth-proxy.mjs*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

$ErrorActionPreference = "Stop"

$action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$(Join-Path $scriptDir 'run-hidden.vbs')`" `"$tunnelScript`"" -WorkingDirectory $scriptDir
$trigger = New-ScheduledTaskTrigger -AtLogOn
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 365) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Start-Sleep -Seconds 4
Write-Host "✅ Kalici kamera tuneli ($taskName) arka planda baslatildi ve Windows acilisina eklendi!" -ForegroundColor Green
netstat -ano | findstr ":1984 :1985"
