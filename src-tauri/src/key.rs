use std::fmt::Write;

use openssl::sha::sha256;

use crate::generation_error::{Field, GenerationError};

// Lo que acepta la CA en ambos perfiles.
pub const MODULUS_LENGTHS: [u32; 2] = [2048, 3072];
pub const PUBLIC_EXPONENT: u32 = 65_537;

pub fn checked_modulus_length(bits: u32) -> Result<u32, GenerationError> {
    if MODULUS_LENGTHS.contains(&bits) {
        Ok(bits)
    } else {
        Err(GenerationError::field(Field::ModulusLength, "El tamaño de clave debe ser 2048 o 3072"))
    }
}

// Huella SHA-256 del SubjectPublicKeyInfo en DER, en hex minúsculas: la misma que muestra el panel
// del titular antes de confirmar una solicitud de facturación electrónica.
pub fn public_key_sha256(spki_der: &[u8]) -> String {
    sha256(spki_der).iter().fold(String::with_capacity(64), |mut hex, byte| {
        let _ = write!(hex, "{byte:02x}");
        hex
    })
}

#[cfg(test)]
mod tests {
    use super::{checked_modulus_length, public_key_sha256};
    use crate::generation_error::{Field, GenerationError};

    #[test]
    fn accepts_2048_and_3072_bits() {
        assert_eq!(checked_modulus_length(2048), Ok(2048));
        assert_eq!(checked_modulus_length(3072), Ok(3072));
    }

    #[test]
    fn rejects_other_key_sizes() {
        assert_eq!(
            checked_modulus_length(4096),
            Err(GenerationError::field(Field::ModulusLength, "El tamaño de clave debe ser 2048 o 3072"))
        );
    }

    #[test]
    fn writes_the_sha256_in_lowercase_hex_without_separators() {
        assert_eq!(public_key_sha256(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }
}
