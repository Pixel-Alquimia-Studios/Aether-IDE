// Recomendaciones de usuarios → Discord (Fase 4, v0.6.0).
//
// Flujo: Ajustes → Recomendaciones (frontend) → send_feedback (este módulo)
// → webhook de Discord. SEGURIDAD:
// - El webhook JAMÁS vive en el repo ni en el frontend: variable de entorno
//   AETHER_FEEDBACK_WEBHOOK o appData/feedback-webhook.txt (máquina local)
// - Solo HTTPS, solo texto plano (sin caracteres de control, sin adjuntos)
// - Tope 2000 chars (límite de un mensaje de Discord) + cooldown anti-spam
// - Fail-closed: sin webhook configurado → Err visible en la UI

use std::fs;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde_json::json;
use tauri::Manager;

/// Cooldown entre envíos (anti-spam): 1 recomendación cada 5 minutos
const FEEDBACK_COOLDOWN: Duration = Duration::from_secs(300);
/// Discord acepta 2000 chars por mensaje
const FEEDBACK_MAX_CHARS: usize = 2000;

static LAST_FEEDBACK: Mutex<Option<Instant>> = Mutex::new(None);

/// Webhook embebido en COMPILACIÓN via build.rs (OUT_DIR + include_str!).
/// El `cargo:rerun-if-env-changed` del build.rs garantiza que un cambio del
/// secret fuerza recompilar — con option_env! los caches de compilación
/// (rust-cache en CI) podían servir una compilación vieja sin el valor.
/// NOTA: el valor viaja dentro del binario oficial por diseño (el usuario
/// decidió que los binarios lleven el webhook); es extraíble por ingeniería
/// inversa como cualquier constante embebida.
const FEEDBACK_WEBHOOK_EMBEDDED: &str =
    include_str!(concat!(env!("OUT_DIR"), "/feedback_webhook.txt"));

/// Resuelve el webhook, por orden:
/// 1. Embebido en COMPILACIÓN (build.rs — el workflow de release inyecta el
///    secret como env del paso de build: los binarios oficiales lo llevan
///    sin exponerlo en el repo ni el frontend)
/// 2. Variable de entorno en RUNTIME (dev/override local)
/// 3. appData/feedback-webhook.txt (máquina local)
fn resolve_webhook(app: &tauri::AppHandle) -> Result<String, String> {
    let embedded = FEEDBACK_WEBHOOK_EMBEDDED.trim();
    if !embedded.is_empty() {
        return Ok(embedded.to_string());
    }
    if let Ok(from_env) = std::env::var("AETHER_FEEDBACK_WEBHOOK") {
        let trimmed = from_env.trim().to_string();
        if !trimmed.is_empty() {
            return Ok(trimmed);
        }
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver el directorio de datos: {e}"))?;
    let file = dir.join("feedback-webhook.txt");
    if file.exists() {
        let content = fs::read_to_string(&file)
            .map_err(|e| format!("No se pudo leer feedback-webhook.txt: {e}"))?;
        let trimmed = content.trim().to_string();
        if !trimmed.is_empty() {
            return Ok(trimmed);
        }
    }
    Err(format!(
        "Feedback no configurado. Opciones: (1) define la variable de entorno \
AETHER_FEEDBACK_WEBHOOK con la URL del webhook de Discord, o (2) crea el archivo \
'{}' que contenga esa URL. En desarrollo (tauri:dev) el webhook no va embebido: \
usa el archivo o la variable de entorno en tu sesión.",
        file.display()
    ))
}

/// Sanitiza el texto: SOLO texto plano — sin caracteres de control (salvo
/// salto de línea), sin espacios extremos, tope 2000 chars
fn sanitize_feedback(raw: &str) -> Result<String, String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control() || *c == '\n')
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return Err("La recomendación está vacía.".to_string());
    }
    if trimmed.chars().count() > FEEDBACK_MAX_CHARS {
        return Err(format!(
            "Máximo {FEEDBACK_MAX_CHARS} caracteres (la recomendación tiene {}).",
            trimmed.chars().count()
        ));
    }
    Ok(trimmed.to_string())
}

/// Envía la recomendación al canal de Discord configurado
#[tauri::command]
pub async fn send_feedback(app: tauri::AppHandle, text: String) -> Result<(), String> {
    // Cooldown anti-spam (independiente de que el envío falle: evita
    // martillear el webhook aunque haya error)
    {
        let mut last = LAST_FEEDBACK
            .lock()
            .map_err(|_| "Lock del feedback envenenado".to_string())?;
        if let Some(t) = *last {
            let elapsed = t.elapsed();
            if elapsed < FEEDBACK_COOLDOWN {
                let missing = (FEEDBACK_COOLDOWN - elapsed).as_secs().max(1);
                return Err(format!(
                    "Ya se envió una recomendación hace poco — espera {missing} s e inténtalo de nuevo."
                ));
            }
        }
        *last = Some(Instant::now());
    }

    let text = sanitize_feedback(&text)?;
    let webhook = resolve_webhook(&app)?;

    let url = reqwest::Url::parse(&webhook)
        .map_err(|_| "El webhook de feedback no es una URL válida.".to_string())?;
    if url.scheme() != "https" {
        return Err("El webhook de feedback debe ser HTTPS.".to_string());
    }

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("aether-ide")
        .build()
        .map_err(|e| format!("No se pudo construir el cliente HTTP: {e}"))?;
    let resp = client
        .post(url)
        .json(&json!({
            "content": format!("📝 **Recomendación de Aether IDE**\n\n{text}"),
            "allowed_mentions": { "parse": [] }
        }))
        .send()
        .await
        .map_err(|e| format!("Sin conexión con el canal de recomendaciones: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!(
            "El canal de recomendaciones devolvió HTTP {}.",
            resp.status()
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitiza_y_aplica_tope() {
        assert_eq!(sanitize_feedback("  hola\nmundo  ").unwrap(), "hola\nmundo");
        assert!(sanitize_feedback("   \n\t ").is_err());
        let long = "a".repeat(FEEDBACK_MAX_CHARS + 10);
        assert!(sanitize_feedback(&long).is_err());
        // Caracteres de control eliminados (excepto \n)
        assert_eq!(sanitize_feedback("a\u{0007}b\u{0009}c").unwrap(), "abc");
    }
}
