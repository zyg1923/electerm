# PowerShell: starts Vite+Electron detached, returns to prompt (no extra CMD).
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
node build/restart.js
exit $LASTEXITCODE
