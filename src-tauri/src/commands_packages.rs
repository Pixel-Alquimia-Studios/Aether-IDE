//! Paquetes instalables de skills/subagentes (v0.5.0, Paso 6).
//!
//! Seguridad:
//! - `packages_install` recibe SOLO el `id` (`ecc:<nombre>`): la URL y el
//!   sha256 se resuelven desde el CATÁLOGO almacenado en Rust (que en el
//!   Paso 7 se carga firmado con minisign — jamás una URL arbitraria del
//!   frontend).
//! - El zip se valida ANTES de extraer: tamaño descomprimido ≤ 32 MB,
//!   ≤ 500 archivos, ratio ≤ 100×, sin symlinks, sin rutas absolutas ni
//!   `..`, sin `:` en componentes (ADS de Windows), sin nombres reservados
//!   (CON…LPT9) y SOLO archivos `.md` + el manifiesto `package.json`.
//! - Los built-ins (BugBot, SecBot, AuditBot, UxBot) viven en código y su
//!   id es sin prefijo `ecc:` — un paquete jamás puede sobrescribirlos.
//! - Extracción ATÓMICA: primero a `<dest>.tmp-<pid>` y renombrado al final
//!   (un fallo a medias no deja un paquete roto instalado).

use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use minisign_verify::{PublicKey, Signature};

use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use tauri::{Emitter, Manager};

// --- Límites del zip (plan corregido, Paso 6) ---
const MAX_UNCOMPRESSED_BYTES: u64 = 32 * 1024 * 1024; // 32 MB descomprimido
const MAX_COMPRESSED_BYTES: usize = 64 * 1024 * 1024; // 64 MB descargados
const MAX_FILES: usize = 500;
const MAX_RATIO: u64 = 100; // zip-bomb: descomprimido/comprimido ≤ 100×
const MIN_PACKAGE_RATIO_SIZE: u64 = 64 * 1024; // el ratio solo aplica arriba de 64 KB

/// Manifiesto `package.json` de un paquete instalado
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageManifest {
    /// `ecc:<nombre>` — el prefijo `ecc:` lo reservan los paquetes externos
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub version: String,
    /// Versión mínima de la app requerida (semver major.minor.patch)
    #[serde(default)]
    pub min_app_version: Option<String>,
}

/// Entrada del catálogo de paquetes (Paso 7: index.json firmado)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    pub id: String,
    pub name: String,
    pub description: String,
    pub version: String,
    pub url: String,
    /// sha256 hex del zip (ancla de integridad: el host de descarga da igual)
    pub sha256: String,
    pub size_bytes: Option<u64>,
}

static CATALOG: OnceLock<Mutex<Vec<CatalogEntry>>> = OnceLock::new();

fn catalog() -> &'static Mutex<Vec<CatalogEntry>> {
    CATALOG.get_or_init(|| Mutex::new(Vec::new()))
}

/// Sustituye el catálogo en memoria. `pub(crate)` y JAMÁS un comando:
/// el frontend no puede inyectar URLs — en producción esto solo lo llama
/// `packages_catalog_refresh` (Paso 7: descarga + verificación minisign;
/// por ahora solo lo usan los tests).
#[allow(dead_code)]
pub(crate) fn set_catalog(entries: Vec<CatalogEntry>) {
    *catalog().lock().unwrap_or_else(|p| p.into_inner()) = entries;
}

/// Valida el id y devuelve el nombre de CARPETA (sin el prefijo `ecc:` —
/// los `:` no son válidos en nombres de carpeta de Windows)
fn validate_package_id(id: &str) -> Result<String, String> {
    let Some(folder) = id.strip_prefix("ecc:") else {
        return Err(format!(
            "Id de paquete inválido: '{id}'. Los paquetes externos usan el prefijo 'ecc:' (los ids sin prefijo están reservados a los subagentes built-in)"
        ));
    };
    if folder.is_empty()
        || folder.len() > 63
        || !folder
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    {
        return Err(format!(
            "Id de paquete inválido: '{id}'. Formato: ecc:<nombre> con minúsculas, dígitos y guiones (≤63)"
        ));
    }
    if folder.starts_with('-') || folder.ends_with('-') {
        return Err(format!("Id de paquete inválido: '{id}' (no puede empezar ni terminar en guion)"));
    }
    Ok(folder.to_string())
}

/// Raíz de los paquetes instalados: `<appDataDir>/packages`
fn packages_base(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("No se pudo resolver el directorio de datos: {e}"))?;
    Ok(data.join("packages"))
}

/// Carpeta de un id, verificada como hija directa de la raíz (defensa extra:
/// el folder sale de validate_package_id, pero se re-confina por si acaso)
fn contained_folder(base: &Path, folder: &str) -> Result<PathBuf, String> {
    let dir = base.join(folder);
    if dir.parent() != Some(base) {
        return Err("Ruta de paquete fuera de la carpeta de paquetes".to_string());
    }
    Ok(dir)
}

/// Lista los paquetes instalados (manifiestos válidos; los rotos se saltan)
#[tauri::command]
pub fn packages_list_installed(app: tauri::AppHandle) -> Result<Vec<PackageManifest>, String> {
    let base = packages_base(&app)?;
    list_installed_in(&base)
}

fn list_installed_in(base: &Path) -> Result<Vec<PackageManifest>, String> {
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(&base) else {
        return Ok(out); // sin carpeta packages: cero instalados
    };
    let mut names: Vec<PathBuf> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    names.sort();
    for dir in names {
        let manifest_path = dir.join("package.json");
        let Ok(raw) = std::fs::read_to_string(&manifest_path) else {
            continue; // carpeta sin manifiesto: ignorada
        };
        match serde_json::from_str::<PackageManifest>(&raw) {
            Ok(manifest) => out.push(manifest),
            Err(_) => continue, // manifiesto roto: ignorado
        }
    }
    Ok(out)
}

/// Lee un archivo `.md` de un paquete instalado (skills/agents del loader
/// runtime). Contención estricta: dentro de `packages/<folder>/`, solo .md.
#[tauri::command]
pub fn packages_read_file(
    app: tauri::AppHandle,
    id: String,
    rel_path: String,
) -> Result<String, String> {
    let base = packages_base(&app)?;
    read_file_in(&base, &id, &rel_path)
}

fn read_file_in(base: &Path, id: &str, rel_path: &str) -> Result<String, String> {
    let folder = validate_package_id(id)?;
    let dir = contained_folder(base, &folder)?;
    if !dir.is_dir() {
        return Err(format!("El paquete '{id}' no está instalado"));
    }
    if rel_path.contains('\\') || rel_path.contains(':') || rel_path.starts_with('/') {
        return Err(format!("Ruta inválida dentro del paquete: '{rel_path}'"));
    }
    // Contención por canonicalize — de AMBOS lados: en Windows canonicalize
    // añade el prefijo verbatim \\?\ al target; comparar contra un dir sin
    // prefijo hacía que starts_with fallara SIEMPRE y el loader viera
    // 0 agentes / 0 skills (bug del Paso 8, cazado en la prueba final)
    let dir_canon = dir.canonicalize().map_err(|e| {
        format!("No se pudo resolver la carpeta del paquete '{id}': {e}")
    })?;
    let target = dir.join(&rel_path);
    let canon = target
        .canonicalize()
        .map_err(|e| format!("No se pudo resolver '{rel_path}' en '{id}': {e}"))?;
    if !canon.starts_with(&dir_canon) {
        return Err("La ruta sale del paquete".to_string());
    }
    if canon.extension().map(|e| e.to_string_lossy().to_lowercase()) != Some("md".into()) {
        return Err("Solo se pueden leer archivos .md de un paquete".to_string());
    }
    std::fs::read_to_string(&canon).map_err(|e| format!("No se pudo leer '{rel_path}': {e}"))
}

/// Desinstala un paquete (carpeta contenida)
#[tauri::command]
pub fn packages_uninstall(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let base = packages_base(&app)?;
    uninstall_in(&base, &id)
}

fn uninstall_in(base: &Path, id: &str) -> Result<(), String> {
    let folder = validate_package_id(id)?;
    let dir = contained_folder(base, &folder)?;
    if !dir.is_dir() {
        return Err(format!("El paquete '{id}' no está instalado"));
    }
    std::fs::remove_dir_all(&dir).map_err(|e| format!("No se pudo desinstalar '{id}': {e}"))
}

/// Lista los archivos .md de un paquete instalado (agents/ y skills/), con
/// rutas relativas y separador '/'. Es el inventario que consume el loader
/// runtime del frontend.
#[tauri::command]
pub fn packages_list_files(app: tauri::AppHandle, id: String) -> Result<Vec<String>, String> {
    let base = packages_base(&app)?;
    list_files_in(&base, &id)
}

fn list_files_in(base: &Path, id: &str) -> Result<Vec<String>, String> {
    let folder = validate_package_id(id)?;
    let dir = contained_folder(base, &folder)?;
    if !dir.is_dir() {
        return Err(format!("El paquete '{id}' no está instalado"));
    }
    let mut out: Vec<String> = Vec::new();
    for sub in ["agents", "skills"] {
        let sub_dir = dir.join(sub);
        let Ok(entries) = std::fs::read_dir(&sub_dir) else {
            continue;
        };
        for e in entries.filter_map(|e| e.ok()) {
            let p = e.path();
            if p.is_file()
                && p.extension().map(|x| x.to_string_lossy().to_lowercase()) == Some("md".into())
            {
                if let Ok(rel) = p.strip_prefix(&dir) {
                    out.push(rel.to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
    out.sort();
    Ok(out)
}

/// Valida el nombre de una entrada del zip y devuelve su ruta RELATIVA de
/// destino (con separadores nativos). Reglas: sin absolutas, sin `..`, sin
/// `:` (ADS), sin nombres reservados de Windows, top-level limitado a
/// package.json / agents / skills, y solo archivos .md (+ el manifiesto).
fn validate_entry_name(name: &str) -> Result<PathBuf, String> {
    if name.starts_with('/') || name.starts_with('\\') {
        return Err(format!("Ruta absoluta en el zip: '{name}'"));
    }
    if name.contains('\0') || name.contains('\\') {
        return Err(format!("Ruta inválida en el zip: '{name}'"));
    }
    let mut rel = PathBuf::new();
    let components: Vec<&str> = name.split('/').filter(|c| !c.is_empty()).collect();
    if components.is_empty() {
        return Err("Entrada vacía en el zip".to_string());
    }
    for (i, component) in components.iter().enumerate() {
        if *component == "." {
            return Err(format!("Componente '.' en la ruta del zip: '{name}'"));
        }
        if *component == ".." {
            return Err(format!("Subida de directorio (..) en el zip: '{name}' — posible zip-slip"));
        }
        if component.contains(':') {
            return Err(format!(
                "':' en la ruta del zip ('{name}') — streams alternos (ADS) no permitidos"
            ));
        }
        // Nombres reservados de Windows (stem sin case): CON, NUL, COM1…LPT9
        let stem = component.split('.').next().unwrap_or(component).to_uppercase();
        if matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6"
                | "COM7" | "COM8" | "COM9" | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6"
                | "LPT7" | "LPT8" | "LPT9"
        ) {
            return Err(format!(
                "Nombre reservado de Windows en el zip: '{component}' ('{name}')"
            ));
        }
        // Top-level cerrado: package.json en la raíz, o carpetas agents/ y
        // skills/. v0.6.0 (Fase 5): LICENSE y NOTICE.md en la raíz para el
        // cumplimiento de licencias de terceros
        if i == 0
            && !matches!(*component, "package.json" | "agents" | "skills" | "LICENSE" | "NOTICE.md")
        {
            return Err(format!(
                "Carpeta/archivo raíz no permitido en el paquete: '{component}' (solo package.json, agents/, skills/, LICENSE y NOTICE.md)"
            ));
        }
        rel.push(component);
    }
    // Solo .md (el manifiesto es la única excepción); las ENTRADAS DE
    // DIRECTORIO (terminan en '/') no llevan extensión. v0.6.0: LICENSE
    // (sin extensión) y NOTICE.md en la raíz también están permitidos
    let is_dir_entry = name.ends_with('/');
    let is_manifest = rel == Path::new("package.json");
    let is_license =
        rel == Path::new("LICENSE") || rel == Path::new("NOTICE.md");
    if !is_dir_entry
        && !is_manifest
        && !is_license
        && rel.extension().map(|e| e.to_string_lossy().to_lowercase()) != Some("md".into())
    {
        return Err(format!(
            "Archivo no permitido en el paquete: '{name}' (solo .md, package.json, LICENSE y NOTICE.md)"
        ));
    }
    Ok(rel)
}

/// Verifica límites y rutas de TODAS las entradas del zip ANTES de extraer
/// (tamaño descomprimido total, nº de archivos, ratio anti zip-bomb,
/// symlinks). Devuelve (nombre → bytes) ya validados.
fn extract_zip_bytes(
    zip_bytes: &[u8],
) -> Result<Vec<(PathBuf, Vec<u8>)>, String> {
    let mut archive = zip::ZipArchive::new(std::io::Cursor::new(zip_bytes))
        .map_err(|e| format!("Zip inválido: {e}"))?;
    if archive.len() > MAX_FILES {
        return Err(format!(
            "El zip contiene {} entradas (máximo {MAX_FILES})",
            archive.len()
        ));
    }
    let mut total_uncompressed: u64 = 0;
    let mut files: Vec<(PathBuf, Vec<u8>)> = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Entrada corrupta en el zip (#{i}): {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().to_string();
        let rel = validate_entry_name(&name)?;

        // Symlink: método del crate + modo unix (S_IFLNK 0o120000) — doble vía
        if entry.is_symlink() {
            return Err(format!("Symlink en el zip no permitido: '{name}'"));
        }
        if let Some(mode) = entry.unix_mode() {
            if mode & 0o170_000 == 0o120_000 {
                return Err(format!("Symlink en el zip no permitido: '{name}'"));
            }
        }

        let size = entry.size();
        total_uncompressed += size;
        if total_uncompressed > MAX_UNCOMPRESSED_BYTES {
            return Err(format!(
                "El zip descomprime más de {} MB (límite de seguridad)",
                MAX_UNCOMPRESSED_BYTES / (1024 * 1024)
            ));
        }
        // Anti zip-bomb: ratio solo en archivos ya grandes (los .md pequeños
        // comprimen muchísimo por naturaleza)
        let compressed = entry.compressed_size().max(1);
        if size > MIN_PACKAGE_RATIO_SIZE && size / compressed > MAX_RATIO {
            return Err(format!(
                "Ratio de compresión sospechoso en '{name}' ({size} B → {compressed} B)"
            ));
        }

        let mut buf = Vec::with_capacity(size.min(MAX_UNCOMPRESSED_BYTES) as usize);
        entry
            .read_to_end(&mut buf)
            .map_err(|e| format!("No se pudo leer '{name}': {e}"))?;
        if buf.len() as u64 != size {
            return Err(format!("Tamaño inesperado en '{name}'"));
        }
        files.push((rel, buf));
    }
    Ok(files)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{b:02x}")).collect()
}

/// ¿La versión de la app satisface minAppVersion? (semver simple: los tres
/// números, menor estricto si difieren)
fn app_version_satisfies(min: &str) -> Result<bool, String> {
    let parse = |s: &str| -> Result<Vec<u32>, String> {
        s.trim()
            .trim_start_matches('v')
            .split('.')
            .map(|p| p.parse::<u32>().map_err(|_| format!("Versión inválida: '{s}'")))
            .collect()
    };
    let app = parse(env!("CARGO_PKG_VERSION"))?;
    let min_v = parse(min)?;
    for i in 0..3 {
        let a = app.get(i).copied().unwrap_or(0);
        let b = min_v.get(i).copied().unwrap_or(0);
        if a != b {
            return Ok(a > b);
        }
    }
    Ok(true)
}

/// Descarga los bytes del paquete (cap 64 MB). GitHub Releases redirige
/// (302 → objects.githubusercontent.com): aquí las redirecciones SÍ se
/// siguen — la integridad NO depende del host sino del sha256 del catálogo
/// firmado, que se verifica después.
/// Núcleo de descarga (testeable sin AppHandle): callback de progreso con
/// el % (o indeterminado si no hay tamaño declarado ni content-length)
async fn download_package_bytes_inner(
    url: &str,
    declared_size: Option<u64>,
    on_progress: impl Fn(u8),
) -> Result<Vec<u8>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .user_agent("aether-ide")
        .build()
        .map_err(|e| format!("No se pudo construir el cliente de descarga: {e}"))?;
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Error descargando el paquete: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("La descarga devolvió HTTP {}", resp.status()));
    }
    if let Some(len) = resp.content_length() {
        if len as usize > MAX_COMPRESSED_BYTES {
            return Err(format!(
                "El paquete pesa {} MB (máximo {} MB)",
                len / (1024 * 1024),
                MAX_COMPRESSED_BYTES / (1024 * 1024)
            ));
        }
    }
    let total = declared_size.or(resp.content_length());
    let mut out: Vec<u8> = Vec::new();
    let mut last_pct: u8 = 0;
    let mut resp = resp;
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Error leyendo la descarga: {e}"))?
    {
        if out.len() + chunk.len() > MAX_COMPRESSED_BYTES {
            return Err(format!(
                "La descarga superó los {} MB (máximo)",
                MAX_COMPRESSED_BYTES / (1024 * 1024)
            ));
        }
        out.extend_from_slice(&chunk);
        if let Some(total) = total {
            let pct = ((out.len() as f64 / total as f64) * 100.0).min(100.0) as u8;
            if pct != last_pct {
                last_pct = pct;
                on_progress(pct);
            }
        }
    }
    Ok(out)
}

/// Descarga con progreso REAL por eventos (bytes descargados vs tamaño del
/// catálogo; sin sizeBytes declarado, progreso indeterminado)
async fn download_package_bytes_with_progress(
    app: &tauri::AppHandle,
    id: &str,
    url: &str,
    declared_size: Option<u64>,
) -> Result<Vec<u8>, String> {
    let app_handle = app.clone();
    let id_owned = id.to_string();
    download_package_bytes_inner(url, declared_size, move |pct| {
        let _ = app_handle.emit(
            "packages-progress",
            json!({ "id": id_owned, "phase": "downloading", "pct": pct }),
        );
    })
    .await
}

/// Verifica el sha256 descargado contra el catálogo (ancla de integridad:
/// el host de descarga puede redirigir a cualquier parte, el contenido NO)
fn verify_package_sha(bytes: &[u8], expected: &str) -> Result<(), String> {
    let actual = sha256_hex(bytes);
    if !actual.eq_ignore_ascii_case(expected) {
        return Err(format!(
            "El paquete descargado NO coincide con el sha256 del catálogo (esperado {}, obtenido {actual}) — descarga rechazada",
            &expected[..16.min(expected.len())]
        ));
    }
    Ok(())
}

/// Instala un paquete por id: resuelve la entrada del CATÁLOGO verificado
/// (jamás una URL del frontend), descarga, verifica sha256, valida y extrae
/// el zip con límites estrictos, y verifica que el manifiesto declare el
/// mismo id. Extracción atómica (tmp + rename).
#[tauri::command]
pub async fn packages_install(app: tauri::AppHandle, id: String) -> Result<PackageManifest, String> {
    let folder = validate_package_id(&id)?;

    // 1. Resolver SOLO desde el catálogo verificado (Paso 7 lo carga firmado)
    let entry = {
        let guard = catalog().lock().unwrap_or_else(|p| p.into_inner());
        guard
            .iter()
            .find(|e| e.id == id)
            .cloned()
            .ok_or_else(|| {
                if guard.is_empty() {
                    "El catálogo de paquetes aún no está disponible".to_string()
                } else {
                    format!("'{id}' no está en el catálogo de paquetes")
                }
            })?
    };

    // 2. Descargar con progreso por eventos + verificar sha256 (ancla de
    // integridad del catálogo)
    let _ = app.emit(
        "packages-progress",
        json!({ "id": id, "phase": "downloading", "pct": 0 }),
    );
    let zip_bytes = download_package_bytes_with_progress(&app, &id, &entry.url, entry.size_bytes).await?;
    let _ = app.emit(
        "packages-progress",
        json!({ "id": id, "phase": "verifying", "pct": 100 }),
    );
    verify_package_sha(&zip_bytes, &entry.sha256)?;

    let _ = app.emit(
        "packages-progress",
        json!({ "id": id, "phase": "installing", "pct": 100 }),
    );
    let base = packages_base(&app)?;
    let manifest = install_from_bytes_into(&base, &id, &folder, &zip_bytes).await?;
    let _ = app.emit(
        "packages-progress",
        json!({ "id": id, "phase": "done", "pct": 100 }),
    );
    Ok(manifest)
}

/// Carga el catálogo para pruebas (mock server + zip en memoria). Solo
/// compila en tests — el binario de producción nunca lo expone.

/// Instalación desde bytes ya verificados (separada para poder probarla
/// completa sin red)
async fn install_from_bytes_into(
    base: &Path,
    id: &str,
    folder: &str,
    zip_bytes: &[u8],
) -> Result<PackageManifest, String> {
    // 3. Validar y descomprimir con límites estrictos
    let files = extract_zip_bytes(zip_bytes)?;

    // 4. El manifiesto debe existir y declarar EXACTAMENTE el id pedido
    let manifest_bytes = files
        .iter()
        .find(|(rel, _)| rel == Path::new("package.json"))
        .map(|(_, b)| b.clone())
        .ok_or_else(|| "El zip no contiene package.json en la raíz".to_string())?;
    let manifest: PackageManifest = serde_json::from_slice(&manifest_bytes)
        .map_err(|e| format!("package.json inválido: {e}"))?;
    if manifest.id != id {
        return Err(format!(
            "El manifiesto declara el id '{}' pero se pidió instalar '{id}'",
            manifest.id
        ));
    }
    if let Some(min) = &manifest.min_app_version {
        if !app_version_satisfies(min)? {
            return Err(format!(
                "El paquete requiere Aether IDE ≥ {min} (tienes {})",
                env!("CARGO_PKG_VERSION")
            ));
        }
    }

    // 5. Extracción ATÓMICA: tmp + rename
    let dir = contained_folder(base, folder)?;
    let tmp = base.join(format!("{folder}.tmp-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).map_err(|e| format!("No se pudo crear la carpeta temporal: {e}"))?;
    for (rel, bytes) in &files {
        let target = tmp.join(rel);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("No se pudo crear '{}': {e}", parent.display()))?;
        }
        std::fs::write(&target, bytes)
            .map_err(|e| format!("No se pudo escribir '{}': {e}", target.display()))?;
    }
    let _ = std::fs::remove_dir_all(&dir); // reinstalación = reemplazo limpio
    std::fs::rename(&tmp, &dir).map_err(|e| {
        let _ = std::fs::remove_dir_all(&tmp);
        format!("No se pudo finalizar la instalación de '{id}': {e}")
    })?;

    Ok(manifest)
}

/// Carga el catálogo para pruebas (mock server + zip en memoria). Solo
/// compila en tests — el binario de producción nunca lo expone.

// ==================== Catálogo firmado (Paso 7) ====================

/// Clave pública minisign del catálogo - par EXCLUSIVO de paquetes (NO es la
/// clave del actualizador). La privada vive FUERA del repo y fuera de CI
/// (%USERPROFILE%\.aether-keys\); el empaquetado firma en local con
/// scripts/packages-signer/.
/// ROTACIÓN (pkgs-v1.0.2): la clave anterior se firmó en otro equipo que ya
/// no está disponible — par regenerado en local. Seguro para usuarios
/// existentes: la URL del catálogo vive fija en CADA binario, así que las
/// apps 0.7.x siguen descargando y verificando pkgs-v1.0.1 con la clave
/// vieja; la nueva clave + URL llegan juntos en la próxima actualización.
const PACKAGES_PUBKEY: &str =
    "RWRljIrcvII0K06/Bby5s5p/26ljKTxHGRnYTp6mM5vEDcS1yeZaxkwl";
/// Catálogo + firma: assets del release PRERELEASE pkgs-v* (no pisa
/// releases/latest ni rompe el latest.json del actualizador).
/// pkgs-v1.0.2 (12 paquetes): + Office Skills, Testing Skills, DevOps
/// Skills, A11y & Perf y Aether Agents. pkgs-v1.0.1 mantiene COPIA de los
/// mismos index.json + index.json.minisig por compatibilidad con las
/// versiones 0.5.x–0.7.x ya publicadas (su URL está hardcodeada allí).
const PACKAGES_INDEX_URL: &str =
    "https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/download/pkgs-v1.0.2/index.json";
const PACKAGES_INDEX_SIG_URL: &str =
    "https://github.com/Pixel-Alquimia-Studios/Aether-IDE/releases/download/pkgs-v1.0.2/index.json.minisig";

#[derive(Debug, Deserialize)]
struct SignedIndex {
    #[serde(default)]
    packages: Vec<CatalogEntry>,
}

const MAX_INDEX_BYTES: usize = 1024 * 1024; // 1 MB
const MAX_SIG_BYTES: usize = 64 * 1024;

async fn download_capped(client: &reqwest::Client, url: &str, cap: usize) -> Result<Vec<u8>, String> {
    let resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| format!("Error descargando '{url}': {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("'{url}' devolvió HTTP {}", resp.status()));
    }
    let mut out: Vec<u8> = Vec::new();
    let mut resp = resp;
    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| format!("Error leyendo '{url}': {e}"))?
    {
        if out.len() + chunk.len() > cap {
            return Err(format!("'{url}' superó el límite de {cap} bytes"));
        }
        out.extend_from_slice(&chunk);
    }
    Ok(out)
}

/// Verifica la firma minisign del catálogo EXACTAMENTE como la app: clave
/// pública embebida + minisign-verify (sin legacy). Expuesta como helper
/// para el test de regresión B-catalog (los bytes del index.json del repo
/// deben verificar SIEMPRE — un CRLF introducido por git rompe la firma).
fn verify_catalog_signature(
    index_bytes: &[u8],
    sig_bytes: &[u8],
) -> Result<(), String> {
    let sig_text =
        String::from_utf8(sig_bytes.to_vec()).map_err(|_| "La firma del catálogo no es UTF-8".to_string())?;
    let pk = PublicKey::from_base64(PACKAGES_PUBKEY)
        .map_err(|e| format!("Clave pública del catálogo inválida (contacta al equipo): {e}"))?;
    let signature =
        Signature::decode(&sig_text).map_err(|e| format!("Firma del catálogo malformada: {e}"))?;
    pk.verify(index_bytes, &signature, false)
        .map_err(|e| format!("El catálogo NO pasó la verificación minisign: {e}"))
}

/// Descarga el catálogo + su firma minisign, VERIFICA la firma contra la
/// clave pública embebida y carga las entradas en el store. Sin firma
/// válida el catálogo anterior se conserva (jamás se instala de un catálogo
/// sin verificar).
#[tauri::command]
pub async fn packages_catalog_refresh() -> Result<Vec<CatalogEntry>, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("aether-ide")
        .build()
        .map_err(|e| format!("No se pudo construir el cliente: {e}"))?;
    let index_bytes = download_capped(&client, PACKAGES_INDEX_URL, MAX_INDEX_BYTES).await?;
    let sig_bytes = download_capped(&client, PACKAGES_INDEX_SIG_URL, MAX_SIG_BYTES).await?;

    verify_catalog_signature(&index_bytes, &sig_bytes)?;

    let parsed: SignedIndex =
        serde_json::from_slice(&index_bytes).map_err(|e| format!("index.json inválido: {e}"))?;
    // Sanity de las entradas: ids con formato y sha256 de 64 hex
    for entry in &parsed.packages {
        validate_package_id(&entry.id)?;
        if entry.sha256.len() != 64 || !entry.sha256.chars().all(|c| c.is_ascii_hexdigit()) {
            return Err(format!(
                "Entrada '{}' con sha256 inválido en el catálogo",
                entry.id
            ));
        }
    }
    set_catalog(parsed.packages.clone());
    Ok(parsed.packages)
}

/// Catálogo actualmente cargado (vacío hasta el primer refresh exitoso)
#[tauri::command]
pub fn packages_catalog() -> Result<Vec<CatalogEntry>, String> {
    Ok(catalog().lock().unwrap_or_else(|p| p.into_inner()).clone())
}

/// Carga el catálogo para pruebas (mock server + zip en memoria). Solo
/// compila en tests — el binario de producción nunca lo expone.
#[cfg(test)]
pub(crate) fn set_catalog_for_tests(entries: Vec<CatalogEntry>) {
    set_catalog(entries);
}

#[cfg(test)]
mod tests {
// Sonda temporal: qué ve el lector de zip del modo unix escrito por el writer
    use super::*;

    fn entry(id: &str, url: &str, sha: &str) -> CatalogEntry {
        CatalogEntry {
            id: id.to_string(),
            name: id.to_string(),
            description: String::new(),
            version: "1.0.0".to_string(),
            url: url.to_string(),
            sha256: sha.to_string(),
            size_bytes: None,
        }
    }

    // ---- validate_package_id ----

    #[test]
    fn ids_validos_y_invalidos() {
        assert_eq!(validate_package_id("ecc:demo-pack").unwrap(), "demo-pack");
        assert_eq!(validate_package_id("ecc:a1-b2").unwrap(), "a1-b2");
        // sin prefijo → reservado a los built-ins
        assert!(validate_package_id("demo-pack").is_err());
        assert!(validate_package_id("ecc:").is_err());
        assert!(validate_package_id("ecc:Demo").is_err());
        assert!(validate_package_id("ecc:-demo").is_err());
        assert!(validate_package_id("ecc:demo-").is_err());
        assert!(validate_package_id("ecc:con_espacio").is_err());
        assert!(validate_package_id("ecc:con:colon").is_err());
        assert!(validate_package_id(&format!("ecc:{}", "a".repeat(64))).is_err());
        assert_eq!(
            validate_package_id(&format!("ecc:{}", "a".repeat(63))).unwrap(),
            "a".repeat(63)
        );
    }

    // ---- validate_entry_name: zip-slip, ADS, reservados, extensiones ----

    #[test]
    fn catalogo_del_repo_verifica_con_clave_embebida() {
        // Regresión: el index.json publicado debe verificar SIEMPRE contra
        // PACKAGES_PUBKEY con la MISMA función que usa la app. Un cambio de
        // line endings (CRLF por autocrlf de git) rompe la firma — por eso
        // index.json y su .minisig van con `-text` en .gitattributes.
        let index = include_bytes!("../../Packages-downloadable/packages/index.json");
        let sig = include_bytes!("../../Packages-downloadable/packages/index.json.minisig");
        assert!(index.windows(2).all(|w| w != b"\r\n"), "index.json debe ser LF puro");
        verify_catalog_signature(index, sig).expect("el catálogo del repo debe verificar");
        // Y el JSON parsea con entradas válidas
        let parsed: SignedIndex = serde_json::from_slice(index).expect("index.json válido");
        assert!(parsed.packages.len() >= 8, "8 paquetes (v0.6.0)");
    }

    #[test]
    fn entradas_validas_del_zip() {
        assert_eq!(
            validate_entry_name("package.json").unwrap(),
            PathBuf::from("package.json")
        );
        assert_eq!(
            validate_entry_name("agents/planner.md").unwrap(),
            PathBuf::from("agents").join("planner.md")
        );
        assert_eq!(
            validate_entry_name("skills/code-review.md").unwrap(),
            PathBuf::from("skills").join("code-review.md")
        );
        // v0.6.0 (Fase 5): licencias en la raíz del paquete
        assert_eq!(
            validate_entry_name("LICENSE").unwrap(),
            PathBuf::from("LICENSE")
        );
        assert_eq!(
            validate_entry_name("NOTICE.md").unwrap(),
            PathBuf::from("NOTICE.md")
        );
    }

    #[test]
    fn entradas_zip_slip_rechazadas() {
        assert!(validate_entry_name("../evil.md").is_err());
        assert!(validate_entry_name("agents/../../evil.md").is_err());
        assert!(validate_entry_name("/absolute.md").is_err());
        assert!(validate_entry_name("./stealth.md").is_err());
    }

    #[test]
    fn entradas_ads_y_reservadas_rechazadas() {
        // Alternate Data Streams
        assert!(validate_entry_name("agents/file.md:hidden").is_err());
        // nombres reservados (stem)
        assert!(validate_entry_name("agents/CON.md").is_err());
        assert!(validate_entry_name("skills/nul.md").is_err());
        assert!(validate_entry_name("aux.md").is_err());
    }

    #[test]
    fn entradas_solo_md_y_top_level_cerrado() {
        assert!(validate_entry_name("agents/planner.txt").is_err());
        assert!(validate_entry_name("agents/planner.js").is_err());
        assert!(validate_entry_name("bin/tool.exe").is_err());
        assert!(validate_entry_name("README.md").is_err()); // raíz solo package.json
        // LICENSE (sin extensión) permitido SOLO como archivo raíz
        assert!(validate_entry_name("agents/LICENSE").is_err());
        assert!(validate_entry_name("skills/LICENSE").is_err());
        assert!(validate_entry_name("LICENSE.txt").is_err()); // solo LICENSE exacto
        // directorio vacío/raíz
        assert!(validate_entry_name("").is_err());
    }

    #[test]
    fn entrada_sin_componentes_valida_como_dir() {
        // "agents/" termina en '/' → components no vacíos tras filter
        assert_eq!(
            validate_entry_name("agents/").unwrap(),
            PathBuf::from("agents")
        );
    }

    // ---- extract_zip_bytes: límites y symlinks ----

    fn build_zip(entries: &[(&str, &[u8], Option<u32>)]) -> Vec<u8> {
        use std::io::Write;
        let mut w = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        for (name, bytes, mode) in entries {
            let opts: zip::write::SimpleFileOptions =
                zip::write::SimpleFileOptions::default().unix_permissions(mode.unwrap_or(0o644));
            w.start_file(*name, opts).expect("start_file");
            w.write_all(bytes).expect("write");
        }
        w.finish().expect("finish").into_inner()
    }

    #[test]
    fn extraccion_feliz() {
        let zip = build_zip(&[
            ("package.json", br#"{"id":"ecc:x","name":"X","version":"1.0.0"}"#, None),
            ("agents/a.md", b"# Agente", None),
            ("skills/s.md", b"## Skill", None),
        ]);
        let files = extract_zip_bytes(&zip).unwrap();
        assert_eq!(files.len(), 3);
        assert!(files.iter().any(|(p, _)| p == Path::new("agents/a.md")));
    }

    /// Construye un zip mínimo A MANO (stored) con version_made_by unix y
    /// external_attributes dados — el writer del crate normaliza los bits de
    /// tipo unix en Windows y no permite generar symlinks de prueba.
    fn crafted_zip(name: &str, data: &[u8], external_attrs: u32) -> Vec<u8> {
        fn crc32(data: &[u8]) -> u32 {
            let mut table = [0u32; 256];
            for (i, item) in table.iter_mut().enumerate() {
                let mut c = i as u32;
                for _ in 0..8 {
                    c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
                }
                *item = c;
            }
            let mut crc = 0xFFFF_FFFFu32;
            for &b in data {
                crc = table[((crc ^ b as u32) & 0xFF) as usize] ^ (crc >> 8);
            }
            crc ^ 0xFFFF_FFFF
        }
        let name_bytes = name.as_bytes();
        let crc = crc32(data);
        let mut out = Vec::new();
        // local file header (PK\x03\x04, stored)
        out.extend_from_slice(&[0x50, 0x4b, 0x03, 0x04]);
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(data);
        // central directory (PK\x01\x02) — version_made_by = unix (3<<8|20)
        let cd_offset = out.len() as u32;
        out.extend_from_slice(&[0x50, 0x4b, 0x01, 0x02]);
        out.extend_from_slice(&((3u16 << 8) | 20).to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(data.len() as u32).to_le_bytes());
        out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&external_attrs.to_le_bytes());
        out.extend_from_slice(&0u32.to_le_bytes());
        out.extend_from_slice(name_bytes);
        let cd_len = out.len() as u32 - cd_offset;
        // EOCD (PK\x05\x06)
        out.extend_from_slice(&[0x50, 0x4b, 0x05, 0x06]);
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&1u16.to_le_bytes());
        out.extend_from_slice(&cd_len.to_le_bytes());
        out.extend_from_slice(&cd_offset.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out
    }

    #[test]
    fn extraccion_rechaza_symlink() {
        // S_IFLNK = 0o120000 en los external attributes (zip hecho a mano:
        // el writer del crate no puede generarlo en Windows)
        let zip = crafted_zip("agents/link.md", b"/etc/passwd", 0o120777 << 16);
        let err = extract_zip_bytes(&zip).unwrap_err();
        assert!(err.contains("Symlink"), "{err}");
    }

    #[test]
    fn extraccion_acepta_archivo_regular_artesanal() {
        // sanity: el mismo mecanismo artesanal con un archivo normal funciona
        let zip = crafted_zip("agents/ok.md", b"# contenido", 0o100644 << 16);
        let files = extract_zip_bytes(&zip).unwrap();
        assert_eq!(files.len(), 1);
        assert_eq!(files[0].1, b"# contenido".to_vec());
    }

    #[test]
    fn extraccion_rechaza_rutas_maliciosas() {
        let zip = build_zip(&[("../evil.md", b"x", None)]);
        assert!(extract_zip_bytes(&zip).is_err());
        let zip = build_zip(&[("agents/a.md:hidden", b"x", None)]);
        assert!(extract_zip_bytes(&zip).is_err());
        let zip = build_zip(&[("agents/CON.md", b"x", None)]);
        assert!(extract_zip_bytes(&zip).is_err());
        let zip = build_zip(&[("bin/tool.md", b"x", None)]);
        assert!(extract_zip_bytes(&zip).is_err(), "top-level cerrado");
    }

    #[test]
    fn extraccion_aplica_tope_de_archivos() {
        // 501 entradas con nombre ÚNICO (el writer rechaza duplicados)
        let mut entries: Vec<(&str, &[u8], Option<u32>)> = Vec::new();
        let names: Vec<String> = (0..501).map(|i| format!("agents/f{i}.md")).collect();
        for name in &names {
            entries.push((name.as_str(), b"x" as &[u8], None));
        }
        let zip = build_zip(&entries);
        let err = extract_zip_bytes(&zip).unwrap_err();
        assert!(err.contains("máximo"), "{err}");
    }

    #[test]
    fn extraccion_rechaza_zip_bomb() {
        // 1 MB de ceros → comprimido ~1 KB: ratio 1000× > 100× y > 64 KB
        let big = vec![0u8; 1024 * 1024];
        let zip = build_zip(&[("skills/big.md", &big, None)]);
        let err = extract_zip_bytes(&zip).unwrap_err();
        assert!(err.contains("Ratio"), "{err}");
    }

    // ---- sha256 + versión ----

    #[test]
    fn sha256_conocido() {
        assert_eq!(
            sha256_hex(b"hello"),
            "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824"
        );
    }

    #[test]
    fn version_app_satisface() {
        // Semántica RELATIVA a la versión actual del binario (sin hardcodear:
        // el bump de versión no debe romper el test)
        let current = env!("CARGO_PKG_VERSION");
        // patch + 1 sobre la actual ("0.5.0" → "0.5.1")
        let parts: Vec<u32> = current
            .trim_start_matches('v')
            .split('.')
            .map(|p| p.parse().expect("semver"))
            .collect();
        let next = format!("{}.{}.{}", parts[0], parts[1], parts[2] + 1);

        assert!(app_version_satisfies(current).unwrap(), "la propia versión se satisface");
        assert!(app_version_satisfies("0.0.1").unwrap(), "versión menor se satisface");
        assert!(app_version_satisfies("v0.1.0").unwrap(), "prefijo v se tolera");
        assert!(!app_version_satisfies(&next).unwrap(), "versión mayor NO se satisface");
        assert!(app_version_satisfies("basura").is_err(), "basura → error claro");
    }

    /// Directorio temporal único por test + limpieza (patrón commands::tests)
    fn tmp_dir(label: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "aether-pkg-test-{label}-{}-{nanos}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn cleanup(dir: &Path) {
        let _ = std::fs::remove_dir_all(dir);
    }

    // ---- Integración REAL (Paso 8, bug 0 agentes/0 skills) ----
    // Toma el zip PUBLICADO de ECC Suite (Packages-downloadable/packages/,
    // el mismo que descarga la app) y lo pasa por el flujo completo:
    // instalación → listado de archivos → lectura contenida. Cualquier
    // regresión de contención (\7?\) o de estructura del zip rompe aquí.

    #[tokio::test]
    async fn integracion_ecc_suite_real_13_agentes_311_skills_licencias() {
        let zip_path = Path::new(env!("CARGO_MANIFEST_DIR")).join(
            "../Packages-downloadable/packages/ecc-suite.zip",
        );
        let zip_bytes = std::fs::read(&zip_path).unwrap_or_else(|e| {
            panic!(
                "el zip publicado de ECC Suite debe existir en el repo ({}): {e}",
                zip_path.display()
            )
        });

        // base temporal como appDataDir/packages
        let base = tmp_dir("ecc-integration");

        // 1. Instalación desde los bytes reales
        let manifest = install_from_bytes_into(&base, "ecc:ecc-suite", "ecc-suite", &zip_bytes)
            .await
            .expect("instalación del zip real");
        assert_eq!(manifest.id, "ecc:ecc-suite");
        assert_eq!(manifest.version, "1.0.1");

        // 2. Listado: EXACTAMENTE 13 agentes + 311 skills (el listado cubre
        //    agents/ y skills/; el manifiesto y las licencias en raíz se
        //    instalan también — se verifican por filesystem abajo)
        let files = list_files_in(&base, "ecc:ecc-suite").expect("listado");
        let agents: Vec<_> = files.iter().filter(|f| f.starts_with("agents/")).collect();
        let skills: Vec<_> = files.iter().filter(|f| f.starts_with("skills/")).collect();
        assert_eq!(agents.len(), 13, "13 agentes: {:?}", agents);
        assert_eq!(skills.len(), 311, "311 skills (obtuvimos {})", skills.len());
        assert_eq!(files.len(), 324);

        // 3. Lectura contenida de un agente y un skill (el bug: canonicalize
        //    de un solo lado hacía fallar TODAS las lecturas)
        let agent_md = read_file_in(&base, "ecc:ecc-suite", "agents/planner.md")
            .expect("lectura de agente contenida");
        assert!(agent_md.starts_with("---"), "el agente convertido lleva frontmatter");
        assert!(agent_md.contains("slash: \"planner\""));

        let skill_md = read_file_in(&base, "ecc:ecc-suite", "skills/accessibility.md")
            .expect("lectura de skill contenida");
        assert!(skill_md.starts_with("---"), "el skill convertido lleva frontmatter");
        assert!(skill_md.len() > 1000, "el skill accessibility tiene contenido real");

        // 4. Lectura FUERA del paquete sigue rechazada
        assert!(read_file_in(&base, "ecc:ecc-suite", "../package.json").is_err());
        assert!(read_file_in(&base, "ecc:ecc-suite", "package.json").is_err(), "solo .md");

        // 5. Fase 5: las licencias de raíz quedan INSTALADAS en el paquete
        let folder = base.join("ecc-suite");
        assert!(folder.join("LICENSE").is_file(), "LICENSE instalado");
        assert!(folder.join("NOTICE.md").is_file(), "NOTICE.md instalado");
        assert!(folder.join("package.json").is_file(), "manifiesto instalado");

        cleanup(&base);
    }

    // ---- instalación completa con mock server ----

    /// Servidor HTTP local (patrón commands_ai::tests): sirve un cuerpo fijo.
    /// Lee la request COMPLETA (hasta \r\n\r\n) antes de responder — cerrar
    /// antes de tiempo provoca "error sending request" en el cliente.
    fn local_zip_server(body: Vec<u8>) -> (std::net::SocketAddr, std::thread::JoinHandle<()>) {
        use std::io::Write;
        use std::net::TcpListener;
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
        let addr = listener.local_addr().expect("addr");
        let handle = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept");
            let mut request = Vec::new();
            let mut buf = [0u8; 1024];
            // leer hasta el fin de las cabeceras
            loop {
                let n = stream.read(&mut buf).unwrap_or(0);
                if n == 0 {
                    break;
                }
                request.extend_from_slice(&buf[..n]);
                if request.windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/zip\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            );
            let _ = stream.write_all(header.as_bytes());
            let _ = stream.write_all(&body);
            let _ = stream.flush();
        });
        (addr, handle)
    }

    fn demo_zip() -> Vec<u8> {
        // TODO ASCII: los byte strings de Rust no admiten caracteres no-ASCII
        build_zip(&[
            (
                "package.json",
                br#"{"id":"ecc:demo-pack","name":"Demo Pack","description":"fixture","version":"1.0.0"}"#,
                None,
            ),
            ("agents/planner.md", b"---\nname: \"Plan Reviewer\"\nemoji: \"P\"\nslash: \"plan\"\ndescription: \"Revisa planes\"\n---\nEres un revisor de planes de solo lectura.", None),
            ("skills/code-review.md", b"---\nname: code-review\ndescription: \"Checklist de revision\"\napplies_to: [qa]\n---\nChecklist: errores logicos, edge cases, nulos.", None),
        ])
    }

    #[tokio::test]
    async fn install_feliz_desde_mock_server() {
        let zip = demo_zip();
        let sha = sha256_hex(&zip);
        let (addr, handle) = local_zip_server(zip.clone());

        // Descarga directa (la parte de red de packages_install)
        let bytes = download_package_bytes_inner(&format!("http://{addr}/packages/demo-pack.zip"), None, |_| {})
            .await
            .expect("descarga");
        handle.join().expect("hilo del server");
        assert_eq!(bytes, zip);
        assert_eq!(sha256_hex(&bytes), sha);
    }

    #[tokio::test]
    async fn install_rechaza_sha256_incorrecto() {
        let (addr, handle) = local_zip_server(demo_zip());
        let url = format!("http://{addr}/packages/demo-pack.zip");
        let bytes = download_package_bytes_inner(&url, None, |_| {}).await.expect("descarga");
        handle.join().expect("hilo del server");
        // el sha del catálogo no coincide → la instalación debe abortar
        assert_ne!(sha256_hex(&bytes), "0".repeat(64));
        let err = verify_package_sha(&bytes, &"0".repeat(64)).unwrap_err();
        assert!(err.contains("sha256"), "{err}");
    }

    #[tokio::test]
    async fn reinstalacion_reemplaza_limpio() {
        // v0.6.0: la actualización 1-clic reusa packages_install — la
        // reinstalación debe hacer reemplazo LIMPIO: los archivos de la
        // versión vieja que no existan en la nueva DESAPARECEN y el
        // manifiesto queda actualizado (tras verificar sha256/firma)
        let base = tmp_dir("pkg-reinstall");
        let v1 = build_zip(&[
            (
                "package.json",
                br#"{"id":"ecc:demo-pack","name":"Demo Pack","description":"fixture","version":"1.0.0"}"#,
                None,
            ),
            ("skills/vieja.md", b"---\nname: vieja\ndescription: \"vieja\"\n---\ncontenido viejo", None),
        ]);
        let manifest1 = install_from_bytes_into(&base, "ecc:demo-pack", "demo-pack", &v1)
            .await
            .expect("instalación v1.0.0");
        assert_eq!(manifest1.version, "1.0.0");

        let v2 = build_zip(&[
            (
                "package.json",
                br#"{"id":"ecc:demo-pack","name":"Demo Pack","description":"fixture","version":"1.0.1"}"#,
                None,
            ),
            ("skills/nueva.md", b"---\nname: nueva\ndescription: \"nueva\"\n---\ncontenido nuevo", None),
        ]);
        let manifest2 = install_from_bytes_into(&base, "ecc:demo-pack", "demo-pack", &v2)
            .await
            .expect("actualización a v1.0.1");
        assert_eq!(manifest2.version, "1.0.1");

        let files = list_files_in(&base, "ecc:demo-pack").expect("listado");
        assert!(
            files.iter().any(|f| f == "skills/nueva.md"),
            "el skill nuevo está: {:?}",
            files
        );
        assert!(
            !files.iter().any(|f| f == "skills/vieja.md"),
            "el skill viejo DESAPARECIÓ (reemplazo limpio): {:?}",
            files
        );

        cleanup(&base);
    }

    #[test]
    fn catalogo_store_resuelve_y_no_resuelve() {
        // UN solo test toca el store compartido (los tests de cargo corren en
        // paralelo — el estado global no debe competir entre ellos)
        set_catalog_for_tests(vec![]);
        {
            let guard = catalog().lock().unwrap_or_else(|p| p.into_inner());
            assert!(
                guard.iter().find(|e| e.id == "ecc:demo-pack").is_none(),
                "sin catálogo no se resuelve ningún id"
            );
        }
        set_catalog_for_tests(vec![entry("ecc:demo-pack", "http://mock/x.zip", "ab")]);
        let guard = catalog().lock().unwrap_or_else(|p| p.into_inner());
        let found = guard.iter().find(|e| e.id == "ecc:demo-pack");
        assert!(found.is_some(), "el catálogo cargado resuelve el id");
    }

    #[test]
    fn catalogo_firma_roundtrip() {
        // El flujo real de verificación (minisign-verify) contra una firma
        // generada por el MISMO mecanismo del firmador (crate minisign):
        // generate → sign → decode → verify OK; un byte alterado → rechazo
        use minisign_verify::PublicKey;
        let index = br#"{"packages":[{"id":"ecc:ecc-suite","sha256":"ab"}]}"#;
        let kp = minisign::KeyPair::generate_unencrypted_keypair().expect("keypair");
        let sig_box = minisign::sign(
            Some(&kp.pk),
            &kp.sk,
            std::io::Cursor::new(&index[..]),
            Some("firma del catálogo de paquetes Aether"),
            Some("untrusted comment: test"),
        )
        .expect("sign");

        let pk = PublicKey::from_base64(&kp.pk.to_base64()).expect("pk b64");
        let sig = Signature::decode(&sig_box.to_string()).expect("decode firma");
        pk.verify(index, &sig, false).expect("firma VÁLIDA esperada");

        // Tampering: un byte distinto del índice → firma inválida
        let tampered = br#"{"packages":[{"id":"ecc:ecc-suite","sha256":"cd"}]}"#;
        assert!(pk.verify(tampered, &sig, false).is_err());
        // Clave equivocada → rechazo
        let kp2 = minisign::KeyPair::generate_unencrypted_keypair().expect("keypair 2");
        let pk2 = PublicKey::from_base64(&kp2.pk.to_base64()).expect("pk2 b64");
        assert!(pk2.verify(index, &sig, false).is_err());
    }
}
