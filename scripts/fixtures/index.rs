// Archivo: index.rs

fn main() {
    // 1. ADVERTENCIA (Warning): Variable declarada pero nunca utilizada.
    // El editor (rust-analyzer) la subrayará en amarillo.
    let variable_sin_usar = 42;

    // 2. ERROR DE COMPILACIÓN: Desajuste de tipos (Type Mismatch).
    // El editor la subrayará en rojo porque se espera un entero (i32) y recibe texto (&str).
    let numero: i32 = "esto no es un numero";

    // 3. ERROR DE COMPILACIÓN: Uso de una variable inexistente o fuera de alcance.
    println!("El resultado es: {}", variable_inexistente);
}