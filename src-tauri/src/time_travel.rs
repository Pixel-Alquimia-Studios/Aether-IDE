//! Time Travel persistente (v0.7.0, Fase 4).
//! Los checkpoints de Time Travel se guardan en SQLite para que sobrevivan
//! al cierre y reinicio de Aether IDE.
//!
//! Esquema:
//!   CREATE TABLE IF NOT EXISTS time_travel_checkpoints (
//!     id TEXT PRIMARY KEY,
//!     turn_id TEXT NOT NULL,
//!     path TEXT NOT NULL,
//!     previous_content TEXT,  -- NULL = el archivo no exist�a antes
//!     created_at TEXT NOT NULL DEFAULT (datetime('now'))
//!   );
//!   CREATE INDEX IF NOT EXISTS idx_checkpoints_path ON time_travel_checkpoints(path);
//!   CREATE INDEX IF NOT EXISTS idx_checkpoints_turn ON time_travel_checkpoints(turn_id);

// Retenci�n por defecto: m�ximo 1000 checkpoints. M�s antiguos se borran.
const DEFAULT_RETENTION: i64 = 1000;

use serde::{Deserialize, Serialize};
use sqlx::{FromRow, SqlitePool};
use std::path::PathBuf;

// Estado global del Time Travel (inicializado desde lib.rs setup)
pub(crate) static TIME_TRAVEL_STATE: std::sync::OnceLock<std::sync::Arc<std::sync::Mutex<TimeTravelState>>> =
    std::sync::OnceLock::new();

/// Inicializar el estado global (llamado desde lib.rs setup)
pub async fn init(db_path: &PathBuf, retention: Option<i64>) {
    if let Ok(tt) = TimeTravelState::new(db_path, retention).await {
        let _ = TIME_TRAVEL_STATE.set(std::sync::Arc::new(std::sync::Mutex::new(tt)));
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct TimeTravelCheckpoint {
    pub id: String,
    pub turn_id: String,
    pub path: String,
    pub previous_content: Option<String>,
    pub created_at: String,
}

/// Estado del m�dulo Time Travel (inicializado en el setup de la app).
pub struct TimeTravelState {
    pool: SqlitePool,
    retention: i64,
}

impl TimeTravelState {
    pub async fn new(db_path: &PathBuf, retention: Option<i64>) -> Result<Self, String> {
        let pool = SqlitePool::connect(&format!("sqlite:{}", db_path.display()))
            .await
            .map_err(|e| format!("No se pudo abrir la base de datos SQLite: {e}"))?;

        // Crear tabla si no existe
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS time_travel_checkpoints (
                id TEXT PRIMARY KEY,
                turn_id TEXT NOT NULL,
                path TEXT NOT NULL,
                previous_content TEXT,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            "#,
        )
        .execute(&pool)
        .await
        .map_err(|e| format!("No se pudo crear la tabla de checkpoints: {e}"))?;

        sqlx::query(
            r#"
            CREATE INDEX IF NOT EXISTS idx_checkpoints_path
            ON time_travel_checkpoints(path)
            "#,
        )
        .execute(&pool)
        .await
        .map_err(|e| format!("No se pudo crear el índice: {e}"))?;

        sqlx::query(
            r#"
            CREATE INDEX IF NOT EXISTS idx_checkpoints_turn
            ON time_travel_checkpoints(turn_id)
            "#,
        )
        .execute(&pool)
        .await
        .map_err(|e| format!("No se pudo crear el índice: {e}"))?;

        Ok(Self {
            pool,
            retention: retention.unwrap_or(DEFAULT_RETENTION),
        })
    }

    /// Guarda un checkpoint. Si excede el retenimiento, borra los m�s antiguos.
    pub async fn save_checkpoint(&self, cp: &TimeTravelCheckpoint) -> Result<(), String> {
        sqlx::query(
            r#"
            INSERT INTO time_travel_checkpoints (id, turn_id, path, previous_content, created_at)
            VALUES (?1, ?2, ?3, ?4, datetime('now'))
            "#,
        )
        .bind(&cp.id)
        .bind(&cp.turn_id)
        .bind(&cp.path)
        .bind(&cp.previous_content)
        .execute(&self.pool)
        .await
        .map_err(|e| format!("No se pudo guardar el checkpoint: {e}"))?;

        // Aplicar retenimiento: borrar checkpoints m�s antiguos que excedan el l�mite
        self.enforce_retention().await
    }

    /// Carga todos los checkpoints, ordenados por created_at descendente.
    pub async fn load_checkpoints(&self) -> Result<Vec<TimeTravelCheckpoint>, String> {
        let rows = sqlx::query_as::<_, TimeTravelCheckpoint>(
            r#"
            SELECT id, turn_id, path, previous_content, created_at
            FROM time_travel_checkpoints
            ORDER BY created_at DESC
            "#,
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| format!("No se pudieron cargar los checkpoints: {e}"))?;

        Ok(rows)
    }

    /// Elimina los checkpoints de un turno específico (usado en rollback).
    pub async fn delete_checkpoints_for_turn(&self, turn_id: &str) -> Result<(), String> {
        sqlx::query(
            r#"
            DELETE FROM time_travel_checkpoints WHERE turn_id = ?1
            "#,
        )
        .bind(turn_id)
        .execute(&self.pool)
        .await
        .map_err(|e| format!("No se pudieron eliminar los checkpoints: {e}"))?;

        Ok(())
    }

    /// Elimina checkpoints m�s antiguos que el l�mite de retenci�n.
    async fn enforce_retention(&self) -> Result<(), String> {
        let count: i64 = sqlx::query_scalar(
            r#"SELECT COUNT(*) FROM time_travel_checkpoints"#
        )
        .fetch_one(&self.pool)
        .await
        .map_err(|e| format!("Error contando checkpoints: {e}"))?;

        if count > self.retention {
            let to_delete = count - self.retention;
            sqlx::query(
                r#"
                DELETE FROM time_travel_checkpoints
                WHERE id IN (
                    SELECT id FROM time_travel_checkpoints
                    ORDER BY created_at ASC
                    LIMIT ?1
                )
                "#,
            )
            .bind(to_delete)
            .execute(&self.pool)
            .await
            .map_err(|e| format!("Error aplicando retenimiento: {e}"))?;
        }

        Ok(())
    }

    /// Cambia el l�mite de retenci�n y aplica el borrado inmediato.
    pub async fn set_retention(&mut self, retention: i64) -> Result<(), String> {
        self.retention = retention;
        self.enforce_retention().await
    }

    /// Cierra el pool de conexiones (llamado desde RunEvent::Exit).
    pub async fn close(&mut self) -> Result<(), String> {
        self.pool.close().await;
        Ok(())
    }
}

/// Comando Tauri: cambiar el límite de retención de checkpoints
#[tauri::command]
pub fn cmd_set_retention(retention: i64) -> Result<(), String> {
    let tt = TIME_TRAVEL_STATE.get().ok_or("Time Travel no inicializado")?;
    let rt = tokio::runtime::Handle::current();
    rt.block_on(async {
        let mut state = tt.lock().unwrap();
        state.set_retention(retention).await
    })
}

/// Comando Tauri: guardar un checkpoint (llamado desde agentStore.addCheckpoint)
#[tauri::command]
pub fn cmd_save_checkpoint(
    id: String,
    turn_id: String,
    path: String,
    previous_content: Option<String>,
) -> Result<(), String> {
    let tt = TIME_TRAVEL_STATE.get().ok_or("Time Travel no inicializado")?;
    let cp = TimeTravelCheckpoint {
        id,
        turn_id,
        path,
        previous_content,
        created_at: String::new(), // se rellena en la BD con datetime('now')
    };
    let rt = tokio::runtime::Handle::current();
    rt.block_on(async {
        let mut state = tt.lock().unwrap();
        state.save_checkpoint(&cp).await
    })
}

/// Comando Tauri: cargar todos los checkpoints (llamado al arrancar la app)
#[tauri::command]
pub fn cmd_load_checkpoints() -> Result<Vec<TimeTravelCheckpoint>, String> {
    let tt = TIME_TRAVEL_STATE.get().ok_or("Time Travel no inicializado")?;
    let rt = tokio::runtime::Handle::current();
    rt.block_on(async {
        let state = tt.lock().unwrap();
        state.load_checkpoints().await
    })
}

/// Comando Tauri: eliminar checkpoints de un turno (llamado en rollback)
#[tauri::command]
pub fn cmd_delete_checkpoint(turn_id: String) -> Result<(), String> {
    let tt = TIME_TRAVEL_STATE.get().ok_or("Time Travel no inicializado")?;
    let rt = tokio::runtime::Handle::current();
    rt.block_on(async {
        let mut state = tt.lock().unwrap();
        state.delete_checkpoints_for_turn(&turn_id).await
    })
}


