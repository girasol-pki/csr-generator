use std::{fs, path::Path, sync::Mutex};

use openssl::{
    asn1::{Asn1Time, Asn1TimeRef},
    error::ErrorStack,
    hash::MessageDigest,
    nid::Nid,
    pkcs12::Pkcs12,
    pkey::{Id, PKey, Private},
    x509::{X509NameRef, X509},
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::DialogExt;

use crate::generation_error::GenerationError;
use crate::key::public_key_sha256;
use crate::save_pem::SaveOutcome;

// Un certificado o una llave ocupan unos pocos KB: algo mayor no es lo que se espera.
const MAX_INPUT_BYTES: u64 = 1024 * 1024;
const MIN_PASSWORD_CHARS: usize = 10;
pub const PFX_INPUT_EVENT: &str = "pfx-input";

// Certificado, llave y PFX viven en Rust: el webview no recibe rutas ni la llave, y los comandos
// solo leen lo que la persona eligió en el diálogo o soltó sobre la ventana. La pantalla del PFX
// los descarta al abrirse y al cerrarse.
#[derive(Default)]
pub struct PfxInputs {
    certificate: Option<X509>,
    private_key: Option<PKey<Private>>,
    pfx: Option<Vec<u8>>,
}

pub type PfxState = Mutex<PfxInputs>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CertificateSummary {
    file_name: String,
    encoding: &'static str,
    common_name: Option<String>,
    organization: Option<String>,
    ruc: Option<String>,
    issuer: Option<String>,
    not_before: i64,
    not_after: i64,
    public_key_sha256: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivateKeySummary {
    file_name: String,
    encoding: &'static str,
    algorithm: String,
    public_key_sha256: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PfxInputKind {
    Certificate,
    PrivateKey,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DroppedInput {
    Certificate { summary: CertificateSummary },
    PrivateKey { summary: PrivateKeySummary },
    Error { target: Option<PfxInputKind>, message: String },
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PfxFormat {
    Compatible,
    Modern,
}

fn openssl_failure(message: &'static str) -> impl FnOnce(ErrorStack) -> GenerationError {
    move |_| GenerationError::general(message)
}

fn first_entry(name: &X509NameRef, nid: Nid) -> Option<String> {
    name.entries_by_nid(nid).find_map(|entry| entry.data().to_string().ok())
}

// El OU con el RUC es «RUC-<11 dígitos>» en agente automatizado y solo los dígitos en facturación.
fn ruc_of(name: &X509NameRef) -> Option<String> {
    name.entries_by_nid(Nid::ORGANIZATIONALUNITNAME).find_map(|entry| {
        let value = entry.data().to_string().ok()?;
        let digits = value.strip_prefix("RUC-").unwrap_or(&value);
        (digits.len() == 11 && digits.bytes().all(|byte| byte.is_ascii_digit())).then(|| digits.to_string())
    })
}

fn unix_seconds(time: &Asn1TimeRef) -> Result<i64, GenerationError> {
    let epoch = Asn1Time::from_unix(0).map_err(openssl_failure("No se pudo leer la vigencia del certificado"))?;
    let diff = epoch.diff(time).map_err(openssl_failure("No se pudo leer la vigencia del certificado"))?;
    Ok(i64::from(diff.days) * 86_400 + i64::from(diff.secs))
}

fn spki_sha256<T: openssl::pkey::HasPublic>(key: &PKey<T>) -> Result<String, GenerationError> {
    let der = key.public_key_to_der().map_err(openssl_failure("No se pudo leer la llave pública"))?;
    Ok(public_key_sha256(&der))
}

pub fn read_certificate(bytes: &[u8], file_name: String) -> Result<(X509, CertificateSummary), GenerationError> {
    let (certificate, encoding) = X509::from_pem(bytes)
        .map(|certificate| (certificate, "PEM"))
        .or_else(|_| X509::from_der(bytes).map(|certificate| (certificate, "DER")))
        .map_err(|_| {
            GenerationError::general("El archivo no es un certificado. Elige el .cer o .crt que te envió FirmEasy.")
        })?;
    let public_key = certificate.public_key().map_err(openssl_failure("No se pudo leer la llave del certificado"))?;

    let summary = CertificateSummary {
        file_name,
        encoding,
        common_name: first_entry(certificate.subject_name(), Nid::COMMONNAME),
        organization: first_entry(certificate.subject_name(), Nid::ORGANIZATIONNAME),
        ruc: ruc_of(certificate.subject_name()),
        issuer: first_entry(certificate.issuer_name(), Nid::ORGANIZATIONNAME)
            .or_else(|| first_entry(certificate.issuer_name(), Nid::COMMONNAME)),
        not_before: unix_seconds(certificate.not_before())?,
        not_after: unix_seconds(certificate.not_after())?,
        public_key_sha256: spki_sha256(&public_key)?,
    };
    Ok((certificate, summary))
}

pub fn read_private_key(
    bytes: &[u8],
    file_name: String,
) -> Result<(PKey<Private>, PrivateKeySummary), GenerationError> {
    if bytes.windows(b"ENCRYPTED".len()).any(|window| window == b"ENCRYPTED") {
        return Err(GenerationError::general(
            "La llave está protegida con contraseña. Usa la llave sin cifrar que guardaste al generar el CSR.",
        ));
    }
    // Sin callback, OpenSSL pediría la contraseña de una llave cifrada por la consola.
    let (private_key, encoding) = PKey::private_key_from_pem_callback(bytes, |_| Ok(0))
        .map(|key| (key, "PEM"))
        .or_else(|_| PKey::private_key_from_der(bytes).map(|key| (key, "DER")))
        .map_err(|_| {
            GenerationError::general(
                "El archivo no es una llave privada. Elige el .key que guardaste al generar el CSR.",
            )
        })?;

    let algorithm = match private_key.id() {
        Id::RSA => format!("RSA {}", private_key.bits()),
        Id::EC => format!("EC {}", private_key.bits()),
        _ => format!("{} bits", private_key.bits()),
    };
    let summary = PrivateKeySummary { file_name, encoding, algorithm, public_key_sha256: spki_sha256(&private_key)? };
    Ok((private_key, summary))
}

pub fn build_pfx(
    certificate: &X509,
    private_key: &PKey<Private>,
    password: &str,
    format: PfxFormat,
) -> Result<Vec<u8>, GenerationError> {
    if password.chars().count() < MIN_PASSWORD_CHARS {
        return Err(GenerationError::general("La contraseña del PFX debe tener al menos 10 caracteres"));
    }
    let public_key = certificate.public_key().map_err(openssl_failure("No se pudo leer la llave del certificado"))?;
    if !public_key.public_eq(private_key) {
        return Err(GenerationError::general("La llave no corresponde al certificado"));
    }

    let mut builder = Pkcs12::builder();
    let name = first_entry(certificate.subject_name(), Nid::COMMONNAME).unwrap_or_else(|| "Certificado".to_string());
    builder.name(&name).pkey(private_key).cert(certificate);
    // Compatible: PBE con 3DES y MAC SHA-1, lo que leen Windows, Java y los firmadores. RC2-40, el
    // otro algoritmo clásico, necesita el proveedor legacy de OpenSSL y además es débil.
    match format {
        PfxFormat::Compatible => builder
            .key_algorithm(Nid::PBE_WITHSHA1AND3_KEY_TRIPLEDES_CBC)
            .cert_algorithm(Nid::PBE_WITHSHA1AND3_KEY_TRIPLEDES_CBC)
            .mac_md(MessageDigest::sha1()),
        PfxFormat::Modern => {
            builder.key_algorithm(Nid::AES_256_CBC).cert_algorithm(Nid::AES_256_CBC).mac_md(MessageDigest::sha256())
        }
    };

    let pkcs12 = builder.build2(password).map_err(openssl_failure("No se pudo crear el PFX"))?;
    pkcs12.to_der().map_err(openssl_failure("No se pudo crear el PFX"))
}

fn lock(state: &PfxState) -> Result<std::sync::MutexGuard<'_, PfxInputs>, GenerationError> {
    state
        .lock()
        .map_err(|_| GenerationError::general("No se pudo acceder a los archivos cargados. Reinicia la aplicación."))
}

fn read_input(path: &Path) -> Result<(Vec<u8>, String), GenerationError> {
    let size =
        fs::metadata(path).map_err(|e| GenerationError::general(format!("No se pudo leer el archivo: {e}")))?.len();
    if size > MAX_INPUT_BYTES {
        return Err(GenerationError::general("El archivo es demasiado grande para ser un certificado o una llave"));
    }
    let bytes = fs::read(path).map_err(|e| GenerationError::general(format!("No se pudo leer el archivo: {e}")))?;
    let file_name = path.file_name().map_or_else(String::new, |name| name.to_string_lossy().into_owned());
    Ok((bytes, file_name))
}

// Un archivo que no se pudo leer también reemplaza al anterior: la pantalla lo muestra con su error.
fn store_certificate(
    state: &PfxState,
    loaded: Result<(X509, CertificateSummary), GenerationError>,
) -> Result<CertificateSummary, GenerationError> {
    let mut inputs = lock(state)?;
    inputs.pfx = None;
    let (certificate, summary) = match loaded {
        Ok((certificate, summary)) => (Some(certificate), Ok(summary)),
        Err(error) => (None, Err(error)),
    };
    inputs.certificate = certificate;
    summary
}

fn store_private_key(
    state: &PfxState,
    loaded: Result<(PKey<Private>, PrivateKeySummary), GenerationError>,
) -> Result<PrivateKeySummary, GenerationError> {
    let mut inputs = lock(state)?;
    inputs.pfx = None;
    let (private_key, summary) = match loaded {
        Ok((private_key, summary)) => (Some(private_key), Ok(summary)),
        Err(error) => (None, Err(error)),
    };
    inputs.private_key = private_key;
    summary
}

fn load_certificate(state: &PfxState, path: &Path) -> Result<CertificateSummary, GenerationError> {
    store_certificate(state, read_input(path).and_then(|(bytes, file_name)| read_certificate(&bytes, file_name)))
}

fn load_private_key(state: &PfxState, path: &Path) -> Result<PrivateKeySummary, GenerationError> {
    store_private_key(state, read_input(path).and_then(|(bytes, file_name)| read_private_key(&bytes, file_name)))
}

fn pick_path(
    app: &AppHandle,
    title: &str,
    filter_name: &str,
    extensions: &[&str],
) -> Result<Option<std::path::PathBuf>, GenerationError> {
    let Some(selected) = app.dialog().file().set_title(title).add_filter(filter_name, extensions).blocking_pick_file()
    else {
        return Ok(None);
    };
    selected.into_path().map(Some).map_err(|e| GenerationError::general(format!("La ruta elegida no es válida: {e}")))
}

#[tauri::command(async)]
pub fn pick_pfx_certificate(
    app: AppHandle,
    state: State<'_, PfxState>,
) -> Result<Option<CertificateSummary>, GenerationError> {
    let Some(path) = pick_path(&app, "Elegir el certificado", "Certificado", &["cer", "crt", "pem", "der"])? else {
        return Ok(None);
    };
    load_certificate(&state, &path).map(Some)
}

#[tauri::command(async)]
pub fn pick_pfx_private_key(
    app: AppHandle,
    state: State<'_, PfxState>,
) -> Result<Option<PrivateKeySummary>, GenerationError> {
    let Some(path) = pick_path(&app, "Elegir la llave privada", "Llave privada", &["key", "pem"])? else {
        return Ok(None);
    };
    load_private_key(&state, &path).map(Some)
}

#[tauri::command]
pub fn remove_pfx_input(state: State<'_, PfxState>, kind: PfxInputKind) -> Result<(), GenerationError> {
    let mut inputs = lock(&state)?;
    match kind {
        PfxInputKind::Certificate => inputs.certificate = None,
        PfxInputKind::PrivateKey => inputs.private_key = None,
    }
    inputs.pfx = None;
    Ok(())
}

#[tauri::command]
pub fn reset_pfx_inputs(state: State<'_, PfxState>) -> Result<(), GenerationError> {
    *lock(&state)? = PfxInputs::default();
    Ok(())
}

#[tauri::command(async)]
pub fn create_pfx(state: State<'_, PfxState>, password: String, format: PfxFormat) -> Result<(), GenerationError> {
    let mut inputs = lock(&state)?;
    let (Some(certificate), Some(private_key)) = (&inputs.certificate, &inputs.private_key) else {
        return Err(GenerationError::general("Carga el certificado y la llave antes de crear el PFX"));
    };
    let pfx = build_pfx(certificate, private_key, &password, format)?;
    inputs.pfx = Some(pfx);
    Ok(())
}

// Igual que save_pem_file: la ruta la elige la persona en el diálogo, nunca llega del webview.
#[tauri::command(async)]
pub fn save_pfx(app: AppHandle, state: State<'_, PfxState>, file_name: String) -> Result<SaveOutcome, GenerationError> {
    let Some(pfx) = lock(&state)?.pfx.clone() else {
        return Err(GenerationError::general("Crea el PFX antes de guardarlo"));
    };
    let Some(selected) = app
        .dialog()
        .file()
        .set_title("Guardar el PFX")
        .set_file_name(file_name)
        .add_filter("Certificado con llave (PFX)", &["pfx", "p12"])
        .blocking_save_file()
    else {
        return Ok(SaveOutcome::Cancelled);
    };
    let path =
        selected.into_path().map_err(|e| GenerationError::general(format!("La ruta elegida no es válida: {e}")))?;
    fs::write(&path, pfx).map_err(|e| GenerationError::general(format!("No se pudo guardar el archivo: {e}")))?;
    Ok(SaveOutcome::Saved)
}

fn kind_by_extension(path: &Path) -> Option<PfxInputKind> {
    let extension = path.extension()?.to_str()?.to_ascii_lowercase();
    match extension.as_str() {
        "cer" | "crt" | "der" => Some(PfxInputKind::Certificate),
        "key" => Some(PfxInputKind::PrivateKey),
        _ => None,
    }
}

fn dropped_input(state: &PfxState, path: &Path) -> DroppedInput {
    let as_certificate = |summary| DroppedInput::Certificate { summary };
    let as_private_key = |summary| DroppedInput::PrivateKey { summary };
    let target = kind_by_extension(path);
    let dropped = match target {
        Some(PfxInputKind::Certificate) => load_certificate(state, path).map(as_certificate),
        Some(PfxInputKind::PrivateKey) => load_private_key(state, path).map(as_private_key),
        // Un .pem puede ser cualquiera de los dos: si no es ninguno, no reemplaza lo ya cargado.
        None => read_input(path).and_then(|(bytes, file_name)| {
            if let Ok(certificate) = read_certificate(&bytes, file_name.clone()) {
                store_certificate(state, Ok(certificate)).map(as_certificate)
            } else if let Ok(private_key) = read_private_key(&bytes, file_name) {
                store_private_key(state, Ok(private_key)).map(as_private_key)
            } else {
                Err(GenerationError::general("El archivo no es un certificado ni una llave privada"))
            }
        }),
    };
    dropped.unwrap_or_else(|error| DroppedInput::Error { target, message: error.message().to_string() })
}

pub fn handle_drop(app: &AppHandle, state: &PfxState, paths: &[std::path::PathBuf]) {
    for path in paths {
        // emit solo falla si la ventana ya se cerró: no queda nadie a quien avisar.
        let _ = app.emit(PFX_INPUT_EVENT, dropped_input(state, path));
    }
}

#[cfg(test)]
mod tests {
    use super::{build_pfx, dropped_input, read_certificate, read_private_key, DroppedInput, PfxFormat, PfxState};
    use std::{fs, path::PathBuf};

    use openssl::{
        asn1::Asn1Time,
        bn::BigNum,
        hash::MessageDigest,
        nid::Nid,
        pkcs12::Pkcs12,
        pkey::{PKey, Private},
        rsa::Rsa,
        symm::Cipher,
        x509::{X509NameBuilder, X509},
    };

    const PASSWORD: &str = "contraseña-segura";

    fn a_key() -> PKey<Private> {
        PKey::from_rsa(Rsa::generate(2048).expect("llave")).expect("pkey")
    }

    fn a_certificate_for(key: &PKey<Private>) -> X509 {
        let mut name = X509NameBuilder::new().expect("nombre");
        name.append_entry_by_nid(Nid::COMMONNAME, "Planillas - Mi Empresa S.A.C.").expect("CN");
        name.append_entry_by_nid(Nid::ORGANIZATIONALUNITNAME, "RUC-20123456786").expect("OU");
        name.append_entry_by_nid(Nid::ORGANIZATIONALUNITNAME, "Área-Contabilidad").expect("OU");
        name.append_entry_by_nid(Nid::ORGANIZATIONNAME, "Mi Empresa S.A.C.").expect("O");
        let name = name.build();

        let mut builder = X509::builder().expect("builder");
        builder.set_version(2).expect("versión");
        builder.set_serial_number(&BigNum::from_u32(1).expect("bn").to_asn1_integer().expect("serie")).expect("serie");
        builder.set_subject_name(&name).expect("sujeto");
        builder.set_issuer_name(&name).expect("emisor");
        builder.set_pubkey(key).expect("llave");
        builder.set_not_before(&Asn1Time::from_unix(1_765_065_600).expect("fecha")).expect("desde");
        builder.set_not_after(&Asn1Time::from_unix(1_796_601_600).expect("fecha")).expect("hasta");
        builder.sign(key, MessageDigest::sha256()).expect("firma");
        builder.build()
    }

    // Cada test usa su propia carpeta: cargo corre los tests en paralelo.
    fn a_dropped_file(test: &str, name: &str, contents: &[u8]) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("pfx-drop-{}-{test}", std::process::id()));
        fs::create_dir_all(&folder).expect("carpeta temporal");
        let path = folder.join(name);
        fs::write(&path, contents).expect("archivo temporal");
        path
    }

    fn loaded_state(key: &PKey<Private>) -> PfxState {
        let state = PfxState::default();
        {
            let mut inputs = state.lock().expect("estado");
            inputs.certificate = Some(a_certificate_for(key));
            inputs.private_key = Some(key.clone());
        }
        state
    }

    #[test]
    fn a_dropped_pem_can_be_the_private_key() {
        let key = a_key();
        let state = PfxState::default();
        let path = a_dropped_file("pem-key", "llave.pem", &key.private_key_to_pem_pkcs8().expect("PEM"));

        assert!(matches!(dropped_input(&state, &path), DroppedInput::PrivateKey { .. }));
        assert!(state.lock().expect("estado").private_key.is_some());
    }

    #[test]
    fn a_dropped_pem_that_is_neither_keeps_the_loaded_files() {
        let state = loaded_state(&a_key());
        let path = a_dropped_file("pem-neither", "notas.pem", b"no es PEM");

        let DroppedInput::Error { target: None, .. } = dropped_input(&state, &path) else {
            panic!("un .pem ilegible no apunta a ningún archivo");
        };
        let inputs = state.lock().expect("estado");
        assert!(inputs.certificate.is_some() && inputs.private_key.is_some());
    }

    #[test]
    fn a_dropped_key_that_cannot_be_read_replaces_the_loaded_one() {
        let state = loaded_state(&a_key());
        let path = a_dropped_file("bad-key", "llave.key", b"no es una llave");

        assert!(matches!(dropped_input(&state, &path), DroppedInput::Error { target: Some(_), .. }));
        let inputs = state.lock().expect("estado");
        assert!(inputs.private_key.is_none() && inputs.certificate.is_some());
    }

    #[test]
    fn reads_a_pem_certificate_with_its_subject_ruc_and_validity() {
        let key = a_key();
        let pem = a_certificate_for(&key).to_pem().expect("PEM");

        let (_, summary) = read_certificate(&pem, "mi-empresa.cer".to_string()).expect("certificado");

        assert_eq!(summary.encoding, "PEM");
        assert_eq!(summary.common_name.as_deref(), Some("Planillas - Mi Empresa S.A.C."));
        assert_eq!(summary.organization.as_deref(), Some("Mi Empresa S.A.C."));
        assert_eq!(summary.ruc.as_deref(), Some("20123456786"));
        assert_eq!(summary.not_before, 1_765_065_600);
        assert_eq!(summary.not_after, 1_796_601_600);
    }

    #[test]
    fn reads_a_der_certificate() {
        let der = a_certificate_for(&a_key()).to_der().expect("DER");

        let (_, summary) = read_certificate(&der, "mi-empresa.cer".to_string()).expect("certificado");

        assert_eq!(summary.encoding, "DER");
    }

    #[test]
    fn refuses_a_file_that_is_not_a_certificate() {
        assert!(read_certificate(b"hola", "nota.txt".to_string()).is_err());
    }

    #[test]
    fn the_certificate_and_its_key_have_the_same_fingerprint() {
        let key = a_key();
        let pem = a_certificate_for(&key).to_pem().expect("PEM");

        let (_, certificate) = read_certificate(&pem, "c.cer".to_string()).expect("certificado");
        let (_, private_key) =
            read_private_key(&key.private_key_to_pem_pkcs8().expect("PEM"), "k.key".to_string()).expect("llave");

        assert_eq!(certificate.public_key_sha256, private_key.public_key_sha256);
        assert_eq!(private_key.algorithm, "RSA 2048");
    }

    #[test]
    fn reads_a_pkcs1_key() {
        let pem = a_key().rsa().expect("RSA").private_key_to_pem().expect("PKCS#1");

        assert!(read_private_key(&pem, "k.key".to_string()).is_ok());
    }

    #[test]
    fn refuses_an_encrypted_key_without_asking_for_its_password() {
        let pem = a_key().private_key_to_pem_pkcs8_passphrase(Cipher::aes_256_cbc(), b"secreto").expect("PEM cifrado");

        let Err(error) = read_private_key(&pem, "k.key".to_string()) else {
            panic!("una llave cifrada no se lee");
        };
        assert!(error.message().contains("protegida con contraseña"));
    }

    #[test]
    fn builds_a_pfx_in_both_formats_that_opens_with_its_password() {
        let key = a_key();
        let certificate = a_certificate_for(&key);

        for format in [PfxFormat::Compatible, PfxFormat::Modern] {
            let der = build_pfx(&certificate, &key, PASSWORD, format).expect("PFX");

            let parsed = Pkcs12::from_der(&der).expect("PFX legible").parse2(PASSWORD).expect("contraseña correcta");
            assert!(parsed.pkey.expect("llave").public_eq(&key));
            assert_eq!(parsed.cert.expect("certificado").to_der().expect("DER"), certificate.to_der().expect("DER"));
            assert!(Pkcs12::from_der(&der).expect("PFX legible").parse2("otra-contraseña").is_err());
        }
    }

    // OID en DER (06 = OBJECT IDENTIFIER, luego el largo). Los algoritmos del PFX viajan sin cifrar.
    const PBE_SHA1_3DES: &[u8] = &[0x06, 0x0a, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x0c, 0x01, 0x03];
    const PBES2: &[u8] = &[0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x05, 0x0d];
    const AES_256_CBC: &[u8] = &[0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x01, 0x2a];
    const SHA1: &[u8] = &[0x06, 0x05, 0x2b, 0x0e, 0x03, 0x02, 0x1a];
    const SHA256: &[u8] = &[0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01];

    fn contains(der: &[u8], oid: &[u8]) -> bool {
        der.windows(oid.len()).any(|window| window == oid)
    }

    #[test]
    fn the_compatible_format_uses_3des_and_a_sha1_mac() {
        let key = a_key();
        let der = build_pfx(&a_certificate_for(&key), &key, PASSWORD, PfxFormat::Compatible).expect("PFX");

        assert!(contains(&der, PBE_SHA1_3DES) && contains(&der, SHA1));
        assert!(!contains(&der, PBES2) && !contains(&der, AES_256_CBC));
    }

    #[test]
    fn the_modern_format_uses_aes_256_and_a_sha256_mac() {
        let key = a_key();
        let der = build_pfx(&a_certificate_for(&key), &key, PASSWORD, PfxFormat::Modern).expect("PFX");

        assert!(contains(&der, PBES2) && contains(&der, AES_256_CBC) && contains(&der, SHA256));
        assert!(!contains(&der, PBE_SHA1_3DES));
    }

    #[test]
    fn refuses_a_key_that_is_not_the_certificate_one() {
        let certificate = a_certificate_for(&a_key());

        assert!(build_pfx(&certificate, &a_key(), PASSWORD, PfxFormat::Compatible).is_err());
    }

    #[test]
    fn refuses_a_password_shorter_than_10_characters() {
        let key = a_key();

        assert!(build_pfx(&a_certificate_for(&key), &key, "corta", PfxFormat::Modern).is_err());
    }
}
