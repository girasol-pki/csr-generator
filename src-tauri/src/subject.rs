use openssl::{asn1::Asn1Type, nid::Nid};

use crate::generation_error::{Field, GenerationError};

// El DN que emite la CA para agente automatizado y facturación electrónica, en su orden. El
// formulario compone los valores de cada perfil (CN, y los OU de RUC y área).
pub struct Subject<'a> {
    pub country: &'a str,
    pub state: &'a str,
    pub locality: &'a str,
    pub street: &'a str,
    pub email: &'a str,
    pub common_name: &'a str,
    pub organization_document: &'a str,
    pub organization_area: &'a str,
    pub organization: &'a str,
}

pub struct SubjectAttribute<'a> {
    pub nid: Nid,
    pub oid: &'static [u64],
    pub asn1_type: Asn1Type,
    pub field: Field,
    pub label: &'static str,
    pub value: &'a str,
    pub max_chars: usize,
}

impl<'a> Subject<'a> {
    // Límites por atributo acordados con girasol-ec (EJBCA no impone ninguno), en caracteres
    // (puntos de código), no bytes. Los tipos ASN.1 son los que OpenSSL elegiría por defecto.
    pub fn attributes(&self) -> [SubjectAttribute<'a>; 9] {
        let attribute = |nid, oid, asn1_type, field, label, value, max_chars| SubjectAttribute {
            nid,
            oid,
            asn1_type,
            field,
            label,
            value,
            max_chars,
        };
        [
            attribute(
                Nid::COUNTRYNAME,
                &[2, 5, 4, 6],
                Asn1Type::PRINTABLESTRING,
                Field::Country,
                "El país",
                self.country,
                2,
            ),
            attribute(
                Nid::STATEORPROVINCENAME,
                &[2, 5, 4, 8],
                Asn1Type::UTF8STRING,
                Field::State,
                "La región y provincia",
                self.state,
                128,
            ),
            attribute(
                Nid::LOCALITYNAME,
                &[2, 5, 4, 7],
                Asn1Type::UTF8STRING,
                Field::Locality,
                "El distrito",
                self.locality,
                128,
            ),
            attribute(
                Nid::STREETADDRESS,
                &[2, 5, 4, 9],
                Asn1Type::UTF8STRING,
                Field::Street,
                "La dirección",
                self.street,
                256,
            ),
            attribute(
                Nid::PKCS9_EMAILADDRESS,
                &[1, 2, 840, 113_549, 1, 9, 1],
                Asn1Type::IA5STRING,
                Field::Email,
                "El email",
                self.email,
                255,
            ),
            attribute(
                Nid::COMMONNAME,
                &[2, 5, 4, 3],
                Asn1Type::UTF8STRING,
                Field::CommonName,
                "El nombre común",
                self.common_name,
                128,
            ),
            attribute(
                Nid::ORGANIZATIONALUNITNAME,
                &[2, 5, 4, 11],
                Asn1Type::UTF8STRING,
                Field::OrganizationDocument,
                "El RUC",
                self.organization_document,
                128,
            ),
            attribute(
                Nid::ORGANIZATIONALUNITNAME,
                &[2, 5, 4, 11],
                Asn1Type::UTF8STRING,
                Field::OrganizationArea,
                "El área",
                self.organization_area,
                128,
            ),
            attribute(
                Nid::ORGANIZATIONNAME,
                &[2, 5, 4, 10],
                Asn1Type::UTF8STRING,
                Field::Organization,
                "La razón social",
                self.organization,
                128,
            ),
        ]
    }

    // Se valida antes de generar nada: en el flujo PKCS#11 evita crear una llave en el token para
    // un CSR que no se va a poder usar.
    pub fn validate(&self) -> Result<(), GenerationError> {
        for attribute in self.attributes() {
            let chars = attribute.value.chars().count();
            if chars == 0 {
                return Err(GenerationError::field(
                    attribute.field,
                    format!("{} es un campo requerido", attribute.label),
                ));
            }
            if chars > attribute.max_chars {
                return Err(GenerationError::field(
                    attribute.field,
                    format!(
                        "{} supera el máximo de {} caracteres (tiene {chars})",
                        attribute.label, attribute.max_chars
                    ),
                ));
            }
        }

        if !self.email.is_ascii() {
            return Err(GenerationError::field(Field::Email, "El email solo puede contener caracteres ASCII"));
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::Subject;
    use crate::generation_error::{Field, GenerationError};

    fn valid_subject() -> Subject<'static> {
        Subject {
            country: "PE",
            state: "Lima-Lima",
            locality: "San Isidro",
            street: "Av. Javier Prado Este 1234",
            email: "usuario@dominio.com",
            common_name: "Facturación - Girasol S.C.R.L",
            organization_document: "RUC-20605042512",
            organization_area: "Área-Contabilidad",
            organization: "Girasol S.C.R.L",
        }
    }

    #[test]
    fn accepts_a_subject_within_limits() {
        assert_eq!(valid_subject().validate(), Ok(()));
    }

    #[test]
    fn accepts_an_organization_longer_than_the_x520_bound_of_64() {
        let subject = Subject {
            organization: "ORGANISMO ESPECIALIZADO PARA LAS CONTRATACIONES PÚBLICAS EFICIENTES",
            ..valid_subject()
        };

        assert_eq!(subject.validate(), Ok(()));
    }

    #[test]
    fn rejects_an_organization_longer_than_128_characters() {
        let organization = "O".repeat(129);
        let subject = Subject { organization: &organization, ..valid_subject() };

        assert_eq!(
            subject.validate(),
            Err(GenerationError::field(
                Field::Organization,
                "La razón social supera el máximo de 128 caracteres (tiene 129)"
            ))
        );
    }

    #[test]
    fn allows_a_street_up_to_256_characters() {
        let street = "S".repeat(256);
        let subject = Subject { street: &street, ..valid_subject() };

        assert_eq!(subject.validate(), Ok(()));
    }

    #[test]
    fn counts_characters_not_bytes() {
        let accented = "Ñ".repeat(128);
        let subject = Subject { common_name: &accented, ..valid_subject() };

        assert_eq!(subject.validate(), Ok(()));
    }

    #[test]
    fn rejects_an_empty_attribute() {
        let subject = Subject { organization_area: "", ..valid_subject() };

        assert_eq!(
            subject.validate(),
            Err(GenerationError::field(Field::OrganizationArea, "El área es un campo requerido"))
        );
    }

    #[test]
    fn rejects_a_non_ascii_email() {
        let subject = Subject { email: "año@dominio.com", ..valid_subject() };

        assert_eq!(
            subject.validate(),
            Err(GenerationError::field(Field::Email, "El email solo puede contener caracteres ASCII"))
        );
    }
}
