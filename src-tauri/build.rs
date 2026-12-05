fn main() {
    // Fase 4 (v0.6.1): webhook de Recomendaciones → Discord EMBEBIDO en
    // compilación. Se escribe a OUT_DIR y feedback.rs lo incluye con
    // include_str! — el `rerun-if-env-changed` garantiza que un cambio del
    // secret fuerza recompilar (con option_env! el cache de Rust podía
    // servir una compilación vieja sin el valor). NUNCA se imprime su valor.
    println!("cargo:rerun-if-env-changed=AETHER_FEEDBACK_WEBHOOK");
    let webhook = std::env::var("AETHER_FEEDBACK_WEBHOOK").unwrap_or_default();
    let out_dir = std::env::var("OUT_DIR").expect("OUT_DIR no definido por cargo");
    std::fs::write(
        format!("{out_dir}/feedback_webhook.txt"),
        webhook,
    )
    .expect("no se pudo escribir el webhook embebido");

    tauri_build::build()
}
