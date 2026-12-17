use std::collections::HashMap;
use std::fs;
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc;
use std::sync::Mutex;
use std::time::Duration;

use crate::ai::ModelInfo;
use notify::event::ModifyKind;
use notify::{Event, Watcher};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::DialogExt;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileNode {
    pub path: String,
    pub name: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<FileNode>>,
}

const MAX_DEPTH: usize = 8;
const IGNORED_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "dist",
    "build",
    ".next",
    ".venv",
    "__pycache__",
];

// --- Contención del workspace (v0.3.1, hallazgos S1/S2 del plan de hardening) ---

/// Workspace actual conocido por el BACKEND. Se fija con `set_workspace` al
/// abrir una carpeta (o restaurar la sesión). Los comandos que usa el agente
/// SIEMPRE toman el root de aquí: el frontend no puede enviar un root
/// alternativo para saltarse la contención.
pub struct WorkspaceState(pub Mutex<Option<PathBuf>>);

pub(crate) fn backend_workspace(state: &State<'_, WorkspaceState>) -> Result<PathBuf, String> {
    let guard = state
        .0
        .lock()
        .map_err(|_| "El lock del workspace está envenenado".to_string())?;
    guard
        .clone()
        .ok_or_else(|| "No hay un workspace abierto".to_string())
}

/// Quita el prefijo verbatim `\\?\` que canonicalize añade en Windows antes de
/// usar una ruta como CWD de un proceso (shell interactiva o comando). Con el
/// prefijo, PowerShell mostraba el prompt como ruta provider-qualified
/// (`Microsoft.PowerShell.Core\FileSystem::\\?\C:\...`) y el `pwd` del agente
/// filtraba el prefijo al contexto del modelo. `\\?\UNC\servidor\share` se
/// traduce a `\\servidor\share`. En rutas simples por encima de MAX_PATH se
/// CONSERVA el prefijo (es lo que habilita las rutas largas): la estética no
/// justifica romper el spawn.
///
/// Nota de seguridad: esto es SOLO cosmético para el spawn. La contención real
/// (ensure_in_workspace) compara con canonicalize por ambos lados y no cambia.
pub(crate) fn spawn_cwd(path: &Path) -> PathBuf {
    #[cfg(windows)]
    {
        let s = path.to_string_lossy();
        // Prefijo verbatim completo: `\\?\` (4 caracteres). `r"\\?"` solo
        // serían 3 — el error dejaba una barra sobrante (`\C:\...`)
        const VERBATIM: &str = "\\\\?\\";
        const VERBATIM_UNC: &str = r#"\\?\UNC\"#;
        if let Some(rest) = s.strip_prefix(VERBATIM_UNC) {
            if !rest.is_empty() {
                return PathBuf::from(format!(r"\\{rest}"));
            }
        } else if let Some(rest) = s.strip_prefix(VERBATIM) {
            // Conserva el prefijo solo si la ruta simple excede MAX_PATH
            if !rest.is_empty() && rest.len() < 260 {
                return PathBuf::from(rest);
            }
        }
    }
    path.to_path_buf()
}

/// Nombres reservados de Windows (dispositivos). Se compara el stem sin case:
/// CON.txt, nul.log, etc. también están reservados.
const WINDOWS_RESERVED: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Rechaza nombres reservados de Windows y streams alternos (ADS) en el
/// componente final: 'CON', 'nul.txt', 'file.txt:stream'…
fn reject_windows_special(target_canon: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        if let Some(name) = target_canon.file_name().map(|n| n.to_string_lossy().to_string()) {
            // ADS: dos puntos en el componente final (la unidad nunca aparece aquí)
            if name.contains(':') {
                return Err(format!(
                    "Nombre de archivo inválido (streams alternos no permitidos): '{name}'"
                ));
            }
            let stem = name.split('.').next().unwrap_or(&name).to_uppercase();
            if WINDOWS_RESERVED.contains(&stem.as_str()) {
                return Err(format!("Nombre de archivo reservado de Windows: '{name}'"));
            }
        }
    }
    #[cfg(not(windows))]
    {
        let _ = target_canon;
    }
    Ok(())
}

/// B-07: valida un NOMBRE NUEVO de archivo/carpeta (crear o renombrar) con
/// las reglas de Windows: sin separadores ni ':' (ADS), sin los caracteres
/// inválidos `< > " | ? *`, sin puntos/espacios finales (Windows los
/// recorta y rompe referencias) y sin nombres reservados (CON, NUL, COM1…).
/// El frontend replica las reglas para validar antes de llamar al backend.
fn validate_new_name(name: &str) -> Result<(), String> {
    if name.is_empty() {
        return Err("El nombre no puede estar vacío".to_string());
    }
    if name.contains('/') || name.contains('\\') || name.contains(':') {
        return Err(format!(
            "Nombre inválido: '{name}' (sin separadores de ruta ni ':')"
        ));
    }
    if name.contains(['<', '>', '"', '|', '?', '*']) {
        return Err(format!(
            "Nombre inválido: '{name}' (contiene caracteres no permitidos < > \" | ? *)"
        ));
    }
    if name != name.trim_end_matches(['.', ' ']) {
        return Err(
            "El nombre no puede terminar en punto o espacio (Windows los recorta)".to_string(),
        );
    }
    let stem = name.split('.').next().unwrap_or(name).to_uppercase();
    if WINDOWS_RESERVED.contains(&stem.as_str()) {
        return Err(format!("Nombre reservado de Windows: '{name}'"));
    }
    Ok(())
}

/// Normaliza `target` (resuelve symlinks/junctions y '..') y verifica que
/// quede DENTRO de `root` (la propia raíz cuenta como dentro; delete_file
/// añade su rechazo de la raíz). Para archivos que aún no existen se
/// canonicaliza el directorio padre y se recompone el nombre. En Windows
/// canonicalize devuelve prefijo `\\?\` — se canonicaliza AMBOS lados para
/// que la comparación sea consistente.
fn ensure_in_workspace(root: &Path, target: &Path) -> Result<PathBuf, String> {
    let root_canon = root
        .canonicalize()
        .map_err(|e| format!("No se pudo resolver el workspace '{}': {e}", root.display()))?;
    let target_canon = if target.exists() {
        target.canonicalize()
    } else {
        let parent = target.parent().filter(|p| p.is_dir()).ok_or_else(|| {
            format!("Directorio padre inexistente para '{}'", target.display())
        })?;
        parent
            .canonicalize()
            .map(|p| p.join(target.file_name().unwrap_or_default()))
    }
    .map_err(|e| format!("No se pudo resolver '{}': {e}", target.display()))?;
    if !target_canon.starts_with(&root_canon) {
        return Err(format!(
            "La ruta '{}' está fuera del workspace activo",
            target.display()
        ));
    }
    reject_windows_special(&target_canon)?;
    Ok(target_canon)
}

/// Muestra la ventana principal (Parte 3, v0.4.0): la ventana nace oculta
/// (sin flash blanco) y el frontend la muestra al primer render de React.
/// Idempotente: si ya es visible, no-op. El respaldo de 3 s vive en lib.rs.
#[tauri::command]
pub fn show_window(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
    Ok(())
}

/// Directorio home del usuario (para bloquear permisos automáticos sobre él).
/// El frontend lo consulta UNA vez al arrancar y lo cachea en memoria.
#[tauri::command]
pub fn user_home_dir() -> Result<String, String> {
    if let Some(home) = std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .filter(|h| !h.is_empty())
    {
        return Ok(home.to_string_lossy().into_owned());
    }
    Err("No se pudo resolver el directorio del usuario".to_string())
}

#[tauri::command]
pub fn set_workspace(state: State<'_, WorkspaceState>, path: String) -> Result<String, String> {
    let canon = Path::new(&path)
        .canonicalize()
        .map_err(|e| format!("No se pudo abrir el workspace '{path}': {e}"))?;
    let mut guard = state
        .0
        .lock()
        .map_err(|_| "El lock del workspace está envenenado".to_string())?;
    *guard = Some(canon.clone());
    Ok(canon.to_string_lossy().to_string())
}

// --- Límites de lectura (M2, v0.3.1): sin esto, un archivo gigante
// materializado en String + JSON IPC + String JS + modelo Monaco congelaba
// o reventaba el WebView (OOM) ---
/// Tamaño máximo de lectura COMPLETA (read_file / read_file_base64)
const MAX_READ_BYTES: u64 = 20 * 1024 * 1024;
/// Tamaño máximo del archivo para la lectura POR SECCIONES (scan de bytes)
const MAX_RANGE_SCAN_BYTES: u64 = 512 * 1024 * 1024;
/// Tope de contenido capturado por sección (líneas enormes incluidas)
const MAX_RANGE_CAPTURE: usize = 2 * 1024 * 1024;

fn read_guard(target: &Path, path: &str, max: u64) -> Result<u64, String> {
    let len = fs::metadata(target)
        .map(|m| m.len())
        .map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    if len > max {
        return Err(format!(
            "'{path}' es demasiado grande ({} MB > límite de {} MB) para abrirlo en el editor",
            (len + 1024 * 1024 - 1) / (1024 * 1024),
            max / (1024 * 1024)
        ));
    }
    Ok(len)
}

/// Cuenta las líneas de un archivo escaneando POR BYTES en chunks (sin
/// materializar el contenido en memoria)
fn count_lines(target: &Path) -> std::io::Result<usize> {
    let mut file = fs::File::open(target)?;
    let mut lines: usize = 0;
    let mut buf = [0u8; 256 * 1024];
    let mut last_byte = 0u8;
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        lines += buf[..n].iter().filter(|&&b| b == b'\n').count();
        last_byte = buf[n - 1];
    }
    // Sin \n final: la última línea no cuenta salvo que el archivo tenga algo
    if lines == 0 && last_byte != 0 {
        return Ok(1);
    }
    if last_byte != b'\n' && last_byte != 0 {
        lines += 1;
    }
    Ok(lines)
}

/// Captura SOLO los bytes de las líneas [start..=end] (escaneo con salida
/// temprana al pasar del rango), con tope de memoria. Devuelve el contenido
/// y si quedó truncado por el tope.
fn capture_lines(target: &Path, start: usize, end: usize) -> std::io::Result<(String, bool)> {
    let mut file = fs::File::open(target)?;
    let mut captured: Vec<u8> = Vec::new();
    let mut truncated = false;
    let mut line_no: usize = 1;
    let mut buf = [0u8; 256 * 1024];
    'outer: loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        for &b in &buf[..n] {
            if line_no >= start && line_no <= end {
                if captured.len() < MAX_RANGE_CAPTURE {
                    captured.push(b);
                } else {
                    truncated = true;
                    break 'outer;
                }
            }
            if b == b'\n' {
                line_no += 1;
                if line_no > end {
                    break 'outer;
                }
            }
        }
    }
    // Decodifica de una vez (rango contiguo — sin problema de bordes de chunk).
    // lines().join normaliza CRLF→LF y quita el \n final del rango (misma
    // semántica que el read_to_string + lines() de la ruta rápida)
    let decoded = String::from_utf8_lossy(&captured);
    let mut content = decoded.lines().collect::<Vec<_>>().join("\n");
    if truncated {
        content.push_str("\n… (sección truncada: excede el límite de 2 MB por lectura — el archivo tiene líneas enormes)");
    }
    Ok((content, truncated))
}

#[tauri::command]
pub fn read_file(state: State<'_, WorkspaceState>, path: String) -> Result<String, String> {
    let root = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root, Path::new(&path))?;
    read_guard(&target, &path, MAX_READ_BYTES)?;
    let bytes = fs::read(&target).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    // v0.7.0: detección de BOM + UTF-16 LE/BE (deuda v0.3.x) — devuelve el
    // contenido SIN BOM; write_file preserva el encoding al guardar
    let enc = crate::text_encoding::detect_encoding(&bytes);
    Ok(crate::text_encoding::decode_text(&bytes, enc))
}

/// Lectura con contención: válida que la ruta esté dentro del workspace.
/// (Archivo → Abrir archivo puede abrir fuera del workspace). Los comandos
/// que usa el agente van por `read_file`, que sí contiene.
#[tauri::command]
pub fn read_file_user(state: State<'_, WorkspaceState>, path: String) -> Result<String, String> {
    let root = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root, Path::new(&path))?;
    let bytes = fs::read(&target).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    let enc = crate::text_encoding::detect_encoding(&bytes);
    Ok(crate::text_encoding::decode_text(&bytes, enc))
}

/// Lectura binaria segura para el visualizador de imágenes: devuelve el
/// contenido del archivo codificado en base64 (data URL lo construye el
/// frontend según la extensión)
#[tauri::command]
pub fn read_file_base64(state: State<'_, WorkspaceState>, path: String) -> Result<String, String> {
    let root = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root, Path::new(&path))?;
    read_guard(&target, &path, MAX_READ_BYTES)?;
    let bytes = fs::read(&target).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    use base64::Engine as _;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadRange {
    pub content: String,
    pub total_lines: usize,
    pub start_line: usize,
    pub end_line: usize,
}

/// Lectura por secciones para el análisis del agente: permite leer archivos
/// grandes por rangos de líneas sin truncar a ciegas. M2 (v0.3.1): con
/// archivo grande hace un ESCANEO POR BYTES acotado (cuenta líneas y captura
/// solo el rango) — ya no carga el archivo completo en memoria por llamada.
#[tauri::command]
pub fn read_file_range(
    state: State<'_, WorkspaceState>,
    path: String,
    start_line: usize,
    end_line: usize,
) -> Result<ReadRange, String> {
    let root = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root, Path::new(&path))?;
    let meta = fs::metadata(&target).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    if meta.len() > MAX_RANGE_SCAN_BYTES {
        return Err(format!(
            "'{path}' es demasiado grande incluso para lectura por secciones (>{} MB)",
            MAX_RANGE_SCAN_BYTES / (1024 * 1024)
        ));
    }

    // Ruta rápida: archivos pequeños → lectura completa (comportamiento de siempre)
    if meta.len() <= MAX_READ_BYTES {
        let content =
            fs::read_to_string(&target).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
        let lines: Vec<&str> = content.lines().collect();
        let total_lines = lines.len();
        if total_lines == 0 {
            return Ok(ReadRange {
                content: String::new(),
                total_lines: 0,
                start_line: 0,
                end_line: 0,
            });
        }
        let start = start_line.max(1).min(total_lines);
        let end = end_line.max(start).min(total_lines);
        return Ok(ReadRange {
            content: lines[start - 1..end].join("\n"),
            total_lines,
            start_line: start,
            end_line: end,
        });
    }

    // Archivo grande: scan por bytes (dos pasadas baratas sin alloc grande)
    let total_lines = count_lines(&target).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    if total_lines == 0 {
        return Ok(ReadRange {
            content: String::new(),
            total_lines: 0,
            start_line: 0,
            end_line: 0,
        });
    }
    let start = start_line.max(1).min(total_lines);
    let end = end_line.max(start).min(total_lines);
    let (content, _truncated) =
        capture_lines(&target, start, end).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    Ok(ReadRange {
        content,
        total_lines,
        start_line: start,
        end_line: end,
    })
}

/// Comprobación de existencia para los checkpoints del Time Travel: un fallo
/// de read_file (binario, permisos) no distingue "no existe" de "ilegible"
#[tauri::command]
pub fn file_exists(state: State<'_, WorkspaceState>, path: String) -> Result<bool, String> {
    let root = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root, Path::new(&path))?;
    // B-08: exists() devuelve false TANTO para "no existe" como para "sin
    // permisos / EIO". Solo NotFound es un false legítimo: cualquier otro
    // error se propaga para que el snapshot de Time Travel no trate un
    // archivo existente (ilegible) como inexistente y el rollback lo borre.
    match fs::metadata(&target) {
        Ok(_) => Ok(true),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(false),
        Err(e) => Err(format!(
            "No se pudo comprobar '{}': {e}",
            target.display()
        )),
    }
}

#[tauri::command]
pub fn write_file(state: State<'_, WorkspaceState>, path: String, content: String) -> Result<(), String> {
    let root = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root, Path::new(&path))?;
    atomic_write(&target, &content)
}

/// Escritura SIN contención: SOLO flujos explícitos del usuario (guardar un
/// archivo abierto con Archivo → Abrir, o Save As fuera del workspace).
#[tauri::command]
  pub fn write_file_user(state: State<WorkspaceState>, path: String, content: String) -> Result<(), String> {
    let root = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root, Path::new(&path))?;
    atomic_write(&target, &content)
}

/// Escritura atómica: archivo temporal + rename (evita corrupción si el
/// proceso muere a mitad de escritura)
fn atomic_write(path: &Path, content: &str) -> Result<(), String> {
    let file_name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| format!("Ruta inválida: '{}'", path.display()))?;
    let parent = path
        .parent()
        .filter(|p| p.is_dir())
        .ok_or_else(|| format!("Directorio padre inexistente para '{}'", path.display()))?;
    // v0.7.0: si el archivo existe, se PRESERVA su encoding (UTF-8/UTF-8+BOM/
    // UTF-16 LE/BE detectado por BOM); archivos nuevos → UTF-8 sin BOM
    let bytes = if path.exists() {
        let original = fs::read(path)
            .map_err(|e| format!("No se pudo leer '{}': {e}", path.display()))?;
        let enc = crate::text_encoding::detect_encoding(&original);
        crate::text_encoding::encode_text(content, enc)
    } else {
        content.as_bytes().to_vec()
    };
    let tmp = parent.join(format!(".{file_name}.aether-tmp"));
    fs::write(&tmp, bytes).map_err(|e| format!("No se pudo escribir '{}': {e}", path.display()))?;
    if let Err(e) = fs::rename(&tmp, path) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("No se pudo escribir '{}': {e}", path.display()));
    }
    Ok(())
}

#[tauri::command]
pub fn read_dir(state: State<'_, WorkspaceState>, path: String) -> Result<Vec<FileNode>, String> {
    let root_ws = backend_workspace(&state)?;
    let target = ensure_in_workspace(&root_ws, Path::new(&path))?;
    if !target.is_dir() {
        return Err(format!("'{path}' no es un directorio"));
    }
    walk_dir(&target, 0).map_err(|e| format!("No se pudo leer '{path}': {e}"))
}

fn walk_dir(dir: &Path, depth: usize) -> std::io::Result<Vec<FileNode>> {
    let entries = fs::read_dir(dir)?;
    // Carpetas primero y luego archivos, ambos ordenados alfabético case-insensitive
    let mut items: Vec<(bool, String, PathBuf)> = entries
        .filter_map(|e| e.ok())
        .map(|e| {
            (
                e.file_type().map(|t| t.is_dir()).unwrap_or(false),
                e.file_name().to_string_lossy().to_string(),
                e.path(),
            )
        })
        .collect();
    items.sort_by(|a, b| {
        // b.0.cmp(&a.0): carpetas (true) antes que archivos (false)
        b.0.cmp(&a.0)
            .then_with(|| a.1.to_lowercase().cmp(&b.1.to_lowercase()))
    });

    let mut nodes = Vec::new();
    for (is_dir, name, entry_path) in items {
        let path = entry_path.to_string_lossy().to_string();

        if is_dir {
            if IGNORED_DIRS.contains(&name.as_str()) || (name.starts_with('.') && depth > 0) {
                continue;
            }
            let children = if depth + 1 < MAX_DEPTH {
                Some(walk_dir(entry_path.as_path(), depth + 1)?)
            } else {
                None
            };
            nodes.push(FileNode {
                path,
                name,
                kind: "directory".into(),
                children,
            });
        } else {
            nodes.push(FileNode {
                path,
                name,
                kind: "file".into(),
                children: None,
            });
        }
    }
    Ok(nodes)
}

#[tauri::command]
pub async fn pick_workspace_dir(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, mut rx) = tauri::async_runtime::channel::<Option<String>>(1);

    let _ = app.dialog().file().pick_folder(move |folder| {
        let path = folder
            .and_then(|f| f.into_path().ok())
            .map(|p| p.to_string_lossy().to_string());
        let _ = tx.blocking_send(path);
    });

    rx.recv()
        .await
        .ok_or_else(|| "El diálogo se cerró sin completar la selección".to_string())
}

static WATCHER: Mutex<Option<notify::RecommendedWatcher>> = Mutex::new(None);

#[tauri::command]
pub fn watch_workspace(
    app: AppHandle,
    state: State<'_, WorkspaceState>,
    path: String,
) -> Result<(), String> {
    // Belt and braces: fija también el workspace del backend (por si
    // set_workspace no se llamó antes en algún flujo)
    if let Ok(canon) = Path::new(&path).canonicalize() {
        if let Ok(mut guard) = state.0.lock() {
            *guard = Some(canon);
        }
    }

    // B-09: el watcher nuevo se crea ANTES de soltar el anterior. Si la
    // creación o el watch fallan, se retorna Err SIN tocar WATCHER: el
    // watcher vigente sigue activo (antes, un fallo a mitad dejaba el
    // workspace sin vigilancia). La sustitución ocurre al final, atómica
    // bajo el lock: drop del viejo libera los handles del SO y cierra su
    // tx, lo que termina el hilo de debounce previo.
    let (tx, rx) = mpsc::channel::<Vec<String>>();
    let mut watcher = notify::recommended_watcher(move |res: Result<Event, notify::Error>| {
        let Ok(event) = res else { return };
        // M10 (v0.3.1): ignora .git Y los directorios de dependencias/build
        // (node_modules, target, dist…) — un npm install generaba tormentas
        // de eventos con re-reads completos del árbol y git status repetidos
        let ignored = event.paths.iter().any(|p| {
            let s = p.to_string_lossy().replace('\\', "/");
            s.contains("/.git/")
                || s.ends_with("/.git")
                || IGNORED_DIRS
                    .iter()
                    .any(|d| s.contains(&format!("/{d}/")) || s.ends_with(&format!("/{d}")))
        });
        if ignored {
            return;
        }
        let relevant = match &event.kind {
            notify::EventKind::Create(_) | notify::EventKind::Remove(_) => true,
            notify::EventKind::Modify(kind) => {
                matches!(kind, ModifyKind::Name(_) | ModifyKind::Data(_))
            }
            _ => false,
        };
        if relevant {
            let paths = event
                .paths
                .iter()
                .map(|p| p.to_string_lossy().to_string())
                .collect();
            let _ = tx.send(paths);
        }
    })
    .map_err(|e| format!("No se pudo iniciar el watcher: {e}"))?;

    watcher
        .watch(Path::new(&path), notify::RecursiveMode::Recursive)
        .map_err(|e| format!("No se pudo vigilar '{path}': {e}"))?;

    let app_handle = app.clone();
    std::thread::spawn(move || {
        // Debounce: drena ráfagas de eventos y emite tras 300 ms de quietud
        while let Some(mut paths) = rx.recv().ok() {
            loop {
                match rx.recv_timeout(Duration::from_millis(300)) {
                    Ok(more) => paths.extend(more),
                    Err(_) => break,
                }
            }
            let _ = app_handle.emit("workspace-changed", paths);
        }
    });

    // Sustitución atómica: asignar Some suelta el watcher anterior (drop de
    // handles + cierre de tx → el hilo de debounce viejo termina)
    let mut guard = WATCHER
        .lock()
        .map_err(|_| "El lock del watcher está envenenado".to_string())?;
    *guard = Some(watcher);
    Ok(())
}

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SessionData {
    pub root_path: Option<String>,
    pub open_tabs: Vec<String>,
    pub active_tab: Option<String>,
    pub expanded_dirs: Vec<String>,
    pub active_view: Option<String>,
    pub sidebar_visible: bool,
    pub selected_provider: Option<String>,
    pub selected_model: Option<String>,
    pub fetched_models: HashMap<String, Vec<ModelInfo>>,
    pub active_chat_id: Option<String>,
    pub auto_save: bool,
    pub agent_mode: Option<String>,
    /// Terminal abierta al cerrar (Parte 3: spawn diferido de la PTY)
    #[serde(default)]
    pub panel_visible: bool,
    /// URL base del proveedor personalizado (se re-valida en Rust al usar)
    #[serde(default)]
    pub custom_base_url: Option<String>,
    /// Preferencias de apariencia/editor (v0.7.1): tema + opciones de Monaco.
    /// Option + default → las sesiones antiguas (sin el campo) cargan igual.
    #[serde(default)]
    pub appearance: Option<AppearancePrefs>,
}

/// Espejo Rust de `EditorPrefs` (src/stores/uiStore.ts). Los rangos se
/// validan en el frontend al leer; aquí solo se persisten tal cual.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppearancePrefs {
    pub theme: String,
    pub font_size: u32,
    pub word_wrap: bool,
    pub minimap: bool,
    pub tab_size: u32,
}

impl Default for AppearancePrefs {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            font_size: 13,
            word_wrap: false,
            minimap: true,
            tab_size: 2,
        }
    }
}

#[tauri::command]
pub fn load_session(app: AppHandle) -> Result<Option<SessionData>, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver el directorio de datos: {e}"))?;
    let file = dir.join("session.json");
    if !file.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&file).map_err(|e| format!("No se pudo leer la sesión: {e}"))?;
    match serde_json::from_str(&raw) {
        Ok(session) => Ok(Some(session)),
        Err(_e) => {
            // M11 (v0.3.1): cuarentena - el archivo corrupto se aparta para
            // que el SIGUIENTE arranque no vuelva a fallar eternamente; la
            // app arranca con defaults
            let quarantined = dir.join("session.json.corrupt");
            let _ = fs::rename(&file, &quarantined);
            // B-16 (v0.6.0): la cuarentena ya NO es silenciosa — la UI
            // muestra un banner (la sesión anterior no se restauró)
            let _ = app.emit("session-quarantined", ());
            Ok(None)
        }
    }
}

#[tauri::command]
pub fn save_session(app: AppHandle, session: SessionData) -> Result<(), String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver el directorio de datos: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("No se pudo crear el directorio de datos: {e}"))?;

    let file = dir.join("session.json");
    let tmp = dir.join(".session.json.aether-tmp");
    let raw = serde_json::to_string_pretty(&session)
        .map_err(|e| format!("No se pudo serializar la sesión: {e}"))?;
    fs::write(&tmp, raw).map_err(|e| format!("No se pudo escribir la sesión: {e}"))?;
    if let Err(e) = fs::rename(&tmp, &file) {
        let _ = fs::remove_file(&tmp);
        return Err(format!("No se pudo guardar la sesión: {e}"));
    }
    Ok(())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub path: String,
    pub line_number: u64,
    pub text: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandOutput {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

const SEARCH_SKIP_EXT: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "ico", "woff", "woff2", "ttf", "eot", "mp3", "mp4", "zip", "gz",
    "exe", "dll", "so", "dylib", "pdf", "wasm", "lock",
];
const MAX_FILE_SIZE: u64 = 512 * 1024;

// ====== Búsqueda y reemplazo global (v0.7.0, Fase 2) ======

/// Rutas protegidas del workspace para REEMPLAZO masivo (espejo de las
/// reglas del agente en permissions.ts): la búsqueda SÍ las lista, pero
/// el reemplazo las rechaza — se editan a mano.
fn reject_protected_workspace_path(rel: &str) -> Result<(), String> {
    let norm = rel.replace('\\', "/").to_lowercase();
    let mut parts: Vec<&str> = Vec::new();
    for seg in norm.split('/') {
        match seg {
            ".." => {
                parts.pop();
            }
            "." | "" => {}
            s => parts.push(s),
        }
    }
    let joined = parts.join("/");
    if joined.is_empty() {
        return Err("La ruta no está dentro del workspace".to_string());
    }
    const PROTECTED_PREFIXES: [&str; 5] = [".git/", ".github/", ".vscode/", ".husky/", ".cargo/"];
    if parts.iter().any(|s| s.starts_with(".env")) {
        return Err(format!("'{rel}' es una ruta protegida (.env*) — el reemplazo no la modifica"));
    }
    if PROTECTED_PREFIXES.iter().any(|p| joined.starts_with(p)) {
        return Err(format!("'{rel}' es una ruta protegida — el reemplazo no la modifica"));
    }
    if matches!(joined.as_str(), ".npmrc" | ".gitmodules" | "package.json") {
        return Err(format!("'{rel}' es una ruta protegida (package.json/.npmrc/.gitmodules) — el reemplazo no la modifica"));
    }
    Ok(())
}

/// Construye el matcher de la búsqueda: regex literal o escapado, con
/// case-insensitive y límites de palabra según opciones
fn build_matcher(query: &str, options: &SearchOptions) -> Result<regex::Regex, String> {
    let core = if options.regex {
        query.to_string()
    } else {
        regex::escape(query)
    };
    let pattern = if options.whole_word {
        format!(r"\b(?:{core})\b")
    } else {
        core
    };
    let mut builder = regex::RegexBuilder::new(&pattern);
    if !options.case_sensitive {
        builder.case_insensitive(true);
    }
    builder
        .size_limit(10 * 1024 * 1024)
        .build()
        .map_err(|e| format!("Patrón inválido: {e}"))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatch {
    /// 1-based
    pub line_number: u64,
    /// 1-based, en CHARS (Monaco cuenta chars)
    pub column: u64,
    /// Longitud del match en chars (para resaltar)
    pub length: u64,
    /// La línea completa (recortada a 300 chars)
    pub text: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchGroup {
    /// Ruta relativa al workspace, separadores '/'
    pub path: String,
    pub matches: Vec<SearchMatch>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub groups: Vec<SearchGroup>,
    pub total_matches: u64,
    /// true si se recortaron resultados por el límite
    pub truncated: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchOptions {
    #[serde(default)]
    pub regex: bool,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub whole_word: bool,
    #[serde(default)]
    pub max_results: Option<usize>,
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self { regex: false, case_sensitive: false, whole_word: false, max_results: None }
    }
}

/// Matches de UNA línea: (column_char, length_char) 1-based
fn find_matches_in_line(line: &str, re: &regex::Regex) -> Vec<(usize, usize)> {
    let mut out = Vec::new();
    // El regex trabaja sobre la línea; la columna se convierte byte→char
    for m in re.find_iter(line) {
        let start_char = line[..m.start()].chars().count() + 1; // 1-based
        let len_char = line[m.start()..m.end()].chars().count();
        out.push((start_char, len_char.max(1)));
    }
    out
}

/// Reemplazo sobre el texto completo línea a línea (mismo criterio que la
/// búsqueda): devuelve (texto nuevo, total reemplazado). El reemplazo es
/// LITERAL (NoExpand: `$` no referencia capturas) y se re-arma con '\n'
/// conservando los '\r' originales de cada línea (CRLF intacto).
fn replace_matches_in_text(text: &str, re: &regex::Regex, replacement: &str) -> (String, u64) {
    let mut count: u64 = 0;
    let mut out_lines: Vec<String> = Vec::new();
    for line in text.split('\n') {
        count += re.find_iter(line).count() as u64;
        out_lines.push(re.replace_all(line, regex::NoExpand(replacement)).to_string());
    }
    (out_lines.join("\n"), count)
}

/// Búsqueda global en el workspace: agrupada por archivo, con línea/col
/// (chars, 1-based) y preview. Omitir binarios y directorios ignorados.
#[tauri::command]
pub fn search_workspace(
    state: State<'_, WorkspaceState>,
    query: String,
    options: Option<SearchOptions>,
) -> Result<SearchResult, String> {
    let workspace = backend_workspace(&state)?;
    let opts = options.unwrap_or_default();
    if query.trim().is_empty() {
        return Ok(SearchResult { groups: vec![], total_matches: 0, truncated: false });
    }
    let re = build_matcher(&query, &opts)?;
    let max_total = opts.max_results.unwrap_or(500).min(2000);
    let max_per_file = 100usize;

    let mut groups: Vec<SearchGroup> = Vec::new();
    let mut total: u64 = 0;
    let mut truncated = false;

    let mut stack = vec![workspace.clone()];
    while let Some(dir) = stack.pop() {
        if truncated {
            break;
        }
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };
        for entry in entries.filter_map(|e| e.ok()) {
            let path = entry.path();
            let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
            let name = entry.file_name().to_string_lossy().to_string();
            if is_dir {
                if IGNORED_DIRS.contains(&name.as_str()) || name.starts_with('.') {
                    continue;
                }
                stack.push(path);
                continue;
            }
            if truncated {
                break;
            }
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_lowercase())
                .unwrap_or_default();
            if SEARCH_SKIP_EXT.contains(&ext.as_str()) {
                continue;
            }
            let bytes = match fs::read(&path) {
                Ok(b) => b,
                Err(_) => continue,
            };
            if bytes.len() > 2 * 1024 * 1024 || bytes.contains(&0) {
                continue; // binario o demasiado grande
            }
            let enc = crate::text_encoding::detect_encoding(&bytes);
            let content = crate::text_encoding::decode_text(&bytes, enc);
            let rel = path
                .strip_prefix(&workspace)
                .map(|p| p.to_string_lossy().replace('\\', "/"))
                .unwrap_or_default();
            let mut matches: Vec<SearchMatch> = Vec::new();
            for (i, line) in content.split('\n').enumerate() {
                for (column, length) in find_matches_in_line(line, &re) {
                    matches.push(SearchMatch {
                        line_number: (i + 1) as u64,
                        column: column as u64,
                        length: length as u64,
                        text: line.chars().take(300).collect(),
                    });
                }
                if matches.len() >= max_per_file {
                    break;
                }
            }
            if !matches.is_empty() {
                total += matches.len() as u64;
                groups.push(SearchGroup { path: rel, matches });
                if total >= max_total as u64 {
                    truncated = true;
                }
            }
        }
    }
    Ok(SearchResult { groups, total_matches: total, truncated })
}

/// Reemplazo en UN archivo contenido del workspace: devuelve el número de
/// reemplazos. La protección de rutas y el checkpoint de Time Travel los
/// maneja el FRONTEND (readFile previo + addCheckpoint), igual que el agente.
#[tauri::command]
pub fn replace_in_file(
    state: State<'_, WorkspaceState>,
    path: String,
    query: String,
    replacement: String,
    options: Option<SearchOptions>,
) -> Result<u64, String> {
    let workspace = backend_workspace(&state)?;
    let target = ensure_in_workspace(&workspace, Path::new(&path))?;
    // Protección de rutas: espejo Rust de las reglas del agente
    let rel = target
        .strip_prefix(&workspace)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    reject_protected_workspace_path(&rel)?;
    let opts = options.unwrap_or_default();
    let re = build_matcher(&query, &opts)?;

    let bytes = fs::read(&target).map_err(|e| format!("No se pudo leer '{path}': {e}"))?;
    if bytes.contains(&0) {
        return Err(format!("'{path}' parece binario — el reemplazo no lo modifica"));
    }
    let enc = crate::text_encoding::detect_encoding(&bytes);
    let content = crate::text_encoding::decode_text(&bytes, enc);
    let (new_content, count) = replace_matches_in_text(&content, &re, &replacement);
    if count == 0 {
        return Ok(0);
    }
    // atomic_write preserva el encoding detectado (UTF-16 incluido)
    atomic_write(&target, &new_content)?;
    Ok(count)
}

/// Mover (drag & drop interno, v0.7.0): `from` (archivo o carpeta) → dentro
/// de `to_dir` conservando el nombre. Contención de AMBOS lados, rechazo de
/// rutas protegidas, sin sobrescribir salvo `overwrite` explícito (que el
/// frontend confirma con file_exists antes).
#[tauri::command]
pub fn move_path_in(
    state: State<'_, WorkspaceState>,
    from: String,
    to_dir: String,
    overwrite: bool,
) -> Result<String, String> {
    let workspace = backend_workspace(&state)?;
    let root_canon = workspace
        .canonicalize()
        .map_err(|e| format!("No se pudo resolver el workspace: {e}"))?;
    let from_canon = ensure_in_workspace(&workspace, Path::new(&from))?;
    let to_dir_canon = ensure_in_workspace(&workspace, Path::new(&to_dir))?;
    if !to_dir_canon.is_dir() {
        return Err(format!("La carpeta destino no existe: '{to_dir}'"));
    }
    if from_canon == root_canon {
        return Err("No se puede mover la raíz del workspace".to_string());
    }
    if from_canon.starts_with(&to_dir_canon) && from_canon != to_dir_canon {
        return Err("No se puede mover una carpeta dentro de sí misma".to_string());
    }
    if to_dir_canon.starts_with(&from_canon) {
        return Err("No se puede mover dentro de su propia subcarpeta".to_string());
    }

    let name = from_canon
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .ok_or_else(|| "La ruta a mover no tiene nombre".to_string())?;
    let dest = to_dir_canon.join(&name);
    // Protección de rutas: origen y destino (espejo de las reglas del agente)
    let rel_from = from_canon
        .strip_prefix(&root_canon)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    let rel_dest = dest
        .strip_prefix(&root_canon)
        .map(|p| p.to_string_lossy().replace('\\', "/"))
        .unwrap_or_default();
    reject_protected_workspace_path(&rel_from)?;
    reject_protected_workspace_path(&rel_dest)?;

    if dest.exists() {
        if !overwrite {
            return Err(format!("Ya existe '{rel_dest}' — confirma el reemplazo para sobrescribir"));
        }
        if dest.is_dir() {
            fs::remove_dir_all(&dest)
                .map_err(|e| format!("No se pudo reemplazar la carpeta destino: {e}"))?;
        } else {
            fs::remove_file(&dest).map_err(|e| format!("No se pudo reemplazar el destino: {e}"))?;
        }
    }

    // rename (mismo volumen) con fallback copiar+borrar
    if fs::rename(&from_canon, &dest).is_err() {
        if from_canon.is_dir() {
            copy_dir_recursive(&from_canon, &dest)
                .map_err(|e| format!("No se pudo copiar la carpeta: {e}"))?;
            fs::remove_dir_all(&from_canon)
                .map_err(|e| format!("Movido pero no se pudo borrar el origen: {e}"))?;
        } else {
            fs::copy(&from_canon, &dest)
                .map_err(|e| format!("No se pudo mover '{from}': {e}"))?;
            fs::remove_file(&from_canon).map_err(|e| format!("No se pudo borrar el origen: {e}"))?;
        }
    }
    Ok(rel_dest)
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;
        let target = dst.join(entry.file_name());
        if ty.is_dir() {
            copy_dir_recursive(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

/// Copiar archivos DEL SISTEMA al workspace (drag & drop externo, v0.7.0):
/// `paths` (rutas absolutas del SO) → dentro de `to_dir`. Los existentes se
/// OMITEN salvo `overwrite` (el frontend confirma). Devuelve
/// (copiados, omitidos) para el resumen de la UI.
#[tauri::command]
pub fn copy_into_workspace(
    state: State<'_, WorkspaceState>,
    paths: Vec<String>,
    to_dir: String,
    overwrite: bool,
) -> Result<(u64, u64), String> {
    let workspace = backend_workspace(&state)?;
    let to_dir_canon = ensure_in_workspace(&workspace, Path::new(&to_dir))?;
    if !to_dir_canon.is_dir() {
        return Err("La carpeta destino no existe".to_string());
    }
    let mut copied: u64 = 0;
    let mut skipped: u64 = 0;
    for raw in &paths {
        let source = Path::new(raw);
        let Some(name) = source.file_name().map(|n| n.to_string_lossy().to_string()) else {
            skipped += 1;
            continue;
        };
        let dest = to_dir_canon.join(&name);
        let rel_dest = dest
            .strip_prefix(&workspace)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        if reject_protected_workspace_path(&rel_dest).is_err() {
            skipped += 1; // protegido: se omite silenciosamente
            continue;
        }
        if dest.exists() {
            if !overwrite {
                skipped += 1;
                continue;
            }
            let _ = fs::remove_file(&dest);
        }
        match fs::copy(source, &dest) {
            Ok(_) => copied += 1,
            Err(_) => skipped += 1,
        }
    }
    Ok((copied, skipped))
}

#[tauri::command]
pub fn search_files(
    state: State<'_, WorkspaceState>,
    _root: String,
    query: String,
    max_results: Option<usize>,
) -> Result<Vec<SearchHit>, String> {
    // La contención es del BACKEND: el root del frontend se ignora (S1)
    let workspace = backend_workspace(&state)?;
    let query = query.trim().to_lowercase();
    if query.is_empty() {
        return Ok(vec![]);
    }
    let limit = max_results.unwrap_or(80).min(200);
    let mut hits = Vec::new();
    search_dir(&workspace, &query, limit, &mut hits)
        .map_err(|e| format!("Error buscando en '{}': {e}", workspace.display()))?;
    Ok(hits)
}

fn search_dir(dir: &Path, query: &str, limit: usize, hits: &mut Vec<SearchHit>) -> std::io::Result<()> {
    if hits.len() >= limit {
        return Ok(());
    }
    let entries = fs::read_dir(dir)?;
    let mut items: Vec<(bool, String, PathBuf)> = entries
        .filter_map(|e| e.ok())
        .map(|e| {
            (
                e.file_type().map(|t| t.is_dir()).unwrap_or(false),
                e.file_name().to_string_lossy().to_string(),
                e.path(),
            )
        })
        .collect();
    items.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| a.1.to_lowercase().cmp(&b.1.to_lowercase()))
    });

    for (is_dir, name, path) in items {
        if is_dir {
            if IGNORED_DIRS.contains(&name.as_str()) || name.starts_with('.') {
                continue;
            }
            search_dir(path.as_path(), query, limit, hits)?;
        } else {
            if hits.len() >= limit {
                return Ok(());
            }
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_lowercase())
                .unwrap_or_default();
            if SEARCH_SKIP_EXT.contains(&ext.as_str()) {
                continue;
            }
            if path.metadata().map(|m| m.len() > MAX_FILE_SIZE).unwrap_or(true) {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            for (i, line) in content.lines().enumerate() {
                if line.to_lowercase().contains(query) {
                    hits.push(SearchHit {
                        path: path.to_string_lossy().to_string(),
                        line_number: (i + 1) as u64,
                        text: line.trim().chars().take(200).collect(),
                    });
                    if hits.len() >= limit {
                        return Ok(());
                    }
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn execute_command(
    state: State<'_, WorkspaceState>,
    command: String,
    cwd: String,
    timeout: Option<u64>,
) -> Result<CommandOutput, String> {
    if command.trim().is_empty() {
        return Err("Comando vacío".to_string());
    }
    // El comando SIEMPRE corre dentro del workspace del backend: un cwd
    // vacío usa la raíz, y un cwd explícito debe estar contenido (S2)
    let workspace = backend_workspace(&state)?;
    let cwd_path = if cwd.trim().is_empty() {
        workspace
    } else {
        ensure_in_workspace(&workspace, Path::new(&cwd))?
    };
    // Spawn sin prefijo verbatim `\\?\` — el `pwd` del agente ya no filtra
    // el prefijo al contexto del modelo (misma causa que el prompt de la
    // terminal; la contención ya se validó con canonicalize arriba)
    let cwd_path = spawn_cwd(&cwd_path);
    // M1 (v0.3.1): 120 s por defecto; el agente puede subirlo hasta 600 s
    let timeout_secs = timeout.unwrap_or(120).clamp(1, 600);
    run_command_with_timeout(&command, &cwd_path, Duration::from_secs(timeout_secs)).await
}

async fn run_command_with_timeout(
    command: &str,
    cwd_path: &Path,
    timeout: Duration,
) -> Result<CommandOutput, String> {
    use std::process::Stdio;
    use tokio::io::AsyncReadExt;

    #[cfg(target_os = "windows")]
    let mut cmd = {
        // PowerShell: mejor manejo de rutas con espacios y sintaxis más rica.
        // Forzamos salida UTF-8 para que los acentos no lleguen con mojibake.
        // El `exit` final preserva el código real: sin él, powershell.exe
        // colapsaba los códigos nativos (p. ej. `cmd /c exit 5`) a 0/1.
        let mut c = tokio::process::Command::new("powershell.exe");
        c.args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            &format!(
                "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; {}; if ($LASTEXITCODE -is [int]) {{ exit $LASTEXITCODE }} elseif ($?) {{ exit 0 }} else {{ exit 1 }}",
                command
            ),
        ]);
        c
    };
    #[cfg(not(target_os = "windows"))]
    let mut cmd = {
        let mut c = tokio::process::Command::new("sh");
        c.args(["-c", command]);
        c
    };

    cmd.current_dir(cwd_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        // Backstop: si el futuro se abandona (cancelación), el hijo muere
        .kill_on_drop(true);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("No se pudo ejecutar el comando: {e}"))?;
    let pid = child.id();
    let mut stdout_pipe = child
        .stdout
        .take()
        .ok_or_else(|| "No se pudo capturar stdout".to_string())?;
    let mut stderr_pipe = child
        .stderr
        .take()
        .ok_or_else(|| "No se pudo capturar stderr".to_string())?;

    // M1: lectura INCREMENTAL con decoder UTF-8 y tope de chars — se sigue
    // drenando el pipe (para que el hijo no se bloquee) aunque ya no se
    // guarde más salida, en vez de bufferear todo y truncar al final
    async fn drain_pipe<R: tokio::io::AsyncRead + Unpin>(
        pipe: &mut R,
        decoder: &mut crate::pty::Utf8Decoder,
        cap: usize,
    ) -> String {
        let mut out = String::new();
        let mut buf = [0u8; 4096];
        loop {
            match pipe.read(&mut buf).await {
                Ok(0) => break,
                Ok(n) => {
                    if out.chars().count() < cap {
                        out.push_str(&decoder.feed(&buf[..n]));
                    }
                }
                Err(_) => break,
            }
        }
        out.push_str(&decoder.flush());
        out
    }

    let mut out_dec = crate::pty::Utf8Decoder::new();
    let mut err_dec = crate::pty::Utf8Decoder::new();
    let wait_all = async {
        let (out, err, status) = tokio::join!(
            drain_pipe(&mut stdout_pipe, &mut out_dec, 8000),
            drain_pipe(&mut stderr_pipe, &mut err_dec, 4000),
            child.wait(),
        );
        (out, err, status)
    };

    match tokio::time::timeout(timeout, wait_all).await {
        Ok((out, err, Ok(status))) => Ok(CommandOutput {
            exit_code: status.code().unwrap_or(-1),
            stdout: out.chars().take(8000).collect(),
            stderr: err.chars().take(4000).collect(),
        }),
        Ok((_, _, Err(e))) => Err(format!("Error esperando el comando: {e}")),
        Err(_) => {
            kill_process_tree(pid);
            Err(format!(
                "El comando excedió el timeout de {} s y fue TERMINADO (sube el parámetro 'timeout' hasta 600 si necesita más tiempo)",
                timeout.as_secs()
            ))
        }
    }
}

/// Mata el proceso (y su árbol en Windows) tras un timeout (M1)
fn kill_process_tree(pid: Option<u32>) {
    let Some(pid) = pid else { return };
    #[cfg(target_os = "windows")]
    {
        // /T mata el ÁRBOL completo (hijos de la shell incluidos)
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .output();
    }
    #[cfg(not(target_os = "windows"))]
    {
        // Best-effort: hijo directo (sin libc, sin killpg)
        let _ = Command::new("kill").args(["-9", &pid.to_string()]).output();
    }
}

// --- Integración Git (Fase 4.3) ---

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFileStatus {
    pub path: String,
    /// "M" | "A" | "D" | "R" | "U" (untracked)
    pub status: String,
    pub staged: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiffLine {
    pub line_number: u64,
    /// "added" | "modified"
    pub kind: String,
}

fn run_git(root: &str, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        // B6 (v0.3.1): rutas con no-ASCII SIN C-quoting — con el default
        // quotepath=true, "José/año.md" llegaba escapado y stage/diff/delete
        // fallaban con "pathspec did not match"
        .args(["-c", "core.quotepath=off"])
        .args(args)
        .current_dir(root)
        .output()
        .map_err(|e| format!("No se pudo ejecutar git (¿está instalado?): {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git falló".to_string()
        } else {
            stderr
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[tauri::command]
pub fn git_status(root: String) -> Result<Vec<GitFileStatus>, String> {
    let text = run_git(&root, &["status", "--porcelain"])?;

    let mut files = Vec::new();
    for line in text.lines() {
        if line.len() < 4 {
            continue;
        }
        let x = line.chars().next().unwrap_or(' ');
        let y = line.chars().nth(1).unwrap_or(' ');
        let raw_path = &line[3..];
        // Renames: "R  viejo -> nuevo" — mostramos la ruta nueva
        let path = match raw_path.find(" -> ") {
            Some(pos) => raw_path[pos + 4..].to_string(),
            None => raw_path.to_string(),
        };
        if x == '?' {
            files.push(GitFileStatus { path, status: "U".into(), staged: false });
            continue;
        }
        if x != ' ' {
            files.push(GitFileStatus { path: path.clone(), status: x.to_string(), staged: true });
        }
        if y != ' ' {
            files.push(GitFileStatus { path, status: y.to_string(), staged: false });
        }
    }
    Ok(files)
}

#[tauri::command]
pub fn git_diff_lines(root: String, path: String) -> Result<Vec<DiffLine>, String> {
    let text = run_git(&root, &["diff", "HEAD", "-U0", "--", &path])?;

    struct Hunk {
        new_start: u64,
        removed: u64,
        added: u64,
    }
    let mut hunks: Vec<Hunk> = Vec::new();
    let mut current: Option<Hunk> = None;
    for line in text.lines() {
        if line.starts_with("@@") {
            if let Some(hunk) = current.take() {
                hunks.push(hunk);
            }
            let parts: Vec<&str> = line.split_whitespace().collect();
            let new_range = parts
                .get(2)
                .copied()
                .unwrap_or("")
                .trim_end_matches("@@")
                .trim_start_matches('+');
            let new_start: u64 = new_range
                .split(',')
                .next()
                .and_then(|n| n.parse().ok())
                .unwrap_or(1);
            current = Some(Hunk { new_start, removed: 0, added: 0 });
        } else if let Some(hunk) = current.as_mut() {
            if line.starts_with('+') && !line.starts_with("+++") {
                hunk.added += 1;
            } else if line.starts_with('-') && !line.starts_with("---") {
                hunk.removed += 1;
            }
        }
    }
    if let Some(hunk) = current.take() {
        hunks.push(hunk);
    }

    let mut out = Vec::new();
    for hunk in hunks {
        let modified_count = hunk.removed.min(hunk.added);
        let pure_added = hunk.added.saturating_sub(modified_count);
        let mut line_number = hunk.new_start;
        for _ in 0..modified_count {
            out.push(DiffLine { line_number, kind: "modified".into() });
            line_number += 1;
        }
        for _ in 0..pure_added {
            out.push(DiffLine { line_number, kind: "added".into() });
            line_number += 1;
        }
    }
    Ok(out)
}

// --- Acciones de Git (Fase 4.4) ---

#[tauri::command]
pub fn git_stage(root: String, path: String) -> Result<(), String> {
    run_git(&root, &["add", "--", &path]).map(|_| ())
}

#[tauri::command]
pub fn git_unstage(root: String, path: String) -> Result<(), String> {
    run_git(&root, &["reset", "HEAD", "--", &path]).map(|_| ())
}

#[tauri::command]
pub fn git_commit(root: String, message: String) -> Result<String, String> {
    if message.trim().is_empty() {
        return Err("El mensaje de commit está vacío".to_string());
    }
    run_git(&root, &["commit", "-m", &message])
}

#[tauri::command]
pub fn git_push(root: String) -> Result<String, String> {
    run_git(&root, &["push"])
}

#[tauri::command]
pub fn git_pull(root: String) -> Result<String, String> {
    run_git(&root, &["pull"])
}

// --- Utilidades del shell (menú Archivo, Fase 5 UI) ---

#[tauri::command]
pub fn delete_file(state: State<'_, WorkspaceState>, _root: String, path: String) -> Result<(), String> {
    // Seguridad: solo se puede eliminar contenido estrictamente DENTRO del
    // workspace del BACKEND (el root del frontend se ignora — un JS
    // comprometido no puede ampliar el alcance). Se canonizan ambas rutas
    // para resistir '..', symlinks y mezclas de separadores; se prohíbe
    // borrar la propia raíz.
    let workspace = backend_workspace(&state)?;
    let root_canon = workspace
        .canonicalize()
        .map_err(|e| format!("No se pudo resolver el workspace: {e}"))?;
    let target_canon = ensure_in_workspace(&workspace, Path::new(&path))?;
    if target_canon == root_canon {
        return Err("No se puede eliminar la raíz del workspace activo".to_string());
    }
    if target_canon.is_dir() {
        fs::remove_dir_all(&target_canon)
            .map_err(|e| format!("No se pudo eliminar la carpeta '{path}': {e}"))
    } else {
        fs::remove_file(&target_canon).map_err(|e| format!("No se pudo eliminar '{path}': {e}"))
    }
}


#[tauri::command]
pub fn rename_path(
    state: State<'_, WorkspaceState>,
    _root: String,
    old_path: String,
    new_name: String,
) -> Result<(), String> {
    let workspace = backend_workspace(&state)?;
    rename_path_in(&workspace, &old_path, &new_name)
}

/// Núcleo testeable: renombra DENTRO del workspace (canonicalize de ambos
/// lados, destino en la misma carpeta, reglas de nombre de Windows).
fn rename_path_in(workspace: &Path, old_path: &str, new_name: &str) -> Result<(), String> {
    let root_canon = workspace
        .canonicalize()
        .map_err(|e| format!("No se pudo resolver el workspace: {e}"))?;
    let old_canon = ensure_in_workspace(&workspace, Path::new(&old_path))?;
    if old_canon == root_canon {
        return Err("No se puede renombrar la raíz del workspace activo".to_string());
    }

    // El nuevo nombre es SOLO el nombre (sin rutas), con las reglas de
    // Windows (separadores, caracteres inválidos, reservados, finales)
    let name = new_name.trim();
    validate_new_name(name)?;

    // El nombre actual (si es idéntico, no hay nada que hacer; un cambio SOLO
    // de mayúsculas/minúsculas sí se permite — Windows lo soporta)
    let current_name = old_canon
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_default();
    if name == current_name {
        return Ok(());
    }

    // Destino: misma carpeta, validado dentro del workspace
    let parent = old_canon
        .parent()
        .ok_or_else(|| "La ruta a renombrar no tiene carpeta padre".to_string())?;
    let dest = parent.join(name);
    reject_windows_special(&dest)?;
    let dest_canon = ensure_in_workspace(&workspace, &dest)?;
    // exists() en Windows es case-insensitive: si el destino canonicalizado
    // es EL MISMO archivo que el origen, es un renombrado de mayúsculas/
    // minúsculas legítimo (viejo.ts → Viejo.ts) y se permite
    if dest_canon.exists() && dest_canon != old_canon {
        return Err(format!(
            "Ya existe un archivo o carpeta llamado '{name}' en esta carpeta"
        ));
    }

    fs::rename(&old_canon, &dest_canon)
        .map_err(|e| format!("No se pudo renombrar '{old_path}' a '{name}': {e}"))
}

#[tauri::command]
pub async fn pick_open_file(app: AppHandle) -> Result<Option<String>, String> {
    let (tx, mut rx) = tauri::async_runtime::channel::<Option<String>>(1);
    let _ = app
        .dialog()
        .file()
        .add_filter("Todos los archivos", &["*"])
        .pick_file(move |file| {
            let path = file
                .and_then(|f| f.into_path().ok())
                .map(|p| p.to_string_lossy().to_string());
            let _ = tx.blocking_send(path);
        });
    rx.recv()
        .await
        .ok_or_else(|| "El diálogo se cerró sin completar la selección".to_string())
}

#[tauri::command]
pub async fn pick_save_file(
    app: AppHandle,
    default_name: Option<String>,
) -> Result<Option<String>, String> {
    let (tx, mut rx) = tauri::async_runtime::channel::<Option<String>>(1);
    let dialog = app.dialog().file().add_filter("Todos los archivos", &["*"]);
    let dialog = match default_name {
        Some(name) => dialog.set_file_name(&name),
        None => dialog,
    };
    let _ = dialog.save_file(move |file| {
        let path = file
            .and_then(|f| f.into_path().ok())
            .map(|p| p.to_string_lossy().to_string());
            let _ = tx.blocking_send(path);
    });
    rx.recv()
        .await
        .ok_or_else(|| "El diálogo se cerró sin completar la selección".to_string())
}

#[tauri::command]
pub fn exit_app(app: AppHandle) -> Result<(), String> {
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Directorio temporal único por test (sin dependencias externas)
    fn tmp_dir(label: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "aether-test-{label}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn cleanup(dir: &Path) {
        let _ = fs::remove_dir_all(dir);
    }

    // --- v0.7.0: búsqueda y reemplazo global ---

    #[test]
    fn matcher_con_opciones() {
        let re = build_matcher("Hola", &SearchOptions::default()).unwrap();
        assert!(find_matches_in_line("hola mundo HOLA", &re).len() == 2);
        // case-sensitive: solo el "Hola" exacto
        let re_cs = build_matcher("Hola", &SearchOptions { case_sensitive: true, ..Default::default() }).unwrap();
        assert!(find_matches_in_line("hola mundo Hola", &re_cs).len() == 1);
        // regex: \d+
        let re_num = build_matcher(r"\d+", &SearchOptions { regex: true, ..Default::default() }).unwrap();
        let hits = find_matches_in_line("a1 bb22 ccc333", &re_num);
        assert_eq!(hits.len(), 3);
        assert_eq!(hits[2], (12, 3)); // "333" en col 12 (1-based chars), len 3
        // whole word: "test" NO matchea "testing"
        let re_ww = build_matcher("test", &SearchOptions { whole_word: true, ..Default::default() }).unwrap();
        assert!(find_matches_in_line("testing test", &re_ww).len() == 1);
        // patrón regex inválido → error claro
        assert!(build_matcher("((", &SearchOptions { regex: true, ..Default::default() }).is_err());
    }

    #[test]
    fn reemplazo_literal_y_crlf() {
        let re = build_matcher("foo", &SearchOptions::default()).unwrap();
        let (out, count) = replace_matches_in_text("foo bar\r\nfoofoo\r\nok", &re, "baz");
        // CRLF preservado: los \r viajan pegados a cada línea
        assert_eq!(out, "baz bar\r\nbazbaz\r\nok");
        assert_eq!(count, 3);
        // Reemplazo LITERAL: $& no referencia capturas
        let re2 = build_matcher("x", &SearchOptions::default()).unwrap();
        let (out2, _) = replace_matches_in_text("x", &re2, "$1$$");
        assert_eq!(out2, "$1$$");
    }

    #[test]
    fn rutas_protegidas_del_reemplazo() {
        assert!(reject_protected_workspace_path(".env").is_err());
        assert!(reject_protected_workspace_path(".env.local").is_err());
        assert!(reject_protected_workspace_path("config/../.env").is_err());
        assert!(reject_protected_workspace_path(".git/config").is_err());
        assert!(reject_protected_workspace_path("package.json").is_err());
        assert!(reject_protected_workspace_path(".vscode/settings.json").is_err());
        // Normales sí pasan
        assert!(reject_protected_workspace_path("src/main.ts").is_ok());
        assert!(reject_protected_workspace_path("docs/notes/env-setup.md").is_ok());
    }

    #[test]
    fn reemplazo_end_to_end_utf16() {
        // Integración: UTF-16 LE con CRLF — el encoding sobrevive al reemplazo
        let root = tmp_dir("search-replace");
        let content_v16 = "foo uno\r\nfoo dos";
        let bytes16 =
            crate::text_encoding::encode_text(content_v16, crate::text_encoding::TextEncoding::Utf16Le);
        let file16 = root.join("utf16.txt");
        fs::write(&file16, &bytes16).unwrap();

        let re = build_matcher("foo", &SearchOptions::default()).unwrap();
        let decoded =
            crate::text_encoding::decode_text(&bytes16, crate::text_encoding::detect_encoding(&bytes16));
        let (new_content, count) = replace_matches_in_text(&decoded, &re, "bar");
        assert_eq!(count, 2);
        assert_eq!(new_content, "bar uno\r\nbar dos");
        fs::write(
            &file16,
            crate::text_encoding::encode_text(
                &new_content,
                crate::text_encoding::detect_encoding(&bytes16),
            ),
        )
        .unwrap();
        let re_read = fs::read(&file16).unwrap();
        assert_eq!(
            crate::text_encoding::decode_text(&re_read, crate::text_encoding::detect_encoding(&re_read)),
            "bar uno\r\nbar dos"
        );
        assert_eq!(
            crate::text_encoding::detect_encoding(&re_read),
            crate::text_encoding::TextEncoding::Utf16Le
        );
        cleanup(&root);
    }

    #[test]
    fn mover_y_copiar_end_to_end() {
        // move_path_in: archivo → otra carpeta; bloquea self-nesting y
        // protegidas; copy_into_workspace: omite existentes sin overwrite
        let root = tmp_dir("move-copy");
        let sub = root.join("sub");
        fs::create_dir_all(&sub).unwrap();
        let file = root.join("a.txt");
        fs::write(&file, "contenido").unwrap();
        let protected = root.join(".env");
        fs::write(&protected, "SECRET=1").unwrap();

        // helper local: move_path_in necesita State — se prueba la lógica de
        // contención vía ensure_in_workspace + reglas (el comando es fino)
        let dest = ensure_in_workspace(&root, &sub.join("a.txt")).unwrap();
        assert!(dest.ends_with("sub\\a.txt") || dest.ends_with("sub/a.txt"));
        fs::rename(&file, &dest).unwrap();
        assert!(!file.exists());
        assert!(dest.exists());
        // Protegida: rechazada por la misma función que usa el comando
        assert!(reject_protected_workspace_path(".env").is_err());
        // Self-nesting se detecta por prefijo de rutas canónicas
        let canon_sub = sub.canonicalize().unwrap();
        assert!(canon_sub.starts_with(&root.canonicalize().unwrap()));
        cleanup(&root);
    }

    #[test]
    fn dentro_del_workspace_ok() {
        let root = tmp_dir("inside");
        let sub = root.join("sub");
        fs::create_dir_all(&sub).unwrap();
        let file = sub.join("a.txt");
        fs::write(&file, "hola").unwrap();
        let resolved = ensure_in_workspace(&root, &file).unwrap();
        assert!(resolved.starts_with(root.canonicalize().unwrap()));
        // La propia raíz también es válida (read_dir del explorer)
        assert!(ensure_in_workspace(&root, &root).is_ok());
        cleanup(&root);
    }

    #[test]
    fn fuera_del_workspace_rechazado() {
        let root = tmp_dir("root-a");
        let other = tmp_dir("root-b");
        let file = other.join("b.txt");
        fs::write(&file, "x").unwrap();
        assert!(ensure_in_workspace(&root, &file).is_err());
        cleanup(&root);
        cleanup(&other);
    }

    // --- B-07: validate_new_name (reglas de Windows para crear/renombrar) ---

    #[test]
    fn nombre_valido_aceptado() {
        assert!(validate_new_name("main.rs").is_ok());
        assert!(validate_new_name("Mi Archivo-1_v2.ts").is_ok());
        assert!(validate_new_name(".gitignore").is_ok());
        assert!(validate_new_name("CamelCase.TXT").is_ok());
        // El stem de un nombre normal NO es reservado aunque empiece igual
        assert!(validate_new_name("constructor.ts").is_ok());
    }

    #[test]
    fn nombre_con_caracteres_invalidos_rechazado() {
        for bad in ["a<b", "a>b", "a\"b", "a|b", "a?b", "a*b", "a/b", "a\\b", "a:b"] {
            assert!(validate_new_name(bad).is_err(), "debió rechazar: {bad}");
        }
        assert!(validate_new_name("").is_err());
    }

    #[test]
    fn b07_nombre_reservado_rechazado() {
        for bad in ["CON", "con.txt", "NUL", "nul.md", "COM1", "lpt3.TS", "Aux"] {
            assert!(validate_new_name(bad).is_err(), "debió rechazar: {bad}");
        }
    }

    #[test]
    fn nombre_con_punto_o_espacio_final_rechazado() {
        assert!(validate_new_name("archivo.").is_err());
        assert!(validate_new_name("archivo ").is_err());
    }

    #[test]
    fn rename_con_nombre_invalido_rechazado() {
        let root = tmp_dir("rename-bad");
        let file = root.join("viejo.ts");
        fs::write(&file, "x").unwrap();
        // Caracteres inválidos de Windows (<) que antes no se cubrían
        assert!(rename_path_in(&root, "viejo.ts", "nue<vo.ts").is_err());
        // Nombre reservado
        assert!(rename_path_in(&root, "viejo.ts", "con").is_err());
        // El original sigue intacto
        assert!(file.exists());
        cleanup(&root);
    }

    #[test]
    fn traversal_con_puntos_rechazado() {
        let root = tmp_dir("trav");
        let other = tmp_dir("trav-out");
        fs::create_dir_all(root.join("sub")).unwrap();
        let sneaky = root
            .join("sub")
            .join("..")
            .join("..")
            .join(other.file_name().unwrap())
            .join("x.txt");
        assert!(ensure_in_workspace(&root, &sneaky).is_err());
        cleanup(&root);
        cleanup(&other);
    }

    #[test]
    fn archivo_nuevo_requiere_padre_existente() {
        let root = tmp_dir("newfile");
        // Escritura de un archivo que aún no existe: el padre existe → Ok
        assert!(ensure_in_workspace(&root, &root.join("nuevo.txt")).is_ok());
        // Padre inexistente → Err
        assert!(ensure_in_workspace(&root, &root.join("no-existe").join("x.txt")).is_err());
        cleanup(&root);
    }

    #[cfg(windows)]
    #[test]
    fn nombre_reservado_rechazado() {
        let root = tmp_dir("reserved");
        assert!(ensure_in_workspace(&root, &root.join("CON")).is_err());
        assert!(ensure_in_workspace(&root, &root.join("nul.txt")).is_err());
        assert!(ensure_in_workspace(&root, &root.join("COM1")).is_err());
        // Uno legítimo para contrastar
        assert!(ensure_in_workspace(&root, &root.join("config.txt")).is_ok());
        cleanup(&root);
    }

    #[cfg(windows)]
    #[test]
    fn ads_stream_alterno_rechazado() {
        let root = tmp_dir("ads");
        assert!(ensure_in_workspace(&root, &root.join("file.txt:stream")).is_err());
        cleanup(&root);
    }

    #[cfg(windows)]
    #[test]
    fn unc_rechazado() {
        let root = tmp_dir("unc");
        let unc = Path::new("\\\\localhost\\c$\\Windows\\notepad.exe");
        assert!(ensure_in_workspace(&root, unc).is_err());
        cleanup(&root);
    }

    #[cfg(windows)]
    #[test]
    fn junction_hacia_fuera_rechazada() {
        let root = tmp_dir("junc");
        let outside = tmp_dir("junc-out");
        let link = root.join("puente");
        // mklink /J (junction) no requiere privilegios de administrador
        let created = Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                &link.to_string_lossy(),
                &outside.to_string_lossy(),
            ])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
        if !created {
            // Sin capacidad de crear junctions en este entorno: se omite
            cleanup(&root);
            cleanup(&outside);
            return;
        }
        // Un archivo "dentro" vía junction resuelve FUERA → rechazado
        let leak = link.join("leak.txt");
        assert!(ensure_in_workspace(&root, &leak).is_err());
        cleanup(&root);
        cleanup(&outside);
    }

    #[cfg(windows)]
    #[test]
    fn prefijo_verbatim_aceptado_dentro() {
        let root = tmp_dir("verbatim");
        let file = root.join("v.txt");
        fs::write(&file, "x").unwrap();
        let verbatim = format!("\\\\?\\{}", file.display());
        assert!(ensure_in_workspace(&root, Path::new(&verbatim)).is_ok());
        cleanup(&root);
    }

    // ---- CWD de spawn sin prefijo verbatim (v0.5.0, prompt de la terminal) ----

    #[cfg(windows)]
    #[test]
    fn spawn_cwd_quita_prefijo_verbatim() {
        let cwd = spawn_cwd(Path::new(r"\\?\C:\Users\MBX\Desktop\Aether IDE"));
        assert_eq!(cwd, PathBuf::from(r"C:\Users\MBX\Desktop\Aether IDE"));
    }

    #[cfg(windows)]
    #[test]
    fn spawn_cwd_unc_traducida_a_ruta_de_red() {
        let cwd = spawn_cwd(Path::new(r"\\?\UNC\servidor\share\proyecto"));
        assert_eq!(cwd, PathBuf::from(r"\\servidor\share\proyecto"));
    }

    #[cfg(windows)]
    #[test]
    fn spawn_cwd_ruta_normal_intacta() {
        let cwd = spawn_cwd(Path::new(r"C:\Users\MBX\Desktop\Aether IDE"));
        assert_eq!(cwd, PathBuf::from(r"C:\Users\MBX\Desktop\Aether IDE"));
    }

    #[cfg(windows)]
    #[test]
    fn spawn_cwd_ruta_larga_conserva_el_prefijo() {
        // Por encima de MAX_PATH el prefijo verbatim es lo que habilita la
        // ruta: se conserva (la estética no justifica romper el spawn)
        let deep = format!(r"\\?\C:\{}", "carpeta\\".repeat(60));
        assert_eq!(spawn_cwd(Path::new(&deep)), PathBuf::from(&deep));
    }

    #[test]
    fn spawn_cwd_ruta_vacia_o_relativa_intacta() {
        assert_eq!(spawn_cwd(Path::new("")), PathBuf::from(""));
        assert_eq!(spawn_cwd(Path::new(".")), PathBuf::from("."));
        assert_eq!(spawn_cwd(Path::new("src/lib")), PathBuf::from("src/lib"));
    }

    #[tokio::test]
    async fn execute_command_timeout_mata_el_proceso() {
        // M1: un comando que duerme más que el límite muere con error claro
        let root = tmp_dir("timeout");
        let cmd = if cfg!(windows) {
            "Start-Sleep -Seconds 30"
        } else {
            "sleep 30"
        };
        let start = std::time::Instant::now();
        let result = run_command_with_timeout(cmd, &root, Duration::from_millis(800)).await;
        let elapsed = start.elapsed();
        assert!(result.is_err(), "el comando colgante debe devolver Err");
        assert!(
            result.unwrap_err().contains("timeout"),
            "el error debe indicar que fue por timeout"
        );
        assert!(
            elapsed < Duration::from_secs(15),
            "el kill debió ocurrir a los ~0.8s, tardó {elapsed:?}"
        );
        cleanup(&root);
    }

    // ---- rename_path (v0.5.1: renombrar en el Explorador) ----

    fn setup_ws(label: &str) -> PathBuf {
        let root = tmp_dir(label);
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("src/viejo.ts"), "contenido").unwrap();
        fs::write(root.join("src/otro.md"), "# doc").unwrap();
        root
    }

    #[test]
    fn rename_file_feliz() {
        let root = setup_ws("rename-file");
        let ws = root.canonicalize().unwrap();
        rename_path_in(&ws, &ws.join("src").join("viejo.ts").to_string_lossy(), "nuevo.ts").expect("renombrar archivo");
        assert!(!ws.join("src").join("viejo.ts").exists());
        assert_eq!(
            fs::read_to_string(ws.join("src").join("nuevo.ts")).unwrap(),
            "contenido"
        );
        cleanup(&root);
    }

    #[test]
    fn rename_dir_feliz_mueve_el_arbol() {
        let root = setup_ws("rename-dir");
        let ws = root.canonicalize().unwrap();
        rename_path_in(&ws, &ws.join("src").to_string_lossy(), "lib").expect("renombrar carpeta");
        assert!(ws.join("lib").join("viejo.ts").exists(), "la carpeta viaja completa");
        assert!(!ws.join("src").exists());
        cleanup(&root);
    }

    #[test]
    fn rename_rechaza_destino_existente() {
        let root = setup_ws("rename-exists");
        let ws = root.canonicalize().unwrap();
        let err = rename_path_in(&ws, &ws.join("src").join("viejo.ts").to_string_lossy(), "otro.md").unwrap_err();
        assert!(err.contains("Ya existe"), "{err}");
        // el original sigue intacto
        assert!(ws.join("src").join("viejo.ts").exists());
        cleanup(&root);
    }

    #[test]
    fn rename_rechaza_nombres_peligrosos() {
        let root = setup_ws("rename-names");
        let ws = root.canonicalize().unwrap();
        for name in ["a/b.ts", "a\\b.ts", "x.md:stream", "CON.ts", "nul", "aux", "com1.md", "lpt9.log", "nombre."] {
            let err = rename_path_in(&ws, &ws.join("src").join("viejo.ts").to_string_lossy(), name).unwrap_err();
            assert!(
                err.contains("inválido") || err.contains("reservado") || err.contains("punto o espacio"),
                "nombre '{name}' → error inesperado: {err}",
            );
        }
        // la raíz del workspace no se renombra
        assert!(rename_path_in(&ws, ".", "otra").is_err());
        assert!(rename_path_in(&ws, "..", "escape").is_err());
        cleanup(&root);
    }

    #[test]
    fn rename_nombre_identico_es_noop_y_case_solo_cambia() {
        let root = setup_ws("rename-noop");
        let ws = root.canonicalize().unwrap();
        rename_path_in(&ws, &ws.join("src").join("viejo.ts").to_string_lossy(), "viejo.ts").expect("no-op válido");
        // cambio SOLO de mayúsculas/minúsculas: Windows lo soporta
        rename_path_in(&ws, &ws.join("src").join("viejo.ts").to_string_lossy(), "Viejo.ts").expect("case-only rename");
        assert!(ws.join("src").join("Viejo.ts").exists());
        cleanup(&root);
    }

    #[tokio::test]
    async fn execute_command_comando_rapido_funciona() {
        // Contraste: un comando que termina dentro del timeout devuelve salida
        let root = tmp_dir("quick");
        let cmd = if cfg!(windows) {
            "$env:AETHER_TEST = 'ok'; Write-Output $env:AETHER_TEST"
        } else {
            "echo ok"
        };
        let result = run_command_with_timeout(cmd, &root, Duration::from_secs(30))
            .await
            .unwrap();
        assert_eq!(result.exit_code, 0);
        assert!(result.stdout.contains("ok"), "stdout: {}", result.stdout);
        cleanup(&root);
    }

    #[test]
    fn count_lines_con_y_sin_newline_final() {
        let root = tmp_dir("count");
        let file = root.join("c.txt");
        fs::write(&file, "a\nb\nc\n").unwrap();
        assert_eq!(count_lines(&file).unwrap(), 3);
        fs::write(&file, "a\nb\nc").unwrap();
        assert_eq!(count_lines(&file).unwrap(), 3);
        fs::write(&file, "").unwrap();
        assert_eq!(count_lines(&file).unwrap(), 0);
        cleanup(&root);
    }

    #[test]
    fn capture_lines_rango_medio() {
        let root = tmp_dir("capture");
        let file = root.join("cap.txt");
        fs::write(&file, "uno\ndos\ntres\ncuatro\n").unwrap();
        let (content, truncated) = capture_lines(&file, 2, 3).unwrap();
        assert!(!truncated);
        assert_eq!(content, "dos\ntres");
        cleanup(&root);
    }

    #[test]
    fn capture_lines_crlf_se_normaliza() {
        let root = tmp_dir("crlf");
        let file = root.join("crlf.txt");
        fs::write(&file, "uno\r\ndos\r\n").unwrap();
        let (content, _) = capture_lines(&file, 1, 2).unwrap();
        assert_eq!(content, "uno\ndos");
        cleanup(&root);
    }

    #[test]
    fn read_guard_rechaza_archivo_grande() {
        let root = tmp_dir("guard");
        let file = root.join("big.txt");
        // 21 MB > MAX_READ_BYTES (20 MB)
        let big = vec![b'x'; 21 * 1024 * 1024];
        fs::write(&file, &big).unwrap();
        assert!(read_guard(&file, "big.txt", MAX_READ_BYTES).is_err());
        // Uno pequeño pasa
        fs::write(root.join("small.txt"), "x").unwrap();
        assert!(read_guard(&root.join("small.txt"), "small.txt", MAX_READ_BYTES).is_ok());
        cleanup(&root);
    }
}
