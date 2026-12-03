$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$configPath = Join-Path $scriptDir "go2rtc.yaml"
$exePath = Join-Path $scriptDir "go2rtc.exe"

if (-not (Test-Path $configPath)) {
    Write-Error "Config not found: $configPath"
    exit 1
}

if (-not (Test-Path $exePath)) {
    $cmd = Get-Command go2rtc -ErrorAction SilentlyContinue
    if ($cmd) {
        $exePath = $cmd.Source
    } else {
        Write-Host "go2rtc.exe not found in $scriptDir. Downloading latest Windows x64 release..."
        $url = "https://github.com/AlexxIT/go2rtc/releases/latest/download/go2rtc_win64.zip"
        $zipPath = Join-Path $scriptDir "go2rtc_win64.zip"
        Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing
        Expand-Archive -Path $zipPath -DestinationPath $scriptDir -Force
        Remove-Item $zipPath -Force
    }
}

Write-Host "Starting go2rtc camera bridge on http://127.0.0.1:1984 ..."
& $exePath -config $configPath
