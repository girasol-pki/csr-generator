# Paso 2 de la firma diferida: inserta en el exe la firma del digest y le agrega el
# sello de tiempo. -Dir es la carpeta que dejó prepare-signature.ps1.
#
# Uso: ./src-tauri/codesign/apply-signature.ps1 -Dir out/firma -SignatureBase64 <firma>
param(
    [Parameter(Mandatory = $true)][string]$Dir,
    [Parameter(Mandatory = $true)][string]$SignatureBase64,
    [string]$Cert = (Join-Path $PSScriptRoot "firma-codigo.cer")
)

$ErrorActionPreference = "Stop"

$exe = Join-Path (Resolve-Path $Dir).Path "girasol-csr-generator.exe"
foreach ($required in @($exe, "$exe.dig", "$exe.p7u", $Cert)) {
    if (-not (Test-Path $required)) { throw "Falta $required." }
}

$certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Resolve-Path $Cert).Path)
$digest = [Convert]::FromBase64String((Get-Content "$exe.dig" -Raw).Trim())
$signature = try { [Convert]::FromBase64String($SignatureBase64.Trim()) } catch { throw "La firma no es base64 válido." }

# signtool /di inserta cualquier cosa sin quejarse (con una firma corrupta sale 0), así que se
# comprueba antes contra la llave pública del certificado.
$publicKey = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPublicKey($certificate)
if (-not $publicKey) { throw "El certificado $Cert no tiene llave RSA." }
$isValid = $publicKey.VerifyHash(
    $digest,
    $signature,
    [Security.Cryptography.HashAlgorithmName]::SHA256,
    [Security.Cryptography.RSASignaturePadding]::Pkcs1)
if (-not $isValid) { throw "La firma no corresponde al digest con la llave de $Cert." }

[IO.File]::WriteAllText("$exe.dig.signed", [Convert]::ToBase64String($signature))

$signtool = & (Join-Path $PSScriptRoot "find-signtool.ps1")
& $signtool sign /di (Split-Path $exe) $exe
if ($LASTEXITCODE -ne 0) { throw "signtool /di falló ($LASTEXITCODE)" }
& $signtool timestamp /tr http://timestamp.sectigo.com /td sha256 $exe
if ($LASTEXITCODE -ne 0) { throw "signtool timestamp falló ($LASTEXITCODE)" }

# Valid o UnknownError: el segundo es lo esperado donde la raíz de la CA interna no es de
# confianza. NotSigned o HashMismatch indican una firma rota.
$result = Get-AuthenticodeSignature $exe
if ($result.Status -notin @("Valid", "UnknownError")) { throw "Firma inválida en el exe: $($result.Status)." }
if ($result.SignerCertificate.Thumbprint -ne $certificate.Thumbprint) {
    throw "El exe quedó firmado por $($result.SignerCertificate.Thumbprint), no por $($certificate.Thumbprint)."
}
if (-not $result.TimeStamperCertificate) { throw "El exe no tiene sello de tiempo." }

Write-Output "Firmado por $($certificate.Subject) con sello de $($result.TimeStamperCertificate.Subject)."
