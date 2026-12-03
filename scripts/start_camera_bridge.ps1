param(
    [switch]$WithTunnel
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$configPath = Join-Path $scriptDir "go2rtc.yaml"
$exePath = Join-Path $scriptDir "go2rtc.exe"

if (-not (Test-Path $configPath)) {
    Write-Error "Config bulunamadi: $configPath"
    exit 1
}

if (-not (Test-Path $exePath)) {
    $cmd = Get-Command go2rtc -ErrorAction SilentlyContinue
    if ($cmd) {
        $exePath = $cmd.Source
    } else {
        Write-Host "go2rtc.exe indiriliyor..."
        $url = "https://github.com/AlexxIT/go2rtc/releases/latest/download/go2rtc_win64.zip"
        $zipPath = Join-Path $scriptDir "go2rtc_win64.zip"
        Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing
        Expand-Archive -Path $zipPath -DestinationPath $scriptDir -Force
        Remove-Item $zipPath -Force
    }
}

Write-Host "go2rtc kamera koprusu baslatiliyor (http://127.0.0.1:1984)..."
if ($WithTunnel) {
    Start-Process -FilePath $exePath -ArgumentList "-config", "`"$configPath`"" -WindowStyle Hidden
    $cfPath = Join-Path $scriptDir "cloudflared.exe"
    if (-not (Test-Path $cfPath)) {
        $cfCmd = Get-Command cloudflared -ErrorAction SilentlyContinue
        if ($cfCmd) {
            $cfPath = $cfCmd.Source
        } else {
            Write-Host "cloudflared.exe indiriliyor (mobil veriden izleme icin 0 TL tunel)..."
            Invoke-WebRequest -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe" -OutFile $cfPath -UseBasicParsing
        }
    }
    Write-Host "Mobil veri / dis ag tuneli aciliyor..."
    & $cfPath tunnel --url http://127.0.0.1:1984
} else {
    & $exePath -config $configPath
}
