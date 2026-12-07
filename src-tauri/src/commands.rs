use openssl::{
    base64,
    bn::BigNum,
    error::ErrorStack,
    hash::MessageDigest,
    pkey::PKey,
    rsa::Rsa,
    x509::{X509NameBuilder, X509ReqBuilder},
};
use serde::{Deserialize, Serialize};

use crate::generation_error::GenerationError;
use crate::key::{checked_modulus_length, public_key_sha256, PUBLIC_EXPONENT};
use crate::subject::Subject;

#[derive(Serialize)]
pub struct PrivateKeyWithCSR {
    base64_private_key_pem: String,
    base64_csr_pem: String,
    public_key_sha256: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CSRGenerationParams {
    country: String,
    state: String,
    locality: String,
    street: String,
    email: String,
    common_name: String,
    organization_document: String,
    organization_area: String,
    organization: String,
    modulus_length: u32,
}

impl CSRGenerationParams {
    fn subject(&self) -> Subject<'_> {
        Subject {
            country: &self.country,
            state: &self.state,
            locality: &self.locality,
            street: &self.street,
            email: &self.email,
            common_name: &self.common_name,
            organization_document: &self.organization_document,
            organization_area: &self.organization_area,
            organization: &self.organization,
        }
    }
}

fn openssl_reason(stack: &ErrorStack) -> &str {
    stack.errors().first().and_then(openssl::error::Error::reason).unwrap_or("error desconocido")
}

fn openssl_failure(message: &'static str) -> impl FnOnce(ErrorStack) -> GenerationError {
    move |stack| GenerationError::general(format!("{message}: {}", openssl_reason(&stack)))
}

#[tauri::command]
pub fn generate_csr(data: CSRGenerationParams) -> Result<PrivateKeyWithCSR, GenerationError> {
    let subject = data.subject();
    subject.validate()?;
    let modulus_length = checked_modulus_length(data.modulus_length)?;

    let exponent = BigNum::from_u32(PUBLIC_EXPONENT).map_err(openssl_failure("No se pudo preparar el exponente"))?;
    let key_pair = Rsa::generate_with_e(modulus_length, &exponent)
        .map_err(openssl_failure("No se pudo generar el par de claves"))?;
    let private_key = PKey::from_rsa(key_pair).map_err(openssl_failure("No se pudo extraer la private key"))?;

    let mut csr_builder = X509ReqBuilder::new().map_err(openssl_failure("No se pudo crear el generador de CSRs"))?;
    csr_builder.set_pubkey(&private_key).map_err(openssl_failure("No se pudo asignar la llave pública al CSR"))?;

    let mut subject_name_builder =
        X509NameBuilder::new().map_err(openssl_failure("No se pudo crear el generador de nombres"))?;

    // Con el tipo ASN.1 explícito OpenSSL no aplica las cotas X.520 (CN/O/OU 64), igual que EJBCA,
    // que tampoco las aplica. Los límites propios los impone Subject::validate.
    for attribute in subject.attributes() {
        subject_name_builder
            .append_entry_by_nid_with_type(attribute.nid, attribute.value, attribute.asn1_type)
            .map_err(|stack| {
                GenerationError::field(
                    attribute.field,
                    format!("No se pudo agregar {} al CSR: {}", attribute.label.to_lowercase(), openssl_reason(&stack)),
                )
            })?;
    }

    let subject_name = subject_name_builder.build();
    csr_builder
        .set_subject_name(&subject_name)
        .map_err(openssl_failure("No se pudo agregar el nombre del sujeto al CSR"))?;
    csr_builder.sign(&private_key, MessageDigest::sha256()).map_err(openssl_failure("No se pudo firmar el CSR"))?;

    let csr = csr_builder.build();

    let private_key_pem = private_key
        .private_key_to_pem_pkcs8()
        .map_err(openssl_failure("No se pudo convertir la private key al formato PEM"))?;
    let csr_pem = csr.to_pem().map_err(openssl_failure("No se pudo convertir el CSR a formato PEM"))?;
    let spki_der = private_key.public_key_to_der().map_err(openssl_failure("No se pudo leer la llave pública"))?;

    Ok(PrivateKeyWithCSR {
        base64_private_key_pem: base64::encode_block(&private_key_pem),
        base64_csr_pem: base64::encode_block(&csr_pem),
        public_key_sha256: public_key_sha256(&spki_der),
    })
}

#[cfg(test)]
mod tests {
    use super::{generate_csr, CSRGenerationParams, PrivateKeyWithCSR};
    use crate::key::public_key_sha256;
    use openssl::{base64, nid::Nid, x509::X509Req};

    // OID 1.2.840.113549.1.1.11 en DER. La llave usa rsaEncryption (…1.1.1), así que solo puede venir de la firma.
    const SHA256_WITH_RSA_OID: [u8; 11] = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x0b];

    fn automated_agent_params() -> CSRGenerationParams {
        CSRGenerationParams {
            country: "PE".to_string(),
            state: "Lima-Lima".to_string(),
            locality: "Jesús María".to_string(),
            street: "Av. Gregorio Escobedo Cdra. 7 Nro. S/N".to_string(),
            email: "soporte@dominio.pe".to_string(),
            common_name: "Agente automatizado - ORGANISMO ESPECIALIZADO PARA LAS CONTRATACIONES PÚBLICAS EFICIENTES"
                .to_string(),
            organization_document: "RUC-20419026809".to_string(),
            organization_area: "Área-Oficina de Tecnologías de la Información".to_string(),
            organization: "ORGANISMO ESPECIALIZADO PARA LAS CONTRATACIONES PÚBLICAS EFICIENTES".to_string(),
            modulus_length: 2048,
        }
    }

    fn subject_entries(csr: &X509Req, nid: Nid) -> Vec<String> {
        csr.subject_name()
            .entries_by_nid(nid)
            .map(|entry| entry.data().to_string().expect("el atributo es texto"))
            .collect()
    }

    fn generated(params: CSRGenerationParams) -> (PrivateKeyWithCSR, X509Req) {
        let Ok(generated) = generate_csr(params) else {
            panic!("el CSR debería generarse");
        };
        let pem = base64::decode_block(&generated.base64_csr_pem).expect("PEM en base64");
        let csr = X509Req::from_pem(&pem).expect("CSR válido");
        (generated, csr)
    }

    #[test]
    fn writes_the_subject_in_the_order_the_ca_emits_it() {
        let (_, csr) = generated(automated_agent_params());

        let short_names: Vec<&str> =
            csr.subject_name().entries().map(|entry| entry.object().nid().short_name().unwrap_or("?")).collect();
        assert_eq!(short_names, ["C", "ST", "L", "street", "emailAddress", "CN", "OU", "OU", "O"]);
        assert_eq!(
            subject_entries(&csr, Nid::ORGANIZATIONALUNITNAME),
            ["RUC-20419026809", "Área-Oficina de Tecnologías de la Información"]
        );
    }

    #[test]
    fn generates_a_csr_with_attributes_longer_than_the_x520_bounds() {
        let (_, csr) = generated(automated_agent_params());

        assert_eq!(subject_entries(&csr, Nid::ORGANIZATIONNAME)[0].chars().count(), 67);
        assert_eq!(subject_entries(&csr, Nid::COMMONNAME)[0].chars().count(), 89);
    }

    #[test]
    fn generates_a_csr_with_a_common_name_at_the_128_character_limit() {
        let common_name = "Ñ".repeat(128);
        let (_, csr) = generated(CSRGenerationParams { common_name: common_name.clone(), ..automated_agent_params() });

        assert_eq!(subject_entries(&csr, Nid::COMMONNAME), [common_name]);
    }

    #[test]
    fn signs_with_sha256_an_rsa_key_of_the_requested_size_and_exponent_65537() {
        let (_, csr) = generated(CSRGenerationParams { modulus_length: 3072, ..automated_agent_params() });

        let rsa = csr.public_key().expect("llave pública").rsa().expect("llave RSA");
        assert_eq!(rsa.n().num_bits(), 3072);
        assert_eq!(rsa.e().to_dec_str().expect("exponente").to_string(), "65537");
        let der = csr.to_der().expect("CSR en DER");
        assert!(der.windows(SHA256_WITH_RSA_OID.len()).any(|window| window == SHA256_WITH_RSA_OID));
        assert!(csr.verify(&csr.public_key().expect("llave pública")).expect("firma verificable"));
    }

    #[test]
    fn returns_the_sha256_of_the_subject_public_key_info_in_the_csr() {
        let (generated, csr) = generated(automated_agent_params());

        let spki_der = csr.public_key().expect("llave pública").public_key_to_der().expect("SPKI en DER");
        assert_eq!(generated.public_key_sha256, public_key_sha256(&spki_der));
    }

    #[test]
    fn rejects_an_unsupported_key_size_before_generating() {
        assert!(generate_csr(CSRGenerationParams { modulus_length: 1024, ..automated_agent_params() }).is_err());
    }
}
