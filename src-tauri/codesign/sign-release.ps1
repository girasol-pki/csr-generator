# Firma el digest de un release con el certificado de firma-codigo.cer, que tiene que estar con su
# llave en el almacén de Windows del usuario, y lanza release-store-publish.yml.
# Se corre desde la raíz del repo cuando "Preparar release para la Microsoft Store" terminó bien.
#
# La llave no sale del almacén: de GitHub baja solo el digest y a GitHub sube solo la firma.
#
# Uso: ./src-tauri/codesign/sign-release.ps1 -Tag vX.Y.Z
param(
    [Parameter(Mandatory = $true)][ValidatePattern('^v\d+\.\d+\.\d+$')][string]$Tag
)

$ErrorActionPreference = "Stop"

function Invoke-Gh {
    $output = gh @args
    if ($LASTEXITCODE -ne 0) { throw "gh $($args -join ' ') falló ($LASTEXITCODE)." }
    $output
}

$expected = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Join-Path $PSScriptRoot "firma-codigo.cer"))
$certificate = Get-Item "Cert:\CurrentUser\My\$($expected.Thumbprint)" -ErrorAction SilentlyContinue
if (-not $certificate -or -not $certificate.HasPrivateKey) {
    throw "El certificado $($expected.Thumbprint) no está con su llave en Cert:\CurrentUser\My."
}

$repo = Invoke-Gh repo view --json nameWithOwner --jq .nameWithOwner
$tagSha = Invoke-Gh api "repos/$repo/commits/$Tag" --jq .sha
$runs = Invoke-Gh api "repos/$repo/actions/workflows/release-store.yml/runs?branch=$Tag&event=push&status=success" |
    ConvertFrom-Json
$run = $runs.workflow_runs | Where-Object { $_.head_sha -eq $tagSha } | Sort-Object created_at -Descending | Select-Object -First 1
if (-not $run) { throw "No hay una ejecución exitosa de release-store.yml para $Tag ($tagSha)." }

$work = Join-Path ([IO.Path]::GetTempPath()) "firma-$Tag-$($run.id)"
if (Test-Path $work) { Remove-Item -Recurse -Force $work }
Invoke-Gh run download $run.id --repo $repo --name firma-pendiente --dir $work | Out-Null
$digest = [Convert]::FromBase64String((Get-Content (Join-Path $work "girasol-csr-generator.exe.dig") -Raw).Trim())
Remove-Item -Recurse -Force $work
if ($digest.Length -ne 32) { throw "El digest tiene $($digest.Length) bytes; se esperaba SHA-256 (32)." }

Write-Host "Repo:      $repo"
Write-Host "Tag:       $Tag ($tagSha)"
Write-Host "Ejecución: $($run.html_url)"
Write-Host "Digest:    $([Convert]::ToBase64String($digest))"
Write-Host "Firmará:   $($certificate.Subject)"
if ((Read-Host "¿Firmar y publicar? (s/N)").Trim() -notin @("s", "y")) { throw "Cancelado." }

$privateKey = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($certificate)
$signature = $privateKey.SignHash(
    $digest,
    [Security.Cryptography.HashAlgorithmName]::SHA256,
    [Security.Cryptography.RSASignaturePadding]::Pkcs1)

Invoke-Gh workflow run release-store-publish.yml --repo $repo --ref $Tag `
    -f "run_id=$($run.id)" -f "signature=$([Convert]::ToBase64String($signature))" | Out-Null
Write-Host "Firma enviada. Aprueba el deploy del environment microsoft-store en Actions."
