# Moda Suite Hotel — Kalıcı Kamera Tüneli Kurulumu & Başlatıcı (https://cam.modasuitehotel.com)
$ErrorActionPreference = "Continue"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$cfPath = Join-Path $scriptDir "cloudflared.exe"
$cfDir = Join-Path $env:USERPROFILE ".cloudflared"
$certPath = Join-Path $cfDir "cert.pem"

if (-not (Test-Path $cfPath)) {
    Write-Host "cloudflared.exe indiriliyor..." -ForegroundColor Yellow
    Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cfPath -UseBasicParsing
}

if (-not (Test-Path $certPath)) {
    Write-Host "`n[1/3] Tarayici acilacak -> Cloudflare hesabinizla girip 'modasuitehotel.com' secip 'Authorize' basin..." -ForegroundColor Cyan
    & $cfPath tunnel login
} else {
    Write-Host "`n[1/3] Cloudflare sertifikasi zaten mevcut, geciliyor..." -ForegroundColor DarkGray
}

$hasTunnelJson = (Test-Path $cfDir) -and ((Get-ChildItem $cfDir -Filter "*.json" -ErrorAction SilentlyContinue).Count -gt 0)
if (-not $hasTunnelJson) {
    Write-Host "`n[2/3] Kalici tunel 'modasuite-cam' ve 'cam.modasuitehotel.com' DNS olusturuluyor..." -ForegroundColor Cyan
    & $cfPath tunnel create modasuite-cam
    & $cfPath tunnel route dns modasuite-cam cam.modasuitehotel.com
} else {
    Write-Host "`n[2/3] Kalici tunel 'modasuite-cam' zaten hazir, geciliyor..." -ForegroundColor DarkGray
}

Write-Host "`n[3/3] 8 kamera + guvenlik kapisi (1985) + kalici tunel baslatiliyor (https://cam.modasuitehotel.com)..." -ForegroundColor Green
$startScript = Join-Path $scriptDir "start_camera_bridge.ps1"
$proxyScript = Join-Path $scriptDir "cam-auth-proxy.mjs"
$proxyErrLog = Join-Path $scriptDir "cam-auth-proxy.err.log"

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$nodeExe = if ($nodeCmd) { $nodeCmd.Source } elseif (Test-Path "C:\Program Files\nodejs\node.exe") { "C:\Program Files\nodejs\node.exe" } else { "node" }

Stop-Process -Name "go2rtc" -Force -ErrorAction SilentlyContinue
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like "*cam-auth-proxy.mjs*" } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$startScript`"" -WindowStyle Hidden
Start-Process -FilePath $nodeExe -ArgumentList "`"$proxyScript`"" -RedirectStandardError $proxyErrLog -WindowStyle Hidden
Start-Sleep -Seconds 2
# Gizli pencerede hata gorunmez: tunel kaydi dosyaya da yazilir (her baslatmada sifirlanir).
$cfLog = Join-Path $scriptDir "cloudflared.log"
Remove-Item $cfLog -Force -ErrorAction SilentlyContinue
& $cfPath tunnel --logfile $cfLog run --url http://127.0.0.1:1985 modasuite-cam
