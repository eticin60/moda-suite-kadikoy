# Otel PC'si: Moda Suite zamanlanmis gorevleri pencere acmadan calissin (run-hidden.vbs uzerinden).
# start_whatsapp_bot.ps1 her aciliste cagirir; zaten gizliyse hicbir sey yapmaz.
$vbs = Join-Path $PSScriptRoot "run-hidden.vbs"
foreach ($name in "ModaSuite-Watchdog", "ModaSuite-WhatsApp-Bot", "ModaSuiteCameraBridge", "ModaSuite-CamGuard") {
  $task = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
  if (-not $task) { continue }
  $old = $task.Actions[0]
  if ($old.Execute -notmatch 'powershell' -or $old.Arguments -notmatch '-File\s+"?([^"]+\.ps1)"?') { continue }
  $file = $Matches[1]
  try {
    $action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbs`" `"$file`"" -WorkingDirectory $PSScriptRoot
    Set-ScheduledTask -TaskName $name -Action $action -ErrorAction Stop | Out-Null
    Write-Host "Pencere gizlendi: $name" -ForegroundColor Green
  } catch {
    Write-Host "$name gizlenemedi. YONETICI PowerShell acip su komutu bir kez calistirin:" -ForegroundColor Yellow
    Write-Host "powershell -ExecutionPolicy Bypass -File `"$PSCommandPath`"" -ForegroundColor Yellow
  }
}
