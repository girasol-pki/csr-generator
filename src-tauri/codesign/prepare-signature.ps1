# Paso 1 de la firma diferida: calcula el digest Authenticode del exe sin la llave privada.
# Deja en -OutDir el exe preparado, el .dig (lo único que se firma con la llave) y el .p7u.
# signtool modifica el exe al preparar la firma: el paso 2 tiene que usar esta copia, no el original.
#
# Uso: ./src-tauri/codesign/prepare-signature.ps1 -Exe src-tauri/target/release/girasol-csr-generator.exe -OutDir out/firma
param(
    [Parameter(Mandatory = $true)][string]$Exe,
    [Parameter(Mandatory = $true)][string]$OutDir,
    [string]$Cert = (Join-Path $PSScriptRoot "firma-codigo.cer")
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $Exe)) { throw "No existe $Exe." }
if (-not (Test-Path $Cert)) { throw "No existe el certificado de firma $Cert." }

$signtool = & (Join-Path $PSScriptRoot "find-signtool.ps1")

New-Item -ItemType Directory -Force $OutDir | Out-Null
$prepared = Join-Path (Resolve-Path $OutDir).Path "girasol-csr-generator.exe"
Copy-Item $Exe $prepared -Force

& $signtool sign /dg (Split-Path $prepared) /fd sha256 /f $Cert $prepared
if ($LASTEXITCODE -ne 0) { throw "signtool /dg falló ($LASTEXITCODE)" }

$digest = [Convert]::FromBase64String((Get-Content "$prepared.dig" -Raw).Trim())
if ($digest.Length -ne 32) { throw "El digest tiene $($digest.Length) bytes; se esperaba SHA-256 (32)." }

Write-Output "Digest SHA-256: $([Convert]::ToBase64String($digest))"
