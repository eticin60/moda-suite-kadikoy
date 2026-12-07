# Moda Suite Hotel — Tek Seferlik Kalıcı Kamera Tüneli Kurulumu (https://cam.modasuitehotel.com)
$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfPath = Join-Path $scriptDir "cloudflared.exe"

if (-not (Test-Path $cfPath)) {
    Write-Host "cloudflared.exe indiriliyor..." -ForegroundColor Yellow
    Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cfPath -UseBasicParsing
}

Write-Host "`n[1/3] Tarayici acilacak -> Cloudflare hesabinizla girip 'modasuitehotel.com' secip 'Authorize' basin..." -ForegroundColor Cyan
& $cfPath tunnel login

Write-Host "`n[2/3] Kalici tunel 'modasuite-cam' ve 'cam.modasuitehotel.com' DNS olusturuluyor..." -ForegroundColor Cyan
& $cfPath tunnel create modasuite-cam 2>$null
& $cfPath tunnel route dns modasuite-cam cam.modasuitehotel.com

Write-Host "`n[3/3] 8 kamera + guvenlik kapisi (1985) + kalici tunel baslatiliyor (https://cam.modasuitehotel.com)..." -ForegroundColor Green
$startScript = Join-Path $scriptDir "start_camera_bridge.ps1"
$proxyScript = Join-Path $scriptDir "cam-auth-proxy.mjs"
Start-Process -FilePath "powershell" -ArgumentList "-ExecutionPolicy", "Bypass", "-File", "`"$startScript`"" -WindowStyle Hidden
Start-Process -FilePath "node" -ArgumentList "`"$proxyScript`"" -WindowStyle Hidden
Start-Sleep -Seconds 2
& $cfPath tunnel run --url http://127.0.0.1:1985 modasuite-cam
