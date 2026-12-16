param(
    [switch]$WithTunnel,
    [string]$NvrUser = "",
    [string]$NvrPass = ""
)

$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent $scriptDir
$templatePath = Join-Path $scriptDir "go2rtc.yaml"
$localConfigPath = Join-Path $scriptDir "go2rtc.local.yaml"
$exePath = Join-Path $scriptDir "go2rtc.exe"

# .env.local dosyasından NVR_USER ve NVR_PASS oku
$envPath = Join-Path $rootDir ".env.local"
if (Test-Path $envPath) {
    foreach ($line in Get-Content $envPath) {
        if ($line -match '^\s*NVR_USER\s*=\s*(.+)$' -and -not $NvrUser) { $NvrUser = $Matches[1].Trim().Trim('"').Trim("'") }
        if ($line -match '^\s*NVR_PASS\s*=\s*(.+)$' -and -not $NvrPass) { $NvrPass = $Matches[1].Trim().Trim('"').Trim("'") }
    }
}

if (-not $NvrUser -or -not $NvrPass) {
    Write-Error "NVR_USER veya NVR_PASS eksik! .env.local icine ekleyin veya -NvrUser / -NvrPass parametresi verin."
    exit 1
}

$encodedUser = [System.Uri]::EscapeDataString($NvrUser)
$encodedPass = [System.Uri]::EscapeDataString($NvrPass)
$yamlContent = (Get-Content $templatePath -Raw) -replace 'NVR_USER', $encodedUser -replace 'NVR_PASS', $encodedPass

# ffmpeg: go2rtc'nin /api/frame.jpeg (anlik kare, Gece Bekcisi insan tespiti) icin ZORUNLU.
# Yoksa her kare istegi "HTTP 500 exec: ffmpeg not found" doner.
function Find-Ffmpeg {
    $c = Get-Command ffmpeg -ErrorAction SilentlyContinue
    if ($c) { return $c.Source }
    $candidates = @(
        (Join-Path $scriptDir "ffmpeg.exe"),
        (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\ffmpeg.exe"),
        "C:\ffmpeg\bin\ffmpeg.exe",
        "C:\Program Files\ffmpeg\bin\ffmpeg.exe"
    )
    foreach ($p in $candidates) { if (Test-Path $p) { return $p } }
    $pkg = Get-ChildItem (Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Packages") -Filter ffmpeg.exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($pkg) { return $pkg.FullName }
    return $null
}
$ffmpegPath = Find-Ffmpeg
if (-not $ffmpegPath) {
    # Kurulum go2rtc'yi BEKLETMEZ (kameralar hemen acilir); kurulum bitince bir sonraki yeniden baslatmada kullanilir.
    $wg = Get-Command winget -ErrorAction SilentlyContinue
    if ($wg) {
        Write-Host "ffmpeg yok -> arka planda winget ile kuruluyor (Gyan.FFmpeg)..." -ForegroundColor Yellow
        Start-Process -FilePath $wg.Source -ArgumentList "install","--id","Gyan.FFmpeg","-e","--silent","--accept-source-agreements","--accept-package-agreements" -WindowStyle Hidden
    } else {
        Write-Host "winget yok; ffmpeg.exe'yi scripts klasorune koyun." -ForegroundColor Red
    }
}
if ($ffmpegPath) {
    Write-Host "ffmpeg: $ffmpegPath" -ForegroundColor Green
    $env:PATH = (Split-Path -Parent $ffmpegPath) + ";" + $env:PATH
    $yamlContent = $yamlContent.TrimEnd() + "`r`n`r`nffmpeg:`r`n  bin: `"" + ($ffmpegPath -replace '\\', '/') + "`"`r`n"
} else {
    Write-Host "UYARI: ffmpeg yok -> anlik kare / Gece Bekcisi calismaz (HTTP 500)." -ForegroundColor Red
}

Set-Content -Path $localConfigPath -Value $yamlContent -Encoding UTF8

$altExePath = Join-Path $scriptDir "go2rtc_windows_amd64.exe"
if (-not (Test-Path $exePath) -and (Test-Path $altExePath)) {
    Move-Item -Path $altExePath -Destination $exePath -Force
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
        if (-not (Test-Path $exePath) -and (Test-Path $altExePath)) {
            Move-Item -Path $altExePath -Destination $exePath -Force
        }
    }
}

Write-Host "go2rtc 8-kanal kamera koprusu baslatiliyor (http://127.0.0.1:1984)..." -ForegroundColor Green
if ($WithTunnel) {
    Start-Process -FilePath $exePath -ArgumentList "-config", "`"$localConfigPath`"" -WindowStyle Hidden
    $proxyScript = Join-Path $scriptDir "cam-auth-proxy.mjs"
    if (Test-Path $proxyScript) {
        Start-Process -FilePath "node" -ArgumentList "`"$proxyScript`"" -WindowStyle Hidden
    }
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
    Write-Host "Mobil veri / dis ag tuneli aciliyor (guvenlik kapisi 1985 -> go2rtc 1984):" -ForegroundColor Cyan
    & $cfPath tunnel --url http://127.0.0.1:1985
} else {
    & $exePath -config $localConfigPath
}
