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
use std::net::ToSocketAddrs;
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
            Box<dyn Future<Output = (&'static str, Result<Vec<SearchResult>, String>)> + Send>,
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
        return Err(format!("Todas las fuentes fallaron: {}", errors.join(" | ")));
    }
    Ok(results)
}

// ==================== fetch_url (Paso 5b) ====================

/// Máximo de bytes del cuerpo (el contenido viaja al contexto del modelo)
const MAX_FETCH_BYTES: usize = 256 * 1024;
/// Redirecciones máximas (se siguen MANUALMENTE para re-validar cada salto)
const MAX_REDIRECTS: usize = 3;
/// Dominios sin confirmación (match exacto o subdominio REAL — nunca por
/// sufijo de texto, que dejaría pasar "evil-wikipedia.org")
const FETCH_ALLOWED_HOSTS: &[&str] = &["wikipedia.org", "npmjs.org", "pypi.org", "nodejs.org"];

/// Resultado de fetch_url: texto ya convertido (HTML → texto plano)
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchResult {
    /// URL FINAL (tras redirecciones)
    pub url: String,
    pub status: u16,
    pub content_type: String,
    pub text: String,
    /// true si el cuerpo se cortó al llegar a MAX_FETCH_BYTES
    pub truncated: bool,
}

/// ¿El host está en la allowlist? Comparación por host exacto o subdominio
/// real (host == d || host ends_with ".d") — "evil-wikipedia.org" NO pasa
fn fetch_url_allowlisted(host: &str) -> bool {
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    FETCH_ALLOWED_HOSTS
        .iter()
        .any(|d| host == *d || host.ends_with(&format!(".{d}")))
}

/// Valida la forma de la URL (SIN red ni DNS — eso lo hace validate_and_pin).
/// - Solo HTTPS (el contenido web viaja al contexto del modelo: cifrado obligatorio)
/// - Sin userinfo (user:pass@host)
/// - Host en forma canónica: rechaza decimales/octales no canónicos
///   (2130706433, 0177.0.0.1) y hex (0x7f…) que apuntarían a IPs locales
/// - Fragmento eliminado (nunca se envía al servidor)
fn validate_fetch_url(raw: &str) -> Result<reqwest::Url, String> {
    let url =
        reqwest::Url::parse(raw.trim()).map_err(|e| format!("URL inválida: {e}"))?;
    if url.scheme() != "https" {
        return Err(format!(
            "Esquema no permitido: '{}'. fetch_url solo acepta https.",
            url.scheme()
        ));
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("No se permiten credenciales en la URL (user:pass@host).".to_string());
    }
    let Some(host) = url.host_str() else {
        return Err("La URL debe incluir un host".to_string());
    };
    let host = host.to_ascii_lowercase();

    let v4 = host.parse::<std::net::Ipv4Addr>().ok();
    let v6 = host
        .trim_matches(|c| c == '[' || c == ']')
        .parse::<std::net::Ipv6Addr>()
        .ok();

    // IP literal (canónica O normalizada por el parser de URLs — el crate
    // `url` convierte "2130706433" y "0x7f.0.0.1" a su IPv4): se bloquea
    // AQUÍ MISMO si cae en rangos privados/reservados, antes de cualquier red
    if let Some(ip) = v4.map(std::net::IpAddr::V4).or_else(|| v6.map(std::net::IpAddr::V6)) {
        ip_allowed(ip)?;
    }

    if v4.is_none() && v6.is_none() {
        // No es una IP canónica: rechaza las FORMAS numéricas que algún
        // resolvedor podría interpretar como IP (decimal "2130706433",
        // octal "0177.0.0.1" → solo dígitos y puntos; hex → prefijo 0x)
        let digits_and_dots = !host.is_empty() && host.chars().all(|c| c.is_ascii_digit() || c == '.');
        let hex_prefixed = host.starts_with("0x") || host.starts_with("0X");
        if digits_and_dots || hex_prefixed {
            return Err(
                "Host en forma numérica no canónica (decimal/octal/hex) no permitido: es una forma clásica de evasión de filtros".to_string(),
            );
        }
    }
    let mut clean = url.clone();
    clean.set_fragment(None);
    Ok(clean)
}

/// Blocklist de IPs privadas/reservadas (v4 y v6, incluidas las mapeadas
/// ::ffff:x.x.x.x). TODA IP a la que resuelva el host debe pasar.
fn ip_allowed(ip: std::net::IpAddr) -> Result<(), String> {
    match ip {
        std::net::IpAddr::V4(v4) => {
            let o = v4.octets();
            let blocked = o[0] == 0 // "this network"
                || o[0] == 10 // privada 10/8
                || o[0] == 127 // loopback
                || (o[0] == 100 && (64..=127).contains(&o[1])) // CGNAT 100.64/10
                || (o[0] == 169 && o[1] == 254) // link-local
                || (o[0] == 172 && (16..=31).contains(&o[1])) // privada 172.16/12
                || (o[0] == 192 && o[1] == 168) // privada 192.168/16
                || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0.0/24
                || (o[0] == 198 && (18..=19).contains(&o[1])) // benchmark 198.18/15
                || o[0] >= 224; // multicast + reservado + broadcast
            if blocked {
                return Err(format!(
                    "La URL resuelve a una IP no pública ({v4}) — loopback, redes privadas y rangos reservados están bloqueados"
                ));
            }
            Ok(())
        }
        std::net::IpAddr::V6(v6) => {
            // IPv4-mapeada (::ffff:a.b.c.d): se valida la v4 embebida
            if let Some(v4) = v6.to_ipv4_mapped() {
                return ip_allowed(std::net::IpAddr::V4(v4));
            }
            let seg = v6.segments();
            let blocked = v6.is_loopback() // ::1
                || v6.is_unspecified() // ::
                || (seg[0] & 0xffc0) == 0xfe80 // link-local fe80::/10
                || (seg[0] & 0xffc0) == 0xfc00 // ULA fc00::/7
                || (seg[0] & 0xff00) == 0xff00 // multicast ff00::/8
                || seg[0] == 0x2002 // 6to4 (embute IPv4 en el host público)
                || seg[0] == 0x2001 && seg[1] == 0; // Teredo 2001::/32
            if blocked {
                return Err(format!(
                    "La URL resuelve a una IPv6 no pública ({v6}) — loopback, link-local, ULA y multicast están bloqueados"
                ));
            }
            Ok(())
        }
    }
}

/// Resuelve el host por DNS, valida TODAS las IPs resultantes y devuelve un
/// cliente con la IP PINADA (reqwest usará NUESTRA resolución: un DNS que
/// rote entre validación y conexión no puede redirigirnos a una IP privada
/// — anti DNS-rebinding sin TOCTOU).
fn validate_and_pin(url: &reqwest::Url) -> Result<reqwest::Client, String> {
    let Some(host) = url.host_str() else {
        return Err("La URL debe incluir un host".to_string());
    };
    let bare_host = host.trim_matches(|c| c == '[' || c == ']').to_string();
    let port = url.port_or_known_default().unwrap_or(443);

    // Si el host YA es una IP literal, no hay DNS: validar directo
    if let Ok(ip) = bare_host.parse::<std::net::IpAddr>() {
        ip_allowed(ip)?;
    }

    let addrs: Vec<std::net::SocketAddr> = (bare_host.as_str(), port)
        .to_socket_addrs()
        .map_err(|e| format!("No se pudo resolver '{bare_host}': {e}"))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("El host '{bare_host}' no resolvió a ninguna dirección"));
    }
    for addr in &addrs {
        ip_allowed(addr.ip())?;
    }

    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent("aether-ide")
        .resolve(&bare_host, addrs[0])
        .build()
        .map_err(|e| format!("No se pudo construir el cliente HTTP: {e}"))
}

/// MIME aceptado: text/html, text/plain, application/json (con cualquier
/// charset/parámetro). Otra cosa (imágenes, binarios, HTML filtrado como
/// application/octet-stream…) se rechaza
fn mime_allowed(content_type: &str) -> Result<String, String> {
    let mime = content_type.split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if matches!(mime.as_str(), "text/html" | "text/plain" | "application/json") {
        Ok(mime)
    } else {
        Err(format!(
            "Content-Type no permitido: '{mime}'. fetch_url solo acepta text/html, text/plain y application/json"
        ))
    }
}

/// Descarga una URL pública y devuelve su contenido como TEXTO (HTML →
/// texto plano). Redirecciones seguidas MANUALMENTE (máx 3) re-validando en
/// cada salto: esquema, forma del host, DNS fresco + IP pin y blocklist.
/// Además, cada salto debe caer en la allowlist o en el host ORIGINAL
/// (una redirección de dominio confirmado hacia otro dominio arbitrario se
/// rechaza — anti open-redirect).
#[tauri::command]
pub async fn fetch_url(url: String) -> Result<FetchResult, String> {
    let original = validate_fetch_url(&url)?;
    let original_host = original
        .host_str()
        .unwrap_or("")
        .trim_matches(|c| c == '[' || c == ']')
        .to_ascii_lowercase();

    let mut current = original;
    for hop in 0..=MAX_REDIRECTS {
        // Si no es el primer salto, el destino debe ser allowlist u host original
        if hop > 0 {
            let hop_host = current
                .host_str()
                .unwrap_or("")
                .trim_matches(|c| c == '[' || c == ']')
                .to_ascii_lowercase();
            if !fetch_url_allowlisted(&hop_host) && hop_host != original_host {
                return Err(format!(
                    "Redirección a un dominio no permitido ('{hop_host}'): los saltos deben quedarse en la allowlist o en el host original. Si necesitas esa URL, pídela explícitamente con fetch_url."
                ));
            }
        }
        let client = validate_and_pin(&current)?;
        let resp = client
            .get(current.clone())
            .header("Accept", "text/html, text/plain, application/json")
            .send()
            .await
            .map_err(|e| format!("Error de red: {e}"))?;

        if resp.status().is_redirection() {
            if hop == MAX_REDIRECTS {
                return Err(format!("Demasiadas redirecciones (máximo {MAX_REDIRECTS})"));
            }
            let Some(location) = resp.headers().get(reqwest::header::LOCATION) else {
                return Err(format!(
                    "Redirección HTTP {} sin cabecera Location",
                    resp.status()
                ));
            };
            let location = location
                .to_str()
                .map_err(|_| "Cabecera Location con bytes no UTF-8".to_string())?
                .to_string();
            // join resuelve relativas contra la URL actual
            current = current
                .join(&location)
                .map_err(|e| format!("Redirección inválida ('{location}'): {e}"))?;
            current.set_fragment(None);
            continue;
        }

        let status = resp.status().as_u16();
        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();
        let mime = mime_allowed(&content_type)?;

        // Cuerpo con tope: sin confiar en content-length (puede faltar o mentir)
        let mut body: Vec<u8> = Vec::new();
        let mut truncated = false;
        let mut resp = resp;
        while let Some(chunk) = resp.chunk().await.map_err(|e| format!("Error leyendo el cuerpo: {e}"))? {
            if body.len() + chunk.len() > MAX_FETCH_BYTES {
                truncated = true;
                break;
            }
            body.extend_from_slice(&chunk);
        }
        let raw = String::from_utf8_lossy(&body).to_string();
        let text = if mime == "text/html" { html_to_text(&raw) } else { raw };

        return Ok(FetchResult {
            url: current.to_string(),
            status,
            content_type: mime,
            text,
            truncated,
        });
    }
    unreachable!("el bucle de redirecciones siempre retorna dentro de MAX_REDIRECTS+1 saltos")
}

/// ¿Esta URL necesita confirmación del usuario? (los hosts FUERA de la
/// allowlist piden confirmación antes de descargar). URL inválida → error
/// (runTool lo muestra sin preguntar).
#[tauri::command]
pub fn fetch_url_requires_confirmation(url: String) -> Result<bool, String> {
    let url = validate_fetch_url(&url)?;
    let host = url
        .host_str()
        .ok_or_else(|| "La URL debe incluir un host".to_string())?;
    Ok(!fetch_url_allowlisted(host))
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

    // ---- fetch_url: validación de URL (Paso 5b) ----

    #[test]
    fn fetch_url_solo_https() {
        assert!(validate_fetch_url("https://ejemplo.com/doc").is_ok());
        assert!(validate_fetch_url("http://ejemplo.com/doc").is_err());
        assert!(validate_fetch_url("ftp://ejemplo.com/doc").is_err());
        assert!(validate_fetch_url("file:///etc/passwd").is_err());
    }

    #[test]
    fn fetch_url_sin_userinfo() {
        let err = validate_fetch_url("https://user:pass@ejemplo.com/doc").unwrap_err();
        assert!(err.contains("credenciales"), "{err}");
    }

    #[test]
    fn fetch_url_rechaza_formas_numericas_no_canonicas() {
        // decimal puro (127.0.0.1 = 2130706433)
        assert!(validate_fetch_url("https://2130706433/").is_err());
        // octal con ceros a la izquierda
        assert!(validate_fetch_url("https://0177.0.0.1/").is_err());
        // hex con prefijo 0x
        assert!(validate_fetch_url("https://0x7f.0.0.1/").is_err());
        assert!(validate_fetch_url("https://0x7f000001/").is_err());
        // dominios normales sí pasan
        assert!(validate_fetch_url("https://deadbeef.art/").is_ok());
        assert!(validate_fetch_url("https://es.wikipedia.org/wiki/Rust").is_ok());
    }

    #[test]
    fn fetch_url_ip_literal_canonica_pasa_la_validacion_de_forma() {
        // una IP PÚBLICA en forma canónica es válida en forma (el bloque de
        // IPs se aplica al resolver/pinear)
        assert!(validate_fetch_url("https://93.184.216.34/doc").is_ok());
        // el fragmento se elimina
        let clean = validate_fetch_url("https://ejemplo.com/doc#seccion").unwrap();
        assert!(clean.fragment().is_none());
    }

    #[test]
    fn fetch_ip_blocklist_v4() {
        use std::net::IpAddr;
        assert!(ip_allowed(IpAddr::V4("127.0.0.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("10.1.2.3".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("172.16.0.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("192.168.1.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("169.254.1.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("100.64.0.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("224.0.0.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("0.0.0.0".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V4("93.184.216.34".parse().unwrap())).is_ok());
        assert!(ip_allowed(IpAddr::V4("8.8.8.8".parse().unwrap())).is_ok());
        // 172.32.x NO es privada (16..=31 solo cubre /12)
        assert!(ip_allowed(IpAddr::V4("172.32.0.1".parse().unwrap())).is_ok());
    }

    #[test]
    fn fetch_ip_blocklist_v6_y_mapeadas() {
        use std::net::IpAddr;
        assert!(ip_allowed(IpAddr::V6("::1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V6("::".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V6("fe80::1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V6("fc00::1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V6("ff02::1".parse().unwrap())).is_err());
        // IPv4-mapeada: la v4 embebida manda
        assert!(ip_allowed(IpAddr::V6("::ffff:127.0.0.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V6("::ffff:10.0.0.1".parse().unwrap())).is_err());
        assert!(ip_allowed(IpAddr::V6("::ffff:93.184.216.34".parse().unwrap())).is_ok());
        // IPv6 pública global
        assert!(ip_allowed(IpAddr::V6("2606:2800:220:1:248:1893:25c8:1946".parse().unwrap())).is_ok());
    }

    #[test]
    fn fetch_allowlist_exacta_o_subdominio_real() {
        assert!(fetch_url_allowlisted("wikipedia.org"));
        assert!(fetch_url_allowlisted("es.wikipedia.org"));
        assert!(fetch_url_allowlisted("en.m.wikipedia.org"));
        assert!(fetch_url_allowlisted("registry.npmjs.org"));
        assert!(fetch_url_allowlisted("npmjs.org"));
        assert!(fetch_url_allowlisted("pypi.org"));
        assert!(fetch_url_allowlisted("nodejs.org"));
        // sufijo de TEXTO no pasa (anti evil-wikipedia.org)
        assert!(!fetch_url_allowlisted("evil-wikipedia.org"));
        assert!(!fetch_url_allowlisted("notwikipedia.org"));
        // wikipedia.org en el MEDIO tampoco
        assert!(!fetch_url_allowlisted("wikipedia.org.evil.com"));
        assert!(!fetch_url_allowlisted("evil.com"));
        // trailing dot se normaliza
        assert!(fetch_url_allowlisted("es.wikipedia.org."));
        // case-insensitive
        assert!(fetch_url_allowlisted("ES.Wikipedia.ORG"));
    }

    #[test]
    fn fetch_mime_estricto() {
        assert_eq!(mime_allowed("text/html; charset=utf-8").unwrap(), "text/html");
        assert_eq!(mime_allowed("text/plain").unwrap(), "text/plain");
        assert_eq!(mime_allowed("application/json; charset=utf-8").unwrap(), "application/json");
        assert_eq!(mime_allowed("TEXT/HTML").unwrap(), "text/html");
        assert!(mime_allowed("application/octet-stream").is_err());
        assert!(mime_allowed("image/png").is_err());
        assert!(mime_allowed("text/xml").is_err());
        assert!(mime_allowed("application/ld+json").is_err());
        assert!(mime_allowed("").is_err());
    }

    #[test]
    fn fetch_requires_confirmation_usa_la_allowlist() {
        // la validación de forma + allowlist: la confirmación se decide en el
        // frontend con ESTE comando (no hay UI en Rust)
        assert_eq!(
            fetch_url_requires_confirmation("https://es.wikipedia.org/wiki/Rust".to_string()).unwrap(),
            false
        );
        assert_eq!(
            fetch_url_requires_confirmation("https://ejemplo.com/pagina".to_string()).unwrap(),
            true
        );
        // URL inválida → error (sin red, sin pregunta)
        assert!(fetch_url_requires_confirmation("http://ejemplo.com".to_string()).is_err());
    }
}
