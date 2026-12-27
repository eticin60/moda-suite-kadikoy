$ErrorActionPreference = "Stop"
$TaskName = "ModaSuite-WhatsApp-Bot"
$ScriptPath = Join-Path $PSScriptRoot "start_whatsapp_bot.ps1"
$Action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$(Join-Path $PSScriptRoot 'run-hidden.vbs')`" `"$ScriptPath`""
$Trigger = New-ScheduledTaskTrigger -AtLogOn
$Settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $TaskName -Action $Action -Trigger $Trigger -Settings $Settings -Force | Out-Null
Write-Host "✅ Windows başlangıcına eklendi: $TaskName" -ForegroundColor Green
