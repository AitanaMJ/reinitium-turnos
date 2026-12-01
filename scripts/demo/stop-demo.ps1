<#
  Detiene la demo temporal: cierra el túnel (la URL deja de existir), el gateway y la API de demostración.
  No toca el entorno de desarrollo ni borra la base reinitium_demo.

    powershell -ExecutionPolicy Bypass -File scripts\demo\stop-demo.ps1
#>
$State   = Join-Path $env:LOCALAPPDATA 'REINITIUM-demo'
$RunFile = Join-Path $State 'run.json'
if (-not (Test-Path $RunFile)) { Write-Host 'La demo no está iniciada.'; exit 0 }
$run = Get-Content $RunFile -Raw | ConvertFrom-Json
foreach ($procId in $run.pids) {
  # /T: también los procesos hijos (el python.exe del venv lanza el intérprete real como hijo).
  & taskkill.exe /PID $procId /T /F *> $null
  if ($LASTEXITCODE -eq 0) { Write-Host "Proceso $procId detenido." } else { Write-Host "Proceso $procId ya no estaba activo." }
}
Remove-Item $RunFile -Force
Write-Host "Demo detenida. La URL $($run.url) ya no es accesible." -ForegroundColor Green
