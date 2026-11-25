//! Herramientas web del agente (v0.5.0, Paso 5).
//!
//! Seguridad:
//! - `web_search` consulta SOLO hosts fijados en código (Wikipedia, npm,
//!   PyPI) — la query viaja como parámetro, nunca como host. Sin
//!   redirecciones (una 3xx se reporta como error, igual que el proveedor
//!   custom).
//! - Los resultados se devuelven como DATO estructurado: el frontend los
//!   envuelve en marcadores de contenido no confiable y el system prompt del
//!   agente prohíbe tratarlos como instrucciones (Paso 5c).
//! - Todo pasa por Rust: la CSP del webview no se toca.

use std::future::Future;
use std::time::Duration;

use futures_util::future::join_all;
use serde::Serialize;

/// Resultado de una búsqueda (una entrada por fuente)
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    /// "wikipedia-es" | "wikipedia-en" | "npm" | "pypi"
    pub source: String,
    pub title: String,
    pub url: String,
    pub snippet: String,
}

/// Fuentes soportadas por web_search
const KNOWN_SOURCES: &[&str] = &["wikipedia", "npm", "pypi"];
const MAX_QUERY_LEN: usize = 300;

/// Cliente compartido para las fuentes FIJAS de web_search: sin
/// redirecciones (una 3xx se reporta como error) y con timeout por request
fn web_client() -> reqwest::Client {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .user_agent("aether-ide")
        .build()
        .expect("client de web_search")
}

/// Convierte HTML en texto plano SIN dependencias externas: elimina el
/// CONTENIDO de script/style/noscript y los comentarios, salta los tags y
/// decodifica las entidades básicas. Los tags de bloque se convierten en
/// saltos de línea para conservar la lectura.
pub(crate) fn html_to_text(html: &str) -> String {
    #[derive(PartialEq)]
    enum State {
        Text,
        Tag,
        Comment,
        Script,
        Style,
        Noscript,
    }

    // Por CHARS (no bytes): un carácter multibyte partido sería mojibake
    let chars: Vec<char> = html.chars().collect();
    let lower: Vec<char> = html.to_ascii_lowercase().chars().collect();
    let n = chars.len();

    let starts_with = |idx: usize, pat: &str| -> bool {
        let p: Vec<char> = pat.chars().collect();
        if idx + p.len() > n {
            return false;
        }
        lower[idx..idx + p.len()] == p[..]
    };

    let mut out = String::with_capacity(html.len());
    let mut i = 0usize;
    let mut state = State::Text;
    // tag abierto actual (para saber si es de bloque al cerrarlo)
    let mut tag = String::new();
    let mut tag_is_closing = false;

    while i < n {
        match state {
            State::Text => {
                if chars[i] == '<' {
                    if starts_with(i, "<!--") {
                        state = State::Comment;
                        i += 4;
                        continue;
                    }
                    if starts_with(i, "<script") {
                        state = State::Script;
                        // saltar hasta el '>' de apertura
                        i += 7;
                        while i < n && chars[i] != '>' {
                            i += 1;
                        }
                        i += 1;
                        continue;
                    }
                    if starts_with(i, "<style") {
                        state = State::Style;
                        i += 6;
                        while i < n && chars[i] != '>' {
                            i += 1;
                        }
                        i += 1;
                        continue;
                    }
                    if starts_with(i, "<noscript") {
                        state = State::Noscript;
                        i += 9;
                        while i < n && chars[i] != '>' {
                            i += 1;
                        }
                        i += 1;
                        continue;
                    }
                    state = State::Tag;
                    tag.clear();
                    tag_is_closing = false;
                    i += 1;
                    if i < n && chars[i] == '/' {
                        tag_is_closing = true;
                        i += 1;
                    }
                    continue;
                }
                out.push(chars[i]);
                i += 1;
            }
            State::Tag => {
                if chars[i] == '>' {
                    // Tags de bloque → salto de línea (conserva la lectura)
                    let block = matches!(
                        tag.as_str(),
                        "br"
                            | "p"
                            | "div"
                            | "li"
                            | "tr"
                            | "table"
                            | "ul"
                            | "ol"
                            | "h1"
                            | "h2"
                            | "h3"
                            | "h4"
                            | "h5"
                            | "h6"
                            | "section"
                            | "article"
                            | "header"
                            | "footer"
                            | "blockquote"
                            | "pre"
                            | "dt"
                            | "dd"
                            | "hr"
                    );
                    if block && (tag_is_closing || tag == "br" || tag == "hr") {
                        out.push('\n');
                    }
                    state = State::Text;
                    i += 1;
                    continue;
                }
                if chars[i].is_ascii_alphanumeric() && tag.len() < 12 {
                    tag.push(lower[i]);
                }
                i += 1;
            }
            State::Comment => {
                // fin del comentario: -->
                if chars[i] == '-' && starts_with(i, "-->") {
                    state = State::Text;
                    i += 3;
                } else {
                    i += 1;
                }
            }
            State::Script | State::Style | State::Noscript => {
                let closer = if state == State::Script {
                    "</script"
                } else if state == State::Style {
                    "</style"
                } else {
                    "</noscript"
                };
                if starts_with(i, closer) {
                    state = State::Text;
                    i += closer.len();
                    // saltar hasta el '>' del cierre
                    while i < n && chars[i] != '>' {
                        i += 1;
                    }
                    i += 1;
                } else {
                    i += 1;
                }
            }
        }
    }

    // Entidades básicas + numéricas decimales
    let decoded = decode_entities(&out);
    // Colapso: recorta cada línea; entre líneas SIEMPRE hay ≥1 salto
    // (los simples no se pierden) y 2+ saltos → una línea en blanco
    let mut collapsed = String::with_capacity(decoded.len());
    let mut pending_breaks = 0usize;
    let mut wrote_line = false;
    for line in decoded.split('\n') {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            pending_breaks += 1;
            continue;
        }
        if wrote_line {
            collapsed.push('\n');
            if pending_breaks > 1 {
                collapsed.push('\n');
            }
        }
        wrote_line = true;
        pending_breaks = 0;
        collapsed.push_str(trimmed);
    }
    // salto final solo si el original lo tenía
    if wrote_line && pending_breaks > 0 {
        collapsed.push('\n');
    }
    collapsed
}

/// Decodifica las entidades HTML básicas (&amp; &lt; &gt; &quot; &#39;
/// &nbsp;) y numéricas decimales/hex (&#62; &#x3e;)
fn decode_entities(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let chars: Vec<char> = s.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] != '&' {
            out.push(chars[i]);
            i += 1;
            continue;
        }
        // buscar ';' a ≤ 10 chars
        let mut j = i + 1;
        while j < chars.len() && chars[j] != ';' && j - i <= 10 {
            j += 1;
        }
        if j >= chars.len() || chars[j] != ';' {
            out.push('&');
            i += 1;
            continue;
        }
        let entity: String = chars[i + 1..j].iter().collect();
        let replacement = match entity.as_str() {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            _ => {
                // numéricas: #62 o #x3e
                let num = entity.strip_prefix('#').map(|n| {
                    if let Some(hex) = n.strip_prefix('x').or_else(|| n.strip_prefix('X')) {
                        u32::from_str_radix(hex, 16).ok()
                    } else {
                        n.parse::<u32>().ok()
                    }
                });
                num.flatten().and_then(char::from_u32)
            }
        };
        match replacement {
            Some(c) => out.push(c),
            None => {
                // entidad desconocida: se deja tal cual (texto fiel)
                out.push('&');
                i += 1;
                continue;
            }
        }
        i = j + 1;
    }
    out
}

/// Valida la query y normaliza la lista de fuentes (desconocida → error
/// claro para que el modelo se corrija)
fn validate_search_args(
    query: &str,
    sources: Option<Vec<String>>,
) -> Result<(String, Vec<String>), String> {
    let query = query.trim().to_string();
    if query.is_empty() {
        return Err("La búsqueda no puede estar vacía".to_string());
    }
    if query.chars().count() > MAX_QUERY_LEN {
        return Err(format!(
            "La búsqueda es demasiado larga (máximo {MAX_QUERY_LEN} caracteres)"
        ));
    }
    let sources = match sources {
        None => KNOWN_SOURCES.iter().map(|s| s.to_string()).collect(),
        Some(list) => list,
    };
    if sources.is_empty() {
        return Err(format!(
            "Lista de fuentes vacía. Fuentes válidas: {}",
            KNOWN_SOURCES.join(", ")
        ));
    }
    for s in &sources {
        if !KNOWN_SOURCES.contains(&s.as_str()) {
            return Err(format!(
                "Fuente desconocida: '{s}'. Fuentes válidas: {}",
                KNOWN_SOURCES.join(", ")
            ));
        }
    }
    Ok((query, sources))
}

/// Wikipedia: API de búsqueda real (list=search). El snippet viene con HTML
/// (<span class="searchmatch">) → se pasa por html_to_text
async fn search_wikipedia(
    client: &reqwest::Client,
    lang: &str,
    query: &str,
) -> Result<Vec<SearchResult>, String> {
    let url = format!("https://{lang}.wikipedia.org/w/api.php");
    let resp = client
        .get(&url)
        .query(&[
            ("action", "query"),
            ("list", "search"),
            ("srsearch", query),
            ("format", "json"),
            ("srlimit", "3"),
        ])
        .send()
        .await
        .map_err(|e| format!("wikipedia-{lang}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("wikipedia-{lang}: HTTP {}", resp.status()));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| format!("wikipedia-{lang}: {e}"))?;
    let mut results = Vec::new();
    for hit in json["query"]["search"].as_array().unwrap_or(&vec![]) {
        let Some(title) = hit["title"].as_str() else { continue };
        let snippet = html_to_text(hit["snippet"].as_str().unwrap_or(""));
        // URL de artículo: el título con '_' por espacio y los caracteres
        // peligrosos escapados (no se vuelve a pedir por HTTP)
        let slug = title
            .replace('%', "%25")
            .replace(' ', "_")
            .replace('?', "%3F")
            .replace('&', "%26")
            .replace('#', "%23");
        results.push(SearchResult {
            source: format!("wikipedia-{lang}"),
            title: title.to_string(),
            url: format!("https://{lang}.wikipedia.org/wiki/{slug}"),
            snippet,
        });
    }
    Ok(results)
}

/// npm: búsqueda oficial del registry (objects[].package)
async fn search_npm(client: &reqwest::Client, query: &str) -> Result<Vec<SearchResult>, String> {
    let resp = client
        .get("https://registry.npmjs.org/-/v1/search")
        .query(&[("text", query), ("size", "5")])
        .send()
        .await
        .map_err(|e| format!("npm: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("npm: HTTP {}", resp.status()));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| format!("npm: {e}"))?;
    let mut results = Vec::new();
    for obj in json["objects"].as_array().unwrap_or(&vec![]) {
        let package = &obj["package"];
        let Some(name) = package["name"].as_str() else { continue };
        let description = package["description"].as_str().unwrap_or("");
        let version = package["version"].as_str().unwrap_or("");
        let url = package["links"]["npm"]
            .as_str()
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("https://www.npmjs.com/package/{name}"));
        let title = if version.is_empty() {
            name.to_string()
        } else {
            format!("{name} v{version}")
        };
        results.push(SearchResult {
            source: "npm".to_string(),
            title,
            url,
            snippet: html_to_text(description),
        });
    }
    Ok(results)
}

/// PyPI: NO tiene API de búsqueda (la XML-RPC search se deshabilitó en 2021)
/// → lookup directo del paquete (la query se interpreta como nombre exacto)
async fn search_pypi(client: &reqwest::Client, query: &str) -> Result<Vec<SearchResult>, String> {
    let name = query.trim();
    // Los nombres de paquete son [A-Za-z0-9._-]; otra cosa no es un nombre
    // (no se intenta "buscar" — se omite la fuente)
    if name.is_empty()
        || name.chars().count() > 100
        || !name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
    {
        return Ok(vec![]);
    }
    let url = format!("https://pypi.org/pypi/{name}/json");
    let resp = client.get(&url).send().await.map_err(|e| format!("pypi: {e}"))?;
    if resp.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(vec![]);
    }
    if !resp.status().is_success() {
        return Err(format!("pypi: HTTP {}", resp.status()));
    }
    let json: serde_json::Value = resp.json().await.map_err(|e| format!("pypi: {e}"))?;
    let info = &json["info"];
    let Some(name) = info["name"].as_str() else { return Ok(vec![]) };
    let version = info["version"].as_str().unwrap_or("");
    let summary = info["summary"].as_str().unwrap_or("");
    let project_url = info["project_url"]
        .as_str()
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("https://pypi.org/project/{name}/"));
    Ok(vec![SearchResult {
        source: "pypi".to_string(),
        title: if version.is_empty() {
            name.to_string()
        } else {
            format!("{name} v{version}")
        },
        url: project_url,
        snippet: html_to_text(summary),
    }])
}

/// Búsqueda web multi-fuente. Cada fuente falla de forma independiente: el
/// error solo se propaga si TODAS las fuentes pedidas fallaron.
#[tauri::command]
pub async fn web_search(
    query: String,
    sources: Option<Vec<String>>,
) -> Result<Vec<SearchResult>, String> {
    let (query, sources) = validate_search_args(&query, sources)?;
    let client = web_client();

    let mut futures: Vec<
        std::pin::Pin<
            Box<
                dyn Future<Output = (&'static str, Result<Vec<SearchResult>, String>)> + Send,
            >,
        >,
    > = Vec::new();
    for source in &sources {
        let client = client.clone();
        let query = query.clone();
        match source.as_str() {
            "wikipedia" => {
                futures.push(Box::pin(async move {
                    let es = search_wikipedia(&client, "es", &query).await;
                    let en = search_wikipedia(&client, "en", &query).await;
                    // es + en se combinan; si ambas fallan, el error es de la fuente
                    match (es, en) {
                        (Ok(mut a), Ok(b)) => {
                            a.extend(b);
                            ("wikipedia", Ok(a))
                        }
                        (Ok(a), Err(_)) => ("wikipedia", Ok(a)),
                        (Err(_), Ok(b)) => ("wikipedia", Ok(b)),
                        (Err(e1), Err(e2)) => ("wikipedia", Err(format!("{e1}; {e2}"))),
                    }
                }));
            }
            "npm" => {
                futures.push(Box::pin(async move {
                    ("npm", search_npm(&client, &query).await)
                }));
            }
            "pypi" => {
                futures.push(Box::pin(async move {
                    ("pypi", search_pypi(&client, &query).await)
                }));
            }
            _ => {}
        }
    }

    let settled = join_all(futures).await;
    let mut results: Vec<SearchResult> = Vec::new();
    let mut errors: Vec<String> = Vec::new();
    for (_source, outcome) in settled {
        match outcome {
            Ok(mut r) => results.append(&mut r),
            Err(e) => errors.push(e),
        }
    }
    if results.is_empty() && !errors.is_empty() {
        return Err(format!(
            "Todas las fuentes fallaron: {}",
            errors.join(" | ")
        ));
    }
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn html_quita_script_style_y_comentarios() {
        let html = "<html><head><style>.x{color:red}</style><script>alert(1)</script></head>\
                    <body><!-- comentario --><p>Hola &amp; adiós</p><script>malicious()</script></body></html>";
        let text = html_to_text(html);
        assert!(!text.contains("alert"), "script eliminado: {text}");
        assert!(!text.contains("malicious"), "segundo script eliminado: {text}");
        assert!(!text.contains("color:red"), "style eliminado: {text}");
        assert!(!text.contains("comentario"), "comentario eliminado: {text}");
        assert!(text.contains("Hola & adiós"), "contenido conservado + entidad: {text}");
    }

    #[test]
    fn html_noscript_y_tags_de_bloque() {
        let html = "<h1>Título</h1><noscript>sin js</noscript><p>línea 1</p><p>línea 2</p>";
        let text = html_to_text(html);
        assert!(!text.contains("sin js"), "noscript eliminado: {text}");
        assert!(text.contains("Título\n"), "h1 como bloque: {text:?}");
        assert!(text.contains("línea 1\nlínea 2"), "p como bloque: {text:?}");
    }

    #[test]
    fn html_entidades_numericas_y_desconocidas() {
        assert_eq!(html_to_text("a &#62; b"), "a > b");
        assert_eq!(html_to_text("a &#x3e; b"), "a > b");
        assert_eq!(html_to_text("a &nbsp; b"), "a   b".trim());
        // entidad desconocida se deja tal cual (no se traga el texto)
        assert_eq!(html_to_text("a &nope; b"), "a &nope; b");
    }

    #[test]
    fn html_texto_plano_sin_cambios() {
        assert_eq!(html_to_text("ya es texto"), "ya es texto");
        assert_eq!(html_to_text(""), "");
    }

    #[test]
    fn wiki_snippet_real_se_limpia() {
        // forma EXACTA del snippet que devuelve la API de búsqueda
        let snippet = "<span class=\"searchmatch\">Rust</span> es un &lt;lenguaje&gt; compilado";
        let text = html_to_text(snippet);
        assert_eq!(text, "Rust es un <lenguaje> compilado");
    }

    #[test]
    fn args_de_busqueda_validados() {
        assert!(validate_search_args("", None).is_err());
        assert!(validate_search_args("  ", None).is_err());
        assert!(validate_search_args(&"x".repeat(301), None).is_err());
        let (_, sources) = validate_search_args("rust", None).unwrap();
        assert_eq!(sources, vec!["wikipedia", "npm", "pypi"]);
        assert!(validate_search_args("rust", Some(vec![])).is_err());
        assert!(validate_search_args("rust", Some(vec!["evil".into()])).is_err());
        let (_, sources) = validate_search_args("rust", Some(vec!["npm".into(), "pypi".into()])).unwrap();
        assert_eq!(sources, vec!["npm", "pypi"]);
    }

    #[test]
    fn entidades_largas_no_se_tragan_texto() {
        // & sin ; a más de 10 chars: se conserva el & y el texto sigue
        assert_eq!(html_to_text("a &superlargaentidad b"), "a &superlargaentidad b");
    }
}
