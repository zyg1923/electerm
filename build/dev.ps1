$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
node build/dev.js
exit $LASTEXITCODE
