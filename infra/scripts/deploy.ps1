# Empaqueta builds existentes; no compila ni copia secretos.
param([string]$FrontendPath = (Join-Path $PSScriptRoot '../../../tiquetera-app'))
$ErrorActionPreference = 'Stop'
$backendRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$frontendRoot = (Resolve-Path -LiteralPath $FrontendPath).Path
foreach ($required in @((Join-Path $backendRoot 'dist'), (Join-Path $frontendRoot 'www/index.html'))) {
    if (!(Test-Path -LiteralPath $required)) { throw "Build requerido: $required" }
}
# Carpeta nueva por ejecución: nunca elimina un despliegue anterior.
$deploymentDir = Join-Path $backendRoot ('deployment-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $deploymentDir | Out-Null
$backendTarget = New-Item -ItemType Directory -Path (Join-Path $deploymentDir 'backend')
Copy-Item -LiteralPath (Join-Path $backendRoot 'dist') -Destination $backendTarget.FullName -Recurse
foreach ($file in @('package.json', 'package-lock.json', '.env.example')) {
    Copy-Item -LiteralPath (Join-Path $backendRoot $file) -Destination $backendTarget.FullName
}
Copy-Item -LiteralPath (Join-Path $frontendRoot 'www') -Destination (Join-Path $deploymentDir 'frontend') -Recurse
Copy-Item -LiteralPath (Join-Path $backendRoot 'infra/nginx') -Destination $deploymentDir -Recurse
Copy-Item -LiteralPath (Join-Path $backendRoot 'infra/scripts') -Destination $deploymentDir -Recurse
Copy-Item -LiteralPath (Join-Path $backendRoot 'docs/deployment.md') -Destination $deploymentDir
$archive = $deploymentDir + '.zip'
Compress-Archive -Path (Join-Path $deploymentDir '*') -DestinationPath $archive
Write-Host "Paquete creado: $archive. Configura .env, PostgreSQL, Nginx y PM2 en el servidor."
