param(
  [switch]$Redis,
  [switch]$Postgres,
  [switch]$NoDetach,
  [int]$Port = 8000
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$repoRoot = Split-Path -Parent $scriptDir
Set-Location $repoRoot

function Require-Command {
  param([string]$Name)
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    throw "Required command not found: $Name"
  }
}

function Invoke-Docker {
  param(
    [string[]]$DockerArgs,
    [switch]$Quiet
  )
  if ($Quiet) {
    & docker @DockerArgs *> $null
  } else {
    & docker @DockerArgs
  }
  if ($LASTEXITCODE -ne 0) {
    throw ("docker " + ($DockerArgs -join " ") + " failed with exit code $LASTEXITCODE")
  }
}

Require-Command docker

Invoke-Docker -DockerArgs @("compose", "version") -Quiet
Invoke-Docker -DockerArgs @("info") -Quiet
$composeUpHelp = (& docker compose up --help) | Out-String
$supportsWait = $composeUpHelp -match "(^|\s)--wait(\s|$)"

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
  Write-Host "Created .env from .env.example"
}

if ($Port -lt 1 -or $Port -gt 65535) {
  throw "Invalid port: $Port. Use a value between 1 and 65535."
}

$portInUse = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($portInUse) {
  throw "Port $Port is already in use. Re-run with -Port <free_port>, e.g. -Port 8010."
}

$env:APP_PORT = "$Port"

if ($Redis -or $Postgres) {
  Write-Host "Note: -Redis/-Postgres are no longer needed; Redis and Postgres always start with the stack."
}

foreach ($secret in @("JWT_SECRET_KEY", "CACHE_SIGNING_KEY", "REDIS_PASSWORD", "POSTGRES_PASSWORD", "OPENTERMINALUI_ENV")) {
  if (-not (Select-String -Path ".env" -Pattern "^$secret=.+" -Quiet)) {
    throw "$secret is empty in .env. Run .\install.ps1 once to generate secrets, or set it yourself (openssl rand -hex 32; OPENTERMINALUI_ENV=production or development)."
  }
}

$args = @("compose")
$args += @("up", "--build")
if (-not $NoDetach) {
  $args += "-d"
  if ($supportsWait) { $args += "--wait" }
}

Write-Host ("Running: docker " + ($args -join " "))
Invoke-Docker -DockerArgs $args

Write-Host ""
Write-Host "Open http://127.0.0.1:$Port"
Write-Host "API docs (development mode only): http://127.0.0.1:$Port/docs"
