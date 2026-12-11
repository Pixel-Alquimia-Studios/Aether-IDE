use futures_util::StreamExt;
use serde_json::json;
use tauri::ipc::Channel;

use crate::ai::{
    error_from_response, extract_sse_data_lines, http_client, send_with_retries,
    strip_code_fences, truncate_chars_end, truncate_chars_start, ChatMessage, CompletionRequest,
    ModelInfo, Provider, ProviderInfo, StreamChunk, StreamUsage, ThinkingLevel, ToolCall, ToolDef,
    ToolResponse,
};

pub struct AnthropicProvider;

#[async_trait::async_trait]
impl Provider for AnthropicProvider {
    fn info(&self) -> ProviderInfo {
        ProviderInfo {
            id: "anthropic".into(),
            name: "Anthropic (Claude)".into(),
            kind: "cloud".into(),
            requires_key: true,
            base_url: "https://api.anthropic.com/v1".into(),
            chat_path: "/messages".into(),
            default_models: vec![
                ModelInfo::multimodal("claude-sonnet-4-5", 200_000, &[]),
                ModelInfo::multimodal("claude-opus-4-1", 200_000, &[]),
                ModelInfo::multimodal("claude-haiku-4-5", 200_000, &[]),
            ],
            omit_params: None,
        }
    }

    async fn validate_key(&self, api_key: &str) -> crate::ai::KeyValidation {
        // GET /v1/models con x-api-key: requiere autenticación real
        let request = http_client()
            .get("https://api.anthropic.com/v1/models")
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01");
        crate::ai::validate_key_request(request).await
    }

    async fn fetch_models(&self, api_key: Option<String>) -> Result<Vec<ModelInfo>, String> {
        let key = api_key.ok_or_else(|| "API key no configurada".to_string())?;
        let response = http_client()
            .get("https://api.anthropic.com/v1/models")
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
            .send()
            .await
            .map_err(|e| format!("Error de conexión: {e}"))?;
        if !response.status().is_success() {
            return Err(error_from_response(response).await);
        }
        let value: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida: {e}"))?;
        let data = value["data"]
            .as_array()
            .ok_or_else(|| "Respuesta inesperada del proveedor".to_string())?;
        Ok(data
            .iter()
            .filter_map(|m| m["id"].as_str())
            .map(ModelInfo::text)
            .collect())
    }

    async fn chat_stream(
        &self,
        model: &str,
        messages: Vec<ChatMessage>,
        api_key: Option<String>,
        thinking: Option<ThinkingLevel>,
        channel: &Channel<StreamChunk>,
    ) -> Result<StreamUsage, String> {
        let key = api_key.ok_or_else(|| "API key no configurada".to_string())?;

        // Anthropic separa los mensajes system del resto
        let system = messages
            .iter()
            .filter(|m| m.role == "system")
            .map(|m| m.content.as_str())
            .collect::<Vec<_>>()
            .join("\n\n");
        let mut chat: Vec<serde_json::Value> = messages
            .iter()
            .filter(|m| m.role != "system")
            .map(|m| json!({ "role": m.role, "content": m.content }))
            .collect();

        // Cache de prompt (prompt caching): breakpoints efímeros sobre el system
        // y el último mensaje user → el prefijo estable de la conversación queda
        // cacheado server-side y se factura ~10x más barato en los turnos
        // siguientes (usage.cache_read_input_tokens).
        if let Some(last_user) = chat.iter_mut().rev().find(|m| m["role"] == "user") {
            let text = last_user["content"].as_str().unwrap_or("").to_string();
            if !text.is_empty() {
                last_user["content"] = json!([
                    { "type": "text", "text": text, "cache_control": { "type": "ephemeral" } }
                ]);
            }
        }

        let mut body = json!({
            "model": model,
            "max_tokens": 8192,
            "stream": true,
            "messages": chat,
        });
        // Extended thinking para Claude 3.7+; max_tokens debe superar el budget
        if let Some(level) = thinking {
            if crate::ai::supports_thinking("anthropic", model) {
                let budget = level.anthropic_budget();
                body["thinking"] = json!({ "type": "enabled", "budget_tokens": budget });
                body["max_tokens"] = json!(budget + 8192);
            }
        }
        if !system.is_empty() {
            body["system"] = json!([
                { "type": "text", "text": system, "cache_control": { "type": "ephemeral" } }
            ]);
        }

        let request = http_client()
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
            .json(&body);

        let response = send_with_retries(request, Some(channel)).await?;

        let mut usage = StreamUsage::default();
        let mut emitted = false; // algún Delta/Thinking ya llegó al frontend
        let mut stream = response.bytes_stream();
        let mut buffer = String::new();
        loop {
            // Inactividad (req. 5): 120 s sin ni un byte = stream muerto
            let next = tokio::time::timeout(
                std::time::Duration::from_secs(crate::ai::STREAM_IDLE_SECS),
                stream.next(),
            )
            .await;
            let item = match next {
                Err(_) => {
                    return Err(crate::ai::stream_error(
                        emitted,
                        "inactividad",
                        &format!(
                            "El stream se quedó sin datos ({} s de inactividad)",
                            crate::ai::STREAM_IDLE_SECS
                        ),
                    ));
                }
                Ok(None) => break,
                Ok(Some(item)) => item,
            };
            let bytes = match item {
                Ok(b) => b,
                // Corte a mitad del stream: error FINAL si ya hubo contenido,
                // transitorio (reintentable) si aún no (req. 2)
                Err(e) => {
                    return Err(crate::ai::stream_error(
                        emitted,
                        "red",
                        &format!("Error recibiendo el stream: {e}"),
                    ));
                }
            };
            buffer.push_str(&String::from_utf8_lossy(&bytes));
            for data in extract_sse_data_lines(&mut buffer) {
                let Ok(value) = serde_json::from_str::<serde_json::Value>(&data) else {
                    continue;
                };
                match value["type"].as_str() {
                    Some("message_start") => {
                        // usage inicial: entrada + tokens cacheados (prompt caching)
                        let u = &value["message"]["usage"];
                        usage.input_tokens = u["input_tokens"].as_u64();
                        usage.cached_tokens = u["cache_read_input_tokens"]
                            .as_u64()
                            .or_else(|| u["cache_creation_input_tokens"].as_u64());
                    }
                    Some("message_delta") => {
                        // usage final: salida acumulada
                        usage.output_tokens = value["usage"]["output_tokens"].as_u64();
                    }
                    Some("content_block_delta") => {
                        // thinking_delta: razonamiento; text_delta: contenido
                        if value["delta"]["type"].as_str() == Some("thinking_delta") {
                            if let Some(t) = value["delta"]["thinking"].as_str() {
                                if !t.is_empty() {
                                    channel
                                        .send(StreamChunk::Thinking { text: t.to_string() })
                                        .map_err(|e| format!("Error de IPC: {e}"))?;
                                    emitted = true;
                                }
                            }
                        } else if let Some(text) = value["delta"]["text"].as_str() {
                            if !text.is_empty() {
                                usage.generated_chars += text.chars().count() as u64;
                                channel
                                    .send(StreamChunk::Delta { text: text.to_string() })
                                    .map_err(|e| format!("Error de IPC: {e}"))?;
                                emitted = true;
                            }
                        }
                    }
                    Some("message_stop") => {
                        return Ok(usage.clone());
                    }
                    Some("error") => {
                        let message = value["error"]["message"]
                            .as_str()
                            .unwrap_or("Error del proveedor")
                            .to_string();
                        // Error lógico del proveedor (no transitorio de red):
                        // error final siempre (req. 2)
                        return Err(message);
                    }
                    _ => {}
                }
            }
        }
        Ok(usage)
    }

    async fn complete(
        &self,
        model: &str,
        request: CompletionRequest,
        api_key: Option<String>,
    ) -> Result<Option<String>, String> {
        let key = api_key.ok_or_else(|| "API key no configurada".to_string())?;
        let user = format!(
            "Lenguaje: {}\n\nPREFIJO (el cursor está al final):\n{}\n\nSUFIJO (código posterior):\n{}\n\nContinúa el código exactamente desde el final del PREFIJO.",
            request.language,
            truncate_chars_end(&request.prefix, 4000),
            truncate_chars_start(&request.suffix, 2000),
        );
        let body = json!({
            "model": model,
            "max_tokens": 128,
            "system": crate::ai::COMPLETION_SYSTEM_PROMPT,
            "messages": [{ "role": "user", "content": user }],
        });

        let request = http_client()
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
            .json(&body);
        let response = send_with_retries(request, None).await?;
        let value: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida: {e}"))?;
        let content = value["content"][0]["text"].as_str().unwrap_or("");
        let clean = strip_code_fences(content);
        if clean.trim().is_empty() {
            Ok(None)
        } else {
            Ok(Some(clean))
        }
    }

    async fn chat_with_tools(
        &self,
        model: &str,
        messages: Vec<ChatMessage>,
        tools: Vec<ToolDef>,
        api_key: Option<String>,
        thinking: Option<ThinkingLevel>,
    ) -> Result<ToolResponse, String> {
        let key = api_key.ok_or_else(|| "API key no configurada".to_string())?;

        let system = messages
            .iter()
            .filter(|m| m.role == "system")
            .map(|m| m.content.as_str())
            .collect::<Vec<_>>()
            .join("\n\n");
        let chat: Vec<serde_json::Value> = messages
            .iter()
            .filter(|m| m.role != "system")
            .map(|m| json!({ "role": m.role, "content": m.content }))
            .collect();

        let tools_json: Vec<serde_json::Value> = tools
            .iter()
            .map(|t| {
                json!({
                    "name": t.name,
                    "description": t.description,
                    "input_schema": t.parameters,
                })
            })
            .collect();

        let mut body = json!({
            "model": model,
            "max_tokens": 8192,
            "tools": tools_json,
            "messages": chat,
        });
        if let Some(level) = thinking {
            if crate::ai::supports_thinking("anthropic", model) {
                let budget = level.anthropic_budget();
                body["thinking"] = json!({ "type": "enabled", "budget_tokens": budget });
                body["max_tokens"] = json!(budget + 8192);
            }
        }
        if !system.is_empty() {
            body["system"] = json!(system);
        }

        let request = http_client()
            .post("https://api.anthropic.com/v1/messages")
            .header("x-api-key", key)
            .header("anthropic-version", "2023-06-01")
            .json(&body);
        let response = send_with_retries(request, None).await?;
        let value: serde_json::Value = response
            .json()
            .await
            .map_err(|e| format!("Respuesta inválida: {e}"))?;

        let mut text = String::new();
        let mut calls = Vec::new();
        if let Some(blocks) = value["content"].as_array() {
            for block in blocks {
                match block["type"].as_str() {
                    Some("text") => text.push_str(block["text"].as_str().unwrap_or("")),
                    Some("tool_use") => calls.push(ToolCall {
                        id: block["id"].as_str().unwrap_or("call").to_string(),
                        name: block["name"].as_str().unwrap_or("desconocida").to_string(),
                        arguments: block["input"].clone(),
                    }),
                    _ => {}
                }
            }
        }

        // v0.7.0: tokens reales del paso (deuda v0.3.x)
        let usage = Some(crate::ai::UsageInfo {
            input_tokens: value["usage"]["input_tokens"].as_u64(),
            output_tokens: value["usage"]["output_tokens"].as_u64(),
            cached_tokens: value["usage"]["cache_read_input_tokens"].as_u64(),
        });

        if calls.is_empty() {
            Ok(ToolResponse::Text { text, usage })
        } else {
            Ok(ToolResponse::ToolCalls { message: text, calls, usage })
        }
    }
}
