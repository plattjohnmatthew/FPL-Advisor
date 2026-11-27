param([switch]$Development)

$ErrorActionPreference = "Stop"

$projectPath = Split-Path -Parent $PSScriptRoot
$appPort = if ($Development) { 2001 } else { 3000 }
$appUrl = "http://localhost:$appPort"
$npmPath = "C:\Program Files\nodejs\npm.cmd"
$logDirectory = Join-Path $projectPath ".local-runtime"
New-Item -ItemType Directory -Path $logDirectory -Force | Out-Null
$stdoutLog = Join-Path $logDirectory "server-$appPort.log"
$stderrLog = Join-Path $logDirectory "server-$appPort-error.log"
$portInUse = Get-NetTCPConnection -LocalPort $appPort -State Listen -ErrorAction SilentlyContinue

if (-not $portInUse) {
  $staleLock = Join-Path $projectPath ".next\dev\lock"
  if (Test-Path -LiteralPath $staleLock) {
    Remove-Item -LiteralPath $staleLock -Force
  }

  if (-not (Test-Path -LiteralPath $npmPath)) {
    Add-Type -AssemblyName PresentationFramework
    [System.Windows.MessageBox]::Show("Node.js could not be found at $npmPath.", "FPL Research could not start", "OK", "Error") | Out-Null
    exit 1
  }

  if (-not $Development -and -not (Test-Path -LiteralPath (Join-Path $projectPath '.next-private-check/BUILD_ID'))) {
    throw "Daily-use build is missing. Run npm run build:daily first."
  }
  $serverScript = if ($Development) { "dev:2001" } else { "start:daily" }
  Start-Process -FilePath $npmPath -ArgumentList "run", $serverScript -WorkingDirectory $projectPath -WindowStyle Hidden -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog

  $deadline = (Get-Date).AddSeconds(45)
  do {
    Start-Sleep -Milliseconds 500
    try {
      $response = Invoke-WebRequest -Uri $appUrl -UseBasicParsing -TimeoutSec 2
      $ready = $response.StatusCode -ge 200 -and $response.StatusCode -lt 500
    } catch {
      $ready = $false
    }
  } while (-not $ready -and (Get-Date) -lt $deadline)

  if (-not $ready) {
    Add-Type -AssemblyName PresentationFramework
    $details = if (Test-Path -LiteralPath $stderrLog) { (Get-Content -LiteralPath $stderrLog -Tail 8) -join "`n" } else { "No startup log was produced." }
    [System.Windows.MessageBox]::Show("The app did not start.`n`n$details`n`nLog: $stderrLog", "FPL Research could not start", "OK", "Error") | Out-Null
    exit 1
  }
}

Start-Process $appUrl
