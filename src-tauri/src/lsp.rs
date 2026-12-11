//! Cliente LSP ligero por stdio (v0.7.0, Fase 3 — "El IDE se vuelve IDE").
//!
//! Alcance Fase 1 (deliberadamente mínimo):
//! - Servidores YA INSTALADOS en el PATH (sin auto-descarga): mapeo fijo por
//!   lenguaje. Si no está instalado → Err discreto (la UI muestra un
//!   indicador, sin errores invasivos).
//! - Ciclo de vida: initialize → initialized → didOpen/didChange/didClose.
//! - Única notificación consumida: `textDocument/publishDiagnostics` → se
//!   emite como evento Tauri `lsp-diagnostics` y se guarda en el store
//!   global para `lsp_diagnostics` (herramienta del agente).
//! - Un proceso POR lenguaje, atado al workspace activo; `lsp_stop_all`
//!   al cambiar de carpeta o salir.

use std::collections::HashMap;
use std::io::{BufRead, Read, Write};
use std::path::Path;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter};

/// Servidor por lenguaje (mapeo fijo; sin auto-descarga en Fase 1)
fn server_command_for(language: &str) -> Option<(&'static str, Vec<&'static str>)> {
    match language {
        "typescript" | "javascript" => {
            Some(("typescript-language-server", vec!["--stdio"]))
        }
        "rust" => Some(("rust-analyzer", vec![])),
        "python" => Some(("pyright-langserver", vec!["--stdio"])),
        "go" => Some(("gopls", vec![])),
        _ => None,
    }
}

/// Diagnostics de un archivo (formato minimizado para la UI y el agente)
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LspDiagnostic {
    /// 1-based
    pub line: u64,
    /// 1-based
    pub column: u64,
    /// Longitud en chars de la línea afectada (para el rango del marker)
    pub length: u64,
    /// "error" | "warning" | "info" | "hint"
    pub severity: String,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    /// Ruta absoluta del archivo (decodificada del URI)
    pub path: String,
}

struct LspProcess {
    child: Child,
    stdin: ChildStdin,
    initialized: Arc<AtomicBool>,
    dead: Arc<AtomicBool>,
}

/// (lenguaje) → proceso; (lenguaje, uri) → diagnostics
static SERVERS: Mutex<Option<HashMap<String, LspProcess>>> = Mutex::new(None);
static DIAGNOSTICS: Mutex<Option<HashMap<(String, String), Vec<LspDiagnostic>>>> =
    Mutex::new(None);
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn servers() -> &'static Mutex<Option<HashMap<String, LspProcess>>> {
    &SERVERS
}

fn diagnostics() -> &'static Mutex<Option<HashMap<(String, String), Vec<LspDiagnostic>>>> {
    &DIAGNOSTICS
}

/// URI file:// ↔ ruta (Windows: file:///C:/…)
pub(crate) fn path_to_uri(path: &Path) -> String {
    let mut s = path.to_string_lossy().replace('\\', "/");
    if !s.starts_with('/') {
        s = format!("/{s}");
    }
    format!("file://{s}")
}

pub(crate) fn uri_to_path(uri: &str) -> String {
    let raw = uri.strip_prefix("file://").unwrap_or(uri);
    // Windows drive: file:///C:/… → el '/' inicial sobra
    let raw = if raw.len() >= 3 && raw.starts_with('/') && raw.as_bytes()[2] == b':' {
        &raw[1..]
    } else {
        raw
    };
    // %20 y demás: decodificado mínimo (espacio)
    raw.replace("%20", " ")
}

fn severity_to_str(sev: Option<u64>) -> &'static str {
    match sev {
        Some(1) => "error",
        Some(2) => "warning",
        Some(3) => "info",
        Some(4) => "hint",
        _ => "info",
    }
}

/// Convierte un publishDiagnostics (params JSON) a la lista minimizada
fn parse_diagnostics(params: &Value) -> (String, Vec<LspDiagnostic>) {
    let uri = params["uri"].as_str().unwrap_or_default().to_string();
    let path = uri_to_path(&uri);
    let mut out = Vec::new();
    for d in params["diagnostics"].as_array().cloned().unwrap_or_default() {
        let start = &d["range"]["start"];
        let end = &d["range"]["end"];
        let line = start["line"].as_u64().unwrap_or(0) + 1; // 1-based
        let column = start["character"].as_u64().unwrap_or(0) + 1;
        let length = end["character"].as_u64().unwrap_or(0).saturating_sub(start["character"].as_u64().unwrap_or(0)).max(1);
        out.push(LspDiagnostic {
            line,
            column,
            length,
            severity: severity_to_str(d["severity"].as_u64()).to_string(),
            message: d["message"].as_str().unwrap_or_default().to_string(),
            source: d["source"].as_str().map(|s| s.to_string()),
            path: path.clone(),
        });
    }
    (uri, out)
}

/// Escribe un mensaje JSON-RPC con framing Content-Length
fn send_message(stdin: &mut ChildStdin, value: &Value) -> Result<(), String> {
    let body = serde_json::to_string(value).map_err(|e| e.to_string())?;
    let frame = format!("Content-Length: {}\r\n\r\n{body}", body.len());
    stdin
        .write_all(frame.as_bytes())
        .and_then(|_| stdin.flush())
        .map_err(|e| format!("El servidor LSP no acepta escritura (¿murió?): {e}"))
}

/// Hilo lector: parsea el framing del stdout del servidor, atiende el
/// resultado de `initialize` (flag) y las notificaciones publishDiagnostics
fn spawn_reader(
    language: String,
    stdout: std::process::ChildStdout,
    initialized: Arc<AtomicBool>,
    dead: Arc<AtomicBool>,
    app: AppHandle,
) {
    std::thread::spawn(move || {
        let mut reader = std::io::BufReader::new(stdout);
        loop {
            // --- headers ---
            let mut content_length: Option<usize> = None;
            loop {
                let mut line = String::new();
                match reader.read_line(&mut line) {
                    Ok(0) => {
                        dead.store(true, Ordering::SeqCst);
                        let _ = app.emit("lsp-status", serde_json::json!({ "language": language, "status": "dead" }));
                        return;
                    }
                    Ok(_) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() {
                            break; // fin de headers
                        }
                        if let Some(rest) = trimmed.strip_prefix("Content-Length:") {
                            content_length = rest.trim().parse::<usize>().ok();
                        }
                    }
                    Err(_) => {
                        dead.store(true, Ordering::SeqCst);
                        return;
                    }
                }
            }
            let len = match content_length {
                Some(l) => l,
                None => continue,
            };
            let mut body = vec![0u8; len];
            if reader.read_exact(&mut body).is_err() {
                dead.store(true, Ordering::SeqCst);
                return;
            }
            let msg: Value = match serde_json::from_slice(&body) {
                Ok(v) => v,
                Err(_) => continue,
            };

            // Respuesta de initialize → flag
            if msg.get("id").is_some() && msg.get("result").is_some() {
                initialized.store(true, Ordering::SeqCst);
                continue;
            }
            // Notificación publishDiagnostics → evento + store
            if msg["method"] == "textDocument/publishDiagnostics" {
                let params = &msg["params"];
                let (uri, diags) = parse_diagnostics(params);
                let path = uri_to_path(&uri);
                if let Ok(mut map) = diagnostics().lock() {
                    if let Some(m) = map.as_mut() {
                        let key = (language.clone(), uri.clone());
                        if diags.is_empty() {
                            m.remove(&key);
                        } else {
                            m.insert(key, diags.clone());
                        }
                    }
                }
                let _ = app.emit(
                    "lsp-diagnostics",
                    serde_json::json!({ "language": language, "uri": uri, "path": path, "diagnostics": diags }),
                );
            }
        }
    });
}

/// Arranca (o reutiliza) el servidor LSP del lenguaje bajo demanda
#[tauri::command]
pub fn lsp_start(
    app: AppHandle,
    state: tauri::State<'_, crate::commands::WorkspaceState>,
    language: String,
) -> Result<(), String> {
    // Workspace ACTIVO del backend (fuente de verdad de la contención)
    let workspace = crate::commands::backend_workspace(&state)?;

    let (program, args) = server_command_for(&language)
        .ok_or_else(|| format!("LSP: no hay servidor configurado para '{language}'"))?;

    // v0.7.0 (pulido): rust-analyzer SOLO funciona en workspaces con
    // Cargo.toml — sin él falla en silencio y confunde. Aviso explícito.
    if language == "rust" && !workspace.join("Cargo.toml").exists() {
        return Err(
            "rust-analyzer requiere un Cargo.toml en la raíz del workspace — abre la carpeta del proyecto Rust para tener diagnostics".to_string(),
        );
    }

    let mut guard = servers().lock().map_err(|_| "LSP lock envenenado")?;
    let map = guard.get_or_insert_with(HashMap::new);
    if let Some(existing) = map.get(&language) {
        if !existing.dead.load(Ordering::SeqCst) {
            return Ok(()); // ya corriendo
        }
    }

    let root_uri = path_to_uri(&workspace);
    let mut child = Command::new(program)
        .args(&args)
        .current_dir(&workspace)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| {
            format!(
                "LSP: '{program}' no está en el PATH — instálalo para diagnostics de {language}"
            )
        })?;

    let mut stdin = child.stdin.take().ok_or("sin stdin del LSP")?;
    let stdout = child.stdout.take().ok_or("sin stdout del LSP")?;
    let initialized = Arc::new(AtomicBool::new(false));
    let dead = Arc::new(AtomicBool::new(false));

    spawn_reader(
        language.clone(),
        stdout,
        initialized.clone(),
        dead.clone(),
        app.clone(),
    );

    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    let init_req = json!({
        "jsonrpc": "2.0",
        "id": id,
        "method": "initialize",
        "params": {
            "processId": std::process::id(),
            "rootUri": root_uri,
            "capabilities": {},
        }
    });
    send_message(&mut stdin, &init_req)?;
    let initialized_notif = json!({ "jsonrpc": "2.0", "method": "initialized", "params": {} });
    send_message(&mut stdin, &initialized_notif)?;

    map.insert(
        language,
        LspProcess { child, stdin, initialized, dead },
    );
    Ok(())
}

/// Espera (máx ~3 s) a que el servidor termine el handshake initialize
fn wait_initialized(language: &str) -> Result<(), String> {
    for _ in 0..60 {
        let mut guard = servers().lock().map_err(|_| "LSP lock envenenado")?;
        let map = guard.get_or_insert_with(HashMap::new);
        if let Some(proc) = map.get(language) {
            if proc.initialized.load(Ordering::SeqCst) {
                return Ok(());
            }
            if proc.dead.load(Ordering::SeqCst) {
                return Err("El servidor LSP terminó inesperadamente".to_string());
            }
        } else {
            return Err("El servidor LSP no está corriendo".to_string());
        }
        drop(guard);
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    Err("El servidor LSP tardó demasiado en inicializar".to_string())
}

fn notify_or_err(language: &str, value: &Value) -> Result<(), String> {
    wait_initialized(language)?;
    let mut guard = servers().lock().map_err(|_| "LSP lock envenenado")?;
    let map = guard.get_or_insert_with(HashMap::new);
    let proc = map
        .get_mut(language)
        .ok_or_else(|| "El servidor LSP no está corriendo".to_string())?;
    if proc.dead.load(Ordering::SeqCst) {
        return Err("El servidor LSP terminó inesperadamente".to_string());
    }
    send_message(&mut proc.stdin, value)
}

#[tauri::command]
pub fn lsp_did_open(language: String, path: String, text: String, language_id: String) -> Result<(), String> {
    let uri = path_to_uri(Path::new(&path));
    notify_or_err(
        &language,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didOpen",
            "params": {
                "textDocument": { "uri": uri, "languageId": language_id, "version": 1, "text": text }
            }
        }),
    )
}

#[tauri::command]
pub fn lsp_did_change(language: String, path: String, text: String, version: u64) -> Result<(), String> {
    let uri = path_to_uri(Path::new(&path));
    notify_or_err(
        &language,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didChange",
            "params": {
                "textDocument": { "uri": uri, "version": version },
                "contentChanges": [{ "text": text }]
            }
        }),
    )
}

#[tauri::command]
pub fn lsp_did_close(language: String, path: String) -> Result<(), String> {
    let uri = path_to_uri(Path::new(&path));
    // Al cerrar el documento se limpian sus diagnostics del store
    if let Ok(mut map) = diagnostics().lock() {
        if let Some(m) = map.as_mut() {
            m.remove(&(language.clone(), uri.clone()));
        }
    }
    notify_or_err(
        &language,
        &json!({
            "jsonrpc": "2.0",
            "method": "textDocument/didClose",
            "params": { "textDocument": { "uri": uri } }
        }),
    )
}

/// Diagnostics actuales por lenguaje (o de UN archivo). Lee el store —
/// la herramienta `get_diagnostics` del agente lo consume.
#[tauri::command]
pub fn lsp_diagnostics(
    language: String,
    path: Option<String>,
) -> Result<Vec<LspDiagnostic>, String> {
    let map = diagnostics().lock().map_err(|_| "LSP lock envenenado")?;
    let map = map.as_ref().ok_or("LSP store corrupto")?;
    let mut out: Vec<LspDiagnostic> = Vec::new();
    for ((lang, _uri), diags) in map.iter() {
        if *lang != language {
            continue;
        }
        if let Some(filter) = &path {
            let norm_filter = filter.replace('\\', "/").to_lowercase();
            let diag_path = diags.first().map(|d| d.path.clone()).unwrap_or_default();
            if !diag_path.replace('\\', "/").to_lowercase().ends_with(&norm_filter) {
                continue;
            }
        }
        out.extend(diags.iter().cloned());
    }
    out.sort_by(|a, b| a.path.cmp(&b.path).then(a.line.cmp(&b.line)));
    Ok(out)
}

/// Detiene TODOS los servidores (cambio de workspace / salida). Limpia
/// el store de diagnostics también.
#[tauri::command]
pub fn lsp_stop_all() -> Result<(), String> {
    let mut guard = servers().lock().map_err(|_| "LSP lock envenenado")?;
    if let Some(map) = guard.as_mut() {
        for (_, proc) in map.iter_mut() {
            let _ = proc.child.kill();
        }
        map.clear();
    }
    if let Ok(mut map) = diagnostics().lock() {
        if let Some(m) = map.as_mut() {
            m.clear();
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uri_path_roundtrip() {
        let p = Path::new("C:\\Users\\test\\proj\\src\\main.rs");
        let uri = path_to_uri(p);
        assert_eq!(uri, "file:///C:/Users/test/proj/src/main.rs");
        assert_eq!(uri_to_path(&uri), "C:/Users/test/proj/src/main.rs");
    }

    #[test]
    fn severidades_y_parseo() {
        let params = serde_json::json!({
            "uri": "file:///C:/proj/src/a.ts",
            "diagnostics": [
                { "range": { "start": { "line": 2, "character": 4 }, "end": { "line": 2, "character": 9 } },
                  "severity": 1, "message": "no existe", "source": "ts" },
                { "range": { "start": { "line": 0, "character": 0 }, "end": { "line": 0, "character": 3 } },
                  "severity": 2, "message": "warning" }
            ]
        });
        let (uri, diags) = parse_diagnostics(&params);
        assert_eq!(uri, "file:///C:/proj/src/a.ts");
        assert_eq!(diags.len(), 2);
        assert_eq!(diags[0].line, 3); // 1-based
        assert_eq!(diags[0].column, 5);
        assert_eq!(diags[0].length, 5);
        assert_eq!(diags[0].severity, "error");
        assert_eq!(diags[1].severity, "warning");
        assert_eq!(uri_to_path(&uri), "C:/proj/src/a.ts");
    }

    #[test]
    fn framing_y_servidores_conocidos() {
        // El mapeo fijo: lenguajes soportados en Fase 1
        assert!(server_command_for("typescript").is_some());
        assert!(server_command_for("rust").is_some());
        assert!(server_command_for("python").is_some());
        assert!(server_command_for("go").is_some());
        assert!(server_command_for("cobol").is_none());
    }
}
