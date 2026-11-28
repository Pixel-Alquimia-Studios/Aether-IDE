//! Firmador de paquetes (herramienta de desarrollo, v0.5.0 Paso 7).
//!
//! Implementa el formato minisign estándar (compatible con minisign-verify,
//! el crate que la app usa para verificar). La clave privada NUNCA debe
//! vivir en el repo ni en los secretos de CI: el empaquetado corre en local,
//! donde están las fuentes originales.
//!
//! La clave se genera CIFRADA con una contraseña aleatoria de 24 caracteres
//! que se guarda junto a la clave (`<sec>.password`, fuera del repo) y se
//! imprime una vez para el gestor de contraseñas. Resolución: --password >
//! env PACKAGES_KEY_PASSWORD > archivo <sec>.password.
//!
//! Uso:
//!   cargo run --release -- keygen --pub <ruta.pub> --sec <ruta.key>
//!   cargo run --release -- sign   --sec <ruta.key> --data index.json --out index.json.minisig
//!   cargo run --release -- verify --pub <ruta.pub> --data index.json --sig index.json.minisig

use std::fs;
use std::io::Read;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

fn die(msg: &str) -> ! {
    eprintln!("error: {msg}");
    std::process::exit(1);
}

fn read_file(path: &PathBuf) -> Vec<u8> {
    let mut buf = Vec::new();
    std::fs::File::open(path)
        .and_then(|mut f| f.read_to_end(&mut buf))
        .unwrap_or_else(|e| die(&format!("no se pudo leer '{}': {e}", path.display())));
    buf
}

/// Contraseña aleatoria de 24 caracteres (xorshift sembrado con nanos+pid:
/// suficiente para una clave que vive en el perfil del usuario, fuera del repo)
fn random_password() -> String {
    let mut seed = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0x9E3779B97F4A7C15)
        ^ ((std::process::id() as u64) << 32);
    const CHARSET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
    let mut out = String::with_capacity(24);
    for _ in 0..24 {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        out.push(CHARSET[(seed % CHARSET.len() as u64) as usize] as char);
    }
    out
}

/// Resuelve la contraseña de la clave privada:
/// --password <pw> | env PACKAGES_KEY_PASSWORD | archivo <sec>.password
fn resolve_password_opt(args: &[String]) -> Option<String> {
    if let Some(i) = args.iter().position(|a| a == "--password") {
        if let Some(pw) = args.get(i + 1) {
            return Some(pw.clone());
        }
    }
    if let Ok(pw) = std::env::var("PACKAGES_KEY_PASSWORD") {
        if !pw.is_empty() {
            return Some(pw);
        }
    }
    let sec = args
        .iter()
        .position(|a| a == "--sec")
        .and_then(|i| args.get(i + 1))
        .cloned()
        .unwrap_or_default();
    let pw_path = PathBuf::from(format!("{sec}.password"));
    fs::read_to_string(&pw_path)
        .ok()
        .map(|pw| pw.trim().to_string())
        .filter(|pw| !pw.is_empty())
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let Some(cmd) = args.first() else {
        die("uso: packages-signer <keygen|sign|verify> [opciones]");
    };

    let opt = |flag: &str| -> Option<String> {
        args.iter()
            .position(|a| a == flag)
            .and_then(|i| args.get(i + 1))
            .cloned()
    };

    match cmd.as_str() {
        "keygen" => {
            let pub_path = opt("--pub").unwrap_or_else(|| die("falta --pub <ruta.pub>"));
            let sec_path = opt("--sec").unwrap_or_else(|| die("falta --sec <ruta.key>"));
            // Par CIFRADO: generate_unencrypted_keypair deja el checksum en
            // ceros y no hace round-trip al recargar.
            let password =
                resolve_password_opt(&args).unwrap_or_else(random_password);
            let kp = minisign::KeyPair::generate_encrypted_keypair(Some(password.clone()))
                .unwrap_or_else(|e| die(&format!("no se pudo generar el par: {e}")));
            let pub_box = kp
                .pk
                .to_box()
                .unwrap_or_else(|e| die(&format!("no se pudo serializar la pública: {e}")));
            let sec_box = kp
                .sk
                .to_box(Some("untrusted comment: minisign secret key de paquetes Aether"))
                .unwrap_or_else(|e| die(&format!("no se pudo serializar la privada: {e}")));
            fs::write(&pub_path, pub_box.into_string())
                .unwrap_or_else(|e| die(&format!("no se pudo escribir '{pub_path}': {e}")));
            fs::write(&sec_path, sec_box.into_string())
                .unwrap_or_else(|e| die(&format!("no se pudo escribir '{sec_path}': {e}")));
            fs::write(format!("{sec_path}.password"), &password)
                .unwrap_or_else(|e| die(&format!("no se pudo guardar el password: {e}")));
            println!("pública escrita en: {pub_path}");
            println!("privada escrita en: {sec_path} (CIFRADA)");
            println!("password (guárdalo en tu gestor de contraseñas): {password}");
            println!("EMBEDE la línea base64 de la pública como PACKAGES_PUBKEY en commands_packages.rs");
        }
        "sign" => {
            let sec_path = opt("--sec").unwrap_or_else(|| die("falta --sec <ruta.key>"));
            let data_path = opt("--data").unwrap_or_else(|| die("falta --data <archivo>"));
            let out_path = opt("--out").unwrap_or_else(|| format!("{data_path}.minisig"));
            let password = resolve_password_opt(&args)
                .unwrap_or_else(|| die("no se encontró la contraseña: --password, env PACKAGES_KEY_PASSWORD o <sec>.password"));
            let sec_box = String::from_utf8(read_file(&PathBuf::from(&sec_path)))
                .unwrap_or_else(|e| die(&format!("clave privada con bytes no UTF-8: {e}")));
            let sk = minisign::SecretKeyBox::from_string(&sec_box)
                .and_then(|b| b.into_secret_key(Some(password)))
                .unwrap_or_else(|e| die(&format!("clave privada inválida (¿password correcto?): {e}")));
            let pk =
                minisign::PublicKey::from_secret_key(&sk).unwrap_or_else(|e| die(&format!("no se pudo derivar la pública: {e}")));
            let data = read_file(&PathBuf::from(&data_path));
            let sig_box = minisign::sign(
                Some(&pk),
                &sk,
                std::io::Cursor::new(&data),
                Some("firma del catálogo de paquetes Aether"),
                Some("untrusted comment: minisign signature de paquetes Aether"),
            )
            .unwrap_or_else(|e| die(&format!("no se pudo firmar: {e}")));
            fs::write(&out_path, sig_box.into_string())
                .unwrap_or_else(|e| die(&format!("no se pudo escribir '{out_path}': {e}")));
            println!("firma escrita en: {out_path}");
        }
        "verify" => {
            let pub_path = opt("--pub").unwrap_or_else(|| die("falta --pub <ruta.pub>"));
            let data_path = opt("--data").unwrap_or_else(|| die("falta --data <archivo>"));
            let sig_path = opt("--sig").unwrap_or_else(|| die("falta --sig <archivo.minisig>"));
            let pub_box = String::from_utf8(read_file(&PathBuf::from(&pub_path)))
                .unwrap_or_else(|e| die(&format!("clave pública con bytes no UTF-8: {e}")));
            let pk = minisign::PublicKeyBox::from_string(&pub_box)
                .and_then(|b| b.into_public_key())
                .unwrap_or_else(|e| die(&format!("clave pública inválida: {e}")));
            let sig_box = minisign::SignatureBox::from_string(
                &String::from_utf8(read_file(&PathBuf::from(&sig_path)))
                    .unwrap_or_else(|e| die(&format!("firma con bytes no UTF-8: {e}"))),
            )
            .unwrap_or_else(|e| die(&format!("firma inválida: {e}")));
            let data = read_file(&PathBuf::from(&data_path));
            minisign::verify(&pk, &sig_box, std::io::Cursor::new(&data), true, false, false)
                .unwrap_or_else(|e| die(&format!("firma NO válida: {e}")));
            println!("firma VÁLIDA");
        }
        other => die(&format!("subcomando desconocido: '{other}' (keygen|sign|verify)")),
    }
}
