//! Codificaciones de texto (v0.7.0, deuda v0.3.x): detección de BOM y
//! soporte UTF-8 (con/sin BOM) + UTF-16 LE/BE para leer y ESCRIBIR
//! preservando el encoding original del archivo.
//!
//! Contrato: `decode_text` devuelve el contenido SIN BOM; `encode_text`
//! reinserta el BOM si la codificación lo lleva. `write_file` detecta el
//! encoding del archivo EXISTENTE antes de sobrescribir (archivos nuevos
//! se escriben UTF-8 sin BOM).

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextEncoding {
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
}

/// Detecta el encoding por BOM. Sin BOM = UTF-8 (los UTF-16 sin BOM son
/// prácticamente inexistentes y el lossy anterior era el comportamiento).
pub fn detect_encoding(bytes: &[u8]) -> TextEncoding {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        TextEncoding::Utf8Bom
    } else if bytes.starts_with(&[0xFF, 0xFE]) {
        TextEncoding::Utf16Le
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        TextEncoding::Utf16Be
    } else {
        TextEncoding::Utf8
    }
}

/// Decodifica bytes a String (sin BOM). UTF-16 inválido → lossy (U+FFFD),
/// igual que el comportamiento previo de from_utf8_lossy para UTF-8.
pub fn decode_text(bytes: &[u8], enc: TextEncoding) -> String {
    match enc {
        TextEncoding::Utf8 => String::from_utf8_lossy(bytes).into_owned(),
        TextEncoding::Utf8Bom => String::from_utf8_lossy(&bytes[3..]).into_owned(),
        TextEncoding::Utf16Le => {
            let units: Vec<u16> = bytes[2..]
                .chunks_exact(2)
                .map(|c| u16::from_le_bytes([c[0], c[1]]))
                .collect();
            String::from_utf16_lossy(&units)
        }
        TextEncoding::Utf16Be => {
            let units: Vec<u16> = bytes[2..]
                .chunks_exact(2)
                .map(|c| u16::from_be_bytes([c[0], c[1]]))
                .collect();
            String::from_utf16_lossy(&units)
        }
    }
}

/// Codifica String a bytes reinsertando el BOM si corresponde
pub fn encode_text(text: &str, enc: TextEncoding) -> Vec<u8> {
    match enc {
        TextEncoding::Utf8 => text.as_bytes().to_vec(),
        TextEncoding::Utf8Bom => {
            let mut v = vec![0xEF, 0xBB, 0xBF];
            v.extend_from_slice(text.as_bytes());
            v
        }
        TextEncoding::Utf16Le => {
            let mut v = vec![0xFF, 0xFE];
            for unit in text.encode_utf16() {
                v.extend_from_slice(&unit.to_le_bytes());
            }
            v
        }
        TextEncoding::Utf16Be => {
            let mut v = vec![0xFE, 0xFF];
            for unit in text.encode_utf16() {
                v.extend_from_slice(&unit.to_be_bytes());
            }
            v
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf8_sin_bom_roundtrip() {
        let original = "hola mundo\nsegunda línea";
        let enc = detect_encoding(original.as_bytes());
        assert_eq!(enc, TextEncoding::Utf8);
        assert_eq!(decode_text(original.as_bytes(), enc), original);
        assert_eq!(encode_text(original, enc), original.as_bytes());
    }

    #[test]
    fn utf8_bom_roundtrip() {
        let bytes = [0xEF, 0xBB, 0xBF];
        let enc = detect_encoding(&bytes);
        assert_eq!(enc, TextEncoding::Utf8Bom);
        let text = "const x = 1; // ñandú 🚀";
        let encoded = encode_text(text, enc);
        assert_eq!(detect_encoding(&encoded), TextEncoding::Utf8Bom);
        assert_eq!(decode_text(&encoded, enc), text);
        // El BOM NO queda en el texto decodificado
        assert!(!decode_text(&encoded, enc).starts_with('\u{FEFF}'));
    }

    #[test]
    fn utf16_le_roundtrip() {
        let enc = TextEncoding::Utf16Le;
        let text = "hola ñandú 🚀\r\nsegunda";
        let encoded = encode_text(text, enc);
        assert_eq!(detect_encoding(&encoded), TextEncoding::Utf16Le);
        assert_eq!(decode_text(&encoded, enc), text);
        // BOM LE correcto
        assert_eq!(&encoded[..2], &[0xFF, 0xFE]);
    }

    #[test]
    fn utf16_be_roundtrip() {
        let enc = TextEncoding::Utf16Be;
        let text = "hola ñandú 🚀";
        let encoded = encode_text(text, enc);
        assert_eq!(detect_encoding(&encoded), TextEncoding::Utf16Be);
        assert_eq!(decode_text(&encoded, enc), text);
        assert_eq!(&encoded[..2], &[0xFE, 0xFF]);
    }

    #[test]
    fn utf16_multibyte_y_reemplazo() {
        // Emoji (surrogate pair) sobrevive al roundtrip: el caso que rompía
        // con from_utf8_lossy en archivos UTF-16
        let enc = TextEncoding::Utf16Le;
        let text = "🚀📦✨ done";
        let encoded = encode_text(text, enc);
        assert_eq!(decode_text(&encoded, enc), text);
    }
}
