# demo-pack (fixture de prueba — Paso 6)

Paquete mínimo INVENTADO para probar la infraestructura de paquetes. **No es
un paquete real descargable** (no entra en el catálogo).

## Probar a mano (Paso 6, sin UI de instalación — esa llega en el Paso 8)

1. Localiza el directorio de datos de la app:
   `%APPDATA%\dev.aether.ide\` (Windows) — la subcarpeta `packages` puede
   no existir aún: créala.
2. Copia esta carpeta COMPLETA dentro:
   `%APPDATA%\dev.aether.ide\packages\demo-pack\`
3. Arranca (o reinicia) `tauri:dev`.
4. En el chat escribe `/plan ...` → el agente **Plan Reviewer** (🗺️) del
   paquete responde como subagente de solo lectura.
5. Escribe `/` → el menú muestra "Plan Reviewer" además de los 4 built-ins.
6. Borra la carpeta `demo-pack` del appData → reinicia → `/plan` ya no
   existe y el menú vuelve a los 4 built-ins.
