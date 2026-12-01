<#
  Inicia la DEMO temporal de REINITIUM por Cloudflare Tunnel (quick tunnel, sin cuenta ni dominio).

    powershell -ExecutionPolicy Bypass -File scripts\demo\start-demo.ps1 [-Rebuild] [-ResetData]

  -Rebuild    recompila el frontend (hacerlo después de cambiar el código del frontend).
  -ResetData  borra y recrea SÓLO la base reinitium_demo con datos ficticios.

  No toca el entorno de desarrollo (5180 / 8010 / base reinitium). Usa:
    gateway 127.0.0.1:8090  ·  API demo 127.0.0.1:8020  ·  base reinitium_demo en 5433 (nunca expuesta)
#>
param([switch]$Rebuild, [switch]$ResetData)
$ErrorActionPreference = 'Stop'

$Root     = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$Backend  = Join-Path $Root 'backend'
$Frontend = Join-Path $Root 'frontend'
$Python   = Join-Path $Backend '.venv\Scripts\python.exe'
$State    = Join-Path $env:LOCALAPPDATA 'REINITIUM-demo'
$Logs     = Join-Path $State 'logs'
$RunFile  = Join-Path $State 'run.json'
New-Item -ItemType Directory -Force $Logs | Out-Null

if (Test-Path $RunFile) {
  Write-Host 'La demo ya parece estar iniciada. Ejecutá primero stop-demo.ps1.' -ForegroundColor Yellow
  exit 1
}
$cloudflared = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cloudflared) { throw 'No se encontró cloudflared en el PATH.' }

# 1) Base de demostración y credenciales (idempotente).
$setupArgs = @((Join-Path $PSScriptRoot 'setup_demo.py'))
if ($ResetData) { $setupArgs += '--reset' }
& $Python @setupArgs
if ($LASTEXITCODE -ne 0) { throw 'Falló la preparación de la base de demostración.' }
$secrets = Get-Content (Join-Path $State 'secrets.json') -Raw | ConvertFrom-Json

# 2) Build del frontend (fuera del repositorio; el gateway sólo sirve este directorio).
$Web = Join-Path $State 'web'
if ($Rebuild -or -not (Test-Path (Join-Path $Web 'index.html'))) {
  Push-Location $Frontend
  try {
    & (Join-Path $Frontend 'node_modules\.bin\vite.cmd') build --outDir $Web --emptyOutDir --logLevel warn
    if ($LASTEXITCODE -ne 0) { throw 'Falló el build del frontend.' }
  } finally { Pop-Location }
  Get-ChildItem $Web -Recurse -Include *.md, *.map | Remove-Item -Force
}

# 3) Túnel: URL pública HTTPS aleatoria de trycloudflare.com.
$tunnelLog = Join-Path $Logs 'cloudflared.log'
Remove-Item $tunnelLog -ErrorAction SilentlyContinue
$tunnel = Start-Process $cloudflared -ArgumentList 'tunnel', '--no-autoupdate', '--url', 'http://127.0.0.1:8090' `
  -RedirectStandardError $tunnelLog -RedirectStandardOutput (Join-Path $Logs 'cloudflared.out.log') `
  -WindowStyle Hidden -PassThru
$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Path $tunnelLog) {
    $m = Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value }
  }
}
if (-not $url) { & taskkill.exe /PID $tunnel.Id /T /F *> $null; throw "cloudflared no informó la URL. Ver $tunnelLog" }

# 4) API de demostración en modo producción (cookies Secure, sin docs, CORS sólo para la URL del túnel).
$envBackup = @{}
$demoEnv = @{
  APP_ENV             = 'production'
  DATABASE_URL        = $secrets.database_url
  TOKEN_PEPPER        = $secrets.token_pepper
  COOKIE_SECURE       = 'true'
  PUBLIC_BASE_URL     = $url
  CORS_ORIGINS        = $url
  TRUST_PROXY_HEADERS = 'true'
  RATE_LIMIT_ENABLED  = 'true'
  DOCS_ENABLED        = 'false'
  MEDIA_DIR           = (Join-Path $State 'media')
  LOG_LEVEL           = 'WARNING'
  DEMO_STATE_DIR      = $State
}
foreach ($k in $demoEnv.Keys) { $envBackup[$k] = [Environment]::GetEnvironmentVariable($k); [Environment]::SetEnvironmentVariable($k, $demoEnv[$k]) }
try {
  $api = Start-Process $Python -WorkingDirectory $Backend -WindowStyle Hidden -PassThru `
    -ArgumentList '-m', 'uvicorn', 'app.main:app_factory', '--factory', '--host', '127.0.0.1', '--port', '8020', '--no-access-log' `
    -RedirectStandardError (Join-Path $Logs 'api.log') -RedirectStandardOutput (Join-Path $Logs 'api.out.log')
  $gw = Start-Process $Python -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru `
    -ArgumentList '-m', 'uvicorn', 'gateway:app', '--host', '127.0.0.1', '--port', '8090', '--no-access-log' `
    -RedirectStandardError (Join-Path $Logs 'gateway.log') -RedirectStandardOutput (Join-Path $Logs 'gateway.out.log')
} finally {
  foreach ($k in $envBackup.Keys) { [Environment]::SetEnvironmentVariable($k, $envBackup[$k]) }
}

@{ url = $url; pids = @($tunnel.Id, $api.Id, $gw.Id); started = (Get-Date).ToString('s') } |
  ConvertTo-Json | Set-Content -Encoding utf8 $RunFile

# 5) Espera a que la API responda.
$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
  Start-Sleep -Seconds 1
  try { $ok = (Invoke-WebRequest 'http://127.0.0.1:8020/api/health' -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch {}
}
if (-not $ok) { Write-Host "La API de demostración no respondió. Ver $Logs\api.log" -ForegroundColor Red }

Write-Host ''
Write-Host '  Demo de REINITIUM iniciada' -ForegroundColor Green
Write-Host "  Página pública : $url/"
Write-Host "  Panel admin    : $url/admin"
Write-Host "  Acceso al sitio: usuario '$($secrets.gate_user)'  contraseña '$($secrets.gate_password)'"
Write-Host "  Panel          : $($secrets.admin_email)  /  $($secrets.admin_password)"
Write-Host "  Detener        : powershell -ExecutionPolicy Bypass -File scripts\demo\stop-demo.ps1"
Write-Host ''
