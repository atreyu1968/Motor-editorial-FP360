#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rusqlite::{params, Connection, OptionalExtension};
use tauri::Manager;
use std::path::Path;
const MAX_BYTES: usize = 32 * 1024 * 1024;
type R<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

fn database(path: &Path) -> R<Connection> {
    let c = Connection::open(path).map_err(err)?;
    c.busy_timeout(std::time::Duration::from_secs(5)).map_err(err)?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS library (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL);").map_err(err)?;
    Ok(c)
}
fn connect(app: &tauri::AppHandle) -> R<Connection> {
    let dir = app.path().app_data_dir().map_err(err)?;
    std::fs::create_dir_all(&dir).map_err(err)?;
    database(&dir.join("fp360.sqlite3"))
}
fn validate(payload: &str) -> R<()> {
    if payload.len() > MAX_BYTES { return Err("Biblioteca demasiado grande (32 MiB).".into()); }
    let v: serde_json::Value = serde_json::from_str(payload).map_err(err)?;
    if v["version"].as_u64() != Some(1) ||
       !v["modules"].as_array().is_some_and(|a| !a.is_empty() && a.iter().all(|m| m["units"].as_array().is_some_and(|u| !u.is_empty()))) {
        return Err("Biblioteca no válida.".into());
    }
    Ok(())
}
fn store(c: &Connection, payload: &str) -> R<()> {
    validate(payload)?;
    c.execute("INSERT INTO library(id,payload,updated_at) VALUES(1,?1,datetime('now')) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at", params![payload]).map_err(err)?;
    Ok(())
}
fn load(c: &Connection) -> R<Option<String>> {
    c.query_row("SELECT payload FROM library WHERE id=1", [], |r| r.get(0)).optional().map_err(err)
}
#[tauri::command]
fn load_library(app: tauri::AppHandle) -> R<Option<String>> { load(&connect(&app)?) }
#[tauri::command]
fn save_library(app: tauri::AppHandle, payload: String) -> R<()> { store(&connect(&app)?, &payload) }
#[tauri::command]
fn copy_text(text: String) -> R<()> {
    if text.len() > MAX_BYTES { return Err("Texto demasiado grande.".into()); }
    arboard::Clipboard::new().map_err(err)?.set_text(text).map_err(err)
}
fn provider_url(provider: &str) -> R<&'static str> {
    match provider {
        "ChatGPT" => Ok("https://chatgpt.com/"),
        "Gemini" => Ok("https://gemini.google.com/"),
        "DeepSeek" => Ok("https://chat.deepseek.com/"),
        _ => Err("Plataforma no permitida.".into())
    }
}
#[tauri::command]
fn open_provider(provider: String) -> R<()> { open::that(provider_url(&provider)?).map_err(err) }
#[tauri::command]
async fn export_text(name: String, content: String) -> R<bool> {
    if content.len() > MAX_BYTES { return Err("Archivo demasiado grande.".into()); }
    if !matches!(name.as_str(), "FP360_biblioteca_proyectos.json" | "FP360_prompts.txt" | "FP360_correccion_editorial.txt") {
        return Err("Nombre no permitido.".into());
    }
    let path = rfd::AsyncFileDialog::new().set_file_name(&name).save_file().await;
    if let Some(file)=path { std::fs::write(file.path(), content).map_err(err)?; Ok(true) } else { Ok(false) }
}
fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_library,save_library,copy_text,open_provider,export_text])
        .run(tauri::generate_context!())
        .expect("Error al iniciar Motor Editorial FP360");
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn sqlite_roundtrip_and_reject_invalid() {
        let c=database(Path::new(":memory:")).unwrap();
        assert_eq!(load(&c).unwrap(),None);
        let x=r#"{"version":1,"modules":[{"units":[{}]}]}"#;
        store(&c,x).unwrap();
        assert_eq!(load(&c).unwrap().as_deref(),Some(x));
        assert!(store(&c,"{}").is_err());
        assert_eq!(load(&c).unwrap().as_deref(),Some(x));
    }
    #[test] fn only_allowed_provider_urls() {
        assert_eq!(provider_url("Gemini").unwrap(),"https://gemini.google.com/");
        assert!(provider_url("file:///C:/").is_err());
    }
}
