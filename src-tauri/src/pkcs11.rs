use bit_vec::BitVec;
use cryptoki::{
    context::{CInitializeArgs, CInitializeFlags, Pkcs11},
    mechanism::Mechanism,
    object::{Attribute, AttributeType, ObjectHandle},
    session::UserType,
    slot::Slot,
    types::AuthPin,
};
use num_bigint::BigUint;
use openssl::{asn1::Asn1Type, base64};
use serde::{Deserialize, Serialize};
use yasna::models::ObjectIdentifier;

use crate::generation_error::{Field, GenerationError};
use crate::key::{checked_modulus_length, public_key_sha256, PUBLIC_EXPONENT};
use crate::subject::Subject;

#[derive(Serialize)]
pub struct SlotEntry {
    pub id: u64,
    pub label: String,
    pub manufacturer: String,
    pub model: String,
    pub serial_number: String,
    pub initialized: bool,
    pub login_required: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PKCS11SlotsParams {
    pub driver_path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PKCS11CSRGenerationParams {
    pub driver_path: String,
    pub slot_id: u64,
    pub pin: String,
    pub key_label: String,
    pub country: String,
    pub state: String,
    pub locality: String,
    pub street: String,
    pub email: String,
    pub common_name: String,
    pub organization_document: String,
    pub organization_area: String,
    pub organization: String,
    pub modulus_length: u32,
}

impl PKCS11CSRGenerationParams {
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

#[derive(Serialize)]
pub struct PKCS11CSRResult {
    pub base64_csr_pem: String,
    pub public_key_sha256: String,
}

fn init_pkcs11(driver_path: &str) -> Result<Pkcs11, GenerationError> {
    let pkcs11 = Pkcs11::new(driver_path)
        .map_err(|e| GenerationError::field(Field::DriverPath, format!("No se pudo cargar el driver PKCS#11: {e}")))?;
    pkcs11
        .initialize(CInitializeArgs::new(CInitializeFlags::OS_LOCKING_OK))
        .map_err(|e| GenerationError::field(Field::DriverPath, format!("No se pudo inicializar PKCS#11: {e}")))?;
    Ok(pkcs11)
}

#[tauri::command]
pub fn list_pkcs11_slots(params: PKCS11SlotsParams) -> Result<Vec<SlotEntry>, GenerationError> {
    let pkcs11 = init_pkcs11(&params.driver_path)?;

    let slots = pkcs11
        .get_slots_with_token()
        .map_err(|e| GenerationError::general(format!("No se pudieron listar los slots: {e}")))?;

    let mut entries = Vec::with_capacity(slots.len());
    for slot in slots {
        let token_info = pkcs11
            .get_token_info(slot)
            .map_err(|e| GenerationError::general(format!("No se pudo obtener información del token: {e}")))?;

        entries.push(SlotEntry {
            id: slot.id(),
            label: token_info.label().trim().to_string(),
            manufacturer: token_info.manufacturer_id().trim().to_string(),
            model: token_info.model().trim().to_string(),
            serial_number: token_info.serial_number().trim().to_string(),
            initialized: token_info.token_initialized(),
            login_required: token_info.login_required(),
        });
    }

    Ok(entries)
}

#[tauri::command]
pub fn generate_csr_pkcs11(data: PKCS11CSRGenerationParams) -> Result<PKCS11CSRResult, GenerationError> {
    let subject = data.subject();
    subject.validate()?;
    let modulus_bits = checked_modulus_length(data.modulus_length)?;

    let pkcs11 = init_pkcs11(&data.driver_path)?;

    let slot = Slot::try_from(data.slot_id)
        .map_err(|e| GenerationError::field(Field::SlotId, format!("Slot inválido: {e}")))?;

    let session = pkcs11
        .open_rw_session(slot)
        .map_err(|e| GenerationError::general(format!("No se pudo abrir sesión en el token: {e}")))?;

    session
        .login(UserType::User, Some(&AuthPin::new(data.pin.clone().into())))
        .map_err(|e| GenerationError::field(Field::Pin, format!("PIN incorrecto o login fallido: {e}")))?;

    let label_bytes = data.key_label.clone().into_bytes();

    let public_template = vec![
        Attribute::Token(true),
        Attribute::Private(false),
        Attribute::Encrypt(true),
        Attribute::Verify(true),
        Attribute::Wrap(true),
        Attribute::ModulusBits(modulus_bits.into()),
        Attribute::PublicExponent(vec![0x01, 0x00, 0x01]),
        Attribute::Label(label_bytes.clone()),
    ];

    let private_template = vec![
        Attribute::Token(true),
        Attribute::Private(true),
        Attribute::Sensitive(true),
        Attribute::Decrypt(true),
        Attribute::Sign(true),
        Attribute::Unwrap(true),
        Attribute::Label(label_bytes),
    ];

    let (pub_handle, priv_handle) = session
        .generate_key_pair(&Mechanism::RsaPkcsKeyPairGen, &public_template, &private_template)
        .map_err(|e| GenerationError::general(format!("No se pudo generar el par de claves en el token: {e}")))?;

    let (modulus, public_exponent) = read_rsa_public_components(&session, pub_handle)?;

    check_generated_key(&modulus, &public_exponent, modulus_bits)?;

    let spki_der = build_subject_public_key_info_der(&modulus, &public_exponent);
    let cert_request_info = build_cert_request_info(&subject, &spki_der);

    let signature = session
        .sign(&Mechanism::Sha256RsaPkcs, priv_handle, &cert_request_info)
        .map_err(|e| GenerationError::general(format!("No se pudo firmar el CSR con el token: {e}")))?;

    let csr_der = build_certification_request(&cert_request_info, &signature);
    let csr_pem = der_to_pem(&csr_der, "CERTIFICATE REQUEST");

    Ok(PKCS11CSRResult {
        base64_csr_pem: base64::encode_block(csr_pem.as_bytes()),
        public_key_sha256: public_key_sha256(&spki_der),
    })
}

fn read_rsa_public_components(
    session: &cryptoki::session::Session,
    handle: ObjectHandle,
) -> Result<(BigUint, BigUint), GenerationError> {
    let attrs = session
        .get_attributes(handle, &[AttributeType::Modulus, AttributeType::PublicExponent])
        .map_err(|e| GenerationError::general(format!("No se pudieron leer los componentes públicos: {e}")))?;

    let mut modulus: Option<BigUint> = None;
    let mut exponent: Option<BigUint> = None;
    for attr in attrs {
        match attr {
            Attribute::Modulus(bytes) => modulus = Some(BigUint::from_bytes_be(&bytes)),
            Attribute::PublicExponent(bytes) => exponent = Some(BigUint::from_bytes_be(&bytes)),
            _ => {}
        }
    }

    let modulus = modulus.ok_or_else(|| GenerationError::general("El token no devolvió el módulo".to_string()))?;
    let exponent =
        exponent.ok_or_else(|| GenerationError::general("El token no devolvió el exponente público".to_string()))?;

    Ok((modulus, exponent))
}

// La plantilla pide el tamaño y el exponente, pero es el token el que genera: si no los respetó, la CA
// rechazaría el CSR.
fn check_generated_key(modulus: &BigUint, exponent: &BigUint, modulus_bits: u32) -> Result<(), GenerationError> {
    if modulus.bits() != u64::from(modulus_bits) {
        return Err(GenerationError::general(format!(
            "El token generó una llave de {} bits en vez de {modulus_bits}",
            modulus.bits()
        )));
    }
    if *exponent != BigUint::from(PUBLIC_EXPONENT) {
        return Err(GenerationError::general(format!(
            "El token generó la llave con el exponente {exponent} en vez de {PUBLIC_EXPONENT}"
        )));
    }
    Ok(())
}

fn oid(parts: &[u64]) -> ObjectIdentifier {
    ObjectIdentifier::new(parts.to_vec())
}

fn build_subject_name_der(subject: &Subject<'_>) -> Vec<u8> {
    yasna::construct_der(|writer| {
        writer.write_sequence(|writer| {
            for attribute in subject.attributes() {
                writer.next().write_set(|writer| {
                    writer.next().write_sequence(|writer| {
                        writer.next().write_oid(&oid(attribute.oid));
                        let value = writer.next();
                        if attribute.asn1_type == Asn1Type::PRINTABLESTRING {
                            value.write_printable_string(attribute.value);
                        } else if attribute.asn1_type == Asn1Type::IA5STRING {
                            value.write_ia5_string(attribute.value);
                        } else {
                            value.write_utf8_string(attribute.value);
                        }
                    });
                });
            }
        });
    })
}

fn build_rsa_public_key_der(modulus: &BigUint, exponent: &BigUint) -> Vec<u8> {
    yasna::construct_der(|writer| {
        writer.write_sequence(|writer| {
            writer.next().write_biguint(modulus);
            writer.next().write_biguint(exponent);
        });
    })
}

fn build_subject_public_key_info_der(modulus: &BigUint, exponent: &BigUint) -> Vec<u8> {
    let rsa_public_key = build_rsa_public_key_der(modulus, exponent);

    yasna::construct_der(|writer| {
        writer.write_sequence(|writer| {
            writer.next().write_sequence(|writer| {
                writer.next().write_oid(&oid(&[1, 2, 840, 113549, 1, 1, 1])); // rsaEncryption
                writer.next().write_null();
            });
            writer.next().write_bitvec(&BitVec::from_bytes(&rsa_public_key));
        });
    })
}

fn build_cert_request_info(subject: &Subject<'_>, spki_der: &[u8]) -> Vec<u8> {
    let subject_der = build_subject_name_der(subject);

    yasna::construct_der(|writer| {
        writer.write_sequence(|writer| {
            writer.next().write_u8(0); // version v1(0)
            writer.next().write_der(&subject_der);
            writer.next().write_der(spki_der);
            // attributes [0] IMPLICIT — empty SET wrapped in context tag 0
            writer.next().write_tagged_implicit(yasna::Tag::context(0), |writer| {
                writer.write_set(|_| {});
            });
        });
    })
}

fn build_certification_request(cert_request_info: &[u8], signature: &[u8]) -> Vec<u8> {
    yasna::construct_der(|writer| {
        writer.write_sequence(|writer| {
            writer.next().write_der(cert_request_info);
            writer.next().write_sequence(|writer| {
                writer.next().write_oid(&oid(&[1, 2, 840, 113549, 1, 1, 11])); // sha256WithRSAEncryption
                writer.next().write_null();
            });
            writer.next().write_bitvec(&BitVec::from_bytes(signature));
        });
    })
}

fn der_to_pem(der: &[u8], label: &str) -> String {
    let b64 = base64::encode_block(der);
    let mut out = String::new();
    out.push_str(&format!("-----BEGIN {label}-----\n"));
    for chunk in b64.as_bytes().chunks(64) {
        out.push_str(std::str::from_utf8(chunk).unwrap());
        out.push('\n');
    }
    out.push_str(&format!("-----END {label}-----\n"));
    out
}

#[cfg(test)]
mod tests {
    use super::{build_cert_request_info, build_certification_request, check_generated_key, der_to_pem};
    use crate::subject::Subject;
    use num_bigint::BigUint;
    use openssl::{nid::Nid, x509::X509Req};

    fn modulus_of(bits: u64) -> BigUint {
        (BigUint::from(1u8) << (bits - 1)) + BigUint::from(1u8)
    }

    #[test]
    fn accepts_a_key_with_the_requested_size_and_exponent_65537() {
        assert!(check_generated_key(&modulus_of(2048), &BigUint::from(65_537u32), 2048).is_ok());
    }

    #[test]
    fn rejects_a_key_of_another_size() {
        assert!(check_generated_key(&modulus_of(1024), &BigUint::from(65_537u32), 2048).is_err());
    }

    #[test]
    fn rejects_a_key_with_another_exponent() {
        assert!(check_generated_key(&modulus_of(2048), &BigUint::from(3u32), 2048).is_err());
    }

    #[test]
    fn builds_the_same_subject_as_openssl() {
        let key = openssl::rsa::Rsa::generate(2048).expect("llave");
        let spki_der = openssl::pkey::PKey::from_rsa(key).expect("pkey").public_key_to_der().expect("SPKI");
        let subject = Subject {
            country: "PE",
            state: "Lima-Lima",
            locality: "San Isidro",
            street: "Av. Javier Prado Este 1234",
            email: "usuario@dominio.com",
            common_name: "Girasol S.C.R.L",
            organization_document: "20605042512",
            organization_area: "Area-Contabilidad",
            organization: "Girasol S.C.R.L",
        };

        let info = build_cert_request_info(&subject, &spki_der);
        let pem = der_to_pem(&build_certification_request(&info, &[0u8; 256]), "CERTIFICATE REQUEST");
        let csr = X509Req::from_pem(pem.as_bytes()).expect("CSR legible");

        let names: Vec<(Nid, String)> = csr
            .subject_name()
            .entries()
            .map(|entry| (entry.object().nid(), entry.data().to_string().expect("texto").to_string()))
            .collect();
        let expected: Vec<(Nid, String)> =
            subject.attributes().iter().map(|attribute| (attribute.nid, attribute.value.to_string())).collect();
        assert_eq!(names, expected);
    }
}
